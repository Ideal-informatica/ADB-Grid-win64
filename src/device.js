'use strict';
const net = require('net');
const { EventEmitter } = require('events');
const adb = require('./adb');
const { SERVER, SERVER_VERSION } = require('./paths');
const { VideoParser, AudioParser, DeviceMessageParser } = require('./protocol');

const REMOTE = '/data/local/tmp/scrcpy-server.jar';
const QUALITY = {
  auto: null, // resolução, fps e bitrate originais do servidor (sem forçar nada)
  baixa: { max_size: 480, max_fps: 15, bitrate: 1000000 },
  media: { max_size: 720, max_fps: 30, bitrate: 3000000 },
  alta: { max_size: 1280, max_fps: 60, bitrate: 8000000 },
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Conecta e espera o byte "dummy" que o servidor manda quando aceita a conexão.
function connectFirst(port, timeoutMs = 2000) {
  return new Promise((resolve, reject) => {
    const s = net.connect({ port, host: '127.0.0.1' });
    s.setNoDelay(true);
    s.on('error', () => {});
    const timer = setTimeout(() => { s.destroy(); reject(new Error('timeout')); }, timeoutMs);
    const onClose = () => { clearTimeout(timer); reject(new Error('closed')); };
    s.once('close', onClose);
    s.once('data', (d) => {
      clearTimeout(timer);
      s.removeListener('close', onClose);
      s.pause();
      resolve({ socket: s, first: d.subarray(1) });
    });
  });
}

function connectPlain(port) {
  return new Promise((resolve, reject) => {
    const s = net.connect({ port, host: '127.0.0.1' });
    s.setNoDelay(true);
    s.on('error', () => {});
    s.once('connect', () => resolve(s));
    s.once('close', () => reject(new Error('closed')));
  });
}

class Device extends EventEmitter {
  constructor(serial, quality = 'auto', opts = {}) {
    super();
    this.audio = !!opts.audio;
    this.serial = serial;
    this.q = quality in QUALITY ? QUALITY[quality] : null;
    this.stopped = false;
    this.ended = false;
    this.output = '';
  }

  async start() {
    try {
      this.emit('status', 'Enviando servidor...');
      const push = await adb.run(['push', SERVER, REMOTE], this.serial);
      if (push.code) throw new Error((push.stderr || 'falha no adb push').trim());

      const scid = Math.floor(Math.random() * 0x7fffffff).toString(16).padStart(8, '0');
      const fwd = await adb.run(['forward', 'tcp:0', `localabstract:scrcpy_${scid}`], this.serial);
      this.port = parseInt(String(fwd.stdout).trim(), 10);
      if (!this.port) throw new Error('adb forward falhou');

      const args = ['shell', `CLASSPATH=${REMOTE}`, 'app_process', '/', 'com.genymobile.scrcpy.Server',
        SERVER_VERSION, `scid=${scid}`, 'log_level=error', 'tunnel_forward=true', `audio=${this.audio}`, 'control=true', 'cleanup=false'];
      if (this.q) args.push(`max_size=${this.q.max_size}`, `max_fps=${this.q.max_fps}`, `video_bit_rate=${this.q.bitrate}`);
      this.proc = adb.spawn(args, this.serial);
      const keep = (d) => { this.output = (this.output + d).slice(-600); };
      this.proc.stdout.on('data', keep);
      this.proc.stderr.on('data', keep);
      this.proc.on('exit', () => this._end(this.output.trim() || 'Servidor encerrado'));

      this.emit('status', 'Conectando...');
      let video = null;
      for (let i = 0; i < 80 && !video && !this.ended; i++) {
        try { video = await connectFirst(this.port); } catch { await sleep(250); }
      }
      if (this.ended) return;
      if (!video) throw new Error(this.output.trim() || 'servidor não respondeu');
      this.video = video.socket;

      if (this.audio) {                       // ordem de aceite no servidor: vídeo, áudio, controle
        await sleep(60);
        this.audioSock = await connectPlain(this.port);
        const ap = new AudioParser();
        ap.on('meta', (m) => { if (m.codec <= 1) { this.emit('audio-off'); try { this.audioSock.destroy(); } catch {} } });
        ap.on('packet', (p) => { if (p.config) this.audioConfig = p; this.emit('audio', p); });
        this.audioSock.on('data', (c) => ap.push(c));
        await sleep(60);
      }
      this.control = await connectPlain(this.port);
      const dmp = new DeviceMessageParser();
      dmp.on('clipboard', (t) => this.emit('clipboard', t));   // copiou no aparelho -> área de transferência do PC
      this.control.on('data', (c) => dmp.push(c));
      this.control.on('close', () => this._end('Controle desconectado'));

      const parser = new VideoParser();
      parser.on('packet', (p) => this.emit('packet', p));
      parser.on('session', (s) => this.emit('packet', { session: true, ...s }));
      parser.on('meta', (m) => { if (m.codec <= 1) this._end('Servidor desativou o vídeo (codec ' + m.codec + ')'); });
      this.video.on('data', (c) => parser.push(c));
      this.video.on('close', () => this._end('Vídeo desconectado'));
      if (video.first.length) parser.push(video.first);
      this.video.resume();
    } catch (e) {
      this._end(e.message);
    }
  }

  send(buf) {
    if (this.control && !this.control.destroyed) this.control.write(buf);
  }

  stop() {
    this.stopped = true;
    this._end();
  }

  _end(reason) {
    if (this.ended) return;
    this.ended = true;
    for (const s of [this.video, this.audioSock, this.control]) { try { s.destroy(); } catch {} }
    try { this.proc.kill(); } catch {}
    if (this.port) adb.run(['forward', '--remove', `tcp:${this.port}`], this.serial);
    if (!this.stopped) this.emit('closed', reason || 'Encerrado');
  }
}

module.exports = { Device, QUALITY, REMOTE };

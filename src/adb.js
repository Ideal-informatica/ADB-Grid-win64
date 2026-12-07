'use strict';
const fs = require('fs');
const net = require('net');
const { execFile, spawn } = require('child_process');
const { ADB } = require('./paths');

const bin = () => (fs.existsSync(ADB) ? ADB : 'adb'); // cai para o adb do PATH se não estiver embutido
const env = () => ({ ...process.env, ADB_MDNS_OPENSCREEN: '1' });
const full = (args, serial) => (serial ? ['-s', serial, ...args] : args);

function run(args, serial, opts = {}) {
  return new Promise((resolve) => {
    execFile(bin(), full(args, serial), {
      encoding: opts.binary ? 'buffer' : 'utf8',
      maxBuffer: 128 * 1024 * 1024,
      timeout: opts.timeout || 120000,
      windowsHide: true,
      env: env(),
    }, (err, stdout, stderr) => {
      resolve({ code: err ? (typeof err.code === 'number' ? err.code : 1) : 0, stdout, stderr, error: err });
    });
  });
}

function spawnAdb(args, serial) {
  return spawn(bin(), full(args, serial), { windowsHide: true, env: env(), stdio: ['ignore', 'pipe', 'pipe'] });
}

async function devices() {
  const r = await run(['devices', '-l'], null, { timeout: 8000 });
  if (r.code) throw new Error(r.stderr || 'adb falhou');
  return r.stdout.split(/\r?\n/).slice(1).map((l) => l.trim().split(/\s+/)).filter((p) => p.length >= 2 && p[0] !== '*')
    .map((p) => ({ serial: p[0], state: p[1], model: (p.find((x) => x.startsWith('model:')) || '').slice(6) || p[0] }));
}

// Mesma lista, mas devolve também o stderr (é onde o adb avisa "daemon not running; starting now" etc.)
async function devicesInfo() {
  const r = await run(['devices', '-l'], null, { timeout: 8000 });
  if (r.code) throw new Error(String(r.stderr || 'adb falhou').trim());
  const list = r.stdout.split(/\r?\n/).slice(1).map((l) => l.trim().split(/\s+/)).filter((p) => p.length >= 2 && p[0] !== '*')
    .map((p) => ({ serial: p[0], state: p[1], model: (p.find((x) => x.startsWith('model:')) || '').slice(6) || p[0] }));
  return { list, stderr: String(r.stderr || '') };
}

// Versão do protocolo do servidor adb que está rodando (pergunta direto no socket; não reinicia nada)
function serverVersion() {
  return new Promise((resolve) => {
    const s = net.connect({ host: '127.0.0.1', port: Number(process.env.ANDROID_ADB_SERVER_PORT) || 5037 });
    let buf = '';
    const done = (v) => { s.destroy(); resolve(v); };
    s.setTimeout(1500, () => done(null));
    s.once('error', () => done(null));
    s.once('connect', () => s.write('000chost:version'));
    s.on('data', (d) => {
      buf += d;
      if (buf.length >= 12) { const m = /^OKAY0004([0-9a-f]{4})/.exec(buf); done(m ? parseInt(m[1], 16) : null); }
    });
  });
}

// "Android Debug Bridge version 1.0.41" -> 41 (é o mesmo número do protocolo)
async function clientVersion() {
  const r = await run(['version'], null, { timeout: 8000 });
  const m = /version 1\.0\.(\d+)/.exec(String(r.stdout));
  return m ? Number(m[1]) : null;
}

module.exports = { run, spawn: spawnAdb, devices, devicesInfo, serverVersion, clientVersion };

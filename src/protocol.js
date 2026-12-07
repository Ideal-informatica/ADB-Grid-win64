'use strict';
// Protocolo do scrcpy (v2+): stream de vídeo (com metadados) e mensagens de controle.
const { EventEmitter } = require('events');

const ACTION = { down: 0, up: 1, move: 2 };
const POINTER_ID_MOUSE = 0xffffffffffffffffn;

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const fp16 = (v) => clamp(Math.round((v / 16) * 32768), -32768, 32767); // scroll

// INJECT_TOUCH_EVENT (32 bytes)
function touchMsg(action, x, y, w, h) {
  const a = ACTION[action];
  const b = Buffer.alloc(32);
  b.writeUInt8(2, 0);
  b.writeUInt8(a, 1);
  b.writeBigUInt64BE(POINTER_ID_MOUSE, 2);
  b.writeInt32BE(x, 10);
  b.writeInt32BE(y, 14);
  b.writeUInt16BE(w, 18);
  b.writeUInt16BE(h, 20);
  b.writeUInt16BE(a === ACTION.up ? 0 : 0xffff, 22);    // pressão 0..1
  b.writeUInt32BE(a === ACTION.move ? 0 : 1, 24);       // action button (primário)
  b.writeUInt32BE(a === ACTION.up ? 0 : 1, 28);         // botões pressionados
  return b;
}

// INJECT_KEYCODE (14 bytes): action 0=down 1=up
function keyMsg(action, keycode, repeat = 0, meta = 0) {
  const b = Buffer.alloc(14);
  b.writeUInt8(0, 0);
  b.writeUInt8(action, 1);
  b.writeUInt32BE(keycode, 2);
  b.writeUInt32BE(repeat, 6);
  b.writeUInt32BE(meta, 10);
  return b;
}

// INJECT_TEXT: 1B tipo | 4B tamanho | UTF-8 (o servidor aceita até 300 caracteres)
function textMsgs(text) {
  const chars = [...text];
  const out = [];
  for (let i = 0; i < chars.length; i += 300) {
    const t = Buffer.from(chars.slice(i, i + 300).join(''), 'utf8');
    const b = Buffer.alloc(5 + t.length);
    b.writeUInt8(1, 0);
    b.writeUInt32BE(t.length, 1);
    t.copy(b, 5);
    out.push(b);
  }
  return out;
}

// SET_CLIPBOARD: 1B tipo | 8B sequência (0 = sem confirmação) | 1B colar | 4B tamanho | UTF-8
function clipboardMsg(text, paste) {
  const t = Buffer.from([...String(text)].slice(0, 60000).join(''), 'utf8');
  const b = Buffer.alloc(14 + t.length);
  b.writeUInt8(9, 0);
  b.writeBigUInt64BE(0n, 1);
  b.writeUInt8(paste ? 1 : 0, 9);
  b.writeUInt32BE(t.length, 10);
  t.copy(b, 14);
  return b;
}

// BACK_OR_SCREEN_ON (2 bytes): voltar, ou acordar a tela se estiver apagada
function backOrScreenOn(action) {
  return Buffer.from([4, action]);
}

// GET_CLIPBOARD (2 bytes): copyKey 0 = só ler, 1 = pressiona COPY antes, 2 = pressiona CUT antes
function getClipboardMsg(copyKey) {
  return Buffer.from([8, copyKey]);
}

// INJECT_SCROLL_EVENT (21 bytes)
function scrollMsg(x, y, w, h, hscroll, vscroll) {
  const b = Buffer.alloc(21);
  b.writeUInt8(3, 0);
  b.writeInt32BE(x, 1);
  b.writeInt32BE(y, 5);
  b.writeUInt16BE(w, 9);
  b.writeUInt16BE(h, 11);
  b.writeInt16BE(fp16(hscroll), 13);
  b.writeInt16BE(fp16(vscroll), 15);
  return b;
}

// Stream de vídeo do scrcpy v5 (depois do byte "dummy"):
//   64B nome do aparelho | 4B id do codec | N x [12B cabeçalho (+ payload)]
// Cabeçalho: se o bit 63 for 1 é "sessão" (flags 4B, largura 4B, altura 4B, sem payload);
// senão: 8B (bit 62 = config, bit 61 = quadro-chave, resto = pts) + 4B tamanho + payload.
class VideoParser extends EventEmitter {
  constructor() {
    super();
    this.buf = Buffer.alloc(0);
    this.state = 'name';
    this.size = 0;
    this.flags = { config: false, key: false, pts: 0 };
  }

  push(chunk) {
    this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : chunk;
    for (;;) {
      const b = this.buf;
      if (this.state === 'name') {
        if (b.length < 64) return;
        this.name = b.subarray(0, 64).toString('utf8').replace(/\0+$/, '');
        this.buf = b.subarray(64);
        this.state = 'codec';
      } else if (this.state === 'codec') {
        if (b.length < 4) return;
        this.emit('meta', { name: this.name, codec: b.readUInt32BE(0) }); // 0 = desativado, 1 = erro
        this.buf = b.subarray(4);
        this.state = 'header';
      } else if (this.state === 'header') {
        if (b.length < 12) return;
        const hi = b.readUInt32BE(0);
        if (hi & 0x80000000) {
          this.emit('session', { width: b.readUInt32BE(4), height: b.readUInt32BE(8) });
          this.buf = b.subarray(12);
          continue;
        }
        this.flags = {
          config: (hi & 0x40000000) !== 0,
          key: (hi & 0x20000000) !== 0,
          pts: Number(b.readBigUInt64BE(0) & 0x1fffffffffffffffn),
        };
        this.size = b.readUInt32BE(8);
        this.buf = b.subarray(12);
        this.state = 'payload';
      } else {
        if (b.length < this.size) return;
        // new Uint8Array(view) COPIA os bytes; evita serializar o buffer acumulado inteiro no IPC
        this.emit('packet', { ...this.flags, data: new Uint8Array(b.subarray(0, this.size)) });
        this.buf = b.subarray(this.size);
        this.state = 'header';
      }
    }
  }
}

// Stream de áudio: 4B id do codec (0 = indisponível, 1 = erro; opus = 0x6f707573)
// | N x [12B: 8B (bit 62 = config, resto = pts) + 4B tamanho | payload]. O pacote de config é o OpusHead.
class AudioParser extends EventEmitter {
  constructor() {
    super();
    this.buf = Buffer.alloc(0);
    this.state = 'codec';
    this.size = 0;
    this.flags = { config: false, pts: 0 };
  }

  push(chunk) {
    this.buf = Buffer.concat([this.buf, chunk]);
    for (;;) {
      const b = this.buf;
      if (this.state === 'codec') {
        if (b.length < 4) return;
        this.emit('meta', { codec: b.readUInt32BE(0) });
        this.buf = b.subarray(4);
        this.state = 'header';
      } else if (this.state === 'header') {
        if (b.length < 12) return;
        this.flags = { config: (b.readUInt32BE(0) & 0x40000000) !== 0, pts: Number(b.readBigUInt64BE(0) & 0x1fffffffffffffffn) };
        this.size = b.readUInt32BE(8);
        this.buf = b.subarray(12);
        this.state = 'payload';
      } else {
        if (b.length < this.size) return;
        this.emit('packet', { ...this.flags, data: new Uint8Array(b.subarray(0, this.size)) });
        this.buf = b.subarray(this.size);
        this.state = 'header';
      }
    }
  }
}

// Mensagens que o aparelho envia no socket de controle (clipboard do Android -> PC)
class DeviceMessageParser extends EventEmitter {
  constructor() { super(); this.buf = Buffer.alloc(0); }

  push(chunk) {
    this.buf = Buffer.concat([this.buf, chunk]);
    for (;;) {
      const b = this.buf;
      if (!b.length) return;
      if (b[0] === 0) {                       // CLIPBOARD: 4B tamanho + texto UTF-8
        if (b.length < 5) return;
        const len = b.readUInt32BE(1);
        if (b.length < 5 + len) return;
        this.emit('clipboard', b.subarray(5, 5 + len).toString('utf8'));
        this.buf = b.subarray(5 + len);
      } else if (b[0] === 1) {                // ACK_CLIPBOARD: 8B sequência
        if (b.length < 9) return;
        this.buf = b.subarray(9);
      } else if (b[0] === 2) {                // UHID_OUTPUT: 2B id + 2B tamanho + dados
        if (b.length < 5) return;
        const size = b.readUInt16BE(3);
        if (b.length < 5 + size) return;
        this.buf = b.subarray(5 + size);
      } else {                                // desconhecida: descarta
        this.buf = Buffer.alloc(0);
        return;
      }
    }
  }
}

module.exports = { touchMsg, keyMsg, textMsgs, clipboardMsg, getClipboardMsg, scrollMsg, backOrScreenOn, VideoParser, AudioParser, DeviceMessageParser };

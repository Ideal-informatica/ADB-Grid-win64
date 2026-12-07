'use strict';
const assert = require('assert');
const { touchMsg, keyMsg, textMsgs, clipboardMsg, getClipboardMsg, scrollMsg, backOrScreenOn, VideoParser, AudioParser, DeviceMessageParser } = require('../src/protocol');

// tamanhos fixos das mensagens de controle
assert.strictEqual(touchMsg('down', 10, 20, 720, 1600).length, 32);
assert.strictEqual(keyMsg(0, 4).length, 14);
assert.strictEqual(scrollMsg(1, 2, 720, 1600, 0, -1).length, 21);
assert.deepStrictEqual([...backOrScreenOn(1)], [4, 1]);
assert.strictEqual(keyMsg(0, 29, 0, 0x3000).readUInt32BE(10), 0x3000);
const tm = textMsgs('olá')[0];
assert.strictEqual(tm[0], 1);
assert.strictEqual(tm.readUInt32BE(1), 4);               // "á" ocupa 2 bytes em UTF-8
assert.strictEqual(textMsgs('x'.repeat(650)).length, 3); // fatias de 300 caracteres
const cm = clipboardMsg('abc', true);
assert.strictEqual(cm[0], 9);
assert.strictEqual(cm[9], 1);
assert.strictEqual(cm.readUInt32BE(10), 3);
assert.strictEqual(cm.length, 17);

const t = touchMsg('move', 100, 200, 720, 1600);
assert.strictEqual(t[0], 2);
assert.strictEqual(t[1], 2);
assert.strictEqual(t.readInt32BE(10), 100);
assert.strictEqual(t.readInt32BE(14), 200);
assert.strictEqual(t.readUInt16BE(18), 720);
assert.strictEqual(t.readUInt16BE(22), 0xffff);

// stream de vídeo (formato v5.0.1) fatiado em pedaços de 7 bytes
const name = Buffer.alloc(64); name.write('Pixel 7');
const codec = Buffer.alloc(4); codec.writeUInt32BE(0x68323634, 0);
const session = Buffer.alloc(12); session.writeUInt32BE(0x80000000, 0); session.writeUInt32BE(720, 4); session.writeUInt32BE(1600, 8);
const pkt = (flagsHi, payload) => {
  const h = Buffer.alloc(12); h.writeUInt32BE(flagsHi, 0); h.writeUInt32BE(payload.length, 8);
  return Buffer.concat([h, Buffer.from(payload)]);
};
const stream = Buffer.concat([name, codec, session, pkt(0x40000000, [0, 0, 0, 1, 0x67]), pkt(0x20000000, [1, 2, 3]), pkt(0, [9]), session]);
const got = []; const sessions = []; let meta;
const p = new VideoParser();
p.on('meta', (m) => { meta = m; });
p.on('session', (s) => sessions.push(s));
p.on('packet', (x) => got.push(x));
for (let i = 0; i < stream.length; i += 7) p.push(stream.subarray(i, i + 7));

assert.strictEqual(meta.name, 'Pixel 7');
assert.strictEqual(meta.codec, 0x68323634);
assert.deepStrictEqual(sessions, [{ width: 720, height: 1600 }, { width: 720, height: 1600 }]);
assert.deepStrictEqual(got.map((x) => [x.config, x.key, x.data.length]), [[true, false, 5], [false, true, 3], [false, false, 1]]);
assert.deepStrictEqual([...getClipboardMsg(2)], [8, 2]);
const txt = Buffer.from('olá mundo', 'utf8');
const dm = Buffer.concat([Buffer.from([0]), Buffer.from([0, 0, 0, txt.length]), txt, Buffer.from([1, 0, 0, 0, 0, 0, 0, 0, 5]), Buffer.from([0]), Buffer.from([0, 0, 0, 1]), Buffer.from('x')]);
const clips = [];
const dp = new DeviceMessageParser();
dp.on('clipboard', (t) => clips.push(t));
for (let i = 0; i < dm.length; i += 3) dp.push(dm.subarray(i, i + 3));
assert.deepStrictEqual(clips, ['olá mundo', 'x']);
// áudio: codec + pacote de config + pacote normal, fatiado
const ah = (hi, n) => { const h = Buffer.alloc(12); h.writeUInt32BE(hi, 0); h.writeUInt32BE(n, 8); return h; };
const as = Buffer.concat([Buffer.from([0x6f, 0x70, 0x75, 0x73]), ah(0x40000000, 2), Buffer.from([1, 2]), ah(0, 3), Buffer.from([7, 8, 9])]);
const ap = new AudioParser(); const apk = []; let acodec;
ap.on('meta', (m) => { acodec = m.codec; });
ap.on('packet', (x) => apk.push([x.config, x.data.length]));
for (let i = 0; i < as.length; i += 5) ap.push(as.subarray(i, i + 5));
assert.strictEqual(acodec, 0x6f707573);
assert.deepStrictEqual(apk, [[true, 2], [false, 3]]);
console.log('protocol OK');

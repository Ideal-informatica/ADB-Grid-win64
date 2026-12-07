'use strict';
// Testa o cache de ícones por nome de pacote, com adb e electron simulados.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const Module = require('module');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'icons-'));
function buildZip(files) {
  const locals = []; const cds = []; let off = 0;
  for (const f of files) {
    const name = Buffer.from(f.name);
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt32LE(f.data.length, 18); lh.writeUInt32LE(f.data.length, 22); lh.writeUInt16LE(name.length, 26);
    const local = Buffer.concat([lh, name, f.data]);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt32LE(f.data.length, 20); ch.writeUInt32LE(f.data.length, 24); ch.writeUInt16LE(name.length, 28); ch.writeUInt32LE(off, 42);
    cds.push(Buffer.concat([ch, name])); locals.push(local); off += local.length;
  }
  const cd = Buffer.concat(cds);
  const eo = Buffer.alloc(22); eo.writeUInt32LE(0x06054b50, 0); eo.writeUInt16LE(files.length, 10); eo.writeUInt32LE(cd.length, 12); eo.writeUInt32LE(off, 16);
  return Buffer.concat([...locals, cd, eo]);
}
const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('icone'.repeat(30))]);
const apk = buildZip([{ name: 'classes.dex', data: Buffer.alloc(3000, 7) }, { name: 'res/mipmap-xxhdpi-v4/ic_launcher.png', data: png }]);

let calls = 0;
const stubAdb = { run: async (args) => {
  calls++;
  const cmd = args[1];
  if (cmd.startsWith('tail -c 393216')) return { code: 0, stdout: apk.subarray(Math.max(0, apk.length - 393216)) };
  const m = /tail -c \+(\d+) .* \| head -c (\d+)/.exec(cmd);
  return { code: 0, stdout: apk.subarray(Number(m[1]) - 1, Number(m[1]) - 1 + Number(m[2])) };
} };
const orig = Module._load;
Module._load = function (req, ...rest) {
  if (req === 'electron') return { app: { getPath: () => tmp } };
  if (req === './adb') return stubAdb;
  return orig.call(this, req, ...rest);
};
const { fetchIcon } = require('../src/icons');
const legacy = path.join(tmp, 'icon-cache', 'com.velho.app.png.none');   // marcador de falha da versão anterior
fs.mkdirSync(path.dirname(legacy), { recursive: true });
fs.writeFileSync(legacy, '');

(async () => {
  const a = await fetchIcon('APARELHO_A', 'com.foo.bar', '/data/app/~~x/com.foo.bar-1/base.apk');
  assert.ok(a && a.startsWith('data:image/png;base64,'));
  assert.ok(fs.existsSync(path.join(tmp, 'icon-cache', 'com.foo.bar.png')), 'arquivo deve ter o nome do pacote');
  assert.ok(!fs.existsSync(legacy), 'marcador antigo deve ser removido para tentar de novo');
  calls = 0;
  const b = await fetchIcon('APARELHO_B', 'com.foo.bar', '/outro/caminho/base.apk');      // outro aparelho, mesmo app
  assert.strictEqual(b, a);
  assert.strictEqual(calls, 0, 'o segundo aparelho não deve consultar o adb');
  assert.strictEqual(await fetchIcon('X', '../../etc/passwd', '/x'), null);
  assert.deepStrictEqual(fs.readdirSync(path.join(tmp, 'icon-cache')).sort(), ['VERSION', 'com.foo.bar.png']);
  console.log('icons OK');
})().catch((e) => { console.error(e); process.exit(1); });

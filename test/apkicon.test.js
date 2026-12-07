'use strict';
// Teste com APKs reais (opcional): define APK_FIXTURES=<pasta com .apk> ou usa /tmp/apks. Sem APKs, é ignorado.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');

const fixtures = process.env.APK_FIXTURES || '/tmp/apks';
const apks = fs.existsSync(fixtures) ? fs.readdirSync(fixtures).filter((f) => f.endsWith('.apk')) : [];
if (!apks.length) { console.log('apkicon: sem APKs de exemplo, ignorado'); process.exit(0); }

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'apkicon-'));
let current = null;
const stubAdb = { run: async (args) => {
  const cmd = args[1];
  if (cmd.startsWith('tail -c 393216')) return { code: 0, stdout: current.subarray(Math.max(0, current.length - 393216)) };
  const m = /tail -c \+(\d+) .* \| head -c (\d+)/.exec(cmd);
  return { code: 0, stdout: current.subarray(Number(m[1]) - 1, Number(m[1]) - 1 + Number(m[2])) };
} };
const orig = Module._load;
Module._load = function (req, ...rest) {
  if (req === 'electron') return { app: { getPath: () => tmp } };
  if (req === './adb') return stubAdb;
  return orig.call(this, req, ...rest);
};
const { fetchIcon } = require('../src/icons');

(async () => {
  for (const f of apks) {
    current = fs.readFileSync(path.join(fixtures, f));
    const pkg = 'test.' + f.replace(/[^A-Za-z0-9]/g, '').toLowerCase();
    const url = await fetchIcon('X', pkg, '/data/app/x/base.apk');
    assert.ok(url && /^data:image\/(png|svg\+xml|webp|jpeg);base64,/.test(url), `${f}: sem ícone`);
    const files = fs.readdirSync(path.join(tmp, 'icon-cache')).filter((n) => n.startsWith(pkg + '.'));
    assert.strictEqual(files.length, 1, `${f}: deve gerar 1 arquivo (${files})`);
    console.log('apkicon', f, '->', files[0], Math.round(Buffer.from(url.split(',')[1], 'base64').length / 1024) + ' KB');
  }
  console.log('apkicon OK');
})().catch((e) => { console.error(e); process.exit(1); });

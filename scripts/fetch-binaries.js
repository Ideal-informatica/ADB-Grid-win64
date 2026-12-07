// Baixa o scrcpy-server e o adb (do release oficial do scrcpy) para resources/.
// Uso: npm run fetch-bin [-- --platform win64|win32|winarm64|linux-x86_64|macos-aarch64|macos-x86_64]
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const V = '5.0.1';
const BASE = `https://github.com/Genymobile/scrcpy/releases/download/v${V}/`;
const OUT = path.join(__dirname, '..', 'resources');

function detect() {
  const { platform: p, arch: a } = process;
  if (p === 'win32') return a === 'arm64' ? 'winarm64' : a === 'ia32' ? 'win32' : 'win64';
  if (p === 'darwin') return a === 'arm64' ? 'macos-aarch64' : 'macos-x86_64';
  return 'linux-x86_64';
}
const i = process.argv.indexOf('--platform');
const target = i > 0 ? process.argv[i + 1] : detect();
const isWin = target.startsWith('win');
const archive = `scrcpy-${target}-v${V}.${isWin ? 'zip' : 'tar.gz'}`;

async function get(name) {
  const r = await fetch(BASE + name);
  if (!r.ok) throw new Error(`${name}: HTTP ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
}
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    e.isDirectory() ? walk(p, out) : out.push(p);
  }
  return out;
}

(async () => {
  const sums = Object.fromEntries((await get('SHA256SUMS.txt')).toString().split('\n')
    .map((l) => l.trim().split(/\s+/)).filter((p) => p.length === 2).map(([h, n]) => [n.replace(/^\*/, ''), h]));
  console.log('Baixando', archive);
  const buf = await get(archive);
  if (sums[archive] && sums[archive] !== sha(buf)) throw new Error(`SHA256 inválido: ${archive}`);

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'scrcpy-'));
  const file = path.join(tmp, archive);
  fs.writeFileSync(file, buf);
  try { execFileSync('tar', ['-xf', file, '-C', tmp]); }
  catch { execFileSync('unzip', ['-q', '-o', file, '-d', tmp]); }

  const top = fs.readdirSync(tmp, { withFileTypes: true }).find((e) => e.isDirectory());
  if (!top) throw new Error('pasta do scrcpy não encontrada no arquivo');
  const dest = path.join(OUT, 'scrcpy');
  for (const old of ['adb', 'scrcpy', 'scrcpy-server']) fs.rmSync(path.join(OUT, old), { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });
  fs.cpSync(path.join(tmp, top.name), dest, { recursive: true });

  const ext = isWin ? '.exe' : '';
  for (const f of ['adb' + ext, 'scrcpy' + ext, 'scrcpy-server']) {
    if (!fs.existsSync(path.join(dest, f))) throw new Error(`faltou ${f} no release`);
    fs.chmodSync(path.join(dest, f), 0o755);
  }
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log('Pronto: resources/scrcpy/', fs.readdirSync(dest).length, 'arquivos');
})().catch((e) => { console.error(e.message); process.exit(1); });

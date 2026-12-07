'use strict';
// Ícones dos apps, lidos direto do APK dentro do aparelho (sem baixar o APK inteiro):
//   1) diretório central do zip -> 2) AndroidManifest.xml + resources.arsc -> 3) ícone real (PNG/WebP ou adaptativo em SVG)
//   4) se algo falhar: heurística pelo nome do arquivo (ic_launcher.png etc.)
// Cache: <pacote>.<png|webp|jpg|svg> (ou <pacote>.none). Todos os aparelhos com o mesmo app reutilizam o arquivo.
const fs = require('fs');
const path = require('path');
const { app } = require('electron');
const adb = require('./adb');
const { shq } = require('./parsers');
const { findEocd, parseCentralDirectory, pickIcon, extractEntry, isPng } = require('./zipicon');
const { buildIcon } = require('./apkicon');

const CACHE_VERSION = '3';
const MAX_ARSC = 30 * 1024 * 1024;
const EXTS = ['png', 'svg', 'webp', 'jpg'];
const MIMES = { png: 'image/png', svg: 'image/svg+xml', webp: 'image/webp', jpg: 'image/jpeg' };
const SAFE = /^[A-Za-z0-9._]+$/;

const dir = () => path.join(app.getPath('userData'), 'icon-cache');
const dataUrl = (buf, ext) => `data:${MIMES[ext]};base64,${buf.toString('base64')}`;

let prepared = false;
function prepare() {                                      // versão nova do formato: descarta o cache antigo (e os ".none" que falharam)
  if (prepared) return;
  prepared = true;
  try {
    fs.mkdirSync(dir(), { recursive: true });
    const vf = path.join(dir(), 'VERSION');
    if (fs.existsSync(vf) && fs.readFileSync(vf, 'utf8') === CACHE_VERSION) return;
    for (const f of fs.readdirSync(dir())) fs.unlinkSync(path.join(dir(), f));
    fs.writeFileSync(vf, CACHE_VERSION);
  } catch {}
}

let active = 0;
const waiters = [];
async function limited(fn) {                              // no máximo 4 apps lidos ao mesmo tempo
  if (active >= 4) await new Promise((r) => waiters.push(r));
  active++;
  try { return await fn(); } finally { active--; const w = waiters.shift(); if (w) w(); }
}

async function readRange(serial, file, offset, len) {
  const r = await adb.run(['exec-out', `tail -c +${offset + 1} ${shq(file)} | head -c ${len}`], serial, { binary: true, timeout: 60000 });
  return r.code ? null : r.stdout;
}

async function extract(serial, apk, entry) {
  return extractEntry(await readRange(serial, apk, entry.lfh, 30 + 4700 + entry.csize), entry);
}

async function loadIcon(serial, apk) {                    // -> { ext, data } | null | undefined (undefined = erro de leitura, tentar depois)
  const tail = await adb.run(['exec-out', `tail -c 393216 ${shq(apk)}`], serial, { binary: true, timeout: 30000 });
  if (tail.code || !tail.stdout || !tail.stdout.length) return undefined;
  const eocd = findEocd(tail.stdout);
  if (!eocd) return null;
  const cd = eocd.pos >= eocd.cdSize ? tail.stdout.subarray(eocd.pos - eocd.cdSize, eocd.pos) : await readRange(serial, apk, eocd.cdOff, eocd.cdSize);
  if (!cd) return undefined;
  const entries = new Map(parseCentralDirectory(cd).map((e) => [e.name, e]));

  try {                                                   // caminho principal: manifest + resources.arsc
    const man = entries.get('AndroidManifest.xml');
    const res = entries.get('resources.arsc');
    if (man && res && res.csize <= MAX_ARSC) {
      const manifest = await extract(serial, apk, man);
      const arsc = await extract(serial, apk, res);
      if (manifest && arsc) {
        const icon = await buildIcon({
          manifest, arsc,
          readEntry: async (name) => { const e = entries.get(name); return e ? extract(serial, apk, e) : null; },
        });
        if (icon) return { ext: icon.mime === 'image/svg+xml' ? 'svg' : icon.mime === 'image/webp' ? 'webp' : icon.mime === 'image/jpeg' ? 'jpg' : 'png', data: icon.data };
      }
    }
  } catch { /* cai para a heurística */ }

  const pick = pickIcon([...entries.values()]);          // plano B: PNG com nome de ícone conhecido
  if (pick) {
    const png = await extract(serial, apk, pick);
    if (isPng(png)) return { ext: 'png', data: png };
  }
  return null;
}

async function fetchIcon(serial, pkg, apk) {
  if (!SAFE.test(pkg)) return null;
  prepare();
  const base = path.join(dir(), pkg);
  try {
    for (const ext of EXTS) if (fs.existsSync(`${base}.${ext}`)) return dataUrl(fs.readFileSync(`${base}.${ext}`), ext);
    if (fs.existsSync(`${base}.none`)) return null;
  } catch {}
  return limited(async () => {
    const found = await loadIcon(serial, apk);
    if (found === undefined) return null;                // erro de leitura: não grava nada, tenta de novo depois
    try {
      fs.mkdirSync(dir(), { recursive: true });
      if (found) fs.writeFileSync(`${base}.${found.ext}`, found.data); else fs.writeFileSync(`${base}.none`, '');
    } catch {}
    return found ? dataUrl(found.data, found.ext) : null;
  });
}

module.exports = { fetchIcon };

'use strict';
// Leitura parcial de um APK (zip): só o diretório central + o PNG do ícone, sem baixar o APK inteiro.
const zlib = require('zlib');

function findEocd(buf) {
  for (let i = buf.length - 22; i >= 0 && i >= buf.length - 65557; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) return { pos: i, cdSize: buf.readUInt32LE(i + 12), cdOff: buf.readUInt32LE(i + 16) };
  }
  return null;
}

function parseCentralDirectory(buf) {
  const out = [];
  let p = 0;
  while (p + 46 <= buf.length && buf.readUInt32LE(p) === 0x02014b50) {
    const nlen = buf.readUInt16LE(p + 28), elen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32);
    out.push({ method: buf.readUInt16LE(p + 10), csize: buf.readUInt32LE(p + 20), usize: buf.readUInt32LE(p + 24),
      lfh: buf.readUInt32LE(p + 42), name: buf.toString('utf8', p + 46, p + 46 + nlen) });
    p += 46 + nlen + elen + clen;
  }
  return out;
}

const DENSITY = { xxhdpi: 6, xhdpi: 5, xxxhdpi: 4, hdpi: 3, mdpi: 2, ldpi: 1, nodpi: 2 };

// Escolhe o PNG que mais parece o ícone do launcher (resource names ofuscados não são reconhecidos).
function pickIcon(entries) {
  let best = null;
  let bestScore = -1;
  for (const e of entries) {
    const m = /^res\/(mipmap|drawable)([^/]*)\/([^/]+)\.png$/i.exec(e.name);
    if (!m) continue;
    const base = m[3].toLowerCase();
    let s;
    if (/^(ic_launcher|icon|app_icon|ic_launcher_icon|launcher_icon|ic_app|appicon)$/.test(base)) s = 100;
    else if (/^ic_launcher(_round)?$/.test(base)) s = 90;
    else if (/^ic_launcher/.test(base) && !/background|monochrome|foreground/.test(base)) s = 80;
    else if (/^(ic_)?(app_)?(icon|logo)(_|$)/.test(base)) s = 50;
    else if (base === 'ic_launcher_foreground') s = 30;
    else continue;
    if (m[1].toLowerCase() === 'mipmap') s += 10;
    const d = /-(xxxhdpi|xxhdpi|xhdpi|hdpi|mdpi|ldpi|nodpi)/i.exec(m[2]);
    s += d ? DENSITY[d[1].toLowerCase()] : 2;
    if (e.usize > 300000) s -= 60;
    if (s > bestScore) { bestScore = s; best = e; }
  }
  return best;
}

// `raw` começa no cabeçalho local do arquivo (offset `lfh`)
function extractEntry(raw, entry) {
  if (!raw || raw.length < 30 || raw.readUInt32LE(0) !== 0x04034b50) return null;
  const start = 30 + raw.readUInt16LE(26) + raw.readUInt16LE(28);
  const data = raw.subarray(start, start + entry.csize);
  if (data.length < entry.csize) return null;
  if (entry.method === 0) return data;
  if (entry.method === 8) { try { return zlib.inflateRawSync(data); } catch { return null; } }
  return null;
}

const isPng = (b) => b && b.length > 8 && b.readUInt32BE(0) === 0x89504e47;

module.exports = { findEocd, parseCentralDirectory, pickIcon, extractEntry, isPng };

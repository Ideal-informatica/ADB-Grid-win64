'use strict';
// Lê a orientação e a miniatura embutida (EXIF) de um JPEG: bastam os primeiros ~256 KB do arquivo.
function parseTiff(buf, base) {
  const le = buf.toString('latin1', base, base + 2) === 'II';
  const r16 = (o) => (le ? buf.readUInt16LE(o) : buf.readUInt16BE(o));
  const r32 = (o) => (le ? buf.readUInt32LE(o) : buf.readUInt32BE(o));
  const readIfd = (off, cb) => {
    if (off < 0 || off + 2 > buf.length) return 0;
    const n = r16(off);
    for (let i = 0; i < n; i++) {
      const e = off + 2 + i * 12;
      if (e + 12 > buf.length) return 0;
      cb(r16(e), e + 8);
    }
    const nx = off + 2 + n * 12;
    return nx + 4 <= buf.length ? r32(nx) : 0;
  };
  let orientation = 0;
  let thumb = null;
  const next = readIfd(base + r32(base + 4), (tag, v) => { if (tag === 0x0112) orientation = r16(v); });
  if (next) {
    let off = 0;
    let len = 0;
    readIfd(base + next, (tag, v) => { if (tag === 0x0201) off = r32(v); if (tag === 0x0202) len = r32(v); });
    if (off && len && base + off + len <= buf.length) {
      const t = buf.subarray(base + off, base + off + len);
      if (t[0] === 0xff && t[1] === 0xd8) thumb = t;
    }
  }
  return { orientation, thumb };
}

function exifInfo(buf) {
  if (!buf || buf.length < 12 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let p = 2;
  while (p + 4 <= buf.length && buf[p] === 0xff) {
    const marker = buf[p + 1];
    if (marker === 0xda) break;
    const len = buf.readUInt16BE(p + 2);
    if (marker === 0xe1 && buf.toString('latin1', p + 4, p + 10) === 'Exif\0\0') {
      try { return parseTiff(buf, p + 10); } catch { return { orientation: 0, thumb: null }; }
    }
    p += 2 + len;
  }
  return { orientation: 0, thumb: null };
}

// orientação EXIF -> graus no sentido horário (espelhamentos são ignorados)
const rotationOf = (o) => ({ 3: 180, 4: 180, 6: 90, 5: 90, 8: 270, 7: 270 }[o] || 0);

module.exports = { exifInfo, rotationOf };

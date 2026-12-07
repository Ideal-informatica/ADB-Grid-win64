'use strict';
const assert = require('assert');
const zlib = require('zlib');
const { findEocd, parseCentralDirectory, pickIcon, extractEntry, isPng } = require('../src/zipicon');
const { parseAppLabels } = require('../src/parsers');

// monta um zip mínimo (um arquivo "stored", outro "deflate")
function buildZip(files) {
  const locals = []; const cds = []; let off = 0;
  for (const f of files) {
    const name = Buffer.from(f.name);
    const comp = f.deflate ? zlib.deflateRawSync(f.data) : f.data;
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(f.deflate ? 8 : 0, 8);
    lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(f.data.length, 22); lh.writeUInt16LE(name.length, 26); lh.writeUInt16LE(5, 28);
    const local = Buffer.concat([lh, name, Buffer.alloc(5), comp]);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(f.deflate ? 8 : 0, 10);
    ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(f.data.length, 24); ch.writeUInt16LE(name.length, 28); ch.writeUInt32LE(off, 42);
    cds.push(Buffer.concat([ch, name])); locals.push(local); off += local.length;
  }
  const cd = Buffer.concat(cds);
  const eo = Buffer.alloc(22); eo.writeUInt32LE(0x06054b50, 0); eo.writeUInt16LE(files.length, 10); eo.writeUInt32LE(cd.length, 12); eo.writeUInt32LE(off, 16);
  return Buffer.concat([...locals, cd, eo]);
}
const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('conteudo-do-icone'.repeat(20))]);
const zip = buildZip([
  { name: 'classes.dex', data: Buffer.alloc(5000, 1) },
  { name: 'res/mipmap-hdpi-v4/ic_launcher.png', data: Buffer.from('pequeno') },
  { name: 'res/mipmap-xxhdpi-v4/ic_launcher.png', data: png, deflate: true },
  { name: 'res/mipmap-xxhdpi-v4/ic_launcher_foreground.png', data: Buffer.from('fg') },
]);
const eocd = findEocd(zip.subarray(zip.length - 200));
assert.ok(eocd);
const entries = parseCentralDirectory(zip.subarray(zip.length - 200 + eocd.pos - eocd.cdSize, zip.length - 200 + eocd.pos));
assert.strictEqual(entries.length, 4);
const best = pickIcon(entries);
assert.strictEqual(best.name, 'res/mipmap-xxhdpi-v4/ic_launcher.png');
const out = extractEntry(zip.subarray(best.lfh), best);
assert.ok(isPng(out) && out.equals(png));
assert.strictEqual(pickIcon([{ name: 'res/ab.png', usize: 10 }]), null);

const labels = parseAppLabels(`[server] INFO: List of apps:
 * Calculadora                   com.android.calculator2
 - WhatsApp                      com.whatsapp
 - Um nome bem longo que passa de trinta caracteres
                                 com.exemplo.longo
 - Telegram X                    org.thunderdog.challegram`);
assert.strictEqual(labels.get('com.android.calculator2'), 'Calculadora');
assert.strictEqual(labels.get('com.whatsapp'), 'WhatsApp');
assert.strictEqual(labels.get('com.exemplo.longo'), 'Um nome bem longo que passa de trinta caracteres');
assert.strictEqual(labels.get('org.thunderdog.challegram'), 'Telegram X');
console.log('zipicon OK');

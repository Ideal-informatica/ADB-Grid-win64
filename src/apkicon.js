'use strict';
// Descobre o ícone real de um app a partir do AndroidManifest.xml e do resources.arsc do APK
// (XML binário + tabela de recursos). Ícones raster são devolvidos como estão; ícones adaptativos
// (adaptive-icon com fundo/frente em cor, imagem ou vector drawable) são compostos em um SVG.

// ---------------------------------------------------------------- pool de strings
class StringPool {
  constructor(buf, p) {
    this.buf = buf;
    this.n = buf.readUInt32LE(p + 8);
    this.utf8 = (buf.readUInt32LE(p + 16) & 0x100) !== 0;
    this.start = p + buf.readUInt32LE(p + 20);
    this.offs = p + buf.readUInt16LE(p + 2);
    this.cache = new Map();
  }

  get(i) {
    if (i < 0 || i >= this.n) return null;
    if (this.cache.has(i)) return this.cache.get(i);
    const b = this.buf;
    let o = this.start + b.readUInt32LE(this.offs + 4 * i);
    let s;
    if (this.utf8) {
      let len = b[o++];
      if (len & 0x80) len = ((len & 0x7f) << 8) | b[o++];
      let blen = b[o++];
      if (blen & 0x80) blen = ((blen & 0x7f) << 8) | b[o++];
      s = b.toString('utf8', o, o + blen);
    } else {
      let len = b.readUInt16LE(o);
      o += 2;
      if (len & 0x8000) { len = ((len & 0x7fff) << 16) | b.readUInt16LE(o); o += 2; }
      s = b.toString('utf16le', o, o + len * 2);
    }
    this.cache.set(i, s);
    return s;
  }
}

// ---------------------------------------------------------------- XML binário (AXML)
function parseAxml(buf) {
  let strings = null;
  const root = { name: '#root', attrs: [], children: [] };
  const stack = [root];
  let p = buf.readUInt16LE(2);
  while (p + 8 <= buf.length) {
    const type = buf.readUInt16LE(p);
    const size = buf.readUInt32LE(p + 4);
    if (size < 8) break;
    if (type === 0x0001) strings = new StringPool(buf, p);
    else if (type === 0x0102 && strings) {
      const ext = p + 16;
      const name = buf.readInt32LE(ext + 4);
      const attrStart = buf.readUInt16LE(ext + 8);
      const attrSize = buf.readUInt16LE(ext + 10);
      const count = buf.readUInt16LE(ext + 12);
      const attrs = [];
      for (let i = 0; i < count; i++) {
        const a = ext + attrStart + i * attrSize;
        const rawIdx = buf.readInt32LE(a + 8);
        attrs.push({ name: strings.get(buf.readInt32LE(a + 4)), raw: rawIdx >= 0 ? strings.get(rawIdx) : null, type: buf[a + 15], data: buf.readUInt32LE(a + 16) });
      }
      const el = { name: strings.get(name), attrs, children: [] };
      stack[stack.length - 1].children.push(el);
      stack.push(el);
    } else if (type === 0x0103 && stack.length > 1) stack.pop();
    p += size;
  }
  return root.children[0] || null;
}

const attrOf = (el, name) => el.attrs.find((a) => a.name === name);
const T = { REF: 0x01, STR: 0x03, FLOAT: 0x04, DIM: 0x05, FRAC: 0x06, INT: 0x10, HEX: 0x11, BOOL: 0x12 };
const isColor = (t) => t >= 0x1c && t <= 0x1f;

function floatOf(a, dflt = null) {
  if (!a) return dflt;
  if (a.type === T.FLOAT) { const b = Buffer.alloc(4); b.writeUInt32LE(a.data); return b.readFloatLE(0); }
  if (a.type === T.INT || a.type === T.HEX) return a.data | 0;
  if (a.type === T.STR && a.raw !== null && !Number.isNaN(Number(a.raw))) return Number(a.raw);
  if (a.type === T.DIM || a.type === T.FRAC) return complexOf(a.data);
  return dflt;
}
const RADIX = [1 / 256, 1 / 32768, 1 / 8388608, 1 / 2147483648];
function complexOf(data) { return ((data & 0xffffff00) | 0) * RADIX[(data >> 4) & 3]; }

function cssColor(type, d) {                // -> { color: 'rgb(r,g,b)', opacity }
  let a = 255;
  let r;
  let g;
  let b;
  if (type === 0x1c) { a = (d >>> 24) & 255; r = (d >>> 16) & 255; g = (d >>> 8) & 255; b = d & 255; }
  else if (type === 0x1d) { r = (d >>> 16) & 255; g = (d >>> 8) & 255; b = d & 255; }
  else if (type === 0x1e) { a = ((d >>> 12) & 15) * 17; r = ((d >>> 8) & 15) * 17; g = ((d >>> 4) & 15) * 17; b = (d & 15) * 17; }
  else { r = ((d >>> 8) & 15) * 17; g = ((d >>> 4) & 15) * 17; b = (d & 15) * 17; }
  return { color: `rgb(${r},${g},${b})`, opacity: a / 255 };
}

// ---------------------------------------------------------------- tabela de recursos (resources.arsc)
class Arsc {
  constructor(buf) {
    this.buf = buf;
    this.pool = null;
    this.pkgs = new Map();
    const end = Math.min(buf.length, buf.readUInt32LE(4));
    let p = buf.readUInt16LE(2);
    while (p + 8 <= end) {
      const type = buf.readUInt16LE(p);
      const size = buf.readUInt32LE(p + 4);
      if (size < 8) break;
      if (type === 0x0001 && !this.pool) this.pool = new StringPool(buf, p);
      else if (type === 0x0200) this._package(p, size);
      p += size;
    }
  }

  _package(p, size) {
    const b = this.buf;
    const types = this.pkgs.get(b.readUInt32LE(p + 8)) || new Map();
    this.pkgs.set(b.readUInt32LE(p + 8), types);
    let q = p + b.readUInt16LE(p + 2);
    const end = p + size;
    while (q + 8 <= end) {
      const type = b.readUInt16LE(q);
      const s = b.readUInt32LE(q + 4);
      if (s < 8) break;
      if (type === 0x0201) { const id = b[q + 8]; if (!types.has(id)) types.set(id, []); types.get(id).push(q); }
      q += s;
    }
  }

  _entry(q, entry) {
    const b = this.buf;
    const flags = b[q + 9];
    const count = b.readUInt32LE(q + 12);
    const start = b.readUInt32LE(q + 16);
    const offs = q + b.readUInt16LE(q + 2);
    let off;
    if (flags & 0x01) {                                     // esparso: pares (índice, offset/4)
      off = -1;
      for (let i = 0; i < count; i++) if (b.readUInt16LE(offs + 4 * i) === entry) { off = b.readUInt16LE(offs + 4 * i + 2) * 4; break; }
      if (off < 0) return null;
    } else if (flags & 0x02) {                              // offsets de 16 bits
      if (entry >= count) return null;
      const o = b.readUInt16LE(offs + 2 * entry);
      if (o === 0xffff) return null;
      off = o * 4;
    } else {
      if (entry >= count) return null;
      off = b.readUInt32LE(offs + 4 * entry);
      if (off === 0xffffffff) return null;
    }
    const e = q + start + off;
    if (b.readUInt16LE(e + 2) & 0x0001) return null;        // entrada complexa (map): não usada para ícones
    const c = q + 20;
    const csize = b.readUInt32LE(c);
    return { type: b[e + 11], data: b.readUInt32LE(e + 12), density: csize >= 16 ? b.readUInt16LE(c + 14) : 0,
      sdk: csize >= 28 ? b.readUInt16LE(c + 24) : 0, lang: csize >= 12 ? b.readUInt16LE(c + 8) : 0 };
  }

  // todas as configurações de um recurso (segue referências)
  candidates(id, depth = 0) {
    const pk = this.pkgs.get(id >>> 24);
    if (!pk) return [];
    const out = [];
    for (const q of pk.get((id >>> 16) & 0xff) || []) {
      const e = this._entry(q, id & 0xffff);
      if (!e) continue;
      if (e.type === T.REF && depth < 6) out.push(...this.candidates(e.data, depth + 1));
      else out.push(e);
    }
    return out;
  }

  path(c) { return c.type === T.STR && this.pool ? this.pool.get(c.data) : null; }
}

// ---------------------------------------------------------------- ícone do manifest
function findIconIds(manifest) {
  const root = parseAxml(manifest);
  const ids = { app: null, launcher: null };
  if (!root) return ids;
  const idOf = (el) => { const a = attrOf(el, 'icon'); return a && a.type === T.REF ? a.data : null; };
  const isLauncher = (el) => {
    const walk = (n) => (n.name === 'category' && (attrOf(n, 'name') || {}).raw === 'android.intent.category.LAUNCHER') || n.children.some(walk);
    return walk(el);
  };
  const visit = (n) => {
    if (n.name === 'application') ids.app = idOf(n);
    if ((n.name === 'activity' || n.name === 'activity-alias') && !ids.launcher && idOf(n) && isLauncher(n)) ids.launcher = idOf(n);
    n.children.forEach(visit);
  };
  visit(root);
  return ids;
}

// ---------------------------------------------------------------- drawables -> SVG (coordenadas 0..108)
const MIME = { png: 'image/png', webp: 'image/webp', jpg: 'image/jpeg', jpeg: 'image/jpeg' };
const extOf = (p) => ((/\.(\w+)$/.exec(p) || [])[1] || '').toLowerCase();
const num = (v) => (Math.round(v * 1000) / 1000);
const DENS = { 480: 6, 640: 5, 320: 4, 240: 3, 160: 2, 0: 2, 65535: 2, 120: 1, 213: 3 };

function pickRaster(arsc, cands) {
  return cands.map((c) => ({ c, path: arsc.path(c) })).filter((x) => x.path && MIME[extOf(x.path)])
    .sort((a, b) => ((DENS[b.c.density] || 1) - (b.c.lang ? 1 : 0)) - ((DENS[a.c.density] || 1) - (a.c.lang ? 1 : 0)))
    .map((x) => x.path);
}
function pickXml(arsc, cands) {
  return cands.map((c) => ({ c, path: arsc.path(c) })).filter((x) => x.path && extOf(x.path) === 'xml')
    .sort((a, b) => (b.c.density === 0xfffe) - (a.c.density === 0xfffe) || b.c.sdk - a.c.sdk).map((x) => x.path);
}

// cores do framework Android (android:color/...) que ícones usam e que não estão no resources.arsc do app
const FRAMEWORK_COLORS = { 0x0106000a: [170, 170, 170, 255], 0x0106000b: [255, 255, 255, 255], 0x0106000c: [0, 0, 0, 255], 0x0106000d: [0, 0, 0, 0],
  0x01060000: [0, 0, 0, 255], 0x01060001: [255, 255, 255, 255] };
function frameworkColor(id) {
  const c = FRAMEWORK_COLORS[id];
  return c ? { color: `rgb(${c[0]},${c[1]},${c[2]})`, opacity: c[3] / 255 } : null;
}

class Renderer {
  constructor({ arsc, readEntry }) { this.arsc = arsc; this.readEntry = readEntry; this.uid = 0; this.defs = []; this.depth = 0; }

  colorAttr(a) {                                            // cor literal ou @color/xxx
    if (!a) return null;
    if (isColor(a.type)) return cssColor(a.type, a.data);
    if (a.type === T.REF) {
      const fw = frameworkColor(a.data);
      if (fw) return fw;
      const c = this.arsc.candidates(a.data).find((x) => isColor(x.type));
      return c ? cssColor(c.type, c.data) : null;
    }
    return null;
  }

  async image(path) {
    const data = await this.readEntry(path);
    if (!data) return null;
    const uri = `data:${MIME[extOf(path)]};base64,${data.toString('base64')}`;
    return `<image width="108" height="108" preserveAspectRatio="none" href="${uri}" xlink:href="${uri}"/>`;
  }

  // atributo "drawable"/"src" (referência ou cor) -> fragmento SVG
  async fromAttr(a) {
    if (!a) return null;
    if (isColor(a.type)) { const c = cssColor(a.type, a.data); return `<rect width="108" height="108" fill="${c.color}" fill-opacity="${num(c.opacity)}"/>`; }
    if (a.type !== T.REF) return null;
    const fw = frameworkColor(a.data);
    if (fw) return `<rect width="108" height="108" fill="${fw.color}" fill-opacity="${num(fw.opacity)}"/>`;
    const cands = this.arsc.candidates(a.data);
    const col = cands.find((x) => isColor(x.type));
    if (col) { const c = cssColor(col.type, col.data); return `<rect width="108" height="108" fill="${c.color}" fill-opacity="${num(c.opacity)}"/>`; }
    for (const p of pickRaster(this.arsc, cands)) { const img = await this.image(p); if (img) return img; }
    for (const p of pickXml(this.arsc, cands)) {
      if (this.depth > 4) break;
      const xml = await this.readEntry(p);
      const node = xml && parseAxml(xml);
      if (!node) continue;
      this.depth++;
      const out = await this.fromNode(node);
      this.depth--;
      if (out) return out;
    }
    return null;
  }

  async fromNode(n) {
    if (n.name === 'vector') return this.vector(n);
    if (n.name === 'bitmap') return this.fromAttr(attrOf(n, 'src'));
    if (n.name === 'inset') return this.inset(n);
    if (n.name === 'layer-list') {
      let out = '';
      for (const item of n.children.filter((c) => c.name === 'item')) {
        const inner = item.children[0];
        out += (await (inner ? this.fromNode(inner) : this.fromAttr(attrOf(item, 'drawable')))) || '';
      }
      return out || null;
    }
    if (n.name === 'shape') return this.shape(n);
    return null;
  }

  // <shape> com <solid> ou <gradient>: vira um retângulo que cobre a camada inteira
  shape(n) {
    const rect = (fill, op = 1) => `<rect width="108" height="108" fill="${fill}" fill-opacity="${num(op)}"/>`;
    const solid = n.children.find((c) => c.name === 'solid');
    if (solid) { const c = this.colorAttr(attrOf(solid, 'color')); return c ? rect(c.color, c.opacity) : null; }
    const g = n.children.find((c) => c.name === 'gradient');
    if (!g) return null;
    const stops = [['startColor', 0], ['centerColor', 0.5], ['endColor', 1]].map(([k, off]) => ({ off, c: this.colorAttr(attrOf(g, k)) })).filter((x) => x.c)
      .map((x) => `<stop offset="${x.off}" stop-color="${x.c.color}" stop-opacity="${num(x.c.opacity)}"/>`).join('');
    if (!stops) return null;
    const id = `s${++this.uid}`;
    if (floatOf(attrOf(g, 'type'), 0) === 1) this.defs.push(`<radialGradient id="${id}" cx="0.5" cy="0.5" r="0.5">${stops}</radialGradient>`);
    else {
      const V = { 0: [0, 0, 1, 0], 45: [0, 1, 1, 0], 90: [0, 1, 0, 0], 135: [1, 1, 0, 0], 180: [1, 0, 0, 0], 225: [1, 0, 0, 1], 270: [0, 0, 0, 1], 315: [0, 0, 1, 1] };
      const [x1, y1, x2, y2] = V[(((Math.round(floatOf(attrOf(g, 'angle'), 0) / 45) * 45) % 360) + 360) % 360] || V[0];
      this.defs.push(`<linearGradient id="${id}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}">${stops}</linearGradient>`);
    }
    return rect(`url(#${id})`);
  }

  async inset(n) {
    const child = n.children[0];
    const inner = await (child ? this.fromNode(child) : this.fromAttr(attrOf(n, 'drawable')));
    if (!inner) return null;
    const side = (name) => {
      const a = attrOf(n, name) || attrOf(n, 'inset');
      if (!a) return 0;
      if (a.type === T.FRAC) return complexOf(a.data);
      if (a.type === T.DIM) return complexOf(a.data) / 108;
      return 0;
    };
    const l = side('insetLeft');
    const t = side('insetTop');
    const r = side('insetRight');
    const b = side('insetBottom');
    return `<g transform="translate(${num(108 * l)} ${num(108 * t)}) scale(${num(1 - l - r)} ${num(1 - t - b)})">${inner}</g>`;
  }

  gradient(el) {                                            // <gradient> -> id de um <linear|radial>Gradient
    const g = el.children.find((c) => c.name === 'gradient');
    if (!g) return null;
    const id = `g${++this.uid}`;
    const type = floatOf(attrOf(g, 'type'), 0);
    const items = g.children.filter((c) => c.name === 'item').map((c) => ({ off: floatOf(attrOf(c, 'offset'), 0), col: this.colorAttr(attrOf(c, 'color')) })).filter((x) => x.col);
    if (!items.length) {
      const s = this.colorAttr(attrOf(g, 'startColor'));
      const m = this.colorAttr(attrOf(g, 'centerColor'));
      const e = this.colorAttr(attrOf(g, 'endColor'));
      if (s) items.push({ off: 0, col: s });
      if (m) items.push({ off: 0.5, col: m });
      if (e) items.push({ off: 1, col: e });
    }
    if (!items.length) return null;
    const stops = items.map((i) => `<stop offset="${num(i.off)}" stop-color="${i.col.color}" stop-opacity="${num(i.col.opacity)}"/>`).join('');
    const f = (n, d = 0) => num(floatOf(attrOf(g, n), d));
    if (type === 1) this.defs.push(`<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${f('centerX')}" cy="${f('centerY')}" r="${f('gradientRadius', 50)}">${stops}</radialGradient>`);
    else if (type === 2) return { solid: items[0].col };    // sweep: usa a primeira cor
    else this.defs.push(`<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${f('startX')}" y1="${f('startY')}" x2="${f('endX')}" y2="${f('endY')}">${stops}</linearGradient>`);
    return { id };
  }

  paint(el, attr, alphaAttr) {                              // -> { value, opacity }
    const a = attrOf(el, attr);
    const opacity = floatOf(attrOf(el, alphaAttr), 1);
    if (a) { const c = this.colorAttr(a); if (c) return { value: c.color, opacity: opacity * c.opacity }; }
    const child = el.children.find((c) => c.name === 'attr' && ((attrOf(c, 'name') || {}).raw || '').endsWith(attr));
    if (child) {
      const g = this.gradient(child);
      if (g && g.solid) return { value: g.solid.color, opacity: opacity * g.solid.opacity };
      if (g) return { value: `url(#${g.id})`, opacity };
    }
    return null;
  }

  vector(v) {
    const vw = floatOf(attrOf(v, 'viewportWidth'));
    const vh = floatOf(attrOf(v, 'viewportHeight'));
    if (!vw || !vh) return null;
    const render = (nodes) => {
      let out = '';
      let open = 0;
      for (const n of nodes) {
        if (n.name === 'clip-path') {
          const d = (attrOf(n, 'pathData') || {}).raw;
          if (d) { const id = `c${++this.uid}`; this.defs.push(`<clipPath id="${id}"><path d="${d}"/></clipPath>`); out += `<g clip-path="url(#${id})">`; open++; }
        } else if (n.name === 'group') {
          const px = floatOf(attrOf(n, 'pivotX'), 0);
          const py = floatOf(attrOf(n, 'pivotY'), 0);
          const tr = `translate(${num(floatOf(attrOf(n, 'translateX'), 0))} ${num(floatOf(attrOf(n, 'translateY'), 0))}) translate(${num(px)} ${num(py)}) rotate(${num(floatOf(attrOf(n, 'rotation'), 0))}) scale(${num(floatOf(attrOf(n, 'scaleX'), 1))} ${num(floatOf(attrOf(n, 'scaleY'), 1))}) translate(${num(-px)} ${num(-py)})`;
          out += `<g transform="${tr}">${render(n.children)}</g>`;
        } else if (n.name === 'path') {
          const d = (attrOf(n, 'pathData') || {}).raw;
          if (!d) continue;
          const fill = this.paint(n, 'fillColor', 'fillAlpha');
          const stroke = this.paint(n, 'strokeColor', 'strokeAlpha');
          let s = `<path d="${d}" fill="${fill ? fill.value : 'none'}"`;
          if (fill && fill.opacity < 1) s += ` fill-opacity="${num(fill.opacity)}"`;
          if (floatOf(attrOf(n, 'fillType'), 0) === 1) s += ' fill-rule="evenodd"';
          if (stroke) {
            s += ` stroke="${stroke.value}" stroke-width="${num(floatOf(attrOf(n, 'strokeWidth'), 0))}"`;
            if (stroke.opacity < 1) s += ` stroke-opacity="${num(stroke.opacity)}"`;
            s += ` stroke-linecap="${['butt', 'round', 'square'][floatOf(attrOf(n, 'strokeLineCap'), 0)] || 'butt'}"`;
            s += ` stroke-linejoin="${['miter', 'round', 'bevel'][floatOf(attrOf(n, 'strokeLineJoin'), 0)] || 'miter'}"`;
          }
          out += `${s}/>`;
        }
      }
      return out + '</g>'.repeat(open);
    };
    const alpha = floatOf(attrOf(v, 'alpha'), 1);
    return `<svg x="0" y="0" width="108" height="108" viewBox="0 0 ${num(vw)} ${num(vh)}" preserveAspectRatio="none"${alpha < 1 ? ` opacity="${num(alpha)}"` : ''}>${render(v.children)}</svg>`;
  }

  async layer(el) {                                         // <background>/<foreground> do adaptive-icon
    if (!el) return null;
    const nested = el.children.find((c) => c.name !== 'attr');
    return nested ? this.fromNode(nested) : this.fromAttr(attrOf(el, 'drawable'));
  }
}

// adaptativo: só a zona segura central (72 de 108) com cantos arredondados; ícone vector simples: a área inteira
const wrap = (defs, inner, adaptive) => {
  const [o, w, rx] = adaptive ? [18, 72, 16] : [0, 108, 24];
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="${o} ${o} ${w} ${w}" width="96" height="96"><defs>${defs.join('')}<clipPath id="m"><rect x="${o}" y="${o}" width="${w}" height="${w}" rx="${rx}"/></clipPath></defs><g clip-path="url(#m)">${inner}</g></svg>`;
};

// ---------------------------------------------------------------- API
// ctx: { manifest: Buffer, arsc: Buffer, readEntry: async (caminho) => Buffer | null }
// -> { mime, data: Buffer } (raster) | { mime: 'image/svg+xml', data } (composto) | null
async function buildIcon({ manifest, arsc: arscBuf, readEntry, skipRaster = false }) {
  const ids = findIconIds(manifest);
  const iconId = ids.launcher || ids.app;
  if (!iconId) return null;
  const arsc = new Arsc(arscBuf);
  const cands = arsc.candidates(iconId);

  for (const p of skipRaster ? [] : pickRaster(arsc, cands)) {   // 1) PNG/WebP direto (qualquer nome, inclusive ofuscado)
    const data = await readEntry(p);
    if (data) return { mime: MIME[extOf(p)], data };
  }
  for (const p of pickXml(arsc, cands)) {                   // 2) ícone adaptativo / vector
    const xml = await readEntry(p);
    const root = xml && parseAxml(xml);
    if (!root) continue;
    const r = new Renderer({ arsc, readEntry });
    let inner = null;
    const adaptive = root.name === 'adaptive-icon';
    if (adaptive) {
      const bg = await r.layer(root.children.find((c) => c.name === 'background'));
      const fg = await r.layer(root.children.find((c) => c.name === 'foreground'));
      if (fg) inner = (bg || '') + fg;
    } else {
      inner = await r.fromNode(root);
    }
    if (inner) return { mime: 'image/svg+xml', data: Buffer.from(wrap(r.defs, inner, adaptive)) };
  }
  return null;
}

module.exports = { buildIcon, parseAxml, Arsc, findIconIds, StringPool };

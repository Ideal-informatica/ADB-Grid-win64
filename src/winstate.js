'use strict';
// Lembra posição, tamanho e estado (maximizada) da janela entre execuções.
const fs = require('fs');

const MIN_W = 700;
const MIN_H = 500;

function overlap(a, b) {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return { w, h };
}

// Usa a posição salva só se a janela ainda aparece em algum monitor (o monitor pode ter sido desligado)
function fitBounds(saved, workAreas, def = { width: 1400, height: 900 }) {
  const out = { width: def.width, height: def.height };
  if (!saved) return out;
  if (Number.isFinite(saved.width) && saved.width >= MIN_W) out.width = Math.round(saved.width);
  if (Number.isFinite(saved.height) && saved.height >= MIN_H) out.height = Math.round(saved.height);
  if (Number.isFinite(saved.x) && Number.isFinite(saved.y)) {
    const box = { x: saved.x, y: saved.y, width: out.width, height: out.height };
    if (workAreas.some((a) => { const o = overlap(a, box); return o.w >= 120 && o.h >= 60; })) { out.x = Math.round(saved.x); out.y = Math.round(saved.y); }
  }
  return out;
}

function load(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}
function save(file, state) {
  try { fs.writeFileSync(file, JSON.stringify(state)); } catch {}
}

module.exports = { fitBounds, load, save };

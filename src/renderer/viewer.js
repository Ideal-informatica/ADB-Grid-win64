'use strict';
// Visualizador de fotos do aparelho: zoom (roda), arrastar, girar, anterior/próxima, ajustar e 100%.
const vw = { serial: '', items: [], index: 0, scale: 1, tx: 0, ty: 0, rot: 0, cache: new Map(), token: 0 };
const vImg = $('vImg');
const vStage = $('vStage');
const vOpen = () => !$('viewer').hidden;

function vLayout() { vImg.style.transform = `translate(${vw.tx}px, ${vw.ty}px) rotate(${vw.rot}deg) scale(${vw.scale})`; }
function vFit() {
  const swap = vw.rot % 180 !== 0;
  const iw = swap ? vImg.naturalHeight : vImg.naturalWidth;
  const ih = swap ? vImg.naturalWidth : vImg.naturalHeight;
  if (!iw || !ih) return;
  vw.scale = Math.min(vStage.clientWidth / iw, vStage.clientHeight / ih, 1);
  vw.tx = vw.ty = 0;
  vLayout();
}
function vZoom(k, cx = 0, cy = 0) {                       // zoom em torno de um ponto (relativo ao centro da área)
  const ns = Math.max(0.05, Math.min(vw.scale * k, 20));
  k = ns / vw.scale;
  vw.tx = cx - (cx - vw.tx) * k;
  vw.ty = cy - (cy - vw.ty) * k;
  vw.scale = ns;
  vLayout();
}

async function vFetch(item) {
  if (vw.cache.has(item.path)) return { url: vw.cache.get(item.path) };
  const r = await api.fsPreview(vw.serial, item.path);
  if (!r || r.error) return { error: (r && r.error) || 'falha ao abrir a imagem' };
  const url = URL.createObjectURL(new Blob([r.bytes], { type: r.mime }));
  vw.cache.set(item.path, url);
  while (vw.cache.size > 6) {                              // guarda só as últimas 6 na memória
    const [oldKey, oldUrl] = vw.cache.entries().next().value;
    if (oldKey === item.path) break;
    URL.revokeObjectURL(oldUrl);
    vw.cache.delete(oldKey);
  }
  return { url };
}

async function vShow(i) {
  const n = vw.items.length;
  vw.index = ((i % n) + n) % n;
  const item = vw.items[vw.index];
  const token = ++vw.token;
  $('vTitle').textContent = item.name;
  $('vCount').textContent = `  ${vw.index + 1} / ${n}`;
  $('vInfo').textContent = 'Carregando...';
  const r = await vFetch(item);
  if (token !== vw.token) return;
  if (r.error) { $('vInfo').textContent = r.error; vImg.removeAttribute('src'); return; }
  vw.rot = 0;
  vImg.onload = () => { vFit(); $('vInfo').textContent = `${vImg.naturalWidth}×${vImg.naturalHeight} px · ${human(item.size)}`; };
  vImg.src = r.url;
  if (n > 1) vFetch(vw.items[(vw.index + 1) % n]);         // pré-carrega a próxima
}

function openViewer(serial, items, index) {
  if (!items.length) return;
  vw.serial = serial;
  vw.items = items;
  $('viewer').hidden = false;
  vShow(index);
}
function closeViewer() {
  $('viewer').hidden = true;
  vw.token++;
  vImg.removeAttribute('src');
  vw.cache.forEach((u) => URL.revokeObjectURL(u));
  vw.cache.clear();
}

$('vClose').addEventListener('click', closeViewer);
$('vPrev').addEventListener('click', () => vShow(vw.index - 1));
$('vNext').addEventListener('click', () => vShow(vw.index + 1));
$('vZoomIn').addEventListener('click', () => vZoom(1.25));
$('vZoomOut').addEventListener('click', () => vZoom(0.8));
$('vFit').addEventListener('click', vFit);
$('v100').addEventListener('click', () => { vw.scale = 1; vw.tx = vw.ty = 0; vLayout(); });
$('vRot').addEventListener('click', () => { vw.rot = (vw.rot + 90) % 360; vFit(); });
$('vDl').addEventListener('click', () => api.fsPull(vw.serial, [vw.items[vw.index].path]));
vImg.addEventListener('dblclick', () => { if (vw.scale < 1) { vw.scale = 1; vw.tx = vw.ty = 0; vLayout(); } else vFit(); });

vStage.addEventListener('wheel', (ev) => {
  ev.preventDefault();
  const r = vStage.getBoundingClientRect();
  vZoom(ev.deltaY < 0 ? 1.15 : 1 / 1.15, ev.clientX - (r.left + r.width / 2), ev.clientY - (r.top + r.height / 2));
}, { passive: false });
let vDrag = null;
vStage.addEventListener('pointerdown', (ev) => { if (ev.button === 0) { vDrag = { x: ev.clientX, y: ev.clientY, tx: vw.tx, ty: vw.ty }; vStage.setPointerCapture(ev.pointerId); } });
vStage.addEventListener('pointermove', (ev) => { if (vDrag) { vw.tx = vDrag.tx + ev.clientX - vDrag.x; vw.ty = vDrag.ty + ev.clientY - vDrag.y; vLayout(); } });
vStage.addEventListener('pointerup', () => { vDrag = null; });
vStage.addEventListener('pointercancel', () => { vDrag = null; });
window.addEventListener('resize', () => { if (vOpen()) vFit(); });

window.addEventListener('keydown', (e) => {                // captura: o visualizador tem prioridade enquanto aberto
  if (!vOpen()) return;
  const k = e.key;
  const map = { Escape: closeViewer, ArrowLeft: () => vShow(vw.index - 1), ArrowRight: () => vShow(vw.index + 1),
    '+': () => vZoom(1.25), '=': () => vZoom(1.25), '-': () => vZoom(0.8), '0': vFit,
    '1': () => { vw.scale = 1; vw.tx = vw.ty = 0; vLayout(); }, r: () => { vw.rot = (vw.rot + 90) % 360; vFit(); }, R: () => { vw.rot = (vw.rot + 90) % 360; vFit(); } };
  if (map[k]) { e.preventDefault(); e.stopPropagation(); map[k](); }
}, true);

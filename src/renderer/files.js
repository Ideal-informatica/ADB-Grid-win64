'use strict';
// Aba Arquivos: lista ou miniaturas, visualizador de fotos, baixar/enviar/renomear/excluir e menu de clique direito.
const fsx = { serial: '', path: '/sdcard/', entries: [], sel: new Set(), rows: new Map(), order: [], last: null, mode: 'list' };
try { fsx.mode = localStorage.getItem('fsMode') === 'grid' ? 'grid' : 'list'; } catch {}

const IMG_RE = /\.(jpe?g|png|webp|gif|bmp)$/i;
const isImage = (e) => e.type === 'f' && IMG_RE.test(e.name);
const human = (n) => {
  if (n == null) return '';
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
  return (i ? n.toFixed(1) : String(n)) + ' ' + u[i];
};
const selPaths = () => [...fsx.sel].map((n) => fsx.path + n);

// ---- miniaturas (só dos itens que aparecem na tela)
const thumbCache = new Map();
const thumbPending = new Set();
const thumbBoxes = new Map();                       // elemento -> entrada
function rotateUrl(url, deg) {
  return new Promise((resolve) => {
    const im = new Image();
    im.onload = () => {
      const c = document.createElement('canvas');
      const side = deg % 180 !== 0;
      c.width = side ? im.height : im.width;
      c.height = side ? im.width : im.height;
      const x = c.getContext('2d');
      x.translate(c.width / 2, c.height / 2);
      x.rotate((deg * Math.PI) / 180);
      x.drawImage(im, -im.width / 2, -im.height / 2);
      resolve(c.toDataURL('image/jpeg', 0.85));
    };
    im.onerror = () => resolve(url);
    im.src = url;
  });
}
async function loadThumb(e, box) {
  const serial = fsx.serial;
  const p = fsx.path + e.name;
  const key = `${serial}|${p}|${e.size}|${e.date}`;
  let url = thumbCache.get(key);
  if (url === undefined) {
    if (thumbPending.has(key)) return;
    thumbPending.add(key);
    const r = await api.fsThumb(serial, p, e.size, e.date);
    thumbPending.delete(key);
    url = r ? (r.rot ? await rotateUrl(r.url, r.rot) : r.url) : null;
    thumbCache.set(key, url);
  }
  if (url) { box.textContent = ''; box.append(h('img', { src: url, draggable: false })); }
}
const tio = new IntersectionObserver((entries) => {
  for (const en of entries) {
    if (!en.isIntersecting) continue;
    tio.unobserve(en.target);
    const e = thumbBoxes.get(en.target);
    if (e) loadThumb(e, en.target);
  }
}, { root: $('fsWrap'), rootMargin: '200px' });

// ---- navegação
function filesActivate() {
  const s = currentDevice;
  if (s !== fsx.serial) { fsx.serial = s; fsList(s ? (loadLast()[s] || '/sdcard/') : null, true); }
  else if (s && !fsx.entries.length) fsList(fsx.path);
  if (!s) $('fsInfo').textContent = 'Nenhum aparelho conectado';
}

// última pasta aberta, por aparelho (a pasta pode não existir mais: nesse caso volta para /sdcard/)
const loadLast = () => { try { return JSON.parse(localStorage.getItem('fsLast') || '{}'); } catch { return {}; } };
const saveLast = (serial, p) => { try { localStorage.setItem('fsLast', JSON.stringify({ ...loadLast(), [serial]: p })); } catch {} };

async function fsList(p, restoring = false) {
  if (!fsx.serial || !p) { fsx.entries = []; renderFiles(); return; }
  $('fsInfo').textContent = 'Carregando...';
  const r = await api.fsList(fsx.serial, p);
  if (!r || r.error) {
    if (restoring && p !== '/sdcard/') return fsList('/sdcard/');
    $('fsInfo').textContent = (r && r.error) || 'erro ao listar';
    log(`[${fsx.serial}] ${(r && r.error) || 'erro ao listar'}`);
    return;
  }
  saveLast(fsx.serial, r.path);
  fsx.path = r.path;
  fsx.entries = r.entries;
  fsx.sel.clear();
  fsx.last = null;
  $('fsPath').value = r.path;
  renderFiles();
}

function syncSel() {
  fsx.rows.forEach(({ el, chk }, name) => { const on = fsx.sel.has(name); el.classList.toggle('sel', on); if (chk) chk.checked = on; });
  $('fsInfo').textContent = `${fsx.entries.length} item(ns) — ${fsx.sel.size} selecionado(s)`;
}

function selectEntry(ev, name) {
  if (ev.shiftKey && fsx.last && fsx.order.includes(fsx.last)) {
    const [i, j] = [fsx.order.indexOf(fsx.last), fsx.order.indexOf(name)].sort((a, b) => a - b);
    fsx.sel = new Set(ev.ctrlKey || ev.metaKey ? [...fsx.sel, ...fsx.order.slice(i, j + 1)] : fsx.order.slice(i, j + 1));
  } else if (ev.ctrlKey || ev.metaKey) {
    fsx.sel.has(name) ? fsx.sel.delete(name) : fsx.sel.add(name);
    fsx.last = name;
  } else {
    fsx.sel = new Set([name]);
    fsx.last = name;
  }
  syncSel();                                         // atualiza no lugar para o duplo clique funcionar
}

function openEntry(e) {
  if (e.type !== 'f') return fsList(fsx.path + e.name + '/');
  if (isImage(e)) openFileViewer(e.name);
}
function openFileViewer(name) {
  const imgs = fsx.order.map((n) => fsx.entries.find((x) => x.name === n)).filter(isImage);
  const idx = imgs.findIndex((x) => x.name === name);
  if (idx < 0) return;
  openViewer(fsx.serial, imgs.map((x) => ({ name: x.name, path: fsx.path + x.name, size: x.size })), idx);
}

function renderFiles() {
  const grid = fsx.mode === 'grid';
  $('fsTable').hidden = grid;
  $('fsGrid').hidden = !grid;
  $('fsViewList').classList.toggle('on', !grid);
  $('fsViewThumbs').classList.toggle('on', grid);
  const box = grid ? $('fsGrid') : $('fsBody');
  tio.disconnect();
  thumbBoxes.clear();
  $('fsGrid').textContent = '';                      // limpa os dois: nada fica sobrando do outro modo
  $('fsBody').textContent = '';
  fsx.rows.clear();
  const list = [...fsx.entries].sort((a, b) =>
    (a.type === 'd' ? 0 : 1) - (b.type === 'd' ? 0 : 1) || a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  fsx.order = list.map((e) => e.name);
  for (const e of list) {
    const emoji = e.type === 'd' ? '📁' : e.type === 'l' ? '🔗' : '📄';
    let el;
    let chk = null;
    let icon;
    if (grid) {
      icon = h('div', { class: 'fthumb' }, emoji);
      el = h('div', { class: 'ftile', title: e.name }, icon, h('div', { class: 'fname' }, e.name), h('div', { class: 'fsub' }, e.type === 'd' ? '' : human(e.size)));
    } else {
      chk = h('input', { type: 'checkbox' });
      icon = h('div', { class: 'ficon' }, emoji);
      el = h('tr', {}, h('td', {}, chk), h('td', {}, icon),
        h('td', { class: 'name' }, e.target ? `${e.name} → ${e.target}` : e.name),
        h('td', { class: 'num' }, e.type === 'd' ? '' : human(e.size)), h('td', {}, e.date), h('td', { class: 'mono' }, e.perms));
      chk.addEventListener('click', (ev) => { ev.stopPropagation(); fsx.sel.has(e.name) ? fsx.sel.delete(e.name) : fsx.sel.add(e.name); fsx.last = e.name; syncSel(); });
    }
    el.addEventListener('click', (ev) => selectEntry(ev, e.name));
    el.addEventListener('dblclick', () => openEntry(e));
    el.addEventListener('contextmenu', (ev) => { ev.stopPropagation(); fileMenu(ev, e); });
    fsx.rows.set(e.name, { el, chk });
    box.appendChild(el);
    if (isImage(e)) { thumbBoxes.set(icon, e); tio.observe(icon); }          // miniatura no ícone (lista) ou no quadro (miniaturas)
  }
  syncSel();
}

// ---- ações
const needDev = () => { if (!fsx.serial) log('Escolha um aparelho na barra superior.'); return !!fsx.serial; };
const doPull = async () => {
  if (!needDev() || !fsx.sel.size) return log('Selecione arquivos ou pastas para baixar.');
  await api.fsPull(fsx.serial, selPaths());
};
const doPush = async () => {
  if (!needDev()) return;
  if (await api.fsPushDialog(fsx.serial, fsx.path)) fsList(fsx.path);
};
const doMkdir = async () => {
  if (!needDev()) return;
  const name = await askText('Nome da nova pasta');
  if (!name || name.includes('/')) return;
  await api.fsMkdir(fsx.serial, fsx.path + name);
  fsList(fsx.path);
};
const doRename = async () => {
  if (!needDev() || fsx.sel.size !== 1) return log('Selecione um único item para renomear.');
  const old = [...fsx.sel][0];
  const name = await askText('Novo nome', old);
  if (!name || name === old || name.includes('/')) return;
  await api.fsRename(fsx.serial, fsx.path + old, fsx.path + name);
  fsList(fsx.path);
};
const doDelete = async () => {
  if (!needDev() || !fsx.sel.size) return log('Selecione itens para excluir.');
  if (await api.fsDelete(fsx.serial, selPaths())) fsList(fsx.path);
};
const setFsMode = (m) => { fsx.mode = m; try { localStorage.setItem('fsMode', m); } catch {} renderFiles(); };

$('fsUp').addEventListener('click', () => fsList(fsx.path.replace(/[^/]+\/$/, '') || '/'));
$('fsGo').addEventListener('click', () => fsList($('fsPath').value));
$('fsPath').addEventListener('keydown', (e) => { if (e.key === 'Enter') fsList($('fsPath').value); });
$('fsRefresh').addEventListener('click', () => fsList(fsx.path));
$('fsViewList').addEventListener('click', () => setFsMode('list'));
$('fsViewThumbs').addEventListener('click', () => setFsMode('grid'));
document.querySelectorAll('#filesView .quick button').forEach((b) => b.addEventListener('click', () => fsList(b.dataset.p)));
$('fsAll').addEventListener('change', (e) => { fsx.sel = e.target.checked ? new Set(fsx.entries.map((x) => x.name)) : new Set(); syncSel(); });
$('fsPull').addEventListener('click', doPull);
$('fsPush').addEventListener('click', doPush);
$('fsMkdir').addEventListener('click', doMkdir);
$('fsRename').addEventListener('click', doRename);
$('fsDelete').addEventListener('click', doDelete);

// ---- propriedades (pasta/arquivos selecionados; sem seleção = a pasta aberta)
async function doProps(useFolder) {
  if (!needDev()) return;
  const paths = useFolder || !fsx.sel.size ? [fsx.path] : selPaths();
  showProps(paths.length === 1 ? paths[0] : `${paths.length} itens`, () => api.fsProps(fsx.serial, paths));
}

// ---- menu de contexto
const copyText = (t) => navigator.clipboard.writeText(t);
function fileMenu(ev, entry) {
  if (entry && !fsx.sel.has(entry.name)) { fsx.sel = new Set([entry.name]); fsx.last = entry.name; syncSel(); }
  const n = fsx.sel.size;
  const one = n === 1 ? fsx.entries.find((x) => x.name === [...fsx.sel][0]) : null;
  const items = [];
  if (entry) {
    items.push({ label: 'Abrir', fn: () => fsList(fsx.path + one.name + '/'), disabled: !one || one.type === 'f' });
    items.push({ label: 'Visualizar foto', fn: () => openFileViewer(one.name), disabled: !one || !isImage(one) });
    items.push({ label: 'Abrir no PC', fn: () => api.fsOpen(fsx.serial, fsx.path + one.name), disabled: !one || one.type === 'd' });
    items.push({ sep: true });
    items.push({ label: 'Baixar para o PC', fn: doPull });
  }
  items.push({ label: 'Enviar arquivos para esta pasta...', fn: doPush });
  items.push({ label: 'Nova pasta', fn: doMkdir });
  if (entry) {
    items.push({ label: 'Renomear', fn: doRename, disabled: n !== 1 });
    items.push({ label: 'Excluir', fn: doDelete });
    items.push({ sep: true });
    items.push({ label: 'Copiar caminho', fn: () => copyText(selPaths().join('\n')) });
    items.push({ label: 'Propriedades', fn: () => doProps(false) });
  } else {
    items.push({ label: 'Selecionar tudo', fn: () => { fsx.sel = new Set(fsx.entries.map((x) => x.name)); syncSel(); } });
    items.push({ label: 'Copiar caminho da pasta', fn: () => copyText(fsx.path) });
    items.push({ label: 'Propriedades da pasta', fn: () => doProps(true) });
  }
  items.push({ sep: true });
  items.push({ label: fsx.mode === 'grid' ? 'Ver como lista' : 'Ver miniaturas', fn: () => setFsMode(fsx.mode === 'grid' ? 'list' : 'grid') });
  items.push({ label: 'Atualizar', fn: () => fsList(fsx.path) });
  showMenu(ev, items);
}
$('fsWrap').addEventListener('contextmenu', (ev) => { if (!ev.defaultPrevented) fileMenu(ev, null); });

// arrastar arquivos do PC para esta aba envia para a pasta aberta
async function filesDrop(paths) {
  if (!needDev()) return;
  await api.fsPush(fsx.serial, paths, fsx.path);
  fsList(fsx.path);
}

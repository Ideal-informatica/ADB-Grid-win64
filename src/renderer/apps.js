'use strict';
// Aba Apps (layout do Aya): grade de ícones com nome, filtro, "Pacote do Sistema", zoom, lista e menu de contexto.
const apx = { serial: '', apps: [], sel: new Set(), items: new Map(), order: [], last: null, size: 48, list: false, pending: new Set(),
  meta: {}, sizes: {}, dirSizes: {}, exact: false, sizesTried: new Set(), sizesLoading: false, metaFor: null, metaLoading: false, sort: { key: 'name', dir: 1 } };
const iconCache = new Map();                       // pacote -> dataURL (igual em todos os aparelhos)

const colorOf = (s) => { let x = 0; for (const c of s) x = (x * 31 + c.charCodeAt(0)) >>> 0; return `hsl(${x % 360} 45% 38%)`; };
const appName = (a) => a.label || a.pkg;

function appsActivate() {
  if (currentDevice !== apx.serial) { apx.serial = currentDevice; appsRefresh(); }
  if (!currentDevice) $('apCount').textContent = 'Nenhum aparelho conectado';
}

async function appsRefresh() {
  apx.sel.clear();
  if (!apx.serial) { apx.apps = []; renderApps(); return; }
  $('apCount').textContent = 'Carregando...';
  const r = await api.appList(apx.serial);
  if (!r || r.error) { $('apCount').textContent = ''; log(`[${apx.serial}] ${(r && r.error) || 'erro ao listar apps'}`); return; }
  apx.apps = r.apps;
  renderApps();
  if (apx.list) appsMeta();
}

function visibleApps() {
  const sys = $('apSystem').checked;
  const q = $('apSearch').value.trim().toLowerCase();
  return apx.apps.filter((a) => (sys || a.user) && (!q || appName(a).toLowerCase().includes(q) || a.pkg.toLowerCase().includes(q)))
    .sort((a, b) => appName(a).localeCompare(appName(b), undefined, { sensitivity: 'base' }));
}

const io = new IntersectionObserver((entries) => {      // só busca o ícone de quem aparece na tela
  for (const en of entries) {
    if (!en.isIntersecting) continue;
    io.unobserve(en.target);
    loadIcon(en.target.dataset.pkg);
  }
}, { root: $('apScroll'), rootMargin: '300px' });

function setIcon(pkg, url) {
  const it = apx.items.get(pkg);
  if (it && url) { it.icon.textContent = ''; it.icon.append(h('img', { src: url, draggable: false })); }
}
async function loadIcon(pkg) {
  const serial = apx.serial;
  const key = pkg;
  if (iconCache.has(key)) return setIcon(pkg, iconCache.get(key));
  if (apx.pending.has(key)) return;
  const app = apx.apps.find((a) => a.pkg === pkg);
  if (!app || !app.path) return;
  apx.pending.add(key);
  const url = await api.appIcon(serial, pkg, app.path);
  apx.pending.delete(key);
  if (url) iconCache.set(key, url);              // sem ícone reconhecível: mantém a letra colorida
  if (serial === apx.serial) setIcon(pkg, url);
}

function syncApps() {
  apx.items.forEach(({ el }, pkg) => el.classList.toggle('sel', apx.sel.has(pkg)));
  $('apCount').textContent = `${apx.items.size} pacotes${$('apSystem').checked ? ' totais' : ''} — ${apx.sel.size} selecionado(s)`;
}

function renderApps() {
  const box = $('apBox');
  io.disconnect();
  box.textContent = '';
  apx.items.clear();
  apx.order = [];
  box.style.setProperty('--ap', apx.size + 'px');
  box.className = apx.list ? 'aptablebox' : 'apgrid';
  if (apx.list) { renderAppTable(box); return; }
  for (const a of visibleApps()) {
    const name = appName(a);
    const icon = makeIcon(a);
    const el = h('div', { class: 'aptile' + (a.disabled ? ' off' : ''), title: `${name}\n${a.pkg}${a.disabled ? '\n(desativado)' : ''}` },
      icon, h('div', { class: 'apname' }, name), h('div', { class: 'appkg' }, a.pkg + (a.user ? '' : ' · sistema') + (a.disabled ? ' · desativado' : '')));
    bindApp(el, a);
    apx.items.set(a.pkg, { el, icon });
    apx.order.push(a.pkg);
    box.appendChild(el);
    io.observe(el);
  }
  syncApps();
}

// ---- modo detalhe: tabela com nome, pacote, instalação, uso e tamanho (clique no cabeçalho para ordenar)
const APP_COLS = [['name', 'Nome do app'], ['pkg', 'Nome do pacote'], ['installed', 'Data de instalação'], ['used', 'Data de uso'], ['size', 'Tamanho']];
const shortDate = (s) => (s ? s.slice(0, 16) : (apx.metaLoading ? '…' : '—'));
// Tamanhos em unidades decimais (1 MB = 1.000.000 bytes), como em Configurações › Apps do Android
function fmtSI(n) {
  if (n == null) return '';
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  let v = n;
  while (v >= 1000 && i < u.length - 1) { v /= 1000; i++; }
  const d = i === 0 ? 0 : v < 100 ? 2 : 0;
  return `${v.toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d })} ${u[i]}`;
}
function sizeOf(a) {                                      // total (app + dados) quando o aparelho informa; senão, só o app (aproximado)
  const s = apx.sizes[a.pkg];
  if (s) return s.total;
  const d = apx.dirSizes[a.path];
  return d != null ? d : null;
}
const sizeApprox = (a) => !apx.sizes[a.pkg] && apx.dirSizes[a.path] != null;
function sortKey(a, key) {
  const m = apx.meta[a.pkg] || {};
  if (key === 'name') return appName(a).toLowerCase();
  if (key === 'pkg') return a.pkg;
  if (key === 'installed') return m.installed || '';
  if (key === 'used') return m.lastUsed || '';
  return sizeOf(a);
}
function sortedApps() {
  const { key, dir } = apx.sort;
  return visibleApps().sort((a, b) => {
    const x = sortKey(a, key);
    const y = sortKey(b, key);
    const ex = x === '' || x === null;
    const ey = y === '' || y === null;
    if (ex !== ey) return ex ? 1 : -1;                     // sem dado vai sempre para o fim
    if (typeof x === 'number' && typeof y === 'number') return (x - y) * dir;
    return String(x).localeCompare(String(y), undefined, { sensitivity: 'base' }) * dir;
  });
}
function makeIcon(a) {
  const name = appName(a);
  const icon = h('div', { class: 'apicon' }, h('div', { class: 'avatar', textContent: (name.match(/[\p{L}\p{N}]/u) || ['?'])[0].toUpperCase() }));
  icon.firstChild.style.background = colorOf(a.pkg);
  return icon;
}
function bindApp(el, a) {
  el.dataset.pkg = a.pkg;
  el.addEventListener('click', (ev) => selectApp(ev, a.pkg));
  el.addEventListener('dblclick', () => { apx.sel = new Set([a.pkg]); syncApps(); act('launch')(); });
  el.addEventListener('contextmenu', (ev) => { ev.stopPropagation(); appMenu(ev, a.pkg); });
}
function renderAppTable(box) {
  const head = h('tr', {}, ...APP_COLS.map(([k, label]) => h('th', {
    class: 'sortable' + (k === 'size' ? ' num' : ''), title: 'Clique para ordenar',
    onclick: () => { apx.sort = { key: k, dir: apx.sort.key === k ? -apx.sort.dir : 1 }; renderApps(); },
  }, label + (apx.sort.key === k ? (apx.sort.dir > 0 ? ' ▲' : ' ▼') : ''))));
  const body = h('tbody');
  for (const a of sortedApps()) {
    const m = apx.meta[a.pkg] || {};
    const sz = sizeOf(a);
    const icon = makeIcon(a);
    const tr = h('tr', { class: a.disabled ? 'off' : '', title: `${appName(a)}\n${a.pkg}${a.disabled ? '\n(desativado)' : ''}` },
      h('td', { class: 'name' }, h('div', { class: 'apnamecell' }, icon, appName(a))),
      h('td', { class: 'mono' }, a.pkg),
      h('td', {}, shortDate(m.installed)),
      h('td', {}, shortDate(m.lastUsed)),
      h('td', { class: 'num', title: sizeApprox(a) ? 'Só o app (o aparelho não informou os dados do usuário)' : (apx.sizes[a.pkg] ? `App ${fmtSI(apx.sizes[a.pkg].app)} · Dados ${fmtSI(apx.sizes[a.pkg].user)} · Cache ${fmtSI(apx.sizes[a.pkg].cache)}` : '') },
        sz == null ? (apx.metaLoading || apx.sizesLoading ? '…' : '—') : (sizeApprox(a) ? '≈ ' : '') + fmtSI(sz)));
    bindApp(tr, a);
    apx.items.set(a.pkg, { el: tr, icon });
    apx.order.push(a.pkg);
    body.appendChild(tr);
    io.observe(tr);
  }
  box.append(h('table', { class: 'aptable' }, h('thead', {}, head), body));
  syncApps();
}

async function appsMeta() {                              // datas e tamanhos (uma leitura por aparelho; ⟳ atualiza)
  if (!apx.serial || apx.metaLoading) return;
  const serial = apx.serial;
  if (apx.metaFor !== serial) { apx.meta = {}; apx.sizes = {}; apx.dirSizes = {}; apx.exact = false; }
  apx.metaLoading = true;
  if (apx.list) renderApps();
  const r = await api.appMeta(serial, apx.apps.map((x) => x.path).filter(Boolean));
  apx.metaLoading = false;
  if (serial !== apx.serial) return;
  if (r && r.meta) {
    apx.meta = r.meta;
    apx.metaFor = serial;
    for (const [pkg, m] of Object.entries(r.meta)) if (m.sizes) apx.sizes[pkg] = m.sizes;
  }
  if (apx.list) renderApps();
  if (!Object.keys(apx.sizes).length && !apx.sizesTried.has(serial)) { apx.sizesTried.add(serial); appsSizes(); }
}

async function appsSizes() {                             // tamanhos como em Configurações › Apps (pode levar alguns segundos)
  const serial = apx.serial;
  if (!serial || apx.sizesLoading) return;
  apx.sizesLoading = true;
  if (apx.list) renderApps();
  const r = await api.appSizes(serial, apx.apps.map((x) => x.path).filter(Boolean));
  apx.sizesLoading = false;
  if (serial !== apx.serial || !r) return;
  if (r.exact) { apx.sizes = r.sizes; apx.exact = true; } else apx.dirSizes = r.apk || {};
  if (apx.list) renderApps();
}

function selectApp(ev, pkg) {
  if (ev.shiftKey && apx.last && apx.order.includes(apx.last)) {
    const [i, j] = [apx.order.indexOf(apx.last), apx.order.indexOf(pkg)].sort((x, y) => x - y);
    apx.sel = new Set(ev.ctrlKey || ev.metaKey ? [...apx.sel, ...apx.order.slice(i, j + 1)] : apx.order.slice(i, j + 1));
  } else if (ev.ctrlKey || ev.metaKey) {
    apx.sel.has(pkg) ? apx.sel.delete(pkg) : apx.sel.add(pkg);
    apx.last = pkg;
  } else {
    apx.sel = new Set([pkg]);
    apx.last = pkg;
    showInfo(pkg);
  }
  syncApps();
}

async function showInfo(pkg) {
  const el = $('apInfo');
  el.textContent = `${pkg} — carregando informações...`;
  const i = await api.appInfo(apx.serial, pkg);
  if (!i) { el.textContent = pkg; return; }
  el.textContent = `${pkg} — versão ${i.versionName || '?'} (código ${i.versionCode || '?'}) · targetSdk ${i.targetSdk || '?'} · instalado em ${i.installed || '?'} · atualizado em ${i.updated || '?'}`;
}

const chosen = () => apx.apps.filter((a) => apx.sel.has(a.pkg));
function act(action) {
  return async () => {
    const items = chosen().map((a) => ({ pkg: a.pkg, user: a.user }));
    if (!apx.serial) return log('Escolha um aparelho na barra superior.');
    if (!items.length) return log('Selecione ao menos um app.');
    if (await api.appAction(apx.serial, action, items) && ['uninstall', 'disable', 'enable'].includes(action)) appsRefresh();
  };
}
const backup = (withData) => async () => {
  if (!apx.serial || !apx.sel.size) return log('Selecione ao menos um app para o backup.');
  await api.appBackup(apx.serial, [...apx.sel], withData);
};
const installApk = async () => { if (apx.serial) { await api.install([apx.serial]); appsRefresh(); } };

// Propriedades do app (também usada pelo botão ℹ da barra de status): aparece no programa, não no celular
function showAppProps(serial, pkg) {
  if (!serial || !pkg) return;
  const app = apx.apps.find((x) => x.pkg === pkg);
  showProps(app ? appName(app) : pkg, async () => {
    const i = await api.appInfo(serial, pkg);
    if (!i) return { error: 'não foi possível ler as informações do app' };
    const m = (apx.metaFor === serial && apx.meta[pkg]) || {};
    const sz = app ? sizeOf(app) : null;
    const items = [];
    const add = (label, value) => { if (value !== '' && value != null) items.push({ label, value: String(value) }); };
    add('Nome', app && app.label);
    add('Pacote', pkg);
    add('Tipo', i.system ? 'Aplicativo do sistema' : 'Aplicativo do usuário');
    add('Versão', i.versionName ? `${i.versionName} (código ${i.versionCode})` : i.versionCode);
    add('SDK mínimo / alvo', i.minSdk || i.targetSdk ? `${i.minSdk || '?'} / ${i.targetSdk || '?'}` : '');
    add('Instalado em', i.installed);
    add('Atualizado em', i.updated);
    add('Último uso', m.lastUsed);
    const s = apx.sizes[pkg];
    if (s) {                                              // igual a Configurações › Apps › (app)
      add('Tamanho do app', fmtSI(s.app));
      add('Dados do usuário', fmtSI(s.user));
      add('Cache (memória temporária)', fmtSI(s.cache));
      add('Total', fmtSI(s.total));
    } else add('Tamanho do app (aprox.)', sz == null ? '' : fmtSI(sz));
    add('Instalador', i.installer);
    add('Estado', (i.state || '') + (i.stopped ? ' · parado' : ''));
    add('UID', i.uid);
    add('Arquitetura', i.abi);
    add('Permissões', i.requested ? `${i.requested} solicitadas, ${i.granted} concedidas` : '');
    add('Pasta do APK', i.codePath);
    add('Pasta de dados', i.dataDir);
    return { title: app ? appName(app) : pkg, items };
  });
}

function appMenu(ev, pkg) {
  if (pkg && !apx.sel.has(pkg)) { apx.sel = new Set([pkg]); apx.last = pkg; syncApps(); }
  const sel = chosen();
  const n = sel.length;
  const items = [];
  if (pkg) {
    items.push({ label: 'Abrir', fn: act('launch'), disabled: n !== 1 });
    items.push({ label: 'Forçar parada', fn: act('stop') });
    items.push({ label: 'Configurações do app', fn: act('settings'), disabled: n !== 1 });
    items.push({ sep: true });
    items.push({ label: 'Limpar dados', fn: act('clear') });
    items.push({ label: 'Desinstalar', fn: act('uninstall') });
    items.push({ label: 'Desativar', fn: act('disable'), disabled: !sel.some((a) => !a.disabled) });
    items.push({ label: 'Ativar', fn: act('enable'), disabled: !sel.some((a) => a.disabled) });
    items.push({ sep: true });
    items.push({ label: 'Backup do APK para o PC', fn: backup(false) });
    items.push({ label: 'Backup de dados (legado)', fn: backup(true) });
    items.push({ sep: true });
    items.push({ label: 'Copiar nome do pacote', fn: () => navigator.clipboard.writeText(sel.map((a) => a.pkg).join('\n')) });
    items.push({ label: 'Propriedades', fn: () => showAppProps(apx.serial, sel[0].pkg), disabled: n !== 1 });
    items.push({ sep: true });
  } else {
    items.push({ label: 'Selecionar tudo', fn: () => { apx.sel = new Set(apx.order); syncApps(); } });
  }
  items.push({ label: 'Instalar APK...', fn: installApk });
  items.push({ label: 'Atualizar lista', fn: appsRefresh });
  showMenu(ev, items);
}
$('apScroll').addEventListener('contextmenu', (ev) => { if (!ev.defaultPrevented) appMenu(ev, null); });

$('apSearch').addEventListener('input', () => { apx.sel.clear(); renderApps(); });
$('apSystem').addEventListener('change', () => { apx.sel.clear(); renderApps(); });
$('apRefresh').addEventListener('click', () => { apx.metaFor = null; apx.sizesTried.delete(apx.serial); appsRefresh(); });
$('apInstall').addEventListener('click', installApk);
$('apZoomIn').addEventListener('click', () => { apx.size = Math.min(96, apx.size + 8); $('apBox').style.setProperty('--ap', apx.size + 'px'); });
$('apZoomOut').addEventListener('click', () => { apx.size = Math.max(28, apx.size - 8); $('apBox').style.setProperty('--ap', apx.size + 'px'); });
const setMode = (list) => {
  apx.list = list;
  $('apGrid').classList.toggle('on', !list);
  $('apList').classList.toggle('on', list);
  renderApps();
  if (list && apx.metaFor !== apx.serial) appsMeta();
};
$('apGrid').addEventListener('click', () => setMode(false));
$('apList').addEventListener('click', () => setMode(true));
window.addEventListener('keydown', (e) => {         // Ctrl+A seleciona tudo na aba Apps
  if (document.body.classList.contains('tab-apps') && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a' && !/INPUT|SELECT/.test(e.target.tagName || '')) {
    e.preventDefault();
    apx.sel = new Set(apx.order);
    syncApps();
  }
});

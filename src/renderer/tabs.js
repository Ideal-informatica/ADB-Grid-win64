'use strict';
// Abas, lista de aparelhos compartilhada e pequenos utilitários de interface.
const TABS = ['grid', 'overview', 'files', 'apps', 'net', 'about'];
let devices = [];
let currentDevice = '';            // aparelho escolhido na barra superior: vale para todas as abas

function h(tag, props = {}, ...kids) {            // cria elementos sem innerHTML (nomes vêm do aparelho)
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') e.className = v;
    else e[k] = v;
  }
  for (const kid of kids) e.append(kid);
  return e;
}

function showTab(name) {
  TABS.forEach((t) => document.body.classList.toggle('tab-' + t, t === name));
  document.querySelectorAll('#tabs button[data-tab]').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
  if (typeof updateVisibility === 'function') updateVisibility();
  document.getElementById('ovView').hidden = name !== 'overview';
  document.getElementById('filesView').hidden = name !== 'files';
  document.getElementById('appsView').hidden = name !== 'apps';
  document.getElementById('netView').hidden = name !== 'net';
  document.getElementById('aboutView').hidden = name !== 'about';
  if (name === 'overview') overviewActivate();
  if (name === 'files') filesActivate();
  if (name === 'apps') appsActivate();
  if (name === 'net') netActivate();
  if (name === 'about') aboutActivate();
}
document.querySelectorAll('#tabs button[data-tab]').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab)));

// Troca o aparelho atual e atualiza a aba aberta
function setCurrentDevice(serial) {
  if (serial === currentDevice) return;
  currentDevice = serial;
  if (typeof markActiveTile === 'function') markActiveTile(serial);
  if (document.body.classList.contains('tab-overview')) overviewActivate();
  else if (document.body.classList.contains('tab-files')) filesActivate();
  else if (document.body.classList.contains('tab-apps')) appsActivate();
  else if (document.body.classList.contains('tab-net')) netActivate();
}

// Preenche um <select> com os aparelhos online e devolve o serial escolhido
function fillDevices(sel) {
  const cur = sel.value;
  sel.textContent = '';
  for (const d of devices) sel.append(h('option', { value: d.serial, textContent: `${d.model} (${d.serial})` }));
  if (devices.some((d) => d.serial === cur)) sel.value = cur;
  return sel.value || '';
}
api.onDevices((list) => { devices = list; });

// Janela de texto (o Electron não tem prompt())
function askText(title, value = '') {
  return new Promise((resolve) => {
    const d = document.getElementById('askDlg');
    const i = document.getElementById('askInput');
    document.getElementById('askTitle').textContent = title;
    i.value = value;
    d.returnValue = '';
    d.addEventListener('close', () => resolve(d.returnValue === 'ok' ? i.value.trim() : null), { once: true });
    d.showModal();
    i.focus();
    i.select();
  });
}

// Menu de contexto (clique do botão direito)
const ctxEl = document.getElementById('ctxMenu');
function hideMenu() { ctxEl.hidden = true; }
function showMenu(ev, items) {
  ev.preventDefault();
  ctxEl.textContent = '';
  for (const it of items) {
    if (it.sep) { ctxEl.append(h('div', { class: 'sep' })); continue; }
    const row = h('div', { class: 'item' + (it.disabled ? ' disabled' : '') }, it.label);
    if (!it.disabled) row.addEventListener('click', () => { hideMenu(); it.fn(); });
    ctxEl.append(row);
  }
  ctxEl.hidden = false;
  ctxEl.style.left = Math.max(2, Math.min(ev.clientX, window.innerWidth - ctxEl.offsetWidth - 4)) + 'px';
  ctxEl.style.top = Math.max(2, Math.min(ev.clientY, window.innerHeight - ctxEl.offsetHeight - 4)) + 'px';
}
window.addEventListener('click', hideMenu);
window.addEventListener('blur', hideMenu);
window.addEventListener('resize', hideMenu);
window.addEventListener('keydown', (e) => { if (e.key === 'Escape') hideMenu(); });
document.addEventListener('scroll', hideMenu, true);

// Ocultar / mostrar o log (lembra a escolha)
function setLogHidden(hide) {
  document.body.classList.toggle('log-hidden', hide);
  if (hide) { document.body.classList.remove('log-max'); const m = document.getElementById('logmax'); if (m) m.textContent = '⤢ Maximizar'; }
  try { localStorage.setItem('logHidden', hide ? '1' : '0'); } catch {}
}
const toggleLog = () => setLogHidden(!document.body.classList.contains('log-hidden'));
document.getElementById('logtoggle').addEventListener('click', toggleLog);
document.getElementById('loghide').addEventListener('click', () => setLogHidden(true));
window.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'l' && !e.shiftKey) { e.preventDefault(); toggleLog(); } });
try { if (localStorage.getItem('logHidden') === '1') setLogHidden(true); } catch {}

// Janela de propriedades (arquivos e apps): mostra "Carregando..." e preenche quando a leitura termina
async function showProps(title, loader) {
  const dlg = document.getElementById('propsDlg');
  const body = document.getElementById('propsBody');
  const row = (k, v) => h('tr', {}, h('td', { class: 'k' }, k), h('td', {}, v));
  document.getElementById('propsTitle').textContent = title;
  body.textContent = '';
  body.append(row('Aguarde', 'Carregando...'));
  if (!dlg.open) dlg.showModal();
  let r;
  try { r = await loader(); } catch (e) { r = { error: e.message }; }
  body.textContent = '';
  if (!r || r.error) { body.append(row('Erro', (r && r.error) || 'não foi possível obter as propriedades')); return; }
  if (r.title) document.getElementById('propsTitle').textContent = r.title;
  for (const it of r.items) body.append(row(it.label, it.value));
}
document.getElementById('propsClose').addEventListener('click', () => document.getElementById('propsDlg').close());
document.getElementById('propsCopy').addEventListener('click', () => navigator.clipboard.writeText(
  [...document.getElementById('propsBody').querySelectorAll('tr')].map((tr) => [...tr.children].map((c) => c.textContent).join(': ')).join('\n')));

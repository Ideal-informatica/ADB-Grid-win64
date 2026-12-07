'use strict';
// Aba Conexão: Wi-Fi (IP + porta), escaneamento de porta, mDNS, pareamento e lista de aparelhos do adb.
// Conexões recentes: tabela com caixas de seleção (guardadas no navegador; a lista antiga de textos é migrada)
const RK = 'recent2';
function loadRecents() {
  try {
    let list = JSON.parse(localStorage.getItem(RK) || 'null');
    if (!list) list = JSON.parse(localStorage.getItem('recent') || '[]').map((addr) => ({ addr, ts: 0 }));
    return list.filter((r) => r && r.addr);
  } catch { return []; }
}
const saveRecents = (list) => { try { localStorage.setItem(RK, JSON.stringify(list.slice(0, 200))); } catch {} };
const recSel = new Set();
function addRecent(addr) {
  saveRecents([{ addr, ts: Date.now() }, ...loadRecents().filter((r) => r.addr !== addr)]);
  renderRecents();
}
function recConnect(addr) {
  const [ip, port] = addr.split(':');
  $('ip').value = ip;
  $('port').value = port;
  saveWifi();
  connectNow();
}
function renderRecents() {
  const body = $('recBody');
  const list = loadRecents();
  body.textContent = '';
  for (const key of [...recSel]) if (!list.some((r) => r.addr === key)) recSel.delete(key);
  for (const r of list) {
    const chk = h('input', { type: 'checkbox', checked: recSel.has(r.addr) });
    chk.addEventListener('click', (ev) => { ev.stopPropagation(); chk.checked ? recSel.add(r.addr) : recSel.delete(r.addr); recCount(list); });
    const tr = h('tr', {}, h('td', {}, chk), h('td', { class: 'mono' }, r.addr), h('td', {}, r.ts ? new Date(r.ts).toLocaleString('pt-BR') : '—'),
      h('td', {}, h('button', { textContent: 'Conectar', onclick: () => recConnect(r.addr) })));
    tr.addEventListener('click', () => { const [ip, port] = r.addr.split(':'); $('ip').value = ip; $('port').value = port; saveWifi(); });   // clicar só preenche os campos
    tr.addEventListener('dblclick', () => recConnect(r.addr));
    body.append(tr);
  }
  $('recAll').checked = list.length > 0 && list.every((r) => recSel.has(r.addr));
  recCount(list);
}
const recCount = (list) => { $('recCount').textContent = `${list.length} conexão(ões) — ${recSel.size} selecionada(s)`; };

try { $('ip').value = localStorage.getItem('ip') || ''; $('port').value = localStorage.getItem('port') || ''; } catch {}
const saveWifi = () => { try { localStorage.setItem('ip', $('ip').value); localStorage.setItem('port', $('port').value); } catch {} };
function wifiTarget() {
  let ip = $('ip').value.trim();
  let port = $('port').value.trim();
  if (ip.includes(':')) [ip, port] = ip.split(':');            // aceita "ip:porta" colado no campo do IP
  $('ip').value = ip;
  if (port) $('port').value = port;
  saveWifi();
  return { ip, port };
}

async function connectNow() {
  const { ip, port } = wifiTarget();
  if (!ip) return log('Informe o IP do aparelho.');
  if (await api.connect(ip, port)) addRecent(`${ip}:${port || 5555}`);
  netRefresh();
}
async function scanNow() {
  const { ip } = wifiTarget();
  if (!ip) return log('Informe o IP do aparelho para escanear.');
  $('scan').disabled = true;
  $('scan').textContent = 'Escaneando...';
  $('scanStop').hidden = false;
  const port = await api.scan(ip);
  if (port) { $('port').value = port; saveWifi(); addRecent(`${ip}:${port}`); }
  $('scan').disabled = false;
  $('scan').textContent = 'Escanear portas';
  $('scanStop').hidden = true;
  netRefresh();
}

const STATE_TEXT = { device: 'Conectado', unauthorized: 'Não autorizado (autorize no aparelho)', offline: 'Offline', connecting: 'Conectando...' };
async function renderDevices() {                    // todos os aparelhos que o adb conhece, inclusive USB ainda não autorizados
  const list = await api.netDevices();
  const body = $('devBody');
  body.textContent = '';
  for (const d of list) {
    const wifi = d.serial.includes(':');
    let act = '';
    if (wifi) act = h('button', { textContent: 'Desconectar', onclick: async (ev) => { ev.stopPropagation(); await api.netDisconnect(d.serial); renderDevices(); } });
    else if (d.state === 'device') {
      act = h('button', { textContent: 'Ativar Wi-Fi (tcpip)', title: 'Faz o adb escutar na porta 5555 e conecta pelo IP do Wi-Fi',
        onclick: async (ev) => { ev.stopPropagation(); const ip = await api.tcpip(d.serial); if (ip) { $('ip').value = ip; $('port').value = '5555'; saveWifi(); addRecent(`${ip}:5555`); } renderDevices(); } });
    }
    const tr = h('tr', {}, h('td', {}, wifi ? 'Wi-Fi' : 'USB'), h('td', { class: 'mono' }, d.serial), h('td', {}, d.model), h('td', {}, STATE_TEXT[d.state] || d.state), h('td', {}, act));
    tr.addEventListener('click', () => { if (d.state === 'device' && typeof sbSelect === 'function') sbSelect(d.serial); });
    body.append(tr);
  }
  if (!list.length) body.append(h('tr', {}, h('td', { colSpan: 5, class: 'hint' }, 'Nenhum aparelho conhecido pelo adb.')));
}
setInterval(() => { if (document.body.classList.contains('tab-net')) renderDevices(); }, 3000);

function netRefresh() {                              // o botão tcpip só faz sentido para um aparelho conectado por USB
  renderDevices();
  const usb = !!currentDevice && !currentDevice.includes(':');
  $('tcpip').disabled = !usb;
  $('tcpip').title = usb ? `Ativar o adb por Wi-Fi em ${currentDevice}` : 'Escolha, na barra superior, um aparelho conectado por USB';
}

function netActivate() {
  renderRecents();
  netRefresh();
  api.netVersion().then((v) => { $('adbVer').textContent = v || ''; });
}
api.onDevices(() => { if (document.body.classList.contains('tab-net')) netRefresh(); });

$('recAll').addEventListener('change', (e) => { recSel.clear(); if (e.target.checked) loadRecents().forEach((r) => recSel.add(r.addr)); renderRecents(); });
$('recRemove').addEventListener('click', () => { saveRecents(loadRecents().filter((r) => !recSel.has(r.addr))); recSel.clear(); renderRecents(); });
$('recDedup').addEventListener('click', () => {                 // a lista é do mais recente para o mais antigo: fica o 1º de cada IP
  const seen = new Set();
  saveRecents(loadRecents().filter((r) => { const ip = r.addr.split(':')[0]; if (seen.has(ip)) return false; seen.add(ip); return true; }));
  renderRecents();
});
$('recClear').addEventListener('click', () => { saveRecents([]); recSel.clear(); renderRecents(); });
$('connect').addEventListener('click', connectNow);
$('scan').addEventListener('click', scanNow);
$('scanStop').addEventListener('click', () => api.scanCancel());
$('mdns').addEventListener('click', async () => { await api.mdns(); netRefresh(); });
$('ip').addEventListener('keydown', (e) => { if (e.key === 'Enter') connectNow(); });
$('port').addEventListener('keydown', (e) => { if (e.key === 'Enter') connectNow(); });
$('pair').addEventListener('click', async () => {
  if (await api.pair($('pairAddr').value.trim(), $('pairCode').value.trim())) { $('pairCode').value = ''; netRefresh(); }
});
$('tcpip').addEventListener('click', async () => {
  const serial = currentDevice;
  if (!serial) return log('Nenhum aparelho selecionado na barra superior.');
  if (serial.includes(':')) return log('O aparelho escolhido na barra superior já está por Wi-Fi: escolha um conectado por USB.');
  const ip = await api.tcpip(serial);
  if (ip) { $('ip').value = ip; $('port').value = '5555'; saveWifi(); addRecent(`${ip}:5555`); }
  netRefresh();
});
$('netDisconnectAll').addEventListener('click', async () => { await api.netDisconnect(null); netRefresh(); });
$('devRefresh').addEventListener('click', renderDevices);
$('netRestart').addEventListener('click', async () => { await api.netRestart(); netRefresh(); });

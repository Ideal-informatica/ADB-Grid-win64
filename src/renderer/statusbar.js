'use strict';
// Barra de status do topo (como no Aya): atividade em primeiro plano com parar/reiniciar/informações, e a bateria do aparelho.
const sb = { serial: '', pkg: '', busy: false };

function sbRender(st) {
  const a = st && st.activity;
  sb.pkg = a ? a.pkg : '';
  $('sbAct').textContent = a ? a.text : (sb.serial ? '—' : 'Nenhum aparelho conectado');
  $('sbAct').title = a ? `${a.text}\n(atividade em primeiro plano)` : 'Nenhuma atividade em primeiro plano';
  for (const id of ['sbStop', 'sbRestart', 'sbInfo']) $(id).disabled = !sb.pkg;
  const v = st && st.volume;
  $('sbVol').textContent = v ? (v.muted ? 'Mudo' : `${v.level}/${v.max}`) : '';
  $('sbVol').hidden = !v;                               // sem leitura do volume: não mostra nada entre os botões
  const b = st && st.battery;
  $('sbBat').textContent = b ? `${b.volt ? b.volt + 'V  ' : ''}${b.temp ? b.temp + '°C  ' : ''}${b.level}% ${b.charging ? '⚡' : '🔋'}` : '';
}

async function sbPoll() {
  if (sb.busy || !sb.serial || document.hidden) return;
  sb.busy = true;
  const serial = sb.serial;
  try {
    const st = await api.devStatus(serial);
    if (serial === sb.serial) sbRender(st);
  } finally { sb.busy = false; }
}

function sbSelect(serial) {                              // clicar num aparelho da grade passa a barra para ele
  if (!serial || serial === sb.serial || !devices.some((d) => d.serial === serial)) return;
  $('sbDev').value = serial;
  sb.serial = serial;
  setCurrentDevice(serial);
  sbPoll();
}

function sbApplyDevices() {                         // atualiza o seletor da barra e avisa as abas
  sb.serial = fillDevices($('sbDev'));
  $('sbDev').disabled = !devices.length;
  setCurrentDevice(sb.serial);
  if (sb.serial) sbPoll(); else sbRender(null);
}
api.onDevices(sbApplyDevices);

async function sbSync() {                           // rede de segurança: se algum evento 'devices' se perdeu, busca a lista
  const list = await api.getDevices();
  const key = (l) => l.map((d) => d.serial).join('|');
  if (Array.isArray(list) && key(list) !== key(devices)) { devices = list; sbApplyDevices(); }
}
sbSync();
setInterval(sbSync, 3000);
$('sbDev').addEventListener('change', (e) => { sb.serial = e.target.value; setCurrentDevice(sb.serial); sbRender(null); sbPoll(); });

$('sbStop').addEventListener('click', async () => { if (sb.pkg) { await api.appAction(sb.serial, 'stop', [{ pkg: sb.pkg, user: true }]); sbPoll(); } });
$('sbRestart').addEventListener('click', async () => {
  if (!sb.pkg) return;
  const items = [{ pkg: sb.pkg, user: true }];
  await api.appAction(sb.serial, 'stop', items);
  await api.appAction(sb.serial, 'launch', items);
  setTimeout(sbPoll, 1500);
});
$('sbInfo').addEventListener('click', () => { if (sb.pkg) showAppProps(sb.serial, sb.pkg); });   // informações no programa (não abre nada no celular)

const sbKey = (code) => async () => {                    // volume +/-/mudo no aparelho da barra
  if (!sb.serial) return;
  await api.devKey(sb.serial, code);
  setTimeout(sbPoll, 400);
};
$('sbVolDown').addEventListener('click', sbKey(25));
$('sbVolUp').addEventListener('click', sbKey(24));
$('sbMute').addEventListener('click', sbKey(164));

setInterval(sbPoll, 3000);

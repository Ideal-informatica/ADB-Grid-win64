'use strict';
// Aba Visão Geral (como no Aya): dados do aparelho e ações rápidas.
const ovx = { serial: null };
const OV_FIELDS = [['Nome', 'name'], ['Marca', 'brand'], ['Modelo', 'model'], ['Número de Série', 'serial'], ['Versão do Android', 'android'],
  ['Versão do Kernel', 'kernel'], ['Processador', 'cpu'], ['Armazenamento', 'storage'], ['Memória', 'memory'],
  ['Resolução Física', 'physRes'], ['Resolução', 'res'], ['Escala de Fonte', 'fontScale'], ['Wi-Fi', 'wifi'],
  ['Endereço IP', 'ip'], ['Endereço MAC', 'mac']];

function overviewActivate() {
  if (currentDevice !== ovx.serial) { ovx.serial = currentDevice; overviewRefresh(); }
}

async function overviewRefresh() {
  const card = $('ovCard');
  card.textContent = '';
  if (!ovx.serial) { card.append(h('div', { class: 'hint' }, 'Nenhum aparelho conectado.')); return; }
  card.append(h('div', { class: 'hint' }, 'Carregando...'));
  const serial = ovx.serial;
  const info = await api.overview(serial);
  if (serial !== ovx.serial) return;
  card.textContent = '';
  if (!info.serial) info.serial = serial;
  for (const [label, key] of OV_FIELDS) card.append(h('div', { class: 'ovitem' }, h('div', { class: 'ovlabel' }, label), h('div', { class: 'ovvalue' }, info[key] || '—')));
}

$('ovRefresh').addEventListener('click', overviewRefresh);
document.querySelectorAll('#ovView [data-act]').forEach((b) => b.addEventListener('click', () => {
  if (!ovx.serial) return log('Escolha um aparelho na Visão Geral.');
  if (b.dataset.act === 'screenshot') api.screenshot(ovx.serial);
  else api.devAction(ovx.serial, b.dataset.act);
}));

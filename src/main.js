'use strict';
const fs = require('fs');
const path = require('path');
const net = require('net');
const { spawn } = require('child_process');
const { app, BrowserWindow, ipcMain, dialog, clipboard, screen, shell, MessageChannelMain } = require('electron');
const { ADB, SCRCPY } = require('./paths');
const APP_ICON = path.join(__dirname, 'assets', 'icon.png');
const adb = require('./adb');
const { Device, QUALITY } = require('./device');
const { reconcile } = require('./presence');
const winstate = require('./winstate');
const P = require('./protocol');

let win;
let quality = 'auto';
const online = new Map();   // serial -> modelo
const streams = new Map();  // serial -> { dev, timer }
const warned = new Set();
let audioEnabled = false;   // roteamento de áudio ligado
let audioSerial = null;     // aparelho cujo áudio toca no PC
let lastClip = '';          // último texto sincronizado, evita reenviar em loop
const external = new Map(); // serial -> processo scrcpy aberto em janela própria

// Vídeo: canal direto (MessagePort) para a página, sem passar pela ponte do preload (menos cópias = menos atraso).
// Até a página confirmar que recebeu a porta, usa o IPC comum.
let videoPort = null;
let portReady = false;
function setupVideoPort() {
  const { port1, port2 } = new MessageChannelMain();
  videoPort = port1;
  portReady = false;
  port1.on('message', (e) => { if (e.data === 'ready') portReady = true; });
  port1.start();
  win.webContents.postMessage('video-port', null, [port2]);
}
const visibility = new Map();     // serial -> false quando o quadro não está visível (outra aba, oculto, fora da tela)
const lastKeyframe = new Map();
function requestKeyframe(serial) {                       // RESET_VIDEO (17): o aparelho manda configuração + quadro-chave novos
  const t = Date.now();
  if (t - (lastKeyframe.get(serial) || 0) < 800) return;
  lastKeyframe.set(serial, t);
  streams.get(serial)?.dev.send(Buffer.from([17]));
}

const send = (ch, msg) => { if (win && !win.isDestroyed()) win.webContents.send(ch, msg); };
let logWin = null;
const logLines = [];
const broadcast = (ch, msg) => { for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send(ch, msg); };
function log(t) {
  const line = `[${new Date().toLocaleTimeString('pt-BR')}] ${t}`;
  logLines.push(line);
  if (logLines.length > 3000) logLines.splice(0, 500);
  broadcast('log', line);
}

function openLogWindow() {
  if (logWin && !logWin.isDestroyed()) return logWin.focus();
  logWin = new BrowserWindow({
    width: 860, height: 520, title: 'ADB Grid — Log', backgroundColor: '#0f1114', icon: APP_ICON,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false },
  });
  logWin.setMenuBarVisibility(false);
  logWin.loadFile(path.join(__dirname, 'renderer', 'log.html'));
  send('log:window', true);
  logWin.on('closed', () => { logWin = null; send('log:window', false); });
}

function stopStream(serial) {
  const e = streams.get(serial);
  if (!e) return;
  clearTimeout(e.timer);
  e.dev.stop();
  streams.delete(serial);
}

function startStream(serial) {
  stopStream(serial);
  if (external.has(serial)) return;      // aparelho aberto numa janela do scrcpy
  const dev = new Device(serial, quality, { audio: audioEnabled });
  const entry = { dev, timer: null };
  streams.set(serial, entry);
  dev.on('status', (text) => send('status', { serial, text }));
  dev.on('packet', (p) => {
    if (visibility.get(serial) === false) return;         // quadro oculto: não gasta decodificação nem cópia
    const msg = { serial, ...p };
    if (portReady) videoPort.postMessage(msg); else send('video', msg);
  });
  dev.on('audio', (p) => { if (audioEnabled && serial === audioSerial) send('audio', p); });
  dev.on('audio-off', () => log(`[${serial}] áudio indisponível neste aparelho (precisa de Android 11 ou mais novo)`));
  dev.on('clipboard', async (t) => {
    try { lastClip = t; await clipboard.writeText(t); } catch (e) { log(`[${serial}] clipboard: ${e.message}`); }
  });
  dev.on('closed', (reason) => {
    send('status', { serial, text: missing.has(serial) ? 'Reconectando...' : reason });
    if (!missing.has(serial)) log(`[${serial}] ${reason}`);
    if (streams.get(serial) === entry && online.has(serial)) {
      entry.timer = setTimeout(() => {
        if (streams.get(serial) === entry && online.has(serial)) startStream(serial);
      }, 3000);
    }
  });
  dev.start();
}

const audioState = () => send('audio:state', { enabled: audioEnabled, serial: audioSerial });
const deviceList = () => [...online].map(([serial, model]) => ({ serial, model }));

// Quedas rápidas do adb (servidor reiniciando, Wi-Fi oscilando) não derrubam o aparelho: ele fica "reconectando"
// por GRACE_MS e o vídeo volta sozinho. Só depois disso o aparelho é dado como desconectado.
const GRACE_MS = 12000;
const missing = new Map();      // serial -> instante em que sumiu
let lastDiag = 0;
let tipShown = false;
let failCount = 0;

async function diagnose(reason) {          // versões diferentes do adb (Aya, Android Studio...) derrubam o servidor um do outro
  if (Date.now() - lastDiag < 120000) return;
  lastDiag = Date.now();
  const cv = await adb.clientVersion();
  const sv = await adb.serverVersion();
  if (cv && sv && cv !== sv) {
    log(`⚠ O servidor adb em uso é a versão ${sv}, mas o adb do ADB Grid é a ${cv}. Outro programa (Aya, Android Studio, scrcpy...) usa outro adb e os dois derrubam a conexão um do outro. Feche o outro programa ou use o mesmo adb.`);
  } else {
    log(`Diagnóstico: ${reason} (adb do ADB Grid: ${cv ?? '?'}, servidor adb: ${sv ?? '?'}).`);
  }
}

async function poll() {
  let info;
  try { info = await adb.devicesInfo(); failCount = 0; } catch (e) {
    if (++failCount === 3) { log(`adb não respondeu: ${e.message}`); diagnose('o adb não respondeu'); }
    return;
  }
  if (/daemon not running|doesn't match|killing|starting now/i.test(info.stderr)) {
    log(`adb: ${info.stderr.trim().split(/\r?\n/)[0]}`);
    diagnose('o servidor adb foi reiniciado');
  }
  const list = info.list;
  for (const d of list) {
    if (d.state === 'unauthorized' && !warned.has(d.serial)) { warned.add(d.serial); log(`${d.serial}: autorize a depuração USB no aparelho`); }
  }
  const now = new Map(list.filter((d) => d.state === 'device').map((d) => [d.serial, d.model]));
  const { added, removed, reconnected, newlyMissing } = reconcile({ online, missing, now, t: Date.now(), graceMs: GRACE_MS });
  newlyMissing.forEach((s) => send('status', { serial: s, text: 'Reconectando...' }));
  reconnected.forEach(({ serial: s, secs }) => {                    // voltou: reaproveita o tile e religa o vídeo
    log(`Aparelho reconectado: ${online.get(s)} (${s}) após ${secs}s`);
    const e = streams.get(s);
    if (!e || e.dev.ended) startStream(s);
    else send('status', { serial: s, text: '' });
  });
  if (!removed.length && !added.length) return;
  removed.forEach((s) => { if (audioSerial === s) audioSerial = null; log(`Aparelho desconectado: ${online.get(s)} (${s})`); online.delete(s); stopStream(s); });
  if (removed.length) diagnose('um aparelho sumiu da lista do adb');
  added.forEach((s) => { online.set(s, now.get(s)); log(`Aparelho conectado: ${now.get(s)} (${s})`); });
  send('devices', deviceList());            // o tile precisa existir antes do primeiro pacote
  if (audioEnabled && !audioSerial && online.size) audioSerial = [...online.keys()][0];
  audioState();
  added.forEach(startStream);
  if (online.size >= 3 && quality === 'auto' && !tipShown) {
    tipShown = true;
    log('Dica: com 3 ou mais aparelhos, escolher a qualidade "Média" (720p · 30fps) reduz o atraso do vídeo.');
  }
}

const each = (serials, fn) => Promise.all(serials.map((s) => fn(s)));
const out = (s, r) => log(`[${s}] ${String(r.stdout || r.stderr || '').trim() || `código ${r.code}`}`);

function createWindow() {
  const stateFile = path.join(app.getPath('userData'), 'window-state.json');
  const saved = winstate.load(stateFile);
  const bounds = winstate.fitBounds(saved, screen.getAllDisplays().map((d) => d.workArea));
  win = new BrowserWindow({
    ...bounds, backgroundColor: '#14161a', icon: APP_ICON,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false },
  });
  if (saved && saved.maximized) win.maximize();
  let timer = null;
  const remember = () => {                                  // guarda a posição/tamanho "normais" (mesmo se estiver maximizada)
    if (!win || win.isDestroyed() || win.isMinimized() || win.isFullScreen()) return;
    winstate.save(stateFile, { ...win.getNormalBounds(), maximized: win.isMaximized() });
  };
  const later = () => { clearTimeout(timer); timer = setTimeout(remember, 500); };
  win.on('resize', later);
  win.on('move', later);
  win.on('maximize', later);
  win.on('unmaximize', later);
  win.on('close', remember);
  win.setMenuBarVisibility(false);
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.on('closed', () => { if (logWin && !logWin.isDestroyed()) logWin.close(); });
}

ipcMain.handle('devices:get', () => deviceList());
ipcMain.on('video:visible', (_e, serial, visible) => {
  visibility.set(serial, !!visible);
  if (visible) requestKeyframe(serial);                   // voltou a aparecer: recomeça de um quadro-chave
});
ipcMain.on('video:keyframe', (_e, serial) => requestKeyframe(serial));
ipcMain.on('quality:init', (_e, q) => { if (q in QUALITY) quality = q; });   // qualidade lembrada, antes de iniciar os vídeos

ipcMain.on('ready', () => {
  setupVideoPort();
  send('devices', deviceList());
  audioState();
  [...online.keys()].forEach(startStream);  // renderer (re)carregou: reenvia config + keyframe
});
ipcMain.on('quality', (_e, q) => { quality = q; [...online.keys()].forEach(startStream); });

const dev = (s) => streams.get(s)?.dev;
ipcMain.on('touch', (_e, s, a, x, y, w, h) => dev(s)?.send(P.touchMsg(a, x, y, w, h)));
ipcMain.on('scroll', (_e, s, x, y, w, h, vs) => dev(s)?.send(P.scrollMsg(x, y, w, h, 0, vs)));
ipcMain.on('back', (_e, s) => { dev(s)?.send(P.backOrScreenOn(0)); dev(s)?.send(P.backOrScreenOn(1)); });
ipcMain.on('key', (_e, s, code, meta = 0) => { dev(s)?.send(P.keyMsg(0, code, 0, meta)); dev(s)?.send(P.keyMsg(1, code, 0, meta)); });
ipcMain.on('text', (_e, s, text) => P.textMsgs(String(text)).forEach((b) => dev(s)?.send(b)));
const readClip = async () => { const t = await clipboard.readText(); return typeof t === 'string' ? t : ''; };
ipcMain.on('paste', async (_e, s) => {            // Ctrl+V: texto do PC -> aparelho e cola
  const t = await readClip();
  if (t) { lastClip = t; dev(s)?.send(P.clipboardMsg(t, true)); }
});
ipcMain.on('copy', (_e, s, cut) => dev(s)?.send(P.getClipboardMsg(cut ? 2 : 1)));   // Ctrl+C / Ctrl+X: aparelho -> PC
ipcMain.on('clipsync', async (_e, s) => {         // ao focar: se o clipboard do PC mudou, envia ao aparelho
  const t = await readClip();
  if (t && t !== lastClip) { lastClip = t; dev(s)?.send(P.clipboardMsg(t, false)); }
});
ipcMain.on('audio:enable', (_e, on) => {
  audioEnabled = !!on;
  audioSerial = on ? (audioSerial && online.has(audioSerial) ? audioSerial : [...online.keys()][0] || null) : null;
  send('audio:reset');
  audioState();
  [...online.keys()].forEach(startStream);   // o servidor precisa reiniciar para ligar/desligar o áudio
});
ipcMain.on('audio:select', (_e, s) => {
  if (!audioEnabled) return;
  audioSerial = s;
  send('audio:reset');
  const cfg = s && streams.get(s)?.dev.audioConfig;
  if (cfg) send('audio', cfg);                // decoder novo precisa do pacote de configuração
  audioState();
});
ipcMain.handle('version', () => app.getVersion());
ipcMain.handle('about:info', () => ({ ...require('./about').aboutData(), app: app.getName(), version: app.getVersion(), electron: process.versions.electron, chrome: process.versions.chrome, node: process.versions.node }));
ipcMain.handle('about:open', (_e, url) => { const u = require('./about').safeUrl(url); if (u) shell.openExternal(u); return !!u; });
ipcMain.on('log', (_e, t) => log(String(t)));
ipcMain.handle('log:history', () => logLines);
ipcMain.on('log:clear', () => { logLines.length = 0; broadcast('log:clear'); });
ipcMain.on('log:window', openLogWindow);

ipcMain.handle('screenshot', async (_e, s) => {
  const r = await adb.run(['exec-out', 'screencap', '-p'], s, { binary: true });
  if (r.code) return log(`[${s}] falha no print`);
  const dir = path.join(app.getPath('pictures'), 'ADB Grid');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${s.replace(/[^\w.-]/g, '_')}_${Date.now()}.png`);
  fs.writeFileSync(file, r.stdout);
  log(`Print salvo: ${file}`);
});
// ---- Wi-Fi: conectar, escanear a porta (muda sempre) e buscar por mDNS
ipcMain.handle('wifi:connect', async (_e, ip, port) => {
  const addr = `${ip}:${port || 5555}`;
  const r = await adb.run(['connect', addr], null, { timeout: 15000 });
  out(addr, r);
  return /(already )?connected to/i.test(String(r.stdout || r.stderr));
});
let scanCancel = false;
ipcMain.on('wifi:cancel', () => { scanCancel = true; });

const probe = (host, port, timeout = 250) => new Promise((resolve) => {
  const s = net.connect({ host, port });
  const end = (ok) => { s.destroy(); resolve(ok); };
  s.setTimeout(timeout, () => end(false));
  s.once('connect', () => end(true));
  s.once('error', () => end(false));
});

const connected = (r) => /(already )?connected to/i.test(String(r.stdout || r.stderr));
// A Depuração sem fio usa uma porta aleatória da faixa efêmera do Linux (32768–60999).
// Faixas em ordem de probabilidade; cada porta aberta é testada com `adb connect` na hora e o escaneamento para ao conectar.
const SCAN_RANGES = [[37000, 45000], [32768, 36999], [45001, 60999], [30000, 32767], [61000, 65535]];
ipcMain.handle('wifi:scan', async (_e, ip) => {
  log(`Procurando a porta do adb em ${ip} (5555 e 30000–65535)...`);
  scanCancel = false;
  let found = null;
  let chain = Promise.resolve();
  const tried = new Set();
  const enqueue = (p) => {                                   // tentativas de conexão em fila, uma por vez
    chain = chain.then(async () => {
      if (found || tried.has(p)) return;
      tried.add(p);
      const r = await adb.run(['connect', `${ip}:${p}`], null, { timeout: 8000 });
      if (!found && connected(r)) { found = p; log(`Conectado: ${ip}:${p}`); }
    });
  };
  if (await probe(ip, 5555)) enqueue(5555);
  const total = SCAN_RANGES.reduce((n, [a, b]) => n + b - a + 1, 0);
  let scanned = 0;
  const timer = setInterval(() => log(`Escaneando ${ip}: ${scanned}/${total}`), 4000);
  for (const [from, to] of SCAN_RANGES) {
    if (found || scanCancel) break;
    let next = from;
    const worker = async () => {
      while (next <= to && !found && !scanCancel) {
        const p = next++;
        if (await probe(ip, p)) enqueue(p);
        scanned++;
      }
    };
    await Promise.all(Array.from({ length: 600 }, worker));
    await chain;
  }
  clearInterval(timer);
  await chain;
  if (scanCancel) log('Escaneamento cancelado.');
  else if (!found) log('Nenhuma porta aceitou conexão ADB. Confira se a Depuração sem fio está ativa, se o IP está certo e se o aparelho já foi pareado.');
  return found;
});

ipcMain.handle('wifi:mdns', async () => {
  const r = await adb.run(['mdns', 'services'], null, { timeout: 10000 });
  const found = String(r.stdout).split(/\r?\n/).filter((l) => l.includes('_adb-tls-connect'))
    .map((l) => (l.match(/(\d{1,3}(?:\.\d{1,3}){3}:\d+)/) || [])[1]).filter(Boolean);
  if (!found.length) {
    log('Nenhum aparelho anunciado na rede (mDNS). Use "Escanear portas".');
    const c = await adb.run(['mdns', 'check'], null, { timeout: 8000 });
    return log(`adb mdns check: ${String(c.stdout || c.stderr).trim()}`);
  }
  for (const addr of found) out(addr, await adb.run(['connect', addr], null, { timeout: 10000 }));
});

ipcMain.handle('shell', (_e, serials, cmd) => each(serials, async (s) => out(s, await adb.run(['shell', cmd], s))));
async function installPaths(serials, paths) {
  if (!serials.length) return log('Nenhum aparelho selecionado');
  for (const file of paths) {
    const name = path.basename(file);
    if (/\.apk$/i.test(file)) {
      log(`Instalando ${name} em ${serials.length} aparelho(s)...`);
      await each(serials, async (s) => out(s, await adb.run(['install', '-r', file], s)));
    } else {
      log(`Enviando ${name} para /sdcard/Download/ em ${serials.length} aparelho(s)...`);
      await each(serials, async (s) => out(s, await adb.run(['push', file, '/sdcard/Download/'], s)));
    }
  }
}
ipcMain.handle('drop', (_e, serials, paths) => installPaths(serials, paths));
ipcMain.handle('install', async (_e, serials) => {
  const r = await dialog.showOpenDialog(win, { filters: [{ name: 'APK', extensions: ['apk'] }], properties: ['openFile', 'multiSelections'] });
  if (!r.canceled) await installPaths(serials, r.filePaths);
});

// Abre o aparelho numa janela do scrcpy de verdade (redimensionável, fora do ADB Grid)
const splitArgs = (str) => [...String(str || '').matchAll(/"([^"]*)"|(\S+)/g)].map((m) => m[1] ?? m[2]);
ipcMain.handle('scrcpy', (_e, serial, extra) => {
  if (external.has(serial)) return log(`[${serial}] já está aberto no scrcpy`);
  if (!fs.existsSync(SCRCPY)) return log('scrcpy não encontrado em resources/scrcpy (rode: npm run fetch-bin)');
  stopStream(serial);                       // evita dois encoders ao mesmo tempo no aparelho
  const args = ['-s', serial, '--window-title', `${online.get(serial) || serial} (${serial})`, ...splitArgs(extra)];
  const p = spawn(SCRCPY, args, { cwd: path.dirname(SCRCPY), windowsHide: true, env: { ...process.env, ADB } });
  external.set(serial, p);
  send('status', { serial, text: 'Aberto no scrcpy — feche a janela para voltar' });
  send('external', { serial, open: true });
  let tail = '';
  const keep = (d) => { tail = (tail + d).slice(-400); };
  p.stdout.on('data', keep);
  p.stderr.on('data', keep);
  p.on('error', (e) => log(`[scrcpy ${serial}] ${e.message}`));
  p.on('exit', (code) => {
    external.delete(serial);
    send('external', { serial, open: false });
    if (code) log(`[scrcpy ${serial}] saiu com código ${code}: ${tail.trim()}`);
    if (online.has(serial)) startStream(serial);
  });
  log(`scrcpy aberto para ${serial}`);
});

require('./manager').register({ getWin: () => win, log });

app.whenReady().then(() => {
  log(`ADB Grid v${app.getVersion()} iniciado. Aguardando aparelhos...`);
  Promise.all([adb.clientVersion(), adb.serverVersion()]).then(([c, s]) => log(`adb: cliente ${c ?? '?'} / servidor ${s ?? 'não iniciado'}`));
  createWindow();
  setInterval(poll, 2000);
  poll();
});
app.on('window-all-closed', () => { [...streams.keys()].forEach(stopStream); app.quit(); });

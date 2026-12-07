'use strict';
// IPC das abas "Arquivos" e "Apps".
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { app, ipcMain, dialog, shell, nativeImage } = require('electron');
const adb = require('./adb');
const { parseLs, parsePkgList, parseAppLabels, parseOverview, parseStatus, parseAppInfo, parseInstallTimes, parseUsageStats, parseDiskStats, parseSizes, parseStat, parseDu, normDir, shq, PKG_RE } = require('./parsers');
const { exifInfo, rotationOf } = require('./exif');
const { SERVER, SERVER_VERSION } = require('./paths');
const { REMOTE } = require('./device');
const { fetchIcon } = require('./icons');

const LONG = 30 * 60 * 1000;
const PROTECTED = new Set(['/', '/sdcard', '/storage', '/storage/emulated', '/storage/emulated/0', '/system', '/data',
  '/sdcard/Android', '/storage/emulated/0/Android']);
const sh = (serial, cmd, opts) => adb.run(['shell', cmd], serial, opts);
const text = (r) => String(r.stdout || r.stderr || '').trim();

function register({ getWin, log }) {
  const pickDir = async (title) => {
    const r = await dialog.showOpenDialog(getWin(), { title, properties: ['openDirectory', 'createDirectory'] });
    return r.canceled ? null : r.filePaths[0];
  };
  const confirm = async (message, detail, button) => {
    const r = await dialog.showMessageBox(getWin(), { type: 'warning', buttons: [button, 'Cancelar'], defaultId: 1, cancelId: 1, message, detail });
    return r.response === 0;
  };

  // ---------------- Arquivos ----------------
  ipcMain.handle('fs:list', async (_e, serial, p) => {
    const dir = normDir(p);
    const r = await sh(serial, `ls -lA ${shq(dir)}`, { timeout: 30000 });
    if (!String(r.stdout).trim() && r.code) return { error: text(r) || 'falha ao listar a pasta' };
    return { path: dir, entries: parseLs(r.stdout) };
  });

  async function push(serial, files, dir) {
    const d = normDir(dir);
    for (const f of files) {
      log(`Enviando ${path.basename(f)} para ${d}`);
      log(`[${serial}] ${text(await adb.run(['push', f, d], serial, { timeout: LONG }))}`);
    }
  }
  ipcMain.handle('fs:push', (_e, serial, files, dir) => push(serial, files, dir));
  ipcMain.handle('fs:pushDialog', async (_e, serial, dir) => {
    const r = await dialog.showOpenDialog(getWin(), { properties: ['openFile', 'multiSelections'] });
    if (r.canceled) return false;
    await push(serial, r.filePaths, dir);
    return true;
  });

  ipcMain.handle('fs:pull', async (_e, serial, paths) => {
    const dest = await pickDir('Salvar no PC em...');
    if (!dest) return false;
    for (const p of paths) {
      log(`Baixando ${p} ...`);
      log(`[${serial}] ${text(await adb.run(['pull', p, dest], serial, { timeout: LONG }))}`);
    }
    log(`Download concluído em ${dest}`);
    return true;
  });

  ipcMain.handle('fs:open', async (_e, serial, p) => {          // baixa para a pasta temporária e abre no PC
    const tmp = path.join(app.getPath('temp'), 'adbgrid-open');
    fs.mkdirSync(tmp, { recursive: true });
    log(`Abrindo ${p} no PC...`);
    const r = await adb.run(['pull', p, tmp], serial, { timeout: LONG });
    const file = path.join(tmp, path.posix.basename(p.replace(/\/+$/, '')));
    if (!fs.existsSync(file)) return log(`[${serial}] ${text(r) || 'falha ao baixar'}`);
    const err = await shell.openPath(file);
    if (err) log(err);
  });

  ipcMain.handle('fs:delete', async (_e, serial, paths) => {
    const clean = paths.map((p) => path.posix.normalize(p).replace(/\/+$/, '') || '/');
    if (clean.some((p) => PROTECTED.has(p))) { log('Exclusão bloqueada: pasta protegida'); return false; }
    const ok = await confirm(`Excluir ${clean.length} item(ns) do aparelho?`,
      clean.slice(0, 8).join('\n') + (clean.length > 8 ? '\n...' : '') + '\n\nEsta ação não pode ser desfeita.', 'Excluir');
    if (!ok) return false;
    log(`[${serial}] ${text(await sh(serial, `rm -rf ${clean.map(shq).join(' ')}`)) || 'Excluído'}`);
    return true;
  });

  ipcMain.handle('fs:mkdir', async (_e, serial, p) => {
    log(`[${serial}] ${text(await sh(serial, `mkdir -p ${shq(p)}`)) || `Pasta criada: ${p}`}`);
  });
  ipcMain.handle('fs:rename', async (_e, serial, from, to) => {
    if (PROTECTED.has(from.replace(/\/+$/, ''))) return log('Renomear bloqueado: pasta protegida');
    log(`[${serial}] ${text(await sh(serial, `mv ${shq(from)} ${shq(to)}`)) || `Renomeado para ${to}`}`);
  });


  // ---------------- Visão Geral ----------------
  const OVERVIEW_CMD = [
    ['name', 'settings get global device_name'], ['brand', 'getprop ro.product.brand'], ['model', 'getprop ro.product.model'],
    ['serial', 'getprop ro.serialno'], ['release', 'getprop ro.build.version.release'], ['sdk', 'getprop ro.build.version.sdk'],
    ['kernel', 'uname -r'], ['platform', 'getprop ro.board.platform'], ['hardware', 'getprop ro.hardware'],
    ['abi', 'getprop ro.product.cpu.abi'], ['cpus', 'grep -c ^processor /proc/cpuinfo'], ['df', 'df -k /data'],
    ['mem', 'head -1 /proc/meminfo'], ['wmsize', 'wm size'], ['wmdens', 'wm density'], ['font', 'settings get system font_scale'],
    ['wifi', 'dumpsys wifi | grep -m1 mWifiInfo'], ['ip', 'ip -f inet addr show wlan0'], ['mac', 'cat /sys/class/net/wlan0/address'],
  ].map(([k, c]) => `echo '##${k}'; ${c} 2>/dev/null`).join('; ');

  ipcMain.handle('dev:overview', async (_e, serial) => parseOverview((await sh(serial, OVERVIEW_CMD, { timeout: 30000 })).stdout));

  // Barra de status do topo: bateria + atividade em primeiro plano
  const STATUS_CMD = "dumpsys battery | grep -E '^ *(level|voltage|temperature|status|AC powered|USB powered|Wireless powered):'; echo '##focus'; dumpsys window | grep -E 'mCurrentFocus|mFocusedApp'; echo '##vol'; cmd media_session volume --stream 3 --get 2>&1 | head -3; echo '##audio'; dumpsys audio 2>/dev/null | grep -A10 -m1 -E '^ *- STREAM_MUSIC:' | head -12";
  ipcMain.handle('dev:status', async (_e, serial) => parseStatus((await sh(serial, STATUS_CMD, { timeout: 8000 })).stdout));

  // teclas de mídia (volume +/-/mudo) e outras teclas simples, direto pelo adb (não depende do vídeo estar ativo)
  ipcMain.handle('dev:key', async (_e, serial, code) => {
    if (!Number.isInteger(code) || code < 1 || code > 300) return false;
    await sh(serial, `input keyevent ${code}`);
    return true;
  });

  const ACTIONS = {
    power: { cmd: 'input keyevent 26' },
    reboot: { cmd: 'reboot', ask: 'Reiniciar', btn: 'Reiniciar' },
    shutdown: { cmd: 'reboot -p', ask: 'Desligar', btn: 'Desligar' },
    recovery: { cmd: 'reboot recovery', ask: 'Reiniciar no Recovery', btn: 'Reiniciar' },
    bootloader: { cmd: 'reboot bootloader', ask: 'Reiniciar no Bootloader', btn: 'Reiniciar' },
  };
  ipcMain.handle('dev:action', async (_e, serial, action) => {
    const a = ACTIONS[action];
    if (!a) return false;
    if (a.ask && !await confirm(`${a.ask} o aparelho?`, serial, a.btn)) return false;
    log(`[${serial}] ${text(await sh(serial, a.cmd)) || `${action} enviado`}`);
    return true;
  });

  // ---------------- Miniaturas e visualizador de fotos ----------------
  const IMG_RE = /\.(jpe?g|png|webp|gif|bmp)$/i;
  const MIME = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', bmp: 'image/bmp' };
  const THUMB_MAX = 12 * 1024 * 1024;
  const thumbDir = () => path.join(app.getPath('userData'), 'thumb-cache');
  let tActive = 0;
  const tWait = [];
  const tlimited = async (fn) => {                       // no máximo 3 leituras ao mesmo tempo
    if (tActive >= 3) await new Promise((r) => tWait.push(r));
    tActive++;
    try { return await fn(); } finally { tActive--; const w = tWait.shift(); if (w) w(); }
  };

  ipcMain.handle('fs:thumb', async (_e, serial, p, size, date) => {
    if (!IMG_RE.test(p)) return null;
    const file = path.join(thumbDir(), crypto.createHash('sha1').update(`${serial}|${p}|${size}|${date}`).digest('hex') + '.json');
    try { if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf8')); } catch {}
    return tlimited(async () => {
      let result = null;
      const isJpeg = /\.jpe?g$/i.test(p);
      if (isJpeg) {                                       // caminho rápido: miniatura EXIF nos primeiros 256 KB
        const head = await adb.run(['exec-out', `head -c 262144 ${shq(p)}`], serial, { binary: true, timeout: 30000 });
        const ex = !head.code && exifInfo(head.stdout);
        if (ex && ex.thumb) result = { url: 'data:image/jpeg;base64,' + ex.thumb.toString('base64'), rot: rotationOf(ex.orientation) };
      }
      if (!result && size && size <= THUMB_MAX) {         // sem miniatura embutida: baixa e reduz no PC
        const full = await adb.run(['exec-out', `cat ${shq(p)}`], serial, { binary: true, timeout: 60000 });
        if (!full.code && full.stdout.length) {
          const img = nativeImage.createFromBuffer(full.stdout);
          if (!img.isEmpty()) {
            const small = img.getSize().width > 240 ? img.resize({ width: 240, quality: 'good' }) : img;
            const png = /\.png$/i.test(p);
            const ex = isJpeg ? exifInfo(full.stdout) : null;
            result = { url: `data:image/${png ? 'png' : 'jpeg'};base64,` + (png ? small.toPNG() : small.toJPEG(82)).toString('base64'), rot: ex ? rotationOf(ex.orientation) : 0 };
          }
        }
      }
      if (result) { try { fs.mkdirSync(thumbDir(), { recursive: true }); fs.writeFileSync(file, JSON.stringify(result)); } catch {} }
      return result;
    });
  });

  ipcMain.handle('fs:preview', async (_e, serial, p) => {
    const mime = MIME[((/\.(\w+)$/.exec(p) || [])[1] || '').toLowerCase()];
    if (!mime) return { error: 'formato de imagem não suportado' };
    const r = await adb.run(['exec-out', `cat ${shq(p)}`], serial, { binary: true, timeout: LONG });
    if (r.code || !r.stdout || !r.stdout.length) return { error: 'falha ao ler a imagem' };
    return { bytes: new Uint8Array(r.stdout), mime };               // cópia: evita serializar um buffer compartilhado
  });

  // ---------------- Conexão (rede) ----------------
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  ipcMain.handle('net:devices', async () => { try { return await adb.devices(); } catch { return []; } });
  ipcMain.handle('net:version', async () => String((await adb.run(['version'], null, { timeout: 8000 })).stdout).split(/\r?\n/)[0]);
  ipcMain.handle('net:disconnect', async (_e, serial) => {
    log(text(await adb.run(serial ? ['disconnect', serial] : ['disconnect'], null, { timeout: 15000 })) || 'desconectado');
  });
  ipcMain.handle('net:restart', async () => {
    log('Reiniciando o servidor adb...');
    await adb.run(['kill-server'], null, { timeout: 15000 });
    log(text(await adb.run(['start-server'], null, { timeout: 30000 })) || 'servidor adb iniciado');
  });
  ipcMain.handle('net:pair', async (_e, addr, code) => {
    if (!/^[\w.\-]+:\d+$/.test(addr) || !/^\d{6}$/.test(code)) { log('Pareamento: informe IP:porta de pareamento e o código de 6 dígitos'); return false; }
    const t = text(await adb.run(['pair', addr, code], null, { timeout: 30000 }));
    log(`[pair ${addr}] ${t}`);
    return /successfully paired/i.test(t);
  });
  ipcMain.handle('net:tcpip', async (_e, serial) => {         // USB -> Wi-Fi: tcpip 5555 + adb connect
    const ip = (/inet (\d+\.\d+\.\d+\.\d+)/.exec(String((await sh(serial, 'ip -f inet addr show wlan0')).stdout)) || [])[1];
    if (!ip) { log(`[${serial}] não achei o IP do Wi-Fi: o aparelho está conectado ao Wi-Fi?`); return null; }
    log(`[${serial}] ${text(await adb.run(['tcpip', '5555'], serial, { timeout: 15000 }))}`);
    await sleep(2000);
    log(text(await adb.run(['connect', `${ip}:5555`], null, { timeout: 15000 })));
    return ip;
  });


  // ---------------- Apps: datas de instalação/uso e tamanho (modo detalhe) ----------------
  ipcMain.handle('app:meta', async (_e, serial, apkPaths) => {
    const [pk, us, ds] = await Promise.all([
      sh(serial, "dumpsys package packages | grep -E 'Package \\[|firstInstallTime|lastUpdateTime'", { timeout: 90000 }),
      sh(serial, 'dumpsys usagestats', { timeout: 90000 }),
      sh(serial, 'dumpsys diskstats', { timeout: 90000 }),
    ]);
    const inst = parseInstallTimes(pk.stdout);
    const used = parseUsageStats(us.stdout);
    const sizes = parseDiskStats(ds.stdout);
    const meta = {};
    const breakdown = (s) => ({ app: s.app, user: Math.max(0, s.data - s.cache), cache: s.cache, total: s.app + s.data });   // como em Configurações › Apps
    for (const [pkg, rec] of inst) meta[pkg] = { installed: rec.installed || '', updated: rec.updated || '', lastUsed: used.get(pkg) || '', sizes: sizes.has(pkg) ? breakdown(sizes.get(pkg)) : null };
    return { meta };
  });

  // Tamanhos como em Configurações › Apps (app, dados do usuário, cache). O Android só guarda isso depois que o job
  // de estatísticas de disco roda; aqui ele é disparado na hora. Sem isso, usa o tamanho da pasta de instalação (só o app).
  ipcMain.handle('app:sizes', async (_e, serial, apkPaths) => {
    const read = async () => parseDiskStats((await sh(serial, 'dumpsys diskstats', { timeout: 60000 })).stdout);
    let ds = await read();
    if (!ds.size) {
      log(`[${serial}] Calculando o tamanho dos apps no aparelho (pode levar até 40 s)...`);
      await sh(serial, 'cmd jobscheduler run -f android 1145656139', { timeout: 15000 });
      for (let i = 0; i < 10 && !ds.size; i++) { await sleep(4000); ds = await read(); }
    }
    if (ds.size) {
      const sizes = {};
      for (const [pkg, s] of ds) sizes[pkg] = { app: s.app, user: Math.max(0, s.data - s.cache), cache: s.cache, total: s.app + s.data };
      return { exact: true, sizes };
    }
    log(`[${serial}] O aparelho não informou o tamanho dos dados; mostrando só o tamanho do app (pasta de instalação).`);
    const paths = (apkPaths || []).filter((p) => typeof p === 'string' && p.startsWith('/')).slice(0, 600);
    const dirs = [...new Set(paths.map((p) => path.posix.dirname(p)))];
    const byDir = new Map();
    if (dirs.length) for (const d of parseDu((await sh(serial, `du -sk ${dirs.map(shq).join(' ')} 2>/dev/null`, { timeout: 120000 })).stdout)) byDir.set(d.path, d.kb * 1024);
    const apk = {};
    for (const p of paths) { const v = byDir.get(path.posix.dirname(p)); if (v != null) apk[p] = v; }
    return { exact: false, apk };
  });

  // ---------------- Arquivos: propriedades ----------------
  const human = (n) => {
    const u = ['B', 'KB', 'MB', 'GB', 'TB'];
    let i = 0;
    while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
    return `${i ? n.toFixed(2) : n} ${u[i]}`;
  };
  ipcMain.handle('fs:props', async (_e, serial, paths) => {
    const list = (paths || []).filter((p) => typeof p === 'string' && p.startsWith('/')).slice(0, 500)
      .map((p) => (p.length > 1 ? p.replace(/\/+$/, '') : p));
    if (!list.length) return { error: 'nada selecionado' };
    const q = list.map(shq).join(' ');
    const counts = async () => {                                // tamanho em disco + quantidade de arquivos e pastas
      const r = await sh(serial, `du -sk ${q} 2>/dev/null; echo '##f'; find ${q} -type f 2>/dev/null | wc -l; echo '##d'; find ${q} -type d 2>/dev/null | wc -l`, { timeout: 180000 });
      const [du, rest = ''] = String(r.stdout).split(/^##f\r?$/m);
      const [f, d = ''] = rest.split(/^##d\r?$/m);
      return { kb: parseDu(du).reduce((s, x) => s + x.kb, 0), files: parseInt(f, 10) || 0, dirs: parseInt(d, 10) || 0 };
    };
    const items = [];
    if (list.length > 1) {
      const c = await counts();
      items.push({ label: 'Itens selecionados', value: String(list.length) });
      items.push({ label: 'Tamanho em disco', value: human(c.kb * 1024) });
      items.push({ label: 'Arquivos (total)', value: String(c.files) });
      items.push({ label: 'Pastas (total, com as selecionadas)', value: String(c.dirs) });
      items.push({ label: 'Local', value: path.posix.dirname(list[0]) });
      return { title: `${list.length} itens`, items };
    }
    const p = list[0];
    const st = parseStat(text(await sh(serial, `stat -c '%F|%s|%A|%a|%U|%G|%x|%y|%z' ${shq(p)}`)));
    if (!st) return { error: `não foi possível ler as propriedades de ${p}` };
    items.push({ label: 'Nome', value: path.posix.basename(p) || '/' });
    items.push({ label: 'Local', value: path.posix.dirname(p) });
    items.push({ label: 'Tipo', value: st.kind });
    if (st.kind === 'Link simbólico') items.push({ label: 'Aponta para', value: text(await sh(serial, `readlink ${shq(p)}`)) });
    if (st.dir) {
      const c = await counts();
      items.push({ label: 'Tamanho em disco', value: human(c.kb * 1024) });
      items.push({ label: 'Conteúdo', value: `${c.files} arquivo(s), ${Math.max(0, c.dirs - 1)} pasta(s)` });
    } else {
      items.push({ label: 'Tamanho', value: `${human(st.size)} (${st.size.toLocaleString('pt-BR')} bytes)` });
    }
    items.push({ label: 'Permissões', value: `${st.perms} (${st.octal})` });
    items.push({ label: 'Proprietário', value: `${st.owner} : ${st.group}` });
    items.push({ label: 'Modificado', value: st.modified });
    items.push({ label: 'Último acesso', value: st.accessed });
    items.push({ label: 'Alterado (inode)', value: st.changed });
    return { title: path.posix.basename(p) || p, items };
  });

  // ---------------- Apps ----------------
  // Nomes dos apps: o próprio servidor do scrcpy lista os apps com o rótulo (list_apps)
  const pushed = new Set();
  async function listLabels(serial) {
    if (!pushed.has(serial)) {
      const r = await adb.run(['push', SERVER, REMOTE], serial, { timeout: 60000 });
      if (r.code) return new Map();
      pushed.add(serial);
    }
    const r = await sh(serial, `CLASSPATH=${REMOTE} app_process / com.genymobile.scrcpy.Server ${SERVER_VERSION} list_apps=true log_level=info cleanup=false`, { timeout: 90000 });
    return parseAppLabels(`${r.stdout}\n${r.stderr}`);
  }

  ipcMain.handle('app:list', async (_e, serial) => {
    const [all, user, dis, labels] = await Promise.all([
      sh(serial, 'pm list packages -f', { timeout: 60000 }), sh(serial, 'pm list packages -3'), sh(serial, 'pm list packages -d'),
      listLabels(serial).catch(() => new Map())]);
    if (!String(all.stdout).trim()) return { error: text(all) || 'não foi possível listar os apps' };
    const userSet = new Set(parsePkgList(user.stdout).map((a) => a.pkg));
    const disSet = new Set(parsePkgList(dis.stdout).map((a) => a.pkg));
    return { apps: parsePkgList(all.stdout).map((a) => ({ pkg: a.pkg, path: a.path, label: labels.get(a.pkg) || '',
      user: userSet.has(a.pkg), disabled: disSet.has(a.pkg) })) };
  });

  ipcMain.handle('app:icon', (_e, serial, pkg, apk) => {
    if (!PKG_RE.test(pkg) || typeof apk !== 'string' || !apk.startsWith('/')) return null;
    return fetchIcon(serial, pkg, apk).catch(() => null);
  });

  ipcMain.handle('app:info', async (_e, serial, pkg) => {
    if (!PKG_RE.test(pkg)) return null;
    return parseAppInfo((await sh(serial, `dumpsys package ${pkg}`, { timeout: 30000 })).stdout);
  });

  ipcMain.handle('app:action', async (_e, serial, action, items) => {
    items = (items || []).filter((i) => PKG_RE.test(i.pkg));
    if (!items.length) return false;
    const names = items.slice(0, 8).map((i) => i.pkg).join('\n') + (items.length > 8 ? '\n...' : '');
    if (action === 'uninstall') {
      const sys = items.some((i) => !i.user);
      if (!await confirm(`Desinstalar ${items.length} app(s)?`,
        names + (sys ? '\n\nApps do sistema são removidos só para o usuário atual (user 0).' : ''), 'Desinstalar')) return false;
    }
    if (action === 'clear' && !await confirm(`Limpar os dados de ${items.length} app(s)?`, names + '\n\nIsso apaga contas, configurações e arquivos do app.', 'Limpar dados')) return false;
    for (const it of items) {
      let r;
      if (action === 'uninstall') r = it.user ? await adb.run(['uninstall', it.pkg], serial, { timeout: LONG }) : await sh(serial, `pm uninstall --user 0 ${it.pkg}`);
      else if (action === 'clear') r = await sh(serial, `pm clear ${it.pkg}`);
      else if (action === 'stop') r = await sh(serial, `am force-stop ${it.pkg}`);
      else if (action === 'launch') r = await sh(serial, `monkey -p ${it.pkg} -c android.intent.category.LAUNCHER 1`);
      else if (action === 'disable') r = await sh(serial, `pm disable-user --user 0 ${it.pkg}`);
      else if (action === 'enable') r = await sh(serial, `pm enable ${it.pkg}`);
      else if (action === 'settings') r = await sh(serial, `am start -a android.settings.APPLICATION_DETAILS_SETTINGS -d package:${it.pkg}`);
      else return false;
      log(`[${serial}] ${it.pkg}: ${text(r).split('\n').filter(Boolean).pop() || 'ok'}`);
    }
    return true;
  });

  ipcMain.handle('app:backup', async (_e, serial, pkgs, withData) => {
    pkgs = (pkgs || []).filter((p) => PKG_RE.test(p));
    if (!pkgs.length) return false;
    const dest = await pickDir('Salvar backup no PC em...');
    if (!dest) return false;
    for (const pkg of pkgs) {
      const files = text(await sh(serial, `pm path ${pkg}`)).split(/\r?\n/).filter((l) => l.startsWith('package:')).map((l) => l.slice(8).trim());
      if (!files.length) { log(`[${serial}] ${pkg}: APK não encontrado`); continue; }
      const dir = path.join(dest, pkg);
      fs.mkdirSync(dir, { recursive: true });
      for (const f of files) log(`[${serial}] ${pkg}: ${text(await adb.run(['pull', f, dir], serial, { timeout: LONG }))}`);
      if (withData) {
        log(`[${serial}] ${pkg}: backup de dados — confirme na tela do aparelho (pode não funcionar no Android 12+)...`);
        const r = await adb.run(['backup', '-f', path.join(dest, `${pkg}.ab`), pkg], serial, { timeout: 10 * 60 * 1000 });
        log(`[${serial}] ${pkg}: ${text(r) || 'backup de dados finalizado'}`);
      }
    }
    log(`Backup concluído em ${dest}`);
    return true;
  });
}

module.exports = { register };

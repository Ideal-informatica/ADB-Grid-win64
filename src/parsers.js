'use strict';
// Funções puras (sem Electron) para interpretar a saída de `ls -l` e `pm list packages`.
const posix = require('path').posix;

const DATE = '(\\d{4}-\\d{2}-\\d{2}\\s+\\d{2}:\\d{2}(?::\\d{2})?|[A-Z][a-z]{2}\\s+\\d{1,2}\\s+(?:\\d{2}:\\d{2}|\\d{4}))';
// permissões | [links] | dono | grupo | [tamanho] | data | nome
const LS_RE = new RegExp(`^([\\-dlbcps][rwxsStT\\-]{9})[.+]?\\s+(?:(\\d+)\\s+)?(\\S+)\\s+(\\S+)\\s+(?:(\\d+)\\s+)?${DATE}\\s+(.+)$`);

function parseLs(out) {
  const entries = [];
  for (const line of String(out).split(/\r?\n/)) {
    const m = LS_RE.exec(line.trimEnd());
    if (!m) continue;
    const type = m[1][0] === 'd' ? 'd' : m[1][0] === 'l' ? 'l' : 'f';
    let name = m[7];
    let target = null;
    if (type === 'l') {
      const i = name.indexOf(' -> ');
      if (i >= 0) { target = name.slice(i + 4); name = name.slice(0, i); }
    }
    if (name === '.' || name === '..') continue;
    entries.push({ name, type, size: m[5] !== undefined ? Number(m[5]) : null, date: m[6], perms: m[1], owner: m[3], target });
  }
  return entries;
}

// `pm list packages -f` -> "package:/data/app/.../base.apk=com.exemplo"; sem -f -> "package:com.exemplo"
function parsePkgList(out) {
  const apps = [];
  for (const line of String(out).split(/\r?\n/)) {
    const l = line.trim();
    if (!l.startsWith('package:')) continue;
    const body = l.slice(8);
    const i = body.lastIndexOf('=');
    if (i > 0 && body.startsWith('/')) apps.push({ pkg: body.slice(i + 1), path: body.slice(0, i) });
    else apps.push({ pkg: body, path: '' });
  }
  return apps;
}

function normDir(p) {
  let d = posix.normalize('/' + String(p || '/sdcard').trim());
  if (!d.endsWith('/')) d += '/';
  return d;
}

// Saída de `Server list_apps=true`: " * Nome        pacote" (sistema) / " - Nome        pacote" (usuário).
// Nomes com mais de 30 caracteres quebram: o pacote vem na linha seguinte.
function parseAppLabels(out) {
  const map = new Map();
  const PKG = '[A-Za-z][A-Za-z0-9_]*(?:\\.[A-Za-z0-9_]+)+';
  const one = new RegExp(`^\\s*[*-] (.*?)\\s+(${PKG})\\s*$`);
  const head = /^ [*-] (.*)$/;
  const tail = new RegExp(`^\\s+(${PKG})\\s*$`);
  let pending = null;
  for (const raw of String(out).split(/\r?\n/)) {
    let m = one.exec(raw);
    if (m) { map.set(m[2], m[1].trim()); pending = null; continue; }
    m = head.exec(raw);
    if (m) { pending = m[1].trim(); continue; }
    if (pending !== null) { m = tail.exec(raw); if (m) map.set(m[1], pending); pending = null; }
  }
  return map;
}

// Saída do script da Visão Geral: seções "##chave" seguidas dos valores.
function parseOverview(text) {
  const sec = {};
  let key = null;
  for (const line of String(text).split(/\r?\n/)) {
    const m = /^##(\w+)$/.exec(line);
    if (m) { key = m[1]; sec[key] = []; } else if (key) sec[key].push(line);
  }
  const one = (k) => (sec[k] || []).join('\n').trim();
  const clean = (v) => (v === 'null' ? '' : v);
  const model = one('model');
  const num = (re, s) => { const m = re.exec(s); return m ? Number(m[1]) : null; };

  const df = (sec.df || []).slice(1).join(' ').trim().split(/\s+/);
  const total = df.length >= 6 ? Number(df[df.length - 5]) : NaN;
  const used = df.length >= 6 ? Number(df[df.length - 4]) : NaN;
  const memKb = num(/MemTotal:\s+(\d+)/, one('mem'));

  const wm = (label, s) => (new RegExp(`${label}:\\s*(\\S+)`).exec(s) || [])[1];
  const size = wm('Override size', one('wmsize')) || wm('Physical size', one('wmsize')) || '';
  const phys = wm('Physical size', one('wmsize')) || '';
  const dens = wm('Override density', one('wmdens')) || wm('Physical density', one('wmdens')) || '';
  const physDens = wm('Physical density', one('wmdens')) || '';

  const wifi = one('wifi');
  const ssid = (/SSID: "?([^",]*)"?,/.exec(wifi) || [])[1] || '';
  const ipM = (/IP: \/?(\d+\.\d+\.\d+\.\d+)/.exec(wifi) || /inet (\d+\.\d+\.\d+\.\d+)/.exec(one('ip')) || [])[1] || '';
  const mac = ((/MAC: ([0-9a-f:]{17})/i.exec(wifi) || [])[1] || one('mac').split('\n')[0] || '').trim();
  const cpus = one('cpus');
  const platform = one('platform') || one('hardware');
  const font = clean(one('font'));
  return {
    name: clean(one('name')) || model, brand: one('brand'), model, serial: one('serial'),
    android: one('release') ? `Android ${one('release')}${one('sdk') ? ` (API ${one('sdk')})` : ''}` : '',
    kernel: one('kernel'),
    cpu: [platform, cpus ? `${cpus} Núcleos` : '', one('abi') ? `(${one('abi')})` : ''].filter(Boolean).join(' '),
    storage: total > 0 ? `${(used / 1e6).toFixed(2)}G / ${(total / 1e6).toFixed(2)}G` : '',
    memory: memKb ? `${(memKb / 1048576).toFixed(2)}G` : '',
    physRes: phys ? `${phys}${physDens ? ` (${physDens}dpi)` : ''}` : '',
    res: size ? `${size}${dens ? ` (${dens}dpi)` : ''}` : '',
    fontScale: font ? `${font}x` : '1x', wifi: ssid, ip: ipM, mac,
  };
}

// Saída do comando da barra de status: linhas do `dumpsys battery`, "##focus" e linhas do `dumpsys window`.
// Volume de mídia pelo `dumpsys audio` (plano B quando `cmd media_session` não responde, como em alguns MIUI)
function parseAudioStream(text) {
  const t = String(text);
  if (!/STREAM_MUSIC/.test(t)) return null;
  const max = /Max:\s*(\d+)/.exec(t);
  const min = /Min:\s*(\d+)/.exec(t);
  const cur = /Current:\s*(.+)/.exec(t);
  if (!max || !cur) return null;
  const dev = (/Devices:\s*(\w+)/.exec(t) || [])[1];
  let v = dev ? new RegExp(`\\(${dev}\\):\\s*(\\d+)`).exec(cur[1]) : null;
  if (!v) v = /\(speaker\):\s*(\d+)/.exec(cur[1]) || /\):\s*(\d+)/.exec(cur[1]);
  return v ? { level: Number(v[1]), min: min ? Number(min[1]) : 0, max: Number(max[1]), muted: /Muted:\s*true/.test(t) } : null;
}

// Saída do comando da barra de status: linhas do `dumpsys battery`, depois seções "##focus", "##vol" e "##audio".
function parseStatus(text) {
  const sec = { bat: '' };
  let key = 'bat';
  for (const line of String(text).split(/\r?\n/)) {
    const m = /^##(\w+)$/.exec(line);
    if (m) { key = m[1]; sec[key] = ''; } else sec[key] += `${line}\n`;
  }
  const bat = sec.bat;
  const focus = sec.focus || '';
  const vm = /volume is (\d+) in range \[(\d+)\.\.(\d+)\]/i.exec(sec.vol || '');
  const audio = parseAudioStream(sec.audio || '');
  const volume = vm ? { level: Number(vm[1]), min: Number(vm[2]), max: Number(vm[3]), muted: !!(audio && audio.muted) } : audio;
  const num = (k) => { const m = new RegExp(`^\\s*${k}:\\s*(-?\\d+)`, 'm').exec(bat); return m ? Number(m[1]) : null; };
  const on = (k) => new RegExp(`^\\s*${k}:\\s*true`, 'm').test(bat);
  const level = num('level');
  const mv = num('voltage');
  const t10 = num('temperature');
  const battery = level === null ? null : {
    level, volt: mv !== null ? (mv / 1000).toFixed(2) : null, temp: t10 !== null ? (t10 / 10).toFixed(1) : null,
    charging: num('status') === 2 || on('AC powered') || on('USB powered') || on('Wireless powered'),
  };
  let activity = null;
  for (const line of focus.split(/\r?\n/)) {
    if (!/mCurrentFocus|mFocusedApp/.test(line) || /=null/.test(line)) continue;
    const m = [...line.matchAll(/([A-Za-z][\w.]*)\/([\w.$]+)/g)].pop();
    if (m) {
      const short = m[2].startsWith(`${m[1]}.`) ? m[2].slice(m[1].length) : m[2];     // com.x/com.x.ui.Main -> com.x/.ui.Main
      activity = { pkg: m[1], cls: m[2], text: `${m[1]}/${short}` };
      break;
    }
  }
  return { battery, activity, volume };
}

// ---- Apps: datas de instalação/uso e tamanho ----
// `dumpsys package packages | grep -E 'Package \[|firstInstallTime|lastUpdateTime'`
function parseInstallTimes(text) {
  const map = new Map();
  let cur = null;
  for (const line of String(text).split(/\r?\n/)) {
    const m = /Package \[([^\]]+)\]/.exec(line);
    if (m) { cur = m[1]; if (!map.has(cur)) map.set(cur, {}); continue; }
    if (!cur) continue;
    const rec = map.get(cur);
    let t = /firstInstallTime=(.+)$/.exec(line);
    if (t && !rec.installed) rec.installed = t[1].trim();
    t = /lastUpdateTime=(.+)$/.exec(line);
    if (t && !rec.updated) rec.updated = t[1].trim();
  }
  return map;
}

const pad = (n) => String(n).padStart(2, '0');
function fmtEpoch(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

// `dumpsys usagestats`: "package=com.x totalTimeUsed=... lastTimeUsed="2026-06-16 21:10:22" ..." (vários períodos: vale o mais recente)
function parseUsageStats(text) {
  const best = new Map();
  for (const line of String(text).split(/\r?\n/)) {
    const p = /package=(\S+)/.exec(line);
    const t = /lastTimeUsed=(?:"([^"]*)"|(\d+))/.exec(line);
    if (!p || !t) continue;
    let v = t[1];
    if (v === undefined) v = Number(t[2]) > 1e11 ? fmtEpoch(Number(t[2])) : '';
    if (!/^(19[7-9]\d|20\d\d)-/.test(v) || v.startsWith('1970')) continue;      // nunca usado
    if (!best.has(p[1]) || v > best.get(p[1])) best.set(p[1], v);
  }
  return best;
}

// `dumpsys diskstats`: listas JSON "Package Names", "App Sizes", "App Data Sizes", "Cache Sizes"
function parseDiskStats(text) {
  const arr = (name) => {
    const m = new RegExp(`${name}:\\s*(\\[[^\\n]*\\])`).exec(text);
    try { return m ? JSON.parse(m[1]) : []; } catch { return []; }
  };
  const names = arr('Package Names');
  const app = arr('App Sizes');
  const data = arr('App Data Sizes');
  const cache = arr('Cache Sizes');
  const map = new Map();
  names.forEach((n, i) => map.set(n, { app: app[i] || 0, data: data[i] || 0, cache: cache[i] || 0 }));   // data inclui o cache
  return map;
}

// `stat -c '%s %n' arquivo...` -> Map caminho -> bytes
function parseSizes(text) {
  const map = new Map();
  for (const l of String(text).split(/\r?\n/)) { const m = /^(\d+) (.+)$/.exec(l.trim()); if (m) map.set(m[2], Number(m[1])); }
  return map;
}

// ---- Arquivos: propriedades ----
const KIND = { 'regular file': 'Arquivo', 'regular empty file': 'Arquivo (vazio)', directory: 'Pasta', 'symbolic link': 'Link simbólico' };
// `stat -c '%F|%s|%A|%a|%U|%G|%x|%y|%z'`
function parseStat(line) {
  const f = String(line).trim().split('|');
  if (f.length < 9) return null;
  const t = (s) => s.replace(/\.\d+/, '').replace(/ [+-]\d{4}$/, '');
  return { kind: KIND[f[0]] || f[0], dir: f[0] === 'directory', size: Number(f[1]), perms: f[2], octal: f[3], owner: f[4], group: f[5],
    accessed: t(f[6]), modified: t(f[7]), changed: t(f[8]) };
}
// `du -sk caminho...` -> [{ kb, path }]
function parseDu(text) {
  return String(text).split(/\r?\n/).map((l) => /^(\d+)\s+(.+)$/.exec(l.trim())).filter(Boolean).map((m) => ({ kb: Number(m[1]), path: m[2] }));
}

// `dumpsys package <pacote>`: dados do app para a janela de propriedades
function parseAppInfo(text) {
  const t = String(text);
  const first = (re) => { const m = re.exec(t); return m ? m[1].trim() : ''; };
  const ver = /versionCode=(\d+)(?: minSdk=(\d+))?(?: targetSdk=(\d+))?/.exec(t) || [];
  const enabled = /User 0:[^\n]*\benabled=(\d)/.exec(t);
  const stopped = /User 0:[^\n]*\bstopped=(true|false)/.exec(t);
  const req = /requested permissions:\r?\n((?:\s{6,}[^\n]+\r?\n)+)/.exec(t);
  const granted = (t.match(/^\s+[\w.]+: granted=true/gm) || []).length;
  return {
    versionName: first(/versionName=(\S+)/), versionCode: ver[1] || '', minSdk: ver[2] || '', targetSdk: ver[3] || '',
    installed: first(/firstInstallTime=(.+)/), updated: first(/lastUpdateTime=(.+)/), installer: first(/installerPackageName=(\S+)/),
    uid: first(/userId=(\d+)/), codePath: first(/codePath=(\S+)/), dataDir: first(/dataDir=(\S+)/), abi: first(/primaryCpuAbi=(\S+)/),
    system: /\bflags=\[[^\]]*\bSYSTEM\b/.test(t),
    state: enabled ? ({ 0: 'Padrão (ativado)', 1: 'Ativado', 2: 'Desativado', 3: 'Desativado pelo usuário', 4: 'Desativado até o uso' }[enabled[1]] || enabled[1]) : '',
    stopped: stopped ? stopped[1] === 'true' : null,
    requested: req ? req[1].split(/\r?\n/).filter((l) => l.trim()).length : 0, granted,
  };
}

const shq = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;     // aspas seguras para o shell do aparelho
const PKG_RE = /^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z0-9_]+)+$/;

module.exports = { parseLs, parsePkgList, parseAppLabels, parseOverview, parseStatus, parseAppInfo, parseInstallTimes, parseUsageStats, parseDiskStats, parseSizes, parseStat, parseDu, normDir, shq, PKG_RE };

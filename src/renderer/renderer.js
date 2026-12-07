'use strict';
const grid = document.getElementById('grid');
const logEl = document.getElementById('log');
const tiles = new Map();

const log = (t) => api.log(t);   // o main guarda o histórico e envia para todas as janelas de log
const addLog = (t) => { logEl.textContent += t + '\n'; logEl.scrollTop = logEl.scrollHeight; };
const selected = () => [...tiles.values()].filter((t) => t.check.checked).map((t) => t.serial);

// "avc1.PPCCLL" a partir do SPS (Annex B) do pacote de configuração
function codecFromSps(buf) {
  for (let i = 0; i + 6 < buf.length; i++) {
    if (buf[i] === 0 && buf[i + 1] === 0 && buf[i + 2] === 1 && (buf[i + 3] & 0x1f) === 7) {
      const hex = (n) => n.toString(16).padStart(2, '0');
      return 'avc1.' + hex(buf[i + 4]) + hex(buf[i + 5]) + hex(buf[i + 6]);
    }
  }
  return 'avc1.42e01f';
}

// Decodificação H.264 (WebCodecs). Cuidados para não acumular atraso:
//  - se a fila de decodificação cresce, descarta quadros intermediários e pede um quadro-chave novo ao aparelho;
//  - quadro oculto (outra aba, modo ampliado, fora da tela) não é decodificado nem desenhado;
//  - o desenho usa o tamanho em que o quadro realmente aparece (não o da tela inteira do celular).
const MAX_QUEUE = 3;
let hwAccel = true;                                 // decodificação pela placa de vídeo (caixa "GPU" da barra)
try { hwAccel = localStorage.getItem('hw') !== '0'; } catch {}
let showStats = false;
try { showStats = localStorage.getItem('stats') === '1'; } catch {}

class Player {
  constructor(canvas, hooks) {
    this.canvas = canvas;
    this.hooks = hooks;                             // { onFrame(), onError(msg), requestKeyframe() }
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.session = null;
    this.size = { w: 0, h: 0 };
    this.cfg = null;
    this.needKey = true;
    this.latest = null;
    this.visible = true;
    this.sw = false;                                // a placa de vídeo falhou: usa software
    this.box = null;
    this.stat = { drawn: 0, dropped: 0 };
    this._newDecoder();
    if (typeof ResizeObserver !== 'undefined') {
      this.ro = new ResizeObserver(() => { this.box = { w: canvas.clientWidth, h: canvas.clientHeight }; });
      this.ro.observe(canvas);
    }
    const draw = () => {
      const f = this.latest;
      if (f) {
        this.latest = null;
        if (this.visible) this._draw(f);
        f.close();
      }
      this.raf = requestAnimationFrame(draw);
    };
    draw();
  }

  _draw(f) {
    const fw = f.displayWidth;
    const fh = f.displayHeight;
    const box = this.box || { w: this.canvas.clientWidth, h: this.canvas.clientHeight };
    const dpr = window.devicePixelRatio || 1;
    const s = box.w && box.h ? Math.min(1, (box.w * dpr) / fw, (box.h * dpr) / fh) : 1;
    const tw = Math.max(2, Math.round(fw * s));
    const th = Math.max(2, Math.round(fh * s));
    if (this.canvas.width !== tw || this.canvas.height !== th) {
      this.canvas.width = tw;
      this.canvas.height = th;
      this.ctx.imageSmoothingQuality = 'medium';
    }
    this.ctx.drawImage(f, 0, 0, tw, th);
    this.stat.drawn++;
    this.hooks.onFrame();
  }

  _newDecoder() {
    this.decoder = new VideoDecoder({
      output: (f) => {
        this.size = { w: f.displayWidth, h: f.displayHeight };
        if (this.latest) { this.latest.close(); this.stat.dropped++; }
        this.latest = f;
      },
      error: (e) => {
        this.needKey = true;
        this.cfg = null;
        if (hwAccel && !this.sw) { this.sw = true; this.hooks.onError?.('a placa de vídeo falhou; usando decodificação por software'); }
        else this.hooks.onError?.(e.message);
        this.hooks.requestKeyframe();
      },
    });
  }

  resetDecoder() {                                  // troca GPU/software: recria o decodificador e recomeça de um quadro-chave
    this.sw = false;
    this.needKey = true;
    this.cfg = null;
    try { this.decoder.close(); } catch {}
    this._newDecoder();
    this.hooks.requestKeyframe();
  }

  setVisible(v) {
    this.visible = v;
    this.needKey = true;                            // ao esconder ou mostrar, só volta a decodificar a partir de um quadro-chave
    if (!v && this.latest) { this.latest.close(); this.latest = null; }
  }

  push(p) {
    if (p.session) { this.session = { w: p.width, h: p.height }; return; }
    if (p.config) {                                 // SPS+PPS: (re)configura o decodificador
      if (this.decoder.state === 'closed') this._newDecoder();
      else this.decoder.reset();
      try {
        this.decoder.configure({ codec: codecFromSps(p.data), optimizeForLatency: true, avc: { format: 'annexb' },
          hardwareAcceleration: hwAccel && !this.sw ? 'prefer-hardware' : 'prefer-software' });
      } catch (e) { this.hooks.onError?.('configure: ' + e.message); return; }
      this.cfg = p.data;
      this.needKey = true;
      return;
    }
    if (!this.visible || this.decoder.state !== 'configured') return;
    let data = p.data;
    let key = p.key;
    if (this.cfg) {                                 // junta a configuração ao primeiro quadro
      const merged = new Uint8Array(this.cfg.length + data.length);
      merged.set(this.cfg);
      merged.set(data, this.cfg.length);
      data = merged;
      key = true;
      this.cfg = null;
    }
    if (this.needKey && !key) return;
    if (!key && this.decoder.decodeQueueSize > MAX_QUEUE) {   // atrasado: descarta e pede um quadro-chave novo
      this.needKey = true;
      this.stat.dropped++;
      this.hooks.requestKeyframe();
      return;
    }
    this.needKey = false;
    try {
      this.decoder.decode(new EncodedVideoChunk({ type: key ? 'key' : 'delta', timestamp: p.pts, data }));
    } catch (e) { this.hooks.onError?.('decode: ' + e.message); }
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    if (this.ro) this.ro.disconnect();
    try { this.decoder.close(); } catch {}
    if (this.latest) this.latest.close();
  }
}

class Tile {
  constructor({ serial, model }) {
    this.serial = serial;
    const el = (this.el = document.createElement('div'));
    el.className = 'tile';
    el.addEventListener('pointerdown', () => { if (typeof sbSelect === 'function') sbSelect(serial); }, true);   // clicar no quadro = aparelho da barra
    if (typeof currentDevice !== 'undefined' && currentDevice === serial) el.classList.add('active');
    el.innerHTML = `
      <div class="top"><input type="checkbox"><label title="${serial}">${model}</label><button data-a="only" title="Selecionar só este">①</button><button data-a="audio" title="Ouvir o áudio deste aparelho">🔇</button><button data-a="scrcpy" title="Abrir no scrcpy (janela própria)">🖥</button><button data-a="focus" title="Ampliar / voltar">⤢</button></div>
      <div class="screen"><canvas></canvas><div class="stats"></div><div class="status">Aguardando...</div></div>
      <div class="btns"><button data-k="4">◀</button><button data-k="3">●</button><button data-k="187">▢</button><button data-k="shot">📷</button></div>`;
    this.check = el.querySelector('input');
    this.statusEl = el.querySelector('.status');
    const canvas = el.querySelector('canvas');
    this.statsEl = el.querySelector('.stats');
    this.visible = true;
    this.inView = true;
    this._kf = 0;
    this.player = new Player(canvas, {
      onFrame: () => { if (!this.statusEl.classList.contains('hide') && performance.now() - this.statusAt > 1500) this.statusEl.classList.add('hide'); },
      onError: (m) => { this.setStatus('Erro de vídeo: ' + m); log(`[${serial}] erro de vídeo: ${m}`); },
      requestKeyframe: () => { const t = performance.now(); if (t - this._kf > 1200) { this._kf = t; api.keyframe(serial); } },
    });
    this.canvas = canvas;
    canvas.tabIndex = 0;                 // recebe o foco do teclado ao clicar
    canvas.addEventListener('focus', () => { api.clipSync(serial); if (typeof sbSelect === 'function') sbSelect(serial); });
    if (typeof IntersectionObserver !== 'undefined') {      // fora da área visível (rolagem): não decodifica
      this.io = new IntersectionObserver((es) => { this.inView = es[es.length - 1].isIntersecting; updateVisibility(); });
      this.io.observe(el);
    }

    el.querySelectorAll('.btns button').forEach((b) => b.addEventListener('click', () => {
      b.dataset.k === 'shot' ? api.screenshot(serial) : api.key(serial, Number(b.dataset.k));
    }));
    el.querySelector('[data-a=only]').addEventListener('click', () => selectOnly(serial));
    el.dataset.serial = serial;
    this.audioBtn = el.querySelector('[data-a=audio]');
    this.audioBtn.addEventListener('click', () => {
      if (!audioSt.enabled) { $('audio').checked = true; api.setAudio(true); api.selectAudio(serial); }
      else api.selectAudio(audioSt.serial === serial ? null : serial);
    });
    el.querySelector('[data-a=scrcpy]').addEventListener('click', () => api.scrcpy(serial, $('sargs').value));
    el.querySelector('[data-a=focus]').addEventListener('click', () => toggleFocus(serial));
    el.querySelector('label').addEventListener('dblclick', () => toggleFocus(serial));
    this._bindPointer();
    this._bindKeyboard();
  }

  setStatus(text) {
    this.statusAt = performance.now();
    this.statusEl.textContent = text;
    this.statusEl.classList.toggle('hide', !text);          // texto vazio = some
  }

  setExternal(open) {                                        // aberto numa janela do scrcpy: quadro em cinza e aviso em destaque
    this.el.classList.toggle('external', open);
    if (!open) this.setStatus('');
  }

  setVisible(v) {
    if (v === this.visible) return;
    this.visible = v;
    this.player.setVisible(v);
    api.videoVisible(this.serial, v);
  }

  updateStats(last) {
    const s = this.player.stat;
    this.statsEl.textContent = `${s.drawn - (last.drawn || 0)} fps · fila ${this.player.decoder.decodeQueueSize || 0} · perdidos ${s.dropped}${this.player.sw ? ' · SW' : ''}`;
    last.drawn = s.drawn;
  }

  // posição do ponteiro em pixels do quadro de vídeo (considera as faixas do object-fit: contain)
  _point(ev) {
    const { w, h } = this.player.session || this.player.size;
    if (!w) return null;
    const r = this.canvas.getBoundingClientRect();
    const s = Math.min(r.width / w, r.height / h);
    const ox = r.left + (r.width - w * s) / 2;
    const oy = r.top + (r.height - h * s) / 2;
    const clamp = (v, max) => Math.max(0, Math.min(max - 1, Math.round(v)));
    return { x: clamp((ev.clientX - ox) / s, w), y: clamp((ev.clientY - oy) / s, h), w, h };
  }

  // Teclado como no scrcpy: caracteres viram texto, teclas especiais viram eventos de tecla
  _bindKeyboard() {
    const KEYS = { Enter: 66, Backspace: 67, Delete: 112, Tab: 61, Escape: 111, ' ': 62, ArrowUp: 19, ArrowDown: 20,
      ArrowLeft: 21, ArrowRight: 22, Home: 122, End: 123, PageUp: 92, PageDown: 93, Insert: 124 };
    this.canvas.addEventListener('keydown', (ev) => {
      if (ev.isComposing || ev.key === 'Dead' || ev.key === 'Process') return;
      const ctrl = ev.ctrlKey && !ev.altKey;          // Ctrl+Alt = AltGr (ABNT2), vira texto
      const k = ev.key;
      const kl = k.toLowerCase();
      if (ctrl && (kl === 'v' || kl === 'c' || kl === 'x')) {   // área de transferência nos dois sentidos
        if (kl === 'v') api.paste(this.serial); else api.copy(this.serial, kl === 'x');
        ev.preventDefault(); ev.stopPropagation();
        return;
      }
      let meta = 0;
      if (ev.shiftKey) meta |= 0x41;                  // SHIFT_ON | SHIFT_LEFT_ON
      if (ctrl) meta |= 0x3000;                       // CTRL_ON | CTRL_LEFT_ON
      if (ev.altKey && !ev.ctrlKey) meta |= 0x12;     // ALT_ON | ALT_LEFT_ON
      let handled = true;
      if (KEYS[k] !== undefined) api.key(this.serial, KEYS[k], meta);
      else if (ctrl && /^[a-z]$/i.test(k)) api.key(this.serial, 29 + k.toLowerCase().charCodeAt(0) - 97, meta);
      else if (ctrl && /^[0-9]$/.test(k)) api.key(this.serial, 7 + Number(k), meta);
      else if (!ev.ctrlKey && !ev.metaKey && [...k].length === 1) api.text(this.serial, k);
      else handled = false;
      if (handled) { ev.preventDefault(); ev.stopPropagation(); }
    });
  }

  _bindPointer() {
    const c = this.canvas;
    let down = false;
    let pending = null;
    let last = null;
    const flush = () => {
      if (pending) { api.touch(this.serial, 'move', pending.x, pending.y, pending.w, pending.h); pending = null; }
    };
    c.addEventListener('contextmenu', (ev) => ev.preventDefault());
    c.addEventListener('pointerdown', (ev) => {
      if (ev.button !== 0) {               // padrão do scrcpy: direito = voltar, meio = home, 4º botão = recentes
        ev.preventDefault();
        if (ev.button === 2) api.back(this.serial);
        else if (ev.button === 1) api.key(this.serial, 3);
        else if (ev.button === 3) api.key(this.serial, 187);
        return;
      }
      const p = this._point(ev);
      if (!p) return;
      down = true;
      last = p;
      c.focus();
      c.setPointerCapture(ev.pointerId);
      api.touch(this.serial, 'down', p.x, p.y, p.w, p.h);
    });
    c.addEventListener('pointermove', (ev) => {
      if (!down) return;
      const p = this._point(ev);
      if (!p) return;
      last = p;
      if (!pending) requestAnimationFrame(flush);   // no máximo 1 evento por quadro
      pending = p;
    });
    const up = () => {
      if (!down) return;
      down = false;
      flush();
      api.touch(this.serial, 'up', last.x, last.y, last.w, last.h);
    };
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
    c.addEventListener('wheel', (ev) => {
      const p = this._point(ev);
      if (p) api.scroll(this.serial, p.x, p.y, p.w, p.h, -Math.sign(ev.deltaY));
      ev.preventDefault();
    }, { passive: false });
  }

  destroy() {
    if (this.io) this.io.disconnect();
    this.player.destroy();
    this.el.remove();
  }
}

// ---- áudio: decodifica Opus com WebCodecs e toca com WebAudio (um aparelho por vez)
class AudioPlayer {
  constructor() { this.ctx = null; this.decoder = null; this.next = 0; }
  reset() { try { this.decoder?.close(); } catch {} this.decoder = null; this.next = 0; }
  push(p) {
    if (!this.ctx) this.ctx = new AudioContext({ sampleRate: 48000, latencyHint: 'interactive' });
    if (this.ctx.state === 'suspended') this.ctx.resume();
    if (p.config) {
      this.reset();
      this.decoder = new AudioDecoder({ output: (d) => this.play(d), error: (e) => log('erro de áudio: ' + e.message) });
      this.decoder.configure({ codec: 'opus', sampleRate: 48000, numberOfChannels: 2, description: p.data });
      return;
    }
    if (this.decoder?.state !== 'configured') return;
    try { this.decoder.decode(new EncodedAudioChunk({ type: 'key', timestamp: p.pts, data: p.data })); } catch {}
  }
  play(d) {
    const n = d.numberOfFrames;
    const buf = this.ctx.createBuffer(d.numberOfChannels, n, d.sampleRate);
    for (let c = 0; c < d.numberOfChannels; c++) {
      const a = new Float32Array(n);
      d.copyTo(a, { planeIndex: c, format: 'f32-planar' });
      buf.copyToChannel(a, c);
    }
    d.close();
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.connect(this.ctx.destination);
    const now = this.ctx.currentTime;
    if (this.next < now + 0.02 || this.next > now + 0.4) this.next = now + 0.06;   // ~60 ms de buffer
    src.start(this.next);
    this.next += buf.duration;
  }
}
const audioPlayer = new AudioPlayer();
let audioSt = { enabled: false, serial: null };
function applyAudio() {
  $('audio').checked = audioSt.enabled;
  tiles.forEach((t, s) => {
    const on = audioSt.enabled && audioSt.serial === s;
    t.audioBtn.textContent = on ? '🔊' : '🔇';
    t.audioBtn.classList.toggle('on', on);
  });
}
api.onAudio((p) => audioPlayer.push(p));
api.onAudioReset(() => audioPlayer.reset());
api.onAudioState((st) => { audioSt = st; applyAudio(); });
document.getElementById('audio').addEventListener('change', (e) => api.setAudio(e.target.checked));

let focused = null;
function updateVisibility() {                       // só decodifica o que o usuário está vendo
  const onGrid = document.body.classList.contains('tab-grid') && !document.hidden;
  tiles.forEach((t) => t.setVisible(onGrid && !t.el.classList.contains('hidden') && t.inView));
}
document.addEventListener('visibilitychange', updateVisibility);

function layout() {
  grid.classList.toggle('focus', !!focused);
  tiles.forEach((t, s) => t.el.classList.toggle('hidden', !!focused && s !== focused));
  document.getElementById('unfocus').hidden = !focused;
  updateVisibility();
}
function toggleFocus(serial) { focused = focused === serial ? null : serial; layout(); }
function markActiveTile(serial) { tiles.forEach((t, s) => t.el.classList.toggle('active', s === serial)); }
function selectOnly(serial) { tiles.forEach((t, s) => { t.check.checked = s === serial; }); document.getElementById('all').checked = false; }

api.onDevices((list) => {
  const serials = new Set(list.map((d) => d.serial));
  for (const [s, t] of tiles) if (!serials.has(s)) { t.destroy(); tiles.delete(s); if (focused === s) focused = null; }
  for (const d of list) {
    if (!tiles.has(d.serial)) {
      const t = new Tile(d);
      t.check.checked = document.getElementById('all').checked;
      tiles.set(d.serial, t);
      grid.appendChild(t.el);
    }
  }
  layout();
  applyAudio();
});
api.onVideo((p) => tiles.get(p.serial)?.player.push(p));         // plano B (IPC comum) até a porta direta ser confirmada
window.addEventListener('message', (ev) => {                       // porta direta de vídeo (processo principal -> página)
  if (ev.data !== 'video-port' || !ev.ports.length) return;
  const port = ev.ports[0];
  port.onmessage = (m) => { const p = m.data; const t = tiles.get(p.serial); if (t) t.player.push(p); };
  port.postMessage('ready');
});
api.onExternal(({ serial, open }) => tiles.get(serial)?.setExternal(open));
api.onStatus(({ serial, text }) => tiles.get(serial)?.setStatus(text));
api.onLog(addLog);
api.onLogClear(() => { logEl.textContent = ''; });
api.onLogWindow((open) => document.body.classList.toggle('log-detached', open));
api.logHistory().then((l) => { logEl.textContent = l.length ? l.join('\n') + '\n' : ''; logEl.scrollTop = logEl.scrollHeight; });

const $ = (id) => document.getElementById(id);
const setCols = () => grid.style.setProperty('--cols', Math.max(1, Math.min(10, Number($('cols').value) || 4)));
$('cols').addEventListener('input', setCols);
$('quality').addEventListener('change', (e) => { try { localStorage.setItem('quality', e.target.value); } catch {} api.setQuality(e.target.value); });
try {                                                              // lembra a qualidade escolhida (vale antes de iniciar os vídeos)
  const q = localStorage.getItem('quality');
  if (q && [...$('quality').options].some((o) => o.value === q)) { $('quality').value = q; api.initQuality(q); }
} catch {}
$('hw').checked = hwAccel;
$('hw').addEventListener('change', (e) => { hwAccel = e.target.checked; try { localStorage.setItem('hw', hwAccel ? '1' : '0'); } catch {} tiles.forEach((t) => t.player.resetDecoder()); });
$('stats').checked = showStats;
document.body.classList.toggle('show-stats', showStats);
$('stats').addEventListener('change', (e) => { showStats = e.target.checked; try { localStorage.setItem('stats', showStats ? '1' : '0'); } catch {} document.body.classList.toggle('show-stats', showStats); });
const lastStats = new Map();
setInterval(() => { if (showStats) tiles.forEach((t, s) => t.updateStats(lastStats.get(s) || lastStats.set(s, {}).get(s))); }, 1000);
$('all').addEventListener('change', (e) => tiles.forEach((t) => { t.check.checked = e.target.checked; }));

const NONE_MSG = 'Nenhum aparelho marcado: use a caixinha no topo de cada quadro (ou "Todos").';
$('install').addEventListener('click', () => (selected().length ? api.install(selected()) : log(NONE_MSG)));
$('run').addEventListener('click', () => { if (!$('cmd').value.trim()) return; if (!selected().length) return log(NONE_MSG); api.shell(selected(), $('cmd').value.trim()); });
$('cmd').addEventListener('keydown', (e) => e.key === 'Enter' && $('run').click());

$('logclear').addEventListener('click', () => api.clearLog());
$('logcopy').addEventListener('click', () => navigator.clipboard.writeText(logEl.textContent));
$('logwin').addEventListener('click', () => api.openLogWindow());
$('logmax').addEventListener('click', () => {
  const on = document.body.classList.toggle('log-max');
  $('logmax').textContent = on ? '⤡ Restaurar' : '⤢ Maximizar';
});
$('unfocus').addEventListener('click', () => { focused = null; layout(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && focused) { focused = null; layout(); } });

// arrastar e soltar: .apk instala; outros arquivos vão para /sdcard/Download
window.addEventListener('dragover', (e) => { e.preventDefault(); document.body.classList.add('dragging'); });
window.addEventListener('dragleave', (e) => { if (!e.relatedTarget) document.body.classList.remove('dragging'); });
window.addEventListener('drop', (e) => {
  e.preventDefault();
  document.body.classList.remove('dragging');
  const paths = [...e.dataTransfer.files].map((f) => api.pathForFile(f)).filter(Boolean);
  if (!paths.length) return;
  if (document.body.classList.contains('tab-files')) return filesDrop(paths);   // aba Arquivos: envia para a pasta aberta
  const tile = e.target.closest?.('.tile');          // soltar sobre um aparelho = só nele
  const targets = tile ? [tile.dataset.serial] : selected();
  if (!targets.length) return log(NONE_MSG);
  api.drop(targets, paths);
});

api.version().then((v) => { document.title = `ADB Grid v${v}`; });
window.addEventListener('focus', () => {          // voltou para a janela: sincroniza o clipboard do PC
  const t = document.activeElement?.closest?.('.tile');
  if (t) api.clipSync(t.dataset.serial);
});
setCols();

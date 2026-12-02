'use strict';

// Types d'événements stylet (identiques côté serveur)
const HOVER = 0, DOWN = 1, MOVE = 2, UP = 3, LEAVE = 4;
const FLAG_BARREL = 1, FLAG_ERASER = 2;

const PRESETS = {
  krita: {
    name: 'Krita',
    keys: `↶ Annuler = ctrl+z
↷ Rétablir = ctrl+shift+z
✎ Pinceau = b
⌫ Gomme = e
✋ Déplacer = space (maintenir)
◉ Pipette = ctrl (maintenir)
⟲ Pivoter = shift+space (maintenir)
＋ Zoom = plus
－ Zoom = minus
[ Taille = [
] Taille = ]`,
  },
  photoshop: {
    name: 'Photoshop',
    keys: `↶ Annuler = ctrl+z
↷ Rétablir = ctrl+shift+z
✎ Pinceau = b
⌫ Gomme = e
✋ Main = space (maintenir)
◉ Pipette = alt (maintenir)
⟲ Rotation = r (maintenir)
＋ Zoom = ctrl+plus
－ Zoom = ctrl+minus
[ Taille = [
] Taille = ]`,
  },
  clip: {
    name: 'Clip Studio Paint',
    keys: `↶ Annuler = ctrl+z
↷ Rétablir = ctrl+y
✎ Plume = p
⌫ Gomme = e
✋ Main = space (maintenir)
◉ Pipette = alt (maintenir)
＋ Zoom = ctrl+plus
－ Zoom = ctrl+minus
[ Taille = [
] Taille = ]`,
  },
  generic: {
    name: 'Autre logiciel (Paint, MediBang, GIMP…)',
    keys: `↶ Annuler = ctrl+z
↷ Rétablir = ctrl+y
✋ Main = space (maintenir)
＋ Zoom = ctrl+plus
－ Zoom = ctrl+minus`,
  },
};

const ZONES = {
  full: [0, 0, 1, 1],
  c75: [0.125, 0.125, 0.75, 0.75],
  c50: [0.25, 0.25, 0.5, 0.5],
  left: [0, 0, 0.5, 1],
  right: [0.5, 0, 0.5, 1],
};

const DEFAULTS = {
  code: '',
  zone: 'full',
  fit: 'ratio',
  curve: 0,
  touch: 'ignore',
  barrel: 'right',
  preview: true,
  leftHanded: false,
  preset: 'krita',
  keys: PRESETS.krita.keys,
};

const $ = (s) => document.querySelector(s);
const settings = Object.assign({}, DEFAULTS, JSON.parse(localStorage.getItem('tablette-settings') || '{}'));
const save = () => localStorage.setItem('tablette-settings', JSON.stringify(settings));

let ws = null;
let info = null;           // infos envoyées par le serveur
let wantConnected = false;
let retryTimer = null;
let pingTimer = null;
let latency = null;

// =====================================================================
// Connexion
// =====================================================================
function connect() {
  clearTimeout(retryTimer);
  if (ws) { ws.onclose = null; ws.close(); }
  wantConnected = true;
  setStatus('Connexion…');
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  ws = new WebSocket(`${proto}://${location.host}/ws?code=${encodeURIComponent(settings.code)}`);

  ws.onopen = () => {
    clearInterval(pingTimer);
    pingTimer = setInterval(() => send({ t: 'ping', n: performance.now() }), 2000);
  };

  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.t === 'info') {
      info = msg;
      showDraw();
      updateMonitors();
      layout();
      updateChip();
    } else if (msg.t === 'pong') {
      latency = Math.round(performance.now() - msg.n);
      updateChip();
    } else if (msg.t === 'error') {
      wantConnected = false;
      showConnect(msg.m, true);
    } else if (msg.t === 'warn') {
      console.warn('Serveur :', msg.m);
    }
  };

  ws.onclose = () => {
    clearInterval(pingTimer);
    latency = null;
    if (!wantConnected) return;
    updateChip('Connexion perdue – nouvel essai…', true);
    setStatus('PC injoignable – nouvel essai…', true);
    retryTimer = setTimeout(connect, 1500);
  };
}

function send(obj) {
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(obj));
}

function setStatus(text, error = false) {
  const el = $('#connect-status');
  el.textContent = text || '';
  el.classList.toggle('error', error);
}

function showConnect(message, error) {
  $('#draw').classList.add('hidden');
  $('#connect').classList.remove('hidden');
  $('#code').value = settings.code;
  setStatus(message, error);
}

function showDraw() {
  $('#connect').classList.add('hidden');
  $('#draw').classList.remove('hidden');
}

function updateChip(text, bad = false) {
  const chip = $('#chip');
  if (!text) {
    if (!info) return;
    const parts = ['PC connecté'];
    if (latency != null) parts.push(`${latency} ms`);
    parts.push(info.pressure ? 'pression ✓' : 'sans pression');
    text = parts.join(' · ');
  }
  chip.textContent = text;
  chip.classList.toggle('bad', bad);
  chip.classList.toggle('good', !bad);
}

$('#connect-form').addEventListener('submit', (e) => {
  e.preventDefault();
  settings.code = $('#code').value.trim();
  save();
  connect();
});

// =====================================================================
// Surface de dessin : dimensions
// =====================================================================
const pad = $('#pad');
const stage = $('#stage');
const canvas = $('#preview');
const ctx = canvas.getContext('2d');
const cursor = document.createElement('div');
cursor.id = 'cursor';
Object.assign(cursor.style, {
  position: 'absolute', width: '14px', height: '14px', margin: '-7px 0 0 -7px',
  border: '2px solid #6c8cff', borderRadius: '50%', pointerEvents: 'none', display: 'none',
});
pad.appendChild(cursor);

function currentMonitor() {
  if (!info || !info.monitors.length) return { w: 16, h: 9 };
  return info.monitors[Math.min(info.monitor, info.monitors.length - 1)];
}

function layout() {
  const z = ZONES[settings.zone] || ZONES.full;
  const r = stage.getBoundingClientRect();
  const availW = r.width - 20, availH = r.height - 20;
  let w = availW, h = availH;
  if (settings.fit === 'ratio') {
    const m = currentMonitor();
    const ratio = (m.w * z[2]) / (m.h * z[3]);
    if (availW / availH > ratio) w = availH * ratio; else h = availW / ratio;
  }
  pad.style.width = `${Math.floor(w)}px`;
  pad.style.height = `${Math.floor(h)}px`;
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.floor(w * dpr);
  canvas.height = Math.floor(h * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener('resize', layout);
document.addEventListener('fullscreenchange', () => setTimeout(layout, 50));

// =====================================================================
// Stylet
// =====================================================================
const contacts = new Map();  // pointerId -> {x, y}
let lastPenTime = -1e9;
let clearTimer = null;

function curve(p) {
  return Math.pow(Math.max(0, Math.min(1, p)), Math.pow(2.8, settings.curve));
}

function accepts(e) {
  if (e.pointerType === 'pen' || e.pointerType === 'mouse') return true;
  if (e.pointerType === 'touch' && settings.touch === 'mouse') {
    // Anti-paume : pas de doigt pendant que le stylet est actif
    return performance.now() - lastPenTime > 1000 && ![...contacts.keys()].length;
  }
  return false;
}

function flagsOf(e) {
  let f = 0;
  if (e.buttons & 32) f |= FLAG_ERASER;          // gomme du stylet (si présente)
  if (e.buttons & 2) {                           // bouton latéral du S Pen
    if (settings.barrel === 'right') f |= FLAG_BARREL;
    else if (settings.barrel === 'eraser') f |= FLAG_ERASER;
  }
  return f;
}

function pressureOf(e) {
  if (e.pointerType === 'pen') return curve(e.pressure);
  return 0.5;
}

const r5 = (v) => Math.round(v * 100000) / 100000;

function toEvent(kind, e, rect) {
  const x = (e.clientX - rect.left) / rect.width;
  const y = (e.clientY - rect.top) / rect.height;
  const touching = kind === DOWN || kind === MOVE;
  return [kind, r5(x), r5(y), touching ? r5(pressureOf(e)) : 0, e.tiltX || 0, e.tiltY || 0, flagsOf(e)];
}

function emit(events) {
  if (events.length) send({ t: 'p', a: ZONES[settings.zone] || ZONES.full, e: events });
}

function drawPreview(e, rect, from) {
  const x = e.clientX - rect.left, y = e.clientY - rect.top;
  cursor.style.display = 'block';
  cursor.style.left = `${x}px`;
  cursor.style.top = `${y}px`;
  if (!settings.preview || !from) return { x, y };
  ctx.strokeStyle = flagsOf(e) & FLAG_ERASER ? '#ff6b6b' : '#e8eaf0';
  ctx.lineCap = 'round';
  ctx.lineWidth = 0.5 + 5 * pressureOf(e);
  ctx.beginPath();
  ctx.moveTo(from.x, from.y);
  ctx.lineTo(x, y);
  ctx.stroke();
  return { x, y };
}

pad.addEventListener('pointerdown', (e) => {
  if (!accepts(e)) return;
  e.preventDefault();
  if (e.pointerType === 'pen') lastPenTime = performance.now();
  try { pad.setPointerCapture(e.pointerId); } catch (_) { /* événement synthétique */ }
  pad.classList.add('used');
  clearTimeout(clearTimer);
  const rect = pad.getBoundingClientRect();
  const pos = drawPreview(e, rect, null);
  contacts.set(e.pointerId, pos);
  emit([toEvent(DOWN, e, rect)]);
});

function onMove(e) {
  if (!accepts(e) && !contacts.has(e.pointerId)) return;
  if (e.pointerType === 'pen') lastPenTime = performance.now();
  const touching = contacts.has(e.pointerId);
  if (!touching && e.pointerType === 'touch') return;
  const rect = pad.getBoundingClientRect();
  const list = (e.getCoalescedEvents && e.getCoalescedEvents().length) ? e.getCoalescedEvents() : [e];
  const out = [];
  let last = contacts.get(e.pointerId);
  for (const ce of list) {
    out.push(toEvent(touching ? MOVE : HOVER, ce, rect));
    last = drawPreview(ce, rect, touching ? last : null);
  }
  if (touching) contacts.set(e.pointerId, last);
  emit(out);
}
pad.addEventListener('pointermove', onMove);

function onUp(e) {
  if (!contacts.has(e.pointerId)) return;
  contacts.delete(e.pointerId);
  const rect = pad.getBoundingClientRect();
  const evs = [toEvent(UP, e, rect)];
  // Doigt / souris : pas de survol après le contact
  if (e.pointerType !== 'pen' || e.type === 'pointercancel') {
    evs.push(toEvent(LEAVE, e, rect));
    cursor.style.display = 'none';
  }
  emit(evs);
  clearTimeout(clearTimer);
  clearTimer = setTimeout(() => ctx.clearRect(0, 0, canvas.width, canvas.height), 700);
}
pad.addEventListener('pointerup', onUp);
pad.addEventListener('pointercancel', onUp);

pad.addEventListener('pointerleave', (e) => {
  if (contacts.has(e.pointerId) || !accepts(e)) return;
  cursor.style.display = 'none';
  emit([toEvent(LEAVE, e, pad.getBoundingClientRect())]);
});

// Bloque menus contextuels, sélection, zoom, défilement
for (const type of ['contextmenu', 'selectstart', 'dragstart', 'gesturestart']) {
  document.addEventListener(type, (e) => {
    if (!e.target.closest('textarea, input')) e.preventDefault();
  });
}
document.addEventListener('touchmove', (e) => {
  if (!e.target.closest('dialog, #toolbar')) e.preventDefault();
}, { passive: false });

// =====================================================================
// Barre de raccourcis
// =====================================================================
function parseKeys(text) {
  const out = [];
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const i = line.lastIndexOf('=', line.length - 1);
    const sep = line.indexOf(' = ');
    const cut = sep >= 0 ? sep : i;
    if (cut <= 0) continue;
    const label = line.slice(0, cut).trim();
    let combo = line.slice(cut + (sep >= 0 ? 3 : 1)).trim();
    const hold = /\(maintenir\)/i.test(combo);
    combo = combo.replace(/\(maintenir\)/i, '').trim().toLowerCase();
    if (combo) out.push({ label, combo, hold });
  }
  return out;
}

function makeButton(label, onPress, onRelease) {
  const b = document.createElement('button');
  b.type = 'button';
  const m = label.match(/^(\S{1,2})\s+(.+)$/u);
  if (m && !/^[\p{L}\p{N}]/u.test(m[1])) {
    b.innerHTML = `<span class="ic"></span><span class="lb"></span>`;
    b.querySelector('.ic').textContent = m[1];
    b.querySelector('.lb').textContent = m[2];
  } else {
    b.textContent = label;
  }
  b.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    try { b.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }
    onPress(b);
  });
  if (onRelease) {
    const rel = () => onRelease(b);
    b.addEventListener('pointerup', rel);
    b.addEventListener('pointercancel', rel);
    b.addEventListener('lostpointercapture', rel);
  }
  return b;
}

function buildToolbar() {
  const bar = $('#toolbar');
  bar.innerHTML = '';
  for (const k of parseKeys(settings.keys)) {
    if (k.hold) {
      let down = false;
      const b = makeButton(k.label,
        (btn) => { if (!down) { down = true; btn.classList.add('on'); send({ t: 'k', c: k.combo, a: 'down' }); } },
        (btn) => { if (down) { down = false; btn.classList.remove('on'); send({ t: 'k', c: k.combo, a: 'up' }); } });
      b.classList.add('hold');
      b.title = `${k.combo} (maintenir)`;
      bar.appendChild(b);
    } else {
      const b = makeButton(k.label, () => send({ t: 'k', c: k.combo, a: 'tap' }));
      b.title = k.combo;
      bar.appendChild(b);
    }
  }
  const sep = document.createElement('div');
  sep.className = 'sep';
  bar.appendChild(sep);
  if (document.documentElement.requestFullscreen) {
    bar.appendChild(makeButton('⛶ Plein écran', toggleFullscreen));
  }
  bar.appendChild(makeButton('⚙ Réglages', openSettings));
}

function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => {});
}

// =====================================================================
// Réglages
// =====================================================================
const dlg = $('#settings');

function updateMonitors() {
  const sel = $('#opt-monitor');
  sel.innerHTML = '';
  (info?.monitors || []).forEach((m, i) => {
    const o = document.createElement('option');
    o.value = i;
    o.textContent = `Écran ${i + 1} – ${m.w}×${m.h}${m.primary ? ' (principal)' : ''}`;
    sel.appendChild(o);
  });
  sel.value = info ? info.monitor : 0;
  $('#server-info').textContent = info ? `PC : ${info.backend}` : '';
}

function openSettings() {
  updateMonitors();
  $('#opt-zone').value = settings.zone;
  $('#opt-fit').value = settings.fit;
  $('#opt-curve').value = settings.curve;
  $('#opt-curve-out').textContent = curveLabel();
  $('#opt-touch').value = settings.touch;
  $('#opt-barrel').value = settings.barrel;
  $('#opt-preview').checked = settings.preview;
  $('#opt-left').checked = settings.leftHanded;
  $('#opt-preset').value = settings.preset;
  $('#opt-keys').value = settings.keys;
  dlg.showModal();
}

function curveLabel() {
  const c = Number(settings.curve);
  return c === 0 ? '' : c < 0 ? `(plus douce ${-c})` : `(plus ferme ${c})`;
}

function applyVisualSettings() {
  $('#draw').classList.toggle('left-handed', settings.leftHanded);
  layout();
}

(function initSettingsUI() {
  const presetSel = $('#opt-preset');
  for (const [id, p] of Object.entries(PRESETS)) {
    const o = document.createElement('option');
    o.value = id;
    o.textContent = p.name;
    presetSel.appendChild(o);
  }
  const custom = document.createElement('option');
  custom.value = 'custom';
  custom.textContent = 'Personnalisé';
  presetSel.appendChild(custom);

  const bind = (sel, key, evt = 'change', conv = (v) => v, after = applyVisualSettings) => {
    $(sel).addEventListener(evt, (e) => {
      settings[key] = conv(e.target.type === 'checkbox' ? e.target.checked : e.target.value);
      save();
      after();
    });
  };
  bind('#opt-zone', 'zone');
  bind('#opt-fit', 'fit');
  bind('#opt-curve', 'curve', 'input', Number, () => { $('#opt-curve-out').textContent = curveLabel(); });
  bind('#opt-touch', 'touch', 'change', (v) => v, () => {});
  bind('#opt-barrel', 'barrel', 'change', (v) => v, () => {});
  bind('#opt-preview', 'preview', 'change', (v) => v, () => ctx.clearRect(0, 0, canvas.width, canvas.height));
  bind('#opt-left', 'leftHanded');

  $('#opt-monitor').addEventListener('change', (e) => send({ t: 'mon', i: Number(e.target.value) }));

  presetSel.addEventListener('change', () => {
    settings.preset = presetSel.value;
    if (PRESETS[settings.preset]) {
      settings.keys = PRESETS[settings.preset].keys;
      $('#opt-keys').value = settings.keys;
    }
    save();
    buildToolbar();
  });
  $('#opt-keys').addEventListener('input', (e) => {
    settings.keys = e.target.value;
    settings.preset = 'custom';
    presetSel.value = 'custom';
    save();
    buildToolbar();
  });

  $('#btn-disconnect').addEventListener('click', () => {
    dlg.close();
    wantConnected = false;
    if (ws) ws.close();
    info = null;
    showConnect('Déconnecté.');
  });
})();

// =====================================================================
// Démarrage
// =====================================================================
(function start() {
  const params = new URLSearchParams(location.search);
  if (params.get('code')) {
    settings.code = params.get('code');
    save();
    history.replaceState(null, '', location.pathname);
  }
  buildToolbar();
  applyVisualSettings();
  if (settings.code) connect();
  else showConnect('');

  // Garde l'écran allumé si le navigateur le permet
  const wake = () => navigator.wakeLock?.request('screen').catch(() => {});
  wake();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') wake();
    else contacts.clear();
  });
})();

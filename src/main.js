// Browser entry. All browser work happens inside boot(), which only runs when a DOM exists,
// so importing this module in Node never throws.
import { createHandInput } from './core/hand.js';
import { createCameraSource } from './core/sources/camera.js';
import { createMouseSource } from './core/sources/mouse.js';
import { draw as drawSprite } from './art/sprites.js';
import { createSfx } from './art/sfx.js';
import { GAMES } from './games/index.js';
import { createRealtime } from './net/realtime.js';
import { config } from './config.js';
import * as kit from './ui/kit.js';
import { createLifecycle } from './ui/lifecycle.js';
import { createDesktop, iconRects } from './ui/desktop.js';
import { createCursor, CLOSE_RECT, drawCloseButton } from './ui/cursor.js';
import { createFx } from './fx/fx.js';
import { createGhostLayer, drawHandGhost, poseHand, placeHand } from './ui/ghost.js';
import { createTrackingMonitor } from './ui/tracking.js';
import { createCameraPreview } from './ui/preview.js';
import { createDiagnosis } from './ui/diagnosis.js';

const W = 1280;
const H = 720;
const LOADING_TEXT = 'Carregando rastreamento de mão…';
const MOUSE_BUTTON = { x: 460, y: 392, w: 360, h: 72 };
const ERROR_PANEL = { x: 320, y: 190, w: 640, h: 300 };
const ERROR_WRAP = 52;

const LOAD_TIMEOUT_MS = 25000;

export const TUNING = {
  pauseDim: 'rgba(0,15,20,0.58)',   // dim laid over a paused game
  pauseTitle: 'Mostre a mão para continuar',
  pauseTitleMouse: 'Volte o mouse para a tela',
  pauseResumeText: 'Continuando…',
  pauseTitleY: 120,
  pauseTargetX: W / 2,              // centre of the outline target
  pauseTargetY: 400,
  pauseTargetSize: 330,
  pausePulseSpeed: 4.5,             // rad/s of the target outline pulse
  pauseRingRadius: 220,             // resume countdown ring
  fadeInTime: 0.22,                 // s: veil fading out after a game opens
  fadeInColor: '#12303a',
  fadeOutTime: 0.3,                 // s: veil fading out after a game closes
  fadeOutColor: '#000000',
  fadeOutAlpha: 0.75,
};

// Browser/library errors arrive in English; show the player a Portuguese explanation.
function friendlyError(raw) {
  const s = String(raw || '');
  if (/NotAllowed|Permission|denied/i.test(s)) return 'A permissão da câmera foi negada. Libere a câmera no navegador e recarregue a página.';
  if (/NotFound|Requested device not found|no camera/i.test(s)) return 'Nenhuma câmera foi encontrada neste computador.';
  if (/NotReadable|in use|Could not start video/i.test(s)) return 'A câmera está em uso por outro programa. Feche-o e recarregue a página.';
  if (/fetch|import|network|load/i.test(s)) return 'Não foi possível baixar o rastreamento de mão. Verifique a conexão com a internet.';
  if (/timeout/i.test(s)) return 'A câmera demorou demais para responder.';
  return 'Ocorreu um erro ao iniciar o rastreamento de mão.';
}

function pad2(n) { return String(n).padStart(2, '0'); }

function clockString() {
  const d = new Date();
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function wrapText(str, max) {
  const words = String(str).split(/\s+/);
  const lines = [];
  let line = '';
  for (const word of words) {
    if (line && (line + ' ' + word).length > max) { lines.push(line); line = word; }
    else line = line ? line + ' ' + word : word;
  }
  if (line) lines.push(line);
  return lines.slice(0, 4);
}

function boot() {
  const canvas = document.getElementById('game');
  const statusEl = document.getElementById('status');
  const g = canvas.getContext('2d');
  g.imageSmoothingEnabled = false;

  const params = new URLSearchParams(window.location.search);
  const inputParam = params.get('input') === 'mouse' ? 'mouse' : 'camera';
  const gameParam = params.get('game');

  const motionQuery = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  const reducedMotion = params.get('motion') === 'reduced' || !!(motionQuery && motionQuery.matches);

  const sfx = createSfx();
  const art = { draw: drawSprite };
  const fx = createFx({ rng: Math.random, reducedMotion });
  const ghost = createGhostLayer({ W, H });
  // Reaching into the corner for the close button is intended, not weak tracking.
  const monitor = createTrackingMonitor({
    edgeExempt: (h) => !!lifecycle.current() && kit.hit(h, CLOSE_RECT.x, CLOSE_RECT.y, CLOSE_RECT.w, CLOSE_RECT.h),
  });
  const desktop = createDesktop({ games: GAMES, art, kit, sfx, fx, ghost });
  const cursor = createCursor({ fx });
  // Camera window (mirrored image + hand skeleton). It stays clear of the desktop icons.
  const preview = createCameraPreview({ W, H, kit, avoid: iconRects(GAMES.length) });
  // What is going wrong with the camera, the hand or the online room: the camera window opens by itself to show it.
  const diagnosis = createDiagnosis();
  const ghostApi = { draw: drawHandGhost, poseHand, placeHand, layer: ghost };
  // Online play (Duelo Online): one realtime client for the page; a game that needs it opens and closes rooms.
  let net = null;
  try { net = createRealtime(config); } catch (e) { console.error(e); }
  const lifecycle = createLifecycle({
    games: GAMES,
    makeCtx: (exit) => ({ W, H, rng: Math.random, sfx, art, kit, exit, fx, ghost: ghostApi, net }),
  });

  if (motionQuery && params.get('motion') !== 'reduced' && typeof motionQuery.addEventListener === 'function') {
    motionQuery.addEventListener('change', (ev) => fx.setReducedMotion(ev.matches));
  }

  let input = null;
  let source = null;       // the active source; the camera one owns the <video> shown in the preview
  let startError = null;
  const arcade = { lifecycle, input: null, fx, ghost, tracking: monitor, desktop, preview };
  window.__arcade = arcade;

  let inputKind = null;
  function startInput(kind) {
    inputKind = kind;
    startError = null;
    monitor.reset();
    diagnosis.reset();
    source = kind === 'mouse' ? createMouseSource(canvas) : createCameraSource();
    preview.setInput(kind === 'mouse' ? 'mouse' : 'camera');
    input = createHandInput(source);
    arcade.input = input;
    const mine = input;
    if (kind !== 'mouse') {
      // An unanswered permission prompt or a stalled download never settles: give up and offer the mouse.
      window.setTimeout(() => {
        if (input === mine && mine.status() === 'loading') startError = 'timeout';
      }, LOAD_TIMEOUT_MS);
    }
    Promise.resolve()
      .then(() => mine.start())
      .catch((err) => {
        if (input === mine) startError = (err && err.message) || String(err);
      });
  }

  function switchToMouse() {
    if (input) { try { input.stop(); } catch (e) { /* ignore */ } }
    startInput('mouse');
  }

  // A short full-screen veil softens the cut between desktop and game (both directions).
  const veil = { a: 0, rate: 0, color: '#000000' };
  let trackedOpen = false;    // a game was open at the last syncOpen()
  let pausedBefore = false;   // the game was auto-paused last frame
  let heldBase = 0;           // poseHeld accumulated during a pause, hidden from the game

  function syncOpen(closeSound) {
    const open = !!lifecycle.current();
    if (open !== trackedOpen) fx.clear(); // effects never carry over between desktop and game
    if (open && !trackedOpen) {
      veil.a = 1; veil.rate = 1 / TUNING.fadeInTime; veil.color = TUNING.fadeInColor;
    } else if (!open && trackedOpen) {
      if (closeSound) sfx.play('close');
      sfx.play('whoosh');
      desktop.enter();
      veil.a = TUNING.fadeOutAlpha; veil.rate = TUNING.fadeOutAlpha / TUNING.fadeOutTime; veil.color = TUNING.fadeOutColor;
      pausedBefore = false;
    }
    trackedOpen = open;
  }

  function closeGame(closeSound) {
    lifecycle.close();
    syncOpen(closeSound);
  }

  startInput(inputParam);
  if (gameParam) lifecycle.open(gameParam);
  trackedOpen = !!lifecycle.current(); // opened from the URL: no fade, nothing to close yet

  // Unlock audio on first user gesture.
  const unlock = () => {
    sfx.unlock();
    window.removeEventListener('pointerdown', unlock);
    window.removeEventListener('keydown', unlock);
  };
  window.addEventListener('pointerdown', unlock);
  window.addEventListener('keydown', unlock);

  window.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape' && lifecycle.current()) closeGame(true);
    if ((ev.key === 'm' || ev.key === 'M') && inputKind !== 'mouse') switchToMouse();
    if ((ev.key === 'c' || ev.key === 'C') && !ev.repeat && !ev.ctrlKey && !ev.metaKey && !ev.altKey) preview.toggle();
    if ((ev.key === 'f' || ev.key === 'F') && !ev.repeat && !ev.ctrlKey && !ev.metaKey && !ev.altKey) toggleFullscreen();
  });

  // F toggles fullscreen on the whole page, so the CSS keeps scaling the canvas to fit.
  function toggleFullscreen() {
    const doc = document;
    const el = doc.documentElement;
    const active = doc.fullscreenElement || doc.webkitFullscreenElement;
    const enter = el.requestFullscreen || el.webkitRequestFullscreen;
    const exit = doc.exitFullscreen || doc.webkitExitFullscreen;
    const fn = active ? exit : enter;
    if (!fn) return;
    try {
      const p = fn.call(active ? doc : el);
      if (p && p.catch) p.catch((err) => console.warn('[hand-arcade] fullscreen:', err && err.message));
    } catch (err) {
      console.warn('[hand-arcade] fullscreen:', err && err.message);
    }
  }

  // Real-mouse support for the error dialog.
  const pointer = { x: -1, y: -1 };
  function toCanvas(ev) {
    const r = canvas.getBoundingClientRect();
    return { x: ((ev.clientX - r.left) / r.width) * W, y: ((ev.clientY - r.top) / r.height) * H };
  }
  const inMouseButton = (p) => p.x >= MOUSE_BUTTON.x && p.x <= MOUSE_BUTTON.x + MOUSE_BUTTON.w
    && p.y >= MOUSE_BUTTON.y && p.y <= MOUSE_BUTTON.y + MOUSE_BUTTON.h;
  canvas.addEventListener('pointermove', (ev) => { const p = toCanvas(ev); pointer.x = p.x; pointer.y = p.y; });
  canvas.addEventListener('pointerdown', (ev) => {
    if (!errorText()) return;
    if (inMouseButton(toCanvas(ev))) switchToMouse();
  });

  // The camera source's hidden <video> (null in mouse mode, before the stream starts, or after stop).
  function cameraVideo() {
    return source && typeof source.video === 'function' ? source.video() : null;
  }

  let loggedError = null;
  function errorText() {
    let raw = null;
    if (startError) raw = startError;
    else if (input && input.status() === 'error') raw = input.error() || 'unknown';
    if (raw === null) return null;
    if (raw !== loggedError) { loggedError = raw; console.warn('[hand-arcade] hand tracking error:', raw); }
    return friendlyError(raw);
  }

  function drawError(text) {
    const p = ERROR_PANEL;
    g.fillStyle = 'rgba(0,0,0,0.45)';
    g.fillRect(0, 0, W, H);
    kit.panel(g, p.x, p.y, p.w, p.h, { title: 'Erro de rastreamento' });
    kit.text(g, 'Não foi possível usar a câmera.', p.x + p.w / 2, p.y + 84, { size: 26, bold: true, align: 'center' });
    wrapText(text, ERROR_WRAP).forEach((line, i) => {
      kit.text(g, line, p.x + p.w / 2, p.y + 124 + i * 28, { size: 20, align: 'center' });
    });
    const b = MOUSE_BUTTON;
    kit.button(g, b.x, b.y, b.w, b.h, 'Continuar com o mouse', { hot: inMouseButton(pointer) });
  }

  function drawLoading() {
    kit.panel(g, W / 2 - 280, H - 150, 560, 64, {});
    kit.text(g, LOADING_TEXT, W / 2, H - 118, { size: 24, align: 'center', baseline: 'middle' });
  }

  // Auto-pause: dim, a pulsing palm target, and the resume countdown ring. Drawn in two parts so the
  // hand outline (drawn in between) stays on top of the dim.
  const pauseUnit = poseHand('palm', 0);
  const pausePts = [];
  const pauseOpts = { state: 'ok', alpha: 1 };
  function drawPauseDim() {
    g.fillStyle = TUNING.pauseDim;
    g.fillRect(0, 0, W, H);
  }
  function drawPauseTarget(t, tr) {
    const cx = TUNING.pauseTargetX;
    const cy = TUNING.pauseTargetY;
    const back = tr.resume > 0;
    kit.shadowText(g, inputKind === 'mouse' ? TUNING.pauseTitleMouse : TUNING.pauseTitle, W / 2, TUNING.pauseTitleY, 46, '#ffffff');
    const pulse = 0.5 + 0.5 * Math.sin(t * TUNING.pausePulseSpeed);
    kit.placePoints(pausePts, pauseUnit, cx, cy, TUNING.pauseTargetSize * (back ? 1 : 1 + 0.025 * pulse));
    pauseOpts.state = back ? 'ok' : 'weak';
    pauseOpts.alpha = back ? 0.9 : 0.55 + 0.45 * pulse;
    drawHandGhost(g, pausePts, pauseOpts);
    // resume countdown ring
    const R = TUNING.pauseRingRadius;
    g.save();
    g.lineCap = 'round';
    g.beginPath();
    g.arc(cx, cy, R, 0, Math.PI * 2);
    g.strokeStyle = 'rgba(0,0,0,0.38)';
    g.lineWidth = 12;
    g.stroke();
    if (back) {
      g.beginPath();
      g.arc(cx, cy, R, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, tr.resume));
      g.strokeStyle = '#3ddc5a';
      g.lineWidth = 9;
      g.stroke();
    }
    g.restore();
    if (back) kit.shadowText(g, TUNING.pauseResumeText, cx, cy + R + 44, 30, '#8dffb0');
  }

  let setStatus = '';
  function showStatus(str) {
    if (str !== setStatus) { setStatus = str; statusEl.textContent = str; }
  }

  let t0 = null;
  let last = null;
  function frame(ts) {
    if (t0 === null) { t0 = ts; last = ts; }
    const t = (ts - t0) / 1000;
    const dt = Math.min((ts - last) / 1000, 0.05);
    last = ts;

    try {
      step(t, dt);
    } catch (e) {
      // A crashing game must not freeze the whole room: close it and keep the loop alive.
      console.error('[hand-arcade] frame error:', e);
      try { lifecycle.close(); } catch (e2) { /* ignore */ }
      try { syncOpen(false); } catch (e3) { /* ignore */ }
    } finally {
      window.requestAnimationFrame(frame);
    }
  }

  const trackingStyle = (state) => (state === 'weak' ? 'weak' : state === 'lost' ? 'lost' : 'ok');

  let audioTried = false;
  function step(t, dt) {
    const err = errorText();
    const status = input.status();
    if (status === 'ready' && !audioTried) { audioTried = true; sfx.unlock(); }
    const hand = input.read(t);

    // A frame that crashed half-way may have left the canvas state dirty.
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
    g.setLineDash([]);
    g.clearRect(0, 0, W, H);
    canvas.style.cursor = err ? 'default' : 'none';

    if (err) {
      showStatus(err);
      desktop.draw(g, clockString());
      drawError(err);
      return;
    }
    showStatus(status === 'loading' ? LOADING_TEXT : '');

    // read hand -> monitor -> fx -> ghost -> game/desktop
    const tr = monitor.update(dt, hand);
    fx.update(dt);
    ghost.update(dt, hand);
    const gdt = dt * fx.timeScale();

    const wasOpen = !!lifecycle.current();
    const paused = wasOpen && tr.paused;
    if (wasOpen) {
      if (paused && !pausedBefore) sfx.play('lost');
      else if (!paused && pausedBefore) sfx.play('resume');
    }
    // The tracker kept counting poseHeld during the pause: a pose held through the resume countdown
    // must not count as already held by the game.
    if (!paused && pausedBefore) heldBase = hand.poseHeld;
    if (hand.poseHeld < heldBase) heldBase = 0;
    pausedBefore = paused;
    ghost.setOverride(paused); // the player must see their own hand come back, even in games that draw it themselves

    const gameHand = heldBase > 0 ? { ...hand, poseHeld: hand.poseHeld - heldBase } : hand;
    if (wasOpen && !paused) lifecycle.update(gdt, gameHand);
    syncOpen(false); // the game may have ended itself through ctx.exit()

    let hotClose = false;
    if (lifecycle.current()) {
      hotClose = !paused && kit.hit(hand, CLOSE_RECT.x, CLOSE_RECT.y, CLOSE_RECT.w, CLOSE_RECT.h);
      if (hotClose && hand.pinchStart) { closeGame(true); hotClose = false; }
    }

    let hot = false;
    fx.begin(g);
    try {
      if (lifecycle.current()) {
        lifecycle.draw(g);
      } else {
        // a game that just closed this frame must not let the same pinch open an icon
        const id = wasOpen ? null : desktop.update(gdt, hand, tr);
        desktop.draw(g, clockString());
        hot = desktop.hovered() >= 0;
        if (id) lifecycle.open(id);
        if (status === 'loading') drawLoading();
      }
      fx.draw(g);
    } finally {
      fx.end(g);
    }
    fx.drawOverlay(g, W, H);
    syncOpen(false); // a game that exits while drawing

    if (lifecycle.current()) {
      drawCloseButton(g, kit, art, hotClose);
      hot = hotClose;
    }

    const paintPause = paused && !!lifecycle.current();
    if (paintPause) drawPauseDim();

    // Camera window: over the world and the pause dim, under the hand outline and the cursor, outside the shake transform.
    const open = lifecycle.current();
    preview.setAlert(diagnosis.update(dt, {
      camera: inputKind === 'camera' && status === 'ready',
      frames: input.frames(),
      tr,
      hand,
      inGame: !!open,
      captureFailed: !!(open && open.game.captureFailed),
      net,
    }));
    preview.setMode(lifecycle.current() ? 'game' : desktop.opening() ? 'opening' : 'desktop');
    preview.update(dt, hand);
    preview.draw(g, hand, cameraVideo());

    ghost.draw(g, hand, { state: trackingStyle(tr.state) });
    if (paintPause) drawPauseTarget(t, tr);

    if (veil.a > 0) {
      veil.a = Math.max(0, veil.a - veil.rate * dt);
      if (veil.a > 0) {
        g.globalAlpha = veil.a;
        g.fillStyle = veil.color;
        g.fillRect(0, 0, W, H);
        g.globalAlpha = 1;
      }
    }

    cursor.update(dt, hand, tr, hot);
    // A game for two people hides the ring: it would follow only one of them. It comes back over the close button.
    const shut = lifecycle.current();
    if (!(shut && shut.game.hideCursor && !hotClose && !paused)) cursor.draw(g, hand);
  }
  window.requestAnimationFrame(frame);
}

if (typeof document !== 'undefined') boot();

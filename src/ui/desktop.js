// Desktop shell drawn on the canvas: animated wallpaper, a carousel of games, taskbar with a
// tracking tray widget, first-detection sequence, toasts and the window-open transition.
// Ported from the approved prototype proposta/mock/desktop.js, but state-driven instead of scripted.
// The game in the middle of the carousel is the big one. Holding the hand on either side passes the games one at a
// time, on purpose slowly. Opening is pinch only, on the middle game; a pinch on a side game brings it to the middle.
//
// Importable in Node: nothing here touches the DOM at module top level (the wallpaper cache is an
// offscreen canvas created lazily, only when `document` exists).

import { ease, spring } from '../fx/fx.js';
import { poseHand, drawHandGhost } from './ghost.js';
import { createTrackingMonitor } from './tracking.js';
import { CLOSE_RECT } from './cursor.js';
import { placePoints, lerpPoints } from './kit.js';
import { aimOf } from '../core/handstate.js';

const W = 1280;
const H = 720;
const TAU = Math.PI * 2;
const ROW_Y = 312;       // centre line of the carousel
// Carousel slots by distance from the middle (0, 1, 2, 3): how far to the side, icon box size, opacity.
const SLOT_X = [0, 312, 525, 690];
const SLOT_SIZE = [300, 180, 120, 90];
const SLOT_ALPHA = [1, 0.9, 0.6, 0];
const TASKBAR_H = 56;
const TB_Y = H - TASKBAR_H;
const LABEL_H = 56; // height of the title strip under an icon (part of the clickable / highlighted area)

export const TUNING = {
  openTime: 0.35,            // s: window zoom from the icon to full screen; the game id is returned after it
  // carousel: hand on a side -> wait -> one game passes -> rest -> the next one
  sideZone: 190,             // px from the middle where the side zones begin (the middle game is 150 px wide each way)
  bandTop: 150,              // px: the side zones only live in this band, so reaching for the close button,
  bandBottom: 570,           //     the taskbar or the camera window never moves the carousel
  firstWait: 0.55,           // s the hand must rest on a side before the first game passes
  slowWait: 1.25,            // s between games right next to the middle...
  fastWait: 0.7,             // ...and at the edge of the screen
  slideSpring: { stiffness: 110, damping: 20 },
  hoverMargin: 10,           // px added around an icon (and its label) for hover / pinch hit-testing
  iconSpring: { stiffness: 260, damping: 19 }, // hover lift
  liftScale: 0.08,           // icon grows by this fraction at full hover
  liftPx: 6,                 // icon rises by this many px at full hover
  introStagger: 0.08,        // s between the icons popping in
  introTime: 0.35,           // s: one icon's pop-in
  trayPinchSpring: { stiffness: 380, damping: 28 },
  detectTime: 1.9,           // s: first-detection sequence
  detectRings: 3,
  trayPulseTime: 0.6,        // s: green pulse around the tray when tracking is acquired
  toastW: 560,
  toastH: 132,
  toastIn: 0.4,              // s: slide in
  toastOut: 0.35,            // s: slide out
  toastLostAfter: 1.2,       // s lost before the "sem mão" toast shows up
  toastFoundTime: 2.0,       // s the "detected" toast stays
  toastBackTime: 1.8,        // s the "reconnected" toast stays
  cloudBands: 3,
  cloudSpeed: 6,             // px/s of the slowest band
  wallTop: '#0a8f90',
  wallBottom: '#007070',
};

const TRAY = { x: 864, y: TB_Y + 6, w: 268, h: 44 };
const TRAY_VIEW = { x: TRAY.x + 6, y: TRAY.y + 4, w: 44, h: 36 };
const TRAY_GHOST = { x: TRAY_VIEW.x + TRAY_VIEW.w / 2, y: TRAY_VIEW.y + TRAY_VIEW.h / 2, size: 36 };

const COL = { ok: '#2fd14f', weak: '#ffb020', lost: '#e03030', never: '#8a8a8a' };
const TXT = { ok: '#005a10', weak: '#7a5200', lost: '#a00000', never: '#505050' };
const LABEL = { ok: 'Mão detectada', weak: 'Rastreio fraco', lost: 'Sem mão', never: 'Sem mão' };

const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, k) => a + (b - a) * k;
const seg = (t, a, b) => clamp((t - a) / (b - a));

const NOOP_FX = {
  burst() {}, ring() {}, flash() {}, shake() {}, hitStop() {}, floatText() {},
};

// Distance of item `i` from the middle, in items. From three games on the carousel is a loop.
function offsetOf(i, pos, n) {
  const d = i - pos;
  return n < 3 ? d : d - n * Math.floor(d / n + 0.5);
}

function slotValue(table, a) {
  const k = Math.min(table.length - 1, a);
  const i = Math.min(table.length - 2, Math.floor(k));
  return lerp(table[i], table[i + 1], k - i);
}

function slotRect(d) {
  const a = Math.abs(d);
  const size = slotValue(SLOT_SIZE, a);
  return { x: W / 2 + Math.sign(d) * slotValue(SLOT_X, a) - size / 2, y: ROW_Y - size / 2, w: size, h: size };
}

// Icon boxes with the carousel at rest on item `pos`.
export function iconRects(count, pos = 0) {
  const n = Math.max(0, count | 0);
  return Array.from({ length: n }, (_, i) => slotRect(offsetOf(i, pos, n)));
}

/* ------------------------------------------------------------------ */
/* wallpaper                                                           */
/* ------------------------------------------------------------------ */

// The static part (gradient, faint diamonds, vignette) never changes, so in a browser it is painted once
// into an offscreen canvas and blitted every frame. Without a DOM (Node tests, fakeG) it is drawn directly.
function paintWallpaper(c) {
  const gr = c.createLinearGradient(0, 0, 0, H);
  gr.addColorStop(0, TUNING.wallTop);
  gr.addColorStop(1, TUNING.wallBottom);
  c.fillStyle = gr;
  c.fillRect(0, 0, W, H);
  c.fillStyle = 'rgba(255,255,255,0.045)';
  c.beginPath();
  for (let y = 0; y < H; y += 48) {
    for (let x = ((y / 48) % 2) * 24; x < W; x += 48) {
      c.moveTo(x, y + 10);
      c.lineTo(x + 10, y + 24);
      c.lineTo(x, y + 38);
      c.lineTo(x - 10, y + 24);
      c.closePath();
    }
  }
  c.fill();
  const v = c.createRadialGradient(W / 2, H / 2, H * 0.4, W / 2, H / 2, W * 0.65);
  v.addColorStop(0, 'rgba(0,0,0,0)');
  v.addColorStop(1, 'rgba(0,20,25,0.28)');
  c.fillStyle = v;
  c.fillRect(0, 0, W, H);
}

function makeWallpaperCache() {
  if (typeof document === 'undefined') return null;
  try {
    const cv = document.createElement('canvas');
    cv.width = W;
    cv.height = H;
    const c = cv.getContext('2d');
    if (!c) return null;
    paintWallpaper(c);
    return cv;
  } catch (e) {
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* desktop                                                             */
/* ------------------------------------------------------------------ */

export function createDesktop({ games, art, kit, sfx, fx, ghost }) {
  const count = games.length;
  const FX = fx || NOOP_FX;
  const play = (name) => { if (sfx && typeof sfx.play === 'function') sfx.play(name); };
  const { PAL } = kit;

  let time = 0;            // desktop clock (advances with update's dt)
  let introT = 0;          // icon pop-in clock; enter() restarts it
  let hovered = -1;
  let prevHovered = -1;
  let hoverCool = 0;
  let lastHoverSound = -1;
  let trans = null;        // { i, id, t }: window zooming out of an icon
  let hx = W / 2;          // last known hand position in px (anchors the detection sequence)
  let hy = H * 0.45;

  let target = 0;          // item the carousel is going to (unbounded: the loop has no first or last)
  const slide = { x: 0, v: 0 };
  let side = 0;            // -1 / 1: the hand is resting on that side
  let sideT = 0;           // s it has been there since the last game passed
  let sideWait = TUNING.firstWait;
  const lifts = games.map(() => ({ x: 0, v: 0 }));
  const trayPinch = { x: 0, v: 0 };

  // tracking: normally passed in by the shell; a private monitor covers standalone use (tests)
  const ownMonitor = createTrackingMonitor();
  let tr = { state: 'never', since: 0, justFound: false, justLost: false, paused: false, resume: 0 };
  let detected = false;    // the first-detection sequence has run
  let seqT = -1;           // first-detection sequence clock, -1 = idle
  let pulseT = -1;         // tray pulse clock, -1 = idle
  let lostToast = false;   // the "sem mão" toast was shown for the current loss
  let toast = null;        // { kind: 'found' | 'lost' | 'back', age, life }

  // tray / toast hand models (unit-box points are built once, placed into scratch arrays per frame)
  const relaxed = poseHand('relaxed', 0);
  const pinched = poseHand('pinch', 0);
  const palm = poseHand('palm', 0);
  const scratchA = [];
  const scratchB = [];
  const trayOpts = { state: 'ok', alpha: 1, glow: false, fillAlpha: 0.12 };
  const toastOpts = { state: 'weak', alpha: 0.95, glow: false, fillAlpha: 0.12 };

  let wall = null;
  let wallTried = false;

  /* ---------------- update ---------------- */

  function showToast(kind, life, skipIn) {
    if (toast && skipIn) {
      toast.kind = kind;
      toast.life = life;
      toast.age = Math.max(toast.age, TUNING.toastIn); // already on screen: keep it there, change the text
    } else {
      toast = { kind, age: 0, life };
    }
  }

  function handleTracking(d, t) {
    // a hand already tracked when the desktop first runs (a game was opened directly) is not a "first detection"
    if (!t.justFound && (t.state === 'ok' || t.state === 'weak')) detected = true;
    if (t.justFound) {
      pulseT = 0;
      if (!detected) {
        detected = true;
        seqT = 0;
        showToast('found', TUNING.toastFoundTime, false);
        play('detect');
        if (ghost && typeof ghost.show === 'function') ghost.show(2);
      } else if (lostToast) {
        showToast('back', TUNING.toastBackTime, !!toast);
        play('resume');
        if (ghost && typeof ghost.show === 'function') ghost.show(1.5);
      }
      lostToast = false;
    }
    if (t.state === 'lost' && !lostToast && detected && t.since >= TUNING.toastLostAfter) {
      lostToast = true;
      showToast('lost', Infinity, !!toast);
      play('lost');
    }
    if (t.state === 'never' && toast && toast.kind === 'lost') toast.life = 0; // monitor was reset
    if (seqT >= 0) {
      seqT += d;
      if (seqT >= TUNING.detectTime) seqT = -1;
    }
    if (pulseT >= 0) {
      pulseT += d;
      if (pulseT >= TUNING.trayPulseTime) pulseT = -1;
    }
    if (toast) {
      toast.age += d;
      if (toast.age >= toast.life + TUNING.toastOut) toast = null;
    }
  }

  const rectOf = (i) => slotRect(offsetOf(i, slide.x, count));
  // Items fade out at the far end of the loop, where they jump to the other side.
  const alphaOf = (i) => {
    const a = Math.abs(offsetOf(i, slide.x, count));
    return slotValue(SLOT_ALPHA, a) * (count < 3 ? 1 : 1 - seg(a, count / 2 - 0.5, count / 2));
  };
  const featured = () => (count ? ((target % count) + count) % count : -1);

  function hoverAt(hand) {
    if (!hand || !hand.present) return -1;
    const m = TUNING.hoverMargin;
    let best = -1;
    for (let i = 0; i < count; i++) {
      const r = rectOf(i);
      if (alphaOf(i) < 0.3 || !kit.hit(hand, r.x - m, r.y - m, r.w + 2 * m, r.h + LABEL_H + 2 * m)) continue;
      if (best < 0 || r.w > rectOf(best).w) best = i;
    }
    return best;
  }

  // Moves the carousel by `by` items. Returns false at the end of a carousel too short to loop.
  function pass(by) {
    const to = count < 3 ? clamp(target + by, 0, Math.max(0, count - 1)) : target + by;
    if (to === target) return false;
    target = to;
    sideT = 0;
    play('tick');
    return true;
  }

  function stepCarousel(d, hand) {
    let now = 0;
    let depth = 0;
    if (count > 1 && hand && hand.present) {
      const a = aimOf(hand);
      const dx = a.x * W - W / 2;
      const y = a.y * H;
      if (Math.abs(dx) > TUNING.sideZone && y > TUNING.bandTop && y < TUNING.bandBottom) {
        now = Math.sign(dx);
        depth = seg(Math.abs(dx), TUNING.sideZone, W / 2 - 60);
      }
    }
    if (now !== side) { side = now; sideT = 0; sideWait = TUNING.firstWait; }
    if (!side) return;
    sideT += d;
    if (sideT >= sideWait) {
      if (pass(side)) sideWait = lerp(TUNING.slowWait, TUNING.fastWait, depth);
      else sideT = sideWait;
    }
  }

  // update(dt, hand[, tracking]) -> game id | null. The id comes back only after the window-open transition.
  function update(dt, hand, tracking) {
    const d = Number.isFinite(dt) && dt > 0 ? dt : 0;
    time += d;
    introT += d;
    tr = tracking || ownMonitor.update(d, hand);
    handleTracking(d, tr);
    if (hand && hand.present && Number.isFinite(hand.x) && Number.isFinite(hand.y)) {
      const a = aimOf(hand);
      hx = a.x * W;
      hy = a.y * H;
    }
    spring(trayPinch, hand && hand.present && hand.pinch ? 1 : 0, d, TUNING.trayPinchSpring);

    if (!trans) stepCarousel(d, hand);
    spring(slide, target, d, TUNING.slideSpring);

    if (trans) {
      // the icon stays lifted while its window opens; input is ignored until the game takes over
      trans.t += d;
      for (let i = 0; i < lifts.length; i++) spring(lifts[i], i === trans.i ? 1 : 0, d, TUNING.iconSpring);
      if (trans.t >= TUNING.openTime) {
        const id = trans.id;
        trans = null;
        return id;
      }
      return null;
    }

    hovered = hoverAt(hand);
    hoverCool = Math.max(0, hoverCool - d);
    // jitter across an icon border must not machine-gun the sound
    if (hovered >= 0 && hovered !== prevHovered && (hoverCool <= 0 || hovered !== lastHoverSound)) {
      play('hover'); hoverCool = 0.2; lastHoverSound = hovered;
    }
    prevHovered = hovered;
    for (let i = 0; i < lifts.length; i++) spring(lifts[i], i === hovered ? 1 : 0, d, TUNING.iconSpring);

    if (hovered >= 0 && hand.pinchStart && hovered !== featured()) {
      pass(Math.round(offsetOf(hovered, target, count)));
      sideWait = TUNING.slowWait;
    } else if (hovered >= 0 && hand.pinchStart) {
      const r = rectOf(hovered);
      const id = games[hovered].meta.id;
      play('open');
      FX.ring(r.x + r.w / 2, r.y + r.h / 2, { r0: 60, r1: 170, life: 0.4, color: '#ffffff', width: 6 });
      FX.burst(r.x + r.w / 2, r.y + r.h / 2, {
        count: 14, colors: ['#ffffff', '#ffe14a', '#7fffd4'], speed: [160, 420], gravity: 500,
        life: [0.3, 0.6], size: [4, 9], spin: 8,
      });
      trans = { i: hovered, id, t: 0 };
    }
    return null;
  }

  // Replays the icon pop-in (used when the shell comes back from a game). The carousel stays on that game.
  function enter() {
    introT = 0;
    trans = null;
    hovered = -1;
    prevHovered = -1;
    side = 0;
    sideT = 0;
    for (let i = 0; i < lifts.length; i++) { lifts[i].x = 0; lifts[i].v = 0; }
  }

  /* ---------------- drawing ---------------- */

  function drawWallpaper(g) {
    if (!wallTried) { wallTried = true; wall = makeWallpaperCache(); }
    if (wall) g.drawImage(wall, 0, 0);
    else paintWallpaper(g);
    // slow cloud bands
    g.fillStyle = 'rgba(255,255,255,0.05)';
    for (let b = 0; b < TUNING.cloudBands; b++) {
      const by = 120 + b * 190;
      const drift = ((time * (TUNING.cloudSpeed + b * 3) + b * 400) % (W + 600)) - 300;
      for (let k = 0; k < 4; k++) {
        g.beginPath();
        g.ellipse(drift + k * 120, by + Math.sin(k + b) * 10, 170 - k * 20, 26 - k * 3, 0, 0, TAU);
        g.fill();
      }
    }
  }

  function drawIcons(g) {
    kit.shadowText(g, 'Sala de Jogos', W / 2, 76, 48, PAL.light);
    kit.text(g, 'Mão para o lado passa os jogos. Pinça no jogo do meio para abrir', W / 2, 119, {
      size: 24, align: 'center', color: '#e8ffff', baseline: 'middle',
    });
    // far ones first, so the middle game is on top while they pass
    const order = games.map((_, i) => i).sort((a, b) => Math.abs(offsetOf(b, slide.x, count)) - Math.abs(offsetOf(a, slide.x, count)));
    for (const i of order) {
      const r = rectOf(i);
      const away = Math.abs(offsetOf(i, slide.x, count));
      const shade = alphaOf(i);
      if (shade <= 0.01) continue;
      const k = r.w / 200;   // everything around the icon was sized for a 200 px box
      const mod = games[i];
      const cx = r.x + r.w / 2;
      const cy = r.y + r.h / 2;
      const popK = seg(introT, away * TUNING.introStagger, away * TUNING.introStagger + TUNING.introTime);
      const pop = ease.outBack(popK);
      if (pop <= 0.001) continue;
      const lift = clamp(lifts[i].x, 0, 1.15);
      const sc = pop * (1 + TUNING.liftScale * lift);
      const lp = TUNING.liftPx * lift;

      g.save();
      g.globalAlpha = Math.min(1, pop) * shade;
      // soft shadow (stacked ellipses, no blur)
      for (let q = 0; q < 3; q++) {
        g.beginPath();
        g.ellipse(cx, r.y + r.h - 18 * k + lift * 8, (78 + q * 10 + lift * 10) * k, (14 + q * 3) * k, 0, 0, TAU);
        g.fillStyle = `rgba(0,30,35,${(0.1 + 0.05 * lift).toFixed(3)})`;
        g.fill();
      }
      // selection frame with corner ticks
      if (lift > 0.01) {
        const fx0 = r.x - 26;
        const fy0 = r.y - 8 - lp;
        const fw = r.w + 52;
        const fh = r.h + 16 + LABEL_H;
        g.globalAlpha = Math.min(1, pop) * shade * Math.min(1, lift);
        g.fillStyle = 'rgba(0,0,128,0.55)';
        g.fillRect(fx0, fy0, fw, fh);
        g.strokeStyle = PAL.yellow;
        g.lineWidth = 3;
        g.strokeRect(fx0, fy0, fw, fh);
        g.lineWidth = 5;
        const L = 18;
        g.beginPath();
        g.moveTo(fx0, fy0 + L); g.lineTo(fx0, fy0); g.lineTo(fx0 + L, fy0);
        g.moveTo(fx0 + fw, fy0 + L); g.lineTo(fx0 + fw, fy0); g.lineTo(fx0 + fw - L, fy0);
        g.moveTo(fx0, fy0 + fh - L); g.lineTo(fx0, fy0 + fh); g.lineTo(fx0 + L, fy0 + fh);
        g.moveTo(fx0 + fw, fy0 + fh - L); g.lineTo(fx0 + fw, fy0 + fh); g.lineTo(fx0 + fw - L, fy0 + fh);
        g.stroke();
        g.globalAlpha = Math.min(1, pop) * shade;
      }
      art.draw(g, mod.meta.icon, cx, cy - lp, r.w * 0.8 * sc, {});
      kit.text(g, mod.meta.title, cx, r.y + r.h + 40 - lp, {
        size: Math.round(slotValue([32, 19, 15, 12], away)), bold: true, align: 'center', baseline: 'middle', color: PAL.light,
      });
      g.restore();
    }
    if (count > 1) drawGuides(g);
  }

  // The two arrows (the ring fills until the next game passes) and one dot per game.
  function drawGuides(g) {
    for (let s = -1; s <= 1; s += 2) {
      if (count < 3 && (s < 0 ? target <= 0 : target >= count - 1)) continue;
      const on = side === s && !trans;
      const x = W / 2 + s * (W / 2 - 32);
      g.save();
      g.beginPath();
      g.arc(x, ROW_Y, on ? 25 : 22, 0, TAU);
      g.fillStyle = on ? 'rgba(0,0,128,0.75)' : 'rgba(0,30,35,0.4)';
      g.fill();
      g.lineCap = 'round';
      if (on) {
        g.beginPath();
        g.arc(x, ROW_Y, 25, -Math.PI / 2, -Math.PI / 2 + TAU * clamp(sideT / sideWait));
        g.strokeStyle = PAL.yellow;
        g.lineWidth = 5;
        g.stroke();
      }
      g.beginPath();
      g.moveTo(x - s * 5, ROW_Y - 10);
      g.lineTo(x + s * 6, ROW_Y);
      g.lineTo(x - s * 5, ROW_Y + 10);
      g.strokeStyle = PAL.light;
      g.lineWidth = 5;
      g.stroke();
      g.restore();
    }
    for (let i = 0; i < count; i++) {
      const on = i === featured();
      g.beginPath();
      g.arc(W / 2 + (i - (count - 1) / 2) * 26, 566, on ? 8 : 5, 0, TAU);
      g.fillStyle = on ? PAL.yellow : 'rgba(255,255,255,0.45)';
      g.fill();
    }
  }

  function drawTray(g, state) {
    const { x, y, w, h } = TRAY;
    kit.panel(g, x, y, w, h, { sunken: true });
    // tiny viewfinder with the live mini hand
    g.fillStyle = '#0e2224';
    g.fillRect(TRAY_VIEW.x, TRAY_VIEW.y, TRAY_VIEW.w, TRAY_VIEW.h);
    g.strokeStyle = '#000000';
    g.lineWidth = 1;
    g.strokeRect(TRAY_VIEW.x + 0.5, TRAY_VIEW.y + 0.5, TRAY_VIEW.w - 1, TRAY_VIEW.h - 1);

    const k = state === 'ok' || state === 'weak' ? clamp(trayPinch.x, 0, 1) : 0;
    lerpPoints(scratchA, relaxed, pinched, k);
    placePoints(scratchB, scratchA, TRAY_GHOST.x, TRAY_GHOST.y, TRAY_GHOST.size);
    if (state === 'ok') {
      trayOpts.state = 'ok';
      trayOpts.alpha = 1;
      trayOpts.color = '#7fffd4';
    } else if (state === 'weak') {
      trayOpts.state = 'weak';
      trayOpts.alpha = Math.sin(time * 40) > 0 ? 1 : 0.6;
      trayOpts.color = undefined;
    } else {
      trayOpts.state = 'lost';
      trayOpts.alpha = 0.9;
      trayOpts.color = undefined;
    }
    drawHandGhost(g, scratchB, trayOpts);

    // status dot and text
    const dx = x + 68;
    const dy = y + h / 2;
    if (state === 'ok') {
      g.beginPath();
      g.arc(dx, dy, 12 + 2 * Math.sin(time * 4), 0, TAU);
      g.fillStyle = 'rgba(47,209,79,0.25)';
      g.fill();
    }
    g.beginPath();
    g.arc(dx, dy, 8, 0, TAU);
    g.fillStyle = '#000000';
    g.fill();
    g.globalAlpha = state === 'weak' ? (Math.sin(time * 30) > 0 ? 1 : 0.45) : 1;
    g.beginPath();
    g.arc(dx, dy, 6, 0, TAU);
    g.fillStyle = COL[state] || COL.never;
    g.fill();
    g.globalAlpha = 1;
    kit.text(g, LABEL[state] || LABEL.never, x + 84, dy, {
      size: 20, bold: state !== 'ok', baseline: 'middle', color: TXT[state] || TXT.never,
    });

    // green pulse when tracking is acquired
    if (pulseT >= 0) {
      const q = seg(pulseT, 0, TUNING.trayPulseTime);
      g.save();
      g.globalAlpha = (1 - q) * 0.9;
      g.strokeStyle = '#2fd14f';
      g.lineWidth = 4;
      const e = 16 * ease.outCubic(q);
      g.strokeRect(x - e, y - e, w + e * 2, h + e * 2);
      g.globalAlpha = (1 - q) * 0.35;
      g.fillStyle = '#2fd14f';
      g.fillRect(x, y, w, h);
      g.restore();
    }
  }

  function drawTaskbar(g, clockText, state) {
    kit.panel(g, 0, TB_Y, W, TASKBAR_H);
    kit.button(g, 6, TB_Y + 6, 130, TASKBAR_H - 12, 'Iniciar');
    g.fillStyle = PAL.shadow;
    g.fillRect(TRAY.x - 8, TB_Y + 8, 2, TASKBAR_H - 16);
    g.fillStyle = PAL.light;
    g.fillRect(TRAY.x - 6, TB_Y + 8, 1, TASKBAR_H - 16);
    drawTray(g, state);
    kit.panel(g, W - 140, TB_Y + 6, 132, TASKBAR_H - 12, { sunken: true });
    kit.text(g, clockText, W - 74, TB_Y + TASKBAR_H / 2, { size: 24, align: 'center', baseline: 'middle' });
  }

  const TOAST_TEXT = {
    found: ['Mão detectada —', 'pode apontar e fazer a pinça'],
    lost: ['Não estou vendo sua mão —', 'mostre a mão para a câmera'],
    back: ['Mão detectada de novo —', 'pode continuar'],
  };

  function drawToast(g) {
    if (!toast) return;
    const tin = ease.outCubic(seg(toast.age, 0, TUNING.toastIn));
    const tout = toast.age > toast.life ? ease.inCubic(seg(toast.age - toast.life, 0, TUNING.toastOut)) : 0;
    const e = Math.min(tin, 1 - tout);
    if (e <= 0.001) return;
    const w = TUNING.toastW;
    const h = TUNING.toastH;
    const x = W - 16 - w;
    const yFinal = TB_Y - 12 - h;
    const y = yFinal + (1 - e) * (h + 24);
    g.save();
    // the toast emerges from behind the taskbar
    g.beginPath();
    g.rect(0, 0, W, TB_Y);
    g.clip();
    g.fillStyle = 'rgba(0,20,25,0.25)';
    g.fillRect(x + 8, y + 8, w, h);
    kit.panel(g, x, y, w, h, { title: 'Rastreio da câmera' });
    const bx = x + 14;
    const by = y + 42;
    g.fillStyle = '#0e2224';
    g.fillRect(bx, by, 84, 84);
    g.strokeStyle = '#000000';
    g.lineWidth = 1;
    g.strokeRect(bx + 0.5, by + 0.5, 83, 83);
    const good = toast.kind !== 'lost';
    const wave = Math.sin(time * 6.5);
    lerpPoints(scratchA, palm, relaxed, 0.25 + 0.25 * wave);
    placePoints(scratchB, scratchA, bx + 42, by + 46, 78, good ? 0 : 0.4 * wave);
    toastOpts.state = good ? 'ok' : 'weak';
    drawHandGhost(g, scratchB, toastOpts);
    const lines = TOAST_TEXT[toast.kind] || TOAST_TEXT.lost;
    kit.text(g, lines[0], x + 116, y + 66, { size: 22, bold: true, baseline: 'middle' });
    kit.text(g, lines[1], x + 116, y + 98, { size: 22, baseline: 'middle' });
    g.restore();
  }

  // first detection: dim, mint rings around the hand, big text
  function drawDetection(g) {
    if (seqT < 0) return;
    const T = TUNING.detectTime;
    const fadeIn = ease.outCubic(seg(seqT, 0, 0.4));
    const fadeOut = 1 - ease.inCubic(seg(seqT, T - 0.5, T));
    const a = fadeIn * fadeOut;
    g.save();
    g.fillStyle = `rgba(0,20,25,${(0.4 * a).toFixed(3)})`;
    g.fillRect(0, 0, W, H);
    for (let i = 0; i < TUNING.detectRings; i++) {
      const k = seg(seqT - (0.1 + i * 0.35), 0, 0.9);
      if (k <= 0 || k >= 1) continue;
      g.globalAlpha = (1 - k) * 0.85 * fadeOut;
      g.beginPath();
      g.arc(hx, hy, 90 + 190 * ease.outCubic(k), 0, TAU);
      g.strokeStyle = '#7fffd4';
      g.lineWidth = lerp(8, 1.5, k);
      g.stroke();
    }
    const ta = Math.min(1, seg(seqT, 0.1, 0.3)) * fadeOut;
    if (ta > 0.01) {
      const sc = ease.outBack(seg(seqT, 0.1, 0.45));
      g.globalAlpha = ta;
      g.translate(W / 2, 26);   // above the title: everything below is carousel
      g.scale(sc, sc);
      kit.shadowText(g, 'Mão detectada!', 0, 0, 46, '#aaffea');
    }
    g.restore();
  }

  // window zooming out of an icon
  function drawWindow(g) {
    if (!trans) return;
    const r = rectOf(trans.i);
    const p = ease.outCubic(trans.t / TUNING.openTime);
    if (p <= 0.001) return;
    const x = lerp(r.x, 0, p);
    const y = lerp(r.y, 0, p);
    const ww = lerp(r.w, W, p);
    const hh = lerp(r.h, H, p);
    const mod = games[trans.i];

    g.save();
    g.fillStyle = `rgba(0,15,20,${(0.4 * p).toFixed(3)})`;
    g.fillRect(0, 0, W, H);
    g.beginPath();
    g.rect(x, y, ww, hh);
    g.clip();
    kit.panel(g, x, y, ww, hh, { title: mod.meta.title });
    const cx = x + 3;
    const cy = y + 36;
    const cw = ww - 6;
    const ch = hh - 39;
    g.fillStyle = '#12303a';
    g.fillRect(cx, cy, cw, ch);
    g.save();
    g.beginPath();
    g.rect(cx, cy, cw, ch);
    g.clip();
    g.globalAlpha = seg(p, 0.3, 1);
    const blobs = [
      [0.2, 0.3, 0.5, '90,200,255'], [0.78, 0.25, 0.42, '255,170,90'], [0.5, 0.78, 0.5, '140,255,190'],
      [0.9, 0.8, 0.34, '255,120,160'], [0.1, 0.85, 0.3, '200,160,255'],
    ];
    for (let i = 0; i < blobs.length; i++) {
      const b = blobs[i];
      const bx = cx + b[0] * cw;
      const by = cy + b[1] * ch;
      const rad = b[2] * Math.min(cw, ch);
      const rg = g.createRadialGradient(bx, by, 0, bx, by, rad);
      rg.addColorStop(0, `rgba(${b[3]},0.55)`);
      rg.addColorStop(1, `rgba(${b[3]},0)`);
      g.fillStyle = rg;
      g.fillRect(bx - rad, by - rad, rad * 2, rad * 2);
    }
    art.draw(g, mod.meta.icon, cx + cw / 2, cy + ch / 2 - 40, Math.min(cw, ch) * 0.34, { alpha: 0.55 });
    g.restore();
    g.restore();

    if (p > 0.55) {
      g.save();
      g.globalAlpha = seg(p, 0.55, 1);
      kit.shadowText(g, mod.meta.title, W / 2, H / 2 + 120, 40, '#ffffff');
      kit.text(g, 'Carregando…', W / 2, H / 2 + 168, { size: 22, color: '#cfe8ef', align: 'center', baseline: 'middle' });
      g.restore();
    }
    if (p > 0.85) {
      g.save();
      g.globalAlpha = seg(p, 0.85, 1);
      kit.button(g, CLOSE_RECT.x, CLOSE_RECT.y, CLOSE_RECT.w, CLOSE_RECT.h, '');
      art.draw(g, 'icon_close', CLOSE_RECT.x + CLOSE_RECT.w / 2, CLOSE_RECT.y + CLOSE_RECT.h / 2, CLOSE_RECT.w - 16, {});
      g.restore();
    }
  }

  function draw(g, clockText = '', extra) {
    const t = (extra && extra.tracking) || tr;
    drawWallpaper(g);
    drawIcons(g);
    drawToast(g);
    drawTaskbar(g, clockText, t.state);
    drawDetection(g);
    drawWindow(g);
  }

  return {
    update,
    draw,
    enter,
    hovered: () => hovered,   // index of the icon under the hand, -1 if none (the shell uses it for the cursor)
    featured,                 // index of the game in the middle
    opening: () => !!trans,   // a window is zooming out right now
  };
}

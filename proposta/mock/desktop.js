// proposta/mock/desktop.js
// Prototype for the design proposal page: desktop / shell revamp.
//  - mountBefore(canvas): one static frame of the CURRENT desktop and cursor (real code).
//  - frame(g, t):          the revamped shell, a pure function of timeline time.
//  - mountAfter(canvas):   self-running loop over the timeline.
// Everything is derived analytically from `t` (no accumulated state), so any t is valid.

import { createDesktop, iconRects } from '../../src/ui/desktop.js';
import { createCursor } from '../../src/ui/cursor.js';
import { GAMES } from '../../src/games/index.js';
import { draw as drawSprite } from '../../src/art/sprites.js';
import * as kit from '../../src/ui/kit.js';
import { syntheticHand, lerpHand, placeHand, drawHandGhost, GHOST_STATES } from './ghost.js';

const W = 1280;
const H = 720;
const LENGTH = 16; // timeline length, seconds
const TAU = Math.PI * 2;
const CAPTION_H = 36;
const SCR_H = H - CAPTION_H; // the "screen" part of the mockup; the caption strip lives below
const TB_H = 56;
const TB_Y = SCR_H - TB_H;
const MONO = '"Courier New",Consolas,monospace';
const PAL = kit.PAL;

// tray widget geometry
const TRAY = { x: 864, y: TB_Y + 6, w: 268, h: 44 };
const TRAY_VIEW = { x: TRAY.x + 6, y: TRAY.y + 4, w: 44, h: 36 };
const TRAY_GHOST = { x: TRAY_VIEW.x + TRAY_VIEW.w / 2, y: TRAY_VIEW.y + TRAY_VIEW.h / 2, size: 36 };

const COL = { ok: '#2fd14f', weak: '#ffb020', lost: '#e03030' };
const LABEL = { ok: 'Mão detectada', weak: 'Rastreio fraco', lost: 'Sem mão' };

/* ------------------------------------------------------------------ */
/* tiny helpers                                                        */
/* ------------------------------------------------------------------ */

const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, k) => a + (b - a) * k;
const seg = (t, a, b) => clamp((t - a) / (b - a));
const smooth = (k) => k * k * (3 - 2 * k);
const easeOutCubic = (k) => 1 - Math.pow(1 - k, 3);
const easeInCubic = (k) => k * k * k;
const easeInOut = (k) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
const easeOutBack = (k) => {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(k - 1, 3) + c1 * Math.pow(k - 1, 2);
};

function stext(g, str, x, y, size, color, o = {}) {
  const off = Math.max(2, Math.round(size / 16));
  kit.text(g, str, x + off, y + off, { size, color: '#000000', bold: true, align: 'center', baseline: 'middle', ...o });
  kit.text(g, str, x, y, { size, color, bold: true, align: 'center', baseline: 'middle', ...o });
}

/* ------------------------------------------------------------------ */
/* timeline model                                                      */
/* ------------------------------------------------------------------ */

const T_DETECT = 3.0; // big ghost appears
const T_FLY = 4.9; // ghost shrinks into the tray
const T_ARRIVE = 5.4; // tray turns green, cursor appears
const T_PINCH_START = 7.3;
const T_PINCH = 7.8; // fully pinched: burst + window opens
const T_RELEASE = 8.15;
const T_HOLD_START = 10.35;
const T_HOLD_END = 11.55; // 1.2 s
const T_LOSS = 12.0;
const T_RETURN = 14.6;

// Windows zooming out of an icon: open at `open` (260 ms), close at `close` (190 ms).
const WINDOWS = [
  { idx: 0, open: 7.85, close: 9.5 },
  { idx: 1, open: T_HOLD_END, close: 11.95 },
];

function windowAt(t) {
  for (const w of WINDOWS) {
    if (t < w.open) continue;
    const p = t < w.close ? easeOutCubic(seg(t, w.open, w.open + 0.26)) : 1 - easeInCubic(seg(t, w.close, w.close + 0.19));
    if (p > 0.001) return { idx: w.idx, p };
  }
  return { idx: -1, p: 0 };
}

// Where the (real) hand is, in canvas pixels, before magnetism.
const RAW = [
  [5.4, 700, 470],
  [6.0, 700, 470],
  [6.95, 462, 352],
  [7.15, 445, 335],
  [8.2, 445, 335],
  [9.5, 640, 470],
  [10.3, 640, 372],
  [12.0, 640, 372],
];

function rawAt(t) {
  if (t >= 14.5) return { x: 790 + Math.sin(t * 2.7) * 3, y: 470 + Math.cos(t * 2.1) * 3 };
  let a = RAW[0];
  let b = RAW[0];
  if (t >= RAW[RAW.length - 1][0]) {
    a = b = RAW[RAW.length - 1];
  } else if (t > RAW[0][0]) {
    for (let i = 1; i < RAW.length; i++) {
      if (t <= RAW[i][0]) {
        a = RAW[i - 1];
        b = RAW[i];
        break;
      }
    }
  }
  const e = a === b ? 0 : smooth(seg(t, a[0], b[0]));
  return { x: lerp(a[1], b[1], e) + Math.sin(t * 2.7) * 3, y: lerp(a[2], b[2], e) + Math.cos(t * 2.1) * 3 };
}

function cursorAlpha(t) {
  if (t < T_LOSS + 0.3) return seg(t, T_ARRIVE, T_ARRIVE + 0.15) * (1 - seg(t, T_LOSS, T_LOSS + 0.3));
  if (t < T_RETURN) return 0;
  return seg(t, T_RETURN, T_RETURN + 0.15);
}

function cursorPop(t) {
  if (t < T_RETURN) return easeOutBack(seg(t, T_ARRIVE, T_ARRIVE + 0.25));
  return easeOutBack(seg(t, T_RETURN, T_RETURN + 0.25));
}

// 0 = open hand, 1 = thumb and index touching.
function pinchAmount(t) {
  if (t < T_PINCH_START) return 0;
  if (t < T_RELEASE) return easeInCubic(seg(t, T_PINCH_START, T_PINCH));
  return 1 - seg(t, T_RELEASE, T_RELEASE + 0.2);
}

function isPinched(t) {
  return t >= T_PINCH && t < T_RELEASE;
}

// Magnet field: icons pull the cursor when it gets within MAG px of their box.
const MAG = 60;
let RECTS = null;
function rects() {
  if (!RECTS) RECTS = iconRects(3);
  return RECTS;
}

function magnetAt(t) {
  const raw = rawAt(t);
  const win = windowAt(t).p;
  const gate = 1 - clamp(win * 1.4);
  const rs = rects();
  const per = [];
  let best = -1;
  let bestM = 0;
  let bestD = 1e9;
  for (let i = 0; i < rs.length; i++) {
    const r = rs[i];
    const dx = Math.max(r.x - raw.x, 0, raw.x - (r.x + r.w));
    const dy = Math.max(r.y - raw.y, 0, raw.y - (r.y + r.h));
    const d = Math.hypot(dx, dy);
    const m = smooth(clamp(1 - d / MAG)) * gate;
    per.push({ m, d });
    if (m > bestM) {
      bestM = m;
      best = i;
    }
    if (d < bestD) bestD = d;
  }
  let x = raw.x;
  let y = raw.y;
  if (best >= 0) {
    const r = rs[best];
    x = lerp(raw.x, r.x + r.w / 2, bestM);
    y = lerp(raw.y, r.y + r.h / 2, bestM);
  }
  return { raw, x, y, best, m: bestM, per, near: bestD };
}

function trayState(t) {
  if (t < T_ARRIVE) return 'lost';
  if (t < T_LOSS) return 'ok';
  if (t < T_LOSS + 0.4) return 'weak';
  if (t < T_RETURN) return 'lost';
  return 'ok';
}

/* ------------------------------------------------------------------ */
/* desktop drawing                                                     */
/* ------------------------------------------------------------------ */

function drawWallpaper(g, t) {
  const gr = g.createLinearGradient(0, 0, 0, SCR_H);
  gr.addColorStop(0, '#0a8f90');
  gr.addColorStop(1, '#007070');
  g.fillStyle = gr;
  g.fillRect(0, 0, W, SCR_H);
  // faint tiled diamonds
  g.fillStyle = 'rgba(255,255,255,0.045)';
  g.beginPath();
  for (let y = 0; y < SCR_H; y += 48) {
    for (let x = ((y / 48) % 2) * 24; x < W; x += 48) {
      g.moveTo(x, y + 10);
      g.lineTo(x + 10, y + 24);
      g.lineTo(x, y + 38);
      g.lineTo(x - 10, y + 24);
      g.closePath();
    }
  }
  g.fill();
  // slow cloud bands
  g.fillStyle = 'rgba(255,255,255,0.05)';
  for (let b = 0; b < 3; b++) {
    const by = 120 + b * 190;
    const drift = ((t * (6 + b * 3) + b * 400) % (W + 600)) - 300;
    for (let k = 0; k < 4; k++) {
      g.beginPath();
      g.ellipse(drift + k * 120, by + Math.sin(k + b) * 10, 170 - k * 20, 26 - k * 3, 0, 0, TAU);
      g.fill();
    }
  }
  // corner vignette
  const v = g.createRadialGradient(W / 2, SCR_H / 2, SCR_H * 0.4, W / 2, SCR_H / 2, W * 0.65);
  v.addColorStop(0, 'rgba(0,0,0,0)');
  v.addColorStop(1, 'rgba(0,20,25,0.28)');
  g.fillStyle = v;
  g.fillRect(0, 0, W, SCR_H);
}

function drawIcons(g, t, mg) {
  const rs = rects();
  g.save();
  stext(g, 'Sala de Jogos', W / 2, 92, 48, PAL.light);
  kit.text(g, 'Aponte para um ícone e junte polegar e indicador — ou segure por 1,2 s', W / 2, 142, {
    size: 24, align: 'center', color: '#e8ffff', baseline: 'middle',
  });
  g.restore();
  for (let i = 0; i < rs.length; i++) {
    const r = rs[i];
    const mod = GAMES[i];
    const cx = r.x + r.w / 2;
    const cy = r.y + r.h / 2;
    const pop = easeOutBack(seg(t, 2.4 + i * 0.08, 2.75 + i * 0.08));
    if (pop <= 0.001) continue;
    const lift = mg.per[i].m;
    const sc = pop * (1 + 0.08 * lift);
    const near = mg.near === mg.per[i].d ? clamp(1 - (mg.per[i].d - MAG) / 100) * (1 - lift) : 0;

    // magnet zone hint, faint dashed box that shows up while the cursor approaches
    if (near > 0.01 && cursorAlpha(t) > 0.5 && windowAt(t).p < 0.01) {
      g.save();
      g.globalAlpha = 0.28 * near;
      g.strokeStyle = '#ffffff';
      g.lineWidth = 2;
      g.setLineDash([10, 8]);
      g.strokeRect(r.x - MAG, r.y - MAG, r.w + MAG * 2, r.h + MAG * 2);
      g.setLineDash([]);
      g.restore();
    }

    g.save();
    g.globalAlpha = Math.min(1, pop);
    // soft shadow (stacked ellipses, no blur)
    for (let k = 0; k < 3; k++) {
      g.beginPath();
      g.ellipse(cx, r.y + r.h - 18 + lift * 8, 78 + k * 10 + lift * 10, 14 + k * 3, 0, 0, TAU);
      g.fillStyle = `rgba(0,30,35,${(0.10 + 0.05 * lift).toFixed(3)})`;
      g.fill();
    }
    // selection frame
    if (lift > 0.01) {
      const fx = r.x - 8;
      const fy = r.y - 8 - 6 * lift;
      g.globalAlpha = Math.min(1, pop) * lift;
      g.fillStyle = 'rgba(0,0,128,0.55)';
      g.fillRect(fx, fy, r.w + 16, r.h + 16 + 56);
      g.strokeStyle = PAL.yellow;
      g.lineWidth = 3;
      g.strokeRect(fx, fy, r.w + 16, r.h + 16 + 56);
      // corner ticks
      g.lineWidth = 5;
      const L = 18;
      g.beginPath();
      for (const [px, py, sx, sy] of [[fx, fy, 1, 1], [fx + r.w + 16, fy, -1, 1], [fx, fy + r.h + 72, 1, -1], [fx + r.w + 16, fy + r.h + 72, -1, -1]]) {
        g.moveTo(px, py + sy * L);
        g.lineTo(px, py);
        g.lineTo(px + sx * L, py);
      }
      g.stroke();
      g.globalAlpha = Math.min(1, pop);
    }
    drawSprite(g, mod.meta.icon, cx, cy - 6 * lift, 160 * sc, {});
    kit.text(g, mod.meta.title, cx, r.y + r.h + 40 - 6 * lift, {
      size: 22, bold: true, align: 'center', baseline: 'middle', color: PAL.light,
    });
    g.restore();
  }
}

function drawTray(g, t, state) {
  const { x, y, w, h } = TRAY;
  kit.panel(g, x, y, w, h, { sunken: true });
  // tiny viewfinder with the live ghost
  g.fillStyle = '#0e2224';
  g.fillRect(TRAY_VIEW.x, TRAY_VIEW.y, TRAY_VIEW.w, TRAY_VIEW.h);
  g.strokeStyle = '#000000';
  g.lineWidth = 1;
  g.strokeRect(TRAY_VIEW.x + 0.5, TRAY_VIEW.y + 0.5, TRAY_VIEW.w - 1, TRAY_VIEW.h - 1);

  const flying = t >= T_FLY && t < T_ARRIVE;
  if (!flying) {
    const p = pinchAmount(t);
    const tl = state === 'lost' ? (t < T_ARRIVE ? 0 : T_LOSS) : t;
    const pts = lerpHand(syntheticHand('relaxed', tl), syntheticHand('pinch', tl), state === 'lost' ? 0 : p);
    const placed = placeHand(pts, TRAY_GHOST.x, TRAY_GHOST.y, TRAY_GHOST.size, {});
    let o;
    if (state === 'ok') o = { ...GHOST_STATES.recognised, color: '#7fffd4', alpha: 0.95, glow: false, fillAlpha: 0.12 };
    else if (state === 'weak') o = { ...GHOST_STATES.weak, glow: false, alpha: 0.55 + 0.4 * (Math.sin(t * 40) > 0 ? 1 : 0) };
    else o = { ...GHOST_STATES.lost, alpha: 0.55 };
    drawHandGhost(g, placed, o);
  }

  // status dot and text
  const col = COL[state];
  const dx = x + 68;
  const dy = y + h / 2;
  const flick = state === 'weak' ? (Math.sin(t * 30) > 0 ? 1 : 0.45) : 1;
  if (state === 'ok') {
    g.beginPath();
    g.arc(dx, dy, 12 + 2 * Math.sin(t * 4), 0, TAU);
    g.fillStyle = 'rgba(47,209,79,0.25)';
    g.fill();
  }
  g.beginPath();
  g.arc(dx, dy, 8, 0, TAU);
  g.fillStyle = '#000000';
  g.fill();
  g.globalAlpha = flick;
  g.beginPath();
  g.arc(dx, dy, 6, 0, TAU);
  g.fillStyle = col;
  g.fill();
  g.globalAlpha = 1;
  kit.text(g, LABEL[state], x + 84, dy, { size: 20, bold: state !== 'ok', baseline: 'middle', color: state === 'lost' ? '#a00000' : state === 'weak' ? '#7a5200' : '#005a10' });

  // green pulse when tracking is acquired
  for (const t0 of [T_ARRIVE, T_RETURN]) {
    const k = seg(t - t0, 0, 0.6);
    if (t < t0 || k >= 1) continue;
    g.save();
    g.globalAlpha = (1 - k) * 0.9;
    g.strokeStyle = '#2fd14f';
    g.lineWidth = 4;
    const e = 16 * easeOutCubic(k);
    g.strokeRect(x - e, y - e, w + e * 2, h + e * 2);
    g.globalAlpha = (1 - k) * 0.35;
    g.fillStyle = '#2fd14f';
    g.fillRect(x, y, w, h);
    g.restore();
  }
}

function drawTaskbar(g, t, state) {
  kit.panel(g, 0, TB_Y, W, TB_H);
  kit.button(g, 6, TB_Y + 6, 130, TB_H - 12, 'Iniciar');
  // tray separator
  g.fillStyle = PAL.shadow;
  g.fillRect(TRAY.x - 8, TB_Y + 8, 2, TB_H - 16);
  g.fillStyle = PAL.light;
  g.fillRect(TRAY.x - 6, TB_Y + 8, 1, TB_H - 16);
  drawTray(g, t, state);
  kit.panel(g, W - 140, TB_Y + 6, 132, TB_H - 12, { sunken: true });
  kit.text(g, '09:41', W - 74, TB_Y + TB_H / 2, { size: 24, align: 'center', baseline: 'middle' });
}

/* ------------------------------------------------------------------ */
/* windows zooming from an icon                                        */
/* ------------------------------------------------------------------ */

function drawWindow(g, t, w) {
  const r = rects()[w.idx];
  const p = w.p;
  const x = lerp(r.x, 0, p);
  const y = lerp(r.y, 0, p);
  const ww = lerp(r.w, W, p);
  const hh = lerp(r.h, SCR_H, p);
  const title = GAMES[w.idx].meta.title;

  g.save();
  g.fillStyle = `rgba(0,15,20,${(0.4 * p).toFixed(3)})`;
  g.fillRect(0, 0, W, SCR_H);
  g.beginPath();
  g.rect(x, y, ww, hh);
  g.clip();
  kit.panel(g, x, y, ww, hh, { title });
  // placeholder content, frosted look made of soft blobs
  const cx = x + 3;
  const cy = y + 36;
  const cw = ww - 6;
  const ch = hh - 39;
  const a = seg(p, 0.3, 1);
  g.fillStyle = '#12303a';
  g.fillRect(cx, cy, cw, ch);
  g.save();
  g.beginPath();
  g.rect(cx, cy, cw, ch);
  g.clip();
  g.globalAlpha = a;
  const blobs = [
    [0.2, 0.3, 0.5, '90,200,255'],
    [0.78, 0.25, 0.42, '255,170,90'],
    [0.5, 0.78, 0.5, '140,255,190'],
    [0.9, 0.8, 0.34, '255,120,160'],
    [0.1, 0.85, 0.3, '200,160,255'],
  ];
  for (let i = 0; i < blobs.length; i++) {
    const b = blobs[i];
    const bx = cx + (b[0] + Math.sin(t * 0.6 + i) * 0.03) * cw;
    const by = cy + (b[1] + Math.cos(t * 0.5 + i) * 0.03) * ch;
    const rad = b[2] * Math.min(cw, ch);
    const rg = g.createRadialGradient(bx, by, 0, bx, by, rad);
    rg.addColorStop(0, `rgba(${b[3]},0.55)`);
    rg.addColorStop(1, `rgba(${b[3]},0)`);
    g.fillStyle = rg;
    g.fillRect(bx - rad, by - rad, rad * 2, rad * 2);
  }
  g.fillStyle = 'rgba(255,255,255,0.05)';
  for (let yy = cy; yy < cy + ch; yy += 36) g.fillRect(cx, yy, cw, 14);
  drawSprite(g, GAMES[w.idx].meta.icon, cx + cw / 2, cy + ch / 2 - 40, Math.min(cw, ch) * 0.34, { alpha: 0.55 });
  g.restore();
  g.restore();

  // label, only once the window is big enough
  if (p > 0.55) {
    g.save();
    g.globalAlpha = seg(p, 0.55, 1);
    stext(g, title, W / 2, SCR_H / 2 + 120, 40, '#ffffff');
    kit.text(g, 'Carregando…', W / 2, SCR_H / 2 + 168, { size: 22, color: '#cfe8ef', align: 'center', baseline: 'middle' });
    g.restore();
  }
  // the shell's close button lives in the top-right corner
  if (p > 0.85) {
    g.save();
    g.globalAlpha = seg(p, 0.85, 1);
    kit.button(g, W - 72, 0, 72, 72, '');
    drawSprite(g, 'icon_close', W - 36, 36, 56, {});
    g.restore();
  }
}

/* ------------------------------------------------------------------ */
/* ring cursor                                                         */
/* ------------------------------------------------------------------ */

function drawRingCursor(g, x, y, o) {
  const { alpha, scale, hover, pinch, pinched, holdT, t } = o;
  if (alpha <= 0.003) return;
  const R = lerp(26, 13, pinch);
  g.save();
  g.globalAlpha = alpha;
  g.translate(x, y);
  g.scale(scale, scale);
  const accent = hover ? '#ffe14a' : '#ffffff';

  // hold-to-select arc
  if (holdT >= 0) {
    const k = seg(holdT, 0, 1.2);
    const done = holdT >= 1.2;
    g.lineCap = 'round';
    g.beginPath();
    g.arc(0, 0, 44, 0, TAU);
    g.strokeStyle = 'rgba(0,0,0,0.38)';
    g.lineWidth = 10;
    g.stroke();
    if (k > 0.004) {
      g.beginPath();
      g.arc(0, 0, 44, -Math.PI / 2, -Math.PI / 2 + TAU * k);
      g.strokeStyle = done ? '#ffffff' : '#3ddc5a';
      g.lineWidth = 7;
      g.stroke();
      const ea = -Math.PI / 2 + TAU * k;
      g.beginPath();
      g.arc(Math.cos(ea) * 44, Math.sin(ea) * 44, 6, 0, TAU);
      g.fillStyle = '#ffffff';
      g.fill();
    }
    g.lineCap = 'butt';
    if (done) {
      const q = seg(holdT - 1.2, 0, 0.3);
      if (q < 1) {
        g.globalAlpha = alpha * (1 - q);
        g.beginPath();
        g.arc(0, 0, 44 + 34 * easeOutCubic(q), 0, TAU);
        g.strokeStyle = '#ffffff';
        g.lineWidth = lerp(7, 1, q);
        g.stroke();
        g.globalAlpha = alpha;
      }
    }
  }

  // hover halo
  if (hover && !pinched) {
    g.beginPath();
    g.arc(0, 0, R + 11 + 2 * Math.sin(t * 6), 0, TAU);
    g.strokeStyle = 'rgba(255,225,74,0.38)';
    g.lineWidth = 3;
    g.stroke();
  }
  // dark outline for contrast on any background
  g.beginPath();
  g.arc(0, 0, R + 3, 0, TAU);
  g.strokeStyle = 'rgba(0,0,0,0.65)';
  g.lineWidth = 8;
  g.stroke();
  // ring
  g.beginPath();
  g.arc(0, 0, R, 0, TAU);
  if (pinched) {
    g.fillStyle = accent;
    g.fill();
  }
  g.strokeStyle = accent;
  g.lineWidth = 4;
  g.stroke();
  // centre dot
  g.beginPath();
  g.arc(0, 0, 3 + 2 * pinch, 0, TAU);
  g.fillStyle = pinched ? '#000000' : accent;
  g.fill();
  g.restore();
}

function drawPinchBurst(g, x, y, tau) {
  if (tau < 0 || tau > 0.4) return;
  const k = tau / 0.4;
  g.save();
  g.translate(x, y);
  g.globalAlpha = 1 - k;
  g.strokeStyle = '#ffe14a';
  g.lineWidth = lerp(7, 1, k);
  g.beginPath();
  g.arc(0, 0, 16 + 46 * easeOutCubic(k), 0, TAU);
  g.stroke();
  g.lineWidth = 3;
  g.strokeStyle = '#ffffff';
  g.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU + 0.2;
    g.moveTo(Math.cos(a) * (20 + 30 * k), Math.sin(a) * (20 + 30 * k));
    g.lineTo(Math.cos(a) * (30 + 46 * k), Math.sin(a) * (30 + 46 * k));
  }
  g.stroke();
  g.restore();
}

function drawCursorLayer(g, t, mg) {
  const alpha = cursorAlpha(t);
  if (alpha <= 0.003) return;
  const win = windowAt(t);
  const hover = mg.m > 0.55 && win.p < 0.05;
  const holding = t >= T_HOLD_START && t < T_HOLD_END + 0.3;
  // faint dot where the real hand is, joined to the magnetised cursor
  const off = Math.hypot(mg.x - mg.raw.x, mg.y - mg.raw.y);
  if (off > 6 && win.p < 0.2) {
    g.save();
    g.globalAlpha = alpha * 0.55 * clamp(off / 40);
    g.strokeStyle = '#ffffff';
    g.lineWidth = 2;
    g.setLineDash([4, 5]);
    g.beginPath();
    g.moveTo(mg.raw.x, mg.raw.y);
    g.lineTo(mg.x, mg.y);
    g.stroke();
    g.setLineDash([]);
    g.beginPath();
    g.arc(mg.raw.x, mg.raw.y, 5, 0, TAU);
    g.fillStyle = '#ffffff';
    g.fill();
    g.restore();
  }
  drawRingCursor(g, mg.x, mg.y, {
    alpha,
    scale: cursorPop(t),
    hover,
    pinch: pinchAmount(t),
    pinched: isPinched(t),
    holdT: holding ? t - T_HOLD_START : -1,
    t,
  });
  drawPinchBurst(g, mg.x, mg.y, t - T_PINCH);

  // "Mão detectada!" next to the cursor when the hand comes back
  const tau = t - T_RETURN;
  if (tau >= 0 && tau < 1.6) {
    g.save();
    // expanding green ring
    const k = seg(tau, 0, 0.6);
    g.globalAlpha = 1 - k;
    g.beginPath();
    g.arc(mg.x, mg.y, 24 + 60 * easeOutCubic(k), 0, TAU);
    g.strokeStyle = '#2fd14f';
    g.lineWidth = lerp(6, 1, k);
    g.stroke();
    g.globalAlpha = (1 - seg(tau, 1.0, 1.6)) * Math.min(1, tau / 0.1);
    g.translate(mg.x, mg.y - 72 - 14 * easeOutCubic(seg(tau, 0, 0.5)));
    const sc = easeOutBack(seg(tau, 0, 0.25));
    g.scale(sc, sc);
    stext(g, 'Mão detectada!', 0, 0, 26, '#8dffb0');
    g.restore();
  }
}

/* ------------------------------------------------------------------ */
/* first detection: the big ghost                                      */
/* ------------------------------------------------------------------ */

function drawDetection(g, t) {
  if (t < T_DETECT || t >= T_ARRIVE) return;
  const cx = 640;
  const cy = 300;
  const fadeIn = easeOutCubic(seg(t, T_DETECT, T_DETECT + 0.4));
  const fly = easeInOut(seg(t, T_FLY, T_ARRIVE));

  // dim the desktop while the hand is being introduced
  g.save();
  g.fillStyle = `rgba(0,20,25,${(0.4 * fadeIn * (1 - fly)).toFixed(3)})`;
  g.fillRect(0, 0, W, SCR_H);
  g.restore();

  const px = lerp(cx, TRAY_GHOST.x, fly);
  const py = lerp(cy, TRAY_GHOST.y, fly);
  const size = lerp(320, TRAY_GHOST.size, fly);
  const pulse = 0.5 + 0.5 * Math.sin(t * 5);
  const pts = placeHand(syntheticHand('palm', t), px, py, size, { rot: 0.04 * Math.sin(t * 1.3) });
  drawHandGhost(g, pts, {
    ...GHOST_STATES.recognised,
    alpha: fadeIn,
    glowStrength: lerp(2.4 + pulse, 0.6, fly),
    glow: fly < 0.85,
  });

  // expanding rings
  for (let i = 0; i < 3; i++) {
    const k = seg(t - (T_DETECT + 0.3 + i * 0.35), 0, 0.9);
    if (k <= 0 || k >= 1) continue;
    g.save();
    g.globalAlpha = (1 - k) * 0.85 * (1 - fly);
    g.beginPath();
    g.arc(cx, cy, 150 + 190 * easeOutCubic(k), 0, TAU);
    g.strokeStyle = '#7fffd4';
    g.lineWidth = lerp(8, 1.5, k);
    g.stroke();
    g.restore();
  }

  // text
  const ta = Math.min(1, seg(t, T_DETECT + 0.35, T_DETECT + 0.55)) * (1 - seg(t, T_FLY - 0.05, T_FLY + 0.2));
  if (ta > 0.01) {
    const sc = easeOutBack(seg(t, T_DETECT + 0.35, T_DETECT + 0.7));
    g.save();
    g.globalAlpha = ta;
    g.translate(cx, cy + 215);
    g.scale(sc, sc);
    stext(g, 'Mão detectada!', 0, 0, 46, '#aaffea');
    g.restore();
  }
}

/* ------------------------------------------------------------------ */
/* tracking-loss toast                                                 */
/* ------------------------------------------------------------------ */

function drawToast(g, t) {
  const tIn = 13.4;
  const tOut = 14.6;
  if (t < tIn || t >= tOut + 0.4) return;
  const e = Math.min(easeOutCubic(seg(t, tIn, tIn + 0.4)), 1 - easeInCubic(seg(t, tOut, tOut + 0.35)));
  if (e <= 0.001) return;
  const w = 560;
  const h = 132;
  const x = W - 16 - w;
  const yFinal = TB_Y - 12 - h;
  const y = yFinal + (1 - e) * (h + 24);
  g.save();
  // the toast emerges from behind the taskbar
  g.beginPath();
  g.rect(0, 0, W, TB_Y);
  g.clip();
  // soft shadow
  g.fillStyle = 'rgba(0,20,25,0.25)';
  g.fillRect(x + 8, y + 8, w, h);
  kit.panel(g, x, y, w, h, { title: 'Rastreio da câmera' });
  // ghost waving, in a tiny viewfinder
  const bx = x + 14;
  const by = y + 42;
  g.fillStyle = '#0e2224';
  g.fillRect(bx, by, 84, 84);
  g.strokeStyle = '#000000';
  g.lineWidth = 1;
  g.strokeRect(bx + 0.5, by + 0.5, 83, 83);
  const wave = Math.sin(t * 6.5);
  const pts = lerpHand(syntheticHand('palm', t), syntheticHand('relaxed', t), 0.25 + 0.25 * wave);
  const placed = placeHand(pts, bx + 42, by + 46, 78, { rot: 0.4 * wave });
  drawHandGhost(g, placed, { ...GHOST_STATES.weak, alpha: 0.95, glow: false, fillAlpha: 0.12 });
  kit.text(g, 'Não estou vendo sua mão —', x + 116, y + 66, { size: 22, bold: true, baseline: 'middle' });
  kit.text(g, 'mostre a mão para a câmera', x + 116, y + 98, { size: 22, baseline: 'middle' });
  g.restore();
}

/* ------------------------------------------------------------------ */
/* boot                                                                */
/* ------------------------------------------------------------------ */

const BIOS = [
  { start: 0.2, text: 'SALA DE JOGOS BIOS v1.0', ok: false },
  { start: 0.85, text: 'Verificando câmera… ', ok: true },
  { start: 1.35, text: 'Carregando rastreamento de mão… ', ok: true },
];
const CPS = 36; // typed characters per second

function drawBoot(g, t) {
  if (t >= 2.5) return;
  const veil = 1 - seg(t, 2.0, 2.5);
  g.save();
  g.fillStyle = `rgba(0,0,0,${veil.toFixed(3)})`;
  g.fillRect(0, 0, W, SCR_H);
  const ta = 1 - seg(t, 2.0, 2.3);
  if (ta > 0.003) {
    g.globalAlpha = ta;
    g.font = `22px ${MONO}`;
    g.textBaseline = 'middle';
    g.textAlign = 'left';
    let lastY = 0;
    let lastX = 0;
    for (let i = 0; i < BIOS.length; i++) {
      const L = BIOS[i];
      const n = Math.floor((t - L.start) * CPS);
      if (n <= 0) continue;
      const shown = L.text.slice(0, Math.min(n, L.text.length));
      const y = 80 + i * 38;
      g.font = `22px ${MONO}`;
      g.fillStyle = i === 0 ? '#ffffff' : '#c8ffc8';
      g.fillText(shown, 60, y);
      const wTxt = g.measureText(shown).width;
      lastY = y;
      lastX = 60 + wTxt;
      if (L.ok && n >= L.text.length && t >= L.start + L.text.length / CPS + 0.12) {
        g.fillStyle = '#33ff55';
        g.fillText('OK', 60 + wTxt, y);
        lastX = 60 + wTxt + g.measureText('OK').width;
      }
    }
    // blinking block cursor
    if (Math.floor(t * 3) % 2 === 0 && lastY > 0) {
      g.fillStyle = '#c8ffc8';
      g.fillRect(lastX + 6, lastY - 11, 12, 22);
    }
  }
  g.restore();
}

/* ------------------------------------------------------------------ */
/* caption and frame                                                   */
/* ------------------------------------------------------------------ */

const BEATS = [
  [0, 3, '1 · Boot — o desktop acorda com texto de BIOS e os ícones saltam um a um'],
  [3, 6, '2 · Primeira detecção — a mão aparece grande, confirma e voa para a bandeja'],
  [6, 9.5, '3 · Ímã e pinça — o anel encolhe com os dedos, o ícone sobe e a janela abre a partir dele'],
  [9.5, 12, '4 · Sem pinça — segure sobre o ícone por 1,2 s e o arco completa a seleção'],
  [12, 16, '5 · Perda de rastreio — aviso que não bloqueia, e recuperação com confirmação'],
];

function drawCaption(g, t) {
  let txt = BEATS[BEATS.length - 1][2];
  for (const b of BEATS) {
    if (t >= b[0] && t < b[1]) {
      txt = b[2];
      break;
    }
  }
  g.fillStyle = 'rgba(10,10,16,0.9)';
  g.fillRect(0, SCR_H, W, CAPTION_H);
  kit.text(g, txt, 20, SCR_H + CAPTION_H / 2, { size: 20, color: '#ffffff', baseline: 'middle' });
}

export function frame(g, t) {
  const T = ((t % LENGTH) + LENGTH) % LENGTH;
  g.save();
  g.globalAlpha = 1;
  g.fillStyle = '#000000';
  g.fillRect(0, 0, W, H);

  // everything of the "screen" is clipped to its own area so nothing bleeds into the caption
  g.save();
  g.beginPath();
  g.rect(0, 0, W, SCR_H);
  g.clip();

  if (T >= 1.95) {
    const mg = magnetAt(T);
    const state = trayState(T);
    const win = windowAt(T);
    drawWallpaper(g, T);
    drawIcons(g, T, mg);
    if (win.p > 0.001) drawWindow(g, T, win);
    drawToast(g, T);
    drawTaskbar(g, T, state);
    drawDetection(g, T);
    drawCursorLayer(g, T, mg);
  }
  drawBoot(g, T);
  const fadeOut = seg(T, 15.55, 15.95);
  if (fadeOut > 0.001) {
    g.fillStyle = `rgba(0,0,0,${fadeOut.toFixed(3)})`;
    g.fillRect(0, 0, W, SCR_H);
  }
  g.restore();

  drawCaption(g, T);
  g.restore();
}

/* ------------------------------------------------------------------ */
/* mounts                                                              */
/* ------------------------------------------------------------------ */

export function mountBefore(canvas) {
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext('2d');
  const desktop = createDesktop({ games: GAMES, art: { draw: drawSprite }, kit, sfx: { play() {} } });
  const hand = {
    t: 0, present: true, x: 0.28, y: 0.4, vx: 0, vy: 0, speed: 0,
    pinch: false, pinchStart: false, pinchEnd: false, pinchDist: 1,
    pose: 'point', poseHeld: 0,
    hands: [{ x: 0.28, y: 0.4, vx: 0, vy: 0, speed: 0, pinch: false, pose: 'point', handedness: 'Right' }],
  };
  desktop.update(1 / 60, hand);
  desktop.draw(g, '09:41');
  createCursor().draw(g, hand);
}

export function mountAfter(canvas) {
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext('2d');
  let raf = 0;
  let stopped = false;
  let start = null;
  const tick = (now) => {
    if (stopped) return;
    if (start === null) start = now;
    frame(g, (now - start) / 1000);
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
  return function stop() {
    stopped = true;
    cancelAnimationFrame(raf);
  };
}

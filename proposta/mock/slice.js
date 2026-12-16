// proposta/mock/slice.js
// Prototype for the design proposal page: "Corte de Custos" revamp.
//  - mountBefore(canvas): one static frame of the CURRENT game (real code).
//  - frame(g, t):          the revamped experience, a pure function of timeline time.
//  - mountAfter(canvas):   self-running loop over the timeline.
// Everything is derived analytically from `t` (no accumulated state), so any t is valid.

import { createGame } from '../../src/games/slice.js';
import { draw as drawSprite } from '../../src/art/sprites.js';
import * as kit from '../../src/ui/kit.js';
import { syntheticHand, lerpHand, placeHand, drawHandGhost, GHOST_STATES } from './ghost.js';

const W = 1280;
const H = 720;
const LENGTH = 15; // timeline length, seconds
const TAU = Math.PI * 2;
const GRAV = 1000; // px / s^2 (the in-game value)
const DESK_Y = 650; // top edge of the foreground desk
const FLOOR_Y = 590;

/* ------------------------------------------------------------------ */
/* tiny helpers                                                        */
/* ------------------------------------------------------------------ */

const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, k) => a + (b - a) * k;
const seg = (t, a, b) => clamp((t - a) / (b - a));
const easeOutCubic = (k) => 1 - Math.pow(1 - k, 3);
const easeInCubic = (k) => k * k * k;
const easeInOut = (k) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
const easeOutBack = (k) => {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(k - 1, 3) + c1 * Math.pow(k - 1, 2);
};
const easeSwipe = (k) => (k < 0.5 ? 2 * k * k : 1 - 2 * (1 - k) * (1 - k));
const smooth = (k) => k * k * (3 - 2 * k);
// deterministic hash -> [0,1)
const rnd = (n) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
};

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function rrect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.lineTo(x + w - r, y);
  g.quadraticCurveTo(x + w, y, x + w, y + r);
  g.lineTo(x + w, y + h - r);
  g.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  g.lineTo(x + r, y + h);
  g.quadraticCurveTo(x, y + h, x, y + h - r);
  g.lineTo(x, y + r);
  g.quadraticCurveTo(x, y, x + r, y);
  g.closePath();
}

function poly(g, pts) {
  g.beginPath();
  g.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
  g.closePath();
}

// bold text with a hard drop shadow
function stext(g, str, x, y, size, color, o = {}) {
  const off = Math.max(2, Math.round(size / 16));
  kit.text(g, str, x + off, y + off, { size, color: '#000000', bold: true, align: 'center', baseline: 'middle', ...o });
  kit.text(g, str, x, y, { size, color, bold: true, align: 'center', baseline: 'middle', ...o });
}

/* ------------------------------------------------------------------ */
/* timeline: hit-stop, hand path, cuts                                 */
/* ------------------------------------------------------------------ */

// World time freezes briefly on a hit. `tw` is expressed in world time.
const STOPS = [
  { tw: 1.19, dur: 0.035 }, // floppy cut: 35 ms
  { tw: 8.12, dur: 0.08 }, // memo clipped: 80 ms
];

function worldTime(T) {
  let off = 0;
  for (let i = 0; i < STOPS.length; i++) {
    const realStart = STOPS[i].tw + off;
    if (T > realStart) off += Math.min(STOPS[i].dur, T - realStart);
    else break;
  }
  return T - off;
}

// [time, x, y, mode]; mode of the segment that ENDS at this key.
// 'swipe' = fast (peak speed mid-segment), 'move' = slow ease in/out.
const KEYS = [
  [0.0, 640, 580, 'move'],
  [1.02, 330, 390, 'move'],
  [1.36, 760, 330, 'swipe'], // floppy
  [1.95, 910, 290, 'move'],
  [2.24, 470, 410, 'swipe'], // mug
  [4.32, 240, 590, 'move'],
  [4.94, 1020, 190, 'swipe'], // long diagonal: cd-rom, crt, keyboard
  [5.3, 1180, 400, 'move'],
  [5.82, 880, 560, 'swipe'], // stapler
  [7.7, 470, 470, 'move'],
  [8.2, 1010, 420, 'swipe'], // mouse + memo
  [8.9, 900, 300, 'move'],
  [10.0, 780, 330, 'move'],
  [10.9, 520, 390, 'move'],
  [11.6, 640, 470, 'move'],
  [12.45, 700, 440, 'move'],
  [12.6, 250, 330, 'move'],
  [12.86, 800, 380, 'swipe'], // mouse
  [13.0, 940, 260, 'swipe'],
  [13.28, 400, 400, 'swipe'], // floppy + mug
  [13.4, 330, 250, 'swipe'],
  [13.66, 900, 330, 'swipe'], // stapler
  [13.78, 1000, 500, 'swipe'],
  [14.04, 420, 380, 'swipe'], // cd-rom + keyboard
  [14.4, 700, 430, 'move'],
];

function handRaw(t) {
  const n = KEYS.length;
  if (t <= KEYS[0][0]) return { x: KEYS[0][1], y: KEYS[0][2] };
  for (let i = 1; i < n; i++) {
    if (t <= KEYS[i][0]) {
      const a = KEYS[i - 1];
      const b = KEYS[i];
      const u = seg(t, a[0], b[0]);
      const e = b[3] === 'swipe' ? easeSwipe(u) : smooth(u);
      return { x: lerp(a[1], b[1], e), y: lerp(a[2], b[2], e) };
    }
  }
  return { x: KEYS[n - 1][1], y: KEYS[n - 1][2] };
}

function handAt(t) {
  const p = handRaw(t);
  // a little human wobble
  return { x: p.x + Math.sin(t * 2.3) * 5, y: p.y + Math.cos(t * 1.9) * 4 };
}

function handVel(t) {
  const d = 0.006;
  const a = handAt(t - d);
  const b = handAt(t + d);
  return { x: (b.x - a.x) / (2 * d), y: (b.y - a.y) / (2 * d) };
}

// Items cut by the scripted hand. ta = apex time (tc - ta < 0: still rising when cut).
const CUT_DEFS = [
  { kind: 'floppy', tc: 1.19, ta: 1.4, vx: 40, r0: 0.3, vr: 0.9 },
  { kind: 'mug', tc: 2.07, ta: 2.3, vx: -50, r0: -0.2, vr: -1.1 },
  { kind: 'cdrom', tc: 4.56, ta: 4.76, vx: -60, r0: 0.2, vr: 1.2 },
  { kind: 'crt', tc: 4.7, ta: 4.9, vx: 30, r0: -0.1, vr: -0.8 },
  { kind: 'keyboard', tc: 4.84, ta: 5.04, vx: 45, r0: 0.15, vr: 0.9 },
  { kind: 'stapler', tc: 5.65, ta: 4.85, vx: -110, r0: 0.1, vr: 0.8 },
  { kind: 'mouse', tc: 7.95, ta: 8.15, vx: -40, r0: -0.3, vr: 1.0 },
  { kind: 'memo', tc: 8.12, ta: 8.32, vx: 30, r0: 0.1, vr: -0.7 },
  { kind: 'mouse', tc: 12.73, ta: 12.95, vx: 40, r0: 0.2, vr: 1.2 },
  { kind: 'floppy', tc: 13.1, ta: 13.28, vx: -30, r0: -0.2, vr: -1.0 },
  { kind: 'mug', tc: 13.18, ta: 13.36, vx: 50, r0: 0.4, vr: 1.1 },
  { kind: 'stapler', tc: 13.53, ta: 13.72, vx: 20, r0: -0.1, vr: -1.2 },
  { kind: 'cdrom', tc: 13.86, ta: 14.05, vx: -45, r0: 0.3, vr: 1.0 },
  { kind: 'keyboard', tc: 13.96, ta: 14.15, vx: 35, r0: -0.3, vr: -0.9 },
];

// An item nobody cuts: it peaks, then falls behind the desk (the strike at ~11 s).
const MISS_DEF = { kind: 'pager', ta: 10.1, ax: 380, ay: 260, vx: 40, r0: 0.4, vr: 0.9 };

// Scripted strikes (world time of the card flip start) and combo.
const STRIKE_T = [8.34, 11.0];
const COMBO = { t2: 4.7, t3: 4.84, banner: 4.97 };

// Debris recipes per item kind.
const DEBRIS = {
  floppy: [{ n: 10, shape: 'tri', cols: ['#3a3f5c', '#6f7390', '#b9bccb', '#1c1c24'], spd: [160, 430], sz: [6, 12], g: 900, life: [0.7, 1.0] }],
  mug: [
    { n: 12, shape: 'drop', cols: ['#5a351a', '#6b4423', '#4a2a14'], spd: [140, 420], sz: [4, 7], g: 1100, life: [0.8, 1.1], up: true },
    { n: 6, shape: 'tri', cols: ['#f4efe6', '#d7cdb8'], spd: [150, 360], sz: [5, 10], g: 950, life: [0.7, 1.0] },
  ],
  cdrom: [{ n: 10, shape: 'tri', rainbow: true, spd: [180, 440], sz: [7, 14], g: 800, life: [0.8, 1.1] }],
  crt: [
    { n: 10, shape: 'glass', cols: ['rgba(190,240,255,0.9)', 'rgba(230,250,255,0.9)', 'rgba(150,215,235,0.9)'], spd: [170, 440], sz: [6, 13], g: 900, life: [0.7, 1.0] },
    { n: 4, shape: 'rect', cols: ['#d9d2b6', '#a59e84'], spd: [120, 300], sz: [8, 14], g: 950, life: [0.8, 1.1] },
  ],
  keyboard: [{ n: 12, shape: 'key', cols: ['#e6e0c8', '#d4ceb4'], spd: [200, 470], sz: [10, 15], g: 1000, life: [0.9, 1.2] }],
  stapler: [{ n: 8, shape: 'tri', cols: ['#c03030', '#2a2a30', '#b4b4bc'], spd: [160, 400], sz: [6, 11], g: 900, life: [0.7, 1.0] }],
  mouse: [{ n: 8, shape: 'tri', cols: ['#d9d2b6', '#a59e84', '#efe9d3'], spd: [150, 380], sz: [6, 11], g: 900, life: [0.7, 1.0] }],
  memo: [{ n: 16, shape: 'strip', cols: ['#fafafa', '#f1ecd6', '#e9c9c9'], spd: [130, 360], sz: [26, 42], g: 380, life: [1.0, 1.5] }],
};

let SCRIPT = null;

function item(kind, ta, ax, ay, vx, r0, vr) {
  const rise = Math.sqrt(Math.max(0, (H + 70 - ay) / (GRAV / 2)));
  return { kind, ta, ax, ay, vx, r0, vr, tStart: ta - rise, tOut: ta + rise };
}

function makeParts(kind, seed, P, vel) {
  const out = [];
  const groups = DEBRIS[kind] || [];
  let j = 0;
  for (const gr of groups) {
    for (let i = 0; i < gr.n; i++) {
      const r = (k) => rnd(seed * 97.3 + j * 13.7 + k * 3.1);
      const ang = gr.up ? -Math.PI / 2 + (r(1) - 0.5) * 2.4 : r(1) * TAU;
      const spd = lerp(gr.spd[0], gr.spd[1], r(2));
      const col = gr.rainbow ? `hsl(${Math.round(r(3) * 360)},90%,62%)` : gr.cols[Math.floor(r(3) * gr.cols.length) % gr.cols.length];
      out.push({
        shape: gr.shape,
        x: P.x + Math.cos(ang) * 8,
        y: P.y + Math.sin(ang) * 8,
        vx: vel.x * 0.5 + Math.cos(ang) * spd,
        vy: vel.y * 0.5 + Math.sin(ang) * spd,
        g: gr.g,
        sz: lerp(gr.sz[0], gr.sz[1], r(4)),
        rot: r(5) * TAU,
        w: (r(6) - 0.5) * 16,
        life: lerp(gr.life[0], gr.life[1], r(7)),
        col,
        ph: r(8) * TAU,
      });
      j++;
    }
  }
  return out;
}

function build() {
  const cuts = CUT_DEFS.map((d, i) => {
    const hp = handAt(d.tc);
    const hv = handVel(d.tc);
    const th = Math.atan2(hv.y, hv.x);
    const tau = d.tc - d.ta; // negative while rising
    const ay = hp.y - (GRAV / 2) * tau * tau;
    const ax = hp.x - d.vx * tau;
    const it = item(d.kind, d.ta, ax, ay, d.vx, d.r0, d.vr);
    const P = { x: hp.x, y: hp.y };
    const vel = { x: d.vx, y: GRAV * tau };
    const memo = d.kind === 'memo';
    return {
      it,
      kind: d.kind,
      tc: d.tc,
      P,
      th,
      vel,
      r0c: d.r0 + d.vr * tau,
      vr: d.vr,
      memo,
      seed: i + 1,
      parts: makeParts(d.kind, i + 1, P, vel),
    };
  });
  const miss = item(MISS_DEF.kind, MISS_DEF.ta, MISS_DEF.ax, MISS_DEF.ay, MISS_DEF.vx, MISS_DEF.r0, MISS_DEF.vr);
  const tm = MISS_DEF.ta + Math.sqrt((672 - MISS_DEF.ay) / (GRAV / 2)); // crosses the desk surface
  const missX = MISS_DEF.ax + MISS_DEF.vx * (tm - MISS_DEF.ta);

  // score events
  const ev = [];
  for (const c of cuts) if (!c.memo) ev.push({ t: c.tc, v: 1 });
  ev.push({ t: COMBO.t3, v: 3 });
  ev.sort((a, b) => a.t - b.t);
  return { cuts, miss, tm, missX, ev };
}

function script() {
  if (!SCRIPT) SCRIPT = build();
  return SCRIPT;
}

function scoreAt(wt) {
  const S = script();
  let s = 0;
  let last = -9;
  for (const e of S.ev) {
    if (e.t <= wt) {
      s += e.v;
      last = e.t;
    }
  }
  return { score: s, last };
}

function itemPos(it, t) {
  const tau = t - it.ta;
  return { x: it.ax + it.vx * tau, y: it.ay + (GRAV / 2) * tau * tau, rot: it.r0 + it.vr * tau };
}

/* ------------------------------------------------------------------ */
/* screen shake                                                        */
/* ------------------------------------------------------------------ */

const SHAKES = [
  { t: 4.7, amp: 2.5, dur: 0.15 }, // crt spark
  { t: 4.97, amp: 6, dur: 0.35 }, // combo banner
  { t: 8.12, amp: 8, dur: 0.4 }, // memo clipped
  { t: 8.34, amp: 5, dur: 0.25 }, // stamp lands
  { t: 11.0, amp: 4, dur: 0.3 }, // thud
];

function shakeAt(wt) {
  let x = 0;
  let y = 0;
  for (let i = 0; i < SHAKES.length; i++) {
    const s = SHAKES[i];
    const tau = wt - s.t;
    if (tau < 0 || tau > s.dur) continue;
    const env = Math.pow(1 - tau / s.dur, 2) * s.amp;
    x += env * Math.sin(tau * 110 + i * 1.7);
    y += env * Math.cos(tau * 97 + i * 2.3);
  }
  return { x, y };
}

/* ------------------------------------------------------------------ */
/* office scene                                                        */
/* ------------------------------------------------------------------ */

function drawWall(g, ox) {
  const gr = g.createLinearGradient(0, 0, 0, FLOOR_Y);
  gr.addColorStop(0, '#e6dec6');
  gr.addColorStop(1, '#cdc3a6');
  g.fillStyle = gr;
  g.fillRect(-30, -30, W + 60, FLOOR_Y + 30);
  // wall panel seams
  g.fillStyle = 'rgba(0,0,0,0.05)';
  for (let x = 0; x < W + 160; x += 160) g.fillRect(x + ox - 20, 0, 2, FLOOR_Y);
  // ceiling light panels
  g.fillStyle = 'rgba(255,255,245,0.85)';
  for (let x = 40; x < W; x += 300) g.fillRect(x + ox, 0, 150, 12);
  g.fillStyle = 'rgba(0,0,0,0.07)';
  g.fillRect(-30, 12, W + 60, 4);
}

function drawWindow(g, ox, wt) {
  const x = 470 + ox;
  const y = 62;
  g.fillStyle = '#8f999c';
  g.fillRect(x - 10, y - 10, 350, 250);
  const sky = g.createLinearGradient(0, y, 0, y + 230);
  sky.addColorStop(0, '#bcd9ea');
  sky.addColorStop(1, '#eaf2f4');
  g.fillStyle = sky;
  g.fillRect(x, y, 330, 230);
  // far skyline
  g.fillStyle = '#a9bdc9';
  const hs = [70, 110, 85, 130, 60, 100, 90, 120];
  for (let i = 0; i < hs.length; i++) g.fillRect(x + i * 42, y + 230 - hs[i], 36, hs[i]);
  g.fillStyle = '#96abb8';
  for (let i = 0; i < 6; i++) g.fillRect(x + 12 + i * 55, y + 230 - 48 - (i % 3) * 14, 40, 60);
  // clouds drifting
  g.fillStyle = 'rgba(255,255,255,0.8)';
  const cx = ((wt * 6) % 420) - 60;
  g.fillRect(x + cx, y + 40, 90, 14);
  g.fillRect(x + cx + 18, y + 28, 54, 14);
  // blinds: closed on the top part, a bit tilted
  for (let i = 0; i < 9; i++) {
    const sy = y + i * 18;
    g.fillStyle = '#ece6d2';
    g.fillRect(x, sy, 330, 12);
    g.fillStyle = 'rgba(0,0,0,0.12)';
    g.fillRect(x, sy + 12, 330, 3);
  }
  // pull cord
  g.fillStyle = '#b8b09a';
  g.fillRect(x + 300, y + 160, 2, 60);
  g.fillRect(x + 298, y + 218, 6, 8);
  // sill
  g.fillStyle = '#b4ad98';
  g.fillRect(x - 16, y + 240, 362, 10);
}

function drawClock(g, ox, wt) {
  const cx = 350 + ox;
  const cy = 132;
  g.beginPath();
  g.arc(cx, cy, 40, 0, TAU);
  g.fillStyle = '#2a2a30';
  g.fill();
  g.beginPath();
  g.arc(cx, cy, 34, 0, TAU);
  g.fillStyle = '#f4f0e0';
  g.fill();
  g.strokeStyle = '#2a2a30';
  g.lineWidth = 2;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU;
    g.beginPath();
    g.moveTo(cx + Math.cos(a) * 28, cy + Math.sin(a) * 28);
    g.lineTo(cx + Math.cos(a) * 32, cy + Math.sin(a) * 32);
    g.stroke();
  }
  const hand = (a, len, w, col) => {
    g.beginPath();
    g.moveTo(cx, cy);
    g.lineTo(cx + Math.sin(a) * len, cy - Math.cos(a) * len);
    g.strokeStyle = col;
    g.lineWidth = w;
    g.stroke();
  };
  hand(1.0 + wt * 0.01, 17, 4, '#2a2a30');
  hand(2.2 + wt * 0.12, 26, 3, '#2a2a30');
  hand(Math.floor(wt) * (TAU / 60) * 5, 28, 1.5, '#c03030');
}

function drawManager(g, m, ox) {
  if (m <= 0.01) return;
  const p = clamp(m);
  const k = clamp(m - 1);
  const eo = easeOutCubic;
  const dx = m <= 1 ? lerp(92, 40, eo(p)) : lerp(40, 0, eo(k));
  const s = 1 + 0.14 * k;
  const lean = -(m <= 1 ? lerp(0.35, 0.22, eo(p)) : lerp(0.22, 0, eo(k)));
  const cx = 1025 + ox + dx;
  g.save();
  g.beginPath();
  g.rect(962 + ox, 132, 126, 296);
  g.clip();
  g.globalAlpha = Math.min(1, p * 1.4);
  g.translate(cx, 430);
  g.rotate(lean);
  g.scale(s, s);
  // torso
  g.fillStyle = '#25253c';
  g.beginPath();
  g.moveTo(-70, 0);
  g.lineTo(-68, -110);
  g.quadraticCurveTo(-64, -136, -34, -140);
  g.lineTo(34, -140);
  g.quadraticCurveTo(64, -136, 68, -110);
  g.lineTo(70, 0);
  g.closePath();
  g.fill();
  g.strokeStyle = 'rgba(120,120,170,0.55)';
  g.lineWidth = 3;
  g.stroke();
  g.fillStyle = '#25253c';
  g.fillRect(-12, -152, 24, 16);
  // head
  g.beginPath();
  g.ellipse(0, -178, 27, 31, 0, 0, TAU);
  g.fillStyle = '#2a2a42';
  g.fill();
  g.stroke();
  // collar + tie
  poly(g, [[-20, -140], [0, -116], [20, -140]]);
  g.fillStyle = 'rgba(235,235,235,0.5)';
  g.fill();
  poly(g, [[-7, -126], [7, -126], [11, -72], [0, -56], [-11, -72]]);
  g.fillStyle = '#a01818';
  g.fill();
  // eyes (angry slits)
  g.fillStyle = '#f0e8c0';
  g.fillRect(-15, -184, 11, 4);
  g.fillRect(4, -184, 11, 4);
  g.strokeStyle = '#25253c';
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(-18, -192);
  g.lineTo(-3, -186);
  g.moveTo(18, -192);
  g.lineTo(3, -186);
  g.stroke();
  // arms crossed
  const ar = clamp((m - 1.1) / 0.6);
  if (ar > 0) {
    g.globalAlpha = Math.min(1, p * 1.4) * ar;
    g.lineCap = 'round';
    g.lineWidth = 24;
    g.strokeStyle = '#31314e';
    g.beginPath();
    g.moveTo(-60, -104);
    g.lineTo(38, -62);
    g.moveTo(60, -104);
    g.lineTo(-38, -64);
    g.stroke();
    g.lineCap = 'butt';
  }
  g.restore();
}

function drawDoor(g, ox, m) {
  const x = 950 + ox;
  g.fillStyle = '#5f4f3d';
  g.fillRect(x, 120, 150, 320);
  const hall = g.createLinearGradient(0, 132, 0, 428);
  hall.addColorStop(0, '#b9b09a');
  hall.addColorStop(1, '#85806e');
  g.fillStyle = hall;
  g.fillRect(x + 12, 132, 126, 296);
  // hallway: far wall line and a floor shadow
  g.fillStyle = 'rgba(0,0,0,0.10)';
  g.fillRect(x + 12, 360, 126, 68);
  drawManager(g, m, ox);
  // tension tint inside the doorway
  if (m > 0) {
    g.fillStyle = `rgba(190,20,20,${(0.1 * clamp(m / 2)).toFixed(3)})`;
    g.fillRect(x + 12, 132, 126, 296);
  }
  // open door leaf, in perspective
  poly(g, [[x + 138, 132], [x + 172, 150], [x + 172, 440], [x + 138, 428]]);
  g.fillStyle = '#7a6850';
  g.fill();
  g.fillStyle = '#d4c04a';
  g.fillRect(x + 150, 300, 6, 10); // knob
  // nameplate
  g.fillStyle = '#2a2a30';
  g.fillRect(x + 36, 98, 78, 16);
}

function drawLightBands(g, wt) {
  const drift = Math.sin(wt * 0.4) * 14;
  g.fillStyle = 'rgba(255,246,208,0.075)';
  const xs = [420, 560, 720];
  for (let i = 0; i < xs.length; i++) {
    const x0 = xs[i] + drift * (i + 1) * 0.5;
    poly(g, [[x0, 305], [x0 + 70, 305], [x0 + 70 + 300, H], [x0 + 300, H]]);
    g.fill();
  }
}

function drawCubicles(g, ox) {
  const tops = [345, 330, 350, 325, 340, 332, 348, 336];
  for (let i = 0; i < tops.length; i++) {
    const x = -60 + i * 180 + ox;
    const top = tops[i];
    g.fillStyle = i % 2 ? '#8e9a92' : '#98a59c';
    g.fillRect(x, top, 176, FLOOR_Y - top);
    const shade = g.createLinearGradient(0, top, 0, FLOOR_Y);
    shade.addColorStop(0, 'rgba(0,0,0,0)');
    shade.addColorStop(1, 'rgba(0,0,0,0.22)');
    g.fillStyle = shade;
    g.fillRect(x, top, 176, FLOOR_Y - top);
    g.fillStyle = '#6f7a73';
    g.fillRect(x, top, 176, 10);
    g.fillStyle = 'rgba(0,0,0,0.25)';
    g.fillRect(x + 174, top, 3, FLOOR_Y - top);
    // pinned notes and a poster
    if (i % 2 === 0) {
      g.fillStyle = '#f6e27a';
      g.fillRect(x + 30, top + 40, 26, 26);
      g.fillStyle = '#f4a3b8';
      g.fillRect(x + 64, top + 52, 22, 22);
    } else {
      g.fillStyle = '#e8e4d0';
      g.fillRect(x + 80, top + 36, 54, 70);
      g.fillStyle = '#c05040';
      g.fillRect(x + 88, top + 46, 38, 8);
      g.fillStyle = '#7a8a9a';
      g.fillRect(x + 88, top + 62, 38, 4);
      g.fillRect(x + 88, top + 72, 30, 4);
    }
  }
}

function drawFloor(g) {
  const gr = g.createLinearGradient(0, FLOOR_Y, 0, H);
  gr.addColorStop(0, '#8e8d86');
  gr.addColorStop(1, '#6e6d66');
  g.fillStyle = gr;
  g.fillRect(-30, FLOOR_Y, W + 60, H - FLOOR_Y + 30);
  g.fillStyle = '#6a6a62';
  g.fillRect(-30, FLOOR_Y - 8, W + 60, 8); // baseboard
  g.strokeStyle = 'rgba(0,0,0,0.07)';
  g.lineWidth = 2;
  g.beginPath();
  for (let i = -8; i <= 24; i++) {
    const xt = i * 80;
    g.moveTo(xt, FLOOR_Y);
    g.lineTo(640 + (xt - 640) * 1.9, H);
  }
  g.moveTo(-30, 622);
  g.lineTo(W + 30, 622);
  g.moveTo(-30, 668);
  g.lineTo(W + 30, 668);
  g.stroke();
}

function drawPlant(g, ox, wt) {
  const bx = 110 + ox;
  const by = 520;
  for (let i = 0; i < 9; i++) {
    const a = -Math.PI / 2 + (i - 4) * 0.3 + Math.sin(wt * 1.1 + i) * 0.025;
    const len = 130 + (i % 3) * 32;
    g.save();
    g.translate(bx, by);
    g.rotate(a);
    g.beginPath();
    g.ellipse(len / 2, 0, len / 2, 21, 0, 0, TAU);
    g.fillStyle = i % 2 ? '#2f6b3a' : '#3e8a48';
    g.fill();
    g.strokeStyle = 'rgba(0,0,0,0.25)';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(len, 0);
    g.stroke();
    g.restore();
  }
  poly(g, [[bx - 44, by], [bx + 44, by], [bx + 34, by + 78], [bx - 34, by + 78]]);
  g.fillStyle = '#9a5a3a';
  g.fill();
  g.fillStyle = '#b8714d';
  g.fillRect(bx - 48, by - 6, 96, 14);
  g.fillStyle = 'rgba(0,0,0,0.18)';
  g.fillRect(bx - 34, by + 60, 68, 18);
}

function drawCooler(g, ox, wt) {
  const x = 1195 + ox;
  g.fillStyle = '#aab6c0';
  g.fillRect(x - 32, 470, 64, 120);
  g.fillStyle = 'rgba(0,0,0,0.18)';
  g.fillRect(x - 32, 470, 6, 120);
  g.fillStyle = '#889aa8';
  g.fillRect(x - 32, 470, 64, 8);
  g.fillStyle = '#2d6fc0';
  g.fillRect(x - 12, 500, 10, 10);
  g.fillStyle = '#c03030';
  g.fillRect(x + 4, 500, 10, 10);
  // bottle
  g.fillStyle = 'rgba(150,205,240,0.85)';
  rrect(g, x - 26, 376, 52, 96, 18);
  g.fill();
  g.fillStyle = 'rgba(255,255,255,0.35)';
  g.fillRect(x - 18, 390, 6, 60);
  // bubbles
  g.fillStyle = 'rgba(255,255,255,0.7)';
  for (let i = 0; i < 3; i++) {
    const ph = (wt * 0.5 + i * 0.33) % 1;
    g.beginPath();
    g.arc(x - 6 + i * 9, 460 - ph * 70, 3, 0, TAU);
    g.fill();
  }
}

function drawDesk(g, ox) {
  const x = -40 + ox;
  const w = W + 80;
  const gr = g.createLinearGradient(0, DESK_Y, 0, H);
  gr.addColorStop(0, '#a8794a');
  gr.addColorStop(1, '#8a5c34');
  g.fillStyle = gr;
  g.fillRect(x, DESK_Y, w, H - DESK_Y + 30);
  g.fillStyle = '#d0a070';
  g.fillRect(x, DESK_Y, w, 3);
  g.fillStyle = 'rgba(60,30,10,0.18)';
  for (let i = 0; i < 14; i++) {
    const gy = DESK_Y + 8 + rnd(i * 3.3) * 40;
    const gx = x + rnd(i * 7.7) * (w - 300);
    g.fillRect(gx, gy, 140 + rnd(i * 1.9) * 160, 2);
  }
  g.fillStyle = '#5e3b1f';
  g.fillRect(x, H - 16, w, 40);
}

function drawStain(g, wt, c) {
  // coffee stain on the desk, landing ~0.5 s after the cut, visible a few seconds
  const tau = wt - c.tc - 0.45;
  if (tau < 0) return;
  const grow = easeOutCubic(seg(tau, 0, 0.3));
  const fade = 1 - seg(tau, 3.0, 4.2);
  if (fade <= 0) return;
  const sx = c.P.x + c.vel.x * 0.4 + 20;
  g.save();
  g.globalAlpha = 0.8 * fade;
  g.fillStyle = '#4a2a14';
  g.beginPath();
  g.ellipse(sx, 678, 46 * grow, 11 * grow, 0, 0, TAU);
  g.fill();
  g.globalAlpha = 0.5 * fade;
  g.fillStyle = '#6b4423';
  g.beginPath();
  g.ellipse(sx - 6, 676, 26 * grow, 6 * grow, 0, 0, TAU);
  g.fill();
  g.restore();
}

/* ------------------------------------------------------------------ */
/* items, halves, debris and per-cut effects                           */
/* ------------------------------------------------------------------ */

function drawItems(g, wt) {
  const S = script();
  const live = [];
  for (const c of S.cuts) if (wt >= c.it.tStart && wt < c.tc) live.push({ it: c.it, tEnd: c.tc, memo: c.memo });
  const m = S.miss;
  if (wt >= m.tStart && wt < m.tOut) live.push({ it: m, tEnd: m.tOut, memo: false });
  for (const o of live) {
    const p = itemPos(o.it, wt);
    if (o.memo) {
      const pulse = 0.5 + 0.5 * Math.sin(wt * 6);
      g.beginPath();
      g.arc(p.x, p.y, 64, 0, TAU);
      g.fillStyle = `rgba(192,0,0,${(0.12 + 0.1 * pulse).toFixed(3)})`;
      g.fill();
      g.lineWidth = 3;
      g.strokeStyle = `rgba(192,0,0,${(0.45 + 0.3 * pulse).toFixed(3)})`;
      g.stroke();
    }
    drawSprite(g, o.it.kind, p.x, p.y, 110, { rot: p.rot });
  }
}

function drawHalves(g, wt, c) {
  const tau = wt - c.tc;
  const nx = -Math.sin(c.th);
  const ny = Math.cos(c.th);
  for (let k = 0; k < 2; k++) {
    const s = k === 0 ? -1 : 1;
    const x = c.P.x + c.vel.x * tau + s * nx * 150 * tau;
    const y = c.P.y + c.vel.y * tau + (GRAV / 2) * tau * tau + s * ny * 150 * tau;
    if (y > H + 120) continue;
    const rot = c.r0c + (c.vr + s * 2.5) * tau;
    g.save();
    g.translate(x, y);
    g.rotate(rot);
    g.rotate(c.th - c.r0c); // cut-aligned frame, rigid with the half
    g.beginPath();
    g.rect(-120, s > 0 ? 0 : -120, 240, 120);
    g.clip();
    g.rotate(-(c.th - c.r0c));
    drawSprite(g, c.kind, 0, 0, 110, {});
    g.restore();
  }
}

function drawParticle(g, p, tau) {
  const x = p.x + p.vx * tau;
  const y = p.y + p.vy * tau + 0.5 * p.g * tau * tau;
  if (p.shape === 'drop' && y >= 668) return;
  let xx = x;
  if (p.shape === 'strip') xx += Math.sin(tau * 9 + p.ph) * 14;
  const a = 1 - seg(tau, p.life * 0.65, p.life);
  if (a <= 0) return;
  g.save();
  g.globalAlpha = a;
  g.translate(xx, y);
  g.rotate(p.rot + p.w * tau);
  const s = p.sz;
  if (p.shape === 'tri' || p.shape === 'glass') {
    poly(g, [[0, -s], [s * 0.8, s * 0.6], [-s * 0.8, s * 0.6]]);
    g.fillStyle = p.col;
    g.fill();
    g.lineWidth = 1.5;
    g.strokeStyle = p.shape === 'glass' ? 'rgba(255,255,255,0.8)' : 'rgba(28,28,36,0.7)';
    g.stroke();
  } else if (p.shape === 'rect') {
    g.fillStyle = p.col;
    g.fillRect(-s / 2, -s / 3, s, s * 0.66);
  } else if (p.shape === 'drop') {
    g.beginPath();
    g.arc(0, 0, s, 0, TAU);
    g.fillStyle = p.col;
    g.fill();
  } else if (p.shape === 'key') {
    g.fillStyle = '#6e6e7a';
    g.fillRect(-s / 2, -s / 2 + 2, s, s);
    g.fillStyle = p.col;
    g.fillRect(-s / 2, -s / 2, s, s - 2);
    g.fillStyle = 'rgba(0,0,0,0.25)';
    g.fillRect(-s / 4, -s / 4, s / 2, 2);
  } else if (p.shape === 'strip') {
    g.fillStyle = p.col;
    g.fillRect(-3.5, -s / 2, 7, s);
    g.fillStyle = 'rgba(160,30,30,0.5)';
    g.fillRect(-3.5, -s / 2 + 5, 7, 2);
  }
  g.restore();
}

function drawSparkCrt(g, c, tau) {
  if (tau > 0.22) return;
  const seed = Math.floor(tau * 60);
  const a = 1 - seg(tau, 0.1, 0.22);
  g.save();
  g.lineCap = 'round';
  g.lineJoin = 'round';
  for (let b = 0; b < 4; b++) {
    const ang = rnd(c.seed * 5 + b * 2.3 + seed * 0.7) * TAU;
    const len = 60 + rnd(b * 3.1 + seed) * 55;
    const pts = [[c.P.x, c.P.y]];
    for (let i = 1; i <= 5; i++) {
      const d = (len * i) / 5;
      const jit = (rnd(b * 11 + i * 1.7 + seed * 3) - 0.5) * 26;
      pts.push([c.P.x + Math.cos(ang) * d - Math.sin(ang) * jit, c.P.y + Math.sin(ang) * d + Math.cos(ang) * jit]);
    }
    for (let pass = 0; pass < 2; pass++) {
      g.beginPath();
      g.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
      g.lineWidth = pass === 0 ? 6 : 2.5;
      g.strokeStyle = pass === 0 ? `rgba(90,150,255,${(0.7 * a).toFixed(3)})` : `rgba(235,245,255,${a.toFixed(3)})`;
      g.stroke();
    }
  }
  // flash
  const fl = g.createRadialGradient(c.P.x, c.P.y, 0, c.P.x, c.P.y, 100);
  fl.addColorStop(0, `rgba(200,225,255,${(0.7 * (1 - seg(tau, 0, 0.14))).toFixed(3)})`);
  fl.addColorStop(1, 'rgba(200,225,255,0)');
  g.globalCompositeOperation = 'lighter';
  g.fillStyle = fl;
  g.fillRect(c.P.x - 100, c.P.y - 100, 200, 200);
  g.globalCompositeOperation = 'source-over';
  g.restore();
}

function drawSlash(g, c, tau) {
  if (tau > 0.16) return;
  const k = tau / 0.16;
  const len = 330 * (0.6 + 0.4 * easeOutCubic(Math.min(1, k * 3)));
  const wd = 11 * (1 - k);
  const dx = Math.cos(c.th);
  const dy = Math.sin(c.th);
  const nx = -dy;
  const ny = dx;
  const a = 1 - k;
  g.save();
  for (let pass = 0; pass < 2; pass++) {
    const w = pass === 0 ? wd * 1.9 : wd;
    poly(g, [
      [c.P.x - dx * len / 2, c.P.y - dy * len / 2],
      [c.P.x + nx * w, c.P.y + ny * w],
      [c.P.x + dx * len / 2, c.P.y + dy * len / 2],
      [c.P.x - nx * w, c.P.y - ny * w],
    ]);
    g.fillStyle = pass === 0 ? `rgba(80,220,255,${(0.55 * a).toFixed(3)})` : `rgba(255,255,255,${a.toFixed(3)})`;
    g.fill();
  }
  g.restore();
}

function drawPopup(g, c, tau, label) {
  if (tau < 0 || tau > 0.7) return;
  const sc = easeOutBack(seg(tau, 0, 0.15));
  const rise = 70 * easeOutCubic(seg(tau, 0, 0.7));
  const a = 1 - seg(tau, 0.25, 0.7);
  g.save();
  g.globalAlpha = a;
  g.translate(c.P.x, c.P.y - 50 - rise);
  g.scale(sc, sc);
  stext(g, label, 0, 0, 34, '#ffffff');
  g.restore();
}

function drawCutEffects(g, wt, c) {
  const tau = wt - c.tc;
  if (tau < 0 || tau > 2.6) return;
  if (!c.memo) drawHalves(g, wt, c);
  for (let i = 0; i < c.parts.length; i++) {
    if (tau < c.parts[i].life) drawParticle(g, c.parts[i], tau);
  }
  if (c.kind === 'crt') drawSparkCrt(g, c, tau);
  drawSlash(g, c, tau);
  if (!c.memo) drawPopup(g, c, tau, '+1');
}

function drawDust(g, wt) {
  const S = script();
  const tau = wt - S.tm;
  if (tau < 0 || tau > 0.9) return;
  g.save();
  for (let i = 0; i < 9; i++) {
    const k = easeOutCubic(seg(tau, 0, 0.9));
    const dx = (i - 4) * 16 * (0.4 + k);
    const r = 14 + 30 * k * (0.6 + rnd(i * 2.1) * 0.6);
    const rise = (20 + rnd(i * 5.3) * 40) * k;
    g.globalAlpha = 0.55 * (1 - seg(tau, 0.15, 0.9));
    g.fillStyle = i % 2 ? '#c2b498' : '#a89c84';
    g.beginPath();
    g.arc(S.missX + dx, 690 - rise, r, 0, TAU);
    g.fill();
  }
  // dull red flash along the bottom edge
  const fa = 0.5 * (1 - seg(tau, 0, 0.5));
  const gr = g.createLinearGradient(0, H - 110, 0, H);
  gr.addColorStop(0, 'rgba(200,30,30,0)');
  gr.addColorStop(1, `rgba(200,30,30,${fa.toFixed(3)})`);
  g.globalAlpha = 1;
  g.fillStyle = gr;
  g.fillRect(0, H - 110, W, 110);
  g.restore();
  // floating text
  const tt = tau;
  g.save();
  g.globalAlpha = 1 - seg(tt, 0.4, 0.9);
  g.translate(clamp(S.missX, 160, W - 160), H - 140 - 50 * easeOutCubic(seg(tt, 0, 0.9)));
  const sc = easeOutBack(seg(tt, 0, 0.18));
  g.scale(sc, sc);
  stext(g, 'ADVERTÊNCIA!', 0, 0, 30, '#ff3030');
  g.restore();
}

/* ------------------------------------------------------------------ */
/* combo, stamp, speed lines, overlays                                 */
/* ------------------------------------------------------------------ */

function drawComboCounter(g, wt) {
  if (wt < COMBO.t2 || wt > COMBO.t3 + 0.75) return;
  const three = wt >= COMBO.t3;
  const t0 = three ? COMBO.t3 : COMBO.t2;
  const tau = wt - t0;
  const label = three ? 'x3' : 'x2';
  const base = three ? 78 : 54;
  const sc = easeOutBack(seg(tau, 0, 0.18)) * (1 + (three ? 0.06 : 0.03) * Math.sin(wt * 30));
  const jx = three ? Math.sin(wt * 90) * 3 : Math.sin(wt * 90) * 1.2;
  const jy = three ? Math.cos(wt * 83) * 3 : Math.cos(wt * 83) * 1.2;
  const a = three ? 1 - seg(wt, COMBO.t3 + 0.45, COMBO.t3 + 0.75) : 1;
  g.save();
  g.globalAlpha = a;
  g.translate(W / 2 + jx, 168 + jy);
  kit.text(g, 'COMBO', 0, -46, { size: 22, bold: true, color: '#ffffff', align: 'center', baseline: 'middle' });
  g.scale(sc, sc);
  stext(g, label, 0, 0, base, three ? '#ff9a1f' : '#ffe14a');
  g.restore();
}

function ring(g, cx, cy, tau, delay, maxR, col) {
  const k = seg(tau - delay, 0, 0.5);
  if (k <= 0 || k >= 1) return;
  g.save();
  g.globalAlpha = 1 - k;
  g.beginPath();
  g.arc(cx, cy, 30 + maxR * easeOutCubic(k), 0, TAU);
  g.lineWidth = lerp(16, 2, k);
  g.strokeStyle = col;
  g.stroke();
  g.restore();
}

function drawComboBanner(g, wt) {
  const tau = wt - COMBO.banner;
  if (tau < 0 || tau > 1.5) return;
  const cx = W / 2;
  const cy = 330;
  ring(g, cx, cy, tau, 0, 330, '#ffe14a');
  ring(g, cx, cy, tau, 0.08, 260, '#ffffff');
  const sc = lerp(2.6, 1, easeOutBack(seg(tau, 0, 0.24)));
  const a = Math.min(1, tau / 0.06) * (1 - seg(tau, 1.1, 1.5));
  g.save();
  g.globalAlpha = a;
  g.translate(cx, cy);
  g.rotate(-0.035);
  g.scale(sc, sc);
  g.fillStyle = 'rgba(28,28,36,0.82)';
  g.fillRect(-400, -62, 800, 124);
  g.fillStyle = '#ffe14a';
  g.fillRect(-400, -62, 800, 5);
  g.fillRect(-400, 57, 800, 5);
  stext(g, 'COMBO x3!  +3', 0, 2, 74, '#ffe14a');
  g.restore();
}

function drawStamp(g, wt, n, t0) {
  // rubber stamp "ADVERTÊNCIA": slams in, holds, fades
  const tau = wt - t0;
  if (tau < 0) return;
  const fade = 1 - seg(tau, 1.35, 1.8);
  if (fade <= 0) return;
  const slam = easeInCubic(seg(tau, 0, 0.14));
  let s = lerp(2.2, 1, slam);
  if (tau > 0.14) s = 1 + 0.045 * Math.sin(seg(tau, 0.14, 0.34) * Math.PI) * (1 - seg(tau, 0.14, 0.34));
  const a = Math.min(1, tau / 0.06) * fade;
  const ink = '#c8202a';
  const cx = W / 2;
  const cy = H / 2 + 6;
  g.save();
  g.globalAlpha = a;
  g.translate(cx, cy);
  g.rotate(-0.13);
  g.scale(s, s);
  g.lineJoin = 'round';
  rrect(g, -330, -82, 660, 164, 20);
  g.strokeStyle = ink;
  g.lineWidth = 11;
  g.stroke();
  rrect(g, -314, -66, 628, 132, 12);
  g.lineWidth = 4;
  g.stroke();
  g.globalAlpha = a * 0.35;
  kit.text(g, 'ADVERTÊNCIA', 3, -9, { size: 88, bold: true, color: ink, align: 'center', baseline: 'middle' });
  g.globalAlpha = a * 0.95;
  kit.text(g, 'ADVERTÊNCIA', 0, -12, { size: 88, bold: true, color: ink, align: 'center', baseline: 'middle' });
  kit.text(g, `COMUNICADO DA GERÊNCIA · ${n} de 3`, 0, 48, { size: 22, bold: true, color: ink, align: 'center', baseline: 'middle' });
  g.restore();
  // ink splats, pop in at the impact
  if (tau >= 0.14) {
    g.save();
    g.globalAlpha = a * 0.9;
    g.fillStyle = ink;
    for (let i = 0; i < 18; i++) {
      const ang = rnd(i * 4.1 + n) * TAU;
      const dist = 1 + rnd(i * 2.7 + n * 3) * 0.55;
      const x = cx + Math.cos(ang) * 350 * dist;
      const y = cy + Math.sin(ang) * 115 * dist;
      const r = (3 + rnd(i * 9.3) * 10) * easeOutBack(seg(tau - 0.14, 0, 0.12));
      if (r <= 0) continue;
      g.beginPath();
      g.arc(x, y, r, 0, TAU);
      g.fill();
    }
    g.restore();
  }
}

function drawVignette(g, rgb, a) {
  if (a <= 0.004) return;
  const gr = g.createRadialGradient(W / 2, H / 2, H * 0.3, W / 2, H / 2, W * 0.62);
  gr.addColorStop(0, `rgba(${rgb},0)`);
  gr.addColorStop(1, `rgba(${rgb},${a.toFixed(3)})`);
  g.fillStyle = gr;
  g.fillRect(0, 0, W, H);
}

function drawSpeedLines(g, wt) {
  const I = seg(wt, 12.5, 12.9) * (1 - seg(wt, 14.2, 14.6));
  if (I <= 0.01) return;
  const f = Math.floor(wt * 24);
  g.save();
  g.lineCap = 'round';
  for (let i = 0; i < 30; i++) {
    const ang = rnd(i * 3.1 + f * 0.37) * TAU;
    const rr0 = 0.8 + rnd(i * 1.3 + f * 0.11) * 0.12;
    const px = W / 2 + Math.cos(ang) * (W / 2) * rr0;
    const py = H / 2 + Math.sin(ang) * (H / 2) * rr0;
    const len = 90 + rnd(i * 5.9 + f) * 140;
    const dx = Math.cos(ang);
    const dy = Math.sin(ang);
    g.beginPath();
    g.moveTo(px - dx * len * 0.35, py - dy * len * 0.35);
    g.lineTo(px + dx * len * 0.65, py + dy * len * 0.65);
    g.lineWidth = 2 + rnd(i * 2.2 + f) * 3;
    g.strokeStyle = `rgba(255,255,255,${(0.26 * I).toFixed(3)})`;
    g.stroke();
  }
  g.restore();
}

/* ------------------------------------------------------------------ */
/* hand: ghost outline and blade trail                                 */
/* ------------------------------------------------------------------ */

function drawBlade(g, wt) {
  const N = 14;
  const step = 0.22 / (N - 1);
  const P = [];
  for (let k = 0; k < N; k++) {
    const tk = Math.max(0, wt - k * step);
    const p = handAt(tk);
    const v = handVel(tk);
    const sp = Math.hypot(v.x, v.y);
    P.push({ x: p.x, y: p.y, w: 14 * (1 - k / (N - 1)) * clamp((sp - 250) / 700) });
  }
  if (P[0].w < 0.5 && P[2].w < 0.5) return;
  const L = [];
  const R = [];
  for (let k = 0; k < N; k++) {
    const a = P[Math.max(0, k - 1)];
    const b = P[Math.min(N - 1, k + 1)];
    let dx = a.x - b.x;
    let dy = a.y - b.y;
    const d = Math.hypot(dx, dy) || 1;
    dx /= d;
    dy /= d;
    L.push([P[k].x - dy * P[k].w, P[k].y + dx * P[k].w]); // ribbon half width = w
    R.push([P[k].x + dy * P[k].w, P[k].y - dx * P[k].w]);
  }
  const head = P[0];
  const tail = P[N - 1];
  const layer = (scale, col0, col1) => {
    const gr = g.createLinearGradient(head.x, head.y, tail.x + 0.01, tail.y + 0.01);
    gr.addColorStop(0, col0);
    gr.addColorStop(1, col1);
    g.beginPath();
    for (let k = 0; k < N; k++) {
      const x = P[k].x + (L[k][0] - P[k].x) * scale;
      const y = P[k].y + (L[k][1] - P[k].y) * scale;
      if (k === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    for (let k = N - 1; k >= 0; k--) g.lineTo(P[k].x + (R[k][0] - P[k].x) * scale, P[k].y + (R[k][1] - P[k].y) * scale);
    g.closePath();
    g.fillStyle = gr;
    g.fill();
  };
  g.save();
  layer(1.7, 'rgba(60,200,255,0.30)', 'rgba(60,200,255,0)'); // soft glow
  layer(1.0, 'rgba(70,215,255,0.95)', 'rgba(70,215,255,0)'); // cyan edge
  layer(0.5, 'rgba(255,255,255,1)', 'rgba(255,255,255,0)'); // white core
  g.restore();
  // spark at the head while fast
  const v0 = handVel(wt);
  const sp0 = Math.hypot(v0.x, v0.y);
  if (sp0 > 1100) {
    const f = Math.floor(wt * 60);
    g.save();
    g.lineCap = 'round';
    g.translate(head.x, head.y);
    g.fillStyle = 'rgba(120,225,255,0.4)';
    g.beginPath();
    g.arc(0, 0, 18, 0, TAU);
    g.fill();
    g.strokeStyle = '#ffffff';
    g.lineWidth = 2.5;
    g.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU + rnd(f * 1.7) * 0.6;
      const l = 12 + rnd(i * 3.3 + f) * 20;
      g.moveTo(Math.cos(a) * 6, Math.sin(a) * 6);
      g.lineTo(Math.cos(a) * l, Math.sin(a) * l);
    }
    g.stroke();
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.arc(0, 0, 7, 0, TAU);
    g.fill();
    g.restore();
  }
}

function drawHandGhostFaint(g, wt) {
  const p = handAt(wt);
  const v = handVel(wt);
  const sp = Math.hypot(v.x, v.y);
  const k = smooth(clamp(sp / 1200));
  const pts = lerpHand(syntheticHand('relaxed', wt), syntheticHand('palm', wt), k);
  const placed = placeHand(pts, p.x, p.y, 180, { mirror: false, rot: clamp(v.x / 9000, -0.3, 0.3) });
  drawHandGhost(g, placed, { ...GHOST_STATES.neutral, alpha: 0.35, fillAlpha: 0.05, glowStrength: 0.4 });
}

/* ------------------------------------------------------------------ */
/* HUD                                                                 */
/* ------------------------------------------------------------------ */

function drawScore(g, wt) {
  const { score, last } = scoreAt(wt);
  kit.panel(g, 16, 12, 262, 66);
  kit.text(g, 'Pontos', 34, 46, { size: 24, bold: true, baseline: 'middle' });
  const pop = 1 + 0.25 * (1 - easeOutCubic(seg(wt - last, 0, 0.2)));
  g.save();
  g.translate(228, 46);
  g.scale(pop, pop);
  kit.text(g, String(score), 0, 0, { size: 38, bold: true, align: 'center', baseline: 'middle', color: pop > 1.01 ? '#c00000' : '#000000' });
  g.restore();
}

function drawStrikeCard(g, x, y, i, f) {
  const w = 76;
  const h = 92;
  const sx = f <= 0 ? 1 : Math.abs(Math.cos(f * Math.PI));
  const stamped = f >= 0.5;
  g.save();
  g.translate(x + w / 2, y + h / 2);
  g.scale(Math.max(0.03, sx), 1 + 0.07 * Math.sin(f * Math.PI));
  kit.panel(g, -w / 2, -h / 2, w, h);
  g.fillStyle = stamped ? '#c00000' : '#808080';
  g.fillRect(-w / 2 + 4, -h / 2 + 4, w - 8, 26);
  kit.text(g, 'MEMO', 0, -h / 2 + 17, { size: 20, bold: true, color: '#ffffff', align: 'center', baseline: 'middle' });
  if (!stamped) {
    g.fillStyle = '#9a9a9a';
    g.fillRect(-w / 2 + 10, -h / 2 + 42, w - 20, 4);
    g.fillRect(-w / 2 + 10, -h / 2 + 54, w - 30, 4);
    g.fillRect(-w / 2 + 10, -h / 2 + 66, w - 24, 4);
  } else {
    drawSprite(g, 'warning', 0, 18, 46, {});
    g.save();
    g.translate(0, 26);
    g.rotate(-0.25);
    g.globalAlpha = 0.9;
    g.strokeStyle = '#c8202a';
    g.lineWidth = 3;
    g.strokeRect(-26, -12, 52, 24);
    kit.text(g, 'ADV.', 0, 0, { size: 20, bold: true, color: '#c8202a', align: 'center', baseline: 'middle' });
    g.restore();
  }
  g.restore();
}

function drawStrikes(g, wt) {
  const x0 = 954;
  for (let i = 0; i < 3; i++) {
    const f = i < STRIKE_T.length ? seg(wt, STRIKE_T[i], STRIKE_T[i] + 0.32) : 0;
    drawStrikeCard(g, x0 + i * 84, 12, i, f);
  }
}

/* ------------------------------------------------------------------ */
/* caption strip                                                       */
/* ------------------------------------------------------------------ */

const BEATS = [
  [0, 3, '1 · Corte limpo — as metades seguem a direção do golpe, com estilhaços e hit-stop de 35 ms'],
  [3, 7, '2 · Combo — cada peça solta seu destroço; o contador cresce e explode no banner'],
  [7, 10, '3 · Advertência — flash vermelho, carimbo, tremor de tela e o gerente espia'],
  [10, 12.5, '4 · Queda — poeira no chão, segundo carimbo, gerente de braços cruzados e cena mais quente'],
  [12.5, 15, '5 · Ritmo acelerado — mais peças, linhas de velocidade, e volta ao início'],
];

function drawCaption(g, wt) {
  let txt = BEATS[BEATS.length - 1][2];
  for (const b of BEATS) {
    if (wt >= b[0] && wt < b[1]) {
      txt = b[2];
      break;
    }
  }
  g.fillStyle = 'rgba(10,10,16,0.82)';
  g.fillRect(0, H - 36, W, 36);
  kit.text(g, txt, 20, H - 18, { size: 20, color: '#ffffff', baseline: 'middle' });
}

/* ------------------------------------------------------------------ */
/* frame                                                               */
/* ------------------------------------------------------------------ */

function managerAt(wt) {
  const a = seg(wt, STRIKE_T[0] + 0.06, STRIKE_T[0] + 0.66);
  const b = seg(wt, STRIKE_T[1] + 0.05, STRIKE_T[1] + 0.85);
  return a + b;
}

export function frame(g, t) {
  const S = script();
  const T = ((t % LENGTH) + LENGTH) % LENGTH;
  const wt = worldTime(T);
  const hand = handAt(wt);
  const hx = hand.x / W;
  const par = (amp) => -(hx - 0.5) * 2 * amp;
  const sh = shakeAt(wt);

  g.save();
  g.globalAlpha = 1;
  g.fillStyle = '#000000';
  g.fillRect(0, 0, W, H);
  g.save();
  g.translate(sh.x, sh.y);

  // back to front
  drawWall(g, par(2));
  drawWindow(g, par(4), wt);
  drawClock(g, par(4), wt);
  drawDoor(g, par(4), managerAt(wt));
  drawFloor(g);
  drawCubicles(g, par(7));
  drawLightBands(g, wt);
  drawPlant(g, par(11), wt);
  drawCooler(g, par(11), wt);

  // action
  drawItems(g, wt);
  for (const c of S.cuts) drawCutEffects(g, wt, c);

  // foreground desk covers the launch line; stain and dust sit on it
  drawDesk(g, par(16));
  for (const c of S.cuts) if (c.kind === 'mug') drawStain(g, wt, c);
  drawDust(g, wt);

  // mood: warmer, redder scene as strikes pile up
  const warm = 0.11 * seg(wt, 10, 12.5);
  if (warm > 0) {
    g.fillStyle = `rgba(210,60,30,${warm.toFixed(3)})`;
    g.fillRect(-20, -20, W + 40, H + 40);
  }
  drawSpeedLines(g, wt);

  // hand
  drawHandGhostFaint(g, wt);
  drawBlade(g, wt);

  // feedback layers
  const memo = S.cuts.find((c) => c.memo);
  drawVignette(g, '220,0,0', 0.6 * Math.pow(1 - seg(wt - memo.tc, 0, 0.5), 2) * (wt >= memo.tc ? 1 : 0));
  drawComboCounter(g, wt);
  drawComboBanner(g, wt);
  drawStamp(g, wt, 1, STRIKE_T[0] - 0.14);

  // HUD
  drawScore(g, wt);
  drawStrikes(g, wt);
  g.restore();

  // loop fade (world time), then the caption stays on top
  const fadeA = Math.max(1 - seg(wt, 0, 0.3), seg(wt, 14.3, 14.75));
  if (fadeA > 0.001) {
    g.fillStyle = `rgba(0,0,0,${fadeA.toFixed(3)})`;
    g.fillRect(0, 0, W, H);
  }
  drawCaption(g, wt);
  g.restore();
}

/* ------------------------------------------------------------------ */
/* mounts                                                              */
/* ------------------------------------------------------------------ */

export function mountBefore(canvas) {
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext('2d');
  const game = createGame({
    W,
    H,
    rng: mulberry32(20260101),
    sfx: { play() {} },
    art: { draw: drawSprite },
    kit,
    exit() {},
  });
  game.start();
  game.spawn('floppy', 420, 380, 0, 0);
  game.spawn('crt', 700, 300, 0, 0);
  game.spawn('memo', 930, 420, 0, 0);
  const absent = {
    t: 0, present: false, x: 0.5, y: 0.5, vx: 0, vy: 0, speed: 0,
    pinch: false, pinchStart: false, pinchEnd: false, pinchDist: 1,
    pose: 'none', poseHeld: 0, hands: [],
  };
  for (let i = 0; i < 4; i++) game.update(1 / 60, absent);
  game.draw(g);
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

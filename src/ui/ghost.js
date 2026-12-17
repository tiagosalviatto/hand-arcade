// Hand outline ("ghost"): a light outline of the player's hand drawn from the 21 MediaPipe
// landmarks. Ported from the approved prototype proposta/mock/ghost.js. See CONTRACTS.md section 9.
//
// Importable in Node: nothing here touches document / window at import time. The offscreen
// canvas used for compositing is created lazily inside drawHandGhost, only when the platform
// has one; otherwise (Node, fakeG) the outline is drawn directly and nothing ever throws.

import { OUTLINE_SCALE } from '../core/handstate.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

/* ------------------------------------------------------------------ */
/* Tuning                                                              */
/* ------------------------------------------------------------------ */

// Size of the outline: S = H * GHOST_SCALE canvas pixels per landmark unit (a landmark unit is the
// full height of the camera box). 0.85 puts a typical webcam hand at about 260 px on a 720 px
// canvas, the size the approved prototype uses (SIZE = 270).
export const GHOST_SCALE = OUTLINE_SCALE;

// Exponential smoothing time constant of the 21 points, in seconds. Snappy: the outline trails the
// raw landmarks by about this much, enough to hide the 30 fps camera steps and landmark jitter.
export const GHOST_SMOOTH_TAU = 0.05;

// Colour / alpha per tracking state. Ported from GHOST_STATES of the prototype:
// ok = 'recognised' (mint, as the desktop prototype shows a healthy hand), weak = 'weak', lost = 'lost'.
export const GHOST = {
  ok: {
    color: '#7fffd4',
    alpha: 0.9,
    fillAlpha: 0.16,
    lineWidth: 5,
    glow: true,
    glowStrength: 1.4,
    progressColor: '#bfffee',
  },
  weak: {
    color: '#ffbf3f',
    alpha: 0.6,
    fillAlpha: 0.08,
    lineWidth: 4,
    glow: true,
    glowStrength: 0.6,
    progressColor: '#ffe0a0',
  },
  lost: {
    color: '#ff5a5a',
    alpha: 0.6,
    fillAlpha: 0.04,
    lineWidth: 3,
    glow: false,
    glowStrength: 1,
    progressColor: '#ff9a9a',
  },
};

// Layer timings (seconds).
const RECONNECT_MIN = 0.15; // a gap shorter than this is a dropped camera frame, not a reconnection
const AUTO_SHOW = 1.5;   // 'auto' mode: how long the outline stays after a (re)detection
const LOST_FADE = 1.2;   // after the hand is lost: time to fade from fully visible to 0
const FADE_IN = 8;       // visibility units per second when appearing
const FADE_OUT = 2.5;    // visibility units per second when hiding while the hand is fine
const JUMP_SNAP = 0.35;  // fraction of the canvas height: a bigger jump of the palm snaps instead of sliding

// Size (fraction of canvas height) of the unit box used for synthetic hands (mouse fallback).
const SYNTH_BOX = 0.4;

/* ------------------------------------------------------------------ */
/* 1. Synthetic hand (kinematic model, ported from the prototype)      */
/* ------------------------------------------------------------------ */

// Right hand, palm side, fingers up, y grows downward, thumb on the +x side.
const WRIST = [0.5, 0.95];
const THUMB_BASE = [0.6, 0.865]; // landmark 1 (CMC)
const THUMB_LEN = [0.135, 0.1, 0.095];
// index, middle, ring, pinky: MCP position + 3 segment lengths
const FINGER_MODEL = [
  { base: [0.645, 0.578], len: [0.145, 0.094, 0.084] },
  { base: [0.545, 0.552], len: [0.155, 0.1, 0.09] },
  { base: [0.45, 0.566], len: [0.145, 0.094, 0.084] },
  { base: [0.357, 0.618], len: [0.116, 0.074, 0.066] },
];
// Per-joint flexion (rad) at curl = 1: MCP, PIP, DIP. Flexion folds the finger
// toward the viewer, so the projected segment length shrinks with cos(cumulative).
const FLEX = [1.35, 1.6, 0.9];

// fan: base direction of each finger (rad from "up", + toward the thumb side)
// curl: 0 extended .. 1 fully curled
// thumb: absolute direction of the 3 thumb segments (rad from "up", + outward)
const POSE_DEFS = {
  palm: { fan: [0.13, 0.01, -0.11, -0.28], curl: [0, 0, 0, 0], thumb: [0.95, 0.8, 0.68] },
  fist: { fan: [0.04, 0, -0.04, -0.09], curl: [0.96, 0.97, 0.98, 1], thumb: [0.2, -0.85, -1.4] },
  victory: { fan: [0.3, -0.1, -0.04, -0.1], curl: [0, 0, 0.97, 1], thumb: [0.25, -0.75, -1.3] },
  thumb_up: {
    fan: [0.04, 0, -0.04, -0.09],
    curl: [0.96, 0.97, 0.98, 1],
    thumb: [1.15, 1.25, 1.3],
    rot: -1.25,
  },
  // not in the prototype: index finger extended, the rest curled like a fist
  point: { fan: [0.04, 0, -0.04, -0.09], curl: [0, 0.97, 0.98, 1], thumb: [0.2, -0.85, -1.4] },
  pinch: { fan: [0.1, 0, -0.1, -0.22], curl: [0.7, 0.32, 0.4, 0.48], thumb: [0.8, 0.6, 0.4], ik: true },
  relaxed: { fan: [0.08, 0, -0.08, -0.19], curl: [0.42, 0.5, 0.56, 0.62], thumb: [0.7, 0.45, 0.2] },
};

// Contract pose names -> model. 'none' is a relaxed hand; unknown names are relaxed too.
function defFor(pose) {
  if (pose === 'none') return POSE_DEFS.relaxed;
  return Object.prototype.hasOwnProperty.call(POSE_DEFS, pose) ? POSE_DEFS[pose] : POSE_DEFS.relaxed;
}

// FABRIK on a 4-point chain (base fixed, tip pulled to target). P is mutated.
function fabrik(P, lens, target, iters = 14) {
  const base = { x: P[0].x, y: P[0].y };
  const total = lens[0] + lens[1] + lens[2];
  const dx = target.x - base.x;
  const dy = target.y - base.y;
  const d = Math.hypot(dx, dy) || 1e-9;
  if (d >= total) {
    // out of reach: stretch straight toward the target
    let x = base.x;
    let y = base.y;
    for (let i = 0; i < 3; i++) {
      x += (dx / d) * lens[i];
      y += (dy / d) * lens[i];
      P[i + 1] = { x, y };
    }
    return;
  }
  for (let it = 0; it < iters; it++) {
    P[3] = { x: target.x, y: target.y };
    for (let i = 2; i >= 0; i--) {
      const vx = P[i].x - P[i + 1].x;
      const vy = P[i].y - P[i + 1].y;
      const l = Math.hypot(vx, vy) || 1e-9;
      P[i] = { x: P[i + 1].x + (vx / l) * lens[i], y: P[i + 1].y + (vy / l) * lens[i] };
    }
    P[0] = { x: base.x, y: base.y };
    for (let i = 0; i < 3; i++) {
      const vx = P[i + 1].x - P[i].x;
      const vy = P[i + 1].y - P[i].y;
      const l = Math.hypot(vx, vy) || 1e-9;
      P[i + 1] = { x: P[i].x + (vx / l) * lens[i], y: P[i].y + (vy / l) * lens[i] };
    }
  }
  P[3] = { x: target.x, y: target.y };
}

// A synthetic hand in a unit box: 21 x {x, y}, MediaPipe index order. `t` adds a slight breathing.
export function poseHand(pose, t = 0) {
  const def = defFor(pose);
  const tt = Number.isFinite(t) ? t : 0;
  const out = new Array(21);
  out[0] = { x: WRIST[0], y: WRIST[1] };

  // four fingers
  for (let f = 0; f < 4; f++) {
    const M = FINGER_MODEL[f];
    const ph = f * 1.3;
    const fan = def.fan[f] + 0.028 * Math.sin(tt * 0.9 + ph);
    const breath = 0.5 + 0.5 * Math.sin(tt * 1.15 + ph * 0.8 + 0.5);
    const c0 = def.curl[f];
    const curl = clamp(c0 + (c0 < 0.5 ? 1 : -1) * 0.07 * breath, 0, 1);
    const dx = Math.sin(fan);
    const dy = -Math.cos(fan);
    let x = M.base[0];
    let y = M.base[1];
    const i0 = 5 + 4 * f;
    out[i0] = { x, y };
    let cum = 0;
    for (let j = 0; j < 3; j++) {
      cum += FLEX[j] * curl;
      const l = M.len[j] * Math.cos(cum);
      x += dx * l;
      y += dy * l;
      out[i0 + 1 + j] = { x, y };
    }
  }

  // thumb
  let tx = THUMB_BASE[0];
  let ty = THUMB_BASE[1];
  out[1] = { x: tx, y: ty };
  for (let j = 0; j < 3; j++) {
    const a = def.thumb[j] + 0.035 * Math.sin(tt * 0.8 + j * 0.9 + 1);
    tx += Math.sin(a) * THUMB_LEN[j];
    ty -= Math.cos(a) * THUMB_LEN[j];
    out[2 + j] = { x: tx, y: ty };
  }
  if (def.ik) {
    // pinch: glue the thumb tip onto the index tip
    const P = [out[1], out[2], out[3], out[4]];
    fabrik(P, THUMB_LEN, { x: out[8].x, y: out[8].y });
    out[2] = P[1];
    out[3] = P[2];
    out[4] = P[3];
  }

  if (def.rot) {
    // rotate about the hand centre, then re-fit into the unit box
    const cx = 0.5;
    const cy = 0.6;
    const cs = Math.cos(def.rot);
    const sn = Math.sin(def.rot);
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < 21; i++) {
      const px = out[i].x - cx;
      const py = out[i].y - cy;
      const x = cx + px * cs - py * sn;
      const y = cy + px * sn + py * cs;
      out[i] = { x, y };
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    const s = Math.min(1, 0.9 / Math.max(maxX - minX, maxY - minY, 1e-6));
    const mx = (minX + maxX) / 2;
    const my = (minY + maxY) / 2;
    for (let i = 0; i < 21; i++) {
      out[i] = { x: 0.5 + (out[i].x - mx) * s, y: 0.5 + (out[i].y - my) * s };
    }
  }
  return out;
}

// Scale a unit-box hand to `size` px, centre it on (cx, cy), optionally mirror it (x) and rotate it.
export function placeHand(points, cx, cy, size, { mirror = false, rot = 0 } = {}) {
  const cs = Math.cos(rot);
  const sn = Math.sin(rot);
  return points.map((p) => {
    let x = (p.x - 0.5) * size;
    const y = (p.y - 0.5) * size;
    if (mirror) x = -x;
    return { x: cx + x * cs - y * sn, y: cy + x * sn + y * cs };
  });
}

/* ------------------------------------------------------------------ */
/* 2. Renderer                                                         */
/* ------------------------------------------------------------------ */

const FINGERS = {
  thumb: [1, 2, 3, 4],
  index: [5, 6, 7, 8],
  middle: [9, 10, 11, 12],
  ring: [13, 14, 15, 16],
  pinky: [17, 18, 19, 20],
};
const FINGER_NAMES = Object.keys(FINGERS);
const PALM_IDX = [0, 1, 5, 9, 13, 17];
const WIDTH_K = { thumb: 1.12, index: 1, middle: 1, ring: 1, pinky: 0.86 };

const MAX_OFF = 2048; // never allocate an offscreen bigger than this per side

// Shared offscreen canvas. Created on first use, reused every frame. It grows when a bigger
// outline needs it (rounded up to 64 px) and shrinks again when it has been much bigger than any
// recent request, so the allocation follows the hand's bounding box.
let _off = null;
let _octx = null;
let _offFailed = false;
let _needW = 0;
let _needH = 0;
const _Q = Array.from({ length: 21 }, () => ({ x: 0, y: 0 })); // scratch: points in offscreen space

function makeCanvas() {
  if (typeof document !== 'undefined' && document && typeof document.createElement === 'function') {
    return document.createElement('canvas');
  }
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(64, 64);
  return null;
}

function ensureOff(w, h) {
  if (_offFailed) return null;
  if (!_off) {
    let c = null;
    let cx = null;
    try {
      c = makeCanvas();
      cx = c ? c.getContext('2d') : null;
    } catch (e) {
      c = null;
      cx = null;
      _offFailed = true;
    }
    if (!c) return null; // no DOM here (Node): draw directly, look again next time
    if (!cx) {
      _offFailed = true;
      return null;
    }
    _off = c;
    _octx = cx;
  }
  _needW = Math.max(w, _needW * 0.99);
  _needH = Math.max(h, _needH * 0.99);
  const rw = Math.ceil(w / 64) * 64;
  const rh = Math.ceil(h / 64) * 64;
  const tw = _off.width | 0;
  const th = _off.height | 0;
  let nw = Math.max(tw, rw);
  let nh = Math.max(th, rh);
  if (tw > 2 * Math.ceil(_needW / 64) * 64) nw = Math.max(rw, Math.ceil(_needW / 64) * 64);
  if (th > 2 * Math.ceil(_needH / 64) * 64) nh = Math.max(rh, Math.ceil(_needH / 64) * 64);
  if (nw !== tw || nh !== th) {
    _off.width = nw;
    _off.height = nh;
  }
  return _octx;
}

function pathFinger(c, Q, name) {
  const ids = FINGERS[name];
  c.moveTo(Q[ids[0]].x, Q[ids[0]].y);
  for (let i = 1; i < ids.length; i++) c.lineTo(Q[ids[i]].x, Q[ids[i]].y);
}

// The unified silhouette: palm polygon (filled + stroked) and one fat round
// capsule per finger. `grow` is added to every stroke width (negative = thinner).
// Colour comes from the context's current fill/stroke style.
function paintShape(c, Q, T, grow) {
  c.lineJoin = 'round';
  c.lineCap = 'round';
  // The wrist is a single landmark; give it real width (two points either side of it,
  // perpendicular to the wrist->middle-knuckle axis) so the palm does not end in a spike.
  const ax = Q[9].x - Q[0].x;
  const ay = Q[9].y - Q[0].y;
  const al = Math.hypot(ax, ay) || 1;
  let nx = -ay / al;
  let ny = ax / al;
  if ((Q[1].x - Q[0].x) * nx + (Q[1].y - Q[0].y) * ny < 0) { nx = -nx; ny = -ny; } // n points to the thumb side
  const ww = 0.40 * Math.hypot(Q[5].x - Q[17].x, Q[5].y - Q[17].y);
  c.beginPath();
  c.moveTo(Q[0].x + nx * ww, Q[0].y + ny * ww);
  for (let i = 1; i < PALM_IDX.length; i++) c.lineTo(Q[PALM_IDX[i]].x, Q[PALM_IDX[i]].y);
  c.lineTo(Q[0].x - nx * ww, Q[0].y - ny * ww);
  c.closePath();
  c.fill();
  c.lineWidth = Math.max(0.5, T + grow);
  c.stroke();

  c.beginPath();
  pathFinger(c, Q, 'index');
  pathFinger(c, Q, 'middle');
  pathFinger(c, Q, 'ring');
  c.lineWidth = Math.max(0.5, T + grow);
  c.stroke();

  c.beginPath();
  pathFinger(c, Q, 'pinky');
  c.lineWidth = Math.max(0.5, T * WIDTH_K.pinky + grow);
  c.stroke();

  c.beginPath();
  pathFinger(c, Q, 'thumb');
  c.lineWidth = Math.max(0.5, T * WIDTH_K.thumb + grow);
  c.stroke();
}

// Erase the wrist end of the shape with a destination-out gradient.
function fadeWrist(c, Q, w, h) {
  const ax = Q[9].x - Q[0].x;
  const ay = Q[9].y - Q[0].y;
  const L = Math.hypot(ax, ay);
  if (L < 1) return;
  const ux = ax / L;
  const uy = ay / L;
  const gr = c.createLinearGradient(
    Q[0].x - ux * L * 0.05,
    Q[0].y - uy * L * 0.05,
    Q[0].x + ux * L * 0.32,
    Q[0].y + uy * L * 0.32,
  );
  gr.addColorStop(0, 'rgba(0,0,0,1)');
  gr.addColorStop(1, 'rgba(0,0,0,0)');
  c.globalCompositeOperation = 'destination-out';
  c.globalAlpha = 1;
  c.fillStyle = gr;
  c.fillRect(0, 0, w, h);
}

// Fallback when there is no offscreen canvas (Node, fakeG, locked-down contexts): the same
// silhouette drawn straight onto g as thin strokes, no hollowing, no wrist fade.
function drawDirect(g, pts, color, a, lw, glow, glowStrength) {
  g.save();
  try {
    g.lineJoin = 'round';
    g.lineCap = 'round';
    g.strokeStyle = color;
    g.fillStyle = color;
    const passes = glow ? 2 : 1;
    for (let k = 0; k < passes; k++) {
      g.globalAlpha = k === 0 ? a : clamp(a * 0.25 * glowStrength, 0, 1);
      g.lineWidth = k === 0 ? Math.max(1, lw * 0.7) : lw * 3;
      g.beginPath();
      g.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < PALM_IDX.length; i++) g.lineTo(pts[PALM_IDX[i]].x, pts[PALM_IDX[i]].y);
      g.closePath();
      for (const name of FINGER_NAMES) pathFinger(g, pts, name);
      g.stroke();
    }
  } finally {
    g.restore();
  }
}

// opts: { state='ok', alpha=1, glow, color, highlight: string[] of finger names, lineWidth,
//         fillAlpha, glowStrength, wristFade=true, progress=0, progressColor }
// `state` picks a GHOST preset; `alpha` multiplies the preset alpha; any other key overrides the preset.
export function drawHandGhost(g, pts, opts = {}) {
  if (!g || !pts || pts.length < 21) return;
  const o = opts || {};
  const preset = Object.prototype.hasOwnProperty.call(GHOST, o.state) ? GHOST[o.state] : GHOST.ok;
  const color = o.color ?? preset.color;
  const alpha = (preset.alpha) * (o.alpha === undefined ? 1 : o.alpha);
  const fillAlpha = o.fillAlpha ?? preset.fillAlpha;
  const lineWidth = o.lineWidth ?? preset.lineWidth;
  const glow = o.glow ?? preset.glow;
  const glowStrength = o.glowStrength ?? preset.glowStrength ?? 1;
  const wristFade = o.wristFade ?? true;
  const progress = o.progress || 0;
  const progressColor = o.progressColor ?? preset.progressColor;
  const highlight = o.highlight;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < 21; i++) {
    const p = pts[i];
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return;
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  const a = clamp(alpha, 0, 1);
  if (a <= 0.003) return;

  // finger thickness ~ 0.26 x knuckle width (never thinner than a fraction of the
  // palm length, so an edge-on hand does not collapse into hairlines)
  const d57 = Math.hypot(pts[5].x - pts[17].x, pts[5].y - pts[17].y);
  const d09 = Math.hypot(pts[9].x - pts[0].x, pts[9].y - pts[0].y);
  const T = 0.26 * Math.max(d57, 0.55 * d09);
  if (!(T > 0.5)) return;
  const lw = Math.max(0.5, Math.min(lineWidth, 0.4 * T * WIDTH_K.pinky));

  const pad = T * 0.62 + lw * (glow ? 6 : 2) + 6;
  const ox = Math.floor(minX - pad);
  const oy = Math.floor(minY - pad);
  const w = Math.ceil(maxX + pad) - ox;
  const h = Math.ceil(maxY + pad) - oy;
  if (w > MAX_OFF || h > MAX_OFF) return;

  let oc = null;
  try {
    oc = ensureOff(w, h);
  } catch (e) {
    oc = null;
  }
  if (!oc) {
    try {
      drawDirect(g, pts, color, a, lw, glow, glowStrength);
    } catch (e) { /* drawing must never throw */ }
    return;
  }

  const Q = _Q;
  for (let i = 0; i < 21; i++) {
    Q[i].x = pts[i].x - ox;
    Q[i].y = pts[i].y - oy;
  }

  let failed = false;
  g.save();
  try {
    /* glow: a few widening, faint passes, hollowed and added with 'lighter' */
    if (glow) {
      oc.save();
      oc.clearRect(0, 0, w, h);
      oc.fillStyle = color;
      oc.strokeStyle = color;
      oc.globalAlpha = 0.2;
      paintShape(oc, Q, T, lw * 1.2 * 2);
      oc.globalAlpha = 0.12;
      paintShape(oc, Q, T, lw * 2.8 * 2);
      oc.globalAlpha = 0.07;
      paintShape(oc, Q, T, lw * 5 * 2);
      oc.globalAlpha = 1;
      oc.globalCompositeOperation = 'destination-out';
      paintShape(oc, Q, T, -2 * lw);
      if (wristFade) fadeWrist(oc, Q, w, h);
      oc.restore();
      g.globalCompositeOperation = 'lighter';
      g.globalAlpha = clamp(a * glowStrength, 0, 1);
      g.drawImage(_off, 0, 0, w, h, ox, oy, w, h);
      g.globalCompositeOperation = 'source-over';
    }

    /* faint inner fill */
    if (fillAlpha > 0) {
      oc.save();
      oc.clearRect(0, 0, w, h);
      oc.fillStyle = color;
      oc.strokeStyle = color;
      oc.globalAlpha = 1;
      paintShape(oc, Q, T, -2 * lw);
      if (wristFade) fadeWrist(oc, Q, w, h);
      oc.restore();
      g.globalAlpha = clamp(a * fillAlpha, 0, 1);
      g.drawImage(_off, 0, 0, w, h, ox, oy, w, h);
    }

    /* hollow ring: fat opaque shape minus a slightly thinner copy */
    oc.save();
    oc.clearRect(0, 0, w, h);
    oc.fillStyle = color;
    oc.strokeStyle = color;
    oc.globalAlpha = 1;
    paintShape(oc, Q, T, 0);
    oc.globalCompositeOperation = 'destination-out';
    paintShape(oc, Q, T, -2 * lw);
    if (wristFade) fadeWrist(oc, Q, w, h);
    oc.restore();
    g.globalAlpha = a;
    g.drawImage(_off, 0, 0, w, h, ox, oy, w, h);

    /* highlighted fingers: thicker, fully opaque ring in progressColor,
       clipped to the real silhouette ring so no cap appears inside the palm */
    const hl = Array.isArray(highlight) ? highlight.filter((n) => FINGERS[n]) : [];
    if (hl.length) {
      const lwH = Math.min(lw * 1.4, 0.45 * T * WIDTH_K.pinky);
      oc.save();
      oc.clearRect(0, 0, w, h);
      oc.fillStyle = progressColor;
      oc.strokeStyle = progressColor;
      oc.globalAlpha = 1;
      paintShape(oc, Q, T, 0);
      oc.globalCompositeOperation = 'destination-out';
      paintShape(oc, Q, T, -2 * lwH);
      oc.globalCompositeOperation = 'destination-in';
      oc.lineJoin = 'round';
      oc.lineCap = 'round';
      // destination-in intersects with every stroke, so all fingers go in ONE stroke
      oc.beginPath();
      let kMax = 0;
      for (const name of hl) {
        pathFinger(oc, Q, name);
        kMax = Math.max(kMax, WIDTH_K[name]);
      }
      oc.lineWidth = T * kMax + 2;
      oc.stroke();
      oc.restore();
      g.globalAlpha = 1;
      g.drawImage(_off, 0, 0, w, h, ox, oy, w, h);
      g.globalCompositeOperation = 'lighter';
      g.globalAlpha = 0.35;
      g.drawImage(_off, 0, 0, w, h, ox, oy, w, h);
      g.globalCompositeOperation = 'source-over';
    }

    /* "hold this pose" progress arc, 12 o'clock clockwise */
    if (progress > 0) {
      const cx = (minX + maxX) / 2;
      const cy = (minY + maxY) / 2;
      let R = 0;
      for (let i = 0; i < 21; i++) R = Math.max(R, Math.hypot(pts[i].x - cx, pts[i].y - cy));
      R += T * 0.75 + lw * 2 + 8;
      const a0 = -Math.PI / 2;
      const a1 = a0 + Math.PI * 2 * clamp(progress, 0, 1);
      const aa = Math.max(a, 0.8);
      g.lineCap = 'round';
      g.strokeStyle = progressColor;
      g.globalAlpha = 0.22 * aa;
      g.lineWidth = Math.max(2, lw * 0.8);
      g.beginPath();
      g.arc(cx, cy, R, 0, Math.PI * 2);
      g.stroke();
      if (progress < 1) {
        g.globalCompositeOperation = 'lighter';
        g.globalAlpha = 0.18 * aa;
        g.lineWidth = Math.max(8, lw * 3.4);
        g.beginPath();
        g.arc(cx, cy, R, a0, a1);
        g.stroke();
        g.globalCompositeOperation = 'source-over';
      }
      g.globalAlpha = aa;
      g.lineWidth = Math.max(3, lw * 1.3);
      g.beginPath();
      g.arc(cx, cy, R, a0, a1);
      g.stroke();
    }
  } catch (e) {
    // A context that rejects offscreen compositing: stop using it and fall back to direct drawing.
    _offFailed = true;
    failed = true;
  } finally {
    g.restore();
  }
  if (failed) {
    try {
      drawDirect(g, pts, color, a, lw, glow, glowStrength);
    } catch (e) { /* drawing must never throw */ }
  }
}

/* ------------------------------------------------------------------ */
/* 3. Layer: placement, smoothing, show / hide                         */
/* ------------------------------------------------------------------ */

const PALM_POINTS = [0, 5, 9, 13, 17];

function alloc21() {
  const a = new Array(21);
  for (let i = 0; i < 21; i++) a[i] = { x: 0, y: 0 };
  return a;
}

function validLandmarks(lm) {
  if (!lm || lm.length < 21) return false;
  for (let i = 0; i < 21; i++) {
    const p = lm[i];
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return false;
  }
  return true;
}

export function createGhostLayer({ W = 1280, H = 720 } = {}) {
  const S = H * GHOST_SCALE;
  const pts = alloc21();   // smoothed points (px)
  const tgt = alloc21();   // where the points want to be this frame
  const drawOpts = { state: 'ok', alpha: 1 };

  let mode = 'auto';
  let have = false;        // pts holds a hand
  let lastPresent = false;
  let lastObserved = false;
  let override = false;
  let gapT = 0;            // seconds since the hand was last observed
  let vis = 0;
  let showT = 0;           // explicit show(): seconds left
  let autoT = 0;           // automatic show after a (re)detection: seconds left
  let clock = 0;
  let stateHint = 'ok';    // tracking state the shell last drew with; weak keeps the outline visible

  // Fill `tgt` from the hand. Returns false when the hand has no usable position.
  function place(hand) {
    if (!Number.isFinite(hand.x) || !Number.isFinite(hand.y)) return false;
    const hx = hand.x * W;
    const hy = hand.y * H;
    const lm = hand.landmarks;
    if (validLandmarks(lm)) {
      let cx = 0;
      let cy = 0;
      for (let k = 0; k < PALM_POINTS.length; k++) {
        cx += lm[PALM_POINTS[k]].x;
        cy += lm[PALM_POINTS[k]].y;
      }
      cx /= PALM_POINTS.length;
      cy /= PALM_POINTS.length;
      const asp = Number.isFinite(hand.aspect) && hand.aspect > 0 ? hand.aspect : 4 / 3;
      for (let i = 0; i < 21; i++) {
        tgt[i].x = hx + (lm[i].x - cx) * asp * S;
        tgt[i].y = hy + (lm[i].y - cy) * S;
      }
      return true;
    }
    // No landmarks (mouse): a synthetic hand, palm centre anchored on the pointer.
    const src = poseHand(hand.pinch ? 'pinch' : hand.pose, clock);
    let cx = 0;
    let cy = 0;
    for (let k = 0; k < PALM_POINTS.length; k++) {
      cx += src[PALM_POINTS[k]].x;
      cy += src[PALM_POINTS[k]].y;
    }
    cx /= PALM_POINTS.length;
    cy /= PALM_POINTS.length;
    const box = H * SYNTH_BOX;
    for (let i = 0; i < 21; i++) {
      tgt[i].x = hx + (src[i].x - cx) * box;
      tgt[i].y = hy + (src[i].y - cy) * box;
    }
    return true;
  }

  function palmOf(a, out) {
    let cx = 0;
    let cy = 0;
    for (let k = 0; k < PALM_POINTS.length; k++) {
      cx += a[PALM_POINTS[k]].x;
      cy += a[PALM_POINTS[k]].y;
    }
    out.x = cx / PALM_POINTS.length;
    out.y = cy / PALM_POINTS.length;
  }
  const pa = { x: 0, y: 0 };
  const pb = { x: 0, y: 0 };

  return {
    update(dt, hand) {
      const d = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.25) : 0;
      clock += d;
      if (showT > 0) showT = Math.max(0, showT - d);
      if (autoT > 0) autoT = Math.max(0, autoT - d);

      const present = !!(hand && hand.present);
      const observed = present && !hand.held;

      if (present && place(hand)) {
        let snap = !have || !lastPresent;
        if (!snap) {
          palmOf(pts, pa);
          palmOf(tgt, pb);
          snap = Math.hypot(pa.x - pb.x, pa.y - pb.y) > JUMP_SNAP * H;
        }
        if (snap) {
          for (let i = 0; i < 21; i++) { pts[i].x = tgt[i].x; pts[i].y = tgt[i].y; }
        } else if (d > 0) {
          const k = 1 - Math.exp(-d / GHOST_SMOOTH_TAU);
          for (let i = 0; i < 21; i++) {
            pts[i].x += (tgt[i].x - pts[i].x) * k;
            pts[i].y += (tgt[i].y - pts[i].y) * k;
          }
        }
        have = true;
      }

      // first detection or reconnection; a single dropped camera frame must not count as one
      if (observed && !lastObserved && (!lastPresent || gapT >= RECONNECT_MIN)) autoT = AUTO_SHOW;
      gapT = observed ? 0 : gapT + d;
      if (!present) autoT = 0;

      if (mode === 'off' && !override) {
        vis = 0;
      } else if (mode === 'always' || override) {
        vis = Math.min(1, vis + FADE_IN * d);
      } else if (present) {
        const force = showT > 0 || autoT > 0 || (hand.held && gapT >= RECONNECT_MIN) || stateHint !== 'ok';
        vis = force ? Math.min(1, vis + FADE_IN * d) : Math.max(0, vis - FADE_OUT * d);
      } else if (showT > 0) {
        vis = Math.min(1, vis + FADE_IN * d);
      } else {
        vis = Math.max(0, vis - d / LOST_FADE); // lost: fade the frozen outline away
      }

      lastPresent = present;
      lastObserved = observed;
    },

    show(seconds = 1.5) {
      if (Number.isFinite(seconds) && seconds > 0) showT = Math.max(showT, seconds);
    },

    // The shell forces the outline on (pause overlay) even when a game turned the layer off.
    setOverride(on) { override = !!on; },

    setMode(m) {
      if (m === 'auto' || m === 'always' || m === 'off') mode = m;
    },

    draw(g, hand, { state = 'ok', alpha = 1 } = {}) {
      stateHint = state === 'weak' || state === 'lost' ? state : 'ok';
      if (!g || (mode === 'off' && !override) || !have || vis <= 0.003) return;
      const present = !!(hand && hand.present);
      // A hand that is gone always wears the lost style, whatever the caller says.
      drawOpts.state = present ? state : 'lost';
      drawOpts.alpha = alpha * vis;
      drawHandGhost(g, pts, drawOpts);
    },

    points() {
      return have ? pts : null;
    },

    visible() {
      return vis;
    },
  };
}

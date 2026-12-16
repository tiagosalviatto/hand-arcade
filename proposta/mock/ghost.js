// proposta/mock/ghost.js
// "Hand ghost": a light outline of the player's hand drawn from the 21
// MediaPipe landmarks. Prototype module for the design proposal page.
//
// Nothing here touches document / window / navigator at import time.

const FONT = '"MS Sans Serif","Microsoft Sans Serif",Tahoma,Arial,sans-serif';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (k) => k * k * (3 - 2 * k);

/* ------------------------------------------------------------------ */
/* 1. Synthetic hand (kinematic model)                                 */
/* ------------------------------------------------------------------ */

export const POSES = ['palm', 'fist', 'victory', 'thumb_up', 'pinch', 'relaxed'];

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
  pinch: { fan: [0.1, 0, -0.1, -0.22], curl: [0.7, 0.32, 0.4, 0.48], thumb: [0.8, 0.6, 0.4], ik: true },
  relaxed: { fan: [0.08, 0, -0.08, -0.19], curl: [0.42, 0.5, 0.56, 0.62], thumb: [0.7, 0.45, 0.2] },
};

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

export function syntheticHand(pose, t = 0) {
  const def = POSE_DEFS[pose] || POSE_DEFS.palm;
  const out = new Array(21);
  out[0] = { x: WRIST[0], y: WRIST[1] };

  // four fingers
  for (let f = 0; f < 4; f++) {
    const M = FINGER_MODEL[f];
    const ph = f * 1.3;
    const fan = def.fan[f] + 0.028 * Math.sin(t * 0.9 + ph);
    const breath = 0.5 + 0.5 * Math.sin(t * 1.15 + ph * 0.8 + 0.5);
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
    const a = def.thumb[j] + 0.035 * Math.sin(t * 0.8 + j * 0.9 + 1);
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

export function lerpHand(a, b, k) {
  const out = new Array(a.length);
  for (let i = 0; i < a.length; i++) {
    out[i] = { x: a[i].x + (b[i].x - a[i].x) * k, y: a[i].y + (b[i].y - a[i].y) * k };
  }
  return out;
}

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
/* 2. Ghost renderer                                                   */
/* ------------------------------------------------------------------ */

const FINGERS = {
  thumb: [1, 2, 3, 4],
  index: [5, 6, 7, 8],
  middle: [9, 10, 11, 12],
  ring: [13, 14, 15, 16],
  pinky: [17, 18, 19, 20],
};
const PALM_IDX = [0, 1, 5, 9, 13, 17];
const WIDTH_K = { thumb: 1.12, index: 1, middle: 1, ring: 1, pinky: 0.86 };

let _off = null;
let _octx = null;

// Module-level reusable offscreen; only ever grows, so no per-frame reallocation.
function ensureOff(w, h) {
  if (typeof document === 'undefined') return null;
  if (!_off) {
    _off = document.createElement('canvas');
    _octx = _off.getContext('2d');
  }
  if (!_octx) return null;
  const nw = Math.max(_off.width | 0, Math.ceil(w / 64) * 64);
  const nh = Math.max(_off.height | 0, Math.ceil(h / 64) * 64);
  if (nw !== _off.width || nh !== _off.height) {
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

export function drawHandGhost(g, pts, opts = {}) {
  if (!g || !pts || pts.length < 21) return;
  const {
    color = '#ffffff',
    alpha = 0.9,
    fillAlpha = 0.12,
    lineWidth = 4,
    glow = true,
    highlight = [],
    progress = 0,
    progressColor = '#7fffd4',
    wristFade = true,
    glowStrength = 1, // extra (not in the brief): multiplies the glow alpha
  } = opts;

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
  if (w > 4096 || h > 4096) return;

  const Q = new Array(21);
  for (let i = 0; i < 21; i++) Q[i] = { x: pts[i].x - ox, y: pts[i].y - oy };

  const oc = ensureOff(w, h);
  if (!oc) return;

  g.save();
  try {
    /* glow: a few widening, faint passes, hollowed and added with 'lighter' */
    if (glow) {
      oc.save();
      oc.clearRect(0, 0, w, h);
      oc.fillStyle = color;
      oc.strokeStyle = color;
      const grow = [lw * 1.2, lw * 2.8, lw * 5];
      const al = [0.2, 0.12, 0.07];
      for (let k = 0; k < 3; k++) {
        oc.globalAlpha = al[k];
        paintShape(oc, Q, T, grow[k] * 2);
      }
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
  } finally {
    g.restore();
  }
}

export const GHOST_STATES = {
  neutral: {
    color: '#ffffff',
    alpha: 0.55,
    fillAlpha: 0.08,
    lineWidth: 4,
    glow: true,
    glowStrength: 0.6,
  },
  reading: {
    color: '#ffffff',
    alpha: 0.95,
    fillAlpha: 0.14,
    lineWidth: 5,
    glow: true,
    glowStrength: 1,
    progressColor: '#7fffd4',
  },
  recognised: {
    color: '#7fffd4',
    alpha: 1,
    fillAlpha: 0.22,
    lineWidth: 5,
    glow: true,
    glowStrength: 2,
    progressColor: '#bfffee',
  },
  weak: {
    color: '#ffbf3f',
    alpha: 0.6,
    fillAlpha: 0.08,
    lineWidth: 4,
    glow: true,
    glowStrength: 0.6,
  },
  lost: {
    color: '#ff5a5a',
    alpha: 0.3,
    fillAlpha: 0.04,
    lineWidth: 3,
    glow: false,
  },
};

/* ------------------------------------------------------------------ */
/* 3. Demo helpers                                                     */
/* ------------------------------------------------------------------ */

function drawBackground(g, W, H) {
  g.globalAlpha = 1;
  g.fillStyle = '#00474f';
  g.fillRect(0, 0, W, H);
  g.strokeStyle = 'rgba(255,255,255,0.05)';
  g.lineWidth = 1;
  g.beginPath();
  for (let x = 0; x <= W; x += 40) {
    g.moveTo(x + 0.5, 0);
    g.lineTo(x + 0.5, H);
  }
  for (let y = 0; y <= H; y += 40) {
    g.moveTo(0, y + 0.5);
    g.lineTo(W, y + 0.5);
  }
  g.stroke();
}

function rrect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

function text(g, str, x, y, size, color, { bold = false, align = 'center', alpha = 1, outline = false } = {}) {
  g.save();
  g.font = `${bold ? 'bold ' : ''}${size}px ${FONT}`;
  g.textAlign = align;
  g.textBaseline = 'middle';
  g.globalAlpha = alpha;
  if (outline) {
    g.lineJoin = 'round';
    g.lineWidth = 4;
    g.strokeStyle = 'rgba(0,0,0,0.55)';
    g.strokeText(str, x, y);
  }
  g.fillStyle = color;
  g.fillText(str, x, y);
  g.restore();
}

const HIGHLIGHT_BY_POSE = {
  palm: ['thumb', 'index', 'middle', 'ring', 'pinky'],
  fist: [],
  victory: ['index', 'middle'],
  thumb_up: ['thumb'],
  pinch: ['thumb', 'index'],
  relaxed: [],
};

const HOLD = 2.4;
const MORPH = 0.6;

function cycleHand(time) {
  const idx = Math.floor(time / HOLD);
  const local = time - idx * HOLD;
  const a = POSES[idx % POSES.length];
  const b = POSES[(idx + 1) % POSES.length];
  const k = smooth(clamp((local - (HOLD - MORPH)) / MORPH, 0, 1));
  const ha = syntheticHand(a, time);
  const pts = k > 0 ? lerpHand(ha, syntheticHand(b, time), k) : ha;
  return { pts, pose: k < 0.5 ? a : b, idx, local, k };
}

/* ------------------------------------------------------------------ */
/* 4. mountGhostStates: self-running preset gallery                    */
/* ------------------------------------------------------------------ */

export function mountGhostStates(canvas) {
  const W = 1280;
  const H = 720;
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext('2d');
  let raf = 0;
  let stopped = false;
  const t0 = performance.now();

  const tiles = [
    { key: 'neutral', label: 'Neutro', cap: 'Mão visível, sem ação' },
    { key: 'reading', label: 'Lendo a pose', cap: 'Segure a pose para confirmar' },
    { key: 'recognised', label: 'Pose reconhecida', cap: 'Confirmada, com pulso' },
    { key: 'weak', label: 'Rastreio fraco', cap: 'Confiança baixa na câmera' },
    { key: 'lost', label: 'Mão perdida', cap: 'Contorno congelado' },
  ];
  const TW = 224;
  const TH = 430;
  const TY = 120;
  const GAP = 20;
  const X0 = (W - (TW * 5 + GAP * 4)) / 2;
  const SIZE = 270;

  const frame = () => {
    if (stopped) return;
    raf = requestAnimationFrame(frame);
    const time = (performance.now() - t0) / 1000;
    drawBackground(g, W, H);
    text(g, 'Contorno da mão — estados', W / 2, 62, 34, '#ffffff', { bold: true });

    for (let i = 0; i < tiles.length; i++) {
      const tl = tiles[i];
      const tx = X0 + i * (TW + GAP);
      const cx = tx + TW / 2;
      const cy = TY + TH * 0.45;

      g.save();
      rrect(g, tx, TY, TW, TH, 10);
      g.fillStyle = 'rgba(0,0,0,0.26)';
      g.fill();
      g.strokeStyle = 'rgba(255,255,255,0.16)';
      g.lineWidth = 2;
      g.stroke();
      g.restore();

      const ct = time + i * 0.8; // stagger so tiles show different poses
      const h = cycleHand(ct);
      let opts = { ...GHOST_STATES[tl.key] };
      let pts = placeHand(h.pts, cx, cy, SIZE);

      if (tl.key === 'reading') {
        opts.progress = clamp(h.local / (HOLD - 0.25), 0, 1);
        opts.highlight = HIGHLIGHT_BY_POSE[h.pose];
      } else if (tl.key === 'recognised') {
        const pulse = Math.exp(-h.local * 5);
        pts = placeHand(h.pts, cx, cy, SIZE * (1 + 0.07 * pulse));
        opts.glowStrength = 2 + 2 * pulse;
        if (h.local < 0.7) {
          const p = h.local / 0.7;
          g.save();
          g.strokeStyle = '#7fffd4';
          g.globalAlpha = (1 - p) * 0.8;
          g.lineWidth = 3;
          g.beginPath();
          g.arc(cx, cy, 80 + p * 36, 0, Math.PI * 2);
          g.stroke();
          g.restore();
        }
      } else if (tl.key === 'weak') {
        pts = pts.map((p, k) => ({
          x: p.x + Math.sin(ct * 23 + k * 7.1) * 1.8,
          y: p.y + Math.sin(ct * 19 + k * 3.7 + 1) * 1.8,
        }));
        opts.alpha = GHOST_STATES.weak.alpha * (0.7 + 0.3 * Math.sin(ct * 17) * Math.sin(ct * 5.3));
      } else if (tl.key === 'lost') {
        const CYC = 3.4;
        const ci = Math.floor(time / CYC);
        const lt = time - ci * CYC;
        const frozen = syntheticHand(POSES[ci % POSES.length], 0);
        pts = placeHand(frozen, cx, cy, SIZE);
        const fade = clamp(lt / 2.4, 0, 1);
        opts.alpha = 0.85 * (1 - fade) + 0.12;
        text(g, 'Mostre a mão para a câmera', cx, TY + TH - 42, 15, '#ff9a9a', {
          bold: true,
          alpha: 0.55 + 0.45 * Math.sin(time * 3) * Math.sin(time * 3),
        });
      }
      drawHandGhost(g, pts, opts);

      text(g, tl.label, cx, TY + TH + 36, 22, '#ffffff', { bold: true });
      text(g, tl.cap, cx, TY + TH + 62, 13, '#ffffff', { alpha: 0.65 });
    }
  };
  raf = requestAnimationFrame(frame);

  return function stop() {
    stopped = true;
    cancelAnimationFrame(raf);
  };
}

/* ------------------------------------------------------------------ */
/* 5. mountGhostLive: real webcam                                      */
/* ------------------------------------------------------------------ */

const MP_BUNDLE = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.35/vision_bundle.mjs';
const MP_WASM = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.35/wasm';
const MP_MODEL =
  'https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task';

const POSE_NAMES_PT = {
  Closed_Fist: 'Punho',
  Open_Palm: 'Mão aberta',
  Victory: 'V',
  Thumb_Up: 'Joinha',
};

export async function mountGhostLive(canvas, statusEl) {
  const W = 1280;
  const H = 720;
  let stopped = false;
  let raf = 0;
  let stream = null;
  let recognizer = null;
  let video = null;
  const tracks = [];

  const setStatus = (s) => {
    try {
      if (statusEl) statusEl.textContent = s;
    } catch (e) {
      /* ignore */
    }
  };
  const release = () => {
    try {
      if (stream) stream.getTracks().forEach((tr) => tr.stop());
    } catch (e) {
      /* ignore */
    }
    stream = null;
    try {
      if (video) {
        video.pause();
        video.srcObject = null;
      }
    } catch (e) {
      /* ignore */
    }
    try {
      if (recognizer) recognizer.close();
    } catch (e) {
      /* ignore */
    }
    recognizer = null;
  };
  const stop = () => {
    stopped = true;
    try {
      cancelAnimationFrame(raf);
    } catch (e) {
      /* ignore */
    }
    release();
  };

  let g = null;
  let phase = 'model'; // for the error message
  try {
    canvas.width = W;
    canvas.height = H;
    g = canvas.getContext('2d');
    setStatus('Carregando…');

    let lastVT = -1;
    let lastTs = 0;
    const toCanvas = (lm) => {
      const vw = (video && video.videoWidth) || 640;
      const vh = (video && video.videoHeight) || 480;
      const s = Math.max(W / vw, H / vh);
      const offX = (W - vw * s) / 2;
      const offY = (H - vh * s) / 2;
      return { x: offX + (1 - lm.x) * vw * s, y: offY + lm.y * vh * s };
    };

    const update = (res, now) => {
      const dets = [];
      const L = res && res.landmarks ? res.landmarks : [];
      for (let i = 0; i < L.length; i++) {
        if (!L[i] || L[i].length < 21) continue;
        const pts = L[i].map(toCanvas);
        let cx = 0;
        let cy = 0;
        for (const p of pts) {
          cx += p.x;
          cy += p.y;
        }
        const cat = (res.gestures && res.gestures[i] && res.gestures[i][0] && res.gestures[i][0].categoryName) || '';
        dets.push({ pts, cx: cx / pts.length, cy: cy / pts.length, cat });
      }
      const matched = new Set();
      for (const d of dets) {
        let best = null;
        let bd = 350;
        for (const tr of tracks) {
          if (matched.has(tr)) continue;
          const dd = Math.hypot(tr.cx - d.cx, tr.cy - d.cy);
          if (dd < bd) {
            bd = dd;
            best = tr;
          }
        }
        if (best) {
          matched.add(best);
          best.lostAt = null;
          for (let k = 0; k < 21; k++) {
            best.pts[k].x += (d.pts[k].x - best.pts[k].x) * 0.5;
            best.pts[k].y += (d.pts[k].y - best.pts[k].y) * 0.5;
          }
          best.cx = d.cx;
          best.cy = d.cy;
          if (d.cat !== best.gesture) {
            best.gesture = d.cat;
            if (POSE_NAMES_PT[d.cat]) best.recogUntil = now + 400;
          }
        } else {
          const tr = {
            pts: d.pts.map((p) => ({ x: p.x, y: p.y })),
            cx: d.cx,
            cy: d.cy,
            gesture: d.cat,
            recogUntil: POSE_NAMES_PT[d.cat] ? now + 400 : 0,
            lostAt: null,
          };
          matched.add(tr);
          tracks.push(tr);
        }
      }
      for (const tr of tracks) if (!matched.has(tr) && tr.lostAt === null) tr.lostAt = now;
      for (let i = tracks.length - 1; i >= 0; i--) {
        if (tracks[i].lostAt !== null && now - tracks[i].lostAt > 600) tracks.splice(i, 1);
      }
    };

    const render = (now) => {
      drawBackground(g, W, H);
      if (!tracks.length) {
        text(g, 'Mostre a mão para a câmera', W / 2, H / 2, 26, '#ffffff', { alpha: 0.35 });
      }
      for (const tr of tracks) {
        let opts;
        let fade = 1;
        if (tr.lostAt !== null) {
          fade = clamp(1 - (now - tr.lostAt) / 600, 0, 1);
          opts = { ...GHOST_STATES.lost, alpha: GHOST_STATES.lost.alpha * fade };
        } else if (now < tr.recogUntil) {
          opts = GHOST_STATES.recognised;
        } else {
          opts = GHOST_STATES.neutral;
        }
        drawHandGhost(g, tr.pts, opts);
        const name = POSE_NAMES_PT[tr.gesture];
        if (name && tr.lostAt === null) {
          let minY = Infinity;
          for (const p of tr.pts) if (p.y < minY) minY = p.y;
          const recog = now < tr.recogUntil;
          text(g, name, tr.cx, clamp(minY - 30, 28, H - 12), 26, recog ? '#7fffd4' : '#ffffff', {
            bold: true,
            alpha: recog ? 1 : 0.8,
            outline: true,
          });
        }
      }
    };

    // draw the empty room while the model and camera load
    const frame = () => {
      if (stopped) return;
      raf = requestAnimationFrame(frame);
      let now = performance.now();
      if (recognizer && video && video.readyState >= 2 && video.currentTime !== lastVT) {
        lastVT = video.currentTime;
        if (now <= lastTs) now = lastTs + 1;
        lastTs = now;
        let res = null;
        try {
          res = recognizer.recognizeForVideo(video, now);
        } catch (e) {
          res = null;
        }
        update(res, now);
      }
      render(now);
    };
    raf = requestAnimationFrame(frame);

    const vision = await import(MP_BUNDLE);
    if (stopped) return stop;
    const fileset = await vision.FilesetResolver.forVisionTasks(MP_WASM);
    if (stopped) return stop;
    const make = (delegate) =>
      vision.GestureRecognizer.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: MP_MODEL, delegate },
        runningMode: 'VIDEO',
        numHands: 2,
      });
    let rec;
    try {
      rec = await make('GPU');
    } catch (e) {
      rec = await make('CPU');
    }
    if (stopped) {
      try {
        rec.close();
      } catch (e) {
        /* ignore */
      }
      return stop;
    }
    recognizer = rec;

    phase = 'camera';
    const st = await navigator.mediaDevices.getUserMedia({
      video: { width: 640, height: 480, facingMode: 'user' },
    });
    if (stopped) {
      st.getTracks().forEach((tr) => tr.stop());
      return stop;
    }
    stream = st;
    video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.srcObject = stream;
    await video.play();
    if (stopped) return stop;
    setStatus('Pronto — mostre a mão');
  } catch (e) {
    const msg = e && e.message ? e.message : String(e);
    setStatus(
      phase === 'camera'
        ? 'Não foi possível usar a câmera: ' + msg
        : 'Não foi possível carregar o rastreamento: ' + msg,
    );
    stop();
  }
  return stop;
}

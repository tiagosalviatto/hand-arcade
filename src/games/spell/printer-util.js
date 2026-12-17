// Small drawing and math helpers for the printer rig. Pure: no DOM, no clock, no randomness of its own.

export const FONT = '"MS Sans Serif","Microsoft Sans Serif",Tahoma,Arial,sans-serif';

// Palette (same family as src/art/sprites.js).
export const OUT = '#1c1c24';
export const BEIGE = '#d9d2b6';
export const BEIGE_HI = '#efe9d3';
export const BEIGE_LO = '#a59e84';
export const GREY_LO = '#6e6e7a';
export const SCREEN = '#2fb5b0';
export const WHITE = '#fafafa';

export const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
export const seg = (t, a, b) => clamp01((t - a) / (b - a));
export const lerp = (a, b, k) => a + (b - a) * k;
export const fract = (x) => x - Math.floor(x);
// Stateless hash noise in 0..1. Deterministic for any input, so effects can be pure functions of time.
export const hash = (n) => fract(Math.sin(n * 127.1 + 311.7) * 43758.5453);

export function easeOutCubic(x) { return 1 - Math.pow(1 - clamp01(x), 3); }
export function easeOutQuad(x) { const k = clamp01(x); return 1 - (1 - k) * (1 - k); }
export function easeOutBack(x) {
  const k = clamp01(x);
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(k - 1, 3) + c1 * Math.pow(k - 1, 2);
}
export function easeInOut(x) { const k = clamp01(x); return k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2; }

// Small deterministic generator (mulberry32) for cosmetic randomness. It never touches ctx.rng,
// which the tests script to choose the printer's attacks.
export function createCosmeticRng(seed = 0x51ed270b) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function withAlpha(c, a) {
  const al = Math.max(0, Math.min(1, a));
  if (typeof c === 'string' && c[0] === '#') {
    let h = c.slice(1);
    if (h.length === 3) h = h.split('').map((ch) => ch + ch).join('');
    const n = parseInt(h, 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${al})`;
  }
  const m = /^rgba?\(([^)]+)\)/.exec(c || '');
  if (m) {
    const p = m[1].split(',').map((s) => s.trim());
    return `rgba(${p[0]},${p[1]},${p[2]},${al})`;
  }
  return `rgba(255,255,255,${al})`;
}

export function px(g, c, x, y, w, h) { g.fillStyle = c; g.fillRect(x, y, w, h); }
export function box(g, x, y, w, h, fill, t = 3) { px(g, OUT, x, y, w, h); px(g, fill, x + t, y + t, w - 2 * t, h - 2 * t); }

export function poly(g, pts, fill, stroke = OUT, lw = 3) {
  g.beginPath();
  g.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
  g.closePath();
  if (fill) { g.fillStyle = fill; g.fill(); }
  if (stroke) { g.lineWidth = lw; g.lineJoin = 'round'; g.strokeStyle = stroke; g.stroke(); }
}

export function disc(g, x, y, r, fill, stroke, lw = 2) {
  g.beginPath();
  g.arc(x, y, Math.max(0.01, r), 0, Math.PI * 2);
  if (fill) { g.fillStyle = fill; g.fill(); }
  if (stroke) { g.lineWidth = lw; g.strokeStyle = stroke; g.stroke(); }
}

export function ellipseFill(g, x, y, rx, ry, color) {
  g.beginPath();
  g.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  g.fillStyle = color;
  g.fill();
}

export function star(g, x, y, r, fill) {
  poly(g, [[x, y - r * 1.6], [x + r * 0.45, y - r * 0.45], [x + r * 1.6, y], [x + r * 0.45, y + r * 0.45],
    [x, y + r * 1.6], [x - r * 0.45, y + r * 0.45], [x - r * 1.6, y], [x - r * 0.45, y - r * 0.45]], fill, OUT, 1.5);
}

// Radial burst derived purely from (u - t0): no state, deterministic for any time.
export function burst(g, u, t0, dur, ox, oy, o) {
  const tau = u - t0;
  if (tau < 0 || tau >= dur) return;
  const k = tau / dur;
  const seed = o.seed || 0;
  g.save();
  if (o.additive) g.globalCompositeOperation = 'lighter';
  for (let i = 0; i < o.n; i++) {
    const a = (o.a0 || 0) + hash(i + seed) * (o.spread == null ? Math.PI * 2 : o.spread);
    const sp = o.speed * (0.4 + 0.6 * hash(i * 3.1 + seed + 7));
    const dist = sp * tau * (1 - 0.5 * k);
    const X = ox + Math.cos(a) * dist;
    const Y = oy + Math.sin(a) * dist + 0.5 * (o.gravity || 0) * tau * tau;
    const r = o.size * (1 - k * 0.7) * (0.6 + 0.4 * hash(i + seed + 2));
    g.globalAlpha = (1 - k) * (o.alpha == null ? 1 : o.alpha);
    g.fillStyle = o.colors[i % o.colors.length];
    if (o.square) g.fillRect(X - r, Y - r, 2 * r, 2 * r);
    else { g.beginPath(); g.arc(X, Y, r, 0, Math.PI * 2); g.fill(); }
  }
  g.restore();
}

export function ringPulse(g, u, t0, cx, cy, r0, r1, dur, color, lw) {
  const tau = u - t0;
  if (tau < 0 || tau > dur) return;
  const k = tau / dur;
  const e = easeOutCubic(k);
  g.save();
  g.globalCompositeOperation = 'lighter';
  g.globalAlpha = (1 - k) * 0.9;
  g.strokeStyle = color;
  g.lineWidth = (lw || 6) * (1 - k * 0.6);
  g.beginPath();
  g.arc(cx, cy, lerp(r0, r1, e), 0, Math.PI * 2);
  g.stroke();
  g.restore();
}

// Big pop-in text with a drop shadow and outline, driven by time since `t0`.
export function popText(g, str, cx, cy, size, fill, u, t0, dur) {
  const tau = u - t0;
  if (tau < 0 || tau > dur) return;
  const sc = 0.4 + 0.6 * easeOutBack(seg(tau, 0, 0.22));
  const a = 1 - seg(tau, dur - 0.3, dur);
  g.save();
  g.translate(cx, cy - 10 * seg(tau, 0, dur));
  g.scale(sc, sc);
  g.globalAlpha = a;
  g.font = `bold ${size}px ${FONT}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineJoin = 'round';
  g.fillStyle = 'rgba(0,0,0,0.55)';
  g.fillText(str, 4, 5);
  g.strokeStyle = '#10131c';
  g.lineWidth = Math.max(4, size * 0.16);
  g.strokeText(str, 0, 0);
  g.fillStyle = fill;
  g.fillText(str, 0, 0);
  g.restore();
}

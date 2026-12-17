// Small drawing and math helpers of the spell duel. Pure: no DOM, no clock, no unseeded randomness.

export const FONT = '"MS Sans Serif","Microsoft Sans Serif",Tahoma,Arial,sans-serif';

export const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
export const seg = (t, a, b) => clamp01((t - a) / (b - a));
export const lerp = (a, b, k) => a + (b - a) * k;
export const fract = (x) => x - Math.floor(x);
// Stateless hash noise in 0..1: effects can be pure functions of time.
export const hash = (n) => fract(Math.sin(n * 127.1 + 311.7) * 43758.5453);

export function easeOutCubic(x) { return 1 - Math.pow(1 - clamp01(x), 3); }
export function easeInOut(x) { const k = clamp01(x); return k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2; }
export function easeOutBack(x) {
  const k = clamp01(x);
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(k - 1, 3) + c1 * Math.pow(k - 1, 2);
}

// Small deterministic generator (mulberry32) for cosmetic randomness. It never touches ctx.rng,
// which drives (and in tests scripts) the printer's decisions.
export function createCosmeticRng(seed = 0x2f6e2b1) {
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
  return `rgba(255,255,255,${al})`;
}

export function px(g, c, x, y, w, h) { g.fillStyle = c; g.fillRect(x, y, w, h); }

export function disc(g, x, y, r, fill, stroke, lw = 2) {
  g.beginPath();
  g.arc(x, y, Math.max(0.01, r), 0, Math.PI * 2);
  if (fill) { g.fillStyle = fill; g.fill(); }
  if (stroke) { g.lineWidth = lw; g.strokeStyle = stroke; g.stroke(); }
}

export function arc(g, x, y, r, a0, a1, color, lw, cap = 'round') {
  g.beginPath();
  g.arc(x, y, Math.max(0.01, r), a0, a1);
  g.lineWidth = lw;
  g.lineCap = cap;
  g.strokeStyle = color;
  g.stroke();
}

// Radial glow (additive) centred on (x, y).
export function glow(g, x, y, r, color, alpha) {
  if (alpha <= 0.003 || r <= 0.5) return;
  g.save();
  g.globalCompositeOperation = 'lighter';
  const grd = g.createRadialGradient(x, y, 0, x, y, r);
  grd.addColorStop(0, withAlpha(color, alpha));
  grd.addColorStop(1, withAlpha(color, 0));
  g.fillStyle = grd;
  g.fillRect(x - r, y - r, r * 2, r * 2);
  g.restore();
}

// Bold text with outline, centred; drawn directly on g (no kit dependency).
export function outlined(g, str, x, y, size, fill, alpha = 1) {
  g.save();
  g.globalAlpha = alpha;
  g.font = `bold ${size}px ${FONT}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineJoin = 'round';
  g.lineWidth = Math.max(4, size * 0.16);
  g.strokeStyle = '#10131c';
  g.strokeText(str, x, y);
  g.fillStyle = fill;
  g.fillText(str, x, y);
  g.restore();
}

// Small helpers shared by the slicing game's modules. Pure; no DOM, no clock, no Math.random.

export const TAU = Math.PI * 2;

export const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, k) => a + (b - a) * k;
// 0..1 progress of t inside [a, b]
export const seg = (t, a, b) => clamp((t - a) / (b - a));
export const easeOutCubic = (k) => 1 - Math.pow(1 - k, 3);
export const easeInCubic = (k) => k * k * k;
export const easeOutBack = (k) => {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(k - 1, 3) + c1 * Math.pow(k - 1, 2);
};
export const smooth = (k) => k * k * (3 - 2 * k);

// Deterministic hash -> [0, 1). Used for cosmetic flicker that depends on a frame number.
export const hash = (n) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
};

// Small deterministic generator for cosmetic randomness. The game's ctx.rng() sequence drives spawning
// only; effects must never consume it (that would change which items spawn).
export function createCosmeticRng(seed = 0x51ce) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  next.reseed = (s) => { a = s >>> 0; };
  return next;
}

export function rrect(g, x, y, w, h, r) {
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

export function poly(g, pts) {
  g.beginPath();
  g.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
  g.closePath();
}

// Bold, centred text with a hard drop shadow.
export function stext(kit, g, str, x, y, size, color, o) {
  const off = Math.max(2, Math.round(size / 16));
  kit.text(g, str, x + off, y + off, { size, color: '#000000', bold: true, align: 'center', baseline: 'middle', ...o });
  kit.text(g, str, x, y, { size, color, bold: true, align: 'center', baseline: 'middle', ...o });
}

// Moves `cur` toward `target` exponentially (rate per second); safe for dt === 0.
export function approach(cur, target, rate, dt) {
  if (!(dt > 0)) return cur;
  return cur + (target - cur) * (1 - Math.exp(-rate * dt));
}

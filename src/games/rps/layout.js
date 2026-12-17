// Pedra, Papel, Tesoura: layout constants, colours and small math helpers shared by the rps modules.
// Ported from the approved prototype proposta/mock/rps.js (positions are canvas px, 1280 x 720).

export const W = 1280;
export const H = 720;

// Player side (left) and computer side (right) of the arena.
export const P_CX = 330;       // player panel centre x
export const P_CY = 325;       // player panel centre y (the box the outline is fitted in)
export const P_SIZE = 280;     // size of that box
export const PALM_Y = P_CY + 30; // the palm centre sits a little below the box centre (fingers reach up)
export const C_CX = 940;
export const CRT_Y = 235;
export const CRT_SIZE = 190;
export const HAND_Y = 415;
export const HAND_SIZE = 140;
export const CTR_X = 640;
export const CTR_Y = 325;
export const ARENA = { x: 56, y: 64, w: 1168, h: 582 };
export const COL_P = '#3df0ff';
export const COL_C = '#ffb84a';

export const BURST_COLORS = ['#ffffff', '#ffe84a', '#7fffd4'];

// Outline styles (prototype GHOST_STATES). drawHandGhost multiplies `alpha` by its own preset (0.9 for 'ok').
export const OUTLINE_STYLES = {
  neutral: { color: '#ffffff', alpha: 0.55, fillAlpha: 0.08, lineWidth: 4, glow: true, glowStrength: 0.6, progressColor: '#7fffd4' },
  reading: { color: '#ffffff', alpha: 0.95, fillAlpha: 0.14, lineWidth: 5, glow: true, glowStrength: 1, progressColor: '#7fffd4' },
  recognised: { color: '#7fffd4', alpha: 1, fillAlpha: 0.22, lineWidth: 5, glow: true, glowStrength: 2, progressColor: '#bfffee' },
  weak: { color: '#ffbf3f', alpha: 0.7, fillAlpha: 0.08, lineWidth: 4, glow: true, glowStrength: 0.6, progressColor: '#ffe0a0' },
  target: { color: '#ffffff', alpha: 0.5, fillAlpha: 0.05, lineWidth: 4, glow: true, glowStrength: 0.5, progressColor: '#7fffd4' },
};

export function clamp(x, a, b) { return x < a ? a : x > b ? b : x; }
export function seg(t, a, b) { return clamp((t - a) / (b - a), 0, 1); }
export function lerp(a, b, k) { return a + (b - a) * k; }

// Small deterministic generator for cosmetic randomness (never touches ctx.rng).
export function createCosmeticRng(seed = 0x9e3779b1) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

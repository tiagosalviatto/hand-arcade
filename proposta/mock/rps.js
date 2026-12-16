// Visual prototype for the proposal page: animated mockup of the REVAMPED "Pedra, Papel, Tesoura".
// Not shipped game code. Self-running, ~14 s loop, one timeline clock. Canvas 2D only, no libraries.
// Node-importable: nothing here touches document/window at module top level.
import { createGame } from '../../src/games/rps.js';
import * as kit from '../../src/ui/kit.js';
import { draw as artDraw } from '../../src/art/sprites.js';
import { syntheticHand, lerpHand, placeHand, drawHandGhost, GHOST_STATES } from './ghost.js';

const W = 1280;
const H = 720;
const FONT = '"MS Sans Serif","Microsoft Sans Serif",Tahoma,Arial,sans-serif';

// ---------------------------------------------------------------- timeline constants (in the animation clock "c")
const HOLD = 0.1;                  // hit-stop length, s (nothing moves)
const LOOP = 14.0 + HOLD * 2;      // wall-clock length of one loop, s
const BEATS = [[2.0, 2.7, 3.4], [7.0, 7.7, 8.4]];
const WORDS = ['JO…', 'KEN…', 'PÔ!'];
const BEAT_LEN = 0.7;
const RES1 = 4.2;
const INTRO2 = 6.4;
const RES2 = 9.2;
const LOSS = 10.6;
const BACK = 12.6;

// Two hit-stops: 100 ms after each reveal. Everything animates on c, so everything freezes together.
function clock(t) {
  if (t < 3.5) return t;
  if (t < 3.6) return 3.5;
  const u = t - HOLD;
  if (u < 8.5) return u;
  if (u < 8.6) return 8.5;
  return u - HOLD;
}

// ---------------------------------------------------------------- tiny helpers
function clamp(x, a, b) { return x < a ? a : x > b ? b : x; }
function seg(t, a, b) { return clamp((t - a) / (b - a), 0, 1); }
function easeOutCubic(x) { const u = 1 - x; return 1 - u * u * u; }
function easeOutBack(x) { const c1 = 1.70158; const c3 = c1 + 1; const u = x - 1; return 1 + c3 * u * u * u + c1 * u * u; }
function easeInOut(x) { return x < 0.5 ? 2 * x * x : 1 - 2 * (1 - x) * (1 - x); }
function lerp(a, b, k) { return a + (b - a) * k; }
function hash(i, s) { const v = Math.sin(i * 12.9898 + s * 78.233) * 43758.5453; return v - Math.floor(v); }

function txt(g, s, x, y, size, color, align, bold, outlineColor, outlineW) {
  g.font = (bold ? 'bold ' : '') + size + 'px ' + FONT;
  g.textAlign = align || 'center';
  g.textBaseline = 'alphabetic';
  if (outlineColor) {
    g.lineJoin = 'round';
    g.lineWidth = outlineW || 8;
    g.strokeStyle = outlineColor;
    g.strokeText(s, x, y);
  }
  g.fillStyle = color;
  g.fillText(s, x, y);
}

// ---------------------------------------------------------------- pooled particles (precomputed, evaluated analytically)
// A fixed pool of seeds; position at age a = p0 + v*a + g*a^2/2, so any timeline time t renders identically.
const BURSTS = [
  { t0: RES1, x: 330, y: 330, n: 24, seed: 1 },
  { t0: RES2, x: 940, y: 270, n: 16, seed: 2 },
];
const PCOLORS = ['#ffffff', '#ffe84a', '#7fffd4'];
const POOL = 24;
const PVX = new Float32Array(BURSTS.length * POOL);
const PVY = new Float32Array(BURSTS.length * POOL);
const PLIFE = new Float32Array(BURSTS.length * POOL);
const PSIZE = new Float32Array(BURSTS.length * POOL);
const PCOL = new Uint8Array(BURSTS.length * POOL);
for (let b = 0; b < BURSTS.length; b++) {
  for (let i = 0; i < POOL; i++) {
    const k = b * POOL + i;
    const ang = hash(i, BURSTS[b].seed) * Math.PI * 2;
    const sp = 160 + hash(i, BURSTS[b].seed + 10) * 300;
    PVX[k] = Math.cos(ang) * sp;
    PVY[k] = Math.sin(ang) * sp - 160;
    PLIFE[k] = 0.4 + hash(i, BURSTS[b].seed + 20) * 0.3;
    PSIZE[k] = 6 + Math.floor(hash(i, BURSTS[b].seed + 30) * 7);
    PCOL[k] = Math.floor(hash(i, BURSTS[b].seed + 40) * 3);
  }
}
const GRAV = 900;

function drawParticles(g, c) {
  for (let b = 0; b < BURSTS.length; b++) {
    const B = BURSTS[b];
    const a = c - B.t0;
    if (a < 0 || a > 0.7) continue;
    for (let i = 0; i < B.n; i++) {
      const k = b * POOL + i;
      if (a > PLIFE[k]) continue;
      const life = 1 - a / PLIFE[k];
      g.globalAlpha = life < 0.3 ? life / 0.3 : 1;
      g.fillStyle = PCOLORS[PCOL[k]];
      const s = PSIZE[k] * (0.6 + 0.4 * life);
      g.fillRect(B.x + PVX[k] * a - s / 2, B.y + PVY[k] * a + 0.5 * GRAV * a * a - s / 2, s, s);
    }
  }
  g.globalAlpha = 1;
}

// ---------------------------------------------------------------- shake (trauma style, decaying)
const SHAKES = [{ t0: RES1, amp: 6, dur: 0.25 }, { t0: RES2, amp: 3.5, dur: 0.25 }];
const SH = { x: 0, y: 0 };
function shakeAt(c) {
  SH.x = 0; SH.y = 0;
  for (let i = 0; i < SHAKES.length; i++) {
    const s = SHAKES[i];
    const u = (c - s.t0) / s.dur;
    if (u < 0 || u >= 1) continue;
    const m = s.amp * (1 - u) * (1 - u);
    SH.x += Math.sin(c * 131) * m;
    SH.y += Math.cos(c * 107) * m;
  }
  return SH;
}

// ---------------------------------------------------------------- ghost option plumbing (reused object)
const GKEYS = ['color', 'alpha', 'fillAlpha', 'lineWidth', 'glow', 'highlight', 'progress', 'progressColor'];
const GO = {};
const PLACE = { mirror: false, rot: 0 };
const HL_VICTORY = ['index', 'middle'];
function setGO(preset, alphaMul, color, progress, highlight) {
  for (let i = 0; i < GKEYS.length; i++) delete GO[GKEYS[i]];
  if (preset) for (const k in preset) GO[k] = preset[k];
  GO.alpha = (preset && preset.alpha !== undefined ? preset.alpha : 1) * alphaMul;
  if (color) GO.color = color;
  if (progress !== undefined) GO.progress = progress;
  if (highlight) GO.highlight = highlight;
  return GO;
}
function ghostHand(g, poseA, poseB, k, tt, cx, cy, size, rot, go) {
  let pts = syntheticHand(poseA, tt);
  if (poseB && k > 0.999) pts = syntheticHand(poseB, tt);
  else if (poseB && k > 0.001) pts = lerpHand(pts, syntheticHand(poseB, tt), k);
  PLACE.rot = rot || 0;
  drawHandGhost(g, placeHand(pts, cx, cy, size, PLACE), go);
}

// ---------------------------------------------------------------- scripted state
const PP = { a: 'relaxed', b: null, k: 0 };
function setPose(a, b, k) { PP.a = a; PP.b = b; PP.k = k; }
function playerPose(c) {
  if (c < 0.6) setPose('relaxed', null, 0);
  else if (c < 1.7) setPose('relaxed', 'fist', easeInOut(seg(c, 0.6, 1.7)));
  else if (c < 3.4) setPose('fist', null, 0);
  else if (c < 3.52) setPose('fist', 'victory', seg(c, 3.4, 3.52));
  else if (c < 6.5) setPose('victory', null, 0);
  else if (c < 6.9) setPose('victory', 'fist', easeInOut(seg(c, 6.5, 6.9)));
  else if (c < BACK) setPose('fist', null, 0);
  else if (c < 13.3) setPose('relaxed', 'fist', easeInOut(seg(c, BACK, 13.3)));
  else setPose('fist', null, 0);
  return PP;
}

function bobAt(c) {
  for (let r = 0; r < 2; r++) {
    for (let i = 0; i < 3; i++) {
      const u = (c - BEATS[r][i]) / BEAT_LEN;
      if (u >= 0 && u < 1) return 40 * (u < 0.5 ? easeInOut(u * 2) : easeInOut(2 - u * 2));
    }
  }
  return 0;
}

// Chip intervals: which pose the player is showing, with start/end in c.
const CHIP_IVALS = [
  [0, 1.15, 3.46], [0, 6.7, LOSS], [0, 13.0, 14.0], // Pedra
  [2, 3.46, 6.5],                                   // Tesoura
];
function chipLit(idx, c) {
  let v = 0;
  for (let i = 0; i < CHIP_IVALS.length; i++) {
    const iv = CHIP_IVALS[i];
    if (iv[0] !== idx) continue;
    const a = easeOutCubic(seg(c, iv[1], iv[1] + 0.12)) * (1 - seg(c, iv[2] - 0.08, iv[2]));
    if (a > v) v = a;
  }
  return v;
}

function moodAt(c) {
  if (c < RES1) return 'focused';
  if (c < INTRO2) return 'shocked';
  if (c < RES2) return 'focused';
  if (c < LOSS) return 'smug';
  if (c < BACK) return 'neutral';
  return 'focused';
}

const CAPTIONS = [
  [0, '1 · Entrada'],
  [2.0, '2 · Jo-Ken-Pô em sincronia'],
  [3.4, '3 · Revelação com impacto'],
  [RES1, '4 · Resolução'],
  [INTRO2, '2 · Jo-Ken-Pô em sincronia'],
  [RES2, '5 · Derrota'],
  [LOSS, '6 · Perda e retomada do rastreio'],
];

// ---------------------------------------------------------------- layout
const P_CX = 330;
const P_CY = 325;
const P_SIZE = 280;
const C_CX = 940;
const CRT_Y = 235;
const CRT_SIZE = 190;
const HAND_Y = 415;
const HAND_SIZE = 140;
const CTR_X = 640;
const CTR_Y = 325;
const ARENA = { x: 56, y: 64, w: 1168, h: 582 };
const COL_P = '#3df0ff';
const COL_C = '#ffb84a';

// ---------------------------------------------------------------- scene parts
function drawArena(g, c) {
  g.save();
  g.beginPath();
  g.rect(ARENA.x, ARENA.y, ARENA.w, ARENA.h);
  g.clip();
  const bg = g.createLinearGradient(0, ARENA.y, 0, ARENA.y + ARENA.h);
  bg.addColorStop(0, '#080c28');
  bg.addColorStop(1, '#141c54');
  g.fillStyle = bg;
  g.fillRect(ARENA.x, ARENA.y, ARENA.w, ARENA.h);
  // grid
  g.strokeStyle = 'rgba(120,160,255,0.08)';
  g.lineWidth = 1;
  g.beginPath();
  for (let x = ARENA.x; x <= ARENA.x + ARENA.w; x += 48) { g.moveTo(x + 0.5, ARENA.y); g.lineTo(x + 0.5, ARENA.y + ARENA.h); }
  const off = (c * 12) % 48;
  for (let y = ARENA.y - 48 + off; y <= ARENA.y + ARENA.h; y += 48) { g.moveTo(ARENA.x, y + 0.5); g.lineTo(ARENA.x + ARENA.w, y + 0.5); }
  g.stroke();
  // scanlines
  g.strokeStyle = 'rgba(0,0,0,0.16)';
  g.beginPath();
  for (let y = ARENA.y; y < ARENA.y + ARENA.h; y += 4) { g.moveTo(ARENA.x, y + 0.5); g.lineTo(ARENA.x + ARENA.w, y + 0.5); }
  g.stroke();
  // sweeping band
  const by = ARENA.y - 80 + ((c * 80) % (ARENA.h + 160));
  g.fillStyle = 'rgba(130,200,255,0.045)';
  g.fillRect(ARENA.x, by, ARENA.w, 70);
  // side glows
  g.globalCompositeOperation = 'lighter';
  let rg = g.createRadialGradient(P_CX, P_CY, 20, P_CX, P_CY, 300);
  rg.addColorStop(0, 'rgba(61,240,255,0.16)');
  rg.addColorStop(1, 'rgba(61,240,255,0)');
  g.fillStyle = rg;
  g.fillRect(ARENA.x, ARENA.y, 600, ARENA.h);
  rg = g.createRadialGradient(C_CX, 300, 20, C_CX, 300, 300);
  rg.addColorStop(0, 'rgba(255,184,74,0.13)');
  rg.addColorStop(1, 'rgba(255,184,74,0)');
  g.fillStyle = rg;
  g.fillRect(640, ARENA.y, 584, ARENA.h);
  g.restore();
  // centre divider
  g.strokeStyle = 'rgba(160,190,255,0.22)';
  g.lineWidth = 2;
  g.setLineDash([10, 10]);
  g.beginPath();
  g.moveTo(640, 170);
  g.lineTo(640, 560);
  g.stroke();
  g.setLineDash([]);
  // corner brackets
  g.strokeStyle = 'rgba(127,255,212,0.45)';
  g.lineWidth = 3;
  const x0 = ARENA.x + 8, y0 = ARENA.y + 8, x1 = ARENA.x + ARENA.w - 8, y1 = ARENA.y + ARENA.h - 8;
  g.beginPath();
  g.moveTo(x0, y0 + 28); g.lineTo(x0, y0); g.lineTo(x0 + 28, y0);
  g.moveTo(x1 - 28, y0); g.lineTo(x1, y0); g.lineTo(x1, y0 + 28);
  g.moveTo(x0, y1 - 28); g.lineTo(x0, y1); g.lineTo(x0 + 28, y1);
  g.moveTo(x1 - 28, y1); g.lineTo(x1, y1); g.lineTo(x1, y1 - 28);
  g.stroke();
}

function beatFlash(g, c) {
  let f = 0;
  for (let r = 0; r < 2; r++) {
    for (let i = 0; i < 3; i++) {
      const u = (c - BEATS[r][i]) / 0.25;
      if (u >= 0 && u < 1) f = Math.max(f, 1 - u);
    }
  }
  if (f <= 0) return;
  g.strokeStyle = 'rgba(127,255,212,' + (0.7 * f).toFixed(3) + ')';
  g.lineWidth = 5;
  g.strokeRect(ARENA.x + 2.5, ARENA.y + 2.5, ARENA.w - 5, ARENA.h - 5);
}

function drawFace(g, cx, cy, size, mood, c) {
  const s = size / 100;
  g.save();
  g.translate(cx, cy);
  g.scale(s, s);
  g.fillStyle = '#082a2d';
  g.fillRect(-31, -30, 62, 42);
  g.fillStyle = 'rgba(0,0,0,0.25)';
  for (let y = -30; y < 12; y += 3) g.fillRect(-31, y, 62, 1);
  const FG = '#9dffe6';
  const bl = (c / 3.1) % 1;
  const blink = bl > 0.955 ? 0.15 : 1;
  const look = mood === 'neutral' ? -3 : mood === 'focused' ? -2 : 0;
  g.fillStyle = FG;
  g.strokeStyle = FG;
  g.lineCap = 'round';
  g.lineWidth = 2.5;
  const ey = -15;
  for (let side = -1; side <= 1; side += 2) {
    const ex = side * 13 + look;
    if (mood === 'neutral') {
      g.fillRect(ex - 3.5, ey - 4.5 * blink, 7, 9 * blink);
    } else if (mood === 'focused') {
      g.fillRect(ex - 4, ey - 2, 8, 4 * blink + 0.5);
      g.beginPath();
      g.moveTo(ex - 6, ey - (side < 0 ? 7 : 3));
      g.lineTo(ex + 6, ey - (side < 0 ? 3 : 7));
      g.stroke();
    } else if (mood === 'smug') {
      g.fillRect(ex - 4.5, ey - 1, 9, 4);
      g.fillRect(ex - 5, ey - 3, 10, 2);
    } else {
      g.lineWidth = 1.8;
      g.beginPath();
      g.arc(ex, ey, 5, 0, Math.PI * 2);
      g.stroke();
      g.beginPath();
      g.arc(ex + Math.sin(c * 40) * 0.8, ey, 1.8, 0, Math.PI * 2);
      g.fill();
      g.lineWidth = 2.5;
    }
  }
  // mouth
  g.beginPath();
  if (mood === 'neutral') { g.moveTo(-7, 3); g.lineTo(7, 3); g.stroke(); }
  else if (mood === 'focused') { g.moveTo(-5, 4); g.lineTo(5, 4); g.stroke(); }
  else if (mood === 'smug') {
    g.moveTo(-9, 3); g.quadraticCurveTo(2, 9, 11, -1); g.stroke();
    g.beginPath(); g.moveTo(11, -1); g.lineTo(12.5, -4); g.stroke();
  } else {
    g.fillStyle = '#041a1c';
    g.beginPath();
    g.ellipse(0, 4, 4, 6, 0, 0, Math.PI * 2);
    g.fill();
    g.lineWidth = 2;
    g.stroke();
    // sweat drop
    g.fillStyle = '#9fe8ff';
    g.beginPath();
    g.moveTo(24, -26); g.quadraticCurveTo(28, -19, 24, -17); g.quadraticCurveTo(20, -19, 24, -26);
    g.fill();
  }
  g.restore();
}

function drawComputer(g, c) {
  const bob = bobAt(c);
  const crtY = CRT_Y + 2 * Math.sin(Math.PI * c); // 0.5 Hz
  artDraw(g, 'crt', C_CX, crtY, CRT_SIZE);
  drawFace(g, C_CX, crtY, CRT_SIZE, moodAt(c), c);

  // hand
  let name = 'hand_rock';
  let scale = 1;
  let alpha = 1;
  let dx = 0;
  let dim = false;
  if (c >= 3.4 && c < INTRO2) {
    name = 'hand_paper';
    scale = 1.5 - 0.5 * easeOutBack(seg(c, 3.4, 3.5));
    if (c >= RES1) {
      const k = easeOutCubic(seg(c, RES1, RES1 + 0.3));
      scale *= lerp(1, 0.85, k);
      alpha = lerp(1, 0.7, k);
      dim = true;
      dx = Math.sin((c - RES1) * 62) * 12 * (1 - seg(c, RES1, RES1 + 0.7));
    }
  } else if (c >= INTRO2 && c < 6.7) {
    const k = easeOutCubic(seg(c, INTRO2, 6.7));
    scale = lerp(0.85, 1, k);
    alpha = lerp(0.7, 1, k);
  } else if (c >= 8.4 && c < LOSS) {
    name = 'hand_paper';
    scale = 1.5 - 0.5 * easeOutBack(seg(c, 8.4, 8.5));
    if (c >= RES2) scale *= 1 + 0.1 * (1 - easeOutCubic(seg(c, RES2, RES2 + 0.5)));
  }
  g.save();
  if (dim) g.filter = 'grayscale(1) brightness(0.7)';
  artDraw(g, name, C_CX + dx, HAND_Y + bob, HAND_SIZE * scale, { alpha });
  g.restore();
}

function ring(g, cx, cy, r0, r1, u, color, w) {
  if (u <= 0 || u >= 1) return;
  g.strokeStyle = color;
  g.globalAlpha = 0.65 * (1 - u);
  g.lineWidth = w * (1 - u) + 1.5;
  g.beginPath();
  g.arc(cx, cy, lerp(r0, r1, easeOutCubic(u)), 0, Math.PI * 2);
  g.stroke();
  g.globalAlpha = 1;
}

function drawPlayer(g, c) {
  const pp = playerPose(c);
  let alpha = 1;
  let scale = 1;
  let color;
  let preset = GHOST_STATES.neutral;
  let progress;
  let tt = c;
  let hl;
  const e = easeOutCubic(seg(c, 0, 0.7));
  alpha = e;
  scale = 0.8 + 0.2 * e;
  const cy = P_CY + bobAt(c);

  if (c < 2.0) preset = GHOST_STATES.neutral;
  else if (c < 3.4) { preset = GHOST_STATES.reading; progress = seg(c, 2.0, 3.5); }
  else if (c < INTRO2) {
    preset = GHOST_STATES.recognised;
    scale *= 1 + 0.12 * (1 - easeOutCubic(seg(c, 3.4, 3.75)));
    if (c >= 3.5 && c < 6.5) hl = HL_VICTORY;
  } else if (c < 7.0) preset = GHOST_STATES.neutral;
  else if (c < 8.4) { preset = GHOST_STATES.reading; progress = seg(c, 7.0, 8.5); }
  else if (c < LOSS) {
    preset = GHOST_STATES.recognised;
    if (c >= RES2) {
      const k = easeOutCubic(seg(c, RES2 + 0.2, RES2 + 0.7));
      alpha *= lerp(1, 0.5, k);
      scale *= lerp(1, 0.94, k);
      if (c < RES2 + 0.45) color = '#ff3b3b';
    }
  } else if (c < BACK) {
    preset = GHOST_STATES.lost;
    tt = LOSS; // frozen
    alpha *= 1 - 0.85 * easeOutCubic(seg(c, LOSS, LOSS + 0.6));
  } else if (c < 13.3) {
    preset = GHOST_STATES.recognised;
    const k = easeOutCubic(seg(c, BACK, BACK + 0.4));
    alpha *= k;
    scale *= 0.9 + 0.1 * k + 0.08 * (1 - easeOutCubic(seg(c, BACK, BACK + 0.5)));
  } else preset = GHOST_STATES.neutral;

  // glow disc behind the hand
  g.save();
  g.globalCompositeOperation = 'lighter';
  const rg = g.createRadialGradient(P_CX, cy, 10, P_CX, cy, 190 * scale);
  rg.addColorStop(0, 'rgba(61,240,255,' + (0.14 * alpha).toFixed(3) + ')');
  rg.addColorStop(1, 'rgba(61,240,255,0)');
  g.fillStyle = rg;
  g.fillRect(P_CX - 200, cy - 200, 400, 400);
  g.restore();

  ghostHand(g, pp.a, pp.b, pp.k, tt, P_CX, cy, P_SIZE * scale, 0, setGO(preset, alpha, color, progress, hl));

  // recognition pulses
  g.save();
  g.globalCompositeOperation = 'lighter';
  ring(g, P_CX, cy, 130, 250, seg(c, 3.4, 4.0), '#7fffd4', 8);
  ring(g, P_CX, cy, 130, 240, seg(c, BACK, BACK + 0.6), '#7fffd4', 8);
  g.restore();
}

function drawVeil(g, c) {
  const va = easeOutCubic(seg(c, 10.75, 11.15)) * (1 - easeInOut(seg(c, BACK, 13.0)));
  if (va <= 0.001) return;
  g.save();
  g.beginPath();
  g.rect(ARENA.x, ARENA.y, ARENA.w, ARENA.h);
  g.clip();
  const gr = g.createLinearGradient(ARENA.x, 0, 700, 0);
  gr.addColorStop(0, 'rgba(3,5,20,' + (0.8 * va).toFixed(3) + ')');
  gr.addColorStop(0.88, 'rgba(3,5,20,' + (0.8 * va).toFixed(3) + ')');
  gr.addColorStop(1, 'rgba(3,5,20,0)');
  g.fillStyle = gr;
  g.fillRect(ARENA.x, ARENA.y, 644, ARENA.h);
  g.restore();
  g.globalAlpha = va;
  txt(g, 'Não estou vendo sua mão', 348, 220, 32, '#ffffff', 'center', true, '#02030f', 6);
  // looping demonstration ghost waving
  const rot = Math.sin(c * Math.PI * 2 * 0.9) * 0.2;
  ghostHand(g, 'palm', null, 0, c, 348, 365, 170, rot, setGO(GHOST_STATES.neutral, va, null));
  txt(g, 'Mostre a mão para a câmera', 348, 500, 24, '#bfeeff', 'center', true, '#02030f', 5);
  g.globalAlpha = 1;
}

function drawPause(g, c) {
  const a = easeOutCubic(seg(c, 10.85, 11.15)) * (1 - seg(c, BACK, BACK + 0.2));
  if (a <= 0.001) return;
  g.globalAlpha = a * 0.3;
  txt(g, 'KEN…', CTR_X, CTR_Y + 20, 110, '#ffe84a', 'center', true);
  g.globalAlpha = a;
  g.fillStyle = '#ffe84a';
  g.fillRect(CTR_X - 22, CTR_Y - 80, 14, 48);
  g.fillRect(CTR_X + 8, CTR_Y - 80, 14, 48);
  txt(g, 'PAUSADO', CTR_X, CTR_Y - 6, 22, '#ffe84a', 'center', true, '#02030f', 4);
  g.globalAlpha = 1;
}

function lamp(g, x, y, litT, c) {
  let on = litT >= 0 && c >= litT;
  let s = 1;
  if (on) {
    const k = seg(c, litT, litT + 0.45);
    s = 1 + 0.55 * (1 - easeOutCubic(k)) + 0.2 * Math.sin(k * Math.PI);
  }
  g.save();
  g.translate(x, y);
  g.scale(s, s);
  g.fillStyle = '#101010';
  g.beginPath(); g.arc(0, 0, 14, 0, Math.PI * 2); g.fill();
  g.fillStyle = on ? '#35ff6b' : '#0e3a16';
  g.beginPath(); g.arc(0, 0, 11, 0, Math.PI * 2); g.fill();
  g.fillStyle = on ? 'rgba(255,255,255,0.7)' : 'rgba(255,255,255,0.15)';
  g.beginPath(); g.arc(-3.5, -4, 3.5, 0, Math.PI * 2); g.fill();
  if (on) {
    g.globalCompositeOperation = 'lighter';
    const rg = g.createRadialGradient(0, 0, 4, 0, 0, 34);
    rg.addColorStop(0, 'rgba(53,255,107,0.55)');
    rg.addColorStop(1, 'rgba(53,255,107,0)');
    g.fillStyle = rg;
    g.fillRect(-34, -34, 68, 68);
  }
  g.restore();
}

function drawScoreboard(g, c) {
  kit.panel(g, 490, 74, 300, 76, {});
  txt(g, 'Melhor de 3', 640, 99, 20, '#000000', 'center', true);
  g.fillStyle = '#808080';
  g.fillRect(639, 108, 2, 30);
  lamp(g, 545, 126, RES1, c);
  lamp(g, 585, 126, -1, c);
  lamp(g, 615 + 0, 126, -1, c);
  lamp(g, 665, 126, RES2, c);
  lamp(g, 695, 126, -1, c);
  lamp(g, 735, 126, -1, c);
}

const CHIPS = [
  { idx: 0, label: 'Pedra', sprite: 'hand_rock', x: 330 },
  { idx: 1, label: 'Papel', sprite: 'hand_paper', x: 550 },
  { idx: 2, label: 'Tesoura', sprite: 'hand_scissors', x: 770 },
];
function drawChips(g, c) {
  const y = 586;
  txt(g, 'EU VEJO', 316, y + 34, 20, '#7fd8c8', 'right', true);
  for (let i = 0; i < CHIPS.length; i++) {
    const ch = CHIPS[i];
    const lit = chipLit(ch.idx, c);
    g.fillStyle = 'rgba(10,16,48,0.9)';
    g.fillRect(ch.x, y, 200, 50);
    g.strokeStyle = 'rgba(140,170,255,0.4)';
    g.lineWidth = 2;
    g.strokeRect(ch.x + 1, y + 1, 198, 48);
    if (lit > 0.001) {
      g.fillStyle = 'rgba(255,248,170,' + (0.92 * lit).toFixed(3) + ')';
      g.fillRect(ch.x, y, 200, 50);
      g.strokeStyle = 'rgba(255,232,74,' + lit.toFixed(3) + ')';
      g.lineWidth = 4;
      g.strokeRect(ch.x + 2, y + 2, 196, 46);
      g.save();
      g.globalCompositeOperation = 'lighter';
      g.fillStyle = 'rgba(255,232,74,' + (0.14 * lit).toFixed(3) + ')';
      g.fillRect(ch.x - 8, y - 8, 216, 66);
      g.restore();
    }
    artDraw(g, ch.sprite, ch.x + 32, y + 26, 40, { alpha: 0.45 + 0.55 * lit });
    txt(g, ch.label, ch.x + 62, y + 34, 24, lit > 0.5 ? '#000000' : '#9fb0d8', 'left', true);
  }
}

function drawWords(g, c) {
  for (let r = 0; r < 2; r++) {
    for (let i = 0; i < 3; i++) {
      const b = BEATS[r][i];
      const a = c - b;
      if (a < 0 || a >= BEAT_LEN) continue;
      const s = 1.6 + (1 - 1.6) * easeOutBack(seg(c, b, b + 0.12));
      const al = 1 - seg(c, b + 0.35, b + 0.65);
      g.save();
      g.globalAlpha = al;
      g.translate(CTR_X, CTR_Y + 30);
      g.scale(s, s);
      txt(g, WORDS[i], 0, 0, 120, i === 2 ? '#e8fff8' : i === 1 ? '#ffb84a' : '#ffe84a', 'center', true, '#0a0a40', 12);
      g.restore();
    }
  }
}

function drawRings(g, c) {
  g.save();
  g.globalCompositeOperation = 'lighter';
  for (let r = 0; r < 2; r++) for (let i = 0; i < 3; i++) {
    const b = BEATS[r][i];
    ring(g, CTR_X, CTR_Y, 30, 290, seg(c, b, b + 0.5) || -1, '#ffffff', 7);
  }
  g.restore();
}

function banner(g, s, y, size, color, c, a, b, out) {
  if (c < a || c >= b) return;
  const k = easeOutCubic(seg(c, a, a + 0.25));
  const al = k * (1 - seg(c, b - (out || 0.25), b));
  if (al <= 0.001) return;
  g.font = 'bold ' + size + 'px ' + FONT;
  const w = g.measureText(s).width;
  const yy = y + (1 - k) * 28;
  g.globalAlpha = al;
  g.fillStyle = 'rgba(2,4,24,0.62)';
  g.fillRect(CTR_X - w / 2 - 22, yy - size + 2, w + 44, size + 14);
  txt(g, s, CTR_X, yy, size, color, 'center', true, '#02030f', 5);
  g.globalAlpha = 1;
}

function drawBanners(g, c) {
  banner(g, 'Prepare a mão', 530, 40, '#ffffff', c, 0.3, 2.0);
  banner(g, 'Tesoura corta Papel!', 512, 40, '#ffffff', c, RES1, INTRO2);
  banner(g, 'Você ganhou a rodada!', 552, 28, '#5dff7a', c, RES1 + 0.1, INTRO2);
  banner(g, 'Rodada 2', 530, 40, '#ffffff', c, INTRO2, 7.0, 0.15);
  banner(g, 'Papel cobre Pedra!', 512, 40, '#ffffff', c, RES2, LOSS);
  banner(g, 'O computador ganhou a rodada', 552, 28, '#ff7b7b', c, RES2 + 0.1, LOSS);
  banner(g, 'Retomando a contagem…', 530, 36, '#ffe84a', c, 13.5, 14.0);
  // "Mao detectada!" pop
  if (c >= BACK + 0.05 && c < 13.5) {
    const k = easeOutBack(seg(c, BACK + 0.05, BACK + 0.35));
    const al = 1 - seg(c, 13.1, 13.5);
    g.save();
    g.globalAlpha = al;
    g.translate(P_CX, 505);
    g.scale(k, k);
    txt(g, 'Mão detectada!', 0, 0, 34, '#6dffb0', 'center', true, '#02030f', 6);
    g.restore();
  }
}

function drawWindow(g) {
  kit.panel(g, 40, 24, 1200, 630, { title: 'Pedra, Papel, Tesoura' });
  kit.panel(g, 1206, 29, 26, 22, {});
  g.strokeStyle = '#000000';
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(1214, 35); g.lineTo(1224, 45);
  g.moveTo(1224, 35); g.lineTo(1214, 45);
  g.stroke();
  kit.panel(g, ARENA.x - 4, ARENA.y - 4, ARENA.w + 8, ARENA.h + 8, { sunken: true });
}

function drawCaption(g, t, c) {
  g.fillStyle = '#0c0c14';
  g.fillRect(0, 662, W, 58);
  let cap = CAPTIONS[0][1];
  for (let i = 0; i < CAPTIONS.length; i++) if (c >= CAPTIONS[i][0]) cap = CAPTIONS[i][1];
  txt(g, cap, 40, 700, 26, '#ffe84a', 'left', true);
  txt(g, 'Proposta · animação autoexecutável', 1240, 700, 20, '#8a93b8', 'right', false);
  g.fillStyle = '#23263c';
  g.fillRect(0, 662, W, 4);
  g.fillStyle = '#7fffd4';
  g.fillRect(0, 662, W * (t / LOOP), 4);
}

// ---------------------------------------------------------------- whole mockup at timeline time t
export function frame(g, t) {
  t = ((t % LOOP) + LOOP) % LOOP;
  const c = clock(t);
  g.imageSmoothingEnabled = false;
  g.fillStyle = kit.PAL.desk;
  g.fillRect(0, 0, W, 662);

  g.save();
  const sh = shakeAt(c);
  g.translate(sh.x, sh.y);
  drawWindow(g);
  drawArena(g, c);
  beatFlash(g, c);
  txt(g, 'VOCÊ', P_CX, 118, 28, COL_P, 'center', true);
  txt(g, 'COMPUTADOR', C_CX, 118, 28, COL_C, 'center', true);
  drawComputer(g, c);
  drawPlayer(g, c);
  drawRings(g, c);
  drawParticles(g, c);
  drawVeil(g, c);
  drawScoreboard(g, c);
  drawChips(g, c);
  drawWords(g, c);
  drawPause(g, c);
  drawBanners(g, c);
  g.restore();

  // loop seam: quick fade from/to black over the scene
  const fade = Math.max(1 - seg(t, 0, 0.25), seg(t, LOOP - 0.25, LOOP));
  if (fade > 0.001) {
    g.fillStyle = 'rgba(0,0,0,' + fade.toFixed(3) + ')';
    g.fillRect(0, 0, W, 662);
  }
  drawCaption(g, t, c);
}

// ---------------------------------------------------------------- "antes": real current game, one static frame
export function mountBefore(canvas) {
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext('2d');
  const game = createGame({ W, H, rng: () => 0.5, sfx: { play() {} }, art: { draw: artDraw }, kit, exit() {} });
  game.start();
  const hand = {
    t: 0, present: true, x: 0.5, y: 0.8, vx: 0, vy: 0, speed: 0,
    pinch: false, pinchStart: false, pinchEnd: false, pinchDist: 1,
    pose: 'palm', poseHeld: 1, hands: [],
  };
  let guard = 0;
  while (game.state.phase !== 'countdown' && guard++ < 2000) game.update(1 / 60, hand);
  for (let i = 0; i < 72; i++) game.update(1 / 60, hand); // about half-way through the countdown
  game.draw(g);
}

// ---------------------------------------------------------------- "depois": self-running loop
export function mountAfter(canvas) {
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext('2d');
  let raf = 0;
  let stopped = false;
  const t0 = performance.now();
  function loop(now) {
    if (stopped) return;
    frame(g, (Math.max(0, now - t0) / 1000) % LOOP);
    raf = requestAnimationFrame(loop);
  }
  raf = requestAnimationFrame(loop);
  return function stop() {
    stopped = true;
    cancelAnimationFrame(raf);
  };
}

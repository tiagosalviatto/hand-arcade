// The cursed monitor: stage 2 villain of the spell duel. A haunted beige 90s CRT whose face lives on the
// screen as glowing phosphor shapes. Procedural canvas rig with the same signature and pose object as
// drawPrinter (../printer.js), so the view can swap it in. Pure canvas drawing, importable in Node.
//
// Local box: x -48..48, y -52..48 (top of the tube housing .. feet). `size` maps 100 local units.
// Extra pose fields over the printer: `burst` (0..1, tell of the double shot) and `repair` (0..1, progress).
// `tray` is ignored. The projectiles leave from the mouth at local (-11, 15).
import {
  OUT, BEIGE, BEIGE_HI, BEIGE_LO, GREY_LO, WHITE,
  clamp01, lerp, fract, hash, withAlpha, px, poly, disc,
} from '../printer-util.js';
import { EXPRESSIONS } from '../printer.js';

const BASE = 48; // squash pivot: the feet line
const MX = -11; // mouth / emitter
const MY = 15;
const EX0 = -22; // eye centres
const EX1 = 10;
const EY = -12;
const SX0 = -38; // screen rectangle
const SY0 = -37;
const SX1 = 26;
const SY1 = 27;
const SW = SX1 - SX0;
const SH = SY1 - SY0;
const CAP_Y = 19; // caption bar top (it spans down to SY1)
const SCX = (SX0 + SX1) / 2;
const SCY = (SY0 + SY1) / 2;
const DARK = '#020a09';

export const MONITOR_LCD_DEFAULT = {
  idle: 'LIGADO', focus: 'MIRA', angry: 'ERRO!', charging: 'CARGA', open: 'ABERTO', hurt: 'AI!', dizzy: '???',
  enraged: 'FÚRIA', defeated: 'SEM SINAL', smug: 'HA HA', panic: '!!!',
};

// Phosphor colours per face: fg = glowing shapes, bg = screen (bg2 = flicker partner).
const FACE = {
  idle: { fg: '#7dffe3', bg: '#0a3a3c' },
  focus: { fg: '#b6ff6e', bg: '#0b3220' },
  angry: { fg: '#ff7a5a', bg: '#3e0c0c' },
  charging: { fg: '#d0a0ff', bg: '#1e0c42' },
  open: { fg: '#ffe060', bg: '#3a2c04' },
  hurt: { fg: '#ffffff', bg: '#12385a' },
  dizzy: { fg: '#8ad8ff', bg: '#0c2a48' },
  enraged: { fg: '#fff0c0', bg: '#9c1008', bg2: '#d82410' },
  defeated: { fg: '#ffffff', bg: '#04090b' },
  smug: { fg: '#ff9ae6', bg: '#2e0c34' },
  panic: { fg: '#ffc040', bg: '#4a2400', bg2: '#6a3400' },
};

// Shared drawing state of the face being painted right now (set before use, never read across frames).
const C = { a: 1, fg: '#ffffff', bg: '#000000', s: 1 };

// ---- constant geometry (built once) ----

function roundPts(x0, y0, x1, y1, r, n) {
  const o = [];
  const cs = [[x1 - r, y0 + r, -90], [x1 - r, y1 - r, 0], [x0 + r, y1 - r, 90], [x0 + r, y0 + r, 180]];
  for (let k = 0; k < 4; k++) {
    for (let i = 0; i <= n; i++) {
      const a = ((cs[k][2] + (90 * i) / n) * Math.PI) / 180;
      o.push([cs[k][0] + Math.cos(a) * r, cs[k][1] + Math.sin(a) * r]);
    }
  }
  return o;
}

const SCR = roundPts(SX0, SY0, SX1, SY1, 9, 5);
const SCR_FRAME = roundPts(SX0 - 3, SY0 - 3, SX1 + 3, SY1 + 3, 12, 5);
const BEZEL = [[-41, -44], [34, -44], [34, 38], [-41, 38], [-46, 33], [-46, -39]];
const TOP = [[-41, -44], [34, -44], [44, -50], [-31, -50]];
const SIDE = [[34, -44], [44, -50], [44, 24], [34, 38]];
const FOOT = [[-34, 41.5], [26, 41.5], [34, 46.5], [-42, 46.5]];
const CRACKS = [
  [[26, -37], [18, -31], [21, -26], [15, -21], [17, -17]],
  [[21, -26], [26, -23]],
  [[15, -21], [9, -22]],
];

function tracePoly(g, pts) {
  g.beginPath();
  g.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
  g.closePath();
}

// pose: {
//   expr, prevExpr?, mix?        face to show and, while cross-fading, the face it comes from + how much of `expr`
//   squash, shakeX, shakeY, rot  body deformation (squash keeps volume; rot is about the feet)
//   feed (0..1)                  single shot tell: the mouth opens and glows, energy converges on it
//   burst (0..1)                 double shot tell: ghost images, glitch tearing, two glowing dots, vents blink
//   repair (0..1)                repair progress: green bar and green tint on the glass
//   tint {color, alpha}, glowColor, glow
//   eyeLook {x, y}, eyeOpen, lcd, sweat (0..1), smoke (0..1), t
// }
function normPose(o) {
  const p = o || {};
  const look = p.eyeLook || {};
  const expr = EXPRESSIONS.includes(p.expr) ? p.expr : 'idle';
  const prevExpr = EXPRESSIONS.includes(p.prevExpr) ? p.prevExpr : expr;
  return {
    expr,
    prevExpr,
    mix: Number.isFinite(p.mix) ? clamp01(p.mix) : 1,
    squash: p.squash > 0 ? p.squash : 1,
    shakeX: Number(p.shakeX) || 0,
    shakeY: Number(p.shakeY) || 0,
    feed: Number.isFinite(p.feed) ? clamp01(p.feed) : 0,
    burst: Number.isFinite(p.burst) ? clamp01(p.burst) : 0,
    repair: Number.isFinite(p.repair) ? clamp01(p.repair) : 0,
    tint: p.tint || null,
    glowColor: p.glowColor || null,
    eyeLook: { x: Math.max(-1, Math.min(1, Number(look.x) || 0)), y: Math.max(-1, Math.min(1, Number(look.y) || 0)) },
    t: Number(p.t) || 0,
    glow: p.glow == null ? 1 : Math.max(0, Number(p.glow) || 0),
    lcd: p.lcd == null ? null : String(p.lcd),
    eyeOpen: p.eyeOpen == null ? 1 : clamp01(Number(p.eyeOpen) || 0),
    rot: Number(p.rot) || 0,
    sweat: Number.isFinite(p.sweat) ? clamp01(p.sweat) : 0,
    smoke: Number.isFinite(p.smoke) ? clamp01(p.smoke) : 0,
  };
}

export function drawMonitor(g, x, y, size, pose) {
  const p = normPose(pose);
  const s = (Number(size) > 0 ? Number(size) : 100) / 100;
  const t = p.t;
  const enr = p.expr === 'enraged';
  const bobF = enr ? 9 : p.expr === 'dizzy' ? 1.6 : p.expr === 'panic' ? 7 : 2.0;
  const bobA = p.expr === 'defeated' ? 0 : enr ? 0.03 : p.expr === 'panic' ? 0.02 : 0.01;
  const sq = Math.max(0.3, p.squash * (1 + Math.sin(t * bobF) * bobA));
  g.save();
  g.translate((Number(x) || 0) + p.shakeX, (Number(y) || 0) + p.shakeY + BASE * s);
  if (p.rot) g.rotate(p.rot);
  g.scale(s / sq, s * sq); // volume kept: x compensates y
  g.translate(0, -BASE);
  if (p.glowColor && p.glow > 0.001) drawAura(g, p.glowColor, p.glow, t);
  drawParts(g, p, s, t);
  g.restore();
}

function drawAura(g, color, k, t) {
  const pulse = 0.88 + 0.12 * Math.sin(t * 9);
  const R = 108 * (0.7 + 0.3 * Math.min(1, k)) * pulse;
  const grd = g.createRadialGradient(-4, -2, 8, -4, -2, R);
  grd.addColorStop(0, withAlpha(color, 0.7 * Math.min(1, k)));
  grd.addColorStop(0.5, withAlpha(color, 0.26 * Math.min(1, k)));
  grd.addColorStop(1, withAlpha(color, 0));
  g.save();
  g.globalCompositeOperation = 'lighter';
  g.fillStyle = grd;
  g.fillRect(-4 - R, -2 - R, 2 * R, 2 * R);
  g.restore();
}

function blinkAt(t, period, dur, phase) {
  const m = fract((t + phase) / period) * period;
  if (m < period - dur) return 0;
  return Math.sin(((m - (period - dur)) / dur) * Math.PI);
}

function drawParts(g, p, s, t) {
  const ex = p.expr;
  drawFoot(g);
  drawHousing(g, p, t);
  drawBezel(g, ex, t);
  drawScreen(g, p, s, t);
  drawTint(g, p.tint);
  const smoke = Math.max(ex === 'enraged' ? 1 : ex === 'defeated' ? 0.4 : 0, p.smoke) * (ex === p.prevExpr ? 1 : Math.max(0.35, p.mix));
  if (smoke > 0.01) drawSmoke(g, t, smoke);
  if (ex === 'defeated') drawSparks(g, t * p.mix);
  if (ex === 'dizzy') drawStars(g, t);
  if (p.sweat > 0.02 || ex === 'panic') drawSweat(g, t, Math.max(p.sweat, ex === 'panic' ? 1 : 0));
}

// ---- body ----

function drawFoot(g) {
  // swivel base and neck
  px(g, OUT, -17, 36, 24, 8);
  px(g, BEIGE_LO, -14, 36, 18, 5);
  poly(g, FOOT, BEIGE, OUT, 3);
  px(g, BEIGE_HI, -30, 43.5, 52, 1.5);
}

function drawHousing(g, p, t) {
  const bb = p.burst;
  // right side of the tube housing, in shade
  poly(g, SIDE, BEIGE_LO, OUT, 3);
  // vents on the side
  g.lineCap = 'butt';
  for (let pass = 0; pass < 2; pass++) {
    g.beginPath();
    for (let k = pass; k < 7; k += 2) {
      const yy = -32 + k * 7.5;
      g.moveTo(36.5, yy);
      g.lineTo(41.5, yy - 2.6);
    }
    g.lineWidth = 2;
    g.strokeStyle = bb > 0.02 && (Math.sin(t * 16) > 0) === (pass === 0) ? '#ff9a30' : OUT;
    g.stroke();
  }
  // top face with vent slots
  poly(g, TOP, BEIGE_HI, OUT, 3);
  for (let k = 0; k < 6; k++) {
    const hot = bb > 0.02 && (Math.sin(t * 16) > 0) === (k % 2 === 0);
    px(g, hot ? '#ff9a30' : OUT, -24 + k * 9, -48.5, 6, 2);
  }
}

function ledColor(ex, t) {
  if (ex === 'focus') return '#f8d800';
  if (ex === 'angry') return '#ff3030';
  if (ex === 'charging') return Math.sin(t * 16) > 0 ? '#c070ff' : '#5a2a90';
  if (ex === 'open') return '#ffd040';
  if (ex === 'hurt') return '#ffffff';
  if (ex === 'dizzy') return Math.sin(t * 6) > 0 ? '#ff8030' : '#30a0ff';
  if (ex === 'enraged') return Math.sin(t * 22) > 0 ? '#ff2000' : '#601000';
  if (ex === 'defeated') return '#333340';
  if (ex === 'smug') return '#c0ff40';
  if (ex === 'panic') return Math.sin(t * 28) > 0 ? '#ffaa00' : '#703000';
  return '#28c840';
}

function drawBezel(g, ex, t) {
  poly(g, BEZEL, BEIGE, OUT, 3);
  px(g, BEIGE_HI, -41, -41, 72, 2);
  px(g, BEIGE_HI, -43, -36, 2, 66);
  px(g, BEIGE_LO, -41, 35, 72, 2);
  px(g, BEIGE_LO, 31, -41, 2, 76);
  // rivets
  px(g, BEIGE_LO, -39, -39, 2, 2);
  px(g, BEIGE_LO, 28, -39, 2, 2);
  // chin: badge, two buttons, power LED
  px(g, OUT, -40, 32, 16, 4);
  px(g, GREY_LO, -39, 33, 14, 2);
  px(g, OUT, 0, 32, 9, 5);
  px(g, BEIGE_LO, 1, 33, 7, 2);
  px(g, OUT, 11, 32, 9, 5);
  px(g, BEIGE_LO, 12, 33, 7, 2);
  px(g, OUT, 22, 31.5, 7, 5.5);
  px(g, ledColor(ex, t), 23, 32.5, 5, 3.5);
}

// ---- screen ----

function drawScreen(g, p, s, t) {
  const ex = p.expr;
  poly(g, SCR_FRAME, BEIGE_LO, OUT, 3);
  g.save();
  tracePoly(g, SCR);
  g.clip();
  px(g, DARK, SX0, SY0, SW, SH);
  // Face: cross-fade from the previous expression (opaque) to the new one (growing alpha).
  if (p.mix < 0.999 && p.prevExpr !== ex) drawFace(g, p, p.prevExpr, 1, s, t);
  drawFace(g, p, ex, p.mix, s, t);
  drawEmitter(g, p, t);
  if (p.burst > 0.02) drawGlitch(g, p.burst, t);
  if (p.repair > 0.001) drawRepair(g, p.repair, t);
  drawGlass(g, t);
  g.restore();
  tracePoly(g, SCR);
  g.lineWidth = 2;
  g.lineJoin = 'round';
  g.strokeStyle = OUT;
  g.stroke();
}

function drawFace(g, p, ex, alpha, s, t) {
  if (alpha <= 0.004) return;
  const F = FACE[ex] || FACE.idle;
  const flick = ex === 'enraged' ? Math.sin(t * 20) > 0.3 : ex === 'panic' ? Math.sin(t * 18) > 0 : false;
  C.a = alpha;
  C.fg = F.fg;
  C.bg = flick && F.bg2 ? F.bg2 : F.bg;
  C.s = s;
  g.save();
  g.globalAlpha = alpha;
  px(g, C.bg, SX0, SY0, SW, SH);
  const b = p.burst;
  const dz = ex === 'dizzy';
  g.save();
  if (dz) {
    // vertical hold lost: the picture rolls past, with a black bar at the seam
    const cyc = fract(t * 0.45);
    const e = cyc < 0.5 ? 0 : (cyc - 0.5) / 0.5;
    const off = (e * e * (3 - 2 * e)) * (SH + 6);
    g.translate(Math.sin(t * 21) * 1.2, off);
    drawPass(g, p, ex, t, b);
    g.translate(0, -(SH + 6));
    drawPass(g, p, ex, t, b);
    g.restore();
    g.save();
    if (off > 0.5) {
      px(g, 'rgba(0,0,0,0.85)', SX0, SY0 + off - 6, SW, 6);
      px(g, F.fg, SX0, SY0 + off - 6.8, SW, 0.8);
    }
  } else {
    drawPass(g, p, ex, t, b);
  }
  g.restore();
  // face-specific overlays
  g.globalAlpha = alpha;
  if (ex === 'focus') drawReticle(g, t);
  else if (ex === 'hurt') drawStatic(g, t);
  else if (ex === 'enraged') drawCracks(g);
  drawCaption(g, p, ex, s);
  g.restore();
}

// One pass of the face. With a burst tell it is drawn as two chromatic ghosts and as horizontal bands torn sideways.
function drawPass(g, p, ex, t, b) {
  const a = C.a;
  const fg = C.fg;
  if (b > 0.02) {
    const d = 2 + 5 * b;
    g.save();
    g.globalCompositeOperation = 'lighter';
    C.a = a * (0.3 + 0.35 * b);
    C.fg = '#ff3a7a';
    g.save(); g.translate(-d, 0.6); drawContent(g, p, ex, t); g.restore();
    C.fg = '#3ad0ff';
    g.save(); g.translate(d, -0.6); drawContent(g, p, ex, t); g.restore();
    g.restore();
    C.a = a;
    C.fg = fg;
    const step = Math.floor(t * 15);
    for (let i = 0; i < 4; i++) {
      const y0 = SY0 + i * 16;
      const dx = (hash(step + i * 13.7) - 0.5) * 2 * 8 * b;
      g.save();
      g.beginPath();
      g.rect(SX0, y0, SW, 16);
      g.clip();
      g.translate(dx, 0);
      drawContent(g, p, ex, t);
      g.restore();
    }
    return;
  }
  drawContent(g, p, ex, t);
}

// ---- face content ----

const EYE = {
  idle: { w: 20, h: 22, lid: 0, slant: 0, pr: 6 },
  focus: { w: 20, h: 18, lid: 0.3, slant: 0.12, pr: 4.5 },
  angry: { w: 20, h: 20, lid: 0.3, slant: 0.6, pr: 5.5, iris: '#c01010' },
  charging: { w: 20, h: 19, lid: 0.35, slant: 0.2, pr: 5, pulse: true },
  open: { w: 22, h: 26, lid: 0, slant: 0, pr: 3.2 },
  hurt: { w: 20, h: 22, chev: true },
  dizzy: { w: 21, h: 21, lid: 0, slant: 0, spiral: true },
  enraged: { w: 22, h: 20, lid: 0.3, slant: 0.5, pr: 7.5, slit: true, iris: '#e01808' },
  defeated: { w: 16, h: 16, lid: 0, slant: 0, pr: 3 },
  smug: { w: 20, h: 16, lid: 0.5, slant: -0.12, pr: 5 },
  panic: { w: 22, h: 27, lid: 0, slant: -0.1, pr: 2.6, jit: true },
};

const BROW = {
  focus: { raise: 0, slope: 0.12, len: 20, th: 3 },
  angry: { raise: -1, slope: 0.55, len: 22, th: 4 },
  charging: { raise: -1, slope: 0.3, len: 20, th: 3 },
  open: { raise: 3, slope: -0.08, len: 18, th: 3 },
  hurt: { raise: 3, slope: -0.5, len: 18, th: 3 },
  dizzy: { raise: 1, slope: 0.25, len: 18, th: 3, flip: true },
  enraged: { raise: -2, slope: 0.8, len: 24, th: 5 },
  smug: { raise: 3, slope: -0.18, len: 20, th: 3 },
  panic: { raise: 3, slope: -0.55, len: 18, th: 3 },
};

// Strokes the current path as phosphor: a soft halo and a bright core.
function glow(g, lw) {
  g.lineJoin = 'round';
  g.lineCap = 'round';
  g.strokeStyle = C.fg;
  g.globalAlpha = C.a * 0.3;
  g.lineWidth = lw + 4;
  g.stroke();
  g.globalAlpha = C.a;
  g.lineWidth = lw;
  g.stroke();
}

function octPath(g, cx, cy, hw, hh) {
  const c = Math.min(hw, hh) * 0.4;
  g.beginPath();
  g.moveTo(cx - hw + c, cy - hh);
  g.lineTo(cx + hw - c, cy - hh);
  g.lineTo(cx + hw, cy - hh + c);
  g.lineTo(cx + hw, cy + hh - c);
  g.lineTo(cx + hw - c, cy + hh);
  g.lineTo(cx - hw + c, cy + hh);
  g.lineTo(cx - hw, cy + hh - c);
  g.lineTo(cx - hw, cy - hh + c);
  g.closePath();
}

function drawContent(g, p, ex, t) {
  g.globalAlpha = C.a;
  if (ex === 'defeated') { drawDead(g, p); return; }
  const calm = ex === 'idle' || ex === 'focus' || ex === 'smug';
  const blink = calm ? Math.max(blinkAt(t, 3.4, 0.15, 0), blinkAt(t, 10.2, 0.12, 0.3)) : 0;
  const open = p.eyeOpen;
  const tremor = ex === 'angry' ? Math.sin(t * 45) * 0.5 : ex === 'enraged' ? Math.sin(t * 60) * 1 : ex === 'panic' ? Math.sin(t * 52) * 0.8 : 0;
  g.save();
  g.translate(tremor, 0);
  drawEye(g, EX0, EY, -1, ex, p.eyeLook, t, open, blink);
  drawEye(g, EX1, EY, 1, ex, p.eyeLook, t, open, blink);
  if (open > 0.5) {
    drawBrow(g, EX0, EY, -1, ex);
    drawBrow(g, EX1, EY, 1, ex);
  }
  g.save();
  g.translate(MX, MY);
  drawMouth(g, ex, t);
  g.restore();
  if (ex === 'panic') {
    // a big flashing "!" between the eyes
    if (Math.sin(t * 17) > -0.3) {
      g.fillStyle = C.fg;
      g.fillRect(-7.5, -24, 3, 14);
      g.fillRect(-7.5, -6, 3, 3);
    }
  } else if (ex === 'charging') {
    // plasma specks rising up the glass
    g.fillStyle = C.fg;
    g.globalAlpha = C.a * 0.7;
    for (let i = 0; i < 10; i++) {
      const x = SX0 + 3 + hash(i * 3.7) * (SW - 6);
      const y = SY1 - fract(hash(i + 2) + (t * (8 + hash(i + 5) * 14)) / SH) * SH;
      const z = 1 + hash(i + 9) * 1.6;
      g.fillRect(x, y, z, z);
    }
    g.globalAlpha = C.a;
  } else if (ex === 'open') {
    // pulsing rings out of the open mouth
    for (let k = 0; k < 2; k++) {
      const ph = fract(t * 1.3 + k * 0.5);
      g.beginPath();
      g.ellipse(MX, MY, 8 + ph * 18, 6.5 + ph * 12, 0, 0, Math.PI * 2);
      g.globalAlpha = C.a * (1 - ph) * 0.7;
      g.lineWidth = 1.6;
      g.strokeStyle = C.fg;
      g.stroke();
    }
    g.globalAlpha = C.a;
  } else if (ex === 'smug') {
    // a glint of self-satisfaction
    const k = Math.pow(Math.max(0, Math.sin(t * 1.9)), 10);
    if (k > 0.05) {
      g.fillStyle = '#ffffff';
      g.globalAlpha = C.a * k;
      g.fillRect(14.5, -29, 1.6, 9 * k + 1);
      g.fillRect(14.5 - 4 * k, -25.2, 9 * k + 1, 1.6);
    }
    g.globalAlpha = C.a;
  }
  g.restore();
}

function drawEye(g, cx, cy, side, ex, look, t, openAmt, blink) {
  const e = EYE[ex] || EYE.idle;
  const hw = e.w / 2;
  const hh = e.h / 2;
  const bl = Math.max(blink, 1 - openAmt);
  if (bl > 0.9) {
    g.beginPath();
    g.moveTo(cx - hw, cy);
    g.lineTo(cx + hw, cy);
    glow(g, 2.5);
    return;
  }
  if (e.chev) {
    // squeezed shut: > <
    const j = Math.sin(t * 60) * 1.1;
    g.beginPath();
    g.moveTo(cx - side * 6 + j, cy - 8);
    g.lineTo(cx + side * 6 + j, cy);
    g.lineTo(cx - side * 6 + j, cy + 8);
    glow(g, 3.5);
    return;
  }
  octPath(g, cx, cy, hw, hh);
  g.strokeStyle = C.fg;
  g.globalAlpha = C.a * 0.28;
  g.lineWidth = 6;
  g.stroke();
  g.globalAlpha = C.a;
  g.fillStyle = C.fg;
  g.fill();
  g.save();
  octPath(g, cx, cy, hw, hh);
  g.clip();
  if (e.spiral) {
    g.beginPath();
    for (let a = 0; a <= Math.PI * 5; a += 0.3) {
      const r = (a / (Math.PI * 5)) * hh * 0.92;
      const ang = a * side + t * 5 * side;
      const X = cx + Math.cos(ang) * r;
      const Y = cy + Math.sin(ang) * r;
      if (a === 0) g.moveTo(X, Y); else g.lineTo(X, Y);
    }
    g.lineWidth = 1.8;
    g.lineJoin = 'round';
    g.strokeStyle = C.bg;
    g.stroke();
  } else {
    const jit = e.jit ? Math.sin(t * 43 + side) * 2.2 : 0;
    const jitY = e.jit ? Math.cos(t * 37 + side) * 1.8 : 0;
    const pr = e.pr * (e.pulse ? 0.85 + 0.15 * Math.sin(t * 14) : 1);
    const ix = cx + look.x * (hw - pr - 1.5) + jit;
    const iy = cy + look.y * (hh - pr - 1.5) + e.lid * 2 + jitY;
    disc(g, ix, iy, pr, e.iris || DARK, null);
    if (e.slit) px(g, DARK, ix - 1.2, iy - 6.5, 2.4, 13);
    else if (e.iris) disc(g, ix, iy, pr * 0.5, DARK, null);
    px(g, '#ffffff', ix - pr * 0.45, iy - pr * 0.55, 2, 2);
  }
  // upper lid (also drives the blink and the slant), painted in the screen colour
  const topCut = lerp(e.lid, 1, bl) * e.h;
  if (topCut > 0.2 || e.slant) {
    const outerX = cx + side * (hw + 2);
    const innerX = cx - side * (hw + 2);
    const yCut = cy - hh + topCut;
    const yOuter = yCut - e.slant * e.h * 0.6;
    const yInner = yCut + e.slant * e.h * 0.6;
    g.beginPath();
    g.moveTo(outerX, cy - hh - 4);
    g.lineTo(innerX, cy - hh - 4);
    g.lineTo(innerX, yInner);
    g.lineTo(outerX, yOuter);
    g.closePath();
    g.fillStyle = C.bg;
    g.fill();
  }
  g.restore();
  g.globalAlpha = C.a;
}

function drawBrow(g, cx, cy, side, ex) {
  const b = BROW[ex];
  if (!b) return;
  const e = EYE[ex] || EYE.idle;
  const by = cy - e.h / 2 - 4 - b.raise;
  const slope = b.flip ? b.slope * -side : b.slope;
  const ox = cx + (side * b.len) / 2;
  const ix = cx - (side * b.len) / 2;
  const oy = by - (slope * b.len) / 2;
  const iy = by + (slope * b.len) / 2;
  poly(g, [[ox, oy], [ix, iy], [ix, iy + b.th], [ox, oy + b.th]], C.fg, null);
}

// Triangles hanging from the line y (depth > 0 down, < 0 up), n of them across x0..x1.
function teeth(g, x0, x1, y, depth, n) {
  const w = (x1 - x0) / n;
  g.beginPath();
  for (let i = 0; i < n; i++) {
    const a = x0 + i * w;
    g.moveTo(a, y);
    g.lineTo(a + w, y);
    g.lineTo(a + w / 2, y + depth);
  }
  g.fillStyle = C.fg;
  g.fill();
}

// The mouth, drawn around the local origin (= the emitter at (-11, 15) of the screen).
function drawMouth(g, ex, t) {
  g.globalAlpha = C.a;
  if (ex === 'angry' || ex === 'enraged') {
    const big = ex === 'enraged';
    const hw = big ? 17 : 14;
    const top = big ? -7 : -6;
    const bot = big ? 4 : 3;
    px(g, DARK, -hw, top, hw * 2, bot - top);
    g.beginPath();
    g.rect(-hw, top, hw * 2, bot - top);
    glow(g, 1.8);
    const n = big ? 6 : 5;
    teeth(g, -hw, hw, top, big ? 5 : 3.5, n);
    teeth(g, -hw + hw / n, hw - hw / n, bot, big ? -4 : -3, n - 1);
    return;
  }
  if (ex === 'charging') {
    g.beginPath();
    for (let x = -15; x <= 15; x += 3) {
      const u = x / 15;
      const y = -2 - 3 * u * u;
      if (x === -15) g.moveTo(x, y); else g.lineTo(x, y);
    }
    for (let x = 15; x >= -15; x -= 3) {
      const u = x / 15;
      g.lineTo(x, 3 - 4 * u * u);
    }
    g.closePath();
    g.fillStyle = DARK;
    g.fill();
    g.globalAlpha = C.a * (0.25 + 0.2 * Math.sin(t * 14));
    g.fillStyle = C.fg;
    g.fill();
    g.globalAlpha = C.a;
    glow(g, 2);
    g.beginPath();
    for (let x = -10; x <= 10; x += 5) {
      const u = x / 15;
      g.moveTo(x, -2 - 3 * u * u);
      g.lineTo(x, 3 - 4 * u * u);
    }
    g.lineWidth = 1.2;
    g.strokeStyle = C.fg;
    g.stroke();
    return;
  }
  if (ex === 'open') {
    octPath(g, 0, -0.5, 8, 6);
    g.fillStyle = DARK;
    g.fill();
    glow(g, 2.5);
    return;
  }
  if (ex === 'hurt') {
    // jagged grimace
    g.beginPath();
    for (let i = 0; i <= 8; i++) {
      const x = -16 + i * 4;
      const y = (i % 2 ? 3.5 : -3.5) + Math.sin(t * 50 + i) * 0.8;
      if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
    }
    glow(g, 3);
    return;
  }
  if (ex === 'dizzy') {
    g.beginPath();
    for (let x = -15; x <= 15; x += 3) {
      const y = Math.sin(x * 0.4 + t * 4) * 3;
      if (x === -15) g.moveTo(x, y); else g.lineTo(x, y);
    }
    glow(g, 3);
    return;
  }
  if (ex === 'smug') {
    // lopsided smirk with a little fang
    g.beginPath();
    for (let x = -12; x <= 12; x += 3) {
      const u = x / 12;
      const y = 0.5 + 2.5 * u * u - 3 * u;
      if (x === -12) g.moveTo(x, y + 2); else g.lineTo(x, y);
    }
    glow(g, 3);
    poly(g, [[5, -0.4], [9, -0.9], [7.5, 3.6]], C.fg, null);
    return;
  }
  if (ex === 'panic') {
    // chattering slot with jittering teeth
    const shake = Math.sin(t * 50) * 1.4;
    px(g, DARK, -14, -6, 28, 10);
    g.beginPath();
    g.rect(-14, -6, 28, 10);
    glow(g, 1.8);
    teeth(g, -13.5 + shake, 13.5 + shake, -6, 4, 5);
    px(g, C.fg, -5 + shake * 0.5, 1.5, 10, 2);
    return;
  }
  if (ex === 'focus') {
    g.beginPath();
    g.moveTo(-7, 0);
    g.lineTo(7, 0);
    g.moveTo(-7, -2.5);
    g.lineTo(-7, 2.5);
    g.moveTo(7, -2.5);
    g.lineTo(7, 2.5);
    glow(g, 2.5);
    return;
  }
  // idle: a small content smile
  const br = 1 + 0.06 * Math.sin(t * 2);
  g.beginPath();
  for (let x = -10; x <= 10; x += 2.5) {
    const u = x / 10;
    const y = (-2.5 + 4.5 * (1 - u * u)) * br;
    if (x === -10) g.moveTo(x, y); else g.lineTo(x, y);
  }
  glow(g, 3);
}

// Screen off: the picture collapses into a line and a dot (driven by `mix` while the face is arriving).
function drawDead(g, p) {
  const k = p.prevExpr !== 'defeated' && p.mix < 1 ? p.mix : 1;
  const e = 1 - (1 - k) * (1 - k);
  const hl = 33 * (1 - e) * (1 - e);
  const t = p.t;
  const flick = 0.8 + 0.2 * Math.sin(t * 3.1) * Math.sin(t * 7.3);
  g.fillStyle = C.fg;
  if (hl > 0.6) {
    g.globalAlpha = C.a * (1 - e * 0.6);
    g.fillRect(SCX - hl, SCY - 0.8, hl * 2, 1.6);
  }
  const r = 1.7 + 3.4 * (1 - e);
  g.globalAlpha = C.a * 0.25 * flick;
  disc(g, SCX, SCY, r * 2.8, C.fg, null);
  g.globalAlpha = C.a * flick;
  disc(g, SCX, SCY, r, C.fg, null);
  g.globalAlpha = C.a;
}

function drawReticle(g, t) {
  // targeting brackets at the corners and a scanning line
  g.globalAlpha = C.a * 0.65;
  g.beginPath();
  const x0 = SX0 + 6;
  const x1 = SX1 - 6;
  const y0 = SY0 + 6;
  const y1 = CAP_Y - 4;
  g.moveTo(x0, y0 + 6); g.lineTo(x0, y0); g.lineTo(x0 + 6, y0);
  g.moveTo(x1 - 6, y0); g.lineTo(x1, y0); g.lineTo(x1, y0 + 6);
  g.moveTo(x0, y1 - 6); g.lineTo(x0, y1); g.lineTo(x0 + 6, y1);
  g.moveTo(x1 - 6, y1); g.lineTo(x1, y1); g.lineTo(x1, y1 - 6);
  g.lineWidth = 1.6;
  g.lineJoin = 'miter';
  g.strokeStyle = C.fg;
  g.stroke();
  const sy = y0 + (0.5 + 0.5 * Math.sin(t * 3)) * (y1 - y0);
  g.globalAlpha = C.a * 0.35;
  g.fillStyle = C.fg;
  g.fillRect(x0, sy, x1 - x0, 1.2);
  g.globalAlpha = C.a;
}

function drawStatic(g, t) {
  const k = Math.floor(t * 22);
  g.fillStyle = '#ffffff';
  for (let i = 0; i < 8; i++) {
    const y = SY0 + hash(k * 1.7 + i * 5.3) * (SH - 6);
    const h = 1.5 + hash(k + i * 2.1) * 5;
    const x = SX0 + hash(k * 0.9 + i) * 24;
    const w = 20 + hash(k + i * 7) * 44;
    g.globalAlpha = C.a * (0.25 + 0.5 * hash(k * 2.3 + i * 1.3));
    g.fillRect(x, y, w, h);
  }
  g.globalAlpha = C.a * 0.8;
  for (let i = 0; i < 26; i++) {
    g.fillRect(SX0 + hash(k + i * 3.3) * SW, SY0 + hash(k * 1.3 + i * 1.9) * SH, 2, 1.2);
  }
  g.globalAlpha = C.a;
}

function drawCracks(g) {
  g.lineJoin = 'round';
  g.lineCap = 'round';
  for (let pass = 0; pass < 2; pass++) {
    g.beginPath();
    for (let i = 0; i < CRACKS.length; i++) {
      const c = CRACKS[i];
      g.moveTo(c[0][0], c[0][1]);
      for (let j = 1; j < c.length; j++) g.lineTo(c[j][0], c[j][1]);
    }
    g.strokeStyle = pass ? '#ffe8e0' : OUT;
    g.lineWidth = pass ? 1.1 : 3;
    g.globalAlpha = C.a;
    g.stroke();
  }
}

function drawCaption(g, p, ex, s) {
  const str = p.lcd !== null ? p.lcd : MONITOR_LCD_DEFAULT[ex];
  if (!str) return;
  g.globalAlpha = C.a;
  g.fillStyle = 'rgba(0,0,0,0.62)';
  g.fillRect(SX0, CAP_Y, SW, SY1 - CAP_Y);
  g.globalAlpha = C.a * 0.5;
  g.fillStyle = C.fg;
  g.fillRect(SX0, CAP_Y, SW, 0.8);
  g.globalAlpha = C.a;
  g.font = `bold ${Math.min(9, Math.max(7, 13 / (s > 0 ? s : 1)))}px "Courier New",Consolas,monospace`;
  g.fillStyle = C.fg;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(str, SCX, CAP_Y + 4.6, 56);
}

// ---- overlays on the glass ----

// The attack tell: an emitter opening at the mouth. `feed` = one orb with energy converging on it,
// `burst` = two separate dots (gold and pink) pulsing in turn.
function drawEmitter(g, p, t) {
  const feed = p.feed;
  const bst = p.burst;
  const open = Math.max(feed, bst * 0.7);
  if (open < 0.02) return;
  const bk = bst > 0.02 ? clamp01(bst * 2.5) : 0;
  const col = bk > 0.5 ? '#ffb040' : '#8ff8ff';
  g.save();
  g.translate(MX, MY);
  g.globalAlpha = 1;
  // the port: a dark slot that widens, with a hot core
  const rx = 2.5 + 11 * open;
  const ry = 1.5 + 4.5 * open;
  g.beginPath();
  g.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
  g.fillStyle = DARK;
  g.fill();
  g.lineWidth = 1.6;
  g.strokeStyle = col;
  g.stroke();
  if (bk < 0.99) {
    g.beginPath();
    g.ellipse(0, 0, (0.6 + 0.7 * rx * feed) * (1 - bk) + 0.01, (0.5 + 0.6 * ry * feed) * (1 - bk) + 0.01, 0, 0, Math.PI * 2);
    g.fillStyle = '#ffffff';
    g.fill();
  }
  if (feed > 0.05 && bk < 0.5) {
    // energy streaming in from around the mouth
    g.beginPath();
    for (let i = 0; i < 6; i++) {
      const ph = fract(t * 3.2 + i / 6);
      const r0 = 7 + (1 - ph) * 24;
      const a = i * 1.0472 + 0.4;
      g.moveTo(Math.cos(a) * r0, Math.sin(a) * r0 * 0.8);
      g.lineTo(Math.cos(a) * (r0 - 5), Math.sin(a) * (r0 - 5) * 0.8);
    }
    g.lineWidth = 1.8;
    g.lineCap = 'round';
    g.globalAlpha = feed * 0.9;
    g.strokeStyle = col;
    g.stroke();
    g.globalAlpha = 1;
  }
  if (bk > 0.01) {
    const sep = 4 + 4.5 * bk;
    const r = 1.8 + 2.8 * bst;
    const a1 = 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(t * 16));
    const a2 = 0.45 + 0.55 * (0.5 + 0.5 * Math.cos(t * 16));
    g.globalAlpha = a1;
    disc(g, -sep, 0, r, '#ffe070', '#ff9a30', 1.2);
    g.globalAlpha = a2;
    disc(g, sep, 0, r, '#ff9ae6', '#ff3a9a', 1.2);
    g.globalAlpha = 1;
  }
  // additive bloom over everything, plus a horizontal lens streak when it is nearly ready
  const R = 12 + 26 * open;
  const gr = g.createRadialGradient(0, 0, 1, 0, 0, R);
  gr.addColorStop(0, withAlpha(col, 0.95 * open));
  gr.addColorStop(0.45, withAlpha(col, 0.38 * open));
  gr.addColorStop(1, withAlpha(col, 0));
  g.globalCompositeOperation = 'lighter';
  g.fillStyle = gr;
  g.fillRect(-R, -R, 2 * R, 2 * R);
  if (open > 0.55) {
    g.globalAlpha = (open - 0.55) * 1.8;
    g.fillRect(-R * 1.3, -0.7, R * 2.6, 1.4);
  }
  g.restore();
}

// Glitch tearing on top of everything while the double shot charges.
function drawGlitch(g, b, t) {
  const k = Math.floor(t * 20);
  g.fillStyle = '#ffd0ff';
  for (let i = 0; i < 3; i++) {
    if (hash(k + i * 9.1) > 0.35 + 0.6 * b) continue;
    const y = SY0 + hash(k * 1.3 + i * 4.7) * (CAP_Y - SY0);
    const x = SX0 + hash(k * 0.7 + i * 2.9) * 20;
    g.globalAlpha = 0.35 + 0.4 * b;
    g.fillRect(x, y, 22 + hash(k + i) * (SW - 22), 1 + hash(k * 2 + i) * 2);
  }
  g.globalAlpha = 1;
}

function drawRepair(g, repair, t) {
  const pulse = 0.5 + 0.5 * Math.sin(t * 5);
  g.globalAlpha = 0.2 + 0.12 * repair + 0.06 * pulse;
  g.fillStyle = '#30ff70';
  g.fillRect(SX0, SY0, SW, SH);
  g.globalAlpha = 1;
  px(g, OUT, -31, -36, 50, 9);
  px(g, '#0a2a10', -29.5, -34.5, 47, 6);
  px(g, '#38ff6a', -29.5, -34.5, 47 * repair, 6);
  px(g, 'rgba(255,255,255,0.45)', -29.5, -34.5, 47 * repair, 1.6);
}

// Scanlines, a slow rolling band, curved-glass shading and a reflection.
function drawGlass(g, t) {
  const off = fract(t * 0.25) * 3;
  g.fillStyle = 'rgba(0,0,0,0.2)';
  for (let y = SY0 - 3 + off; y < SY1; y += 3) g.fillRect(SX0, y, SW, 1.2);
  const by = SY0 - 12 + fract(t * 0.17) * (SH + 24);
  g.fillStyle = 'rgba(255,255,255,0.05)';
  g.fillRect(SX0, by, SW, 10);
  // inner edge shading (the glass curves away)
  tracePoly(g, SCR);
  g.lineJoin = 'round';
  g.lineWidth = 12;
  g.strokeStyle = 'rgba(0,0,0,0.18)';
  g.stroke();
  g.lineWidth = 5;
  g.strokeStyle = 'rgba(0,0,0,0.3)';
  g.stroke();
  // reflection
  g.beginPath();
  g.moveTo(SX0 + 3, SY0 + 17);
  g.lineTo(SX0 + 3, SY0 + 9);
  g.quadraticCurveTo(SX0 + 3, SY0 + 3, SX0 + 9, SY0 + 3);
  g.lineTo(SX0 + 21, SY0 + 3);
  g.lineCap = 'round';
  g.lineWidth = 2.4;
  g.strokeStyle = 'rgba(255,255,255,0.32)';
  g.stroke();
  g.fillStyle = 'rgba(255,255,255,0.25)';
  g.fillRect(SX0 + 2.2, SY0 + 21, 1.8, 2.4);
}

// ---- finishing touches ----

function drawTint(g, tint) {
  if (!tint || !(tint.alpha > 0)) return;
  const white = /^(#fff|#ffffff|white)$/i.test(tint.color || '');
  g.save();
  g.globalCompositeOperation = tint.mode || (white ? 'lighter' : 'source-over');
  g.globalAlpha = clamp01(tint.alpha);
  g.fillStyle = tint.color || '#ffffff';
  g.beginPath();
  for (const pts of [BEZEL, TOP, SIDE, FOOT]) {
    g.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
    g.closePath();
  }
  g.fill();
  g.restore();
}

function drawSmoke(g, t, amt) {
  g.save();
  for (let i = 0; i < 7; i++) {
    const ph = fract(t * 0.85 + i / 7);
    const x = -26 + i * 8 + Math.sin(t * 2 + i * 1.7) * 5 * ph;
    const y = -54 - ph * 70;
    const r = 5 + ph * 13;
    g.globalAlpha = (1 - ph) * 0.65 * amt * Math.min(1, ph * 10);
    disc(g, x, y, r, '#80808c', OUT, 2);
  }
  g.restore();
}

function drawSparks(g, t) {
  g.save();
  g.lineWidth = 2.5;
  g.lineCap = 'butt';
  for (let i = 0; i < 9; i++) {
    const ph = fract(t * 2.6 + hash(i));
    if (hash(Math.floor(t * 10) + i * 5) < 0.35) continue;
    const sx = hash(i + 3) < 0.5 ? -40 : 30;
    const sy = -34 + hash(i + 9) * 28;
    const a = -Math.PI / 2 + (hash(i + 1) - 0.5) * 2.8;
    g.globalAlpha = 1 - ph;
    g.strokeStyle = i % 2 ? '#fff6a0' : '#ffc020';
    g.beginPath();
    g.moveTo(sx + Math.cos(a) * ph * 14, sy + Math.sin(a) * ph * 14);
    g.lineTo(sx + Math.cos(a) * (ph * 14 + 7), sy + Math.sin(a) * (ph * 14 + 7));
    g.stroke();
  }
  g.restore();
}

function drawStars(g, t) {
  for (let i = 0; i < 3; i++) {
    const a = t * 3.2 + i * 2.094;
    const z = Math.sin(a);
    const x = -4 + Math.cos(a) * 34;
    const y = -60 + z * 7;
    const r = 3.6 + z * 1.1;
    poly(g, [[x, y - r * 1.6], [x + r * 0.45, y - r * 0.45], [x + r * 1.6, y], [x + r * 0.45, y + r * 0.45],
      [x, y + r * 1.6], [x - r * 0.45, y + r * 0.45], [x - r * 1.6, y], [x - r * 0.45, y - r * 0.45]], '#f8d800', OUT, 1.5);
  }
}

// Sweat drops flung off the top corners.
function drawSweat(g, t, amt) {
  g.save();
  for (let i = 0; i < 4; i++) {
    const side = i % 2 ? 1 : -1;
    const ph = fract(t * 1.7 + i * 0.27);
    const x = -6 + side * (40 + ph * 24);
    const y = -34 + ph * 26 + 46 * ph * ph;
    g.globalAlpha = Math.min(1, (1 - ph) * 1.6) * amt;
    disc(g, x, y, 3.6, '#8fdcff', OUT, 1.5);
    px(g, WHITE, x - 1.5, y - 2, 1.5, 1.5);
  }
  g.restore();
}

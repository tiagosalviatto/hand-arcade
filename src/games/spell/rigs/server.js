// The "Servidor Sombrio": stage 3 villain of the spell duel, a menacing 90s office server tower.
// Procedural canvas rig with the same signature and pose object as drawPrinter (../printer.js).
// Pure canvas drawing, importable in Node, driven only by the pose (`t` is the animation time).
//
// Seen from the front, slightly turned toward the player (left): a visible dark side panel on the right
// with a fan, a visor with two glowing eyes, an LCD strip, a column of status LEDs, drive bays and a
// ventilation grille that doubles as the MOUTH (the projectile emitter sits at local (-11, 15)).
//
// Local box: x -48..48, y -52..48 (top cap .. feet). `size` maps 100 local units, like the sprites.
import {
  FONT, OUT, BEIGE, BEIGE_HI, BEIGE_LO, GREY_LO,
  clamp01, lerp, fract, hash, withAlpha, easeOutCubic, px, box, poly, disc, star,
} from '../printer-util.js';
import { EXPRESSIONS } from '../printer.js';

const BASE = 48; // squash pivot: the feet line

// Palette: darker than the other villains, with beige trim so it still belongs to the same office.
const CHAR = '#3b3e4c';
const CHAR_HI = '#555a6e';
const CHAR_LO = '#2a2c37';
const CHAR_DK = '#23252f';
const VISOR = '#0b0c13';
const STEEL = '#5d6377';
const BROW_C = '#4a4f63';
const LED_OFF = '#1c1f29';
const GREEN = '#40ff78';
const MAGENTA = '#ff40d8';
const EMITTER_X = -11;
const EMITTER_Y = 15;

const LCD_DEFAULT = {
  idle: 'ROOT', focus: 'SCAN', angry: 'ERRO', charging: 'CARGA', open: 'ABERTO', hurt: 'AI!', dizzy: '???',
  enraged: 'FÚRIA', defeated: '404', smug: 'SUDO', panic: '!!!',
};

// [background, text]
const LCDC = {
  idle: ['#04221f', '#34f0d0'], focus: ['#2a2204', '#ffd23a'], angry: ['#2a0806', '#ff4a3a'],
  charging: ['#1a0a2e', '#c88cff'], open: ['#2a2204', '#ffe060'], hurt: ['#e8f8f6', '#06302d'],
  dizzy: ['#04221f', '#34f0d0'], enraged: ['#2a0000', '#ff3020'], defeated: ['#0000a8', '#ffffff'],
  smug: ['#04200c', '#6cff9c'], panic: ['#2a1600', '#ffaa30'],
};

// pose: {
//   expr, prevExpr?, mix?        face to show and, while cross-fading, the face it comes from + how much of `expr` (0..1)
//   squash, shakeX, shakeY, rot  body deformation (squash keeps volume; rot is about the feet)
//   feed (0..1)                  single-shot tell: the grille/mouth opens and glows
//   burst (0..1)                 double-shot tell: two drive bays slide open and two barrels charge
//   repair (0..1)                self-repair progress: green LED column fills bottom to top, green glow
//   tint {color, alpha}, glowColor, glow
//   eyeLook {x, y}, eyeOpen, lcd, sweat (0..1), smoke (0..1), t      (`tray` is ignored)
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

export function drawServer(g, x, y, size, pose) {
  const p = normPose(pose);
  const s = size / 100;
  const t = p.t;
  const enr = p.expr === 'enraged';
  const bobF = enr ? 9 : p.expr === 'dizzy' ? 1.6 : p.expr === 'panic' ? 7 : 1.7;
  const bobA = p.expr === 'defeated' ? 0 : enr ? 0.025 : p.expr === 'panic' ? 0.018 : 0.009;
  const sq = Math.max(0.3, p.squash * (1 + Math.sin(t * bobF) * bobA));
  g.save();
  g.translate(x + p.shakeX, y + p.shakeY + BASE * s);
  if (p.rot) g.rotate(p.rot);
  g.scale(s / sq, s * sq); // volume kept: x compensates y
  g.translate(0, -BASE);
  if (p.glowColor && p.glow > 0.001) drawAura(g, p.glowColor, p.glow, t);
  if (p.repair > 0.02) glowAt(g, 0, -2, 118, GREEN, 0.5 * p.repair * (0.8 + 0.2 * Math.sin(t * 6)));
  drawParts(g, p, s, t);
  g.restore();
}

// Soft additive glow, centre (x, y), radius r.
function glowAt(g, x, y, r, color, a) {
  if (!(a > 0.003) || !(r > 0)) return;
  const grd = g.createRadialGradient(x, y, 0, x, y, r);
  grd.addColorStop(0, withAlpha(color, a));
  grd.addColorStop(0.5, withAlpha(color, a * 0.38));
  grd.addColorStop(1, withAlpha(color, 0));
  g.save();
  g.globalCompositeOperation = 'lighter';
  g.fillStyle = grd;
  g.fillRect(x - r, y - r, 2 * r, 2 * r);
  g.restore();
}

function drawAura(g, color, k, t) {
  const pulse = 0.88 + 0.12 * Math.sin(t * 9);
  const R = 118 * (0.7 + 0.3 * Math.min(1, k)) * pulse;
  glowAt(g, 0, -2, R, color, 0.7 * Math.min(1, k));
}

function blinkAt(t, period, dur, phase) {
  const m = fract((t + phase) / period) * period;
  if (m < period - dur) return 0;
  return Math.sin(((m - (period - dur)) / dur) * Math.PI);
}

// Static outlines (module constants: nothing is allocated per frame for them).
const SIDE = [[30, -52], [44, -47], [44, 38], [30, 43]];
const SIDE_TOP = [[30, -52], [44, -47], [44, -43.5], [30, -48.5]];

function drawParts(g, p, s, t) {
  const ex = p.expr;
  // feet
  px(g, OUT, -40, 43, 16, 5);
  px(g, OUT, 16, 43, 18, 5);
  drawSide(g, p, t);
  drawFront(g);
  drawMouthBase(g, p, t);
  drawBays(g, p.burst, t);
  drawCables(g, p, t);
  // Face: cross-fade from the previous expression (opaque) to the new one (growing alpha).
  if (p.mix < 0.999 && p.prevExpr !== ex) drawFace(g, p, p.prevExpr, 1, t);
  drawFace(g, p, ex, p.mix, t);
  drawEmitterBloom(g, p, t);
  drawGlass(g);
  drawTint(g, p.tint);
  if (p.repair > 0.01) drawRepair(g, p.repair, t);
  const fx = ex === p.prevExpr ? 1 : Math.max(0.35, p.mix);
  const smoke = Math.max(ex === 'enraged' ? 1 : ex === 'defeated' ? 0.4 : 0, p.smoke) * fx;
  if (smoke > 0.01) drawSmoke(g, t, smoke);
  if (ex === 'defeated') drawSparks(g, t * p.mix);
  if (ex === 'hurt') drawBolts(g, t, fx);
  if (ex === 'dizzy') drawBits(g, t);
  if (p.sweat > 0.02 || ex === 'panic') drawSweat(g, t, Math.max(p.sweat, ex === 'panic' ? 1 : 0));
}

// ---------------------------------------------------------------- shell

const FAN_SPEED = {
  idle: 3, focus: 4, angry: 7, charging: 10, open: 2, hurt: 1, dizzy: 6, enraged: 20, defeated: 0.3, smug: 2, panic: 16,
};

function drawSide(g, p, t) {
  const ex = p.expr;
  poly(g, SIDE, CHAR_DK, OUT, 3);
  poly(g, SIDE_TOP, BEIGE_LO, null);
  // vent slits, converging a little toward the far edge
  g.save();
  g.lineWidth = 1.6;
  g.strokeStyle = '#14151c';
  g.beginPath();
  for (let j = 0; j < 4; j++) {
    const y = -38 + j * 4;
    g.moveTo(33, y);
    g.lineTo(41, y * 0.94 + 0.5);
  }
  g.stroke();
  g.restore();
  // side fan, compressed by the perspective
  const rep = p.repair > 0.02;
  const bladeC = rep ? GREEN : ex === 'enraged' ? '#ff5030' : '#7b8196';
  if (ex === 'enraged') glowAt(g, 37, 14, 15, '#ff2a10', 0.5);
  if (rep) glowAt(g, 37, 14, 15, GREEN, 0.45);
  g.save();
  g.beginPath();
  g.ellipse(37, 14, 4.8, 9, 0, 0, Math.PI * 2);
  g.fillStyle = '#101118';
  g.fill();
  g.lineWidth = 1.4;
  g.strokeStyle = STEEL;
  g.stroke();
  const a0 = t * (FAN_SPEED[ex] || 3) * (rep ? 2.5 : 1);
  g.lineWidth = 1.8;
  g.strokeStyle = bladeC;
  g.beginPath();
  for (let k = 0; k < 3; k++) {
    const a = a0 + k * 2.094;
    g.moveTo(37, 14);
    g.lineTo(37 + Math.cos(a) * 3.4, 14 + Math.sin(a) * 7.2);
  }
  g.stroke();
  g.restore();
  px(g, BEIGE_LO, 33, -26, 8, 4);
  px(g, OUT, 34.5, -25, 5, 1);
}

function drawFront(g) {
  box(g, -42, -52, 72, 95, CHAR, 3);
  // beige top cap
  px(g, BEIGE, -39, -49, 66, 4);
  px(g, BEIGE_HI, -39, -49, 66, 1);
  px(g, BEIGE_LO, -39, -46, 66, 1);
  px(g, OUT, -39, -45, 66, 1.5);
  // panel highlights and seams
  px(g, CHAR_HI, -39, -43.5, 1.5, 80);
  px(g, CHAR_LO, 27, -43.5, 1, 80);
  px(g, CHAR_LO, -39, -14, 66, 1);
  px(g, BEIGE_LO, -39, 38.5, 66, 1.5);
  for (const [rx, ry] of [[-38, -43], [25, -43], [-38, 35], [25, 35]]) px(g, BEIGE_LO, rx, ry, 2, 2);
  // visor
  px(g, OUT, -38, -43, 64, 28);
  px(g, VISOR, -35, -40, 58, 22);
  // LCD frame (the screen itself is part of the face)
  px(g, OUT, -38, -12, 48, 11);
  // floppy drive
  px(g, OUT, -38, 0, 48, 6);
  px(g, BEIGE, -36.5, 1.5, 45, 3);
  px(g, BEIGE_HI, -36.5, 1.5, 45, 1);
  px(g, '#14151b', -28, 3, 22, 1);
  px(g, GREY_LO, 2, 2, 5, 2);
  // LED strip frame
  px(g, OUT, 14, -12, 12, 52);
  px(g, '#14151c', 15.5, -10.5, 9, 47);
}

// Cavity of the grille mouth plus everything that glows inside it for the single/double shot tells.
function drawMouthBase(g, p, t) {
  px(g, OUT, -33, 8, 44, 14);
  px(g, '#07080c', -31, 10, 40, 10);
  const f = p.feed;
  const b = p.burst;
  const r = p.repair;
  if (f < 0.01 && b < 0.01 && r < 0.02) return;
  g.save();
  g.beginPath();
  g.rect(-31, 10, 40, 10);
  g.clip();
  if (r > 0.02) glowAt(g, EMITTER_X, EMITTER_Y, 26, GREEN, 0.5 * r);
  if (b > 0.01) glowAt(g, EMITTER_X, EMITTER_Y, 12 + 14 * b, MAGENTA, 0.5 * b * (0.7 + 0.3 * Math.sin(t * 16)));
  if (f > 0.01) {
    const fl = 0.85 + 0.15 * Math.sin(t * 30);
    glowAt(g, EMITTER_X, EMITTER_Y, 8 + 30 * f, '#ff7a1a', 0.95 * f * fl);
    glowAt(g, EMITTER_X, EMITTER_Y, 4 + 12 * f, '#fff0c0', 0.8 * f * f * fl);
  }
  g.restore();
}

// Light that leaks out of the mouth plus energy motes sucked into it: the "shot is coming" tell.
function drawEmitterBloom(g, p, t) {
  const f = p.feed;
  if (f > 0.02) {
    glowAt(g, EMITTER_X, EMITTER_Y, 10 + 30 * f, '#ff8a2a', 0.5 * f * (0.85 + 0.15 * Math.sin(t * 30)));
    g.save();
    g.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 6; i++) {
      const ph = fract(t * 2.4 + i / 6);
      const r = (1 - ph) * (8 + 24 * f);
      const a = i * 1.047 + t * 4;
      g.globalAlpha = f * Math.min(1, ph * 4) * 0.9;
      px(g, i % 2 ? '#fff0c0' : '#ff9a30', EMITTER_X + Math.cos(a) * r - 1, EMITTER_Y + Math.sin(a) * r * 0.7 - 1, 2, 2);
    }
    g.restore();
  }
  if (p.burst > 0.02) glowAt(g, EMITTER_X, EMITTER_Y, 8 + 12 * p.burst, MAGENTA, 0.4 * p.burst);
}

// Two drive bays below the grille. burst 0..1 slides their plates apart (left / right) and charges a barrel each.
function drawBays(g, burst, t) {
  const k = easeOutCubic(burst);
  drawBay(g, 24, -1, k, t, 0);
  drawBay(g, 31.5, 1, k, t, Math.PI);
}

function drawBay(g, y, dir, k, t, ph) {
  const x0 = -38;
  const w = 48;
  const h = 6.5;
  px(g, OUT, x0, y, w, h);
  g.save();
  g.beginPath();
  g.rect(x0 + 1.5, y + 1.5, w - 3, h - 3);
  g.clip();
  px(g, '#08090e', x0, y, w, h);
  const bx = dir < 0 ? x0 + w - 9 : x0 + 9;
  const pulse = 0.5 + 0.5 * Math.sin(t * 16 + ph);
  if (k > 0.02) {
    g.globalAlpha = Math.min(1, k * 1.4);
    px(g, '#3a0a36', x0, y + 3.3, w, 1.2);
    px(g, '#ffd6f6', bx - 4 * k, y + h / 2 - 0.8, 8 * k, 1.6);
    g.globalAlpha = 1;
  }
  const off = dir * 40 * k;
  px(g, BEIGE, x0 + 1.5 + off, y + 1.5, w - 3, h - 3);
  px(g, BEIGE_HI, x0 + 1.5 + off, y + 1.5, w - 3, 1);
  px(g, GREY_LO, x0 + 8 + off, y + 3.2, 16, 1);
  g.restore();
  if (k > 0.02) glowAt(g, bx, y + h / 2, 9 + 12 * k, MAGENTA, 0.9 * k * (0.55 + 0.45 * pulse));
}

// Cables hanging off the sides like tentacles. Static table: x, y of the socket, direction, drop, colour, phase.
const CABLES = [
  { x: -42, y: -24, d: -1, L: 26, c: '#d8453a', ph: 0 },
  { x: -42, y: 4, d: -1, L: 34, c: '#3b78e0', ph: 1.7 },
  { x: -42, y: 28, d: -1, L: 17, c: '#e8c020', ph: 3.1 },
  { x: 44, y: -22, d: 1, L: 30, c: '#8a8fa0', ph: 2.2 },
  { x: 44, y: 28, d: 1, L: 17, c: '#34c070', ph: 4.0 },
  { x: 44, y: -4, d: 1, L: 22, c: '#e8c020', ph: 5.2 },
];

function drawCables(g, p, t) {
  const ex = p.expr;
  let amp = 3.5;
  let spd = 1.6;
  let drop = 1;
  if (ex === 'enraged') { amp = 6.5; spd = 7; } else if (ex === 'panic') { amp = 5; spd = 14; } else if (ex === 'dizzy') { amp = 7; spd = 2.5; } else if (ex === 'charging') { amp = 4.5; spd = 5; } else if (ex === 'hurt') { amp = 6; spd = 18; } else if (ex === 'angry') { amp = 4.5; spd = 3.4; } else if (ex === 'defeated') { amp = 0.8; spd = 0.8; drop = 1.3; }
  const rep = p.repair > 0.02;
  g.save();
  g.lineCap = 'round';
  g.lineJoin = 'round';
  for (let i = 0; i < CABLES.length; i++) {
    const c = CABLES[i];
    const sw = Math.sin(t * spd + c.ph) * amp;
    const sw2 = Math.sin(t * spd * 0.8 + c.ph + 1.3) * amp * 0.6;
    const exx = c.x + c.d * (5 + c.L * 0.2) + sw;
    const eyy = Math.min(47, c.y + c.L * drop);
    let col = c.c;
    if (ex === 'enraged' && hash(Math.floor(t * 20) + i) > 0.5) col = '#ff3020';
    else if (rep && Math.sin(t * 9 + i * 1.3) > -0.2) col = '#3fe070';
    g.beginPath();
    g.moveTo(c.x, c.y);
    g.bezierCurveTo(c.x + c.d * 9, c.y + 3, exx - c.d * 4 + sw2, eyy - c.L * 0.5, exx, eyy);
    g.lineWidth = 5.2;
    g.strokeStyle = OUT;
    g.stroke();
    g.lineWidth = 2.4;
    g.strokeStyle = col;
    g.stroke();
    px(g, OUT, exx - 2.5, eyy - 1, 5, 6);
    px(g, '#9aa0b4', exx - 1.5, eyy, 3, 4);
  }
  g.restore();
}

// ---------------------------------------------------------------- face

function drawFace(g, p, ex, alpha, t) {
  if (alpha <= 0.004) return;
  g.save();
  g.globalAlpha = alpha;
  drawLCD(g, p, ex, t);
  g.globalAlpha = alpha;
  drawLeds(g, p, ex, alpha, t);
  g.globalAlpha = alpha;
  const calm = ex === 'idle' || ex === 'focus' || ex === 'smug';
  const blink = calm ? Math.max(blinkAt(t, 3.4, 0.15, 0), blinkAt(t, 10.2, 0.12, 0.3)) : 0;
  g.save();
  g.beginPath();
  g.rect(-35, -40, 58, 22);
  g.clip();
  drawEye(g, -20, -29, -1, ex, p.eyeLook, t, p.eyeOpen, blink, alpha);
  drawEye(g, 8, -29, 1, ex, p.eyeLook, t, p.eyeOpen, blink, alpha);
  g.globalAlpha = alpha;
  if (p.eyeOpen > 0.5) drawBrow(g, ex);
  if (ex === 'hurt') {
    // the panel flashes white
    g.globalCompositeOperation = 'lighter';
    g.globalAlpha = alpha * (0.2 + 0.3 * Math.max(0, Math.sin(t * 45)));
    px(g, '#ffffff', -35, -40, 58, 22);
  }
  g.restore();
  g.globalAlpha = alpha;
  if (ex === 'defeated') drawCracks(g);
  drawSlats(g, p, ex, alpha, t);
  g.globalAlpha = alpha;
  if (ex === 'defeated') drawDoor(g, t);
  g.restore();
}

function drawLCD(g, p, ex, t) {
  const rep = p.repair > 0.02;
  const bur = p.burst > 0.02;
  const c = LCDC[ex] || LCDC.idle;
  let bg = c[0];
  let fg = c[1];
  if (rep) { bg = '#04200c'; fg = '#58ff88'; } else if (bur) { bg = '#240422'; fg = '#ff60e0'; } else if (ex === 'enraged') {
    if (Math.sin(t * 20) > 0.3) { bg = '#600808'; fg = '#ffb0a0'; }
  } else if (ex === 'panic') {
    if (Math.sin(t * 18) > 0) { bg = '#4a2800'; fg = '#ffd070'; }
  }
  px(g, bg, -36.5, -10.5, 45, 8);
  px(g, 'rgba(255,255,255,0.10)', -36.5, -10.5, 45, 2);
  let str = p.lcd;
  if (str === null) {
    if (rep) str = fract(t * 0.9) < 0.65 ? 'REPARO' : `${Math.round(p.repair * 100)}%`;
    else if (bur) str = 'RAJADA';
    else str = LCD_DEFAULT[ex];
  }
  let cx = -14;
  let maxW = 42;
  if (rep) {
    // plus icon
    px(g, fg, -34.5, -7.5, 6, 2);
    px(g, fg, -32.5, -9.5, 2, 6);
    cx = 2;
    maxW = 34;
  }
  if (str) {
    g.font = `bold 7.2px ${FONT}`;
    g.fillStyle = fg;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(str, cx, -6.4, maxW);
  }
}

// ---- LED column (10 cells, bottom to top)
let LC = '#000000';
let LB = 0;

function ledState(ex, i, t) {
  LC = '#30e060';
  LB = 1;
  switch (ex) {
    case 'focus': {
      const idx = Math.abs((t * 7) % 18 - 9);
      LC = '#ffd830';
      LB = Math.max(0.12, 1 - Math.abs(i - idx) * 0.6);
      break;
    }
    case 'angry':
      LC = '#ff3030';
      LB = hash(Math.floor(t * 8) + i * 3) > 0.4 ? 1 : 0.35;
      break;
    case 'charging': {
      const lvl = fract(t * 1.7) * 11;
      LC = '#c070ff';
      LB = i < lvl ? 0.7 + 0.3 * Math.sin(t * 24 + i) : 0.12;
      break;
    }
    case 'open':
      LC = '#ffc020';
      LB = 0.8 + 0.2 * Math.sin(t * 6);
      break;
    case 'hurt':
      LC = '#ffffff';
      LB = hash(Math.floor(t * 20) + i) > 0.4 ? 1 : 0.2;
      break;
    case 'dizzy': {
      const pos = Math.floor(t * 14) % 10;
      LC = i % 2 ? '#30a0ff' : '#ff8030';
      LB = i === pos || i === (pos + 5) % 10 ? 1 : 0.1;
      break;
    }
    case 'enraged':
      LC = '#ff2000';
      LB = hash(Math.floor(t * 26) + i * 1.7) > 0.25 ? 1 : 0.1;
      break;
    case 'defeated':
      LC = '#ffa020';
      LB = i === 0 ? 0.1 + 0.9 * Math.max(0, Math.sin(t * 1.8)) : 0;
      break;
    case 'smug':
      LC = '#60ff80';
      LB = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t * 2 - i * 0.35));
      break;
    case 'panic':
      LC = hash(i + Math.floor(t * 18)) > 0.5 ? '#ffaa00' : '#ff3020';
      LB = hash(Math.floor(t * 20) * 3 + i) > 0.3 ? 1 : 0.1;
      break;
    default: {
      // idle: lazy disk activity, a couple of amber cells
      LC = i % 5 === 4 ? '#ffb020' : '#30e060';
      LB = hash(Math.floor(t * (2.5 + (i % 3))) + i * 13) > 0.3 ? 1 : 0.15;
    }
  }
}

function drawLeds(g, p, ex, alpha, t) {
  const rep = p.repair;
  const level = rep * 10;
  for (let i = 0; i < 10; i++) {
    const y = 33.6 - i * 4.6;
    if (rep > 0.02) {
      LC = GREEN;
      if (i < Math.floor(level)) LB = 1;
      else if (i === Math.floor(level)) LB = (level - i) * (0.6 + 0.4 * Math.sin(t * 14));
      else LB = 0;
    } else ledState(ex, i, t);
    g.globalAlpha = alpha;
    px(g, LED_OFF, 17, y - 1.3, 6, 2.6);
    if (LB > 0.02) {
      g.globalAlpha = alpha * Math.min(1, LB);
      px(g, LC, 17, y - 1.3, 6, 2.6);
      g.globalCompositeOperation = 'lighter';
      g.globalAlpha = alpha * Math.min(1, LB) * 0.3;
      px(g, LC, 15.5, y - 2.6, 9, 5.2);
      g.globalCompositeOperation = 'source-over';
    }
  }
  g.globalAlpha = alpha;
}

// ---- eyes
const EYE = {
  idle: { w: 15, h: 12, col: '#34e8ff', hi: '#d8fcff', lid: 0, pup: 2.2, glow: 0.5 },
  focus: { w: 17, h: 9, col: '#ffd23a', hi: '#fff4b0', lid: 0.12, pup: 2.6, glow: 0.5 },
  angry: { w: 16, h: 13, col: '#ff3a2a', hi: '#ffb0a0', lid: 0, pup: 2.6, glow: 0.6 },
  charging: { w: 16, h: 12, col: '#c070ff', hi: '#f0d8ff', lid: 0.2, pup: 2.2, glow: 0.9, pulse: true },
  open: { w: 17, h: 17, col: '#ffcf3a', hi: '#fffbd0', lid: 0, pup: 1.6, glow: 0.6 },
  hurt: { w: 14, h: 14, col: '#ffffff', hi: '#ffffff', chev: true, glow: 0.8 },
  dizzy: { w: 16, h: 16, col: '#40f0c0', hi: '#d8fff2', spiral: true, glow: 0.4 },
  enraged: { w: 17, h: 14, col: '#ff1a0a', hi: '#ff9a80', lid: 0, pup: 0, slit: true, glow: 1.1 },
  defeated: { w: 15, h: 11, col: '#2b2e3b', off: true, glow: 0 },
  smug: { w: 16, h: 12, col: '#6cff9c', hi: '#d8ffe6', lid: 0.5, pup: 2.2, glow: 0.4 },
  panic: { w: 19, h: 19, col: '#fff2a0', hi: '#ffffff', lid: 0, pup: 1.5, glow: 0.7 },
};

function octPath(g, cx, cy, hw, hh) {
  const c = Math.min(hw, hh) * 0.38;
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

function drawEye(g, cx, cy, side, ex, look, t, openAmt, blink, al) {
  const e = EYE[ex] || EYE.idle;
  const hw = e.w / 2;
  const hh = e.h / 2;
  if (e.off) {
    // dead eye: dark glass, a dull flat line
    px(g, '#2b2e3b', cx - hw, cy - hh, e.w, e.h);
    px(g, '#0e0f16', cx - hw + 1.5, cy - hh + 1.5, e.w - 3, e.h - 3);
    px(g, '#2b2e3b', cx - hw + 3, cy - 0.5, e.w - 6, 1);
    return;
  }
  const bl = Math.max(blink, 1 - openAmt);
  const gl = e.glow * (e.pulse ? 0.7 + 0.3 * Math.sin(t * 14) : 1) * (ex === 'enraged' ? 0.8 + 0.2 * Math.sin(t * 30) : 1);
  if (bl > 0.9) {
    px(g, e.col, cx - hw, cy - 0.8, e.w, 1.6);
    glowAt(g, cx, cy, 9, e.col, 0.3 * gl);
    g.globalAlpha = al;
    return;
  }
  glowAt(g, cx, cy, 14 + hw * 0.5, e.col, 0.55 * gl);
  g.globalAlpha = al;
  if (e.chev) {
    // hurt: > < squint
    const tip = cx - side * hw;
    const base = cx + side * hw;
    g.save();
    g.lineCap = 'butt';
    g.lineJoin = 'miter';
    g.lineWidth = 3.6;
    g.strokeStyle = e.col;
    g.beginPath();
    g.moveTo(base, cy - hh);
    g.lineTo(tip, cy);
    g.lineTo(base, cy + hh);
    g.stroke();
    g.restore();
    return;
  }
  if (e.spiral) {
    disc(g, cx, cy, hh, '#05060a', null);
    g.save();
    g.beginPath();
    for (let a = 0; a <= Math.PI * 5; a += 0.3) {
      const r = (a / (Math.PI * 5)) * hh * 0.92;
      const ang = a * side + t * 5 * side;
      const X = cx + Math.cos(ang) * r;
      const Y = cy + Math.sin(ang) * r;
      if (a === 0) g.moveTo(X, Y); else g.lineTo(X, Y);
    }
    g.lineWidth = 1.7;
    g.strokeStyle = e.col;
    g.stroke();
    g.restore();
    return;
  }
  octPath(g, cx, cy, hw, hh);
  g.fillStyle = e.col;
  g.fill();
  let ox = look.x * hw * 0.45;
  let oy = look.y * hh * 0.4;
  if (ex === 'panic') { ox += Math.sin(t * 43 + side) * 2; oy += Math.cos(t * 37 + side) * 1.6; }
  g.globalAlpha = al * 0.9;
  px(g, e.hi, cx - hw * 0.5 + ox, cy - hh * 0.5 + oy, hw, hh);
  g.globalAlpha = al;
  if (e.slit) px(g, '#100000', cx - 1 + ox, cy - hh, 2, e.h);
  else if (e.pup > 0) px(g, '#0a0a10', cx - e.pup / 2 + ox, cy - hh * 0.55 + oy, e.pup, hh * 1.1);
  // upper lid (blink and half-closed looks)
  const lidAmt = lerp(e.lid || 0, 1, bl) * e.h;
  if (lidAmt > 0.3) {
    px(g, VISOR, cx - hw - 0.5, cy - hh - 0.5, e.w + 1, lidAmt + 0.5);
    px(g, '#59607a', cx - hw, cy - hh + lidAmt, e.w, 1);
  }
}

// Brow made of panel edges: a steel wedge hanging from the top of the visor. o = depth at the outer ends,
// i = depth at the centre. i > o looks angry, o > i looks sad.
const BROW = {
  focus: { o: 2, i: 4 },
  angry: { o: 1, i: 10 },
  charging: { o: 2, i: 7 },
  hurt: { o: 6, i: 0 },
  dizzy: { o: 3, i: 1 },
  enraged: { o: 0, i: 14 },
  defeated: { o: 4, i: 0 },
  smug: { o: 2, i: 3 },
  panic: { o: 3, i: 0 },
};

function drawBrow(g, ex) {
  const b = BROW[ex];
  if (!b) return;
  g.beginPath();
  g.moveTo(-35, -40);
  g.lineTo(23, -40);
  g.lineTo(23, -40 + b.o);
  g.lineTo(-6, -40 + b.i);
  g.lineTo(-35, -40 + b.o);
  g.closePath();
  g.fillStyle = BROW_C;
  g.fill();
  g.beginPath();
  g.moveTo(23, -40 + b.o);
  g.lineTo(-6, -40 + b.i);
  g.lineTo(-35, -40 + b.o);
  g.lineWidth = 2.5;
  g.lineJoin = 'miter';
  g.strokeStyle = OUT;
  g.stroke();
}

function drawCracks(g) {
  g.save();
  g.beginPath();
  g.moveTo(10, -40);
  g.lineTo(3, -33);
  g.lineTo(11, -28);
  g.lineTo(2, -18);
  g.moveTo(3, -33);
  g.lineTo(-8, -30);
  g.lineTo(-12, -22);
  g.lineWidth = 3;
  g.lineJoin = 'round';
  g.strokeStyle = OUT;
  g.stroke();
  g.lineWidth = 1;
  g.strokeStyle = '#a5adc4';
  g.stroke();
  g.restore();
}

// Detached panel dangling from a hinge on the side (defeated).
function drawDoor(g, t) {
  g.save();
  g.translate(30, -8);
  g.rotate(1.3 + Math.sin(t * 1.1) * 0.05);
  box(g, 0, -6, 36, 12, BEIGE, 2.5);
  px(g, BEIGE_HI, 2.5, -3.5, 31, 1);
  px(g, '#14151c', 10, 0, 18, 1.2);
  px(g, '#14151c', 10, 2.5, 18, 1.2);
  px(g, OUT, -1, -3, 4, 6);
  g.restore();
}

// ---- grille mouth
// c: curvature (negative = smile, positive = frown), z: zig-zag teeth, w: wave, o: openness, g/a: inner glow colour/alpha.
const MOUTH = {
  idle: { c: 0, z: 0, w: 0, o: 0, g: null, a: 0 },
  focus: { c: 0.8, z: 0, w: 0, o: 0, g: '#ffd23a', a: 0.12 },
  angry: { c: 3.2, z: 0.7, w: 0, o: 0.2, g: '#ff2a20', a: 0.5 },
  charging: { c: -3, z: 0, w: 0, o: 0.3, g: '#c070ff', a: 0.65 },
  open: { c: 0, z: 0, w: 0, o: 0.85, g: '#ffcf3a', a: 0.8, core: true },
  hurt: { c: 1.5, z: 1.8, w: 0, o: 0.2, g: '#ffffff', a: 0.4 },
  dizzy: { c: 0, z: 0, w: 2.4, o: 0.1, g: '#40f0c0', a: 0.2 },
  enraged: { c: 3.6, z: 2, w: 0, o: 0.6, g: '#ff1a0a', a: 1 },
  defeated: { c: 3, z: 0, w: 0, o: 0, g: null, a: 0, n: 2 },
  smug: { c: -3.4, z: 0, w: 0, o: 0.1, g: '#6cff9c', a: 0.3 },
  panic: { c: 0, z: 0, w: 0, o: 0.45, g: '#ffaa00', a: 0.5 },
};

function drawSlats(g, p, ex, alpha, t) {
  const m = MOUTH[ex] || MOUTH.idle;
  let open = m.o;
  if (ex === 'panic') open = 0.45 + 0.3 * Math.sin(t * 48);
  open = clamp01(Math.max(open, p.feed * 0.9, p.burst * 0.4));
  const n = m.n || 4;
  g.save();
  g.beginPath();
  g.rect(-31, 10, 40, 10);
  g.clip();
  if (m.g && m.a > 0) {
    let ga = m.a;
    if (ex === 'enraged') ga *= 0.8 + 0.2 * Math.sin(t * 28);
    else if (ex === 'smug') ga *= 0.55 + 0.45 * Math.sin(t * 2);
    else if (ex === 'hurt') ga *= 0.4 + 0.6 * hash(Math.floor(t * 20));
    glowAt(g, EMITTER_X, EMITTER_Y, 26, m.g, ga);
  }
  g.globalAlpha = alpha;
  const th = 2.1 - 1.7 * open;
  g.lineWidth = th;
  g.lineJoin = 'bevel';
  g.lineCap = 'butt';
  g.strokeStyle = STEEL;
  for (let j = 0; j < n; j++) {
    const y0 = 11.25 + j * 2.5;
    g.beginPath();
    for (let k = 0; k <= 10; k++) {
      const x = -31 + k * 4;
      const nr = (x - EMITTER_X) / 20;
      let y = y0 + m.c * nr * nr + ((k & 1) ? m.z : -m.z);
      if (m.w) y += m.w * Math.sin(x * 0.35 + t * 5);
      if (ex === 'hurt') y += Math.sin(t * 60 + k) * 0.8;
      if (k === 0) g.moveTo(x, y); else g.lineTo(x, y);
    }
    g.stroke();
  }
  if (m.core) {
    // the weak spot, glowing inside the open grille
    const pulse = 0.75 + 0.25 * Math.sin(t * 8);
    disc(g, EMITTER_X, EMITTER_Y, 3.4 * pulse, '#fff8a0', '#ff8000', 1.5);
  }
  g.restore();
}

// ---------------------------------------------------------------- overlays

function drawGlass(g) {
  g.save();
  g.beginPath();
  g.rect(-35, -40, 58, 22);
  g.clip();
  g.globalAlpha = 0.07;
  g.fillStyle = '#ffffff';
  g.beginPath();
  g.moveTo(-30, -40);
  g.lineTo(-10, -40);
  g.lineTo(-21, -18);
  g.lineTo(-35, -18);
  g.closePath();
  g.fill();
  g.globalAlpha = 0.16;
  g.strokeStyle = '#000000';
  g.lineWidth = 0.8;
  g.beginPath();
  for (let y = -38; y < -18; y += 2.5) {
    g.moveTo(-35, y);
    g.lineTo(23, y);
  }
  g.stroke();
  g.restore();
}

function drawTint(g, tint) {
  if (!tint || !(tint.alpha > 0)) return;
  const white = /^(#fff|#ffffff|white)$/i.test(tint.color || '');
  g.save();
  g.globalCompositeOperation = tint.mode || (white ? 'lighter' : 'source-over');
  g.globalAlpha = clamp01(tint.alpha);
  g.fillStyle = tint.color || '#ffffff';
  g.fillRect(-42, -52, 72, 95);
  poly(g, SIDE, tint.color || '#ffffff', null);
  g.fillRect(-40, 43, 16, 5);
  g.fillRect(16, 43, 18, 5);
  g.restore();
}

// Repair: a green scan band climbing the body with the progress, a faint green fill behind it, rising plus signs.
function drawRepair(g, rep, t) {
  const yb = 43 - rep * 95;
  g.save();
  g.beginPath();
  g.rect(-42, -52, 72, 95);
  g.moveTo(30, -52);
  g.lineTo(44, -47);
  g.lineTo(44, 38);
  g.lineTo(30, 43);
  g.closePath();
  g.clip();
  g.globalCompositeOperation = 'lighter';
  g.globalAlpha = 1;
  g.fillStyle = `rgba(60,255,120,${0.1 + 0.05 * Math.sin(t * 8)})`;
  g.fillRect(-42, yb, 88, 43 - yb);
  const gr = g.createLinearGradient(0, yb - 11, 0, yb + 3);
  gr.addColorStop(0, 'rgba(60,255,120,0)');
  gr.addColorStop(0.8, 'rgba(120,255,170,0.6)');
  gr.addColorStop(1, 'rgba(255,255,255,0.85)');
  g.fillStyle = gr;
  g.fillRect(-42, yb - 11, 88, 14);
  g.restore();
  g.save();
  for (let i = 0; i < 5; i++) {
    const ph = fract(t * 0.7 + i / 5);
    const x = -32 + hash(i + 11) * 58;
    const y = -50 - ph * 30;
    g.globalAlpha = Math.sin(ph * Math.PI) * Math.min(1, rep * 3);
    px(g, OUT, x - 4, y - 2, 8, 4);
    px(g, OUT, x - 2, y - 4, 4, 8);
    px(g, '#8dffa8', x - 3, y - 1, 6, 2);
    px(g, '#8dffa8', x - 1, y - 3, 2, 6);
  }
  g.restore();
}

function drawSmoke(g, t, amt) {
  g.save();
  for (let i = 0; i < 7; i++) {
    const ph = fract(t * 0.85 + i / 7);
    const x = -30 + i * 9 + Math.sin(t * 2 + i * 1.7) * 5 * ph;
    const y = -54 - ph * 70;
    const r = 5 + ph * 13;
    g.globalAlpha = (1 - ph) * 0.65 * amt * Math.min(1, ph * 10);
    disc(g, x, y, r, '#707080', OUT, 2);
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
    const sx = hash(i + 3) < 0.5 ? -40 : 42;
    const sy = -36 + hash(i + 9) * 50;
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

// Electric arcs crawling over the shell (hurt).
function drawBolts(g, t, amt) {
  g.save();
  g.lineWidth = 2;
  g.lineJoin = 'miter';
  g.lineCap = 'butt';
  for (let i = 0; i < 5; i++) {
    const sd = Math.floor(t * 18) + i * 7;
    if (hash(sd) < 0.3) continue;
    const dir = hash(i + 4) < 0.5 ? -1 : 1;
    let x = dir < 0 ? -42 : 44;
    let y = -40 + hash(i + 4.5) * 70;
    g.globalAlpha = amt;
    g.strokeStyle = i % 2 ? '#fff6a0' : '#7fe8ff';
    g.beginPath();
    g.moveTo(x, y);
    for (let k = 0; k < 4; k++) {
      x += dir * (2 + hash(sd + k * 3.1) * 7);
      y += (hash(sd + k * 1.7 + 9) - 0.5) * 12;
      g.lineTo(x, y);
    }
    g.stroke();
  }
  g.restore();
}

// Bits of data orbiting above the cap (dizzy).
function drawBits(g, t) {
  for (let i = 0; i < 3; i++) {
    const a = t * 3.2 + i * 2.094;
    const z = Math.sin(a);
    star(g, Math.cos(a) * 36 - 4, -64 + z * 8, 3.4 + z * 1.1, i % 2 ? '#30e8ff' : '#6cff9c');
  }
}

// Coolant drops flung off the top corners (panic / sweat).
function drawSweat(g, t, amt) {
  g.save();
  for (let i = 0; i < 4; i++) {
    const side = i % 2 ? 1 : -1;
    const ph = fract(t * 1.7 + i * 0.27);
    const x = side < 0 ? -42 - ph * 26 : 44 + ph * 26;
    const y = -38 + ph * 26 + 46 * ph * ph;
    g.globalAlpha = Math.min(1, (1 - ph) * 1.6) * amt;
    disc(g, x, y, 3.6, '#8fdcff', OUT, 1.5);
    px(g, '#ffffff', x - 1.5, y - 2, 1.5, 1.5);
  }
  g.restore();
}

// Mock: "Duelo com a Impressora" revamp. Prototype for the design proposal page, not shipped game code.
// Exports: drawPrinter (procedural printer rig), mountBefore, mountExpressions, frame, mountAfter.
// Plain ES module, Canvas 2D only, no libraries. Safe to import in Node (nothing touches the DOM at load).
import { createGame } from '../../src/games/duel.js';
import * as kit from '../../src/ui/kit.js';
import { draw as drawSprite } from '../../src/art/sprites.js';
import { syntheticHand, lerpHand, placeHand, drawHandGhost, GHOST_STATES } from './ghost.js';

const W = 1280;
const H = 720;
const FONT = '"MS Sans Serif","Microsoft Sans Serif",Tahoma,Arial,sans-serif';

// ---------------------------------------------------------------- palette (same family as src/art/sprites.js)
const OUT = '#1c1c24';
const BEIGE = '#d9d2b6';
const BEIGE_HI = '#efe9d3';
const BEIGE_LO = '#a59e84';
const GREY_LO = '#6e6e7a';
const SCREEN = '#2fb5b0';
const WHITE = '#fafafa';

// ---------------------------------------------------------------- tiny helpers
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const seg = (t, a, b) => clamp01((t - a) / (b - a));
const lerp = (a, b, k) => a + (b - a) * k;
const fract = (x) => x - Math.floor(x);
const hash = (n) => fract(Math.sin(n * 127.1 + 311.7) * 43758.5453);
function easeOutCubic(x) { return 1 - Math.pow(1 - x, 3); }
function easeOutQuad(x) { return 1 - (1 - x) * (1 - x); }
function easeOutBack(x) { const c1 = 1.70158; const c3 = c1 + 1; return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2); }
function easeInOut(x) { return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2; }

function withAlpha(c, a) {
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

function px(g, c, x, y, w, h) { g.fillStyle = c; g.fillRect(x, y, w, h); }
function box(g, x, y, w, h, fill, t = 3) { px(g, OUT, x, y, w, h); px(g, fill, x + t, y + t, w - 2 * t, h - 2 * t); }
function poly(g, pts, fill, stroke = OUT, lw = 3) {
  g.beginPath();
  g.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
  g.closePath();
  if (fill) { g.fillStyle = fill; g.fill(); }
  if (stroke) { g.lineWidth = lw; g.lineJoin = 'round'; g.strokeStyle = stroke; g.stroke(); }
}
function disc(g, x, y, r, fill, stroke, lw = 2) {
  g.beginPath();
  g.arc(x, y, Math.max(0.01, r), 0, Math.PI * 2);
  if (fill) { g.fillStyle = fill; g.fill(); }
  if (stroke) { g.lineWidth = lw; g.strokeStyle = stroke; g.stroke(); }
}
function ellipseFill(g, x, y, rx, ry, color) {
  g.beginPath();
  g.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  g.fillStyle = color;
  g.fill();
}
function star(g, x, y, r, fill) {
  poly(g, [[x, y - r * 1.6], [x + r * 0.45, y - r * 0.45], [x + r * 1.6, y], [x + r * 0.45, y + r * 0.45],
    [x, y + r * 1.6], [x - r * 0.45, y + r * 0.45], [x - r * 1.6, y], [x - r * 0.45, y - r * 0.45]], fill, OUT, 1.5);
}

// ================================================================ THE PRINTER RIG
// Local box: x -48..48, y -52..48 (paper stack top .. feet). `size` maps 100 local units, like the sprites.
// Everything is drawn from primitives, in parts that move independently.
const BASE = 48; // squash pivot: the feet line
const EXPRS = ['idle', 'focus', 'angry', 'charging', 'open', 'hurt', 'dizzy', 'enraged', 'defeated'];

function normPose(o) {
  const p = o || {};
  const look = p.eyeLook || {};
  return {
    expr: EXPRS.includes(p.expr) ? p.expr : 'idle',
    squash: p.squash > 0 ? p.squash : 1,
    shakeX: Number(p.shakeX) || 0,
    shakeY: Number(p.shakeY) || 0,
    tray: Number.isFinite(p.tray) ? clamp01(p.tray) : 0,
    feed: Number.isFinite(p.feed) ? clamp01(p.feed) : 0,
    tint: p.tint || null,
    glowColor: p.glowColor || null,
    eyeLook: { x: Math.max(-1, Math.min(1, Number(look.x) || 0)), y: Math.max(-1, Math.min(1, Number(look.y) || 0)) },
    t: Number(p.t) || 0,
    // optional extras (not in the brief): glow intensity, LCD text override, eyelid open amount, tilt about the feet
    glow: p.glow == null ? 1 : Math.max(0, p.glow),
    lcd: p.lcd == null ? null : String(p.lcd),
    eyeOpen: p.eyeOpen == null ? 1 : clamp01(p.eyeOpen),
    rot: Number(p.rot) || 0,
  };
}

export function drawPrinter(g, x, y, size, pose) {
  const p = normPose(pose);
  const s = size / 100;
  const t = p.t;
  const enr = p.expr === 'enraged';
  const bobF = enr ? 9 : p.expr === 'dizzy' ? 1.6 : 2.2;
  const bobA = p.expr === 'defeated' ? 0 : enr ? 0.03 : 0.012;
  const sq = Math.max(0.3, p.squash * (1 + Math.sin(t * bobF) * bobA));
  g.save();
  g.translate(x + p.shakeX, y + p.shakeY + BASE * s);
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
  const grd = g.createRadialGradient(0, -2, 8, 0, -2, R);
  grd.addColorStop(0, withAlpha(color, 0.7 * Math.min(1, k)));
  grd.addColorStop(0.5, withAlpha(color, 0.26 * Math.min(1, k)));
  grd.addColorStop(1, withAlpha(color, 0));
  g.save();
  g.globalCompositeOperation = 'lighter';
  g.fillStyle = grd;
  g.fillRect(-R, -2 - R, 2 * R, 2 * R);
  g.restore();
}

function blinkAt(t, period, dur, phase) {
  const m = fract((t + phase) / period) * period;
  if (m < period - dur) return 0;
  return Math.sin(((m - (period - dur)) / dur) * Math.PI);
}

function drawParts(g, p, s, t) {
  const ex = p.expr;
  const feed = p.feed;
  // feet
  px(g, OUT, -42, 40, 12, 8);
  px(g, OUT, 30, 40, 12, 8);
  drawStack(g, feed, t);
  drawBody(g, ex, t);
  drawDrawer(g, p.tray, t);
  drawLCD(g, p, s, t);
  const calm = ex === 'idle' || ex === 'focus';
  const blink = calm ? Math.max(blinkAt(t, 3.4, 0.15, 0), blinkAt(t, 10.2, 0.12, 0.3)) : 0;
  const open = p.eyeOpen;
  drawEye(g, -30, -7, -1, ex, p.eyeLook, t, open, blink);
  drawEye(g, -2, -7, 1, ex, p.eyeLook, t, open, blink);
  if (open > 0.5) {
    drawBrow(g, -30, -7, -1, ex);
    drawBrow(g, -2, -7, 1, ex);
  }
  drawMouth(g, ex, feed, t);
  drawTint(g, p.tint);
  if (ex === 'enraged') drawSmoke(g, t, 1);
  else if (ex === 'defeated') { drawSmoke(g, t, 0.4); drawSparks(g, t); }
  if (ex === 'dizzy') drawStars(g, t);
}

function drawStack(g, feed, t) {
  const jx = Math.sin(t * 55) * feed * 1.4;
  const jy = Math.cos(t * 47) * feed * 0.9;
  // sheets feeding up out of the top slot, behind the stack
  for (let k = 0; k < 3; k++) {
    const ph = fract(t * 5.5 + k / 3);
    const h = feed * (5 + 15 * ph);
    if (h < 0.6) continue;
    g.save();
    g.translate(jx + (k - 1) * 4, -52 - h);
    g.rotate(Math.sin(t * 38 + k * 2) * 0.07 * feed);
    box(g, -17, 0, 34, 22, WHITE, 2.5);
    px(g, '#9a9aa8', -11, 7, 22, 2);
    g.restore();
  }
  box(g, -26 + jx, -52 + jy, 52, 24, WHITE, 3);
  px(g, '#8a8a96', -20 + jx, -45 + jy, 40, 2);
  px(g, '#8a8a96', -20 + jx, -39 + jy, 30, 2);
}

function drawBody(g, ex, t) {
  box(g, -48, -30, 96, 70, BEIGE, 3);
  px(g, BEIGE_HI, -45, -27, 90, 3);
  px(g, BEIGE_LO, -45, 34, 90, 3);
  px(g, BEIGE_LO, -45, 21, 90, 2);
  // rivets
  for (const [rx, ry] of [[-44, -26], [42, -26], [-44, 30], [42, 30]]) px(g, BEIGE_LO, rx, ry, 2, 2);
  // status LED
  let led = '#28c840';
  if (ex === 'focus') led = '#f8d800';
  else if (ex === 'angry') led = '#ff3030';
  else if (ex === 'charging') led = Math.sin(t * 16) > 0 ? '#c070ff' : '#5a2a90';
  else if (ex === 'open') led = '#ffd040';
  else if (ex === 'hurt') led = '#ffffff';
  else if (ex === 'dizzy') led = Math.sin(t * 6) > 0 ? '#ff8030' : '#30a0ff';
  else if (ex === 'enraged') led = Math.sin(t * 22) > 0 ? '#ff2000' : '#601000';
  else if (ex === 'defeated') led = '#333340';
  px(g, OUT, 38, -4, 7, 7);
  px(g, led, 39, -3, 5, 5);
}

function drawDrawer(g, tray, t) {
  const k = clamp01(tray);
  const slide = 16 * k;
  if (k > 0.02) {
    const bayH = Math.min(slide, 13);
    px(g, '#241608', -37, 24, 74, bayH);
    // golden weak spot, pulsing, visible once the bay is open
    const pulse = 0.75 + 0.25 * Math.sin(t * 8);
    const gl = g.createRadialGradient(0, 30, 2, 0, 30, 26 * pulse);
    gl.addColorStop(0, withAlpha('#fff6a0', 0.95 * k));
    gl.addColorStop(0.45, withAlpha('#ffc020', 0.55 * k));
    gl.addColorStop(1, withAlpha('#ff8000', 0));
    g.save();
    g.globalCompositeOperation = 'lighter';
    g.fillStyle = gl;
    g.fillRect(-30, 4, 60, 52);
    g.restore();
    if (bayH > 6) disc(g, 0, 24 + bayH / 2, Math.min(5.2 * pulse, bayH / 2 - 0.5), '#fff8a0', '#ff8000', 2);
    // tray floor, once the panel has left the body
    if (slide > 11) poly(g, [[-38, 37], [38, 37], [40 + 4 * k, 24 + slide + 1], [-40 - 4 * k, 24 + slide + 1]], BEIGE_LO, OUT, 2.5);
  }
  const hw = 40 + 4 * k;
  box(g, -hw, 24 + slide, hw * 2, 12, BEIGE, 3);
  px(g, GREY_LO, -9, 28 + slide, 18, 3);
  px(g, BEIGE_HI, -hw + 3, 27 + slide, hw * 2 - 6, 2);
}

const LCD_DEFAULT = { idle: 'PRONTA', focus: 'ALVO', angry: 'JAM!', charging: 'TONER', open: 'ABERTA', hurt: 'AI!', dizzy: '???', enraged: 'FÚRIA', defeated: 'ERRO' };

function drawLCD(g, p, s, t) {
  const ex = p.expr;
  let bg = SCREEN;
  let fg = '#06302d';
  if (ex === 'angry') { bg = '#ff3a30'; fg = '#2a0000'; }
  else if (ex === 'enraged') { bg = Math.sin(t * 20) > 0.3 ? '#ff7a60' : '#ff3020'; fg = '#2a0000'; }
  else if (ex === 'charging') { bg = '#a060e8'; fg = '#1a0838'; }
  else if (ex === 'open') { bg = '#f8d800'; fg = '#3a2a00'; }
  else if (ex === 'hurt') { bg = '#e8f8f6'; fg = '#06302d'; }
  else if (ex === 'defeated') { bg = '#0000a8'; fg = '#ffffff'; }
  px(g, OUT, 14, -24, 32, 16);
  px(g, bg, 16, -22, 28, 12);
  px(g, 'rgba(255,255,255,0.28)', 16, -22, 28, 2);
  const str = p.lcd !== null ? p.lcd : LCD_DEFAULT[ex];
  if (str) {
    g.font = `bold ${20 / s}px ${FONT}`; // 20 px on screen
    g.fillStyle = fg;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(str, 30, -15.5, 26);
  }
}

const EYE = {
  idle: { w: 18, h: 18, lid: 0, slant: 0, sclera: WHITE, iris: '#2a2a36', irisR: 6.5, pupilR: 3, hi: WHITE },
  focus: { w: 18, h: 17, lid: 0.28, slant: 0.1, sclera: WHITE, iris: '#2a2a36', irisR: 6, pupilR: 3, hi: WHITE },
  angry: { w: 19, h: 18, lid: 0.32, slant: 0.55, sclera: '#ffe8e8', iris: '#ff1010', irisR: 7, pupilR: 3, hi: '#ff8080' },
  charging: { w: 19, h: 17, lid: 0.42, slant: 0.2, sclera: '#efe4ff', iris: '#b050ff', irisR: 6.5, pupilR: 2.5, hi: '#e8c8ff', glow: '#c070ff' },
  open: { w: 22, h: 23, lid: 0, slant: 0, sclera: WHITE, iris: '#2a2a36', irisR: 4.5, pupilR: 2.2, hi: WHITE },
  hurt: { w: 22, h: 23, lid: 0, slant: -0.1, sclera: WHITE, iris: '#2a2a36', irisR: 3.5, pupilR: 1.8, hi: WHITE },
  dizzy: { w: 21, h: 21, lid: 0, slant: 0, sclera: WHITE, spiral: true },
  enraged: { w: 21, h: 19, lid: 0.4, slant: 0.7, sclera: '#ffd0c8', iris: '#ff0000', irisR: 8.5, pupilR: 0, slit: true, hi: '#ff9090', glow: '#ff3020' },
  defeated: { w: 16, h: 16, cross: true },
};

function drawEye(g, cx, cy, side, ex, look, t, openAmt, blink) {
  const e = EYE[ex] || EYE.idle;
  const hw = e.w / 2;
  const hh = e.h / 2;
  if (e.cross) {
    g.save();
    g.lineCap = 'butt';
    g.lineWidth = 4;
    g.strokeStyle = OUT;
    g.beginPath();
    g.moveTo(cx - hw + 2, cy - hh + 2); g.lineTo(cx + hw - 2, cy + hh - 2);
    g.moveTo(cx + hw - 2, cy - hh + 2); g.lineTo(cx - hw + 2, cy + hh - 2);
    g.stroke();
    g.restore();
    return;
  }
  const bl = Math.max(blink, 1 - openAmt);
  if (bl > 0.9) { px(g, OUT, cx - hw, cy - 1.5, e.w, 3); return; }
  const c = Math.min(hw, hh) * 0.38;
  const oct = [[cx - hw + c, cy - hh], [cx + hw - c, cy - hh], [cx + hw, cy - hh + c], [cx + hw, cy + hh - c],
    [cx + hw - c, cy + hh], [cx - hw + c, cy + hh], [cx - hw, cy + hh - c], [cx - hw, cy - hh + c]];
  g.save();
  if (e.glow) {
    const gl = g.createRadialGradient(cx, cy, 2, cx, cy, 18);
    gl.addColorStop(0, withAlpha(e.glow, 0.55 + 0.25 * Math.sin(t * 12)));
    gl.addColorStop(1, withAlpha(e.glow, 0));
    g.globalCompositeOperation = 'lighter';
    g.fillStyle = gl;
    g.fillRect(cx - 18, cy - 18, 36, 36);
    g.globalCompositeOperation = 'source-over';
  }
  poly(g, oct, e.sclera, null);
  g.save();
  g.beginPath();
  g.moveTo(oct[0][0], oct[0][1]);
  for (let i = 1; i < oct.length; i++) g.lineTo(oct[i][0], oct[i][1]);
  g.closePath();
  g.clip();
  if (e.spiral) {
    g.beginPath();
    const dir = side;
    for (let a = 0; a <= Math.PI * 5; a += 0.3) {
      const r = (a / (Math.PI * 5)) * hh * 0.92;
      const ang = a * dir + t * 5 * dir;
      const X = cx + Math.cos(ang) * r;
      const Y = cy + Math.sin(ang) * r;
      if (a === 0) g.moveTo(X, Y); else g.lineTo(X, Y);
    }
    g.lineWidth = 1.8;
    g.strokeStyle = OUT;
    g.stroke();
  } else {
    const jit = ex === 'hurt' ? Math.sin(t * 60) * 1.4 : 0;
    const pr = e.irisR * (ex === 'charging' ? 0.85 + 0.15 * Math.sin(t * 14) : 1);
    const ix = cx + look.x * (hw - pr - 1.5) + jit;
    const iy = cy + look.y * (hh - pr - 1.5) + e.lid * 2;
    disc(g, ix, iy, pr, e.iris, null);
    if (e.slit) px(g, '#100000', ix - 1.2, iy - 6, 2.4, 12);
    else if (e.pupilR > 0) disc(g, ix, iy, e.pupilR, '#0a0a10', null);
    px(g, e.hi, ix - pr * 0.45, iy - pr * 0.55, 2, 2);
  }
  // upper lid (also drives the blink and the angry slant)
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
    g.fillStyle = BEIGE;
    g.fill();
    g.beginPath();
    g.moveTo(outerX, yOuter);
    g.lineTo(innerX, yInner);
    g.lineWidth = 2.5;
    g.strokeStyle = OUT;
    g.stroke();
  }
  g.restore();
  poly(g, oct, null, OUT, 3);
  g.restore();
}

const BROW = {
  focus: { raise: 0, slope: 0.12, len: 20, th: 4 },
  angry: { raise: -1, slope: 0.55, len: 22, th: 5 },
  charging: { raise: -1, slope: 0.3, len: 20, th: 4 },
  open: { raise: 4, slope: -0.08, len: 18, th: 4 },
  hurt: { raise: 4, slope: -0.5, len: 20, th: 4 },
  dizzy: { raise: 1, slope: 0.25, len: 18, th: 4, flip: true },
  enraged: { raise: -2, slope: 0.8, len: 24, th: 6 },
};

function drawBrow(g, cx, cy, side, ex) {
  const b = BROW[ex];
  if (!b) return;
  const e = EYE[ex] || EYE.idle;
  const by = cy - e.h / 2 - 4 - b.raise;
  const slope = b.flip ? b.slope * -side : b.slope;
  const ox = cx + side * b.len / 2;
  const ix = cx - side * b.len / 2;
  const oy = by - slope * b.len / 2;
  const iy = by + slope * b.len / 2;
  poly(g, [[ox, oy], [ix, iy], [ix, iy + b.th], [ox, oy + b.th]], OUT, null);
}

function drawMouth(g, ex, feed, t) {
  const dark = '#0e0e14';
  if (ex === 'angry' || ex === 'enraged') {
    const big = ex === 'enraged';
    const top = big ? 7 : 9;
    const bot = big ? 21 : 19;
    px(g, OUT, -33, top - 2, 66, bot - top + 4);
    px(g, dark, -31, top, 62, bot - top);
    const n = 6;
    for (let i = 0; i < n; i++) {
      const x0 = -30 + i * 10;
      poly(g, [[x0, top], [x0 + 10, top], [x0 + 5, top + (big ? 8 : 5)]], WHITE, null);
    }
    for (let i = 0; i < n - 1; i++) {
      const x0 = -25 + i * 10;
      poly(g, [[x0, bot], [x0 + 10, bot], [x0 + 5, bot - (big ? 7 : 4.5)]], WHITE, null);
    }
    return;
  }
  if (ex === 'charging') {
    // wide evil grin
    const up = (x) => 9 + 5 * (1 - (x / 32) * (x / 32));
    const lo = (x) => up(x) + 5 + 3 * (1 - (x / 32) * (x / 32));
    const top = [];
    const bot = [];
    for (let x = -32; x <= 32; x += 8) { top.push([x, up(x)]); bot.unshift([x, lo(x)]); }
    poly(g, top.concat(bot), dark, OUT, 3);
    px(g, WHITE, -24, 13, 48, 3);
    for (let x = -20; x <= 20; x += 8) px(g, dark, x, 13, 1.5, 3);
    return;
  }
  if (ex === 'open' || ex === 'hurt') {
    const big = ex === 'hurt';
    const rx = big ? 11 : 8;
    const ry = big ? 8 : 6.5;
    const cy = 14;
    const c = 3;
    poly(g, [[-rx + c, cy - ry], [rx - c, cy - ry], [rx, cy - ry + c], [rx, cy + ry - c], [rx - c, cy + ry], [-rx + c, cy + ry], [-rx, cy + ry - c], [-rx, cy - ry + c]], dark, OUT, 3);
    px(g, WHITE, -rx + 4, cy + ry - 4, 2 * rx - 8, 2);
    return;
  }
  if (ex === 'dizzy') {
    g.save();
    g.beginPath();
    for (let x = -30; x <= 30; x += 3) {
      const y = 14 + Math.sin(x * 0.35 + t * 4) * 2.5;
      if (x === -30) g.moveTo(x, y); else g.lineTo(x, y);
    }
    g.lineWidth = 4;
    g.lineJoin = 'round';
    g.strokeStyle = OUT;
    g.stroke();
    g.restore();
    return;
  }
  if (ex === 'defeated') {
    g.save();
    g.beginPath();
    for (let x = -28; x <= 28; x += 4) {
      const y = 17 - 5 * (1 - (x / 28) * (x / 28));
      if (x === -28) g.moveTo(x, y); else g.lineTo(x, y);
    }
    g.lineWidth = 4;
    g.lineJoin = 'round';
    g.strokeStyle = OUT;
    g.stroke();
    g.restore();
    // a crumpled tongue of paper hanging out
    poly(g, [[-6, 16], [10, 16], [11, 27], [-4, 29]], WHITE, OUT, 2);
    px(g, '#9a9aa8', -2, 20, 9, 1.5);
    return;
  }
  // idle / focus: paper-slot line with a little paper tongue
  px(g, OUT, -30, 10, 60, 7);
  px(g, dark, -28, 12, 56, 3);
  const len = 3 + feed * 7;
  px(g, WHITE, -24, 12, 34, 3 + len);
  px(g, OUT, -24, 12 + 3 + len - 1.5, 34, 1.5);
}

function drawTint(g, tint) {
  if (!tint || !(tint.alpha > 0)) return;
  const white = /^(#fff|#ffffff|white)$/i.test(tint.color || '');
  g.save();
  g.globalCompositeOperation = tint.mode || (white ? 'lighter' : 'source-over');
  g.globalAlpha = clamp01(tint.alpha);
  g.fillStyle = tint.color || '#ffffff';
  g.fillRect(-48, -30, 96, 70);
  g.fillRect(-26, -52, 52, 22);
  g.fillRect(-42, 40, 12, 8);
  g.fillRect(30, 40, 12, 8);
  g.restore();
}

function drawSmoke(g, t, amt) {
  g.save();
  for (let i = 0; i < 7; i++) {
    const ph = fract(t * 0.85 + i / 7);
    const x = -22 + i * 7.5 + Math.sin(t * 2 + i * 1.7) * 5 * ph;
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
    const sx = hash(i + 3) < 0.5 ? -34 : 30;
    const sy = -26 + hash(i + 9) * 24;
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
    star(g, Math.cos(a) * 34, -64 + z * 8, 3.6 + z * 1.1, '#f8d800');
  }
}

// ================================================================ shared effect helpers
// Radial burst derived purely from (u - t0): no state, deterministic for any time.
function burst(g, u, t0, dur, ox, oy, o) {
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

function ringPulse(g, u, t0, cx, cy, r0, r1, dur, color, lw) {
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

// Dark toner dust sucked into (cx, cy) from radius R.
function suction(g, cx, cy, R, u, n, intensity) {
  if (intensity <= 0.01) return;
  g.save();
  for (let i = 0; i < n; i++) {
    const ph = fract(u * 0.8 + i / n + hash(i) * 0.37);
    const ang = hash(i + 40) * Math.PI * 2 + ph * 2.2;
    const r = R * Math.pow(1 - ph, 1.7) + 10;
    const sz = 2.5 + 4.5 * hash(i + 12) * (0.4 + ph);
    g.globalAlpha = clamp01(ph * 5) * intensity * 0.95;
    disc(g, cx + Math.cos(ang) * r, cy + Math.sin(ang) * r * 0.8, sz, i % 3 === 0 ? '#3a2060' : '#25182f', '#8a50d0', 1.5);
  }
  g.restore();
}

function popText(g, str, cx, cy, size, fill, u, t0, dur) {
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

function floatText(g, str, x, y0, rise, size, fill, stroke, u, t0, dur) {
  const tau = u - t0;
  if (tau < 0 || tau > dur) return;
  const sc = 0.5 + 0.5 * easeOutBack(seg(tau, 0, 0.2));
  g.save();
  g.translate(x, y0 + rise * easeOutCubic(seg(tau, 0, dur)));
  g.scale(sc, sc);
  g.globalAlpha = 1 - seg(tau, dur * 0.6, dur);
  g.font = `bold ${size}px ${FONT}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineJoin = 'round';
  g.strokeStyle = stroke;
  g.lineWidth = Math.max(4, size * 0.18);
  g.strokeText(str, 0, 0);
  g.fillStyle = fill;
  g.fillText(str, 0, 0);
  g.restore();
}

// ================================================================ THE FIGHT MOCKUP: layout and timeline
const PX = 990;
const PY = 327;
const PS = 360; // printer centre and size
const HX = 300;
const HY = 392;
const HS = 280; // hand ghost
const SC = { x: 330, y: 392 }; // shield arc centre
const MOUTH = { x: 950, y: 380 };
const WEAK = { x: PX, y: PY + 31 * (PS / 100) };
const WAVE_O = { x: HX + 40, y: HY };

const T_JAM0 = 2.2;
const T_JAM_END = 3.7;
const T_BALL_L0 = 3.7;
const BALL_DT = 0.075;
const BALL_FLIGHT = 0.55;
const T_BALL0 = T_BALL_L0 + BALL_FLIGHT; // first impact on the shield
const T_TONER0 = 5.2;
const T_WAVE0 = 6.45;
const WAVE_DIST = PX - 48 * (PS / 100) - WAVE_O.x;
const T_TONER_HIT = T_WAVE0 + 0.5 * (1 - Math.sqrt(1 - (WAVE_DIST - 30) / 670));
const T_TRAY0 = 8.4;
const T_BOLT0 = 9.6;
const BOLT_FLIGHT = 0.25;
const T_CRIT_HIT = T_BOLT0 + BOLT_FLIGHT;
const T_ENR0 = 11.4;
const T_VOLLEY0 = 12.15;
const T_HURT = T_VOLLEY0 + 0.5;
const T_HEAL = 14.9;
const T_HEART = 15.3;

// Hit-stops: the whole scene freezes for `d` seconds at nominal time `u`. Real loop = 16 s + stalls.
const STALLS = [{ u: T_BALL0, d: 0.04 }, { u: T_TONER_HIT, d: 0.08 }, { u: T_CRIT_HIT, d: 0.12 }];
const LOOP = 16 + STALLS.reduce((a, s) => a + s.d, 0);

function unwarp(t) {
  let off = 0;
  for (const s of STALLS) {
    const rs = s.u + off;
    if (t < rs) return t - off;
    if (t < rs + s.d) return s.u;
    off += s.d;
  }
  return t - off;
}

const SHAKES = [
  { u: 1.5, amp: 3, dur: 0.4 },
  { u: T_BALL0, amp: 2, dur: 0.12 },
  { u: T_TONER_HIT, amp: 8, dur: 0.25 },
  { u: T_CRIT_HIT, amp: 14, dur: 0.35 },
  { u: T_HURT, amp: 5, dur: 0.2 },
];

function shakeAt(u) {
  let ox = 0;
  let oy = 0;
  for (const ev of SHAKES) {
    const tau = u - ev.u;
    if (tau < 0 || tau >= ev.dur) continue;
    const a = ev.amp * Math.pow(1 - tau / ev.dur, 2);
    ox += a * Math.sin(u * 190 + ev.u * 5.1);
    oy += a * 0.8 * Math.cos(u * 163 + ev.u * 3.7);
  }
  return { x: ox, y: oy };
}

const PRINTER_EVENTS = [{ u: T_TONER_HIT, from: 9, to: 7 }, { u: T_CRIT_HIT, from: 7, to: 4 }];

function printerBar(u) {
  let cur = 9 * easeOutCubic(seg(u, 0.6, 1.8));
  let ghost = cur;
  for (const ev of PRINTER_EVENTS) {
    if (u < ev.u) continue;
    cur = ev.to;
    ghost = u < ev.u + 0.3 ? ev.from : lerp(ev.from, ev.to, easeInOut(seg(u, ev.u + 0.3, ev.u + 0.7)));
  }
  return { cur, ghost };
}

function lightLevel(u) {
  let l = 0.93 + 0.04 * Math.sin(u * 37) * Math.sin(u * 11);
  if (u < 1.7) {
    const hh = hash(Math.floor(u * 14));
    const f = hh > 0.5 ? 1 : 0.15 + hh * 0.5;
    l = lerp(l, f * 0.9, 1 - seg(u, 1.2, 1.7));
  }
  return l;
}

function redLevel(u) {
  const env = seg(u, T_ENR0, T_ENR0 + 0.3) * (1 - seg(u, 13.3, 13.6));
  const fl = 0.55 + 0.45 * Math.sin(u * 14) * Math.sin(u * 5.3 + 1);
  return env * clamp01(fl);
}

const KEYS = [
  [0, 'relaxed'], [2.5, 'relaxed'], [3.0, 'fist'], [5.3, 'fist'], [5.9, 'palm'], [7.3, 'palm'], [7.8, 'relaxed'],
  [8.7, 'relaxed'], [9.1, 'victory'], [10.9, 'victory'], [11.4, 'relaxed'], [13.8, 'relaxed'], [14.3, 'thumb_up'],
  [15.6, 'thumb_up'], [16.3, 'relaxed'],
];

function handPoints(u) {
  let i = 0;
  while (i < KEYS.length - 2 && u >= KEYS[i + 1][0]) i++;
  const a = KEYS[i];
  const b = KEYS[i + 1];
  const pa = syntheticHand(a[1], u);
  if (a[1] === b[1]) return pa;
  return lerpHand(pa, syntheticHand(b[1], u), easeInOut(seg(u, a[0], b[0])));
}

const READING = [[3.0, 3.4, 'fist'], [5.95, 6.45, 'palm'], [9.1, 9.6, 'victory'], [14.3, 14.9, 'thumb_up']];
const RECOG = [[3.4, 5.2, 'fist'], [6.45, 7.4, 'palm'], [9.6, 10.9, 'victory'], [14.9, 15.6, 'thumb_up']];
const HIGHLIGHT = { fist: [], palm: [], victory: ['index', 'middle'], thumb_up: ['thumb'] };

function ghostOptsAt(u) {
  let opts = { ...GHOST_STATES.neutral };
  for (const [a, b, pose] of READING) {
    if (u >= a && u < b) opts = { ...GHOST_STATES.reading, progress: seg(u, a, b), highlight: HIGHLIGHT[pose] };
  }
  for (const [a, b, pose] of RECOG) {
    if (u >= a && u < b) opts = { ...GHOST_STATES.recognised, progress: 1, highlight: HIGHLIGHT[pose], alpha: lerp(1, 0.85, seg(u, a + 0.3, b)) };
  }
  if (u >= T_HURT && u < T_HURT + 0.55) {
    const k = seg(u, T_HURT, T_HURT + 0.55);
    opts = { ...GHOST_STATES.lost, color: '#ff4040', alpha: 0.95 * (1 - k) + 0.3 * k, fillAlpha: 0.3 * (1 - k), glow: true, glowStrength: 2 * (1 - k) + 0.3 };
  }
  opts.alpha = (opts.alpha == null ? 1 : opts.alpha) * seg(u, 0.15, 0.7);
  return opts;
}

function hurtJitter(u) {
  const tau = u - T_HURT;
  if (tau < 0 || tau > 0.3) return { x: 0, y: 0 };
  const a = 9 * Math.pow(1 - tau / 0.3, 2);
  return { x: a * Math.sin(u * 150), y: a * 0.6 * Math.cos(u * 130) };
}

function handCentre(u) {
  const j = hurtJitter(u);
  return { x: HX + j.x, y: HY + j.y + Math.sin(u * 1.7) * 4 };
}

// ---------------------------------------------------------------- printer pose over the timeline
function printerPoseAt(u) {
  const p = {
    expr: 'idle', squash: 1, shakeX: 0, shakeY: 0, tray: 0, feed: 0, tint: null, glowColor: null, glow: 1,
    eyeLook: { x: -0.7 + 0.1 * Math.sin(u * 0.9), y: 0.1 }, t: u, lcd: null, eyeOpen: 1, rot: 0,
  };
  const spring = (t0, a, f, d) => { const tau = u - t0; return tau < 0 ? 0 : a * Math.exp(-tau * d) * Math.cos(tau * f); };
  const knock = (t0, amp, dur) => { const tau = u - t0; return tau < 0 ? 0 : amp * (1 - easeInOut(seg(tau, 0.04, dur))); };
  let flash = 0;

  if (u < T_JAM0) {
    p.eyeOpen = seg(u, 1.3, 1.5);
    p.expr = u < 1.45 ? 'idle' : 'angry';
    const word = 'POSSUÍDA';
    const n = Math.floor(seg(u, 0.5, 1.5) * 8.0001);
    p.lcd = u >= 1.5 ? word : word.slice(0, n) + (Math.floor(u * 8) % 2 === 0 && u >= 0.4 ? '_' : '');
    if (u >= 1.5) { p.shakeX = Math.sin(u * 85) * (1 - seg(u, 1.5, 1.95)) * 4; flash = 0.7 * (1 - seg(u, 1.45, 1.65)); }
  } else if (u < T_JAM_END) {
    const k = seg(u, T_JAM0, T_JAM_END);
    p.expr = 'angry';
    p.glowColor = '#ff9a20';
    p.glow = 0.25 + 0.75 * k;
    p.feed = k;
    p.shakeX = Math.sin(u * 70) * 6 * k;
    p.shakeY = Math.cos(u * 55) * 3.5 * k;
  } else if (u < T_TONER0) {
    p.expr = u < 4.7 ? 'angry' : 'focus';
    p.feed = 1 - seg(u, T_JAM_END, 4.5);
    p.glowColor = '#ff9a20';
    p.glow = 1 - seg(u, T_JAM_END, 4.1);
    let pulse = 0;
    for (let i = 0; i < 8; i++) {
      const tau = u - (T_BALL_L0 + i * BALL_DT);
      if (tau >= 0 && tau < 0.12) pulse = Math.max(pulse, 1 - tau / 0.12);
    }
    p.squash = 1 - 0.06 * pulse;
    p.shakeX = -pulse * 3;
  } else if (u < T_TONER_HIT) {
    const k = seg(u, T_TONER0, T_TONER_HIT);
    p.expr = 'charging';
    p.glowColor = '#a040ff';
    p.glow = 0.2 + 0.8 * k;
    p.squash = lerp(1, 0.9, easeOutCubic(seg(u, T_TONER0, T_TONER0 + 0.7)));
    p.shakeX = Math.sin(u * 62) * 4 * k;
    p.shakeY = Math.cos(u * 51) * 2 * k;
  } else if (u < T_TRAY0) {
    const tau = u - T_TONER_HIT;
    p.expr = tau < 0.75 ? 'hurt' : 'focus';
    p.shakeX = knock(T_TONER_HIT, 22, 0.6);
    p.squash = 1 + spring(T_TONER_HIT, -0.12, 17, 6);
    flash = tau < 0.14 ? 0.95 * (1 - tau / 0.14) : 0;
    p.glowColor = '#a040ff';
    p.glow = 0.9 * (1 - seg(u, T_TONER_HIT, T_TONER_HIT + 0.3));
  } else if (u < T_CRIT_HIT) {
    p.expr = u < T_TRAY0 + 0.1 ? 'focus' : 'open';
    p.tray = easeOutCubic(seg(u, 8.45, 8.9));
    p.glowColor = '#ffd040';
    p.glow = p.tray * (0.65 + 0.35 * Math.sin(u * 8));
    p.eyeLook = { x: -0.2, y: 0.3 };
  } else if (u < T_ENR0) {
    const tau = u - T_CRIT_HIT;
    p.expr = tau < 0.2 ? 'hurt' : u < 11.05 ? 'dizzy' : 'angry';
    p.tray = u < 10.7 ? 1 : 1 - easeInOut(seg(u, 10.7, 11.1));
    p.shakeX = knock(T_CRIT_HIT, 32, 0.8);
    p.squash = 1 + spring(T_CRIT_HIT, -0.16, 15, 5);
    p.rot = p.expr === 'dizzy' ? Math.sin(u * 5) * 0.05 : 0;
    flash = tau < 0.16 ? 1 * (1 - tau / 0.16) : 0;
    p.glowColor = '#ffd040';
    p.glow = 1 - seg(u, T_CRIT_HIT, T_CRIT_HIT + 0.35);
  } else {
    p.expr = 'enraged';
    const k = seg(u, T_ENR0, T_ENR0 + 0.5);
    p.tint = { color: '#ff2a10', alpha: 0.3 * k };
    p.glowColor = '#ff2020';
    p.glow = 0.3 * k * (0.7 + 0.3 * Math.sin(u * 11));
    p.eyeLook = u > 13.6 ? { x: -0.5, y: -0.5 } : p.eyeLook;
    p.shakeX = Math.sin(u * 45) * 1.2;
    let pulse = 0;
    for (let i = 0; i < 4; i++) {
      const tau = u - (T_VOLLEY0 + i * 0.08);
      if (tau >= 0 && tau < 0.12) pulse = Math.max(pulse, 1 - tau / 0.12);
    }
    p.squash = 1 - 0.06 * pulse;
    p.feed = u >= T_VOLLEY0 - 0.5 && u < T_VOLLEY0 + 0.4 ? 0.9 : 0;
  }
  if (flash > 0) p.tint = { color: '#ffffff', alpha: flash };
  return p;
}

// ---------------------------------------------------------------- background
function drawBackground(g, u, light, red) {
  g.save();
  const wall = g.createLinearGradient(0, 0, 0, 480);
  wall.addColorStop(0, '#131a29');
  wall.addColorStop(1, '#232d44');
  g.fillStyle = wall;
  g.fillRect(-14, -14, W + 28, 494);
  px(g, '#1b2438', -14, 404, W + 28, 70);
  px(g, '#2f3b58', -14, 400, W + 28, 4);
  // window
  const wx = 500;
  const wy = 130;
  const ww = 300;
  const wh = 215;
  px(g, '#10141f', wx - 10, wy - 10, ww + 20, wh + 20);
  const sky = g.createLinearGradient(0, wy, 0, wy + wh);
  sky.addColorStop(0, '#0b1430');
  sky.addColorStop(1, '#22335f');
  g.fillStyle = sky;
  g.fillRect(wx, wy, ww, wh);
  const moonG = g.createRadialGradient(wx + 235, wy + 50, 4, wx + 235, wy + 50, 54);
  moonG.addColorStop(0, 'rgba(210,225,255,0.55)');
  moonG.addColorStop(1, 'rgba(210,225,255,0)');
  g.fillStyle = moonG;
  g.fillRect(wx + 170, wy - 10, 130, 120);
  disc(g, wx + 235, wy + 50, 20, '#eef3ff', null);
  for (let i = 0; i < 11; i++) {
    const bw = 24;
    const bx = wx + 4 + i * 27;
    const bh = 40 + hash(i + 3) * 70;
    px(g, '#080d1c', bx, wy + wh - bh, bw, bh);
    for (let r = 0; r < 5; r++) {
      for (let c = 0; c < 3; c++) {
        if (hash(i * 17 + r * 5 + c) > 0.62) px(g, '#f4d878', bx + 3 + c * 7, wy + wh - bh + 6 + r * 11, 4, 5);
      }
    }
  }
  px(g, '#10141f', wx + ww / 2 - 4, wy, 8, wh);
  // blinds
  for (let y = wy; y < wy + 128; y += 16) {
    px(g, '#5a6783', wx, y, ww, 9);
    px(g, '#8896b8', wx, y, ww, 2);
    px(g, '#3a4560', wx, y + 7, ww, 2);
  }
  px(g, '#46526b', wx, wy + 128, ww, 8);
  px(g, '#8896b8', wx + 40, wy + 136, 3, 40);
  px(g, '#8896b8', wx + 36, wy + 174, 11, 9);
  px(g, '#2a3350', wx - 20, wy + wh + 10, ww + 40, 12);
  // desk surface
  const desk = g.createLinearGradient(0, 472, 0, H);
  desk.addColorStop(0, '#54402f');
  desk.addColorStop(0.45, '#3a2b22');
  desk.addColorStop(1, '#241a15');
  g.fillStyle = desk;
  g.fillRect(-14, 472, W + 28, H - 472 + 14);
  px(g, '#1d1410', -14, 472, W + 28, 6);
  px(g, 'rgba(255,230,200,0.12)', -14, 478, W + 28, 2);
  for (let i = 0; i < 8; i++) {
    const gy = 500 + i * 26;
    g.fillStyle = i % 2 ? 'rgba(0,0,0,0.10)' : 'rgba(255,230,200,0.05)';
    g.fillRect(40 + hash(i) * 200, gy, 380 + hash(i + 5) * 500, 2);
  }
  // moonlight bands from the window, falling down-left over wall and desk
  g.save();
  g.globalAlpha = 0.07 * light;
  for (let k = 0; k < 5; k++) {
    const x0 = wx + 16 + k * 62;
    poly(g, [[x0, wy + wh + 24], [x0 + 30, wy + wh + 24], [x0 + 30 - 250, 580], [x0 - 250, 580]], '#a0c0ff', null);
  }
  g.restore();
  // desk props
  drawSprite(g, 'mug', 700, 530, 60, { alpha: 0.9 });
  drawSprite(g, 'stapler', 620, 538, 68, { alpha: 0.9 });
  // ceiling fluorescent fixture and its cone of light
  const v = Math.round(110 + 130 * light);
  px(g, '#2a3350', 484, -14, 312, 34);
  px(g, red > 0.3 ? `rgb(${v},${Math.round(v * 0.35)},${Math.round(v * 0.3)})` : `rgb(${v},${v},${Math.min(255, v + 12)})`, 496, 4, 288, 12);
  g.save();
  g.globalCompositeOperation = 'lighter';
  const cone = g.createLinearGradient(0, 16, 0, 480);
  cone.addColorStop(0, withAlpha('#cfe0ff', 0.16 * light * (1 - red)));
  cone.addColorStop(1, withAlpha('#cfe0ff', 0));
  g.fillStyle = cone;
  poly(g, [[496, 16], [784, 16], [1090, 480], [190, 480]], cone, null);
  const coneR = g.createLinearGradient(0, 16, 0, 480);
  coneR.addColorStop(0, withAlpha('#ff3020', 0.2 * red));
  coneR.addColorStop(1, withAlpha('#ff3020', 0));
  poly(g, [[496, 16], [784, 16], [1090, 480], [190, 480]], coneR, null);
  g.restore();
  g.restore();
}

function drawAmbient(g, light, red) {
  g.save();
  const dark = (1 - light) * 0.6;
  if (dark > 0.005) {
    g.fillStyle = `rgba(4,6,14,${dark})`;
    g.fillRect(-14, -14, W + 28, H + 28);
  }
  if (red > 0.005) {
    g.globalCompositeOperation = 'lighter';
    g.fillStyle = `rgba(120,10,5,${0.16 * red})`;
    g.fillRect(-14, -14, W + 28, H + 28);
  }
  g.restore();
}

// ---------------------------------------------------------------- printer layer
function drawTimerRing(g, u) {
  const rings = [
    { a: T_JAM0, end: T_JAM_END, c: '#ff9a20' },
    { a: T_TONER0, end: T_TONER_HIT, c: '#b060ff' },
    { a: T_TRAY0, end: T_TRAY0 + 1.5, c: '#ffd040' },
  ];
  for (const r of rings) {
    if (u < r.a || u > r.end + 0.25) continue;
    const kEff = clamp01((Math.min(u, r.end) - r.a) / 1.5);
    const alpha = u <= r.end ? 1 : 1 - seg(u, r.end, r.end + 0.25);
    const R = 200 * (1 + 0.1 * (1 - kEff));
    g.save();
    g.globalAlpha = alpha;
    g.lineCap = 'round';
    g.lineWidth = 10;
    g.strokeStyle = 'rgba(255,255,255,0.14)';
    g.beginPath();
    g.arc(PX, 340, R, 0, Math.PI * 2);
    g.stroke();
    g.strokeStyle = r.c;
    g.beginPath();
    g.arc(PX, 340, R, -Math.PI / 2, -Math.PI / 2 + kEff * Math.PI * 2);
    g.stroke();
    g.globalCompositeOperation = 'lighter';
    g.globalAlpha = alpha * 0.35;
    g.lineWidth = 22;
    g.beginPath();
    g.arc(PX, 340, R, -Math.PI / 2, -Math.PI / 2 + kEff * Math.PI * 2);
    g.stroke();
    g.restore();
  }
}

function drawPrinterLayer(g, u) {
  g.save();
  ellipseFill(g, PX, 506, 205, 22, 'rgba(0,0,0,0.38)');
  g.restore();
  drawTimerRing(g, u);
  drawPrinter(g, PX, PY, PS, printerPoseAt(u));
  // toner dust streaming in during the telegraph
  const sI = seg(u, T_TONER0, T_TONER0 + 0.3) * (1 - seg(u, T_TONER_HIT, T_TONER_HIT + 0.15));
  suction(g, PX - 10, 360, 330, u, 30, sI);
}

// ---------------------------------------------------------------- player layer
const SHIELD_R0 = 150;
const SHIELD_R1 = 205;
const SHIELD_A = 0.82;

function sectorPath(g, ra, rb, aa, bb) {
  g.beginPath();
  g.arc(0, 0, rb, aa, bb);
  g.arc(0, 0, ra, bb, aa, true);
  g.closePath();
}

function impactPoint(i) {
  const th = (((i * 3) % 8) - 3.5) * 0.15;
  const r = SHIELD_R1 + 4;
  return { x: SC.x + Math.cos(th) * r, y: SC.y + Math.sin(th) * r, th };
}

function drawShield(g, u) {
  const out = 1 - easeInOut(seg(u, 4.9, 5.2));
  const sc = easeOutBack(seg(u, 3.45, 3.75)) * out;
  if (sc < 0.02) return;
  g.save();
  g.translate(SC.x, SC.y);
  g.scale(sc, sc);
  g.globalAlpha = clamp01(out * 1.2);
  const da = (2 * SHIELD_A) / 8;
  g.save();
  sectorPath(g, SHIELD_R0, SHIELD_R1, -SHIELD_A, SHIELD_A);
  g.clip();
  for (let r = 0; r < 2; r++) {
    const ra = lerp(SHIELD_R0, SHIELD_R1, r / 2);
    const rb = lerp(SHIELD_R0, SHIELD_R1, (r + 1) / 2);
    for (let c = -1; c < 9; c++) {
      const aa = -SHIELD_A + (c + (r % 2 ? 0.5 : 0)) * da;
      sectorPath(g, ra, rb, aa, aa + da);
      g.fillStyle = (c + r) % 2 ? 'rgba(80,130,245,0.62)' : 'rgba(40,90,205,0.62)';
      g.fill();
      g.lineWidth = 3;
      g.strokeStyle = 'rgba(190,215,255,0.85)';
      g.stroke();
    }
  }
  g.restore();
  sectorPath(g, SHIELD_R0, SHIELD_R1, -SHIELD_A, SHIELD_A);
  g.lineWidth = 5;
  g.lineJoin = 'round';
  g.strokeStyle = OUT;
  g.stroke();
  // flame emblem on the front brick
  px(g, '#ff8030', SHIELD_R1 - 28, -3, 14, 6);
  px(g, '#ffd040', SHIELD_R1 - 24, -9, 7, 6);
  g.globalCompositeOperation = 'lighter';
  g.strokeStyle = 'rgba(120,200,255,0.4)';
  g.lineWidth = 10;
  g.beginPath();
  g.arc(0, 0, SHIELD_R1 + 3, -SHIELD_A, SHIELD_A);
  g.stroke();
  g.restore();
  // impact glows on bricks
  g.save();
  g.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 8; i++) {
    const tau = u - (T_BALL_L0 + i * BALL_DT + BALL_FLIGHT);
    if (tau < 0 || tau > 0.3) continue;
    const ip = impactPoint(i);
    g.globalAlpha = (1 - tau / 0.3) * 0.9 * out;
    disc(g, ip.x, ip.y, 24 * (1 - tau / 0.3) + 6, 'rgba(180,225,255,0.8)', null);
  }
  g.restore();
}

function drawPlayer(g, u) {
  const c = handCentre(u);
  // soft light under the hand
  g.save();
  g.globalCompositeOperation = 'lighter';
  const gl = g.createRadialGradient(c.x, c.y, 10, c.x, c.y, 230);
  gl.addColorStop(0, 'rgba(90,200,220,0.16)');
  gl.addColorStop(1, 'rgba(90,200,220,0)');
  g.fillStyle = gl;
  g.fillRect(c.x - 230, c.y - 230, 460, 460);
  g.restore();
  const pts = placeHand(handPoints(u), c.x, c.y, HS, { mirror: false, rot: 0 });
  drawHandGhost(g, pts, ghostOptsAt(u));
  for (const [a, , ] of RECOG) ringPulse(g, u, a, c.x, c.y, 130, 210, 0.4, '#7fffd4', 6);
  drawShield(g, u);
}

function drawCup(g, u) {
  const tau = u - T_HEAL;
  if (tau < 0) return;
  const out = 1 - seg(u, 15.55, 15.85);
  if (out <= 0) return;
  const sc = easeOutBack(seg(u, T_HEAL, T_HEAL + 0.3)) * out;
  g.save();
  g.translate(300, 200 + Math.sin(u * 4) * 3);
  g.scale(sc, sc);
  g.globalAlpha = out;
  drawSprite(g, 'coffee', 0, 0, 100);
  g.restore();
  // soft green particles rising around the hand
  g.save();
  g.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 16; i++) {
    const ph = fract(tau * 0.9 + hash(i));
    const X = 300 + (hash(i + 20) - 0.5) * 280;
    const Y = 470 - ph * 270;
    g.globalAlpha = Math.sin(Math.PI * ph) * 0.65 * out;
    disc(g, X, Y, 4 + 6 * hash(i + 31), '#6dff90', null);
  }
  g.restore();
  // sparkles flying from the cup to the heart pip
  g.save();
  g.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 12; i++) {
    const k = (u - (T_HEAL + 0.05 + i * 0.03)) / 0.35;
    if (k < 0 || k > 1) continue;
    const e = easeInOut(k);
    const X = lerp(300, 294, e) + Math.sin(k * 9 + i) * 26 * (1 - e);
    const Y = lerp(200, 82, e);
    g.globalAlpha = 1 - k * 0.3;
    star(g, X, Y, 3, '#9dffb4');
  }
  g.restore();
}

// ---------------------------------------------------------------- projectiles and effects
function drawJamBalls(g, u) {
  for (let i = 0; i < 8; i++) {
    const tl = T_BALL_L0 + i * BALL_DT;
    const tau = u - tl;
    if (tau < 0) continue;
    const ip = impactPoint(i);
    burst(g, u, tl, 0.25, MOUTH.x - 20, MOUTH.y, { n: 4, speed: 70, size: 5, colors: ['#fafafa', '#d8d8e0'], seed: i * 7 + 1, a0: Math.PI * 0.6, spread: Math.PI * 0.8, square: true, alpha: 0.8 });
    if (tau < BALL_FLIGHT) {
      const s = tau / BALL_FLIGHT;
      const X = lerp(MOUTH.x, ip.x, s);
      const Y = lerp(MOUTH.y, ip.y, s) - Math.sin(Math.PI * s) * (70 + (i % 3) * 35);
      drawSprite(g, 'paper_ball', X, Y, 46, { rot: u * 9 + i });
    } else {
      const a = tau - BALL_FLIGHT;
      if (a < 0.95) {
        const sp = 220 + 40 * (i % 3);
        const X = ip.x + Math.cos(ip.th) * sp * a;
        const Y = ip.y + (Math.sin(ip.th) * sp - 260) * a + 750 * a * a;
        drawSprite(g, 'paper_ball', X, Y, 46, { rot: u * 14 + i, alpha: 1 - seg(a, 0.6, 0.95) });
      }
      burst(g, u, tl + BALL_FLIGHT, 0.3, ip.x, ip.y, { n: 8, speed: 280, size: 4.5, colors: ['#ffffff', '#bfe0ff'], seed: i * 11, square: true, additive: true });
    }
  }
}

function drawVolley(g, u) {
  for (let i = 0; i < 4; i++) {
    const tl = T_VOLLEY0 + i * 0.08;
    const tau = u - tl;
    if (tau < 0) continue;
    const tx = HX + 70 + (i % 2) * 14;
    const ty = HY - 50 + i * 34;
    burst(g, u, tl, 0.25, MOUTH.x - 20, MOUTH.y, { n: 4, speed: 70, size: 5, colors: ['#fafafa', '#ffb0a0'], seed: i * 5 + 3, a0: Math.PI * 0.6, spread: Math.PI * 0.8, square: true, alpha: 0.8 });
    if (tau < 0.5) {
      const s = tau / 0.5;
      const X = lerp(MOUTH.x, tx, s);
      const Y = lerp(MOUTH.y, ty, s) - Math.sin(Math.PI * s) * 40;
      drawSprite(g, 'paper_ball', X, Y, 50, { rot: u * 10 + i });
    } else {
      burst(g, u, tl + 0.5, 0.35, tx, ty, { n: 10, speed: 300, size: 5, colors: ['#ff5040', '#ffd0c0', '#ffffff'], seed: i * 13 + 2, square: true, additive: true });
    }
  }
}

function drawShockwave(g, u) {
  const tau = u - T_WAVE0;
  if (tau < 0 || tau > 0.8) return;
  const r = tau < 0.5 ? 30 + 670 * easeOutQuad(tau / 0.5) : 700 + (tau - 0.5) * 700;
  const a = 1 - seg(tau, 0.35, 0.8);
  const half = lerp(Math.PI, 1.1, seg(r, 60, 260));
  g.save();
  g.translate(WAVE_O.x, WAVE_O.y);
  g.globalCompositeOperation = 'lighter';
  g.lineCap = 'round';
  const arc = (rad, lw, col, al) => {
    g.globalAlpha = a * al;
    g.lineWidth = lw;
    g.strokeStyle = col;
    g.beginPath();
    g.arc(0, 0, Math.max(1, rad), -half, half);
    g.stroke();
  };
  arc(r, 30, '#4aa8e0', 0.28);
  arc(r, 11, '#7ad8f8', 1);
  arc(r - 9, 5, '#ffffff', 1);
  arc(r - 24, 3, '#7ad8f8', 0.6);
  g.globalAlpha = a;
  g.fillStyle = '#ffffff';
  for (let i = 0; i < 10; i++) {
    const ang = (hash(i + 4) - 0.5) * 2 * half * 0.95;
    g.fillRect(Math.cos(ang) * (r + 6) - 3, Math.sin(ang) * (r + 6) - 3, 6, 6);
  }
  g.restore();
}

function drawTonerPuff(g, u) {
  const tau = u - T_TONER_HIT;
  if (tau < 0 || tau > 1) return;
  const bx = PX + 48 * (PS / 100);
  const by = PY - 10;
  g.save();
  for (let i = 0; i < 10; i++) {
    const hh = hash(i + 60);
    const k = easeOutCubic(clamp01(tau / 0.9));
    const X = bx + (30 + hh * 160) * k;
    const Y = by + (hash(i + 70) - 0.6) * 150 * k - 20 * k;
    g.globalAlpha = (1 - seg(tau, 0.3, 1)) * 0.9;
    disc(g, X, Y, 12 + 26 * k * (0.5 + hh), i % 2 ? '#3a2060' : '#25182f', '#8a50d0', 3);
  }
  g.restore();
  burst(g, u, T_TONER_HIT, 0.7, bx, by, { n: 18, speed: 420, size: 6, colors: ['#25182f', '#6a38a8', '#8a50d0'], seed: 91, a0: -0.9, spread: 1.8, square: true });
}

function drawBolts(g, u) {
  const tau = u - T_BOLT0;
  const ph = handCentre(u);
  const pts = placeHand(handPoints(Math.min(u, T_BOLT0 + 0.5)), ph.x, ph.y, HS, { mirror: false, rot: 0 });
  const tips = [pts[8], pts[12]];
  g.save();
  g.globalCompositeOperation = 'lighter';
  if (u > T_BOLT0 - 0.35 && tau < 0) {
    const k = seg(u, T_BOLT0 - 0.35, T_BOLT0);
    for (const tp of tips) disc(g, tp.x, tp.y, 6 + 14 * k, `rgba(255,236,120,${0.35 + 0.4 * k})`, null);
  }
  if (tau >= 0 && tau < BOLT_FLIGHT + 0.12) {
    const k = clamp01(tau / BOLT_FLIGHT);
    const head = k * k;
    const tail = Math.max(0, head - 0.35);
    tips.forEach((tp, bi) => {
      const sx = tp.x;
      const sy = tp.y;
      const ty = WEAK.y + (bi ? 6 : -6);
      const N = 8;
      const path = [];
      for (let n = 0; n <= N; n++) {
        const f = lerp(tail, head, n / N);
        const off = Math.sin(n * 2.1 + u * 70 + bi * 3) * 7 * (1 - Math.abs(n / N - 0.5));
        path.push([lerp(sx, WEAK.x, f) + 0, lerp(sy, ty, f) + off]);
      }
      const stroke = (lw, col, al) => {
        g.globalAlpha = al;
        g.lineWidth = lw;
        g.strokeStyle = col;
        g.lineCap = 'round';
        g.lineJoin = 'round';
        g.beginPath();
        path.forEach((q, n) => { if (n === 0) g.moveTo(q[0], q[1]); else g.lineTo(q[0], q[1]); });
        g.stroke();
      };
      stroke(18, '#ffb020', 0.35);
      stroke(9, '#ffe27a', 0.8);
      stroke(4, '#ffffff', 1);
      const hd = path[path.length - 1];
      g.globalAlpha = 1;
      disc(g, hd[0], hd[1], 9, '#ffffff', null);
    });
  }
  g.restore();
}

function drawCritFx(g, u) {
  burst(g, u, T_CRIT_HIT, 0.7, WEAK.x, WEAK.y, { n: 22, speed: 520, size: 6, colors: ['#fff6a0', '#ffc020', '#ffffff'], seed: 5, square: true, additive: true });
  ringPulse(g, u, T_CRIT_HIT, WEAK.x, WEAK.y, 20, 230, 0.5, '#ffd040', 10);
  ringPulse(g, u, T_CRIT_HIT + 0.08, WEAK.x, WEAK.y, 10, 150, 0.4, '#ffffff', 5);
}

function drawHeartShards(g, u) {
  const tau = u - T_HURT;
  if (tau < 0 || tau > 0.9) return;
  const x0 = 70 + 4 * 56;
  const y0 = 82;
  g.save();
  g.globalAlpha = 1 - seg(tau, 0.5, 0.9);
  for (let i = 0; i < 8; i++) {
    const a = hash(i + 80) * Math.PI * 2;
    const sp = 90 + 130 * hash(i + 90);
    const X = x0 + Math.cos(a) * sp * tau;
    const Y = y0 + Math.sin(a) * sp * tau + 650 * tau * tau;
    const s = 6 + 6 * hash(i + 100);
    g.save();
    g.translate(X, Y);
    g.rotate(tau * (6 + i) * (i % 2 ? 1 : -1));
    px(g, OUT, -s / 2 - 2, -s / 2 - 2, s + 4, s + 4);
    px(g, i % 2 ? '#b01828' : '#d02828', -s / 2, -s / 2, s, s);
    g.restore();
  }
  g.restore();
}

function drawFlashes(g, u) {
  const flashes = [[T_TONER_HIT, 0.14, 0.14], [T_CRIT_HIT, 0.2, 0.3]];
  for (const [t0, dur, amp] of flashes) {
    const tau = u - t0;
    if (tau < 0 || tau > dur) continue;
    g.save();
    g.globalCompositeOperation = 'lighter';
    g.fillStyle = `rgba(255,255,255,${amp * (1 - tau / dur)})`;
    g.fillRect(-14, -14, W + 28, H + 28);
    g.restore();
  }
  ringPulse(g, u, T_TONER_HIT, PX - 170, 345, 20, 150, 0.4, '#7ad8f8', 8);
}

function drawEffects(g, u) {
  drawJamBalls(g, u);
  drawShockwave(g, u);
  drawTonerPuff(g, u);
  drawBolts(g, u);
  drawCritFx(g, u);
  drawVolley(g, u);
  drawCup(g, u);
  drawFlashes(g, u);
}

// ---------------------------------------------------------------- HUD
function drawHud(g, u) {
  kit.panel(g, 24, 14, 440, 102, { title: 'VOCÊ' });
  for (let i = 0; i < 5; i++) {
    let alpha = 1;
    let sc = 1;
    if (i === 4) {
      if (u >= T_HURT && u < T_HEART) alpha = 0.25;
      else if (u >= T_HEART) sc = 0.3 + 0.7 * easeOutBack(seg(u, T_HEART, T_HEART + 0.4));
    }
    g.save();
    g.translate(70 + i * 56, 82);
    g.scale(sc, sc);
    drawSprite(g, 'heart', 0, 0, 44, { alpha });
    g.restore();
  }
  ringPulse(g, u, T_HEART, 70 + 4 * 56, 82, 16, 56, 0.4, '#7dffa0', 6);

  kit.panel(g, 776, 14, 480, 102, { title: 'IMPRESSORA' });
  kit.panel(g, 792, 54, 448, 52, { sunken: true });
  const bar = printerBar(u);
  const sw = (436 - 33) / 12;
  for (let i = 0; i < 12; i++) {
    const x = 798 + i * (sw + 3);
    px(g, '#3a0a0a', x, 60, sw, 40);
    const gf = clamp01(bar.ghost - i);
    if (gf > 0) px(g, '#ffffff', x, 60, sw * gf, 40);
    const cf = clamp01(bar.cur - i);
    if (cf > 0) {
      px(g, '#c00000', x, 60, sw * cf, 40);
      px(g, '#ff5a5a', x, 60, sw * cf, 5);
    }
  }
}

const CARDS = [
  { a: 2.25, b: 5.05, pose: 'fist', head: 'PUNHO =', tail: 'Firewall' },
  { a: 5.25, b: 7.25, pose: 'palm', head: 'MÃO ABERTA =', tail: 'Interromper' },
  { a: 8.45, b: 10.7, pose: 'victory', head: 'V =', tail: 'Tiro duplo' },
  { a: 13.65, b: 15.7, pose: 'thumb_up', head: 'JOINHA =', tail: 'Café (+1)' },
];

function drawHintCard(g, u) {
  for (const c of CARDS) {
    if (u < c.a || u > c.b + 0.25) continue;
    const kIn = easeOutBack(seg(u, c.a, c.a + 0.3));
    const out = 1 - seg(u, c.b, c.b + 0.25);
    g.save();
    g.translate(300, 610);
    g.scale(0.6 + 0.4 * kIn, 0.6 + 0.4 * kIn);
    g.globalAlpha = clamp01(out) * clamp01(kIn * 2);
    kit.panel(g, -190, -58, 380, 116, { title: 'Gesto' });
    const pts = placeHand(syntheticHand(c.pose, u), -190 + 58, 18, 78, { mirror: false, rot: 0 });
    px(g, '#101a2a', -190 + 14, -22, 86, 76);
    drawHandGhost(g, pts, { ...GHOST_STATES.recognised, lineWidth: 2.5, glowStrength: 0.8 });
    kit.text(g, c.head, -190 + 112, 14, { size: 26, bold: true, color: kit.PAL.blue });
    kit.text(g, c.tail, -190 + 112, 46, { size: 24, bold: true, color: kit.PAL.text });
    g.restore();
  }
}

function drawTexts(g, u) {
  popText(g, 'A impressora foi possuída!', 640, 236, 54, '#ff6a50', u, 0.3, 1.8);
  popText(g, 'Bloqueado!', 560, 236, 60, '#7dffa0', u, T_BALL0, 1.0);
  popText(g, 'Interrompido!', 600, 236, 60, '#7ad8f8', u, T_TONER_HIT, 1.0);
  floatText(g, '-2', 1010, 250, -90, 64, '#ffffff', '#c00000', u, T_TONER_HIT, 1.0);
  popText(g, 'CRÍTICO! -3', 640, 236, 78, '#ffe040', u, T_CRIT_HIT, 1.3);
  popText(g, 'A impressora está furiosa!', 640, 236, 52, '#ff4030', u, 11.45, 1.2);
  popText(g, 'Você levou dano!', 430, 236, 52, '#ff5050', u, T_HURT, 1.0);
  floatText(g, '+1', 372, 190, -90, 60, '#5dff7a', '#0a4a1a', u, T_HEAL, 1.0);
}

const BEATS = [
  [0, '1 · Abertura'], [2.2, '2 · Rajada de papel → Firewall'], [5.2, '3 · Toner → Onda de choque'],
  [8.4, '4 · Bandeja → Tiro duplo'], [11.4, '5 · Fúria e dano'], [13.6, '6 · Café'],
];

function drawCaption(g, u) {
  let label = BEATS[0][1];
  for (const b of BEATS) if (u >= b[0]) label = b[1];
  g.save();
  g.fillStyle = 'rgba(5,7,13,0.9)';
  g.fillRect(0, 684, W, 36);
  const fill = u / 16;
  g.fillStyle = '#3a5a9a';
  g.fillRect(0, 684, W * clamp01(fill), 3);
  BEATS.forEach((b) => { g.fillStyle = '#d8e4ff'; g.fillRect((b[0] / 16) * W, 684, 2, 3); });
  g.font = `bold 22px ${FONT}`;
  g.textBaseline = 'middle';
  g.textAlign = 'left';
  g.fillStyle = '#d8e4ff';
  g.fillText(label, 24, 703);
  g.textAlign = 'right';
  g.font = `20px ${FONT}`;
  g.fillStyle = '#8ea0c8';
  g.fillText('Duelo com a Impressora · proposta de revamp', W - 24, 703);
  g.restore();
}

function drawVignette(g, u) {
  const hit = u >= T_HURT ? (1 - seg(u, T_HURT, T_HURT + 0.8)) * (0.75 + 0.25 * Math.sin(u * 26)) : 0;
  const base = 0.14 * seg(u, T_ENR0, T_ENR0 + 0.5) * (1 - seg(u, 13.4, 13.7));
  const a = Math.max(hit, base);
  if (a <= 0.005) return;
  g.save();
  const grd = g.createRadialGradient(640, 360, 260, 640, 360, 780);
  grd.addColorStop(0, 'rgba(220,0,0,0)');
  grd.addColorStop(1, 'rgba(220,0,0,1)');
  g.globalAlpha = clamp01(a);
  g.fillStyle = grd;
  g.fillRect(0, 0, W, 684);
  g.restore();
}

export function frame(g, t) {
  const tr = ((t % LOOP) + LOOP) % LOOP;
  const u = unwarp(tr);
  const sh = shakeAt(u);
  const light = lightLevel(u);
  const red = redLevel(u);
  g.save();
  g.fillStyle = '#05070d';
  g.fillRect(0, 0, W, H);
  g.save();
  g.translate(sh.x, sh.y);
  drawBackground(g, u, light, red);
  drawPrinterLayer(g, u);
  drawPlayer(g, u);
  drawEffects(g, u);
  drawAmbient(g, light, red);
  drawHud(g, u);
  drawHeartShards(g, u);
  drawHintCard(g, u);
  drawTexts(g, u);
  g.restore();
  drawVignette(g, u);
  const fade = Math.max(1 - seg(u, 0, 0.4), seg(u, 15.55, 16));
  if (fade > 0.002) {
    g.save();
    g.fillStyle = `rgba(0,0,0,${fade})`;
    g.fillRect(0, 0, W, 684);
    g.restore();
  }
  drawCaption(g, u);
  g.restore();
}

export function mountAfter(canvas) {
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext('2d');
  let on = true;
  let raf = 0;
  const t0 = performance.now();
  const tick = (now) => {
    if (!on) return;
    frame(g, ((now - t0) / 1000) % LOOP);
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
  return () => { on = false; cancelAnimationFrame(raf); };
}

// ================================================================ "antes": one frame of the CURRENT game
export function mountBefore(canvas) {
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext('2d');
  const ctx = { W, H, rng: () => 0.1, sfx: { play() {} }, art: { draw: drawSprite }, kit, exit() {} };
  const game = createGame(ctx);
  game.start();
  const absent = {
    t: 0, present: false, x: 0.5, y: 0.5, vx: 0, vy: 0, speed: 0,
    pinch: false, pinchStart: false, pinchEnd: false, pinchDist: 1, pose: 'none', poseHeld: 0, hands: [],
  };
  let n = 0;
  while (game.state.phase !== 'telegraph' && n < 5000) { game.update(1 / 60, absent); n++; }
  for (let i = 0; i < 8; i++) game.update(1 / 60, absent);
  game.draw(g);
}

// ================================================================ expression sheet
const TILE_LT = 4;
const TILE_LABELS = ['Parada', 'Rajada de papel', 'Carga de toner', 'Bandeja aberta', 'Dano', 'Tonta', 'Enfurecida', 'Derrotada'];

function tilePose(i, lt, t) {
  const p = { expr: 'idle', squash: 1, shakeX: 0, shakeY: 0, tray: 0, feed: 0, tint: null, glowColor: null, glow: 1, eyeLook: { x: 0.4 * Math.sin(t * 0.7), y: 0.1 }, t, rot: 0 };
  const fadeEnd = 1 - seg(lt, 3.5, 4);
  if (i === 1) {
    const k = seg(lt, 0.2, 3.4) * fadeEnd;
    p.expr = 'angry'; p.glowColor = '#ff9a20'; p.glow = k; p.feed = k;
    p.shakeX = Math.sin(t * 70) * 6 * k; p.shakeY = Math.cos(t * 55) * 3 * k;
    p.eyeLook = { x: -0.5, y: 0.1 };
  } else if (i === 2) {
    const k = seg(lt, 0.2, 3.4) * fadeEnd;
    p.expr = 'charging'; p.glowColor = '#a040ff'; p.glow = k;
    p.squash = lerp(1, 0.9, easeOutCubic(seg(lt, 0.2, 1.2)) * fadeEnd);
    p.shakeX = Math.sin(t * 62) * 3.5 * k; p.shakeY = Math.cos(t * 51) * 2 * k;
    p.eyeLook = { x: -0.5, y: 0 };
  } else if (i === 3) {
    p.tray = easeOutCubic(seg(lt, 0.3, 0.9)) * (1 - easeInOut(seg(lt, 3.3, 3.8)));
    p.expr = p.tray > 0.05 ? 'open' : 'focus';
    p.glowColor = '#ffd040'; p.glow = p.tray * (0.6 + 0.4 * Math.sin(t * 7));
  } else if (i === 4) {
    const hit = 0.9;
    const tau = lt - hit;
    p.expr = lt >= hit && lt < 2.4 ? 'hurt' : 'idle';
    if (tau >= 0) {
      p.shakeX = 10 * (1 - easeInOut(seg(tau, 0.04, 0.6)));
      p.squash = 1 - 0.1 * Math.exp(-tau * 7) * Math.cos(tau * 16);
      if (tau < 2 / 60) p.tint = { color: '#ffffff', alpha: 0.95 };
    }
  } else if (i === 5) {
    p.expr = 'dizzy'; p.rot = Math.sin(t * 3) * 0.07; p.shakeX = Math.sin(t * 3) * 9;
    p.squash = 1 + 0.02 * Math.sin(t * 6); p.eyeLook = { x: 0, y: 0 };
  } else if (i === 6) {
    p.expr = 'enraged'; p.tint = { color: '#ff2a10', alpha: 0.3 };
    p.glowColor = '#ff2020'; p.glow = 0.35 * (0.7 + 0.3 * Math.sin(t * 11));
    p.shakeX = Math.sin(t * 45) * 1.2; p.eyeLook = { x: -0.4, y: 0 };
  } else if (i === 7) {
    p.expr = 'defeated';
    p.squash = lerp(1, 0.8, easeOutCubic(seg(lt, 0.1, 0.9)) * (1 - easeInOut(seg(lt, 3.6, 4))));
    p.rot = 0.02;
  }
  return p;
}

function tileFxAfter(g, i, cx, cy, size, lt, t) {
  const s = size / 100;
  if (i === 2) {
    const k = seg(lt, 0.2, 1.0) * (1 - seg(lt, 3.5, 4));
    suction(g, cx, cy + 4 * s, 125, t, 22, k);
  } else if (i === 4) {
    const tau = lt - 0.9;
    if (tau >= 0 && tau < 0.18) {
      g.save();
      g.globalCompositeOperation = 'lighter';
      g.globalAlpha = 1 - tau / 0.18;
      g.strokeStyle = '#ffffff';
      g.lineWidth = 4;
      g.beginPath();
      for (let a = 0; a < 8; a++) {
        const ang = (a / 8) * Math.PI * 2;
        const r0 = 12 + tau * 120;
        const r1 = r0 + 26;
        g.moveTo(cx - 92 + Math.cos(ang) * r0, cy + Math.sin(ang) * r0);
        g.lineTo(cx - 92 + Math.cos(ang) * r1, cy + Math.sin(ang) * r1);
      }
      g.stroke();
      g.restore();
    }
  } else if (i === 7) {
    const tau = lt - 0.7;
    if (tau >= 0) {
      const k = clamp01(tau / 3);
      g.save();
      g.translate(cx + 20 + 70 * easeOutCubic(k), cy + 20 * s * 0.5 + 66 * k + Math.sin(k * 9) * 6);
      g.rotate(0.3 + k * 1.2 + Math.sin(k * 9) * 0.2);
      g.globalAlpha = 1 - seg(lt, 3.5, 4);
      box(g, -18, -23, 36, 46, WHITE, 2.5);
      px(g, '#9a9aa8', -11, -12, 22, 2);
      px(g, '#9a9aa8', -11, -5, 16, 2);
      px(g, '#9a9aa8', -11, 2, 20, 2);
      g.restore();
    }
  }
}

function drawTile(g, i, x, y, t) {
  const w = 290;
  const h = 290;
  const lt = t % TILE_LT;
  const size = 190;
  const cx = x + w / 2;
  const cy = y + 134;
  g.save();
  g.beginPath();
  g.rect(x, y, w, h);
  g.clip();
  const bg = g.createLinearGradient(0, y, 0, y + h);
  bg.addColorStop(0, '#1c2a4c');
  bg.addColorStop(1, '#101a33');
  g.fillStyle = bg;
  g.fillRect(x, y, w, h);
  px(g, '#2a2234', x, y + 224, w, 24);
  px(g, 'rgba(255,255,255,0.06)', x, y + 224, w, 2);
  ellipseFill(g, cx, y + 228, 92, 10, 'rgba(0,0,0,0.4)');
  drawPrinter(g, cx, cy, size, tilePose(i, lt, t));
  tileFxAfter(g, i, cx, cy, size, lt, t);
  px(g, '#0a1226', x, y + 246, w, 44);
  g.font = `bold 24px ${FONT}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = '#ffffff';
  g.fillText(TILE_LABELS[i], cx, y + 268);
  g.restore();
  g.save();
  g.strokeStyle = '#4a5f9a';
  g.lineWidth = 2;
  g.strokeRect(x + 1, y + 1, w - 2, h - 2);
  g.restore();
}

export function expressionSheet(g, t) {
  g.save();
  g.fillStyle = '#0c1426';
  g.fillRect(0, 0, W, H);
  g.font = `bold 38px ${FONT}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = '#ffffff';
  g.fillText('Impressora — expressões e estados', 640, 46);
  px(g, '#2fb5b0', 440, 72, 400, 3);
  for (let i = 0; i < 8; i++) drawTile(g, i, 30 + (i % 4) * 310, 92 + Math.floor(i / 4) * 308, t);
  g.restore();
}

export function mountExpressions(canvas) {
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext('2d');
  let on = true;
  let raf = 0;
  const t0 = performance.now();
  const tick = (now) => {
    if (!on) return;
    expressionSheet(g, (now - t0) / 1000);
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
  return () => { on = false; cancelAnimationFrame(raf); };
}

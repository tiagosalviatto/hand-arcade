// The possessed printer: a procedural canvas rig, ported from the approved prototype
// proposta/mock/duel.js (drawPrinter) and extended with two more faces (smug, panic), face
// cross-fading and a few extra knobs. Pure canvas drawing, importable in Node.
//
// Local box: x -48..48, y -52..48 (paper stack top .. feet). `size` maps 100 local units, like the sprites.
import {
  FONT, OUT, BEIGE, BEIGE_HI, BEIGE_LO, GREY_LO, SCREEN, WHITE,
  clamp01, lerp, fract, hash, withAlpha, px, box, poly, disc, star,
} from './printer-util.js';

const BASE = 48; // squash pivot: the feet line

export const EXPRESSIONS = ['idle', 'focus', 'angry', 'charging', 'open', 'hurt', 'dizzy', 'enraged', 'defeated', 'smug', 'panic'];

const LCD_DEFAULT = {
  idle: 'PRONTA', focus: 'ALVO', angry: 'JAM!', charging: 'TONER', open: 'ABERTA', hurt: 'AI!', dizzy: '???',
  enraged: 'FÚRIA', defeated: 'ERRO', smug: 'HA HA', panic: '!!!',
};

// pose: {
//   expr, prevExpr?, mix?        face to show and, while cross-fading, the face it comes from + how much of `expr` (0..1)
//   squash, shakeX, shakeY, rot  body deformation (squash keeps volume; rot is about the feet)
//   tray (0..1), feed (0..1)     weak-spot drawer, paper feeding out of the top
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
    tray: Number.isFinite(p.tray) ? clamp01(p.tray) : 0,
    feed: Number.isFinite(p.feed) ? clamp01(p.feed) : 0,
    tint: p.tint || null,
    glowColor: p.glowColor || null,
    eyeLook: { x: Math.max(-1, Math.min(1, Number(look.x) || 0)), y: Math.max(-1, Math.min(1, Number(look.y) || 0)) },
    t: Number(p.t) || 0,
    glow: p.glow == null ? 1 : Math.max(0, p.glow),
    lcd: p.lcd == null ? null : String(p.lcd),
    eyeOpen: p.eyeOpen == null ? 1 : clamp01(p.eyeOpen),
    rot: Number(p.rot) || 0,
    sweat: Number.isFinite(p.sweat) ? clamp01(p.sweat) : 0,
    smoke: Number.isFinite(p.smoke) ? clamp01(p.smoke) : 0,
  };
}

export function drawPrinter(g, x, y, size, pose) {
  const p = normPose(pose);
  const s = size / 100;
  const t = p.t;
  const enr = p.expr === 'enraged';
  const bobF = enr ? 9 : p.expr === 'dizzy' ? 1.6 : p.expr === 'panic' ? 7 : 2.2;
  const bobA = p.expr === 'defeated' ? 0 : enr ? 0.03 : p.expr === 'panic' ? 0.02 : 0.012;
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
  // Face: cross-fade from the previous expression (opaque) to the new one (growing alpha).
  if (p.mix < 0.999 && p.prevExpr !== ex) drawFace(g, p, p.prevExpr, 1, s, t);
  drawFace(g, p, ex, p.mix, s, t);
  drawTint(g, p.tint);
  const smoke = Math.max(ex === 'enraged' ? 1 : ex === 'defeated' ? 0.4 : 0, p.smoke) * (ex === p.prevExpr ? 1 : Math.max(0.35, p.mix));
  if (smoke > 0.01) drawSmoke(g, t, smoke);
  if (ex === 'defeated') drawSparks(g, t * p.mix);
  if (ex === 'dizzy') drawStars(g, t);
  if (p.sweat > 0.02 || ex === 'panic') drawSweat(g, t, Math.max(p.sweat, ex === 'panic' ? 1 : 0));
}

function drawFace(g, p, ex, alpha, s, t) {
  if (alpha <= 0.004) return;
  g.save();
  g.globalAlpha = alpha;
  drawLCD(g, p, ex, s, t);
  const calm = ex === 'idle' || ex === 'focus' || ex === 'smug';
  const blink = calm ? Math.max(blinkAt(t, 3.4, 0.15, 0), blinkAt(t, 10.2, 0.12, 0.3)) : 0;
  const open = p.eyeOpen;
  drawEye(g, -30, -7, -1, ex, p.eyeLook, t, open, blink);
  drawEye(g, -2, -7, 1, ex, p.eyeLook, t, open, blink);
  if (open > 0.5) {
    drawBrow(g, -30, -7, -1, ex);
    drawBrow(g, -2, -7, 1, ex);
  }
  drawMouth(g, ex, p.feed, t);
  g.restore();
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
  else if (ex === 'smug') led = '#c0ff40';
  else if (ex === 'panic') led = Math.sin(t * 28) > 0 ? '#ffaa00' : '#703000';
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

function drawLCD(g, p, ex, s, t) {
  let bg = SCREEN;
  let fg = '#06302d';
  if (ex === 'angry') { bg = '#ff3a30'; fg = '#2a0000'; }
  else if (ex === 'enraged') { bg = Math.sin(t * 20) > 0.3 ? '#ff7a60' : '#ff3020'; fg = '#2a0000'; }
  else if (ex === 'charging') { bg = '#a060e8'; fg = '#1a0838'; }
  else if (ex === 'open') { bg = '#f8d800'; fg = '#3a2a00'; }
  else if (ex === 'hurt') { bg = '#e8f8f6'; fg = '#06302d'; }
  else if (ex === 'defeated') { bg = '#0000a8'; fg = '#ffffff'; }
  else if (ex === 'panic') { bg = Math.sin(t * 18) > 0 ? '#ffb030' : '#ff7020'; fg = '#3a1a00'; }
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
  // smug: heavy lids, a little slant the other way, pleased with itself
  smug: { w: 19, h: 16, lid: 0.5, slant: -0.12, sclera: WHITE, iris: '#2a2a36', irisR: 6, pupilR: 3, hi: WHITE },
  // panic: huge eyes, tiny shaking pupils
  panic: { w: 23, h: 24, lid: 0, slant: -0.12, sclera: WHITE, iris: '#2a2a36', irisR: 3.2, pupilR: 1.6, hi: WHITE },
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
    const jit = ex === 'hurt' ? Math.sin(t * 60) * 1.4 : ex === 'panic' ? Math.sin(t * 43 + side) * 2.2 : 0;
    const jitY = ex === 'panic' ? Math.cos(t * 37 + side) * 1.8 : 0;
    const pr = e.irisR * (ex === 'charging' ? 0.85 + 0.15 * Math.sin(t * 14) : 1);
    const ix = cx + look.x * (hw - pr - 1.5) + jit;
    const iy = cy + look.y * (hh - pr - 1.5) + e.lid * 2 + jitY;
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
  smug: { raise: 3, slope: -0.18, len: 20, th: 4 },
  panic: { raise: 5, slope: -0.55, len: 20, th: 4 },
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
  if (ex === 'charging' || ex === 'smug') {
    // wide evil grin; the smug one is shallower and has a paper tongue poking out
    const smug = ex === 'smug';
    const d1 = smug ? 3.5 : 5;
    const d2 = smug ? 2 : 3;
    const up = (x) => 9 + d1 * (1 - (x / 32) * (x / 32));
    const lo = (x) => up(x) + 5 + d2 * (1 - (x / 32) * (x / 32));
    const top = [];
    const bot = [];
    for (let x = -32; x <= 32; x += 8) { top.push([x, up(x)]); bot.unshift([x, lo(x)]); }
    poly(g, top.concat(bot), dark, OUT, 3);
    px(g, WHITE, -24, 13, 48, 3);
    for (let x = -20; x <= 20; x += 8) px(g, dark, x, 13, 1.5, 3);
    if (smug) {
      const wag = Math.sin(t * 5) * 1.5;
      poly(g, [[8, 19], [20, 19], [21 + wag, 28], [10 + wag, 30]], '#ff8aa0', OUT, 2);
      px(g, '#d05070', 14 + wag * 0.5, 21, 1.5, 6);
    }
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
  if (ex === 'panic') {
    // chattering mouth: a wide dark slot whose teeth jitter
    const shake = Math.sin(t * 50) * 1.4;
    px(g, OUT, -27, 8, 54, 17);
    px(g, dark, -25, 10, 50, 13);
    for (let i = 0; i < 5; i++) {
      const x0 = -24 + i * 10 + shake;
      poly(g, [[x0, 10], [x0 + 10, 10], [x0 + 5, 16]], WHITE, null);
    }
    px(g, '#ff8aa0', -10 + shake * 0.5, 18, 20, 4);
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

// Sweat drops flung off the top corners, for the panicking printer.
function drawSweat(g, t, amt) {
  g.save();
  for (let i = 0; i < 4; i++) {
    const side = i % 2 ? 1 : -1;
    const ph = fract(t * 1.7 + i * 0.27);
    const x = side * (38 + ph * 26);
    const y = -34 + ph * 26 + 46 * ph * ph;
    g.globalAlpha = Math.min(1, (1 - ph) * 1.6) * amt;
    disc(g, x, y, 3.6, '#8fdcff', OUT, 1.5);
    px(g, '#ffffff', x - 1.5, y - 2, 1.5, 1.5);
  }
  g.restore();
}

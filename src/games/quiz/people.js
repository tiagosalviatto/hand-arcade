// The people of Office Quizz: the host and the two contestants. Pure canvas 2D, importable in Node, no clock, no
// randomness: everything is a function of the pose, made of continuous dials the view springs between.
//
// drawContestant(g, x, y, s, look, pose): (x, y) = middle of the chest where the desk hides it. look = LOOKS[0|1].
// drawHost(g, x, y, s, pose): (x, y) = middle of the chest at the bottom of the screen.
// Local units: y grows downward, chest bottom is y = 0.
import { OUT, clamp01, lerp, hash } from '../spell/printer-util.js';

export const LOOKS = [
  { side: 1, skin: '#e8b48c', skinLo: '#c48a64', hair: '#3a2b22', shirt: '#2f8de8', shirtLo: '#1c5fb0', tie: '#ffd34d', style: 'short' },
  { side: -1, skin: '#a86f4a', skinLo: '#80502f', hair: '#241a18', shirt: '#f08a24', shirtLo: '#b8630c', tie: '#fff4dc', style: 'puff' },
];

function shape(g, fill, lw = 4) {
  g.fillStyle = fill;
  g.fill();
  if (lw > 0) { g.lineWidth = lw; g.lineJoin = 'round'; g.strokeStyle = OUT; g.stroke(); }
}

function limb(g, x0, y0, x1, y1, x2, y2, w, color) {
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(x0, y0);
  g.quadraticCurveTo(x1, y1, x2, y2);
  g.strokeStyle = OUT; g.lineWidth = w + 8; g.stroke();
  g.strokeStyle = color; g.lineWidth = w; g.stroke();
}

function disc(g, x, y, r, fill, lw = 4) { g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); shape(g, fill, lw); }

// Eyes, brows and mouth around (0, 0), shared by everybody. k = size.
function face(g, k, p, skinLo, hair) {
  const brow = p.brow || 0;
  const mouth = p.mouth || 0;
  const open = clamp01(p.open || 0);
  const eye = p.eye === undefined ? 1 : p.eye;
  const lx = Math.max(-1, Math.min(1, p.lookX || 0));
  const ly = Math.max(-1, Math.min(1, p.lookY || 0));
  for (let side = -1; side <= 1; side += 2) {
    const ex = side * 19 * k;
    const eh = 11 * k * Math.max(0.08, eye) * (1 + Math.max(0, brow) * 0.2);
    g.beginPath(); g.ellipse(ex, -4 * k, 10.5 * k, eh, 0, 0, Math.PI * 2); shape(g, '#ffffff', 3);
    if (eye > 0.25) disc(g, ex + lx * 4.5 * k, -4 * k + ly * 4 * k, 4.6 * k, OUT, 0);
    g.save();
    g.translate(ex, -22 * k - brow * 5 * k);
    g.rotate(brow * -0.35 * side * (brow < 0 ? -1 : 0.4) * -1);
    g.fillStyle = hair;
    g.fillRect(-11 * k, -3 * k, 22 * k, 6 * k);
    g.restore();
  }
  g.beginPath();
  g.moveTo(-3 * k, 2 * k); g.quadraticCurveTo(-8 * k, 13 * k, 3 * k, 13 * k);
  g.strokeStyle = skinLo; g.lineWidth = 3.5 * k; g.lineCap = 'round'; g.stroke();
  if (open > 0.06) {
    g.beginPath();
    if (mouth > 0.2) {                          // laughing: a half moon
      g.moveTo(-17 * k, 20 * k);
      g.quadraticCurveTo(0, 24 * k, 17 * k, 20 * k);
      g.quadraticCurveTo(14 * k, (26 + 18 * open) * k, 0, (26 + 18 * open) * k);
      g.quadraticCurveTo(-14 * k, (26 + 18 * open) * k, -17 * k, 20 * k);
    } else g.ellipse(0, 26 * k, 10 * k, (3 + 9 * open) * k, 0, 0, Math.PI * 2);
    shape(g, '#5a1620', 3);
    if (mouth > 0.2) { g.fillStyle = '#ffffff'; g.fillRect(-11 * k, 22 * k, 22 * k, 4.5 * k); }
  } else {
    g.beginPath();
    g.moveTo(-14 * k, (25 - mouth * 4) * k);
    g.quadraticCurveTo(0, (25 + mouth * 10) * k, 14 * k, (25 - mouth * 4) * k);
    g.strokeStyle = OUT; g.lineWidth = 3.5; g.stroke();
  }
}

function sweatDrops(g, amount, t, w, y0) {
  if (amount < 0.05) return;
  for (let i = 0; i < 3; i++) {
    const k = (t * 0.9 + i * 0.37) % 1;
    const sx = -w + i * w + hash(i + 3) * 8;
    const sy = y0 + k * 46;
    g.globalAlpha = (1 - k) * amount;
    g.beginPath();
    g.moveTo(sx, sy - 8); g.quadraticCurveTo(sx + 6, sy + 3, sx, sy + 5); g.quadraticCurveTo(sx - 6, sy + 3, sx, sy - 8);
    shape(g, '#8fd8ff', 2);
  }
  g.globalAlpha = 1;
}

export function drawContestant(g, x, y, s, look, pose) {
  const p = pose || {};
  const t = p.t || 0;
  const L = look || LOOKS[0];
  const d = L.side;                               // +1: the button is on the right of the body
  const press = clamp01(p.press || 0);
  const cheer = clamp01(p.cheer || 0);
  const sad = clamp01(p.sad || 0);
  const breath = Math.sin(t * 1.9 + d) * 1.8;
  const squash = p.squash || 0;

  g.save();
  g.translate(x, y - cheer * Math.abs(Math.sin(t * 9)) * 12);
  g.scale(s * (1 + squash * 0.05), s * (1 - squash * 0.07));
  g.lineCap = 'round';

  // far arm: hanging behind the desk, in the air when cheering
  limb(g, -d * 52, -78, lerp(-d * 84, -d * 98, cheer), lerp(-40, -110, cheer), lerp(-d * 70, -d * 84 + Math.sin(t * 14) * 7, cheer), lerp(4, -196, cheer), 25, L.shirt);
  if (cheer > 0.4) disc(g, -d * 84 + Math.sin(t * 14) * 7, -204, 15, L.skin);

  // torso
  g.beginPath();
  g.moveTo(-74, 6);
  g.lineTo(-68, -62 - breath * 0.4);
  g.quadraticCurveTo(-62, -94 - breath, -28, -98 - breath);
  g.lineTo(28, -98 - breath);
  g.quadraticCurveTo(62, -94 - breath, 68, -62 - breath * 0.4);
  g.lineTo(74, 6);
  g.closePath();
  shape(g, L.shirt, 4);
  g.fillStyle = L.shirtLo;
  g.beginPath(); g.moveTo(-d * 71, 4); g.lineTo(-d * 65, -62); g.lineTo(-d * 46, -88); g.lineTo(-d * 50, 4); g.closePath(); g.fill();
  if (L.style === 'puff') {                       // blazer over a light top
    g.beginPath(); g.moveTo(-22, -98 - breath); g.lineTo(22, -98 - breath); g.lineTo(0, -34); g.closePath(); shape(g, L.tie, 3);
    g.beginPath(); g.moveTo(0, -34); g.lineTo(0, 4); g.strokeStyle = OUT; g.lineWidth = 3; g.stroke();
    disc(g, 8, -16, 3.5, '#ffd34d', 2);
  } else {                                        // shirt, collar and tie
    const sway = Math.sin(t * 1.6) * 1.5 + (p.tie || 0) * 10;
    g.beginPath(); g.moveTo(-7, -94 - breath); g.lineTo(7, -94 - breath); g.lineTo(11 + sway, -26); g.lineTo(sway, -12); g.lineTo(-11 + sway, -26); g.closePath(); shape(g, L.tie, 3);
    g.beginPath(); g.moveTo(-26, -100 - breath); g.lineTo(-3, -96); g.lineTo(-18, -78); g.closePath(); shape(g, '#ffffff', 3);
    g.beginPath(); g.moveTo(26, -100 - breath); g.lineTo(3, -96); g.lineTo(18, -78); g.closePath(); shape(g, '#ffffff', 3);
  }
  // badge
  g.fillStyle = OUT; g.fillRect(-d * 40 - 13, -62, 26, 32);
  g.fillStyle = '#ffffff'; g.fillRect(-d * 40 - 10, -59, 20, 26);
  g.fillStyle = L.shirtLo; g.fillRect(-d * 40 - 10, -59, 20, 7);
  g.fillStyle = '#c9ccd6'; g.fillRect(-d * 40 - 6, -44, 12, 3);

  // ---- head
  g.save();
  g.translate(0, -104 - breath + (p.bob || 0) + sad * 9);
  g.rotate((p.tilt || 0) + sad * d * 0.12 + Math.sin(t * 1.1 + d) * 0.015);
  g.fillStyle = L.skinLo; g.fillRect(-14, -14, 28, 22);
  g.strokeStyle = OUT; g.lineWidth = 3; g.strokeRect(-14, -14, 28, 22);
  if (L.style === 'puff') {                       // big curls behind the head
    for (let i = 0; i < 9; i++) {
      const a = Math.PI * (0.92 + (i / 8) * 1.16);
      disc(g, Math.cos(a) * 50, -66 + Math.sin(a) * 46, 21, L.hair, 4);
    }
    g.beginPath(); g.arc(0, -70, 50, 0, Math.PI * 2); g.fillStyle = L.hair; g.fill();
  }
  disc(g, -46, -56, 10, L.skin);
  disc(g, 46, -56, 10, L.skin);
  g.beginPath();
  g.moveTo(-45, -70);
  g.quadraticCurveTo(-44, -114, 0, -114);
  g.quadraticCurveTo(44, -114, 45, -70);
  g.lineTo(44, -44);
  g.quadraticCurveTo(40, -8, 0, -8);
  g.quadraticCurveTo(-40, -8, -44, -44);
  g.closePath();
  shape(g, L.skin, 4);
  if (L.style === 'puff') {
    g.beginPath(); g.moveTo(-46, -76); g.quadraticCurveTo(-30, -122, 0, -118); g.quadraticCurveTo(30, -122, 46, -76); g.quadraticCurveTo(20, -98, 0, -94); g.quadraticCurveTo(-20, -98, -46, -76); g.closePath(); shape(g, L.hair, 3);
    disc(g, -47, -42, 4.5, '#ffd34d', 2);
    disc(g, 47, -42, 4.5, '#ffd34d', 2);
  } else {
    g.beginPath(); g.moveTo(-47, -66); g.quadraticCurveTo(-54, -122, -8, -124); g.quadraticCurveTo(34, -134, 48, -96); g.quadraticCurveTo(50, -80, 46, -66); g.quadraticCurveTo(40, -92, 14, -92); g.quadraticCurveTo(-26, -88, -36, -92); g.quadraticCurveTo(-42, -80, -47, -66); g.closePath(); shape(g, L.hair, 3);
  }
  g.save();
  g.translate(0, -54);
  face(g, 1, p, L.skinLo, L.hair);
  if (L.style === 'short') {                      // glasses
    g.strokeStyle = OUT; g.lineWidth = 3.5;
    for (let side = -1; side <= 1; side += 2) { g.beginPath(); g.arc(side * 19, -4, 15.5, 0, Math.PI * 2); g.stroke(); }
    g.beginPath(); g.moveTo(-4, -5); g.lineTo(4, -5); g.stroke();
  }
  g.restore();
  sweatDrops(g, clamp01(p.sweat || 0), t, 32, -100);
  g.restore();

  // near arm: hovering over the button, slammed on it, or in the air
  const bx = d * 78;
  let hx = bx; let hy = lerp(-40 + Math.sin(t * 2.3 + d) * 2.5, -14, press);
  hx = lerp(hx, d * 86 - Math.sin(t * 14) * 7, cheer);
  hy = lerp(hy, -200, cheer);
  limb(g, d * 54, -78, lerp(d * 98, d * 100, cheer), lerp(-66, -112, cheer), hx, hy, 25, L.shirt);
  disc(g, hx, hy + (cheer > 0.5 ? -8 : 5), 16, L.skin);
  g.strokeStyle = L.skinLo; g.lineWidth = 2.5;
  for (let i = -1; i <= 1; i++) { g.beginPath(); g.moveTo(hx + i * 7, hy + 2); g.lineTo(hx + i * 7, hy + 9); g.stroke(); }
  g.restore();
}

// ---- the host: a big quiff, a sequined jacket and a microphone that never leaves the hand
const JACKET = '#8a2be0';
const JACKET_LO = '#5a1a9c';
const H_SKIN = '#f0c09a';
const H_SKIN_LO = '#cb9068';
const H_HAIR = '#c98a2a';
const H_HAIR_HI = '#f0bd5a';

export function drawHost(g, x, y, s, pose) {
  const p = pose || {};
  const t = p.t || 0;
  const point = Math.max(-1, Math.min(1, p.point || 0));     // -1 aims at player 1, +1 at player 2
  const cheer = clamp01(p.cheer || 0);
  const open = clamp01(p.open || 0);
  const breath = Math.sin(t * 2.1) * 2;
  g.save();
  g.translate(x, y + (p.bob || 0));
  g.scale(s * (1 + (p.squash || 0) * 0.05), s * (1 - (p.squash || 0) * 0.07));
  g.rotate((p.lean || 0) * 0.05);
  g.lineCap = 'round';

  // free arm: resting, pointing at a player, or thrown up. It swaps sides with the player it aims at.
  const side = point < 0 ? -1 : 1;
  const aim = Math.abs(point);
  const hx = lerp(lerp(side * 96, side * 178, aim), side * 118, cheer);
  const hy = lerp(lerp(-26, -124 + Math.sin(t * 7) * 3 * aim, aim), -226 + Math.sin(t * 12) * 8, cheer);
  const freeArm = () => {
    limb(g, side * 70, -108, side * lerp(lerp(118, 120, aim), 126, cheer), lerp(lerp(-70, -92, aim), -150, cheer), hx, hy, 34, JACKET);
    disc(g, hx, hy, 19, '#ffffff', 3);
    disc(g, hx + side * 8, hy - (cheer > 0.5 ? 12 : 0), 17, H_SKIN);
    if (aim > 0.4 && cheer < 0.5) limb(g, hx + side * 16, hy - 4, hx + side * 26, hy - 5, hx + side * 36, hy - 6, 7, H_SKIN);
  };
  if (cheer > 0.3) freeArm();

  // jacket
  g.beginPath();
  g.moveTo(-104, 6);
  g.lineTo(-94, -88 - breath * 0.4);
  g.quadraticCurveTo(-86, -126 - breath, -38, -132 - breath);
  g.lineTo(38, -132 - breath);
  g.quadraticCurveTo(86, -126 - breath, 94, -88 - breath * 0.4);
  g.lineTo(104, 6);
  g.closePath();
  shape(g, JACKET, 4);
  // shirt front and lapels
  g.beginPath(); g.moveTo(-30, -134 - breath); g.lineTo(30, -134 - breath); g.lineTo(0, -14); g.closePath(); shape(g, '#fffaf0', 3);
  g.beginPath(); g.moveTo(-34, -134 - breath); g.lineTo(-62, -96); g.lineTo(-44, -84); g.lineTo(0, -6); g.lineTo(-10, -46); g.closePath(); shape(g, JACKET_LO, 3);
  g.beginPath(); g.moveTo(34, -134 - breath); g.lineTo(62, -96); g.lineTo(44, -84); g.lineTo(0, -6); g.lineTo(10, -46); g.closePath(); shape(g, JACKET_LO, 3);
  // sequins: each one blinks on its own beat
  for (let i = 0; i < 34; i++) {
    const sx = (hash(i + 40) * 2 - 1) * 88;
    const sy = -108 + hash(i + 80) * 106;
    if (Math.abs(sx) < 30 + (sy + 108) * -0.2 + 14) continue;
    const b = Math.max(0, Math.sin(t * (2 + hash(i) * 3) + i * 1.9));
    g.fillStyle = `rgba(255,235,255,${0.15 + 0.8 * b * b * b})`;
    const r = 2 + b * 2.4;
    g.fillRect(sx - r / 2, sy - r / 2, r, r);
  }
  // bow tie
  g.beginPath(); g.moveTo(0, -124); g.lineTo(-24, -138); g.lineTo(-24, -110); g.closePath(); shape(g, '#e8b820', 3);
  g.beginPath(); g.moveTo(0, -124); g.lineTo(24, -138); g.lineTo(24, -110); g.closePath(); shape(g, '#e8b820', 3);
  disc(g, 0, -124, 7, '#ffd95a', 3);

  // ---- head
  g.save();
  g.translate(0, -140 - breath);
  g.rotate((p.tilt || 0) + point * 0.07 + Math.sin(t * 1.3) * 0.02);
  g.fillStyle = H_SKIN_LO; g.fillRect(-17, -12, 34, 20);
  disc(g, -56, -64, 12, H_SKIN);
  disc(g, 56, -64, 12, H_SKIN);
  g.beginPath();
  g.moveTo(-55, -80);
  g.quadraticCurveTo(-54, -128, 0, -128);
  g.quadraticCurveTo(54, -128, 55, -80);
  g.lineTo(52, -44);
  g.quadraticCurveTo(44, 0, 0, 2);
  g.quadraticCurveTo(-44, 0, -52, -44);
  g.closePath();
  shape(g, H_SKIN, 4);
  // the quiff, with a mind of its own
  const q = Math.sin(t * 2.6) * 3 + (p.squash || 0) * -10;
  g.beginPath();
  g.moveTo(-58, -76);
  g.quadraticCurveTo(-70, -136, -30, -146);
  g.quadraticCurveTo(-10, -186 + q, 40, -174 + q);
  g.quadraticCurveTo(84, -162 + q, 60, -128);
  g.quadraticCurveTo(64, -100, 57, -76);
  g.quadraticCurveTo(50, -108, 26, -112);
  g.quadraticCurveTo(-20, -106, -42, -112);
  g.quadraticCurveTo(-52, -100, -58, -76);
  g.closePath();
  shape(g, H_HAIR, 4);
  g.strokeStyle = H_HAIR_HI; g.lineWidth = 5;
  g.beginPath(); g.moveTo(-22, -140); g.quadraticCurveTo(0, -168 + q, 38, -160 + q); g.stroke();
  g.beginPath(); g.moveTo(-6, -128); g.quadraticCurveTo(12, -146 + q, 42, -142 + q); g.stroke();
  g.save();
  g.translate(0, -58);
  face(g, 1.18, p, H_SKIN_LO, '#8a5a18');
  // thin moustache
  g.strokeStyle = '#8a5a18'; g.lineWidth = 4;
  g.beginPath(); g.moveTo(-20, 19); g.quadraticCurveTo(-9, 14 + open * 2, 0, 18); g.quadraticCurveTo(9, 14 + open * 2, 20, 19); g.stroke();
  g.restore();
  g.restore();

  if (cheer <= 0.3) freeArm();
  // microphone arm, always on the other side of the free one
  const m = -side;
  const mx = m * 34;
  const my = -112 + Math.sin(t * 2.1) * 1.5 - open * 2;
  limb(g, m * 72, -106, m * 116, -42, m * 48, -76, 34, JACKET);
  g.save();
  g.translate(mx, my);
  g.rotate(m * 0.5);
  g.fillStyle = OUT; g.fillRect(-8, -4, 16, 52);
  g.fillStyle = '#3a3f52'; g.fillRect(-5, -2, 10, 47);
  disc(g, 0, -10, 15, '#b9bcc8');
  g.strokeStyle = '#6e7282'; g.lineWidth = 2;
  for (let i = -1; i <= 1; i++) { g.beginPath(); g.moveTo(-12, -10 + i * 7); g.lineTo(12, -10 + i * 7); g.stroke(); }
  g.restore();
  disc(g, m * 46, -78, 18, H_SKIN);
  g.restore();
}

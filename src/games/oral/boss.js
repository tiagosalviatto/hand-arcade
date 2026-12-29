// The boss rig of Chamada Oral. Pure canvas 2D, importable in Node, no clock, no randomness: everything is a
// function of the pose. The pose is made of continuous dials (brow, mouth, red...) so the view can spring
// between moods instead of switching drawings.
//
// drawBoss(g, x, y, s, pose): (x, y) = the point of the desk edge under the middle of his chest, s = scale.
// Local units: y grows downward, the chest bottom is y = 0, shoulders at about -150, head centre at -238.

import { OUT, clamp01, lerp, hash } from '../spell/printer-util.js';

const SKIN = [232, 180, 140];
const SKIN_RED = [226, 92, 62];
const SKIN_LO = [196, 138, 100];
const SKIN_LO_RED = [176, 58, 40];
const SUIT = '#3d4c6b';
const SUIT_LO = '#2b3650';
const SUIT_HI = '#56688f';
const SHIRT = '#f4f1e6';
const SHIRT_LO = '#cfcbbb';
const TIE = '#c5302c';
const TIE_LO = '#8e1f1f';
const HAIR = '#5b4a3a';
const HAIR_HI = '#7d6a56';
const WOOD = '#b98a4e';

function mix(a, b, k) {
  const q = clamp01(k);
  return `rgb(${Math.round(a[0] + (b[0] - a[0]) * q)},${Math.round(a[1] + (b[1] - a[1]) * q)},${Math.round(a[2] + (b[2] - a[2]) * q)})`;
}

function rr(g, x, y, w, h, r) {
  const q = Math.min(r, w / 2, h / 2);
  g.beginPath();
  g.moveTo(x + q, y);
  g.lineTo(x + w - q, y);
  g.quadraticCurveTo(x + w, y, x + w, y + q);
  g.lineTo(x + w, y + h - q);
  g.quadraticCurveTo(x + w, y + h, x + w - q, y + h);
  g.lineTo(x + q, y + h);
  g.quadraticCurveTo(x, y + h, x, y + h - q);
  g.lineTo(x, y + q);
  g.quadraticCurveTo(x, y, x + q, y);
  g.closePath();
}

function shape(g, fill, lw = 4) {
  g.fillStyle = fill;
  g.fill();
  if (lw > 0) { g.lineWidth = lw; g.lineJoin = 'round'; g.strokeStyle = OUT; g.stroke(); }
}

function limb(g, x0, y0, x1, y1, x2, y2, w, color) {
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.beginPath();
  g.moveTo(x0, y0);
  g.quadraticCurveTo(x1, y1, x2, y2);
  g.strokeStyle = OUT;
  g.lineWidth = w + 8;
  g.stroke();
  g.strokeStyle = color;
  g.lineWidth = w;
  g.stroke();
}

function fist(g, x, y, r, skin, skinLo) {
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  shape(g, skin, 4);
  g.strokeStyle = skinLo;
  g.lineWidth = 3;
  for (let i = -1; i <= 1; i++) {
    g.beginPath();
    g.moveTo(x + i * r * 0.42, y - r * 0.55);
    g.lineTo(x + i * r * 0.42, y - r * 0.05);
    g.stroke();
  }
}

export function drawBoss(g, x, y, s, pose) {
  const p = pose || {};
  const t = p.t || 0;
  const brow = p.brow || 0;                  // -1 furious .. +1 raised
  const mouth = p.mouth || 0;                // -1 frown .. +1 smile
  const open = clamp01(p.open || 0);         // mouth opening
  const eye = p.eye === undefined ? 1 : clamp01(p.eye);
  const lookX = Math.max(-1, Math.min(1, p.lookX || 0));
  const lookY = Math.max(-1, Math.min(1, p.lookY || 0));
  const red = clamp01(p.red || 0);
  const point = clamp01(p.point || 0);       // right arm aims the pointer at the board
  const raise = clamp01(p.raise || 0);       // right fist in the air (before a slam)
  const drum = clamp01(p.drum || 0);         // impatient fingers
  const steam = clamp01(p.steam || 0);
  const sweat = clamp01(p.sweat || 0);
  const squash = p.squash || 0;              // + = pressed down (desk slam), - = stretched (surprise)
  const skin = mix(SKIN, SKIN_RED, red);
  const skinLo = mix(SKIN_LO, SKIN_LO_RED, red);
  const breath = Math.sin(t * 1.7) * 2.5;

  g.save();
  g.translate(x, y);
  g.scale(s * (1 + squash * 0.06), s * (1 - squash * 0.08));
  g.lineCap = 'round';

  // ---- left arm (screen left) resting on the desk, fingers drumming
  limb(g, -112, -118, -182, -60, -150, -14, 50, SUIT);

  // ---- torso
  g.beginPath();
  g.moveTo(-150, 2);
  g.lineTo(-138, -112 - breath * 0.4);
  g.quadraticCurveTo(-128, -150 - breath, -64, -156 - breath);
  g.lineTo(64, -156 - breath);
  g.quadraticCurveTo(128, -150 - breath, 138, -112 - breath * 0.4);
  g.lineTo(150, 2);
  g.closePath();
  shape(g, SUIT, 4);
  // shading on the sides
  g.fillStyle = SUIT_LO;
  g.beginPath();
  g.moveTo(-146, 0); g.lineTo(-135, -112); g.lineTo(-104, -140); g.lineTo(-112, 0);
  g.closePath(); g.fill();
  g.beginPath();
  g.moveTo(146, 0); g.lineTo(135, -112); g.lineTo(104, -140); g.lineTo(112, 0);
  g.closePath(); g.fill();
  // shirt
  g.beginPath();
  g.moveTo(-40, -158 - breath); g.lineTo(40, -158 - breath); g.lineTo(16, -36); g.lineTo(0, -14); g.lineTo(-16, -36);
  g.closePath();
  shape(g, SHIRT, 3);
  // tie, swaying a little
  const sway = Math.sin(t * 1.3) * 2 + (p.tie || 0) * 14;
  g.beginPath();
  g.moveTo(-11, -150 - breath); g.lineTo(11, -150 - breath); g.lineTo(7, -132); g.lineTo(-7, -132);
  g.closePath();
  shape(g, TIE_LO, 3);
  g.beginPath();
  g.moveTo(-8, -132); g.lineTo(8, -132); g.lineTo(15 + sway, -52); g.lineTo(sway, -30); g.lineTo(-15 + sway, -52);
  g.closePath();
  shape(g, TIE, 3);
  g.strokeStyle = TIE_LO;
  g.lineWidth = 3;
  for (let i = 0; i < 3; i++) {
    g.beginPath();
    g.moveTo(-9 + sway * (i / 3), -112 + i * 24);
    g.lineTo(11 + sway * (i / 3), -122 + i * 24);
    g.stroke();
  }
  // lapels
  g.beginPath();
  g.moveTo(-44, -158 - breath); g.lineTo(-70, -128); g.lineTo(-46, -112); g.lineTo(-60, -98); g.lineTo(-10, -22); g.lineTo(-20, -60);
  g.closePath();
  shape(g, SUIT_HI, 3);
  g.beginPath();
  g.moveTo(44, -158 - breath); g.lineTo(70, -128); g.lineTo(46, -112); g.lineTo(60, -98); g.lineTo(10, -22); g.lineTo(20, -60);
  g.closePath();
  shape(g, SUIT_HI, 3);
  // pocket square and a pen
  g.fillStyle = SHIRT;
  g.fillRect(74, -96, 26, 8);
  g.fillStyle = '#d8b13a';
  g.fillRect(-98, -104, 5, 24);

  // left hand on the desk (drawn over the jacket), fingers drumming when impatient
  g.beginPath(); g.arc(-150, -20, 24, 0, Math.PI * 2); shape(g, SHIRT_LO, 3);
  rr(g, -140, -40, 70, 38, 15);
  shape(g, skin, 4);
  for (let i = 0; i < 4; i++) {
    const up = drum * Math.max(0, Math.sin(t * 15 - i * 0.9)) * 12;
    rr(g, -84 + i * 15, -30 - up, 15, 28, 7);
    shape(g, skin, 3);
  }

  // ---- head group: bob, nod, tilt
  g.save();
  g.translate(0, -160 - breath + (p.bob || 0));
  g.rotate((p.tilt || 0) + Math.sin(t * 0.9) * 0.012);
  // neck
  g.fillStyle = skinLo;
  g.fillRect(-30, -22, 60, 34);
  g.strokeStyle = OUT; g.lineWidth = 4;
  g.strokeRect(-30, -22, 60, 34);
  g.fillStyle = SHIRT;
  g.beginPath(); g.moveTo(-40, 6); g.lineTo(-6, 4); g.lineTo(-22, 26); g.closePath(); shape(g, SHIRT, 3);
  g.beginPath(); g.moveTo(40, 6); g.lineTo(6, 4); g.lineTo(22, 26); g.closePath(); shape(g, SHIRT, 3);

  const hy = -110;                           // head centre (local to the neck)
  // ears
  g.beginPath(); g.ellipse(-90, hy + 6, 15, 24, 0, 0, Math.PI * 2); shape(g, skin, 4);
  g.beginPath(); g.ellipse(90, hy + 6, 15, 24, 0, 0, Math.PI * 2); shape(g, skin, 4);
  // steam out of the ears
  if (steam > 0.02) {
    for (let side = -1; side <= 1; side += 2) {
      for (let i = 0; i < 4; i++) {
        const k = (t * 1.6 + i * 0.25 + (side > 0 ? 0.13 : 0)) % 1;
        const r = (7 + 12 * k) * steam;
        g.globalAlpha = (1 - k) * 0.85 * steam;
        g.beginPath();
        g.arc(side * (108 + k * 46), hy - 2 - k * 44 + Math.sin(k * 9 + i) * 5, r, 0, Math.PI * 2);
        g.fillStyle = '#ffffff';
        g.fill();
      }
    }
    g.globalAlpha = 1;
  }
  // skull: wide jaw, narrower crown
  g.beginPath();
  g.moveTo(-78, hy - 46);
  g.quadraticCurveTo(-80, hy - 100, 0, hy - 102);
  g.quadraticCurveTo(80, hy - 100, 78, hy - 46);
  g.lineTo(84, hy + 36);
  g.quadraticCurveTo(84, hy + 92, 30, hy + 98);
  g.lineTo(-30, hy + 98);
  g.quadraticCurveTo(-84, hy + 92, -84, hy + 36);
  g.closePath();
  shape(g, skin, 4);
  // jowl shade and bald shine
  g.fillStyle = skinLo;
  g.beginPath();
  g.moveTo(-80, hy + 40); g.quadraticCurveTo(-78, hy + 88, -30, hy + 94); g.lineTo(30, hy + 94);
  g.quadraticCurveTo(78, hy + 88, 80, hy + 40); g.quadraticCurveTo(40, hy + 84, 0, hy + 84); g.quadraticCurveTo(-40, hy + 84, -80, hy + 40);
  g.closePath(); g.fill();
  g.fillStyle = 'rgba(255,255,255,0.35)';
  g.beginPath(); g.ellipse(-24, hy - 82, 30, 9, -0.15, 0, Math.PI * 2); g.fill();
  // side hair
  g.beginPath();
  g.moveTo(-80, hy - 52); g.quadraticCurveTo(-98, hy - 44, -92, hy - 8); g.lineTo(-76, hy - 12); g.quadraticCurveTo(-72, hy - 40, -66, hy - 62);
  g.closePath(); shape(g, HAIR, 3);
  g.beginPath();
  g.moveTo(80, hy - 52); g.quadraticCurveTo(98, hy - 44, 92, hy - 8); g.lineTo(76, hy - 12); g.quadraticCurveTo(72, hy - 40, 66, hy - 62);
  g.closePath(); shape(g, HAIR, 3);
  // three stubborn hairs on top
  g.strokeStyle = HAIR; g.lineWidth = 3;
  for (let i = -1; i <= 1; i++) {
    g.beginPath();
    g.moveTo(i * 9, hy - 101);
    g.quadraticCurveTo(i * 16 + Math.sin(t * 2 + i) * 3, hy - 122, i * 22 + 6, hy - 116);
    g.stroke();
  }

  // ---- eyes
  const ey = hy - 18;
  const eh = 17 * Math.max(0.08, eye) * (1 + Math.max(0, brow) * 0.25);
  for (let side = -1; side <= 1; side += 2) {
    const ex = side * 34;
    g.beginPath(); g.ellipse(ex, ey, 19, eh, 0, 0, Math.PI * 2); shape(g, '#ffffff', 3.5);
    if (eye > 0.2) {
      g.save();
      g.beginPath(); g.ellipse(ex, ey, 17, Math.max(1, eh - 2), 0, 0, Math.PI * 2); g.clip();
      g.beginPath(); g.arc(ex + lookX * 9, ey + lookY * 6, 8.5 - red * 2.5, 0, Math.PI * 2); g.fillStyle = OUT; g.fill();
      g.beginPath(); g.arc(ex + lookX * 9 - 3, ey + lookY * 6 - 3, 2.6, 0, Math.PI * 2); g.fillStyle = '#ffffff'; g.fill();
      g.restore();
    }
    // bags under the eyes
    g.strokeStyle = skinLo; g.lineWidth = 3;
    g.beginPath(); g.arc(ex, ey + 6, 22, 0.25 * Math.PI, 0.75 * Math.PI); g.stroke();
    // brows: thick, angled by mood
    const tiltB = -brow * 0.42 * side;
    const lift = brow > 0 ? -brow * 14 : -brow * 7;
    g.save();
    g.translate(ex, ey - 30 + lift);
    g.rotate(-tiltB);
    rr(g, -24, -8, 48, 15, 6);
    shape(g, HAIR, 3.5);
    g.fillStyle = HAIR_HI;
    g.fillRect(-16, -5, 26, 3);
    g.restore();
  }
  // vein on the temple
  if ((p.vein || 0) > 0.05) {
    const v = clamp01(p.vein);
    const pulse = 1 + Math.sin(t * 12) * 0.12 * v;
    g.save();
    g.translate(56, hy - 68);
    g.scale(pulse * v, pulse * v);
    g.strokeStyle = '#b3161a'; g.lineWidth = 5;
    g.beginPath();
    g.moveTo(-12, -4); g.quadraticCurveTo(-3, -3, -4, -13);
    g.moveTo(12, -4); g.quadraticCurveTo(3, -3, 4, -13);
    g.moveTo(-12, 4); g.quadraticCurveTo(-3, 3, -4, 13);
    g.moveTo(12, 4); g.quadraticCurveTo(3, 3, 4, 13);
    g.stroke();
    g.restore();
  }
  // nose
  g.beginPath();
  g.moveTo(-10, hy - 8); g.quadraticCurveTo(-22, hy + 30, -4, hy + 34); g.quadraticCurveTo(16, hy + 36, 18, hy + 20); g.quadraticCurveTo(14, hy + 2, 8, hy - 8);
  shape(g, mix(SKIN, SKIN_RED, red * 0.8 + 0.18), 3.5);
  // mouth (under the moustache)
  const my = hy + 62;
  const mw = 30 + open * 6;
  if (open > 0.06) {
    g.beginPath();
    g.ellipse(0, my + 2, mw, 6 + open * 20, 0, 0, Math.PI * 2);
    shape(g, '#4a1418', 3.5);
    g.save();
    g.beginPath(); g.ellipse(0, my + 2, mw - 2, 4 + open * 20, 0, 0, Math.PI * 2); g.clip();
    g.fillStyle = '#ffffff';
    g.fillRect(-mw, my - 26, mw * 2, 12 + open * 4);
    g.fillStyle = '#d8606a';
    g.beginPath(); g.ellipse(0, my + 10 + open * 16, mw * 0.6, 9, 0, 0, Math.PI * 2); g.fill();
    g.restore();
  } else {
    g.strokeStyle = OUT; g.lineWidth = 4.5;
    g.beginPath();
    g.moveTo(-30, my - mouth * 7);
    g.quadraticCurveTo(0, my + mouth * 16, 30, my - mouth * 7);
    g.stroke();
  }
  // moustache: two brushes that bristle with anger and wobble while talking
  const wob = Math.sin(t * 22) * open * 2.5;
  for (let side = -1; side <= 1; side += 2) {
    g.beginPath();
    g.moveTo(0, hy + 36);
    g.quadraticCurveTo(side * 26, hy + 30 - Math.max(0, -brow) * 4, side * 50, hy + 44 + wob + mouth * -5);
    g.quadraticCurveTo(side * 30, hy + 58 + wob, 0, hy + 50);
    g.closePath();
    shape(g, HAIR, 3.5);
  }
  // sweat
  if (sweat > 0.05) {
    for (let i = 0; i < 3; i++) {
      const k = (t * 0.9 + i * 0.37) % 1;
      const sx = -70 + i * 62 + hash(i + 3) * 10;
      const sy = hy - 60 + k * 70;
      g.globalAlpha = (1 - k) * sweat;
      g.beginPath();
      g.moveTo(sx, sy - 9); g.quadraticCurveTo(sx + 7, sy + 3, sx, sy + 6); g.quadraticCurveTo(sx - 7, sy + 3, sx, sy - 9);
      g.fillStyle = '#8fd8ff'; g.fill();
      g.strokeStyle = OUT; g.lineWidth = 2; g.stroke();
    }
    g.globalAlpha = 1;
  }
  g.restore();   // head

  // ---- right arm (screen right): rest -> pointer at the board -> fist in the air
  const restX = 150; const restY = -16;
  let hx = lerp(restX, 176, point);
  let hyy = lerp(restY, -150, point);
  hx = lerp(hx, 132, raise);
  hyy = lerp(hyy, -268, raise);
  const elbowX = lerp(190, 196, point) + raise * 30;
  const elbowY = lerp(-62, -70, point) - raise * 70;
  if (point > 0.25 && raise < 0.3) {
    // the pointer stick, tip up and to the right
    const a = -0.5 + Math.sin(t * 5) * 0.03 * point;
    const len = 150 * clamp01((point - 0.25) / 0.5);
    g.strokeStyle = OUT; g.lineWidth = 11;
    g.beginPath(); g.moveTo(hx - Math.cos(a) * 22, hyy - Math.sin(a) * 22); g.lineTo(hx + Math.cos(a) * len, hyy + Math.sin(a) * len); g.stroke();
    g.strokeStyle = WOOD; g.lineWidth = 5;
    g.stroke();
    g.beginPath(); g.arc(hx + Math.cos(a) * len, hyy + Math.sin(a) * len, 6, 0, Math.PI * 2); shape(g, '#e33a2f', 3);
  }
  limb(g, 112, -118, elbowX, elbowY, hx, hyy, 50, SUIT);
  // cuff
  g.beginPath(); g.arc(hx, hyy, 27, 0, Math.PI * 2); shape(g, SHIRT_LO, 3);
  fist(g, hx + (hx - elbowX) * 0.12, hyy + (hyy - elbowY) * 0.12, 25, skin, skinLo);
  g.restore();
}

// Where the right fist lands on the desk, in the same space as (x, y, s): for the slam dust and the shake.
export function fistRest(x, y, s) {
  return { x: x + 150 * s, y: y - 4 * s };
}

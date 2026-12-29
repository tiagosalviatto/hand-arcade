// Chamada Oral, the full-dress view: the boss's office, the flipchart where the question is written, the wall
// clock and the burning timer, and on the desk the three things the player needs: what the camera sees, the
// number noted down, and the thumbs-up that stamps it.
// No clock and no global randomness here: motion comes from accumulated dt, cosmetic picks from a private generator
// (never ctx.rng, so the questions are the same whichever view is on).
import { spring } from '../../fx/fx.js';
import { drawBoss, fistRest } from './boss.js';
import { OUT, clamp01, lerp, hash, withAlpha, createCosmeticRng, easeOutCubic, easeOutBack } from '../spell/printer-util.js';

const HANDWRITING = '"Segoe Print","Comic Sans MS","Bradley Hand","Chalkboard SE",cursive';
const MONO = '"Consolas","Courier New",monospace';
const UI = '"MS Sans Serif","Microsoft Sans Serif",Tahoma,Arial,sans-serif';

const BOSS = { x: 300, y: 497, s: 1 };
const DESK_Y = 500;
const DESK_FRONT = 548;
const BOARD = { x: 570, y: 104, w: 620, h: 292 };
const FUSE = { x: 592, y: 416, w: 576, h: 18 };
const CLOCK = { x: 500, y: 112, r: 40 };
const NOTE = { x: 640, y: 628, size: 148 };
const SEEN = { x: 70, y: 572, w: 350, h: 128 };
const PAD = { x: 1010, y: 622, r: 54 };
const MUG = { x: 524, y: 514 };

const INK = '#1d2d6b';
const INK_RED = '#c8281e';
const GREEN = '#1f9d4d';
const AMBER = '#ffb020';

const SAY = {
  intro: ['Sem calculadora.'],
  right: ['Hmpf. Certo.', 'Correto…', 'Sorte.', 'Próxima!', 'Tá. Certo.', 'Anotado.'],
  streak: ['Andou estudando?', 'Não se empolgue.', 'Quem te passou a cola?'],
  miss: ['Não.', 'Errado.', 'Tsc.', 'De novo.', 'Hm-hm.'],
  timeout: ['Dormiu?!', 'Tempo é dinheiro!', 'Não tenho o dia todo!'],
  hurry: ['E então?', 'Estou esperando…', 'Tic-tac.'],
  tier: ['Vamos dificultar.', 'Agora quero ver.', 'Esquentando.'],
};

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

function label(g, str, x, y, size, color, { font = UI, align = 'center', bold = true, baseline = 'middle' } = {}) {
  g.font = `${bold ? 'bold ' : ''}${size}px ${font}`;
  g.textAlign = align;
  g.textBaseline = baseline;
  g.fillStyle = color;
  g.fillText(str, x, y);
}

// ------------------------------------------------------------------ static scenery (painted once)

function paintRoom(c, W, rich) {
  // wall
  const wall = c.createLinearGradient(0, 0, 0, DESK_Y);
  wall.addColorStop(0, '#5f8580');
  wall.addColorStop(1, '#3f615d');
  c.fillStyle = wall;
  c.fillRect(0, 0, W, DESK_Y + 60);
  // wallpaper: thin stripes and a diamond every other stripe
  for (let x = 0; x < W; x += 40) {
    c.fillStyle = 'rgba(255,255,255,0.035)';
    c.fillRect(x, 0, 14, DESK_Y + 60);
    c.fillStyle = 'rgba(0,0,0,0.05)';
    c.fillRect(x + 14, 0, 2, DESK_Y + 60);
  }
  if (rich) {
    for (let i = 0; i < 2600; i++) {
      c.fillStyle = hash(i * 1.7) < 0.5 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.045)';
      c.fillRect(hash(i) * W, hash(i + 0.5) * DESK_Y, 2, 2);
    }
  }
  // dado rail
  c.fillStyle = '#2c4744';
  c.fillRect(0, 440, W, 8);
  c.fillStyle = 'rgba(255,255,255,0.12)';
  c.fillRect(0, 440, W, 2);

  // window with venetian blinds
  const wx = 26; const wy = 128; const ww = 150; const wh = 280;
  c.fillStyle = OUT;
  c.fillRect(wx - 8, wy - 8, ww + 16, wh + 16);
  c.fillStyle = '#d9d2b6';
  c.fillRect(wx - 4, wy - 4, ww + 8, wh + 8);
  const sky = c.createLinearGradient(0, wy, 0, wy + wh);
  sky.addColorStop(0, '#ffe9a8');
  sky.addColorStop(1, '#f7b56a');
  c.fillStyle = sky;
  c.fillRect(wx, wy, ww, wh);
  for (let y = wy; y < wy + wh; y += 14) {
    c.fillStyle = '#efe9d3';
    c.fillRect(wx, y, ww, 9);
    c.fillStyle = '#a59e84';
    c.fillRect(wx, y + 9, ww, 2);
  }
  c.fillStyle = '#8a8470';
  c.fillRect(wx + ww - 22, wy, 2, wh);
  c.fillRect(wx + 20, wy, 2, wh);
  c.fillStyle = OUT;
  c.fillRect(wx - 12, wy + wh + 6, ww + 24, 10);

  // clock body
  c.beginPath(); c.arc(CLOCK.x + 3, CLOCK.y + 5, CLOCK.r + 6, 0, Math.PI * 2); c.fillStyle = 'rgba(0,0,0,0.25)'; c.fill();
  c.beginPath(); c.arc(CLOCK.x, CLOCK.y, CLOCK.r + 6, 0, Math.PI * 2); c.fillStyle = OUT; c.fill();
  c.beginPath(); c.arc(CLOCK.x, CLOCK.y, CLOCK.r + 2, 0, Math.PI * 2); c.fillStyle = '#b9b9c4'; c.fill();
  c.beginPath(); c.arc(CLOCK.x, CLOCK.y, CLOCK.r - 3, 0, Math.PI * 2); c.fillStyle = '#fbf8ec'; c.fill();
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const r0 = CLOCK.r - (i % 3 === 0 ? 13 : 9);
    c.strokeStyle = OUT; c.lineWidth = i % 3 === 0 ? 3 : 1.5;
    c.beginPath();
    c.moveTo(CLOCK.x + Math.cos(a) * r0, CLOCK.y + Math.sin(a) * r0);
    c.lineTo(CLOCK.x + Math.cos(a) * (CLOCK.r - 6), CLOCK.y + Math.sin(a) * (CLOCK.r - 6));
    c.stroke();
  }

  // flipchart: easel legs, frame, paper
  const b = BOARD;
  c.strokeStyle = OUT; c.lineWidth = 12; c.lineCap = 'round';
  c.beginPath();
  c.moveTo(b.x + 90, b.y + b.h); c.lineTo(b.x + 40, DESK_Y + 30);
  c.moveTo(b.x + b.w - 90, b.y + b.h); c.lineTo(b.x + b.w - 40, DESK_Y + 30);
  c.stroke();
  c.strokeStyle = '#9a6f3a'; c.lineWidth = 6;
  c.stroke();
  c.fillStyle = 'rgba(0,0,0,0.25)';
  c.fillRect(b.x - 4, b.y + 2, b.w + 20, b.h + 18);
  c.fillStyle = OUT;
  c.fillRect(b.x - 12, b.y - 12, b.w + 24, b.h + 24);
  c.fillStyle = '#c9ccd6';
  c.fillRect(b.x - 8, b.y - 8, b.w + 16, b.h + 16);
  c.fillStyle = '#eef0f5';
  c.fillRect(b.x - 8, b.y - 8, b.w + 16, 3);
  c.fillStyle = '#8f93a3';
  c.fillRect(b.x - 8, b.y + b.h + 5, b.w + 16, 3);
  const paper = c.createLinearGradient(0, b.y, 0, b.y + b.h);
  paper.addColorStop(0, '#ffffff');
  paper.addColorStop(1, '#f1efe4');
  c.fillStyle = paper;
  c.fillRect(b.x, b.y, b.w, b.h);
  if (rich) {
    // old marker ghosts and eraser smudges: the board has been used before
    for (let i = 0; i < 9; i++) {
      c.fillStyle = `rgba(60,80,160,${0.018 + hash(i) * 0.02})`;
      c.beginPath();
      c.ellipse(b.x + 60 + hash(i + 1) * (b.w - 120), b.y + 40 + hash(i + 2) * (b.h - 80), 60 + hash(i + 3) * 80, 14 + hash(i + 4) * 22, hash(i + 5) - 0.5, 0, Math.PI * 2);
      c.fill();
    }
    for (let i = 0; i < 900; i++) {
      c.fillStyle = 'rgba(0,0,0,0.02)';
      c.fillRect(b.x + hash(i + 9) * b.w, b.y + hash(i + 19) * b.h, 2, 1);
    }
  }
  // binder clips on top, tray with markers at the bottom
  for (let i = 0; i < 2; i++) {
    const cx = b.x + 150 + i * (b.w - 300);
    c.fillStyle = OUT; c.fillRect(cx - 26, b.y - 20, 52, 24);
    c.fillStyle = '#3a3f52'; c.fillRect(cx - 22, b.y - 16, 44, 16);
    c.fillStyle = '#c9ccd6'; c.fillRect(cx - 10, b.y - 26, 20, 8);
  }
  c.fillStyle = OUT; c.fillRect(b.x + 30, b.y + b.h + 8, b.w - 60, 14);
  c.fillStyle = '#b9bcc8'; c.fillRect(b.x + 33, b.y + b.h + 10, b.w - 66, 8);
}

function paintDesk(c, W, H, rich) {
  // top surface
  const top = c.createLinearGradient(0, DESK_Y, 0, DESK_FRONT);
  top.addColorStop(0, '#b07a44');
  top.addColorStop(1, '#c99257');
  c.fillStyle = top;
  c.fillRect(0, DESK_Y, W, DESK_FRONT - DESK_Y);
  c.fillStyle = 'rgba(255,255,255,0.22)';
  c.fillRect(0, DESK_Y, W, 3);
  // front panel
  const front = c.createLinearGradient(0, DESK_FRONT, 0, H);
  front.addColorStop(0, '#8b5a2e');
  front.addColorStop(1, '#5e3a1c');
  c.fillStyle = front;
  c.fillRect(0, DESK_FRONT, W, H - DESK_FRONT);
  // wood grain: long warped strokes and a few knots
  const lines = rich ? 46 : 10;
  for (let i = 0; i < lines; i++) {
    const y0 = DESK_FRONT + 6 + (i / lines) * (H - DESK_FRONT - 8);
    c.strokeStyle = hash(i + 70) < 0.5 ? 'rgba(40,20,5,0.16)' : 'rgba(255,220,170,0.07)';
    c.lineWidth = 1 + hash(i + 71) * 2;
    c.beginPath();
    c.moveTo(0, y0);
    for (let x = 0; x <= W; x += 80) c.lineTo(x, y0 + Math.sin(x * 0.006 + i * 1.9) * 4 + Math.sin(x * 0.021 + i) * 1.5);
    c.stroke();
  }
  for (let i = 0; i < (rich ? 12 : 3); i++) {
    c.strokeStyle = 'rgba(40,20,5,0.14)'; c.lineWidth = 1.5;
    c.beginPath();
    c.moveTo(0, DESK_Y + 6 + i * 3.6);
    for (let x = 0; x <= W; x += 80) c.lineTo(x, DESK_Y + 6 + i * 3.6 + Math.sin(x * 0.004 + i * 2.3) * 1.6);
    c.stroke();
  }
  if (rich) {
    for (let i = 0; i < 4; i++) {
      const kx = 120 + hash(i + 90) * (W - 240); const ky = DESK_FRONT + 30 + hash(i + 91) * 120;
      for (let r = 0; r < 4; r++) {
        c.strokeStyle = `rgba(40,20,5,${0.2 - r * 0.04})`; c.lineWidth = 1.5;
        c.beginPath(); c.ellipse(kx, ky, 8 + r * 7, 3 + r * 3, 0, 0, Math.PI * 2); c.stroke();
      }
    }
  }
  // edge: dark lip and outline
  c.fillStyle = OUT;
  c.fillRect(0, DESK_FRONT - 2, W, 5);
  c.fillStyle = 'rgba(0,0,0,0.28)';
  c.fillRect(0, DESK_FRONT + 3, W, 10);
  c.fillStyle = OUT;
  c.fillRect(0, DESK_Y - 3, W, 4);
  // inset moulding on the front
  c.strokeStyle = 'rgba(0,0,0,0.3)'; c.lineWidth = 4;
  c.strokeRect(24, DESK_FRONT + 22, W - 48, H - DESK_FRONT - 34);
  c.strokeStyle = 'rgba(255,220,170,0.12)'; c.lineWidth = 2;
  c.strokeRect(28, DESK_FRONT + 26, W - 48, H - DESK_FRONT - 34);

  // nameplate
  c.fillStyle = OUT; c.fillRect(228, DESK_Y + 4, 144, 36);
  const brass = c.createLinearGradient(0, DESK_Y + 6, 0, DESK_Y + 38);
  brass.addColorStop(0, '#f0d77a'); brass.addColorStop(0.5, '#c9a43c'); brass.addColorStop(1, '#8d6d1c');
  c.fillStyle = brass; c.fillRect(231, DESK_Y + 7, 138, 30);
  label(c, 'O  CHEFE', 300, DESK_Y + 23, 17, '#3a2a06', { font: UI });
  // pile of reports on the left
  for (let i = 0; i < 5; i++) {
    c.fillStyle = OUT; c.fillRect(58 + (i % 2) * 5, DESK_Y + 22 - i * 6, 112, 9);
    c.fillStyle = i === 4 ? '#fff7d6' : '#f4f1e6'; c.fillRect(60 + (i % 2) * 5, DESK_Y + 23 - i * 6, 108, 6);
  }
}

function makeLayer(W, H, paint) {
  if (typeof document === 'undefined' || !document.createElement) return null;
  try {
    const cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    const c = cv.getContext('2d');
    if (!c) return null;
    paint(c);
    return cv;
  } catch (e) { return null; }
}

// ------------------------------------------------------------------ the view

export function createView(ctx, { TUNING, TIERS, START_BTN }) {
  const { W, H, kit } = ctx;
  const cos = createCosmeticRng(0x0c4a11);
  const say = (list) => list[Math.floor(cos() * list.length) % list.length];
  let room = null;
  let desk = null;
  let layersTried = false;

  // boss dials, each a spring {x, v}
  const dial = {
    brow: { x: 0, v: 0 }, mouth: { x: 0, v: 0 }, red: { x: 0, v: 0 }, point: { x: 0, v: 0 }, raise: { x: 0, v: 0 },
    bob: { x: 0, v: 0 }, squash: { x: 0, v: 0 }, lookX: { x: 0, v: 0 }, lookY: { x: 0, v: 0 }, tie: { x: 0, v: 0 },
    steam: { x: 0, v: 0 }, vein: { x: 0, v: 0 },
  };
  const pose = { t: 0 };
  const notePop = { x: 1, v: 0 };
  const mugHop = { x: 0, v: 0 };
  let t = 0;
  let qT = 99;              // seconds since the current question went up
  let qText = '';
  let qFlip = 0;            // 1 -> 0 while the page flips
  let writeDur = 0.4;
  let blipT = 0;
  let stamp = null;         // { text, color, t }
  let slamT = -1;           // >= 0 while the fist is in the air / coming down
  let slamDone = true;
  let bubble = null;        // { text, t, life, loud }
  let banner = null;        // { text, t }
  let seenTier = -1;
  let tickT = 0;
  let tickFlip = false;
  let hurried = false;
  let shown = 0;            // score counting up
  let lifeShake = 0;
  let ringT = 0;            // clock alarm after a timeout
  let correction = null;    // { answer, t }
  let lastLives = 0;
  let sparkT = 0;
  let overT = 0;            // seconds on the end screen

  function speak(text, life = 1.6, loud = false) { bubble = { text, t: 0, life, loud }; }

  function layers() {
    if (layersTried) return;
    layersTried = true;
    room = makeLayer(W, H, (c) => paintRoom(c, W, true));
    desk = makeLayer(W, H, (c) => paintDesk(c, W, H, true));
  }

  // ---- boss: targets from the game situation, then springs
  function steerBoss(dt, info, hand) {
    const fb = info.phase === 'feedback' ? info.feedback : null;
    const frac = info.phase === 'ask' && info.timeLimit > 0 ? clamp01(info.timeLeft / info.timeLimit) : 1;
    const impatience = info.phase === 'ask' ? clamp01((0.62 - frac) / 0.62) : 0;
    const lost = info.maxLives > 0 ? clamp01((info.maxLives - info.lives) / info.maxLives) : 0;
    let brow = -0.15 - 0.85 * impatience - lost * 0.2;
    let mouth = -0.15 - 0.7 * impatience;
    let red = 0.7 * impatience + 0.22 * lost;
    let open = 0;
    let point = 0;
    let steam = clamp01((impatience - 0.55) / 0.35);
    let vein = clamp01((impatience - 0.35) / 0.35);
    const writing = info.phase === 'ask' && qT < writeDur + 0.5;
    if (writing) {
      point = 1;
      if (qT < writeDur + 0.15) open = 0.25 + 0.5 * Math.abs(Math.sin(t * 21));
    }
    if (info.phase === 'intro') { brow = -0.1; mouth = -0.1; red = 0; point = 0.0; }
    if (fb) {
      if (fb.result === 'right') { brow = 0.95; mouth = 0.15; red = 0; steam = 0; vein = 0; }
      else {
        brow = -1; mouth = -1; red = 1; steam = 1; vein = 1;
        open = bubble && bubble.t < 0.7 ? 0.6 + 0.4 * Math.abs(Math.sin(t * 26)) : 0;
      }
    }
    if (info.phase === 'over') { brow = -0.5; mouth = info.right >= 15 ? 0.5 : -0.6; red = 0.2; }
    // the fist: up fast, down faster, impact once
    let raise = 0;
    if (slamT >= 0) {
      slamT += dt;
      raise = slamT < 0.16 ? slamT / 0.16 : Math.max(0, 1 - (slamT - 0.16) / 0.08);
      if (slamT >= 0.24 && !slamDone) {
        slamDone = true;
        const f = fistRest(BOSS.x, BOSS.y, BOSS.s);
        ctx.sfx.play('slam');
        ctx.fx.shake(0.65);
        ctx.fx.ring(f.x, f.y, { r0: 10, r1: 120, life: 0.3, color: '#fff3d0', width: 5 });
        ctx.fx.burst(f.x, f.y - 6, { count: 14, colors: ['#e9d3a8', '#c99257', '#ffffff'], speed: [80, 300], angle: -Math.PI / 2, spread: Math.PI, life: [0.25, 0.6], size: [3, 7], gravity: 700 });
        ctx.fx.burst(120, DESK_Y, { count: 6, colors: ['#f4f1e6', '#fff7d6'], speed: [120, 320], angle: -Math.PI / 2, spread: 1.2, life: [0.6, 1.1], size: [8, 14], gravity: 500, shape: 'paper', spin: 6 });
        mugHop.v -= 520;
        dial.squash.v += 9;
        dial.tie.v += 14;
      }
      if (slamT > 0.5) slamT = -1;
    }
    // eyes: the board while writing, otherwise the player's hand
    let lx = 0; let ly = 0.1;
    if (writing) { lx = 0.9; ly = -0.3; } else if (hand && hand.present) { lx = (hand.x - 0.25) * 2.2; ly = (hand.y - 0.35) * 2; }
    spring(dial.brow, brow, dt, { stiffness: 220, damping: 18 });
    spring(dial.mouth, mouth, dt, { stiffness: 200, damping: 20 });
    spring(dial.red, red, dt, { stiffness: 90, damping: 20 });
    spring(dial.point, point, dt, { stiffness: 160, damping: 17 });
    spring(dial.bob, 0, dt, { stiffness: 260, damping: 13 });
    spring(dial.squash, 0, dt, { stiffness: 320, damping: 14 });
    spring(dial.tie, 0, dt, { stiffness: 120, damping: 6 });
    spring(dial.lookX, lx, dt, { stiffness: 140, damping: 20 });
    spring(dial.lookY, ly, dt, { stiffness: 140, damping: 20 });
    spring(dial.steam, steam, dt, { stiffness: 60, damping: 16 });
    spring(dial.vein, vein, dt, { stiffness: 120, damping: 14 });
    const blink = (t % 3.7) < 0.12 || ((t + 1.3) % 6.1) < 0.1;
    pose.t = t;
    pose.brow = dial.brow.x;
    pose.mouth = dial.mouth.x;
    pose.open = open;
    pose.red = dial.red.x;
    pose.point = dial.point.x;
    pose.raise = raise;
    pose.bob = dial.bob.x;
    pose.squash = dial.squash.x;
    pose.tie = dial.tie.x;
    pose.lookX = dial.lookX.x;
    pose.lookY = dial.lookY.x;
    pose.steam = clamp01(dial.steam.x);
    pose.vein = clamp01(dial.vein.x);
    pose.eye = blink ? 0.05 : fb && fb.result === 'right' ? 1.15 : 1 - 0.35 * impatience;
    pose.drum = clamp01(impatience * 2.2);
    pose.sweat = info.streak >= 4 && info.phase !== 'over' ? clamp01((info.streak - 3) / 4) : 0;
    pose.tilt = (fb && fb.result !== 'right' ? Math.sin(t * 38) * 0.02 : 0) + dial.lookX.x * 0.03;
  }

  // ---- pieces of the frame
  function drawLight(g) {
    // sun through the blinds: slow breathing shafts and dust in them
    g.save();
    g.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 4; i++) {
      const a = 0.045 + 0.02 * Math.sin(t * 0.5 + i * 1.7);
      g.fillStyle = `rgba(255,226,150,${a})`;
      g.beginPath();
      const y0 = 140 + i * 66;
      g.moveTo(176, y0); g.lineTo(176, y0 + 40); g.lineTo(620, y0 + 190 + i * 30); g.lineTo(620, y0 + 110 + i * 30);
      g.closePath();
      g.fill();
    }
    for (let i = 0; i < 26; i++) {
      const k = (t * (0.02 + hash(i + 5) * 0.03) + hash(i)) % 1;
      const x = 180 + k * 430 + Math.sin(t * 0.7 + i) * 8;
      const y = 150 + hash(i + 11) * 300 + k * 60 + Math.sin(t * 0.9 + i * 2.1) * 6;
      g.fillStyle = `rgba(255,240,200,${0.25 * Math.sin(k * Math.PI) * (0.5 + 0.5 * Math.sin(t * 2 + i))})`;
      g.fillRect(x, y, 2.5, 2.5);
    }
    g.restore();
  }

  function drawClock(g, info) {
    const frac = info.phase === 'ask' || info.phase === 'feedback' ? (info.timeLimit > 0 ? clamp01(1 - info.timeLeft / info.timeLimit) : 0) : 0;
    const shake = ringT > 0 ? Math.sin(t * 90) * 4 : 0;
    g.save();
    g.translate(CLOCK.x + shake, CLOCK.y);
    if (frac > 0) {
      g.beginPath();
      g.moveTo(0, 0);
      g.arc(0, 0, CLOCK.r - 6, -Math.PI / 2, -Math.PI / 2 + frac * Math.PI * 2);
      g.closePath();
      g.fillStyle = frac > 0.75 ? 'rgba(200,40,30,0.5)' : 'rgba(230,150,40,0.35)';
      g.fill();
    }
    const a = -Math.PI / 2 + frac * Math.PI * 2;
    g.strokeStyle = OUT; g.lineWidth = 4; g.lineCap = 'round';
    g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.cos(a) * (CLOCK.r - 10), Math.sin(a) * (CLOCK.r - 10)); g.stroke();
    g.beginPath(); g.arc(0, 0, 4, 0, Math.PI * 2); g.fillStyle = INK_RED; g.fill();
    if (ringT > 0) {
      g.strokeStyle = INK_RED; g.lineWidth = 4;
      for (let i = 0; i < 3; i++) {
        const r = CLOCK.r + 14 + i * 9 + ((t * 60) % 9);
        g.globalAlpha = 0.8 - i * 0.25;
        g.beginPath(); g.arc(0, 0, r, -2.2, -1.3); g.stroke();
        g.beginPath(); g.arc(0, 0, r, -1.85 + Math.PI, -0.95 + Math.PI); g.stroke();
      }
    }
    g.restore();
  }

  function fitted(g, str, maxW, base, font) {
    g.font = `bold ${base}px ${font}`;
    const w = g.measureText(str).width || 1;
    const size = w > maxW ? Math.max(20, Math.floor(base * maxW / w)) : base;
    g.font = `bold ${size}px ${font}`;
    return { size, width: w > maxW ? maxW : w };
  }

  function drawBoard(g, info) {
    const b = BOARD;
    g.save();
    g.beginPath(); g.rect(b.x, b.y, b.w, b.h); g.clip();
    if (info.phase === 'intro') {
      label(g, 'Chamada Oral', b.x + b.w / 2, b.y + 58, 60, INK, { font: HANDWRITING });
      g.strokeStyle = INK_RED; g.lineWidth = 5; g.lineCap = 'round';
      g.beginPath();
      g.moveTo(b.x + 130, b.y + 98);
      for (let x = 0; x <= 360; x += 30) g.lineTo(b.x + 130 + x, b.y + 98 + Math.sin(x * 0.07) * 4);
      g.stroke();
      // same hand as the questions: thick blue marker
      const lines = ['Responda com os dedos', 'De 0 a 10', 'Errou? Tente outro'];
      lines.forEach((l, i) => {
        const y = b.y + 150 + i * 50;
        label(g, l, b.x + b.w / 2 + 2, y + 2, 38, 'rgba(29,45,107,0.18)', { font: HANDWRITING });
        label(g, l, b.x + b.w / 2, y, 38, INK, { font: HANDWRITING });
      });
      g.restore();
      return;
    }
    const q = info.question;
    // header in small blue marker
    if (q) {
      label(g, `Nível ${q.tier + 1}`, b.x + 22, b.y + 28, 19, '#3857b8', { font: HANDWRITING, align: 'left' });
      label(g, `nº ${info.n + 1}`, b.x + b.w - 22, b.y + 28, 19, '#3857b8', { font: HANDWRITING, align: 'right' });
    }
    // the page that was there slides up and away
    if (qFlip > 0) {
      g.fillStyle = `rgba(255,255,255,${qFlip})`;
      g.fillRect(b.x, b.y, b.w, b.h * qFlip);
      g.fillStyle = 'rgba(0,0,0,0.12)';
      g.fillRect(b.x, b.y + b.h * qFlip - 6, b.w, 6);
    }
    if (qText) {
      const cx = b.x + b.w / 2;
      const cy = b.y + b.h / 2 + 8 - (correction ? 26 : 0);
      const fit = fitted(g, qText, b.w - 90, qText.length > 22 ? 62 : 104, HANDWRITING);
      const k = clamp01((qT - 0.1) / writeDur);
      g.save();
      g.beginPath();
      g.rect(cx - fit.width / 2 - 20, b.y, (fit.width + 40) * k, b.h);
      g.clip();
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillStyle = 'rgba(29,45,107,0.18)';
      g.fillText(qText, cx + 2, cy + 3);
      g.fillStyle = INK;
      g.fillText(qText, cx, cy);
      g.restore();
      if (k > 0 && k < 1) {
        // the marker itself
        const mx = cx - fit.width / 2 - 20 + (fit.width + 40) * k;
        const my = cy + Math.sin(t * 40) * fit.size * 0.22;
        g.save();
        g.translate(mx, my);
        g.rotate(0.5);
        g.fillStyle = OUT; g.fillRect(-7, -52, 14, 54);
        g.fillStyle = '#2b49b0'; g.fillRect(-5, -50, 10, 40);
        g.fillStyle = '#e8e8ee'; g.fillRect(-5, -12, 10, 8);
        g.fillStyle = INK; g.fillRect(-2, -3, 4, 6);
        g.restore();
      }
      if (correction) {
        const ck = clamp01(correction.t / 0.3);
        const str = `= ${correction.answer}`;
        const yy = cy + fit.size * 0.62 + 44;
        g.save();
        g.translate(cx, yy);
        g.rotate(-0.04);
        g.globalAlpha = ck;
        label(g, str, 0, 0, 66, INK_RED, { font: HANDWRITING });
        g.strokeStyle = INK_RED; g.lineWidth = 5; g.lineCap = 'round';
        g.beginPath();
        g.ellipse(0, 2, 96, 44, 0, -0.4, -0.4 + Math.PI * 2 * easeOutCubic(ck) * 1.04);
        g.stroke();
        g.restore();
      }
    }
    // new level ribbon
    if (banner) {
      const k = banner.t < 0.25 ? easeOutBack(banner.t / 0.25) : banner.t > 1.5 ? 1 - (banner.t - 1.5) / 0.3 : 1;
      g.save();
      g.translate(b.x + b.w / 2, b.y + b.h - 44);
      g.scale(Math.max(0.01, k), 1);
      g.fillStyle = OUT; g.fillRect(-250, -24, 500, 48);
      g.fillStyle = '#f2c230'; g.fillRect(-246, -20, 492, 40);
      g.fillStyle = 'rgba(255,255,255,0.35)'; g.fillRect(-246, -20, 492, 6);
      label(g, banner.text, 0, 2, 24, '#3a2a06');
      g.restore();
    }
    g.restore();
  }

  function drawFuse(g, info) {
    const f = FUSE;
    const active = info.phase === 'ask' || info.phase === 'feedback';
    const frac = active && info.timeLimit > 0 ? clamp01(info.timeLeft / info.timeLimit) : 1;
    const hot = info.phase === 'ask' && frac < 0.3;
    const jx = hot ? Math.sin(t * 70) * 2 * (1 - frac / 0.3) : 0;
    g.save();
    g.translate(jx, 0);
    rr(g, f.x - 5, f.y - 5, f.w + 10, f.h + 10, 9);
    g.fillStyle = OUT; g.fill();
    rr(g, f.x - 2, f.y - 2, f.w + 4, f.h + 4, 7);
    g.fillStyle = '#20262e'; g.fill();
    const col = frac > 0.55 ? '#37c871' : frac > 0.3 ? AMBER : '#f0452f';
    const w = Math.max(0, f.w * frac);
    if (w > 2) {
      rr(g, f.x, f.y, w, f.h, 5);
      g.fillStyle = col; g.fill();
      g.fillStyle = 'rgba(255,255,255,0.35)';
      g.fillRect(f.x + 3, f.y + 2, Math.max(0, w - 6), 4);
      // barber stripes scrolling toward the burning end
      g.save();
      rr(g, f.x, f.y, w, f.h, 5); g.clip();
      g.fillStyle = 'rgba(0,0,0,0.13)';
      const off = (t * 40) % 28;
      for (let x = f.x - 28 + off; x < f.x + w; x += 28) {
        g.beginPath(); g.moveTo(x, f.y + f.h); g.lineTo(x + 10, f.y + f.h); g.lineTo(x + 22, f.y); g.lineTo(x + 12, f.y); g.closePath(); g.fill();
      }
      g.restore();
    }
    if (info.phase === 'ask') {
      // the spark eating the bar
      const sx = f.x + w; const sy = f.y + f.h / 2;
      const fl = 0.7 + 0.3 * hash(Math.floor(t * 30));
      g.save();
      g.globalCompositeOperation = 'lighter';
      g.beginPath(); g.arc(sx, sy, 16 * fl, 0, Math.PI * 2); g.fillStyle = 'rgba(255,170,60,0.35)'; g.fill();
      g.beginPath(); g.arc(sx, sy, 8 * fl, 0, Math.PI * 2); g.fillStyle = 'rgba(255,240,190,0.9)'; g.fill();
      g.restore();
      const secs = Math.ceil(info.timeLeft);
      if (secs <= 5) {
        const beat = 1 + 0.25 * (1 - (info.timeLeft % 1));
        label(g, String(secs), f.x + f.w + 34, sy + 1, 34 * beat, '#000000');
        label(g, String(secs), f.x + f.w + 32, sy - 1, 34 * beat, secs <= 3 ? '#ff5a45' : '#ffffff');
      }
    }
    g.restore();
  }

  function drawMug(g) {
    const y = MUG.y + Math.min(0, mugHop.x);
    g.save();
    g.translate(MUG.x, y);
    g.rotate(mugHop.x * -0.004);
    g.fillStyle = 'rgba(0,0,0,0.2)';
    g.beginPath(); g.ellipse(0, 22 - Math.min(0, mugHop.x), 30, 6, 0, 0, Math.PI * 2); g.fill();
    g.strokeStyle = OUT; g.lineWidth = 9;
    g.beginPath(); g.arc(24, 0, 13, -1.3, 1.3); g.stroke();
    g.strokeStyle = '#f4f1e6'; g.lineWidth = 4; g.stroke();
    g.fillStyle = OUT; g.fillRect(-25, -26, 50, 50);
    g.fillStyle = '#f4f1e6'; g.fillRect(-22, -23, 44, 44);
    g.fillStyle = '#cfcbbb'; g.fillRect(12, -23, 10, 44);
    label(g, 'Nº1', -3, 0, 15, INK_RED);
    g.fillStyle = '#3b2412'; g.fillRect(-20, -23, 40, 5);
    // steam
    g.strokeStyle = 'rgba(255,255,255,0.55)'; g.lineWidth = 3; g.lineCap = 'round';
    for (let i = 0; i < 2; i++) {
      const k = (t * 0.5 + i * 0.5) % 1;
      g.globalAlpha = Math.sin(k * Math.PI) * 0.7;
      g.beginPath();
      g.moveTo(-8 + i * 14, -30 - k * 26);
      g.quadraticCurveTo(-14 + i * 14 + Math.sin(t * 2 + i) * 6, -42 - k * 26, -8 + i * 14, -54 - k * 26);
      g.stroke();
    }
    g.restore();
  }

  function drawSeen(g, info) {
    const s = SEEN;
    rr(g, s.x, s.y, s.w, s.h, 10);
    g.fillStyle = 'rgba(0,0,0,0.35)'; g.fill();
    rr(g, s.x + 3, s.y + 3, s.w - 6, s.h - 6, 8);
    g.fillStyle = '#16242b'; g.fill();
    g.strokeStyle = '#3d5a63'; g.lineWidth = 2; g.stroke();
    label(g, 'A CÂMERA VÊ', s.x + 18, s.y + 22, 14, '#7fb3bd', { align: 'left' });
    const r = info.read || {};
    const n = r.kind === 'number' ? r.value : 0;
    for (let i = 0; i < 10; i++) {
      const lit = r.kind === 'number' && i < n;
      const lx = s.x + 34 + i * 23 + (i >= 5 ? 14 : 0);
      const ly = s.y + 96;
      const hgt = 34 + (lit ? 8 : 0);
      rr(g, lx - 8, ly - hgt, 16, hgt, 7);
      g.fillStyle = lit ? AMBER : '#2a3d45'; g.fill();
      if (lit) { g.fillStyle = 'rgba(255,255,255,0.45)'; g.fillRect(lx - 4, ly - hgt + 5, 3, 12); }
    }
    const big = r.kind === 'number' ? String(r.value) : r.kind === 'joinha' ? 'OK' : r.landmarks === false ? '⌨' : '–';
    label(g, big, s.x + s.w - 52, s.y + 70, r.kind === 'number' ? 66 : 40, r.kind === 'joinha' ? '#6ee39a' : r.kind === 'number' ? '#ffd98a' : '#4f6b74', { font: MONO });
    if (r.landmarks === false) label(g, 'teclado: 0-9, X = 10', s.x + 18, s.y + s.h - 14, 12, '#7fb3bd', { align: 'left', bold: false });
  }

  function drawNote(g, info) {
    const fb = info.phase === 'feedback' ? info.feedback : null;
    const value = fb ? fb.given : info.candidate;
    const sc = notePop.x;
    g.save();
    g.translate(NOTE.x, NOTE.y);
    g.rotate(-0.045);
    // shadow, pad underneath, top sheet
    g.fillStyle = 'rgba(0,0,0,0.3)';
    g.fillRect(-NOTE.size / 2 + 8, -NOTE.size / 2 + 10, NOTE.size, NOTE.size);
    g.fillStyle = '#d9b93a';
    g.fillRect(-NOTE.size / 2 + 3, -NOTE.size / 2 + 4, NOTE.size, NOTE.size);
    const grad = g.createLinearGradient(0, -NOTE.size / 2, 0, NOTE.size / 2);
    grad.addColorStop(0, '#fff29a');
    grad.addColorStop(1, '#f6dd5c');
    g.fillStyle = grad;
    g.fillRect(-NOTE.size / 2, -NOTE.size / 2, NOTE.size, NOTE.size);
    g.fillStyle = 'rgba(0,0,0,0.07)';
    g.fillRect(-NOTE.size / 2, -NOTE.size / 2, NOTE.size, 16);
    // curled corner
    g.fillStyle = '#e5c84a';
    g.beginPath(); g.moveTo(NOTE.size / 2, NOTE.size / 2); g.lineTo(NOTE.size / 2 - 26, NOTE.size / 2); g.lineTo(NOTE.size / 2, NOTE.size / 2 - 26); g.closePath(); g.fill();
    label(g, 'RESPOSTA', 0, -NOTE.size / 2 + 26, 13, 'rgba(60,50,0,0.55)');
    g.save();
    g.scale(sc, sc);
    if (value === null || value === undefined) label(g, '?', 0, 16, 92, 'rgba(60,50,0,0.22)', { font: HANDWRITING });
    else label(g, String(value), 0, 16, 104, INK, { font: HANDWRITING });
    g.restore();
    g.restore();
    // a number being held: badge with a ring that fills until it is noted down
    if (info.phase === 'ask' && info.holdValue !== null && info.holdValue !== info.candidate && info.holdFrac > 0.02) {
      const bx = NOTE.x + NOTE.size / 2 + 6; const by = NOTE.y - NOTE.size / 2 + 4;
      g.beginPath(); g.arc(bx, by, 30, 0, Math.PI * 2); g.fillStyle = OUT; g.fill();
      g.beginPath(); g.arc(bx, by, 26, 0, Math.PI * 2); g.fillStyle = '#16242b'; g.fill();
      g.strokeStyle = AMBER; g.lineWidth = 6; g.lineCap = 'round';
      g.beginPath(); g.arc(bx, by, 26, -Math.PI / 2, -Math.PI / 2 + info.holdFrac * Math.PI * 2); g.stroke();
      label(g, String(info.holdValue), bx, by + 1, 28, '#ffd98a', { font: MONO });
    }
  }

  function drawPad(g, info) {
    const intro = true;
    const armed = true;
    const frac = info.introFrac;
    const pulse = armed ? 1 + 0.04 * Math.sin(t * 5) : 1;
    g.save();
    g.translate(PAD.x, PAD.y);
    g.scale(pulse, pulse);
    g.beginPath(); g.arc(3, 6, PAD.r + 8, 0, Math.PI * 2); g.fillStyle = 'rgba(0,0,0,0.3)'; g.fill();
    g.beginPath(); g.arc(0, 0, PAD.r + 8, 0, Math.PI * 2); g.fillStyle = OUT; g.fill();
    g.beginPath(); g.arc(0, 0, PAD.r + 4, 0, Math.PI * 2); g.fillStyle = armed ? '#1f7a43' : '#3b4a44'; g.fill();
    g.beginPath(); g.arc(0, -3, PAD.r - 2, 0, Math.PI * 2); g.fillStyle = armed ? '#2fbf68' : '#55655e'; g.fill();
    g.beginPath(); g.ellipse(-12, -26, 26, 11, -0.3, 0, Math.PI * 2); g.fillStyle = 'rgba(255,255,255,0.22)'; g.fill();
    if (frac > 0.01) {
      g.strokeStyle = '#ffffff'; g.lineWidth = 8; g.lineCap = 'round';
      g.beginPath(); g.arc(0, 0, PAD.r + 4, -Math.PI / 2, -Math.PI / 2 + frac * Math.PI * 2); g.stroke();
    }
    g.restore();
    // thumbs-up glyph: the arcade's own hand outline
    const pts = ctx.ghost.placeHand(ctx.ghost.poseHand('thumb_up', t), PAD.x, PAD.y - 2, 92, {});
    ctx.ghost.draw(g, pts, { color: '#ffffff', alpha: armed ? 1 : 0.4, glow: false });
    const text = 'JOINHA: COMEÇAR';
    label(g, text, PAD.x + 1, PAD.y + PAD.r + 28, 17, '#000000');
    label(g, text, PAD.x, PAD.y + PAD.r + 27, 17, armed ? '#ffffff' : '#c9b79a');
  }

  // ---- end of the meeting: the performance review
  function gradeWord(grade) {
    return grade >= 9 ? 'Promovido!' : grade >= 7 ? 'Acima da média' : grade >= 5 ? 'Na média' : grade >= 3 ? 'Em observação' : 'Passe no RH';
  }

  function drawReport(g, info, hand) {
    const r = info.report || { score: info.score || 0, right: 0, clean: 0, total: 0, bestStreak: 0, goal: 1, progress: 0, precision: 0, grade: 0, tier: 0, tiers: TIERS.length, beyond: 0 };
    const EB = kit.END_BUTTONS || { again: { x: 400, y: 424, w: 220, h: 72 }, exit: { x: 660, y: 424, w: 220, h: 72 } };
    const a = clamp01(overT / 0.25);
    g.fillStyle = `rgba(8,16,20,${0.62 * a})`;
    g.fillRect(0, 0, W, H);
    // the sheet drops in
    const cx = 640; const top = 30; const cw = 700; const ch = 372;
    const drop = (1 - easeOutBack(clamp01(overT / 0.35))) * -420;
    g.save();
    g.translate(cx, top + drop);
    g.rotate(-0.012);
    g.fillStyle = 'rgba(0,0,0,0.4)';
    g.fillRect(-cw / 2 + 10, 12, cw, ch);
    g.fillStyle = OUT;
    g.fillRect(-cw / 2 - 4, -4, cw + 8, ch + 8);
    const paper = g.createLinearGradient(0, 0, 0, ch);
    paper.addColorStop(0, '#fffdf2');
    paper.addColorStop(1, '#f1ecd8');
    g.fillStyle = paper;
    g.fillRect(-cw / 2, 0, cw, ch);
    // letterhead
    g.fillStyle = '#2b3650';
    g.fillRect(-cw / 2, 0, cw, 46);
    label(g, 'AVALIAÇÃO DE DESEMPENHO', -cw / 2 + 22, 24, 20, '#ffffff', { align: 'left', font: MONO });
    label(g, 'CONFIDENCIAL', cw / 2 - 22, 24, 13, '#f2c230', { align: 'right', font: MONO });
    // ---- left: the grade, circled in red marker
    const k = clamp01((overT - 0.35) / 0.7);
    const shownGrade = (r.grade * easeOutCubic(k)).toFixed(1).replace('.', ',');
    label(g, 'NOTA', -cw / 2 + 130, 78, 15, '#6b6654', { font: MONO });
    label(g, shownGrade, -cw / 2 + 130, 160, 104, INK_RED, { font: HANDWRITING });
    const ck = clamp01((overT - 1.05) / 0.35);
    if (ck > 0) {
      g.strokeStyle = INK_RED; g.lineWidth = 6; g.lineCap = 'round';
      g.beginPath();
      g.ellipse(-cw / 2 + 130, 158, 108, 68, -0.06, -0.5, -0.5 + Math.PI * 2 * 1.05 * easeOutCubic(ck));
      g.stroke();
      g.save();
      g.translate(-cw / 2 + 130, 258);
      g.rotate(-0.05);
      g.globalAlpha = ck;
      label(g, gradeWord(r.grade), 0, 0, 28, INK_RED, { font: HANDWRITING });
      g.restore();
    }
    label(g, 'de 10', -cw / 2 + 130, 300, 14, '#6b6654', { font: MONO });
    // ---- right: the numbers
    const lx = -cw / 2 + 280; const rx = cw / 2 - 28;
    const rows = [
      ['PONTOS', String(r.score).padStart(6, '0')],
      ['DE PRIMEIRA', `${r.clean} de ${r.total}`],
      ['MELHOR SEQUÊNCIA', `×${r.bestStreak}`],
    ];
    rows.forEach((row, i) => {
      const y = 82 + i * 34;
      label(g, row[0], lx, y, 15, '#6b6654', { align: 'left', font: MONO });
      label(g, row[1], rx, y, 24, '#1c1c24', { align: 'right', font: MONO });
      g.fillStyle = 'rgba(0,0,0,0.12)';
      g.fillRect(lx, y + 15, rx - lx, 1);
    });
    // how far you came: one cell per tier, then the road to full difficulty
    label(g, 'ATÉ ONDE VOCÊ CHEGOU', lx, 196, 15, '#6b6654', { align: 'left', font: MONO });
    const n = r.tiers || TIERS.length;
    const gap = 6;
    const cellW = (rx - lx - gap * (n - 1)) / n;
    for (let i = 0; i < n; i++) {
      const x = lx + i * (cellW + gap);
      const reached = i < r.tier;
      const pop = reached ? easeOutBack(clamp01((overT - 0.5 - i * 0.09) / 0.2)) : 1;
      g.fillStyle = OUT; g.fillRect(x, 212, cellW, 40);
      g.fillStyle = '#d9d3bd'; g.fillRect(x + 3, 215, cellW - 6, 34);
      if (reached && pop > 0) {
        g.fillStyle = i === r.tier - 1 ? '#f2c230' : '#2fbf68';
        const h = 34 * Math.min(1, pop);
        g.fillRect(x + 3, 215 + 34 - h, cellW - 6, h);
      }
      label(g, String(i + 1), x + cellW / 2, 233, 20, reached ? '#1c1c24' : '#9a947e', { font: MONO });
    }
    label(g, r.tier > 0 ? `Nível ${r.tier} de ${n}: ${TIERS[Math.min(n, r.tier) - 1].name}` : 'Nenhum nível concluído', lx, 268, 14, '#1c1c24', { align: 'left', bold: false });
    const pk = r.progress * easeOutCubic(clamp01((overT - 0.5) / 0.8));
    g.fillStyle = OUT; g.fillRect(lx, 286, rx - lx, 22);
    g.fillStyle = '#d9d3bd'; g.fillRect(lx + 3, 289, rx - lx - 6, 16);
    g.fillStyle = r.progress >= 1 ? '#f2c230' : '#3857b8';
    g.fillRect(lx + 3, 289, (rx - lx - 6) * pk, 16);
    const road = r.progress >= 1 ? `Dificuldade máxima alcançada${r.beyond > 0 ? ` (+${r.beyond})` : ''}` : `${r.right} de ${r.goal} acertos até a dificuldade máxima`;
    label(g, road, lx, 324, 14, '#1c1c24', { align: 'left', bold: false });
    // signature
    const verdict = r.grade >= 9 ? '…Promovido.' : r.grade >= 7 ? 'Nada mal. Não se acostume.' : r.grade >= 5 ? 'Na média. Como sempre.' : r.grade >= 3 ? 'Estou de olho em você.' : 'Passe no RH.';
    label(g, `"${verdict}"`, -cw / 2 + 24, ch - 22, 19, INK, { align: 'left', font: HANDWRITING });
    label(g, 'O Chefe', rx, ch - 22, 19, INK, { align: 'right', font: HANDWRITING });
    g.restore();

    // ---- buttons: thumbs-up to try again (a pinch works too), pinch to leave
    const b = EB.again;
    const hotAgain = !!hand && kit.hit(hand, b.x, b.y, b.w, b.h);
    const pulse = 1 + 0.025 * Math.sin(t * 5);
    g.save();
    g.translate(b.x + b.w / 2, b.y + b.h / 2);
    g.scale(pulse, pulse);
    rr(g, -b.w / 2 - 4, -b.h / 2 - 4, b.w + 8, b.h + 8, 16); g.fillStyle = OUT; g.fill();
    rr(g, -b.w / 2, -b.h / 2, b.w, b.h, 12); g.fillStyle = hotAgain ? '#3ad07a' : '#1f7a43'; g.fill();
    if (info.againFrac > 0.01) {
      g.save();
      rr(g, -b.w / 2, -b.h / 2, b.w, b.h, 12); g.clip();
      g.fillStyle = '#6ee39a';
      g.fillRect(-b.w / 2, -b.h / 2, b.w * info.againFrac, b.h);
      g.restore();
    }
    g.fillStyle = 'rgba(255,255,255,0.18)';
    g.fillRect(-b.w / 2 + 8, -b.h / 2 + 5, b.w - 16, 8);
    label(g, 'DE NOVO', 28, -8, 22, '#ffffff');
    label(g, 'faça um joinha', 28, 16, 13, '#d6f5e1', { bold: false });
    g.restore();
    const pts = ctx.ghost.placeHand(ctx.ghost.poseHand('thumb_up', t), b.x + 42, b.y + b.h / 2 - 2, 64, {});
    ctx.ghost.draw(g, pts, { color: '#ffffff', glow: false });
    const e = EB.exit;
    kit.button(g, e.x, e.y, e.w, e.h, 'Sair', { hot: !!hand && kit.hit(hand, e.x, e.y, e.w, e.h) });
  }

  // Right of the note: what to do, in one line (the thumbs-up pad only exists on the intro screen).
  function drawHint(g, info) {
    if (info.phase !== 'ask') return;
    const wrong = info.wrongNote;
    const str = wrong ? 'TENTE OUTRO' : 'SEGURE O NÚMERO';
    label(g, str, PAD.x + 1, PAD.y + 1, 19, '#000000');
    label(g, str, PAD.x, PAD.y, 19, wrong ? '#ffb3a8' : '#e9d3a8');
  }

  function drawStamp(g) {
    if (!stamp) return;
    const k = clamp01(stamp.t / 0.13);
    const sc = lerp(2.8, 1, easeOutCubic(k));
    g.save();
    g.translate(NOTE.x + 6, NOTE.y + 8);
    g.rotate(-0.22);
    g.scale(sc, sc);
    g.globalAlpha = clamp01(k * 1.5) * (stamp.t > 0.13 ? 0.92 : 1);
    g.font = `bold 46px ${UI}`;
    const w = Math.max(150, (g.measureText(stamp.text).width || 150) + 44);
    g.strokeStyle = stamp.color; g.lineWidth = 7;
    rr(g, -w / 2, -38, w, 76, 10); g.stroke();
    g.lineWidth = 2;
    rr(g, -w / 2 + 8, -30, w - 16, 60, 6); g.stroke();
    label(g, stamp.text, 0, 2, 46, stamp.color);
    g.restore();
  }

  function drawTop(g, info) {
    // score: a desk-calculator LCD
    const sx = 590; const sy = 22;
    rr(g, sx, sy, 236, 58, 8); g.fillStyle = OUT; g.fill();
    rr(g, sx + 3, sy + 3, 230, 52, 6); g.fillStyle = '#c9ccd6'; g.fill();
    g.fillStyle = '#9fb894'; g.fillRect(sx + 10, sy + 9, 216, 40);
    g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(sx + 10, sy + 9, 216, 4);
    label(g, 'PONTOS', sx + 16, sy + 20, 10, '#3f5236', { align: 'left' });
    label(g, String(Math.round(shown)).padStart(6, '0'), sx + 220, sy + 32, 34, '#1f2b1a', { font: MONO, align: 'right' });
    // streak
    if (info.streak >= 2) {
      const beat = 1 + 0.08 * Math.sin(t * 9);
      label(g, `×${info.streak}`, 872 + 2, 52 + 2, 34 * beat, '#000000', { font: MONO });
      label(g, `×${info.streak}`, 872, 52, 34 * beat, info.streak >= 5 ? '#ff7a3d' : '#ffd98a', { font: MONO });
    }
    // lives: warning memos, stamped when spent
    for (let i = 0; i < Math.min(info.maxLives, 5); i++) {
      const spent = i >= info.lives;
      const cx = 960 + i * 62;
      const shake = spent && i === info.lives && lifeShake > 0 ? Math.sin(t * 60) * 5 * lifeShake : 0;
      g.save();
      g.translate(cx + shake, 50);
      g.rotate((i - 1) * 0.06 + (spent ? 0.12 : 0));
      g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(-21, -25, 46, 58);
      g.fillStyle = OUT; g.fillRect(-24, -30, 48, 60);
      g.fillStyle = spent ? '#b9b4a2' : '#fff7d6'; g.fillRect(-21, -27, 42, 54);
      g.fillStyle = spent ? '#8f8a78' : '#c9c3a8';
      for (let l = 0; l < 3; l++) g.fillRect(-15, 4 + l * 7, 30 - l * 6, 3);
      if (spent) {
        g.strokeStyle = INK_RED; g.lineWidth = 6; g.lineCap = 'round';
        g.beginPath(); g.moveTo(-15, -20); g.lineTo(15, 18); g.moveTo(15, -20); g.lineTo(-15, 18); g.stroke();
      } else label(g, '!', 0, -11, 24, INK_RED);
      g.fillStyle = INK_RED;
      g.beginPath(); g.arc(0, -30, 5, 0, Math.PI * 2); g.fill();
      g.restore();
    }
  }

  function drawBubble(g) {
    if (!bubble) return;
    const k = bubble.t < 0.14 ? easeOutBack(bubble.t / 0.14) : bubble.t > bubble.life - 0.2 ? clamp01((bubble.life - bubble.t) / 0.2) : 1;
    g.save();
    g.translate(300, 62);
    g.scale(Math.max(0.01, k), Math.max(0.01, k));
    if (bubble.loud) g.rotate(Math.sin(t * 50) * 0.012);
    g.font = `bold ${bubble.loud ? 30 : 24}px ${UI}`;
    const w = Math.max(160, (g.measureText(bubble.text).width || 160) + 48);
    const h = 60;
    g.beginPath(); g.moveTo(-14, h / 2 - 4); g.lineTo(8, h / 2 + 30); g.lineTo(26, h / 2 - 4); g.closePath();
    g.fillStyle = OUT; g.fill();
    rr(g, -w / 2 - 4, -h / 2 - 4, w + 8, h + 8, 20); g.fillStyle = OUT; g.fill();
    rr(g, -w / 2, -h / 2, w, h, 16); g.fillStyle = bubble.loud ? '#fff1ec' : '#ffffff'; g.fill();
    g.beginPath(); g.moveTo(-8, h / 2 - 6); g.lineTo(8, h / 2 + 20); g.lineTo(20, h / 2 - 6); g.closePath(); g.fill();
    label(g, bubble.text, 0, 2, bubble.loud ? 30 : 24, bubble.loud ? INK_RED : '#1c1c24');
    g.restore();
  }

  return {
    reset() {
      t = 0; qT = 99; qText = ''; qFlip = 0; stamp = null; slamT = -1; slamDone = true; bubble = null; banner = null;
      seenTier = -1; tickT = 0; hurried = false; shown = 0; lifeShake = 0; ringT = 0; correction = null; sparkT = 0;
      for (const k of Object.keys(dial)) { dial[k].x = 0; dial[k].v = 0; }
      notePop.x = 1; notePop.v = 0; mugHop.x = 0; mugHop.v = 0;
    },
    release() {},

    event(type, data) {
      const { sfx, fx } = ctx;
      const d = data || {};
      if (type === 'intro') speak(SAY.intro[0], 3.2);
      else if (type === 'start') { sfx.play('go'); bubble = null; }
      else if (type === 'question') {
        qText = d.text || '';
        qT = 0; qFlip = 1; blipT = 0; stamp = null; correction = null; hurried = false; ringT = 0; tickT = 0;
        writeDur = Math.min(0.45, 0.12 + qText.length * 0.018);
        sfx.play('paper');
        if (d.tier > seenTier) {
          if (seenTier >= 0) {
            banner = { text: TIERS[d.tier].name, t: 0 };
            sfx.play('fanfare');
            speak(say(SAY.tier), 1.4);
          }
          seenTier = d.tier;
        }
      } else if (type === 'miss') {
        // the light warning: a red stamp on the note, a short low note, the boss barely reacts
        stamp = { text: 'ERRADO', color: INK_RED, t: 0, light: true };
        notePop.x = 0.55; notePop.v = 9;
        dial.brow.v -= 4;
        speak(say(SAY.miss), 0.7);
      } else if (type === 'right') {
        stamp = { text: 'CERTO', color: GREEN, t: 0 };
        notePop.x = 0.55; notePop.v = 9;
        sfx.play('lock');
        sfx.play('ding');
        dial.bob.v += 260;
        fx.burst(NOTE.x, NOTE.y - 20, { count: 26, colors: ['#2fbf68', '#fff29a', '#ffffff', '#6ec6ff'], speed: [180, 520], angle: -Math.PI / 2, spread: 2.2, life: [0.6, 1.2], size: [6, 12], gravity: 900, shape: 'paper', spin: 9 });
        fx.floatText(700, 96, `+${d.points}`, { color: '#b9ffcf', size: 34, life: 0.9, rise: 40 });
        if (d.streak >= 3 && d.streak % 5 === 0) { sfx.play('fanfare'); speak(say(SAY.streak), 1.5); }
        else speak(say(SAY.right), 0.9);
      } else if (type === 'timeout') {
        stamp = { text: 'TEMPO!', color: INK_RED, t: 0 };
        correction = { answer: d.answer, t: -0.35 };
        slamT = 0; slamDone = false;
        lifeShake = 1;
        sfx.play('alarm');
        ringT = 1.1;
        fx.flash('#ff2a1a', 0.28, 0.22);
        speak(say(SAY.timeout), 1.5, true);
      } else if (type === 'over') {
        overT = 0;
        sfx.play('paper');
        sfx.play(d.grade >= 7 ? 'fanfare' : 'gameover');
      }
    },

    update(dt, info, hand) {
      t += dt;
      qT += dt;
      qFlip = Math.max(0, qFlip - dt / 0.16);
      if (stamp) {
        const before = stamp.t;
        stamp.t += dt;
        if (before < 0.13 && stamp.t >= 0.13) {
          ctx.sfx.play(stamp.light ? 'miss' : 'stamp');
          ctx.fx.shake(stamp.light ? 0.1 : 0.22);
          ctx.fx.burst(NOTE.x, NOTE.y, { count: 10, colors: [stamp.color], speed: [60, 240], life: [0.2, 0.45], size: [2, 5], gravity: 300, shape: 'circle' });
        }
      }
      if (stamp && stamp.light && info.phase === 'ask' && info.holdValue !== null && info.holdValue !== info.candidate) stamp = null;
      if (correction) correction.t += dt;
      if (bubble) { bubble.t += dt; if (bubble.t >= bubble.life) bubble = null; }
      if (banner) { banner.t += dt; if (banner.t >= 1.8) banner = null; }
      lifeShake = Math.max(0, lifeShake - dt * 1.6);
      ringT = Math.max(0, ringT - dt);
      spring(notePop, 1, dt, { stiffness: 380, damping: 15 });
      spring(mugHop, 0, dt, { stiffness: 300, damping: 12 });
      shown += (info.score - shown) * Math.min(1, dt * 9);
      if (Math.abs(info.score - shown) < 1) shown = info.score;
      if (info.lives < lastLives) dial.tie.v += 8;
      lastLives = info.lives;

      if (info.phase === 'ask') {
        // the marker scratches and the boss mumbles while the question goes up
        if (qT < writeDur + 0.1) {
          blipT -= dt;
          if (blipT <= 0) { blipT = 0.075; ctx.sfx.play(hash(Math.floor(t * 40)) < 0.5 ? 'blip' : 'blip2'); }
        }
        // ticking that tightens as the bar burns down
        const frac = info.timeLimit > 0 ? info.timeLeft / info.timeLimit : 1;
        if (frac < 0.5) {
          tickT -= dt;
          if (tickT <= 0) {
            tickT = lerp(0.22, 0.75, clamp01(frac / 0.5));
            tickFlip = !tickFlip;
            ctx.sfx.play(tickFlip ? 'tick' : 'tock');
          }
          if (frac < 0.3) {
            sparkT -= dt;
            if (sparkT <= 0) {
              sparkT = 0.09;
              ctx.fx.burst(FUSE.x + FUSE.w * clamp01(frac), FUSE.y + FUSE.h / 2, { count: 2, colors: ['#ffd98a', '#ff8a3d', '#ffffff'], speed: [60, 220], angle: -Math.PI / 2, spread: 2.4, life: [0.2, 0.45], size: [2, 4], gravity: 600, shape: 'spark', blend: 'add' });
            }
          }
        }
        if (frac < 0.28 && !hurried) {
          hurried = true;
          ctx.sfx.play('grumble');
          speak(say(SAY.hurry), 1.2);
        }
      }
      if (info.phase === 'over') {
        const before = overT;
        overT += dt;
        if (before < 1.05 && overT >= 1.05) { ctx.sfx.play('stamp'); ctx.fx.shake(0.15); }
      }
      steerBoss(dt, info || {}, hand);
    },

    draw(g, info, hand) {
      layers();
      // back layer
      if (room) g.drawImage(room, 0, 0); else paintRoom(g, W, false);
      drawLight(g);
      drawClock(g, info);
      drawBoard(g, info);
      drawFuse(g, info);
      // the boss and his shadow on the wall
      g.fillStyle = 'rgba(0,0,0,0.16)';
      g.beginPath(); g.ellipse(BOSS.x + 26, 330, 150, 190, 0, 0, Math.PI * 2); g.fill();
      drawBoss(g, BOSS.x, BOSS.y, BOSS.s, pose);
      // front layer
      if (desk) g.drawImage(desk, 0, 0); else paintDesk(g, W, H, false);
      drawMug(g);
      drawSeen(g, info);
      if (info.phase === 'intro') {
        if (info.read && info.read.landmarks === false) kit.button(g, START_BTN.x, START_BTN.y, START_BTN.w, START_BTN.h, 'Começar', { hot: !!hand && kit.hit(hand, START_BTN.x, START_BTN.y, START_BTN.w, START_BTN.h) });
      } else {
        drawNote(g, info);
        drawStamp(g);
        drawTop(g, info);
        drawHint(g, info);
      }
      if (info.phase === 'intro') drawPad(g, info);
      drawBubble(g);
      if (info.phase === 'over') drawReport(g, info, hand);
    },
  };
}

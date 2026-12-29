// Office Quizz, the show: a TV stage put together in the office. A big screen with the question and four options,
// a host, and two contestants behind desks with a button, a score and a small monitor that shows each player's
// own hand live. No clock and no global randomness: motion comes from accumulated dt, cosmetic picks from a
// private generator (never ctx.rng, which deals the questions).
import { spring } from '../../fx/fx.js';
import { drawHost, drawContestant, LOOKS } from './people.js';
import { OUT, clamp01, lerp, hash, withAlpha, createCosmeticRng, easeOutCubic, easeOutBack } from '../spell/printer-util.js';

const UI = '"MS Sans Serif","Microsoft Sans Serif",Tahoma,Arial,sans-serif';
const MONO = '"Consolas","Courier New",monospace';
const SHOW = '"Arial Black","Segoe UI Black",Impact,Tahoma,sans-serif';

const SCR = { x: 250, y: 78, w: 780, h: 366 };
const BAR = { x: 262, y: 460, w: 756, h: 16 };
const OPT = { x: 268, y: 238, w: 364, h: 90, gapX: 16, gapY: 12 };
const DESK_X = [125, 1155];
const DESK_Y = 480;
const DESK_W = 226;
const MON = { y: 596, w: 170, h: 114 };       // each player's hand monitor, centred on the desk
const HOST = { x: 640, y: 728, s: 0.72 };
const TIP = { x: 396, y: 552, w: 268, h: 112 };  // what to do now (centre x, centre y)
const BUBBLE = { x: 876, y: 540 };

export const COLORS = [
  { main: '#2f8de8', hi: '#7cc0ff', lo: '#15467f' },
  { main: '#f08a24', hi: '#ffc27a', lo: '#8a4806' },
];
const NAMES = ['JOGADOR 1', 'JOGADOR 2'];
const GOLD = '#ffd34d';
const GREEN = '#25b562';
const RED = '#e23b34';

const SAY = {
  intro: ['Bem-vindos ao Office Quizz!'],
  test: ['Botão funcionando!', 'Que reflexo!'],
  ready: ['Mãos fechadas…', 'Dedo no botão!', 'Concentração…', 'Atenção…'],
  read: ['Preste atenção!', 'Ouça a pergunta…', 'Olha essa…', 'Lendo com calma…'],
  ask: ['Valendo!', 'Quem sabe, abre!', 'Valendo!'],
  burn: ['Queimou, jogador 1!', 'Queimou, jogador 2!'],
  leaving: ['Já vai embora?', 'Não desiste, não!'],
  buzz: ['Jogador 1, diga!', 'Jogador 2, diga!'],
  lock: ['Está certo disso?', 'Será?', 'Vamos ver…', 'E a resposta está…'],
  right: ['Certa resposta!', 'Na mosca!', 'Exato!', 'Que cabeça!'],
  steal: ['Roubou a pergunta!', 'Aproveitou a chance!'],
  wrong: ['Que pena…', 'Não foi dessa vez.', 'Errou!', 'Ai, ai, ai…'],
  timeout: ['Tempo esgotado!', 'Apertou e travou!'],
  pass: ['Repassa para o jogador 1!', 'Repassa para o jogador 2!'],
  nobody: ['Ninguém? Era essa!', 'Essa passou batida!', 'Hora de rever a matéria!'],
  hurry: ['Ninguém arrisca?', 'O tempo está acabando!'],
  round: ['Valendo! Ponto a ponto!', 'A coisa esquentou!', 'Quero ver agora!'],
  help: ['Cartas na mesa!', 'Duas erradas fora!'],
  point: ['Pode acabar agora!', 'Essa vale o jogo!'],
  over: ['Jogador 1 venceu!', 'Jogador 2 venceu!'],
};

function rr(g, x, y, w, h, r) {
  const q = Math.max(0, Math.min(r, w / 2, h / 2));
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

function label(g, str, x, y, size, color, { font = UI, align = 'center', bold = true } = {}) {
  g.font = `${bold ? 'bold ' : ''}${size}px ${font}`;
  g.textAlign = align;
  g.textBaseline = 'middle';
  g.fillStyle = color;
  g.fillText(str, x, y);
}

function outlined(g, str, x, y, size, color, { font = SHOW, stroke = OUT, lw = 0, align = 'center' } = {}) {
  g.font = `bold ${size}px ${font}`;
  g.textAlign = align;
  g.textBaseline = 'middle';
  g.lineJoin = 'round';
  g.strokeStyle = stroke;
  g.lineWidth = lw || Math.max(5, size * 0.2);
  g.strokeText(str, x, y + size * 0.05);
  g.fillStyle = color;
  g.fillText(str, x, y);
}

// Largest size (from `max` down) at which `str` wraps into at most `lines` lines of `w` px. -> { size, lines }
export function fitText(g, str, w, max, min, lines, font = UI) {
  const words = String(str).split(' ');
  for (let size = max; ; size -= 2) {
    g.font = `bold ${size}px ${font}`;
    const out = [];
    let line = '';
    let wide = false;
    for (const word of words) {
      const next = line ? `${line} ${word}` : word;
      if (line && g.measureText(next).width > w) { out.push(line); line = word; } else line = next;
      if (g.measureText(line).width > w) wide = true;
    }
    if (line) out.push(line);
    if ((out.length <= lines && !wide) || size <= min) return { size, lines: out };
  }
}

const optRect = (i) => ({ x: OPT.x + (i % 2) * (OPT.w + OPT.gapX), y: OPT.y + (i >> 1) * (OPT.h + OPT.gapY), w: OPT.w, h: OPT.h });
const buttonAt = (who) => ({ x: DESK_X[who] + LOOKS[who].side * 76, y: DESK_Y - 4 });

// A little hand holding up n fingers (1 to 4), centred on (x, y).
function fingerSign(g, x, y, k, n, color) {
  g.save();
  g.translate(x, y);
  g.scale(k, k);
  g.lineCap = 'round';
  const bars = [[-13.5, -20], [-4.5, -25], [4.5, -23], [13.5, -16]];
  for (let pass = 0; pass < 2; pass++) {
    g.strokeStyle = pass ? color : OUT;
    g.lineWidth = pass ? 5.5 : 10;
    for (let i = 0; i < 4; i++) {
      g.beginPath(); g.moveTo(bars[i][0], 2); g.lineTo(bars[i][0], i < n ? bars[i][1] : -3); g.stroke();
    }
    if (!pass) { rr(g, -19, -4, 38, 27, 8); g.fillStyle = OUT; g.fill(); }
    else { rr(g, -16.5, -1.5, 33, 22, 6); g.fillStyle = color; g.fill(); }
  }
  g.strokeStyle = OUT; g.lineWidth = 9; g.beginPath(); g.moveTo(-10, 12); g.lineTo(5, 8); g.stroke();
  g.strokeStyle = color; g.lineWidth = 5; g.stroke();
  g.restore();
}

// ------------------------------------------------------------------ static scenery (painted once)
function curtain(c, x0, x1, H, n) {
  const w = (x1 - x0) / n;
  for (let i = 0; i < n; i++) {
    const x = x0 + i * w;
    const f = c.createLinearGradient(x, 0, x + w, 0);
    f.addColorStop(0, '#4a0d2c'); f.addColorStop(0.45, '#a3245c'); f.addColorStop(1, '#3a0922');
    c.fillStyle = f;
    c.fillRect(x, 0, w + 1, H);
  }
}

function paintStage(c, W, H, rich) {
  const wall = c.createLinearGradient(0, 0, 0, 520);
  wall.addColorStop(0, '#1a1038'); wall.addColorStop(1, '#3a1f66');
  c.fillStyle = wall; c.fillRect(0, 0, W, H);
  if (rich) {
    // studio wall: a grid of square panels with office icons long faded into them
    for (let y = 0; y < 520; y += 52) {
      for (let x = 0; x < W; x += 52) {
        c.fillStyle = `rgba(255,255,255,${0.012 + hash(x * 0.31 + y) * 0.035})`;
        c.fillRect(x + 2, y + 2, 48, 48);
      }
    }
  }
  curtain(c, 0, 58, 540, 3);
  curtain(c, W - 58, W, 540, 3);
  // valance with scallops
  for (let x = -20; x < W; x += 80) {
    c.beginPath(); c.ellipse(x + 40, 4, 44, 26, 0, 0, Math.PI * 2);
    c.fillStyle = '#7a1844'; c.fill(); c.lineWidth = 3; c.strokeStyle = '#e8b820'; c.stroke();
  }
  // floor: glossy boards in perspective
  const floor = c.createLinearGradient(0, 505, 0, H);
  floor.addColorStop(0, '#24123f'); floor.addColorStop(1, '#6a3a9a');
  c.fillStyle = floor; c.fillRect(0, 505, W, H - 505);
  c.strokeStyle = 'rgba(255,255,255,0.07)'; c.lineWidth = 2;
  for (let i = -14; i <= 14; i++) { c.beginPath(); c.moveTo(W / 2 + i * 48, 505); c.lineTo(W / 2 + i * 130, H); c.stroke(); }
  for (let i = 0; i < 5; i++) { c.beginPath(); c.moveTo(0, 505 + i * i * 11 + i * 8); c.lineTo(W, 505 + i * i * 11 + i * 8); c.stroke(); }
  c.fillStyle = '#e8b820'; c.fillRect(0, 502, W, 4);
  c.fillStyle = OUT; c.fillRect(0, 506, W, 3);
  // the office behind the show: a potted plant and a water cooler that nobody removed
  const plant = (x) => {
    for (let i = 0; i < 7; i++) {
      const a = -Math.PI / 2 + (i - 3) * 0.33;
      c.beginPath(); c.ellipse(x + Math.cos(a) * 26, 446 + Math.sin(a) * 34, 30, 8, a, 0, Math.PI * 2);
      c.fillStyle = i % 2 ? '#2f8a4c' : '#246b3b'; c.fill(); c.lineWidth = 3; c.strokeStyle = OUT; c.stroke();
    }
    c.beginPath(); c.moveTo(x - 20, 462); c.lineTo(x + 20, 462); c.lineTo(x + 14, 502); c.lineTo(x - 14, 502); c.closePath();
    c.fillStyle = '#c2643a'; c.fill(); c.stroke();
  };
  plant(232);
  c.fillStyle = OUT; c.fillRect(1030, 418, 40, 86);
  c.fillStyle = '#e8ebf2'; c.fillRect(1033, 446, 34, 55);
  c.fillStyle = '#8fd8ff'; c.fillRect(1035, 402, 30, 40);
  c.fillStyle = 'rgba(255,255,255,0.6)'; c.fillRect(1039, 406, 5, 32);
  c.strokeStyle = OUT; c.lineWidth = 3; c.strokeRect(1035, 402, 30, 40);
  c.fillStyle = '#2f8de8'; c.fillRect(1042, 456, 6, 8); c.fillStyle = RED; c.fillRect(1052, 456, 6, 8);

  // screen housing
  const s = SCR;
  c.fillStyle = 'rgba(0,0,0,0.35)'; rr(c, s.x - 14, s.y - 8, s.w + 36, s.h + 34, 18); c.fill();
  c.fillStyle = OUT; rr(c, s.x - 20, s.y - 20, s.w + 40, s.h + 40, 20); c.fill();
  const frame = c.createLinearGradient(0, s.y - 20, 0, s.y + s.h + 20);
  frame.addColorStop(0, '#d63a7e'); frame.addColorStop(1, '#7a1844');
  c.fillStyle = frame; rr(c, s.x - 16, s.y - 16, s.w + 32, s.h + 32, 17); c.fill();
  c.fillStyle = OUT; rr(c, s.x - 3, s.y - 3, s.w + 6, s.h + 6, 10); c.fill();
  c.fillStyle = '#7a4a20';
  for (const [x, y] of BULBS) { c.beginPath(); c.arc(x, y, 4.5, 0, Math.PI * 2); c.fill(); }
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

// bulbs around the screen, clockwise. The unlit ones belong to the painted stage; only the lit ones are drawn live.
const BULBS = (() => {
  const out = [];
  const x0 = SCR.x - 10; const y0 = SCR.y - 10; const w = SCR.w + 20; const h = SCR.h + 20;
  for (let i = 0; i <= 26; i++) out.push([x0 + (w * i) / 26, y0]);
  for (let i = 1; i <= 12; i++) out.push([x0 + w, y0 + (h * i) / 12]);
  for (let i = 1; i <= 26; i++) out.push([x0 + w - (w * i) / 26, y0 + h]);
  for (let i = 1; i < 12; i++) out.push([x0, y0 + h - (h * i) / 12]);
  return out;
})();

// ------------------------------------------------------------------ the view
export function createView(ctx, { TUNING, START_BTN }) {
  const { W, H, kit } = ctx;
  const cos = createCosmeticRng(0x0ff1ce);
  const say = (list) => list[Math.floor(cos() * list.length) % list.length];
  let stage = null;
  let stageTried = false;

  const dials = (names) => Object.fromEntries(names.map((n) => [n, { x: 0, v: 0 }]));
  const host = dials(['brow', 'mouth', 'point', 'cheer', 'bob', 'squash', 'lean', 'lookX', 'lookY']);
  const men = [0, 1].map(() => dials(['brow', 'mouth', 'press', 'cheer', 'sad', 'squash', 'bob', 'lookX', 'lookY', 'sweat', 'tie']));
  const hostPose = {};
  const manPose = [{}, {}];
  const shown = [0, 0];               // scores counting up or down
  const scorePop = [{ x: 1, v: 0 }, { x: 1, v: 0 }];
  const light = { x: 640, dim: 0 };   // spotlight aim and how dark the rest of the stage is
  let t = 0;
  let bubble = null;
  let qT = 99;                        // seconds since the question went up
  let optT = 99;                      // ... and since its options did
  let tickT = 0;
  let tickFlip = false;
  let rollT = 0;
  let beatT = 0;
  let clapT = 0;                      // seconds of applause left
  let clapBeat = 0;
  let hurried = false;
  let cardStep = 0;
  let fit = null;                     // cached wrap of the current question
  let fitFor = '';
  let optFit = [];
  let handPts = [null, null];         // smoothed hand outline of each player, px
  let confettiT = 0;
  let stampT = 99;                    // "REPASSA" / result stamp clock

  // Music follows the show: a groove for the cards, a sneaky clock while the question is open, a heartbeat for
  // whoever has the turn.
  let musicOn = true;
  function playMusic(phase) {
    if (typeof ctx.sfx.music !== 'function') return;
    const show = phase === 'intro' || phase === 'round' || phase === 'over';
    ctx.sfx.music(!musicOn ? null : show ? 'show' : phase === 'answer' || phase === 'suspense' ? 'tense' : 'think');
  }

  function speak(text, life = 1.6) { bubble = { text, t: 0, life }; }
  function applause(seconds) { clapT = Math.max(clapT, seconds); }

  function confetti(x, y, count, colors, up = 1) {
    ctx.fx.burst(x, y, { count, colors, speed: [240 * up, 720 * up], angle: -Math.PI / 2, spread: 1.7, life: [0.9, 1.7], size: [6, 12], gravity: 820, shape: 'paper', spin: 9 });
  }

  // ---- everybody's mood: targets from the situation, then springs
  function steer(dt, info) {
    const ph = info.phase;
    const frac = info.timeLimit > 0 ? clamp01(info.timeLeft / info.timeLimit) : 1;
    const S = (d, target, k = 170, c = 18) => spring(d, target, dt, { stiffness: k, damping: c });
    const talking = !!bubble && bubble.t < Math.min(bubble.life - 0.25, 0.25 + bubble.text.length * 0.05);
    // host
    let point = 0; let cheer = 0; let brow = 0.3; let mouth = 0.6;
    if (info.turn >= 0 && ph !== 'right') point = info.turn ? 1 : -1;
    if (ph === 'suspense') { brow = -0.5; mouth = 0; }
    if (ph === 'wrong' || ph === 'nobody') { brow = -0.4; mouth = -0.7; point = 0; }
    if (ph === 'right' || ph === 'over') { cheer = 1; brow = 1; mouth = 1; }
    if (ph === 'over') { point = info.winner ? 1 : -1; cheer = 0.5 + 0.5 * Math.sin(t * 1.3) > 0.6 ? 1 : 0; }
    S(host.point, point, 140, 15); S(host.cheer, cheer, 150, 14); S(host.brow, brow); S(host.mouth, mouth);
    S(host.bob, 0, 240, 12); S(host.squash, 0, 300, 13); S(host.lean, point, 90, 14);
    S(host.lookX, info.turn >= 0 ? (info.turn ? 1 : -1) : Math.sin(t * 0.8) * 0.7); S(host.lookY, info.turn >= 0 ? -0.1 : 0.2);
    Object.assign(hostPose, {
      t, brow: host.brow.x, mouth: host.mouth.x, point: host.point.x, cheer: clamp01(host.cheer.x), bob: host.bob.x, squash: host.squash.x,
      lean: host.lean.x, lookX: host.lookX.x, lookY: host.lookY.x,
      open: talking ? 0.25 + 0.6 * Math.abs(Math.sin(t * 17)) : ph === 'right' ? 0.8 : 0,
      eye: (t % 4.1) < 0.11 ? 0.05 : 1,
    });
    // contestants
    for (let i = 0; i < 2; i++) {
      const m = men[i];
      const seat = info.seats[i];
      const mine = info.turn === i;
      let b = 0; let mo = 0.15; let pr = seat.open ? 1 : 0; let ch = 0; let sd = 0; let sw = 0;
      let lx = LOOKS[i].side * 0.7; let ly = -0.5; let open = 0;
      if (ph === 'ask') { b = -0.45; mo = -0.1; sw = clamp01((0.5 - frac) / 0.5) * 0.8; }
      if (ph === 'answer' || ph === 'suspense') {
        pr = mine && !info.stealing ? 1 : 0;
        if (mine) { b = ph === 'suspense' ? 0.8 : -0.3; mo = -0.3; sw = 1; } else { b = 0.4; mo = 0; lx = LOOKS[i].side; ly = 0; }
      }
      if (ph === 'right') { if (mine) { ch = 1; mo = 1; b = 0.8; open = 0.9; } else { sd = 0.7; mo = -0.8; b = -0.4; } pr = 0; }
      if (ph === 'wrong') { if (mine) { sd = 1; mo = -1; b = 0.5; } else { mo = 0.8; b = 0.4; } pr = 0; }
      if (ph === 'nobody') { sd = 0.6; mo = -0.6; pr = 0; }
      if (ph === 'over') { if (info.winner === i) { ch = 1; mo = 1; b = 0.9; open = 0.9; } else { sd = 0.9; mo = -0.5; } pr = 0; lx = 0; }
      S(m.press, pr, 900, 38); S(m.cheer, ch, 160, 14); S(m.sad, sd, 90, 14); S(m.brow, b); S(m.mouth, mo); S(m.sweat, sw, 60, 14);
      S(m.squash, 0, 320, 13); S(m.bob, 0, 260, 13); S(m.tie, 0, 120, 6); S(m.lookX, lx, 140, 20); S(m.lookY, ly, 140, 20);
      Object.assign(manPose[i], {
        t: t + i * 1.7, brow: m.brow.x, mouth: m.mouth.x, press: clamp01(m.press.x), cheer: clamp01(m.cheer.x), sad: clamp01(m.sad.x),
        squash: m.squash.x, bob: m.bob.x, tie: m.tie.x, lookX: m.lookX.x, lookY: m.lookY.x, sweat: clamp01(m.sweat.x), open,
        eye: ((t + i * 2.3) % 3.6) < 0.11 ? 0.05 : 1,
      });
      const gap = info.players[i].score - shown[i];     // one point at a time, so every point is seen
      shown[i] += Math.sign(gap) * Math.min(Math.abs(gap), dt * (Math.abs(gap) > 4 ? 40 : 5));
      spring(scorePop[i], 1, dt, { stiffness: 340, damping: 14 });
    }
    // light: follows whoever has the turn, sweeps otherwise
    const focus = ph === 'answer' || ph === 'suspense' || ph === 'steal';
    const aim = info.turn >= 0 ? DESK_X[info.turn] : ph === 'over' ? DESK_X[info.winner] : 640 + Math.sin(t * 0.7) * 260;
    light.x += (aim - light.x) * Math.min(1, dt * 7);
    light.dim += ((ph === 'suspense' ? 0.62 : focus ? 0.42 : ph === 'round' ? 0.3 : 0) - light.dim) * Math.min(1, dt * 6);
  }

  // Each hand monitor: the player's real outline, always the same size however far they stand.
  function placeHands(dt, info) {
    for (let i = 0; i < 2; i++) {
      const s = info.seats[i];
      if (!s.landmarks) { handPts[i] = null; continue; }
      const lm = s.landmarks;
      const asp = 4 / 3;
      const palm = Math.hypot((lm[0].x - lm[9].x) * asp, lm[0].y - lm[9].y) || 1;
      const k = 38 / palm;
      const fresh = !handPts[i];
      if (fresh) handPts[i] = lm.map(() => ({ x: 0, y: 0 }));
      const q = fresh ? 1 : 1 - Math.exp(-dt / 0.035);
      for (let j = 0; j < lm.length; j++) {
        const tx = DESK_X[i] + (lm[j].x - s.x) * asp * k;
        const ty = MON.y + MON.h / 2 - 2 + (lm[j].y - s.y) * k;
        handPts[i][j].x += (tx - handPts[i][j].x) * q;
        handPts[i][j].y += (ty - handPts[i][j].y) * q;
      }
    }
  }

  // An example hand (not a player's): the outline is costly to composite, so each pose and colour is drawn once.
  const signs = new Map();
  function drawSign(g, pose, x, y, size, color, flip = false) {
    const key = `${pose}|${size}|${color}`;
    const box = Math.ceil(size * 1.5);
    const paint = (c, cx, cy) => ctx.ghost.draw(c, ctx.ghost.placeHand(ctx.ghost.poseHand(pose, 0), cx, cy, size, {}), { color, glow: false });
    if (!signs.has(key)) signs.set(key, makeLayer(box, box, (c) => paint(c, box / 2, box / 2)));
    const im = signs.get(key);
    if (!im) { paint(g, x, y); return; }
    g.save();
    g.translate(x, y);
    if (flip) g.scale(1, -1);
    g.drawImage(im, -box / 2, -box / 2);
    g.restore();
  }

  // ---- pieces of the frame
  function drawBeams(g) {
    g.save();
    g.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 5; i++) {
      const sx = 180 + i * 230;
      const ex = sx + Math.sin(t * (0.35 + i * 0.07) + i * 2) * 240;
      const col = ['#ff5fa8', '#7cc0ff', '#ffd34d', '#ffb35f', '#b98aff'][i];
      const b = g.createLinearGradient(0, 0, 0, 620);
      b.addColorStop(0, withAlpha(col, 0.2)); b.addColorStop(1, withAlpha(col, 0));
      g.fillStyle = b;
      g.beginPath(); g.moveTo(sx - 8, 0); g.lineTo(sx + 8, 0); g.lineTo(ex + 90, 620); g.lineTo(ex - 90, 620); g.closePath(); g.fill();
    }
    g.restore();
  }

  function drawBulbs(g, info) {
    const fast = info.phase === 'right' || info.phase === 'over' || info.phase === 'intro';
    const step = Math.floor(t * (fast ? 14 : info.phase === 'suspense' ? 24 : 5));
    const hot = info.phase === 'right' ? '#b9ffcf' : info.phase === 'wrong' ? '#ff9a8f' : info.turn >= 0 ? COLORS[info.turn].hi : '#fff1b0';
    for (let i = 0; i < BULBS.length; i++) {
      const on = fast ? (i + step) % 3 === 0 : (i + step) % 2 === 0;
      if (!on) continue;
      const [x, y] = BULBS[i];
      g.beginPath(); g.arc(x, y, 9, 0, Math.PI * 2); g.fillStyle = withAlpha(hot, 0.3); g.fill();
      g.beginPath(); g.arc(x, y, 4.5, 0, Math.PI * 2); g.fillStyle = hot; g.fill();
    }
  }

  function screenBack(g, info) {
    const s = SCR;
    const b = g.createLinearGradient(0, s.y, 0, s.y + s.h);
    b.addColorStop(0, '#14265e'); b.addColorStop(1, '#0a1238');
    g.fillStyle = b; g.fillRect(s.x, s.y, s.w, s.h);
    // slow rays behind everything
    g.save();
    g.beginPath(); g.rect(s.x, s.y, s.w, s.h); g.clip();
    g.translate(s.x + s.w / 2, s.y + s.h / 2);
    g.rotate(t * 0.06);
    const strong = info.phase === 'intro' || info.phase === 'round' || info.phase === 'over';
    g.fillStyle = `rgba(120,160,255,${strong ? 0.1 : 0.045})`;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.cos(a) * 520, Math.sin(a) * 520); g.lineTo(Math.cos(a + 0.26) * 520, Math.sin(a + 0.26) * 520); g.closePath(); g.fill();
    }
    g.restore();
  }

  function drawTop(g, info) {
    if (info.phase === 'intro' || info.phase === 'over') return;
    const r = info.round;
    // left: the race to the goal, one lane per player
    rr(g, 250, 8, 560, 44, 12); g.fillStyle = OUT; g.fill();
    rr(g, 253, 11, 554, 38, 10); g.fillStyle = '#2a1650'; g.fill();
    label(g, r.name.toUpperCase(), 268, 31, fitText(g, r.name.toUpperCase(), 164, 19, 12, 1).size, GOLD, { align: 'left' });
    // past the goal (nobody two points clear yet) the lanes slide along, so the leader's last cells stay in view
    const top = Math.max(info.goal, Math.round(Math.max(shown[0], shown[1])));
    for (let i = 0; i < 2; i++) {
      const got = Math.round(shown[i]) - (top - info.goal);
      for (let k = 0; k < info.goal; k++) {
        const x = 446 + k * 32;
        const y = 15 + i * 16;
        rr(g, x, y, 28, 13, 4);
        g.fillStyle = k < got ? COLORS[i].main : info.canWin[i] && k === got ? `rgba(255,211,77,${0.45 + 0.35 * Math.sin(t * 7)})` : '#4a3578';
        g.fill();
        if (k < got) { g.fillStyle = 'rgba(255,255,255,0.35)'; g.fillRect(x + 4, y + 2, 20, 3); }
      }
    }
    g.save(); g.translate(787, 30); g.rotate(Math.sin(t * 2) * 0.08);
    outlined(g, String(top), 0, 0, 21, GOLD, { stroke: '#7a1844', lw: 6 });
    g.restore();
    // right: which question this is, and the price of a mistake
    rr(g, 822, 8, 208, 44, 12); g.fillStyle = OUT; g.fill();
    rr(g, 825, 11, 202, 38, 10); g.fillStyle = '#7a1844'; g.fill();
    label(g, info.phase === 'round' ? `BLOCO ${info.roundIndex + 1}` : `Nº ${info.asked + (info.phase === 'ready' ? 1 : 0)}`, 838, 31, 21, '#ffffff', { align: 'left', font: SHOW });
    label(g, info.stealing ? 'REPASSE' : `ERROU −${TUNING.penalty}`, 1016, 31, 14, '#ffb3a8', { align: 'right' });
  }

  function drawIntro(g, info, hand) {
    const cx = SCR.x + SCR.w / 2;
    const pop = easeOutBack(clamp01(t / 0.5));
    g.save();
    g.translate(cx, SCR.y + 66);
    g.scale(pop, pop * (1 + 0.015 * Math.sin(t * 3)));
    outlined(g, 'OFFICE QUIZZ', 0, 0, 70, GOLD, { stroke: '#7a1844', lw: 16 });
    g.restore();
    label(g, `Cada acerto vale 1 ponto. Vence quem chegar a ${info.goal} com ${info.lead} de vantagem`, cx, SCR.y + 126, 21, '#cfe0ff');
    const steps = [['fist', 'Mão fechada', 'para esperar'], ['palm', 'Abriu a mão?', 'Apertou o botão!'], ['victory', 'Responda', 'com 1 a 4 dedos']];
    steps.forEach((st, i) => {
      const x = SCR.x + 144 + i * 246;
      const k = easeOutBack(clamp01((t - 0.3 - i * 0.12) / 0.3));
      const on = Math.floor(t / 1.1) % 3 === i;
      g.save(); g.translate(x, SCR.y + 214); g.scale(Math.max(0.01, k), Math.max(0.01, k));
      rr(g, -112, -62, 224, 128, 14); g.fillStyle = on ? 'rgba(255,211,77,0.22)' : 'rgba(255,255,255,0.07)'; g.fill();
      g.lineWidth = 3; g.strokeStyle = on ? GOLD : 'rgba(255,255,255,0.18)'; g.stroke();
      label(g, st[1], 0, 30, 19, '#ffffff');
      label(g, st[2], 0, 51, 17, '#cfe0ff', { bold: false });
      g.restore();
      if (k > 0.9) drawSign(g, st[0], x, SCR.y + 190, 74, on ? GOLD : '#ffffff');
    });
    if (!info.landmarks && hand && hand.present) {       // a pointer without a hand: mouse mode
      kit.button(g, START_BTN.x, START_BTN.y, START_BTN.w, START_BTN.h, 'Jogar no teclado', { hot: kit.hit(hand, START_BTN.x, START_BTN.y, START_BTN.w, START_BTN.h) });
      label(g, 'Botões: A e L. Respostas: 1 a 4', cx, SCR.y + 337 + 12, 17, '#cfe0ff', { bold: false });
    } else if (!info.landmarks) {
      label(g, 'Mostrem as mãos para a câmera, lado a lado', cx, SCR.y + 316, 25, GOLD);
    } else {
      const tested = info.players.filter((p) => p.tested).length;
      label(g, tested < 2 ? 'Abram a mão para testar o botão' : 'Agora fechem as mãos para começar', cx, SCR.y + 316, 25, GOLD);
    }
    if (info.gateFrac > 0.01) {
      rr(g, cx - 160, SCR.y + 336, 320 * info.gateFrac, 12, 6); g.fillStyle = GREEN; g.fill();
    }
  }

  function drawRoundCard(g, info) {
    const cx = SCR.x + SCR.w / 2;
    const r = info.round;
    const at = (d, dur = 0.28) => easeOutBack(clamp01((info.phaseT - d) / dur));
    const line = (d, fn) => { const k = at(d); if (k > 0.01) { g.save(); fn(k); g.restore(); } };
    line(0.05, (k) => { g.translate(cx, SCR.y + 58); g.scale(k, k); label(g, `BLOCO ${info.roundIndex + 1}`, 0, 0, 30, '#cfe0ff'); });
    line(0.25, (k) => { g.translate(cx, SCR.y + 128); g.scale(k, k); outlined(g, r.name.toUpperCase(), 0, 0, fitText(g, r.name.toUpperCase(), 660, 78, 40, 1, SHOW).size, GOLD, { stroke: '#7a1844', lw: 16 }); });
    line(0.8, (k) => { g.translate(cx, SCR.y + 214); g.scale(k, k); label(g, r.hint, 0, 0, 30, '#ffffff'); });
    line(1.2, (k) => { g.translate(cx, SCR.y + 264); g.scale(k, k); label(g, `Acertou, ganha ${TUNING.value}. Errou, perde ${TUNING.penalty} e o rival pode roubar`, 0, 0, 25, '#ffb3a8'); });
    line(1.6, (k) => { g.translate(cx, SCR.y + 312); g.scale(k, k); label(g, 'Na dúvida, faça um joinha: as cartas tiram duas erradas', 0, 0, 22, '#cfe0ff'); });
  }

  function drawReady(g, info) {
    const cx = SCR.x + SCR.w / 2;
    const beat = 1 + 0.03 * Math.sin(t * 6);
    const [a, b] = info.canWin;
    const [pa, pb] = info.players.map((p) => p.score);
    const tight = Math.min(pa, pb) >= info.goal - 1;       // both at the door: only a two-point lead ends it
    const top = info.last ? 'Última pergunta: quem estiver na frente vence!' : a || b ? `${NAMES[a ? 0 : 1]} pode fechar o jogo!`
      : tight ? `Vence quem abrir ${info.lead} de vantagem` : `Pergunta ${info.asked + 1}`;
    label(g, top, cx, SCR.y + 64, 27, a || b || info.last || tight ? GOLD : '#cfe0ff');
    // the score, face to face
    g.save(); g.translate(cx, SCR.y + 160); g.scale(beat, beat);
    outlined(g, String(pa), -112, 0, 116, COLORS[0].hi, { stroke: COLORS[0].lo, lw: 18 });
    label(g, '×', 0, 4, 60, '#ffffff', { font: SHOW });
    outlined(g, String(pb), 112, 0, 116, COLORS[1].hi, { stroke: COLORS[1].lo, lw: 18 });
    g.restore();
    const word = pa === pb ? (pa ? 'Tudo igual!' : 'Começa o jogo!') : `${NAMES[pa > pb ? 0 : 1]} na frente`;
    label(g, word, cx, SCR.y + 246, 24, '#ffffff');
    const need = info.manual ? '' : info.seats[0].closed && info.seats[1].closed ? 'Lá vem…' : 'Fechem as mãos para ver a pergunta';
    label(g, need, cx, SCR.y + 312, 27, GOLD);
  }

  function drawQuestion(g, info) {
    const q = info.question;
    if (!q) return;
    const cx = SCR.x + SCR.w / 2;
    if (fitFor !== q.text) {
      fitFor = q.text;
      fit = fitText(g, q.text, SCR.w - 70, 40, 24, 3);
      optFit = q.options.map((o) => fitText(g, o, OPT.w - 112, 29, 17, 2));
    }
    const inK = easeOutCubic(clamp01(qT / 0.16));
    label(g, q.category.toUpperCase(), cx, SCR.y + 24, 15, '#8fb0ff');
    g.save();
    g.globalAlpha = inK;
    const lh = fit.size * 1.18;
    fit.lines.forEach((l, i) => label(g, l, cx, SCR.y + 96 + (i - (fit.lines.length - 1) / 2) * lh + (1 - inK) * 14, fit.size, '#ffffff'));
    g.restore();

    const over = info.phase === 'right' || info.phase === 'nobody';
    const who = info.turn;
    for (let i = 0; i < 4; i++) {
      const r = optRect(i);
      const k = easeOutBack(clamp01((optT - i * 0.07) / 0.2));
      if (k <= 0.01) {                                   // still loading: an empty place with three dots
        rr(g, r.x + 4, r.y + 4, r.w - 8, r.h - 8, 13); g.fillStyle = 'rgba(255,255,255,0.06)'; g.fill();
        for (let q = 0; q < 3; q++) {
          g.beginPath(); g.arc(r.x + r.w / 2 + (q - 1) * 22, r.y + r.h / 2, 5, 0, Math.PI * 2);
          g.fillStyle = `rgba(143,176,255,${0.25 + 0.5 * Math.max(0, Math.sin(t * 7 - q * 0.9 - i * 0.4))})`; g.fill();
        }
        continue;
      }
      const struck = info.struck.includes(i);
      if (info.removed.includes(i) && !over) {           // taken by the cards: only the empty place is left
        rr(g, r.x + 4, r.y + 4, r.w - 8, r.h - 8, 13); g.fillStyle = 'rgba(255,255,255,0.05)'; g.fill();
        continue;
      }
      const isRight = over && i === q.answer;
      const locked = info.phase === 'suspense' && info.locked === i;
      const wrongNow = info.phase === 'wrong' && info.locked === i;
      const held = info.hold && info.hold.option === i ? info.hold.frac : 0;
      const blink = locked && Math.sin(t * 22) > 0;
      const shake = wrongNow && info.phaseT < 0.4 ? Math.sin(t * 80) * 7 * (1 - info.phaseT / 0.4) : 0;
      const pulse = isRight ? 1 + 0.03 * Math.sin(t * 12) : held > 0 ? 1.02 : 1;
      g.save();
      g.translate(r.x + r.w / 2 + shake, r.y + r.h / 2);
      g.scale(k * pulse, k * pulse);
      if ((over && !isRight) || (struck && !wrongNow)) g.globalAlpha = 0.35;
      rr(g, -r.w / 2, -r.h / 2, r.w, r.h, 16); g.fillStyle = OUT; g.fill();
      const face = g.createLinearGradient(0, -r.h / 2, 0, r.h / 2);
      const [a, b] = isRight ? ['#3fe08a', '#178a49'] : struck ? ['#c03a34', '#6e1a1a'] : locked ? (blink ? ['#fff1b0', '#ffc81f'] : ['#ffd34d', '#c98a10']) : ['#3b5fc8', '#23398a'];
      face.addColorStop(0, a); face.addColorStop(1, b);
      rr(g, -r.w / 2 + 4, -r.h / 2 + 4, r.w - 8, r.h - 8, 13); g.fillStyle = face; g.fill();
      if (held > 0 && who >= 0) {
        g.save(); rr(g, -r.w / 2 + 4, -r.h / 2 + 4, r.w - 8, r.h - 8, 13); g.clip();
        g.fillStyle = COLORS[who].main; g.fillRect(-r.w / 2 + 4, -r.h / 2 + 4, (r.w - 8) * held, r.h - 8);
        g.restore();
        g.lineWidth = 4; g.strokeStyle = COLORS[who].hi; rr(g, -r.w / 2 + 2, -r.h / 2 + 2, r.w - 4, r.h - 4, 14); g.stroke();
      }
      g.fillStyle = 'rgba(255,255,255,0.18)'; rr(g, -r.w / 2 + 10, -r.h / 2 + 8, r.w - 20, 9, 5); g.fill();
      // number + the hand that says it
      const ink = locked ? '#3a2a06' : '#ffffff';
      label(g, String(i + 1), -r.w / 2 + 26, 2, 34, locked ? '#3a2a06' : GOLD, { font: SHOW });
      fingerSign(g, -r.w / 2 + 64, 2, 1.05, i + 1, '#ffd9b0');
      const f = optFit[i];
      f.lines.forEach((l, j) => label(g, l, -r.w / 2 + 98, 2 + (j - (f.lines.length - 1) / 2) * f.size * 1.12, f.size, ink, { align: 'left' }));
      if (struck) {
        g.globalAlpha = 1; g.strokeStyle = '#ff7a70'; g.lineWidth = 7; g.lineCap = 'round';
        g.beginPath(); g.moveTo(-r.w / 2 + 18, 0); g.lineTo(r.w / 2 - 18, 0); g.stroke();
      }
      g.restore();
    }
  }

  function drawBar(g, info) {
    if (info.phase === 'read') {                         // loading: fills up, and the buttons go live when it is full
      rr(g, BAR.x - 4, BAR.y - 4, BAR.w + 8, BAR.h + 8, 10); g.fillStyle = OUT; g.fill();
      rr(g, BAR.x, BAR.y, BAR.w * info.readFrac, BAR.h, 7); g.fillStyle = GOLD; g.fill();
      return;
    }
    const live = info.phase === 'ask' || info.phase === 'answer';
    if (!live && info.phase !== 'suspense') return;
    const frac = info.timeLimit > 0 ? clamp01(info.timeLeft / info.timeLimit) : 0;
    const hot = live && frac < 0.35;
    const jx = hot ? Math.sin(t * 70) * 2 : 0;
    rr(g, BAR.x - 4 + jx, BAR.y - 4, BAR.w + 8, BAR.h + 8, 10); g.fillStyle = OUT; g.fill();
    const col = info.phase === 'ask' ? (frac > 0.5 ? '#37c871' : frac > 0.25 ? '#ffb020' : '#f0452f') : COLORS[Math.max(0, info.turn)].main;
    // shrinks to the middle: both players see the same thing
    const w = BAR.w * frac;
    rr(g, BAR.x + (BAR.w - w) / 2 + jx, BAR.y, w, BAR.h, 7); g.fillStyle = col; g.fill();
    g.fillStyle = 'rgba(255,255,255,0.35)'; g.fillRect(BAR.x + (BAR.w - w) / 2 + 4 + jx, BAR.y + 2, Math.max(0, w - 8), 4);
  }

  function drawDesk(g, info, i) {
    const cx = DESK_X[i];
    const c = COLORS[i];
    const p = info.players[i];
    const seat = info.seats[i];
    const mine = info.turn === i;
    const L = LOOKS[i];
    drawContestant(g, cx - L.side * 6, DESK_Y + 6, 0.94, L, manPose[i]);
    // desk
    const x0 = cx - DESK_W / 2;
    g.fillStyle = 'rgba(0,0,0,0.35)'; g.beginPath(); g.ellipse(cx, 716, DESK_W * 0.6, 14, 0, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.moveTo(x0 + 6, DESK_Y + 14); g.lineTo(x0 + DESK_W - 6, DESK_Y + 14); g.lineTo(x0 + DESK_W - 16, 722); g.lineTo(x0 + 16, 722); g.closePath();
    const f = g.createLinearGradient(x0, 0, x0 + DESK_W, 0);
    f.addColorStop(0, c.lo); f.addColorStop(0.5, c.main); f.addColorStop(1, c.lo);
    g.fillStyle = f; g.fill(); g.lineWidth = 4; g.strokeStyle = OUT; g.stroke();
    rr(g, x0 - 2, DESK_Y, DESK_W + 4, 20, 8); g.fillStyle = OUT; g.fill();
    rr(g, x0 + 2, DESK_Y + 3, DESK_W - 4, 13, 6); g.fillStyle = c.hi; g.fill();
    // the button: goes down with the open hand, burns while it is this player's turn
    const b = buttonAt(i);
    const down = manPose[i].press || 0;
    const dead = info.phase === 'read' || (info.phase === 'ask' && p.blockT > 0);
    const lit = mine && !['wrong', 'nobody'].includes(info.phase);
    if (lit) {
      g.save(); g.globalCompositeOperation = 'lighter';
      g.beginPath(); g.arc(b.x, b.y, 44 + Math.sin(t * 16) * 6, 0, Math.PI * 2); g.fillStyle = withAlpha(c.hi, 0.35); g.fill(); g.restore();
    }
    rr(g, b.x - 27, b.y - 2, 54, 10, 4); g.fillStyle = OUT; g.fill();
    g.beginPath(); g.ellipse(b.x, b.y, 21, 15 - down * 8, 0, Math.PI, 0); g.closePath();
    g.fillStyle = lit ? '#ffffff' : dead ? '#6b6b78' : RED; g.fill(); g.lineWidth = 4; g.strokeStyle = OUT; g.stroke();
    // name and score
    label(g, NAMES[i], cx, DESK_Y + 36, 18, '#ffffff');
    rr(g, cx - 78 + L.side * 14, DESK_Y + 50, 156, 54, 8); g.fillStyle = OUT; g.fill();
    rr(g, cx - 74 + L.side * 14, DESK_Y + 54, 148, 46, 6); g.fillStyle = '#1b0f14'; g.fill();
    g.save(); g.translate(cx + L.side * 14, DESK_Y + 78); g.scale(scorePop[i].x, scorePop[i].x);
    label(g, String(Math.round(shown[i])), 0, 1, 42, c.hi, { font: MONO });
    g.restore();
    // the cards: this player's one help
    const kx = cx - L.side * 96;
    for (let q = 0; q < 2; q++) {
      g.save();
      g.translate(kx, DESK_Y + 78);
      g.rotate((q ? 0.2 : -0.2) + (lit && p.help && info.phase === 'answer' ? Math.sin(t * 9) * 0.06 : 0));
      g.globalAlpha = p.help ? 1 : 0.25;
      rr(g, -9 + (q ? 3 : -3), -14, 18, 28, 4); g.fillStyle = OUT; g.fill();
      rr(g, -7 + (q ? 3 : -3), -12, 14, 24, 3); g.fillStyle = q ? '#ffffff' : GOLD; g.fill();
      if (q) label(g, '?', 3, 1, 16, '#7a1844');
      g.restore();
    }
    // hand monitor
    const mx = cx - MON.w / 2;
    rr(g, mx - 4, MON.y - 4, MON.w + 8, MON.h + 8, 12); g.fillStyle = OUT; g.fill();
    rr(g, mx, MON.y, MON.w, MON.h, 9); g.fillStyle = '#101c2c'; g.fill();
    let word = '';
    let col = '#7fb3bd';
    if (info.manual && !seat.present) {
      const s = 1 - 0.12 * down;
      g.save(); g.translate(cx, MON.y + 50); g.scale(s, s);
      rr(g, -30, -30, 60, 60, 10); g.fillStyle = OUT; g.fill(); rr(g, -26, -27, 52, 50, 8); g.fillStyle = '#e8ebf2'; g.fill();
      label(g, i ? 'L' : 'A', 0, -2, 34, OUT); g.restore();
      word = mine && info.phase === 'answer' ? '1 a 4 (J: cartas)' : 'seu botão';
    } else if (!seat.present) {
      const a = 0.35 + 0.3 * Math.sin(t * 5);
      ctx.ghost.draw(g, ctx.ghost.placeHand(ctx.ghost.poseHand('fist', t), cx, MON.y + 48, 82, {}), { color: '#ff8a7a', alpha: a, glow: false });
      word = 'MOSTRE A MÃO'; col = '#ff8a7a';
    } else {
      g.save(); rr(g, mx, MON.y, MON.w, MON.h, 9); g.clip();
      if (handPts[i]) ctx.ghost.draw(g, handPts[i], { color: c.hi, glow: false, alpha: seat.held ? 0.5 : 1, lineWidth: 4 });
      g.restore();
      if (info.phase === 'intro') { word = !p.tested ? 'ABRA A MÃO' : seat.closed ? 'PRONTO' : 'FECHE A MÃO'; col = p.tested && seat.closed ? '#6ee39a' : GOLD; }
      else if (info.phase === 'ready') { word = seat.closed ? 'PRONTO' : 'FECHE A MÃO'; col = seat.closed ? '#6ee39a' : '#ff8a7a'; }
      else if (info.phase === 'read') { word = p.burned ? 'QUEIMOU!' : 'AGUARDE'; col = p.burned ? '#ff8a7a' : GOLD; }
      else if (info.phase === 'ask' && p.blockT > 0) { word = 'TRAVADO'; col = '#ff8a7a'; }
      else if (info.phase === 'ask') { word = p.armed ? 'VALENDO' : 'FECHE A MÃO'; col = p.armed ? '#6ee39a' : '#ff8a7a'; }
      else if (info.phase === 'answer' && mine && seat.joinha && p.help) { word = 'CARTAS?'; col = GOLD; }
      else if (info.phase === 'answer' && mine) { word = seat.value ? `${seat.value} ${seat.value > 1 ? 'DEDOS' : 'DEDO'}` : '1 A 4 DEDOS'; col = GOLD; }
    }
    if (word) {
      g.fillStyle = 'rgba(8,14,24,0.78)'; g.fillRect(mx + 2, MON.y + MON.h - 26, MON.w - 4, 24);
      label(g, word, cx, MON.y + MON.h - 13, 15, col);
    }
  }

  // Leaving: a reminder under the close button, and a big warning while the thumbs-down is being held.
  function drawExit(g, info) {
    rr(g, 1209, 76, 70, 74, 10); g.fillStyle = 'rgba(16,8,34,0.72)'; g.fill();
    drawSign(g, 'thumb_up', 1244, 104, 44, '#ffffff', true);
    label(g, 'SAIR', 1244, 138, 13, '#ffffff');
    if (info.exitFrac <= 0) return;
    g.fillStyle = 'rgba(10,4,26,0.88)'; g.fillRect(0, 0, W, H);
    const cx = 640; const cy = 330;
    g.lineCap = 'round';
    g.beginPath(); g.arc(cx, cy, 104, 0, Math.PI * 2); g.strokeStyle = 'rgba(255,255,255,0.18)'; g.lineWidth = 16; g.stroke();
    g.beginPath(); g.arc(cx, cy, 104, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * info.exitFrac); g.strokeStyle = RED; g.stroke();
    drawSign(g, 'thumb_up', cx, cy + Math.sin(t * 9) * 4, 130, '#ffffff', true);
    outlined(g, 'SAINDO DO JOGO…', cx, 160, 46, '#ffffff', { stroke: '#7a1844', lw: 12 });
    label(g, `${NAMES[Math.max(0, info.exitWho)]}: solte o sinal para continuar jogando`, cx, 490, 24, '#ffd9d4');
  }

  // Left of the host: the one thing to do now.
  function drawTip(g, info) {
    let title = ''; let sub = ''; let col = GOLD; let pose = null; let help = false;
    const name = info.turn >= 0 ? NAMES[info.turn] : '';
    if (info.phase === 'read') { title = 'AGUARDE'; sub = 'abriu antes, queimou'; pose = 'fist'; }
    else if (info.phase === 'ask') { title = 'ABRA A MÃO!'; sub = info.manual ? 'ou teclas A e L' : 'quem abrir antes responde'; pose = Math.sin(t * 7) > -0.2 ? 'palm' : 'fist'; }
    else if (info.phase === 'answer') { title = name; sub = info.stealing ? `acertou, rouba ${info.prize}` : info.risk ? `se errar, perde ${info.risk}` : 'responda com os dedos'; help = info.players[info.turn].help; col = COLORS[info.turn].hi; pose = Math.sin(t * 4) > 0 ? 'victory' : 'point'; }
    else if (info.phase === 'steal') { title = 'REPASSA!'; sub = `${name}: vale ${TUNING.stealValue} ponto`; col = COLORS[info.turn].hi; }
    else if (info.phase === 'right') { title = `+${info.gain}`; sub = info.stealing ? 'roubou a pergunta' : name; col = '#6ee39a'; }
    else if (info.phase === 'wrong') { title = info.gain < 0 ? `−${-info.gain}` : info.locked === null ? 'TEMPO!' : 'ERROU'; sub = name; col = '#ff8a7a'; }
    if (!title) return;
    const k = easeOutBack(clamp01(stampT / 0.2));
    const beat = info.phase === 'ask' ? 1 + 0.03 * Math.sin(t * 9) : 1;
    g.save();
    g.translate(TIP.x, TIP.y);
    g.scale(Math.max(0.01, k * beat), Math.max(0.01, k * beat));
    rr(g, -TIP.w / 2 - 4, -TIP.h / 2 - 4, TIP.w + 8, TIP.h + 8, 18); g.fillStyle = OUT; g.fill();
    rr(g, -TIP.w / 2, -TIP.h / 2, TIP.w, TIP.h, 15); g.fillStyle = '#2a1650'; g.fill();
    g.lineWidth = 3; g.strokeStyle = col; g.stroke();
    const ox = pose ? 38 : 0;
    const f = fitText(g, title, TIP.w - (pose ? 104 : 30), pose ? 27 : 46, 16, 1, SHOW);
    label(g, title, ox, help ? -28 : -14, f.size, col, { font: SHOW });
    label(g, sub, ox, help ? 2 : 26, 15, '#ffffff', { bold: false });
    if (help) {
      rr(g, -46, 18, 170, 26, 8); g.fillStyle = '#4a3578'; g.fill();
      if (info.helpFrac > 0) { rr(g, -46, 18, 170 * info.helpFrac, 26, 8); g.fillStyle = GREEN; g.fill(); }
      label(g, info.manual ? 'J: usar as cartas' : 'joinha: usar as cartas', 39, 32, 14, GOLD);
    }
    g.restore();
    if (pose && k > 0.9) drawSign(g, pose, TIP.x - 92, TIP.y + Math.sin(t * 5) * 2, 84, col);
  }

  function drawBubble(g) {
    if (!bubble) return;
    const k = bubble.t < 0.14 ? easeOutBack(bubble.t / 0.14) : clamp01((bubble.life - bubble.t) / 0.15);
    const f = fitText(g, bubble.text, 230, 23, 16, 2);
    const w = Math.max(...f.lines.map((l) => g.measureText(l).width || 100)) + 40;
    const h = f.lines.length * f.size * 1.2 + 26;
    g.save();
    g.translate(BUBBLE.x, BUBBLE.y);
    g.scale(Math.max(0.01, k), Math.max(0.01, k));
    g.beginPath(); g.moveTo(-w / 2 + 6, -4); g.lineTo(-w / 2 - 30, 26); g.lineTo(-w / 2 + 6, 18); g.closePath(); g.fillStyle = OUT; g.lineWidth = 8; g.strokeStyle = OUT; g.stroke(); g.fill();
    rr(g, -w / 2 - 4, -h / 2 - 4, w + 8, h + 8, 20); g.fill();
    rr(g, -w / 2, -h / 2, w, h, 16); g.fillStyle = '#ffffff'; g.fill();
    g.beginPath(); g.moveTo(-w / 2 + 6, -2); g.lineTo(-w / 2 - 24, 22); g.lineTo(-w / 2 + 6, 14); g.closePath(); g.fill();
    f.lines.forEach((l, i) => label(g, l, 0, 1 + (i - (f.lines.length - 1) / 2) * f.size * 1.2, f.size, '#1c1c24'));
    g.restore();
  }

  // The audience: colleagues seen from behind, jumping when there is something to clap for.
  function drawAudience(g) {
    const joy = clamp01(clapT * 2);
    for (let i = 0; i < 13; i++) {
      const x = 268 + i * 62 + hash(i) * 14;
      const y = 716 + hash(i + 4) * 10 - joy * Math.abs(Math.sin(t * (7 + hash(i + 8) * 4) + i)) * 20 - Math.sin(t * 1.4 + i) * 1.5;
      g.fillStyle = '#0d0820';
      if (joy > 0.1 && i % 2 === 0) {
        g.strokeStyle = '#0d0820'; g.lineWidth = 11; g.lineCap = 'round';
        const a = Math.sin(t * 15 + i) * 6;
        g.beginPath(); g.moveTo(x - 24, y + 14); g.lineTo(x - 26 + a, y - 40 * joy); g.moveTo(x + 24, y + 14); g.lineTo(x + 26 + a, y - 40 * joy); g.stroke();
      }
      g.beginPath(); g.arc(x, y, 19 + hash(i + 2) * 4, 0, Math.PI * 2); g.fill();
      g.beginPath(); g.ellipse(x, y + 34, 38, 24, 0, 0, Math.PI * 2); g.fill();
    }
  }

  // ---- the end: the winner's portrait and both players' numbers
  function drawAward(g, info, hand) {
    const a = clamp01(info.phaseT / 0.3);
    g.fillStyle = `rgba(10,4,26,${0.5 * a})`; g.fillRect(SCR.x - 20, 0, SCR.w + 40, H);
    const w = info.winner;
    const c = COLORS[w];
    const cw = 660; const ch = 384; const top = 22;
    const drop = (1 - easeOutBack(clamp01(info.phaseT / 0.45))) * -440;
    g.save();
    g.translate(640, top + drop);
    g.rotate(Math.sin(t * 0.9) * 0.004);
    g.fillStyle = 'rgba(0,0,0,0.4)'; g.fillRect(-cw / 2 + 10, 12, cw, ch);
    // gilded frame
    g.fillStyle = OUT; g.fillRect(-cw / 2 - 4, -4, cw + 8, ch + 8);
    const gold = g.createLinearGradient(-cw / 2, 0, cw / 2, ch);
    gold.addColorStop(0, '#ffe9a0'); gold.addColorStop(0.5, '#c9942a'); gold.addColorStop(1, '#ffe08a');
    g.fillStyle = gold; g.fillRect(-cw / 2, 0, cw, ch);
    g.fillStyle = OUT; g.fillRect(-cw / 2 + 16, 16, cw - 32, ch - 32);
    g.fillStyle = '#fffaf0'; g.fillRect(-cw / 2 + 19, 19, cw - 38, ch - 38);
    label(g, 'VENCEU O OFFICE QUIZZ!', 0, 48, 32, '#7a1844', { font: SHOW });
    // portrait
    const px = -196; const py = 82; const pw = 196; const ph = 216;
    g.fillStyle = OUT; g.fillRect(px - pw / 2 - 4, py - 4, pw + 8, ph + 8);
    const bg = g.createLinearGradient(0, py, 0, py + ph);
    bg.addColorStop(0, c.hi); bg.addColorStop(1, c.lo);
    g.fillStyle = bg; g.fillRect(px - pw / 2, py, pw, ph);
    g.save(); g.beginPath(); g.rect(px - pw / 2, py, pw, ph); g.clip();
    drawContestant(g, px, py + ph + 10, 0.86, LOOKS[w], { t, brow: 0.6, mouth: 1, open: 0.7, press: 1, eye: (t % 3.6) < 0.1 ? 0.05 : 1 });
    g.restore();
    label(g, NAMES[w], px, py + ph + 26, 25, c.lo, { font: SHOW });
    // both players side by side
    const x1 = 100; const x2 = 232;
    [0, 1].forEach((i) => { label(g, NAMES[i], i ? x2 : x1, 98, 14, COLORS[i].lo); });
    const row = (n, name, val, big) => {
      const k = easeOutCubic(clamp01((info.phaseT - 0.5 - n * 0.16) / 0.25));
      if (k <= 0) return;
      g.globalAlpha = k;
      const y = big ? 130 : 138 + n * 36;
      label(g, name, -76, y, 14, '#6b5a4a', { align: 'left' });
      [0, 1].forEach((i) => label(g, val(info.players[i]), i ? x2 : x1, y, big ? 34 : 21, big ? COLORS[i].lo : '#1c1c24', { font: MONO }));
      g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(-76, y + (big ? 22 : 17), 372, 1);
      g.globalAlpha = 1;
    };
    row(0, 'PONTOS', (p) => String(p.score), true);
    row(1, 'ACERTOS', (p) => String(p.stats.right));
    row(2, 'ROUBADAS', (p) => String(p.stats.steals));
    row(3, 'ERROS', (p) => String(p.stats.wrong));
    row(4, 'REFLEXO', (p) => (p.stats.best === null ? '–' : `${p.stats.best.toFixed(1).replace('.', ',')}s`));
    const diff = Math.abs(info.players[0].score - info.players[1].score);
    label(g, diff >= 6 ? 'Foi um passeio!' : diff >= 3 ? 'Vitória bonita!' : 'Por um triz!', 110, 326, 19, '#7a1844');
    g.restore();

    const EB = kit.END_BUTTONS || { again: { x: 400, y: 424, w: 220, h: 72 }, exit: { x: 660, y: 424, w: 220, h: 72 } };
    const b = EB.again;
    const hot = !!hand && kit.hit(hand, b.x, b.y, b.w, b.h);
    g.save();
    g.translate(b.x + b.w / 2, b.y + b.h / 2);
    const pulse = 1 + 0.025 * Math.sin(t * 5);
    g.scale(pulse, pulse);
    rr(g, -b.w / 2 - 4, -b.h / 2 - 4, b.w + 8, b.h + 8, 16); g.fillStyle = OUT; g.fill();
    rr(g, -b.w / 2, -b.h / 2, b.w, b.h, 12); g.fillStyle = hot ? '#3ad07a' : '#1f7a43'; g.fill();
    if (info.againFrac > 0.01) {
      g.save(); rr(g, -b.w / 2, -b.h / 2, b.w, b.h, 12); g.clip();
      g.fillStyle = '#6ee39a'; g.fillRect(-b.w / 2, -b.h / 2, b.w * info.againFrac, b.h); g.restore();
    }
    label(g, 'REVANCHE', 28, -8, 22, '#ffffff');
    label(g, 'faça um joinha', 28, 16, 13, '#d6f5e1', { bold: false });
    g.restore();
    drawSign(g, 'thumb_up', b.x + 42, b.y + b.h / 2 - 2, 64, '#ffffff');
    const e = EB.exit;
    kit.button(g, e.x, e.y, e.w, e.h, 'Sair', { hot: !!hand && kit.hit(hand, e.x, e.y, e.w, e.h) });
  }

  return {
    toggleMusic() { musicOn = !musicOn; },
    release() { if (typeof ctx.sfx.music === 'function') ctx.sfx.music(null); },
    reset() {
      t = 0; bubble = null; qT = 99; optT = 99; tickT = 0; rollT = 0; beatT = 0; clapT = 0; hurried = false; cardStep = 0; fitFor = ''; confettiT = 0; stampT = 99;
      shown[0] = 0; shown[1] = 0; handPts = [null, null]; light.x = 640; light.dim = 0;
      for (const set of [host, ...men]) for (const k of Object.keys(set)) { set[k].x = 0; set[k].v = 0; }
    },

    event(type, d) {
      const { sfx, fx } = ctx;
      stampT = 0;
      if (type === 'intro') { sfx.play('jingle'); speak(SAY.intro[0], 3.4); }
      else if (type === 'test') {
        const b = buttonAt(d.who);
        sfx.play(d.who ? 'buzz2' : 'buzz1');
        fx.ring(b.x, b.y, { r0: 10, r1: 90, life: 0.35, color: COLORS[d.who].hi, width: 6 });
        men[d.who].squash.v += 8;
        speak(say(SAY.test), 1.4);
      } else if (type === 'start') { shown[0] = 0; shown[1] = 0; sfx.play('go'); applause(1.4); }
      else if (type === 'round') {
        cardStep = 0;
        sfx.play(d.index >= TUNING.rounds.length - 1 ? 'alarm' : 'jingle');
        host.bob.v -= 160;
        speak(SAY.round[d.index] || SAY.round[0], 2.4);
      } else if (type === 'ready') { sfx.play(d.point.some(Boolean) ? 'grumble' : 'paper'); speak(say(d.point.some(Boolean) ? SAY.point : SAY.ready), 1.5); }
      else if (type === 'question') {
        qT = 0; optT = -99;
        sfx.play('paper');
        speak(say(SAY.read), 1.8);
      } else if (type === 'options') {
        optT = 0;
        sfx.play('spot');
      } else if (type === 'live') {
        hurried = false; tickT = 0;
        sfx.play('go');
        fx.flash('#ffffff', 0.2, 0.14);
        fx.ring(640, SCR.y + SCR.h / 2, { r0: 60, r1: 460, life: 0.4, color: GOLD, width: 9 });
        speak(say(SAY.ask), 1.1);
      } else if (type === 'burn') {
        const b = buttonAt(d.who);
        sfx.play('memo');
        fx.shake(0.2);
        fx.floatText(DESK_X[d.who], 230, 'QUEIMOU!', { color: '#ff9a8f', size: 34, life: 1.2, rise: 40 });
        fx.burst(b.x, b.y - 8, { count: 14, colors: ['#8a8a94', '#c9ccd6', '#4a4a55'], speed: [40, 160], angle: -Math.PI / 2, spread: 1.4, life: [0.5, 1], size: [6, 13], gravity: -120, shape: 'circle' });
        men[d.who].squash.v += 8;
        speak(SAY.burn[d.who], 1.5);
      } else if (type === 'leaving') {
        sfx.play('aww');
        speak(say(SAY.leaving), 1.6);
      } else if (type === 'buzz') {
        const b = buttonAt(d.who);
        const c = COLORS[d.who];
        sfx.play(d.who ? 'buzz2' : 'buzz1');
        fx.hitStop(0.08);
        fx.shake(0.4);
        fx.flash(c.main, 0.3, 0.18);
        fx.ring(b.x, b.y, { r0: 12, r1: 190, life: 0.45, color: c.hi, width: 9 });
        fx.burst(b.x, b.y - 10, { count: 22, colors: [c.hi, '#ffffff', GOLD], speed: [180, 560], angle: -Math.PI / 2, spread: 2.4, life: [0.3, 0.7], size: [3, 8], gravity: 800, shape: 'spark', blend: 'add' });
        men[d.who].squash.v += 14;
        men[1 - d.who].bob.v -= 120;
        host.squash.v -= 5;
        speak(SAY.buzz[d.who], 1.5);
      } else if (type === 'help') {
        sfx.play('paper'); sfx.play('combo');
        for (const i of d.removed) {
          const o = optRect(i);
          fx.burst(o.x + o.w / 2, o.y + o.h / 2, { count: 18, colors: ['#3b5fc8', '#7cc0ff', '#ffffff'], speed: [120, 420], life: [0.4, 0.8], size: [6, 12], gravity: 700, shape: 'paper', spin: 8 });
        }
        men[d.who].bob.v -= 120;
        speak(say(SAY.help), 1.4);
      } else if (type === 'answer') { tickT = 0; if (d.steal) sfx.play('spot'); }
      else if (type === 'lock') { sfx.play('lock'); rollT = 0.12; beatT = 0; speak(say(SAY.lock), 1.4); }
      else if (type === 'right') {
        const c = COLORS[d.who];
        const o = optRect(d.option);
        sfx.play('ding'); sfx.play('fanfare');
        applause(1.6);
        scorePop[d.who].x = 1.5;
        fx.flash('#6ee39a', 0.25, 0.2);
        fx.ring(o.x + o.w / 2, o.y + o.h / 2, { r0: 30, r1: 260, life: 0.5, color: '#b9ffcf', width: 8 });
        confetti(DESK_X[d.who], 470, 46, [c.main, c.hi, GOLD, '#ffffff']);
        fx.floatText(DESK_X[d.who], 230, `+${d.gain}`, { color: '#b9ffcf', size: 46, life: 1.3, rise: 60 });
        if (d.steal) sfx.play('combo');
        host.bob.v -= 260;
        speak(say(d.steal ? SAY.steal : SAY.right), 1.8);
      } else if (type === 'wrong') {
        sfx.play('buzzer');
        sfx.play('aww');
        fx.shake(0.35);
        fx.flash('#ff2a1a', 0.25, 0.2);
        men[d.who].squash.v += 10;
        if (d.gain < 0) {
          scorePop[d.who].x = 0.6;
          fx.floatText(DESK_X[d.who], 230, `−${-d.gain}`, { color: '#ff9a8f', size: 46, life: 1.3, rise: -40 });
        }
        speak(say(d.timeout ? SAY.timeout : SAY.wrong), 1.4);
      } else if (type === 'steal') { sfx.play('whoosh'); men[d.who].bob.v -= 160; speak(SAY.pass[d.who], 1.6); }
      else if (type === 'nobody') { sfx.play('lose'); speak(say(SAY.nobody), 2.3); }
      else if (type === 'over') {
        sfx.play('fanfare'); sfx.play('win');
        applause(5);
        fx.flash('#ffffff', 0.5, 0.3);
        speak(SAY.over[d.winner], 4);
      }
    },

    update(dt, info) {
      const { sfx, fx } = ctx;
      t += dt;
      qT += dt;
      optT += dt;
      stampT += dt;
      if (bubble) { bubble.t += dt; if (bubble.t >= bubble.life) bubble = null; }
      const live = info.phase === 'ask' || info.phase === 'answer';
      if (live) {
        // the clock tightens as it runs out; while somebody answers it is a heartbeat
        const frac = info.timeLimit > 0 ? info.timeLeft / info.timeLimit : 1;
        tickT -= dt;
        if (tickT <= 0 && (info.phase === 'answer' || frac < 0.6)) {
          if (info.phase === 'answer') { tickT = lerp(0.42, 0.85, clamp01(frac)); if (!musicOn) sfx.play('beat'); }
          else { tickT = lerp(0.2, 0.7, clamp01(frac / 0.6)); tickFlip = !tickFlip; sfx.play(tickFlip ? 'tick' : 'tock'); }
        }
        if (info.phase === 'ask' && frac < 0.35 && !hurried) { hurried = true; speak(say(SAY.hurry), 1.6); }
      }
      if (info.phase === 'suspense') {
        rollT -= dt;
        if (rollT <= 0) { rollT = 0.48; sfx.play('roll'); }
        beatT += dt;
        if (beatT > 0.45) { beatT = 0; fx.shake(0.12); }
      }
      if (info.phase === 'round') {
        const steps = [0.25, 0.8, 1.2, 1.6];
        while (cardStep < steps.length && info.phaseT >= steps[cardStep]) { sfx.play(cardStep === 0 ? 'stamp' : 'spot'); if (cardStep === 0) fx.shake(0.25); cardStep += 1; }
      }
      if (clapT > 0) {
        clapT = Math.max(0, clapT - dt);
        clapBeat -= dt;
        if (clapBeat <= 0) { clapBeat = 0.4; sfx.play('applause'); }
      }
      if (info.phase === 'over') {
        confettiT -= dt;
        if (confettiT <= 0 && info.phaseT < 9) {
          confettiT = 0.55;
          const c = COLORS[info.winner];
          confetti(DESK_X[info.winner] + (cos() - 0.5) * 160, 500, 16, [c.main, c.hi, GOLD, '#ffffff'], 0.9);
        }
      }
      playMusic(info.phase);
      steer(dt, info);
      placeHands(dt, info);
    },

    draw(g, info, hand) {
      if (!stageTried) { stageTried = true; stage = makeLayer(W, H, (c) => paintStage(c, W, H, true)); }
      if (stage) g.drawImage(stage, 0, 0); else paintStage(g, W, H, false);
      drawBeams(g);
      drawBulbs(g, info);
      g.save();
      g.beginPath(); g.rect(SCR.x, SCR.y, SCR.w, SCR.h); g.clip();
      screenBack(g, info);
      if (info.phase === 'intro') drawIntro(g, info, hand);
      else if (info.phase === 'round') drawRoundCard(g, info);
      else if (info.phase === 'ready') drawReady(g, info);
      else if (info.phase !== 'over') drawQuestion(g, info);
      g.fillStyle = 'rgba(255,255,255,0.03)';
      for (let y = SCR.y; y < SCR.y + SCR.h; y += 6) g.fillRect(SCR.x, y, SCR.w, 2);
      g.restore();
      drawTop(g, info);
      drawBar(g, info);
      drawHost(g, HOST.x, HOST.y, HOST.s, hostPose);
      // the player whose turn it is stays in the light, everything else at floor level goes dark
      const first = info.turn === 0 || (info.phase === 'over' && info.winner === 0) ? 1 : 0;
      const focused = info.turn >= 0;
      drawDesk(g, info, first);
      if (light.dim > 0.01) {
        g.fillStyle = `rgba(6,2,18,${light.dim})`;
        g.fillRect(0, 490, W, H - 490);
        g.fillRect(0, 0, SCR.x - 20, 490);
        g.fillRect(SCR.x + SCR.w + 20, 0, W - SCR.x - SCR.w - 20, 490);
      }
      if (focused || info.phase === 'over') {
        g.save(); g.globalCompositeOperation = 'lighter';
        const b = g.createLinearGradient(0, 0, 0, 720);
        b.addColorStop(0, 'rgba(255,244,200,0.34)'); b.addColorStop(1, 'rgba(255,244,200,0.05)');
        g.fillStyle = b;
        g.beginPath(); g.moveTo(light.x - 14, 0); g.lineTo(light.x + 14, 0); g.lineTo(light.x + 150, 720); g.lineTo(light.x - 150, 720); g.closePath(); g.fill();
        g.restore();
      }
      drawDesk(g, info, 1 - first);
      drawAudience(g);
      if (info.phase === 'over') drawAward(g, info, hand);
      else { drawTip(g, info); drawBubble(g); }
      drawExit(g, info);
    },
  };
}

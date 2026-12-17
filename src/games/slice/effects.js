// Cosmetic effects of the slicing game that the shared fx engine does not cover: kind-specific debris
// shards, slash streaks, CRT sparks, desk dust and coffee stains, the red memo vignette and speed lines.
// All state advances from dt; all randomness comes from the injected cosmetic rng (never ctx.rng).

import { TAU, lerp, seg, easeOutCubic, hash, poly } from './util.js';

const H = 720;
const W = 1280;

// Item draw size the debris recipes and streaks below were designed for; the game passes size / REF_SIZE as `scale`.
export const REF_SIZE = 110;
const DESK_SURFACE = 668;

// Debris recipes per item kind (ported from the approved prototype).
const DEBRIS = {
  floppy: [{ n: 10, shape: 'tri', cols: ['#3a3f5c', '#6f7390', '#b9bccb', '#1c1c24'], spd: [160, 430], sz: [6, 12], g: 900, life: [0.7, 1.0] }],
  mug: [
    { n: 12, shape: 'drop', cols: ['#5a351a', '#6b4423', '#4a2a14'], spd: [140, 420], sz: [4, 7], g: 1100, life: [0.8, 1.1], up: true },
    { n: 6, shape: 'tri', cols: ['#f4efe6', '#d7cdb8'], spd: [150, 360], sz: [5, 10], g: 950, life: [0.7, 1.0] },
  ],
  cdrom: [{ n: 10, shape: 'tri', rainbow: true, spd: [180, 440], sz: [7, 14], g: 800, life: [0.8, 1.1] }],
  crt: [
    { n: 10, shape: 'glass', cols: ['rgba(190,240,255,0.9)', 'rgba(230,250,255,0.9)', 'rgba(150,215,235,0.9)'], spd: [170, 440], sz: [6, 13], g: 900, life: [0.7, 1.0] },
    { n: 4, shape: 'rect', cols: ['#d9d2b6', '#a59e84'], spd: [120, 300], sz: [8, 14], g: 950, life: [0.8, 1.1] },
  ],
  keyboard: [{ n: 12, shape: 'key', cols: ['#e6e0c8', '#d4ceb4'], spd: [200, 470], sz: [10, 15], g: 1000, life: [0.9, 1.2] }],
  stapler: [{ n: 8, shape: 'tri', cols: ['#c03030', '#2a2a30', '#b4b4bc'], spd: [160, 400], sz: [6, 11], g: 900, life: [0.7, 1.0] }],
  mouse: [{ n: 8, shape: 'tri', cols: ['#d9d2b6', '#a59e84', '#efe9d3'], spd: [150, 380], sz: [6, 11], g: 900, life: [0.7, 1.0] }],
  pager: [{ n: 8, shape: 'tri', cols: ['#2a2a30', '#8fb08f', '#c8c8c8'], spd: [150, 380], sz: [6, 11], g: 900, life: [0.7, 1.0] }],
  memo: [{ n: 16, shape: 'strip', cols: ['#fafafa', '#f1ecd6', '#e9c9c9'], spd: [130, 360], sz: [26, 42], g: 380, life: [1.0, 1.5] }],
};

// Colours for the fx.burst of a cut, per kind.
export const KIND_COLORS = {
  floppy: ['#3a3f5c', '#6f7390', '#b9bccb'],
  mug: ['#5a351a', '#6b4423', '#f4efe6'],
  cdrom: ['#7ad7ff', '#ff7ad9', '#ffe27a', '#c9c9d6'],
  crt: ['#bef0ff', '#d9d2b6', '#a59e84'],
  keyboard: ['#e6e0c8', '#d4ceb4', '#6e6e7a'],
  stapler: ['#c03030', '#2a2a30', '#b4b4bc'],
  mouse: ['#d9d2b6', '#a59e84', '#efe9d3'],
  pager: ['#2a2a30', '#8fb08f', '#c8c8c8'],
  memo: ['#fafafa', '#f1ecd6', '#e9c9c9'],
};

const MAX_SHARDS = 160;
const MAX_SLASH = 6;
const MAX_SPARK = 3;
const MAX_DUST = 4;
const MAX_STAIN = 4;

const SLASH_LIFE = 0.16;
const SPARK_LIFE = 0.22;
const DUST_LIFE = 0.9;
const STAIN_LIFE = 4.2;
const VIGNETTE_LIFE = 0.5;

function makeShard() {
  return { alive: false, shape: 'tri', x: 0, y: 0, vx: 0, vy: 0, g: 900, sz: 8, rot: 0, w: 0, life: 1, age: 0, col: '#fff', ph: 0 };
}

// `scale` = item draw size / 110 (the size the debris recipes and streaks were drawn for).
export function createEffects(rng, scale = 1) {
  const shards = [];
  for (let i = 0; i < MAX_SHARDS; i++) shards.push(makeShard());
  let sNext = 0;
  const slashes = [];
  for (let i = 0; i < MAX_SLASH; i++) slashes.push({ x: 0, y: 0, th: 0, age: 9 });
  let slNext = 0;
  const sparks = [];
  for (let i = 0; i < MAX_SPARK; i++) sparks.push({ x: 0, y: 0, seed: 0, age: 9 });
  let spNext = 0;
  const dusts = [];
  for (let i = 0; i < MAX_DUST; i++) dusts.push({ x: 0, age: 9 });
  let dNext = 0;
  const stains = [];
  for (let i = 0; i < MAX_STAIN; i++) stains.push({ x: 0, age: 99 });
  let stNext = 0;
  let vignette = 9;
  let seedCounter = 1;

  function reset() {
    for (const s of shards) s.alive = false;
    for (const s of slashes) s.age = 9;
    for (const s of sparks) s.age = 9;
    for (const s of dusts) s.age = 9;
    for (const s of stains) s.age = 99;
    vignette = 9;
  }

  function spawnShards(kind, px, py, vx, vy) {
    const groups = DEBRIS[kind];
    if (!groups) return;
    for (let gi = 0; gi < groups.length; gi++) {
      const gr = groups[gi];
      for (let i = 0; i < gr.n; i++) {
        const s = shards[sNext];
        sNext = (sNext + 1) % MAX_SHARDS;
        const ang = gr.up ? -Math.PI / 2 + (rng() - 0.5) * 2.4 : rng() * TAU;
        const spd = lerp(gr.spd[0], gr.spd[1], rng()) * scale;
        s.alive = true;
        s.age = 0;
        s.shape = gr.shape;
        s.x = px + Math.cos(ang) * 8 * scale;
        s.y = py + Math.sin(ang) * 8 * scale;
        s.vx = vx * 0.5 + Math.cos(ang) * spd;
        s.vy = vy * 0.5 + Math.sin(ang) * spd;
        s.g = gr.g;
        s.sz = lerp(gr.sz[0], gr.sz[1], rng()) * scale;
        s.rot = rng() * TAU;
        s.w = (rng() - 0.5) * 16;
        s.life = lerp(gr.life[0], gr.life[1], rng());
        s.col = gr.rainbow ? `hsl(${Math.round(rng() * 360)},90%,62%)` : gr.cols[Math.floor(rng() * gr.cols.length) % gr.cols.length];
        s.ph = rng() * TAU;
      }
    }
  }

  function slash(x, y, th) {
    const s = slashes[slNext];
    slNext = (slNext + 1) % MAX_SLASH;
    s.x = x; s.y = y; s.th = th; s.age = 0;
  }

  function crtSpark(x, y) {
    const s = sparks[spNext];
    spNext = (spNext + 1) % MAX_SPARK;
    s.x = x; s.y = y; s.seed = seedCounter++; s.age = 0;
  }

  function dust(x) {
    const d = dusts[dNext];
    dNext = (dNext + 1) % MAX_DUST;
    d.x = x; d.age = 0;
  }

  function stain(x) {
    const s = stains[stNext];
    stNext = (stNext + 1) % MAX_STAIN;
    s.x = x; s.age = -0.45; // lands on the desk a moment after the cut
  }

  function memoVignette() { vignette = 0; }

  function update(dt) {
    if (!(dt > 0)) return;
    for (let i = 0; i < shards.length; i++) {
      const s = shards[i];
      if (!s.alive) continue;
      s.age += dt;
      if (s.age >= s.life) { s.alive = false; continue; }
      s.vy += s.g * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.rot += s.w * dt;
    }
    for (let i = 0; i < slashes.length; i++) slashes[i].age += dt;
    for (let i = 0; i < sparks.length; i++) sparks[i].age += dt;
    for (let i = 0; i < dusts.length; i++) dusts[i].age += dt;
    for (let i = 0; i < stains.length; i++) stains[i].age += dt;
    vignette += dt;
  }

  /* ---------------------------------------------------------------- drawing */

  function drawShard(g, p) {
    if (p.shape === 'drop' && p.y >= DESK_SURFACE) return;
    const tau = p.age;
    let xx = p.x;
    if (p.shape === 'strip') xx += Math.sin(tau * 9 + p.ph) * 14;
    const a = 1 - seg(tau, p.life * 0.65, p.life);
    if (a <= 0) return;
    g.save();
    g.globalAlpha = a;
    g.translate(xx, p.y);
    g.rotate(p.rot);
    const s = p.sz;
    if (p.shape === 'tri' || p.shape === 'glass') {
      g.beginPath();
      g.moveTo(0, -s);
      g.lineTo(s * 0.8, s * 0.6);
      g.lineTo(-s * 0.8, s * 0.6);
      g.closePath();
      g.fillStyle = p.col;
      g.fill();
      g.lineWidth = 1.5;
      g.strokeStyle = p.shape === 'glass' ? 'rgba(255,255,255,0.8)' : 'rgba(28,28,36,0.7)';
      g.stroke();
    } else if (p.shape === 'rect') {
      g.fillStyle = p.col;
      g.fillRect(-s / 2, -s / 3, s, s * 0.66);
    } else if (p.shape === 'drop') {
      g.beginPath();
      g.arc(0, 0, s, 0, TAU);
      g.fillStyle = p.col;
      g.fill();
    } else if (p.shape === 'key') {
      g.fillStyle = '#6e6e7a';
      g.fillRect(-s / 2, -s / 2 + 2, s, s);
      g.fillStyle = p.col;
      g.fillRect(-s / 2, -s / 2, s, s - 2);
      g.fillStyle = 'rgba(0,0,0,0.25)';
      g.fillRect(-s / 4, -s / 4, s / 2, 2);
    } else if (p.shape === 'strip') {
      g.fillStyle = p.col;
      g.fillRect(-3.5, -s / 2, 7, s);
      g.fillStyle = 'rgba(160,30,30,0.5)';
      g.fillRect(-3.5, -s / 2 + 5, 7, 2);
    }
    g.restore();
  }

  function drawSlash(g, c) {
    const tau = c.age;
    if (tau > SLASH_LIFE) return;
    const k = tau / SLASH_LIFE;
    const len = 330 * scale * (0.6 + 0.4 * easeOutCubic(Math.min(1, k * 3)));
    const wd = 11 * scale * (1 - k);
    const dx = Math.cos(c.th);
    const dy = Math.sin(c.th);
    const nx = -dy;
    const ny = dx;
    const a = 1 - k;
    for (let pass = 0; pass < 2; pass++) {
      const w = pass === 0 ? wd * 1.9 : wd;
      poly(g, [
        [c.x - dx * len / 2, c.y - dy * len / 2],
        [c.x + nx * w, c.y + ny * w],
        [c.x + dx * len / 2, c.y + dy * len / 2],
        [c.x - nx * w, c.y - ny * w],
      ]);
      g.fillStyle = pass === 0 ? `rgba(80,220,255,${(0.55 * a).toFixed(3)})` : `rgba(255,255,255,${a.toFixed(3)})`;
      g.fill();
    }
  }

  function drawCrtSpark(g, c) {
    const tau = c.age;
    if (tau > SPARK_LIFE) return;
    const frame = Math.floor(tau * 60);
    const a = 1 - seg(tau, 0.1, 0.22);
    g.save();
    g.lineCap = 'round';
    g.lineJoin = 'round';
    for (let b = 0; b < 4; b++) {
      const ang = hash(c.seed * 5 + b * 2.3 + frame * 0.7) * TAU;
      const len = (60 + hash(b * 3.1 + frame + c.seed) * 55) * scale;
      const pts = [[c.x, c.y]];
      for (let i = 1; i <= 5; i++) {
        const d = (len * i) / 5;
        const jit = (hash(b * 11 + i * 1.7 + frame * 3 + c.seed) - 0.5) * 26 * scale;
        pts.push([c.x + Math.cos(ang) * d - Math.sin(ang) * jit, c.y + Math.sin(ang) * d + Math.cos(ang) * jit]);
      }
      for (let pass = 0; pass < 2; pass++) {
        g.beginPath();
        g.moveTo(pts[0][0], pts[0][1]);
        for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
        g.lineWidth = pass === 0 ? 6 : 2.5;
        g.strokeStyle = pass === 0 ? `rgba(90,150,255,${(0.7 * a).toFixed(3)})` : `rgba(235,245,255,${a.toFixed(3)})`;
        g.stroke();
      }
    }
    const fr = 100 * scale;
    const fl = g.createRadialGradient(c.x, c.y, 0, c.x, c.y, fr);
    fl.addColorStop(0, `rgba(200,225,255,${(0.7 * (1 - seg(tau, 0, 0.14))).toFixed(3)})`);
    fl.addColorStop(1, 'rgba(200,225,255,0)');
    g.globalCompositeOperation = 'lighter';
    g.fillStyle = fl;
    g.fillRect(c.x - fr, c.y - fr, fr * 2, fr * 2);
    g.globalCompositeOperation = 'source-over';
    g.restore();
  }

  // Shards, slash streaks and CRT sparks: drawn over the items, under the desk.
  function drawAction(g) {
    for (let i = 0; i < shards.length; i++) if (shards[i].alive) drawShard(g, shards[i]);
    for (let i = 0; i < sparks.length; i++) drawCrtSpark(g, sparks[i]);
    for (let i = 0; i < slashes.length; i++) drawSlash(g, slashes[i]);
  }

  // Coffee stains and dust on the foreground desk.
  function drawDesk(g) {
    for (let i = 0; i < stains.length; i++) {
      const c = stains[i];
      const tau = c.age;
      if (tau < 0) continue;
      const grow = easeOutCubic(seg(tau, 0, 0.3));
      const fade = 1 - seg(tau, 3.0, STAIN_LIFE);
      if (fade <= 0) continue;
      g.save();
      g.globalAlpha = 0.8 * fade;
      g.fillStyle = '#4a2a14';
      g.beginPath();
      g.ellipse(c.x, 678, 46 * grow, 11 * grow, 0, 0, TAU);
      g.fill();
      g.globalAlpha = 0.5 * fade;
      g.fillStyle = '#6b4423';
      g.beginPath();
      g.ellipse(c.x - 6, 676, 26 * grow, 6 * grow, 0, 0, TAU);
      g.fill();
      g.restore();
    }
    for (let i = 0; i < dusts.length; i++) {
      const d = dusts[i];
      const tau = d.age;
      if (tau > DUST_LIFE) continue;
      g.save();
      for (let n = 0; n < 9; n++) {
        const k = easeOutCubic(seg(tau, 0, DUST_LIFE));
        const dx = (n - 4) * 16 * (0.4 + k);
        const r = 14 + 30 * k * (0.6 + hash(n * 2.1) * 0.6);
        const rise = (20 + hash(n * 5.3) * 40) * k;
        g.globalAlpha = 0.55 * (1 - seg(tau, 0.15, DUST_LIFE));
        g.fillStyle = n % 2 ? '#c2b498' : '#a89c84';
        g.beginPath();
        g.arc(d.x + dx, 690 - rise, r, 0, TAU);
        g.fill();
      }
      const fa = 0.5 * (1 - seg(tau, 0, 0.5));
      if (fa > 0.003) {
        const gr = g.createLinearGradient(0, H - 110, 0, H);
        gr.addColorStop(0, 'rgba(200,30,30,0)');
        gr.addColorStop(1, `rgba(200,30,30,${fa.toFixed(3)})`);
        g.globalAlpha = 1;
        g.fillStyle = gr;
        g.fillRect(0, H - 110, W, 110);
      }
      g.restore();
    }
  }

  // Red vignette after a memo is cut.
  function drawVignette(g) {
    if (vignette >= VIGNETTE_LIFE) return;
    const a = 0.6 * Math.pow(1 - seg(vignette, 0, VIGNETTE_LIFE), 2);
    if (a <= 0.004) return;
    const gr = g.createRadialGradient(W / 2, H / 2, H * 0.3, W / 2, H / 2, W * 0.62);
    gr.addColorStop(0, 'rgba(220,0,0,0)');
    gr.addColorStop(1, `rgba(220,0,0,${a.toFixed(3)})`);
    g.fillStyle = gr;
    g.fillRect(0, 0, W, H);
  }

  // Speed lines at the screen edge while the pace is high. intensity 0..1, t = animation time.
  function drawSpeedLines(g, intensity, t) {
    if (intensity <= 0.01) return;
    const f = Math.floor(t * 24);
    g.save();
    g.lineCap = 'round';
    for (let i = 0; i < 24; i++) {
      const ang = hash(i * 3.1 + f * 0.37) * TAU;
      const rr0 = 0.8 + hash(i * 1.3 + f * 0.11) * 0.12;
      const px = W / 2 + Math.cos(ang) * (W / 2) * rr0;
      const py = H / 2 + Math.sin(ang) * (H / 2) * rr0;
      const len = 90 + hash(i * 5.9 + f) * 140;
      const dx = Math.cos(ang);
      const dy = Math.sin(ang);
      g.beginPath();
      g.moveTo(px - dx * len * 0.35, py - dy * len * 0.35);
      g.lineTo(px + dx * len * 0.65, py + dy * len * 0.65);
      g.lineWidth = 2 + hash(i * 2.2 + f) * 3;
      g.strokeStyle = `rgba(255,255,255,${(0.22 * intensity).toFixed(3)})`;
      g.stroke();
    }
    g.restore();
  }

  return {
    reset, update, spawnShards, slash, crtSpark, dust, stain, memoVignette,
    drawAction, drawDesk, drawVignette, drawSpeedLines,
    liveShards() { let n = 0; for (let i = 0; i < shards.length; i++) if (shards[i].alive) n++; return n; },
  };
}


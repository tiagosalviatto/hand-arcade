// FX engine: particles, rings, flashes, floating texts, screen shake and hit-stop.
// Pure: no DOM, no clock, no Math.random. Randomness comes from the injected rng.
// Everything lives in fixed pools, so nothing is allocated per particle per frame.
// Contract: CONTRACTS.md section 8.

export const TUNING = {
  maxParticles: 600,       // hard cap; when full, the oldest spawned particle slot is recycled
  maxRings: 32,            // ring pool size (oldest recycled)
  maxTexts: 24,            // floating text pool size (oldest recycled)
  maxFlashes: 8,           // full-screen flash pool size (oldest recycled)
  shakeMax: 18,            // px: shake offset magnitude at trauma 1 (offset = shakeMax * trauma^2)
  shakeDecay: 1.6,         // trauma lost per second (linear), so a full shake lasts 1/1.6 s
  hitStopMax: 0.12,        // s: longest allowed hit-stop; longer requests are clamped
  reducedCountScale: 0.5,  // reducedMotion: particle counts are multiplied by this (rounded up)
  reducedFlashAlpha: 0.25, // reducedMotion: flash alpha is capped to this
  particleFadeStart: 0.65, // fraction of a particle's life after which it fades out
  paperFlutter: 9,         // rad/s: how fast a paper particle flips and sways
  paperSway: 38,           // px/s: sideways sway speed of a paper particle
  paperSpin: 4,            // rad/s: spin of a paper particle when the burst gives spin = 0
  sparkTrail: 0.045,       // s: a spark is drawn as a line this many seconds of travel long
  textFadeStart: 0.55,     // fraction of a text's life after which it fades out
  textPop: 0.12,           // s: a floating text pops from 1.4x to 1x during this time
  springSubstep: 1 / 120,  // s: spring() integrates in sub-steps of at most this
};

// ---------------------------------------------------------------------------
// Easing. Every function maps 0 -> 0 and 1 -> 1 exactly; input is clamped to 0..1.

const wrap = (f) => (k) => (k <= 0 ? 0 : k >= 1 ? 1 : f(k));

function bounceRaw(k) {
  const n = 7.5625;
  const d = 2.75;
  if (k < 1 / d) return n * k * k;
  if (k < 2 / d) { k -= 1.5 / d; return n * k * k + 0.75; }
  if (k < 2.5 / d) { k -= 2.25 / d; return n * k * k + 0.9375; }
  k -= 2.625 / d;
  return n * k * k + 0.984375;
}

const BACK = 1.70158;
const ELASTIC = (2 * Math.PI) / 3;

export const ease = {
  linear: wrap((k) => k),
  inQuad: wrap((k) => k * k),
  outQuad: wrap((k) => 1 - (1 - k) * (1 - k)),
  inOutQuad: wrap((k) => (k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2)),
  outCubic: wrap((k) => 1 - Math.pow(1 - k, 3)),
  inCubic: wrap((k) => k * k * k),
  inOutCubic: wrap((k) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2)),
  outBack: wrap((k) => 1 + (BACK + 1) * Math.pow(k - 1, 3) + BACK * Math.pow(k - 1, 2)),
  outElastic: wrap((k) => Math.pow(2, -10 * k) * Math.sin((k * 10 - 0.75) * ELASTIC) + 1),
  outBounce: wrap(bounceRaw),
};

// ---------------------------------------------------------------------------
// Spring: damped harmonic motion toward `target`. state = { x, v }, mutated and returned.
// Semi-implicit Euler in sub-steps, so it stays stable for any dt a frame can have (<= 0.05 and beyond).

export function spring(state, target, dt, { stiffness = 170, damping = 22 } = {}) {
  if (!(dt > 0) || !Number.isFinite(dt)) return state;
  const steps = Math.max(1, Math.ceil(dt / TUNING.springSubstep));
  const h = dt / steps;
  let x = state.x;
  let v = state.v;
  for (let i = 0; i < steps; i++) {
    v += (stiffness * (target - x) - damping * v) * h;
    x += v * h;
  }
  state.x = x;
  state.v = v;
  return state;
}

// ---------------------------------------------------------------------------
// Internals

const TAU = Math.PI * 2;

const SHAPE_SQUARE = 0;
const SHAPE_CIRCLE = 1;
const SHAPE_SPARK = 2;
const SHAPE_PAPER = 3;
const SHAPES = { square: SHAPE_SQUARE, circle: SHAPE_CIRCLE, spark: SHAPE_SPARK, paper: SHAPE_PAPER };

const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

// Small deterministic fallback rng (mulberry32) used when none is injected.
function defaultRng(seed = 0x9e3779b9) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const num = (v, d) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

// Reads a [lo, hi] range or a single number from `v`. Writes into `out` (no allocation).
function readRange(v, d0, d1, out) {
  if (Array.isArray(v)) {
    out[0] = num(v[0], d0);
    out[1] = num(v[1], out[0]);
  } else if (typeof v === 'number' && Number.isFinite(v)) {
    out[0] = v;
    out[1] = v;
  } else {
    out[0] = d0;
    out[1] = d1;
  }
  return out;
}

function makeParticle() {
  return {
    alive: false, x: 0, y: 0, vx: 0, vy: 0, age: 0, life: 1, size: 4, rot: 0, spin: 0,
    gravity: 0, drag: 0, shape: SHAPE_SQUARE, add: false, color: '#fff', phase: 0,
  };
}

function makeRing() {
  return { alive: false, x: 0, y: 0, r0: 8, r1: 90, age: 0, life: 0.35, color: '#fff', width: 4 };
}

function makeText() {
  return { alive: false, x: 0, y: 0, str: '', color: '#fff', size: 28, age: 0, life: 0.8, rise: 60 };
}

function makeFlash() {
  return { alive: false, color: '#fff', alpha: 0.6, age: 0, life: 0.15 };
}

function pool(n, make) {
  const a = new Array(n);
  for (let i = 0; i < n; i++) a[i] = make();
  return a;
}

// ---------------------------------------------------------------------------

export function createFx({ rng, reducedMotion = false } = {}) {
  const rand = typeof rng === 'function' ? rng : defaultRng();
  let reduced = !!reducedMotion;

  const particles = pool(TUNING.maxParticles, makeParticle);
  const rings = pool(TUNING.maxRings, makeRing);
  const texts = pool(TUNING.maxTexts, makeText);
  const flashes = pool(TUNING.maxFlashes, makeFlash);
  let pNext = 0;
  let rNext = 0;
  let tNext = 0;
  let fNext = 0;
  let live = 0;            // live particle count
  let trauma = 0;
  let stopLeft = 0;        // seconds of hit-stop remaining
  const off = { x: 0, y: 0 };
  const r0 = [0, 0];       // scratch ranges for burst()
  const r1 = [0, 0];
  const r2 = [0, 0];
  const r3 = [0, 0];

  function update(dt) {
    if (!(dt > 0) || !Number.isFinite(dt)) return;

    // Hit-stop and shake run on real time.
    let frozen = 0;
    if (stopLeft > 0) {
      frozen = Math.min(dt, stopLeft);
      stopLeft -= frozen;
      if (stopLeft < 1e-9) stopLeft = 0;
    }
    if (trauma > 0) {
      trauma = Math.max(0, trauma - TUNING.shakeDecay * dt);
      if (trauma > 0) {
        const mag = TUNING.shakeMax * trauma * trauma;
        const a = rand() * TAU;
        const m = mag * (0.6 + 0.4 * rand());
        off.x = Math.cos(a) * m;
        off.y = Math.sin(a) * m;
      } else {
        off.x = 0;
        off.y = 0;
      }
    }

    // Flashes use real time (they are not part of the frozen world).
    for (let i = 0; i < flashes.length; i++) {
      const f = flashes[i];
      if (!f.alive) continue;
      f.age += dt;
      if (f.age >= f.life) f.alive = false;
    }

    // The world only advances for the part of dt that was not frozen.
    const wdt = dt - frozen;
    if (!(wdt > 0)) return;

    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      if (!p.alive) continue;
      p.age += wdt;
      if (p.age >= p.life) {
        p.alive = false;
        live--;
        continue;
      }
      p.vy += p.gravity * wdt;
      if (p.drag > 0) {
        const k = Math.exp(-p.drag * wdt);
        p.vx *= k;
        p.vy *= k;
      }
      p.x += p.vx * wdt;
      p.y += p.vy * wdt;
      if (p.shape === SHAPE_PAPER) p.x += Math.sin(p.age * TUNING.paperFlutter + p.phase) * TUNING.paperSway * wdt;
      p.rot += p.spin * wdt;
    }
    for (let i = 0; i < rings.length; i++) {
      const r = rings[i];
      if (!r.alive) continue;
      r.age += wdt;
      if (r.age >= r.life) r.alive = false;
    }
    for (let i = 0; i < texts.length; i++) {
      const t = texts[i];
      if (!t.alive) continue;
      t.age += wdt;
      if (t.age >= t.life) t.alive = false;
    }
  }

  function burst(x, y, opts) {
    const o = opts || {};
    let count = Math.floor(num(o.count, 12));
    if (count <= 0) return;
    if (reduced) count = Math.ceil(count * TUNING.reducedCountScale);
    if (count > TUNING.maxParticles) count = TUNING.maxParticles;

    const colors = Array.isArray(o.colors) && o.colors.length ? o.colors : typeof o.colors === 'string' ? [o.colors] : ['#fff'];
    const speed = readRange(o.speed, 120, 360, r0);
    const life = readRange(o.life, 0.3, 0.7, r1);
    const size = readRange(o.size, 3, 7, r2);
    const angle = num(o.angle, 0);
    const spread = num(o.spread, TAU);
    const gravity = num(o.gravity, 900);
    const drag = Math.max(0, num(o.drag, 1.5));
    const spinBase = num(o.spin, 0);
    const shape = typeof o.shape === 'string' && has(SHAPES, o.shape) ? SHAPES[o.shape] : SHAPE_SQUARE;
    const add = o.blend === 'add';
    const spin = shape === SHAPE_PAPER && spinBase === 0 ? TUNING.paperSpin : spinBase;
    const px = num(x, 0);
    const py = num(y, 0);

    for (let n = 0; n < count; n++) {
      const p = particles[pNext];
      pNext = (pNext + 1) % particles.length;
      if (!p.alive) live++;
      // Fixed number of rng draws per particle keeps runs reproducible.
      const dir = angle + (rand() - 0.5) * spread;
      const sp = speed[0] + (speed[1] - speed[0]) * rand();
      p.life = Math.max(0.001, life[0] + (life[1] - life[0]) * rand());
      p.size = size[0] + (size[1] - size[0]) * rand();
      p.color = colors[Math.floor(rand() * colors.length) % colors.length];
      p.rot = rand() * TAU;
      p.spin = spin * (rand() * 2 - 1);
      p.phase = rand() * TAU;
      p.alive = true;
      p.x = px;
      p.y = py;
      p.vx = Math.cos(dir) * sp;
      p.vy = Math.sin(dir) * sp;
      p.age = 0;
      p.gravity = gravity;
      p.drag = drag;
      p.shape = shape;
      p.add = add;
    }
  }

  function ring(x, y, opts) {
    const o = opts || {};
    const r = rings[rNext];
    rNext = (rNext + 1) % rings.length;
    r.alive = true;
    r.x = num(x, 0);
    r.y = num(y, 0);
    r.r0 = num(o.r0, 8);
    r.r1 = num(o.r1, 90);
    r.life = Math.max(0.001, num(o.life, 0.35));
    r.color = typeof o.color === 'string' ? o.color : '#fff';
    r.width = num(o.width, 4);
    r.age = 0;
  }

  function flash(color = '#fff', alpha = 0.6, life = 0.15) {
    const f = flashes[fNext];
    fNext = (fNext + 1) % flashes.length;
    let a = Math.min(1, Math.max(0, num(alpha, 0.6)));
    if (reduced && a > TUNING.reducedFlashAlpha) a = TUNING.reducedFlashAlpha;
    f.alive = true;
    f.color = typeof color === 'string' ? color : '#fff';
    f.alpha = a;
    f.life = Math.max(0.001, num(life, 0.15));
    f.age = 0;
  }

  function shake(amount) {
    if (reduced) return;
    const a = num(amount, 0);
    if (a <= 0) return;
    trauma = Math.min(1, trauma + a);
  }

  function hitStop(seconds) {
    if (reduced) return;
    const s = Math.min(TUNING.hitStopMax, num(seconds, 0));
    if (s > stopLeft) stopLeft = s;
  }

  function floatText(x, y, str, opts) {
    const o = opts || {};
    const t = texts[tNext];
    tNext = (tNext + 1) % texts.length;
    t.alive = true;
    t.x = num(x, 0);
    t.y = num(y, 0);
    t.str = String(str);
    t.color = typeof o.color === 'string' ? o.color : '#fff';
    t.size = num(o.size, 28);
    t.life = Math.max(0.001, num(o.life, 0.8));
    t.rise = num(o.rise, 60);
    t.age = 0;
  }

  function timeScale() {
    return stopLeft > 0 ? 0 : 1;
  }

  function offset() {
    return off;
  }

  function begin(g) {
    g.save();
    g.translate(off.x, off.y);
  }

  function end(g) {
    g.restore();
  }

  function drawParticle(g, p) {
    const k = p.age / p.life;
    const fade = TUNING.particleFadeStart;
    const a = k < fade ? 1 : 1 - (k - fade) / (1 - fade);
    if (a <= 0) return;
    g.globalAlpha = a;
    const s = p.size;
    if (p.shape === SHAPE_CIRCLE) {
      g.fillStyle = p.color;
      g.beginPath();
      g.arc(p.x, p.y, s * 0.5, 0, TAU);
      g.fill();
    } else if (p.shape === SHAPE_SPARK) {
      const tx = p.vx * TUNING.sparkTrail;
      const ty = p.vy * TUNING.sparkTrail;
      g.strokeStyle = p.color;
      g.lineWidth = Math.max(1, s * 0.4);
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(p.x, p.y);
      g.lineTo(p.x - tx, p.y - ty);
      g.stroke();
    } else if (p.shape === SHAPE_PAPER) {
      // A flat sheet tumbling in the air: width squashes with cos() so it seems to flip.
      const flip = Math.cos(p.age * TUNING.paperFlutter + p.phase);
      g.save();
      g.translate(p.x, p.y);
      g.rotate(p.rot);
      g.scale(1, flip);
      g.fillStyle = p.color;
      g.fillRect(-s * 0.7, -s * 0.5, s * 1.4, s);
      g.restore();
    } else if (p.rot !== 0 && p.spin !== 0) {
      g.save();
      g.translate(p.x, p.y);
      g.rotate(p.rot);
      g.fillStyle = p.color;
      g.fillRect(-s * 0.5, -s * 0.5, s, s);
      g.restore();
    } else {
      g.fillStyle = p.color;
      g.fillRect(p.x - s * 0.5, p.y - s * 0.5, s, s);
    }
  }

  function draw(g) {
    if (live > 0 || anyAlive(rings) || anyAlive(texts)) {
      g.save();
      for (let pass = 0; pass < 2; pass++) {
        const wantAdd = pass === 1;
        let opened = false;
        let prev = 'source-over';
        for (let i = 0; i < particles.length; i++) {
          const p = particles[i];
          if (!p.alive || p.add !== wantAdd) continue;
          if (wantAdd && !opened) {
            const cur = g.globalCompositeOperation;
            prev = typeof cur === 'string' ? cur : 'source-over';
            g.globalCompositeOperation = 'lighter';
            opened = true;
          }
          drawParticle(g, p);
        }
        if (opened) g.globalCompositeOperation = prev;
      }

      for (let i = 0; i < rings.length; i++) {
        const r = rings[i];
        if (!r.alive) continue;
        const k = r.age / r.life;
        g.globalAlpha = 1 - k;
        g.strokeStyle = r.color;
        g.lineWidth = Math.max(0.5, r.width * (1 - 0.7 * k));
        g.beginPath();
        g.arc(r.x, r.y, Math.max(0, r.r0 + (r.r1 - r.r0) * ease.outCubic(k)), 0, TAU);
        g.stroke();
      }

      let textReady = false;
      for (let i = 0; i < texts.length; i++) {
        const t = texts[i];
        if (!t.alive) continue;
        if (!textReady) {
          g.textAlign = 'center';
          g.textBaseline = 'middle';
          g.lineJoin = 'round';
          textReady = true;
        }
        const k = t.age / t.life;
        const fs = TUNING.textFadeStart;
        g.globalAlpha = k < fs ? 1 : Math.max(0, 1 - (k - fs) / (1 - fs));
        const pop = t.age < TUNING.textPop ? 1 + 0.4 * (1 - t.age / TUNING.textPop) : 1;
        const y = t.y - t.rise * ease.outCubic(k);
        g.font = `bold ${Math.round(t.size * pop)}px sans-serif`;
        g.lineWidth = Math.max(2, t.size * 0.18);
        g.strokeStyle = 'rgba(0,0,0,0.75)';
        g.strokeText(t.str, t.x, y);
        g.fillStyle = t.color;
        g.fillText(t.str, t.x, y);
      }
      g.restore();
    }
  }

  function drawOverlay(g, W = 1280, H = 720) {
    if (!anyAlive(flashes)) return;
    g.save();
    for (let i = 0; i < flashes.length; i++) {
      const f = flashes[i];
      if (!f.alive) continue;
      const k = f.age / f.life;
      g.globalAlpha = f.alpha * (1 - k);
      g.fillStyle = f.color;
      g.fillRect(0, 0, W, H);
    }
    g.restore();
  }

  function clear() {
    for (let i = 0; i < particles.length; i++) particles[i].alive = false;
    for (let i = 0; i < rings.length; i++) rings[i].alive = false;
    for (let i = 0; i < texts.length; i++) texts[i].alive = false;
    for (let i = 0; i < flashes.length; i++) flashes[i].alive = false;
    live = 0;
    trauma = 0;
    stopLeft = 0;
    off.x = 0;
    off.y = 0;
  }

  function count() {
    return live;
  }

  function setReducedMotion(value) {
    reduced = !!value;
    if (reduced) {
      trauma = 0;
      stopLeft = 0;
      off.x = 0;
      off.y = 0;
    }
  }

  return {
    update, burst, ring, flash, shake, hitStop, floatText, timeScale, offset,
    begin, end, draw, drawOverlay, clear, count, setReducedMotion,
  };
}

function anyAlive(list) {
  for (let i = 0; i < list.length; i++) if (list[i].alive) return true;
  return false;
}

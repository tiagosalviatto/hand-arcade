// The blade: per-hand tapered glowing ribbon trail plus a marker at the fingertip that shows whether the
// blade is armed (hand pointing) or not. Pure drawing + small ring buffers; bounded memory.

import { TAU, clamp, hash, approach } from './util.js';

const MAX_HANDS = 2;
const SCRATCH = 64;

export function createBlade({ maxPoints = 32, trailLife = 0.22 } = {}) {
  const ringSize = Math.max(3, Math.min(SCRATCH, Math.floor(maxPoints / MAX_HANDS)));
  const slots = [];
  for (let h = 0; h < MAX_HANDS; h++) {
    const pts = [];
    for (let i = 0; i < ringSize; i++) pts.push({ x: 0, y: 0, age: 1e9, sf: 0, brk: true });
    slots.push({ pts, head: 0, count: 0, shown: false, armed: false, glow: 0, x: 0, y: 0, speed: 0, ping: 9 });
  }
  const PX = new Float64Array(SCRATCH);
  const PY = new Float64Array(SCRATCH);
  const PW = new Float64Array(SCRATCH);
  const LX = new Float64Array(SCRATCH);
  const LY = new Float64Array(SCRATCH);
  const RX = new Float64Array(SCRATCH);
  const RY = new Float64Array(SCRATCH);

  function reset() {
    for (const s of slots) {
      s.head = 0; s.count = 0; s.shown = false; s.armed = false; s.glow = 0; s.ping = 9;
      for (const p of s.pts) p.age = 1e9;
    }
  }

  // Marker state for a hand slot. Call once per frame per slot (shown=false when the slot is free).
  function setMarker(k, shown, armed, x, y, speed) {
    const s = slots[k];
    if (shown && armed && !s.armed) s.ping = 0;
    s.shown = shown;
    s.armed = shown && armed;
    if (shown) { s.x = x; s.y = y; s.speed = speed; }
  }

  // A new trail point (the blade moved while armed). `speed` is point.speed in normalized units/s.
  // startsStroke: the chain of samples was broken just before this point (it connects to nothing older).
  function push(k, x, y, speed, startsStroke) {
    const s = slots[k];
    const p = s.pts[s.head];
    p.x = x; p.y = y; p.age = 0;
    p.sf = clamp((speed - 0.4) / 1.0);
    p.brk = !!startsStroke;
    s.head = (s.head + 1) % s.pts.length;
    if (s.count < s.pts.length) s.count += 1;
  }

  // Break the visible ribbon (the hand stopped pointing or was lost); points age out on their own.
  function update(dt) {
    if (!(dt > 0)) return;
    for (let h = 0; h < MAX_HANDS; h++) {
      const s = slots[h];
      for (let i = 0; i < s.pts.length; i++) s.pts[i].age += dt;
      s.glow = approach(s.glow, s.armed ? 1 : 0, 16, dt);
      s.ping += dt;
    }
  }

  function drawTrail(g, s) {
    // collect live points newest -> oldest
    const n = s.count;
    const size = s.pts.length;
    let N = 0;
    let maxW = 0;
    for (let i = 0; i < n; i++) {
      const p = s.pts[(s.head - 1 - i + size * 2) % size];
      if (p.age >= trailLife) break;
      PX[N] = p.x;
      PY[N] = p.y;
      const w = 14 * (1 - p.age / trailLife) * p.sf;
      PW[N] = w;
      if (w > maxW) maxW = w;
      N += 1;
      if (p.brk) break; // the stroke started here
    }
    if (N < 2 || maxW < 0.5) return;
    for (let k = 0; k < N; k++) {
      const a = Math.max(0, k - 1);
      const b = Math.min(N - 1, k + 1);
      let dx = PX[a] - PX[b];
      let dy = PY[a] - PY[b];
      const d = Math.hypot(dx, dy) || 1;
      dx /= d;
      dy /= d;
      LX[k] = PX[k] - dy * PW[k];
      LY[k] = PY[k] + dx * PW[k];
      RX[k] = PX[k] + dy * PW[k];
      RY[k] = PY[k] - dx * PW[k];
    }
    const hx = PX[0];
    const hy = PY[0];
    const tx = PX[N - 1] + 0.01;
    const ty = PY[N - 1] + 0.01;
    const layer = (scale, c0, c1) => {
      const gr = g.createLinearGradient(hx, hy, tx, ty);
      gr.addColorStop(0, c0);
      gr.addColorStop(1, c1);
      g.fillStyle = gr;
      g.beginPath();
      g.moveTo(PX[0] + (LX[0] - PX[0]) * scale, PY[0] + (LY[0] - PY[0]) * scale);
      for (let k = 1; k < N; k++) {
        const x1 = PX[k - 1] + (LX[k - 1] - PX[k - 1]) * scale;
        const y1 = PY[k - 1] + (LY[k - 1] - PY[k - 1]) * scale;
        const x2 = PX[k] + (LX[k] - PX[k]) * scale;
        const y2 = PY[k] + (LY[k] - PY[k]) * scale;
        g.quadraticCurveTo(x1, y1, (x1 + x2) / 2, (y1 + y2) / 2);
      }
      g.lineTo(PX[N - 1] + (LX[N - 1] - PX[N - 1]) * scale, PY[N - 1] + (LY[N - 1] - PY[N - 1]) * scale);
      for (let k = N - 1; k >= 0; k--) g.lineTo(PX[k] + (RX[k] - PX[k]) * scale, PY[k] + (RY[k] - PY[k]) * scale);
      g.closePath();
      g.fill();
    };
    layer(1.7, 'rgba(60,200,255,0.30)', 'rgba(60,200,255,0)');
    layer(1.0, 'rgba(70,215,255,0.95)', 'rgba(70,215,255,0)');
    layer(0.5, 'rgba(255,255,255,1)', 'rgba(255,255,255,0)');
  }

  function drawMarker(g, s, t) {
    if (!s.shown) return;
    const gl = s.glow;
    const x = s.x;
    const y = s.y;
    if (gl < 0.98) {
      // not pointing: a dim hollow ring
      g.globalAlpha = 1 - gl;
      g.lineWidth = 3;
      g.strokeStyle = 'rgba(255,255,255,0.5)';
      g.beginPath();
      g.arc(x, y, 13, 0, TAU);
      g.stroke();
      g.fillStyle = 'rgba(255,255,255,0.35)';
      g.beginPath();
      g.arc(x, y, 3, 0, TAU);
      g.fill();
      g.globalAlpha = 1;
    }
    if (gl > 0.02) {
      const pulse = 0.5 + 0.5 * Math.sin(t * 12);
      g.globalAlpha = gl;
      g.fillStyle = 'rgba(70,215,255,0.22)';
      g.beginPath();
      g.arc(x, y, 22 + 3 * pulse, 0, TAU);
      g.fill();
      g.fillStyle = 'rgba(120,230,255,0.65)';
      g.beginPath();
      g.arc(x, y, 12, 0, TAU);
      g.fill();
      g.fillStyle = '#ffffff';
      g.beginPath();
      g.arc(x, y, 6, 0, TAU);
      g.fill();
      if (s.speed > 1.4) {
        // sparks at the tip while swiping fast
        const f = Math.floor(t * 60);
        g.lineCap = 'round';
        g.strokeStyle = '#ffffff';
        g.lineWidth = 2.5;
        g.beginPath();
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * TAU + hash(f * 1.7) * 0.6;
          const l = 12 + hash(i * 3.3 + f) * 20;
          g.moveTo(x + Math.cos(a) * 8, y + Math.sin(a) * 8);
          g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
        }
        g.stroke();
      }
      g.globalAlpha = 1;
    }
    if (s.ping < 0.3) {
      const k = s.ping / 0.3;
      g.globalAlpha = 1 - k;
      g.lineWidth = 4 * (1 - k) + 1;
      g.strokeStyle = '#7ae6ff';
      g.beginPath();
      g.arc(x, y, 14 + 30 * k, 0, TAU);
      g.stroke();
      g.globalAlpha = 1;
    }
  }

  function draw(g, t) {
    g.save();
    for (let h = 0; h < MAX_HANDS; h++) drawTrail(g, slots[h]);
    for (let h = 0; h < MAX_HANDS; h++) drawMarker(g, slots[h], t);
    g.restore();
  }

  return { reset, setMarker, push, update, draw, slots };
}

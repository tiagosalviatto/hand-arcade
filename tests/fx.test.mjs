import test from 'node:test';
import assert from 'node:assert/strict';
import { TUNING, ease, spring, createFx } from '../src/fx/fx.js';
import { fakeG, seededRng } from './helpers.mjs';

const mk = (opts = {}) => createFx({ rng: seededRng(7), ...opts });

// Snapshot of what draw() sends to the canvas, to compare positions between runs.
function recordingG() {
  const log = [];
  const g = fakeG();
  return {
    log,
    g: new Proxy(g, {
      get(t, prop) {
        if (typeof prop === 'symbol' || prop === 'calls') return t[prop];
        const v = t[prop];
        if (typeof v === 'function') return (...args) => { log.push([prop, ...args]); return v(...args); };
        return v;
      },
      set(t, prop, value) { log.push(['set', prop, value]); t[prop] = value; return true; },
    }),
  };
}

test('easing: endpoints map 0->0 and 1->1', () => {
  for (const [name, f] of Object.entries(ease)) {
    assert.equal(f(0), 0, `${name}(0)`);
    assert.equal(f(1), 1, `${name}(1)`);
    for (let k = 0; k <= 1; k += 0.05) assert.ok(Number.isFinite(f(k)), `${name}(${k}) finite`);
  }
  assert.equal(Object.keys(ease).length, 10);
});

test('spring converges to the target and stays finite at dt = 0.05', () => {
  const s = { x: 0, v: 0 };
  let peak = 0;
  for (let i = 0; i < 200; i++) {
    spring(s, 100, 0.05);
    assert.ok(Number.isFinite(s.x) && Number.isFinite(s.v));
    peak = Math.max(peak, Math.abs(s.x));
  }
  assert.ok(Math.abs(s.x - 100) < 0.01, `x=${s.x}`);
  assert.ok(Math.abs(s.v) < 0.01);
  assert.ok(peak < 200, 'does not blow up');
  const stiff = { x: 0, v: 0 };
  for (let i = 0; i < 400; i++) spring(stiff, -50, 0.05, { stiffness: 400, damping: 12 });
  assert.ok(Number.isFinite(stiff.x) && Math.abs(stiff.x + 50) < 0.1);
  assert.equal(spring(s, 5, 0), s, 'returns the same state object; dt 0 is a no-op');
});

test('burst creates exactly `count` particles', () => {
  const fx = mk();
  fx.burst(100, 100, { count: 20 });
  assert.equal(fx.count(), 20);
  fx.burst(100, 100);
  assert.equal(fx.count(), 32, 'default count is 12');
});

test('particle cap is never exceeded after 5000 spawns', () => {
  const fx = mk();
  for (let i = 0; i < 500; i++) {
    fx.burst(640, 360, { count: 10, life: [5, 6] });
    assert.ok(fx.count() <= TUNING.maxParticles);
    fx.update(0.016);
  }
  assert.equal(fx.count(), TUNING.maxParticles);
  fx.burst(0, 0, { count: 5000 });
  assert.equal(fx.count(), TUNING.maxParticles);
});

test('particles die after their life', () => {
  const fx = mk();
  fx.burst(10, 10, { count: 30, life: [0.2, 0.4] });
  fx.update(0.1);
  assert.equal(fx.count(), 30);
  for (let i = 0; i < 10; i++) fx.update(0.1);
  assert.equal(fx.count(), 0);
});

test('hitStop freezes particles; timeScale is 0 then 1; shake keeps running', () => {
  const fx = mk();
  fx.burst(300, 300, { count: 10, life: [2, 3], speed: [100, 200] });
  fx.update(0.016);
  const a = recordingG();
  fx.draw(a.g);
  fx.hitStop(0.1);
  assert.equal(fx.timeScale(), 0);
  fx.shake(0.8);
  fx.update(0.04);
  fx.update(0.04);
  assert.equal(fx.timeScale(), 0, 'still running after 0.08 s');
  const b = recordingG();
  fx.draw(b.g);
  assert.deepEqual(b.log, a.log, 'particle drawing unchanged during hit-stop');
  assert.ok(fx.offset().x !== 0 || fx.offset().y !== 0, 'shake advanced during hit-stop');
  fx.update(0.04);
  assert.equal(fx.timeScale(), 1, 'ends with real time');
  const c = recordingG();
  fx.draw(c.g);
  assert.notDeepEqual(c.log, a.log, 'particles moved again after hit-stop');
});

test('hitStop is clamped and overlapping calls take the max', () => {
  const fx = mk();
  fx.hitStop(5);
  fx.update(TUNING.hitStopMax - 0.01);
  assert.equal(fx.timeScale(), 0);
  fx.update(0.02);
  assert.equal(fx.timeScale(), 1, 'clamped to hitStopMax');

  fx.hitStop(0.05);
  fx.hitStop(0.03);
  fx.update(0.04);
  assert.equal(fx.timeScale(), 0, 'max(0.05, 0.03), not shorter');
  fx.update(0.02);
  assert.equal(fx.timeScale(), 1, 'and not summed (0.08)');
  fx.hitStop(0.05);
  fx.update(0.03);
  fx.hitStop(0.05);
  fx.update(0.04);
  assert.equal(fx.timeScale(), 0, 'second call refreshes the remainder to max(0.02, 0.05)');
  fx.update(0.02);
  assert.equal(fx.timeScale(), 1);
  fx.hitStop(NaN);
  fx.hitStop(-1);
  fx.update(0.016);
  assert.equal(fx.timeScale(), 1);
});

test('shake offset: zero at trauma 0, bounded by shakeMax, magnitude follows trauma^2', () => {
  const fx = mk();
  fx.update(0.016);
  assert.deepEqual({ ...fx.offset() }, { x: 0, y: 0 });
  fx.shake(5);
  let maxSeen = 0;
  for (let i = 0; i < 40; i++) {
    fx.update(0.016);
    const { x, y } = fx.offset();
    assert.ok(Number.isFinite(x) && Number.isFinite(y));
    assert.ok(Math.hypot(x, y) <= TUNING.shakeMax + 1e-9);
    maxSeen = Math.max(maxSeen, Math.hypot(x, y));
  }
  assert.ok(maxSeen > TUNING.shakeMax * 0.3, 'it actually shakes');
  const weak = mk();
  weak.shake(0.2);
  weak.update(0.001);
  assert.ok(Math.hypot(weak.offset().x, weak.offset().y) <= TUNING.shakeMax * 0.04 + 1e-9);
});

test('shake decays linearly to exactly zero', () => {
  const fx = mk();
  fx.shake(1);
  const secs = 1 / TUNING.shakeDecay;
  fx.update(secs / 2);
  const mid = Math.hypot(fx.offset().x, fx.offset().y);
  assert.ok(mid > 0 && mid <= TUNING.shakeMax * 0.25 + 1e-9, 'trauma 0.5 -> at most shakeMax * 0.25');
  fx.update(secs / 2 + 0.01);
  assert.equal(fx.offset().x, 0);
  assert.equal(fx.offset().y, 0);
  for (let i = 0; i < 5; i++) fx.update(0.016);
  assert.equal(fx.offset().x, 0);
  assert.equal(fx.offset().y, 0);
});

test('reducedMotion: no shake, no hit-stop, half particles, flash alpha capped', () => {
  const fx = mk({ reducedMotion: true });
  fx.shake(1);
  fx.hitStop(0.1);
  fx.update(0.016);
  assert.equal(fx.timeScale(), 1);
  assert.deepEqual({ ...fx.offset() }, { x: 0, y: 0 });
  fx.burst(0, 0, { count: 12 });
  assert.equal(fx.count(), 6);

  const rec = recordingG();
  fx.flash('#ff0000', 0.9, 0.2);
  fx.drawOverlay(rec.g, 1280, 720);
  const alphas = rec.log.filter((e) => e[0] === 'set' && e[1] === 'globalAlpha').map((e) => e[2]);
  assert.ok(alphas.length >= 1);
  assert.ok(Math.max(...alphas) <= TUNING.reducedFlashAlpha + 1e-9, `alphas=${alphas}`);

  // Switching it on at runtime cancels what is running; switching off restores everything.
  const live = mk();
  live.shake(1);
  live.hitStop(0.1);
  live.setReducedMotion(true);
  assert.equal(live.timeScale(), 1);
  live.update(0.016);
  assert.deepEqual({ ...live.offset() }, { x: 0, y: 0 });
  live.setReducedMotion(false);
  live.shake(1);
  live.hitStop(0.1);
  assert.equal(live.timeScale(), 0);
  live.burst(0, 0, { count: 12 });
  assert.equal(live.count(), 12);
});

test('determinism: same seed gives the same offsets and particle positions', () => {
  const run = () => {
    const fx = createFx({ rng: seededRng(42) });
    const rec = recordingG();
    const offs = [];
    fx.burst(200, 200, { count: 25, shape: 'paper', colors: ['#f00', '#0f0', '#00f'], spin: 3 });
    fx.burst(400, 300, { count: 25, shape: 'spark', blend: 'add' });
    fx.shake(0.9);
    for (let i = 0; i < 30; i++) {
      fx.update(0.016);
      offs.push({ ...fx.offset() });
    }
    fx.draw(rec.g);
    return { offs, log: rec.log };
  };
  const a = run();
  const b = run();
  assert.deepEqual(a.offs, b.offs);
  assert.deepEqual(a.log, b.log);
  const other = createFx({ rng: seededRng(43) });
  other.shake(0.9);
  other.update(0.016);
  assert.notDeepEqual({ ...other.offset() }, a.offs[0]);
});

test('default rng (none injected) works and is deterministic', () => {
  const run = () => {
    const fx = createFx();
    fx.shake(1);
    fx.burst(0, 0, { count: 5 });
    fx.update(0.016);
    return { ...fx.offset() };
  };
  assert.deepEqual(run(), run());
});

test('draw, drawOverlay, begin and end run against fakeG; begin/end are balanced', () => {
  const fx = mk();
  fx.burst(100, 100, { count: 8, shape: 'square', spin: 4 });
  fx.burst(100, 100, { count: 8, shape: 'circle' });
  fx.burst(100, 100, { count: 8, shape: 'spark', blend: 'add' });
  fx.burst(100, 100, { count: 8, shape: 'paper' });
  fx.ring(300, 300, { r1: 120, color: '#ff0' });
  fx.floatText(640, 360, '+10', { color: '#ff0', size: 32 });
  fx.flash('#fff', 0.6, 0.15);
  fx.shake(0.5);
  fx.update(0.016);
  const g = fakeG();
  assert.doesNotThrow(() => fx.begin(g));
  assert.doesNotThrow(() => fx.draw(g));
  assert.doesNotThrow(() => fx.end(g));
  assert.doesNotThrow(() => fx.drawOverlay(g, 1280, 720));
  assert.equal(g.calls.save, g.calls.restore);
  assert.ok(g.calls.save >= 3);
  assert.equal(g.calls.translate >= 1, true);
  assert.ok(g.calls.fillText >= 1);
  assert.ok(g.calls.arc >= 1);

  const b = fakeG();
  fx.begin(b);
  assert.equal(b.calls.save, 1);
  assert.equal(b.calls.restore || 0, 0);
  fx.end(b);
  assert.equal(b.calls.restore, 1);

  const empty = mk();
  const e = fakeG();
  assert.doesNotThrow(() => { empty.draw(e); empty.drawOverlay(e, 1280, 720); });
  assert.equal(e.calls.save || 0, e.calls.restore || 0);
});

test("'add' blend uses 'lighter' and restores the composite operation", () => {
  const fx = mk();
  fx.burst(100, 100, { count: 5, blend: 'add', shape: 'circle' });
  const rec = recordingG();
  rec.g.globalCompositeOperation = 'source-over';
  fx.draw(rec.g);
  const ops = rec.log.filter((e) => e[0] === 'set' && e[1] === 'globalCompositeOperation').map((e) => e[2]);
  assert.deepEqual(ops, ['source-over', 'lighter', 'source-over']);

  const normal = mk();
  normal.burst(100, 100, { count: 5 });
  const rec2 = recordingG();
  normal.draw(rec2.g);
  assert.equal(rec2.log.filter((e) => e[0] === 'set' && e[1] === 'globalCompositeOperation').length, 0);
});

test('unknown shape and blend values fall back to the default, never throw', () => {
  const fx = mk();
  assert.doesNotThrow(() => fx.burst(0, 0, { count: 5, shape: 'banana', blend: 'multiply' }));
  assert.doesNotThrow(() => fx.burst(0, 0, { count: 5, shape: 'toString', blend: 'constructor' }));
  assert.doesNotThrow(() => fx.burst(0, 0, { count: 3, shape: 42, blend: null, colors: 'red', speed: 100, life: 0.5, size: 4 }));
  assert.doesNotThrow(() => fx.burst(0, 0, { count: NaN }));
  assert.doesNotThrow(() => fx.burst(0, 0, { count: -3 }));
  assert.doesNotThrow(() => fx.burst(undefined, undefined));
  assert.doesNotThrow(() => fx.ring(0, 0, { color: 7 }));
  assert.doesNotThrow(() => fx.floatText(0, 0, undefined));
  assert.doesNotThrow(() => fx.flash(undefined, NaN, NaN));
  fx.update(0.016);
  const g = fakeG();
  assert.doesNotThrow(() => { fx.draw(g); fx.drawOverlay(g, 1280, 720); });
  assert.equal(g.calls.save, g.calls.restore);
});

test('rings, texts and flashes expire; clear() empties everything', () => {
  const fx = mk();
  fx.ring(1, 1, { life: 0.2 });
  fx.floatText(1, 1, 'x', { life: 0.2 });
  fx.flash('#fff', 0.5, 0.2);
  fx.update(0.5);
  const g = fakeG();
  fx.draw(g);
  fx.drawOverlay(g, 1280, 720);
  assert.equal(g.calls.arc || 0, 0);
  assert.equal(g.calls.fillText || 0, 0);
  assert.equal(g.calls.fillRect || 0, 0);

  fx.burst(5, 5, { count: 40, life: [9, 10] });
  fx.ring(1, 1);
  fx.floatText(1, 1, 'y');
  fx.flash();
  fx.shake(1);
  fx.hitStop(0.1);
  assert.equal(fx.count(), 40);
  fx.clear();
  assert.equal(fx.count(), 0);
  assert.equal(fx.timeScale(), 1);
  const g2 = fakeG();
  fx.draw(g2);
  fx.drawOverlay(g2, 1280, 720);
  assert.equal(g2.calls.arc || 0, 0);
  assert.equal(g2.calls.fillText || 0, 0);
  assert.equal(g2.calls.fillRect || 0, 0);
  fx.update(0.016);
  assert.deepEqual({ ...fx.offset() }, { x: 0, y: 0 });
});

test('rings and texts do not move during a hit-stop', () => {
  const fx = mk();
  fx.ring(100, 100, { life: 0.35 });
  fx.floatText(100, 100, 'hit', { life: 0.8 });
  fx.update(0.05);
  const a = recordingG();
  fx.draw(a.g);
  fx.hitStop(0.1);
  fx.update(0.05);
  const b = recordingG();
  fx.draw(b.g);
  assert.deepEqual(b.log, a.log);
});

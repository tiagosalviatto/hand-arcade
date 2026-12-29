// Hand engine tests: tracker, sources, createHandInput. node:test + node:assert only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TUNING, mapGesture, reduceLandmarks, createTracker } from '../src/core/tracker.js';
import { createHandInput } from '../src/core/hand.js';
import { createReplaySource } from '../src/core/sources/replay.js';
import { createMouseSource } from '../src/core/sources/mouse.js';

const DT = 1 / 30;

function near(actual, expected, tol, msg) {
  assert.ok(Math.abs(actual - expected) <= tol, `${msg || 'value'}: ${actual} not within ${tol} of ${expected}`);
}

// Synthetic 21-point landmarks. The palm centre (mean of 0,5,9,13,17) is exactly (px, py);
// hand size (dist 0-9) is 2*d; thumb/index tips are `gap` apart, so pinchDist = gap / (2*d).
function makeLandmarks({ px, py, d = 0.1, gap = 0.2 }) {
  const lm = Array.from({ length: 21 }, () => ({ x: px, y: py, z: 0 }));
  lm[0] = { x: px, y: py + d, z: 0 };
  lm[9] = { x: px, y: py - d, z: 0 };
  lm[5] = { x: px - 0.05, y: py, z: 0 };
  lm[13] = { x: px + 0.05, y: py, z: 0 };
  lm[17] = { x: px, y: py, z: 0 };
  lm[4] = { x: px - gap / 2, y: py - 3 * d, z: 0 };
  lm[8] = { x: px + gap / 2, y: py - 3 * d, z: 0 };
  return lm;
}

function raw(x, y, extra = {}) {
  return { x, y, pinchDist: 1, gesture: 'None', handedness: 'Right', ...extra };
}

function frame(t, ...hands) {
  return { t, hands };
}

// ---- mapGesture ----

test('mapGesture maps the five gestures and unknown names', () => {
  assert.equal(mapGesture('Closed_Fist'), 'fist');
  assert.equal(mapGesture('Open_Palm'), 'palm');
  assert.equal(mapGesture('Victory'), 'victory');
  assert.equal(mapGesture('Thumb_Up'), 'thumb_up');
  assert.equal(mapGesture('Pointing_Up'), 'point');
  assert.equal(mapGesture('Thumb_Down'), 'none');
  assert.equal(mapGesture('ILoveYou'), 'none');
  assert.equal(mapGesture('None'), 'none');
  assert.equal(mapGesture(undefined), 'none');
  assert.equal(mapGesture('toString'), 'none');
});

// ---- reduceLandmarks ----

test('reduceLandmarks mirrors x and remaps the inner box', () => {
  const m = TUNING.boxMargin;
  const span = 1 - 2 * m;
  const r = reduceLandmarks(makeLandmarks({ px: 0.3, py: 0.4 }), 'Open_Palm', 'Left');
  near(r.x, (0.7 - m) / span, 1e-9, 'x');
  near(r.y, (0.4 - m) / span, 1e-9, 'y');
  assert.equal(r.gesture, 'Open_Palm');
  assert.equal(r.handedness, 'Left');
  // Centre of the camera maps to the centre of the game.
  const c = reduceLandmarks(makeLandmarks({ px: 0.5, py: 0.5 }));
  near(c.x, 0.5, 1e-9);
  near(c.y, 0.5, 1e-9);
  // Hand to the camera's left edge (image x small) ends up on the right after mirroring.
  const left = reduceLandmarks(makeLandmarks({ px: 0.2, py: 0.5 }));
  const right = reduceLandmarks(makeLandmarks({ px: 0.8, py: 0.5 }));
  assert.ok(left.x > right.x);
});

test('reduceLandmarks clamps outside the inner box', () => {
  const a = reduceLandmarks(makeLandmarks({ px: 0.02, py: 0.99 }));
  assert.equal(a.x, 1);
  assert.equal(a.y, 1);
  const b = reduceLandmarks(makeLandmarks({ px: 0.98, py: 0.01 }));
  assert.equal(b.x, 0);
  assert.equal(b.y, 0);
});

test('reduceLandmarks computes pinchDist relative to hand size', () => {
  near(reduceLandmarks(makeLandmarks({ px: 0.5, py: 0.5, d: 0.1, gap: 0.1 })).pinchDist, 0.5, 1e-9);
  near(reduceLandmarks(makeLandmarks({ px: 0.5, py: 0.5, d: 0.05, gap: 0.1 })).pinchDist, 1.0, 1e-9);
  near(reduceLandmarks(makeLandmarks({ px: 0.5, py: 0.5, d: 0.1, gap: 0 })).pinchDist, 0, 1e-9);
  // Degenerate hand size does not produce NaN/Infinity.
  const flat = makeLandmarks({ px: 0.5, py: 0.5, d: 0 });
  assert.ok(Number.isFinite(reduceLandmarks(flat).pinchDist));
  // Missing gesture/handedness have safe defaults.
  const r = reduceLandmarks(makeLandmarks({ px: 0.5, py: 0.5 }));
  assert.equal(mapGesture(r.gesture), 'none');
  assert.equal(r.handedness, '');
});

// ---- tracker: basics ----

test('tracker: empty frame gives an absent hand', () => {
  const tr = createTracker();
  const s = tr.update(frame(0));
  assert.equal(s.present, false);
  assert.equal(s.pose, 'none');
  assert.equal(s.pinch, false);
  assert.deepEqual(s.hands, []);
});

test('tracker: first frame reports the raw position and zero velocity', () => {
  const tr = createTracker();
  const s = tr.update(frame(1, raw(0.3, 0.7)));
  assert.equal(s.present, true);
  assert.equal(s.x, 0.3);
  assert.equal(s.y, 0.7);
  assert.equal(s.vx, 0);
  assert.equal(s.speed, 0);
  assert.equal(s.hands.length, 1);
  assert.equal(s.hands[0].handedness, 'Right');
});

// ---- pinch ----

test('pinch hysteresis with single-frame edges', () => {
  const tr = createTracker();
  const seq = [1.0, 0.4, 0.3, 0.4, 0.45, 0.6, 0.45, 0.3];
  const expect = [
    { pinch: false, start: false, end: false },
    { pinch: false, start: false, end: false }, // 0.4: inside the band, not pinching yet
    { pinch: true, start: true, end: false },   // 0.3 < pinchDown
    { pinch: true, start: false, end: false },  // 0.4: still held (hysteresis)
    { pinch: true, start: false, end: false },  // 0.45
    { pinch: false, start: false, end: true },  // 0.6 > pinchUp
    { pinch: false, start: false, end: false }, // 0.45: stays released
    { pinch: true, start: true, end: false },
  ];
  seq.forEach((d, i) => {
    const s = tr.update(frame(i * DT, raw(0.5, 0.5, { pinchDist: d })));
    const e = expect[i];
    assert.equal(s.pinch, e.pinch, `pinch @${i}`);
    assert.equal(s.pinchStart, e.start, `pinchStart @${i}`);
    assert.equal(s.pinchEnd, e.end, `pinchEnd @${i}`);
    assert.equal(s.pinchDist, d);
    assert.equal(s.hands[0].pinch, e.pinch);
  });
});

// ---- pose debounce ----

test('pose debounce ignores flicker, accepts a sustained change, tracks poseHeld', () => {
  const tr = createTracker();
  let t = 0;
  const step = (gesture) => tr.update(frame((t += DT), raw(0.5, 0.5, { gesture })));

  // Sustained fist: starts as 'none', becomes 'fist' once debounced.
  let s = step('Closed_Fist');
  assert.equal(s.pose, 'none');
  let changedAt = -1;
  for (let i = 0; i < 10; i++) {
    s = step('Closed_Fist');
    if (s.pose === 'fist' && changedAt < 0) {
      changedAt = i;
      assert.equal(s.poseHeld, 0, 'poseHeld resets on change');
    }
  }
  assert.ok(changedAt >= 0, 'pose became fist');
  assert.equal(s.pose, 'fist');
  const heldBefore = s.poseHeld;
  assert.ok(heldBefore > 0.1);

  // One-frame flicker: pose unchanged, poseHeld keeps growing.
  s = step('Open_Palm');
  assert.equal(s.pose, 'fist');
  assert.ok(s.poseHeld > heldBefore);
  s = step('Closed_Fist');
  assert.equal(s.pose, 'fist');
  assert.ok(s.poseHeld > heldBefore + DT);

  // Sustained palm: switches, poseHeld restarts at 0 then grows.
  let sawPalm = false;
  let prevHeld = -1;
  for (let i = 0; i < 10; i++) {
    s = step('Open_Palm');
    if (s.pose === 'palm') {
      if (!sawPalm) {
        sawPalm = true;
        assert.equal(s.poseHeld, 0);
      } else {
        assert.ok(s.poseHeld > prevHeld);
      }
      prevHeld = s.poseHeld;
    }
  }
  assert.ok(sawPalm);
  assert.equal(s.pose, 'palm');
  near(s.poseHeld, prevHeld, 1e-9);
  assert.ok(s.poseHeld > 0.1);

  // Unknown gestures map to 'none' after the debounce.
  for (let i = 0; i < 6; i++) s = step('Thumb_Down');
  assert.equal(s.pose, 'none');
});

test('pose debounce honours the TUNING timing (0.08 s)', () => {
  const tr = createTracker();
  // 100 fps frames: the change must land at the first frame >= 0.08 s after the first sighting.
  let t = 1;
  tr.update(frame(t, raw(0.5, 0.5, { gesture: 'Victory' })));
  let seen = null;
  for (let i = 1; i <= 20; i++) {
    t = 1 + i * 0.01;
    const s = tr.update(frame(t, raw(0.5, 0.5, { gesture: 'Victory' })));
    if (s.pose === 'victory') { seen = i * 0.01; break; }
  }
  near(seen, TUNING.poseDebounce, 0.0101, 'debounce time');
});

// ---- velocity ----

test('velocity sign and magnitude for a hand moving at a known speed', () => {
  for (const sign of [1, -1]) {
    const tr = createTracker();
    let s;
    for (let i = 0; i <= 45; i++) {
      const t = i * DT;
      s = tr.update(frame(t, raw(0.5 + sign * 0.5 * (t - 0.75), 0.5)));
    }
    assert.equal(Math.sign(s.vx), sign);
    near(s.vx, sign * 0.5, 0.1, 'vx');
    near(s.vy, 0, 0.02, 'vy');
    near(s.speed, 0.5, 0.1, 'speed');
    near(s.hands[0].vx, s.vx, 1e-12);
  }
  // Vertical motion (y grows downward).
  const tr = createTracker();
  let s;
  for (let i = 0; i <= 45; i++) {
    const t = i * DT;
    s = tr.update(frame(t, raw(0.5, 0.2 + 0.4 * t)));
  }
  near(s.vy, 0.4, 0.1, 'vy');
  assert.ok(s.vy > 0);
});

test('a still hand has (near) zero velocity and smooths jitter', () => {
  const tr = createTracker();
  let s;
  for (let i = 0; i < 60; i++) {
    const jitter = (i % 2 ? 1 : -1) * 0.002;
    s = tr.update(frame(i * DT, raw(0.5 + jitter, 0.5)));
  }
  near(s.x, 0.5, 0.002);
  assert.ok(s.speed < 0.1, `speed ${s.speed}`);
});

test('dt <= 0 never produces NaN/Infinity and keeps the last velocity', () => {
  const tr = createTracker();
  let s;
  for (let i = 0; i <= 30; i++) s = tr.update(frame(i * DT, raw(0.2 + 0.01 * i, 0.5)));
  const before = { x: s.x, vx: s.vx };
  assert.ok(before.vx > 0);
  s = tr.update(frame(30 * DT, raw(0.9, 0.5))); // dt == 0
  assert.ok(Number.isFinite(s.x) && Number.isFinite(s.vx) && Number.isFinite(s.speed));
  assert.equal(s.vx, before.vx);
  s = tr.update(frame(29 * DT, raw(0.9, 0.5))); // dt < 0
  assert.ok(Number.isFinite(s.x) && Number.isFinite(s.vx) && Number.isFinite(s.speed));
  s = tr.update(frame(30 * DT + 0.0001 + DT, raw(0.5, 0.5))); // recovers
  assert.ok(Number.isFinite(s.vx));
});

test('a long gap is a fresh start: position jumps to raw, velocity 0', () => {
  const tr = createTracker();
  let s;
  for (let i = 0; i <= 30; i++) s = tr.update(frame(i * DT, raw(0.2 + 0.01 * i, 0.5)));
  assert.ok(s.speed > 0.1);
  // Gap longer than maxGap (and lostGrace) with a far-away hand.
  s = tr.update(frame(30 * DT + 2, raw(0.9, 0.1)));
  assert.equal(s.present, true);
  assert.equal(s.x, 0.9);
  assert.equal(s.y, 0.1);
  assert.equal(s.vx, 0);
  assert.equal(s.vy, 0);
  assert.equal(s.speed, 0);
  // And it moves normally afterwards.
  s = tr.update(frame(30 * DT + 2 + DT, raw(0.9, 0.1)));
  assert.ok(Number.isFinite(s.vx));
});

// ---- hand loss ----

test('lost grace holds the hand, then loses it; pinchEnd is emitted once on loss', () => {
  const tr = createTracker();
  let s;
  for (let i = 0; i <= 20; i++) {
    s = tr.update(frame(i * DT, raw(0.3 + 0.01 * i, 0.5, { pinchDist: 0.2, gesture: 'Open_Palm' })));
  }
  assert.equal(s.pinch, true);
  assert.equal(s.pose, 'palm');
  const tLast = 20 * DT;
  const lastX = s.x;

  s = tr.update(frame(tLast + 0.1));
  assert.equal(s.present, true);
  assert.equal(s.x, lastX);
  assert.equal(s.vx, 0);
  assert.equal(s.speed, 0);
  assert.equal(s.pinch, true);
  assert.equal(s.pinchEnd, false);
  assert.equal(s.pose, 'palm');
  assert.equal(s.hands.length, 1);

  s = tr.update(frame(tLast + 0.25));
  assert.equal(s.present, true, 'still present exactly at the grace limit');

  s = tr.update(frame(tLast + 0.3));
  assert.equal(s.present, false);
  assert.equal(s.pose, 'none');
  assert.equal(s.pinch, false);
  assert.equal(s.pinchEnd, true);
  assert.deepEqual(s.hands, []);

  s = tr.update(frame(tLast + 0.4));
  assert.equal(s.present, false);
  assert.equal(s.pinchEnd, false);
});

test('losing a hand that was not pinching emits no pinchEnd', () => {
  const tr = createTracker();
  tr.update(frame(0, raw(0.5, 0.5)));
  const s = tr.update(frame(1));
  assert.equal(s.present, false);
  assert.equal(s.pinchEnd, false);
});

test('a hand that returns after loss starts clean', () => {
  const tr = createTracker();
  tr.update(frame(0, raw(0.5, 0.5, { pinchDist: 0.2 })));
  tr.update(frame(1)); // lost
  const s = tr.update(frame(1.1, raw(0.8, 0.2, { pinchDist: 1 })));
  assert.equal(s.present, true);
  assert.equal(s.x, 0.8);
  assert.equal(s.pinch, false);
  assert.equal(s.vx, 0);
});

// ---- two hands ----

test('two hands are tracked independently', () => {
  const tr = createTracker();
  let s;
  for (let i = 0; i <= 30; i++) {
    const t = i * DT;
    s = tr.update(frame(
      t,
      raw(0.2 + 0.4 * t, 0.5, { handedness: 'Left', pinchDist: i >= 10 ? 0.2 : 1, gesture: 'Closed_Fist' }),
      raw(0.8, 0.5, { handedness: 'Right', gesture: 'Open_Palm' }),
    ));
  }
  assert.equal(s.hands.length, 2);
  const [a, b] = s.hands;
  assert.equal(a.handedness, 'Left');
  assert.equal(b.handedness, 'Right');
  assert.equal(a.pinch, true);
  assert.equal(b.pinch, false);
  assert.equal(a.pose, 'fist');
  assert.equal(b.pose, 'palm');
  assert.ok(a.vx > 0.2);
  near(b.vx, 0, 0.05);
  assert.equal(s.x, a.x, 'primary is the first hand in the frame');
  assert.equal(s.pinch, true);

  // Order flips: the primary is sticky and each hand keeps its own continuity.
  const t = 31 * DT;
  s = tr.update(frame(
    t,
    raw(0.8, 0.5, { handedness: 'Right', gesture: 'Open_Palm' }),
    raw(0.2 + 0.4 * t, 0.5, { handedness: 'Left', pinchDist: 0.2, gesture: 'Closed_Fist' }),
  ));
  assert.equal(s.hands[0].handedness, 'Left');
  assert.equal(s.hands[1].handedness, 'Right');
  assert.equal(s.hands[0].id, a.id, 'hand ids are stable across an order flip');
  assert.notEqual(s.hands[0].id, s.hands[1].id);
  assert.equal(s.pose, 'fist');
  assert.equal(s.pinch, true);
  assert.ok(!s.hands[1].pinch);
  near(s.hands[1].x, 0.8, 0.01);
  assert.equal(s.hands[1].pose, 'palm');
});

test('two unlabelled hands are matched by nearest position', () => {
  const tr = createTracker();
  let s;
  for (let i = 0; i <= 20; i++) {
    const t = i * DT;
    s = tr.update(frame(
      t,
      raw(0.2, 0.5, { handedness: '', pinchDist: 0.2 }),
      raw(0.8, 0.5, { handedness: '' }),
    ));
  }
  assert.equal(s.hands.length, 2);
  // Swap order in the frame: the pinching hand near x=0.2 must stay the pinching one.
  s = tr.update(frame(21 * DT, raw(0.8, 0.5, { handedness: '' }), raw(0.2, 0.5, { handedness: '', pinchDist: 0.2 })));
  assert.equal(s.hands.length, 2);
  assert.equal(s.hands[0].pinch, true);
  near(s.hands[0].x, 0.2, 0.01);
  assert.equal(s.hands[1].pinch, false);
  near(s.hands[1].x, 0.8, 0.01);
});

test('a third hand in a frame is ignored', () => {
  const tr = createTracker();
  const s = tr.update(frame(0, raw(0.1, 0.5), raw(0.5, 0.5), raw(0.9, 0.5)));
  assert.equal(s.hands.length, 2);
});

test('reset forgets everything', () => {
  const tr = createTracker();
  tr.update(frame(0, raw(0.5, 0.5, { pinchDist: 0.1 })));
  tr.reset();
  const s = tr.update(frame(0.01));
  assert.equal(s.present, false);
  assert.equal(s.pinchEnd, false);
});

// ---- replay source ----

test('replay source returns frames in order, at most one per call, latest due frame', () => {
  const frames = [0, 0.1, 0.2, 0.3].map((t) => ({ t, hands: [raw(t, 0.5)] }));
  const src = createReplaySource(frames);
  assert.equal(src.read(-1), null);
  assert.equal(src.read(0).t, 0);
  assert.equal(src.read(0), null);
  assert.equal(src.read(0.05), null);
  assert.equal(src.read(0.25).t, 0.2, 'skips to the latest due frame');
  assert.equal(src.read(0.25), null);
  assert.equal(src.read(1).t, 0.3);
  assert.equal(src.read(2), null, 'no loop: exhausted');
});

test('replay source loop restarts with shifted timestamps', () => {
  const frames = [0, 0.1, 0.2].map((t) => ({ t, hands: [raw(t, 0.5)] }));
  const src = createReplaySource(frames, { loop: true });
  assert.equal(src.read(0).t, 0);
  assert.equal(src.read(0.1).t, 0.1);
  assert.equal(src.read(0.2).t, 0.2);
  assert.equal(src.read(0.25), null);
  const f = src.read(0.31); // next cycle starts at 0.3
  near(f.t, 0.3, 1e-9);
  assert.equal(f.hands[0].x, 0);
  near(src.read(0.45).t, 0.4, 1e-9);
  // A big jump forward lands in a later cycle without hanging; timestamps stay monotonic.
  const g = src.read(100.05);
  assert.ok(g.t > 99.5 && g.t <= 100.05);
  // Input frames are not mutated.
  assert.equal(frames[0].t, 0);
});

test('replay source works with a single frame and an empty list', () => {
  const one = createReplaySource([{ t: 0, hands: [] }], { loop: true });
  assert.equal(one.read(0).t, 0);
  assert.ok(one.read(1) !== null);
  assert.equal(createReplaySource([]).read(5), null);
});

// ---- createHandInput ----

test('createHandInput: status transitions and start failure', async () => {
  const ok = createHandInput(createReplaySource([]));
  assert.equal(ok.status(), 'idle');
  assert.equal(ok.error(), null);
  const p = ok.start();
  assert.equal(ok.status(), 'loading');
  await p;
  assert.equal(ok.status(), 'ready');
  ok.stop();
  assert.equal(ok.status(), 'idle');

  const bad = createHandInput({
    start: async () => { throw new Error('camera blocked'); },
    stop() {},
    read() { throw new Error('should not be read'); },
  });
  await bad.start();
  assert.equal(bad.status(), 'error');
  assert.equal(bad.error(), 'camera blocked');
  const s = bad.read(1);
  assert.equal(s.present, false);
});

test('createHandInput: read never throws when the source does', async () => {
  const input = createHandInput({
    start: async () => {},
    stop() {},
    read() { throw new Error('boom'); },
  });
  await input.start();
  const s = input.read(0);
  assert.equal(s.present, false);
  assert.equal(input.status(), 'error');
  assert.equal(input.error(), 'boom');
});

test('createHandInput: repeats the last state with edges cleared, then times out', async () => {
  const frames = [{ t: 0, hands: [raw(0.4, 0.6, { pinchDist: 0.2, gesture: 'Closed_Fist' })] }];
  const input = createHandInput(createReplaySource(frames));
  await input.start();

  const first = input.read(0);
  assert.equal(first.present, true);
  assert.equal(first.pinch, true);
  assert.equal(first.pinchStart, true);

  const again = input.read(0.05);
  assert.equal(again.present, true);
  assert.equal(again.pinch, true);
  assert.equal(again.pinchStart, false);
  assert.equal(again.pinchEnd, false);
  assert.equal(again.x, first.x);
  assert.equal(again.y, first.y);
  assert.equal(again.hands.length, 1);
  assert.notEqual(again.hands, first.hands, 'hands array is not shared between states');
  assert.equal(first.pinchStart, true, 'earlier state is not mutated');

  const stillThere = input.read(0.25);
  assert.equal(stillThere.present, true);

  const lost = input.read(0.4);
  assert.equal(lost.present, false);
  assert.equal(lost.pose, 'none');
  assert.equal(lost.pinch, false);
  assert.equal(lost.pinchEnd, true);

  const after = input.read(0.5);
  assert.equal(after.present, false);
  assert.equal(after.pinchEnd, false);
});

test('createHandInput: velocity survives frames repeated between camera frames', async () => {
  // Source delivers a frame every other read (30 fps camera, 60 fps loop).
  const frames = [];
  for (let i = 0; i <= 45; i++) frames.push({ t: i * DT, hands: [raw(0.2 + 0.5 * i * DT, 0.5)] });
  const input = createHandInput(createReplaySource(frames));
  await input.start();
  let s;
  for (let t = 0; t <= 45 * DT; t += 1 / 60) s = input.read(t);
  near(s.vx, 0.5, 0.1, 'vx');
});

// ---- mouse source ----

function fakeEnv() {
  const listeners = (store) => ({
    add(type, fn) { (store[type] ||= new Set()).add(fn); },
    remove(type, fn) { store[type]?.delete(fn); },
    fire(type, ev) { for (const fn of store[type] || []) fn(ev); },
    count() { return Object.values(store).reduce((n, set) => n + set.size, 0); },
  });
  const tStore = {};
  const wStore = {};
  const t = listeners(tStore);
  const w = listeners(wStore);
  const win = { addEventListener: w.add, removeEventListener: w.remove };
  const target = {
    addEventListener: t.add,
    removeEventListener: t.remove,
    getBoundingClientRect: () => ({ left: 100, top: 50, width: 400, height: 200 }),
    ownerDocument: { defaultView: win },
  };
  return { target, t, w };
}

test('mouse source: position, pinch, gesture keys, presence', async () => {
  const { target, t, w } = fakeEnv();
  const src = createMouseSource(target);
  await src.start();

  assert.deepEqual(src.read(0), { t: 0, hands: [] }, 'not present before the pointer enters');

  t.fire('pointermove', { clientX: 300, clientY: 150, buttons: 0 });
  let f = src.read(1);
  assert.equal(f.t, 1);
  assert.equal(f.hands.length, 1);
  near(f.hands[0].x, 0.5, 1e-9);
  near(f.hands[0].y, 0.5, 1e-9);
  assert.equal(f.hands[0].pinchDist, 1.0);
  assert.equal(f.hands[0].gesture, 'None');
  // Frames are returned on every call so velocity works.
  assert.ok(src.read(1.016));

  t.fire('pointerdown', { clientX: 100, clientY: 50, button: 0, buttons: 1 });
  f = src.read(2);
  assert.equal(f.hands[0].pinchDist, 0.1);
  assert.equal(f.hands[0].x, 0);
  assert.equal(f.hands[0].y, 0);
  w.fire('pointerup', { button: 0 });
  assert.equal(src.read(3).hands[0].pinchDist, 1.0);

  const keys = { 1: 'Closed_Fist', 2: 'Open_Palm', 3: 'Victory', 4: 'Thumb_Up', 5: 'Pointing_Up', 0: 'None' };
  for (const [key, name] of Object.entries(keys)) {
    w.fire('keydown', { key });
    assert.equal(src.read(4).hands[0].gesture, name, `key ${key}`);
  }
  w.fire('keydown', { key: '0' });
  w.fire('keydown', { key: '3' });
  w.fire('keydown', { key: 'a' });
  assert.equal(src.read(5).hands[0].gesture, 'Victory', 'other keys are ignored');

  t.fire('pointerleave', {});
  assert.deepEqual(src.read(6).hands, []);

  src.stop();
  assert.equal(t.count(), 0, 'target listeners removed');
  assert.equal(w.count(), 0, 'window listeners removed');
});

test('mouse source works end to end through createHandInput', async () => {
  const { target, t, w } = fakeEnv();
  const input = createHandInput(createMouseSource(target));
  await input.start();
  assert.equal(input.status(), 'ready');
  t.fire('pointermove', { clientX: 300, clientY: 150, buttons: 0 });
  w.fire('keydown', { key: '2' });
  let s;
  for (let i = 0; i < 10; i++) s = input.read(i * DT);
  assert.equal(s.present, true);
  assert.equal(s.pose, 'palm');
  near(s.x, 0.5, 1e-9);
  t.fire('pointerdown', { clientX: 300, clientY: 150, button: 0, buttons: 1 });
  s = input.read(10 * DT);
  assert.equal(s.pinchStart, true);
  input.stop();
});

// ---- importability ----

test('camera.js and mouse.js import in Node without touching browser globals', async () => {
  const cam = await import('../src/core/sources/camera.js');
  const mouse = await import('../src/core/sources/mouse.js');
  assert.equal(typeof cam.createCameraSource, 'function');
  assert.equal(typeof mouse.createMouseSource, 'function');
  const src = cam.createCameraSource();
  assert.equal(typeof src.start, 'function');
  assert.equal(typeof src.stop, 'function');
  assert.equal(src.read(0), null, 'read before start is a no-op');
  src.stop(); // safe without start
  await assert.rejects(src.start(), 'start fails cleanly where there is no camera API');
});

// ---- HandState v2: landmarks, held, aspect (CONTRACTS.md section 7) ----

test('reduceLandmarks maps all 21 landmarks like x/y: mirrored, boxMargin stretched', () => {
  const m = TUNING.boxMargin;
  const span = 1 - 2 * m;
  const lm = makeLandmarks({ px: 0.3, py: 0.4 });
  const r = reduceLandmarks(lm, 'Open_Palm', 'Left');
  assert.equal(r.landmarks.length, 21);
  for (let i = 0; i < 21; i++) {
    near(r.landmarks[i].x, ((1 - lm[i].x) - m) / span, 1e-12, `lx${i}`);
    near(r.landmarks[i].y, (lm[i].y - m) / span, 1e-12, `ly${i}`);
    assert.deepEqual(Object.keys(r.landmarks[i]).sort(), ['x', 'y'], 'plain {x, y} points');
  }
  // the palm centre of the mapped landmarks is exactly the (unclamped) x/y
  const c = [0, 5, 9, 13, 17].reduce((a, i) => ({ x: a.x + r.landmarks[i].x / 5, y: a.y + r.landmarks[i].y / 5 }), { x: 0, y: 0 });
  near(c.x, r.x, 1e-12);
  near(c.y, r.y, 1e-12);
});

test('reduceLandmarks landmarks are NOT clamped to 0..1 (x/y still are)', () => {
  const m = TUNING.boxMargin;
  const span = 1 - 2 * m;
  const lm = makeLandmarks({ px: 0.97, py: 0.02 });
  const r = reduceLandmarks(lm, 'None', 'Right');
  assert.equal(r.x, 0);   // mirrored 0.03 < margin -> clamped
  assert.equal(r.y, 0);
  assert.ok(r.landmarks[0].x < 0, 'landmark x below 0');
  assert.ok(r.landmarks.some((p) => p.y < 0), 'landmark y below 0');
  near(r.landmarks[9].y, (0.02 - 0.1 - m) / span, 1e-12);
  const far = reduceLandmarks(makeLandmarks({ px: 0.02, py: 0.99, d: 0.05 }), 'None', 'Right');
  assert.ok(far.landmarks.some((p) => p.x > 1) && far.landmarks.some((p) => p.y > 1));
});

test('reduceLandmarks landmarks are not smoothed (raw mapping every frame)', () => {
  const t = createTracker();
  const r1 = reduceLandmarks(makeLandmarks({ px: 0.4, py: 0.5 }), 'None', 'Right');
  const r2 = reduceLandmarks(makeLandmarks({ px: 0.5, py: 0.5 }), 'None', 'Right');
  t.update(frame(0, r1));
  const s = t.update(frame(DT, r2));
  for (let i = 0; i < 21; i++) {
    near(s.landmarks[i].x, r2.landmarks[i].x, 1e-12, `lx${i}`);
    near(s.landmarks[i].y, r2.landmarks[i].y, 1e-12, `ly${i}`);
  }
  assert.ok(Math.abs(s.x - r2.x) > 1e-6, 'x itself is smoothed, the landmarks are not');
});

test('tracker exposes landmarks, held and aspect on the state and on each hand', () => {
  const t = createTracker();
  const a = reduceLandmarks(makeLandmarks({ px: 0.4, py: 0.5 }), 'None', 'Right');
  const b = reduceLandmarks(makeLandmarks({ px: 0.6, py: 0.5 }), 'None', 'Left');
  const s = t.update({ t: 0, hands: [a, b], aspect: 16 / 9 });
  assert.equal(s.held, false);
  assert.equal(s.aspect, 16 / 9);
  assert.equal(s.landmarks, a.landmarks);
  assert.equal(s.hands.length, 2);
  assert.equal(s.hands[0].landmarks, a.landmarks);
  assert.equal(s.hands[1].landmarks, b.landmarks);
  assert.equal(s.hands[0].held, false);
  assert.equal(s.hands[1].held, false);
});

test('a hand without landmarks (mouse-like raw hand) reports landmarks null', () => {
  const t = createTracker();
  const s = t.update(frame(0, raw(0.5, 0.5)));
  assert.equal(s.landmarks, null);
  assert.equal(s.hands[0].landmarks, null);
  assert.equal(s.held, false);
});

test('held: the last landmarks are kept while inside lostGrace, then the hand is gone', () => {
  const t = createTracker();
  const a = reduceLandmarks(makeLandmarks({ px: 0.4, py: 0.5 }), 'None', 'Right');
  t.update(frame(0, a));
  const s = t.update(frame(0.1));
  assert.equal(s.present, true);
  assert.equal(s.held, true);
  assert.equal(s.hands[0].held, true);
  assert.equal(s.landmarks, a.landmarks);
  assert.equal(s.hands[0].landmarks, a.landmarks);
  const back = t.update(frame(0.15, a));
  assert.equal(back.held, false);
  t.update(frame(0.2));
  const gone = t.update(frame(0.2 + TUNING.lostGrace + 0.05));
  assert.equal(gone.present, false);
  assert.equal(gone.held, false);
  assert.equal(gone.landmarks, null);
});

test('only the primary hand being held sets the top-level held', () => {
  const t = createTracker();
  const a = reduceLandmarks(makeLandmarks({ px: 0.4, py: 0.5 }), 'None', 'Right');
  const b = reduceLandmarks(makeLandmarks({ px: 0.6, py: 0.5 }), 'None', 'Left');
  t.update({ t: 0, hands: [a, b] });
  const s = t.update({ t: 0.1, hands: [b] });
  assert.equal(s.hands[0].held, true);
  assert.equal(s.held, true);
  assert.equal(s.hands[1].held, false);
  assert.equal(s.landmarks, a.landmarks, 'the primary keeps its own landmarks');
});

test('aspect defaults to 4/3, passes through, and is remembered from the last frame that had it', () => {
  const t = createTracker();
  assert.equal(t.update(frame(0, raw(0.5, 0.5))).aspect, 4 / 3);
  assert.equal(t.update({ t: DT, hands: [raw(0.5, 0.5)], aspect: 1.5 }).aspect, 1.5);
  assert.equal(t.update(frame(2 * DT, raw(0.5, 0.5))).aspect, 1.5, 'frame without aspect: remembered');
  assert.equal(t.update(frame(3 * DT)).aspect, 1.5, 'held frame: remembered');
  assert.equal(t.update({ t: 5, hands: [], aspect: 1.0 }).aspect, 1.0, 'empty (lost) state still carries it');
  assert.equal(t.update({ t: 5.1, hands: [raw(0.5, 0.5)], aspect: 0 }).aspect, 1.0, 'a bad aspect is ignored');
  assert.equal(t.update({ t: 5.2, hands: [raw(0.5, 0.5)], aspect: NaN }).aspect, 1.0);
  t.reset();
  assert.equal(t.update(frame(6, raw(0.5, 0.5))).aspect, 4 / 3, 'reset forgets it');
});

test('createHandInput repeat path keeps landmarks, held and aspect', async () => {
  const lm = reduceLandmarks(makeLandmarks({ px: 0.4, py: 0.5 }), 'Open_Palm', 'Right');
  const input = createHandInput(createReplaySource([{ t: 0, hands: [lm], aspect: 16 / 9 }]));
  await input.start();
  const first = input.read(0);
  assert.equal(first.landmarks, lm.landmarks);
  assert.equal(first.aspect, 16 / 9);
  const again = input.read(0.05); // no new frame: repeated state
  assert.equal(again.landmarks, lm.landmarks);
  assert.equal(again.aspect, 16 / 9);
  assert.equal(again.held, false);
  assert.equal(again.hands[0].landmarks, lm.landmarks);
  assert.equal(again.hands[0].held, false);
  // past lostGrace with no frames: the tracker retires the hand, aspect is still remembered
  const gone = input.read(1);
  assert.equal(gone.present, false);
  assert.equal(gone.landmarks, null);
  assert.equal(gone.aspect, 16 / 9);
});

test('createHandInput: held frames from the source surface as held with the last landmarks', async () => {
  const lm = reduceLandmarks(makeLandmarks({ px: 0.4, py: 0.5 }), 'None', 'Right');
  const frames = [
    { t: 0, hands: [lm], aspect: 4 / 3 },
    { t: 0.1, hands: [], aspect: 4 / 3 },
  ];
  const input = createHandInput(createReplaySource(frames));
  await input.start();
  input.read(0);
  const s = input.read(0.1);
  assert.equal(s.present, true);
  assert.equal(s.held, true);
  assert.equal(s.landmarks, lm.landmarks);
  const rep = input.read(0.12); // repeated
  assert.equal(rep.held, true);
  assert.equal(rep.landmarks, lm.landmarks);
});

test('the mouse source gives a v2 state without landmarks', async () => {
  const { target, t } = fakeEnv();
  const input = createHandInput(createMouseSource(target));
  await input.start();
  t.fire('pointermove', { clientX: 300, clientY: 150, buttons: 0 });
  let s;
  for (let i = 0; i < 3; i++) s = input.read(i * DT);
  assert.equal(s.present, true);
  assert.equal(s.landmarks, null);
  assert.equal(s.held, false);
  assert.equal(s.aspect, 4 / 3);
  input.stop();
});

// ---- fingertip blade (`point`), CONTRACTS.md section 11 ----
{
  const { createTracker: mk } = await import('../src/core/tracker.js');
  // A hand in mapped landmark units: wrist at the bottom, fingers pointing up. `ext` = extended fingers [index, middle, ring, pinky].
  const shape = (cx, cy, ext) => {
    const lm = Array.from({ length: 21 }, () => ({ x: cx, y: cy + 0.1 }));
    lm[0] = { x: cx, y: cy + 0.12 };
    const cols = [-0.03, -0.01, 0.01, 0.03];
    [5, 9, 13, 17].forEach((mcp, f) => {
      const x = cx + cols[f];
      lm[mcp] = { x, y: cy };
      lm[mcp + 1] = { x, y: cy - 0.04 };                       // pip
      lm[mcp + 2] = { x, y: ext[f] ? cy - 0.07 : cy - 0.02 };  // dip
      lm[mcp + 3] = { x, y: ext[f] ? cy - 0.10 : cy + 0.01 };  // tip
    });
    return lm;
  };
  const raw = (x, y, ext) => ({ x, y, pinchDist: 1, gesture: 'None', handedness: 'Right', landmarks: shape(x, y, ext) });

  test('point: index out with ring and pinky curled is active, on the fingertip', () => {
    const tr = mk();
    const h = tr.update({ t: 0, hands: [raw(0.5, 0.5, [true, false, false, false])] });
    assert.equal(h.point.active, true);
    assert.ok(h.point.y < h.y - 0.05, 'the blade is above the palm, at the fingertip');
    assert.equal(h.hands[0].point.active, true);
  });

  test('point: index + middle is active; open palm and fist are not', () => {
    assert.equal(mk().update({ t: 0, hands: [raw(0.5, 0.5, [true, true, false, false])] }).point.active, true);
    assert.equal(mk().update({ t: 0, hands: [raw(0.5, 0.5, [true, true, true, true])] }).point.active, false);
    assert.equal(mk().update({ t: 0, hands: [raw(0.5, 0.5, [false, false, false, false])] }).point.active, false);
  });

  test('point: survives pointGrace after the shape is lost, then turns off', () => {
    const tr = mk();
    tr.update({ t: 0, hands: [raw(0.5, 0.5, [true, false, false, false])] });
    assert.equal(tr.update({ t: 0.1, hands: [raw(0.5, 0.5, [true, true, true, true])] }).point.active, true);
    assert.equal(tr.update({ t: 0.3, hands: [raw(0.5, 0.5, [true, true, true, true])] }).point.active, false);
  });

  test('point: a moving fingertip reports speed; without landmarks the hand itself is the blade', () => {
    const tr = mk();
    let h;
    for (let i = 0; i <= 10; i++) h = tr.update({ t: i / 30, hands: [raw(0.2 + i * 0.05, 0.5, [true, false, false, false])] });
    assert.ok(h.point.speed > 0.8, `speed ${h.point.speed}`);
    const m = mk().update({ t: 0, hands: [{ x: 0.3, y: 0.4, pinchDist: 1, gesture: 'None', handedness: '' }] });
    assert.deepEqual([m.point.active, m.point.x, m.point.y], [true, 0.3, 0.4]);
  });
}

// ---- aim: the cursor spot between thumb and index ----

function settle(tr, lm, t0 = 0) {
  let s;
  for (let i = 0; i < 60; i++) s = tr.update(frame(t0 + i * DT, reduceLandmarks(lm, 'None', 'Right')));
  return s;
}

test('aim: sits between the thumb and index tips and stays put while the pinch closes', () => {
  const tr = createTracker();
  const open = settle(tr, makeLandmarks({ px: 0.5, py: 0.55, gap: 0.2 }));
  assert.equal(open.pinch, false);
  near(open.aim.x, open.x, 1e-6, 'tips are symmetric around the palm');
  assert.ok(open.aim.y < open.y - 0.1, 'above the palm, where the fingers are');
  const shut = settle(tr, makeLandmarks({ px: 0.5, py: 0.55, gap: 0.02 }), 60 * DT);
  assert.equal(shut.pinch, true);
  near(shut.aim.x, open.aim.x, 1e-3, 'x');
  near(shut.aim.y, open.aim.y, 1e-3, 'y');
  assert.equal(shut.hands[0].aim, shut.aim);
});

test('aim: every edge of the screen is reachable, and it moves one way with the hand', () => {
  const at = (px, py) => settle(createTracker(), makeLandmarks({ px, py })).aim;
  near(at(0.5, 0.86).y, 1, 1e-3, 'bottom');
  near(at(0.5, 0.14).y, 0, 1e-3, 'top');
  near(at(0.14, 0.5).x, 1, 1e-3, 'right');
  near(at(0.86, 0.5).x, 0, 1e-3, 'left');
  let last = -1;
  for (let py = 0.5; py <= 0.85; py += 0.02) {
    const { y } = at(0.5, py);
    assert.ok(y > last, `y grows at ${py}`);
    last = y;
  }
});

test('aim: null without landmarks (mouse), so the hand position is used', () => {
  const s = createTracker().update(frame(0, raw(0.3, 0.4)));
  assert.equal(s.aim, null);
});

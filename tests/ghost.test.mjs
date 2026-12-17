// Hand outline tests (src/ui/ghost.js). node:test + node:assert only.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GHOST, GHOST_SCALE, GHOST_SMOOTH_TAU,
  poseHand, placeHand, drawHandGhost, createGhostLayer,
} from '../src/ui/ghost.js';
import { fakeG, makeHand } from './helpers.mjs';

const W = 1280;
const H = 720;
const S = H * GHOST_SCALE;
const DT = 1 / 60;
const POSES = ['none', 'fist', 'palm', 'victory', 'thumb_up', 'point', 'pinch'];

function near(actual, expected, tol, msg) {
  assert.ok(Math.abs(actual - expected) <= tol, `${msg || 'value'}: ${actual} not within ${tol} of ${expected}`);
}

function palm(pts) {
  let x = 0;
  let y = 0;
  for (const i of [0, 5, 9, 13, 17]) { x += pts[i].x; y += pts[i].y; }
  return { x: x / 5, y: y / 5 };
}

// A hand with known landmarks: the synthetic palm in "landmark units" (0..1), shifted to (0.4, 0.6).
function landmarkHand(over = {}) {
  const lm = poseHand('palm').map((p) => ({ x: p.x * 0.4 + 0.2, y: p.y * 0.4 + 0.3 }));
  return makeHand({ present: true, x: 0.5, y: 0.5, aspect: 2, landmarks: lm, ...over });
}

function run(layer, seconds, hand) {
  const n = Math.max(1, Math.round(seconds / DT));
  for (let i = 0; i < n; i++) layer.update(DT, hand);
}

const NONE = makeHand();

/* ---------------- constants ---------------- */

test('exports the state presets and tuning constants', () => {
  for (const k of ['ok', 'weak', 'lost']) {
    assert.equal(typeof GHOST[k].color, 'string');
    assert.ok(GHOST[k].alpha > 0 && GHOST[k].alpha <= 1);
  }
  assert.notEqual(GHOST.ok.color, GHOST.weak.color);
  assert.notEqual(GHOST.ok.color, GHOST.lost.color);
  assert.ok(GHOST_SCALE > 0 && GHOST_SCALE <= 1.5);
  assert.ok(GHOST_SMOOTH_TAU >= 0.03 && GHOST_SMOOTH_TAU <= 0.07);
});

/* ---------------- poseHand / placeHand ---------------- */

test('poseHand returns 21 finite points for every pose, with and without t', () => {
  for (const pose of POSES) {
    for (const t of [0, 1.7, 123.4]) {
      const pts = poseHand(pose, t);
      assert.equal(pts.length, 21, pose);
      for (const p of pts) {
        assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y), `${pose} t=${t}`);
      }
    }
  }
  assert.equal(poseHand('palm').length, 21);
  assert.equal(poseHand('no_such_pose').length, 21);
});

test('poseHand poses are distinct and sensible', () => {
  const tip = (pts, i) => pts[i];
  const palmH = poseHand('palm');
  const fist = poseHand('fist');
  const point = poseHand('point');
  const relaxed = poseHand('none');
  // an open palm reaches higher (smaller y) than a fist at the middle fingertip
  assert.ok(tip(palmH, 12).y < tip(fist, 12).y - 0.2);
  // point: index extended, middle curled
  assert.ok(tip(point, 8).y < tip(point, 12).y - 0.1);
  // 'none' is a relaxed hand: different from palm and fist
  assert.ok(tip(relaxed, 12).y > tip(palmH, 12).y + 0.05);
  assert.ok(tip(relaxed, 12).y < tip(fist, 12).y);
  // pinch: thumb tip lands on the index tip
  const pinch = poseHand('pinch');
  near(pinch[4].x, pinch[8].x, 0.02, 'pinch x');
  near(pinch[4].y, pinch[8].y, 0.02, 'pinch y');
  // victory: index and middle up, ring curled
  const v = poseHand('victory');
  assert.ok(v[8].y < v[16].y - 0.1 && v[12].y < v[16].y - 0.1);
});

test('poseHand stays inside a loose unit box', () => {
  for (const pose of POSES) {
    for (const p of poseHand(pose, 2)) {
      assert.ok(p.x > -0.2 && p.x < 1.2 && p.y > -0.2 && p.y < 1.2, `${pose} ${p.x},${p.y}`);
    }
  }
});

test('placeHand centres, scales, mirrors and rotates', () => {
  const unit = [{ x: 0.5, y: 0.5 }, { x: 1, y: 0.5 }, { x: 0.5, y: 0 }];
  const a = placeHand(unit, 100, 200, 50);
  assert.deepEqual(a.map((p) => [p.x, p.y]), [[100, 200], [125, 200], [100, 175]]);
  const m = placeHand(unit, 100, 200, 50, { mirror: true });
  assert.deepEqual(m.map((p) => [p.x, p.y]), [[100, 200], [75, 200], [100, 175]]);
  const r = placeHand(unit, 0, 0, 2, { rot: Math.PI / 2 });
  near(r[1].x, 0, 1e-9);
  near(r[1].y, 1, 1e-9); // (+0.5 * size) along x, rotated 90 degrees -> +y
  const full = placeHand(poseHand('palm'), 640, 360, 300);
  assert.equal(full.length, 21);
  // does not mutate the input
  assert.equal(unit[1].x, 1);
});

/* ---------------- layer: placement ---------------- */

test('placement rule: palm centre on hand.x/y, offsets scaled by aspect and S', () => {
  const layer = createGhostLayer({ W, H });
  const hand = landmarkHand({ x: 0.3, y: 0.7, aspect: 2 });
  layer.update(DT, hand);
  const pts = layer.points();
  assert.equal(pts.length, 21);
  const lm = hand.landmarks;
  const c = palm(lm);
  for (let i = 0; i < 21; i++) {
    near(pts[i].x, 0.3 * W + (lm[i].x - c.x) * 2 * S, 1e-6, `x${i}`);
    near(pts[i].y, 0.7 * H + (lm[i].y - c.y) * S, 1e-6, `y${i}`);
  }
  const pc = palm(pts);
  near(pc.x, 0.3 * W, 1e-6, 'palm centre x');
  near(pc.y, 0.7 * H, 1e-6, 'palm centre y');
});

test('the aspect factor only stretches x', () => {
  const a = createGhostLayer({ W, H });
  const b = createGhostLayer({ W, H });
  a.update(DT, landmarkHand({ aspect: 1 }));
  b.update(DT, landmarkHand({ aspect: 2 }));
  const pa = a.points();
  const pb = b.points();
  const ca = palm(pa);
  const cb = palm(pb);
  for (let i = 0; i < 21; i++) {
    near(pb[i].x - cb.x, 2 * (pa[i].x - ca.x), 1e-6, `dx${i}`);
    near(pb[i].y - cb.y, pa[i].y - ca.y, 1e-6, `dy${i}`);
  }
});

test('landmarks outside 0..1 are fine (not clamped)', () => {
  const layer = createGhostLayer({ W, H });
  const lm = poseHand('palm').map((p) => ({ x: p.x * 0.4 - 0.5, y: p.y * 0.4 + 1.2 }));
  layer.update(DT, makeHand({ present: true, x: 0.02, y: 0.98, aspect: 4 / 3, landmarks: lm }));
  for (const p of layer.points()) assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y));
});

test('mouse fallback: no landmarks -> synthetic pose placed on the pointer', () => {
  const layer = createGhostLayer({ W, H });
  const hand = makeHand({ present: true, x: 0.25, y: 0.4, pose: 'fist', landmarks: null });
  layer.update(DT, hand);
  const pts = layer.points();
  assert.equal(pts.length, 21);
  const c = palm(pts);
  near(c.x, 0.25 * W, 1e-6, 'x');
  near(c.y, 0.4 * H, 1e-6, 'y');
  // pinch wins over pose
  const l2 = createGhostLayer({ W, H });
  l2.update(DT, makeHand({ present: true, x: 0.5, y: 0.5, pose: 'palm', pinch: true }));
  const q = l2.points();
  near(q[4].x, q[8].x, 8, 'thumb on index when pinching');
  near(q[4].y, q[8].y, 8, 'thumb on index when pinching');
  // the pose changes the shape: a palm reaches higher above its centre than a fist
  const l3 = createGhostLayer({ W, H });
  l3.update(DT, makeHand({ present: true, x: 0.25, y: 0.4, pose: 'palm' }));
  assert.ok(l3.points()[12].y < pts[12].y - 20);
});

test('points() is null until a hand was seen, then keeps the last points after loss', () => {
  const layer = createGhostLayer({ W, H });
  assert.equal(layer.points(), null);
  layer.update(DT, NONE);
  assert.equal(layer.points(), null);
  layer.update(DT, landmarkHand());
  const first = layer.points().map((p) => ({ ...p }));
  layer.update(DT, NONE);
  assert.deepEqual(layer.points().map((p) => ({ ...p })), first);
});

/* ---------------- layer: smoothing ---------------- */

test('smoothing: exponential with the exported time constant', () => {
  const layer = createGhostLayer({ W, H });
  layer.update(DT, landmarkHand({ x: 0.5 }));
  const x0 = layer.points()[9].x;
  // the hand moves 0.05 (64 px) in one step of dt = tau
  layer.update(GHOST_SMOOTH_TAU, landmarkHand({ x: 0.55 }));
  const moved = layer.points()[9].x - x0;
  near(moved, 0.05 * W * (1 - Math.exp(-1)), 1e-6, 'one time constant');
  // it converges
  for (let i = 0; i < 60; i++) layer.update(DT, landmarkHand({ x: 0.55 }));
  near(layer.points()[9].x - x0, 0.05 * W, 0.01, 'converged');
});

test('smoothing is snappy: 90% of a step within about 0.15 s', () => {
  const layer = createGhostLayer({ W, H });
  layer.update(DT, landmarkHand({ x: 0.5 }));
  const x0 = layer.points()[9].x;
  run(layer, 0.15, landmarkHand({ x: 0.56 }));
  assert.ok(layer.points()[9].x - x0 > 0.9 * 0.06 * W);
});

test('a fresh hand snaps to its position (never slides in from an old one)', () => {
  const layer = createGhostLayer({ W, H });
  layer.update(DT, landmarkHand({ x: 0.2, y: 0.2 }));
  layer.update(DT, NONE);
  layer.update(DT, landmarkHand({ x: 0.8, y: 0.8 }));
  const c = palm(layer.points());
  near(c.x, 0.8 * W, 1e-6);
  near(c.y, 0.8 * H, 1e-6);
});

test('a huge jump of a present hand snaps too', () => {
  const layer = createGhostLayer({ W, H });
  layer.update(DT, landmarkHand({ x: 0.1, y: 0.1 }));
  layer.update(DT, landmarkHand({ x: 0.9, y: 0.9 }));
  const c = palm(layer.points());
  near(c.x, 0.9 * W, 1e-6);
});

test('a held hand keeps its outline in place', () => {
  const layer = createGhostLayer({ W, H });
  const hand = landmarkHand({ x: 0.4, y: 0.4 });
  layer.update(DT, hand);
  run(layer, 0.2, { ...hand, held: true });
  const c = palm(layer.points());
  near(c.x, 0.4 * W, 1e-6);
});

/* ---------------- layer: fade ---------------- */

test('auto: hidden before any hand, fades in on first detection, then out after ~1.5 s', () => {
  const layer = createGhostLayer({ W, H });
  run(layer, 1, NONE);
  assert.equal(layer.visible(), 0);
  const hand = landmarkHand();
  run(layer, 0.3, hand);
  assert.ok(layer.visible() > 0.99, `visible ${layer.visible()}`);
  run(layer, 1.0, hand); // t = 1.3
  assert.ok(layer.visible() > 0.99);
  run(layer, 0.4, hand); // t = 1.7: fading out
  assert.ok(layer.visible() < 0.99);
  run(layer, 1, hand);
  assert.equal(layer.visible(), 0);
});

test('auto: a hand that is held stays visible; after loss it fades over ~1.2 s', () => {
  const layer = createGhostLayer({ W, H });
  const hand = landmarkHand();
  run(layer, 3, hand);
  assert.equal(layer.visible(), 0);
  run(layer, 0.1, { ...hand, held: true });
  assert.equal(layer.visible(), 0, 'a dropped frame or two does not flash the outline');
  run(layer, 0.35, { ...hand, held: true });
  assert.ok(layer.visible() > 0.99);
  layer.update(DT, NONE);
  assert.ok(layer.visible() > 0.95);
  run(layer, 0.6, NONE);
  assert.ok(layer.visible() > 0.3 && layer.visible() < 0.7, `half way ${layer.visible()}`);
  run(layer, 0.7, NONE);
  assert.equal(layer.visible(), 0);
  assert.notEqual(layer.points(), null, 'the points stay, only the alpha is gone');
});

test('auto: reconnection after a loss fades in again', () => {
  const layer = createGhostLayer({ W, H });
  const hand = landmarkHand();
  run(layer, 3, hand);
  run(layer, 2, NONE);
  assert.equal(layer.visible(), 0);
  run(layer, 0.3, hand);
  assert.ok(layer.visible() > 0.99);
  run(layer, 3, hand);
  assert.equal(layer.visible(), 0);
});

test('auto: a weak tracking state keeps the outline visible', () => {
  const layer = createGhostLayer({ W, H });
  const hand = landmarkHand();
  const g = fakeG();
  run(layer, 3, hand);
  assert.equal(layer.visible(), 0);
  for (let i = 0; i < 30; i++) {
    layer.update(DT, hand);
    layer.draw(g, hand, { state: 'weak' });
  }
  assert.ok(layer.visible() > 0.99);
  for (let i = 0; i < 120; i++) {
    layer.update(DT, hand);
    layer.draw(g, hand, { state: 'ok' });
  }
  assert.equal(layer.visible(), 0);
});

test('show() forces it visible for the given time, then it fades', () => {
  const layer = createGhostLayer({ W, H });
  const hand = landmarkHand();
  run(layer, 3, hand);
  assert.equal(layer.visible(), 0);
  layer.show(1);
  run(layer, 0.5, hand);
  assert.ok(layer.visible() > 0.99);
  run(layer, 0.8, hand);
  assert.ok(layer.visible() < 0.99);
  run(layer, 1, hand);
  assert.equal(layer.visible(), 0);
  layer.show(); // default seconds
  run(layer, 1.4, hand);
  assert.ok(layer.visible() > 0.99);
});

test('always keeps it fully visible, off keeps it hidden', () => {
  const layer = createGhostLayer({ W, H });
  const hand = landmarkHand();
  layer.setMode('always');
  run(layer, 5, hand);
  assert.equal(layer.visible(), 1);
  run(layer, 5, NONE);
  assert.equal(layer.visible(), 1);
  layer.setMode('off');
  layer.update(DT, hand);
  assert.equal(layer.visible(), 0);
  layer.show(5);
  run(layer, 1, hand);
  assert.equal(layer.visible(), 0);
  layer.setMode('bogus'); // ignored
  run(layer, 1, hand);
  assert.equal(layer.visible(), 0);
  layer.setMode('auto');
  layer.show(5);
  run(layer, 1, hand);
  assert.ok(layer.visible() > 0.99);
});

/* ---------------- drawing against fakeG ---------------- */

test('drawHandGhost against fakeG never throws and draws in every state', () => {
  for (const state of ['ok', 'weak', 'lost', 'nonsense']) {
    for (const pose of POSES) {
      const g = fakeG();
      const pts = placeHand(poseHand(pose, 0.3), 640, 360, 300);
      assert.doesNotThrow(() => drawHandGhost(g, pts, {
        state, alpha: 0.8, glow: true, highlight: ['thumb', 'index', 'nope'], progress: 0.4, lineWidth: 5,
      }), `${state} ${pose}`);
      assert.ok((g.calls.stroke || 0) > 0, `${state} ${pose} drew something`);
      assert.equal(g.calls.save, g.calls.restore, 'save/restore balanced');
    }
  }
});

test('drawHandGhost ignores bad input without throwing', () => {
  const g = fakeG();
  assert.doesNotThrow(() => drawHandGhost(g, null));
  assert.doesNotThrow(() => drawHandGhost(g, []));
  assert.doesNotThrow(() => drawHandGhost(null, poseHand('palm')));
  assert.doesNotThrow(() => drawHandGhost(g, poseHand('palm').map(() => ({ x: NaN, y: 1 }))));
  assert.doesNotThrow(() => drawHandGhost(g, placeHand(poseHand('palm'), 0, 0, 0)));
  assert.doesNotThrow(() => drawHandGhost(g, placeHand(poseHand('palm'), 640, 360, 300), { alpha: 0 }));
  assert.equal(g.calls.stroke || 0, 0, 'nothing to draw for any of these');
  assert.doesNotThrow(() => drawHandGhost(g, placeHand(poseHand('palm'), 1e9, 0, 300)));
  assert.doesNotThrow(() => drawHandGhost(g, placeHand(poseHand('palm'), 640, 360, 1e7)));
});

test('layer.draw against fakeG never throws in every mode and state', () => {
  for (const mode of ['auto', 'always', 'off']) {
    for (const state of ['ok', 'weak', 'lost']) {
      const layer = createGhostLayer({ W, H });
      layer.setMode(mode);
      const g = fakeG();
      const hands = [landmarkHand(), makeHand({ present: true, x: 0.5, y: 0.5, pose: 'palm' }), NONE];
      for (const hand of hands) {
        for (let i = 0; i < 30; i++) {
          layer.update(DT, hand);
          assert.doesNotThrow(() => layer.draw(g, hand, { state, alpha: 0.9 }), `${mode} ${state}`);
        }
      }
      assert.doesNotThrow(() => layer.draw(g, hands[0]));
      assert.doesNotThrow(() => layer.draw(g, NONE, {}));
      assert.doesNotThrow(() => layer.draw(null, NONE));
    }
  }
});

test('layer.draw draws when visible, nothing when off or faded out or never seen', () => {
  const layer = createGhostLayer({ W, H });
  const hand = landmarkHand();
  const g0 = fakeG();
  layer.draw(g0, hand);
  assert.equal(g0.calls.save || 0, 0, 'nothing seen yet');
  layer.update(DT, hand);
  run(layer, 0.2, hand);
  const g1 = fakeG();
  layer.draw(g1, hand);
  assert.ok((g1.calls.stroke || 0) > 0);
  layer.setMode('off');
  layer.update(DT, hand);
  const g2 = fakeG();
  layer.draw(g2, hand);
  assert.equal(g2.calls.save || 0, 0);
  layer.setMode('auto');
  run(layer, 4, hand);
  const g3 = fakeG();
  layer.draw(g3, hand);
  assert.equal(g3.calls.save || 0, 0, 'faded out');
});

test('a lost hand is drawn in the lost style whatever the caller passes', () => {
  const layer = createGhostLayer({ W, H });
  const hand = landmarkHand();
  run(layer, 0.2, hand);
  layer.update(DT, NONE);
  const g = fakeG();
  layer.draw(g, NONE, { state: 'ok' });
  assert.equal(g.strokeStyle, GHOST.lost.color);
});

test('drawing leaves the layer state alone (idempotent points)', () => {
  const layer = createGhostLayer({ W, H });
  const hand = landmarkHand();
  layer.update(DT, hand);
  const before = layer.points().map((p) => ({ ...p }));
  layer.draw(fakeG(), hand);
  assert.deepEqual(layer.points().map((p) => ({ ...p })), before);
});

test('layer update tolerates bad arguments', () => {
  const layer = createGhostLayer();
  assert.doesNotThrow(() => layer.update(NaN, landmarkHand()));
  assert.doesNotThrow(() => layer.update(-1, NONE));
  assert.doesNotThrow(() => layer.update(DT, null));
  assert.doesNotThrow(() => layer.update(DT, makeHand({ present: true, x: NaN, y: 0.5 })));
  assert.doesNotThrow(() => layer.show(NaN));
  assert.doesNotThrow(() => layer.show(-3));
});

/* ---------------- offscreen compositing path (keep last: it installs a fake document) ---------------- */

test('with a document, the outline composites through ONE reused offscreen canvas', () => {
  const made = [];
  const prevDoc = globalThis.document;
  globalThis.document = {
    createElement(tag) {
      assert.equal(tag, 'canvas');
      const ctx = fakeG();
      const c = { width: 300, height: 300, getContext: () => ctx, ctx };
      made.push(c);
      return c;
    },
  };
  try {
    const g = fakeG();
    const small = placeHand(poseHand('palm'), 200, 200, 120);
    const big = placeHand(poseHand('fist'), 640, 360, 420);
    for (let i = 0; i < 10; i++) {
      drawHandGhost(g, big, { state: 'ok', highlight: ['index'], progress: 0.5 });
      drawHandGhost(g, small, { state: 'weak', glow: false });
    }
    assert.equal(made.length, 1, 'one offscreen canvas, created lazily and reused');
    assert.ok((g.calls.drawImage || 0) >= 20, 'composited with drawImage');
    assert.ok(made[0].ctx.calls.clearRect > 0);
    assert.ok(made[0].width >= 256 && made[0].width <= 1024, `offscreen width ${made[0].width}`);
    assert.equal(g.calls.save, g.calls.restore);
  } finally {
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
  }
});

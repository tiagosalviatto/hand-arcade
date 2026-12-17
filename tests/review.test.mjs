// Regression tests for defects found by the independent review (Phase D).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createTracker } from '../src/core/tracker.js';
import * as slice from '../src/games/slice.js';
import * as rps from '../src/games/rps.js';
import * as kit from '../src/ui/kit.js';
import { CLOSE_RECT } from '../src/ui/cursor.js';
import { fakeCtx, makeHand, emptyHand } from './helpers.mjs';

const DT = 1 / 30;
const rawHand = (x, y, extra = {}) => ({ x, y, pinchDist: 1, gesture: 'None', handedness: '', ...extra });

test('tracker: the primary hand stays primary when the recognizer lists hands in another order', () => {
  const tr = createTracker();
  let s;
  for (let i = 0; i < 10; i++) {
    s = tr.update({ t: i * DT, hands: [rawHand(0.2, 0.5, { handedness: 'Left' }), rawHand(0.8, 0.5, { handedness: 'Right' })] });
  }
  const primaryId = s.hands[0].id;
  s = tr.update({ t: 10 * DT, hands: [rawHand(0.8, 0.5, { handedness: 'Right' }), rawHand(0.2, 0.5, { handedness: 'Left' })] });
  assert.equal(s.hands[0].id, primaryId);
  assert.ok(Math.abs(s.x - 0.2) < 0.01, `primary x jumped to ${s.x}`);
});

test('tracker: a hand that drops out and returns far away restarts with velocity 0', () => {
  const tr = createTracker();
  let s;
  for (let i = 0; i < 10; i++) s = tr.update({ t: i * DT, hands: [rawHand(0.2, 0.5)] });
  let t = 10 * DT;
  for (let i = 0; i < 5; i++) { s = tr.update({ t, hands: [] }); t += DT; } // ~0.17 s gap, inside the grace
  s = tr.update({ t, hands: [rawHand(0.8, 0.5)] });
  assert.equal(s.present, true);
  assert.equal(s.speed, 0, `teleport read as speed ${s.speed}`);
});

function twoHands(a, b) {
  const h = makeHand({ present: true, x: a.x, y: a.y, vx: a.vx || 0, vy: 0 });
  h.hands = [a, b].map((p) => ({ id: p.id, x: p.x, y: p.y, vx: p.vx || 0, vy: 0, speed: Math.abs(p.vx || 0), pinch: false, pose: 'none', handedness: '' }));
  return h;
}

test('slice: swapping the order of two hands does not draw a phantom cut between them', () => {
  const saved = slice.TUNING.autoSpawn;
  const savedG = slice.TUNING.gravity;
  slice.TUNING.autoSpawn = false;
  slice.TUNING.gravity = 0;
  try {
    const game = slice.createGame(fakeCtx());
    game.start();
    if (game.skipTutorial) game.skipTutorial();
    game.spawn('floppy', 640, 360, 0, 0); // screen centre, between the two hands
    const A = { id: 1, x: 0.2, y: 0.5 };
    const B = { id: 2, x: 0.8, y: 0.5 };
    game.update(1 / 60, twoHands(A, B));
    // Order flips, and B is moving fast a short distance (nowhere near the item).
    game.update(1 / 60, twoHands({ ...B, x: 0.84, vx: 3 }, A));
    assert.equal(game.state.score, 0);
    assert.equal(game.state.items.length, 1);
  } finally {
    slice.TUNING.autoSpawn = saved;
    slice.TUNING.gravity = savedG;
  }
});

test('close button is reachable from the top-right screen corner', () => {
  const corner = makeHand({ present: true, x: 1, y: 0 });
  assert.equal(kit.hit(corner, CLOSE_RECT.x, CLOSE_RECT.y, CLOSE_RECT.w, CLOSE_RECT.h), true);
});

test('end screen ignores a pinch during the first moments after the game ends', () => {
  const ctx = fakeCtx({ kit, rng: () => 0 }); // cpu always plays 'fist'
  const game = rps.createGame(ctx);
  game.start();
  if (game.skipTutorial) game.skipTutorial();
  const palm = makeHand({ present: true, pose: 'palm', poseHeld: 1 });
  for (let i = 0; i < 60 * 30 && game.state.phase !== 'over'; i++) game.update(1 / 60, palm);
  assert.equal(game.state.phase, 'over');
  const b = kit.END_BUTTONS.exit;
  const pinch = makeHand({ present: true, x: (b.x + b.w / 2) / 1280, y: (b.y + b.h / 2) / 720, pinch: true, pinchStart: true });
  game.update(1 / 60, pinch); // immediately: must be ignored
  assert.equal(ctx.log.exits, 0);
  for (let i = 0; i < 60; i++) game.update(1 / 60, emptyHand());
  game.update(1 / 60, pinch); // after the guard: accepted
  assert.equal(ctx.log.exits, 1);
});

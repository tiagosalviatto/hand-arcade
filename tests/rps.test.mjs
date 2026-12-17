import test from 'node:test';
import assert from 'node:assert/strict';
import * as kit from '../src/ui/kit.js';
import { meta, TUNING, createGame, judge, readPlayerMove, MOVES } from '../src/games/rps.js';
import { fakeCtx, fakeG, fixedRng, run, runUntil, makeHand, emptyHand } from './helpers.mjs';

TUNING.endGuard = 0; // the end-screen guard is covered by tests/review.test.mjs

// rng values that make the computer pick each move: floor(r * 3)
const CPU = { fist: 0.0, palm: 0.4, victory: 0.8 };

function setup(cpuMoves = ['fist']) {
  const ctx = fakeCtx({ kit, rng: fixedRng(cpuMoves.map((m) => CPU[m])) });
  const game = createGame(ctx);
  game.start();
  return { ctx, game };
}

const showing = (pose, poseHeld = 1) => makeHand({ present: true, x: 0.5, y: 0.5, pose, poseHeld });
const reach = (game, phase, hand = emptyHand()) => runUntil(game, (s) => s.phase === phase, hand, 30);

function pinchAt(button) {
  return makeHand({
    present: true,
    x: (button.x + button.w / 2) / 1280,
    y: (button.y + button.h / 2) / 720,
    pinch: true,
    pinchStart: true,
  });
}

test('meta and TUNING', () => {
  assert.deepEqual(meta, { id: 'rps', title: 'Pedra, Papel, Tesoura', icon: 'icon_rps' });
  for (const k of ['introTime', 'countdownTick', 'minPoseHeld', 'retryTime', 'revealTime', 'winScore']) {
    assert.equal(typeof TUNING[k], 'number', k);
  }
});

test('judge covers all 9 combinations', () => {
  const expected = {
    'fist,fist': 'draw', 'fist,palm': 'lose', 'fist,victory': 'win',
    'palm,fist': 'win', 'palm,palm': 'draw', 'palm,victory': 'lose',
    'victory,fist': 'lose', 'victory,palm': 'win', 'victory,victory': 'draw',
  };
  for (const p of MOVES) for (const c of MOVES) assert.equal(judge(p, c), expected[`${p},${c}`], `${p} vs ${c}`);
});

test('readPlayerMove rules', () => {
  assert.equal(readPlayerMove(showing('fist', 0.15)), 'fist');
  assert.equal(readPlayerMove(showing('fist', 0.1)), null);
  assert.equal(readPlayerMove(showing('thumb_up', 2)), null);
  assert.equal(readPlayerMove(showing('none', 2)), null);
  assert.equal(readPlayerMove(emptyHand()), null);
});

test('initial state and phase timings', () => {
  const { game } = setup();
  assert.deepEqual(game.state, {
    phase: 'intro', round: 1, playerScore: 0, cpuScore: 0,
    playerMove: null, cpuMove: null, lastResult: null, winner: null,
  });
  run(game, 1.4, emptyHand());
  assert.equal(game.state.phase, 'intro');
  run(game, 0.2, emptyHand());
  assert.equal(game.state.phase, 'countdown');
});

test('countdown plays 3 countdown sounds then go, and the reveal sound', () => {
  const { ctx, game } = setup(['fist']);
  const hand = showing('palm');
  reach(game, 'reveal', hand);
  const seq = ctx.log.sfx;
  assert.deepEqual(seq, ['countdown', 'countdown', 'countdown', 'go', 'win']);
  assert.equal(game.state.lastResult, 'win');
  assert.equal(game.state.playerMove, 'palm');
  assert.equal(game.state.cpuMove, 'fist');
});

test('player wins 2-0', () => {
  const { game } = setup(['fist', 'fist']);
  reach(game, 'over', showing('palm'));
  const s = game.state;
  assert.equal(s.playerScore, 2);
  assert.equal(s.cpuScore, 0);
  assert.equal(s.winner, 'player');
  assert.equal(s.round, 2);
});

test('cpu wins 2-0', () => {
  const { game } = setup(['palm', 'palm']);
  reach(game, 'over', showing('fist'));
  const s = game.state;
  assert.equal(s.playerScore, 0);
  assert.equal(s.cpuScore, 2);
  assert.equal(s.winner, 'cpu');
});

test('a draw does not change the score and the same round replays', () => {
  const { ctx, game } = setup(['fist', 'victory']);
  const hand = showing('fist');
  reach(game, 'reveal', hand);
  assert.equal(game.state.lastResult, 'draw');
  assert.equal(game.state.playerScore, 0);
  assert.equal(game.state.cpuScore, 0);
  assert.ok(ctx.log.sfx.includes('draw'));
  // wait for the reveal to end -> back to countdown, still round 1
  reach(game, 'countdown', hand);
  assert.equal(game.state.round, 1);
  assert.equal(game.state.playerScore, 0);
  assert.equal(game.state.cpuScore, 0);
  // second attempt: fist beats victory
  reach(game, 'reveal', hand);
  assert.equal(game.state.lastResult, 'win');
  assert.equal(game.state.playerScore, 1);
});

test('unreadable pose goes to retry without touching score, round or rng', () => {
  let rngCalls = 0;
  const base = fixedRng([CPU.fist]);
  const ctx = fakeCtx({ kit, rng: () => { rngCalls += 1; return base(); } });
  const game = createGame(ctx);
  game.start();
  for (const bad of [emptyHand(), showing('thumb_up'), showing('fist', 0.05), showing('none')]) {
    reach(game, 'retry', bad);
    const s = game.state;
    assert.equal(s.round, 1);
    assert.equal(s.playerScore, 0);
    assert.equal(s.cpuScore, 0);
    assert.equal(s.playerMove, null);
    assert.equal(rngCalls, 0);
    reach(game, 'countdown', bad);
  }
  // after a retry the game can still proceed normally
  reach(game, 'reveal', showing('palm'));
  assert.equal(game.state.lastResult, 'win'); // palm beats the computer's fist
  assert.equal(rngCalls, 1);
});

test('retry lasts about 1.2 s', () => {
  const { game } = setup();
  reach(game, 'retry');
  run(game, 1.1, emptyHand());
  assert.equal(game.state.phase, 'retry');
  run(game, 0.2, emptyHand());
  assert.equal(game.state.phase, 'countdown');
});

test('reveal lasts about 2 s', () => {
  const { game } = setup(['fist', 'fist']);
  const hand = showing('palm');
  reach(game, 'reveal', hand);
  run(game, 1.9, hand);
  assert.equal(game.state.phase, 'reveal');
  run(game, 0.2, hand);
  assert.equal(game.state.phase, 'countdown');
  assert.equal(game.state.round, 2);
});

test('end screen "again" resets to round 1, 0-0', () => {
  const { game } = setup(['fist', 'fist']);
  reach(game, 'over', showing('palm'));
  game.update(1 / 60, pinchAt(kit.END_BUTTONS.again));
  assert.deepEqual(game.state, {
    phase: 'intro', round: 1, playerScore: 0, cpuScore: 0,
    playerMove: null, cpuMove: null, lastResult: null, winner: null,
  });
});

test('end screen "exit" calls ctx.exit()', () => {
  const { ctx, game } = setup(['fist', 'fist']);
  reach(game, 'over', showing('palm'));
  assert.equal(ctx.log.exits, 0);
  game.update(1 / 60, pinchAt(kit.END_BUTTONS.exit));
  assert.equal(ctx.log.exits, 1);
  assert.equal(game.state.phase, 'over');
});

test('over ignores a pinch outside the buttons and non-pinch frames', () => {
  const { ctx, game } = setup(['fist', 'fist']);
  reach(game, 'over', showing('palm'));
  game.update(1 / 60, makeHand({ present: true, x: 0.05, y: 0.05, pinchStart: true }));
  game.update(1 / 60, makeHand({ present: true, x: 0.5, y: 0.65 }));
  assert.equal(game.state.phase, 'over');
  assert.equal(ctx.log.exits, 0);
});

test('draw runs in every phase and state is serializable', () => {
  const { ctx, game } = setup(['fist', 'fist']);
  const g = fakeG();
  const hand = showing('palm');
  game.draw(g); // intro
  assert.equal(game.state.phase, 'intro');
  reach(game, 'countdown', hand); game.draw(g);
  reach(game, 'reveal', hand); game.draw(g);
  reach(game, 'over', hand); game.draw(g);
  const ctx2 = fakeCtx({ kit });
  const g2 = createGame(ctx2);
  g2.start();
  reach(g2, 'retry', emptyHand());
  g2.draw(fakeG());
  g2.draw(fakeG());
  JSON.stringify(game.state);
  assert.ok(ctx.log.art.includes('hand_paper'));
  assert.ok(ctx.log.art.includes('hand_rock'));
  assert.ok(ctx.log.art.includes('pc_tower'));
});

test('stop is safe to call twice', () => {
  const { game } = setup();
  game.stop();
  game.stop();
});

// ---------------------------------------------------------------- stage 2 (v3): look and feel

import * as ghostMod from '../src/ui/ghost.js';
import { createFx } from '../src/fx/fx.js';

// A hand with real landmarks (synthetic pose, spread over the camera image like MediaPipe would give).
function withLandmarks(pose, extra = {}) {
  const lm = ghostMod.poseHand(pose).map((p) => ({ x: 0.3 + p.x * 0.3, y: 0.3 + p.y * 0.3 }));
  return makeHand({ present: true, x: 0.5, y: 0.5, pose, poseHeld: 1, landmarks: lm, aspect: 4 / 3, ...extra });
}

function realGhost(layer = null) {
  return { draw: ghostMod.drawHandGhost, poseHand: ghostMod.poseHand, placeHand: ghostMod.placeHand, layer };
}

function fakeLayer() {
  const modes = [];
  return { modes, setMode(m) { modes.push(m); }, show() {}, update() {}, draw() {}, points() { return null; }, visible() { return 0; } };
}

const countCalls = (fx, name) => fx.log.filter((e) => e[0] === name).length;

test('draw never throws in any phase, with and without landmarks, with fake and real ghost helpers', () => {
  const hands = [emptyHand(), showing('thumb_up'), showing('palm'), withLandmarks('fist'), withLandmarks('victory'), withLandmarks('palm', { held: true })];
  for (const ghost of [null, realGhost()]) {
    for (const hand of hands) {
      const readable = hand.present && MOVES.includes(hand.pose);
      const phases = readable ? ['intro', 'countdown', 'reveal', 'over'] : ['intro', 'countdown', 'retry'];
      const loser = { fist: CPU.victory, palm: CPU.fist, victory: CPU.palm }[hand.pose] ?? CPU.fist; // a computer move the hand beats
      const ctx = fakeCtx({ kit, rng: fixedRng([loser]) });
      if (ghost) ctx.ghost = ghost;
      const game = createGame(ctx);
      game.start();
      const g = fakeG();
      game.draw(g); // before any update
      game.update(0, hand);
      game.draw(g);
      for (const phase of phases) {
        reach(game, phase, hand);
        for (let i = 0; i < 5; i++) { game.update(1 / 60, hand); game.draw(g); }
        game.update(0, hand);
        game.draw(g);
      }
      JSON.stringify(game.state);
    }
  }
});

test('draw survives a hand with broken landmarks and a missing ctx.fx / ctx.ghost', () => {
  const ctx = fakeCtx({ kit, rng: fixedRng([CPU.fist]) });
  delete ctx.fx;
  delete ctx.ghost;
  const game = createGame(ctx);
  game.start();
  const bad = makeHand({ present: true, pose: 'palm', poseHeld: 1, landmarks: [{ x: NaN, y: 0 }] });
  reach(game, 'over', bad);
  game.draw(fakeG());
});

test('capture fires flash and hit-stop, the result fires its reaction (win: burst, lose: shake, draw: ring)', () => {
  const win = setup(['fist']);
  reach(win.game, 'reveal', showing('palm'));
  assert.equal(countCalls(win.ctx.fx, 'flash'), 1);
  assert.equal(countCalls(win.ctx.fx, 'hitStop'), 1);
  assert.equal(countCalls(win.ctx.fx, 'burst'), 0, 'the result lands after the capture, not with it');
  run(win.game, 0.5, showing('palm'));
  assert.ok(countCalls(win.ctx.fx, 'burst') >= 1);
  assert.ok(win.ctx.fx.log.some((e) => e[0] === 'floatText'));

  const lose = setup(['palm']);
  reach(lose.game, 'reveal', showing('fist'));
  assert.equal(countCalls(lose.ctx.fx, 'shake'), 0);
  run(lose.game, 0.5, showing('fist'));
  assert.ok(countCalls(lose.ctx.fx, 'shake') >= 1);

  const draw = setup(['fist']);
  reach(draw.game, 'reveal', showing('fist'));
  const ringsAtCapture = countCalls(draw.ctx.fx, 'ring');
  run(draw.game, 0.5, showing('fist'));
  assert.ok(countCalls(draw.ctx.fx, 'ring') > ringsAtCapture);
  assert.equal(draw.game.state.lastResult, 'draw');
});

test('every countdown beat rings, and a finished match celebrates', () => {
  const { ctx, game } = setup(['fist', 'fist']);
  reach(game, 'reveal', showing('palm'));
  const beats = countCalls(ctx.fx, 'ring');
  assert.ok(beats >= 3 + 1, 'three beats plus the capture ring');
  reach(game, 'over', showing('palm'));
  assert.ok(countCalls(ctx.fx, 'flash') >= 3);
  const bursts = countCalls(ctx.fx, 'burst');
  run(game, 1.5, showing('palm'));
  assert.ok(countCalls(ctx.fx, 'burst') > bursts, 'confetti keeps coming while the player has won');

  const lost = setup(['palm', 'palm']);
  reach(lost.game, 'over', showing('fist'));
  assert.ok(countCalls(lost.ctx.fx, 'shake') >= 1);
});

test('a retry flashes and shakes but never hit-stops', () => {
  const { ctx, game } = setup();
  reach(game, 'retry');
  assert.equal(countCalls(ctx.fx, 'hitStop'), 0);
  assert.equal(countCalls(ctx.fx, 'flash'), 1);
  assert.ok(countCalls(ctx.fx, 'shake') >= 1);
});

test('start turns the shell outline off, stop restores auto (twice is fine)', () => {
  const layer = fakeLayer();
  const ctx = fakeCtx({ kit });
  ctx.ghost = realGhost(layer);
  const game = createGame(ctx);
  game.start();
  assert.deepEqual(layer.modes, ['off']);
  game.start(); // restart keeps it off
  assert.equal(layer.modes.at(-1), 'off');
  game.stop();
  assert.equal(layer.modes.at(-1), 'auto');
  game.stop();
  assert.equal(layer.modes.at(-1), 'auto');
});

test('update(0, hand) does not advance or break anything', () => {
  const { ctx, game } = setup(['fist']);
  const hand = showing('palm');
  reach(game, 'countdown', hand);
  run(game, 1.0, hand);
  const before = JSON.stringify(game.state);
  const sfxBefore = ctx.log.sfx.length;
  const fxBefore = ctx.fx.log.length;
  for (let i = 0; i < 30; i++) game.update(0, hand);
  game.draw(fakeG());
  assert.equal(JSON.stringify(game.state), before);
  assert.equal(ctx.log.sfx.length, sfxBefore);
  assert.equal(ctx.fx.log.length, fxBefore);
  // and a negative or NaN dt is treated as no time at all
  game.update(-1, hand);
  game.update(NaN, hand);
  assert.equal(JSON.stringify(game.state), before);
  // the game still finishes normally afterwards
  reach(game, 'reveal', hand);
  assert.equal(game.state.lastResult, 'win');
});

test('update(0, hand) is safe in the reveal and over phases too', () => {
  const { game } = setup(['fist', 'fist']);
  const hand = showing('palm');
  reach(game, 'reveal', hand);
  game.update(0, hand);
  assert.equal(game.state.phase, 'reveal');
  reach(game, 'over', hand);
  const s = JSON.stringify(game.state);
  game.update(0, hand);
  game.draw(fakeG());
  assert.equal(JSON.stringify(game.state), s);
});

test('cosmetic randomness never touches ctx.rng', () => {
  let calls = 0;
  const base = fixedRng([CPU.fist]);
  const ctx = fakeCtx({ kit, rng: () => { calls += 1; return base(); } });
  ctx.ghost = realGhost();
  const game = createGame(ctx);
  game.start();
  reach(game, 'over', withLandmarks('palm'));
  run(game, 3, withLandmarks('palm')); // plenty of confetti
  game.draw(fakeG());
  assert.equal(calls, 2, 'exactly one computer move per readable round');
});

test('the real fx engine accepts everything the game asks of it', () => {
  const fx = createFx({ rng: seededRngForFx() });
  const ctx = fakeCtx({ kit, rng: fixedRng([CPU.fist]), fx });
  ctx.ghost = realGhost();
  const game = createGame(ctx);
  game.start();
  const hand = withLandmarks('palm');
  const g = fakeG();
  for (let i = 0; i < 60 * 40 && game.state.phase !== 'over'; i++) {
    fx.update(1 / 60);
    game.update((1 / 60) * fx.timeScale(), hand);
    fx.begin(g); game.draw(g); fx.draw(g); fx.end(g); fx.drawOverlay(g, 1280, 720);
  }
  assert.equal(game.state.phase, 'over');
  for (let i = 0; i < 120; i++) {
    fx.update(1 / 60);
    game.update(1 / 60, hand);
    game.draw(g); fx.draw(g);
  }
});

function seededRngForFx() {
  let a = 7;
  return () => { a = (a * 16807) % 2147483647; return a / 2147483647; };
}

test('the outline follows the real landmarks: same hand, same drawn points regardless of distance', () => {
  const drawn = [];
  const ctx = fakeCtx({ kit });
  ctx.ghost = { ...realGhost(), draw(g, pts) { drawn.push(pts.map((p) => ({ x: p.x, y: p.y }))); } };
  const game = createGame(ctx);
  game.start();
  const far = withLandmarks('fist');
  run(game, 0.5, far);
  game.draw(fakeG());
  const near = {
    ...far,
    landmarks: far.landmarks.map((p) => ({ x: 0.5 + (p.x - 0.5) * 1.8, y: 0.5 + (p.y - 0.5) * 1.8 })),
  };
  const game2 = createGame(ctx);
  game2.start();
  run(game2, 0.5, near);
  game2.draw(fakeG());
  const a = drawn[0];
  const b = drawn.at(-1);
  assert.ok(a && b && a.length === 21 && b.length === 21);
  for (let i = 0; i < 21; i++) {
    assert.ok(Math.abs(a[i].x - b[i].x) < 1.5 && Math.abs(a[i].y - b[i].y) < 1.5, `point ${i}`);
  }
});

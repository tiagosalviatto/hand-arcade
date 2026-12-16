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

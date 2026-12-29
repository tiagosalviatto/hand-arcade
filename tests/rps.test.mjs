import test from 'node:test';
import assert from 'node:assert/strict';
import * as kit from '../src/ui/kit.js';
import { meta, TUNING, createGame, judge, MOVES } from '../src/games/rps.js';
import { fakeCtx, fakeG, fixedRng, run, runUntil, makeHand, emptyHand } from './helpers.mjs';

TUNING.endGuard = 0; // the end-screen guard is covered by tests/review.test.mjs

// A game past the tutorial (the first start() of a game instance teaches; tests of the rules skip it).
function newGame(ctx) {
  const game = createGame(ctx);
  game.start();
  game.skipTutorial();
  return game;
}

// rng values that make the computer pick each move: floor(r * 3)
const CPU = { fist: 0.0, palm: 0.4, victory: 0.8 };

function setup(cpuMoves = ['fist']) {
  const ctx = fakeCtx({ kit, rng: fixedRng(cpuMoves.map((m) => CPU[m])) });
  const game = newGame(ctx);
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

// Plays a capture window: `at(t)` gives the hand t seconds after the PÔ. Returns [state, seconds it took].
function capture(at) {
  const { game } = setup(['fist']);
  reach(game, 'capture', showing('fist'));
  const took = runUntil(game, (s) => s.phase !== 'capture', at, 5);
  return [game.state, took];
}

test('capture: a hand that stays closed until the PÔ and only then opens is read as the new sign', () => {
  for (const late of [0.1, 0.3, 0.5, 0.65]) {
    for (const move of ['palm', 'victory']) {
      const [s, took] = capture((t) => showing(t < late ? 'fist' : move));
      assert.equal(s.playerMove, move, `${move} ${late} s after the PÔ`);
      assert.ok(took <= TUNING.captureTime + 0.03, `no extra wait (${took})`);
    }
  }
});

test('capture: the window stretches for a hand that is still opening, and never past captureMax', () => {
  const [s, took] = capture((t) => showing(t < 0.85 ? 'fist' : 'palm'));
  assert.equal(s.playerMove, 'palm');
  assert.ok(took > TUNING.captureTime && took < TUNING.captureMax);
  const [r, all] = capture(() => showing('none'));
  assert.equal(r.phase, 'retry');
  assert.ok(Math.abs(all - TUNING.captureMax) < 0.04);
});

test('capture: passing through another sign, a flicker or a dropout does not change the result', () => {
  assert.equal(capture((t) => showing(t < 0.3 ? 'fist' : t < 0.4 ? 'victory' : 'palm'))[0].playerMove, 'palm');
  assert.equal(capture((t) => showing(t > 0.6 && t < 0.64 ? 'palm' : 'victory'))[0].playerMove, 'victory');
  // the hand blurs or leaves right after showing the sign: what was seen still counts
  assert.equal(capture((t) => (t < 0.6 ? showing('victory') : { ...showing('victory'), held: true }))[0].playerMove, 'victory');
});

test('capture: a fist held all along is a rock, and captureFailed is on only during the retry', () => {
  assert.equal(capture(() => showing('fist'))[0].playerMove, 'fist');
  const { game } = setup();
  reach(game, 'capture');
  assert.equal(game.captureFailed, false);
  reach(game, 'retry');
  assert.equal(game.captureFailed, true);
});

test('initial state and phase timings', () => {
  const { game } = setup();
  assert.deepEqual(game.state, {
    phase: 'intro', round: 1, playerScore: 0, cpuScore: 0,
    playerMove: null, cpuMove: null, lastResult: null, winner: null, tutorialStep: -1,
  });
  run(game, 1.4, emptyHand());
  assert.equal(game.state.phase, 'intro');
  run(game, 0.2, emptyHand());
  assert.equal(game.state.phase, 'countdown');
});

test('JO and KEN play countdown, PÔ plays go, then the reveal sound', () => {
  const { ctx, game } = setup(['fist']);
  const hand = showing('palm');
  reach(game, 'reveal', hand);
  const seq = ctx.log.sfx;
  assert.deepEqual(seq, ['countdown', 'countdown', 'go', 'win']);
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
  const game = newGame(ctx);
  for (const bad of [emptyHand(), showing('thumb_up'), showing('none')]) {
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
    playerMove: null, cpuMove: null, lastResult: null, winner: null, tutorialStep: -1,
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
  reach(game, 'capture', hand); game.draw(g);
  reach(game, 'reveal', hand); game.draw(g);
  reach(game, 'over', hand); game.draw(g);
  const ctx2 = fakeCtx({ kit });
  const g2 = newGame(ctx2);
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
      const readable = hand.present && !hand.held && MOVES.includes(hand.pose); // held: a dropout, never observed
      const phases = readable ? ['intro', 'countdown', 'capture', 'reveal', 'over'] : ['intro', 'countdown', 'capture', 'retry'];
      const loser = { fist: CPU.victory, palm: CPU.fist, victory: CPU.palm }[hand.pose] ?? CPU.fist; // a computer move the hand beats
      const ctx = fakeCtx({ kit, rng: fixedRng([loser]) });
      if (ghost) ctx.ghost = ghost;
      const game = newGame(ctx);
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
  const game = newGame(ctx);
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
  const game = newGame(ctx);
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
  const game = newGame(ctx);
  reach(game, 'over', withLandmarks('palm'));
  run(game, 3, withLandmarks('palm')); // plenty of confetti
  game.draw(fakeG());
  assert.equal(calls, 2, 'exactly one computer move per readable round');
});

test('the real fx engine accepts everything the game asks of it', () => {
  const fx = createFx({ rng: seededRngForFx() });
  const ctx = fakeCtx({ kit, rng: fixedRng([CPU.fist]), fx });
  ctx.ghost = realGhost();
  const game = newGame(ctx);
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
  const game = newGame(ctx);
  const far = withLandmarks('fist');
  run(game, 0.5, far);
  game.draw(fakeG());
  const near = {
    ...far,
    landmarks: far.landmarks.map((p) => ({ x: 0.5 + (p.x - 0.5) * 1.8, y: 0.5 + (p.y - 0.5) * 1.8 })),
  };
  const game2 = newGame(ctx);
  run(game2, 0.5, near);
  game2.draw(fakeG());
  const a = drawn[0];
  const b = drawn.at(-1);
  assert.ok(a && b && a.length === 21 && b.length === 21);
  for (let i = 0; i < 21; i++) {
    assert.ok(Math.abs(a[i].x - b[i].x) < 1.5 && Math.abs(a[i].y - b[i].y) < 1.5, `point ${i}`);
  }
});

// ---------------------------------------------------------------- tutorial (SPEC.md section 5.1)

import { SKIP_BTN } from '../src/games/rps/tutorial.js';

function freshGame(opts = {}) {
  let rngCalls = 0;
  const base = fixedRng([CPU.fist]);
  const ctx = fakeCtx({ kit, rng: () => { rngCalls += 1; return base(); }, ...opts });
  const game = createGame(ctx);
  game.start();
  return { ctx, game, calls: () => rngCalls };
}

const step = (game) => game.state.tutorialStep;
const pinchSkip = () => pinchAt(SKIP_BTN);
const HOLD = TUNING.tutorialHold;

test('the first start() opens the tutorial at step 0; later starts and "again" skip it', () => {
  const { game } = freshGame();
  assert.equal(game.state.phase, 'tutorial');
  assert.equal(step(game), 0);
  game.start(); // any later start() skips the tutorial
  assert.equal(game.state.phase, 'intro');
  assert.equal(step(game), -1);

  const again = setup(['fist', 'fist']); // setup() skipped the tutorial already
  reach(again.game, 'over', showing('palm'));
  again.game.update(1 / 60, pinchAt(kit.END_BUTTONS.again));
  assert.equal(again.game.state.phase, 'intro');
  assert.equal(again.game.state.tutorialStep, -1);

  // "Jogar de novo" after a tutorial that was played through: intro, not tutorial
  const f = freshGame();
  for (const pose of ['fist', 'palm', 'victory']) run(f.game, HOLD + 0.1, showing(pose));
  assert.equal(step(f.game), 3);
  run(f.game, TUNING.tutorialDemoTime + 0.1, emptyHand());
  assert.equal(f.game.state.phase, 'intro');
});

test('each sign step advances only with its own pose held long enough', () => {
  const { game } = freshGame();
  const wanted = ['fist', 'palm', 'victory'];
  for (let i = 0; i < 3; i++) {
    assert.equal(step(game), i);
    // wrong poses, however long, do nothing
    for (const wrong of wanted.filter((p) => p !== wanted[i]).concat(['thumb_up', 'none'])) {
      run(game, HOLD * 2, showing(wrong, 5));
      assert.equal(step(game), i, `${wrong} must not pass step ${i}`);
    }
    run(game, 1, emptyHand());
    // the right pose for too short a time does nothing, then resets after a real gap
    run(game, HOLD - 0.2, showing(wanted[i]));
    assert.equal(step(game), i);
    run(game, 0.5, emptyHand()); // a long dropout resets the hold
    run(game, HOLD - 0.2, showing(wanted[i]));
    assert.equal(step(game), i, 'a long gap resets the hold');
    run(game, 0.25, showing(wanted[i]));
    assert.equal(step(game), i + 1);
  }
  assert.equal(game.state.phase, 'tutorial');
  assert.equal(step(game), 3);
});

test('poseHeld on the incoming hand is not used: the game times the pose itself', () => {
  const { game } = freshGame();
  run(game, HOLD + 0.1, showing('fist', 0)); // poseHeld stays 0 on every frame
  assert.equal(step(game), 1);
});

test('a short dropout (< 0.15 s) or one wrong frame does not reset the hold', () => {
  const { game } = freshGame();
  run(game, 0.3, showing('fist'));
  run(game, 0.1, emptyHand());
  run(game, 0.3, showing('fist'));
  assert.equal(step(game), 1, '0.3 + 0.3 held with a 0.1 s dropout in between');
  run(game, 0.3, showing('palm'));
  run(game, 0.1, showing('victory')); // a flicker of another pose
  run(game, 0.35, showing('palm'));
  assert.equal(step(game), 2);
});

test('completing a step plays a sound and an effect', () => {
  const { ctx, game } = freshGame();
  assert.equal(ctx.log.sfx.length, 0);
  const fxBefore = ctx.fx.log.length;
  run(game, HOLD + 0.1, showing('fist'));
  assert.deepEqual(ctx.log.sfx, ['pop']);
  assert.ok(ctx.fx.log.length > fxBefore);
  assert.ok(ctx.fx.log.slice(fxBefore).some((e) => e[0] === 'ring'));
});

test('skipTutorial() and a Pular pinch both go to a clean intro, from every step', () => {
  for (let at = 0; at <= 3; at++) {
    for (const how of ['method', 'pinch']) {
      const { ctx, game } = freshGame();
      for (let i = 0; i < Math.min(at, 3); i++) run(game, HOLD + 0.1, showing(['fist', 'palm', 'victory'][i]));
      assert.equal(step(game), at);
      if (how === 'method') game.skipTutorial();
      else game.update(1 / 60, pinchSkip());
      assert.deepEqual(game.state, {
        phase: 'intro', round: 1, playerScore: 0, cpuScore: 0,
        playerMove: null, cpuMove: null, lastResult: null, winner: null, tutorialStep: -1,
      });
      if (how === 'pinch') assert.ok(ctx.log.sfx.includes('click'));
    }
  }
  // outside the tutorial skipTutorial() is harmless
  const { game } = setup(['fist']);
  reach(game, 'countdown', showing('palm'));
  game.skipTutorial();
  assert.equal(game.state.phase, 'countdown');
});

test('a pinch outside the Pular button, or a pinch without pinchStart, does not skip', () => {
  const { game } = freshGame();
  game.update(1 / 60, makeHand({ present: true, x: 0.2, y: 0.2, pinch: true, pinchStart: true }));
  game.update(1 / 60, makeHand({ present: true, x: (SKIP_BTN.x + 10) / 1280, y: (SKIP_BTN.y + 10) / 720, pinch: true }));
  assert.equal(game.state.phase, 'tutorial');
});

test('step 3 (the JO-KEN-PÔ demo) continues on its own after tutorialDemoTime, then the normal intro runs', () => {
  const { game } = freshGame();
  for (const pose of ['fist', 'palm', 'victory']) run(game, HOLD + 0.1, showing(pose));
  assert.equal(step(game), 3);
  run(game, TUNING.tutorialDemoTime - 0.2, emptyHand());
  assert.equal(game.state.phase, 'tutorial');
  assert.equal(step(game), 3);
  run(game, 0.3, emptyHand());
  assert.equal(game.state.phase, 'intro');
  assert.equal(step(game), -1);
  run(game, TUNING.introTime + 0.1, emptyHand());
  assert.equal(game.state.phase, 'countdown');
});

test('the demo plays the countdown rhythm: three beats, the last one is "go"', () => {
  const { ctx, game } = freshGame();
  for (const pose of ['fist', 'palm', 'victory']) run(game, HOLD + 0.1, showing(pose));
  run(game, TUNING.tutorialDemoTime + 0.1, emptyHand());
  // JO… plays as the demo opens, then KEN… and PÔ!
  assert.deepEqual(ctx.log.sfx.filter((n) => n !== 'pop'), ['countdown', 'countdown', 'go']);
});

test('the tutorial never consumes ctx.rng and never touches the score', () => {
  const { game, calls } = freshGame();
  for (const pose of ['fist', 'palm', 'victory']) run(game, HOLD + 0.1, showing(pose));
  run(game, TUNING.tutorialDemoTime + 0.1, showing('palm'));
  assert.equal(game.state.phase, 'intro');
  assert.equal(calls(), 0);
  assert.equal(game.state.playerScore + game.state.cpuScore, 0);
  // the computer's sequence is the same as without a tutorial: first readable round draws the first rng value
  reach(game, 'reveal', showing('palm'));
  assert.equal(calls(), 1);
  assert.equal(game.state.cpuMove, 'fist');
});

test('update(0, hand) changes nothing in any tutorial step', () => {
  const { ctx, game } = freshGame();
  const poses = ['fist', 'palm', 'victory'];
  for (let i = 0; i <= 3; i++) {
    run(game, 0.3, showing(poses[Math.min(i, 2)]));
    const before = JSON.stringify(game.state);
    const sfx = ctx.log.sfx.length;
    const fxn = ctx.fx.log.length;
    for (let k = 0; k < 30; k++) game.update(0, showing(poses[Math.min(i, 2)]));
    game.update(NaN, pinchSkip());
    game.update(-1, pinchSkip());
    assert.equal(JSON.stringify(game.state), before);
    assert.equal(ctx.log.sfx.length, sfx);
    assert.equal(ctx.fx.log.length, fxn);
    if (i < 3) run(game, HOLD, showing(poses[i]));
  }
});

test('draw works in every tutorial step, with and without landmarks and ghost helpers, and before any update', () => {
  const hands = [emptyHand(), showing('thumb_up'), showing('fist'), withLandmarks('palm'), withLandmarks('victory', { held: true })];
  for (const ghost of [null, realGhost()]) {
    for (const hand of hands) {
      const ctx = fakeCtx({ kit });
      if (ghost) ctx.ghost = ghost;
      const game = createGame(ctx);
      game.start();
      const g = fakeG();
      game.draw(g);
      game.update(0, hand);
      game.draw(g);
      for (let i = 0; i <= 3; i++) {
        assert.equal(step(game), i);
        for (let k = 0; k < 5; k++) { game.update(1 / 60, hand); game.draw(g); }
        game.update(0, hand);
        game.draw(g);
        // advance to the next step by showing its pose
        const pose = ['fist', 'palm', 'victory'][i];
        if (i < 3) run(game, HOLD + 0.1, withLandmarks(pose));
        game.draw(g);
      }
      JSON.stringify(game.state);
    }
  }
  // the lesson shows the big outline and the player's own outline through ctx.ghost
  const drawn = [];
  const ctx = fakeCtx({ kit });
  ctx.ghost = { ...realGhost(), draw(g, pts) { drawn.push(pts.length); } };
  const game = createGame(ctx);
  game.start();
  game.update(1 / 60, withLandmarks('fist'));
  game.draw(fakeG());
  assert.ok(drawn.filter((n) => n === 21).length >= 2, 'the sign outline and the live hand are both drawn');
});

test('the tutorial survives a missing ctx.fx / ctx.ghost and broken landmarks', () => {
  const ctx = fakeCtx({ kit });
  delete ctx.fx;
  delete ctx.ghost;
  const game = createGame(ctx);
  game.start();
  const bad = makeHand({ present: true, pose: 'fist', poseHeld: 1, landmarks: [{ x: NaN, y: 0 }] });
  const g = fakeG();
  run(game, HOLD + 0.1, bad);
  game.draw(g);
  assert.equal(step(game), 1);
});

test('the tutorial state is serializable', () => {
  const { game } = freshGame();
  const g = fakeG();
  game.draw(g);
  const s = JSON.parse(JSON.stringify(game.state));
  assert.equal(s.phase, 'tutorial');
  assert.equal(s.tutorialStep, 0);
});

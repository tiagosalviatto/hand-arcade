// Tests for the Duelo com a Impressora game (SPEC.md section 2).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import * as duel from '../src/games/duel.js';
import * as kit from '../src/ui/kit.js';
import { EXPRESSIONS, drawPrinter } from '../src/games/duel/printer.js';
import { createView } from '../src/games/duel/view.js';
import { poseHand, placeHand, drawHandGhost } from '../src/ui/ghost.js';
import { SPRITES } from '../src/art/sprites.js';
import { emptyHand, makeHand, fakeCtx, fakeG, fixedRng, seededRng, run, runUntil } from './helpers.mjs';

const { TUNING, pickAttack, timingsFor } = duel;
TUNING.END_GUARD = 0; // the end-screen guard is covered by tests/review.test.mjs
const DT = 1 / 60;
const JAM = 0.1;    // fixedRng value that picks jam
const TONER = 0.5;  // ... toner
const TRAY = 0.9;   // ... tray

function pose(name, held = 1) {
  return makeHand({ present: true, x: 0.5, y: 0.5, pose: name, poseHeld: held });
}
const NONE = emptyHand();

function newGame(rngValues, extra = {}) {
  const ctx = fakeCtx({ rng: Array.isArray(rngValues) ? fixedRng(rngValues) : rngValues, ...extra });
  const game = duel.createGame(ctx);
  game.start();
  return { ctx, game };
}

// Advance (with no hand) until the telegraph of the first attack begins.
function toTelegraph(game) {
  runUntil(game, (s) => s.phase === 'telegraph', NONE);
}

// Scripted perfect player: answers every telegraph with the matching pose.
const COUNTER_POSE = { jam: 'fist', toner: 'palm', tray: 'victory' };
function perfect(t, i, s) {
  if (s.phase === 'telegraph' && s.attack) return pose(COUNTER_POSE[s.attack], 1);
  return NONE;
}

// Step one frame at a time while the telegraph lasts. handFor(n) gets the 1-based frame number.
// Returns the number of telegraph frames.
function playTelegraph(game, handFor) {
  let n = 0;
  while (game.state.phase === 'telegraph') {
    n += 1;
    game.update(DT, handFor(n));
    assert.ok(n < 1000, 'telegraph never ended');
  }
  return n;
}

test('meta and TUNING match the spec', () => {
  assert.deepEqual(duel.meta, { id: 'duel', title: 'Duelo com a Impressora', icon: 'icon_duel' });
  assert.equal(TUNING.PLAYER_HP, 5);
  assert.equal(TUNING.PRINTER_HP, 12);
  assert.deepEqual(TUNING.WEIGHTS, { jam: 0.40, toner: 0.35, tray: 0.25 });
  assert.deepEqual(TUNING.HOLD, { jam: 0.3, toner: 0.5, tray: 0.5 });
  assert.deepEqual(TUNING.TELEGRAPH, { high: 1.5, mid: 1.2, low: 1.0 });
  assert.deepEqual(TUNING.GAP, { high: 1.2, mid: 0.8, low: 0.6 });
  assert.equal(TUNING.RESOLVE_TIME, 0.6);
  assert.equal(TUNING.INTRO_TIME, 2.0);
  assert.equal(TUNING.HEAL_HOLD, 1.0);
  assert.equal(TUNING.HEAL_COOLDOWN, 6);
});

test('source never reads the clock or Math.random', () => {
  const src = readFileSync(new URL('../src/games/duel.js', import.meta.url), 'utf8');
  assert.ok(!/Math\.random|Date\.now|performance\.now|new Date/.test(src));
});

test('initial state has exactly the spec fields', () => {
  const { game } = newGame([JAM]);
  assert.deepEqual(game.state, {
    phase: 'intro', playerHp: 5, printerHp: 12, attack: null, winner: null, lastOutcome: null, healCooldown: 0,
  });
  JSON.stringify(game.state);
});

test('intro lasts 2.0 s, then idle, then the first telegraph after the gap', () => {
  const { game, ctx } = newGame([JAM]);
  run(game, 1.9, NONE);
  assert.equal(game.state.phase, 'intro');
  run(game, 0.2, NONE);
  assert.equal(game.state.phase, 'idle');
  assert.equal(game.state.attack, null);
  run(game, 1.0, NONE);
  assert.equal(game.state.phase, 'idle');
  run(game, 0.2, NONE);
  assert.equal(game.state.phase, 'telegraph');
  assert.equal(game.state.attack, 'jam');
  assert.ok(ctx.log.sfx.includes('charge'));
});

test('pickAttack follows the weights and tray never follows tray', () => {
  assert.equal(pickAttack(() => 0.0, null), 'jam');
  assert.equal(pickAttack(() => 0.39, null), 'jam');
  assert.equal(pickAttack(() => 0.41, null), 'toner');
  assert.equal(pickAttack(() => 0.74, null), 'toner');
  assert.equal(pickAttack(() => 0.76, null), 'tray');
  assert.equal(pickAttack(() => 0.99, 'jam'), 'tray');
  assert.equal(pickAttack(() => 0.99, 'tray'), 'toner');
  assert.equal(pickAttack(() => 0.0, 'tray'), 'jam');
  assert.equal(pickAttack(() => 0.5, 'tray'), 'jam');   // 0.5 * 0.75 = 0.375 < 0.40
  assert.equal(pickAttack(() => 0.6, 'tray'), 'toner'); // 0.6 * 0.75 = 0.45
});

test('200 seeded attacks: tray never repeats, all three occur, weights are roughly right', () => {
  const rng = seededRng(42);
  let last = null;
  const counts = { jam: 0, toner: 0, tray: 0 };
  for (let i = 0; i < 200; i++) {
    const a = pickAttack(rng, last);
    assert.ok(!(a === 'tray' && last === 'tray'), `tray repeated at ${i}`);
    counts[a] += 1;
    last = a;
  }
  assert.ok(counts.jam > 0 && counts.toner > 0 && counts.tray > 0);
  assert.ok(counts.jam > counts.tray);
});

test('in the game, a tray-only rng still never gives tray twice in a row', () => {
  const { game } = newGame([TRAY]);
  const seen = [];
  let prev = null;
  for (let i = 0; i < 60 * 40 && game.state.phase !== 'over'; i++) {
    const s = game.state;
    if (s.phase === 'telegraph' && prev !== 'telegraph') seen.push(s.attack);
    prev = s.phase;
    game.update(DT, perfect(0, i, s));
  }
  assert.ok(seen.length >= 3);
  for (let i = 1; i < seen.length; i++) assert.ok(!(seen[i] === 'tray' && seen[i - 1] === 'tray'));
  assert.equal(seen[0], 'tray');
  assert.equal(seen[1], 'toner');
});

test('timingsFor changes at HP 6 and HP 3', () => {
  assert.deepEqual(timingsFor(12), { telegraph: 1.5, gap: 1.2 });
  assert.deepEqual(timingsFor(7), { telegraph: 1.5, gap: 1.2 });
  assert.deepEqual(timingsFor(6), { telegraph: 1.2, gap: 0.8 });
  assert.deepEqual(timingsFor(4), { telegraph: 1.2, gap: 0.8 });
  assert.deepEqual(timingsFor(3), { telegraph: 1.0, gap: 0.6 });
  assert.deepEqual(timingsFor(1), { telegraph: 1.0, gap: 0.6 });
});

test('the game really uses the tiered telegraph and gap lengths', () => {
  const tiersSeen = new Set();
  for (let seed = 1; seed <= 80; seed++) {
    const { game } = newGame(seededRng(seed));
    let prev = 'intro';
    let telegraphFrames = 0;
    let idleFrames = 0;
    let hpAtTelegraph = 0;
    let hpAtIdle = 0;
    for (let i = 0; i < 60 * 200 && game.state.phase !== 'over'; i++) {
      const s = game.state;
      if (s.phase === 'idle' && prev !== 'idle') { idleFrames = 0; hpAtIdle = s.printerHp; }
      if (s.phase === 'telegraph' && prev !== 'telegraph') { telegraphFrames = 0; hpAtTelegraph = s.printerHp; }
      if (s.phase === 'idle') idleFrames += 1;
      if (s.phase === 'telegraph') telegraphFrames += 1;
      prev = s.phase;
      game.update(DT, perfect(0, i, s));
      const after = game.state;
      // A telegraph that ran its full length (jam blocked) must match the tier.
      if (s.phase === 'telegraph' && after.phase === 'resolve' && after.lastOutcome === 'blocked') {
        assert.ok(Math.abs(telegraphFrames * DT - timingsFor(hpAtTelegraph).telegraph) < 1e-6,
          `telegraph ${telegraphFrames} frames at hp ${hpAtTelegraph}`);
        tiersSeen.add(`t${timingsFor(hpAtTelegraph).telegraph}`);
      }
      if (s.phase === 'idle' && after.phase === 'telegraph') {
        assert.ok(Math.abs(idleFrames * DT - timingsFor(hpAtIdle).gap) < 1e-6,
          `gap ${idleFrames} frames at hp ${hpAtIdle}`);
        tiersSeen.add(`g${timingsFor(hpAtIdle).gap}`);
      }
    }
  }
  for (const k of ['t1.5', 't1.2', 't1', 'g1.2', 'g0.8', 'g0.6']) assert.ok(tiersSeen.has(k), `never observed ${k}`);
});

// ---- Jam ----

test('jam: fist held >= 0.3 at the instant the telegraph ends blocks it', () => {
  const { game, ctx } = newGame([JAM]);
  toTelegraph(game);
  const n = playTelegraph(game, (k) => (k === 1 ? pose('fist', 0.3) : (k < 90 ? NONE : pose('fist', 0.3))));
  assert.equal(n, 90);
  const s = game.state;
  assert.equal(s.phase, 'resolve');
  assert.equal(s.lastOutcome, 'blocked');
  assert.equal(s.playerHp, 5);
  assert.equal(s.printerHp, 12);
  assert.ok(ctx.log.sfx.includes('block'));
});

test('jam: fist held too briefly at the end does not block', () => {
  const { game, ctx } = newGame([JAM]);
  toTelegraph(game);
  playTelegraph(game, () => pose('fist', 0.29));
  assert.equal(game.state.lastOutcome, 'hurt');
  assert.equal(game.state.playerHp, 4);
  assert.ok(ctx.log.sfx.includes('hurt'));
});

test('jam: the fist must be there at the final instant, not earlier', () => {
  const { game } = newGame([JAM]);
  toTelegraph(game);
  playTelegraph(game, (k) => (k < 90 ? pose('fist', 1) : NONE));
  assert.equal(game.state.lastOutcome, 'hurt');
  assert.equal(game.state.playerHp, 4);
});

test('jam: wrong pose or no hand takes 1 damage at the end, not before', () => {
  for (const hand of [pose('palm', 1), pose('victory', 1), NONE]) {
    const { game } = newGame([JAM]);
    toTelegraph(game);
    let n = 0;
    while (game.state.phase === 'telegraph') {
      n += 1;
      if (n === 89) assert.equal(game.state.playerHp, 5);
      game.update(DT, hand);
    }
    assert.equal(n, 90);
    assert.equal(game.state.playerHp, 4);
    assert.equal(game.state.lastOutcome, 'hurt');
  }
});

test('a hand that is not present never counters even if the pose fields say so', () => {
  const { game } = newGame([JAM]);
  toTelegraph(game);
  playTelegraph(game, () => makeHand({ present: false, pose: 'fist', poseHeld: 5 }));
  assert.equal(game.state.lastOutcome, 'hurt');
});

// ---- Toner ----

test('toner: palm held >= 0.5 interrupts immediately and costs the printer 2 HP', () => {
  const { game, ctx } = newGame([TONER]);
  toTelegraph(game);
  game.update(DT, pose('palm', 0.5));
  const s = game.state;
  assert.equal(s.phase, 'resolve');
  assert.equal(s.attack, 'toner');
  assert.equal(s.lastOutcome, 'interrupted');
  assert.equal(s.printerHp, 10);
  assert.equal(s.playerHp, 5);
  assert.ok(ctx.log.sfx.includes('blast'));
});

test('toner: can be interrupted late in the telegraph, and only counts once', () => {
  const { game } = newGame([TONER]);
  toTelegraph(game);
  const n = playTelegraph(game, (k) => (k < 60 ? pose('palm', 0.4) : pose('palm', 0.5)));
  assert.equal(n, 60);
  assert.equal(game.state.lastOutcome, 'interrupted');
  run(game, 0.3, pose('palm', 2)); // still holding during resolve
  assert.equal(game.state.printerHp, 10);
  assert.equal(game.state.playerHp, 5);
});

test('toner: palm held < 0.5 never counters; damage lands at the end of the telegraph', () => {
  const { game } = newGame([TONER]);
  toTelegraph(game);
  let n = 0;
  while (game.state.phase === 'telegraph') {
    n += 1;
    if (n === 89) assert.equal(game.state.playerHp, 5);
    game.update(DT, pose('palm', 0.49));
  }
  assert.equal(n, 90);
  assert.equal(game.state.lastOutcome, 'hurt');
  assert.equal(game.state.playerHp, 4);
  assert.equal(game.state.printerHp, 12);
});

test('toner: a fist does not interrupt it', () => {
  const { game } = newGame([TONER]);
  toTelegraph(game);
  playTelegraph(game, () => pose('fist', 3));
  assert.equal(game.state.lastOutcome, 'hurt');
});

// ---- Tray ----

test('tray: victory held >= 0.5 hits immediately for 3 HP', () => {
  const { game, ctx } = newGame([TRAY]);
  toTelegraph(game);
  game.update(DT, pose('victory', 0.5));
  const s = game.state;
  assert.equal(s.phase, 'resolve');
  assert.equal(s.attack, 'tray');
  assert.equal(s.lastOutcome, 'crit');
  assert.equal(s.printerHp, 9);
  assert.equal(s.playerHp, 5);
  assert.ok(ctx.log.sfx.includes('hit'));
  run(game, 0.3, pose('victory', 2));
  assert.equal(game.state.printerHp, 9, 'a tray hit counts once');
});

test('tray: ignoring it costs nothing, the chance is just missed', () => {
  const { game } = newGame([TRAY]);
  toTelegraph(game);
  playTelegraph(game, () => pose('victory', 0.49));
  const s = game.state;
  assert.equal(s.phase, 'resolve');
  assert.equal(s.lastOutcome, 'missed');
  assert.equal(s.playerHp, 5);
  assert.equal(s.printerHp, 12);
});

// ---- Resolve / flow ----

test('resolve lasts 0.6 s and then returns to idle', () => {
  const { game } = newGame([TONER]);
  toTelegraph(game);
  game.update(DT, pose('palm', 1));
  assert.equal(game.state.phase, 'resolve');
  run(game, 0.55, NONE);
  assert.equal(game.state.phase, 'resolve');
  run(game, 0.1, NONE);
  assert.equal(game.state.phase, 'idle');
  assert.equal(game.state.attack, null);
});

// ---- Heal ----

test('heal: thumb up held 1.0 s gives +1 HP and starts a 6 s cooldown', () => {
  const { game, ctx } = newGame([JAM]);
  toTelegraph(game);
  playTelegraph(game, () => NONE); // take a hit: HP 4
  assert.equal(game.state.playerHp, 4);
  runUntil(game, (s) => s.phase === 'idle', NONE);
  game.update(DT, pose('thumb_up', 0.99));
  assert.equal(game.state.playerHp, 4, 'not held long enough');
  game.update(DT, pose('thumb_up', 1.0));
  assert.equal(game.state.playerHp, 5);
  assert.ok(Math.abs(game.state.healCooldown - 6) < 1e-9);
  assert.ok(ctx.log.sfx.includes('heal'));
});

test('heal never exceeds max HP and does not start a cooldown at full health', () => {
  const { game, ctx } = newGame([JAM]);
  runUntil(game, (s) => s.phase === 'idle', NONE);
  game.update(DT, pose('thumb_up', 5));
  assert.equal(game.state.playerHp, 5);
  assert.equal(game.state.healCooldown, 0);
  assert.ok(!ctx.log.sfx.includes('heal'));
});

test('heal respects the cooldown and does not counter the attack', () => {
  const { game } = newGame([JAM]);
  const healAt = [];
  let prevCd = 0;
  const thumb = pose('thumb_up', 5);
  for (let i = 0; i < 60 * 60 && game.state.phase !== 'over'; i++) {
    game.update(DT, thumb);
    const cd = game.state.healCooldown;
    if (cd > prevCd) healAt.push(i * DT);
    prevCd = cd;
  }
  assert.ok(healAt.length >= 2, `expected at least two heals, got ${healAt.length}`);
  for (let i = 1; i < healAt.length; i++) {
    assert.ok(healAt[i] - healAt[i - 1] >= 6 - 1e-6, `heals only ${healAt[i] - healAt[i - 1]} s apart`);
  }
  // The thumb never blocked anything: the game still ends with the printer winning.
  assert.equal(game.state.phase, 'over');
  assert.equal(game.state.winner, 'printer');
});

test('heal also works during a telegraph and leaves the attack running', () => {
  const { game } = newGame([JAM]);
  toTelegraph(game);
  playTelegraph(game, () => NONE);
  assert.equal(game.state.playerHp, 4);
  runUntil(game, (s) => s.phase === 'idle', NONE);
  runUntil(game, (s) => s.phase === 'telegraph', NONE);
  game.update(DT, pose('thumb_up', 1));
  assert.equal(game.state.playerHp, 5);
  assert.equal(game.state.phase, 'telegraph');
  assert.equal(game.state.attack, 'jam');
  playTelegraph(game, () => pose('thumb_up', 1));
  assert.equal(game.state.lastOutcome, 'hurt');
  assert.equal(game.state.playerHp, 4);
});

// ---- Whole games ----

test('a scripted perfect player wins', () => {
  for (const seed of [1, 2, 3, 4, 5]) {
    const { game, ctx } = newGame(seededRng(seed));
    runUntil(game, (s) => s.phase === 'over', perfect, 120);
    const s = game.state;
    assert.equal(s.winner, 'player', `seed ${seed}`);
    assert.ok(s.printerHp <= 0);
    assert.equal(s.playerHp, 5);
    assert.ok(ctx.log.sfx.includes('win'));
    assert.ok(!ctx.log.sfx.includes('gameover'));
  }
});

test('an idle player (no hand) loses', () => {
  for (const seed of [1, 2, 3]) {
    const { game, ctx } = newGame(seededRng(seed));
    runUntil(game, (s) => s.phase === 'over', NONE, 120);
    const s = game.state;
    assert.equal(s.winner, 'printer', `seed ${seed}`);
    assert.equal(s.playerHp, 0);
    assert.equal(s.printerHp, 12);
    assert.ok(ctx.log.sfx.includes('gameover'));
  }
});

test('once over, updates do nothing to the game state', () => {
  const { game } = newGame([JAM]);
  runUntil(game, (s) => s.phase === 'over', NONE, 120);
  const before = JSON.stringify(game.state);
  run(game, 3, pose('thumb_up', 5));
  assert.equal(JSON.stringify(game.state), before);
});

// ---- End screen (real kit) ----

function pinchAt(rect) {
  return makeHand({
    present: true, pinch: true, pinchStart: true,
    x: (rect.x + rect.w / 2) / 1280, y: (rect.y + rect.h / 2) / 720,
  });
}

function overGame() {
  const ctx = fakeCtx({ kit, rng: seededRng(7) });
  const game = duel.createGame(ctx);
  game.start();
  runUntil(game, (s) => s.phase === 'over', NONE, 120);
  return { ctx, game };
}

test('end screen: pinching "Jogar de novo" restarts the duel', () => {
  const { game } = overGame();
  game.update(DT, pinchAt(kit.END_BUTTONS.again));
  assert.deepEqual(game.state, {
    phase: 'intro', playerHp: 5, printerHp: 12, attack: null, winner: null, lastOutcome: null, healCooldown: 0,
  });
});

test('end screen: pinching "Sair" exits', () => {
  const { ctx, game } = overGame();
  game.update(DT, pinchAt(kit.END_BUTTONS.exit));
  assert.equal(ctx.log.exits, 1);
  assert.equal(game.state.phase, 'over');
});

test('end screen: a pinch elsewhere, or hovering without pinching, does nothing', () => {
  const { ctx, game } = overGame();
  game.update(DT, makeHand({ present: true, pinch: true, pinchStart: true, x: 0.02, y: 0.02 }));
  const a = kit.END_BUTTONS.again;
  game.update(DT, makeHand({ present: true, x: (a.x + a.w / 2) / 1280, y: (a.y + a.h / 2) / 720 }));
  assert.equal(ctx.log.exits, 0);
  assert.equal(game.state.phase, 'over');
});

test('end screen also appears after a win and can restart', () => {
  const ctx = fakeCtx({ kit, rng: seededRng(3) });
  const game = duel.createGame(ctx);
  game.start();
  runUntil(game, (s) => s.phase === 'over', perfect, 120);
  assert.equal(game.state.winner, 'player');
  game.draw(fakeG());
  game.update(DT, pinchAt(kit.END_BUTTONS.again));
  assert.equal(game.state.phase, 'intro');
  assert.equal(game.state.winner, null);
});

// ---- Drawing ----

test('draw runs in every phase and with every attack, using only known sprites', () => {
  for (const rngValue of [JAM, TONER, TRAY]) {
    for (const player of [perfect, () => NONE]) {
      const ctx = fakeCtx({ kit, rng: fixedRng([rngValue]) });
      const game = duel.createGame(ctx);
      game.start();
      const phases = new Set();
      const attacks = new Set();
      const g = fakeG();
      game.draw(g);
      for (let i = 0; i < 60 * 60 && game.state.phase !== 'over'; i++) {
        const s = game.state;
        phases.add(s.phase);
        if (s.attack) attacks.add(s.attack);
        let hand = player(0, i, s);
        // Sometimes feed a half-held pose so the hold bar and the heal readout are drawn.
        if (player === perfect && s.phase === 'telegraph' && i % 3 === 0) hand = pose(COUNTER_POSE[s.attack], 0.1);
        game.update(DT, hand);
        if (i % 4 === 0) assert.doesNotThrow(() => game.draw(g));
      }
      phases.add(game.state.phase);
      assert.doesNotThrow(() => game.draw(g));
      const mayNotEnd = player === perfect && rngValue === JAM; // a perfect player never hurts a jam-only printer
      for (const p of ['intro', 'idle', 'telegraph', 'resolve', 'over']) {
        if (p === 'over' && mayNotEnd) continue;
        assert.ok(phases.has(p), `phase ${p} not drawn`);
      }
      assert.ok(attacks.size >= 1);
      for (const name of ctx.log.art) assert.ok(SPRITES.includes(name), `unknown sprite ${name}`);
      for (const name of ['printer', 'heart', 'coffee']) assert.ok(ctx.log.art.includes(name), `${name} not drawn`);
    }
  }
});

test('draw shows the telegraph sprites and the angry printer', () => {
  const seen = {};
  for (const [rngValue, sprite] of [[JAM, 'paper_ball'], [TONER, 'toner_blast'], [TRAY, 'printer_open']]) {
    const { game, ctx } = newGame([rngValue], { kit });
    toTelegraph(game);
    game.draw(fakeG());
    seen[sprite] = ctx.log.art.includes(sprite);
  }
  assert.deepEqual(seen, { paper_ball: true, toner_blast: true, printer_open: true });
});

test('draw works with a hand that is missing and with the fake kit', () => {
  const ctx = fakeCtx();
  const game = duel.createGame(ctx);
  game.start();
  assert.doesNotThrow(() => game.draw(fakeG()));
  run(game, 6, NONE);
  assert.doesNotThrow(() => game.draw(fakeG()));
  game.stop();
  game.stop();
});


// ====================================================================
// Duel v2 (CONTRACTS.md section 12): the look and feel
// ====================================================================

const SCRIPTED_POSE = { jam: 'fist', toner: 'palm', tray: 'victory' };

// A hand with real-looking landmarks (what the camera gives), or none (what the mouse gives).
function lmHand(poseName, held = 1, withLandmarks = true) {
  const extra = {};
  if (withLandmarks) {
    extra.landmarks = poseHand(poseName, 0).map((p) => ({ x: 0.5 + (p.x - 0.5) * 0.3, y: 0.5 + (p.y - 0.5) * 0.3 }));
    extra.aspect = 4 / 3;
  }
  return makeHand({ present: true, x: 0.25, y: 0.5, pose: poseName, poseHeld: held, ...extra });
}

// ---- the attack order does not depend on anything visual ----

// Snapshots taken from the game BEFORE the revamp: J = jam, T = toner, Y = tray.
const ATTACK_ORDER = {
  1: { idle: 'TJTYTJ', perfect: 'TJTYTJTT' },
  2: { idle: 'TJJTYT', perfect: 'TJJTYTTJY' },
  3: { idle: 'TJTJYJ', perfect: 'TJTJYJTJJTJJT' },
  11: { idle: 'TTTTYT', perfect: 'TTTTYT' },
  42: { idle: 'TTYTJT', perfect: 'TTYTJTJT' },
};

function attackOrder(seed, perfectPlayer, drawEvery = 0) {
  const ctx = fakeCtx({ kit, rng: seededRng(seed) });
  const game = duel.createGame(ctx);
  game.start();
  const g = fakeG();
  const out = [];
  let prev = null;
  for (let i = 0; i < 60 * 300 && game.state.phase !== 'over'; i++) {
    const s = game.state;
    if (s.phase === 'telegraph' && prev !== 'telegraph') out.push({ jam: 'J', toner: 'T', tray: 'Y' }[s.attack]);
    prev = s.phase;
    const hand = perfectPlayer && s.phase === 'telegraph' ? lmHand(SCRIPTED_POSE[s.attack]) : NONE;
    game.update(DT, hand);
    if (drawEvery && i % drawEvery === 0) game.draw(g);
  }
  return out.join('');
}

test('the attack order for a seed is exactly what it was before the visual revamp', () => {
  for (const [seed, want] of Object.entries(ATTACK_ORDER)) {
    assert.equal(attackOrder(Number(seed), false), want.idle, `seed ${seed} idle`);
    assert.equal(attackOrder(Number(seed), true), want.perfect, `seed ${seed} perfect`);
  }
});

test('drawing and effects never touch ctx.rng: one rng call per attack, same order with or without draw', () => {
  for (const seed of [1, 2, 3]) {
    let calls = 0;
    const base = seededRng(seed);
    const rng = () => { calls += 1; return base(); };
    const ctx = fakeCtx({ kit, rng });
    const game = duel.createGame(ctx);
    game.start();
    const g = fakeG();
    let attacks = 0;
    let prev = null;
    for (let i = 0; i < 60 * 200 && game.state.phase !== 'over'; i++) {
      const s = game.state;
      if (s.phase === 'telegraph' && prev !== 'telegraph') attacks += 1;
      prev = s.phase;
      game.update(DT, s.phase === 'telegraph' ? lmHand(SCRIPTED_POSE[s.attack]) : NONE);
      game.draw(g);
    }
    assert.ok(attacks >= 4);
    assert.equal(calls, attacks, `seed ${seed}: ${calls} rng calls for ${attacks} attacks`);
    assert.equal(attackOrder(seed, true, 1), ATTACK_ORDER[seed].perfect);
  }
});

test('no module of the duel reads the clock or Math.random', () => {
  const dir = new URL('../src/games/duel/', import.meta.url);
  const files = readdirSync(dir).filter((f) => f.endsWith('.js'));
  assert.ok(files.length >= 5);
  for (const f of files) {
    const src = readFileSync(new URL(f, dir), 'utf8').replace(/\/\/.*$/gm, ''); // comments may name what they avoid
    assert.ok(!/Math\.random|Date\.now|performance\.now|new Date|requestAnimationFrame|setTimeout|setInterval/.test(src), `${f} reads time or randomness`);
    assert.ok(!/\bdocument\b|\bwindow\b|\bnavigator\b/.test(src), `${f} touches the DOM`);
  }
});

// ---- draw never throws, in every phase / attack / outcome, with and without landmarks ----

test('draw never throws in any phase, attack or outcome, with and without landmarks', () => {
  const outcomes = new Set();
  const phases = new Set();
  const attacks = new Set();
  for (const withLandmarks of [true, false]) {
    for (const rngValue of [JAM, TONER, TRAY]) {
      for (const style of ['perfect', 'none', 'partial', 'wrong', 'heal']) {
        const ctx = fakeCtx({ kit, rng: fixedRng([rngValue]) });
        ctx.ghost = { draw: drawHandGhost, poseHand, placeHand, layer: null }; // the real outline renderer
        const game = duel.createGame(ctx);
        game.start();
        const g = fakeG();
        for (let i = 0; i < 60 * 70 && game.state.phase !== 'over'; i++) {
          const s = game.state;
          phases.add(s.phase);
          if (s.attack) attacks.add(s.attack);
          if (s.lastOutcome) outcomes.add(s.lastOutcome);
          let hand = NONE;
          const need = s.attack ? SCRIPTED_POSE[s.attack] : 'none';
          if (style === 'perfect' && s.phase === 'telegraph') hand = lmHand(need, 1, withLandmarks);
          else if (style === 'partial' && s.phase === 'telegraph') hand = lmHand(need, 0.2 + (i % 20) * 0.01, withLandmarks);
          else if (style === 'wrong') hand = lmHand(i % 7 < 3 ? 'point' : 'fist', 0.1, withLandmarks);
          else if (style === 'heal') hand = lmHand('thumb_up', 1 + (i % 30) / 10, withLandmarks);
          game.update(i % 11 === 0 ? 0 : DT, hand); // some hit-stop frames
          if (i % 3 === 0) assert.doesNotThrow(() => game.draw(g), `draw failed in ${s.phase}/${s.attack}`);
        }
        phases.add(game.state.phase);
        if (game.state.lastOutcome) outcomes.add(game.state.lastOutcome);
        for (let k = 0; k < 40; k++) { // the end screen and what lingers behind it
          game.update(k % 5 === 0 ? 0 : DT, NONE);
          assert.doesNotThrow(() => game.draw(g), 'draw failed after the game ended');
        }
      }
    }
  }
  for (const p of ['intro', 'idle', 'telegraph', 'resolve', 'over']) assert.ok(phases.has(p), `phase ${p} not seen`);
  for (const a of ['jam', 'toner', 'tray']) assert.ok(attacks.has(a), `attack ${a} not seen`);
  for (const o of ['blocked', 'interrupted', 'crit', 'hurt', 'missed']) assert.ok(outcomes.has(o), `outcome ${o} not seen`);
});

test('draw copes with odd hands: missing landmarks fields, NaN positions, held hands', () => {
  const { game } = newGame([TONER], { kit });
  const g = fakeG();
  toTelegraph(game);
  const odd = [
    makeHand({ present: true, pose: 'palm', poseHeld: 0.2, landmarks: [] }),
    makeHand({ present: true, pose: 'palm', poseHeld: 0.2, landmarks: new Array(21).fill({ x: NaN, y: NaN }), aspect: 0 }),
    makeHand({ present: true, pose: 'weird', poseHeld: NaN, x: NaN, y: NaN }),
    makeHand({ present: true, held: true, pose: 'fist', poseHeld: 0.1, landmarks: poseHand('fist', 0), aspect: 4 / 3 }),
    null,
    undefined,
  ];
  for (const h of odd) {
    assert.doesNotThrow(() => { game.update(DT, h); game.draw(g); });
  }
});

// ---- the printer rig ----

test('every printer expression draws, alone and cross-faded, with extreme parameters', () => {
  for (const name of ['idle', 'focus', 'angry', 'charging', 'open', 'hurt', 'dizzy', 'enraged', 'defeated']) {
    assert.ok(EXPRESSIONS.includes(name), `prototype expression ${name} missing`);
  }
  assert.ok(EXPRESSIONS.includes('smug') && EXPRESSIONS.includes('panic'));
  const g = fakeG();
  for (const expr of EXPRESSIONS) {
    for (const t of [0, 0.7, 3.3, 99.5]) {
      assert.doesNotThrow(() => drawPrinter(g, 640, 360, 360, { expr, t }), expr);
      assert.doesNotThrow(() => drawPrinter(g, 640, 360, 200, {
        expr, prevExpr: 'idle', mix: 0.4, squash: 0.8, shakeX: 5, shakeY: -3, tray: 1, feed: 1,
        tint: { color: '#ff2a10', alpha: 0.3 }, glowColor: '#ffd040', glow: 2, eyeLook: { x: -1, y: 1 },
        t, lcd: 'POSSUÍDA', eyeOpen: 0.5, rot: 0.1, sweat: 1, smoke: 1,
      }), expr);
    }
  }
  // garbage in, no throw out
  for (const bad of [undefined, null, {}, { expr: 'nope' }, { expr: 'idle', squash: -1, mix: NaN, tray: NaN, eyeLook: null }, { expr: 'smug', prevExpr: 'x' }]) {
    assert.doesNotThrow(() => drawPrinter(g, 0, 0, 100, bad));
  }
  assert.ok(g.calls.fillRect > 100);
});

test('the printer drawing uses only canvas calls and never reads back from g', () => {
  const log = [];
  const g = new Proxy({}, {
    get(_, prop) {
      log.push(String(prop));
      return () => ({ addColorStop() {}, width: 10 });
    },
    set() { return true; },
  });
  drawPrinter(g, 100, 100, 100, { expr: 'enraged', t: 1 });
  assert.ok(log.length > 50);
});

// ---- effects through ctx.fx ----

const fxNames = (ctx) => ctx.fx.log.map((e) => e[0]);
const fxCount = (ctx, name) => fxNames(ctx).filter((n) => n === name).length;

test('fx: a block gives sparks, a ring, a tiny hit-stop and a shake', () => {
  const { game, ctx } = newGame([JAM]);
  toTelegraph(game);
  const before = ctx.fx.log.length;
  playTelegraph(game, () => pose('fist', 1));
  assert.equal(game.state.lastOutcome, 'blocked');
  const added = ctx.fx.log.slice(before);
  const names = added.map((e) => e[0]);
  for (const n of ['burst', 'ring', 'hitStop', 'shake']) assert.ok(names.includes(n), `no ${n} on block`);
  const stop = added.find((e) => e[0] === 'hitStop');
  assert.ok(stop[1] > 0 && stop[1] <= 0.06, `block hit-stop should be tiny, got ${stop[1]}`);
});

test('fx: an interrupt gives a burst, hit-stop, shake and a -2 float text', () => {
  const { game, ctx } = newGame([TONER]);
  toTelegraph(game);
  game.update(DT, pose('palm', 0.5));
  assert.equal(game.state.lastOutcome, 'interrupted');
  assert.ok(fxCount(ctx, 'burst') >= 1 && fxCount(ctx, 'ring') >= 1, 'cast effects come at once');
  run(game, 0.5, NONE); // the shockwave needs a moment to land
  for (const n of ['burst', 'hitStop', 'shake', 'floatText', 'flash']) assert.ok(fxNames(ctx).includes(n), `no ${n} on interrupt`);
  const text = ctx.fx.log.find((e) => e[0] === 'floatText');
  assert.equal(text[3], '-2');
  assert.ok(ctx.fx.log.find((e) => e[0] === 'hitStop' && e[1] >= 0.05));
});

test('fx: a crit gives a burst, a long hit-stop, a heavy shake and a -3 float text', () => {
  const { game, ctx } = newGame([TRAY]);
  toTelegraph(game);
  game.update(DT, pose('victory', 0.5));
  assert.equal(game.state.lastOutcome, 'crit');
  run(game, 0.5, NONE);
  for (const n of ['burst', 'ring', 'hitStop', 'shake', 'floatText']) assert.ok(fxNames(ctx).includes(n), `no ${n} on crit`);
  assert.equal(ctx.fx.log.find((e) => e[0] === 'floatText' && e[3] === '-3')[3], '-3');
  const stops = ctx.fx.log.filter((e) => e[0] === 'hitStop').map((e) => e[1]);
  assert.ok(Math.max(...stops) >= 0.1, 'the crit hit-stop is the longest');
  const shakes = ctx.fx.log.filter((e) => e[0] === 'shake').map((e) => e[1]);
  assert.ok(Math.max(...shakes) >= 0.6);
});

test('fx: taking damage gives a red flash, a shake and a -1 over the broken heart', () => {
  const { game, ctx } = newGame([JAM]);
  toTelegraph(game);
  playTelegraph(game, () => NONE);
  assert.equal(game.state.lastOutcome, 'hurt');
  const flash = ctx.fx.log.find((e) => e[0] === 'flash');
  assert.ok(flash, 'no flash on damage');
  assert.match(flash[1], /^#f[0-9a-f]2020$|^#ff/i);
  assert.ok(fxNames(ctx).includes('shake') && fxNames(ctx).includes('hitStop'));
  assert.equal(ctx.fx.log.find((e) => e[0] === 'floatText')[3], '-1');
});

test('fx: healing gives green particles, a ring and a +1', () => {
  const { game, ctx } = newGame([JAM]);
  toTelegraph(game);
  playTelegraph(game, () => NONE);
  runUntil(game, (s) => s.phase === 'idle', NONE);
  const before = ctx.fx.log.length;
  game.update(DT, pose('thumb_up', 1));
  assert.equal(game.state.playerHp, 5);
  const added = ctx.fx.log.slice(before);
  const burstCall = added.find((e) => e[0] === 'burst');
  assert.ok(burstCall, 'no burst on heal');
  assert.ok(burstCall[3].colors.some((c) => /^#[0-9a-f]*[6-9a-f][0-9a-f]*$/i.test(c)));
  assert.ok(added.some((e) => e[0] === 'ring'));
  assert.equal(added.find((e) => e[0] === 'floatText')[3], '+1');
});

test('fx: crossing HP 6 and HP 3 each fire the strong red flash and a shake', () => {
  const { game, ctx } = newGame([TONER]);
  const furyFlashes = () => ctx.fx.log.filter((e) => e[0] === 'flash' && e[1] === '#ff2a10');
  const seen = [];
  let prevHp = game.state.printerHp;
  for (let i = 0; i < 60 * 200 && game.state.phase !== 'over'; i++) {
    const s = game.state;
    game.update(DT, perfect(0, i, s));
    if (game.state.printerHp !== prevHp) {
      const before = furyFlashes().length;
      prevHp = game.state.printerHp;
      run(game, 0.4, NONE); // let the hit land
      seen.push({ hp: prevHp, fury: furyFlashes().length - before });
    }
  }
  const at = (hp) => seen.find((e) => e.hp === hp);
  assert.equal(at(10).fury, 0);
  assert.equal(at(8).fury, 0);
  assert.equal(at(6).fury, 1, 'HP 12 -> 6 crosses the first tier');
  assert.equal(at(4).fury, 0);
  assert.equal(at(2).fury, 1, 'HP 4 -> 2 crosses the second tier');
  assert.equal(furyFlashes().length, 2);
  const f = furyFlashes()[0];
  assert.ok(f[2] >= 0.5, `the fury flash is strong (alpha ${f[2]})`);
  assert.ok(ctx.fx.log.some((e) => e[0] === 'shake' && e[1] >= 0.5));
});

test('fx: with tray crits only (12 -> 9 -> 6) the first tier is crossed once, with one fury flash', () => {
  const { game, ctx } = newGame([TRAY]);
  runUntil(game, (s) => s.printerHp <= 6, perfect, 120);
  run(game, 0.6, NONE);
  assert.equal(ctx.fx.log.filter((e) => e[0] === 'flash' && e[1] === '#ff2a10').length, 1);
});

test('fx: the intro and the end of the duel have their own juice', () => {
  const { game, ctx } = newGame([TONER]);
  run(game, 2.2, NONE);
  assert.ok(fxNames(ctx).includes('flash'), 'the possession flash');
  const win = newGame(seededRng(3));
  runUntil(win.game, (s) => s.phase === 'over', perfect, 120);
  run(win.game, 0.5, NONE);
  assert.ok(win.ctx.fx.log.some((e) => e[0] === 'burst' && e[3].shape === 'paper'), 'paper confetti when the printer dies');
});

test('fx: restarting clears pending effects of the previous duel', () => {
  const { game, ctx } = newGame([TONER]);
  toTelegraph(game);
  game.update(DT, pose('palm', 0.5)); // an impact is now scheduled
  game.start();
  const before = ctx.fx.log.length;
  run(game, 1.0, NONE);
  assert.equal(ctx.fx.log.slice(before).filter((e) => e[0] === 'hitStop' || e[0] === 'floatText').length, 0);
  assert.equal(game.state.printerHp, 12);
});

// ---- dt === 0 (hit-stop) ----

test('update(0) advances nothing: no timers, no effects, no phase change', () => {
  const { game, ctx } = newGame([JAM]);
  // intro
  for (let i = 0; i < 300; i++) game.update(0, NONE);
  assert.equal(game.state.phase, 'intro');
  run(game, 1.9, NONE);
  for (let i = 0; i < 300; i++) game.update(0, NONE);
  assert.equal(game.state.phase, 'intro');
  run(game, 0.1, NONE);
  assert.equal(game.state.phase, 'idle');
  // a telegraph still lasts exactly 90 frames of real time, however many zero-dt frames are mixed in
  runUntil(game, (s) => s.phase === 'telegraph', NONE);
  let n = 0;
  while (game.state.phase === 'telegraph') {
    for (let k = 0; k < 4; k++) game.update(0, pose('fist', 0.1)); // hit-stop frames
    game.update(DT, pose('fist', 0.3));
    n += 1;
    assert.ok(n < 1000);
  }
  assert.equal(n, 90);
  assert.equal(game.state.lastOutcome, 'blocked');
  const logLen = ctx.fx.log.length;
  const g = fakeG();
  for (let i = 0; i < 50; i++) { game.update(0, NONE); game.draw(g); }
  assert.equal(ctx.fx.log.length, logLen, 'zero-dt frames must not fire effects');
});

test('update(0) with a counter held still resolves it once, and never divides by dt', () => {
  const { game } = newGame([TONER]);
  toTelegraph(game);
  assert.doesNotThrow(() => { for (let i = 0; i < 5; i++) game.update(0, pose('palm', 0.6)); });
  assert.equal(game.state.lastOutcome, 'interrupted');
  assert.equal(game.state.printerHp, 10);
  assert.doesNotThrow(() => game.draw(fakeG()));
});

// ---- the hand outline, hint and hold ring ----

test('the live hand is drawn from landmarks, with a hold ring that fills and turns green when armed', () => {
  const ctx = fakeCtx({ kit, rng: fixedRng([JAM]) });
  const calls = [];
  ctx.ghost = { draw(g, pts, opts) { calls.push({ n: pts.length, opts: { ...opts } }); }, poseHand, placeHand, layer: null };
  const view = duel.createGame(ctx); // picks up the recording ghost
  view.start();
  runUntil(view, (s) => s.phase === 'telegraph', NONE);
  const g = fakeG();
  const progressOf = (held) => {
    calls.length = 0;
    view.update(DT, lmHand('fist', held));
    view.draw(g);
    return calls.filter((c) => c.n === 21);
  };
  const half = progressOf(0.15);
  assert.ok(half.length >= 2, 'live hand and hint card both drawn');
  assert.ok(half.some((c) => Math.abs(c.opts.progress - 0.5) < 0.05), 'ring at half');
  assert.ok(!half.some((c) => c.opts.color === '#5dff7a'), 'not green before it is armed');
  const armed = progressOf(0.4);
  assert.ok(armed.some((c) => c.opts.progress === 1 && c.opts.color === '#5dff7a'), 'ring full and green when armed');
  const wrong = (() => { calls.length = 0; view.update(DT, lmHand('palm', 1)); view.draw(g); return calls.filter((c) => c.n === 21); })();
  assert.ok(wrong.some((c) => c.opts.progress === 0 && c.opts.color === '#ffbf3f'), 'amber when the pose is wrong');
});

test('the hint card draws the pose to make (poseHand + placeHand + draw) and the hand falls back to poseHand without landmarks', () => {
  const asked = [];
  for (const [rngValue, expectPose] of [[JAM, 'fist'], [TONER, 'palm'], [TRAY, 'victory']]) {
    const ctx = fakeCtx({ kit, rng: fixedRng([rngValue]) });
    const draws = [];
    ctx.ghost = {
      draw(g, pts) { draws.push(pts.length); },
      poseHand(name, t) { asked.push(name); return poseHand(name, t); },
      placeHand,
      layer: null,
    };
    const game2 = duel.createGame(ctx);
    game2.start();
    runUntil(game2, (s) => s.phase === 'telegraph', NONE);
    asked.length = 0;
    game2.update(DT, lmHand('none', 0.1, false)); // mouse-style hand: no landmarks
    game2.draw(fakeG());
    assert.ok(asked.includes(expectPose), `hint for ${expectPose} not drawn`);
    assert.ok(asked.includes('none'), 'the live hand falls back to poseHand(hand.pose)');
    assert.ok(draws.length >= 2 && draws.every((n) => n === 21));
  }
});

test('the duel hides the shell outline layer while it runs and restores it on stop', () => {
  const modes = [];
  const ctx = fakeCtx({ kit });
  ctx.ghost.layer = { setMode(m) { modes.push(m); } };
  const game = duel.createGame(ctx);
  game.start();
  assert.equal(modes[modes.length - 1], 'off');
  game.stop();
  assert.equal(modes[modes.length - 1], 'auto');
  game.stop();
  assert.doesNotThrow(() => game.stop());
});

test('createView works on its own with a bare context', () => {
  const ctx = fakeCtx({ kit });
  delete ctx.fx;
  delete ctx.ghost;
  const view = createView(ctx, { TUNING, TEXT: duel.TEXT });
  view.reset();
  const snap = { phase: 'telegraph', playerHp: 5, printerHp: 12, attack: 'jam', winner: null, lastOutcome: null, healCooldown: 0, timer: 1, telegraphTime: 1.5 };
  view.event('telegraph', { attack: 'jam', length: 1.5 });
  view.event('hurt', { hp: 4 });
  view.event('interrupted', { printerHp: 10 });
  view.event('fury', { tier: 1 });
  view.event('nonsense', {});
  for (let i = 0; i < 120; i++) view.update(DT, snap, lmHand('fist', 0.1, false));
  assert.doesNotThrow(() => view.draw(fakeG(), snap, lmHand('fist', 0.1, false)));
});

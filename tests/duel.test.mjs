// Tests for the Duelo com a Impressora game (SPEC.md section 2).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as duel from '../src/games/duel.js';
import * as kit from '../src/ui/kit.js';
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

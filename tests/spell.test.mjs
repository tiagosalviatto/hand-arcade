// Tests for the Duelo de Feitiços game (SPEC.md section 4).
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import * as spell from '../src/games/spell.js';
import * as kit from '../src/ui/kit.js';
import { poseHand, placeHand, drawHandGhost } from '../src/ui/ghost.js';
import { SIGNS, SIGN_ORDER } from '../src/games/spell/text.js';
import { SKIP_BTN, HELP_BTN } from '../src/games/spell/layout.js';
import { emptyHand, makeHand, fakeCtx, fakeG, fixedRng, seededRng, run } from './helpers.mjs';
import { STRATEGIES, playFight as botFight } from '../tools/spell-bots.mjs';

const { TUNING, readSign, moodFor, idleGapFor, aiWeights, pickWeighted } = spell;
const DT = 1 / 60;
const NONE = emptyHand();
const BASE = JSON.parse(JSON.stringify(TUNING));

// The mechanics tests below were written against the numbers of SPEC.md section 4 and run with them by default.
// The numbers the game ships with were rebalanced afterwards (see TUNING in spell.js and tools/spell-bots.mjs);
// tests that want them call shipped(). Rules that only exist after the rebalance are switched on explicitly.
const SPEC_NUMBERS = {
  printerHp: 12, sparkRecover: 0.5, spellDamage: [2, 4, 7], perfectWindow: 0.35, printerFlight: 0.45,
  printerWardCooldown: 2.5, gatherGrace: 0, absorbCharge: 0, sparkReadCount: 1e9, mendGrace: 0, signDropGrace: 0,
  gatherTime: 1.0, flightTime: 0.35, castWindup: 0.6, spellRecover: 0.7, wardStamina: 1.5, wardBreakCooldown: 2.0,
  hitStun: 0.3, printerGatherTime: 1.1, printerSparkWindup: 0.5, printerBlastWindup: 0.9, printerWardTime: 1.2,
  printerStun: 0.4, moodAngryHp: 8, moodFuriousHp: 4, idleGap: { calm: 1.0, angry: 0.7, furious: 0.45 },
  aiReaction: 0.5, idleRead: 2.0, wardRead: 1.0,
};
const clone = (o) => JSON.parse(JSON.stringify(o));

function shipped() {
  Object.assign(TUNING, clone(BASE));
  TUNING.endGuard = 0; // the end-screen guard has its own test
}

beforeEach(() => {
  shipped();
  Object.assign(TUNING, clone(SPEC_NUMBERS));
});

// ---------------------------------------------------------------- helpers

const mk = (pose, extra = {}) => makeHand({ present: true, x: 0.5, y: 0.5, pose, poseHeld: 1, ...extra });
const FIST = mk('fist');
const PALM = mk('palm');
const POINT = mk('point');
const THUMB = mk('thumb_up');

const pinchAt = (r) => makeHand({
  present: true, x: (r.x + r.w / 2) / 1280, y: (r.y + r.h / 2) / 720, pinch: true, pinchStart: true,
});

function toFight(game) {
  game.update(DT, pinchAt(SKIP_BTN));
  assert.equal(game.state.phase, 'intro');
  run(game, TUNING.introTime + 0.05, NONE);
  assert.equal(game.state.phase, 'fight');
}

// Fight with the tutorial skipped. rng may be a function, an array (fixedRng) or a {v} box that the test
// steers while it runs. quiet: the printer never acts.
function setup({ rng, quiet = false, tuning = {}, ctxOpts = {} } = {}) {
  if (quiet) TUNING.idleGap = { calm: 1e6, angry: 1e6, furious: 1e6 };
  Object.assign(TUNING, tuning);
  let r = rng || (() => 0.5);
  if (Array.isArray(r)) r = fixedRng(r);
  else if (r && typeof r === 'object') { const box = r; r = () => box.v; }
  const ctx = fakeCtx({ rng: r, ...ctxOpts });
  const game = spell.createGame(ctx);
  game.start();
  toFight(game);
  return { ctx, game };
}

// Step until pred(info) is true (checked before every frame). handFn(info) gives the hand. Returns seconds.
function loop(game, handFn, pred, maxSec = 60) {
  const max = Math.round(maxSec * 60);
  for (let i = 0; i < max; i++) {
    const info = game.info;
    if (pred(info)) return i * DT;
    game.update(DT, typeof handFn === 'function' ? handFn(info) : handFn);
  }
  const info = game.info;
  if (pred(info)) return maxSec;
  throw new Error(`loop: condition not reached in ${maxSec}s; state=${JSON.stringify(game.state)}`);
}

const printerShot = (info) => info.projectiles.find((p) => p.owner === 'printer');
const texts = (ctx) => ctx.fx.log.filter((e) => e[0] === 'floatText').map((e) => e[3]);

// Hold `n` charge levels, with a quiet printer.
function chargeTo(game, n) {
  loop(game, FIST, (i) => i.charge >= n, 10);
  loop(game, NONE, (i) => i.sign === 'none', 1);
}

// ---------------------------------------------------------------- meta, TUNING, readSign

test('meta and TUNING match the spec', () => {
  assert.deepEqual(spell.meta, { id: 'spell', title: 'Duelo de Feitiços', icon: 'icon_duel' });
  assert.equal(TUNING.signHold, 0.2);
  assert.equal(TUNING.gatherTime, 1.0);
  assert.equal(TUNING.flightTime, 0.35);
  assert.equal(TUNING.sparkRecover, 0.5);
  assert.equal(TUNING.castWindup, 0.6);
  assert.deepEqual(TUNING.spellDamage, [2, 4, 7]);
  assert.equal(TUNING.spellRecover, 0.7);
  assert.equal(TUNING.wardStamina, 1.5);
  assert.equal(TUNING.wardRegen, 0.5);
  assert.equal(TUNING.wardBreakCooldown, 2.0);
  assert.equal(TUNING.perfectWindow, 0.35);
  assert.equal(TUNING.mendTime, 1.5);
  assert.equal(TUNING.hitStun, 0.3);
  assert.equal(TUNING.printerGatherTime, 1.1);
  assert.equal(TUNING.printerSparkWindup, 0.5);
  assert.equal(TUNING.printerFlight, 0.45);
  assert.equal(TUNING.printerBlastWindup, 0.9);
  assert.equal(TUNING.printerWardTime, 1.2);
  assert.equal(TUNING.printerWardCooldown, 2.5);
  assert.equal(TUNING.printerStun, 0.4);
  assert.deepEqual(TUNING.readChance, { calm: 0.5, angry: 0.65, furious: 0.8 });
  assert.deepEqual(TUNING.releaseChance, { calm: 0.3, angry: 0.45, furious: 0.6 });
  assert.equal(TUNING.aiReaction, 0.5);
  assert.equal(TUNING.tutorialHold, 0.6);
  assert.equal(TUNING.playerHp, 5);
  assert.equal(TUNING.printerHp, 12);
  assert.equal(TUNING.coffees, 2);
});

test('readSign: poses, landmarks and the mouse fallback', () => {
  const lm = Array.from({ length: 21 }, (_, i) => ({ x: 0.3 + i * 0.01, y: 0.4 }));
  const pt = (active) => ({ active, x: 0.5, y: 0.5, vx: 0, vy: 0, speed: 0 });
  assert.equal(readSign(null), 'none');
  assert.equal(readSign(undefined), 'none');
  assert.equal(readSign(NONE), 'none');
  assert.equal(readSign(mk('fist')), 'gather');
  assert.equal(readSign(mk('palm')), 'ward');
  assert.equal(readSign(mk('thumb_up')), 'mend');
  assert.equal(readSign(mk('none')), 'none');
  // without landmarks (mouse): cast is the 'point' pose, nothing else
  assert.equal(readSign(mk('point')), 'cast');
  assert.equal(readSign(mk('victory')), 'none');
  // with landmarks: cast is the fingertip blade, whatever the recognizer called the pose (except the other signs)
  assert.equal(readSign(mk('none', { landmarks: lm, point: pt(true) })), 'cast');
  assert.equal(readSign(mk('point', { landmarks: lm, point: pt(true) })), 'cast');
  assert.equal(readSign(mk('victory', { landmarks: lm, point: pt(true) })), 'cast');
  assert.equal(readSign(mk('fist', { landmarks: lm, point: pt(true) })), 'gather');
  assert.equal(readSign(mk('palm', { landmarks: lm, point: pt(true) })), 'ward');
  assert.equal(readSign(mk('thumb_up', { landmarks: lm, point: pt(true) })), 'mend');
  assert.equal(readSign(mk('point', { landmarks: lm, point: pt(false) })), 'none');
  assert.equal(readSign(mk('none', { landmarks: lm, point: pt(false) })), 'none');
});

test('a sign is committed after signHold (0.2 s) of continuous reading', () => {
  const { game } = setup({ quiet: true });
  run(game, 0.15, FIST);
  assert.equal(game.state.sign, 'none');
  run(game, 0.1, FIST);
  assert.equal(game.state.sign, 'gather');
  // a flicker restarts the clock
  run(game, 0.05, NONE);
  assert.equal(game.state.sign, 'none');
  run(game, 0.15, PALM);
  assert.equal(game.state.sign, 'none');
  run(game, 0.1, PALM);
  assert.equal(game.state.sign, 'ward');
  // switching signs goes through none
  run(game, 0.1, THUMB);
  assert.equal(game.state.sign, 'none');
  run(game, 0.15, THUMB);
  assert.equal(game.state.sign, 'mend');
  run(game, 0.1, POINT);
  run(game, 0.15, POINT);
  assert.equal(game.state.sign, 'cast');
});

test('initial state has exactly the spec fields and is serializable', () => {
  const ctx = fakeCtx();
  const game = spell.createGame(ctx);
  game.start();
  assert.deepEqual(game.state, {
    phase: 'tutorial', playerHp: 5, printerHp: 12, charge: 0, wardStamina: 1.5, wardBroken: false, wardUp: false,
    coffees: 2, playerAction: 'free', sign: 'none', printerState: 'idle', printerCharge: 0, mood: 'calm', winner: null,
  });
  JSON.stringify(game.state);
});

// ---------------------------------------------------------------- the player

test('gather: 1 charge per second up to 3, progress is lost when the sign is dropped', () => {
  const { game } = setup({ quiet: true });
  run(game, 0.2 + 0.9, FIST);
  assert.equal(game.state.charge, 0);
  run(game, 0.15, FIST);
  assert.equal(game.state.charge, 1);
  run(game, 1.0, FIST);
  assert.equal(game.state.charge, 2);
  run(game, 1.0, FIST);
  assert.equal(game.state.charge, 3);
  run(game, 3.0, FIST);
  assert.equal(game.state.charge, 3, 'capped at 3');
  // fresh game: 0.7 s of progress, release, hold again: the progress did not survive
  const g2 = setup({ quiet: true }).game;
  run(g2, 0.2 + 0.7, FIST);
  run(g2, 0.1, NONE);
  run(g2, 0.2 + 0.6, FIST);
  assert.equal(g2.state.charge, 0);
  run(g2, 0.5, FIST);
  assert.equal(g2.state.charge, 1);
});

test('faisca: 1 damage after the flight, and a fresh sign edge is needed to fire again', () => {
  const { game, ctx } = setup({ quiet: true });
  run(game, 0.25, POINT); // commit: fires
  assert.equal(game.state.playerAction, 'recover');
  assert.equal(game.info.projectiles.length, 1);
  assert.equal(game.state.printerHp, 12);
  run(game, 0.3, POINT);
  assert.equal(game.state.printerHp, 12, 'flight is 0.35 s');
  run(game, 0.1, POINT);
  assert.equal(game.state.printerHp, 11);
  assert.ok(texts(ctx).includes('-1'));
  // holding the sign never fires again
  run(game, 3, POINT);
  assert.equal(game.state.printerHp, 11);
  assert.equal(game.info.projectiles.length, 0);
  // drop and return: fires once more
  run(game, 0.1, NONE);
  run(game, 0.25, POINT);
  run(game, 0.5, POINT);
  assert.equal(game.state.printerHp, 10);
  run(game, 3, POINT);
  assert.equal(game.state.printerHp, 10);
});

test('faisca recovery locks the player 0.5 s, an edge during the lock is wasted', () => {
  // the sign commits again 0.3 s into the recovery: locked, nothing fires, and holding it never fires later
  const a = setup({ quiet: true }).game;
  run(a, 0.25, POINT);
  assert.equal(a.state.playerAction, 'recover');
  run(a, 0.1, NONE);
  run(a, 3, POINT);
  assert.equal(a.state.playerAction, 'free');
  assert.equal(a.state.printerHp, 11, 'only the first faisca ever hit');
  // the sign commits again after the recovery: fires
  const b = setup({ quiet: true }).game;
  run(b, 0.25, POINT);
  run(b, 0.4, NONE);
  run(b, 1.0, POINT);
  assert.equal(b.state.printerHp, 10);
});

for (const [level, dmg] of [[1, 2], [2, 4], [3, 7]]) {
  test(`feitico level ${level}: wind-up 0.6 s, then ${dmg} damage after the flight, charge resets`, () => {
    const { game, ctx } = setup({ quiet: true });
    chargeTo(game, level);
    // chargeTo may overshoot while the sign drops: only the exact level matters
    assert.equal(game.state.charge, level);
    run(game, 0.25, POINT);
    assert.equal(game.state.playerAction, 'windup');
    assert.equal(game.state.charge, level, 'charge is spent when the spell is released');
    run(game, 0.5, POINT);
    assert.equal(game.state.playerAction, 'windup');
    assert.equal(game.info.projectiles.length, 0);
    run(game, 0.15, POINT);
    assert.equal(game.state.playerAction, 'recover');
    assert.equal(game.state.charge, 0);
    assert.equal(game.info.projectiles.length, 1);
    assert.equal(game.state.printerHp, 12);
    run(game, 0.4, POINT);
    assert.equal(game.state.printerHp, 12 - dmg);
    assert.ok(texts(ctx).includes(`-${dmg}`));
    run(game, 0.7, POINT);
    assert.equal(game.state.playerAction, 'free', 'spell recovery is 0.7 s');
  });
}

test('being hit loses all charge and cancels a wind-up; hit stun is 0.3 s', () => {
  const box = { v: 0.5 }; // calm weights: 0.5 -> spark
  const { game, ctx } = setup({ rng: box, tuning: { idleGap: { calm: 0.3, angry: 0.3, furious: 0.3 }, printerFlight: 0.8 } });
  chargeTo(game, 1);
  // wait for a printer shot to be close to landing, then start a spell so the wind-up is running when it hits
  loop(game, NONE, (i) => { const p = printerShot(i); return p && p.left < 0.45; }, 20);
  const hpBefore = game.state.playerHp;
  loop(game, POINT, (i) => i.playerAction === 'windup', 2);
  assert.equal(game.state.charge, 1);
  loop(game, POINT, (i) => i.playerHp < hpBefore, 2);
  assert.equal(game.state.playerHp, hpBefore - 1);
  assert.equal(game.state.charge, 0, 'all charge lost');
  assert.equal(game.state.playerAction, 'stun');
  assert.equal(game.info.projectiles.filter((p) => p.owner === 'player').length, 0, 'the wind-up was cancelled');
  assert.ok(ctx.log.sfx.includes('hurt'));
  const stunLeft = game.info.actionTimer;
  assert.ok(Math.abs(stunLeft - TUNING.hitStun) < 0.02);
  run(game, 0.35, NONE);
  assert.notEqual(game.state.playerAction, 'stun');
  // nothing was fired by the cancelled wind-up
  assert.equal(game.state.printerHp, 12);
});

test('no ward can be raised during a wind-up', () => {
  const { game } = setup({ quiet: true });
  chargeTo(game, 1);
  run(game, 0.25, POINT);
  assert.equal(game.state.playerAction, 'windup');
  run(game, 0.4, PALM);
  assert.equal(game.state.wardUp, false);
  assert.equal(game.state.sign, 'ward');
});

// ---------------------------------------------------------------- the ward

test('ward: drains 1/s while up, regenerates 0.5/s while down', () => {
  const { game } = setup({ quiet: true });
  run(game, 0.2 + 0.7, PALM);
  assert.equal(game.state.wardUp, true);
  assert.ok(Math.abs(game.state.wardStamina - (1.5 - 0.7)) < 0.05, `stamina ${game.state.wardStamina}`);
  run(game, 0.5, NONE);
  assert.equal(game.state.wardUp, false);
  assert.ok(Math.abs(game.state.wardStamina - (0.8 + 0.25)) < 0.05, `stamina ${game.state.wardStamina}`);
  run(game, 5, NONE);
  assert.equal(game.state.wardStamina, 1.5, 'never above the maximum');
});

test('ward: breaks at 0 stamina, is unusable for 2 s, then comes back with full stamina', () => {
  const { game } = setup({ quiet: true });
  run(game, 0.2 + 1.45, PALM);
  assert.equal(game.state.wardUp, true);
  assert.equal(game.state.wardBroken, false);
  run(game, 0.1, PALM);
  assert.equal(game.state.wardBroken, true);
  assert.equal(game.state.wardUp, false);
  assert.equal(game.state.wardStamina, 0);
  run(game, 1.8, PALM);
  assert.equal(game.state.wardBroken, true, 'still on cooldown');
  assert.equal(game.state.wardUp, false);
  assert.equal(game.state.wardStamina, 0, 'no regeneration while broken');
  run(game, 0.3, PALM);
  assert.equal(game.state.wardBroken, false);
  assert.equal(game.state.wardUp, true, 'still holding the sign: the ward is up again');
  assert.ok(game.state.wardStamina > 1.3);
});

test('ward blocks a printer spark and a level 1 blast', () => {
  const { game } = setup({ rng: [0.5], tuning: { idleGap: { calm: 0.5, angry: 0.5, furious: 0.5 } } });
  // palm from the start of the fight: it is up long before the first spark lands
  loop(game, PALM, (i) => i.projectiles.length > 0, 5);
  loop(game, PALM, (i) => i.projectiles.length === 0, 5);
  assert.equal(game.state.playerHp, 5);
  assert.equal(game.state.printerHp, 12, 'a normal block does not reflect');
  assert.equal(game.state.charge, 0);
  assert.equal(game.state.wardBroken, false);
});

test('perfect ward: blocked, reflects 1 damage, gives +1 charge', () => {
  const { game, ctx } = setup({ rng: [0.5], tuning: { idleGap: { calm: 0.4, angry: 0.4, furious: 0.4 } } });
  loop(game, NONE, (i) => { const p = printerShot(i); return p && p.left < 0.42; }, 10);
  loop(game, PALM, (i) => i.projectiles.length === 0, 2);
  assert.equal(game.state.playerHp, 5);
  assert.equal(game.state.printerHp, 11);
  assert.equal(game.state.charge, 1);
  assert.ok(texts(ctx).includes('Escudo perfeito!'));
  assert.ok(ctx.log.sfx.includes('combo'));
});

test('perfect window is exactly perfectWindow: raising the ward early is a normal block', () => {
  // flight 0.45: the ward commits 0.2 s after the pose starts. Pose started 0.9 s before landing -> up for ~0.7 s.
  const { game } = setup({ rng: [0.5], tuning: { idleGap: { calm: 0.4, angry: 0.4, furious: 0.4 } } });
  loop(game, NONE, (i) => i.printerState === 'spark', 10);
  loop(game, PALM, (i) => i.projectiles.length > 0, 2);
  loop(game, PALM, (i) => i.projectiles.length === 0, 2);
  assert.equal(game.state.printerHp, 12);
  assert.equal(game.state.charge, 0);
});

// Steers the printer: gather until it holds `level` charge, then release. After the blast is launched it idles.
function steerBlast(box, level) {
  return (i) => {
    if (i.printerState === 'idle' && i.printerCharge === 0) box.v = 0.1;            // gather
    if (i.printerState === 'gather') box.v = i.printerCharge + 1 >= level ? 0.0 : 0.9; // keep / release
    if (i.printerState === 'blast') TUNING.idleGap = { calm: 1e6, angry: 1e6, furious: 1e6 };
  };
}

for (const [level, dmg] of [[2, 1], [3, 2]]) {
  test(`a level ${level} blast breaks a normal ward and deals damage - 1 (= ${dmg})`, () => {
    const box = { v: 0.1 };
    const { game } = setup({ rng: box, tuning: { idleRead: 1e9, idleGap: { calm: 0.3, angry: 0.3, furious: 0.3 } } });
    const steer = steerBlast(box, level);
    // ward up for the whole blast windup (0.9 s) + flight, but not so long that stamina runs out: raise it late
    const hand = (i) => {
      steer(i);
      return i.printerState === 'blast' || printerShot(i) ? PALM : NONE;
    };
    loop(game, hand, (i) => printerShot(i) && printerShot(i).level === level, 30);
    loop(game, hand, (i) => i.projectiles.length === 0, 3);
    assert.equal(game.state.playerHp, 5 - dmg);
    assert.equal(game.state.wardBroken, true);
    assert.equal(game.state.wardUp, false);
    assert.equal(game.state.printerHp, 12, 'no reflect');
  });
}

test('a level 2 blast does not break a perfect ward (blocked, reflected)', () => {
  const box = { v: 0.1 };
  const { game } = setup({ rng: box, tuning: { idleRead: 1e9, idleGap: { calm: 0.3, angry: 0.3, furious: 0.3 } } });
  const steer = steerBlast(box, 2);
  const hand = (i) => {
    steer(i);
    const p = printerShot(i);
    return p && p.left < 0.42 ? PALM : NONE;
  };
  loop(game, hand, (i) => printerShot(i) && printerShot(i).level === 2, 30);
  loop(game, hand, (i) => i.projectiles.length === 0, 3);
  assert.equal(game.state.playerHp, 5);
  assert.equal(game.state.wardBroken, false);
  assert.equal(game.state.printerHp, 11);
  assert.equal(game.state.charge, 1);
});

// ---------------------------------------------------------------- coffee

test('coffee: +1 HP after 1.5 s, 2 coffees at most, cancelled by releasing the sign', () => {
  const { game, ctx } = setup({ rng: [0.5], tuning: { idleGap: { calm: 0.5, angry: 0.5, furious: 0.5 } } });
  // get hit a couple of times, then freeze the printer (it idles forever after its current action)
  loop(game, NONE, (i) => i.playerHp <= 3, 30);
  TUNING.idleGap = { calm: 1e6, angry: 1e6, furious: 1e6 };
  loop(game, NONE, (i) => i.printerState === 'idle' && i.printerTimer > 1e5 && i.projectiles.length === 0 && i.playerAction === 'free', 8);
  const hp0 = game.state.playerHp;
  assert.ok(hp0 >= 2 && hp0 <= 3, `hp ${hp0}`);
  // not long enough
  run(game, 0.2 + 1.3, THUMB);
  assert.equal(game.state.playerHp, hp0);
  run(game, 0.1, NONE);
  run(game, 0.2 + 1.3, THUMB);
  assert.equal(game.state.playerHp, hp0, 'releasing reset the progress');
  run(game, 0.3, THUMB);
  assert.equal(game.state.playerHp, hp0 + 1);
  assert.equal(game.state.coffees, 1);
  assert.ok(ctx.log.sfx.includes('heal'));
  run(game, 1.6, THUMB);
  assert.equal(game.state.playerHp, hp0 + 2);
  assert.equal(game.state.coffees, 0);
  run(game, 4, THUMB);
  assert.equal(game.state.playerHp, hp0 + 2, 'no coffees left');
});

test('coffee: nothing happens at full HP and no coffee is used', () => {
  const { game } = setup({ quiet: true });
  run(game, 4, THUMB);
  assert.equal(game.state.playerHp, 5);
  assert.equal(game.state.coffees, 2);
});

test('coffee progress is reset by a hit', () => {
  const box = { v: 0.5 };
  const { game } = setup({ rng: box, tuning: { mendTime: 3.0, idleGap: { calm: 1.5, angry: 1.5, furious: 1.5 } } });
  // first hit, then mend; the second hit lands before the 3 s are up
  loop(game, NONE, (i) => i.playerHp === 4, 20);
  loop(game, THUMB, (i) => i.mendProgress > 0.3, 5);
  loop(game, THUMB, (i) => i.playerHp === 3, 5);
  assert.equal(game.info.mendProgress, 0);
  assert.equal(game.state.coffees, 2);
  assert.equal(game.state.playerHp, 3);
});

// ---------------------------------------------------------------- the printer

test('mood thresholds and idle gaps', () => {
  assert.equal(moodFor(12), 'calm');
  assert.equal(moodFor(9), 'calm');
  assert.equal(moodFor(8), 'angry');
  assert.equal(moodFor(5), 'angry');
  assert.equal(moodFor(4), 'furious');
  assert.equal(moodFor(1), 'furious');
  assert.equal(idleGapFor(9), 1.0);
  assert.equal(idleGapFor(8), 0.7);
  assert.equal(idleGapFor(5), 0.7);
  assert.equal(idleGapFor(4), 0.45);
  const { game } = setup({ quiet: true });
  assert.equal(game.state.mood, 'calm');
});

test('the first printer action comes after the calm idle gap (1.0 s)', () => {
  const { game } = setup({ rng: [0.5] });
  run(game, 0.9, NONE);
  assert.equal(game.state.printerState, 'idle');
  run(game, 0.2, NONE);
  assert.equal(game.state.printerState, 'spark');
});

test('AI weights: base weights by mood, blast thresholds, ward cooldown, gather cap', () => {
  assert.deepEqual(aiWeights('calm', 0, false), { gather: 40, spark: 35, ward: 25, blast: 0 });
  assert.deepEqual(aiWeights('calm', 1, false), { gather: 40, spark: 35, ward: 25, blast: 0 });
  assert.deepEqual(aiWeights('calm', 2, false), { gather: 40, spark: 35, ward: 25, blast: 50 });
  assert.deepEqual(aiWeights('angry', 0, false), { gather: 35, spark: 45, ward: 20, blast: 0 });
  assert.deepEqual(aiWeights('angry', 1, false), { gather: 35, spark: 45, ward: 20, blast: 60 });
  assert.deepEqual(aiWeights('furious', 0, false), { gather: 25, spark: 55, ward: 20, blast: 0 });
  assert.deepEqual(aiWeights('furious', 1, false), { gather: 25, spark: 55, ward: 20, blast: 80 });
  assert.equal(aiWeights('calm', 0, true).ward, 0, 'ward weight is 0 during its cooldown');
  assert.equal(aiWeights('furious', 2, true).ward, 0);
  assert.equal(aiWeights('calm', 3, false).gather, 0, 'nothing left to gather at full charge');
});

test('pickWeighted follows the weights with one random number', () => {
  const w = aiWeights('calm', 0, false); // 40 / 35 / 25
  assert.equal(pickWeighted(w, 0.0), 'gather');
  assert.equal(pickWeighted(w, 0.39), 'gather');
  assert.equal(pickWeighted(w, 0.41), 'spark');
  assert.equal(pickWeighted(w, 0.74), 'spark');
  assert.equal(pickWeighted(w, 0.76), 'ward');
  assert.equal(pickWeighted(w, 0.999), 'ward');
  const cd = aiWeights('calm', 0, true); // 40 / 35
  assert.equal(pickWeighted(cd, 0.99), 'spark', 'ward never picked on cooldown');
  const c2 = aiWeights('calm', 2, false); // 40 / 35 / 25 / 50
  assert.equal(pickWeighted(c2, 0.99), 'blast');
  // statistical sanity with a seeded rng
  const rng = seededRng(7);
  const counts = { gather: 0, spark: 0, ward: 0, blast: 0 };
  for (let i = 0; i < 4000; i++) counts[pickWeighted(aiWeights('angry', 1, false), rng())] += 1;
  assert.ok(counts.blast > counts.spark && counts.spark > counts.gather && counts.gather > counts.ward);
});

test('AI in the game: a fixed rng picks gather / spark / ward / blast as weighted', () => {
  for (const [r, st] of [[0.1, 'gather'], [0.5, 'spark'], [0.9, 'ward']]) {
    const { game } = setup({ rng: [r], tuning: { idleRead: 1e9 } });
    run(game, TUNING.idleGap.calm + 0.1, NONE);
    assert.equal(game.state.printerState, st, `rng ${r}`);
  }
});

test('AI reading: a concentrating player is answered with a spark (when the read roll passes)', () => {
  // rng 0.1: the read roll (0.5 calm) passes; the plain weighted pick would be gather
  const a = setup({ rng: [0.1] });
  run(a.game, 1.05, FIST); // committed at 0.2, held 0.85 s >= aiReaction at decision time
  assert.equal(a.game.state.printerState, 'spark');
  // the same rng with an idle player: plain pick -> gather
  const b = setup({ rng: [0.1] });
  run(b.game, 1.05, NONE);
  assert.equal(b.game.state.printerState, 'gather');
  // a change younger than aiReaction is not read: fist started 0.3 s before the decision
  const c = setup({ rng: [0.1] });
  run(c.game, 0.75, NONE);
  run(c.game, 0.3, FIST);
  assert.equal(c.game.state.printerState, 'gather');
  // the roll can fail: rng 0.6 -> no read, weighted pick -> spark anyway (0.6 is in the spark band) ... use 0.9 -> ward
  const d = setup({ rng: [0.9] });
  run(d.game, 1.05, FIST);
  assert.equal(d.game.state.printerState, 'ward');
});

test('AI reading: an idle player (2 s) is answered with a spark', () => {
  const a = setup({ rng: [0.1], tuning: { idleGap: { calm: 2.5, angry: 2.5, furious: 2.5 } } });
  run(a.game, 2.6, NONE);
  assert.equal(a.game.state.printerState, 'spark');
  const b = setup({ rng: [0.1], tuning: { idleRead: 1e9, idleGap: { calm: 2.5, angry: 2.5, furious: 2.5 } } });
  run(b.game, 2.6, NONE);
  assert.equal(b.game.state.printerState, 'gather');
});

test('AI reading: a player who held the ward for 1 s is answered with gather', () => {
  // rng 0.45: read roll passes (0.5); the plain pick would be spark
  const a = setup({ rng: [0.45], tuning: { idleGap: { calm: 1.4, angry: 1.4, furious: 1.4 } } });
  run(a.game, 1.45, PALM); // ward up since 0.2 -> held 1.2 s >= 1 s
  assert.equal(a.game.state.printerState, 'gather');
  const b = setup({ rng: [0.45], tuning: { idleGap: { calm: 1.4, angry: 1.4, furious: 1.4 } } });
  run(b.game, 1.45, NONE);
  assert.equal(b.game.state.printerState, 'spark');
});

test('printer gather: +1 charge per 1.1 s, releases a blast with the release chance, always at charge 3', () => {
  const box = { v: 0.1 };
  const { game } = setup({ rng: box, tuning: { idleRead: 1e9 } });
  loop(game, () => { if (game.state.printerState === 'gather') box.v = 0.99; return NONE; }, (i) => i.printerState === 'gather', 5);
  box.v = 0.99; // never release by chance
  run(game, 1.1, NONE);
  assert.equal(game.state.printerCharge, 1);
  assert.equal(game.state.printerState, 'gather');
  run(game, 1.1, NONE);
  assert.equal(game.state.printerCharge, 2);
  assert.equal(game.state.printerState, 'gather');
  run(game, 1.15, NONE);
  assert.equal(game.state.printerState, 'blast', 'always releases at charge 3');
  assert.equal(game.state.printerCharge, 3);
  run(game, 0.9, NONE);
  const shot = printerShot(game.info);
  assert.ok(shot && shot.kind === 'blast' && shot.level === 3 && shot.damage === 3);
  assert.equal(game.state.printerCharge, 0);
  // the release chance: rng 0.0 releases at the first completed charge
  const box2 = { v: 0.1 };
  const g2 = setup({ rng: box2, tuning: { idleRead: 1e9 } }).game;
  loop(g2, () => { if (g2.state.printerState === 'gather') box2.v = 0.0; return NONE; }, (i) => i.printerState === 'blast', 10);
  assert.equal(g2.state.printerCharge, 1);
});

test('printer spark: 0.5 s wind-up, 0.45 s flight, 1 damage', () => {
  const { game } = setup({ rng: [0.5] });
  loop(game, NONE, (i) => i.printerState === 'spark', 3);
  run(game, 0.45, NONE);
  assert.equal(game.info.projectiles.length, 0);
  run(game, 0.1, NONE);
  assert.equal(game.info.projectiles.length, 1);
  const p = printerShot(game.info);
  assert.equal(p.kind, 'spark');
  assert.equal(p.damage, 1);
  assert.ok(Math.abs(p.total - 0.45) < 1e-9);
  const hp = game.state.playerHp;
  run(game, 0.5, NONE);
  assert.equal(game.state.playerHp, hp - 1);
});

test('printer ward: blocks a faisca and a level 1 feitico, a level >= 2 feitico breaks it and deals full damage', () => {
  const box = { v: 0.9 }; // ward
  const { game, ctx } = setup({ rng: box, quiet: false, tuning: { idleRead: 1e9, printerWardTime: 60, idleGap: { calm: 0.3, angry: 0.3, furious: 0.3 } } });
  loop(game, NONE, (i) => i.printerState === 'ward', 5);
  // a faisca is blocked
  loop(game, POINT, (i) => i.projectiles.some((p) => p.owner === 'player'), 2);
  loop(game, POINT, (i) => i.projectiles.length === 0, 2);
  assert.equal(game.state.printerHp, 12);
  assert.equal(game.state.printerState, 'ward');
  assert.ok(ctx.log.sfx.includes('block'));
  // a level 1 feitico is blocked too
  loop(game, FIST, (i) => i.charge >= 1 && i.playerAction === 'free', 6);
  loop(game, NONE, (i) => i.sign === 'none', 1);
  loop(game, POINT, (i) => i.projectiles.some((p) => p.owner === 'player' && p.kind === 'spell'), 3);
  loop(game, POINT, (i) => i.projectiles.length === 0, 2);
  assert.equal(game.state.printerHp, 12);
  assert.equal(game.state.printerState, 'ward');
  // a level 2 feitico breaks it and deals 4
  loop(game, NONE, (i) => i.playerAction === 'free' && i.sign === 'none', 3);
  loop(game, FIST, (i) => i.charge >= 2, 6);
  loop(game, NONE, (i) => i.sign === 'none', 1);
  loop(game, POINT, (i) => i.projectiles.some((p) => p.owner === 'player' && p.kind === 'spell'), 3);
  loop(game, POINT, (i) => i.projectiles.length === 0, 2);
  assert.equal(game.state.printerHp, 8);
  assert.notEqual(game.state.printerState, 'ward');
  assert.ok(game.info.printerWardCooldown > 2, 'the broken ward starts its cooldown');
  assert.ok(texts(ctx).includes('Escudo quebrado!'));
});

test('interrupting the printer gathering removes its charge and stuns it', () => {
  const box = { v: 0.1 };
  const { game, ctx } = setup({ rng: box, tuning: { idleRead: 1e9 } });
  loop(game, () => { if (game.state.printerState === 'gather') box.v = 0.99; return NONE; }, (i) => i.printerCharge >= 1, 10);
  box.v = 0.99;
  loop(game, POINT, (i) => i.projectiles.length > 0, 2);
  loop(game, POINT, (i) => i.projectiles.length === 0, 2);
  assert.equal(game.state.printerCharge, 0);
  assert.equal(game.state.printerState, 'stun');
  assert.equal(game.state.printerHp, 11);
  assert.ok(texts(ctx).includes('Interrompido!'));
  run(game, 0.45, NONE);
  assert.equal(game.state.printerState, 'idle');
});

test('interrupting the printer during a blast wind-up cancels the blast', () => {
  const box = { v: 0.1 };
  const { game } = setup({ rng: box, tuning: { idleRead: 1e9 } });
  loop(game, () => { if (game.state.printerState === 'gather') box.v = 0.0; return NONE; }, (i) => i.printerState === 'blast', 10);
  assert.equal(game.state.printerCharge, 1);
  box.v = 0.99;
  loop(game, POINT, (i) => i.projectiles.length > 0, 2);
  loop(game, POINT, (i) => i.projectiles.length === 0, 2);
  assert.equal(game.state.printerCharge, 0);
  assert.equal(game.state.printerState, 'stun');
  run(game, 1.2, NONE);
  assert.equal(game.info.projectiles.filter((p) => p.owner === 'printer' && p.kind === 'blast').length, 0, 'no blast was ever launched');
});

test('a hit during a spark wind-up does not interrupt it', () => {
  const { game } = setup({ rng: [0.5], tuning: { printerSparkWindup: 1.2 } });
  loop(game, POINT, (i) => i.printerState === 'spark', 3);
  loop(game, POINT, (i) => i.printerHp < 12, 2);
  assert.equal(game.state.printerState, 'spark');
  run(game, 1.3, NONE);
  assert.ok(game.info.projectiles.some((p) => p.owner === 'printer') || game.state.playerHp < 5);
});

// ---------------------------------------------------------------- phases: tutorial, help

test('tutorial: four signs in order, each held tutorialHold (0.6 s), then the intro', () => {
  const ctx = fakeCtx();
  const game = spell.createGame(ctx);
  game.start();
  assert.equal(game.state.phase, 'tutorial');
  assert.equal(game.info.tutorialStep, 0);
  run(game, 1, PALM); // a wrong sign does nothing
  assert.equal(game.info.tutorialStep, 0);
  run(game, 0.5, FIST);
  assert.equal(game.info.tutorialStep, 0);
  assert.ok(game.info.tutorialProgress > 0.5);
  run(game, 0.2, FIST);
  assert.equal(game.info.tutorialStep, 1);
  run(game, 0.65, POINT);
  assert.equal(game.info.tutorialStep, 2);
  run(game, 0.65, PALM);
  assert.equal(game.info.tutorialStep, 3);
  assert.equal(game.state.phase, 'tutorial');
  run(game, 0.65, THUMB);
  assert.equal(game.state.phase, 'intro');
  run(game, 1.4, NONE);
  assert.equal(game.state.phase, 'intro');
  run(game, 0.2, NONE);
  assert.equal(game.state.phase, 'fight');
  assert.deepEqual(SIGN_ORDER, ['gather', 'cast', 'ward', 'mend']);
});

test('tutorial: the cast step reads the fingertip blade when the hand has landmarks', () => {
  const ctx = fakeCtx();
  const game = spell.createGame(ctx);
  game.start();
  run(game, 0.7, FIST);
  const lm = Array.from({ length: 21 }, (_, i) => ({ x: 0.3 + i * 0.01, y: 0.4 }));
  const blade = mk('none', { landmarks: lm, point: { active: true, x: 0.5, y: 0.5, vx: 0, vy: 0, speed: 0 } });
  run(game, 0.7, blade);
  assert.equal(game.info.tutorialStep, 2);
});

test('tutorial: "Pular" (pinch) skips it; a restart and "Jogar de novo" do not show it again', () => {
  const game = spell.createGame(fakeCtx());
  game.start();
  game.update(DT, makeHand({ present: true, x: 0.1, y: 0.1, pinch: true, pinchStart: true }));
  assert.equal(game.state.phase, 'tutorial', 'a pinch elsewhere does nothing');
  game.update(DT, pinchAt(SKIP_BTN));
  assert.equal(game.state.phase, 'intro');
  game.start();
  assert.equal(game.state.phase, 'intro');
  // a new game instance shows it again
  const g2 = spell.createGame(fakeCtx());
  g2.start();
  assert.equal(g2.state.phase, 'tutorial');
  // finishing it counts as seen
  run(g2, 0.7, FIST); run(g2, 0.7, POINT); run(g2, 0.7, PALM); run(g2, 0.7, THUMB);
  assert.equal(g2.state.phase, 'intro');
  g2.start();
  assert.equal(g2.state.phase, 'intro');
});

test('help: pinch on "?" freezes the fight, any pinch resumes', () => {
  const { game } = setup({ rng: [0.5] });
  run(game, 0.5, FIST);
  const frozen = () => JSON.stringify([game.state, game.info]);
  game.update(DT, pinchAt(HELP_BTN));
  assert.equal(game.state.phase, 'help');
  const snap = frozen();
  run(game, 3, FIST);
  run(game, 1, PALM);
  run(game, 1, POINT);
  assert.equal(frozen(), snap, 'nothing moves while the help is open');
  game.update(DT, makeHand({ present: true, x: 0.5, y: 0.5, pinch: true, pinchStart: true }));
  assert.equal(game.state.phase, 'fight');
  run(game, 0.5, NONE);
  assert.notEqual(frozen(), snap);
  // a pinch elsewhere during the fight does not open the help
  game.update(DT, makeHand({ present: true, x: 0.6, y: 0.6, pinch: true, pinchStart: true }));
  assert.equal(game.state.phase, 'fight');
});

// ---------------------------------------------------------------- whole fights

const STEPS_MAX = 60 * 240;

function playFight(handFn, seed, max = STEPS_MAX) {
  shipped();
  const ctx = fakeCtx({ rng: seededRng(seed) });
  const game = spell.createGame(ctx);
  game.start();
  toFight(game);
  for (let i = 0; i < max && game.state.phase !== 'over'; i++) game.update(DT, handFn(game.info, i));
  return { game, ctx };
}

test('an idle player (no hand) loses', () => {
  for (const seed of [1, 2, 3]) {
    const { game } = playFight(() => NONE, seed);
    assert.equal(game.state.phase, 'over');
    assert.equal(game.state.winner, 'printer');
    assert.equal(game.state.playerHp, 0);
    assert.equal(game.state.printerHp, TUNING.printerHp);
  }
});

// A simple sensible player: ward timed on incoming shots, spark the printer when it gathers or winds a blast up,
// gather to 2-3 and cast when it is safe, drink coffee when low and safe.
function sensible(i) {
  const shot = printerShot(i);
  if (shot && shot.left < 0.42 && !i.wardBroken && i.playerAction === 'free') return PALM;
  if (shot && i.wardUp) return PALM;
  if (i.playerAction !== 'free') return NONE;
  const ps = i.printerState;
  if (ps === 'gather' || ps === 'blast') return POINT;
  if (i.playerHp <= 2 && i.coffees > 0 && !shot && ps === 'idle') return THUMB;
  if (ps === 'ward') return i.charge >= 2 ? POINT : FIST;
  if (ps === 'spark' || shot) return NONE;
  return i.charge >= 2 ? POINT : FIST;
}

test('a scripted sensible player wins (several seeds)', () => {
  let wins = 0;
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const { game } = playFight(sensible, seed);
    assert.equal(game.state.phase, 'over');
    if (game.state.winner === 'player') wins += 1;
  }
  assert.ok(wins >= 5, `the sensible bot won only ${wins}/6`);
  for (const seed of [11, 12]) {
    assert.equal(playFight(sensible, seed).game.state.winner, 'player');
  }
});

test('the game is deterministic: the same seed and inputs give the same fight', () => {
  const a = playFight(sensible, 5);
  const b = playFight(sensible, 5);
  assert.equal(JSON.stringify(a.game.state), JSON.stringify(b.game.state));
  assert.deepEqual(a.ctx.log.sfx, b.ctx.log.sfx);
});

test('drawing never consumes ctx.rng (cosmetic randomness is separate)', () => {
  let calls = 0;
  const countRng = () => { calls += 1; return 0.5; };
  const mkRun = (withDraw) => {
    calls = 0;
    const ctx = fakeCtx({ rng: countRng });
    const game = spell.createGame(ctx);
    game.start();
    toFight(game);
    const g = fakeG();
    for (let i = 0; i < 600; i++) {
      game.update(DT, i % 120 < 60 ? PALM : NONE);
      if (withDraw) game.draw(g);
    }
    return calls;
  };
  assert.equal(mkRun(true), mkRun(false));
});

// ---------------------------------------------------------------- update(0), bad dt

test('update(0) (hit-stop) changes nothing; bad dt counts as 0', () => {
  const { game } = setup({ rng: [0.5] });
  run(game, 1.3, FIST);
  const snap = () => JSON.stringify([game.state, game.info]);
  const before = snap();
  const busy = makeHand({ present: true, x: 0.5, y: 0.5, pose: 'palm', pinch: true, pinchStart: true });
  game.update(0, busy);
  game.update(0, PALM);
  game.update(-1, FIST);
  game.update(NaN, FIST);
  game.update(Infinity * 0, POINT);
  game.update(undefined, POINT);
  assert.equal(snap(), before);
  game.update(DT, FIST);
  assert.notEqual(snap(), before);
});

test('update with a missing hand does not throw', () => {
  const { game } = setup({ quiet: true });
  game.update(DT, undefined);
  game.update(DT, null);
  assert.equal(game.state.sign, 'none');
});

// ---------------------------------------------------------------- end screen

test('end screen: "Jogar de novo" restarts (no tutorial), "Sair" exits, the guard ignores early pinches', () => {
  shipped();
  TUNING.endGuard = 0.5;
  const ctx = fakeCtx({ kit, rng: seededRng(1) });
  const game = spell.createGame(ctx);
  game.start();
  toFight(game);
  for (let i = 0; i < STEPS_MAX && game.state.phase !== 'over'; i++) game.update(DT, NONE);
  assert.equal(game.state.phase, 'over');
  const again = pinchAt(kit.END_BUTTONS.again);
  const exit = pinchAt(kit.END_BUTTONS.exit);
  game.update(DT, exit);
  assert.equal(ctx.log.exits, 0, 'too early');
  run(game, 0.6, NONE);
  game.update(DT, exit);
  assert.equal(ctx.log.exits, 1);
  game.update(DT, again);
  assert.equal(game.state.phase, 'intro');
  assert.equal(game.state.playerHp, 5);
  assert.equal(game.state.printerHp, TUNING.printerHp);
  assert.equal(game.state.winner, null);
  assert.equal(game.state.charge, 0);
  assert.equal(game.state.coffees, 2);
  run(game, 1.6, NONE);
  assert.equal(game.state.phase, 'fight');
});

test('a won fight shows the win end screen text', () => {
  shipped();
  const calls = [];
  const ctx = fakeCtx({ rng: seededRng(5) });
  ctx.kit = { ...ctx.kit, endScreen(g, c, hand, o) { calls.push(o.title); } };
  const game = spell.createGame(ctx);
  game.start();
  toFight(game);
  for (let i = 0; i < STEPS_MAX && game.state.phase !== 'over'; i++) game.update(DT, sensible(game.info));
  game.draw(fakeG());
  assert.equal(game.state.winner, 'player');
  assert.deepEqual(calls, [spell.TEXT.win.title]);
});

// ---------------------------------------------------------------- drawing

function landmarkHand(pose, extra = {}) {
  const unit = poseHand(pose, 0);
  const lm = unit.map((p) => ({ x: 0.35 + p.x * 0.3, y: 0.3 + p.y * 0.4 }));
  return mk(pose, { landmarks: lm, point: { active: pose === 'point', x: 0.5, y: 0.4, vx: 0, vy: 0, speed: 0 }, ...extra });
}

function realGhostCtx(opts = {}) {
  const ctx = fakeCtx(opts);
  ctx.ghost = { draw: drawHandGhost, poseHand, placeHand, layer: null };
  return ctx;
}

test('draw never throws, in any phase, with fakeG (fake ghost, real ghost, real kit)', () => {
  shipped();
  for (const mode of ['fake', 'real']) {
    const ctx = mode === 'fake' ? fakeCtx({ rng: seededRng(2) }) : realGhostCtx({ kit, rng: seededRng(2) });
    const game = spell.createGame(ctx);
    const g = fakeG();
    const hands = [NONE, FIST, PALM, POINT, THUMB, landmarkHand('point'), landmarkHand('fist'), landmarkHand('palm')];
    game.start();
    // tutorial
    for (let i = 0; i < 30; i++) { game.update(DT, hands[i % hands.length]); game.draw(g); }
    run(game, 0.7, FIST); run(game, 0.7, POINT); run(game, 0.7, PALM);
    game.draw(g);
    run(game, 0.7, THUMB);
    // intro
    for (let i = 0; i < 100; i++) { game.update(DT, hands[i % hands.length]); game.draw(g); }
    // fight: wander through every state with a rotating hand
    const seen = new Set();
    for (let i = 0; i < 60 * 70 && game.state.phase === 'fight'; i++) {
      const info = game.info;
      seen.add(info.playerAction); seen.add(`p:${info.printerState}`);
      if (info.wardBroken) seen.add('broken');
      if (info.wardUp) seen.add('wardUp');
      if (info.charge === 3) seen.add('c3');
      const hand = i % 400 < 130 ? FIST : i % 400 < 200 ? landmarkHand('point') : i % 400 < 300 ? PALM : hands[(i >> 3) % hands.length];
      game.update(DT, hand);
      game.draw(g);
    }
    game.update(DT, pinchAt(HELP_BTN));
    if (game.state.phase === 'fight') game.update(DT, pinchAt(HELP_BTN));
    game.draw(g);
    game.update(DT, makeHand({ present: true, pinchStart: true, pinch: true }));
    for (let i = 0; i < 60 * 120 && game.state.phase !== 'over'; i++) { game.update(DT, NONE); game.draw(g); }
    assert.equal(game.state.phase, 'over');
    for (let i = 0; i < 30; i++) { game.update(DT, NONE); game.draw(g); }
    // a won game
    const win = spell.createGame(mode === 'fake' ? fakeCtx({ rng: seededRng(5) }) : realGhostCtx({ kit, rng: seededRng(5) }));
    win.start();
    toFight(win);
    for (let i = 0; i < STEPS_MAX && win.state.phase !== 'over'; i++) { win.update(DT, sensible(win.info)); if (i % 3 === 0) win.draw(g); }
    for (let i = 0; i < 30; i++) { win.update(DT, NONE); win.draw(g); }
    assert.ok(seen.has('windup') || seen.has('recover') || seen.has('stun'));
    game.stop();
    game.stop();
  }
});

test('draw works with no ghost at all and with malformed landmarks', () => {
  const ctx = fakeCtx({ rng: seededRng(1) });
  ctx.ghost = null;
  ctx.fx = null;
  const game = spell.createGame(ctx);
  game.start();
  const g = fakeG();
  const bad = mk('fist', { landmarks: [{ x: NaN, y: 0 }, null, ...Array(19).fill({ x: 0.5, y: 0.5 })] });
  for (let i = 0; i < 20; i++) { game.update(DT, bad); game.draw(g); }
  const short = mk('palm', { landmarks: [{ x: 0.5, y: 0.5 }] });
  for (let i = 0; i < 20; i++) { game.update(DT, short); game.draw(g); }
});

// Records every string drawn with fillText / strokeText. Returns { g, strings }.
function textRecorder() {
  const strings = [];
  const base = fakeG();
  const g = new Proxy(base, {
    get(target, prop) {
      if (prop === 'fillText' || prop === 'strokeText') return (s) => { strings.push(String(s)); };
      return target[prop];
    },
    set(target, prop, value) { target[prop] = value; return true; },
  });
  return { g, strings };
}

test('the fight screen never tells the player which sign to use; only tutorial and help do', () => {
  const taught = [];
  for (const s of Object.values(SIGNS)) taught.push(s.hand, ...s.lines);
  taught.push(spell.TEXT.tutorialHint, spell.TEXT.helpResume);
  const ctx = realGhostCtx({ kit, rng: seededRng(4) });
  const game = spell.createGame(ctx);
  game.start();
  toFight(game);
  const rec = textRecorder();
  // a hand that makes no sign: the sign names must not appear either (nothing is being read)
  let sawWindup = false;
  for (let i = 0; i < 60 * 40 && game.state.phase === 'fight'; i++) {
    game.update(DT, i % 50 < 25 ? NONE : mk('none'));
    game.draw(rec.g);
    if (game.info.printerState === 'spark' || game.info.printerState === 'blast') sawWindup = true;
  }
  assert.ok(sawWindup, 'the printer did act during the check');
  const drawn = rec.strings.join('\n');
  for (const t of taught) assert.ok(!drawn.includes(t), `fight screen contains "${t}"`);
  for (const k of ['gather', 'cast', 'ward', 'mend']) {
    assert.ok(!drawn.includes(SIGNS[k].name), `fight screen names the sign "${SIGNS[k].name}" while none is read`);
  }
  // the tutorial and the help DO teach them
  const tut = spell.createGame(realGhostCtx({ kit }));
  tut.start();
  const r2 = textRecorder();
  tut.update(DT, NONE);
  tut.draw(r2.g);
  assert.ok(r2.strings.includes(SIGNS.gather.name));
  assert.ok(r2.strings.includes(SIGNS.gather.hand));
  const help = spell.createGame(realGhostCtx({ kit, rng: [0.5] }));
  help.start();
  toFight(help);
  help.update(DT, pinchAt(HELP_BTN));
  const r3 = textRecorder();
  help.draw(r3.g);
  for (const s of Object.values(SIGNS)) {
    assert.ok(r3.strings.includes(s.name), `help shows ${s.name}`);
    assert.ok(r3.strings.includes(s.hand));
    assert.ok(r3.strings.includes(s.lines[0]));
  }
});

test('help and tutorial draw each sign as a hand outline (ghost.poseHand)', () => {
  const asked = [];
  const ctx = fakeCtx({ kit });
  ctx.ghost = { draw() {}, poseHand(pose) { asked.push(pose); return poseHand(pose, 0); }, placeHand, layer: null };
  const game = spell.createGame(ctx);
  game.start();
  game.draw(fakeG());
  toFight(game);
  game.update(DT, pinchAt(HELP_BTN));
  game.draw(fakeG());
  for (const pose of ['fist', 'point', 'palm', 'thumb_up']) assert.ok(asked.includes(pose), `no outline for ${pose}`);
});

// ---------------------------------------------------------------- view: feedback and the shell's outline layer

test('the outline layer is turned off while playing and restored to auto on stop (layer may be null)', () => {
  const modes = [];
  const ctx = fakeCtx();
  ctx.ghost = { draw() {}, poseHand() { return []; }, placeHand() { return []; }, layer: { setMode(m) { modes.push(m); } } };
  const game = spell.createGame(ctx);
  game.start();
  assert.equal(modes.at(-1), 'off');
  game.stop();
  assert.equal(modes.at(-1), 'auto');
  game.stop();
  assert.equal(modes.at(-1), 'auto');
  // null layer
  const g2 = spell.createGame(fakeCtx());
  g2.start();
  g2.stop();
});

test('outcome texts and effects go through ctx.fx', () => {
  const { game, ctx } = setup({ rng: [0.5], tuning: { idleGap: { calm: 0.4, angry: 0.4, furious: 0.4 } } });
  loop(game, NONE, (i) => i.playerHp < 5, 10);
  const names = ctx.fx.log.map((e) => e[0]);
  for (const n of ['burst', 'ring', 'shake', 'hitStop', 'floatText', 'flash']) assert.ok(names.includes(n), `no fx.${n}`);
  // a block
  const b = setup({ rng: [0.5], tuning: { idleGap: { calm: 0.4, angry: 0.4, furious: 0.4 } } });
  loop(b.game, PALM, (i) => i.projectiles.length > 0, 5);
  loop(b.game, PALM, (i) => i.projectiles.length === 0, 5);
  assert.ok(texts(b.ctx).includes('Bloqueado!'));
  // a broken ward by a blast
  const box = { v: 0.1 };
  const c = setup({ rng: box, tuning: { idleRead: 1e9, idleGap: { calm: 0.3, angry: 0.3, furious: 0.3 } } });
  const steer = steerBlast(box, 2);
  const hand = (i) => { steer(i); return i.printerState === 'blast' || printerShot(i) ? PALM : NONE; };
  loop(c.game, hand, (i) => printerShot(i) && printerShot(i).level === 2, 30);
  loop(c.game, hand, (i) => i.projectiles.length === 0, 3);
  assert.ok(texts(c.ctx).includes('Escudo quebrado!'));
});

test('while locked the view knows why (lock chip drawn with a label)', () => {
  const ctx = realGhostCtx({ kit, rng: seededRng(1) });
  const game = spell.createGame(ctx);
  game.start();
  toFight(game);
  const rec = textRecorder();
  run(game, 0.25, POINT);
  for (let i = 0; i < 10; i++) { game.update(DT, NONE); game.draw(rec.g); }
  assert.equal(game.state.playerAction, 'recover');
  assert.ok(rec.strings.includes(spell.TEXT.lock.recover));
});

// ---------------------------------------------------------------- sources

test('source never reads the clock or Math.random', () => {
  const files = ['../src/games/spell.js'];
  for (const f of readdirSync(new URL('../src/games/spell/', import.meta.url))) files.push(`../src/games/spell/${f}`);
  for (const f of files) {
    const src = readFileSync(new URL(f, import.meta.url), 'utf8');
    assert.ok(!/Math\.random|Date\.now|performance\.now|new Date/.test(src), `${f} reads the clock or Math.random`);
  }
});

test('the game is registered in the room', async () => {
  const games = await import('../src/games/index.js');
  assert.ok(games.findGame('spell'));
  assert.equal(games.findGame('spell').meta.title, 'Duelo de Feitiços');
});

// ---------------------------------------------------------------- the rebalance (numbers and rules added after the first prototype)

test('shipped numbers: retuned to measured human timings (SPEC section 4 numbers are only the starting point)', () => {
  shipped();
  assert.equal(TUNING.printerHp, 26);
  assert.equal(TUNING.moodAngryHp, 13);
  assert.equal(TUNING.moodFuriousHp, 6);
  assert.equal(TUNING.sparkRecover, 1.2);
  assert.equal(TUNING.gatherTime, 1.2);
  assert.deepEqual(TUNING.spellDamage, [2, 4, 9]);
  assert.equal(TUNING.printerSparkWindup, 1.0);
  assert.equal(TUNING.printerBlastWindup, 1.4);
  assert.equal(TUNING.printerFlight, 1.0);
  assert.equal(TUNING.perfectWindow, 0.9);
  assert.ok(TUNING.perfectWindow < TUNING.printerSparkWindup + TUNING.printerFlight, 'a ward held since the tell is a normal block');
  assert.equal(TUNING.printerWardCooldown, 2.0);
  assert.equal(TUNING.gatherGrace, 2.5);
  assert.equal(TUNING.mendGrace, 0.6);
  assert.equal(TUNING.signDropGrace, 0.15);
  assert.equal(TUNING.absorbCharge, 1);
  assert.equal(TUNING.sparkReadCount, 2);
  assert.ok(TUNING.aiReaction >= 1.0, 'the AI never reacts faster than a human sign switch (~1 s)');
  assert.ok(TUNING.printerSparkWindup >= 0.9 && TUNING.printerBlastWindup <= 1.5, 'tells long enough to react to');
  const d = TUNING.spellDamage;
  assert.ok(d[1] - d[0] < d[2] - d[1], 'convex damage');
});

test('perfect ward after the rebalance: raised after the shot LEFT the printer = perfect; held since the wind-up = normal', () => {
  shipped();
  const tuning = { idleGap: { calm: 0.4, angry: 0.4, furious: 0.4 }, sparkReadCount: 1e9 };
  // reactive: palm when the shot appears
  const a = setup({ rng: [0.5], tuning });
  loop(a.game, NONE, (i) => printerShot(i), 10);
  loop(a.game, PALM, (i) => i.projectiles.length === 0, 2);
  assert.equal(a.game.state.playerHp, 5);
  assert.equal(a.game.state.printerHp, TUNING.printerHp - 1, 'reflected');
  assert.equal(a.game.state.charge, 1);
  // anticipating: palm from the wind-up on
  const b = setup({ rng: [0.5], tuning });
  loop(b.game, NONE, (i) => i.printerState === 'spark', 10);
  loop(b.game, PALM, (i) => printerShot(i), 3);
  loop(b.game, PALM, (i) => i.projectiles.length === 0, 3);
  assert.equal(b.game.state.playerHp, 5);
  assert.equal(b.game.state.printerHp, TUNING.printerHp);
  assert.equal(b.game.state.charge, 0);
});

test('a faisca that hits the printer ward is absorbed (+1 printer charge, "Absorvido!"); a level 1 feitico is only blocked', () => {
  shipped();
  const box = { v: 0.9 }; // ward
  const { game, ctx } = setup({ rng: box, tuning: { idleRead: 1e9, sparkReadCount: 1e9, printerWardTime: 60, idleGap: { calm: 0.3, angry: 0.3, furious: 0.3 } } });
  loop(game, NONE, (i) => i.printerState === 'ward', 5);
  loop(game, POINT, (i) => i.projectiles.some((p) => p.owner === 'player'), 2);
  loop(game, POINT, (i) => i.projectiles.length === 0, 2);
  assert.equal(game.state.printerHp, TUNING.printerHp);
  assert.equal(game.state.printerCharge, 1);
  assert.equal(texts(ctx).filter((s) => s === 'Absorvido!').length, 1);
  // a level 1 feitico: blocked, nothing absorbed
  loop(game, NONE, (i) => i.playerAction === 'free' && i.sign === 'none', 5);
  loop(game, FIST, (i) => i.charge >= 1, 6);
  loop(game, NONE, (i) => i.sign === 'none', 1);
  loop(game, POINT, (i) => i.projectiles.some((p) => p.owner === 'player' && p.kind === 'spell'), 3);
  loop(game, POINT, (i) => i.projectiles.length === 0, 2);
  assert.equal(game.state.printerHp, TUNING.printerHp);
  assert.equal(game.state.printerCharge, 1, 'only a faisca is absorbed');
  assert.equal(texts(ctx).filter((s) => s === 'Absorvido!').length, 1);
  // absorption caps at 3
  const cap = setup({ rng: { v: 0.9 }, tuning: { idleRead: 1e9, sparkReadCount: 1e9, printerWardTime: 60, absorbCharge: 5, idleGap: { calm: 0.3, angry: 0.3, furious: 0.3 } } });
  loop(cap.game, NONE, (i) => i.printerState === 'ward', 5);
  loop(cap.game, POINT, (i) => i.projectiles.some((p) => p.owner === 'player'), 2);
  loop(cap.game, POINT, (i) => i.projectiles.length === 0, 2);
  assert.equal(cap.game.state.printerCharge, 3);
});

test('partial gather progress survives a block for up to gatherGrace, then it is lost', () => {
  shipped();
  const G = TUNING.gatherTime;
  const g = setup({ quiet: true }).game;
  run(g, 0.2 + 0.6 * G, FIST);
  assert.equal(g.state.charge, 0);
  run(g, 0.2 + 1.2, PALM);                  // a block: the progress waits
  run(g, 0.2 + 0.3 * G, FIST);              // 0.9 G so far
  assert.equal(g.state.charge, 0);
  run(g, 0.2 * G, FIST);
  assert.equal(g.state.charge, 1, 'gather -> block -> gather continued instead of restarting');
  // too long a pause loses the progress
  const h = setup({ quiet: true }).game;
  run(h, 0.2 + 0.6 * G, FIST);
  run(h, TUNING.gatherGrace + 0.6, PALM);
  run(h, 0.2 + 0.6 * G, FIST);
  assert.equal(h.state.charge, 0);
  run(h, 0.5 * G, FIST);
  assert.equal(h.state.charge, 1);
  // another sign (a faisca) does not keep it
  const k = setup({ quiet: true }).game;
  run(k, 0.2 + 0.6 * G, FIST);
  run(k, 0.3, POINT);
  run(k, 0.2, NONE);
  run(k, 0.2 + 0.5 * G, FIST);
  assert.equal(k.state.charge, 0);
});

test('AI reading: two or more faiscas within 3 s are answered with the ward (when the roll passes and the ward is ready)', () => {
  shipped();
  const gap = { calm: 4.0, angry: 4.0, furious: 4.0 };
  // rng 0.1: the roll (0.5 calm) passes; the plain weighted pick would be gather
  const a = setup({ rng: [0.1], tuning: { idleRead: 1e9, idleGap: gap } });
  run(a.game, 2.0, NONE);
  run(a.game, 0.25, POINT);
  run(a.game, 1.2, NONE);
  run(a.game, 0.3, POINT);
  loop(a.game, NONE, (i) => i.printerState !== 'idle', 3);
  assert.equal(a.game.state.printerState, 'ward');
  // a single faisca is not a pattern
  const b = setup({ rng: [0.1], tuning: { idleRead: 1e9, idleGap: gap } });
  run(b.game, 3.0, NONE);
  run(b.game, 0.25, POINT);
  loop(b.game, NONE, (i) => i.printerState !== 'idle', 3);
  assert.equal(b.game.state.printerState, 'gather');
  // the ward on cooldown is never chosen by the reading
  const box = { v: 0.9 };
  const c = setup({ rng: box, tuning: { idleRead: 1e9, printerWardTime: 0.3, printerWardCooldown: 50, idleGap: { calm: 0.3, angry: 0.3, furious: 0.3 } } });
  loop(c.game, NONE, (i) => i.printerState === 'ward', 5);
  box.v = 0.1;
  TUNING.idleGap = gap;
  loop(c.game, NONE, (i) => i.printerState === 'idle' && i.printerWardCooldown > 0, 5);
  run(c.game, 1.0, NONE);
  run(c.game, 0.25, POINT);
  run(c.game, 1.4, NONE);
  run(c.game, 0.3, POINT);
  loop(c.game, NONE, (i) => i.printerState !== 'idle', 6);
  assert.equal(c.game.state.printerState, 'gather');
});

// Balance regression with the bots of tools/spell-bots.mjs (human model of the calibration run; seeded, so deterministic).
function rate(name, n = 50) {
  shipped();
  const rs = [];
  for (let s = 1; s <= n; s++) rs.push(botFight(STRATEGIES[name], s));
  const wins = rs.filter((r) => r.win).length;
  const shots = rs.reduce((x, r) => x + r.shots, 0);
  const perfect = rs.reduce((x, r) => x + r.perfect, 0);
  const times = rs.map((r) => r.time).sort((a, b) => a - b);
  return { wins: wins / n, median: times[Math.floor(n / 2)], perfectPerShot: perfect / Math.max(1, shots) };
}

test('balance: idle and pure turtle lose, spark-spam loses to the printer, charging without defence loses', () => {
  assert.equal(rate('idle').wins, 0);
  assert.equal(rate('turtle').wins, 0);
  for (const sw of ['0.8', '1.1', '1.4']) {
    assert.ok(rate(`spark-spam, no defence, switch ${sw} s`).wins <= 0.35, `spark-spam wins too often at switch ${sw}`);
    assert.ok(rate(`gather 3 -> cast, no defence, switch ${sw} s`).wins <= 0.2, `undefended charging wins too often at switch ${sw}`);
  }
  assert.ok(rate('gather 2 -> cast, no defence, switch 1.1 s').wins <= 0.2);
});

test('balance: a human-like player (1.1 s per sign switch) wins 55-80% in 35-70 s; faster wins more, slower still wins some', () => {
  const mid = rate('human anticipating, switch 1.1 s', 100);
  assert.ok(mid.wins >= 0.55 && mid.wins <= 0.82, `switch 1.1 win rate ${mid.wins}`);
  assert.ok(mid.median >= 35 && mid.median <= 70, `switch 1.1 median length ${mid.median}`);
  assert.ok(mid.perfectPerShot >= 0.3 && mid.perfectPerShot <= 0.75, `perfect wards per shot ${mid.perfectPerShot}`);
  const fast = rate('human anticipating, switch 0.8 s', 100);
  assert.ok(fast.wins >= mid.wins + 0.05, `0.8 s (${fast.wins}) must win clearly more than 1.1 s (${mid.wins})`);
  const slow = rate('human anticipating, switch 1.4 s', 100);
  assert.ok(slow.wins >= 0.25 && slow.wins < mid.wins, `switch 1.4 win rate ${slow.wins}`);
});

test('balance: reacting only to the shot leaving is hopeless, anticipating the tell is the way; charging with defence beats spark-only', () => {
  assert.ok(rate('human reacting to launch, switch 1.1 s').wins <= 0.1);
  const charged = rate('human anticipating, switch 1.1 s').wins;
  const sparks = rate('spark-only + defence, switch 1.1 s').wins;
  assert.ok(charged > sparks + 0.2, `charged ${charged} vs sparks ${sparks}`);
  assert.ok(rate('spark-only + defence, switch 0.8 s').wins < rate('human anticipating, switch 0.8 s').wins - 0.3);
  assert.ok(rate('ideal (switch 0.2 s, times the window)').wins >= 0.9);
});

// ---------------------------------------------------------------- tolerance for the flaky tracker

test('mendGrace: coffee progress waits for a flaky thumb, and a ward read meanwhile does not raise the ward', () => {
  shipped();
  const { game } = setup({ rng: [0.5], tuning: { idleGap: { calm: 0.5, angry: 0.5, furious: 0.5 }, sparkReadCount: 1e9 } });
  loop(game, NONE, (i) => i.playerHp <= 3, 40);
  TUNING.idleGap = { calm: 1e6, angry: 1e6, furious: 1e6 };
  loop(game, NONE, (i) => i.printerState === 'idle' && i.printerTimer > 1e5 && i.projectiles.length === 0 && i.playerAction === 'free', 20);
  const hp0 = game.state.playerHp;
  const need = TUNING.mendTime;
  // 0.6 of the time, a short loss of the thumb, the rest: healed without restarting
  run(game, 0.2 + 0.5 * need, THUMB);
  assert.equal(game.state.playerHp, hp0);
  run(game, 0.3, NONE);
  run(game, 0.2 + 0.3 * need, THUMB);
  assert.equal(game.state.playerHp, hp0, 'not yet');
  run(game, 0.15 * need + 0.05, THUMB);
  assert.equal(game.state.playerHp, hp0 + 1, 'the progress paused instead of resetting');
  // a long loss (> mendGrace) resets it
  run(game, 0.2 + 0.4 * need, THUMB);
  run(game, TUNING.mendGrace + 0.3, NONE);
  assert.equal(game.info.mendProgress, 0);
  // a ward read during the grace does not raise the ward nor drain stamina
  run(game, 0.2 + 0.4 * need, THUMB);
  assert.ok(game.info.mendProgress > 0.2);
  run(game, 0.45, PALM);
  assert.equal(game.state.wardUp, false);
  assert.equal(game.state.wardStamina, TUNING.wardStamina);
  run(game, 0.3, PALM);
  assert.equal(game.state.wardUp, true, 'after the grace the ward rises');
  assert.equal(game.info.mendProgress, 0);
});

test('signDropGrace: a committed sign survives a short dropout, a cast edge does not re-fire from it', () => {
  shipped();
  const { game } = setup({ quiet: true });
  run(game, 0.3, POINT);
  assert.equal(game.state.sign, 'cast');
  assert.equal(game.info.projectiles.length, 1);
  run(game, TUNING.sparkRecover + 0.2, POINT);
  const shots = () => game.info.projectiles.length;
  assert.equal(shots(), 0);
  const hp = game.state.printerHp;
  run(game, 0.1, NONE);                       // a 0.1 s dropout (< 0.15)
  assert.equal(game.state.sign, 'cast', 'still committed');
  run(game, 1.0, POINT);
  assert.equal(shots() + (hp - game.state.printerHp), 0, 'no second cast from the dropout');
  // a real release (> signDropGrace) lets the edge fire again
  run(game, 0.4, NONE);
  assert.equal(game.state.sign, 'none');
  run(game, 0.3, POINT);
  assert.equal(shots(), 1);
  // another sign replaces it with no grace
  const g2 = setup({ quiet: true }).game;
  run(g2, 0.3, FIST);
  assert.equal(g2.state.sign, 'gather');
  run(g2, 0.05, PALM);
  assert.equal(g2.state.sign, 'none');
  run(g2, 0.2, PALM);
  assert.equal(g2.state.sign, 'ward');
  // a dropout does not interrupt the gathering
  const g3 = setup({ quiet: true }).game;
  run(g3, 0.2 + 0.5, FIST);
  run(g3, 0.1, NONE);
  run(g3, 0.1, FIST);
  assert.equal(g3.state.sign, 'gather');
});

test('a stray gather on the way between two signs costs nothing visible (no label, no effects)', () => {
  shipped();
  const ctx = realGhostCtx({ kit, rng: seededRng(1) });
  TUNING.idleGap = { calm: 1e6, angry: 1e6, furious: 1e6 };
  const game = spell.createGame(ctx);
  game.start();
  toFight(game);
  const rec = textRecorder();
  const fxBefore = ctx.fx.log.length;
  for (let i = 0; i < 18; i++) { game.update(DT, FIST); game.draw(rec.g); }   // 0.3 s of fist: committed at 0.2
  assert.equal(game.state.sign, 'gather');
  for (let i = 0; i < 6; i++) { game.update(DT, PALM); game.draw(rec.g); }
  assert.ok(!rec.strings.includes(SIGNS.gather.name), 'no label for a gather that lasted under 0.3 s');
  assert.equal(ctx.fx.log.length, fxBefore, 'no fx for it either');
  // a held gather does show its label
  const rec2 = textRecorder();
  for (let i = 0; i < 60; i++) { game.update(DT, FIST); game.draw(rec2.g); }
  assert.ok(rec2.strings.includes(SIGNS.gather.name));
});

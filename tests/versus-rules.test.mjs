// Tests for the rules of the online duel (CONTRACTS.md section 17): the sign tracker, the symmetric duel, snapshot
// exactness, and scripted bots that check the balance. `node tests/versus-rules.test.mjs --table` prints the bot table.
import nodeTest from 'node:test';
import assert from 'node:assert/strict';
import { TUNING, createSignTracker, createDuel } from '../src/games/versus/rules.js';
import { makeHand, emptyHand } from './helpers.mjs';

const TABLE = process.argv.includes('--table');
const test = TABLE ? () => {} : nodeTest;

const DT = 1 / 60;
const HP = TUNING.hp;
const SD = TUNING.spellDamage;
const SIGNS = ['none', 'gather', 'cast', 'ward', 'mend'];

// ---------------------------------------------------------------- helpers

// A tiny seeded generator (mulberry32): the tests never touch Math.random. The seed is scrambled first so that
// neighbouring seeds do not give correlated streams.
function lcg(seed) {
  let a = Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) >>> 0;
  a = (a ^ (a >>> 13)) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const mk = (pose) => makeHand({ present: true, x: 0.5, y: 0.5, pose, poseHeld: 1 });
const FIST = mk('fist');
const PALM = mk('palm');
const POINT = mk('point');
const THUMB = mk('thumb_up');
const NONE = emptyHand();

function frames(tracker, hand, n) {
  let c;
  for (let i = 0; i < n; i++) c = tracker.update(DT, hand);
  return c;
}

// Signs may be a string or a function of the step index.
const at = (v, i) => (typeof v === 'function' ? v(i) : v);
function stepN(duel, n, a = 'none', b = 'none') {
  for (let i = 0; i < n; i++) duel.step(DT, at(a, i), at(b, i));
}
// Step until pred(snapshot) holds; returns the seconds it took.
function until(duel, pred, a = 'none', b = 'none', max = 40) {
  let n = 0;
  while (!pred(duel.snapshot())) {
    if (n > max * 60) throw new Error(`until: not reached in ${max}s: ${JSON.stringify(duel.snapshot())}`);
    duel.step(DT, at(a, n), at(b, n));
    n += 1;
  }
  return n * DT;
}
// Change the state of a duel through its snapshot.
function patch(duel, fn) {
  const s = duel.snapshot();
  fn(s);
  duel.restore(s);
  return duel;
}
const evs = (duel) => duel.drainEvents();
const names = (list) => list.map((x) => x.e);

// ---------------------------------------------------------------- sign tracker

test('tracker: a sign commits after signHold (0.2 s); a flicker restarts the clock; switching goes through none', () => {
  const tr = createSignTracker();
  assert.equal(frames(tr, FIST, 12), 'none');
  assert.equal(frames(tr, FIST, 1), 'gather');
  assert.equal(tr.committed, 'gather');
  assert.equal(tr.read, 'gather');
  assert.equal(frames(tr, NONE, 3), 'gather', 'inside the dropout grace');
  tr.reset();
  assert.equal(frames(tr, FIST, 8), 'none');
  assert.equal(frames(tr, NONE, 1), 'none');
  assert.equal(frames(tr, FIST, 12), 'none', 'the flicker restarted the clock');
  assert.equal(frames(tr, FIST, 1), 'gather');
  tr.reset();
  assert.equal(frames(tr, THUMB, 12), 'none');
  assert.equal(frames(tr, THUMB, 1), 'mend');
  assert.equal(frames(tr, POINT, 12), 'none', 'another sign replaces it with no grace');
  assert.equal(frames(tr, POINT, 1), 'cast');
});

test('tracker: the ward commits after wardSignHold (0.06 s), every other sign after signHold', () => {
  const tr = createSignTracker();
  assert.equal(TUNING.wardSignHold, 0.06);
  assert.equal(TUNING.signHold, 0.2);
  assert.equal(frames(tr, PALM, 4), 'none');
  assert.equal(frames(tr, PALM, 1), 'ward');
  for (const [hand, sign] of [[FIST, 'gather'], [POINT, 'cast'], [THUMB, 'mend']]) {
    tr.reset();
    assert.equal(frames(tr, hand, 12), 'none', `${sign} needs 0.2 s`);
    assert.equal(frames(tr, hand, 1), sign);
  }
});

test('tracker: signDropGrace keeps a committed sign through a dropout, and a longer loss loses it', () => {
  const tr = createSignTracker();
  frames(tr, POINT, 13);
  assert.equal(tr.committed, 'cast');
  assert.equal(frames(tr, NONE, 6), 'cast', '0.1 s of dropout');
  assert.equal(frames(tr, POINT, 1), 'cast', 'the same sign comes back: still committed');
  assert.equal(frames(tr, NONE, 9), 'cast', 'exactly the grace');
  assert.equal(frames(tr, NONE, 1), 'none', 'past the grace');
  assert.equal(frames(tr, POINT, 12), 'none');
  assert.equal(frames(tr, POINT, 1), 'cast');
  // the grace counts per dropout, not per sign: it is back after the sign returned
  assert.equal(frames(tr, NONE, 6), 'cast');
  frames(tr, POINT, 1);
  assert.equal(frames(tr, NONE, 6), 'cast');
});

test('tracker: a custom tuning is read live; bad dt does nothing; readTime counts the continuous reading', () => {
  const tuning = { ...TUNING, signHold: 0.5, wardSignHold: 0 };
  const tr = createSignTracker(tuning);
  assert.equal(frames(tr, PALM, 29), 'none', 'wardSignHold 0 falls back to signHold');
  assert.equal(frames(tr, PALM, 2), 'ward');
  assert.ok(tr.readTime > 0.49);
  const before = tr.committed;
  for (const bad of [0, -1, NaN, Infinity, undefined, null]) assert.equal(tr.update(bad, NONE), before);
  assert.equal(tr.read, 'ward');
  tr.reset();
  assert.equal(tr.committed, 'none');
  assert.equal(tr.readTime, 0);
});

// ---------------------------------------------------------------- the duel: basics

test('initial snapshot has exactly the contract shape and is JSON-serialisable', () => {
  const d = createDuel();
  const s = d.snapshot();
  assert.equal(s.t, 0);
  assert.equal(s.over, false);
  assert.equal(s.winner, null);
  assert.equal(s.f.length, 2);
  for (const f of s.f) {
    for (const k of ['hp', 'charge', 'coffees', 'sign', 'act', 'actT', 'actTotal', 'lvl', 'gather', 'mend', 'ward',
      'wardFor', 'stam', 'broken', 'brokenT']) assert.ok(k in f, k);
    assert.equal(f.hp, HP);
    assert.equal(f.coffees, 1);
    assert.equal(f.stam, 3);
    assert.equal(f.act, 'free');
    assert.equal(f.sign, 'none');
  }
  assert.deepEqual(s.shots, []);
  assert.deepEqual(JSON.parse(JSON.stringify(s)), s);
  assert.deepEqual(d.drainEvents(), []);
});

test('step ignores a non-finite or non-positive dt, and unknown signs count as none', () => {
  const d = createDuel();
  const s0 = d.snapshot();
  for (const bad of [0, -0.5, NaN, Infinity, undefined, null, '0.1']) d.step(bad, 'cast', 'gather');
  assert.deepEqual(d.snapshot(), s0);
  assert.deepEqual(d.drainEvents(), []);
  stepN(d, 3, 'banana', 7);
  assert.equal(d.snapshot().f[0].sign, 'none');
  assert.equal(d.snapshot().f[1].sign, 'none');
});

test('a spark with no charge winds up for sparkWindup, launches, then the caster recovers; the hit stuns', () => {
  const d = createDuel();
  d.step(DT, 'cast', 'none');
  let s = d.snapshot();
  assert.equal(s.f[0].act, 'windup');
  assert.equal(s.f[0].lvl, 0);
  assert.ok(Math.abs(s.f[0].actT - 0.6) < 0.03);
  assert.deepEqual(names(evs(d)), ['windup']);
  const tWind = until(d, (x) => x.shots.length === 1, 'none', 'none');
  assert.ok(Math.abs(tWind - 0.6) < 0.05, `wind-up ${tWind}`);
  s = d.snapshot();
  assert.equal(s.f[0].act, 'recover');
  assert.ok(Math.abs(s.f[0].actT - 0.8) < 0.03);
  assert.equal(s.shots[0].k, 'spark');
  assert.equal(s.shots[0].o, 0);
  assert.equal(s.shots[0].dmg, 1);
  assert.equal(s.shots[0].total, 0.9);
  const launch = evs(d).find((x) => x.e === 'launch');
  assert.deepEqual({ ...launch, id: 0 }, { e: 'launch', p: 0, k: 'spark', lvl: 0, dmg: 1, flight: 0.9, id: 0 });
  const tFly = until(d, (x) => x.f[1].hp < HP, 'none', 'none');
  assert.ok(Math.abs(tFly - 0.9) < 0.05, `flight ${tFly}`);
  s = d.snapshot();
  assert.equal(s.f[1].hp, HP - 1);
  assert.equal(s.f[1].act, 'stun');
  assert.equal(s.shots.length, 0);
  const hit = evs(d).find((x) => x.e === 'hit');
  assert.equal(hit.p, 1);
  assert.equal(hit.dmg, 1);
  assert.equal(hit.hp, HP - 1);
  assert.equal(hit.canceled, false);
  assert.equal(hit.brokeWard, false);
  until(d, (x) => x.f[0].act === 'free', 'none', 'none');
});

test('the cast edge needs a fresh commit: holding cast through the recovery does not fire again', () => {
  const d = createDuel();
  stepN(d, 60 * 8, 'cast', 'none');
  assert.equal(names(evs(d)).filter((x) => x === 'launch').length, 1);
  assert.equal(d.snapshot().f[1].hp, HP - 1);
  d.step(DT, 'none', 'none');
  d.drainEvents();
  d.step(DT, 'cast', 'none');
  assert.deepEqual(names(evs(d)), ['windup'], 'a new commit fires again');
});

test('gather: one charge per gatherTime up to maxCharge, then it stops', () => {
  const d = createDuel();
  stepN(d, 60 * 5, 'gather', 'none');
  const s = d.snapshot();
  assert.equal(s.f[0].charge, 3);
  assert.equal(s.f[0].gather, 0);
  assert.deepEqual(evs(d).filter((x) => x.e === 'charge').map((x) => x.charge), [1, 2, 3]);
  const d2 = createDuel();
  stepN(d2, 60 * 1.3, 'gather', 'none');
  assert.equal(d2.snapshot().f[0].charge, 1);
  assert.ok(d2.snapshot().f[0].gather < 0.2);
});

test('gather progress waits through none/ward for gatherGrace, and is lost after it or when another sign is held', () => {
  const d = createDuel();
  stepN(d, 60, 'gather', 'none');
  const g = d.snapshot().f[0].gather;
  assert.ok(g > 0.7 && g < 1);
  stepN(d, 60 * 2, 'none', 'none');
  assert.ok(d.snapshot().f[0].gather >= g, 'still waiting');
  stepN(d, 60 * 2, 'ward', 'none');
  assert.equal(d.snapshot().f[0].gather, 0, 'past the grace');
  const d2 = createDuel();
  stepN(d2, 60, 'gather', 'none');
  stepN(d2, 60, 'ward', 'none');
  stepN(d2, 30, 'gather', 'none');
  assert.equal(d2.snapshot().f[0].charge, 1, 'gather -> ward -> gather continues');
  const d3 = createDuel();
  stepN(d3, 60, 'gather', 'none');
  stepN(d3, 2, 'mend', 'none');
  assert.equal(d3.snapshot().f[0].gather, 0, 'another sign resets it');
});

test('with charge the cast is a spell at that level: wind-up castWindup, damage by level, charge spent', () => {
  for (const [lvl, dmg] of [[1, SD[0]], [2, SD[1]], [3, SD[2]]]) {
    const d = createDuel();
    patch(d, (s) => { s.f[0].charge = lvl; });
    d.step(DT, 'cast', 'none');
    let s = d.snapshot();
    assert.equal(s.f[0].act, 'windup');
    assert.equal(s.f[0].lvl, lvl);
    assert.ok(Math.abs(s.f[0].actT - 0.9) < 0.03);
    assert.deepEqual(evs(d).map((x) => [x.e, x.lvl]), [['windup', lvl]]);
    until(d, (x) => x.shots.length === 1, 'none', 'none');
    s = d.snapshot();
    assert.equal(s.f[0].charge, 0);
    assert.equal(s.f[0].lvl, 0);
    assert.equal(s.shots[0].k, 'spell');
    assert.equal(s.shots[0].lvl, lvl);
    assert.equal(s.shots[0].dmg, dmg);
    assert.ok(Math.abs(s.f[0].actT - 1.0) < 0.03, 'spellRecover');
    until(d, (x) => x.f[1].hp < HP, 'none', 'none');
    assert.equal(d.snapshot().f[1].hp, HP - dmg);
  }
});

test('a hit cancels a wind-up (spark or spell) and loses the charge, like hurtPlayer', () => {
  for (const lvl of [0, 3]) {
    const d = createDuel();
    patch(d, (s) => {
      Object.assign(s.f[0], { act: 'windup', lvl, actT: 0.4, actTotal: 0.9, charge: lvl });
      s.shots.push({ id: 1, o: 1, k: 'spark', lvl: 0, dmg: 1, left: 0.01, total: 0.9 });
      s.nid = 2;
    });
    d.step(DT, 'cast', 'none');
    const s = d.snapshot();
    assert.equal(s.f[0].act, 'stun');
    assert.equal(s.f[0].charge, 0);
    assert.equal(s.f[0].lvl, 0);
    assert.equal(s.f[0].hp, HP - 1);
    const list = evs(d);
    assert.equal(list.find((x) => x.e === 'hit').canceled, true);
    assert.equal(list.find((x) => x.e === 'hit').lost, lvl);
    assert.ok(!names(list).includes('launch'));
    stepN(d, 60 * 3, 'none', 'none');
    assert.equal(d.snapshot().shots.length, 0, 'the cancelled shot never existed');
  }
});

test('a stun never shortens a longer recovery', () => {
  const d = createDuel();
  patch(d, (s) => {
    Object.assign(s.f[0], { act: 'recover', actT: 0.9, actTotal: 1.0 });
    s.shots.push({ id: 1, o: 1, k: 'spark', lvl: 0, dmg: 1, left: 0.01, total: 0.9 });
  });
  d.step(DT, 'none', 'none');
  const f = d.snapshot().f[0];
  assert.equal(f.act, 'stun');
  assert.ok(f.actT > 0.85, `${f.actT}`);
});

// ---------------------------------------------------------------- the ward

const shotAt = (o, k, lvl, dmg, left = 0.01) => ({ id: 1, o, k, lvl, dmg, left, total: 0.9 });

test('perfect ward: +1 charge for the defender, reflectDamage for the attacker, which its own ward does not stop', () => {
  const d = createDuel();
  patch(d, (s) => {
    Object.assign(s.f[1], { ward: true, wardFor: 0.3, sign: 'ward', prev: 'ward' });
    Object.assign(s.f[0], { ward: true, wardFor: 2, sign: 'ward', prev: 'ward', charge: 2 });
    s.shots.push(shotAt(0, 'spark', 0, 1));
    s.nid = 2;
  });
  d.step(DT, 'ward', 'ward');
  const s = d.snapshot();
  assert.equal(s.f[1].hp, HP);
  assert.equal(s.f[1].charge, 1);
  assert.equal(s.f[0].hp, HP - 1, 'reflect');
  assert.equal(s.f[0].charge, 0, 'a reflect is a normal hit: charge lost');
  assert.equal(s.f[0].act, 'stun');
  const list = evs(d);
  assert.deepEqual(names(list).sort(), ['hit', 'perfect']);
  assert.equal(list.find((x) => x.e === 'perfect').p, 1);
  assert.equal(list.find((x) => x.e === 'hit').p, 0);
  assert.equal(list.find((x) => x.e === 'hit').reflect, true);
  d.step(DT, 'ward', 'ward');
  assert.equal(d.snapshot().f[0].ward, false, 'a stunned fighter cannot ward');
});

test('perfect window: up to perfectWindow it is perfect, after it a spark is blocked and a level 1 spell too', () => {
  const run1 = (wardFor, shot) => {
    const d = createDuel();
    patch(d, (s) => {
      Object.assign(s.f[1], { ward: true, wardFor, sign: 'ward', prev: 'ward' });
      s.shots.push(shot);
      s.nid = 2;
    });
    d.step(DT, 'none', 'ward');
    return { s: d.snapshot(), list: evs(d) };
  };
  let r = run1(TUNING.perfectWindow - 0.05, shotAt(0, 'spark', 0, 1));
  assert.ok(names(r.list).includes('perfect'));
  r = run1(TUNING.perfectWindow + 0.05, shotAt(0, 'spark', 0, 1));
  assert.deepEqual(names(r.list), ['block']);
  assert.equal(r.s.f[1].hp, HP);
  assert.equal(r.s.f[0].hp, HP);
  assert.equal(r.s.f[1].ward, true);
  r = run1(TUNING.perfectWindow + 0.05, shotAt(0, 'spell', 1, 2));
  assert.deepEqual(names(r.list), ['block']);
  assert.equal(r.s.f[1].hp, HP);
});

test('a spell of level >= wardBreakLevel breaks a non-perfect ward and deals damage minus wardBreakReduction (min 1)', () => {
  for (const lvl of [2, 3]) {
    const dmg = SD[lvl - 1];
    const hp = HP - (dmg - TUNING.wardBreakReduction);
    const d = createDuel();
    patch(d, (s) => {
      Object.assign(s.f[1], { ward: true, wardFor: 1.5, sign: 'ward', prev: 'ward' });
      s.shots.push(shotAt(0, 'spell', lvl, dmg));
      s.nid = 2;
    });
    d.step(DT, 'none', 'ward');
    const s = d.snapshot();
    assert.equal(s.f[1].hp, hp);
    assert.equal(s.f[1].ward, false);
    assert.equal(s.f[1].broken, true);
    assert.equal(s.f[1].stam, 0);
    const list = evs(d);
    assert.equal(list.find((x) => x.e === 'wardBroken').byBlast, true);
    assert.equal(list.find((x) => x.e === 'hit').brokeWard, true);
  }
  const tuned = { ...TUNING, spellDamage: [1, 1, 1], wardBreakReduction: 5 };
  const d = createDuel(tuned);
  patch(d, (s) => {
    Object.assign(s.f[1], { ward: true, wardFor: 1.5, sign: 'ward', prev: 'ward' });
    s.shots.push(shotAt(0, 'spell', 2, 1));
  });
  d.step(DT, 'none', 'ward');
  assert.equal(d.snapshot().f[1].hp, HP - 1, 'minimum 1');
});

test('the ward drains stamina, breaks at 0, comes back after wardBreakCooldown with full stamina', () => {
  const d = createDuel();
  const tBreak = until(d, (s) => s.f[1].broken, 'none', 'ward', 10);
  assert.ok(tBreak > 2.7 && tBreak < 3.1, `${tBreak}`);
  assert.equal(d.snapshot().f[1].ward, false);
  assert.deepEqual(names(evs(d)).filter((x) => x !== 'wardUp'), ['wardBroken']);
  const tReady = until(d, (s) => !s.f[1].broken, 'none', 'ward', 10);
  assert.ok(tReady > 2.0 && tReady < 2.4, `${tReady}`);
  assert.ok(d.snapshot().f[1].stam > 2.95, 'full again (the held ward has already drained a step of it)');
  assert.ok(names(evs(d)).includes('wardReady'));
  // regeneration while not warding
  const d2 = createDuel();
  stepN(d2, 60, 'none', 'ward');
  const low = d2.snapshot().f[1].stam;
  stepN(d2, 60, 'none', 'none');
  assert.ok(d2.snapshot().f[1].stam > low + 0.5);
});

// ---------------------------------------------------------------- coffee

test('coffee: mendTime heals one HP and spends the coffee; only while hurt and with coffees left', () => {
  const d = createDuel();
  stepN(d, 60 * 2, 'mend', 'none');
  assert.equal(d.snapshot().f[0].hp, HP, 'full HP: no coffee');
  assert.equal(d.snapshot().f[0].coffees, 1);
  patch(d, (s) => { s.f[0].hp = 5; });
  stepN(d, 60 * 1.7, 'mend', 'none');
  let f = d.snapshot().f[0];
  assert.equal(f.hp, 6);
  assert.equal(f.coffees, 0);
  assert.deepEqual(evs(d).filter((x) => x.e === 'mend').map((x) => [x.p, x.hp, x.coffees]), [[0, 6, 0]]);
  stepN(d, 60 * 3, 'mend', 'none');
  assert.equal(d.snapshot().f[0].hp, 6, 'no coffee left');
});

test('mendGrace: coffee progress waits for a lost thumb; a ward read meanwhile does not raise the shield; a hit loses it', () => {
  const d = createDuel();
  patch(d, (s) => { s.f[0].hp = 5; });
  stepN(d, 60, 'mend', 'none');
  const m = d.snapshot().f[0].mend;
  assert.ok(m > 0.5);
  stepN(d, 20, 'ward', 'none');
  let f = d.snapshot().f[0];
  assert.equal(f.ward, false, 'the grace holds the shield down');
  assert.ok(f.mend >= m);
  stepN(d, 45, 'mend', 'none');
  assert.equal(d.snapshot().f[0].coffees, 0, 'it finished');
  const d2 = createDuel();
  patch(d2, (s) => { s.f[0].hp = 5; });
  stepN(d2, 60, 'mend', 'none');
  stepN(d2, 60, 'none', 'none');
  assert.equal(d2.snapshot().f[0].mend, 0, 'lost after the grace');
  const d3 = createDuel();
  patch(d3, (s) => { s.f[0].hp = 5; s.f[0].mend = 0.5; s.shots.push(shotAt(1, 'spark', 0, 1)); });
  d3.step(DT, 'mend', 'none');
  assert.equal(d3.snapshot().f[0].mend, 0);
});

// ---------------------------------------------------------------- simultaneity, the end of the match

test('both fighters reaching 0 HP in the same step is a draw; the duel then no longer changes', () => {
  const d = createDuel();
  patch(d, (s) => {
    s.f[0].hp = 1;
    s.f[1].hp = 1;
    s.shots.push(shotAt(0, 'spark', 0, 1), { ...shotAt(1, 'spark', 0, 1), id: 2 });
    s.nid = 3;
  });
  d.step(DT, 'none', 'none');
  let s = d.snapshot();
  assert.equal(s.over, true);
  assert.equal(s.winner, -1);
  assert.deepEqual(s.f.map((f) => f.hp), [0, 0]);
  const list = evs(d);
  assert.equal(list.filter((x) => x.e === 'hit').length, 2);
  assert.deepEqual(list.filter((x) => x.e === 'over').map((x) => x.winner), [-1]);
  const frozen = d.snapshot();
  stepN(d, 600, 'cast', 'gather');
  assert.deepEqual(d.snapshot(), frozen);
  assert.deepEqual(d.drainEvents(), []);
});

test('one fighter at 0 HP loses; the other, hit in the same step but alive, wins', () => {
  const d = createDuel();
  patch(d, (s) => {
    s.f[0].hp = 1;
    s.f[1].hp = 3;
    s.shots.push(shotAt(0, 'spark', 0, 1), { ...shotAt(1, 'spark', 0, 1), id: 2 });
    s.nid = 3;
  });
  d.step(DT, 'none', 'none');
  const s = d.snapshot();
  assert.equal(s.winner, 1);
  assert.deepEqual(s.f.map((f) => f.hp), [0, 2]);
  assert.deepEqual(evs(d).filter((x) => x.e === 'over').map((x) => [x.p, x.winner]), [[1, 1]]);
});

test('a perfect ward and a direct hit in the same step: both are judged before either is applied', () => {
  const d = createDuel();
  patch(d, (s) => {
    Object.assign(s.f[1], { ward: true, wardFor: 0.2, sign: 'ward', prev: 'ward' });
    s.shots.push(shotAt(0, 'spark', 0, 1), { ...shotAt(0, 'spell', 1, 2), id: 2, o: 1 });
    s.nid = 3;
  });
  d.step(DT, 'none', 'ward');
  const s = d.snapshot();
  // fighter 0 takes the spell (2) and the reflect (1); fighter 1 keeps the charge its perfect ward earned
  assert.equal(s.f[0].hp, HP - SD[0] - TUNING.reflectDamage);
  assert.equal(s.f[1].charge, 1);
  assert.equal(s.f[1].hp, HP);
});

test('matchTime: at the end more HP wins, equal HP is a draw', () => {
  const short = { ...TUNING, matchTime: 5 };
  for (const [hp0, hp1, winner] of [[8, 7, 0], [4, 6, 1], [5, 5, -1]]) {
    const d = createDuel(short);
    patch(d, (s) => { s.f[0].hp = hp0; s.f[1].hp = hp1; });
    stepN(d, 60 * 4.9, 'none', 'none');
    assert.equal(d.snapshot().over, false);
    stepN(d, 60, 'none', 'none');
    const s = d.snapshot();
    assert.equal(s.over, true);
    assert.equal(s.winner, winner);
    assert.ok(s.t >= 5);
    assert.deepEqual(evs(d).filter((x) => x.e === 'over').map((x) => x.winner), [winner]);
  }
  // doing nothing never wins: an idle fight is a draw
  const d = createDuel();
  stepN(d, 60 * 125, 'none', 'none');
  assert.equal(d.snapshot().winner, -1);
});

test('reset starts a fresh fight; wards are down at the end of a match', () => {
  const d = createDuel();
  stepN(d, 60 * 2, 'ward', 'ward');
  patch(d, (s) => { s.f[0].hp = 1; s.shots.push(shotAt(1, 'spark', 0, 1)); });
  d.step(DT, 'none', 'ward');
  const s = d.snapshot();
  assert.equal(s.over, true);
  assert.deepEqual(s.f.map((f) => f.ward), [false, false]);
  d.reset();
  assert.deepEqual(d.snapshot(), createDuel().snapshot());
  assert.deepEqual(d.drainEvents(), []);
});

test('drainEvents returns the events once and starts a new list; every event is { e, p, ... } with p a fighter', () => {
  const d = createDuel();
  d.step(DT, 'cast', 'ward');
  const first = d.drainEvents();
  assert.ok(first.length >= 2);
  for (const x of first) assert.ok(typeof x.e === 'string' && (x.p === 0 || x.p === 1), JSON.stringify(x));
  assert.deepEqual(d.drainEvents(), []);
});

// ---------------------------------------------------------------- symmetry

function scriptFor(seed, weights) {
  const r = lcg(seed);
  const segs = [];
  let t = 0;
  while (t < 200) {
    const x = r() * weights.reduce((a, b) => a + b, 0);
    let acc = 0;
    let sign = 'none';
    for (let i = 0; i < SIGNS.length; i++) { acc += weights[i]; if (x < acc) { sign = SIGNS[i]; break; } }
    const len = 0.05 + r() * (r() < 0.2 ? 3 : 1.2);
    segs.push([t, sign]);
    t += len;
  }
  return (time) => {
    let sign = 'none';
    for (const [start, s] of segs) { if (start <= time) sign = s; else break; }
    return sign;
  };
}

const canonShots = (shots, flip) => shots
  .map((x) => ({ k: x.k, lvl: x.lvl, dmg: x.dmg, left: x.left, total: x.total, o: flip ? 1 - x.o : x.o }))
  .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
const canon = (s) => ({ t: s.t, over: s.over, winner: s.winner, f: s.f, shots: canonShots(s.shots, false) });
const mirror = (s) => ({
  t: s.t, over: s.over, winner: s.winner === 0 ? 1 : s.winner === 1 ? 0 : s.winner, f: [s.f[1], s.f[0]],
  shots: canonShots(s.shots, true),
});
const canonEvents = (list, flip) => list
  .map((x) => {
    const { id, ...rest } = x;
    if (flip) {
      rest.p = rest.p === 0 ? 1 : rest.p === 1 ? 0 : rest.p;
      if ('winner' in rest) rest.winner = rest.winner === 0 ? 1 : rest.winner === 1 ? 0 : rest.winner;
    }
    return JSON.stringify(rest);
  })
  .sort();

test('mirror: swapping the seats (signA <-> signB) gives the mirrored result, snapshot and events, at every step', () => {
  const seen = new Set();
  let steps = 0;
  let longest = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const weights = seed % 3 === 0 ? [3, 3, 4, 3, 1] : seed % 3 === 1 ? [2, 3, 3, 4, 1] : [1, 2, 5, 2, 1];
    const sa = scriptFor(seed * 2, weights);
    const sb = scriptFor(seed * 2 + 1, weights);
    const d1 = createDuel();
    const d2 = createDuel();
    // a varying dt too: the property must not depend on a fixed step
    const r = lcg(seed + 500);
    let time = 0;
    for (let i = 0; i < 60 * 150; i++) {
      const dt = [1 / 60, 1 / 60, 1 / 30, 0.011][Math.floor(r() * 4)];
      const a = sa(time);
      const b = sb(time);
      time += dt;
      d1.step(dt, a, b);
      d2.step(dt, b, a);
      const s1 = d1.snapshot();
      const s2 = d2.snapshot();
      assert.deepEqual(canon(s1), mirror(s2), `seed ${seed} step ${i}`);
      const e1 = d1.drainEvents();
      const e2 = d2.drainEvents();
      assert.deepEqual(canonEvents(e1, false), canonEvents(e2, true), `events, seed ${seed} step ${i}`);
      for (const x of e1) seen.add(x.e);
      steps += 1;
      if (s1.over) { longest = Math.max(longest, s1.t); break; }
    }
  }
  assert.ok(steps > 10000, `only ${steps} steps compared`);
  assert.ok(longest > 25, `no long fight (${longest})`);
  for (const e of ['launch', 'windup', 'charge', 'hit', 'wardUp', 'wardDown', 'block', 'perfect', 'wardBroken', 'wardReady',
    'mend', 'over']) assert.ok(seen.has(e), `the scripts never produced ${e}`);
});

test('mirror: crafted simultaneous cases (draw, perfect plus hit, both perfect) are symmetric too', () => {
  const crafts = [
    (s) => { s.f[0].hp = 1; s.f[1].hp = 1; s.shots.push(shotAt(0, 'spark', 0, 1), { ...shotAt(1, 'spark', 0, 1), id: 2 }); },
    (s) => {
      Object.assign(s.f[1], { ward: true, wardFor: 0.2, sign: 'ward', prev: 'ward' });
      s.shots.push(shotAt(0, 'spark', 0, 1), { ...shotAt(1, 'spell', 3, 5), id: 2 });
    },
    (s) => {
      for (const f of s.f) Object.assign(f, { ward: true, wardFor: 0.2, sign: 'ward', prev: 'ward', charge: 3 });
      s.shots.push(shotAt(0, 'spell', 3, 5), { ...shotAt(1, 'spell', 3, 5), id: 2 });
    },
    (s) => {
      for (const f of s.f) Object.assign(f, { ward: true, wardFor: 1.5, sign: 'ward', prev: 'ward' });
      s.shots.push(shotAt(0, 'spell', 3, 5), { ...shotAt(1, 'spell', 2, 3), id: 2 });
    },
  ];
  for (const c of crafts) {
    const d1 = createDuel();
    const d2 = createDuel();
    patch(d1, c);
    d2.restore(d1.snapshot());
    // d2 gets the mirrored position by being stepped with swapped signs and compared mirrored
    const m = mirror(d1.snapshot());
    d2.restore({ ...m, nid: 3, shots: m.shots.map((x, i) => ({ ...x, id: i + 1 })) });
    d1.step(DT, 'ward', 'ward');
    d2.step(DT, 'ward', 'ward');
    assert.deepEqual(canon(d1.snapshot()), mirror(d2.snapshot()));
    assert.deepEqual(canonEvents(d1.drainEvents(), false), canonEvents(d2.drainEvents(), true));
  }
});

// ---------------------------------------------------------------- snapshot exactness

function everyNumberOnGrid(x, path = '') {
  if (typeof x === 'number') {
    assert.ok(Number.isFinite(x), path);
    assert.equal(Math.round(x * 1000) / 1000, x, `${path} = ${x} is not on the 3-decimal grid`);
    assert.ok(!Object.is(x, -0), `${path} is -0`);
  } else if (Array.isArray(x)) x.forEach((v, i) => everyNumberOnGrid(v, `${path}[${i}]`));
  else if (x && typeof x === 'object') for (const k of Object.keys(x)) everyNumberOnGrid(x[k], `${path}.${k}`);
}

test('restore(snapshot()) on another instance then the same steps gives identical snapshots (long fights, JSON in between)', () => {
  let restores = 0;
  let live = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const weights = seed % 2 ? [2, 3, 3, 4, 1] : [3, 3, 4, 3, 1];
    const sa = scriptFor(seed * 31, weights);
    const sb = scriptFor(seed * 31 + 1, weights);
    const r = lcg(seed + 900);
    const a = createDuel();
    let time = 0;
    const dts = () => [1 / 60, 1 / 60, 1 / 30, 0.011, 1 / 120][Math.floor(r() * 5)];
    for (let i = 0; i < 60 * 120 && !a.snapshot().over; i++) {
      const dt = dts();
      a.step(dt, sa(time), sb(time));
      time += dt;
      everyNumberOnGrid(a.snapshot());
      if (i % 97 === 0) {
        // a copy made right now, through the wire, must stay in lock step with the original for the next seconds
        const snap = JSON.parse(JSON.stringify(a.snapshot()));
        const b = createDuel();
        b.restore(snap);
        assert.deepEqual(b.snapshot(), a.snapshot());
        restores += 1;
        if (snap.shots.length) live += 1;
        let t2 = time;
        const a2 = createDuel();
        a2.restore(snap);
        for (let k = 0; k < 60 * 6 && !a2.snapshot().over; k++) {
          const dt2 = dts();
          a2.step(dt2, sa(t2), sb(t2));
          b.step(dt2, sa(t2), sb(t2));
          t2 += dt2;
          assert.deepEqual(b.snapshot(), a2.snapshot(), `seed ${seed} restore at step ${i} + ${k}`);
        }
      }
    }
  }
  assert.ok(restores > 100, `${restores}`);
  assert.ok(live > 20, `only ${live} restores had a shot in the air`);
});

test('the original keeps stepping exactly like its restored copy (the original lives on the snapshot grid)', () => {
  const sa = scriptFor(77, [2, 3, 3, 4, 1]);
  const sb = scriptFor(78, [2, 3, 3, 4, 1]);
  const a = createDuel();
  const b = createDuel();
  let time = 0;
  for (let i = 0; i < 60 * 100 && !a.snapshot().over; i++) {
    a.step(DT, sa(time), sb(time));
    time += DT;
    if (i % 41 === 0) b.restore(a.snapshot());     // the copy is re-synchronised all the time, like a guest
    else b.step(DT, sa(time - DT), sb(time - DT));
    assert.deepEqual(b.snapshot(), a.snapshot(), `step ${i}`);
  }
});

test('restore copes with garbage and keeps ids moving forward', () => {
  const d = createDuel();
  d.restore(null);
  assert.deepEqual(d.snapshot().f.map((f) => f.hp), [HP, HP]);
  d.restore({ t: 'x', f: [{ hp: 'many', sign: 'banana' }], shots: [{ id: 9, o: 1, k: 'spell', lvl: 2, dmg: 3, left: 0.5, total: 0.9 }, 5] });
  const s = d.snapshot();
  assert.equal(s.f[0].sign, 'none');
  assert.equal(s.f[0].hp, HP);
  assert.equal(s.shots.length, 1);
  assert.equal(s.nid, 10);
  d.restore(createDuel().snapshot());
  d.restore({ ...d.snapshot(), over: true, winner: 0 });
  assert.equal(d.snapshot().over, true);
  assert.equal(d.snapshot().winner, 0);
});

// ---------------------------------------------------------------- bots: the balance

// Each bot decides from the snapshot (its own fighter, the opponent's visible state, the shots in flight) what it
// WANTS to show; a human delay model turns that wish into a committed sign.
function intentOf(kind, s, me) {
  const a = s.f[me];
  const b = s.f[1 - me];
  const free = a.act === 'free';
  // a cast only counts as a fresh commit while free: release it as soon as the action is running
  const cast = () => (free ? 'cast' : 'none');
  if (kind === 'idle') return 'none';
  if (kind === 'turtle') return 'ward';
  if (kind === 'sparker') return cast();
  if (kind === 'charger') return a.charge >= 3 ? cast() : 'gather';
  if (kind === 'balanced') {
    const incoming = s.shots.some((x) => x.o !== me);
    if ((b.act === 'windup' || incoming) && !a.broken) return 'ward';
    const safe = !incoming && b.act !== 'windup' && b.sign !== 'cast';
    if (safe && a.hp <= TUNING.hp - 3 && a.coffees > 0 && free) return 'mend';
    // the cheapest level that finishes the opponent, but at least 2 (a level 1 spell is a poor trade)
    let goal = 3;
    for (const lvl of [2, 3]) if (TUNING.spellDamage[lvl - 1] >= b.hp) { goal = lvl; break; }
    if (b.sign === 'gather' && b.act === 'free' && a.charge === 0) return cast();
    if (a.charge >= goal) return cast();
    return 'gather';
  }
  throw new Error(kind);
}

// A human: changing sign takes ~1.1 s (+-20%, deterministic) and the old sign is gone at once; relaxing to none 0.25 s.
function createHuman(rng) {
  let committed = 'none';
  let target = 'none';
  let wait = 0;
  return {
    feed(dt, intent) {
      if (intent !== target) {
        target = intent;
        if (intent === committed) wait = 0;
        else if (intent === 'none') wait = 0.25;
        else {
          wait = 1.1 * (1 + 0.2 * (2 * rng() - 1));
          committed = 'none';
        }
      }
      if (target !== committed) {
        wait -= dt;
        if (wait <= 0) committed = target;
      }
      return committed;
    },
  };
}

function playFight(kindA, kindB, gameSeed, tuning = TUNING) {
  const duel = createDuel(tuning);
  const kinds = [kindA, kindB];
  const humans = [createHuman(lcg(gameSeed * 2 + 1)), createHuman(lcg(gameSeed * 2 + 2))];
  let intents = ['none', 'none'];
  let signs = ['none', 'none'];
  const dmg = { direct: 0, broke: 0, reflect: 0 };   // where the damage of the fight came from
  for (let i = 0; i < 60 * 130; i++) {
    if (i % 6 === 0) {
      const s = duel.snapshot();
      intents = [intentOf(kinds[0], s, 0), intentOf(kinds[1], s, 1)];
    }
    signs = [humans[0].feed(DT, intents[0]), humans[1].feed(DT, intents[1])];
    duel.step(DT, signs[0], signs[1]);
    const list = duel.drainEvents();
    for (const x of list) if (x.e === 'hit') dmg[x.reflect ? 'reflect' : x.brokeWard ? 'broke' : 'direct'] += x.dmg;
    if (list.some((x) => x.e === 'over')) {
      const s = duel.snapshot();
      return { winner: s.winner, t: s.t, hp: [s.f[0].hp, s.f[1].hp], byClock: s.t >= tuning.matchTime - 0.01, dmg };
    }
  }
  throw new Error('a fight did not end');
}

const SEEDS = 100;
const cache = new Map();
// kind A against kind B over SEEDS seeds, each both ways round. score = wins of A (a draw counts half).
function versus(kindA, kindB, tuning = TUNING) {
  const key = `${kindA}|${kindB}`;
  if (tuning === TUNING && cache.has(key)) return cache.get(key);
  let wins = 0;
  let losses = 0;
  let draws = 0;
  const times = [];
  let clock = 0;
  const split = { direct: 0, broke: 0, reflect: 0 };
  for (let seed = 1; seed <= SEEDS; seed++) {
    for (const swap of [false, true]) {
      // each game has its own human jitter: the two games of a pair are not mirror images of each other
      const gs = seed * 2 + (swap ? 1 : 0);
      const r = swap ? playFight(kindB, kindA, gs, tuning) : playFight(kindA, kindB, gs, tuning);
      const w = swap && r.winner >= 0 ? 1 - r.winner : r.winner;
      if (w === 0) wins += 1;
      else if (w === 1) losses += 1;
      else draws += 1;
      times.push(r.t);
      if (r.byClock) clock += 1;
      for (const k of Object.keys(split)) split[k] += r.dmg[k];
    }
  }
  const n = SEEDS * 2;
  times.sort((x, y) => x - y);
  const out = { wins, losses, draws, n, score: (wins + draws / 2) / n, median: times[Math.floor(n / 2)], clock: clock / n, split };
  if (tuning === TUNING) cache.set(key, out);
  return out;
}

const KINDS = ['idle', 'turtle', 'sparker', 'charger', 'balanced'];

const damageShare = (sp) => {
  const tot = sp.direct + sp.broke + sp.reflect || 1;
  return [sp.direct, sp.broke, sp.reflect].map((x) => `${(100 * x / tot).toFixed(0).padStart(3)}%`).join(' ');
};

function printTable() {
  const rows = [];
  for (let i = 0; i < KINDS.length; i++) {
    for (let j = i; j < KINDS.length; j++) {
      const r = versus(KINDS[i], KINDS[j]);
      rows.push(`${KINDS[i].padEnd(9)} vs ${KINDS[j].padEnd(9)}  win ${String(r.wins).padStart(3)}  loss ${String(r.losses).padStart(3)}  draw ${String(r.draws).padStart(3)}`
        + `  score ${(100 * r.score).toFixed(0).padStart(3)}%  median ${r.median.toFixed(1).padStart(5)} s  by clock ${(100 * r.clock).toFixed(0).padStart(3)}%`
        + `  dmg landed/ward-break/reflect ${damageShare(r.split)}`);
    }
  }
  console.log(`Bot fights (${SEEDS} seeds, both seats; score of the first bot, a draw counts half):`);
  console.log(rows.join('\n'));
}

if (TABLE) printTable();

test('bots: doing nothing never wins; idle loses to everyone who attacks', () => {
  for (const k of ['sparker', 'charger', 'balanced']) {
    const r = versus('idle', k);
    assert.equal(r.wins, 0, `idle beat ${k}`);
    assert.ok(r.losses >= r.n * 0.9, `idle only lost ${r.losses}/${r.n} to ${k}`);
  }
  const t = versus('idle', 'turtle');
  assert.equal(t.wins + t.losses, 0, 'idle against a turtle is a draw by the clock');
  assert.equal(versus('idle', 'idle').draws, 2 * SEEDS);
});

test('bots: a pure turtle never beats a balanced player', () => {
  const r = versus('turtle', 'balanced');
  assert.equal(r.wins, 0);
  assert.ok(r.losses >= r.n * 0.9, `${r.losses}/${r.n}`);
});

test('bots: balanced beats sparker and charger more often than it loses', () => {
  for (const k of ['sparker', 'charger']) {
    const r = versus('balanced', k);
    assert.ok(r.wins > r.losses, `balanced vs ${k}: ${r.wins} wins, ${r.losses} losses`);
  }
});

test('bots: balanced against balanced is an even fight that ends in a reasonable time', () => {
  const r = versus('balanced', 'balanced');
    assert.ok(r.median >= 35 && r.median <= 75, `median ${r.median} s`);
  assert.ok(r.clock <= 0.25, `${r.clock} of the fights ended by the clock`);
  assert.ok(r.score >= 0.42 && r.score <= 0.58, `score ${r.score}`);
  // the ward triangle: a ward raised in reaction to the tell is a normal block, so most damage must come from hits
  // that land or wards that break, not from reflects
  const total = r.split.direct + r.split.broke + r.split.reflect;
  assert.ok((r.split.direct + r.split.broke) / total >= 0.6, `landed + ward breaks only ${JSON.stringify(r.split)}`);
});

test('bots: mirror matches are symmetric (swapping the seats swaps the result)', () => {
  for (const [x, y] of [['sparker', 'charger'], ['balanced', 'sparker'], ['balanced', 'charger']]) {
    for (let seed = 1; seed <= 6; seed++) {
      // same bots, same human jitter per SEAT, so seat 0 <-> seat 1 must mirror the outcome exactly
      const duel = (ka, kb, hs) => {
        const d = createDuel();
        const kinds = [ka, kb];
        const humans = [createHuman(lcg(hs[0])), createHuman(lcg(hs[1]))];
        let it = ['none', 'none'];
        for (let i = 0; i < 60 * 130; i++) {
          if (i % 6 === 0) { const s = d.snapshot(); it = [intentOf(kinds[0], s, 0), intentOf(kinds[1], s, 1)]; }
          d.step(DT, humans[0].feed(DT, it[0]), humans[1].feed(DT, it[1]));
          if (d.snapshot().over) break;
        }
        return d.snapshot();
      };
      const s1 = duel(x, y, [seed, seed + 100]);
      const s2 = duel(y, x, [seed + 100, seed]);
      assert.equal(s1.winner, s2.winner === 0 ? 1 : s2.winner === 1 ? 0 : s2.winner, `${x} vs ${y} seed ${seed}`);
      assert.equal(s1.t, s2.t);
    }
  }
});

test('TUNING keeps the readability floors and the perfect window short enough that a reactive ward is a normal block', () => {
  assert.ok(TUNING.perfectWindow >= 0.35 && TUNING.perfectWindow <= 0.45);
  assert.ok(TUNING.hp >= 10 && TUNING.hp <= 14);
  assert.ok(TUNING.sparkWindup >= 0.5 && TUNING.castWindup >= 0.5);
  assert.ok(TUNING.flightTime >= 0.8);
  assert.equal(TUNING.signHold, 0.2);
  assert.equal(TUNING.wardSignHold, 0.06);
});

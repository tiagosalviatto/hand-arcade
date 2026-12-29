// Office Quizz: reading two players, the question bank, the button race, steals, the ladder and the end.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createGame, meta, TUNING } from '../src/games/quiz.js';
import { createSeats, HAND_TUNING } from '../src/games/quiz/hands.js';
import { TIERS, createDealer } from '../src/games/quiz/questions.js';
import { drawHost, drawContestant, LOOKS } from '../src/games/quiz/people.js';
import { fitText } from '../src/games/quiz/view.js';
import { createTracker } from '../src/core/tracker.js';
import { poseHand } from '../src/ui/ghost.js';
import { makeHand, emptyHand } from '../src/core/handstate.js';
import { fakeCtx, fakeG, run, runUntil, seededRng } from './helpers.mjs';

// A hand showing `shape` ('fist', 'palm', 'thumb_up' or 1..4 fingers) at x (0..1) in the picture.
function shapeOf(shape) {
  if (shape === 'thumb_down') return poseHand('thumb_up').map((p) => ({ x: p.x, y: 1 - p.y }));
  if (typeof shape === 'string') return poseHand(shape);
  const open = poseHand('palm');
  const shut = poseHand('fist');
  return shut.map((p, i) => (i >= 5 && i < 5 + shape * 4 ? open[i] : p));
}
function one(shape, x, extra = {}) {
  const pts = shapeOf(shape);
  return {
    id: 1, x, y: 0.5, handedness: 'Right', held: false, pose: shape === 'thumb_up' ? 'thumb_up' : 'none',
    landmarks: pts.map((p) => ({ x: x + (p.x - 0.5) * 0.25, y: 0.5 + (p.y - 0.5) * 0.25 })), ...extra,
  };
}
function duo(a, b, { swap = false, xa = 0.2, xb = 0.8 } = {}) {
  const hands = [];
  if (a !== null) hands.push(one(a, xa));
  if (b !== null) hands.push(one(b, xb));
  if (swap) hands.reverse();
  if (!hands.length) return emptyHand();
  return makeHand({ present: true, aspect: 1, landmarks: hands[0].landmarks, hands });
}

test('meta', () => {
  assert.equal(meta.id, 'quiz');
  assert.equal(meta.title, 'Office Quizz');
});

test('seats: the left hand is player 1 whatever the order, and shapes are read right', () => {
  for (const swap of [false, true]) {
    const s = createSeats().read(0.016, duo('fist', 'palm', { swap })).seats;
    assert.deepEqual([s[0].closed, s[0].open, s[1].closed, s[1].open], [true, false, false, true]);
  }
  for (let n = 1; n <= 4; n++) {
    const s = createSeats().read(0.016, duo(n, 'fist')).seats;
    assert.equal(s[0].value, n);
    assert.equal(s[1].value, 0, 'a fist is no answer');
  }
  assert.equal(createSeats().read(0.016, duo('palm', 'fist')).seats[0].value, 0, 'an open hand is the button, not an answer');
  assert.equal(createSeats().read(0.016, duo('thumb_up', 'fist')).seats[0].joinha, true);
});

test('seats: a lone hand goes to whoever was nearest, then to its half of the picture', () => {
  const r = createSeats();
  r.read(0.016, duo('fist', 'fist', { xa: 0.1, xb: 0.55 }));
  assert.equal(r.read(0.016, duo('palm', null, { xa: 0.45 })).seats[1].open, true, 'nearest remembered place wins');
  assert.equal(r.read(HAND_TUNING.forget + 0.1, duo('palm', null, { xa: 0.45 })).seats[0].open, true, 'forgotten: left half');
  assert.equal(createSeats().read(0.016, emptyHand()).landmarks, false);
  // the same hand detected twice is one hand
  const twice = createSeats().read(0.016, duo('palm', 'palm', { xa: 0.2, xb: 0.22 })).seats;
  assert.deepEqual([twice[0].present, twice[1].present], [true, false]);
});

test('tracker: two RIGHT hands keep their own identity through order flips, dropouts and label errors', () => {
  const tr = createTracker();
  const raw = (x, gesture, handedness = 'Right') => ({ x, y: 0.5, pinchDist: 1, gesture, handedness });
  let k = 0;
  const step = (...hands) => tr.update({ t: (k += 1) / 30, hands });
  let s;
  for (let i = 0; i < 10; i++) s = step(raw(0.2, 'Closed_Fist'), raw(0.8, 'Open_Palm'));
  const idAt = (st, x) => st.hands.find((h) => Math.abs(h.x - x) < 0.05)?.id;
  const [left, right] = [idAt(s, 0.2), idAt(s, 0.8)];
  assert.ok(left && right && left !== right);
  const check = (st, why) => { assert.equal(idAt(st, 0.2), left, why); assert.equal(idAt(st, 0.8), right, why); };
  check(step(raw(0.8, 'Open_Palm'), raw(0.2, 'Closed_Fist')), 'order flip');
  check(step(raw(0.8, 'Open_Palm')), 'the left hand dropped out');
  check(step(raw(0.8, 'Open_Palm', 'Left'), raw(0.2, 'Closed_Fist')), 'label error');
  check(step(raw(0.8, 'Open_Palm', 'Right'), raw(0.2, 'Closed_Fist', 'Left')), 'the other label error');
  assert.deepEqual(s.hands.map((h) => h.pose).sort(), ['fist', 'palm']);
});

test('question bank: four different options, no repeated question, short enough to read', () => {
  const seen = new Set();
  TIERS.forEach((tier, t) => {
    assert.ok(tier.length >= 70, `tier ${t} is good for several matches`);
    for (const q of tier) {
      assert.equal(q.length, 6, q[1]);
      assert.equal(new Set(q.slice(2)).size, 4, q[1]);
      assert.ok(!seen.has(q[1]), `repeated: ${q[1]}`);
      seen.add(q[1]);
      assert.ok(q[1].length <= 70, `${q[1].length}: ${q[1]}`);
      for (const o of q.slice(2)) assert.ok(o.length <= 26, `${o.length}: ${o}`);
    }
  });
});

test('dealer: the answer index is right, every position is used, nothing repeats before the deck ends', () => {
  const d = createDealer(seededRng(4));
  const right = new Map(TIERS[0].map((q) => [q[1], q[2]]));
  const texts = new Set();
  const spots = [0, 0, 0, 0];
  for (let i = 0; i < TIERS[0].length; i++) {
    const q = d.next(0);
    assert.equal(q.options[q.answer], right.get(q.text));
    spots[q.answer] += 1;
    texts.add(q.text);
  }
  assert.equal(texts.size, TIERS[0].length);
  assert.ok(spots.every((n) => n > 2), String(spots));
  d.next(0);  // reshuffles
});

// ---- playing
function lobby(seed = 1, opts = {}) {
  const ctx = fakeCtx({ seed, ...opts });
  const game = createGame(ctx);
  game.start();
  return { ctx, game };
}
function toAsk(seed = 1) {
  const o = lobby(seed);
  run(o.game, 0.2, duo('palm', 'palm'));
  run(o.game, TUNING.introHold + 0.1, duo('fist', 'fist'));
  runUntil(o.game, (s) => s.phase === 'ask', duo('fist', 'fist'), 10);
  return o;
}
const wrongOf = (s) => [0, 1, 2, 3].find((o) => o !== s.answer && !s.struck.includes(o) && !s.removed.includes(o));
const settle = (game) => runUntil(game, (s) => s.phase !== 'suspense', duo('fist', 'fist'), 5);
const show = (who, n) => (who ? duo('fist', n) : duo(n, 'fist'));

test('lobby: it only starts after both buttons were tested and both hands closed', () => {
  const { game } = lobby();
  run(game, 2, duo('fist', 'fist'));
  assert.equal(game.state.phase, 'intro', 'nobody tested the button');
  run(game, 0.2, duo('palm', 'fist'));
  run(game, 2, duo('fist', 'fist'));
  assert.equal(game.state.phase, 'intro', 'only one did');
  run(game, 0.2, duo('fist', 'palm'));
  run(game, 2, duo('fist', null));
  assert.equal(game.state.phase, 'intro', 'one player left');
  run(game, TUNING.introHold + 0.1, duo('fist', 'fist'));
  assert.equal(game.state.phase, 'round');
});

test('the question waits for two closed hands; the buttons wait until it can be read', () => {
  const { game } = lobby();
  run(game, 0.2, duo('palm', 'palm'));
  run(game, TUNING.introHold + 0.1, duo('fist', 'fist'));
  run(game, TUNING.roundTime + 3, duo('fist', 'palm'));
  assert.equal(game.state.phase, 'ready', 'an open hand holds the question back');
  runUntil(game, (s) => s.phase === 'read', duo('fist', 'fist'), 3);
  assert.ok(game.state.question);
  assert.equal(game.state.optionsUp, false, 'the question goes up alone');
  const alone = runUntil(game, (s) => s.optionsUp, duo('fist', 'fist'), 5);
  assert.ok(alone > TUNING.readBase && alone <= TUNING.readMax + 0.05, String(alone));
  assert.equal(game.state.phase, 'read', 'options up, buttons still dead');
  const more = runUntil(game, (s) => s.phase === 'ask', duo('fist', 'fist'), 5);
  assert.ok(Math.abs(more - TUNING.optionsTime) < 0.05);
  run(game, TUNING.buzzHold + 0.04, duo('fist', 'palm'));
  assert.deepEqual([game.state.phase, game.state.turn], ['answer', 1]);
});

test('false start: opening early never presses and blocks that button for a while', () => {
  const start = () => {
    const o = lobby();
    run(o.game, 0.2, duo('palm', 'palm'));
    run(o.game, TUNING.introHold + 0.1, duo('fist', 'fist'));
    runUntil(o.game, (s) => s.phase === 'read', duo('fist', 'fist'), 8);
    return o;
  };
  const { game, ctx } = start();
  runUntil(game, (s) => s.phase === 'ask', duo('palm', 'fist'), 8);
  assert.deepEqual(game.state.burned, [true, false]);
  assert.ok(ctx.log.sfx.includes('memo'));
  run(game, TUNING.burnTime + 1, duo('palm', 'fist'));
  assert.equal(game.state.phase, 'ask', 'a hand kept open from before never presses');
  run(game, TUNING.rearmHold + 0.05, duo('fist', 'fist'));
  run(game, 0.1, duo('palm', 'fist'));
  assert.equal(game.state.turn, 0, 'closed again, it is back in the race');
  // the clean player has the button alone meanwhile
  const b = start().game;
  run(b, 0.2, duo('palm', 'fist'));
  runUntil(b, (s) => s.phase === 'ask', duo('fist', 'fist'), 8);
  run(b, 0.2, duo('palm', 'fist'));
  assert.equal(b.state.phase, 'ask', 'still blocked');
  run(b, 0.1, duo('palm', 'palm'));
  assert.equal(b.state.turn, 1);
});

test('a held thumbs-down from either player leaves the game, from any phase; letting go cancels', () => {
  for (const who of [0, 1]) {
    for (const from of ['intro', 'ask']) {
      const { game, ctx } = from === 'ask' ? toAsk() : lobby();
      const down = who ? duo('fist', 'thumb_down') : duo('thumb_down', 'fist');
      run(game, TUNING.exitHold - 0.3, down);
      game.draw(fakeG());
      run(game, 0.1, duo('fist', 'fist'));
      run(game, TUNING.exitHold - 0.3, down);
      assert.equal(ctx.log.exits, 0, 'letting go starts over');
      run(game, 0.4, down);
      assert.ok(ctx.log.exits >= 1, `${who} ${from}`);
    }
  }
  // none of the playing signs looks like it, whatever the tilt of the hand
  for (const pose of ['fist', 'palm', 'thumb_up', 1, 2, 3, 4]) {
    for (const tilt of [-0.5, -0.25, 0, 0.25, 0.5]) {
      const h = one(pose, 0.2);
      const [cs, sn] = [Math.cos(tilt), Math.sin(tilt)];
      h.landmarks = h.landmarks.map((p) => ({ x: 0.2 + (p.x - 0.2) * cs - (p.y - 0.5) * sn, y: 0.5 + (p.x - 0.2) * sn + (p.y - 0.5) * cs }));
      const s = createSeats().read(0.016, makeHand({ present: true, aspect: 1, landmarks: h.landmarks, hands: [h] })).seats[0];
      assert.equal(s.down, false, `${pose} ${tilt}`);
    }
  }
});

test('the first hand to open wins the race; one bad frame never presses', () => {
  const { game } = toAsk();
  run(game, 1 / 60, duo('palm', 'fist'));
  run(game, 0.1, duo('fist', 'fist'));
  assert.equal(game.state.phase, 'ask');
  run(game, 2 / 60, duo('fist', 'palm'));
  run(game, 0.1, duo('palm', 'palm'));
  assert.equal(game.state.turn, 1, 'player 2 opened two frames earlier');
});

test('same-frame race: the wider hand wins, and with equal hands neither side is favoured', () => {
  const wins = [0, 0];
  for (let seed = 1; seed <= 60; seed++) {
    const { game } = toAsk(seed);
    run(game, 0.2, duo('palm', 'palm'));
    wins[game.state.turn] += 1;
  }
  assert.ok(wins[0] > 10 && wins[1] > 10, String(wins));
});

test('a hand that vanished must be seen closed again before it can press', () => {
  const { game } = toAsk();
  run(game, TUNING.disarmAfter + 0.1, duo('fist', null));
  run(game, 0.3, duo('fist', 'palm'));
  assert.equal(game.state.phase, 'ask', 'coming back already open is not a press');
  run(game, TUNING.rearmHold + 0.05, duo('fist', 'fist'));
  run(game, 0.1, duo('fist', 'palm'));
  assert.equal(game.state.turn, 1);
});

test('right answer: 1 to 4 fingers held lock it, the open hand itself answers nothing', () => {
  const { game, ctx } = toAsk();
  run(game, 1.5, duo('palm', 'fist'));
  assert.equal(game.state.phase, 'answer');
  run(game, TUNING.answerHold - 0.2, show(0, game.state.answer + 1));
  assert.equal(game.state.phase, 'answer', 'not held long enough');
  run(game, 0.3, show(0, game.state.answer + 1));
  assert.equal(game.state.phase, 'suspense');
  settle(game);
  assert.equal(game.state.phase, 'right');
  assert.deepEqual(game.state.scores, [1, 0]);
  assert.equal(game.state.stats[0].right, 1);
  for (const s of ['buzz1', 'lock', 'ding', 'fanfare', 'applause']) assert.ok(ctx.log.sfx.includes(s), s);
});

test('wrong answer passes the question on; the wrong option is dead; the steal is worth one point', () => {
  const { game } = toAsk();
  run(game, 0.1, duo('palm', 'fist'));
  const bad = wrongOf(game.state);
  run(game, TUNING.answerGuard + TUNING.answerHold + 0.1, show(0, bad + 1));
  settle(game);
  assert.equal(game.state.phase, 'wrong');
  runUntil(game, (s) => s.phase === 'answer', duo('fist', 'fist'), 5);
  assert.equal(game.state.turn, 1);
  assert.equal(game.state.stealing, true);
  run(game, 1.5, show(1, bad + 1));
  assert.equal(game.state.phase, 'answer', 'the struck option cannot be picked again');
  run(game, TUNING.answerHold + 0.1, show(1, game.state.answer + 1));
  settle(game);
  assert.deepEqual(game.state.scores, [0, 1]);
  assert.equal(game.state.stats[1].steals, 1);
});

test('silence: no press shows the answer; a press without an answer passes on; both failing ends the question', () => {
  const { game } = toAsk();
  run(game, TUNING.rounds[0].askTime + 0.1, duo('fist', 'fist'));
  assert.equal(game.state.phase, 'nobody');
  runUntil(game, (s) => s.phase === 'ask', duo('fist', 'fist'), 8);
  assert.equal(game.state.qIndex, 1);
  run(game, 0.1, duo('palm', 'fist'));
  run(game, TUNING.rounds[0].answerTime + 0.1, duo('palm', 'fist'));
  assert.equal(game.state.phase, 'wrong');
  runUntil(game, (s) => s.phase === 'nobody', duo('fist', 'fist'), 15);
  assert.deepEqual(game.state.scores, [0, 0]);
});

// Keyboard match: `plan(state)` says who presses and whether they get it right.
function playOut(game, plan, onFrame = () => {}) {
  game.key('Enter');
  const step = (s) => { run(game, s, emptyHand()); onFrame(); };
  step(0.05);
  let guard = 0;
  while (game.state.phase !== 'over') {
    assert.ok((guard += 1) < 4000, `stuck at ${JSON.stringify(game.state)}`);
    const s = game.state;
    if (s.phase === 'ask') {
      const p = plan(s);
      if (p) game.key(p.who ? 'l' : 'a');
    } else if (s.phase === 'answer') {
      const p = plan(s);
      const ok = s.stealing ? p && p.steal : p && p.right;
      game.key(String((ok ? s.answer : wrongOf(s)) + 1));
    }
    step(0.25);
  }
}

test('every question is worth the same: right +1, wrong -1, steal +1, in every block', () => {
  assert.deepEqual([TUNING.value, TUNING.penalty, TUNING.stealValue, TUNING.goal, TUNING.lead], [1, 1, 1, 10, 2]);
  for (const r of TUNING.rounds) assert.equal(r.value, undefined);
  const { game } = lobby(6);
  const moves = new Map();
  let last = [0, 0];
  playOut(game, (s) => ({ who: s.asked % 3 ? 0 : 1, right: s.asked % 4 !== 0, steal: s.asked % 8 === 0 }), () => {
    const s = game.state;
    s.scores.forEach((v, i) => { if (v !== last[i]) { const k = `${s.round}:${v - last[i]}`; moves.set(k, 1); assert.equal(Math.abs(v - last[i]), 1); } });
    last = s.scores;
  });
  assert.ok(moves.size >= 5, [...moves.keys()].join());
});

test('a sweep takes ten questions; ten steals win too, and nobody goes below zero', () => {
  const { game } = lobby(3);
  playOut(game, () => ({ who: 0, right: true }));
  assert.deepEqual([game.state.winner, game.state.scores, game.state.asked], [0, [10, 0], 10]);
  const b = lobby(5).game;
  const lows = [];
  playOut(b, (s) => { lows.push(...s.scores); return { who: 0, right: false, steal: true }; });
  assert.ok(Math.min(...lows) >= 0);
  assert.deepEqual([b.state.winner, b.state.scores[1], b.state.asked], [1, 10, 10]);
});

test('ten is not enough at 9 x 9: it takes a two-point lead', () => {
  const { game } = lobby(4);
  playOut(game, (s) => (s.asked <= 22 ? { who: s.asked % 2, right: true } : { who: 1, right: true }));
  assert.equal(game.state.winner, 1);
  assert.deepEqual(game.state.scores, [11, 13]);
});

test('an endless match ends: from the last question on, whoever leads wins', () => {
  const { game } = lobby(8);
  playOut(game, (s) => (s.asked < TUNING.maxQuestions + 2 ? null : { who: 1, right: true }));
  assert.equal(game.state.winner, 1);
  assert.equal(game.state.asked, TUNING.maxQuestions + 2);
  assert.deepEqual(game.state.scores, [0, 1]);
});

test('a match mixes subjects: never the same one twice in a row', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const d = createDealer(seededRng(seed));
    let last = '';
    const kinds = new Set();
    for (let i = 0; i < 16; i++) {
      const q = d.next(i < 5 ? 0 : i % 2 + 1);
      assert.notEqual(q.category, last);
      last = q.category;
      kinds.add(last);
    }
    assert.ok(kinds.size >= 6, String(kinds.size));
  }
});

test('music follows the phases, N turns it off, and it stops with the game', () => {
  const { game, ctx } = lobby(3);
  const calls = [];
  ctx.sfx.music = (n) => { if (calls.at(-1) !== n) calls.push(n); };
  playOut(game, () => ({ who: 0, right: true }));
  assert.deepEqual(calls.slice(0, 4), ['show', 'think', 'tense', 'think']);
  assert.equal(calls.at(-1), 'show');
  game.key('n');
  run(game, 0.05, emptyHand());
  assert.equal(calls.at(-1), null);
  game.key('n');
  run(game, 0.05, emptyHand());
  assert.equal(calls.at(-1), 'show');
  game.stop();
  assert.equal(calls.at(-1), null);
});

test('cards: a held thumbs-up leaves two options, once per match; a mistake brings them back for the rival', () => {
  const { game, ctx } = toAsk(2);
  run(game, 0.1, duo('palm', 'fist'));
  run(game, TUNING.helpGuard + TUNING.helpHold - 0.2, duo('thumb_up', 'fist'));
  assert.deepEqual(game.state.removed, [], 'not held long enough');
  const left = game.state.timeLeft;
  run(game, 0.3, duo('thumb_up', 'fist'));
  const s = game.state;
  assert.equal(s.removed.length, 2);
  assert.ok(!s.removed.includes(s.answer));
  assert.deepEqual(s.help, [false, true]);
  assert.ok(s.timeLeft > left + TUNING.helpTime - 0.5);
  assert.ok(ctx.log.sfx.includes('combo'));
  run(game, 1, show(0, s.removed[0] + 1));
  assert.equal(game.state.phase, 'answer', 'a removed option cannot be picked');
  run(game, 1.2, duo('thumb_up', 'fist'));
  assert.equal(game.state.removed.length, 2, 'only once');
  run(game, TUNING.answerHold + 0.1, show(0, wrongOf(game.state) + 1));
  settle(game);
  assert.equal(game.state.phase, 'wrong');
  runUntil(game, (x) => x.phase === 'answer', duo('fist', 'fist'), 5);
  assert.deepEqual([game.state.removed.length, game.state.struck.length], [0, 1]);
  game.key('j');
  run(game, 0.05, duo('fist', 'fist'));
  assert.equal(game.state.removed.length, 1, 'on a steal two options are left as well');
  game.draw(fakeG());
});

test('end: a held thumbs-up from either player is a rematch from zero; the exit button leaves', () => {
  const { game, ctx } = lobby(3);
  playOut(game, () => ({ who: 0, right: true }));
  run(game, TUNING.endGuard + 0.1, duo('fist', 'fist'));
  assert.equal(game.state.phase, 'over');
  run(game, TUNING.againHold + 0.1, duo('fist', 'thumb_up'));
  assert.equal(game.state.phase, 'round');
  assert.deepEqual(game.state.scores, [0, 0]);
  playOut(game, () => ({ who: 1, right: true }));
  run(game, TUNING.endGuard + 0.1, emptyHand());
  ctx.kit.forceAction('exit');
  run(game, 0.05, emptyHand());
  assert.equal(ctx.log.exits, 1);
  game.stop();
});

test('the shell ring hides while two hands play and returns for the end screen', () => {
  const { game } = toAsk();
  assert.equal(game.hideCursor, true);
  run(game, 0.1, emptyHand());
  assert.equal(game.hideCursor, false);
});

test('the view draws every phase, balanced, and never touches the game rng', () => {
  const g = fakeG();
  const { game } = lobby(9);
  const phases = new Set();
  game.draw(g);
  let i = 0;
  playOut(game, (s) => {
    i += 1;
    if (s.round === 0 && s.qIndex === 1 && s.phase === 'ask') return null;
    return { who: s.asked % 2, right: s.asked % 3 !== 0, steal: s.asked % 2 === 0 };
  }, () => { phases.add(game.state.phase); game.draw(g); });
  game.draw(g);
  assert.ok(i > 0);
  for (const p of ['round', 'ready', 'read', 'ask', 'answer', 'suspense', 'right', 'wrong', 'steal', 'nobody', 'over']) assert.ok(phases.has(p), p);
  assert.equal(g.calls.save || 0, g.calls.restore || 0);
  const quiet = () => ({ reset() {}, release() {}, toggleMusic() {}, event() {}, update() {}, draw() {} });
  const asked = (quizView) => {
    const ctx = fakeCtx({ seed: 21 });
    if (quizView) ctx.quizView = quizView;
    const gm = createGame(ctx);
    gm.start();
    const list = new Set();
    playOut(gm, (s) => { list.add(s.question); return { who: 0, right: true }; });
    return [...list];
  };
  assert.deepEqual(asked(null), asked(quiet));
});

test('the people rigs never throw and balance save/restore for any pose', () => {
  const poses = [undefined, {}, { t: 3, brow: -1, mouth: -1, open: 1, press: 1, sweat: 1, sad: 1, squash: 1, point: -1 }, { t: 9, brow: 1, mouth: 1, open: 1, eye: 0, cheer: 1, point: 1, lookX: 5, lookY: -5 }];
  for (const p of poses) {
    const g = fakeG();
    drawHost(g, 640, 720, 0.7, p);
    for (const l of LOOKS) drawContestant(g, 100, 400, 1, l, p);
    assert.equal(g.calls.save, g.calls.restore);
  }
});

test('fitText shrinks until the text fits its lines', () => {
  const g = fakeG(); // 8 px per character at any size
  assert.deepEqual(fitText(g, 'um dois tres', 1000, 40, 20, 2), { size: 40, lines: ['um dois tres'] });
  assert.equal(fitText(g, 'um dois tres quatro', 50, 40, 20, 2).size, 20);
});

test('the quiz files never read the clock or Math.random', () => {
  for (const f of ['quiz.js', 'quiz/hands.js', 'quiz/questions.js', 'quiz/people.js', 'quiz/view.js']) {
    const src = readFileSync(new URL(`../src/games/${f}`, import.meta.url), 'utf8');
    assert.ok(!/Math\.random|Date\.now|performance\.now/.test(src), f);
  }
});

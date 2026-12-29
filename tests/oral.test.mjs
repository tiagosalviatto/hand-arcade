// Chamada Oral: finger reading, question bank and the ask -> number -> thumbs-up loop.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, meta, TUNING, timeLimitFor, fullAt, reportFor } from '../src/games/oral.js';
import { readInput, readHand } from '../src/games/oral/fingers.js';
import { makeQuestion, tierFor, TIERS } from '../src/games/oral/questions.js';
import { poseHand } from '../src/ui/ghost.js';
import { makeHand, emptyHand } from '../src/core/handstate.js';
import { fakeCtx, fakeG, run, seededRng } from './helpers.mjs';

// Unit-box synthetic hands are square: aspect 1.
const lmHand = (...poses) => {
  const hands = poses.map((pose, i) => ({ id: i + 1, x: 0.5, y: 0.5, pose: pose === 'thumb_up' ? 'thumb_up' : 'none', landmarks: poseHand(pose) }));
  return makeHand({ present: true, aspect: 1, pose: hands[0].pose, landmarks: hands[0].landmarks, hands });
};

test('meta', () => {
  assert.equal(meta.id, 'oral');
  assert.equal(meta.title, 'Chamada Oral');
});

test('finger counting on the synthetic poses', () => {
  assert.equal(readHand({ landmarks: poseHand('fist') }, 1).count, 0);
  assert.equal(readHand({ landmarks: poseHand('palm') }, 1).count, 5);
  assert.equal(readHand({ landmarks: poseHand('victory') }, 1).count, 2);
  assert.equal(readHand({ landmarks: poseHand('point') }, 1).count, 1);
  assert.equal(readHand({ landmarks: null }), null);
});

test('readInput: numbers, two hands, thumbs-up', () => {
  assert.equal(readInput(emptyHand()).kind, 'none');
  assert.deepEqual([readInput(lmHand('palm')).kind, readInput(lmHand('palm')).value], ['number', 5]);
  assert.equal(readInput(lmHand('palm', 'palm')).value, 10);
  assert.equal(readInput(lmHand('palm', 'victory')).value, 7);
  assert.equal(readInput(lmHand('fist')).value, 0);
  assert.equal(readInput(lmHand('thumb_up')).kind, 'joinha');
  assert.equal(readInput(lmHand('thumb_up', 'fist')).kind, 'joinha');
  // an open hand plus a thumb is the natural six, not a confirmation
  assert.deepEqual([readInput(lmHand('palm', 'thumb_up')).kind, readInput(lmHand('palm', 'thumb_up')).value], ['number', 6]);
  // mouse: no landmarks
  assert.equal(readInput(makeHand({ present: true, pose: 'thumb_up' })).landmarks, false);
});

test('every generated question has an integer answer 0..10 and is arithmetically right', () => {
  const rng = seededRng(7);
  for (let tier = 0; tier < TIERS.length; tier++) {
    for (let i = 0; i < 400; i++) {
      const q = makeQuestion(tier, rng);
      assert.ok(Number.isInteger(q.answer) && q.answer >= 0 && q.answer <= 10, `${q.text} -> ${q.answer}`);
      assert.equal(q.tier, tier);
      // plain arithmetic expressions can be checked by evaluating them
      if (/^[\d\s+−×÷()]+$/.test(q.text)) {
        const v = Function(`return (${q.text.replace(/−/g, '-').replace(/×/g, '*').replace(/÷/g, '/')})`)();
        assert.equal(v, q.answer, q.text);
      }
      // equations in x: substitute the answer
      if (/^[\dx\s+−×÷()=]+$/.test(q.text) && q.text.includes('x') && !q.text.includes('²')) {
        const [l, r] = q.text.split('=');
        const js = (s) => s.replace(/(\d)x/g, '$1*x').replace(/(\d)\(/g, '$1*(').replace(/−/g, '-').replace(/×/g, '*').replace(/÷/g, '/');
        assert.equal(Function('x', `return (${js(l)})`)(q.answer), Function('x', `return (${js(r)})`)(q.answer), q.text);
      }
      const m = q.text.match(/^(\d+) \+ \? = (\d+)$/);
      if (m) assert.equal(+m[1] + q.answer, +m[2], q.text);
      const m2 = q.text.match(/^\? − (\d+) = (\d+)$/);
      if (m2) assert.equal(q.answer - m2[1], +m2[2], q.text);
      const m3 = q.text.match(/^(\d+) − \? = (\d+)$/);
      if (m3) assert.equal(m3[1] - q.answer, +m3[2], q.text);
    }
  }
});

test('tiers unlock gradually and the timer shrinks to a floor', () => {
  const rng = seededRng(3);
  for (let i = 0; i < 50; i++) assert.equal(tierFor(0, rng, TUNING), 0);
  let top = 0;
  for (let i = 0; i < 200; i++) top = Math.max(top, tierFor(TUNING.tierEvery * 2, rng, TUNING));
  assert.equal(top, 2);
  assert.ok(timeLimitFor(0) > timeLimitFor(5));
  assert.equal(timeLimitFor(500), TUNING.minTime);
  assert.equal(timeLimitFor(500, { extra: 2 }), TUNING.minTime + 2);
});

function begin(seed = 1) {
  const ctx = fakeCtx({ seed });
  const game = createGame(ctx);
  game.start();
  run(game, TUNING.introHold + 0.1, lmHand('thumb_up'));
  assert.equal(game.state.phase, 'ask');
  return { ctx, game };
}

// Show `value` with synthetic hands (only the values the poses can make).
const SHOW = { 0: ['fist'], 1: ['point'], 2: ['victory'], 5: ['palm'], 6: ['palm', 'point'], 7: ['palm', 'victory'], 10: ['palm', 'palm'] };

// A synthetic hand showing a number that is NOT `answer`, and that number.
const wrongShow = (answer) => (answer === 5 ? [2, lmHand('victory')] : [5, lmHand('palm')]);

test('a held number is the answer: wrong is a light warning, right ends the question', () => {
  const { game, ctx } = begin();
  const answer = game.state.answer;
  const [wv, wh] = wrongShow(answer);
  run(game, 0.2, wh);
  assert.equal(game.state.candidate, null, 'not held long enough');
  run(game, TUNING.numberHold, wh);
  assert.equal(game.state.candidate, wv);
  assert.equal(game.state.phase, 'ask', 'a wrong number does not end the question');
  assert.equal(game.state.misses, 1);
  assert.equal(game.state.lives, TUNING.lives, 'and costs no life');
  run(game, 1, wh);
  assert.equal(game.state.misses, 1, 'holding the same wrong number is one miss');
  run(game, 1, lmHand('thumb_up'));
  assert.equal(game.state.phase, 'ask', 'a thumbs-up does nothing during a question');
  game.key(answer === 10 ? 'x' : String(answer));
  run(game, 0.05, emptyHand());
  assert.equal(game.state.result, 'right');
  assert.ok(game.state.score > 0 && game.state.score <= (TUNING.basePoints + TUNING.speedPoints) * TUNING.missFactor);
  assert.ok(ctx.log.sfx.includes('miss'));
});

test('a quick pass through a fist does not register zero', () => {
  const { game } = begin();
  if (game.state.answer === 0) return;
  run(game, TUNING.numberHold + 0.1, lmHand('fist'));
  assert.equal(game.state.candidate, null);
  run(game, TUNING.zeroHold, lmHand('fist'));
  assert.equal(game.state.candidate, 0);
});

test('right answers score, only timeouts cost lives, then the game is over', () => {
  const { game, ctx } = begin(5);
  const answer = (v) => { game.key(v === 10 ? 'x' : String(v)); run(game, 0.05, emptyHand()); };
  answer(game.state.answer);
  assert.equal(game.state.result, 'right');
  assert.ok(game.state.score >= TUNING.basePoints);
  run(game, TUNING.rightTime + 0.1, emptyHand());
  assert.equal(game.state.phase, 'ask');
  assert.equal(game.state.n, 1);
  answer((game.state.answer + 1) % 11);
  assert.equal(game.state.phase, 'ask');
  assert.equal(game.state.lives, TUNING.lives);
  for (let i = 0; i < TUNING.lives; i++) {
    run(game, game.state.timeLimit + 0.1, emptyHand());
    assert.equal(game.state.result, 'timeout');
    assert.equal(game.state.lives, TUNING.lives - 1 - i);
    run(game, TUNING.wrongTime + 0.1, emptyHand());
  }
  assert.equal(game.state.phase, 'over');
  game.draw(fakeG());
  run(game, 1, emptyHand());
  ctx.kit.forceAction('again');
  run(game, 0.05, emptyHand());
  assert.equal(game.state.phase, 'intro');
  assert.equal(game.state.lives, TUNING.lives);
  game.stop();
});

test('shown with the hands: the synthetic answers go through the whole loop', () => {
  const { game } = begin(11);
  let rightCount = 0;
  for (let i = 0; i < 40 && game.state.phase !== 'over'; i++) {
    const a = game.state.answer;
    if (SHOW[a]) {
      run(game, TUNING.zeroHold + 0.1, lmHand(...SHOW[a]));
      assert.equal(game.state.result, 'right');
      rightCount += 1;
      run(game, TUNING.rightTime + 0.05, emptyHand());
    } else {
      game.key(a === 10 ? 'x' : String(a));
      run(game, TUNING.rightTime + 0.1, emptyHand());
    }
    game.draw(fakeG());
  }
  assert.ok(rightCount > 5);
  assert.equal(game.state.lives, TUNING.lives);
});

// ---- the full-dress view
import { createView } from '../src/games/oral/view.js';
import { drawBoss } from '../src/games/oral/boss.js';
import { readFileSync } from 'node:fs';

test('the boss rig never throws and balances save/restore for any pose', () => {
  const poses = [undefined, {}, { t: 3, brow: -1, mouth: -1, open: 1, red: 1, raise: 1, steam: 1, vein: 1, sweat: 1, drum: 1 },
    { t: 9, brow: 1, mouth: 1, eye: 0, point: 1, lookX: 5, lookY: -5, squash: 0.5, tilt: 0.2 }];
  for (const p of poses) {
    const g = fakeG();
    assert.doesNotThrow(() => drawBoss(g, 300, 500, 1, p));
    assert.equal(g.calls.save || 0, g.calls.restore || 0);
  }
});

test('art view: a whole game draws in every phase, balanced, and asks the same questions as the bare view', () => {
  const play = (oralView) => {
    const ctx = fakeCtx({ seed: 9 });
    if (oralView) ctx.oralView = oralView;
    const game = createGame(ctx);
    game.start();
    const asked = [];
    const phases = new Set();
    const g = fakeG();
    game.draw(g);
    run(game, TUNING.introHold + 0.1, lmHand('thumb_up'));
    for (let i = 0; i < 30 && game.state.phase !== 'over'; i++) {
      asked.push(game.state.question);
      const a = game.state.answer;
      // mostly right, a wrong number first on every fifth, a timeout now and then
      if (i % 7 === 6) run(game, game.state.timeLimit + 0.05, emptyHand());
      else {
        if (i % 5 === 4) { game.key(String((a + 1) % 10)); run(game, 0.3, emptyHand()); game.draw(g); }
        game.key(a === 10 ? 'x' : String(a)); run(game, 0.3, emptyHand());
      }
      phases.add(game.state.phase);
      game.draw(g);
      run(game, TUNING.wrongTime + 0.1, emptyHand());
      game.draw(g);
    }
    phases.add(game.state.phase);
    game.draw(g);
    assert.equal(g.calls.save || 0, g.calls.restore || 0);
    game.stop();
    return { asked, phases, sfx: ctx.log.sfx };
  };
  const art = play(createView);
  const bare = play(null);
  assert.deepEqual(art.asked, bare.asked);
  assert.ok(art.phases.has('over'));
  for (const s of ['paper', 'ding', 'miss', 'alarm', 'stamp', 'slam', 'lock']) assert.ok(art.sfx.includes(s), s);
});

test('the oral files never read the clock or Math.random', () => {
  for (const f of ['oral.js', 'oral/view.js', 'oral/boss.js', 'oral/naked.js', 'oral/fingers.js', 'oral/questions.js']) {
    const src = readFileSync(new URL(`../src/games/${f}`, import.meta.url), 'utf8');
    assert.ok(!/Math\.random|Date\.now|performance\.now/.test(src), f);
  }
});

test('report: full difficulty is the last tier plus the timer floor; the grade goes from 0 to 10', () => {
  const goal = fullAt();
  assert.ok(goal > TUNING.tierEvery * (TIERS.length - 1));
  assert.equal(timeLimitFor(goal - 1), TUNING.minTime);
  assert.ok(timeLimitFor(goal - 2) > TUNING.minTime || goal - 1 === TUNING.tierEvery * (TIERS.length - 1));
  const row = (resultado, erros = 0, nivel = 1) => ({ resultado, erros, nivel });
  assert.equal(reportFor([], 0, 0).grade, 0);
  const perfect = reportFor(Array.from({ length: goal + 3 }, () => row('right', 0, 7)), 9999, goal + 3);
  assert.equal(perfect.grade, 10);
  assert.equal(perfect.beyond, 3);
  assert.equal(perfect.tier, 7);
  const half = reportFor([...Array.from({ length: goal / 2 }, () => row('right', 1, 3)), row('timeout'), row('timeout'), row('timeout')], 500, 2);
  assert.equal(half.clean, 0);
  assert.equal(half.grade, Math.round(TUNING.gradeProgress * half.progress * 10) / 10);
  assert.ok(half.grade > 0 && half.grade < 5);
});

test('end screen: a held thumbs-up plays again', () => {
  const { game } = begin(2);
  for (let i = 0; i < TUNING.lives; i++) { run(game, game.state.timeLimit + 0.1, emptyHand()); run(game, TUNING.wrongTime + 0.1, emptyHand()); }
  assert.equal(game.state.phase, 'over');
  assert.equal(game.info.report.total, TUNING.lives);
  game.draw(fakeG());
  run(game, TUNING.endGuard + 0.1, emptyHand());
  run(game, TUNING.againHold - 0.2, lmHand('thumb_up'));
  assert.equal(game.state.phase, 'over');
  game.draw(fakeG());
  run(game, 0.3, lmHand('thumb_up'));
  assert.equal(game.state.phase, 'intro');
  assert.equal(game.state.lives, TUNING.lives);
  game.stop();
});

// Contract conformance: every registered game obeys the game interface.
import test from 'node:test';
import assert from 'node:assert/strict';
import { GAMES, findGame } from '../src/games/index.js';
import { POSES, emptyHand, makeHand } from '../src/core/handstate.js';
import { fakeCtx, fakeG, run } from './helpers.mjs';

test('handstate helpers', () => {
  const e = emptyHand();
  assert.equal(e.present, false);
  assert.deepEqual(e.hands, []);
  const h = makeHand({ present: true, x: 0.2, y: 0.8, vx: 3, vy: 4, pose: 'fist' });
  assert.equal(h.speed, 5);
  assert.equal(h.hands.length, 1);
  assert.equal(h.hands[0].pose, 'fist');
  assert.ok(POSES.includes('victory'));
});

test('registry has the games in order', () => {
  assert.deepEqual(GAMES.map((g) => g.meta.id), ['rps', 'spell', 'versus', 'slice', 'oral', 'quiz']);
  assert.equal(findGame('spell').meta.id, 'spell');
  assert.equal(findGame('nope'), null);
});

for (const mod of GAMES) {
  test(`game "${mod.meta.id}" obeys the interface`, () => {
    assert.equal(typeof mod.meta.title, 'string');
    assert.equal(typeof mod.meta.icon, 'string');
    assert.equal(typeof mod.TUNING, 'object');
    const ctx = fakeCtx();
    const game = mod.createGame(ctx);
    for (const fn of ['start', 'update', 'draw', 'stop']) assert.equal(typeof game[fn], 'function', fn);
    game.start();
    assert.equal(typeof game.state.phase, 'string');
    JSON.stringify(game.state); // must be serializable
    const g = fakeG();
    // No hand, then a present hand: neither may throw.
    run(game, 1, emptyHand());
    game.draw(g);
    run(game, 1, makeHand({ present: true, x: 0.5, y: 0.5, pose: 'palm', poseHeld: 1 }));
    game.draw(g);
    game.stop();
    game.stop(); // safe to call twice
  });
}

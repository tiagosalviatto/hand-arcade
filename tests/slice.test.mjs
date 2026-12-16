// Tests for the slicing game (Corte de Custos). See SPEC.md section 3.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import * as kit from '../src/ui/kit.js';
import { createGame, TUNING, meta, segmentHitsCircle, difficultyAt } from '../src/games/slice.js';
import { fakeCtx, fakeG, makeHand, emptyHand, seededRng } from './helpers.mjs';

TUNING.endGuard = 0; // the end-screen guard is covered by tests/review.test.mjs

const W = 1280;
const H = 720;
const DT = 1 / 60;
const SAVED = { ...TUNING };

afterEach(() => { Object.assign(TUNING, SAVED); });

function setup(ctxOpts = {}) {
  TUNING.autoSpawn = false;
  const ctx = fakeCtx({ kit, ...ctxOpts });
  const game = createGame(ctx);
  game.start();
  return { ctx, game };
}

// A fast hand (speed 3 normalized units / s) at pixel position (px, py).
function fast(px, py) {
  return makeHand({ present: true, x: px / W, y: py / H, vx: 3, vy: 0 });
}
function slow(px, py) {
  return makeHand({ present: true, x: px / W, y: py / H, vx: 0.1, vy: 0 });
}

// Feed a sequence of pixel points as consecutive fast frames.
function swipe(game, points) {
  for (const [px, py] of points) game.update(DT, fast(px, py));
}

function pinchAt(px, py) {
  return makeHand({ present: true, x: px / W, y: py / H, pinchStart: true, pinch: true });
}
function centre(b) { return [b.x + b.w / 2, b.y + b.h / 2]; }

test('meta is fixed', () => {
  assert.deepEqual(meta, { id: 'slice', title: 'Corte de Custos', icon: 'icon_slice' });
});

test('TUNING exposes the spec numbers', () => {
  assert.equal(TUNING.drawSize, 110);
  assert.equal(TUNING.hitRadius, 64);
  assert.equal(TUNING.sliceSpeed, 1.2);
  assert.equal(TUNING.maxStrikes, 3);
  assert.equal(TUNING.missCountsAsStrike, true);
  assert.equal(TUNING.comboWindow, 0.3);
  assert.equal(TUNING.rampSeconds, 90);
  assert.equal(TUNING.autoSpawn, true);
});

// ------------------------------------------------------------------ segmentHitsCircle

test('segmentHitsCircle: through the centre', () => {
  assert.equal(segmentHitsCircle(0, 0, 100, 0, 50, 0, 10), true);
});

test('segmentHitsCircle: tangent miss', () => {
  assert.equal(segmentHitsCircle(0, 11, 100, 11, 50, 0, 10), false);
  assert.equal(segmentHitsCircle(0, 9, 100, 9, 50, 0, 10), true);
});

test('segmentHitsCircle: both endpoints outside but crossing', () => {
  assert.equal(segmentHitsCircle(0, 0, 200, 0, 100, 5, 20), true);
  assert.equal(segmentHitsCircle(-50, -50, 50, 50, 0, 0, 5), true);
});

test('segmentHitsCircle: both endpoints on the same side miss', () => {
  assert.equal(segmentHitsCircle(0, 0, 40, 0, 100, 0, 20), false);
  assert.equal(segmentHitsCircle(160, 0, 300, 0, 100, 0, 20), false);
});

test('segmentHitsCircle: zero-length segment', () => {
  assert.equal(segmentHitsCircle(100, 3, 100, 3, 100, 0, 10), true);
  assert.equal(segmentHitsCircle(100, 30, 100, 30, 100, 0, 10), false);
});

// ------------------------------------------------------------------ cutting

test('a fast swipe through an item cuts it and scores', () => {
  const { ctx, game } = setup();
  game.spawn('floppy', 640, 360, 0, 0);
  swipe(game, [[500, 360], [640, 360]]);
  assert.equal(game.state.score, 1);
  assert.equal(game.state.items.length, 0);
  assert.equal(game.state.strikes, 0);
  assert.ok(ctx.log.sfx.includes('slice'));
});

test('a slow hand over an item does not cut', () => {
  const { game } = setup();
  game.spawn('floppy', 640, 360, 0, 0);
  for (let i = 0; i < 5; i++) game.update(DT, slow(500 + i * 40, 360));
  for (let i = 0; i < 5; i++) game.update(DT, slow(640, 360));
  assert.equal(game.state.score, 0);
  assert.equal(game.state.items.length, 1);
});

test('a swipe whose sample points straddle the item (neither inside) still cuts', () => {
  const { game } = setup();
  game.spawn('crt', 640, 360, 0, 0);
  // both samples are 240 px from the centre, far outside the 64 px radius
  swipe(game, [[400, 360], [880, 360]]);
  assert.equal(game.state.score, 1);
  assert.equal(game.state.items.length, 0);
});

test('a swipe that passes outside the hit radius misses', () => {
  const { game } = setup();
  game.spawn('crt', 640, 360, 0, 0);
  swipe(game, [[400, 200], [880, 200]]);
  assert.equal(game.state.score, 0);
  assert.equal(game.state.items.length, 1);
});

test('first frame of a hand cannot cut; neither can a hand that just reappeared', () => {
  const { game } = setup();
  game.spawn('mouse', 640, 360, 0, 0);
  game.update(DT, fast(640, 360)); // first frame, right on top of the item
  assert.equal(game.state.score, 0);
  game.update(DT, emptyHand()); // hand disappears: previous position is forgotten
  game.update(DT, fast(900, 360)); // reappears far away
  game.update(DT, emptyHand());
  game.update(DT, fast(640, 360)); // reappears on the item: first frame again
  assert.equal(game.state.score, 0);
  assert.equal(game.state.items.length, 1);
  game.update(DT, fast(700, 360)); // now there is a segment through the item
  assert.equal(game.state.score, 1);
});

test('two hands cut two different items in the same frame', () => {
  const { game } = setup();
  game.spawn('mouse', 300, 360, 0, 0);
  game.spawn('pager', 900, 360, 0, 0);
  const frame = (ax, bx) => makeHand({
    present: true, x: ax / W, y: 0.5, vx: 3, vy: 0,
    hands: [
      { x: ax / W, y: 0.5, vx: 3, vy: 0, speed: 3, pinch: false, pose: 'none', handedness: 'Right' },
      { x: bx / W, y: 0.5, vx: -3, vy: 0, speed: 3, pinch: false, pose: 'none', handedness: 'Left' },
    ],
  });
  game.update(DT, frame(200, 1000));
  assert.equal(game.state.score, 0);
  game.update(DT, frame(400, 800));
  assert.equal(game.state.score, 2);
  assert.equal(game.state.items.length, 0);
});

test('cutting a memo adds a strike and no score', () => {
  const { ctx, game } = setup();
  game.spawn('memo', 640, 360, 0, 0);
  swipe(game, [[500, 360], [640, 360]]);
  assert.equal(game.state.score, 0);
  assert.equal(game.state.strikes, 1);
  assert.equal(game.state.items.length, 0);
  assert.ok(ctx.log.sfx.includes('memo'));
  assert.ok(ctx.log.sfx.includes('strike'));
  assert.equal(game.state.phase, 'play');
});

test('an uncut hardware item falling out adds a strike', () => {
  const { ctx, game } = setup();
  game.spawn('stapler', 640, H + 20, 0, 0);
  for (let i = 0; i < 90; i++) game.update(DT, emptyHand());
  assert.equal(game.state.strikes, 1);
  assert.equal(game.state.items.length, 0);
  assert.ok(ctx.log.sfx.includes('miss'));
});

test('missCountsAsStrike = false: falling hardware costs nothing', () => {
  const { game } = setup();
  TUNING.missCountsAsStrike = false;
  game.spawn('stapler', 640, H + 20, 0, 0);
  for (let i = 0; i < 90; i++) game.update(DT, emptyHand());
  assert.equal(game.state.strikes, 0);
  assert.equal(game.state.items.length, 0);
});

test('an uncut memo falling out costs nothing', () => {
  const { game } = setup();
  game.spawn('memo', 640, H + 20, 0, 0);
  for (let i = 0; i < 90; i++) game.update(DT, emptyHand());
  assert.equal(game.state.strikes, 0);
  assert.equal(game.state.items.length, 0);
});

test('three strikes end the game', () => {
  const { ctx, game } = setup();
  for (let i = 0; i < 3; i++) game.spawn('mug', 300 + i * 300, H + 20, 0, 0);
  for (let i = 0; i < 90; i++) game.update(DT, emptyHand());
  assert.equal(game.state.strikes, 3);
  assert.equal(game.state.phase, 'over');
  assert.ok(ctx.log.sfx.includes('gameover'));
  // three memos in one swipe also end it
  const b = setup();
  for (let i = 0; i < 3; i++) b.game.spawn('memo', 300 + i * 300, 360, 0, 0);
  swipe(b.game, [[100, 360], [600, 360], [1100, 360]]);
  assert.equal(b.game.state.strikes, 3);
  assert.equal(b.game.state.phase, 'over');
});

test('combo: three items in one swipe give a bonus equal to the count', () => {
  const { ctx, game } = setup();
  for (let i = 0; i < 3; i++) game.spawn('floppy', 300 + i * 300, 360, 0, 0);
  swipe(game, [[100, 360], [600, 360], [1100, 360]]);
  assert.equal(game.state.score, 6); // 3 cuts + 3 bonus
  assert.ok(ctx.log.sfx.includes('combo'));
});

test('combo: two items give no bonus', () => {
  const { ctx, game } = setup();
  for (let i = 0; i < 2; i++) game.spawn('floppy', 400 + i * 300, 360, 0, 0);
  swipe(game, [[100, 360], [600, 360], [1100, 360]]);
  assert.equal(game.state.score, 2);
  assert.ok(!ctx.log.sfx.includes('combo'));
});

test('combo: cuts spread over several frames inside 0.3 s count; slower ones do not', () => {
  const a = setup();
  TUNING.gravity = 0;
  for (let i = 0; i < 3; i++) a.game.spawn('cdrom', 300 + i * 340, 360, 0, 0);
  swipe(a.game, [[100, 360], [300, 360], [640, 360], [980, 360]]); // one cut per frame
  assert.equal(a.game.state.score, 6);

  const b = setup();
  TUNING.gravity = 0;
  for (let i = 0; i < 3; i++) b.game.spawn('cdrom', 300 + i * 340, 360, 0, 0);
  const waypoints = [[100, 360], [300, 360]];
  swipe(b.game, waypoints);
  for (let i = 0; i < 30; i++) b.game.update(DT, fast(300, 60)); // 0.5 s elsewhere
  swipe(b.game, [[640, 360]]); // moving from (300,60) to (640,360) crosses the item at 640
  for (let i = 0; i < 30; i++) b.game.update(DT, fast(640, 60));
  swipe(b.game, [[980, 360]]);
  assert.equal(b.game.state.score, 3);
  assert.ok(!b.ctx.log.sfx.includes('combo'));
});

// ------------------------------------------------------------------ difficulty

test('difficultyAt at t = 0, 45, 90, 120', () => {
  const d0 = difficultyAt(0);
  assert.ok(Math.abs(d0.spawnInterval - 1.2) < 1e-9);
  assert.ok(Math.abs(d0.memoChance - 0.12) < 1e-9);
  assert.equal(d0.maxGroup, 1);

  const d45 = difficultyAt(45);
  assert.ok(Math.abs(d45.spawnInterval - 0.825) < 1e-9);
  assert.ok(Math.abs(d45.memoChance - 0.185) < 1e-9);
  assert.equal(d45.maxGroup, 2);

  const d90 = difficultyAt(90);
  assert.ok(Math.abs(d90.spawnInterval - 0.45) < 1e-9);
  assert.ok(Math.abs(d90.memoChance - 0.25) < 1e-9);
  assert.equal(d90.maxGroup, 3);

  const d120 = difficultyAt(120);
  assert.ok(Math.abs(d120.spawnInterval - 0.45) < 1e-9);
  assert.ok(Math.abs(d120.memoChance - 0.25) < 1e-9);
  assert.equal(d120.maxGroup, 3);
});

// ------------------------------------------------------------------ spawner

test('random spawner launches items from below, inside the middle 70%', () => {
  TUNING.autoSpawn = true;
  const ctx = fakeCtx({ kit, seed: 7 });
  const game = createGame(ctx);
  game.start();
  let launched = 0;
  const seen = new Set();
  let maxRise = 0;
  let minApexY = Infinity;
  for (let i = 0; i < 60 * 20; i++) {
    game.update(DT, emptyHand());
    const st = game.state;
    if (st.phase === 'over') break;
    for (const it of st.items) {
      if (it.y > H) assert.ok(it.x >= 0.15 * W - 10 && it.x <= 0.85 * W + 10, `spawn x ${it.x}`);
      minApexY = Math.min(minApexY, it.y);
      maxRise = Math.max(maxRise, H - it.y);
    }
    launched = Math.max(launched, st.items.length);
    seen.add(st.items.length);
  }
  assert.ok(launched > 0);
  // apex stays between 25% and 60% of the screen height (small tolerance for the frame step)
  assert.ok(maxRise <= 0.6 * H + 8, `rise ${maxRise}`);
  assert.ok(maxRise >= 0.25 * H - 8, `rise ${maxRise}`);
  assert.ok(minApexY > 0);
});

test('autoSpawn = false spawns nothing', () => {
  const { game } = setup();
  for (let i = 0; i < 600; i++) game.update(DT, emptyHand());
  assert.equal(game.state.items.length, 0);
});

// ------------------------------------------------------------------ end screen (real kit)

function toOver(game) {
  for (let i = 0; i < 3; i++) game.spawn('memo', 300 + i * 300, 360, 0, 0);
  swipe(game, [[100, 360], [600, 360], [1100, 360]]);
  assert.equal(game.state.phase, 'over');
}

test('end screen: score and best are shown; Jogar de novo restarts', () => {
  const { game } = setup();
  game.spawn('floppy', 640, 200, 0, 0);
  game.spawn('floppy', 800, 200, 0, 0);
  swipe(game, [[500, 200], [900, 200]]);
  const scoreBefore = game.state.score;
  assert.equal(scoreBefore, 2);
  toOver(game);
  assert.ok(game.state.best >= scoreBefore);
  const best = game.state.best;
  game.draw(fakeG()); // end screen draws with the real kit
  const [x, y] = centre(kit.END_BUTTONS.again);
  game.update(DT, pinchAt(x, y));
  const s = game.state;
  assert.equal(s.phase, 'play');
  assert.equal(s.score, 0);
  assert.equal(s.strikes, 0);
  assert.equal(s.items.length, 0);
  assert.equal(s.best, best);
});

test('end screen: Sair calls ctx.exit()', () => {
  const { ctx, game } = setup();
  toOver(game);
  assert.equal(ctx.log.exits, 0);
  const [x, y] = centre(kit.END_BUTTONS.exit);
  game.update(DT, pinchAt(x, y));
  assert.equal(ctx.log.exits, 1);
  assert.equal(game.state.phase, 'over');
});

test('end screen: a pinch elsewhere does nothing', () => {
  const { ctx, game } = setup();
  toOver(game);
  game.update(DT, pinchAt(20, 20));
  assert.equal(game.state.phase, 'over');
  assert.equal(ctx.log.exits, 0);
});

test('stop() is safe to call twice', () => {
  const { game } = setup();
  game.stop();
  game.stop();
});

// ------------------------------------------------------------------ simulation

test('2-minute simulation at 60 updates/s with draws finishes under 3 s', () => {
  TUNING.autoSpawn = true;
  const ctx = fakeCtx({ kit, rng: seededRng(42) });
  const game = createGame(ctx);
  game.start();
  const g = fakeG();
  const steps = 120 * 60;
  let restarts = 0;
  let maxItems = 0;
  const t0 = performance.now();
  for (let i = 0; i < steps; i++) {
    const t = i * DT;
    const x = 0.5 + 0.45 * Math.sin(t * 8);
    const y = 0.5 + 0.3 * Math.sin(t * 3.1);
    const vx = 0.45 * 8 * Math.cos(t * 8);
    const vy = 0.3 * 3.1 * Math.cos(t * 3.1);
    game.update(DT, makeHand({ present: true, x, y, vx, vy }));
    game.draw(g);
    const st = game.state;
    if (st.items.length > maxItems) maxItems = st.items.length;
    if (st.phase === 'over') { restarts += 1; game.start(); }
  }
  const ms = performance.now() - t0;
  console.log(`slice 2-minute simulation: ${ms.toFixed(0)} ms, restarts=${restarts}, maxItems=${maxItems}`);
  assert.ok(ms < 3000, `took ${ms} ms`);
  assert.ok(maxItems <= TUNING.maxItems);
});

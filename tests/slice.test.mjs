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

// ====================================================================== v3: fingertip blade (CONTRACTS.md section 11)

// A hand whose palm is at (palm.x, palm.y) px and whose blade (hand.point) is at (tip.x, tip.y) px.
function bladeHand({ palm, tip, active = true, speed = 3, id = 1, handedness = 'Right' }) {
  const point = { active, x: tip[0] / W, y: tip[1] / H, vx: speed, vy: 0, speed };
  return makeHand({
    present: true, x: palm[0] / W, y: palm[1] / H, vx: 0, vy: 0, speed: 0, point,
    hands: [{ id, x: palm[0] / W, y: palm[1] / H, vx: 0, vy: 0, speed: 0, pinch: false, pose: 'none', handedness, point }],
  });
}

function twoBlades(a, b) {
  const h = bladeHand(a);
  h.hands = [bladeHand(a).hands[0], bladeHand(b).hands[0]];
  return h;
}

const names = (fx, name) => fx.log.filter((e) => e[0] === name);

test('a fast hand that is not pointing (point.active false) never cuts', () => {
  const { game } = setup();
  game.spawn('floppy', 640, 360, 0, 0);
  for (const x of [300, 500, 640, 800, 1000]) {
    game.update(DT, bladeHand({ palm: [x, 360], tip: [x, 360], active: false, speed: 4 }));
  }
  assert.equal(game.state.score, 0);
  assert.equal(game.state.items.length, 1);
});

test('the cut uses point.x/y, not the hand position: blade through the item, palm elsewhere -> cut', () => {
  const { game } = setup();
  game.spawn('floppy', 640, 360, 0, 0);
  game.update(DT, bladeHand({ palm: [200, 600], tip: [440, 360] }));
  game.update(DT, bladeHand({ palm: [210, 600], tip: [840, 360] }));
  assert.equal(game.state.score, 1);
  assert.equal(game.state.items.length, 0);
});

test('the cut uses point.x/y, not the hand position: palm through the item, blade elsewhere -> no cut', () => {
  const { game } = setup();
  game.spawn('floppy', 640, 360, 0, 0);
  game.update(DT, bladeHand({ palm: [440, 360], tip: [440, 100] }));
  game.update(DT, bladeHand({ palm: [840, 360], tip: [840, 100] }));
  assert.equal(game.state.score, 0);
  assert.equal(game.state.items.length, 1);
});

test('the blade speed that must reach sliceSpeed is point.speed, not hand.speed', () => {
  const { game } = setup();
  game.spawn('floppy', 640, 360, 0, 0);
  // palm is "fast", blade is slow: no cut
  const slowBlade = (x) => {
    const h = bladeHand({ palm: [x, 360], tip: [x, 360], speed: 0.2 });
    h.hands[0].speed = 5;
    return h;
  };
  game.update(DT, slowBlade(440));
  game.update(DT, slowBlade(840));
  assert.equal(game.state.score, 0);
  // blade is fast, palm is still: cut
  game.update(DT, bladeHand({ palm: [500, 500], tip: [440, 360], speed: 3 }));
  game.update(DT, bladeHand({ palm: [500, 500], tip: [840, 360], speed: 3 }));
  assert.equal(game.state.score, 1);
});

test('the chain breaks when point.active turns off: a segment spanning the unarmed gap cuts nothing', () => {
  const a = setup();
  a.game.spawn('floppy', 640, 360, 0, 0);
  a.game.update(DT, bladeHand({ palm: [400, 360], tip: [400, 360] }));
  a.game.update(DT, bladeHand({ palm: [640, 360], tip: [640, 360], active: false }));
  a.game.update(DT, bladeHand({ palm: [880, 360], tip: [880, 360] })); // first armed sample again
  assert.equal(a.game.state.score, 0);
  assert.equal(a.game.state.items.length, 1);
  // the very next armed sample is a real segment (880 -> 900 does not touch the item)
  a.game.update(DT, bladeHand({ palm: [900, 360], tip: [900, 360] }));
  assert.equal(a.game.state.score, 0);

  // control: without the gap the same positions do cut
  const b = setup();
  b.game.spawn('floppy', 640, 360, 0, 0);
  b.game.update(DT, bladeHand({ palm: [400, 360], tip: [400, 360] }));
  b.game.update(DT, bladeHand({ palm: [880, 360], tip: [880, 360] }));
  assert.equal(b.game.state.score, 1);
});

test('two hands with different ids cut independently, and one hand disarming does not break the other', () => {
  const { game } = setup();
  game.spawn('mouse', 300, 360, 0, 0);
  game.spawn('pager', 900, 360, 0, 0);
  const A = (x, active = true) => ({ palm: [x, 600], tip: [x, 360], id: 1, active });
  const B = (x, active = true) => ({ palm: [x, 600], tip: [x, 360], id: 2, active });
  game.update(DT, twoBlades(A(200), B(1000)));
  game.update(DT, twoBlades(A(400, false), B(800))); // A disarmed (would have crossed 300), B crosses 900
  assert.equal(game.state.score, 1);
  assert.deepEqual(game.state.items.map((i) => i.kind), ['mouse']);
  game.update(DT, twoBlades(A(450), B(700))); // A is armed again: first sample, no cut
  assert.equal(game.state.score, 1);
  game.spawn('stapler', 600, 360, 0, 0);
  game.update(DT, twoBlades(A(500), B(500))); // both fine; B 700 -> 500 crosses 600
  assert.equal(game.state.score, 2);
});

test('a hand that is armed with a different id from the previous hand never joins the old chain', () => {
  const { game } = setup();
  game.spawn('floppy', 640, 360, 0, 0);
  game.update(DT, bladeHand({ palm: [400, 360], tip: [400, 360], id: 1 }));
  game.update(DT, bladeHand({ palm: [880, 360], tip: [880, 360], id: 2 })); // another hand: no segment from id 1
  assert.equal(game.state.score, 0);
});

test('a hand without point (legacy shape) falls back to the hand itself', () => {
  const { game } = setup();
  game.spawn('floppy', 640, 360, 0, 0);
  const legacy = (x) => {
    const h = makeHand({ present: true, x: x / W, y: 0.5, vx: 3 });
    h.hands = [{ id: 7, x: x / W, y: 0.5, vx: 3, vy: 0, speed: 3, pinch: false, pose: 'none', handedness: '' }];
    return h;
  };
  game.update(DT, legacy(400));
  game.update(DT, legacy(880));
  assert.equal(game.state.score, 1);
});

// ------------------------------------------------------------------ fx and juice

test('fx on a cut: debris burst in item colours along the swipe, +1 text, hit-stop on a heavy item', () => {
  const { ctx, game } = setup();
  game.spawn('crt', 640, 360, 0, 0);
  // a diagonal swipe, 45 degrees down-right
  game.update(DT, fast(540, 260));
  game.update(DT, fast(740, 460));
  assert.equal(game.state.score, 1);
  const bursts = names(ctx.fx, 'burst');
  assert.ok(bursts.length >= 2, 'debris bursts');
  const debris = bursts[0][3];
  assert.ok(debris.colors.length > 0 && debris.colors.every((c) => typeof c === 'string'));
  // debris leaves along the cut NORMAL (the halves fly apart), so its angle follows the swipe angle
  const th = Math.atan2(200, 200);
  assert.ok(Math.abs(debris.angle - (th + Math.PI / 2)) < 1e-9, `angle ${debris.angle}`);
  const texts = names(ctx.fx, 'floatText');
  assert.ok(texts.some((t) => t[3] === '+1'));
  const stops = names(ctx.fx, 'hitStop');
  assert.ok(stops.length >= 1 && stops[0][1] > 0 && stops[0][1] <= 0.12);
});

test('fx on a light item: no hit-stop; the swipe direction changes the debris direction', () => {
  const { ctx, game } = setup();
  game.spawn('floppy', 640, 360, 0, 0);
  game.update(DT, fast(500, 360));
  game.update(DT, fast(780, 360)); // horizontal
  assert.equal(names(ctx.fx, 'hitStop').length, 0);
  const a = names(ctx.fx, 'burst')[0][3].angle;
  const b2 = setup();
  b2.game.spawn('floppy', 640, 360, 0, 0);
  b2.game.update(DT, fast(640, 200));
  b2.game.update(DT, fast(640, 520)); // vertical
  const b = names(b2.ctx.fx, 'burst')[0][3].angle;
  assert.ok(Math.abs(a - b) > 1, `${a} vs ${b}`);
});

test('fx on a combo: big text, ring and a shake', () => {
  const { ctx, game } = setup();
  for (let i = 0; i < 3; i++) game.spawn('floppy', 300 + i * 300, 360, 0, 0);
  swipe(game, [[100, 360], [600, 360], [1100, 360]]);
  assert.equal(game.state.score, 6);
  assert.ok(names(ctx.fx, 'floatText').some((t) => String(t[3]).startsWith('COMBO')));
  assert.equal(names(ctx.fx, 'ring').length >= 1, true);
  assert.equal(names(ctx.fx, 'shake').length >= 1, true);
});

test('fx on a memo cut: red flash, shake, paper burst, strike text', () => {
  const { ctx, game } = setup();
  game.spawn('memo', 640, 360, 0, 0);
  swipe(game, [[500, 360], [800, 360]]);
  assert.equal(game.state.strikes, 1);
  assert.ok(names(ctx.fx, 'flash').length >= 1);
  assert.ok(names(ctx.fx, 'shake').length >= 1);
  assert.ok(names(ctx.fx, 'burst').some((b) => b[3].shape === 'paper'));
  assert.ok(names(ctx.fx, 'floatText').some((t) => t[3] === 'ADVERTÊNCIA!'));
  assert.ok(names(ctx.fx, 'hitStop').length >= 1);
});

test('fx on a miss: thud (shake + dull flash) and the strike text', () => {
  const { ctx, game } = setup();
  game.spawn('stapler', 640, H + 20, 0, 0);
  for (let i = 0; i < 90; i++) game.update(DT, emptyHand());
  assert.equal(game.state.strikes, 1);
  assert.ok(names(ctx.fx, 'shake').length >= 1);
  assert.ok(names(ctx.fx, 'floatText').some((t) => t[3] === 'ADVERTÊNCIA!'));
  assert.ok(names(ctx.fx, 'flash').length >= 1);
});

test('game over: strong shake at once, then the end screen only after the slow fall', () => {
  const calls = [];
  const spyKit = { ...kit, endScreen(...args) { calls.push('endScreen'); return kit.endScreen(...args); } };
  const { ctx, game } = setup({ kit: spyKit });
  game.spawn('mug', 640, 200, 0, 0); // survives the game over and keeps falling
  toOver(game);
  assert.equal(game.state.phase, 'over');
  const shakes = names(ctx.fx, 'shake').map((s) => s[1]);
  assert.ok(Math.max(...shakes) >= 0.9, 'strong shake');
  const g = fakeG();
  game.draw(g);
  assert.equal(calls.length, 0, 'no end screen right away');
  const y0 = game.state.items[0].y;
  for (let i = 0; i < 12; i++) game.update(DT, emptyHand()); // 0.2 s
  const y1 = game.state.items[0].y;
  assert.ok(y1 > y0, 'remaining items keep falling');
  // slow motion: a free fall of 0.2 s at full speed would be 0.5 * 1000 * 0.04 = 20 px; slow-mo is much less
  assert.ok(y1 - y0 < 12, `slow fall, moved ${y1 - y0}`);
  assert.equal(game.state.score, 0);
  for (let i = 0; i < 60; i++) game.update(DT, emptyHand());
  game.draw(g);
  assert.equal(calls.length, 1, 'end screen after the delay');
});

test('cosmetic randomness never touches ctx.rng: cuts, effects and draws do not consume it', () => {
  let calls = 0;
  const base = seededRng(5);
  const rng = () => { calls += 1; return base(); };
  const { ctx, game } = setup({ rng });
  for (const k of ['crt', 'mug', 'memo', 'cdrom', 'keyboard']) game.spawn(k, 300 + calls * 0, 360, 0, 0);
  const afterSpawn = calls;
  const g = fakeG();
  for (let x = 0; x < 1280; x += 40) {
    game.update(DT, fast(x, 360));
    game.draw(g);
  }
  assert.ok(game.state.score > 0 || game.state.strikes > 0);
  assert.equal(calls, afterSpawn);
  assert.ok(ctx.fx.log.length > 0);
});

test('update(0, hand) changes nothing: no cut, no state change, no effect', () => {
  const { ctx, game } = setup();
  game.spawn('crt', 640, 360, 0, 0);
  game.update(DT, bladeHand({ palm: [400, 360], tip: [400, 360] }));
  const before = JSON.stringify(game.state);
  const fxBefore = ctx.fx.log.length;
  game.update(0, bladeHand({ palm: [880, 360], tip: [880, 360] })); // would cut if the step counted
  game.update(0, emptyHand());
  assert.equal(JSON.stringify(game.state), before);
  assert.equal(ctx.fx.log.length, fxBefore);
  // and the chain is intact: the next real step still cuts
  game.update(DT, bladeHand({ palm: [880, 360], tip: [880, 360] }));
  assert.equal(game.state.score, 1);
  // non-finite dt is ignored too
  game.update(NaN, emptyHand());
  game.update(-1, emptyHand());
});

// ------------------------------------------------------------------ teaching the gesture

function ghostSpy() {
  const log = { draws: [], poses: [] };
  const pts = Array.from({ length: 21 }, (_, i) => ({ x: i, y: i }));
  return {
    log,
    ghost: {
      draw(g, p, opts) { log.draws.push(opts); },
      poseHand(pose) { log.poses.push(pose); return pts; },
      placeHand(p) { return p; },
      layer: null,
    },
  };
}

test('start hint: the pointing hand outline with index/middle highlighted, gone after the first cut', () => {
  const spy = ghostSpy();
  const { ctx, game } = setup();
  ctx.ghost = spy.ghost; // the game reads ctx.ghost when it is created, so build a fresh one
  TUNING.autoSpawn = false;
  const game2 = createGame(ctx);
  game2.start();
  const g = fakeG();
  game2.update(DT, emptyHand());
  game2.draw(g);
  assert.ok(spy.log.draws.length >= 1, 'hint draws an outline');
  assert.ok(spy.log.draws.every((o) => Array.isArray(o.highlight) && o.highlight.includes('index')));
  assert.ok(spy.log.poses.every((p) => p === 'point' || p === 'victory'));
  // first successful cut -> the hint fades out
  game2.spawn('floppy', 640, 360, 0, 0);
  game2.update(DT, bladeHand({ palm: [400, 360], tip: [400, 360] }));
  game2.update(DT, bladeHand({ palm: [880, 360], tip: [880, 360] }));
  assert.equal(game2.state.score, 1);
  for (let i = 0; i < 60; i++) game2.update(DT, emptyHand());
  spy.log.draws.length = 0;
  game2.draw(g);
  assert.equal(spy.log.draws.length, 0, 'hint is gone');
  void game;
});

test('start hint also goes away on its own after hintSeconds', () => {
  const spy = ghostSpy();
  TUNING.autoSpawn = false;
  const ctx = fakeCtx({ kit });
  ctx.ghost = spy.ghost;
  const game = createGame(ctx);
  game.start();
  const g = fakeG();
  for (let i = 0; i < 60 * (TUNING.hintSeconds + 1); i++) game.update(DT, emptyHand());
  spy.log.draws.length = 0;
  game.draw(g);
  assert.equal(spy.log.draws.length, 0);
});

test('swiping fast with an unarmed hand more than once shows the "feche a mão e aponte" hint', () => {
  const texts = [];
  const spyKit = { ...kit, text(g, s, ...rest) { texts.push(String(s)); return kit.text(g, s, ...rest); } };
  const { game } = setup({ kit: spyKit });
  const g = fakeG();
  const unarmed = (x, sp) => bladeHand({ palm: [x, 360], tip: [x, 360], active: false, speed: sp });
  const swipeUnarmed = () => {
    game.update(DT, unarmed(300, 3));
    game.update(DT, unarmed(600, 3));
    for (let i = 0; i < 6; i++) game.update(DT, unarmed(600, 0)); // slow down again between swipes
  };
  const hasHint = () => { texts.length = 0; game.draw(g); return texts.some((t) => t.includes('Feche a mão e aponte')); };
  // wait until the start hint is not what we are looking at: the unarmed hint is its own panel
  swipeUnarmed();
  assert.equal(hasHint(), false, 'one swipe is not enough');
  swipeUnarmed();
  assert.equal(hasHint(), true, 'second swipe shows the hint');
  for (let i = 0; i < 60 * 4; i++) game.update(DT, unarmed(600, 0));
  assert.equal(hasHint(), false, 'and it goes away');
});

test('an armed blade does not trigger the unarmed hint', () => {
  const texts = [];
  const spyKit = { ...kit, text(g, s, ...rest) { texts.push(String(s)); return kit.text(g, s, ...rest); } };
  const { game } = setup({ kit: spyKit });
  for (let i = 0; i < 6; i++) { game.update(DT, fast(300, 360)); game.update(DT, fast(600, 360)); }
  texts.length = 0;
  game.draw(fakeG());
  assert.ok(!texts.some((t) => t.includes('Feche a mão')));
});

// ------------------------------------------------------------------ drawing robustness

test('the office is cached in offscreen canvases once, then only blitted', () => {
  const made = [];
  globalThis.OffscreenCanvas = class {
    constructor(w, h) { this.width = w; this.height = h; this.g = fakeG(); made.push(this); }
    getContext() { return this.g; }
  };
  try {
    const { game } = setup();
    const g = fakeG();
    game.draw(g);
    assert.equal(made.length, 4, 'four cached layers');
    const painted = made.map((c) => Object.values(c.g.calls).reduce((a, b) => a + b, 0));
    assert.ok(painted.every((n) => n > 5));
    const fills0 = g.calls.fillRect || 0;
    for (let i = 0; i < 10; i++) game.draw(g);
    assert.equal(made.length, 4, 'no new canvases');
    assert.ok(g.calls.drawImage >= 4 * 11, `blits ${g.calls.drawImage}`);
    const painted2 = made.map((c) => Object.values(c.g.calls).reduce((a, b) => a + b, 0));
    assert.deepEqual(painted2, painted, 'layers are not repainted');
    assert.ok((g.calls.fillRect || 0) - fills0 < 10 * 120, 'few live fills per frame');
  } finally {
    delete globalThis.OffscreenCanvas;
  }
});

test('drawing in every situation never throws against fakeG', () => {
  const { game } = setup();
  const g = fakeG();
  game.draw(g); // empty
  game.spawn('crt', 640, 360, 0, 0);
  game.spawn('mug', 400, 360, 0, 0);
  game.spawn('memo', 900, 360, 0, 0);
  game.update(DT, twoBlades({ palm: [300, 360], tip: [300, 360], id: 1 }, { palm: [1000, 360], tip: [1000, 360], id: 2, active: false }));
  game.draw(g);
  game.update(DT, twoBlades({ palm: [700, 360], tip: [700, 360], id: 1 }, { palm: [1100, 360], tip: [1100, 360], id: 2, active: false }));
  for (let i = 0; i < 20; i++) { game.draw(g); game.update(DT, emptyHand()); }
  toOver(game);
  for (let i = 0; i < 120; i++) { game.update(DT, emptyHand()); game.draw(g); }
  game.stop();
});

test('2-minute simulation with an intermittently armed hand and draws finishes under 3 s', () => {
  TUNING.autoSpawn = true;
  const ctx = fakeCtx({ kit, rng: seededRng(7) });
  const game = createGame(ctx);
  game.start();
  const g = fakeG();
  let restarts = 0;
  const t0 = performance.now();
  for (let i = 0; i < 120 * 60; i++) {
    const t = i * DT;
    const x = 0.5 + 0.45 * Math.sin(t * 7);
    const y = 0.5 + 0.3 * Math.sin(t * 2.7);
    const speed = Math.hypot(0.45 * 7 * Math.cos(t * 7), 0.3 * 2.7 * Math.cos(t * 2.7));
    const active = Math.floor(t) % 3 !== 2;
    const dt = i % 97 === 0 ? 0 : DT; // sprinkle some hit-stop frames
    game.update(dt, makeHand({
      present: true, x: x + 0.1, y: y + 0.2, point: { active, x, y, vx: speed, vy: 0, speed },
      hands: [{ id: 1, x: x + 0.1, y: y + 0.2, vx: 0, vy: 0, speed: 0, pinch: false, pose: 'point', handedness: 'Right', point: { active, x, y, vx: speed, vy: 0, speed } }],
    }));
    game.draw(g);
    if (game.state.phase === 'over' && i % 200 === 0) { restarts += 1; game.start(); }
  }
  const ms = performance.now() - t0;
  console.log(`slice armed/unarmed simulation: ${ms.toFixed(0)} ms, restarts=${restarts}`);
  assert.ok(ms < 3000, `took ${ms} ms`);
});

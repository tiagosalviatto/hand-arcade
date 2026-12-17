// Tests for the slicing game (Corte de Custos). See SPEC.md sections 3, 5.1 and 5.2.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import * as kit from '../src/ui/kit.js';
import {
  createGame, TUNING, meta, segmentHitsCircle, difficultyAt, paceAt, realSeconds, spawnIntervalAt, pickSide, launchFor, topGravity, SKIP_BTN, TEXT,
} from '../src/games/slice.js';
import { fakeCtx, fakeG, makeHand, emptyHand, seededRng } from './helpers.mjs';

TUNING.endGuard = 0; // the end-screen guard is covered by tests/review.test.mjs

const W = 1280;
const H = 720;
const DT = 1 / 60;
const SAVED = { ...TUNING };

afterEach(() => { Object.assign(TUNING, SAVED); });

// Starts a game and skips the tutorial (the first start() opens it; see the tutorial tests below).
function begin(game) {
  game.start();
  game.skipTutorial();
  assert.equal(game.state.phase, 'play');
  return game;
}

function setup(ctxOpts = {}) {
  TUNING.autoSpawn = false;
  const ctx = fakeCtx({ kit, ...ctxOpts });
  const game = createGame(ctx);
  begin(game);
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
  assert.equal(TUNING.drawSize, 150);
  assert.equal(TUNING.hitRadius, 84);
  assert.equal(TUNING.sliceSpeed, 1.2);
  assert.equal(TUNING.maxStrikes, 3);
  assert.equal(TUNING.missCountsAsStrike, true);
  assert.equal(TUNING.comboWindow, 0.3);
  assert.equal(TUNING.rampSeconds, 90);
  assert.equal(TUNING.autoSpawn, true);
  assert.equal(TUNING.bottomChance, 0.6);
  assert.equal(TUNING.maxSameSide, 3);
  assert.equal(TUNING.paceStart, 0.75);
  assert.equal(TUNING.paceEnd, 1);
  assert.equal(TUNING.paceRampSeconds, 60);
  assert.equal(TUNING.apexMin, 0.12);
  assert.equal(TUNING.apexMax, 0.4);
  assert.equal(TUNING.tutorialHold, 0.6);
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
  // both samples are 240 px from the centre, far outside the 84 px radius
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
  assert.ok(Math.abs(d0.spawnInterval - 1.7) < 1e-9);
  assert.ok(Math.abs(d0.memoChance - 0.12) < 1e-9);
  assert.equal(d0.maxGroup, 1);

  const d45 = difficultyAt(45);
  assert.ok(Math.abs(d45.spawnInterval - 1.15) < 1e-9);
  assert.ok(Math.abs(d45.memoChance - 0.185) < 1e-9);
  assert.equal(d45.maxGroup, 2);

  const d90 = difficultyAt(90);
  assert.ok(Math.abs(d90.spawnInterval - 0.6) < 1e-9);
  assert.ok(Math.abs(d90.memoChance - 0.25) < 1e-9);
  assert.equal(d90.maxGroup, 3);

  const d120 = difficultyAt(120);
  assert.ok(Math.abs(d120.spawnInterval - 0.6) < 1e-9);
  assert.ok(Math.abs(d120.memoChance - 0.25) < 1e-9);
  assert.equal(d120.maxGroup, 3);
});

// ------------------------------------------------------------------ spawner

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
  begin(game);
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

test('play has no start hint any more: a fresh game draws no demo outline (the tutorial teaches the gesture)', () => {
  const spy = ghostSpy();
  TUNING.autoSpawn = false;
  const ctx = fakeCtx({ kit });
  ctx.ghost = spy.ghost;
  const game = createGame(ctx);
  begin(game);
  const g = fakeG();
  for (let i = 0; i < 30; i++) game.update(DT, emptyHand());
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
  begin(game);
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

// ====================================================================== v5: slicing v3 (SPEC.md section 5.2)

const mapItems = (game) => game.state.items.map((it) => ({ ...it }));

test('paceAt at 0 / 30 / 60 / 120 s: 0.75 -> 1.0 linearly, then constant', () => {
  assert.ok(Math.abs(paceAt(0) - 0.75) < 1e-12);
  assert.ok(Math.abs(paceAt(30) - 0.875) < 1e-12);
  assert.ok(Math.abs(paceAt(60) - 1) < 1e-12);
  assert.ok(Math.abs(paceAt(120) - 1) < 1e-12);
  assert.ok(Math.abs(paceAt(-5) - 0.75) < 1e-12);
});

test('spawnIntervalAt at 0 / 45 / 90 / 120 s: 1.7 -> 0.6', () => {
  assert.ok(Math.abs(spawnIntervalAt(0) - 1.7) < 1e-12);
  assert.ok(Math.abs(spawnIntervalAt(45) - 1.15) < 1e-12);
  assert.ok(Math.abs(spawnIntervalAt(90) - 0.6) < 1e-12);
  assert.ok(Math.abs(spawnIntervalAt(120) - 0.6) < 1e-12);
});

test('realSeconds integrates the pace in closed form', () => {
  for (const t0 of [0, 20, 59, 61]) {
    for (const nominal of [0.5, 2.7, 9]) {
      const tau = realSeconds(t0, nominal);
      let acc = 0;
      const n = 20000;
      for (let i = 0; i < n; i++) acc += paceAt(t0 + ((i + 0.5) * tau) / n) * (tau / n);
      assert.ok(Math.abs(acc - nominal) < 1e-4, `t0=${t0} nominal=${nominal}: integral ${acc}`);
    }
  }
});

test('pickSide: 60% bottom, never a fourth in a row from the same side', () => {
  assert.equal(pickSide(0.1, null, 0), 'bottom');
  assert.equal(pickSide(0.59, null, 0), 'bottom');
  assert.equal(pickSide(0.61, null, 0), 'top');
  assert.equal(pickSide(0.1, 'bottom', 2), 'bottom');
  assert.equal(pickSide(0.1, 'bottom', 3), 'top');
  assert.equal(pickSide(0.9, 'top', 3), 'bottom');
  assert.equal(pickSide(0.9, 'bottom', 3), 'top');
});

test('launchFor: bottom launches reach the wanted apex (12-40% from the top) and stay on screen >= 3.2 s at t = 0', () => {
  const rng = seededRng(3);
  let minAir = Infinity;
  for (let i = 0; i < 2000; i++) {
    const L = launchFor('bottom', rng, 0);
    assert.equal(L.side, 'bottom');
    assert.ok(L.apexY >= 0.12 * H - 1e-9 && L.apexY <= 0.4 * H + 1e-9, `apex ${L.apexY}`);
    assert.ok(L.y > H && L.vy < 0);
    // closed form: the apex of y(t) = y0 + vy t + g t^2 / 2 is where vy + g t = 0
    const tApex = -L.vy / L.g;
    const apex = L.y + L.vy * tApex + 0.5 * L.g * tApex * tApex;
    assert.ok(Math.abs(apex - L.apexY) < 1e-6);
    assert.ok(L.x >= 0.1 * W - 1e-9 && L.x <= 0.9 * W + 1e-9, `x ${L.x}`);
    assert.ok(L.realAir >= 3.2, `bottom item on screen ${L.realAir} s at t = 0`);
    minAir = Math.min(minAir, L.realAir);
  }
  assert.ok(minAir < 4.2, 'the guarantee is a floor, not a constant');
  // at t = 60 the world runs at full speed: the same launch takes less real time but is still on screen > 2.5 s
  const L60 = launchFor('bottom', seededRng(3), 60);
  assert.ok(Math.abs(L60.realAir - L60.air) < 1e-9);
  assert.ok(L60.air > 2.5);
});

test('launchFor: top launches start above the screen, move down slowly and need >= 3.0 s to cross at t = 0', () => {
  const rng = seededRng(4);
  for (let i = 0; i < 2000; i++) {
    const L = launchFor('top', rng, 0);
    assert.equal(L.side, 'top');
    assert.equal(L.y, -TUNING.spawnMargin);
    assert.ok(L.vy >= TUNING.topSpeedMin - 1e-9 && L.vy <= TUNING.topSpeedMax + 1e-9, `initial speed ${L.vy}`);
    assert.ok(L.g > 0);
    assert.ok(L.realAir >= 3.0, `top item crosses in ${L.realAir} s at t = 0`);
    // closed form check: integrate y(t) and measure the time the centre spends inside 0 <= y <= H
    let t = 0;
    let inside = 0;
    for (; t < 10; t += 0.002) {
      const y = L.y + L.vy * t + 0.5 * L.g * t * t;
      if (y >= 0 && y <= H) inside += 0.002;
      if (y > H) break;
    }
    if (i < 50) assert.ok(Math.abs(inside - L.air) < 0.01, `crossing ${inside} vs ${L.air}`);
  }
  assert.ok(topGravity(90, 2.8) > 0);
});

test('launchFor: sideways drift never carries an item off the left/right edge while it is in play', () => {
  const rng = seededRng(5);
  for (const time of [0, 45]) {
    for (const side of ['bottom', 'top']) {
      for (let i = 0; i < 1500; i++) {
        const L = launchFor(side, rng, time);
        assert.ok(Math.abs(L.vx) <= TUNING.driftMax + 1e-9);
        for (const f of [0, 0.25, 0.5, 0.75, 1]) {
          const x = L.x + L.vx * L.exitAfter * f;
          assert.ok(x >= TUNING.driftEdge - 1e-6 && x <= W - TUNING.driftEdge + 1e-6, `${side} x=${x}`);
        }
      }
    }
  }
});

test('launchFor: items that would hide behind the score panel / strike cards use the HUD-safe band', () => {
  const rng = seededRng(6);
  for (let i = 0; i < 1500; i++) {
    const t = launchFor('top', rng, 0);
    assert.ok(t.x >= TUNING.hudSafeX0 - 1e-9 && t.x <= TUNING.hudSafeX1 + 1e-9);
    const b = launchFor('bottom', rng, 0);
    if (b.apexY < TUNING.hudClearY) assert.ok(b.x >= TUNING.hudSafeX0 - 1e-9 && b.x <= TUNING.hudSafeX1 + 1e-9);
  }
});

function fastSpawner(extra = {}) {
  Object.assign(TUNING, {
    autoSpawn: true, spawnIntervalStart: 0.1, spawnIntervalEnd: 0.1, maxItems: 5000, missCountsAsStrike: false,
    firstSpawnDelay: 0.05, ...extra,
  });
}

test('both sides occur and never more than 3 in a row over 300 spawns (seeded rng, real game)', () => {
  fastSpawner();
  const game = createGame(fakeCtx({ kit, rng: seededRng(11) }));
  begin(game);
  const order = [];
  const seen = new Set();
  for (let i = 0; i < 60 * 80 && order.length < 300; i++) {
    game.update(DT, emptyHand());
    for (const it of game.state.items) if (!seen.has(it.id)) { seen.add(it.id); order.push(it.from); }
  }
  assert.ok(order.length >= 300, `only ${order.length} spawns`);
  assert.equal(order[0], 'bottom');
  const bottoms = order.filter((f) => f === 'bottom').length;
  assert.ok(bottoms > 0.45 * order.length && bottoms < 0.75 * order.length, `bottom share ${bottoms / order.length}`);
  assert.ok(order.includes('top'));
  let run = 1;
  let longest = 1;
  for (let i = 1; i < order.length; i++) {
    run = order[i] === order[i - 1] ? run + 1 : 1;
    longest = Math.max(longest, run);
  }
  assert.ok(longest <= 3, `a run of ${longest} from the same side`);
});

test('first spawn rule: one item, from the bottom, at least 1.0 s after play starts (several seeds)', () => {
  for (let seed = 1; seed <= 25; seed++) {
    TUNING.autoSpawn = true;
    const game = createGame(fakeCtx({ kit, rng: seededRng(seed) }));
    begin(game);
    let n = 0;
    while (game.state.items.length === 0 && n++ < 600) game.update(DT, emptyHand());
    const st = game.state;
    assert.ok(st.time >= 1.0, `seed ${seed}: first item at ${st.time}`);
    assert.equal(st.items.length, 1);
    assert.equal(st.items[0].from, 'bottom');
    assert.ok(st.items[0].y > H, 'it starts below the bottom edge');
    // and the next spawn is not instantaneous either
    for (let i = 0; i < 30; i++) game.update(DT, emptyHand());
    assert.ok(game.state.items.length <= 2);
  }
});

// Follows one item through a real game and measures what the player would see.
function trackItem(game, id, maxSeconds = 20) {
  let minY = Infinity;
  let onScreen = 0;
  let lastY = null;
  let from = null;
  let seen = false;
  for (let i = 0; i < maxSeconds * 60; i++) {
    game.update(DT, emptyHand());
    const it = game.state.items.find((x) => x.id === id);
    if (!it) { if (seen) break; continue; }
    seen = true;
    from = it.from;
    lastY = it.y;
    minY = Math.min(minY, it.y);
    if (it.y >= 0 && it.y <= H) onScreen += DT;
  }
  return { minY, onScreen, lastY, from, seen };
}

test('a bottom item: apex 12-40% from the top, on screen >= 3.2 s at t = 0, leaves through the bottom (simulated)', () => {
  for (let seed = 1; seed <= 12; seed++) {
    Object.assign(TUNING, { autoSpawn: true, memoChanceStart: 0, memoChanceEnd: 0, missCountsAsStrike: false });
    const game = createGame(fakeCtx({ kit, rng: seededRng(seed) }));
    begin(game);
    const r = trackItem(game, 1);
    assert.equal(r.from, 'bottom');
    assert.ok(r.minY / H >= 0.12 - 0.01 && r.minY / H <= 0.4 + 0.01, `seed ${seed}: apex at ${(r.minY / H * 100).toFixed(1)}% from the top`);
    assert.ok(r.onScreen >= 3.2, `seed ${seed}: on screen ${r.onScreen.toFixed(2)} s`);
    assert.ok(r.lastY > H, 'it leaves through the bottom');
  }
});

test('a top item: >= 3.0 s to cross at t = 0 and it leaves through the bottom (simulated)', () => {
  for (let seed = 1; seed <= 8; seed++) {
    Object.assign(TUNING, {
      autoSpawn: true, memoChanceStart: 0, memoChanceEnd: 0, missCountsAsStrike: false, bottomChance: 0,
      spawnIntervalStart: 0.3, spawnIntervalEnd: 0.3, firstSpawnDelay: 0.05,
    });
    const game = createGame(fakeCtx({ kit, rng: seededRng(seed) }));
    begin(game);
    // id 1 is the forced-bottom first item; id 2 is the first top item
    for (let i = 0; i < 60 && game.state.items.length < 2; i++) game.update(DT, emptyHand());
    const second = game.state.items.find((it) => it.id === 2);
    assert.ok(second, 'a second item');
    assert.equal(second.from, 'top');
    assert.ok(second.y <= -TUNING.spawnMargin + 40, `starts above the top edge: y = ${second.y}`);
    let onScreen = 0;
    let lastY = second.y;
    for (let i = 0; i < 60 * 12; i++) {
      game.update(DT, emptyHand());
      const it = game.state.items.find((x) => x.id === 2);
      if (!it) break;
      lastY = it.y;
      if (it.y >= 0 && it.y <= H) onScreen += DT;
    }
    assert.ok(onScreen >= 3.0, `seed ${seed}: crossing took ${onScreen.toFixed(2)} s`);
    assert.ok(lastY > H, 'it leaves through the bottom');
  }
});

test('items drift sideways but never leave through the left or right edge (40 s simulation)', () => {
  Object.assign(TUNING, { autoSpawn: true, missCountsAsStrike: false, spawnIntervalStart: 0.4, spawnIntervalEnd: 0.4 });
  const game = createGame(fakeCtx({ kit, rng: seededRng(21) }));
  begin(game);
  let checked = 0;
  for (let i = 0; i < 60 * 40; i++) {
    game.update(DT, emptyHand());
    for (const it of game.state.items) {
      if (it.y >= 0 && it.y <= H) {
        checked += 1;
        assert.ok(it.x > 0 && it.x < W, `${it.from} item at x = ${it.x}`);
      }
    }
  }
  assert.ok(checked > 1000);
});

test('pace scales the motion of items (not the input): slower at t = 0, full speed from t = 60', () => {
  TUNING.gravity = 0;
  const a = setup();
  const it0 = a.game.spawn('floppy', 640, 600, 0, -100);
  const y0 = it0.y;
  for (let i = 0; i < 60; i++) a.game.update(DT, emptyHand()); // 1 s at t = 0..1
  const moved0 = y0 - a.game.state.items[0].y;
  assert.ok(moved0 > 74.5 && moved0 < 76, `moved ${moved0} px in the first second`);

  const b = setup();
  for (let i = 0; i < 60 * 61; i++) b.game.update(DT, emptyHand());
  const it1 = b.game.spawn('floppy', 640, 600, 0, -100);
  const y1 = it1.y;
  for (let i = 0; i < 60; i++) b.game.update(DT, emptyHand());
  const moved1 = y1 - b.game.state.items[0].y;
  assert.ok(Math.abs(moved1 - 100) < 0.01, `moved ${moved1} px in a second at full pace`);
});

test('the spawn timer runs in real time, whatever the pace: the first item comes at firstSpawnDelay', () => {
  TUNING.autoSpawn = true;
  const game = createGame(fakeCtx({ kit, rng: seededRng(2) }));
  begin(game);
  let t = 0;
  while (game.state.items.length === 0 && t < 5) { game.update(DT, emptyHand()); t += DT; }
  assert.ok(Math.abs(t - TUNING.firstSpawnDelay) < 2 * DT, `first spawn at ${t}`);
});

test('hit radius 84 cuts where 64 would not', () => {
  const { game } = setup();
  game.spawn('floppy', 640, 360, 0, 0);
  // the segment passes 75 px above the centre: outside 64, inside 84
  game.update(DT, fast(400, 285));
  game.update(DT, fast(880, 285));
  assert.equal(game.state.score, 1);
  const b = setup();
  b.game.spawn('floppy', 640, 360, 0, 0);
  b.game.update(DT, fast(400, 265)); // 95 px: outside
  b.game.update(DT, fast(880, 265));
  assert.equal(b.game.state.score, 0);
});

test('a top item is not a miss before it enters the screen, and a miss when it leaves uncut', () => {
  const { ctx, game } = setup();
  game.spawn('mug', 640, -260, 0, 40, 'top');
  assert.equal(game.state.items[0].from, 'top');
  let strikesBeforeEntry = 0;
  for (let i = 0; i < 60 * 1.2; i++) {
    game.update(DT, emptyHand());
    if (game.state.items[0] && game.state.items[0].y < -TUNING.drawSize / 2) strikesBeforeEntry = Math.max(strikesBeforeEntry, game.state.strikes);
  }
  assert.equal(strikesBeforeEntry, 0);
  assert.equal(game.state.strikes, 0);
  assert.equal(game.state.items.length, 1);
  for (let i = 0; i < 60 * 12 && game.state.items.length > 0; i++) game.update(DT, emptyHand());
  assert.equal(game.state.items.length, 0);
  assert.equal(game.state.strikes, 1);
  assert.ok(ctx.log.sfx.includes('miss'));
});

test('an item that was never on screen disappears without a strike; an uncut top memo leaving costs nothing', () => {
  const { game } = setup();
  game.spawn('mug', 640, H + 400, 0, 0); // far below the screen, never visible
  for (let i = 0; i < 60 * 3; i++) game.update(DT, emptyHand());
  assert.equal(game.state.items.length, 0);
  assert.equal(game.state.strikes, 0);
  game.spawn('memo', 640, -200, 0, 40, 'top');
  for (let i = 0; i < 60 * 12; i++) game.update(DT, emptyHand());
  assert.equal(game.state.items.length, 0);
  assert.equal(game.state.strikes, 0);
});

test('items are drawn at 150 px, halves included, and halves of a downward-moving item fly apart', () => {
  const sizes = [];
  const art = { draw(g, name, x, y, size) { sizes.push([name, size]); } };
  const { game } = setup({ art });
  const g = fakeG();
  game.spawn('crt', 640, 360, 0, 260); // falling
  game.draw(g);
  assert.deepEqual(sizes.filter(([n]) => n === 'crt'), [['crt', 150]]);
  // swipe upward through it: the cut direction comes from the blade segment, not from the item's motion
  game.update(DT, fast(640, 600));
  game.update(DT, fast(640, 300));
  assert.equal(game.state.score, 1);
  sizes.length = 0;
  game.draw(g);
  const crt = sizes.filter(([n]) => n === 'crt');
  assert.equal(crt.length, 2, 'two halves');
  assert.ok(crt.every(([, sz]) => sz === 150));
  for (let i = 0; i < 20; i++) game.update(DT, emptyHand());
  game.draw(g); // halves keep falling without errors
});

test('the memo ring follows the (larger) hit radius', () => {
  const arcs = [];
  const g = fakeG();
  const spyG = new Proxy(g, {
    get(t, p) {
      if (p === 'arc') return (...a) => { arcs.push(a); };
      return t[p];
    },
  });
  const { game } = setup();
  game.spawn('memo', 640, 360, 0, 0);
  game.draw(spyG);
  assert.ok(arcs.some((a) => a[0] === 640 && a[1] === 360 && a[2] === TUNING.hitRadius), 'memo ring uses the hit radius');
});

test('swiping hard with the blade through items from the top of the screen works the same as from below', () => {
  const { game } = setup();
  TUNING.gravity = 0;
  game.spawn('mouse', 500, 80, 0, 0, 'top');
  game.update(DT, fast(300, 80));
  game.update(DT, fast(700, 80));
  assert.equal(game.state.score, 1);
});

// ====================================================================== v5: tutorial (SPEC.md section 5.1)

function tutorialGame(ctxOpts = {}) {
  const ctx = fakeCtx({ kit, ...ctxOpts });
  if (ctxOpts.ghost) ctx.ghost = ctxOpts.ghost;   // fakeCtx has its own; tests may swap in a spy
  const game = createGame(ctx);
  game.start();
  return { ctx, game };
}

const armedAt = (x, y, speed = 0) => bladeHand({ palm: [x, y + 220], tip: [x, y], active: true, speed });
const unarmedAt = (x, y) => bladeHand({ palm: [x, y + 220], tip: [x, y], active: false, speed: 0 });

function holdFor(game, seconds, hand) {
  for (let i = 0; i < Math.round(seconds * 60); i++) game.update(DT, hand);
}

// Brings a fresh tutorial to the given step by doing what it asks.
function toStep(game, step) {
  if (step >= 1) holdFor(game, TUNING.tutorialHold + 0.1, armedAt(100, 600));
  if (step >= 2) {
    game.update(DT, emptyHand());
    swipe(game, [[420, 360], [880, 360]]);
    game.update(DT, emptyHand());
  }
  assert.equal(game.state.tutorialStep, step);
}

test('tutorial: the first start() opens it, a later start() skips it, state.tutorialStep is -1 outside', () => {
  const { game } = tutorialGame();
  assert.equal(game.state.phase, 'tutorial');
  assert.equal(game.state.tutorialStep, 0);
  game.start();
  assert.equal(game.state.phase, 'play');
  assert.equal(game.state.tutorialStep, -1);
  game.start();
  assert.equal(game.state.phase, 'play');
});

test('tutorial step 0: needs an armed blade held for 0.6 s; an unarmed hand and interruptions do not count', () => {
  const { game } = tutorialGame();
  holdFor(game, 2, unarmedAt(640, 400));
  assert.equal(game.state.tutorialStep, 0);
  holdFor(game, 0.45, armedAt(640, 400));
  assert.equal(game.state.tutorialStep, 0);
  game.update(DT, unarmedAt(640, 400)); // interrupted: the hold starts over
  holdFor(game, 0.45, armedAt(640, 400));
  assert.equal(game.state.tutorialStep, 0);
  holdFor(game, 0.3, armedAt(640, 400));
  assert.equal(game.state.tutorialStep, 1);
  assert.equal(game.state.phase, 'tutorial');
});

test('tutorial step 1: a practice item floats in the middle; only a real cut moves on; no gravity', () => {
  const { ctx, game } = tutorialGame();
  toStep(game, 1);
  const items = mapItems(game);
  assert.equal(items.length, 1);
  assert.ok(Math.abs(items[0].x - W / 2) < 1 && Math.abs(items[0].y - H / 2) <= TUNING.practiceBob + 0.5);
  holdFor(game, 4, armedAt(100, 600)); // armed hand, far away, slow: nothing happens, the item does not fall
  assert.equal(game.state.tutorialStep, 1);
  assert.equal(game.state.items.length, 1);
  assert.ok(Math.abs(game.state.items[0].y - H / 2) <= TUNING.practiceBob + 0.5);
  // a slow hand over it does not cut
  game.update(DT, emptyHand());
  for (let i = 0; i < 8; i++) game.update(DT, bladeHand({ palm: [500 + i * 20, 500], tip: [500 + i * 20, 360], speed: 0.1 }));
  assert.equal(game.state.tutorialStep, 1);
  // an unarmed hand swiping fast does not cut either
  game.update(DT, emptyHand());
  game.update(DT, bladeHand({ palm: [420, 500], tip: [420, 360], active: false, speed: 4 }));
  game.update(DT, bladeHand({ palm: [880, 500], tip: [880, 360], active: false, speed: 4 }));
  assert.equal(game.state.tutorialStep, 1);
  // the normal cut rule does
  game.update(DT, emptyHand());
  swipe(game, [[420, 360], [880, 360]]);
  assert.equal(game.state.tutorialStep, 2);
  assert.equal(game.state.score, 0, 'nothing counts in the tutorial');
  assert.ok(ctx.log.sfx.includes('slice'));
});

test('tutorial step 2: cutting the floating memo shows "Era um comunicado!" and gives no strike; then the game starts clean', () => {
  const { ctx, game } = tutorialGame();
  toStep(game, 2);
  const memo = game.state.items.find((it) => it.kind === 'memo');
  assert.ok(memo, 'a memo floats by');
  game.update(DT, emptyHand());
  swipe(game, [[100, 340], [450, 340], [800, 340], [1150, 340]]);
  assert.equal(game.state.strikes, 0);
  assert.equal(game.state.score, 0);
  assert.equal(game.state.phase, 'tutorial');
  assert.ok(ctx.log.sfx.includes('memo'));
  assert.ok(!ctx.log.sfx.includes('strike'));
  assert.ok(!ctx.log.sfx.includes('gameover'));
  assert.ok(names(ctx.fx, 'floatText').some((t) => t[3] === 'Era um comunicado!'));
  assert.ok(!names(ctx.fx, 'floatText').some((t) => t[3] === 'ADVERTÊNCIA!'));
  assert.equal(names(ctx.fx, 'flash').length, 0, 'no red flash');
  game.draw(fakeG()); // the message is on screen
  holdFor(game, TUNING.tutorialOutro + 0.2, emptyHand());
  const st = game.state;
  assert.equal(st.phase, 'play');
  assert.equal(st.tutorialStep, -1);
  assert.equal(st.score, 0);
  assert.equal(st.strikes, 0);
  assert.ok(st.time < 0.3, `play time ${st.time}`);
  assert.equal(st.items.length, 0);
  assert.ok(ctx.log.sfx.includes('go'));
});

test('tutorial step 2: a memo that floats by uncut ends the step after 3 s; no strike either', () => {
  const { game } = tutorialGame();
  toStep(game, 2);
  holdFor(game, TUNING.tutorialMemoSeconds - 0.3, armedAt(100, 600));
  assert.equal(game.state.tutorialStep, 2);
  assert.equal(game.state.items.length, 1);
  holdFor(game, 0.5, armedAt(100, 600));
  assert.equal(game.state.phase, 'tutorial'); // the closing message
  assert.equal(game.state.items.length, 0);
  holdFor(game, TUNING.tutorialOutro + 0.2, armedAt(100, 600));
  assert.equal(game.state.phase, 'play');
  assert.equal(game.state.strikes, 0);
});

test('skipTutorial() from every step starts a clean game; so does the Pular pinch', () => {
  for (const step of [0, 1, 2]) {
    const { game } = tutorialGame();
    toStep(game, step);
    game.skipTutorial();
    const st = game.state;
    assert.equal(st.phase, 'play');
    assert.equal(st.tutorialStep, -1);
    assert.equal(st.score, 0);
    assert.equal(st.strikes, 0);
    assert.equal(st.items.length, 0);
    assert.equal(st.time, 0);
  }
  for (const step of [0, 1, 2]) {
    const { ctx, game } = tutorialGame();
    toStep(game, step);
    const [x, y] = centre(SKIP_BTN);
    game.update(DT, pinchAt(20, 20)); // elsewhere: nothing
    assert.equal(game.state.phase, 'tutorial');
    game.update(DT, pinchAt(x, y));
    assert.equal(game.state.phase, 'play');
    assert.ok(ctx.log.sfx.includes('click'));
  }
});

test('skipTutorial() outside the tutorial does nothing; before the first start() it consumes the tutorial', () => {
  const { game } = setup();
  game.spawn('mug', 640, 360, 0, 0);
  game.skipTutorial();
  assert.equal(game.state.phase, 'play');
  assert.equal(game.state.items.length, 1);
  TUNING.autoSpawn = false;
  const g2 = createGame(fakeCtx({ kit }));
  g2.skipTutorial();
  g2.start();
  assert.equal(g2.state.phase, 'play');
});

test('"Jogar de novo" does not show the tutorial again', () => {
  const { game } = tutorialGame();
  game.skipTutorial();
  toOver(game);
  const [x, y] = centre(kit.END_BUTTONS.again);
  game.update(DT, pinchAt(x, y));
  assert.equal(game.state.phase, 'play');
  assert.equal(game.state.tutorialStep, -1);
});

test('tutorial: ctx.rng() is never consumed (tutorial, cuts, skipping, drawing)', () => {
  let calls = 0;
  const base = seededRng(5);
  const rng = () => { calls += 1; return base(); };
  TUNING.autoSpawn = true;
  const { game } = tutorialGame({ rng });
  const g = fakeG();
  const frame = (h) => { game.update(DT, h); game.draw(g); };
  for (let i = 0; i < 120; i++) frame(unarmedAt(640, 400));
  for (let i = 0; i < 50; i++) frame(armedAt(100, 600));
  frame(emptyHand());
  for (const [x, y] of [[420, 360], [880, 360]]) frame(fast(x, y));
  frame(emptyHand());
  for (const [x, y] of [[100, 340], [450, 340], [800, 340], [1150, 340]]) frame(fast(x, y));
  assert.equal(game.state.tutorialStep, 2);
  for (let i = 0; i < 60 * 6 && game.state.phase === 'tutorial'; i++) frame(armedAt(100, 600));
  assert.equal(game.state.phase, 'play');
  assert.equal(calls, 0, 'the tutorial must not consume ctx.rng');
  assert.equal(game.state.items.length, 0, 'and it never spawns by itself');
});

test('tutorial: update(0, hand) changes nothing', () => {
  const { ctx, game } = tutorialGame();
  toStep(game, 1);
  const before = JSON.stringify(game.state);
  const fxBefore = ctx.fx.log.length;
  game.update(0, armedAt(640, 360));
  game.update(0, emptyHand());
  game.update(NaN, armedAt(640, 360));
  assert.equal(JSON.stringify(game.state), before);
  assert.equal(ctx.fx.log.length, fxBefore);
});

test('tutorial draws in every step against fakeG: sign outline (index/middle highlighted), Pular button, hold bar', () => {
  const spy = ghostSpy();
  const labels = [];
  const bars = [];
  const texts = [];
  const spyKit = {
    ...kit,
    text(g, str, ...rest) { texts.push(String(str)); return kit.text(g, str, ...rest); },
    button(g, x, y, w, h, label, o) { labels.push(label); return kit.button(g, x, y, w, h, label, o); },
    bar(g, x, y, w, h, frac, o) { bars.push(frac); return kit.bar(g, x, y, w, h, frac, o); },
  };
  const { game } = tutorialGame({ kit: spyKit, ghost: spy.ghost });
  const g = fakeG();
  const drawAll = (hand) => { game.update(DT, hand); game.draw(g); };
  drawAll(emptyHand()); // step 0, no hand
  holdFor(game, 0.3, armedAt(640, 400));
  drawAll(armedAt(640, 400));
  assert.ok(bars.some((f) => f > 0 && f < 1), 'hold progress');
  assert.ok(spy.log.draws.length >= 1, 'outline of the sign');
  assert.ok(spy.log.draws.every((o) => Array.isArray(o.highlight) && o.highlight.includes('index')));
  assert.ok(spy.log.poses.every((p) => p === 'point' || p === 'victory'));
  assert.ok(labels.includes('Pular'));
  holdFor(game, 0.5, armedAt(640, 400));
  assert.equal(game.state.tutorialStep, 1);
  texts.length = 0;
  drawAll(unarmedAt(640, 400));
  assert.ok(texts.includes(TEXT.stepDone), 'the "Muito bem!" message is drawn between steps');
  assert.ok(texts.includes(TEXT.steps[0].head) === false && texts.includes(TEXT.steps[1].head));
  game.update(DT, emptyHand());
  swipe(game, [[420, 360], [880, 360]]);
  assert.equal(game.state.tutorialStep, 2);
  drawAll(armedAt(100, 600));
  game.update(DT, emptyHand());
  swipe(game, [[100, 340], [450, 340], [800, 340], [1150, 340]]);
  texts.length = 0;
  drawAll(emptyHand());
  assert.ok(texts.includes(TEXT.memoCutNote), 'the no-strike note is drawn in the panel');
  for (let i = 0; i < 90; i++) drawAll(emptyHand());
  assert.equal(game.state.phase, 'play');
  drawAll(emptyHand());
});

test('tutorial shows the live blade marker like in play, and the shell outline is on while learning', () => {
  const modes = [];
  const layer = { setMode(m) { modes.push(m); }, show() {} };
  const ctx = fakeCtx({ kit });
  ctx.ghost = { ...ctx.ghost, layer };
  const game2 = createGame(ctx);
  game2.start();
  assert.equal(modes[modes.length - 1], 'always');
  const g = fakeG();
  game2.update(DT, emptyHand());
  game2.draw(g);
  const arcs0 = g.calls.arc || 0;
  game2.update(DT, armedAt(640, 300));
  game2.draw(g);
  assert.ok((g.calls.arc || 0) > arcs0 + 2, 'the marker circles are drawn at the fingertip');
  game2.skipTutorial();
  assert.equal(modes[modes.length - 1], 'auto');
  game2.start();
  game2.stop();
  assert.equal(modes[modes.length - 1], 'auto');
});

// ------------------------------------------------------------------ how much of the screen is used

test('items use the whole screen: a good share of their on-screen time is spent in each third (120 s simulation)', () => {
  Object.assign(TUNING, { autoSpawn: true, missCountsAsStrike: false });
  const game = createGame(fakeCtx({ kit, rng: seededRng(99) }));
  begin(game);
  const thirds = [0, 0, 0];
  const bySide = { top: 0, bottom: 0 };
  for (let i = 0; i < 60 * 120; i++) {
    game.update(DT, emptyHand());
    for (const it of game.state.items) {
      if (it.y < 0 || it.y > H) continue;
      thirds[Math.min(2, Math.floor((it.y / H) * 3))] += 1;
      bySide[it.from] += 1;
    }
  }
  const total = thirds[0] + thirds[1] + thirds[2];
  const share = thirds.map((n) => n / total);
  console.log(`slice screen use: top third ${(share[0] * 100).toFixed(0)}%, middle ${(share[1] * 100).toFixed(0)}%, bottom ${(share[2] * 100).toFixed(0)}%`);
  assert.ok(share.every((s) => s > 0.2), `shares ${share.map((x) => x.toFixed(2))}`);
  assert.ok(bySide.top > 0 && bySide.bottom > 0);
});

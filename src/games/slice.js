// Corte de Custos (slice): endless swipe-to-cut arcade game. See SPEC.md sections 3, 5.1 and 5.2 and
// CONTRACTS.md sections 11-12. Office hardware is thrown up from the bottom or dropped from the top of the
// screen; cut it with the FINGERTIP (index finger, or index + middle together, rest of the hand closed).
// Cutting a manager's memo, or letting hardware fall out of the bottom of the screen, earns an
// "advertencia"; three end the game. The first start() of a game instance opens a three-step tutorial.
//
// Layout: this file holds rules and state; slice/scene.js (cached office), slice/effects.js (debris and
// friends), slice/blade.js (trail and fingertip marker), slice/hud.js (HUD, stamp, tutorial panel, hints)
// and slice/text.js (Portuguese strings) draw. Visual reference: proposta/mock/slice.js.
//
// Physics (SPEC.md 5.2): every launch is derived in closed form from the WANTED apex height (bottom items)
// or crossing time (top items) and gravity, so the air-time guarantees hold by construction. The "pace"
// factor scales item motion (position integration) only; the spawn timer and the input run in real time.

import { createScene } from './slice/scene.js';
import { createEffects, KIND_COLORS, REF_SIZE } from './slice/effects.js';
import { createBlade } from './slice/blade.js';
import { createHud } from './slice/hud.js';
import { TEXT } from './slice/text.js';
import { TAU, clamp, lerp, seg, approach, createCosmeticRng } from './slice/util.js';

export const meta = { id: 'slice', title: 'Corte de Custos', icon: 'icon_slice' };

export { TEXT };

export const TUNING = {
  // item size and hit area (pixels)
  drawSize: 150,           // (was 110)
  hitRadius: 84,           // deliberately generous (was 64)
  // slicing (the blade is hand.point: the fingertip of a pointing hand)
  sliceSpeed: 1.2,         // normalized units / second of the blade; slower never cuts
  maxSegment: 560,         // px; a longer one-frame jump is a tracking glitch and never cuts
  comboWindow: 0.3,        // seconds
  comboMinCount: 3,        // cuts inside the window that trigger the bonus (bonus = count)
  // physics, in WORLD units (the pace factor below slows the whole world down at the start)
  gravity: 480,            // px / s^2 for bottom items and for cut halves
  spawnMargin: 110,        // items spawn this far outside the screen edge (a rotated 150 px sprite is ~106 px from its centre at most)
  spawnXMin: 0.10,         // spawn x range as screen fractions (middle 80%)
  spawnXMax: 0.90,
  bottomChance: 0.6,       // 60% of the items come from the bottom, 40% from the top
  maxSameSide: 3,          // never more than this many in a row from the same side
  apexMin: 0.12,           // bottom items: apex height as a fraction of the screen height measured from the TOP
  apexMax: 0.40,
  topSpeedMin: 60,         // top items: small initial downward speed, px / s
  topSpeedMax: 120,
  topCrossMin: 2.55,       // top items: wanted world time to cross the screen (centre from y = 0 to y = H), seconds;
  topCrossMax: 3.05,       //   their own gravity is derived from it (closed form), so the speed is gentle and steady
  driftMax: 110,           // max sideways speed at launch, px / s (also limited so the item never leaves the sides)
  driftEdge: 60,           // while in play an item centre stays at least this far inside the left/right edges
  hudSafeX0: 350,          // items that would sit behind the score panel / strike cards (top items, high apex items)
  hudSafeX1: 880,          //   spawn inside this band, and drift inside [hudDriftX0, hudDriftX1]
  hudClearY: 190,          // a bottom item whose apex is higher than this (px from the top) uses the HUD-safe band
  hudDriftX0: 300,
  hudDriftX1: 980,
  rotSpeedMax: 1.6,        // max rotation speed, rad / s (world units)
  halfSpeed: 190,          // speed of cut halves along the cut normal, px / s
  halfSpin: 2.5,           // extra spin of cut halves, rad / s
  // pace: world speed factor for item motion, slower at the beginning (SPEC.md 5.2)
  paceStart: 0.75,         // at t = 0
  paceEnd: 1.0,            // from t = paceRampSeconds on
  paceRampSeconds: 60,
  // spawning and difficulty ramp
  autoSpawn: true,         // read at update time; tests switch it off
  firstSpawnDelay: 1.2,    // seconds before the first spawn (always one item, from the bottom)
  spawnIntervalStart: 1.7, // seconds between spawns at t = 0 (real time)
  spawnIntervalEnd: 0.6,   // seconds between spawns at t = rampSeconds
  memoChanceStart: 0.12,
  memoChanceEnd: 0.25,
  rampSeconds: 90,
  group2At: 30,            // from this time spawns may come in groups of up to 2
  group3At: 60,            // from this time groups of up to 3
  // rules
  maxStrikes: 3,
  missCountsAsStrike: true,
  endGuard: 0.9,           // s after game over before the end-screen buttons accept a pinch
  // tutorial (SPEC.md 5.1)
  tutorialHold: 0.6,       // step 0: seconds the blade must stay armed
  tutorialMemoSeconds: 3,  // step 2: how long the memo floats by
  tutorialOutro: 1.3,      // seconds of the closing message before the game starts
  tutorialNotice: 0.8,     // seconds of the "Muito bem!" message between steps
  practiceBob: 12,         // px, gentle bob of the floating practice items
  practiceBobSpeed: 2.2,   // rad / s
  // caps
  maxItems: 40,
  maxHalves: 80,
  maxTrailPoints: 32,      // total; split evenly between the two hands
  // presentation
  trailLife: 0.22,         // seconds a blade trail point stays visible
  floatTextLife: 0.8,
  overDelay: 0.8,          // s of slow-motion fall after the last strike before the end screen shows
  overSlow: 0.3,           // time scale of items and halves while the game is over
  managerSpeed: 1.5,       // manager peeking animation speed, strikes per second
  unarmedSwipes: 2,        // fast swipes with a hand that is not pointing before the hint shows
  unarmedWindow: 6,        // s: those swipes must fall inside this window
  unarmedHintSeconds: 2.8,
  unarmedHintCooldown: 8,
  // hit-stop (seconds) per cut item kind; heavier things stop the world a little longer
  hitStop: { floppy: 0, mouse: 0, pager: 0, mug: 0.03, cdrom: 0.03, stapler: 0.04, keyboard: 0.04, crt: 0.05 },
  memoHitStop: 0.08,
};

const HARDWARE = ['floppy', 'crt', 'mouse', 'pager', 'stapler', 'cdrom', 'keyboard', 'mug'];
const MAX_HANDS = 2;
const SCREEN_W = 1280;
const SCREEN_H = 720;
const DESK_TOP = 650;
const EPS = 1e-9;

// The tutorial's "Pular" button (pinch). Same place as in the spell duel.
export const SKIP_BTN = { x: 1040, y: 616, w: 200, h: 64 };

// Best score of this session (module level on purpose; no storage).
let best = 0;

// True if segment A-B passes within r of C (endpoints may both be outside the circle).
export function segmentHitsCircle(ax, ay, bx, by, cx, cy, r) {
  const dx = bx - ax;
  const dy = by - ay;
  const l2 = dx * dx + dy * dy;
  let t = 0;
  if (l2 > 0) {
    t = ((cx - ax) * dx + (cy - ay) * dy) / l2;
    if (t < 0) t = 0;
    else if (t > 1) t = 1;
  }
  const px = ax + t * dx - cx;
  const py = ay + t * dy - cy;
  return px * px + py * py <= r * r;
}

// World speed factor at `time` seconds of play: paceStart -> paceEnd linearly over paceRampSeconds, then constant.
export function paceAt(time) {
  const T = TUNING;
  const u = T.paceRampSeconds > 0 ? clamp(time / T.paceRampSeconds, 0, 1) : 1;
  return T.paceStart + (T.paceEnd - T.paceStart) * u;
}

// Real seconds an item needs to live through `nominal` world seconds when it starts at play time `time`
// (the integral of paceAt is solved in closed form: linear ramp, then constant).
export function realSeconds(time, nominal) {
  const T = TUNING;
  let t = Math.max(0, time);
  let rest = Math.max(0, nominal);
  let tau = 0;
  const R = T.paceRampSeconds;
  const k = R > 0 ? (T.paceEnd - T.paceStart) / R : 0;
  if (t < R && k !== 0) {
    const p0 = paceAt(t);
    const span = R - t;
    const avail = p0 * span + 0.5 * k * span * span;
    if (rest <= avail) return (-p0 + Math.sqrt(Math.max(0, p0 * p0 + 2 * k * rest))) / k;
    tau += span;
    rest -= avail;
    t = R;
  }
  return tau + rest / paceAt(t);
}

// Difficulty at `t` seconds of play time.
export function difficultyAt(t) {
  const T = TUNING;
  const u = Math.max(0, Math.min(1, t / T.rampSeconds));
  return {
    spawnInterval: T.spawnIntervalStart + (T.spawnIntervalEnd - T.spawnIntervalStart) * u,
    memoChance: T.memoChanceStart + (T.memoChanceEnd - T.memoChanceStart) * u,
    maxGroup: t >= T.group3At ? 3 : t >= T.group2At ? 2 : 1,
  };
}

// Seconds between spawns at `t` seconds of play time (real time; the pace does not touch it).
export function spawnIntervalAt(t) {
  return difficultyAt(t).spawnInterval;
}

// Which side the next item comes from. r in [0, 1) is one rng() draw; `lastSide` / `run` describe the items
// spawned so far (run = how many in a row came from lastSide). Never more than maxSameSide in a row.
export function pickSide(r, lastSide, run) {
  const T = TUNING;
  let side = r < T.bottomChance ? 'bottom' : 'top';
  if (side === lastSide && run >= T.maxSameSide) side = side === 'bottom' ? 'top' : 'bottom';
  return side;
}

// Gravity of a top item so that its centre needs `cross` world seconds to travel from y = 0 to y = H,
// starting at y = -spawnMargin with the downward speed v0 (closed form of d = v_e * t + g * t^2 / 2 with
// v_e^2 = v0^2 + 2 g margin). The smaller root keeps the speed at the top edge positive.
export function topGravity(v0, cross, margin = TUNING.spawnMargin) {
  const a = (cross * cross) / 4;
  const b = -(SCREEN_H + 2 * margin);
  const c = (SCREEN_H / cross) * (SCREEN_H / cross) - v0 * v0;
  const disc = b * b - 4 * a * c;
  if (!(disc >= 0)) return 0;
  return (-b - Math.sqrt(disc)) / (2 * a);
}

// The launch of one item from `side`, derived from the wanted apex (bottom) or crossing time (top).
// rng draws, in order: bottom = apex, x, drift, spin; top = x, speed, crossing time, drift, spin.
// `time` (play time) only feeds the real-seconds estimates. Returns world-unit velocities:
//   { side, x, y, vx, vy, g, vr, apexY, air, exitAfter, realAir }
//   air       = world seconds the item centre is on screen (0 <= y <= H)
//   exitAfter = world seconds from the spawn until it leaves through the bottom
//   realAir   = air converted to real seconds with the pace at `time` (what the player experiences)
export function launchFor(side, rng, time = 0) {
  const T = TUNING;
  const M = T.spawnMargin;
  const H = SCREEN_H;
  const W = SCREEN_W;
  const G = Math.max(1, T.gravity);
  let x;
  let y;
  let vy;
  let g;
  let apexY = null;
  let air;
  let exitAfter;
  let win0 = T.driftEdge;
  let win1 = W - T.driftEdge;
  if (side === 'top') {
    x = lerp(T.hudSafeX0, T.hudSafeX1, rng());
    const v0 = lerp(T.topSpeedMin, T.topSpeedMax, rng());
    air = lerp(T.topCrossMin, T.topCrossMax, rng());
    g = topGravity(v0, air, M);
    y = -M;
    vy = v0;
    exitAfter = g > 0 ? (-v0 + Math.sqrt(v0 * v0 + 2 * g * (H + 2 * M))) / g : (H + 2 * M) / Math.max(1, v0);
    win0 = T.hudDriftX0;
    win1 = T.hudDriftX1;
  } else {
    side = 'bottom';
    apexY = lerp(T.apexMin, T.apexMax, rng()) * H;
    const high = apexY < T.hudClearY;
    const u = rng();
    x = high ? lerp(T.hudSafeX0, T.hudSafeX1, u) : W * lerp(T.spawnXMin, T.spawnXMax, u);
    if (high) { win0 = T.hudDriftX0; win1 = T.hudDriftX1; }
    g = G;
    y = H + M;
    const rise = y - apexY;
    vy = -Math.sqrt(2 * g * rise);
    exitAfter = 2 * Math.sqrt((2 * rise) / g);
    air = 2 * Math.sqrt((2 * (H - apexY)) / g);
  }
  // sideways drift: bounded so the centre stays inside [win0, win1] until the item has left the screen
  const lo = Math.max(-T.driftMax, (win0 - x) / exitAfter);
  const hi = Math.min(T.driftMax, (win1 - x) / exitAfter);
  const vx = lo + (hi - lo) * rng();
  const vr = (rng() * 2 - 1) * T.rotSpeedMax;
  return { side, x, y, vx, vy, g, vr, apexY, air, exitAfter, realAir: realSeconds(time, air) };
}

const NOOP_FX = {
  burst() {}, ring() {}, flash() {}, shake() {}, hitStop() {}, floatText() {},
};

export function createGame(ctx) {
  const { W, H } = ctx;
  const fx = ctx.fx || NOOP_FX;
  const kit = ctx.kit;

  const rngFx = createCosmeticRng(0x51ce);   // cosmetic randomness only; ctx.rng() is for spawning
  const scene = createScene();
  const effects = createEffects(rngFx, TUNING.drawSize / REF_SIZE);
  const blade = createBlade({ maxPoints: TUNING.maxTrailPoints, trailLife: TUNING.trailLife });
  const hud = createHud({ kit, art: ctx.art, ghost: ctx.ghost });

  let phase = 'play';     // 'tutorial' | 'play' | 'over'
  let started = false;    // the first start() opens the tutorial; every later one goes straight to play
  let score = 0;
  let strikes = 0;
  let time = 0;           // play time (drives difficulty and pace)
  let animT = 0;          // animation time (runs also while over and in the tutorial)
  let spawnTimer = 0;
  let spawnedAny = false;
  let lastSide = null;
  let sideRun = 0;
  let lastHand = null;
  let overTime = 0;
  let nextId = 1;
  let items = [];
  let halves = [];
  const recentCuts = [];

  // tutorial state
  let tutorialStep = -1;
  let tutT = 0;           // seconds in the current step
  let tutHold = 0;        // step 0: how long the blade has been armed
  let tutPending = null;  // 'practice' | 'memo': a tutorial item was cut this frame
  let tutNotice = '';
  let tutNoticeColor = '#7dffa0';
  let tutNoticeAge = 99;
  let tutNoticeLeft = 0;
  let tutOutro = -1;      // > 0 while the closing message runs
  let armedFrame = false; // some hand has an armed blade this frame

  // presentation state (all ages in seconds, advanced from dt)
  const strikeAge = [99, 99, 99];
  let scoreAge = 99;
  let comboN = 0;
  let comboAge = 99;
  let bannerN = 0;
  let bannerAge = 99;
  let stampN = 0;
  let stampAge = 99;
  let managerM = 0;
  let parX = 0;
  let parTarget = 0;
  let unarmedCount = 0;
  let unarmedTimer = 0;
  let unarmedCool = 0;
  let unarmedAge = 99;
  let lastCutX = W / 2;
  let lastCutY = H / 2;

  // Per hand SLOT (a hand keeps its slot while it stays tracked; keyed by hand.id, not array index:
  // the order of `hands` can change between frames, and mixing two hands' samples would cut phantom lines).
  const slotId = [null, null];
  const slotAlive = [false, false];
  const slotUsed = [false, false];
  const chain = [false, false];   // the previous sample of this hand was an ARMED blade sample
  const prevX = [0, 0];
  const prevY = [0, 0];
  const swipeLatch = [false, false];
  const fallback = { active: false, x: 0, y: 0, vx: 0, vy: 0, speed: 0 };

  function resetAll() {
    phase = 'play';
    overTime = 0;
    score = 0;
    strikes = 0;
    time = 0;
    animT = 0;
    spawnTimer = TUNING.firstSpawnDelay;
    spawnedAny = false;
    lastSide = null;
    sideRun = 0;
    items = [];
    halves = [];
    recentCuts.length = 0;
    tutorialStep = -1; tutT = 0; tutHold = 0; tutPending = null; tutNotice = ''; tutNoticeAge = 99; tutNoticeLeft = 0; tutOutro = -1;
    armedFrame = false;
    for (let i = 0; i < 3; i++) strikeAge[i] = 99;
    scoreAge = 99; comboN = 0; comboAge = 99; bannerN = 0; bannerAge = 99; stampN = 0; stampAge = 99;
    managerM = 0; parX = 0; parTarget = 0;
    unarmedCount = 0; unarmedTimer = 0; unarmedCool = 0; unarmedAge = 99;
    lastCutX = W / 2; lastCutY = H / 2;
    for (let k = 0; k < MAX_HANDS; k++) {
      slotId[k] = null; slotAlive[k] = false; chain[k] = false; swipeLatch[k] = false;
    }
    rngFx.reseed(0x51ce);
    effects.reset();
    blade.reset();
  }

  function setLayerMode(mode) {
    const layer = ctx.ghost && ctx.ghost.layer;
    if (layer && typeof layer.setMode === 'function') layer.setMode(mode);
  }

  // One item. `launch` = { x, y, vx, vy, g?, vr, from }. No randomness in here.
  function addItem(kind, launch) {
    if (items.length >= TUNING.maxItems) return null;
    const half = TUNING.drawSize / 2;
    const it = {
      id: nextId++,
      kind,
      x: launch.x, y: launch.y, vx: launch.vx, vy: launch.vy,
      g: launch.g,              // undefined: the global gravity at integration time
      rot: 0,
      vr: launch.vr,
      memo: kind === 'memo',
      dead: false,
      from: launch.from,
      seen: launch.y > -half && launch.y < H + half,   // has been on screen at some point
      float: null,              // tutorial items: scripted motion, no gravity
      tut: null,
    };
    items.push(it);
    return it;
  }

  // Random launch: kind, side (3-in-a-row cap; the first item of a run is always alone and from the bottom).
  function launchRandom(memoChance, first) {
    const kind = ctx.rng() < memoChance ? 'memo' : HARDWARE[Math.floor(ctx.rng() * HARDWARE.length) % HARDWARE.length];
    const side = first ? 'bottom' : pickSide(ctx.rng(), lastSide, sideRun);
    sideRun = side === lastSide ? sideRun + 1 : 1;
    lastSide = side;
    const L = launchFor(side, ctx.rng, time);
    addItem(kind, { x: L.x, y: L.y, vx: L.vx, vy: L.vy, g: L.g, vr: L.vr, from: L.side });
  }

  function addStrike(x, y) {
    if (strikes >= TUNING.maxStrikes) return;
    strikes += 1;
    strikeAge[Math.min(2, strikes - 1)] = 0;
    fx.floatText(x, y, 'ADVERTÊNCIA!', { color: '#ff3030', size: 32, life: 1.0, rise: 50 });
    if (strikes >= TUNING.maxStrikes) {
      phase = 'over';
      overTime = 0;
      if (score > best) best = score;
      ctx.sfx.play('gameover');
      // the end of the job: strong shake and a red flash, items keep falling in slow motion
      fx.shake(1);
      fx.flash('#c00000', 0.5, 0.45);
    }
  }

  function addHalves(it, th) {
    const T = TUNING;
    const nx = -Math.sin(th);
    const ny = Math.cos(th);
    for (let s = 0; s < 2; s++) {
      if (halves.length >= T.maxHalves) halves.splice(0, 1);
      const sign = s === 0 ? -1 : 1;
      halves.push({
        kind: it.kind,
        sign,
        x: it.x, y: it.y,
        vx: it.vx + sign * nx * T.halfSpeed,
        vy: it.vy + sign * ny * T.halfSpeed,
        rot: it.rot,
        vr: it.vr + sign * T.halfSpin,
        cutRel: th - it.rot,   // cut angle in the item's own frame; stays rigid with the half
        age: 0,
      });
    }
  }

  // Counts the cuts still inside the combo window (and prunes the old ones).
  function liveCombo() {
    let k = 0;
    for (let i = 0; i < recentCuts.length; i++) if (time - recentCuts[i] <= TUNING.comboWindow) recentCuts[k++] = recentCuts[i];
    recentCuts.length = k;
    return k;
  }

  // (sx, sy) = where the blade crossed the item, th = direction of the swipe.
  function cutItem(it, sx, sy, th) {
    const T = TUNING;
    const tut = phase === 'tutorial';
    const lift = T.drawSize * 0.37;
    it.dead = true;
    lastCutX = it.x;
    lastCutY = it.y;
    const colors = KIND_COLORS[it.kind] || ['#ffffff'];
    effects.slash(sx, sy, th);
    effects.spawnShards(it.kind, it.x, it.y, it.vx, it.vy);
    if (it.memo) {
      ctx.sfx.play('memo');
      if (tut) {
        // the tutorial memo: paper flies, a message says what it was, nothing is lost
        fx.burst(it.x, it.y, {
          count: 18, colors, shape: 'paper', speed: [140, 420], size: [8, 14], life: [0.8, 1.3], gravity: 420, drag: 1.2,
        });
        fx.floatText(it.x, it.y - lift, TEXT.memoCut, { color: '#ffe14a', size: 34, life: 1.2, rise: 50 });
        tutPending = 'memo';
        return;
      }
      ctx.sfx.play('strike');
      fx.flash('#ff2020', 0.45, 0.25);
      fx.shake(0.55);
      fx.hitStop(T.memoHitStop);
      fx.burst(it.x, it.y, {
        count: 18, colors, shape: 'paper', speed: [140, 420], size: [8, 14], life: [0.8, 1.3], gravity: 420, drag: 1.2,
      });
      effects.memoVignette();
      stampN = Math.min(3, strikes + 1);
      stampAge = 0;
      addStrike(it.x, it.y - lift * 1.1);
      return;
    }
    if (!tut) {
      score += 1;
      scoreAge = 0;
    }
    ctx.sfx.play('slice');
    addHalves(it, th);
    const n1 = th + Math.PI / 2;
    // debris leaves on both sides of the cut, sparks follow the blade
    fx.burst(it.x, it.y, { count: 7, colors, shape: 'square', spin: 9, speed: [140, 420], size: [4, 9], life: [0.45, 0.9], angle: n1, spread: 1.5 });
    fx.burst(it.x, it.y, { count: 7, colors, shape: 'square', spin: 9, speed: [140, 420], size: [4, 9], life: [0.45, 0.9], angle: n1 + Math.PI, spread: 1.5 });
    fx.burst(sx, sy, { count: 6, colors: ['#ffffff', '#9ae8ff'], shape: 'spark', speed: [260, 560], size: [3, 6], life: [0.15, 0.3], angle: th, spread: 0.7, gravity: 200 });
    if (!tut) fx.floatText(it.x, it.y - lift, '+1', { color: '#ffffff', size: 30, life: T.floatTextLife, rise: 60 });
    const stop = T.hitStop[it.kind] || 0;
    if (stop > 0) fx.hitStop(stop);
    if (it.kind === 'crt') effects.crtSpark(it.x, it.y);
    if (it.kind === 'mug') effects.stain(Math.max(60, Math.min(W - 60, it.x + it.vx * 0.4 + 20)));
    if (tut) {
      if (it.tut === 'practice') tutPending = 'practice';
      return;
    }
    recentCuts.push(time);
    const live = liveCombo();
    if (live >= 2) { comboN = live; comboAge = 0; }
  }

  // The blade of a hand: hands[i].point (CONTRACTS.md section 11). Without it the hand itself is the blade.
  function bladeOf(hd) {
    const p = hd.point;
    if (p && typeof p === 'object') return p;
    fallback.active = hd.present !== false;
    fallback.x = hd.x; fallback.y = hd.y;
    fallback.vx = hd.vx || 0; fallback.vy = hd.vy || 0;
    fallback.speed = hd.speed || 0;
    return fallback;
  }

  function slotFor(id) {
    for (let k = 0; k < MAX_HANDS; k++) if (slotAlive[k] && slotId[k] === id && !slotUsed[k]) return k;
    for (let k = 0; k < MAX_HANDS; k++) {
      if (!slotUsed[k] && !slotAlive[k]) { slotId[k] = id; chain[k] = false; swipeLatch[k] = false; return k; }
    }
    for (let k = 0; k < MAX_HANDS; k++) {
      if (!slotUsed[k]) { slotId[k] = id; chain[k] = false; swipeLatch[k] = false; return k; }
    }
    return -1;
  }

  function noteUnarmedSwipe() {
    const T = TUNING;
    unarmedCount += 1;
    unarmedTimer = T.unarmedWindow;
    if (unarmedCount >= T.unarmedSwipes && unarmedCool <= 0) {
      unarmedAge = 0;
      unarmedCool = T.unarmedHintCooldown;
      unarmedCount = 0;
    }
  }

  function processCuts(hands) {
    const T = TUNING;
    const n = Math.min(hands.length, MAX_HANDS);
    slotUsed[0] = false;
    slotUsed[1] = false;
    parTarget = 0;
    let parSet = false;
    for (let h = 0; h < n; h++) {
      const hd = hands[h];
      const k = slotFor(hd.id === undefined ? h : hd.id);
      if (k < 0) continue;
      slotUsed[k] = true;
      const bp = bladeOf(hd);
      const cx = bp.x * W;
      const cy = bp.y * H;
      const armed = !!bp.active;
      if (armed) armedFrame = true;
      blade.setMarker(k, true, armed, cx, cy, bp.speed);
      if (!parSet) { parTarget = clamp((bp.x - 0.5) * 2, -1, 1); parSet = true; }

      if (!armed) {
        // A hand that is not pointing never cuts, however fast, and the segment chain is broken.
        chain[k] = false;
        const sp = Math.max(hd.speed || 0, bp.speed || 0);
        if (sp >= T.sliceSpeed) {
          if (!swipeLatch[k]) { swipeLatch[k] = true; noteUnarmedSwipe(); }
        } else if (sp < T.sliceSpeed * 0.5) swipeLatch[k] = false;
        continue;
      }
      swipeLatch[k] = false;
      // Between camera frames the hand state repeats unchanged: nothing new to test or draw.
      if (chain[k] && cx === prevX[k] && cy === prevY[k]) continue;
      if (!chain[k]) {
        blade.push(k, cx, cy, bp.speed, true);
      } else {
        blade.push(k, cx, cy, bp.speed, false);
        const ax = prevX[k];
        const ay = prevY[k];
        const segLen = Math.hypot(cx - ax, cy - ay);
        // A single-frame jump longer than maxSegment is a tracking glitch, not a swipe.
        if (bp.speed >= T.sliceSpeed && segLen <= T.maxSegment) {
          const th = segLen > 0.5 ? Math.atan2(cy - ay, cx - ax) : Math.atan2(bp.vy || -0.3, bp.vx || 0.5);
          const dx = cx - ax;
          const dy = cy - ay;
          const l2 = dx * dx + dy * dy;
          for (let i = 0; i < items.length; i++) {
            const it = items[i];
            if (it.dead) continue;
            if (segmentHitsCircle(ax, ay, cx, cy, it.x, it.y, T.hitRadius)) {
              let u = l2 > 0 ? ((it.x - ax) * dx + (it.y - ay) * dy) / l2 : 0;
              u = u < 0 ? 0 : u > 1 ? 1 : u;
              cutItem(it, ax + dx * u, ay + dy * u, th);
              if (phase === 'over') break;
            }
          }
        }
      }
      chain[k] = true;
      prevX[k] = cx;
      prevY[k] = cy;
      if (phase === 'over') break;
    }
    for (let k = 0; k < MAX_HANDS; k++) {
      if (!slotUsed[k]) {
        chain[k] = false;
        swipeLatch[k] = false;
        blade.setMarker(k, false, false, 0, 0, 0);
      }
      slotAlive[k] = slotUsed[k];
    }

    // compact cut items
    let w = 0;
    for (let i = 0; i < items.length; i++) if (!items[i].dead) items[w++] = items[i];
    items.length = w;

    // combo bonus
    const k = liveCombo();
    if (k >= T.comboMinCount && phase === 'play') {
      score += k;
      scoreAge = 0;
      ctx.sfx.play('combo');
      bannerN = k;
      bannerAge = 0;
      comboN = 0;
      fx.floatText(lastCutX, lastCutY - 90, `COMBO x${k}!`, { color: '#ffe14a', size: 48, life: 1.1, rise: 50 });
      fx.ring(lastCutX, lastCutY, { r0: 20, r1: 150, life: 0.45, color: '#ffe14a', width: 8 });
      fx.shake(0.3);
      recentCuts.length = 0;
    }
  }

  function spawnTick(dt) {
    spawnTimer -= dt;
    let guard = 0;
    while (spawnTimer <= 0 && guard++ < 4) {
      const d = difficultyAt(time);
      if (!spawnedAny) {
        // the first item of a run: one item, from the bottom
        spawnedAny = true;
        launchRandom(d.memoChance, true);
      } else {
        const count = 1 + Math.floor(ctx.rng() * d.maxGroup);
        for (let i = 0; i < count; i++) launchRandom(d.memoChance, false);
      }
      spawnTimer += d.spawnInterval;
    }
  }

  function physicsTick(dt) {
    const T = TUNING;
    const floorY = H + T.spawnMargin;
    const half = T.drawSize / 2;
    // the world pace scales the motion of the items (not the spawn timer, not the input)
    const dw = dt * paceAt(time);
    let w = 0;
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      const g = it.g !== undefined ? it.g : T.gravity;
      // exact for a constant gravity inside the step
      it.x += it.vx * dw;
      it.y += it.vy * dw + 0.5 * g * dw * dw;
      it.vy += g * dw;
      it.rot += it.vr * dw;
      if (!it.seen && it.y > -half && it.y < H + half) it.seen = true;
      if (it.vy > 0 && it.y > floorY) {
        // leaving through the bottom. Only an item that has been on screen can "leave" (a top item above the
        // top edge has not); everything else just disappears.
        if (it.seen && !it.memo && T.missCountsAsStrike && phase === 'play') {
          // a dull thud: red flash, dust on the desk, strike marker slams in
          ctx.sfx.play('miss');
          const mx = Math.max(120, Math.min(W - 120, it.x));
          fx.shake(0.28);
          fx.flash('#c81e1e', 0.22, 0.2);
          fx.burst(mx, DESK_TOP + 24, {
            count: 8, colors: ['#c2b498', '#a89c84'], shape: 'circle', angle: -Math.PI / 2, spread: 1.8,
            speed: [60, 190], size: [14, 30], life: [0.4, 0.8], gravity: 150, drag: 2.5,
          });
          effects.dust(mx);
          addStrike(mx, H - 140);
        }
        continue; // removed
      }
      items[w++] = it;
    }
    items.length = w;
    tickHalves(dt);
  }

  function tickHalves(dt) {
    const gy = TUNING.gravity;
    let w = 0;
    for (let i = 0; i < halves.length; i++) {
      const hf = halves[i];
      hf.vy += gy * dt;
      hf.x += hf.vx * dt;
      hf.y += hf.vy * dt;
      hf.rot += hf.vr * dt;
      hf.age += dt;
      if (hf.y > H + 120) continue;
      halves[w++] = hf;
    }
    halves.length = w;
  }

  function advanceVisuals(dt) {
    const T = TUNING;
    scoreAge += dt;
    comboAge += dt;
    bannerAge += dt;
    stampAge += dt;
    unarmedAge += dt;
    for (let i = 0; i < 3; i++) strikeAge[i] += dt;
    if (unarmedCool > 0) unarmedCool -= dt;
    if (unarmedTimer > 0) {
      unarmedTimer -= dt;
      if (unarmedTimer <= 0) unarmedCount = 0;
    }
    if (managerM < strikes) managerM = Math.min(strikes, managerM + T.managerSpeed * dt);
    parX = approach(parX, parTarget, 6, dt);
    blade.update(dt);
    effects.update(dt);
    if (comboN > 0 && comboAge > 1) comboN = 0;
  }

  // ------------------------------------------------------------------ tutorial (SPEC.md 5.1)

  function setNotice(text, color) {
    tutNotice = text;
    tutNoticeColor = color || '#7dffa0';
    tutNoticeAge = 0;
    tutNoticeLeft = TUNING.tutorialNotice;
  }

  // A practice item: floats (no gravity), bobbing gently.
  function addPracticeItem(kind, x, y, tag, x1) {
    const it = addItem(kind, { x, y, vx: 0, vy: 0, vr: 0, from: 'bottom' });
    if (!it) return null;
    it.seen = true;
    it.tut = tag;
    it.float = { x0: x, x1: x1 === undefined ? x : x1, y0: y };
    return it;
  }

  function enterStep(step) {
    tutorialStep = step;
    tutT = 0;
    tutHold = 0;
    if (step === 1) addPracticeItem('floppy', W / 2, H / 2, 'practice');
    else if (step === 2) addPracticeItem('memo', W * 0.3, H / 2 - 20, 'memo', W * 0.7);
  }

  function startOutro(text, color) {
    tutOutro = TUNING.tutorialOutro;
    setNotice(text, color);
    tutNoticeLeft = TUNING.tutorialOutro;   // stays up until the game starts
  }

  // Scripted motion of the floating practice items (no gravity). Hook-spawned items stay where they are.
  function floatItems() {
    const T = TUNING;
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      const f = it.float;
      if (!f) continue;
      const u = clamp(tutT / T.tutorialMemoSeconds);
      it.x = f.x1 === f.x0 ? f.x0 : lerp(f.x0, f.x1, u);
      it.y = f.y0 + T.practiceBob * Math.sin(tutT * T.practiceBobSpeed);
      it.rot = 0.22 * Math.sin(tutT * 1.3 + (it.memo ? 1 : 0));
    }
  }

  function updateTutorial(dt, hand) {
    const T = TUNING;
    if (hand && hand.pinchStart && kit.hit(hand, SKIP_BTN.x, SKIP_BTN.y, SKIP_BTN.w, SKIP_BTN.h)) {
      ctx.sfx.play('click');
      game.skipTutorial();
      return;
    }
    const hands = hand && hand.hands ? hand.hands : [];
    tutT += dt;
    tutNoticeAge += dt;
    if (tutNoticeLeft > 0) {
      tutNoticeLeft -= dt;
      if (tutNoticeLeft <= 0) tutNotice = '';
    }
    armedFrame = false;
    tutPending = null;
    floatItems();
    processCuts(hands);
    advanceVisuals(dt);
    tickHalves(dt);

    if (tutOutro > 0) {
      tutOutro -= dt;
      if (tutOutro <= EPS) beginPlay(true);
      return;
    }
    if (tutorialStep === 0) {
      if (armedFrame) tutHold += dt;
      else tutHold = 0;
      if (tutHold >= T.tutorialHold - EPS) {
        ctx.sfx.play('pop');
        setNotice(TEXT.stepDone);
        enterStep(1);
      }
    } else if (tutorialStep === 1) {
      if (tutPending === 'practice') {
        ctx.sfx.play('pop');
        setNotice(TEXT.stepDone);
        enterStep(2);
      }
    } else if (tutorialStep === 2) {
      if (tutPending === 'memo') {
        startOutro(TEXT.memoCutNote, '#ffe14a');
      } else if (tutT >= T.tutorialMemoSeconds - EPS) {
        // the memo floated by and was left alone
        for (let i = 0; i < items.length; i++) if (items[i].tut === 'memo') items[i].dead = true;
        items = items.filter((it) => !it.dead);
        ctx.sfx.play('pop');
        startOutro(TEXT.memoPassed, '#7dffa0');
      }
    }
  }

  // Clean slate and the real game. `fromTutorial`: the tutorial just ended (by itself or skipped).
  function beginPlay(fromTutorial) {
    resetAll();
    setLayerMode('auto');
    if (fromTutorial) ctx.sfx.play('go');
  }

  const game = {
    start() {
      resetAll();
      if (!started) {
        started = true;
        phase = 'tutorial';
        enterStep(0);
        setLayerMode('always');   // the player's own outline is shown while learning the sign
      } else {
        setLayerMode('auto');
        const layer = ctx.ghost && ctx.ghost.layer;
        if (layer && typeof layer.show === 'function') layer.show(1.5);
      }
    },

    // Jump straight to the game. Also consumes the tutorial if called before the first start().
    skipTutorial() {
      started = true;
      if (phase === 'tutorial') beginPlay(false);
    },

    update(dt, hand) {
      // A hit-stop step (dt === 0) freezes everything: nothing advances and no cut can register.
      if (!(dt > 0) || !Number.isFinite(dt)) return;
      lastHand = hand || null;
      animT += dt;
      if (phase === 'tutorial') {
        updateTutorial(dt, hand);
        return;
      }
      if (phase === 'over') {
        overTime += dt;
        parTarget = 0;
        for (let k = 0; k < MAX_HANDS; k++) { chain[k] = false; slotAlive[k] = false; blade.setMarker(k, false, false, 0, 0, 0); }
        advanceVisuals(dt);
        physicsTick(dt * TUNING.overSlow);
        if (overTime < TUNING.endGuard) return;
        const action = kit.endScreenAction(ctx, hand);
        if (action === 'again') game.start();
        else if (action === 'exit') ctx.exit();
        return;
      }
      time += dt;
      const hands = hand && hand.hands ? hand.hands : [];
      processCuts(hands);
      advanceVisuals(dt);
      if (phase === 'over') return;
      if (TUNING.autoSpawn) spawnTick(dt);
      physicsTick(dt);
    },

    // Test hook (not part of the shell contract): insert one live item, bypassing the spawner.
    // `from` defaults to the half of the screen the item starts in.
    spawn(kind, x, y, vx, vy, from) {
      return addItem(kind, {
        x, y, vx: vx || 0, vy: vy || 0, g: undefined,
        vr: (rngFx() * 2 - 1) * TUNING.rotSpeedMax,
        from: from || (y < H / 2 ? 'top' : 'bottom'),
      });
    },

    draw(g) {
      scene.drawBack(g, parX, animT, managerM);
      if (phase === 'tutorial') {
        g.fillStyle = 'rgba(10,14,28,0.32)';
        g.fillRect(-20, -20, W + 40, H + 40);
      }
      drawWorld(g);
      effects.drawAction(g);
      scene.drawDesk(g, parX);
      effects.drawDesk(g);

      // the scene warms up as the manager gets angrier
      if (managerM > 0.01) {
        g.fillStyle = `rgba(210,60,30,${(0.045 * Math.min(3, managerM)).toFixed(3)})`;
        g.fillRect(-20, -20, W + 40, H + 40);
      }
      if (phase === 'play') effects.drawSpeedLines(g, seg(time / TUNING.rampSeconds, 0.55, 1) * 0.8, animT);
      else if (phase === 'over') {
        g.fillStyle = `rgba(20,0,0,${(0.35 * seg(overTime, 0, 0.6)).toFixed(3)})`;
        g.fillRect(-20, -20, W + 40, H + 40);
      }

      if (phase !== 'over') blade.draw(g, animT);
      effects.drawVignette(g);

      if (phase === 'tutorial') {
        drawTutorial(g);
        return;
      }
      hud.drawComboCounter(g, comboN, comboAge, animT);
      hud.drawComboBanner(g, bannerN, bannerAge);
      hud.drawStamp(g, stampAge, stampN);

      hud.drawScore(g, score, scoreAge);
      hud.drawStrikes(g, strikes, strikeAge);
      drawHints(g);

      if (phase === 'over' && overTime >= TUNING.overDelay) {
        kit.endScreen(g, ctx, lastHand || { present: false }, {
          title: TEXT.over.title,
          lines: [`Pontos: ${score}`, `Recorde da sessão: ${best}`],
        });
      }
    },

    stop() {
      setLayerMode('auto');
    },

    get state() {
      return {
        phase, score, strikes, best, time,
        tutorialStep: phase === 'tutorial' ? tutorialStep : -1,
        items: items.map((it) => ({ id: it.id, kind: it.kind, x: it.x, y: it.y, cut: false, from: it.from })),
      };
    },
  };

  // ------------------------------------------------------------------ drawing

  function drawWorld(g) {
    const T = TUNING;
    const size = T.drawSize;
    const ext = size * 1.1;       // half extent of the clip box around a half item
    for (let i = 0; i < halves.length; i++) {
      const hf = halves[i];
      g.save();
      g.translate(hf.x, hf.y);
      g.rotate(hf.rot + hf.cutRel);
      // clip to this side of the cut, in the cut-aligned frame (rigid with the half)
      g.beginPath();
      g.rect(-ext, hf.sign > 0 ? 0 : -ext, ext * 2, ext);
      g.clip();
      if (hf.age < 0.18) {
        // bright cut edge
        g.fillStyle = `rgba(255,255,255,${(0.9 * (1 - hf.age / 0.18)).toFixed(3)})`;
        g.fillRect(-size * 0.64, -2, size * 1.28, 4);
      }
      g.rotate(-hf.cutRel);
      ctx.art.draw(g, hf.kind, 0, 0, size, {});
      g.restore();
    }
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (it.memo) {
        const pulse = 0.5 + 0.5 * Math.sin(animT * 6);
        g.beginPath();
        g.arc(it.x, it.y, T.hitRadius, 0, TAU);
        g.fillStyle = `rgba(192,0,0,${(0.12 + 0.1 * pulse).toFixed(3)})`;
        g.fill();
        g.lineWidth = 3;
        g.strokeStyle = `rgba(192,0,0,${(0.45 + 0.3 * pulse).toFixed(3)})`;
        g.stroke();
      }
      ctx.art.draw(g, it.kind, it.x, it.y, size, { rot: it.rot });
    }
  }

  function drawTutorial(g) {
    hud.drawTutorial(g, {
      step: Math.max(0, tutorialStep),
      progress: clamp(tutHold / TUNING.tutorialHold),
      t: animT,
      armed: armedFrame,
      notice: tutNotice,
      noticeColor: tutNoticeColor,
      noticeAge: tutNoticeAge,
    });
    const hot = !!(lastHand && kit.hit(lastHand, SKIP_BTN.x, SKIP_BTN.y, SKIP_BTN.w, SKIP_BTN.h));
    hud.drawSkipButton(g, SKIP_BTN, hot);
  }

  // Only the reminder for an unarmed swipe is left in play: the tutorial teaches the gesture.
  function drawHints(g) {
    if (phase !== 'play') return;
    const T = TUNING;
    if (unarmedAge < T.unarmedHintSeconds) {
      const a = Math.min(1, unarmedAge / 0.2, (T.unarmedHintSeconds - unarmedAge) / 0.4);
      hud.drawUnarmedHint(g, clamp(a), unarmedAge);
    }
  }

  resetAll();
  return game;
}

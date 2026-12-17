// Corte de Custos (slice): endless swipe-to-cut arcade game. See SPEC.md section 3 and CONTRACTS.md
// sections 11-12. Office hardware is thrown up; cut it with the FINGERTIP (index finger, or index +
// middle together, rest of the hand closed). Cutting a manager's memo or letting hardware fall earns an
// "advertencia"; three end the game.
//
// Layout: this file holds rules and state; slice/scene.js (cached office), slice/effects.js (debris and
// friends), slice/blade.js (trail and fingertip marker) and slice/hud.js (HUD, stamp, hints) draw.
// Visual reference: proposta/mock/slice.js.

import { createScene } from './slice/scene.js';
import { createEffects, KIND_COLORS } from './slice/effects.js';
import { createBlade } from './slice/blade.js';
import { createHud } from './slice/hud.js';
import { TAU, clamp, seg, approach, createCosmeticRng } from './slice/util.js';

export const meta = { id: 'slice', title: 'Corte de Custos', icon: 'icon_slice' };

export const TUNING = {
  // item size and hit area (pixels)
  drawSize: 110,
  hitRadius: 64,           // deliberately generous
  // slicing (the blade is hand.point: the fingertip of a pointing hand)
  sliceSpeed: 1.2,         // normalized units / second of the blade; slower never cuts
  maxSegment: 560,         // px; a longer one-frame jump is a tracking glitch and never cuts
  comboWindow: 0.3,        // seconds
  comboMinCount: 3,        // cuts inside the window that trigger the bonus (bonus = count)
  // physics
  gravity: 1000,           // px / s^2
  spawnMargin: 60,         // items spawn this far below the bottom edge
  spawnXMin: 0.15,         // spawn x range as screen fractions (middle 70%)
  spawnXMax: 0.85,
  apexMin: 0.25,           // apex height as a fraction of screen height (measured from the bottom)
  apexMax: 0.60,
  driftMax: 140,           // max sideways speed at launch, px / s
  rotSpeedMax: 1.6,        // max rotation speed, rad / s
  halfSpeed: 150,          // speed of cut halves along the cut normal, px / s
  halfSpin: 2.5,           // extra spin of cut halves, rad / s
  // spawning and difficulty ramp
  autoSpawn: true,         // read at update time; tests switch it off
  firstSpawnDelay: 0.8,    // seconds before the first spawn
  spawnIntervalStart: 1.2, // seconds between spawns at t = 0
  spawnIntervalEnd: 0.45,  // seconds between spawns at t = rampSeconds
  memoChanceStart: 0.12,
  memoChanceEnd: 0.25,
  rampSeconds: 90,
  group2At: 30,            // from this time spawns may come in groups of up to 2
  group3At: 60,            // from this time groups of up to 3
  // rules
  maxStrikes: 3,
  missCountsAsStrike: true,
  endGuard: 0.9,           // s after game over before the end-screen buttons accept a pinch
  // caps
  maxItems: 40,
  maxHalves: 80,
  maxTrailPoints: 32,      // total; split evenly between the two hands
  // presentation
  trailLife: 0.22,         // seconds a blade trail point stays visible
  floatTextLife: 0.8,
  hintSeconds: 6,          // the "how to cut" hint stays this long (it also fades after the first cut)
  hintFade: 0.5,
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
const DESK_TOP = 650;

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

const NOOP_FX = {
  burst() {}, ring() {}, flash() {}, shake() {}, hitStop() {}, floatText() {},
};

export function createGame(ctx) {
  const { W, H } = ctx;
  const fx = ctx.fx || NOOP_FX;
  const kit = ctx.kit;

  const rngFx = createCosmeticRng(0x51ce);   // cosmetic randomness only; ctx.rng() is for spawning
  const scene = createScene();
  const effects = createEffects(rngFx);
  const blade = createBlade({ maxPoints: TUNING.maxTrailPoints, trailLife: TUNING.trailLife });
  const hud = createHud({ kit, art: ctx.art, ghost: ctx.ghost });

  let phase = 'play';
  let score = 0;
  let strikes = 0;
  let time = 0;           // play time (drives difficulty)
  let animT = 0;          // animation time (runs also while over)
  let spawnTimer = 0;
  let lastHand = null;
  let overTime = 0;
  let items = [];
  let halves = [];
  const recentCuts = [];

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
  let hintT = 0;
  let hintEnd = Infinity;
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
    items = [];
    halves = [];
    recentCuts.length = 0;
    for (let i = 0; i < 3; i++) strikeAge[i] = 99;
    scoreAge = 99; comboN = 0; comboAge = 99; bannerN = 0; bannerAge = 99; stampN = 0; stampAge = 99;
    managerM = 0; parX = 0; parTarget = 0;
    hintT = 0; hintEnd = Infinity;
    unarmedCount = 0; unarmedTimer = 0; unarmedCool = 0; unarmedAge = 99;
    lastCutX = W / 2; lastCutY = H / 2;
    for (let k = 0; k < MAX_HANDS; k++) {
      slotId[k] = null; slotAlive[k] = false; chain[k] = false; swipeLatch[k] = false;
    }
    rngFx.reseed(0x51ce);
    effects.reset();
    blade.reset();
  }

  function spawnItem(kind, x, y, vx, vy) {
    if (items.length >= TUNING.maxItems) return null;
    const it = {
      kind, x, y, vx, vy,
      rot: 0,
      vr: (ctx.rng() * 2 - 1) * TUNING.rotSpeedMax,
      memo: kind === 'memo',
      dead: false,
    };
    items.push(it);
    return it;
  }

  // Random launch from below the bottom edge.
  function launchRandom(memoChance) {
    const T = TUNING;
    const kind = ctx.rng() < memoChance ? 'memo' : HARDWARE[Math.floor(ctx.rng() * HARDWARE.length) % HARDWARE.length];
    const x = W * (T.spawnXMin + (T.spawnXMax - T.spawnXMin) * ctx.rng());
    const y = H + T.spawnMargin;
    const apexFrac = T.apexMin + (T.apexMax - T.apexMin) * ctx.rng();
    const rise = y - (H - apexFrac * H);
    const vy = -Math.sqrt(2 * T.gravity * rise);
    const vx = (ctx.rng() * 2 - 1) * T.driftMax;
    spawnItem(kind, x, y, vx, vy);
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
    it.dead = true;
    lastCutX = it.x;
    lastCutY = it.y;
    const colors = KIND_COLORS[it.kind] || ['#ffffff'];
    effects.slash(sx, sy, th);
    effects.spawnShards(it.kind, it.x, it.y, it.vx, it.vy);
    if (it.memo) {
      ctx.sfx.play('memo');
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
      addStrike(it.x, it.y - 40);
      return;
    }
    score += 1;
    scoreAge = 0;
    hintEnd = Math.min(hintEnd, hintT);   // they got it: the hint can go
    ctx.sfx.play('slice');
    addHalves(it, th);
    const n1 = th + Math.PI / 2;
    // debris leaves on both sides of the cut, sparks follow the blade
    fx.burst(it.x, it.y, { count: 7, colors, shape: 'square', spin: 9, speed: [140, 420], size: [4, 9], life: [0.45, 0.9], angle: n1, spread: 1.5 });
    fx.burst(it.x, it.y, { count: 7, colors, shape: 'square', spin: 9, speed: [140, 420], size: [4, 9], life: [0.45, 0.9], angle: n1 + Math.PI, spread: 1.5 });
    fx.burst(sx, sy, { count: 6, colors: ['#ffffff', '#9ae8ff'], shape: 'spark', speed: [260, 560], size: [3, 6], life: [0.15, 0.3], angle: th, spread: 0.7, gravity: 200 });
    fx.floatText(it.x, it.y - 40, '+1', { color: '#ffffff', size: 30, life: T.floatTextLife, rise: 60 });
    const stop = T.hitStop[it.kind] || 0;
    if (stop > 0) fx.hitStop(stop);
    if (it.kind === 'crt') effects.crtSpark(it.x, it.y);
    if (it.kind === 'mug') effects.stain(Math.max(60, Math.min(W - 60, it.x + it.vx * 0.4 + 20)));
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
      const count = 1 + Math.floor(ctx.rng() * d.maxGroup);
      for (let i = 0; i < count; i++) launchRandom(d.memoChance);
      spawnTimer += d.spawnInterval;
    }
  }

  function physicsTick(dt) {
    const T = TUNING;
    const gy = T.gravity;
    const floorY = H + T.spawnMargin;
    let w = 0;
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      it.vy += gy * dt;
      it.x += it.vx * dt;
      it.y += it.vy * dt;
      it.rot += it.vr * dt;
      if (it.vy > 0 && it.y > floorY) {
        if (!it.memo && T.missCountsAsStrike && phase === 'play') {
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

    w = 0;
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
    hintT += dt;
    for (let i = 0; i < 3; i++) strikeAge[i] += dt;
    if (unarmedCool > 0) unarmedCool -= dt;
    if (unarmedTimer > 0) {
      unarmedTimer -= dt;
      if (unarmedTimer <= 0) unarmedCount = 0;
    }
    if (hintT >= T.hintSeconds) hintEnd = Math.min(hintEnd, T.hintSeconds);
    if (managerM < strikes) managerM = Math.min(strikes, managerM + T.managerSpeed * dt);
    parX = approach(parX, parTarget, 6, dt);
    blade.update(dt);
    effects.update(dt);
    if (comboN > 0 && comboAge > 1) comboN = 0;
  }

  const game = {
    start() {
      resetAll();
      const layer = ctx.ghost && ctx.ghost.layer;
      if (layer && typeof layer.show === 'function') layer.show(TUNING.hintSeconds); // show the player's own outline while the hint is up
    },

    update(dt, hand) {
      // A hit-stop step (dt === 0) freezes everything: nothing advances and no cut can register.
      if (!(dt > 0) || !Number.isFinite(dt)) return;
      lastHand = hand || null;
      animT += dt;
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
    spawn(kind, x, y, vx, vy) {
      return spawnItem(kind, x, y, vx || 0, vy || 0);
    },

    draw(g) {
      scene.drawBack(g, parX, animT, managerM);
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
      else {
        g.fillStyle = `rgba(20,0,0,${(0.35 * seg(overTime, 0, 0.6)).toFixed(3)})`;
        g.fillRect(-20, -20, W + 40, H + 40);
      }

      if (phase === 'play') blade.draw(g, animT);
      effects.drawVignette(g);
      hud.drawComboCounter(g, comboN, comboAge, animT);
      hud.drawComboBanner(g, bannerN, bannerAge);
      hud.drawStamp(g, stampAge, stampN);

      hud.drawScore(g, score, scoreAge);
      hud.drawStrikes(g, strikes, strikeAge);
      drawHints(g);

      if (phase === 'over' && overTime >= TUNING.overDelay) {
        kit.endScreen(g, ctx, lastHand || { present: false }, {
          title: 'Você foi demitido!',
          lines: [`Pontos: ${score}`, `Recorde da sessão: ${best}`],
        });
      }
    },

    stop() {},

    get state() {
      return {
        phase, score, strikes, best, time,
        items: items.map((it) => ({ kind: it.kind, x: it.x, y: it.y, cut: false })),
      };
    },
  };

  // ------------------------------------------------------------------ drawing

  function drawWorld(g) {
    const T = TUNING;
    const size = T.drawSize;
    for (let i = 0; i < halves.length; i++) {
      const hf = halves[i];
      g.save();
      g.translate(hf.x, hf.y);
      g.rotate(hf.rot + hf.cutRel);
      // clip to this side of the cut, in the cut-aligned frame (rigid with the half)
      g.beginPath();
      g.rect(-120, hf.sign > 0 ? 0 : -120, 240, 120);
      g.clip();
      if (hf.age < 0.18) {
        // bright cut edge
        g.fillStyle = `rgba(255,255,255,${(0.9 * (1 - hf.age / 0.18)).toFixed(3)})`;
        g.fillRect(-70, -2, 140, 4);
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

  function drawHints(g) {
    if (phase !== 'play') return;
    const T = TUNING;
    if (hintT < hintEnd + T.hintFade) {
      const fadeIn = Math.min(1, hintT / 0.3);
      const fadeOut = hintT < hintEnd ? 1 : 1 - (hintT - hintEnd) / T.hintFade;
      const a = clamp(Math.min(fadeIn, fadeOut));
      hud.drawGestureHint(g, a, hintT);
      hud.drawItemHint(g, a);
    }
    if (unarmedAge < T.unarmedHintSeconds) {
      const a = Math.min(1, unarmedAge / 0.2, (T.unarmedHintSeconds - unarmedAge) / 0.4);
      hud.drawUnarmedHint(g, clamp(a), unarmedAge);
    }
  }

  resetAll();
  return game;
}

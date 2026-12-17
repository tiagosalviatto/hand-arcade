// Duelo de Feitiços: a free-form duel against the possessed printer (PROTOTYPE, mechanics first).
// Rules: SPEC.md section 4. Contract: CONTRACTS.md sections 3 and 12, "v4" and "v6" (three villains = three stages).
//
// This file holds the RULES: a deterministic state machine driven by update(dt, hand) and ctx.rng().
// Time comes only from dt, randomness only from ctx.rng() (the printer's decisions). What things look
// like lives in ./spell/ (view, scene, hud); the view is told what happened through view.event(...) and
// receives a snapshot of the rules every frame. It never touches the rules.
import { emptyHand } from '../core/handstate.js';
import { createView } from './spell/view.js';
import { TEXT, SIGN_ORDER } from './spell/text.js';
import { HELP_BTN, SKIP_BTN, STAGE_CARDS } from './spell/layout.js';
import { VILLAINS } from './spell/villains.js';

export const meta = { id: 'spell', title: 'Duelo de Feitiços', icon: 'icon_duel' };

export { TEXT };

export const TUNING = {
  // Timings were retuned to MEASURED human speeds (calibration run, webcam ~39 hand frames/s): a real player needs
  // about 0.8-1.4 s to switch to another sign (1.1 s median, gather -> ward 1.5x slower) and the sign must also be
  // held for signHold. Everything is slower and more deliberate than SPEC.md section 4's first numbers; the
  // "(spec ...)" notes give those. tools/spell-bots.mjs measures the balance.
  // ---- player ----
  playerHp: 5,
  maxCharge: 3,
  coffees: 2,
  signHold: 0.2,            // a sign counts once it has been read continuously this long
  wardSignHold: 0.06,       // ... except the ward, which commits this fast: a shield is a reflex, and a long hold made it feel late
  signDropGrace: 0.15,      // a committed sign survives this long of 'none' (tracking dropout) without losing its commit
  gatherTime: 1.2,          // Concentrar: seconds per charge level (spec 1.0)
  gatherGrace: 2.5,         // partial gather progress survives this long while the sign is none/ward (then it is lost)
  flightTime: 0.5,          // flight of the player's projectiles, faisca and feitico (spec 0.35)
  sparkDamage: 1,
  sparkRecover: 1.2,        // (spec 0.5)
  castWindup: 0.9,          // (spec 0.6)
  spellDamage: [2, 4, 9],   // by charge level 1 / 2 / 3 (spec 2/4/7); convex: level 3 is the fast finisher
  spellRecover: 1.0,        // (spec 0.7)
  wardStamina: 3.0,         // seconds of ward from full stamina (spec 1.5)
  wardDrain: 1,             // stamina per second while the ward is up
  wardRegen: 0.7,           // stamina per second while not warding (and not broken) (spec 0.5, was 0.5 before v6)
  wardBreakCooldown: 2.2,   // (spec 2.0, was 3.0 before v6)
  perfectWindow: 0.9,       // PERFECT when the ward has been up for at most this long at the impact: "do not raise it too
                            // early". A ward held since before the tell is a normal block. (spec 0.35)
  reflectDamage: 1,         // a perfect ward hurts the printer by this much
  wardBreakLevel: 2,        // a printer blast of at least this level breaks a non-perfect ward ...
  wardBreakReduction: 1,    // ... and deals its damage minus this (minimum 1)
  mendTime: 1.5,
  mendGrace: 0.6,           // coffee progress waits this long while the (flaky) thumb is lost; a ward read then does not raise the ward
  hitStun: 0.5,             // (spec 0.3)
  // ---- printer ----
  printerHp: 26,            // (spec 12)
  printerGatherTime: 1.2,   // (spec 1.1)
  printerSparkWindup: 1.0,  // the tell of a spark (spec 0.5)
  printerFlight: 1.0,       // (spec 0.45)
  printerSparkDamage: 1,
  printerBlastWindup: 1.4,  // the tell of a blast (spec 0.9)
  printerWardTime: 2.0,     // (spec 1.2)
  printerWardCooldown: 2.0, // starts when its ward ends (or is broken) (spec 2.5)
  printerWardBreakLevel: 2, // a feitico of at least this level breaks the printer's ward
  printerStun: 0.6,         // (spec 0.4)
  absorbCharge: 1,          // a player faisca that hits the printer's ward gives it this much charge ("Absorvido!")
  // ---- villain moves of stages 2 and 3 (the printer never picks them: no weight) ----
  burstWindup: 1.1,         // Rajada: the tell, clearly longer than a spark's so it reads as something else
  burstGap: 0.6,            // seconds between the sparks of a burst
  burstCount: 2,            // sparks per burst
  repairTime: 2.4,          // Reparo: how long the villain is open to a faisca
  repairHeal: 4,            // HP it gets back when the repair completes (capped at printerHp)
  repairMax: 3,             // repairs STARTED per fight
  // ---- printer AI ----
  moodAngryHp: 13,          // HP <= this: angry (spec 8, scaled with the printer's HP)
  moodFuriousHp: 6,         // HP <= this: furious (spec 4)
  idleGap: { calm: 1.2, angry: 0.9, furious: 0.6 },   // (spec 1.0 / 0.7 / 0.45)
  // Base weights. `blast` only counts once printer charge >= blastMinCharge.
  weights: {
    calm: { gather: 40, spark: 35, ward: 25, blast: 50, blastMinCharge: 2 },
    angry: { gather: 35, spark: 45, ward: 20, blast: 60, blastMinCharge: 1 },
    furious: { gather: 25, spark: 55, ward: 20, blast: 80, blastMinCharge: 1 },
  },
  readChance: { calm: 0.5, angry: 0.65, furious: 0.8 },     // partial reading of the player
  releaseChance: { calm: 0.3, angry: 0.45, furious: 0.6 },  // release a blast at each completed charge
  aiReaction: 1.0,          // a change in the player's behaviour must have lasted this long to be read (a human switch is ~1 s; spec 0.5)
  idleRead: 4.0,            // player idle (no sign) for this long -> read as idle (spec 2.0)
  sparkReadCount: 2,        // player fired at least this many faiscas ...
  sparkReadWindow: 8.0,     // ... within this many seconds -> read as spamming: answer with ward
  wardRead: 1.5,            // player ward held for this long -> read as turtling (spec 1.0)
  // ---- flow ----
  tutorialHold: 0.6,
  introTime: 1.5,
  endGuard: 0.5,            // seconds after the end before the end-screen buttons accept a pinch
};

const EPS = 1e-9;

// ---------------------------------------------------------------- pure rule helpers (exported)

// Which sign is this hand making right now? Pure. 'cast' is not a pose: with landmarks it is read from the
// fingertip blade (hand.point.active), without landmarks (mouse, tests) from the 'point' pose.
export function readSign(hand) {
  if (!hand || !hand.present) return 'none';
  const pose = hand.pose;
  if (pose === 'fist') return 'gather';
  if (pose === 'palm') return 'ward';
  if (pose === 'thumb_up') return 'mend';
  const lm = hand.landmarks;
  if (Array.isArray(lm) && lm.length > 0) return hand.point && hand.point.active ? 'cast' : 'none';
  return pose === 'point' ? 'cast' : 'none';
}

// The three pure helpers below take the effective tuning of the fight (TUNING merged with the villain's) as an
// optional last parameter; the game itself always passes it.
export function moodFor(printerHp, tuning = TUNING) {
  if (printerHp <= tuning.moodFuriousHp) return 'furious';
  if (printerHp <= tuning.moodAngryHp) return 'angry';
  return 'calm';
}

export function idleGapFor(printerHp, tuning = TUNING) {
  return tuning.idleGap[moodFor(printerHp, tuning)];
}

// Weights for the printer's next action. gather is 0 at full charge (nothing left to gather: a documented
// decision), ward is 0 during its cooldown, blast needs charge >= 1 and the mood's blastMinCharge. burst and repair
// are copied from the table only when it has them (a villain without them keeps the exact shape of v5); whether a
// repair is allowed right now (HP, repairs left) is the game's call, not this pure function's.
export function aiWeights(mood, charge, wardCooling, tuning = TUNING) {
  const w = tuning.weights[mood] || tuning.weights.calm;
  const out = {
    gather: charge >= tuning.maxCharge ? 0 : w.gather,
    spark: w.spark,
    ward: wardCooling ? 0 : w.ward,
    blast: charge >= 1 && charge >= w.blastMinCharge ? w.blast : 0,
  };
  if (w.burst > 0) out.burst = w.burst;
  if (w.repair > 0) out.repair = w.repair;
  return out;
}

// Order matters: it is the order the weighted pick walks, so appending new actions leaves every older pick unchanged.
const ACTION_ORDER = ['gather', 'spark', 'ward', 'blast', 'burst', 'repair'];

const STORAGE_KEY = 'hand-arcade:spell:unlocked';
const LAST_STAGE = VILLAINS.length - 1;

// Weighted pick from r in [0, 1): one rng() call.
export function pickWeighted(weights, r) {
  let total = 0;
  for (const k of ACTION_ORDER) total += weights[k] > 0 ? weights[k] : 0;
  if (total <= 0) return 'spark';
  const x = r * total;
  let acc = 0;
  let last = 'spark';
  for (const k of ACTION_ORDER) {
    const w = weights[k] > 0 ? weights[k] : 0;
    if (w <= 0) continue;
    acc += w;
    last = k;
    if (x < acc) return k;
  }
  return last;
}

// ---------------------------------------------------------------- the game

export function createGame(ctx) {
  // T = the effective tuning of the current fight: TUNING with the villain's numbers on top. Rebuilt by resetFight()
  // (tools may mutate TUNING before a fight, never during one). Every rule below reads T, never TUNING.
  const tuningFor = (n) => ({ ...TUNING, ...VILLAINS[n].tuning });
  let stage = 0;
  let T = tuningFor(stage);
  const view = createView(ctx, { TUNING, TEXT });

  // flow
  let phase = 'tutorial';
  let tutorialDone = false;
  let tutorialStep = 0;
  let timer = 0;            // intro countdown
  let overTime = 0;
  let winner = null;
  let clock = 0;            // fight time, accumulated from dt
  let lastHand = emptyHand();
  let unlocked = 0;         // highest stage the player may pick (0..2)

  // player
  let playerHp = T.playerHp;
  let charge = 0;
  let coffees = T.coffees;
  let action = 'free';      // 'free' | 'windup' | 'recover' | 'stun'
  let actionTimer = 0;
  let actionTotal = 0;
  let windupLevel = 0;
  let gatherProgress = 0;
  let gatherIdle = 0;       // how long the partial gather progress has been waiting (sign none/ward)
  let sparkTimes = [];      // fight clock of the player's recent faiscas
  let mendProgress = 0;
  let mendGraceLeft = 0;
  let wardStamina = T.wardStamina;
  let wardBroken = false;
  let wardBrokenLeft = 0;
  let wardUp = false;
  let wardUpFor = 0;

  // sign tracking
  let signRead = 'none';    // what the hand is making right now
  let signTime = 0;         // how long it has been read continuously
  let committed = 'none';   // the committed sign (all rules use this one)
  let prevCommitted = 'none';
  let commitTime = 0;       // how long the committed sign has been committed
  let dropTime = 0;         // how long the committed sign has been missing (raw 'none')
  let noneFor = 0;          // how long no sign has been read

  // printer
  let printerHp = T.printerHp;
  let pState = 'idle';      // 'idle' | 'gather' | 'spark' | 'blast' | 'ward' | 'stun' | 'burst' | 'repair'
  let pTimer = 0;
  let pTotal = 0;
  let pCharge = 0;
  let pGather = 0;
  let pWardCd = 0;
  let burstLeft = 0;        // sparks of the running burst still to fire (the first one included while it winds up)
  let repairsStarted = 0;   // repairs started this fight (the cap is T.repairMax)

  // projectiles in flight: { id, owner, kind, level, damage, total, left }
  let projectiles = [];
  let nextId = 1;

  function play(name) { ctx.sfx.play(name); }
  // ctx.onSpellEvent (optional, tests and tools only) sees every event the view is told about.
  function ev(type, data) {
    view.event(type, data || {});
    if (typeof ctx.onSpellEvent === 'function') ctx.onSpellEvent(type, data || {});
  }

  // ---------------------------------------------------------------- setup

  // ---- progress (which stages the player may pick), kept in ctx.storage or, in a browser, localStorage ----

  function storage() {
    try {
      if (ctx.storage && typeof ctx.storage.get === 'function' && typeof ctx.storage.set === 'function') return ctx.storage;
      if (typeof window !== 'undefined' && globalThis.localStorage) {
        const ls = globalThis.localStorage;
        return { get: (k) => ls.getItem(k), set: (k, v) => ls.setItem(k, v) };
      }
    } catch { /* storage blocked: progress just lives in memory */ }
    return null;
  }

  function loadUnlocked() {
    try {
      const st = storage();
      const n = st ? parseInt(st.get(STORAGE_KEY), 10) : NaN;
      unlocked = Number.isFinite(n) ? Math.max(0, Math.min(LAST_STAGE, n)) : 0;
    } catch { unlocked = 0; }
  }

  function saveUnlocked() {
    try {
      const st = storage();
      if (st) st.set(STORAGE_KEY, String(unlocked));
    } catch { /* ignore */ }
  }

  function resetFight() {
    T = tuningFor(stage);
    playerHp = T.playerHp;
    charge = 0;
    coffees = T.coffees;
    action = 'free';
    actionTimer = 0;
    actionTotal = 0;
    windupLevel = 0;
    gatherProgress = 0;
    gatherIdle = 0;
    sparkTimes = [];
    mendProgress = 0;
    mendGraceLeft = 0;
    wardStamina = T.wardStamina;
    wardBroken = false;
    wardBrokenLeft = 0;
    wardUp = false;
    wardUpFor = 0;
    signRead = 'none';
    signTime = 0;
    committed = 'none';
    prevCommitted = 'none';
    commitTime = 0;
    dropTime = 0;
    noneFor = 0;
    printerHp = T.printerHp;
    pState = 'idle';
    pTimer = idleGapFor(printerHp, T);
    pTotal = pTimer;
    pCharge = 0;
    pGather = 0;
    pWardCd = 0;
    burstLeft = 0;
    repairsStarted = 0;
    projectiles = [];
    nextId = 1;
    clock = 0;
    winner = null;
    overTime = 0;
    ev('stage', { stage, villain: VILLAINS[stage].id });
  }

  // Set up a fight against villain n and show its intro (no tutorial, no select).
  function beginStage(n) {
    stage = Math.max(0, Math.min(LAST_STAGE, n | 0));
    view.reset();
    resetFight();
    resetSigns(emptyHand());
    beginIntro();
  }

  function toSelect() {
    view.reset();
    resetFight();
    resetSigns(emptyHand());
    phase = 'select';
  }

  // After the tutorial (or straight away once it has been seen): the stage select if there is a choice to make.
  function afterTutorial() {
    if (unlocked > 0) toSelect();
    else beginIntro();
  }

  function resetSigns(hand) {
    signRead = readSign(hand);
    signTime = 0;
    committed = 'none';
    prevCommitted = 'none';
    commitTime = 0;
    noneFor = 0;
  }

  function beginIntro() {
    phase = 'intro';
    timer = T.introTime;
    ev('intro', {});
  }

  function beginFight() {
    phase = 'fight';
    resetSigns(lastHand);   // idleness before the fight (tutorial, intro) must not count as being read
    play('go');
    ev('fight', {});
  }

  function finishTutorial() {
    tutorialDone = true;
    play('go');
    ev('tutorialDone', {});
    afterTutorial();
  }

  function endGame(who) {
    phase = 'over';
    winner = who;
    overTime = 0;
    wardUp = false;
    play(who === 'player' ? 'win' : 'gameover');
    ev('over', { winner: who, stage, last: stage >= LAST_STAGE });
    if (who === 'player' && stage < LAST_STAGE && unlocked < stage + 1) {
      unlocked = stage + 1;
      saveUnlocked();
      ev('unlocked', { stage: unlocked });
    }
  }

  function checkEnd() {
    if (phase === 'over') return;
    if (printerHp <= 0) endGame('player');
    else if (playerHp <= 0) endGame('printer');
  }

  // ---------------------------------------------------------------- sign tracking

  // The ward commits much faster than the other signs (wardSignHold); the tutorial has its own hold.
  function holdOf(sign) {
    return sign === 'ward' && T.wardSignHold > 0 ? T.wardSignHold : T.signHold;
  }

  function trackSign(d, hand) {
    const raw = readSign(hand);
    if (raw !== signRead) {
      signRead = raw;
      signTime = 0;
    } else {
      signTime += d;
    }
    prevCommitted = committed;
    let c = raw !== 'none' && signTime >= holdOf(raw) - EPS ? raw : 'none';
    // Tracking dropouts: a committed sign stays committed through up to signDropGrace of 'none' (and when the same
    // sign comes back), so a flicker neither loses the commit nor re-fires the cast edge. Another sign: no grace.
    if (prevCommitted !== 'none' && c !== prevCommitted) {
      if (raw === prevCommitted) { c = prevCommitted; dropTime = 0; }
      else if (raw === 'none' && dropTime + d <= T.signDropGrace + EPS) { dropTime += d; c = prevCommitted; }
    }
    if (raw !== 'none' && raw === c) dropTime = 0;
    committed = c;
    if (committed !== 'none' && committed === prevCommitted) commitTime += d;
    else commitTime = 0;
    if (raw === 'none') noneFor += d;
    else noneFor = 0;
  }

  // ---------------------------------------------------------------- player

  function launchPlayer(kind, level, damage) {
    if (kind === 'spark') sparkTimes.push(clock);
    projectiles.push({ id: nextId++, owner: 'player', kind, level, damage, total: T.flightTime, left: T.flightTime });
    ev('launch', { owner: 'player', kind, level, damage, flight: T.flightTime });
  }

  function launchSpell() {
    const level = windupLevel;
    const damage = T.spellDamage[Math.max(0, Math.min(T.spellDamage.length - 1, level - 1))];
    launchPlayer('spell', level, damage);
    play('blast');
    charge = 0;
    windupLevel = 0;
    action = 'recover';
    actionTimer = T.spellRecover;
    actionTotal = T.spellRecover;
  }

  function doCast() {
    if (charge <= 0) {
      launchPlayer('spark', 0, T.sparkDamage);
      play('whoosh');
      action = 'recover';
      actionTimer = T.sparkRecover;
      actionTotal = T.sparkRecover;
    } else {
      action = 'windup';
      actionTimer = T.castWindup;
      actionTotal = T.castWindup;
      windupLevel = charge;
      play('charge');
      ev('windup', { level: windupLevel });
    }
  }

  function breakWard(byBlast) {
    wardUp = false;
    wardUpFor = 0;
    wardBroken = true;
    wardBrokenLeft = T.wardBreakCooldown;
    wardStamina = 0;
    play('miss');
    ev('wardBroken', { byBlast: !!byBlast });
  }

  function hurtPlayer(damage, info) {
    const lostCharge = charge;
    const canceled = action === 'windup';
    playerHp = Math.max(0, playerHp - damage);
    charge = 0;
    windupLevel = 0;
    gatherProgress = 0;
    gatherIdle = 0;
    mendProgress = 0;
    mendGraceLeft = 0;
    const keep = action === 'recover' || action === 'stun' ? actionTimer : 0;
    action = 'stun';
    actionTimer = Math.max(T.hitStun, keep);
    actionTotal = actionTimer;
    play('hurt');
    ev('playerHit', { damage, hp: playerHp, lostCharge, canceled, brokeWard: !!(info && info.brokeWard) });
    checkEnd();
  }

  // Player free actions for this frame (after the lock timers and the sign tracking).
  function stepPlayer(d) {
    if (action === 'free' && committed === 'cast' && prevCommitted !== 'cast') doCast();
    const free = action === 'free';

    // Concentrar
    if (free && committed === 'gather' && charge < T.maxCharge) {
      gatherProgress += d;
      while (gatherProgress >= T.gatherTime - EPS && charge < T.maxCharge) {
        gatherProgress = Math.max(0, gatherProgress - T.gatherTime);
        charge += 1;
        play('charge');
        ev('charge', { charge });
      }
      gatherIdle = 0;
      if (charge >= T.maxCharge) gatherProgress = 0;
    } else if (free && gatherProgress > 0 && charge < T.maxCharge && (committed === 'ward' || committed === 'none')) {
      // gather -> block -> gather continues: the partial progress waits up to gatherGrace seconds
      gatherIdle += d;
      if (gatherIdle > T.gatherGrace + EPS) { gatherProgress = 0; gatherIdle = 0; }
    } else {
      gatherProgress = 0;
      gatherIdle = 0;
    }

    // Cafe (before the ward: while the coffee waits for a flaky thumb, a ward read must not raise the shield)
    let mendPaused = false;
    const mendOk = free && playerHp < T.playerHp && coffees > 0;
    if (mendOk && committed === 'mend') {
      mendProgress += d;
      mendGraceLeft = T.mendGrace;
      if (mendProgress >= T.mendTime - EPS) {
        mendProgress = 0;
        mendGraceLeft = 0;
        playerHp = Math.min(T.playerHp, playerHp + 1);
        coffees -= 1;
        play('heal');
        ev('mend', { hp: playerHp, coffees });
      }
    } else if (mendOk && mendProgress > 0 && mendGraceLeft > EPS) {
      mendGraceLeft -= d;
      if (mendGraceLeft <= EPS) { mendProgress = 0; mendGraceLeft = 0; } else mendPaused = true;
    } else {
      mendProgress = 0;
      mendGraceLeft = 0;
    }

    // Escudo
    if (wardBroken) {
      wardBrokenLeft -= d;
      if (wardBrokenLeft <= EPS) {
        wardBroken = false;
        wardBrokenLeft = 0;
        wardStamina = T.wardStamina;
        ev('wardReady', {});
      }
    }
    if (free && committed === 'ward' && !wardBroken && !mendPaused) {
      if (!wardUp) {
        wardUp = true;
        wardUpFor = 0;
        ev('wardUp', {});
      } else {
        wardUpFor += d;
      }
      wardStamina = Math.max(0, wardStamina - T.wardDrain * d);
      if (wardStamina <= EPS) breakWard(false);
    } else {
      if (wardUp) {
        wardUp = false;
        wardUpFor = 0;
        ev('wardDown', {});
      }
      if (!wardBroken) wardStamina = Math.min(T.wardStamina, wardStamina + T.wardRegen * d);
    }
  }

  // ---------------------------------------------------------------- printer

  function enterIdle() {
    burstLeft = 0;
    pState = 'idle';
    pTimer = idleGapFor(printerHp, T);
    pTotal = pTimer;
    pGather = 0;
  }

  function startAction(kind) {
    if (kind === 'gather') {
      pState = 'gather';
      pGather = 0;
      pTimer = 0;
      pTotal = 0;
      play('charge');
    } else if (kind === 'spark') {
      pState = 'spark';
      pTimer = T.printerSparkWindup;
      pTotal = pTimer;
    } else if (kind === 'blast') {
      pState = 'blast';
      pTimer = T.printerBlastWindup;
      pTotal = pTimer;
      play('charge');
    } else if (kind === 'ward') {
      pState = 'ward';
      pTimer = T.printerWardTime;
      pTotal = pTimer;
      play('open');
    } else if (kind === 'burst') {
      pState = 'burst';
      burstLeft = T.burstCount;
      pTimer = T.burstWindup;
      pTotal = pTimer;
      play('charge');
    } else if (kind === 'repair') {
      pState = 'repair';
      repairsStarted += 1;
      pTimer = T.repairTime;
      pTotal = pTimer;
      play('open');
    }
    ev('printerAction', { action: kind, charge: pCharge });
  }

  // What the printer does next. rng is called once for a read check (only if a reading applies and its
  // chance is rolled) and, when that did not decide, once for the weighted pick.
  function recentSparks() {
    let n = 0;
    for (const t of sparkTimes) if (clock - t <= T.sparkReadWindow + EPS) n += 1;
    return n;
  }

  function playerReading() {
    if (recentSparks() >= T.sparkReadCount && pWardCd <= EPS) return 'ward';
    if (committed === 'gather' && commitTime >= T.aiReaction) return 'spark';
    if (noneFor >= T.idleRead) return 'spark';
    if (wardUp && wardUpFor >= T.wardRead) return pCharge >= 2 ? 'blast' : 'gather';
    return null;
  }

  function decide() {
    const mood = moodFor(printerHp, T);
    const reading = playerReading();
    if (reading && ctx.rng() < T.readChance[mood]) return reading;
    const w = aiWeights(mood, pCharge, pWardCd > EPS, T);
    // A repair only makes sense when it would heal the full amount, and only a few times per fight.
    if (w.repair && !(printerHp <= T.printerHp - T.repairHeal && repairsStarted < T.repairMax)) w.repair = 0;
    return pickWeighted(w, ctx.rng());
  }

  function launchPrinter(kind, level, damage) {
    projectiles.push({ id: nextId++, owner: 'printer', kind, level, damage, total: T.printerFlight, left: T.printerFlight });
    ev('launch', { owner: 'printer', kind, level, damage, flight: T.printerFlight });
  }

  function stepPrinter(d) {
    if (pWardCd > 0) pWardCd = Math.max(0, pWardCd - d);
    if (pState === 'idle') {
      pTimer -= d;
      if (pTimer <= EPS) startAction(decide());
    } else if (pState === 'gather') {
      pGather += d;
      while (pState === 'gather' && pGather >= T.printerGatherTime - EPS) {
        pGather = Math.max(0, pGather - T.printerGatherTime);
        pCharge = Math.min(T.maxCharge, pCharge + 1);
        ev('printerCharge', { charge: pCharge });
        if (pCharge >= T.maxCharge || ctx.rng() < T.releaseChance[moodFor(printerHp, T)]) startAction('blast');
      }
    } else if (pState === 'spark') {
      pTimer -= d;
      if (pTimer <= EPS) {
        launchPrinter('spark', 0, T.printerSparkDamage);
        play('whoosh');
        enterIdle();
      }
    } else if (pState === 'blast') {
      pTimer -= d;
      if (pTimer <= EPS) {
        const level = pCharge;
        launchPrinter('blast', level, level);
        play('blast');
        pCharge = 0;
        enterIdle();
      }
    } else if (pState === 'burst') {
      // The wind-up is the tell; then burstCount ordinary sparks, burstGap apart. Not interruptible, like a spark.
      pTimer -= d;
      if (pTimer <= EPS) {
        launchPrinter('spark', 0, T.printerSparkDamage);
        play('whoosh');
        burstLeft -= 1;
        if (burstLeft > 0) { pTimer = T.burstGap; pTotal = pTimer; } else enterIdle();
      }
    } else if (pState === 'repair') {
      pTimer -= d;
      if (pTimer <= EPS) {
        const heal = Math.max(0, Math.min(T.repairHeal, T.printerHp - printerHp));
        printerHp += heal;
        play('heal');
        ev('printerRepair', { heal, hp: printerHp });
        enterIdle();
      }
    } else if (pState === 'ward') {
      pTimer -= d;
      if (pTimer <= EPS) {
        pWardCd = T.printerWardCooldown;
        ev('printerWardDown', {});
        enterIdle();
      }
    } else if (pState === 'stun') {
      pTimer -= d;
      if (pTimer <= EPS) enterIdle();
    }
  }

  // A hit on the printer. `level` is 0 for a faisca, 1..3 for a feitico. A reflect ignores the printer's ward.
  function hitPrinter(damage, level, reflect) {
    if (phase === 'over') return;
    if (pState === 'ward' && !reflect) {
      if (level >= T.printerWardBreakLevel) {
        pWardCd = T.printerWardCooldown;
        play('miss');
        ev('printerWardBroken', {});
        enterIdle();
      } else {
        play('block');
        const absorbed = level === 0 && T.absorbCharge > 0;
        if (absorbed) {
          pCharge = Math.min(T.maxCharge, pCharge + T.absorbCharge);
          ev('printerCharge', { charge: pCharge });
        }
        ev('printerBlock', { level, absorbed });
        return;
      }
    }
    printerHp = Math.max(0, printerHp - damage);
    const interrupt = pState === 'gather' || pState === 'blast';
    const lostCharge = interrupt ? pCharge : 0;
    play('hit');
    ev('printerHit', { damage, level, hp: printerHp, reflect: !!reflect, interrupted: interrupt, mood: moodFor(printerHp, T) });
    if (interrupt) {
      pCharge = 0;
      pGather = 0;
      pState = 'stun';
      pTimer = T.printerStun;
      pTotal = pTimer;
      ev('printerInterrupted', { lostCharge });
    } else if (pState === 'repair' && damage > 0 && printerHp > 0) {
      // Any damage while it repairs: no heal, and it is stunned like an interrupted gather.
      pState = 'stun';
      pTimer = T.printerStun;
      pTotal = pTimer;
      ev('printerRepairInterrupted', {});
    }
    checkEnd();
  }

  // ---------------------------------------------------------------- projectiles

  function resolveOnPlayer(p) {
    if (wardUp) {
      if (wardUpFor <= T.perfectWindow + EPS) {
        charge = Math.min(T.maxCharge, charge + 1);
        play('combo');
        ev('wardPerfect', { kind: p.kind, level: p.level, charge });
        hitPrinter(T.reflectDamage, 0, true);
      } else if (p.kind === 'blast' && p.level >= T.wardBreakLevel) {
        breakWard(true);
        hurtPlayer(Math.max(1, p.damage - T.wardBreakReduction), { brokeWard: true });
      } else {
        play('block');
        ev('wardBlock', { kind: p.kind, level: p.level });
      }
    } else {
      hurtPlayer(p.damage);
    }
  }

  function stepProjectiles() {
    if (!projectiles.length) return;
    const due = [];
    const keep = [];
    for (const p of projectiles) (p.left <= EPS ? due : keep).push(p);
    projectiles = keep;
    for (const p of due) {
      if (phase === 'over') break;
      if (p.owner === 'player') hitPrinter(p.damage, p.level, false);
      else resolveOnPlayer(p);
    }
  }

  // ---------------------------------------------------------------- phases

  function stepTutorial(hand) {
    if (hand.pinchStart && ctx.kit.hit(hand, SKIP_BTN.x, SKIP_BTN.y, SKIP_BTN.w, SKIP_BTN.h)) {
      play('click');
      finishTutorial();
      return;
    }
    const target = SIGN_ORDER[tutorialStep];
    if (signRead === target && signTime >= T.tutorialHold - EPS) {
      tutorialStep += 1;
      play('pop');
      ev('tutorialStep', { step: tutorialStep, sign: target });
      if (tutorialStep >= SIGN_ORDER.length) finishTutorial();
    }
  }

  function stepFight(d, hand) {
    if (hand.pinchStart && ctx.kit.hit(hand, HELP_BTN.x, HELP_BTN.y, HELP_BTN.w, HELP_BTN.h)) {
      phase = 'help';
      play('click');
      ev('help', { open: true });
      return;
    }
    clock += d;
    for (const p of projectiles) p.left -= d;   // projectiles launched later this frame keep their full flight

    // Player lock timers.
    if (action !== 'free') {
      actionTimer -= d;
      if (actionTimer <= EPS) {
        if (action === 'windup') launchSpell();
        else { action = 'free'; actionTimer = 0; actionTotal = 0; }
      }
    }

    trackSign(d, hand);
    stepPlayer(d);
    stepPrinter(d);
    stepProjectiles();
  }

  // "Again" on the end screen: next stage after a win (back to the select after the last one), the same stage after a loss.
  function afterEnd() {
    if (winner === 'player') {
      if (stage < LAST_STAGE) beginStage(stage + 1);
      else toSelect();
    } else beginStage(stage);
  }

  function stepSelect(hand) {
    if (!hand.pinchStart) return;
    for (let i = 0; i < STAGE_CARDS.length && i < VILLAINS.length; i++) {
      const c = STAGE_CARDS[i];
      if (!ctx.kit.hit(hand, c.x, c.y, c.w, c.h)) continue;
      if (i <= unlocked) {
        play('click');
        beginStage(i);
      } else play('miss');
      return;
    }
  }

  function step(d, hand) {
    if (phase === 'over') {
      overTime += d;
      if (overTime < T.endGuard) return;
      const act = ctx.kit.endScreenAction(ctx, hand);
      if (act === 'again') afterEnd();
      else if (act === 'exit') ctx.exit();
      return;
    }
    if (phase === 'select') {
      stepSelect(hand);
      return;
    }
    if (phase === 'help') {
      if (hand.pinchStart) {
        phase = 'fight';
        resetSigns(hand);
        play('click');
        ev('help', { open: false });
      }
      return;
    }
    if (phase === 'tutorial') {
      trackSign(d, hand);
      stepTutorial(hand);
      return;
    }
    if (phase === 'intro') {
      trackSign(d, hand);
      timer -= d;
      if (timer <= EPS) beginFight();
      return;
    }
    stepFight(d, hand);
  }

  // ---------------------------------------------------------------- snapshots

  function tutorialProgress() {
    if (phase !== 'tutorial') return 0;
    const target = SIGN_ORDER[tutorialStep];
    return signRead === target ? Math.min(1, signTime / T.tutorialHold) : 0;
  }

  // The full internal picture, handed to the view every frame (live arrays, read-only by convention).
  function againLabel() {
    if (winner === 'player') return stage < LAST_STAGE ? TEXT.next : TEXT.again;
    return winner === 'printer' ? TEXT.retry : TEXT.again;
  }

  function snapshot() {
    return {
      phase,
      stage, stageCount: VILLAINS.length, unlocked, villain: VILLAINS[stage], tuning: T,
      printerMaxHp: T.printerHp, burstLeft, repairsLeft: Math.max(0, T.repairMax - repairsStarted), againLabel: againLabel(),
      clock,
      playerHp, printerHp, charge, coffees,
      wardStamina, wardBroken, wardBrokenLeft, wardUp, wardUpFor,
      playerAction: action, actionTimer, actionTotal, windupLevel,
      gatherProgress: gatherProgress / T.gatherTime,
      mendProgress: mendProgress / T.mendTime,
      sign: committed, signRead, signAge: committed !== 'none' && committed === signRead ? Math.max(signTime, commitTime + holdOf(committed)) : signTime,
      signProgress: signRead === 'none' ? 0 : Math.min(1, signTime / holdOf(signRead)),
      printerState: pState, printerTimer: pTimer, printerTotal: pTotal, printerCharge: pCharge,
      printerGather: pGather / T.printerGatherTime, printerWardCooldown: pWardCd,
      mood: moodFor(printerHp, T),
      projectiles,
      tutorialStep, tutorialProgress: tutorialProgress(),
      overTime, winner,
    };
  }

  const api = {
    start() {
      stage = 0;
      view.reset();
      resetFight();
      tutorialStep = 0;
      resetSigns(emptyHand());
      if (tutorialDone) afterTutorial();
      else phase = 'tutorial';
    },

    // Tests and tools: skip the tutorial and the select, set up villain n and begin its intro. `unlocked` is untouched.
    startStage(n) {
      tutorialStep = 0;
      beginStage(n);
    },

    update(dt, hand) {
      const d = Number.isFinite(dt) && dt > 0 ? dt : 0;
      lastHand = hand || emptyHand();
      if (d > 0) step(d, lastHand);
      view.update(d, snapshot(), lastHand);
    },

    draw(g) {
      view.draw(g, snapshot(), lastHand);
      if (phase === 'over') {
        const v = VILLAINS[stage];
        const t = winner === 'player' ? v.win : v.lose;
        ctx.kit.endScreen(g, ctx, lastHand || emptyHand(), { title: t.title, lines: t.lines, againLabel: againLabel() });
      }
    },

    stop() { view.release(); },

    get state() {
      return {
        phase, playerHp, printerHp, charge, wardStamina, wardBroken, wardUp, coffees,
        playerAction: action, sign: committed, printerState: pState, printerCharge: pCharge,
        mood: moodFor(printerHp, T), winner,
        stage, villain: VILLAINS[stage].id,
      };
    },

    // Extra, NOT part of `state`: the internal picture (tutorial step, projectiles, timers) for tests and tools.
    get info() {
      const s = snapshot();
      return { ...s, projectiles: s.projectiles.map((p) => ({ ...p })) };
    },
  };

  loadUnlocked();
  api.start();
  return api;
}

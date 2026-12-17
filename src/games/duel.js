// Duelo com a Impressora: the player fights a possessed office printer using hand poses.
// Rules: SPEC.md section 2. Contract: CONTRACTS.md section 3 and section 12 (v3 look and feel).
// Time comes only from dt, randomness only from ctx.rng() (and only for choosing attacks).
// This file holds the rules. How the duel looks lives in ./duel/ (printer rig, scene, HUD, view),
// which is told what happened through view.event(...) and never touches the rules.
import { emptyHand } from '../core/handstate.js';
import { createView } from './duel/view.js';

export const meta = { id: 'duel', title: 'Duelo com a Impressora', icon: 'icon_duel' };

export const TUNING = {
  PLAYER_HP: 5,
  PRINTER_HP: 12,
  // Attack choice weights (rng). `tray` can never follow `tray`.
  WEIGHTS: { jam: 0.40, toner: 0.35, tray: 0.25 },
  // Pose required to counter each attack, and how long (seconds) it must have been held.
  POSE: { jam: 'fist', toner: 'palm', tray: 'victory' },
  HOLD: { jam: 0.3, toner: 0.5, tray: 0.5 },
  // Damage dealt to the printer by a successful counter, and to the player by a failed one.
  PRINTER_DAMAGE: { toner: 2, tray: 3 },
  PLAYER_DAMAGE: 1,
  // Timing tiers by printer HP: HP > MID_HP_MAX is "high"; HP <= MID_HP_MAX is "mid"; HP <= LOW_HP_MAX is "low".
  MID_HP_MAX: 6,
  LOW_HP_MAX: 3,
  TELEGRAPH: { high: 1.5, mid: 1.2, low: 1.0 },
  GAP: { high: 1.2, mid: 0.8, low: 0.6 },
  RESOLVE_TIME: 0.6,
  INTRO_TIME: 2.0,
  // Heal (thumb up).
  HEAL_HOLD: 1.0,
  HEAL_COOLDOWN: 6.0,
  HEAL_AMOUNT: 1,
  // Printer looks angry at or below this HP.
  ANGRY_HP: 6,
  // Seconds after the duel ends before the end-screen buttons accept a pinch.
  END_GUARD: 0.5,
};

// Fury tiers (printer HP crossing MID_HP_MAX and LOW_HP_MAX): 0 high, 1 mid, 2 low.
const TIER_INDEX = { high: 0, mid: 1, low: 2 };

export const TEXT = {
  intro: 'A impressora foi possuída!',
  idle: 'Prepare-se…',
  names: { jam: 'Rajada de papel!', toner: 'Rajada de toner!', tray: 'Bandeja aberta!' },
  hints: { jam: 'PUNHO = Firewall', toner: 'MÃO ABERTA = Interromper', tray: 'V = Tiro duplo' },
  outcomes: {
    blocked: 'Bloqueado!',
    interrupted: 'Interrompido!',
    crit: 'Tiro duplo! Crítico!',
    hurt: 'Você levou dano!',
    missed: 'Perdeu a chance…',
  },
  poses: {
    none: 'Nenhuma pose', fist: 'Punho', palm: 'Mão aberta', victory: 'V (vitória)',
    thumb_up: 'Joinha', point: 'Apontar',
  },
  noHand: 'Nenhuma mão',
  heal: 'Joinha = Café (+1)',
  you: 'VOCÊ',
  printer: 'IMPRESSORA',
  coffee: 'Café',
  fury: 'A impressora está furiosa!',
  showHand: 'Mostre a mão',
  armed: 'PRONTO!',
  win: { title: 'Você exorcizou a impressora!', lines: ['A impressora foi desligada.', 'O escritório está salvo!'] },
  lose: { title: 'A impressora venceu…', lines: ['Você foi vencido pelo toner.', 'Tente de novo!'] },
};

const EPS = 1e-9;

// ---- Pure rule helpers (exported for tests) ----

// Weighted pick with one rng() call. If the last attack was `tray`, tray is excluded.
export function pickAttack(rng, lastAttack) {
  const w = TUNING.WEIGHTS;
  const total = lastAttack === 'tray' ? w.jam + w.toner : w.jam + w.toner + w.tray;
  const x = rng() * total;
  if (x < w.jam) return 'jam';
  if (x < w.jam + w.toner) return 'toner';
  return lastAttack === 'tray' ? 'toner' : 'tray';
}

export function tierFor(printerHp) {
  if (printerHp <= TUNING.LOW_HP_MAX) return 'low';
  if (printerHp <= TUNING.MID_HP_MAX) return 'mid';
  return 'high';
}

export function timingsFor(printerHp) {
  const tier = tierFor(printerHp);
  return { telegraph: TUNING.TELEGRAPH[tier], gap: TUNING.GAP[tier] };
}

// Is this hand currently performing the counter pose for `attack`, held long enough?
export function isCounter(attack, hand) {
  if (!attack || !hand || !hand.present) return false;
  return hand.pose === TUNING.POSE[attack] && hand.poseHeld >= TUNING.HOLD[attack];
}

export function canHeal(hand, cooldown, playerHp) {
  return !!hand && hand.present && hand.pose === 'thumb_up' && hand.poseHeld >= TUNING.HEAL_HOLD
    && cooldown <= 0 && playerHp < TUNING.PLAYER_HP;
}

// ---- Game ----

export function createGame(ctx) {
  const view = createView(ctx, { TUNING, TEXT });
  let phase = 'intro';
  let playerHp = TUNING.PLAYER_HP;
  let printerHp = TUNING.PRINTER_HP;
  let attack = null;
  let lastAttack = null;
  let winner = null;
  let lastOutcome = null;
  let healCooldown = 0;
  let timer = 0;          // seconds left in the current intro / idle / resolve / telegraph
  let telegraphTime = 0;  // total length of the current telegraph
  let lastHand = emptyHand();
  let overTime = 0;

  function play(name) { ctx.sfx.play(name); }

  function enterIdle() {
    phase = 'idle';
    attack = null;
    timer = timingsFor(printerHp).gap;
  }

  function startTelegraph() {
    attack = pickAttack(ctx.rng, lastAttack);
    lastAttack = attack;
    telegraphTime = timingsFor(printerHp).telegraph;
    timer = telegraphTime;
    phase = 'telegraph';
    play('charge');
    view.event('telegraph', { attack, length: telegraphTime });
  }

  function endGame(who) {
    phase = 'over';
    winner = who;
    play(who === 'player' ? 'win' : 'gameover');
    view.event('over', { winner: who });
  }

  function resolve(outcome) {
    lastOutcome = outcome;
    phase = 'resolve';
    timer = TUNING.RESOLVE_TIME;
    if (printerHp <= 0) endGame('player');
    else if (playerHp <= 0) endGame('printer');
  }

  function hurtPlayer() {
    playerHp = Math.max(0, playerHp - TUNING.PLAYER_DAMAGE);
    play('hurt');
    view.event('hurt', { attack, hp: playerHp });
    resolve('hurt');
  }

  function maybeHeal(hand) {
    if (!canHeal(hand, healCooldown, playerHp)) return;
    playerHp = Math.min(TUNING.PLAYER_HP, playerHp + TUNING.HEAL_AMOUNT);
    healCooldown = TUNING.HEAL_COOLDOWN;
    play('heal');
    view.event('heal', { hp: playerHp });
  }

  // A successful counter: the printer loses HP. The look of the hit (and of a fury tier crossing) is the view's job.
  function hitPrinter(amount, sound, outcome) {
    const before = printerHp;
    printerHp = Math.max(0, printerHp - amount);
    play(sound);
    view.event(outcome, { printerHp });
    if (printerHp > 0 && tierFor(printerHp) !== tierFor(before)) {
      view.event('fury', { tier: TIER_INDEX[tierFor(printerHp)] });
    }
    resolve(outcome);
  }

  function updateTelegraph(hand) {
    // Toner and tray can be countered at any time during the telegraph; jam only at its end.
    if (attack === 'toner' && isCounter('toner', hand)) {
      hitPrinter(TUNING.PRINTER_DAMAGE.toner, 'blast', 'interrupted');
      return;
    }
    if (attack === 'tray' && isCounter('tray', hand)) {
      hitPrinter(TUNING.PRINTER_DAMAGE.tray, 'hit', 'crit');
      return;
    }
  }

  // The rules for one frame. The view is advanced separately, afterwards.
  function step(dt, hand) {
    lastHand = hand || emptyHand();

    if (phase === 'over') {
      overTime += dt;
      if (overTime < TUNING.END_GUARD) return;
      const action = ctx.kit.endScreenAction(ctx, lastHand);
      if (action === 'again') api.start();
      else if (action === 'exit') ctx.exit();
      return;
    }

    if (healCooldown > 0) healCooldown = Math.max(0, healCooldown - dt);

    if (phase === 'intro') {
      timer -= dt;
      if (timer <= EPS) enterIdle();
      return;
    }

    if (phase === 'idle') {
      maybeHeal(lastHand);
      timer -= dt;
      if (timer <= EPS) startTelegraph();
      return;
    }

    if (phase === 'telegraph') {
      maybeHeal(lastHand);
      updateTelegraph(lastHand);
      if (phase !== 'telegraph') return;
      timer -= dt;
      if (timer <= EPS) {
        // The telegraph just ended.
        if (attack === 'jam' && isCounter('jam', lastHand)) {
          play('block');
          view.event('blocked', {});
          resolve('blocked');
        } else if (attack === 'tray') {
          view.event('missed', {});
          resolve('missed');
        } else {
          hurtPlayer();
        }
      }
      return;
    }

    if (phase === 'resolve') {
      timer -= dt;
      if (timer <= EPS) enterIdle();
    }
  }

  function snapshot() {
    return { phase, playerHp, printerHp, attack, winner, lastOutcome, healCooldown, timer, telegraphTime };
  }

  const api = {
    start() {
      phase = 'intro';
      playerHp = TUNING.PLAYER_HP;
      printerHp = TUNING.PRINTER_HP;
      attack = null;
      lastAttack = null;
      winner = null;
      lastOutcome = null;
      healCooldown = 0;
      timer = TUNING.INTRO_TIME;
      telegraphTime = 0;
      overTime = 0;
      view.reset();
    },

    update(dt, hand) {
      step(dt, hand);
      view.update(dt, snapshot(), lastHand);
    },

    draw(g) {
      const s = snapshot();
      view.draw(g, s, lastHand);
      if (phase === 'over') {
        const t = winner === 'player' ? TEXT.win : TEXT.lose;
        ctx.kit.endScreen(g, ctx, lastHand || emptyHand(), { title: t.title, lines: t.lines });
      }
    },

    stop() { view.release(); },

    get state() {
      return { phase, playerHp, printerHp, attack, winner, lastOutcome, healCooldown };
    },
  };

  api.start();
  return api;
}

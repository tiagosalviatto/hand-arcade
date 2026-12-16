// Duelo com a Impressora: the player fights a possessed office printer using hand poses.
// Rules: SPEC.md section 2. Contract: CONTRACTS.md section 3.
// Time comes only from dt, randomness only from ctx.rng().
import { emptyHand } from '../core/handstate.js';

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
  let clock = 0;          // animation time only (sum of dt)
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
  }

  function endGame(who) {
    phase = 'over';
    winner = who;
    play(who === 'player' ? 'win' : 'gameover');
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
    resolve('hurt');
  }

  function maybeHeal(hand) {
    if (!canHeal(hand, healCooldown, playerHp)) return;
    playerHp = Math.min(TUNING.PLAYER_HP, playerHp + TUNING.HEAL_AMOUNT);
    healCooldown = TUNING.HEAL_COOLDOWN;
    play('heal');
  }

  function updateTelegraph(hand) {
    // Toner and tray can be countered at any time during the telegraph; jam only at its end.
    if (attack === 'toner' && isCounter('toner', hand)) {
      printerHp = Math.max(0, printerHp - TUNING.PRINTER_DAMAGE.toner);
      play('blast');
      resolve('interrupted');
      return;
    }
    if (attack === 'tray' && isCounter('tray', hand)) {
      printerHp = Math.max(0, printerHp - TUNING.PRINTER_DAMAGE.tray);
      play('hit');
      resolve('crit');
      return;
    }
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
      clock = 0;
      overTime = 0;
    },

    update(dt, hand) {
      lastHand = hand || emptyHand();
      clock += dt;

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
            resolve('blocked');
          } else if (attack === 'tray') {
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
    },

    draw(g) { drawScene(g, ctx, snapshot(), clock, lastHand); },

    stop() { /* nothing held */ },

    get state() {
      return { phase, playerHp, printerHp, attack, winner, lastOutcome, healCooldown };
    },
  };

  function snapshot() {
    return { phase, playerHp, printerHp, attack, winner, lastOutcome, healCooldown, timer, telegraphTime };
  }

  api.start();
  return api;
}

// ---- Drawing ----

function drawScene(g, ctx, s, clock, hand) {
  const { kit, art, W, H } = ctx;
  const PAL = kit.PAL;
  const telegraphing = s.phase === 'telegraph';

  // Desktop and window.
  g.fillStyle = PAL.desk;
  g.fillRect(0, 0, W, H);
  kit.panel(g, 30, 20, 1220, 680, { title: meta.title });

  // Left column: player HP.
  kit.text(g, 'Você', 70, 112, { size: 28, bold: true });
  for (let i = 0; i < TUNING.PLAYER_HP; i++) {
    art.draw(g, 'heart', 210 + i * 54, 100, 46, { alpha: i < s.playerHp ? 1 : 0.25 });
  }

  // Printer HP.
  kit.text(g, 'Impressora', 70, 182, { size: 28, bold: true });
  kit.bar(g, 70, 196, 450, 36, s.printerHp / TUNING.PRINTER_HP, {
    color: PAL.red, label: `${Math.max(0, s.printerHp)} / ${TUNING.PRINTER_HP}`,
  });

  // Status / hint box.
  drawStatusBox(g, kit, s, hand);

  // Readout of what the camera sees.
  const seen = hand && hand.present ? (TEXT.poses[hand.pose] || TEXT.poses.none) : TEXT.noHand;
  kit.text(g, `Detectando: ${seen}`, 70, 526, { size: 26, bold: true, color: PAL.blue });

  // Coffee / heal indicator.
  art.draw(g, 'coffee', 100, 600, 64);
  kit.text(g, TEXT.heal, 150, 598, { size: 26, bold: true });
  if (s.healCooldown > 0) {
    kit.text(g, `Café esfriando: ${Math.ceil(s.healCooldown)} s`, 150, 636, { size: 22, color: PAL.red });
  } else if (s.playerHp >= TUNING.PLAYER_HP) {
    kit.text(g, 'Vida cheia', 150, 636, { size: 22, color: PAL.shadow });
  } else {
    kit.text(g, 'Pronto!', 150, 636, { size: 22, color: PAL.green });
  }

  // Printer and effects.
  drawPrinter(g, art, s, clock, telegraphing);

  if (s.phase === 'over') {
    const won = s.winner === 'player';
    const t = won ? TEXT.win : TEXT.lose;
    kit.endScreen(g, ctx, hand || emptyHand(), { title: t.title, lines: t.lines });
  }
}

function drawStatusBox(g, kit, s, hand) {
  const PAL = kit.PAL;
  const x = 70, y = 270, w = 560, h = 220;
  kit.panel(g, x, y, w, h, { sunken: true });
  const cx = x + w / 2;
  if (s.phase === 'intro') {
    kit.text(g, TEXT.intro, cx, y + 120, { size: 32, bold: true, align: 'center' });
  } else if (s.phase === 'idle') {
    kit.text(g, TEXT.idle, cx, y + 120, { size: 34, bold: true, align: 'center' });
  } else if (s.phase === 'telegraph' && s.attack) {
    kit.text(g, TEXT.names[s.attack], cx, y + 50, { size: 32, bold: true, align: 'center', color: PAL.red });
    kit.text(g, TEXT.hints[s.attack], cx, y + 100, { size: 32, bold: true, align: 'center', color: PAL.blue });
    const frac = s.telegraphTime > 0 ? s.timer / s.telegraphTime : 0;
    kit.bar(g, x + 20, y + 125, w - 40, 30, frac, { color: PAL.red, label: 'Tempo' });
    const need = TUNING.HOLD[s.attack];
    const holding = hand && hand.present && hand.pose === TUNING.POSE[s.attack];
    if (holding) {
      kit.bar(g, x + 20, y + 170, w - 40, 30, Math.min(1, hand.poseHeld / need), {
        color: PAL.green, label: 'Segure a pose',
      });
    }
  } else if (s.lastOutcome) {
    const good = s.lastOutcome === 'blocked' || s.lastOutcome === 'interrupted' || s.lastOutcome === 'crit';
    const color = good ? PAL.green : (s.lastOutcome === 'hurt' ? PAL.red : PAL.shadow);
    kit.text(g, TEXT.outcomes[s.lastOutcome], cx, y + 120, { size: 36, bold: true, align: 'center', color });
  }
}

function drawPrinter(g, art, s, clock, telegraphing) {
  const px = 940, py = 380;
  const shakeX = telegraphing ? Math.sin(clock * 70) * 5 : 0;
  const shakeY = telegraphing ? Math.cos(clock * 55) * 3 : 0;

  let sprite = 'printer';
  if (telegraphing && s.attack === 'tray') sprite = 'printer_open';
  else if ((telegraphing && (s.attack === 'jam' || s.attack === 'toner')) || s.printerHp <= TUNING.ANGRY_HP) sprite = 'printer_angry';
  art.draw(g, sprite, px + shakeX, py + shakeY, 400);

  if (telegraphing) {
    const prog = s.telegraphTime > 0 ? 1 - s.timer / s.telegraphTime : 0;
    if (s.attack === 'jam') {
      for (let i = 0; i < 3; i++) {
        art.draw(g, 'paper_ball', 760 - i * 10, 330 + i * 50, 56 + prog * 30, { rot: clock * 6 + i });
      }
    } else if (s.attack === 'toner') {
      art.draw(g, 'toner_blast', 770, 380, 60 + prog * 140);
    }
  } else if (s.phase === 'resolve' || s.phase === 'over') {
    switch (s.lastOutcome) {
      case 'blocked':
        art.draw(g, 'shield', 690, 380, 200);
        art.draw(g, 'paper_ball', 780, 380, 80, { rot: clock * 8 });
        break;
      case 'interrupted':
        art.draw(g, 'shockwave', px - 40, py, 320);
        break;
      case 'crit':
        art.draw(g, 'shockwave', px - 20, py, 380);
        break;
      case 'hurt':
        if (s.attack === 'toner') art.draw(g, 'toner_blast', 690, 380, 170);
        else art.draw(g, 'paper_ball', 690, 380, 110, { rot: clock * 8 });
        break;
      default:
        break;
    }
  }
}

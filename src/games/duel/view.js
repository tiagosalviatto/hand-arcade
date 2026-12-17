// Visual director of the duel. The game rules live in ../duel.js and know nothing about drawing;
// they only report what happened through view.event(...) and hand a state snapshot to view.update / view.draw.
//
// Everything here is animated from accumulated dt. dt === 0 (hit-stop) advances nothing. The only
// randomness is a small deterministic generator of our own: ctx.rng() is never touched, because the
// tests script the attack sequence through it.
import { drawPrinter } from './printer.js';
import { drawBackground, drawAmbient } from './background.js';
import { drawPrinterLayer, drawPlayerLayer, drawEffects } from './scene.js';
import { drawHud, drawHintCard, drawHealChip, drawDetectPill, drawPopups, drawHeartShards, drawVignette } from './hud.js';
import { createCosmeticRng, clamp01, lerp, seg, hash, easeOutCubic, easeInOut } from './util.js';
import {
  W, H, PX, PY, PRINTER_FRONT, MOUTH, WEAK, HX, HY, HS, SC, SHIELD, heartPos, POPUP_Y,
} from './layout.js';

// Visual tuning (seconds unless noted). Separate from the rule TUNING on purpose.
export const FX = {
  BALL_COUNT: 6,        // paper balls in a jam volley
  BALL_FLIGHT: 0.5,     // flight time of a ball; the first one lands exactly when the telegraph ends
  BALL_GAP: 0.05,       // spacing of the landings
  ORB_FLIGHT: 0.3,      // the toner orb flies at the player during the last part of an un-countered telegraph
  WAVE_DELAY: 0.2,      // shockwave travel time from the hand to the printer (interrupt)
  BOLT_DELAY: 0.22,     // double-shot travel time from the fingertips to the weak spot (crit)
  AFTER_IMPACT: 0.04,   // fury / defeat start this long after the hit that causes them
  FURY_TIME: 1.7,       // how long the printer stays enraged after crossing a tier
  FURY_RED: 2.3,        // how long the red room lighting lasts
  HURT_TIME: 0.28,      // pain face after a hit
  SMUG_TIME: 1.5,       // smug face after hurting the player
  POPUP_TIME: 1.0,
  HAND_SMOOTH: 0.05,    // time constant of the drawn hand points
  PALM_PX: 112,         // palm length of the drawn hand, in pixels
  BLEND_SLOW: 8,        // expression cross-fade speed (1/s) ...
  BLEND_FAST: 18,       // ... for pain, fury and defeat
};

const ATTACK_COLOR = { jam: '#ff9a20', toner: '#b060ff', tray: '#ffd040' };

export function createView(ctx, cfg) {
  const { TUNING: T, TEXT } = cfg;
  const rand = createCosmeticRng();
  const ghost = ctx.ghost || null;

  // ---- fx wrappers (ctx.fx may be absent in minimal contexts) ----
  const fxc = (name, a, b, c, d) => {
    const fx = ctx.fx;
    if (fx && typeof fx[name] === 'function') fx[name](a, b, c, d);
  };

  let S = null;

  function fresh() {
    const hearts = [];
    for (let i = 0; i < T.PLAYER_HP; i++) hearts.push({ a: 1, pop: 99, hurt: 99 });
    return {
      clock: 0, phase: 'intro', phaseT: 0,
      snap: null, hand: null,
      attack: null, attackT: 0, L: 1, resolveT: 0, counterAt: 0, outcome: null,
      tier: 0, playerHp: T.PLAYER_HP, healCooldown: 0,
      // printer face and reactions
      expr: 'idle', prevExpr: 'idle', mix: 1,
      impactT: 99, impactKind: null, impactAt: -1, pendingImpact: false, hurtT: 99, healT: 99, healIdx: 0, furyT: 99, furyN: 0,
      overT: -1, overWinner: null,
      lookX: -0.7, lookY: 0.1,
      possessed: false,
      // HUD
      barTarget: T.PRINTER_HP, barCur: 0, barGhost: 0, barHold: 0, introFill: 0,
      hearts, shards: [], popups: [],
      // player feedback
      shield: 0, armed: false, armedT: 99, progress: 0, healProgress: 0,
      handA: 0, handX: HX, handY: HY, pts: null, ptsValid: false, tgt: null,
      waveT0: -1, boltT0: -1,
      sched: [],
      pose: {
        expr: 'idle', prevExpr: 'idle', mix: 1, squash: 1, shakeX: 0, shakeY: 0, tray: 0, feed: 0, tint: { color: '#ff2a10', alpha: 0, mode: undefined },
        glowColor: null, glow: 1, eyeLook: { x: 0, y: 0 }, t: 0, lcd: null, eyeOpen: 1, rot: 0, sweat: 0, smoke: 0,
      },
      red: 0, light: 1,
    };
  }

  S = fresh();

  // ---- scheduling ----
  function later(delay, fn) { S.sched.push({ at: S.clock + Math.max(0, delay), fn }); }

  function popup(text, color, size, x, y, dur) {
    if (S.popups.length > 5) S.popups.shift();
    S.popups.push({ text, color, size, x, y, t0: S.clock, dur: dur || FX.POPUP_TIME });
  }

  // Place where the live hand is drawn (also where the effects aimed at the player land).
  function handPoint(dx = 0, dy = 0) { return { x: S.handX + dx, y: S.handY + dy }; }

  // ---- events from the rules ----

  function onTelegraph({ attack, length }) {
    S.attack = attack;
    S.attackT = 0;
    S.L = Math.max(0.2, length);
    S.resolveT = 0;
    S.outcome = null;
    S.counterAt = 0;
    fxc('ring', MOUTH.x, MOUTH.y, { r0: 10, r1: 80, life: 0.35, color: ATTACK_COLOR[attack] || '#fff', width: 4 });
  }

  function enterResolve(outcome) {
    S.outcome = outcome;
    S.counterAt = S.attackT;
  }

  function onBlocked() {
    enterResolve('blocked');
    const x = SC.x + SHIELD.r1;
    fxc('burst', x, SC.y, { count: 18, colors: ['#ffffff', '#bfe0ff', '#7ad8f8'], speed: [160, 420], angle: 0, spread: Math.PI * 1.1, life: [0.25, 0.55], size: [3, 6], gravity: 700, shape: 'spark', blend: 'add' });
    fxc('ring', x, SC.y, { r0: 14, r1: 110, life: 0.35, color: '#7ad8f8', width: 6 });
    fxc('hitStop', 0.04);
    fxc('shake', 0.18);
    popup(TEXT.outcomes.blocked, '#7dffa0', 60, 560, POPUP_Y);
  }

  function onHurt({ hp }) {
    enterResolve('hurt');
    S.hurtT = 0;
    const lost = Math.max(0, Math.min(T.PLAYER_HP - 1, hp));
    S.hearts[lost].hurt = 0;
    S.shards.push({ t0: S.clock, idx: lost });
    if (S.shards.length > 4) S.shards.shift();
    const h = handPoint(0, 0);
    fxc('flash', '#ff2020', 0.5, 0.25);
    fxc('shake', 0.5);
    fxc('hitStop', 0.06);
    fxc('burst', h.x + 40, h.y, { count: 18, colors: ['#ff5040', '#ffd0c0', '#ffffff'], speed: [180, 460], angle: Math.PI, spread: Math.PI * 1.6, life: [0.3, 0.7], size: [4, 8], gravity: 800, shape: 'square', blend: 'add' });
    const p = heartPos(lost);
    fxc('floatText', p.x, p.y + 30, '-1', { color: '#ff5050', size: 40, life: 0.9, rise: 50 });
    popup(TEXT.outcomes.hurt, '#ff5050', 52, 430, POPUP_Y);
  }

  function onMissed() {
    enterResolve('missed');
    popup(TEXT.outcomes.missed, '#c8c8d0', 46, 640, POPUP_Y);
  }

  // The player's counter lands: a projectile flies, the real hit comes `delay` seconds later.
  function scheduleImpact(kind, delay, printerHp) {
    S.impactAt = S.clock + delay;
    S.pendingImpact = true;
    later(delay, () => impact(kind, printerHp));
  }

  function onInterrupted({ printerHp }) {
    enterResolve('interrupted');
    S.waveT0 = S.clock;
    const h = handPoint(40, 0);
    fxc('burst', h.x, h.y, { count: 16, colors: ['#ffffff', '#7ad8f8', '#4aa8e0'], speed: [200, 520], angle: 0, spread: Math.PI * 1.2, life: [0.2, 0.5], size: [3, 6], gravity: 200, shape: 'spark', blend: 'add' });
    fxc('ring', h.x, h.y, { r0: 20, r1: 160, life: 0.35, color: '#7ad8f8', width: 8 });
    fxc('shake', 0.15);
    scheduleImpact('interrupted', FX.WAVE_DELAY, printerHp);
    popup(TEXT.outcomes.interrupted, '#7ad8f8', 60, 600, POPUP_Y);
  }

  function onCrit({ printerHp }) {
    enterResolve('crit');
    S.boltT0 = S.clock;
    const tips = S.pts && S.ptsValid ? [S.pts[8], S.pts[12]] : [handPoint(60, -80), handPoint(80, -60)];
    for (const tp of tips) {
      fxc('burst', tp.x, tp.y, { count: 8, colors: ['#fff6a0', '#ffc020', '#ffffff'], speed: [120, 380], angle: -Math.PI / 4, spread: Math.PI * 1.4, life: [0.2, 0.45], size: [3, 6], gravity: 300, shape: 'spark', blend: 'add' });
    }
    fxc('ring', tips[0].x, tips[0].y, { r0: 10, r1: 90, life: 0.3, color: '#ffe27a', width: 6 });
    fxc('shake', 0.2);
    scheduleImpact('crit', FX.BOLT_DELAY, printerHp);
    popup(TEXT.outcomes.crit, '#ffe040', 78, 640, POPUP_Y, 1.3);
  }

  // The hit on the printer: HP bar, pain, juice.
  function impact(kind, printerHp) {
    S.pendingImpact = false;
    S.impactT = 0;
    S.impactKind = kind;
    S.barTarget = Math.max(0, printerHp);
    const f = PRINTER_FRONT;
    if (kind === 'crit') {
      fxc('burst', WEAK.x, WEAK.y, { count: 30, colors: ['#fff6a0', '#ffc020', '#ffffff'], speed: [200, 620], life: [0.3, 0.8], size: [4, 9], gravity: 500, shape: 'square', blend: 'add' });
      fxc('ring', WEAK.x, WEAK.y, { r0: 20, r1: 230, life: 0.5, color: '#ffd040', width: 10 });
      fxc('ring', WEAK.x, WEAK.y, { r0: 10, r1: 150, life: 0.4, color: '#ffffff', width: 5 });
      fxc('hitStop', 0.12);
      fxc('shake', 0.75);
      fxc('flash', '#ffffff', 0.3, 0.2);
      fxc('floatText', PX + 110, PY - 150, '-3', { color: '#ffe040', size: 76, life: 1.0, rise: 90 });
    } else {
      fxc('burst', f.x, f.y, { count: 24, colors: ['#25182f', '#6a38a8', '#8a50d0', '#ffffff'], speed: [160, 480], angle: Math.PI, spread: Math.PI * 1.1, life: [0.3, 0.8], size: [4, 9], gravity: 500, shape: 'square' });
      fxc('ring', f.x, f.y + 20, { r0: 20, r1: 150, life: 0.4, color: '#7ad8f8', width: 8 });
      fxc('hitStop', 0.08);
      fxc('shake', 0.5);
      fxc('flash', '#ffffff', 0.14, 0.12);
      fxc('floatText', PX, PY - 110, '-2', { color: '#ffffff', size: 64, life: 1.0, rise: 90 });
    }
  }

  function onHeal({ hp }) {
    S.healT = 0;
    const idx = Math.max(0, Math.min(T.PLAYER_HP - 1, hp - 1));
    S.hearts[idx].pop = 0;
    S.healIdx = idx;
    const h = handPoint(0, 0);
    const p = heartPos(idx);
    fxc('burst', h.x, h.y + 60, { count: 20, colors: ['#6dff90', '#9dffb4', '#ffffff'], speed: [40, 160], angle: -Math.PI / 2, spread: Math.PI * 1.2, life: [0.6, 1.1], size: [4, 9], gravity: -120, drag: 1.2, shape: 'circle', blend: 'add' });
    fxc('ring', p.x, p.y, { r0: 14, r1: 62, life: 0.45, color: '#7dffa0', width: 6 });
    fxc('burst', p.x, p.y, { count: 10, colors: ['#6dff90', '#ffffff'], speed: [60, 220], life: [0.3, 0.6], size: [3, 6], gravity: 0, shape: 'circle', blend: 'add' });
    fxc('floatText', p.x, p.y + 34, '+1', { color: '#5dff7a', size: 44, life: 0.9, rise: 50 });
  }

  // The printer crossed a tier threshold (HP 6 or 3): the strong red flash, shown right after the hit that did it.
  function onFury({ tier }) {
    const delay = S.impactAt > S.clock ? S.impactAt - S.clock + FX.AFTER_IMPACT : 0;
    later(delay, () => fury(tier));
  }

  function fury(tier) {
    S.tier = tier;
    S.furyT = 0;
    S.furyN += 1;
    fxc('flash', '#ff2a10', 0.6, 0.45);
    fxc('shake', 0.55);
    fxc('hitStop', 0.05);
    fxc('burst', PX, PY - 60, { count: 26, colors: ['#ff5a30', '#ffb020', '#ffffff'], speed: [160, 520], angle: -Math.PI / 2, spread: Math.PI * 1.5, life: [0.4, 0.9], size: [3, 7], gravity: 300, shape: 'spark', blend: 'add' });
    fxc('ring', PX, PY, { r0: 30, r1: 330, life: 0.55, color: '#ff4030', width: 10 });
    // Flickering red pulses, spaced out so the screen never strobes faster than about 2.5 Hz.
    const pulses = [[0.45, 0.4], [0.9, 0.3], [1.4, 0.24], [1.95, 0.18]];
    for (const [at, alpha] of pulses) later(at, () => fxc('flash', '#ff2010', alpha, 0.22));
    popup(TEXT.fury, '#ff4030', 52, 640, POPUP_Y - 62, 1.4);
  }

  function onOver({ winner }) {
    const delay = S.impactAt > S.clock ? S.impactAt - S.clock + FX.AFTER_IMPACT : 0;
    later(delay, () => {
      S.overWinner = winner;
      S.overT = 0;
      if (winner === 'player') {
        fxc('flash', '#ffffff', 0.5, 0.3);
        fxc('shake', 0.5);
        fxc('burst', PX, PY - 40, { count: 40, colors: ['#ffffff', '#fff6a0', '#bfe0ff', '#ffb0a0'], speed: [160, 520], angle: -Math.PI / 2, spread: Math.PI * 1.4, life: [0.9, 1.8], size: [6, 12], gravity: 700, drag: 0.8, shape: 'paper', spin: 6 });
        fxc('ring', PX, PY, { r0: 20, r1: 300, life: 0.6, color: '#ffffff', width: 10 });
      } else {
        fxc('flash', '#ff2020', 0.35, 0.3);
        fxc('shake', 0.4);
      }
    });
  }

  const handlers = {
    telegraph: onTelegraph, blocked: onBlocked, hurt: onHurt, missed: onMissed,
    interrupted: onInterrupted, crit: onCrit, heal: onHeal, fury: onFury, over: onOver,
  };

  function event(type, data) {
    const fn = handlers[type];
    if (fn) fn(data || {});
  }

  function onArmed() {
    S.armedT = 0;
    const h = handPoint(0, 0);
    fxc('ring', h.x, h.y, { r0: 60, r1: 190, life: 0.35, color: '#7fffd4', width: 6 });
  }

  // ---- per-frame update ----

  function reset() {
    const layer = ghost && ghost.layer;
    S = fresh();
    // The duel draws the player's hand itself, in its own slot.
    if (layer && typeof layer.setMode === 'function') layer.setMode('off');
  }

  function release() {
    const layer = ghost && ghost.layer;
    if (layer && typeof layer.setMode === 'function') layer.setMode('auto');
  }

  const unitCache = {};
  function unitHand(pose) {
    if (!ghost || typeof ghost.poseHand !== 'function') return null;
    if (!unitCache[pose]) unitCache[pose] = ghost.poseHand(pose, 0);
    return unitCache[pose];
  }

  function ensureBuffers() {
    if (S.pts) return;
    S.pts = [];
    S.tgt = [];
    for (let i = 0; i < 21; i++) { S.pts.push({ x: 0, y: 0 }); S.tgt.push({ x: 0, y: 0 }); }
  }

  // Fit the player's landmarks (or the synthetic pose hand) into the hand slot.
  function targetPoints(hand, cx, cy) {
    ensureBuffers();
    const lm = hand.landmarks;
    if (lm && lm.length >= 21) {
      const asp = hand.aspect > 0 ? hand.aspect : 4 / 3;
      let mx = 0;
      let my = 0;
      const ids = [0, 5, 9, 13, 17];
      for (let i = 0; i < ids.length; i++) {
        const p = lm[ids[i]];
        if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return false;
        mx += p.x * asp;
        my += p.y;
      }
      mx /= ids.length;
      my /= ids.length;
      const palm = Math.max(0.03, Math.hypot((lm[9].x - lm[0].x) * asp, lm[9].y - lm[0].y));
      const k = FX.PALM_PX / palm;
      for (let i = 0; i < 21; i++) {
        const p = lm[i];
        if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return false;
        S.tgt[i].x = cx + (p.x * asp - mx) * k;
        S.tgt[i].y = cy + 40 + (p.y - my) * k;
      }
      return true;
    }
    const unit = unitHand(hand.pose || 'none');
    if (!unit || unit.length < 21 || typeof ghost.placeHand !== 'function') return false;
    const placed = ghost.placeHand(unit, cx, cy, HS, { mirror: false, rot: 0 });
    if (!placed || placed.length < 21) return false;
    for (let i = 0; i < 21; i++) { S.tgt[i].x = placed[i].x; S.tgt[i].y = placed[i].y; }
    return true;
  }

  function exprTarget() {
    const s = S;
    if (s.overT >= 0 && s.overWinner) return s.overWinner === 'player' ? 'defeated' : 'smug';
    if (s.phase === 'intro') return s.possessed ? 'angry' : 'idle';
    if (s.phase === 'telegraph') {
      if (s.attack === 'jam') return 'angry';
      if (s.attack === 'toner') return 'charging';
      return s.attackT < 0.1 ? 'focus' : 'open';
    }
    if (s.impactT < FX.HURT_TIME) return 'hurt';
    if (s.furyT < FX.FURY_TIME) return 'enraged';
    if (s.impactKind === 'crit' && s.impactT < 1.3) return 'dizzy';
    if (s.hurtT < FX.SMUG_TIME) return 'smug';
    if (s.phase === 'resolve') {
      if (s.outcome === 'blocked') return 'angry';
      if (s.outcome === 'interrupted') return s.pendingImpact ? 'charging' : 'focus'; // holds its pose until the shockwave lands
      if (s.outcome === 'crit') return s.pendingImpact ? 'open' : 'focus';
      return 'focus';
    }
    if (s.impactKind === 'interrupted' && s.impactT < 0.9) return 'focus';
    return s.tier >= 2 ? 'panic' : s.tier === 1 ? 'angry' : 'idle';
  }

  function update(dt, snap, hand) {
    const d = dt > 0 && Number.isFinite(dt) ? dt : 0;
    const s = S;
    s.snap = snap;
    s.hand = hand || null;
    if (snap.phase !== s.phase) { s.phase = snap.phase; s.phaseT = 0; }
    s.playerHp = snap.playerHp;
    s.healCooldown = snap.healCooldown;
    if (snap.phase === 'idle' || snap.phase === 'intro') s.attack = null;

    if (d > 0) {
      s.clock += d;
      s.phaseT += d;
      s.impactT += d;
      s.hurtT += d;
      s.healT += d;
      s.furyT += d;
      s.armedT += d;
      // 'over' is reached straight from a telegraph, so the last attack keeps playing out there.
      if (s.attack && (snap.phase === 'telegraph' || snap.phase === 'resolve' || snap.phase === 'over')) s.attackT += d;
      if (snap.phase === 'resolve' || (snap.phase === 'over' && s.outcome)) s.resolveT += d;
      if (s.overT >= 0) s.overT += d;
      for (const h of s.hearts) { h.pop += d; h.hurt += d; }
    }

    // Scheduled follow-ups.
    if (s.sched.length) {
      const due = [];
      for (let i = s.sched.length - 1; i >= 0; i--) {
        if (s.clock >= s.sched[i].at) due.push(s.sched.splice(i, 1)[0]);
      }
      due.sort((a, b) => a.at - b.at);
      for (const it of due) it.fn();
    }
    if (s.popups.length) S.popups = s.popups.filter((p) => s.clock - p.t0 <= p.dur + 0.05);
    if (s.shards.length) S.shards = s.shards.filter((p) => s.clock - p.t0 <= 1.0);

    // Intro: the printer wakes up, the lights flicker on, the possession hits.
    if (snap.phase === 'intro') {
      const u = (s.phaseT / Math.max(0.2, T.INTRO_TIME)) * 2;
      if (!s.possessed && u >= 1.1) {
        s.possessed = true;
        fxc('flash', '#ff3a20', 0.4, 0.22);
        fxc('shake', 0.3);
        fxc('burst', PX, PY - 40, { count: 14, colors: ['#ff5a30', '#ffb020'], speed: [120, 380], angle: -Math.PI / 2, spread: Math.PI * 1.3, life: [0.3, 0.7], size: [3, 6], gravity: 400, shape: 'spark', blend: 'add' });
        popup(TEXT.intro, '#ff6a50', 54, 640, POPUP_Y, 1.8);
      }
    } else if (!s.possessed) {
      s.possessed = true;
    }

    // Counter feedback: pose held, armed or not.
    const hnd = s.hand;
    const att = snap.phase === 'telegraph' ? snap.attack : null;
    let armedNow = false;
    let progress = 0;
    if (att && hnd && hnd.present && hnd.pose === T.POSE[att]) {
      const need = T.HOLD[att];
      progress = need > 0 ? Math.min(1, hnd.poseHeld / need) : 1;
      armedNow = hnd.poseHeld >= need;
    }
    s.progress = progress;
    if (armedNow && !s.armed) onArmed();
    s.armed = armedNow;
    const healable = (snap.phase === 'idle' || snap.phase === 'telegraph') && hnd && hnd.present && hnd.pose === 'thumb_up'
      && snap.healCooldown <= 0 && snap.playerHp < T.PLAYER_HP;
    s.healProgress = healable ? Math.min(1, hnd.poseHeld / T.HEAL_HOLD) : 0;

    const wantShield = (att === 'jam' && armedNow) || (snap.phase === 'resolve' && s.outcome === 'blocked');
    s.shield += ((wantShield ? 1 : 0) - s.shield) * Math.min(1, d * 14);
    if (s.shield < 0.001) s.shield = 0;

    // The live hand in its slot.
    const present = !!(hnd && hnd.present);
    s.handA += ((present ? 1 : 0) - s.handA) * Math.min(1, d * 9);
    const hj = s.hurtT < 0.3 ? 9 * Math.pow(1 - s.hurtT / 0.3, 2) : 0;
    s.handX = HX + hj * Math.sin(s.clock * 150);
    s.handY = HY + hj * 0.6 * Math.cos(s.clock * 130) + Math.sin(s.clock * 1.7) * 4;
    if (present && targetPoints(hnd, s.handX, s.handY)) {
      const k = s.ptsValid ? 1 - Math.exp(-d / FX.HAND_SMOOTH) : 1;
      for (let i = 0; i < 21; i++) {
        s.pts[i].x += (s.tgt[i].x - s.pts[i].x) * k;
        s.pts[i].y += (s.tgt[i].y - s.pts[i].y) * k;
      }
      s.ptsValid = true;
    } else if (!present) {
      s.ptsValid = false;
    }

    // HP bar and hearts.
    const introLimit = snap.phase === 'intro' ? easeOutCubic(seg(s.phaseT / Math.max(0.2, T.INTRO_TIME) * 2, 0.4, 1.4)) * T.PRINTER_HP : T.PRINTER_HP;
    if (s.barTarget < s.barCur) {
      s.barCur = s.barTarget;
      s.barHold = 0.3;
    } else {
      s.barCur += (s.barTarget - s.barCur) * Math.min(1, d * 8);
    }
    if (s.barGhost > s.barCur) {
      if (s.barHold > 0) s.barHold -= d;
      else s.barGhost = Math.max(s.barCur, s.barGhost - d * 6);
    } else {
      s.barGhost = s.barCur;
    }
    s.introFill = introLimit;
    for (let i = 0; i < s.hearts.length; i++) {
      const h = s.hearts[i];
      const target = i < snap.playerHp ? 1 : 0.25;
      h.a += (target - h.a) * Math.min(1, d * 10);
    }

    // Printer face: eyes follow the player's hand; the expression cross-fades.
    if (d > 0) {
      const tx = hnd && hnd.present ? Math.max(-1, Math.min(0.3, (hnd.x * W - 900) / 520)) : -0.6;
      const ty = hnd && hnd.present ? Math.max(-0.6, Math.min(0.8, (hnd.y * H - 380) / 320)) : 0.1;
      const k = Math.min(1, d * 6);
      s.lookX += (tx - s.lookX) * k;
      s.lookY += (ty - s.lookY) * k;
    }
    const want = exprTarget();
    if (want !== s.expr) {
      s.prevExpr = s.expr;
      s.expr = want;
      s.mix = 0;
    }
    const fast = s.expr === 'hurt' || s.expr === 'enraged' || s.expr === 'defeated';
    s.mix = Math.min(1, s.mix + d * (fast ? FX.BLEND_FAST : FX.BLEND_SLOW));

    // Room lighting.
    const furyEnv = seg(s.furyT, 0, 0.3) * (1 - seg(s.furyT, FX.FURY_RED - 0.4, FX.FURY_RED));
    const flick = clamp01(0.55 + 0.45 * Math.sin(s.clock * 14) * Math.sin(s.clock * 5.3 + 1));
    const base = s.tier >= 2 ? 0.2 : s.tier === 1 ? 0.08 : 0;
    s.red = Math.max(base, furyEnv * flick);
    s.light = lightLevel(s);
    buildPose();
  }

  function lightLevel(s) {
    const u = s.phase === 'intro' ? (s.phaseT / Math.max(0.2, T.INTRO_TIME)) * 2 : 9;
    let l = 0.93 + 0.04 * Math.sin(u * 37) * Math.sin(u * 11);
    if (u < 1.0) {
      const hh = hash(Math.floor(u * 14));
      const f = hh > 0.5 ? 1 : 0.15 + hh * 0.5;
      l = lerp(l, f * 0.9, 1 - seg(u, 0.6, 1.0));
    }
    return l;
  }

  // ---- the printer pose, from state ----

  const spring = (tau, a, f, dec) => (tau < 0 ? 0 : a * Math.exp(-tau * dec) * Math.cos(tau * f));
  const knock = (tau, amp, dur) => (tau < 0 ? 0 : amp * (1 - easeInOut(seg(tau, 0.04, dur))));

  function buildPose() {
    const s = S;
    const p = s.pose;
    const t = s.clock;
    const phase = s.phase;
    const L = s.L;
    p.t = t;
    p.expr = s.expr;
    p.prevExpr = s.prevExpr;
    p.mix = s.mix;
    p.squash = 1;
    p.shakeX = 0;
    p.shakeY = 0;
    p.tray = 0;
    p.feed = 0;
    p.glowColor = null;
    p.glow = 1;
    p.lcd = null;
    p.eyeOpen = 1;
    p.rot = 0;
    p.sweat = s.tier >= 2 ? 1 : 0;
    p.smoke = s.tier >= 2 ? 0.45 : 0;
    p.eyeLook.x = s.lookX + 0.08 * Math.sin(t * 0.9);
    p.eyeLook.y = s.lookY;

    // Tint: a resting red with the tier, a stronger red during fury, white flashes on top.
    let tintColor = '#ff2a10';
    let tintAlpha = s.tier >= 2 ? 0.16 : s.tier === 1 ? 0.07 : 0;

    if (phase === 'intro') {
      const u = (s.phaseT / Math.max(0.2, T.INTRO_TIME)) * 2;
      p.eyeOpen = seg(u, 0.3, 0.6);
      const word = 'POSSUÍDA';
      const n = Math.floor(seg(u, 0.35, 1.05) * 8.0001);
      p.lcd = u >= 1.1 ? word : word.slice(0, n) + (Math.floor(u * 8) % 2 === 0 && u >= 0.3 ? '_' : '');
      if (u >= 1.1) {
        p.shakeX = Math.sin(u * 85) * (1 - seg(u, 1.1, 1.55)) * 4;
        tintColor = '#ffffff';
        tintAlpha = 0.7 * (1 - seg(u, 1.1, 1.3));
      }
    }

    if (s.attack && (phase === 'telegraph' || phase === 'resolve')) {
      const a = s.attackT;
      const k = seg(a, 0, L);
      if (s.attack === 'jam') {
        const fade = phase === 'resolve' ? 1 - seg(s.resolveT, 0, 0.5) : 1;
        p.glowColor = ATTACK_COLOR.jam;
        p.glow = (0.25 + 0.75 * k) * fade;
        p.feed = k * fade;
        p.shakeX = Math.sin(t * 70) * 6 * k * fade;
        p.shakeY = Math.cos(t * 55) * 3.5 * k * fade;
        p.squash = 1 - 0.05 * k * fade;
        let pulse = 0;
        for (let i = 0; i < FX.BALL_COUNT; i++) {
          const tau = a - (L - FX.BALL_FLIGHT + FX.BALL_GAP * i);
          if (tau >= 0 && tau < 0.12) pulse = Math.max(pulse, 1 - tau / 0.12);
        }
        p.squash -= 0.06 * pulse;
        p.shakeX -= pulse * 3;
        if (phase === 'resolve' && s.outcome === 'blocked') p.smoke = Math.max(p.smoke, 0.8 * (1 - seg(s.resolveT, 0, 0.6)));
      } else if (s.attack === 'toner') {
        const cut = s.outcome === 'interrupted' ? Math.min(a, s.counterAt) : a;
        const kk = seg(cut, 0, L);
        const hold = phase === 'telegraph' || (s.outcome === 'interrupted' && s.pendingImpact);
        const fade = hold ? 1 : 1 - seg(s.resolveT, 0, 0.35);
        p.glowColor = ATTACK_COLOR.toner;
        p.glow = (0.2 + 0.8 * kk) * fade;
        p.squash = lerp(1, 0.9, easeOutCubic(seg(cut, 0, 0.7)) * fade);
        p.shakeX = Math.sin(t * 62) * 4 * kk * fade;
        p.shakeY = Math.cos(t * 51) * 2 * kk * fade;
      } else if (s.attack === 'tray') {
        const crit = s.outcome === 'crit';
        const closing = phase === 'resolve' && s.outcome === 'missed' ? easeInOut(seg(s.resolveT, 0.1, 0.5)) : 0;
        const openK = easeOutCubic(seg(a, 0.05, 0.5));
        p.tray = openK * (crit ? 1 - easeInOut(seg(s.impactT, 0.6, 1.0)) : 1 - closing);
        p.glowColor = ATTACK_COLOR.tray;
        p.glow = p.tray * (0.65 + 0.35 * Math.sin(t * 8));
        p.eyeLook.x = -0.2;
        p.eyeLook.y = 0.3;
      }
    }

    // Hits on the printer: knock-back, a squash spring, a white flash and a glow burst.
    if (s.impactT < 3) {
      const crit = s.impactKind === 'crit';
      const tau = s.impactT;
      p.shakeX += knock(tau, crit ? 32 : 22, crit ? 0.8 : 0.6);
      p.squash += spring(tau, crit ? -0.16 : -0.12, crit ? 15 : 17, crit ? 5 : 6);
      if (tau < 0.35) {
        p.glowColor = crit ? ATTACK_COLOR.tray : ATTACK_COLOR.toner;
        p.glow = 1 - seg(tau, 0, 0.35);
      }
      const fl = crit ? 0.16 : 0.14;
      if (tau < fl) {
        tintColor = '#ffffff';
        tintAlpha = (crit ? 0.85 : 0.75) * (1 - tau / fl);
      }
      if (p.expr === 'dizzy') p.rot = Math.sin(t * 5) * 0.05;
    }

    // Fury: shaking, smoking, red tint and glow.
    if (s.furyT < FX.FURY_RED) {
      const k = seg(s.furyT, 0, 0.5) * (1 - seg(s.furyT, FX.FURY_TIME, FX.FURY_RED));
      if (tintColor !== '#ffffff' && 0.3 * k > tintAlpha) { tintColor = '#ff2a10'; tintAlpha = 0.3 * k; }
      if (!p.glowColor) {
        p.glowColor = '#ff2020';
        p.glow = 0.3 * k * (0.7 + 0.3 * Math.sin(t * 11));
      }
      p.shakeX += Math.sin(t * 45) * 1.2 * k;
      p.smoke = Math.max(p.smoke, k);
    }

    // Gloating bounce after hurting the player.
    if (p.expr === 'smug' && s.hurtT < FX.SMUG_TIME) {
      p.squash += 0.03 * Math.sin(s.hurtT * 16) * (1 - seg(s.hurtT, 0.8, FX.SMUG_TIME));
    }

    // The end: collapse on a player win, a laughing fit on a loss.
    if (s.overT >= 0 && s.overWinner) {
      if (s.overWinner === 'player') {
        p.squash = lerp(1, 0.8, easeOutCubic(seg(s.overT, 0.1, 0.9)));
        p.rot = 0.02;
        p.tray = 0;
        p.glowColor = null;
        tintAlpha = 0;
      } else {
        p.squash = 1 + 0.06 * Math.sin(s.overT * 14);
        p.lcd = 'HA HA';
        p.shakeY = -Math.abs(Math.sin(s.overT * 7)) * 8;
      }
    }

    p.tint.color = tintColor;
    p.tint.alpha = tintAlpha;
  }

  // ---- drawing ----

  const env = {
    ctx,
    kit: ctx.kit,
    art: ctx.art,
    ghost,
    T,
    TEXT,
    FX,
    drawPrinter,
  };

  function draw(g, snap, hand) {
    const s = S;
    env.kit = ctx.kit;
    env.art = ctx.art;
    drawBackground(g, ctx.art, s.light, s.red);
    drawPrinterLayer(g, s, env);
    drawPlayerLayer(g, s, env);
    drawEffects(g, s, env);
    drawAmbient(g, s.light, s.red);
    drawHud(g, s, env);
    drawHeartShards(g, s);
    drawHintCard(g, s, env);
    drawHealChip(g, s, env);
    drawDetectPill(g, s, env, hand);
    drawPopups(g, s);
    drawVignette(g, s);
    void snap;
  }

  return {
    reset, release, event, update, draw,
    get s() { return S; },
  };
}


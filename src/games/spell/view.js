// Visual director of the spell duel. The rules (../spell.js) know nothing about drawing: they report what
// happened through view.event(...) and hand a snapshot of themselves to view.update / view.draw.
//
// Everything is animated from accumulated dt (dt === 0, a hit-stop, advances nothing). Cosmetic randomness
// uses a small generator of our own; ctx.rng() is never touched (the printer's decisions use it).
import { rigFor } from './rigs/index.js';
import { VILLAINS, villainAt } from './villains.js';
import {
  drawBackground, drawVignette, drawPrinterLayer, drawPlayerLayer, drawProjectiles, PLAYER_LV, PRINTER_LV,
  BURST_COLOR, REPAIR_COLOR,
} from './scene.js';
import {
  drawHud, drawHelpButton, drawTutorial, drawHelp, drawPopups, drawDim, drawStageBanner, drawStageSelect,
} from './hud.js';
import { clamp01, lerp, seg, hash, easeOutCubic, easeInOut } from './util.js';
import {
  W, H, PX, PY, PRINTER_FRONT, MOUTH, HX, HY, HAND_PALM, HAND_TIP, HAND_HIT, heartPos, PRINTER_PIPS,
} from './layout.js';

// Visual tuning (seconds unless noted). Separate from the rule TUNING on purpose.
export const FX = {
  HAND_SMOOTH: 0.05,    // time constant of the drawn hand points
  HURT_TIME: 0.22,      // printer pain face after a hit
  SMUG_TIME: 1.2,
  BLEND_SLOW: 8,        // expression cross-fade speed (1/s) ...
  BLEND_FAST: 18,       // ... for pain and defeat
  LOCK_FADE: 12,        // lock chip fade speed (1/s)
  SHIELD_UP: 0.045,     // time for the player's shield to reach full size after wardUp
  REPAIR_FLASH: 0.7,    // green flash of the villain and of the HP bar after a repair
};

export function createView(ctx, cfg) {
  const { TUNING: T, TEXT } = cfg;
  const ghost = ctx.ghost || null;

  const fxc = (name, a, b, c, d) => {
    const fx = ctx.fx;
    if (fx && typeof fx[name] === 'function') fx[name](a, b, c, d);
  };

  let S = null;

  // What the snapshot says about the villain of this fight. Every field has a fallback so that a snapshot
  // from before the stages existed (no villain, no tuning, no stage) still draws the printer.
  function villainOf(snap) {
    const v = snap.villain;
    if (v && typeof v === 'object') return v;
    if (typeof v === 'string') {
      for (let i = 0; i < VILLAINS.length; i++) if (VILLAINS[i].id === v) return VILLAINS[i];
    }
    return Number.isFinite(snap.stage) ? villainAt(snap.stage) : VILLAINS[0];
  }

  function bind(snap) {
    const s = S;
    const v = villainOf(snap);
    const tn = snap.tuning && typeof snap.tuning === 'object' ? snap.tuning : T;
    s.vil = v;
    s.tun = tn;
    s.stageIdx = Number.isFinite(snap.stage) ? snap.stage | 0 : 0;
    s.stageCount = snap.stageCount > 0 ? snap.stageCount | 0 : VILLAINS.length;
    s.unlocked = Number.isFinite(snap.unlocked) ? snap.unlocked | 0 : 0;
    const mh = Number.isFinite(snap.printerMaxHp) && snap.printerMaxHp > 0 ? snap.printerMaxHp
      : Number.isFinite(tn.printerHp) && tn.printerHp > 0 ? tn.printerHp : T.printerHp;
    s.maxHp = mh;
    s.introTime = Math.max(0.2, Number.isFinite(tn.introTime) ? tn.introTime : T.introTime);
  }

  function fresh() {
    const hearts = [];
    for (let i = 0; i < T.playerHp; i++) hearts.push({ a: 1, pop: 99, hurt: 99 });
    return {
      clock: 0, phase: 'tutorial', phaseT: 0, snap: null, hand: null,
      wardMax: T.wardStamina, perfectWindow: T.perfectWindow, breakCooldown: T.wardBreakCooldown,
      // hand
      handA: 0, handX: HX, handY: HY, pts: null, ptsValid: false, tgt: null,
      // HUD
      hearts, shards: [], popups: [],
      barTarget: T.printerHp, barCur: 0, barGhost: 0, barHold: 0,
      mood: 'calm', moodFlash: 99,
      // the villain of this fight (see bind)
      vil: VILLAINS[0], tun: T, stageIdx: 0, stageCount: VILLAINS.length, unlocked: 0, maxHp: T.printerHp,
      introTime: Math.max(0.2, T.introTime), vkey: null,
      pRepairT: 99, pBurstT: 99, repairHeal: 0, burst: 0,
      hudPose: {
        expr: 'idle', prevExpr: 'idle', mix: 1, squash: 1, shakeX: 0, shakeY: 0, tray: 0, feed: 0,
        tint: { color: '#ff2a10', alpha: 0, mode: undefined }, glowColor: null, glow: 1, eyeLook: { x: -0.3, y: 0.1 },
        t: 0, lcd: null, eyeOpen: 1, rot: 0, sweat: 0, smoke: 0, burst: 0, repair: 0,
      },
      selPose: {
        expr: 'idle', prevExpr: 'idle', mix: 1, squash: 1, shakeX: 0, shakeY: 0, tray: 0, feed: 0,
        tint: { color: '#ff2a10', alpha: 0, mode: undefined }, glowColor: null, glow: 1, eyeLook: { x: 0, y: 0 },
        t: 0, lcd: null, eyeOpen: 1, rot: 0, sweat: 0, smoke: 0, burst: 0, repair: 0,
      },
      // printer
      expr: 'idle', prevExpr: 'idle', mix: 1,
      pHurtT: 99, pStunT: 99, pHitLevel: 0, pHitDamage: 0, pBlockT: 99, pBrokenT: 99, pShield: 0,
      pGlow: 0, pLaunchT: 99, pPipPop: [99, 99, 99], pActionT: 99, lookX: -0.7, lookY: 0.1, possessed: false,
      overT: -1, overWinner: null,
      // player
      shield: 0, blockT: 99, perfectT: 99, brokenT: 99, hurtT: 99, healT: 99, castT: 99, pipPop: [99, 99, 99],
      lockA: 0, lockKind: 'recover',
      tutFlash: 99,
      pose: {
        expr: 'idle', prevExpr: 'idle', mix: 1, squash: 1, shakeX: 0, shakeY: 0, tray: 0, feed: 0,
        tint: { color: '#ff2a10', alpha: 0, mode: undefined },
        glowColor: null, glow: 1, eyeLook: { x: 0, y: 0 }, t: 0, lcd: null, eyeOpen: 1, rot: 0, sweat: 0, smoke: 0,
        burst: 0, repair: 0,
      },
      red: 0, light: 1,
    };
  }

  S = fresh();

  function popup(text, color, size, x, y, dur) {
    if (S.popups.length > 4) S.popups.shift();
    S.popups.push({ text, color, size, x, y, t0: S.clock, dur: dur || 1.2 });
  }

  // ---- events from the rules ----

  function onIntro() { S.possessed = false; }

  // A fight is being set up (new stage, retry or restart): nothing of the previous villain may carry over.
  function resetVillainState(maxHp) {
    const s = S;
    s.barTarget = maxHp;
    s.barCur = 0;
    s.barGhost = 0;
    s.barHold = 0;
    s.mood = 'calm';
    s.moodFlash = 99;
    s.expr = 'idle';
    s.prevExpr = 'idle';
    s.mix = 1;
    s.pGlow = 0;
    s.pShield = 0;
    s.pHurtT = 99; s.pStunT = 99; s.pBlockT = 99; s.pBrokenT = 99; s.pLaunchT = 99; s.pActionT = 99;
    s.pRepairT = 99; s.pBurstT = 99;
    s.burst = 0;
    s.possessed = false;
    s.overT = -1;
    s.overWinner = null;
  }

  function onStage() {
    resetVillainState(S.maxHp);
    S.vkey = null;                       // the next update re-reads the villain and its numbers
  }

  function onUnlocked() {
    popup(TEXT.unlocked, '#ffd040', 46, 640, 140, 2.6);
    fxc('burst', 640, 140, { count: 18, colors: ['#ffd040', '#fff6a0', '#ffffff'], speed: [100, 340], angle: -Math.PI / 2, spread: Math.PI * 1.5, life: [0.5, 1.1], size: [3, 7], gravity: 300, shape: 'spark', blend: 'add' });
  }

  function onFight() { popup(TEXT.go, '#ffe27a', 64, 640, 250, 1.0); }

  function onTutorialStep() {
    S.tutFlash = 0;
    fxc('burst', 760, 250, { count: 14, colors: ['#7dffa0', '#ffffff'], speed: [100, 320], angle: -Math.PI / 2, spread: Math.PI * 1.4, life: [0.3, 0.7], size: [3, 7], gravity: 500, shape: 'spark', blend: 'add' });
  }

  function onTutorialDone() { S.tutFlash = 0; }

  function onLaunch({ owner, kind, level }) {
    if (owner === 'player') {
      S.castT = 0;
      const col = PLAYER_LV[level];
      fxc('burst', HAND_TIP.x, HAND_TIP.y, { count: 8 + level * 5, colors: [col, '#ffffff'], speed: [100, 300 + level * 90], angle: 0, spread: Math.PI * 0.9, life: [0.2, 0.45], size: [3, 6], gravity: 80, shape: 'spark', blend: 'add' });
      fxc('ring', HAND_TIP.x, HAND_TIP.y, { r0: 10, r1: 46 + level * 22, life: 0.3, color: col, width: 5 });
      if (level >= 2) fxc('shake', 0.12 * level);
    } else {
      S.pLaunchT = 0;
      const lv = kind === 'blast' ? level : 0;
      const col = kind === 'blast' ? PRINTER_LV[lv] : '#ffb060';
      fxc('burst', MOUTH.x - 30, MOUTH.y - 20, { count: 8 + lv * 5, colors: [col, '#ffffff'], speed: [100, 280 + lv * 90], angle: Math.PI, spread: Math.PI * 0.8, life: [0.2, 0.45], size: [3, 7], gravity: 100, shape: kind === 'blast' ? 'spark' : 'paper', blend: kind === 'blast' ? 'add' : 'normal' });
      if (lv >= 2) fxc('shake', 0.1 * lv);
    }
  }

  function onWindup({ level }) {
    fxc('ring', S.handX + 60, S.handY - 20, { r0: 70, r1: 14, life: 0.4, color: PLAYER_LV[level], width: 6 });
  }

  function onCharge({ charge }) {
    const i = Math.max(0, Math.min(2, charge - 1));
    S.pipPop[i] = 0;
    const a = -Math.PI / 2 + (i - 1) * 0.42;
    const x = S.handX + Math.cos(a) * 214;
    const y = S.handY + Math.sin(a) * 214;
    fxc('ring', x, y, { r0: 8, r1: 44 + charge * 8, life: 0.35, color: PLAYER_LV[charge], width: 5 });
    fxc('burst', x, y, { count: 6 + charge * 3, colors: [PLAYER_LV[charge], '#ffffff'], speed: [40, 160 + charge * 40], life: [0.3, 0.6], size: [3, 6], gravity: 0, shape: 'circle', blend: 'add' });
  }

  function onPrinterCharge({ charge }) {
    const i = Math.max(0, Math.min(2, charge - 1));
    S.pPipPop[i] = 0;
    const x = PRINTER_PIPS.x + (i - 1) * PRINTER_PIPS.dx;
    fxc('ring', x, PRINTER_PIPS.y, { r0: 8, r1: 40, life: 0.35, color: PRINTER_LV[charge], width: 5 });
  }

  function onPrinterAction({ action }) {
    S.pActionT = 0;
    if (action === 'burst') {
      S.pBurstT = 0;
      fxc('ring', MOUTH.x, MOUTH.y - 20, { r0: 10, r1: 120, life: 0.45, color: BURST_COLOR, width: 6 });
      fxc('ring', MOUTH.x, MOUTH.y - 20, { r0: 6, r1: 70, life: 0.3, color: '#ffffff', width: 3 });
    } else if (action === 'repair') {
      fxc('ring', PX, PY, { r0: 30, r1: 200, life: 0.5, color: REPAIR_COLOR, width: 5 });
    } else if (action === 'blast' || action === 'spark') {
      fxc('ring', MOUTH.x, MOUTH.y - 20, { r0: 10, r1: 90, life: 0.4, color: action === 'blast' ? '#ff6a40' : '#ffb060', width: 5 });
    } else if (action === 'ward') {
      fxc('ring', PX - 200, PY, { r0: 10, r1: 70, life: 0.35, color: '#ffd040', width: 5 });
    }
  }

  function onPrinterHit({ damage, level, hp, reflect, mood }) {
    if (Number.isFinite(hp)) S.barTarget = Math.max(0, hp);
    S.pHurtT = 0;
    S.pHitLevel = level;
    S.pHitDamage = damage;
    const f = PRINTER_FRONT;
    const col = reflect ? '#ffe27a' : level > 0 ? PLAYER_LV[level] : '#7ad8f8';
    fxc('burst', f.x, f.y, { count: 10 + damage * 4, colors: ['#25182f', '#6a38a8', col, '#ffffff'], speed: [140, 300 + damage * 40], angle: Math.PI, spread: Math.PI * 1.1, life: [0.3, 0.8], size: [4, 8], gravity: 500, shape: 'square' });
    fxc('ring', f.x, f.y + 10, { r0: 16, r1: 90 + damage * 12, life: 0.4, color: col, width: 6 + Math.min(6, damage) });
    fxc('hitStop', Math.min(0.1, 0.03 + 0.012 * damage));
    fxc('shake', Math.min(0.9, 0.12 + 0.09 * damage));
    if (damage >= 4) fxc('flash', '#ffffff', 0.2 + 0.05 * damage, 0.16);
    fxc('floatText', PX - 20, PY - 118, `-${damage}`, { color: reflect ? '#ffe27a' : '#ffffff', size: 40 + damage * 6, life: 1.0, rise: 80 });
    if (mood && mood !== S.mood) {
      S.mood = mood;
      S.moodFlash = 0;
      fxc('flash', '#ff2a10', 0.35, 0.3);
    }
  }

  function onPrinterBlock({ absorbed }) {
    S.pBlockT = 0;
    fxc('ring', PX - 190, PY, { r0: 14, r1: 100, life: 0.35, color: '#cfe8ff', width: 6 });
    fxc('burst', PX - 190, PY, { count: 12, colors: ['#ffffff', '#e8dcb0'], speed: [120, 340], angle: Math.PI, spread: Math.PI, life: [0.2, 0.5], size: [3, 6], gravity: 500, shape: 'spark', blend: 'add' });
    fxc('shake', 0.1);
    fxc('floatText', PX - 190, PY - 150, absorbed ? TEXT.outcomes.absorbed : TEXT.outcomes.blocked, { color: '#cfe8ff', size: 34, life: 0.9, rise: 50 });
  }

  function onPrinterWardBroken() {
    S.pBrokenT = 0;
    fxc('burst', PX - 190, PY, { count: 22, colors: ['#e8dcb0', '#a59e84', '#ffffff'], speed: [160, 420], angle: Math.PI, spread: Math.PI * 1.1, life: [0.4, 0.9], size: [4, 9], gravity: 700, shape: 'square' });
    fxc('shake', 0.35);
    fxc('hitStop', 0.05);
    fxc('floatText', PX - 190, PY - 150, TEXT.outcomes.wardBroken, { color: '#ffd040', size: 38, life: 1.0, rise: 60 });
  }

  function onPrinterInterrupted() {
    S.pStunT = 0;
    fxc('ring', PX - 40, PY - 20, { r0: 20, r1: 190, life: 0.45, color: '#7ad8f8', width: 8 });
    fxc('hitStop', 0.06);
    fxc('floatText', PX, PY - 170, TEXT.outcomes.interrupted, { color: '#7ad8f8', size: 44, life: 1.1, rise: 60 });
  }

  // The villain mended itself: the bar goes UP (barTarget above barCur is never read as damage).
  function onPrinterRepair({ heal, hp }) {
    const h = Number.isFinite(heal) ? heal : 0;
    if (Number.isFinite(hp)) S.barTarget = Math.max(0, hp);
    S.pRepairT = 0;
    S.repairHeal = h;
    if (ctx.sfx && typeof ctx.sfx.play === 'function') ctx.sfx.play('heal');
    fxc('burst', PX, PY + 20, { count: 22, colors: [REPAIR_COLOR, '#b8ffc8', '#ffffff'], speed: [40, 200], angle: -Math.PI / 2, spread: Math.PI * 1.3, life: [0.6, 1.2], size: [4, 9], gravity: -140, drag: 1.1, shape: 'circle', blend: 'add' });
    fxc('ring', PX, PY, { r0: 30, r1: 230, life: 0.5, color: REPAIR_COLOR, width: 7 });
    fxc('floatText', PX - 20, PY - 118, `+${h}`, { color: REPAIR_COLOR, size: 52, life: 1.1, rise: 80 });
    fxc('floatText', PX, PY - 176, TEXT.outcomes.repaired, { color: '#9dffb4', size: 38, life: 1.2, rise: 50 });
  }

  function onPrinterRepairInterrupted() {
    S.pStunT = 0;
    S.pRepairT = 99;
    fxc('ring', PX - 40, PY - 20, { r0: 20, r1: 190, life: 0.45, color: '#7ad8f8', width: 8 });
    fxc('floatText', PX, PY - 176, TEXT.outcomes.repairStopped, { color: '#7ad8f8', size: 40, life: 1.2, rise: 60 });
  }

  function onPlayerHit({ damage, hp, canceled }) {
    S.hurtT = 0;
    for (let i = hp; i < hp + damage && i < T.playerHp; i++) {
      S.hearts[i].hurt = 0;
      S.shards.push({ t0: S.clock, idx: i });
    }
    if (S.shards.length > 6) S.shards.splice(0, S.shards.length - 6);
    fxc('flash', '#ff2020', 0.35 + 0.05 * damage, 0.25);
    fxc('shake', Math.min(0.9, 0.3 + 0.1 * damage));
    fxc('hitStop', Math.min(0.1, 0.04 + 0.01 * damage));
    fxc('burst', S.handX + 60, S.handY, { count: 12 + damage * 3, colors: ['#ff5040', '#ffd0c0', '#ffffff'], speed: [160, 420], angle: 0, spread: Math.PI * 1.6, life: [0.3, 0.7], size: [4, 8], gravity: 700, shape: 'square', blend: 'add' });
    const p = heartPos(Math.max(0, Math.min(T.playerHp - 1, hp)));
    fxc('floatText', p.x, p.y + 36, `-${damage}`, { color: '#ff5050', size: 40 + damage * 4, life: 0.9, rise: 50 });
    if (canceled) fxc('floatText', S.handX + 40, S.handY - 200, TEXT.outcomes.interrupted, { color: '#ff8a8a', size: 36, life: 1.0, rise: 50 });
  }

  function onWardUp() {
    fxc('ring', S.handX + 200, S.handY, { r0: 20, r1: 70, life: 0.25, color: '#a0c8ff', width: 4 });
  }

  function onWardBlock() {
    S.blockT = 0;
    fxc('ring', HAND_HIT.x, HAND_HIT.y, { r0: 14, r1: 100, life: 0.35, color: '#7ad8f8', width: 6 });
    fxc('burst', HAND_HIT.x, HAND_HIT.y, { count: 14, colors: ['#ffffff', '#bfe0ff', '#7ad8f8'], speed: [140, 380], angle: 0, spread: Math.PI * 1.1, life: [0.25, 0.55], size: [3, 6], gravity: 600, shape: 'spark', blend: 'add' });
    fxc('shake', 0.16);
    fxc('hitStop', 0.04);
    fxc('floatText', HAND_HIT.x + 20, HAND_HIT.y - 90, TEXT.outcomes.blocked, { color: '#7dffa0', size: 40, life: 0.9, rise: 55 });
  }

  function onWardPerfect() {
    S.perfectT = 0;
    S.blockT = 0;
    fxc('ring', HAND_HIT.x, HAND_HIT.y, { r0: 14, r1: 150, life: 0.45, color: '#ffe27a', width: 9 });
    fxc('ring', HAND_HIT.x, HAND_HIT.y, { r0: 8, r1: 90, life: 0.35, color: '#ffffff', width: 5 });
    fxc('burst', HAND_HIT.x, HAND_HIT.y, { count: 22, colors: ['#fff6a0', '#ffc020', '#ffffff'], speed: [180, 480], angle: 0, spread: Math.PI * 1.3, life: [0.3, 0.7], size: [3, 7], gravity: 300, shape: 'spark', blend: 'add' });
    fxc('flash', '#fff6a0', 0.25, 0.18);
    fxc('shake', 0.22);
    fxc('hitStop', 0.06);
    fxc('floatText', HAND_HIT.x + 30, HAND_HIT.y - 100, TEXT.outcomes.perfect, { color: '#ffe27a', size: 46, life: 1.1, rise: 60 });
    fxc('floatText', S.handX, S.handY - 230, TEXT.outcomes.charge, { color: PLAYER_LV[3], size: 30, life: 0.9, rise: 40 });
  }

  function onWardBroken({ byBlast }) {
    S.brokenT = 0;
    fxc('burst', HAND_HIT.x, HAND_HIT.y, { count: 20, colors: ['#4a78e0', '#bfd6ff', '#ffffff'], speed: [140, 400], angle: 0, spread: Math.PI * 1.4, life: [0.4, 0.9], size: [4, 9], gravity: 800, shape: 'square' });
    fxc('ring', HAND_HIT.x, HAND_HIT.y, { r0: 14, r1: 120, life: 0.4, color: '#ff5040', width: 7 });
    if (byBlast) fxc('shake', 0.3);
    fxc('floatText', HAND_HIT.x + 10, HAND_HIT.y - 90, TEXT.outcomes.wardBroken, { color: '#ff7060', size: 42, life: 1.1, rise: 55 });
  }

  function onMend({ hp }) {
    S.healT = 0;
    const idx = Number.isFinite(hp) ? Math.max(0, Math.min(T.playerHp - 1, hp - 1)) : 0;
    if (S.hearts[idx]) S.hearts[idx].pop = 0;
    const p = heartPos(idx);
    fxc('burst', S.handX, S.handY + 60, { count: 20, colors: ['#6dff90', '#9dffb4', '#ffffff'], speed: [40, 160], angle: -Math.PI / 2, spread: Math.PI * 1.2, life: [0.6, 1.1], size: [4, 9], gravity: -120, drag: 1.2, shape: 'circle', blend: 'add' });
    fxc('ring', p.x, p.y, { r0: 14, r1: 62, life: 0.45, color: '#7dffa0', width: 6 });
    fxc('floatText', p.x, p.y + 38, TEXT.outcomes.coffee, { color: '#5dff7a', size: 32, life: 0.9, rise: 50 });
  }

  function onOver({ winner }) {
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
  }

  const handlers = {
    intro: onIntro, fight: onFight, tutorialStep: onTutorialStep, tutorialDone: onTutorialDone,
    launch: onLaunch, windup: onWindup, charge: onCharge, printerCharge: onPrinterCharge,
    printerAction: onPrinterAction, printerHit: onPrinterHit, printerBlock: onPrinterBlock,
    printerWardBroken: onPrinterWardBroken, printerInterrupted: onPrinterInterrupted,
    printerRepair: onPrinterRepair, printerRepairInterrupted: onPrinterRepairInterrupted,
    stage: onStage, unlocked: onUnlocked,
    playerHit: onPlayerHit, wardUp: onWardUp, wardBlock: onWardBlock, wardPerfect: onWardPerfect,
    wardBroken: onWardBroken, mend: onMend, over: onOver,
  };

  function event(type, data) {
    const fn = handlers[type];
    if (fn) fn(data || {});
  }

  // ---- lifecycle ----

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

  // ---- the live hand ----

  const unitCache = {};
  function unitHand(pose) {
    if (!ghost || typeof ghost.poseHand !== 'function') return null;
    if (!unitCache[pose]) unitCache[pose] = ghost.poseHand(pose, 0);
    const u = unitCache[pose];
    return u && u.length >= 21 ? u : null;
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
      const p0 = lm[0];
      const p9 = lm[9];
      const palm = Math.max(0.03, Math.hypot((p9.x - p0.x) * asp, p9.y - p0.y));
      const k = HAND_PALM / palm;
      for (let i = 0; i < 21; i++) {
        const p = lm[i];
        if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return false;
        S.tgt[i].x = cx + (p.x * asp - mx) * k;
        S.tgt[i].y = cy + 40 + (p.y - my) * k;
      }
      return true;
    }
    const unit = unitHand(hand.pose === 'point' || hand.pose === 'fist' || hand.pose === 'palm' || hand.pose === 'thumb_up' || hand.pose === 'victory' ? hand.pose : 'none');
    if (!unit || !ghost || typeof ghost.placeHand !== 'function') return false;
    const placed = ghost.placeHand(unit, cx, cy, 280, { mirror: false, rot: 0 });
    if (!placed || placed.length < 21) return false;
    for (let i = 0; i < 21; i++) { S.tgt[i].x = placed[i].x; S.tgt[i].y = placed[i].y; }
    return true;
  }

  // ---- per-frame update ----

  function exprTarget(snap) {
    const s = S;
    if (s.overT >= 0 && s.overWinner) return s.overWinner === 'player' ? 'defeated' : 'smug';
    if (snap.phase === 'tutorial' || snap.phase === 'intro' || snap.phase === 'select') return 'idle';
    const st = snap.printerState;
    if (st === 'stun') return s.pStunT < 0.18 ? 'hurt' : 'dizzy';
    if (s.pHurtT < FX.HURT_TIME) return 'hurt';
    if (st === 'gather') return 'charging';
    if (st === 'spark' || st === 'burst') return 'angry';
    if (st === 'blast') return 'enraged';
    if (st === 'repair') return 'focus';
    if (st === 'ward') return 'open';
    if (s.hurtT < FX.SMUG_TIME) return 'smug';
    return snap.mood === 'furious' ? 'panic' : snap.mood === 'angry' ? 'focus' : 'idle';
  }

  function update(dt, snap, hand) {
    const d = dt > 0 && Number.isFinite(dt) ? dt : 0;
    const s = S;
    s.snap = snap;
    s.hand = hand || null;
    bind(snap);
    const vkey = `${s.stageIdx}:${s.vil.id}`;
    if (vkey !== s.vkey) {
      s.vkey = vkey;
      resetVillainState(s.maxHp);
    }
    if (snap.phase !== s.phase) {
      s.phase = snap.phase;
      s.phaseT = 0;
      // The shell's outline of the hand is the cursor of the stage select; during the duel the view draws the hand itself.
      const layer = ghost && ghost.layer;
      if (layer && typeof layer.setMode === 'function') layer.setMode(snap.phase === 'select' ? 'auto' : 'off');
    }

    if (d > 0) {
      s.clock += d;
      s.phaseT += d;
      s.pHurtT += d; s.pStunT += d; s.pBlockT += d; s.pBrokenT += d; s.pLaunchT += d; s.pActionT += d;
      s.pRepairT += d; s.pBurstT += d;
      s.blockT += d; s.perfectT += d; s.brokenT += d; s.hurtT += d; s.healT += d; s.castT += d;
      s.moodFlash += d; s.tutFlash += d;
      for (let i = 0; i < 3; i++) { s.pipPop[i] += d; s.pPipPop[i] += d; }
      if (s.overT >= 0) s.overT += d;
      for (const h of s.hearts) { h.pop += d; h.hurt += d; }
    }
    if (s.popups.length) s.popups = s.popups.filter((p) => s.clock - p.t0 <= p.dur + 0.05);
    if (s.shards.length) s.shards = s.shards.filter((p) => s.clock - p.t0 <= 1.0);

    // Intro: the printer wakes up, the possession hits.
    if (snap.phase === 'intro') {
      const u = (s.phaseT / s.introTime) * 2;
      if (!s.possessed && u >= 1.1) {
        s.possessed = true;
        fxc('flash', '#ff3a20', 0.4, 0.22);
        fxc('shake', 0.3);
        fxc('burst', PX, PY - 40, { count: 14, colors: ['#ff5a30', '#ffb020'], speed: [120, 380], angle: -Math.PI / 2, spread: Math.PI * 1.3, life: [0.3, 0.7], size: [3, 6], gravity: 400, shape: 'spark', blend: 'add' });
        popup(s.vil.intro || TEXT.intro, '#ff6a50', 52, 640, 250, 1.3);
      }
    } else if (!s.possessed) {
      s.possessed = true;
    }

    // Mood follows the HP (the flash is fired by the hit event).
    if (snap.phase === 'select') s.mood = 'calm';
    else if (snap.mood && snap.mood !== s.mood && s.moodFlash > 1) s.mood = snap.mood;

    // The live hand.
    const hnd = s.hand;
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

    // Shield, lock chip, printer ward.
    // Up: a short linear ramp (the shield pops open right after the commit); down: eases out.
    if (snap.wardUp) s.shield = Math.min(1, s.shield + d / FX.SHIELD_UP);
    else s.shield -= s.shield * Math.min(1, d * 16);
    if (s.shield < 0.001) s.shield = 0;
    s.pShield += ((snap.printerState === 'ward' ? 1 : 0) - s.pShield) * Math.min(1, d * 14);
    if (s.pShield < 0.001) s.pShield = 0;
    const locked = snap.playerAction !== 'free' && snap.phase !== 'over';
    if (locked) s.lockKind = snap.playerAction;
    s.lockA += ((locked ? 1 : 0) - s.lockA) * Math.min(1, d * FX.LOCK_FADE);
    if (s.lockA < 0.001) s.lockA = 0;

    // HP bar and hearts.
    const introFill = snap.phase === 'intro' ? easeOutCubic(seg(s.phaseT / s.introTime * 2, 0.4, 1.4)) * s.maxHp : s.maxHp;
    if (snap.phase === 'intro') s.barTarget = s.maxHp;
    else if (Number.isFinite(snap.printerHp) && snap.printerHp > s.barTarget + 1e-6 && snap.phase !== 'select') s.barTarget = Math.min(s.maxHp, snap.printerHp);
    if (s.barTarget < s.barCur) {
      s.barCur = s.barTarget;
      s.barHold = 0.3;
    } else {
      s.barCur += (Math.min(s.barTarget, introFill) - s.barCur) * Math.min(1, d * 8);
    }
    if (s.barGhost > s.barCur) {
      if (s.barHold > 0) s.barHold -= d;
      else s.barGhost = Math.max(s.barCur, s.barGhost - d * 6);
    } else {
      s.barGhost = s.barCur;
    }
    for (let i = 0; i < s.hearts.length; i++) {
      const h = s.hearts[i];
      h.a += ((i < snap.playerHp ? 1 : 0.25) - h.a) * Math.min(1, d * 10);
    }

    // Printer face: eyes follow the player's hand; the expression cross-fades.
    if (d > 0) {
      const tx = hnd && hnd.present ? Math.max(-1, Math.min(0.3, (hnd.x * W - 900) / 520)) : -0.6;
      const ty = hnd && hnd.present ? Math.max(-0.6, Math.min(0.8, (hnd.y * H - 380) / 320)) : 0.1;
      const k = Math.min(1, d * 6);
      s.lookX += (tx - s.lookX) * k;
      s.lookY += (ty - s.lookY) * k;
    }
    const want = exprTarget(snap);
    if (want !== s.expr) {
      s.prevExpr = s.expr;
      s.expr = want;
      s.mix = 0;
    }
    const fast = s.expr === 'hurt' || s.expr === 'defeated' || s.expr === 'enraged';
    s.mix = Math.min(1, s.mix + d * (fast ? FX.BLEND_FAST : FX.BLEND_SLOW));

    // Room lighting: dark while the printer wakes, red with the mood.
    const u = snap.phase === 'intro' ? (s.phaseT / s.introTime) * 2 : 9;
    let l = 0.93 + 0.04 * Math.sin(u * 37) * Math.sin(u * 11);
    if (u < 1.0) {
      const hh = hash(Math.floor(u * 14));
      l = lerp(l, (hh > 0.5 ? 1 : 0.15 + hh * 0.5) * 0.9, 1 - seg(u, 0.6, 1.0));
    }
    s.light = l;
    const base = s.mood === 'furious' ? 0.5 : s.mood === 'angry' ? 0.18 : 0;
    s.red = base * (0.75 + 0.25 * Math.sin(s.clock * 6));
    buildPose(snap);
  }

  // ---- the printer pose, from state ----

  const knock = (tau, amp, dur) => (tau < 0 ? 0 : amp * (1 - easeInOut(seg(tau, 0.04, dur))));
  const springy = (tau, a, f, dec) => (tau < 0 ? 0 : a * Math.exp(-tau * dec) * Math.cos(tau * f));

  function buildPose(snap) {
    const s = S;
    const p = s.pose;
    const t = s.clock;
    const st = snap.printerState;
    const lv = snap.printerCharge || 0;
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
    p.burst = 0;
    p.repair = 0;
    p.sweat = s.mood === 'furious' ? 1 : 0;
    p.smoke = s.mood === 'furious' ? 0.5 : s.mood === 'angry' ? 0.2 : 0;
    p.eyeLook.x = s.lookX + 0.08 * Math.sin(t * 0.9);
    p.eyeLook.y = s.lookY;
    let tintColor = '#ff2a10';
    let tintAlpha = s.mood === 'furious' ? 0.14 : s.mood === 'angry' ? 0.06 : 0;

    if (snap.phase === 'intro') {
      const u = (s.phaseT / s.introTime) * 2;
      p.eyeOpen = seg(u, 0.3, 0.6);
      const word = String(s.vil.word || '');
      const n = Math.floor(seg(u, 0.35, 1.05) * (word.length + 0.0001));
      p.lcd = u >= 1.1 ? word : word.slice(0, n) + (Math.floor(u * 8) % 2 === 0 && u >= 0.3 ? '_' : '');
      if (u >= 1.1) {
        p.shakeX = Math.sin(u * 85) * (1 - seg(u, 1.1, 1.55)) * 4;
        tintColor = '#ffffff';
        tintAlpha = 0.7 * (1 - seg(u, 1.1, 1.3));
      }
    }

    // Charge glow: grows with the printer's charge level (and with the gathering progress toward the next one).
    const gTarget = lv > 0 ? 0.4 + 0.32 * lv : 0;
    const gatherK = st === 'gather' ? snap.printerGather || 0 : 0;
    s.pGlow += ((gTarget + 0.25 * gatherK) - s.pGlow) * 0.25;
    if (s.pGlow > 0.02) {
      p.glowColor = PRINTER_LV[Math.max(1, lv)];
      p.glow = s.pGlow * (0.85 + 0.15 * Math.sin(t * (6 + 3 * lv)));
    }

    const k = snap.printerTotal > 0 ? clamp01(1 - snap.printerTimer / snap.printerTotal) : 0;
    if (st === 'gather') {
      p.squash = 1 - 0.04 * (0.4 + 0.6 * gatherK);
      p.shakeX = Math.sin(t * 40) * (1 + 1.5 * lv);
      p.eyeLook.y = -0.1;
    } else if (st === 'spark') {
      p.shakeX = Math.sin(t * 55) * 3 * k;
      p.squash = 1 - 0.05 * k;
      p.feed = k;
    } else if (st === 'blast') {
      p.shakeX = Math.sin(t * 62) * (3 + 3 * lv) * k;
      p.shakeY = Math.cos(t * 51) * 2 * k;
      p.squash = 1 - 0.1 * k;
      p.feed = k;
      p.glowColor = PRINTER_LV[Math.max(1, lv)];
      p.glow = Math.max(p.glow, 0.5 + 0.6 * k);
    } else if (st === 'burst') {
      // The burst tell: a fast, hard vibration and a cold cyan glow (a spark is a slow orange wobble).
      p.shakeX = Math.sin(t * 95) * (2 + 4 * k);
      p.shakeY = Math.cos(t * 83) * (1 + 2.5 * k);
      p.squash = 1 - 0.07 * k;
      p.feed = k;
      p.burst = Math.max(k, snap.burstLeft > 0 ? 0.5 : 0);
      p.glowColor = BURST_COLOR;
      p.glow = Math.max(p.glow, 0.5 + 0.7 * k) * (0.85 + 0.15 * Math.sin(t * 30));
    } else if (st === 'repair') {
      p.repair = k;
      p.squash = 1 + 0.012 * Math.sin(t * 7);
      p.eyeLook.y = 0.05;
      p.glowColor = REPAIR_COLOR;
      p.glow = 0.45 + 0.35 * k + 0.1 * Math.sin(t * 9);
      p.lcd = `${Math.round(k * 100)}%`;
    } else if (st === 'ward') {
      p.glowColor = '#ffd040';
      p.glow = 0.5 + 0.2 * Math.sin(t * 8);
    } else if (st === 'stun') {
      p.rot = Math.sin(t * 5) * 0.05;
    }
    // Between the shots of a burst the rig keeps showing it.
    if (st !== 'burst' && snap.burstLeft > 0) {
      p.burst = 0.5;
      p.glowColor = BURST_COLOR;
      p.glow = Math.max(p.glow, 0.6);
      p.shakeX += Math.sin(t * 95) * 2;
    }
    // Just mended: a green flash fading out.
    if (s.pRepairT < FX.REPAIR_FLASH) {
      const f = 1 - s.pRepairT / FX.REPAIR_FLASH;
      p.glowColor = REPAIR_COLOR;
      p.glow = Math.max(p.glow, 0.5 + 0.9 * f);
      p.repair = Math.max(p.repair, f);
    }
    if (s.pLaunchT < 0.15) p.shakeX -= 6 * (1 - s.pLaunchT / 0.15);

    // Hits on the printer: knock-back, a squash spring, a white flash.
    if (s.pHurtT < 2) {
      const big = s.pHitDamage >= 4;
      p.shakeX += knock(s.pHurtT, big ? 30 : 12 + 3 * s.pHitDamage, big ? 0.7 : 0.45);
      p.squash += springy(s.pHurtT, big ? -0.15 : -0.07, 16, 6);
      const fl = big ? 0.16 : 0.1;
      if (s.pHurtT < fl) {
        tintColor = '#ffffff';
        tintAlpha = 0.75 * (1 - s.pHurtT / fl);
      }
    }
    if (s.pBrokenT < 0.5) p.shakeX += Math.sin(s.pBrokenT * 90) * 5 * (1 - s.pBrokenT / 0.5);

    // The end.
    if (s.overT >= 0 && s.overWinner) {
      if (s.overWinner === 'player') {
        p.squash = lerp(1, 0.8, easeOutCubic(seg(s.overT, 0.1, 0.9)));
        p.rot = 0.02;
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

  const unitDemo = (pose) => unitHand(pose);

  const env = {
    ctx, kit: ctx.kit, art: ctx.art, ghost, T, TEXT, rigFor, unit: unitDemo,
  };

  function draw(g, snap, hand) {
    const s = S;
    env.kit = ctx.kit;
    env.art = ctx.art;
    const sn = snap || s.snap;
    if (!sn) return;
    bind(sn);
    drawBackground(g, ctx.art, s);
    if (sn.phase === 'select') {
      drawStageSelect(g, s, env, sn, hand);
      drawPopups(g, s);
      return;
    }
    drawPrinterLayer(g, s, env, sn);
    if (sn.phase === 'tutorial') {
      drawHud(g, s, env, sn);
      drawDim(g, 0.55);
      drawPlayerLayer(g, s, env, sn);   // the live hand stays above the dim layer, so the player sees what is read
      drawTutorial(g, s, env, sn, hand);
    } else {
      drawPlayerLayer(g, s, env, sn);
      drawProjectiles(g, s, env, sn);
      drawHud(g, s, env, sn);
      drawHelpButton(g, s, env, hand);
      if (sn.phase === 'intro') drawStageBanner(g, s, env, sn);
      drawPopups(g, s);
      if (sn.phase === 'help') {
        drawHelp(g, s, env, sn);
        drawHelpButton(g, s, env, hand);
      }
      drawVignette(g, s);
    }
  }

  return {
    reset, release, event, update, draw,
    get s() { return S; },
  };
}


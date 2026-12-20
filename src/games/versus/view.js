// Visual director of the online duel (Duelo Online). The rules and the session know nothing about drawing: they
// hand the view a picture of themselves (`info`, CONTRACTS.md section 18) and report what happened through
// view.event(...) with the rules events of section 17 plus `mine` (is it about the local player).
//
// Everything is animated from accumulated dt (dt === 0 advances nothing). Cosmetic randomness uses a seeded
// generator of our own; the context's random generator is never touched. Side 0 is the local player (left), side 1 the opponent
// (right, mirrored); every number comes from info.duel.f[me] / f[1 - me] and info.duel.shots.
//
// Reused from the spell duel (imported, never edited): the office background, the red vignette, the pop-up
// text engine, the help screen with the four sign cards, the drawing helpers. Copied and adapted (they are
// private there): the charge pip, the shield / stamina arc, the live-hand fitting.
import {
  createCosmeticRng, clamp01, lerp, seg, easeOutBack, easeOutCubic, easeInOut, px, disc, arc, glow, withAlpha,
  outlined,
} from '../spell/util.js';
import {
  drawBackground, drawVignette, PLAYER_LV, SIGN_SHOW_AFTER,
} from '../spell/scene.js';
import { drawPopups, drawHelp } from '../spell/hud.js';
import { SIGNS } from './text.js';
import {
  W, H, HY, RING_R, PIP_R, WARD_R0, WARD_R1, WARD_STAM_R, WARD_HALF, HAND_PALM, SIDE_X, SIDE_DIR, TIP_DX, TIP_DY,
  HIT_DX, LOCK_Y, MEND_Y, BROKEN_DX, BROKEN_DY, PANELS, CLOCK, LATENCY, COUNTDOWN, heartSlot, coffeeSlot,
  MENU_BTNS, BACK_BTN, KEYPAD, CODE_BOXES, CODE_PLATES, JOIN_TITLE, JOIN_HINT, JOIN_ERROR, OVER_PANEL, OVER_BTNS,
  LOST_PANEL, LOST_BTN, WAIT_PANEL,
} from './layout.js';

// Visual tuning (seconds unless noted). Separate from the rule TUNING on purpose.
export const FX = {
  HAND_SMOOTH: 0.05,    // time constant of the drawn hand points (local hand)
  POSE_EASE: 0.15,      // the opponent's hand eases between two signs in this long
  SHIELD_UP: 0.045,     // time for a shield to reach full size after wardUp
  LOCK_FADE: 12,        // lock chip fade speed (1/s)
  RIVAL_SIZE: 280,      // size of the opponent's hand box, px (the spell duel's synthetic hand uses the same)
  HURT_TIME: 0.55,
};

export const RIVAL_LV = ['#ffb060', '#ffa040', '#ff6a30', '#ff2a28'];   // opponent's colours by level 0..3 (warm)
const RIVAL_BASE = '#ff9a5a';                                           // its outline colour at rest
const RIVAL_AURA = '#e8703a';
const MINE_AURA = '#5ac8dc';
const MAX_SHOTS = 24;
const MAX_HEARTS = 40;
const NO_FINGERS = [];
const ACTS = ['free', 'windup', 'recover', 'stun'];
const SIGN_SET = ['none', 'gather', 'cast', 'ward', 'mend'];
const FIGHT_PHASES = ['ready', 'fight', 'over'];
const EMPTY = {};
const NOF = [];

const num = (v, d = 0) => (Number.isFinite(v) ? v : d);
const isStr = (v) => typeof v === 'string';

// The widest text size (<= max) at which `str` still fits `w` px: the bold UI font averages 0.58 em per letter.
function fitSize(str, w, max) {
  return Math.max(12, Math.min(max, Math.floor(w / (Math.max(1, String(str).length) * 0.58))));
}

export function createView(ctx, cfg) {
  const { TUNING: T, TEXT } = cfg;
  const ghost = ctx.ghost || null;
  const rng = createCosmeticRng(0x7e57d0e1);
  const tv = (k, d) => (T && Number.isFinite(T[k]) ? T[k] : d);

  const fxc = (name, a, b, c, d) => {
    const fx = ctx.fx;
    if (fx && typeof fx[name] === 'function') fx[name](a, b, c, d);
  };
  const sfx = (name) => {
    if (ctx.sfx && typeof ctx.sfx.play === 'function') ctx.sfx.play(name);
  };

  let S = null;

  function newSide() {
    return {
      shield: 0, blockT: 99, perfectT: 99, brokenT: 99, hurtT: 99, healT: 99, castT: 99, commitT: 99,
      pipPop: [99, 99, 99], lockA: 0, lockKind: 'recover', lastSign: 'none',
    };
  }

  function newFighter() {
    return {
      hp: tv('hp', 8), charge: 0, coffees: tv('coffees', 1), sign: 'none', act: 'free', actT: 0, actTotal: 0, lvl: 0,
      gather: 0, mend: 0, ward: false, wardFor: 0, stam: tv('wardStamina', 3), broken: false, brokenT: 0,
    };
  }

  function pts21() {
    const a = [];
    for (let i = 0; i < 21; i++) a.push({ x: 0, y: 0 });
    return a;
  }

  function newHearts() {
    const a = [];
    for (let i = 0; i < MAX_HEARTS; i++) a.push({ a: 1, pop: 99, hurt: 99 });
    return a;
  }

  function fresh() {
    const shots = [];
    for (let i = 0; i < MAX_SHOTS; i++) shots.push({ side: 0, k: 'spark', lvl: 0, t: 0, id: 0 });
    return {
      clock: 0, phase: 'menu', prevPhase: null, phaseT: 0, info: EMPTY, hand: null, layerMode: null,
      // what the info says, normalised
      me: 0, duel: null, fi: [newFighter(), newFighter()], t: 0, over: false, shots, nShots: 0,
      maxHp: Math.max(1, Math.round(tv('hp', 8))), myRead: 'none', myReadTime: 0,
      // per fighter visuals
      v: [newSide(), newSide()], hearts: [newHearts(), newHearts()],
      // local hand
      handA: 0, pts: pts21(), tgt: pts21(), ptsValid: false,
      // opponent's hand: unit-box shapes (current, from, target) and the placed points
      rCur: pts21(), rFrom: pts21(), rOut: pts21(), rValid: false, rPose: 'none', rBlend: 1,
      // fight flow
      popups: [], goFired: false, lastTick: -1, popGo: false,
      // spell/scene.js reads these two
      light: 0.95, red: 0, hurtT: 99, moodFlash: 99,
      // hand styles (reused)
      myOpts: { state: 'ok', alpha: 1, color: undefined, progress: 0, progressColor: undefined, highlight: NO_FINGERS, glowStrength: undefined, fillAlpha: undefined, lineWidth: undefined },
      rvOpts: { state: 'ok', alpha: 1, color: undefined, progress: 0, progressColor: undefined, highlight: NO_FINGERS, glowStrength: undefined, fillAlpha: undefined, lineWidth: undefined },
      helpSnap: { sign: 'none' },
      slot: { x: 0, y: 0, size: 0 },
    };
  }

  S = fresh();

  function popup(text, color, size, x, y, dur) {
    if (S.popups.length > 4) S.popups.shift();
    S.popups.push({ text, color, size, x, y, t0: S.clock, dur: dur || 1.2 });
  }

  // ---- geometry helpers (side 0 = local, left; side 1 = opponent, right) ----

  const cxOf = (side) => SIDE_X[side];
  const tipX = (side) => SIDE_X[side] + SIDE_DIR[side] * TIP_DX;
  const tipY = () => HY + TIP_DY;
  const hitX = (side) => SIDE_X[side] + SIDE_DIR[side] * HIT_DX;
  const palette = (side) => (side === 0 ? PLAYER_LV : RIVAL_LV);
  const lvOf = (v) => Math.max(0, Math.min(3, Math.round(num(v, 0))));
  const sideOf = (d) => (d && typeof d.mine === 'boolean' ? (d.mine ? 0 : 1) : (d && d.p === S.me ? 0 : 1));

  // ---- events from the rules ----

  function onLaunch(d) {
    const side = sideOf(d);
    const lvl = lvOf(d.lvl);
    const col = palette(side)[lvl];
    const dir = SIDE_DIR[side];
    S.v[side].castT = 0;
    fxc('burst', tipX(side), tipY(), { count: 8 + lvl * 5, colors: [col, '#ffffff'], speed: [100, 300 + lvl * 90], angle: dir > 0 ? 0 : Math.PI, spread: Math.PI * 0.9, life: [0.2, 0.45], size: [3, 6], gravity: 80, shape: 'spark', blend: 'add' });
    fxc('ring', tipX(side), tipY(), { r0: 10, r1: 46 + lvl * 22, life: 0.3, color: col, width: 5 });
    if (lvl >= 2 && side === 0) fxc('shake', 0.12 * lvl);
    sfx(d.k === 'spell' ? 'blast' : 'whoosh');
  }

  function onWindup(d) {
    const side = sideOf(d);
    const lvl = lvOf(d.lvl);
    fxc('ring', tipX(side), tipY(), { r0: 90, r1: 16, life: 0.45, color: palette(side)[lvl], width: 6 });
    if (lvl >= 1) sfx('charge');
  }

  function onCharge(d) {
    const side = sideOf(d);
    const charge = lvOf(d.charge);
    const i = Math.max(0, Math.min(2, charge - 1));
    S.v[side].pipPop[i] = 0;
    const a = -Math.PI / 2 + (i - 1) * 0.42;
    const x = cxOf(side) + SIDE_DIR[side] * Math.cos(a) * PIP_R;
    const y = HY + Math.sin(a) * PIP_R;
    const col = palette(side)[Math.max(1, charge)];
    fxc('ring', x, y, { r0: 8, r1: 44 + charge * 8, life: 0.35, color: col, width: 5 });
    fxc('burst', x, y, { count: 6 + charge * 3, colors: [col, '#ffffff'], speed: [40, 160 + charge * 40], life: [0.3, 0.6], size: [3, 6], gravity: 0, shape: 'circle', blend: 'add' });
    if (side === 0) sfx('charge');
  }

  function onHit(d) {
    const side = sideOf(d);
    const dmg = Math.max(0, num(d.dmg, 1));
    const hp = num(d.hp, NaN);
    const v = S.v[side];
    const cx = cxOf(side);
    v.hurtT = 0;
    if (side === 0) S.hurtT = 0;
    if (Number.isFinite(hp)) {
      const hs = S.hearts[side];
      for (let i = Math.max(0, hp); i < hp + dmg && i < MAX_HEARTS; i++) hs[i].hurt = 0;
    }
    const col = d.reflect ? '#ffe27a' : side === 0 ? '#ff5040' : '#ffd0a0';
    fxc('burst', cx + SIDE_DIR[side] * 60, HY, { count: 12 + dmg * 3, colors: [col, '#ffd0c0', '#ffffff'], speed: [160, 420], angle: SIDE_DIR[side] > 0 ? 0 : Math.PI, spread: Math.PI * 1.6, life: [0.3, 0.7], size: [4, 8], gravity: 700, shape: 'square', blend: 'add' });
    fxc('ring', cx, HY, { r0: 16, r1: 90 + dmg * 12, life: 0.4, color: col, width: 6 });
    const heart = heartSlot(side, Math.max(0, Math.min(S.maxHp - 1, Number.isFinite(hp) ? hp : 0)), S.maxHp, S.slot);
    fxc('floatText', heart.x, heart.y + 36, `-${dmg}`, { color: side === 0 ? '#ff5050' : '#ffffff', size: 40 + Math.min(6, dmg) * 4, life: 0.95, rise: 55 });
    if (side === 0) {
      fxc('flash', '#ff2020', 0.35 + 0.05 * dmg, 0.25);
      fxc('shake', Math.min(0.9, 0.3 + 0.1 * dmg));
      fxc('hitStop', Math.min(0.1, 0.04 + 0.01 * dmg));
      sfx('hurt');
    } else {
      fxc('shake', Math.min(0.5, 0.08 + 0.05 * dmg));
      sfx('hit');
    }
    if (d.canceled) fxc('floatText', cx, HY - 215, TEXT.outcomes.interrupted, { color: side === 0 ? '#ff8a8a' : '#7ad8f8', size: 40, life: 1.05, rise: 55 });
  }

  function onWardUp(d) {
    const side = sideOf(d);
    fxc('ring', cxOf(side) + SIDE_DIR[side] * 200, HY, { r0: 20, r1: 70, life: 0.25, color: '#a0c8ff', width: 4 });
    if (side === 0) sfx('open');
  }

  function onBlock(d) {
    const side = sideOf(d);
    const x = hitX(side);
    S.v[side].blockT = 0;
    fxc('ring', x, HY, { r0: 14, r1: 100, life: 0.35, color: '#7ad8f8', width: 6 });
    fxc('burst', x, HY, { count: 14, colors: ['#ffffff', '#bfe0ff', '#7ad8f8'], speed: [140, 380], angle: SIDE_DIR[side] > 0 ? 0 : Math.PI, spread: Math.PI * 1.1, life: [0.25, 0.55], size: [3, 6], gravity: 600, shape: 'spark', blend: 'add' });
    fxc('shake', side === 0 ? 0.16 : 0.1);
    if (side === 0) fxc('hitStop', 0.04);
    fxc('floatText', x + 20 * SIDE_DIR[side], HY - 90, TEXT.outcomes.blocked, { color: '#7dffa0', size: 40, life: 0.9, rise: 55 });
    sfx('block');
  }

  function onPerfect(d) {
    const side = sideOf(d);
    const x = hitX(side);
    const v = S.v[side];
    v.perfectT = 0;
    v.blockT = 0;
    fxc('ring', x, HY, { r0: 14, r1: 150, life: 0.45, color: '#ffe27a', width: 9 });
    fxc('ring', x, HY, { r0: 8, r1: 90, life: 0.35, color: '#ffffff', width: 5 });
    fxc('burst', x, HY, { count: 22, colors: ['#fff6a0', '#ffc020', '#ffffff'], speed: [180, 480], angle: SIDE_DIR[side] > 0 ? 0 : Math.PI, spread: Math.PI * 1.3, life: [0.3, 0.7], size: [3, 7], gravity: 300, shape: 'spark', blend: 'add' });
    fxc('shake', 0.22);
    if (side === 0) {
      fxc('flash', '#fff6a0', 0.25, 0.18);
      fxc('hitStop', 0.06);
    }
    fxc('floatText', x + 30 * SIDE_DIR[side], HY - 100, TEXT.outcomes.perfect, { color: '#ffe27a', size: 46, life: 1.1, rise: 60 });
    fxc('floatText', cxOf(side), HY - 230, TEXT.outcomes.charge, { color: palette(side)[3], size: 30, life: 0.9, rise: 40 });
    sfx('combo');
  }

  function onWardBroken(d) {
    const side = sideOf(d);
    const x = hitX(side);
    S.v[side].brokenT = 0;
    fxc('burst', x, HY, { count: 20, colors: ['#4a78e0', '#bfd6ff', '#ffffff'], speed: [140, 400], angle: SIDE_DIR[side] > 0 ? 0 : Math.PI, spread: Math.PI * 1.4, life: [0.4, 0.9], size: [4, 9], gravity: 800, shape: 'square' });
    fxc('ring', x, HY, { r0: 14, r1: 120, life: 0.4, color: '#ff5040', width: 7 });
    if (d.byBlast) fxc('shake', 0.3);
    fxc('floatText', x + 10 * SIDE_DIR[side], HY - 90, TEXT.outcomes.wardBroken, { color: '#ff7060', size: 42, life: 1.1, rise: 55 });
    sfx('miss');
  }

  function onWardReady(d) {
    const side = sideOf(d);
    fxc('ring', cxOf(side) + SIDE_DIR[side] * 200, HY, { r0: 10, r1: 60, life: 0.3, color: '#a0c8ff', width: 4 });
  }

  function onMend(d) {
    const side = sideOf(d);
    const v = S.v[side];
    v.healT = 0;
    const hp = num(d.hp, NaN);
    const idx = Number.isFinite(hp) ? Math.max(0, Math.min(S.maxHp - 1, Math.round(hp) - 1)) : 0;
    S.hearts[side][Math.min(MAX_HEARTS - 1, idx)].pop = 0;
    const heart = heartSlot(side, idx, S.maxHp, S.slot);
    const hx = heart.x;
    const hy = heart.y;
    fxc('burst', cxOf(side), HY + 60, { count: 20, colors: ['#6dff90', '#9dffb4', '#ffffff'], speed: [40, 160], angle: -Math.PI / 2, spread: Math.PI * 1.2, life: [0.6, 1.1], size: [4, 9], gravity: -120, drag: 1.2, shape: 'circle', blend: 'add' });
    fxc('ring', hx, hy, { r0: 14, r1: 62, life: 0.45, color: '#7dffa0', width: 6 });
    fxc('floatText', hx, hy + 38, TEXT.outcomes.coffee, { color: '#5dff7a', size: 32, life: 0.9, rise: 50 });
    sfx('heal');
  }

  function onOver(d) {
    const w = d.winner;
    let result = 'draw';
    if (w === 0 || w === 1) result = d.mine ? 'win' : 'lose';
    if (result === 'win') {
      fxc('flash', '#ffffff', 0.5, 0.3);
      fxc('shake', 0.5);
      fxc('burst', 640, 250, { count: 40, colors: ['#ffffff', '#fff6a0', '#bfe0ff', '#ffb0a0'], speed: [160, 520], angle: -Math.PI / 2, spread: Math.PI * 1.4, life: [0.9, 1.8], size: [6, 12], gravity: 700, drag: 0.8, shape: 'paper', spin: 6 });
      fxc('ring', 640, 360, { r0: 20, r1: 300, life: 0.6, color: '#ffffff', width: 10 });
      sfx('win');
    } else if (result === 'lose') {
      fxc('flash', '#ff2020', 0.35, 0.3);
      fxc('shake', 0.4);
      sfx('gameover');
    } else {
      fxc('flash', '#bfe0ff', 0.25, 0.25);
      sfx('gameover');
    }
  }

  const handlers = {
    launch: onLaunch, windup: onWindup, charge: onCharge, hit: onHit, wardUp: onWardUp, block: onBlock,
    perfect: onPerfect, wardBroken: onWardBroken, wardReady: onWardReady, mend: onMend, over: onOver,
  };

  function event(type, data) {
    const fn = handlers[type];
    if (fn) fn(data && typeof data === 'object' ? data : EMPTY);
  }

  // ---- lifecycle ----

  function setLayer(mode) {
    const layer = ghost && ghost.layer;
    if (layer && typeof layer.setMode === 'function') layer.setMode(mode);
    S.layerMode = mode;
  }

  function reset() {
    S = fresh();
    setLayer('auto');
  }

  function release() {
    const layer = ghost && ghost.layer;
    if (layer && typeof layer.setMode === 'function') layer.setMode('auto');
  }

  // ---- reading the info ----

  function readFighter(out, f) {
    const o = f && typeof f === 'object' ? f : EMPTY;
    out.hp = num(o.hp, tv('hp', 8));
    out.charge = num(o.charge, 0);
    out.coffees = num(o.coffees, 0);
    out.sign = SIGN_SET.includes(o.sign) ? o.sign : 'none';
    out.act = ACTS.includes(o.act) ? o.act : 'free';
    out.actT = num(o.actT, 0);
    out.actTotal = num(o.actTotal, 0);
    out.lvl = num(o.lvl, 0);
    out.gather = num(o.gather, 0);
    out.mend = num(o.mend, 0);
    out.ward = !!o.ward;
    out.wardFor = num(o.wardFor, 0);
    out.stam = num(o.stam, tv('wardStamina', 3));
    out.broken = !!o.broken;
    out.brokenT = num(o.brokenT, 0);
  }

  function sync(info, hand) {
    const s = S;
    const inf = info && typeof info === 'object' ? info : EMPTY;
    s.info = inf;
    s.hand = hand || null;
    s.me = inf.me === 1 ? 1 : 0;
    s.phase = isStr(inf.phase) ? inf.phase : 'menu';
    const duel = inf.duel && typeof inf.duel === 'object' ? inf.duel : null;
    s.duel = duel;
    const fl = duel && Array.isArray(duel.f) ? duel.f : NOF;
    readFighter(s.fi[0], fl[s.me]);
    readFighter(s.fi[1], fl[1 - s.me]);
    // the local sign shows at once (the session's own tracker), without waiting for the echo of the host
    if (SIGN_SET.includes(inf.mySign)) s.fi[0].sign = inf.mySign;
    s.myRead = SIGN_SET.includes(inf.myRead) ? inf.myRead : 'none';
    s.myReadTime = num(inf.myReadTime, 0);
    s.t = num(duel && duel.t, 0);
    s.over = !!(duel && duel.over);
    const list = duel && Array.isArray(duel.shots) ? duel.shots : NOF;
    const n = Math.min(MAX_SHOTS, list.length);
    for (let i = 0; i < n; i++) {
      const sh = list[i] && typeof list[i] === 'object' ? list[i] : EMPTY;
      const o = s.shots[i];
      o.side = sh.o === s.me ? 0 : 1;
      o.k = sh.k === 'spell' ? 'spell' : 'spark';
      o.lvl = lvOf(sh.lvl);
      o.id = num(sh.id, i);
      o.t = clamp01(1 - num(sh.left, 0) / Math.max(0.001, num(sh.total, 1)));
    }
    s.nShots = n;
    const top = Math.max(s.fi[0].hp, s.fi[1].hp);
    if (top > s.maxHp) s.maxHp = Math.min(MAX_HEARTS, Math.ceil(top));
  }

  // ---- the live hand (local) ----

  const unitCache = {};
  function unitHand(pose) {
    if (!ghost || typeof ghost.poseHand !== 'function') return null;
    if (!unitCache[pose]) unitCache[pose] = ghost.poseHand(pose, 0);
    const u = unitCache[pose];
    return u && u.length >= 21 ? u : null;
  }

  // Fit the player's landmarks (or the synthetic pose hand) into the hand slot.
  function targetPoints(hand, cx, cy) {
    const tgt = S.tgt;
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
        tgt[i].x = cx + (p.x * asp - mx) * k;
        tgt[i].y = cy + 40 + (p.y - my) * k;
      }
      return true;
    }
    const pose = hand.pose === 'point' || hand.pose === 'fist' || hand.pose === 'palm' || hand.pose === 'thumb_up' || hand.pose === 'victory' ? hand.pose : 'none';
    const unit = unitHand(pose);
    if (!unit || !ghost || typeof ghost.placeHand !== 'function') return false;
    const placed = ghost.placeHand(unit, cx, cy, FX.RIVAL_SIZE, { mirror: false, rot: 0 });
    if (!placed || placed.length < 21) return false;
    for (let i = 0; i < 21; i++) { tgt[i].x = placed[i].x; tgt[i].y = placed[i].y; }
    return true;
  }

  // ---- the opponent's hand: a unit-box pose that eases between signs, placed mirrored ----

  function rivalPose() {
    const info = SIGNS[S.fi[1].sign];
    return info ? info.pose : 'none';
  }

  function updateRival(d) {
    const s = S;
    const pose = rivalPose();
    const tgt = unitHand(pose);
    if (!tgt) { s.rValid = false; return; }
    if (!s.rValid) {
      for (let i = 0; i < 21; i++) {
        s.rCur[i].x = tgt[i].x; s.rCur[i].y = tgt[i].y;
        s.rFrom[i].x = tgt[i].x; s.rFrom[i].y = tgt[i].y;
      }
      s.rPose = pose;
      s.rBlend = 1;
      s.rValid = true;
    } else if (pose !== s.rPose) {
      for (let i = 0; i < 21; i++) { s.rFrom[i].x = s.rCur[i].x; s.rFrom[i].y = s.rCur[i].y; }
      s.rPose = pose;
      s.rBlend = 0;
    }
    s.rBlend = Math.min(1, s.rBlend + d / FX.POSE_EASE);
    const k = easeInOut(s.rBlend);
    for (let i = 0; i < 21; i++) {
      s.rCur[i].x = s.rFrom[i].x + (tgt[i].x - s.rFrom[i].x) * k;
      s.rCur[i].y = s.rFrom[i].y + (tgt[i].y - s.rFrom[i].y) * k;
    }
    // The tell: the hand trembles harder as the wind-up runs out (and a little when stunned or hurt).
    const f = s.fi[1];
    let amp = 0;
    if (f.act === 'windup') {
      const wk = f.actTotal > 0 ? clamp01(1 - f.actT / f.actTotal) : 0;
      amp = 1.5 + 7 * wk + 2.5 * lvOf(f.lvl);
    } else if (f.act === 'stun') amp = 3;
    if (s.v[1].hurtT < 0.3) amp += 8 * (1 - s.v[1].hurtT / 0.3);
    let jx = 0;
    let jy = 0;
    if (amp > 0 && d > 0) { jx = (rng() - 0.5) * 2 * amp; jy = (rng() - 0.5) * 2 * amp; }
    const cx = SIDE_X[1];
    const bob = Math.sin(s.clock * 1.7) * 3;
    for (let i = 0; i < 21; i++) {
      s.rOut[i].x = cx - (s.rCur[i].x - 0.5) * FX.RIVAL_SIZE + jx;
      s.rOut[i].y = HY + (s.rCur[i].y - 0.5) * FX.RIVAL_SIZE + jy + bob;
    }
  }

  // ---- per frame ----

  function resetFight() {
    const s = S;
    s.v[0] = newSide();
    s.v[1] = newSide();
    for (let k = 0; k < 2; k++) {
      for (let i = 0; i < MAX_HEARTS; i++) { const h = s.hearts[k][i]; h.a = 1; h.pop = 99; h.hurt = 99; }
    }
    s.popups.length = 0;
    s.goFired = false;
    s.lastTick = -1;
    s.hurtT = 99;
    s.maxHp = Math.max(1, Math.round(tv('hp', 8)));
  }

  function fireGo() {
    if (S.goFired) return;
    S.goFired = true;
    popup(TEXT.go, '#ffe27a', 120, COUNTDOWN.x, COUNTDOWN.y, 1.0);
    sfx('go');
  }

  function update(dt, info, hand) {
    const d = dt > 0 && Number.isFinite(dt) ? dt : 0;
    const s = S;
    sync(info, hand);
    const inf = s.info;
    if (s.phase !== s.prevPhase) {
      const prev = s.prevPhase;
      s.prevPhase = s.phase;
      s.phaseT = 0;
      if (s.phase === 'ready' || (s.phase === 'fight' && prev !== 'ready' && prev !== 'fight')) resetFight();
      const wantLayer = s.phase === 'ready' || s.phase === 'fight' ? 'off' : 'auto';
      if (wantLayer !== s.layerMode) setLayer(wantLayer);
    }
    if (d > 0) {
      s.clock += d;
      s.phaseT += d;
      s.hurtT += d;
      for (let k = 0; k < 2; k++) {
        const v = s.v[k];
        v.blockT += d; v.perfectT += d; v.brokenT += d; v.hurtT += d; v.healT += d; v.castT += d; v.commitT += d;
        for (let i = 0; i < 3; i++) v.pipPop[i] += d;
        const hs = s.hearts[k];
        for (let i = 0; i < MAX_HEARTS; i++) { hs[i].pop += d; hs[i].hurt += d; }
      }
    }
    if (s.popups.length) s.popups = s.popups.filter((p) => s.clock - p.t0 <= p.dur + 0.05);

    const inFight = s.phase === 'ready' || s.phase === 'fight';
    const inScene = inFight || s.phase === 'over';

    // countdown: a tick on each new number, "Duelo!" at zero and when the fight starts
    if (s.phase === 'ready') {
      const c = num(inf.countdown, NaN);
      if (Number.isFinite(c)) {
        const n = Math.ceil(Math.max(0, c));
        if (n !== s.lastTick) {
          s.lastTick = n;
          if (n > 0) sfx('click');
        }
        if (c <= 0) fireGo();
      }
    } else if (s.phase === 'fight') fireGo();

    // The live hand of the local player (the shell's own outline is off during the fight).
    const hnd = s.hand;
    const present = !!(hnd && hnd.present) && s.phase !== 'over';
    s.handA += ((present ? 1 : 0) - s.handA) * Math.min(1, d * 9);
    const hj = s.v[0].hurtT < 0.3 ? 9 * Math.pow(1 - s.v[0].hurtT / 0.3, 2) : 0;
    const hx = SIDE_X[0] + hj * Math.sin(s.clock * 150);
    const hy = HY + hj * 0.6 * Math.cos(s.clock * 130) + Math.sin(s.clock * 1.7) * 4;
    if (inScene && present && targetPoints(hnd, hx, hy)) {
      const k = s.ptsValid ? 1 - Math.exp(-d / FX.HAND_SMOOTH) : 1;
      for (let i = 0; i < 21; i++) {
        s.pts[i].x += (s.tgt[i].x - s.pts[i].x) * k;
        s.pts[i].y += (s.tgt[i].y - s.pts[i].y) * k;
      }
      s.ptsValid = true;
    } else if (!present) {
      s.ptsValid = false;
    }

    // Per fighter: shield, lock chip, sign commit flash, hearts.
    for (let k = 0; k < 2; k++) {
      const f = s.fi[k];
      const v = s.v[k];
      if (f.ward) v.shield = Math.min(1, v.shield + (d > 0 ? d / FX.SHIELD_UP : 0));
      else v.shield -= v.shield * Math.min(1, d * 16);
      if (v.shield < 0.001) v.shield = 0;
      const locked = f.act !== 'free' && s.phase === 'fight';
      if (locked) v.lockKind = f.act;
      v.lockA += ((locked ? 1 : 0) - v.lockA) * Math.min(1, d * FX.LOCK_FADE);
      if (v.lockA < 0.001) v.lockA = 0;
      if (f.sign !== v.lastSign) { v.lastSign = f.sign; v.commitT = 0; }
      const hs = s.hearts[k];
      for (let i = 0; i < MAX_HEARTS; i++) {
        hs[i].a += ((i < Math.ceil(f.hp - 1e-6) ? 1 : 0.25) - hs[i].a) * Math.min(1, d * 10);
      }
    }
    updateRival(d);
  }

  // ---- fight drawing: opponent and local hand ----

  function mineStyle(o) {
    const s = S;
    const f = s.fi[0];
    o.alpha = s.handA;
    o.color = undefined;
    o.progress = 0;
    o.progressColor = undefined;
    o.highlight = NO_FINGERS;
    o.glowStrength = undefined;
    o.fillAlpha = undefined;
    o.lineWidth = undefined;
    const v = s.v[0];
    if (v.hurtT < FX.HURT_TIME) {
      const k = v.hurtT / FX.HURT_TIME;
      o.color = '#ff4040';
      o.alpha = s.handA * (0.95 * (1 - k) + 0.3 * k);
      o.fillAlpha = 0.3 * (1 - k);
      o.glowStrength = 2 * (1 - k) + 0.3;
      return o;
    }
    if (f.act === 'stun') {
      o.color = '#ff6a6a';
      o.glowStrength = 0.5;
    } else if (f.act === 'windup') {
      o.color = PLAYER_LV[lvOf(f.lvl)];
      o.glowStrength = 1.4 + 0.6 * Math.sin(s.clock * 18);
      o.fillAlpha = 0.18;
    } else if (f.act === 'recover') {
      o.color = '#9aa4c0';
      o.alpha = s.handA * 0.7;
      o.glowStrength = 0.3;
    } else if (f.sign !== 'none' && SIGNS[f.sign]) {
      o.color = SIGNS[f.sign].color;
      o.glowStrength = 1.1 + 0.2 * f.charge * (f.sign === 'gather' ? 1 : 0);
    }
    const read = s.myRead;
    if (read !== 'none' && SIGNS[read] && (f.sign === read || s.myReadTime >= SIGN_SHOW_AFTER)) {
      o.highlight = SIGNS[read].fingers;
      o.progress = f.sign === read ? 1 : clamp01(s.myReadTime / readHold(read));
      o.progressColor = SIGNS[read].color;
    }
    return o;
  }

  function readHold(sign) {
    return sign === 'ward' ? tv('wardSignHold', 0.06) : tv('signHold', 0.2);
  }

  // The opponent: warm outline, trembling and glowing harder as a wind-up runs out.
  function rivalStyle(o) {
    const s = S;
    const f = s.fi[1];
    const v = s.v[1];
    o.alpha = 1;
    o.color = RIVAL_BASE;
    o.progress = 0;
    o.progressColor = undefined;
    o.highlight = NO_FINGERS;
    o.glowStrength = f.sign === 'none' ? 0.6 : 1.1;
    o.fillAlpha = undefined;
    o.lineWidth = undefined;
    if (f.sign === 'none') o.alpha = 0.8;
    if (v.hurtT < FX.HURT_TIME) {
      const k = v.hurtT / FX.HURT_TIME;
      o.color = '#ff3030';
      o.alpha = 0.95 * (1 - k) + 0.4 * k;
      o.fillAlpha = 0.3 * (1 - k);
      o.glowStrength = 2 * (1 - k) + 0.4;
      return o;
    }
    if (f.act === 'stun') {
      o.color = '#ff6a6a';
      o.glowStrength = 0.5;
    } else if (f.act === 'windup') {
      const k = f.actTotal > 0 ? clamp01(1 - f.actT / f.actTotal) : 0;
      o.color = RIVAL_LV[lvOf(f.lvl)];
      o.glowStrength = 1.6 + 2.2 * k + 0.6 * Math.sin(s.clock * (16 + 14 * k));
      o.fillAlpha = 0.2 + 0.25 * k;
      o.lineWidth = 6 + 3 * k;
    } else if (f.act === 'recover') {
      o.color = '#b6a39a';
      o.alpha = 0.7;
      o.glowStrength = 0.3;
    }
    return o;
  }

  // Wind-up tell: a growing glow, a ring closing in and an orb charging at the fingertip. Colour by level.
  function drawTell(g, side) {
    const s = S;
    const f = s.fi[side];
    if (f.act !== 'windup') return;
    const k = f.actTotal > 0 ? clamp01(1 - f.actT / f.actTotal) : 0;
    const lvl = lvOf(f.lvl);
    const col = palette(side)[lvl];
    const sc = 1 + 0.22 * lvl;
    const pulse = 0.8 + 0.2 * Math.sin(s.clock * (14 + 10 * k));
    const cx = cxOf(side);
    glow(g, cx, HY, (140 + 170 * k) * sc, col, (0.25 + 0.5 * k) * pulse);
    arc(g, cx, HY, 60 + 150 * (1 - k), 0, Math.PI * 2, withAlpha(col, 0.3 + 0.5 * k), 4 + 6 * k);
    const x = tipX(side) + Math.sin(s.clock * 50) * 2 * k;
    const y = tipY() + Math.cos(s.clock * 43) * 2 * k;
    const r = (10 + 26 * k) * sc;
    glow(g, x, y, r * 3.4, col, 0.6 + 0.3 * k);
    disc(g, x, y, r, side === 0 ? '#e8f8ff' : '#2a0f08', col, 4);
    disc(g, x - r * 0.25, y - r * 0.25, r * 0.3, 'rgba(255,255,255,0.7)', null);
    if (lvl >= 2) {
      g.save();
      g.globalCompositeOperation = 'lighter';
      g.strokeStyle = withAlpha(col, 0.7);
      g.lineWidth = 3;
      for (let i = 0; i < 3 + lvl; i++) {
        const a = s.clock * 9 + (i / (3 + lvl)) * Math.PI * 2;
        g.beginPath();
        g.moveTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
        g.lineTo(x + Math.cos(a) * (r + 12 + 6 * lvl), y + Math.sin(a) * (r + 12 + 6 * lvl));
        g.stroke();
      }
      g.restore();
    }
  }

  function drawAura(g, side) {
    const s = S;
    const f = s.fi[side];
    const cx = cxOf(side);
    const lv = lvOf(f.charge);
    const t = s.clock;
    glow(g, cx, HY, 230, side === 0 ? MINE_AURA : RIVAL_AURA, 0.16);
    if (lv <= 0) return;
    const col = palette(side)[lv];
    const pulse = 0.85 + 0.15 * Math.sin(t * (5 + 2 * lv));
    glow(g, cx, HY, (110 + 48 * lv) * pulse, col, 0.2 + 0.1 * lv);
    if (lv >= 2) {
      g.save();
      g.globalCompositeOperation = 'lighter';
      g.strokeStyle = withAlpha(col, 0.5);
      g.lineWidth = 3;
      for (let i = 0; i < lv * 2; i++) {
        const a = t * (1.4 + 0.5 * lv) + (i / (lv * 2)) * Math.PI * 2;
        const r = 120 + 12 * Math.sin(t * 3 + i);
        g.beginPath();
        g.arc(cx, HY, r, a, a + 0.35);
        g.stroke();
      }
      g.restore();
    }
    if (lv >= 3) {
      g.save();
      g.globalCompositeOperation = 'lighter';
      g.fillStyle = withAlpha(col, 0.22);
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2 - t * 0.9;
        g.beginPath();
        g.moveTo(cx + Math.cos(a - 0.1) * 80, HY + Math.sin(a - 0.1) * 80);
        g.lineTo(cx + Math.cos(a) * 190, HY + Math.sin(a) * 190);
        g.lineTo(cx + Math.cos(a + 0.1) * 80, HY + Math.sin(a + 0.1) * 80);
        g.closePath();
        g.fill();
      }
      g.restore();
    }
  }

  function drawEmptySlot(g, kit) {
    const s = S;
    g.save();
    g.strokeStyle = 'rgba(255,255,255,0.35)';
    g.lineWidth = 4;
    g.setLineDash([14, 12]);
    g.lineDashOffset = -s.clock * 20;
    g.beginPath();
    g.arc(SIDE_X[0], HY, 130, 0, Math.PI * 2);
    g.stroke();
    g.restore();
    kit.text(g, TEXT.showHand, SIDE_X[0], HY + 8, { size: 30, bold: true, align: 'center', color: '#ffffff' });
  }

  function drawHands(g, kit) {
    const s = S;
    if (s.ptsValid && s.handA > 0.01 && ghost && typeof ghost.draw === 'function') {
      ghost.draw(g, s.pts, mineStyle(s.myOpts));
    } else if (!s.ptsValid && s.phase !== 'over') {
      drawEmptySlot(g, kit);
    }
    if (s.rValid && ghost && typeof ghost.draw === 'function') ghost.draw(g, s.rOut, rivalStyle(s.rvOpts));
  }

  // ---- ring, pips, shield ----

  function pip(g, x, y, level, filled, pop, t, pal, scale) {
    const sc = scale * (pop < 0.4 ? 0.4 + 0.6 * easeOutBack(pop / 0.35) : 1);
    const col = pal[level];
    g.save();
    g.translate(x, y);
    g.scale(sc, sc);
    if (!filled) {
      disc(g, 0, 0, 13, 'rgba(8,12,24,0.7)', 'rgba(255,255,255,0.3)', 3);
      g.restore();
      return;
    }
    const r = 13 + level * 3;
    glow(g, 0, 0, r * 2.6, col, 0.55 + 0.1 * level);
    if (level >= 3) {
      g.save();
      g.globalCompositeOperation = 'lighter';
      g.fillStyle = withAlpha(col, 0.55);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + t * 1.5;
        g.beginPath();
        g.moveTo(Math.cos(a - 0.12) * r, Math.sin(a - 0.12) * r);
        g.lineTo(Math.cos(a) * r * 2.1, Math.sin(a) * r * 2.1);
        g.lineTo(Math.cos(a + 0.12) * r, Math.sin(a + 0.12) * r);
        g.closePath();
        g.fill();
      }
      g.restore();
    }
    disc(g, 0, 0, r, col, '#10131c', 3);
    disc(g, -r * 0.3, -r * 0.3, r * 0.35, 'rgba(255,255,255,0.75)', null);
    if (level >= 2) {
      const a = t * 4;
      disc(g, Math.cos(a) * (r + 7), Math.sin(a) * (r + 7), 3.5, '#ffffff', null);
    }
    g.restore();
  }

  function drawChargePips(g, side) {
    const s = S;
    const f = s.fi[side];
    const v = s.v[side];
    const lv = lvOf(f.charge);
    const pal = palette(side);
    const dir = SIDE_DIR[side];
    const cx = cxOf(side);
    for (let i = 0; i < 3; i++) {
      const a = -Math.PI / 2 + (i - 1) * 0.42;
      pip(g, cx + dir * Math.cos(a) * PIP_R, HY + Math.sin(a) * PIP_R, i + 1, i < lv, v.pipPop[i], s.clock, pal, 1);
    }
    if (f.gather > 0.01 && lv < 3) {
      const a = -Math.PI / 2 + (lv - 1) * 0.42;
      arc(g, cx + dir * Math.cos(a) * PIP_R, HY + Math.sin(a) * PIP_R, 21, -Math.PI / 2, -Math.PI / 2 + clamp01(f.gather) * Math.PI * 2, pal[lv + 1], 5);
    }
  }

  // The ring around the hand: for the local player which sign is being read and how far its commit is (no name);
  // for the opponent its committed sign, as a closed coloured ring.
  function drawSignRing(g, side) {
    const s = S;
    const cx = cxOf(side);
    arc(g, cx, HY, RING_R, 0, Math.PI * 2, 'rgba(255,255,255,0.13)', 8);
    if (side === 0) {
      const read = s.myRead;
      if (read === 'none' || !SIGNS[read]) return;
      const col = SIGNS[read].color;
      const committed = s.fi[0].sign === read;
      if (!committed && s.myReadTime < SIGN_SHOW_AFTER) return;
      const frac = committed ? 1 : clamp01(s.myReadTime / readHold(read));
      if (frac > 0.002) arc(g, cx, HY, RING_R, -Math.PI / 2, -Math.PI / 2 + frac * Math.PI * 2, col, 10);
      if (committed) {
        g.save();
        g.globalCompositeOperation = 'lighter';
        g.globalAlpha = 0.3 + 0.12 * Math.sin(s.clock * 9);
        arc(g, cx, HY, RING_R, 0, Math.PI * 2, col, 22);
        g.restore();
      }
    } else {
      const sign = s.fi[1].sign;
      if (sign === 'none' || !SIGNS[sign]) return;
      const col = SIGNS[sign].color;
      arc(g, cx, HY, RING_R, 0, Math.PI * 2, withAlpha(col, 0.8), 10);
      const fl = 1 - seg(s.v[1].commitT, 0, 0.35);
      if (fl > 0.01) {
        g.save();
        g.globalCompositeOperation = 'lighter';
        g.globalAlpha = 0.5 * fl;
        arc(g, cx, HY, RING_R, 0, Math.PI * 2, col, 24);
        g.restore();
      }
    }
  }

  function sector(g, r0, r1, a0, a1) {
    g.beginPath();
    g.arc(0, 0, r1, a0, a1);
    g.arc(0, 0, r0, a1, a0, true);
    g.closePath();
  }

  // Shield body, perfect-window shimmer, stamina arc and the broken state, mirrored for the opponent so it
  // always faces the other hand.
  function drawWard(g, side) {
    const s = S;
    const f = s.fi[side];
    const v = s.v[side];
    const A = WARD_HALF;
    const wardMax = tv('wardStamina', 3);
    const perfectWindow = Math.max(0.01, tv('perfectWindow', 0.4));
    const breakCd = Math.max(0.01, tv('wardBreakCooldown', 2.2));
    const frac = clamp01(f.stam / wardMax);
    g.save();
    g.translate(cxOf(side), HY);
    g.scale(SIDE_DIR[side], 1);
    if (v.shield > 0.02) {
      const sc = easeOutBack(v.shield);
      g.save();
      g.scale(sc, sc);
      g.globalAlpha = clamp01(v.shield * 1.2);
      const rows = 2;
      for (let r = 0; r < rows; r++) {
        const ra = lerp(WARD_R0, WARD_R1, r / rows);
        const rb = lerp(WARD_R0, WARD_R1, (r + 1) / rows);
        for (let c = 0; c < 8; c++) {
          const da = (2 * A) / 8;
          const aa = -A + (c + (r % 2 ? 0.5 : 0)) * da;
          const a0 = Math.max(-A, aa);
          const a1 = Math.min(A, aa + da);
          if (a1 <= a0) continue;
          sector(g, ra, rb, a0, a1);
          g.fillStyle = (c + r) % 2 ? 'rgba(80,130,245,0.6)' : 'rgba(40,90,205,0.6)';
          g.fill();
          g.lineWidth = 3;
          g.strokeStyle = 'rgba(190,215,255,0.85)';
          g.stroke();
        }
      }
      sector(g, WARD_R0, WARD_R1, -A, A);
      g.lineWidth = 5;
      g.lineJoin = 'round';
      g.strokeStyle = '#1c1c24';
      g.stroke();
      const pk = f.ward ? 1 - clamp01(f.wardFor / perfectWindow) : 0;
      g.globalCompositeOperation = 'lighter';
      g.strokeStyle = withAlpha('#fff6a0', 0.15 + 0.7 * pk);
      g.lineWidth = 8 + 14 * pk;
      g.beginPath();
      g.arc(0, 0, WARD_R1 + 3, -A, A);
      g.stroke();
      if (v.blockT < 0.3) {
        g.globalAlpha = 1 - v.blockT / 0.3;
        g.fillStyle = 'rgba(200,230,255,0.55)';
        sector(g, WARD_R0, WARD_R1, -A, A);
        g.fill();
      }
      g.restore();
    }
    const base = f.broken ? 'rgba(255,60,60,0.25)' : 'rgba(255,255,255,0.16)';
    arc(g, 0, 0, WARD_STAM_R, -A, A, '#10131c', 14, 'butt');
    arc(g, 0, 0, WARD_STAM_R, -A, A, base, 10, 'butt');
    if (!f.broken && frac > 0.003) {
      const col = frac > 0.5 ? '#6aa8ff' : frac > 0.25 ? '#ffc850' : '#ff5040';
      arc(g, 0, 0, WARD_STAM_R, -A, -A + frac * 2 * A, col, 10, 'butt');
    }
    if (f.broken) {
      const kk = 1 - clamp01(f.brokenT / breakCd);
      g.save();
      g.setLineDash([10, 8]);
      arc(g, 0, 0, WARD_STAM_R, -A, A, 'rgba(255,70,60,0.9)', 8, 'butt');
      g.setLineDash([]);
      arc(g, 0, 0, WARD_STAM_R + 12, -A, -A + kk * 2 * A, '#ff9080', 4, 'butt');
      g.strokeStyle = '#ff5040';
      g.lineWidth = 3;
      for (let i = 0; i < 5; i++) {
        const ang = -A + ((i + 0.5) / 5) * 2 * A;
        const x0 = Math.cos(ang) * (WARD_STAM_R - 22);
        const y0 = Math.sin(ang) * (WARD_STAM_R - 22);
        const j = (((i * 37) % 11) / 11 - 0.5) * 16;
        g.beginPath();
        g.moveTo(x0, y0);
        g.lineTo(x0 + 8 + j, y0 + 14);
        g.lineTo(x0 - 6, y0 + 26 + j);
        g.stroke();
      }
      g.restore();
    }
    g.restore();
  }

  // ---- chips under the hands ----

  function drawBrokenChip(g, kit, side) {
    const f = S.fi[side];
    if (!f.broken) return;
    const w = 210;
    const x = cxOf(side) + SIDE_DIR[side] * BROKEN_DX;
    const y = HY + BROKEN_DY;
    kit.panel(g, x - w / 2, y - 20, w, 40, { sunken: true });
    kit.text(g, `${TEXT.wardBroken} ${Math.max(0, f.brokenT).toFixed(1)} s`, x, y, {
      size: 17, bold: true, align: 'center', baseline: 'middle', color: kit.PAL.red,
    });
  }

  function drawLockChip(g, kit, side) {
    const v = S.v[side];
    const f = S.fi[side];
    if (v.lockA < 0.02) return;
    const w = 250;
    const h = 44;
    const x = cxOf(side) - w / 2;
    const y = LOCK_Y - h / 2;
    const act = v.lockKind;
    g.save();
    g.globalAlpha = clamp01(v.lockA);
    kit.panel(g, x, y, w, h, { sunken: true });
    const ix = x + 24;
    const iy = y + h / 2;
    const col = act === 'stun' ? '#c00000' : act === 'windup' ? '#c08000' : '#505870';
    px(g, '#1c1c24', ix - 10, iy - 2, 20, 16);
    px(g, col, ix - 8, iy, 16, 12);
    arc(g, ix, iy - 3, 6, Math.PI, 0, '#1c1c24', 4, 'butt');
    kit.text(g, TEXT.lock[act] || '', x + 46, y + h / 2 - 3, { size: 20, bold: true, baseline: 'middle', color: kit.PAL.text });
    const frac = f.actTotal > 0 ? clamp01(f.actT / f.actTotal) : 0;
    px(g, '#808080', x + 46, y + h - 12, w - 58, 5);
    px(g, col, x + 46, y + h - 12, (w - 58) * frac, 5);
    g.restore();
  }

  function drawMend(g, kit, side) {
    const f = S.fi[side];
    const k = clamp01(f.mend);
    if (k <= 0.001) return;
    const w = 220;
    const cx = cxOf(side);
    ctx.art.draw(g, 'coffee', cx - w / 2 - 22, MEND_Y, 36 + Math.sin(S.clock * 12) * 2);
    kit.bar(g, cx - w / 2, MEND_Y - 10, w, 20, k, { color: kit.PAL.green });
  }

  function drawHealCup(g, side) {
    const v = S.v[side];
    if (v.healT >= 0.9) return;
    const out = 1 - seg(v.healT, 0.55, 0.85);
    const sc = Math.max(0.001, easeOutBack(seg(v.healT, 0, 0.3)) * out);
    g.save();
    g.translate(cxOf(side), HY - 200);
    g.scale(sc, sc);
    g.globalAlpha = clamp01(out);
    ctx.art.draw(g, 'coffee', 0, 0, 90);
    g.restore();
  }

  // ---- shots ----

  function trail(g, x0, y0, x1, y1, color, n, r) {
    g.save();
    g.globalCompositeOperation = 'lighter';
    for (let i = 1; i <= n; i++) {
      const k = i / (n + 1);
      g.globalAlpha = (1 - k) * 0.5;
      disc(g, lerp(x0, x1, k), lerp(y0, y1, k), r * (1 - k * 0.7), color, null);
    }
    g.restore();
  }

  function shotX(side, t) { return lerp(tipX(side), hitX(1 - side), t); }
  function shotY(side, t, lift) { return lerp(tipY(), HY, t) - Math.sin(Math.PI * t) * lift; }

  function drawShots(g) {
    const s = S;
    for (let i = 0; i < s.nShots; i++) {
      const p = s.shots[i];
      const side = p.side;
      const lv = p.lvl;
      const col = palette(side)[lv];
      const lift = 30 + lv * 8;
      const x = shotX(side, p.t);
      const y = shotY(side, p.t, lift);
      const tb = Math.max(0, p.t - 0.22);
      trail(g, x, y, shotX(side, tb), shotY(side, tb, lift), col, 7, 10 + lv * 6);
      const r = p.k === 'spark' ? 11 : 20 + lv * 9;
      glow(g, x, y, r * 3, col, 0.7);
      disc(g, x, y, r, col, side === 0 ? '#ffffff' : '#ffe6c8', 3);
      disc(g, x, y, r * 0.45, '#ffffff', null);
      if (lv >= 2) {
        g.save();
        g.globalCompositeOperation = 'lighter';
        g.strokeStyle = withAlpha(col, 0.7);
        g.lineWidth = 3;
        for (let k = 0; k < 3 + lv; k++) {
          const a = s.clock * 9 + (k / (3 + lv)) * Math.PI * 2;
          g.beginPath();
          g.moveTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
          g.lineTo(x + Math.cos(a) * (r + 12 + 6 * lv), y + Math.sin(a) * (r + 12 + 6 * lv));
          g.stroke();
        }
        g.restore();
      }
    }
  }

  // ---- HUD ----

  function drawHud(g, kit, inf) {
    const s = S;
    const art = ctx.art;
    const n = s.maxHp;
    const cof = Math.max(0, Math.min(4, Math.round(tv('coffees', 1))));
    for (let side = 0; side < 2; side++) {
      const p = PANELS[side];
      const f = s.fi[side];
      kit.panel(g, p.x, p.y, p.w, p.h, { title: side === 0 ? TEXT.you : TEXT.rival });
      kit.text(g, `${Math.max(0, Math.ceil(f.hp - 1e-6))} / ${n}`, p.x + p.w - 14, p.y + 18, { size: 18, color: '#ffffff', bold: true, align: 'right', baseline: 'middle' });
      const hs = s.hearts[side];
      for (let i = 0; i < n; i++) {
        const h = hs[i];
        const slot = heartSlot(side, i, n, s.slot);
        let sc = 1;
        if (h.pop < 0.45) sc = 0.3 + 0.7 * easeOutBack(h.pop / 0.4);
        let ox = 0;
        if (h.hurt < 0.35) ox = Math.sin(h.hurt * 90) * 5 * (1 - h.hurt / 0.35);
        g.save();
        g.translate(slot.x + ox, slot.y);
        g.scale(sc, sc);
        art.draw(g, 'heart', 0, 0, slot.size, { alpha: h.a });
        g.restore();
      }
      for (let j = 0; j < Math.max(cof, Math.min(4, Math.round(f.coffees))); j++) {
        const c = coffeeSlot(side, j, s.slot);
        art.draw(g, 'coffee', c.x, c.y, c.size, { alpha: j < f.coffees ? 1 : 0.2 });
      }
    }
    // match clock
    const left = Math.max(0, tv('matchTime', 120) - s.t);
    const secs = Math.ceil(left - 1e-6);
    const urgent = left <= 15 && s.phase === 'fight';
    const mm = Math.floor(secs / 60);
    const ss = secs % 60;
    const pulse = urgent ? 0.5 + 0.5 * Math.sin(s.clock * 8) : 0;
    kit.panel(g, CLOCK.x, CLOCK.y, CLOCK.w, CLOCK.h, { sunken: true });
    if (urgent) { g.save(); g.globalAlpha = 0.2 * pulse; px(g, '#ff0000', CLOCK.x + 3, CLOCK.y + 3, CLOCK.w - 6, CLOCK.h - 6); g.restore(); }
    kit.text(g, `${mm < 10 ? '0' : ''}${mm}:${ss < 10 ? '0' : ''}${ss}`, CLOCK.x + CLOCK.w / 2, CLOCK.y + CLOCK.h / 2 + 1, {
      size: 40, bold: true, align: 'center', baseline: 'middle', color: urgent ? kit.PAL.red : kit.PAL.text,
    });
    // latency chip
    const rtt = inf.rtt;
    if (Number.isFinite(rtt) && rtt >= 0) {
      kit.panel(g, LATENCY.x, LATENCY.y, LATENCY.w, LATENCY.h, { sunken: true });
      kit.text(g, `${TEXT.latency} ${Math.round(rtt)} ms`, LATENCY.x + LATENCY.w / 2, LATENCY.y + LATENCY.h / 2 + 1, {
        size: 16, bold: true, align: 'center', baseline: 'middle', color: rtt > 250 ? '#b06000' : kit.PAL.green,
      });
    }
  }

  // ---- the fight scene ----

  function drawScene(g, kit, inf) {
    const s = S;
    drawBackground(g, ctx.art, s);
    for (let side = 0; side < 2; side++) {
      drawAura(g, side);
      drawTell(g, side);
    }
    drawHands(g, kit);
    for (let side = 0; side < 2; side++) {
      drawSignRing(g, side);
      drawChargePips(g, side);
      drawWard(g, side);
    }
    drawShots(g);
    for (let side = 0; side < 2; side++) {
      drawBrokenChip(g, kit, side);
      drawLockChip(g, kit, side);
      drawMend(g, kit, side);
      drawHealCup(g, side);
    }
    drawHud(g, kit, inf);
  }

  // The big countdown of 'ready'.
  function drawCountdown(g, inf) {
    const c = num(inf.countdown, NaN);
    outlined(g, TEXT.ready, 640, 170, 52, '#ffffff');
    if (!Number.isFinite(c) || c <= 0) return;
    const n = Math.ceil(c);
    const sub = n - c;
    const pop = 1 + 0.4 * (1 - easeOutCubic(seg(sub, 0, 0.35)));
    const a = 1 - seg(sub, 0.85, 1);
    g.save();
    g.translate(COUNTDOWN.x, COUNTDOWN.y);
    g.scale(pop, pop);
    outlined(g, String(n), 0, 0, 220, '#ffe27a', a);
    g.restore();
  }

  // ---- lobby drawing ----

  function backdrop(g, dim) {
    drawBackground(g, ctx.art, S);
    g.save();
    g.fillStyle = `rgba(4,8,18,${dim})`;
    g.fillRect(0, 0, W, H);
    g.restore();
  }

  function isHot(kit, hand, r) { return kit.hit(hand, r.x, r.y, r.w, r.h); }

  // A big button with its own label (sized to fit) and a bright frame while the hand is over it.
  function bigButton(g, kit, hand, r, label, o = {}) {
    const hot = !o.disabled && isHot(kit, hand, r);
    const pressed = !!o.pressed || (hot && !!(hand && hand.pinch));
    if (hot) {
      const pulse = 0.5 + 0.5 * Math.sin(S.clock * 8);
      glow(g, r.x + r.w / 2, r.y + r.h / 2, Math.max(r.w, r.h) * 0.9, '#ffe27a', 0.16 + 0.1 * pulse);
      px(g, '#ffe27a', r.x - 5, r.y - 5, r.w + 10, r.h + 10);
      px(g, '#10131c', r.x - 2, r.y - 2, r.w + 4, r.h + 4);
    }
    kit.button(g, r.x, r.y, r.w, r.h, '', { hot, pressed });
    const size = fitSize(label, r.w - 24, o.size || Math.max(20, Math.min(40, Math.floor(r.h * 0.4))));
    const off = pressed ? 2 : 0;
    kit.text(g, label, r.x + r.w / 2 + off, r.y + r.h / 2 + off, {
      size, bold: true, align: 'center', baseline: 'middle', color: o.disabled ? kit.PAL.shadow : kit.PAL.text,
    });
    return hot;
  }

  function spinner(g, cx, cy, r) {
    const n = 12;
    const head = ((S.clock * 1.2) % 1) * n;
    g.save();
    g.translate(cx, cy);
    g.lineCap = 'round';
    g.lineWidth = 9;
    g.strokeStyle = '#ffe27a';
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const kk = (((head - i) % n) + n) % n / n;
      g.globalAlpha = 1 - kk * 0.85;
      g.beginPath();
      g.moveTo(Math.cos(a) * r * 0.6, Math.sin(a) * r * 0.6);
      g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      g.stroke();
    }
    g.restore();
  }

  function errorLine(g, kit, key, x, y, maxW, fallback) {
    const msg = isStr(key) && TEXT.errors[key] ? TEXT.errors[key] : fallback;
    if (!msg) return;
    outlined(g, msg, x, y, fitSize(msg, maxW, 30), '#ff6a6a');
  }

  function backButton(g, kit, hand) {
    bigButton(g, kit, hand, BACK_BTN, TEXT.back);
  }

  function drawMenu(g, kit, inf, hand) {
    backdrop(g, 0.5);
    outlined(g, TEXT.title, 640, 120, 76, '#ffe27a');
    const off = inf.error === 'offline';
    bigButton(g, kit, hand, MENU_BTNS.create, TEXT.create, { disabled: off });
    bigButton(g, kit, hand, MENU_BTNS.join, TEXT.join, { disabled: off });
    bigButton(g, kit, hand, MENU_BTNS.help, TEXT.help, { size: 44 });
    errorLine(g, kit, inf.error, 640, 625, 1000, null);
  }

  function drawHelpScreen(g, kit, inf, hand) {
    backdrop(g, 0.3);
    S.helpSnap.sign = SIGN_SET.includes(inf.mySign) ? inf.mySign : 'none';
    const env = { kit, ghost, TEXT, unit: unitHand };
    drawHelp(g, S, env, S.helpSnap);
  }

  function drawCentre(g, kit, hand, label) {
    backdrop(g, 0.5);
    const p = WAIT_PANEL;
    kit.panel(g, p.x, p.y, p.w, p.h, { title: TEXT.title });
    spinner(g, p.x + p.w / 2, p.y + 110, 44);
    kit.text(g, label, p.x + p.w / 2, p.y + 230, { size: fitSize(label, p.w - 40, 34), bold: true, align: 'center', baseline: 'middle' });
    backButton(g, kit, hand);
  }

  function codeDigits(v) {
    const raw = Array.isArray(v) ? v.join('') : v === undefined || v === null ? '' : String(v);
    return raw.replace(/\D/g, '').slice(0, 4);
  }

  function drawCreating(g, kit, inf, hand) {
    drawCentre(g, kit, hand, TEXT.creating);
  }

  function drawJoining(g, kit, inf, hand) {
    drawCentre(g, kit, hand, TEXT.joining);
    const code = codeDigits(inf.typed !== undefined ? inf.typed : inf.code);
    if (code) kit.text(g, code, WAIT_PANEL.x + WAIT_PANEL.w / 2, WAIT_PANEL.y + 270, { size: 28, bold: true, align: 'center', baseline: 'middle', color: kit.PAL.title });
  }

  function drawWaiting(g, kit, inf, hand) {
    backdrop(g, 0.5);
    outlined(g, TEXT.waitingTitle, 640, 120, 60, '#ffe27a');
    const code = codeDigits(inf.code);
    const t = S.clock;
    for (let i = 0; i < 4; i++) {
      const r = CODE_PLATES[i];
      const pulse = 0.5 + 0.5 * Math.sin(t * 2.2 + i * 0.5);
      glow(g, r.x + r.w / 2, r.y + r.h / 2, 150, '#ffe27a', 0.1 + 0.08 * pulse);
      kit.panel(g, r.x, r.y, r.w, r.h, { sunken: true });
      kit.text(g, code[i] || '·', r.x + r.w / 2, r.y + r.h / 2 + 4, { size: 140, bold: true, align: 'center', baseline: 'middle', color: kit.PAL.title });
    }
    const bob = Math.sin(t * 2.2) * 3;
    outlined(g, TEXT.waitingHint, 640, 500 + bob, fitSize(TEXT.waitingHint, 900, 40), '#ffffff');
    outlined(g, TEXT.waitingWait, 640, 560, 28, '#bfe0ff', 0.6 + 0.4 * Math.sin(t * 3));
    backButton(g, kit, hand);
  }

  function drawJoin(g, kit, inf, hand) {
    backdrop(g, 0.5);
    outlined(g, TEXT.joinTitle, JOIN_TITLE.x, JOIN_TITLE.y, fitSize(TEXT.joinTitle, 600, 46), '#ffe27a');
    const typed = codeDigits(inf.typed);
    const blink = Math.floor(S.clock * 2.5) % 2 === 0;
    for (let i = 0; i < 4; i++) {
      const r = CODE_BOXES[i];
      if (i === typed.length && blink) {
        px(g, '#ffe27a', r.x - 5, r.y - 5, r.w + 10, r.h + 10);
        px(g, '#10131c', r.x - 2, r.y - 2, r.w + 4, r.h + 4);
      }
      kit.panel(g, r.x, r.y, r.w, r.h, { sunken: true });
      if (typed[i]) kit.text(g, typed[i], r.x + r.w / 2, r.y + r.h / 2 + 4, { size: 96, bold: true, align: 'center', baseline: 'middle', color: kit.PAL.title });
    }
    outlined(g, TEXT.joinHint, JOIN_HINT.x, JOIN_HINT.y, fitSize(TEXT.joinHint, 520, 28), '#ffffff');
    for (let i = 0; i < KEYPAD.length; i++) {
      const k = KEYPAD[i];
      bigButton(g, kit, hand, k, k.key === 'del' ? TEXT.del : k.key, { size: k.key === 'del' ? 26 : 44 });
    }
    errorLine(g, kit, inf.error, JOIN_ERROR.x, JOIN_ERROR.y, 700, null);
    backButton(g, kit, hand);
  }

  function resultOf(inf) {
    if (inf.result === 'win' || inf.result === 'lose' || inf.result === 'draw') return inf.result;
    const w = S.duel ? S.duel.winner : null;
    if (w === 0 || w === 1) return w === S.me ? 'win' : 'lose';
    return 'draw';
  }

  function drawOver(g, kit, inf, hand) {
    drawScene(g, kit, inf);
    g.save();
    g.fillStyle = 'rgba(4,8,18,0.55)';
    g.fillRect(0, 0, W, H);
    g.restore();
    const p = OVER_PANEL;
    kit.panel(g, p.x, p.y, p.w, p.h, { title: TEXT.title });
    const res = resultOf(inf);
    const col = res === 'win' ? '#ffd040' : res === 'lose' ? '#ff6a6a' : '#bfe0ff';
    const pop = 0.6 + 0.4 * easeOutBack(seg(S.phaseT, 0, 0.4));
    g.save();
    g.translate(p.x + p.w / 2, p.y + 120);
    g.scale(pop, pop);
    outlined(g, TEXT[res], 0, 0, 84, col);
    g.restore();
    const mine = Math.max(0, Math.ceil(S.fi[0].hp - 1e-6));
    const theirs = Math.max(0, Math.ceil(S.fi[1].hp - 1e-6));
    kit.text(g, `${TEXT.you} ${mine}   x   ${theirs} ${TEXT.rival}`, p.x + p.w / 2, p.y + 215, {
      size: 32, bold: true, align: 'center', baseline: 'middle', color: kit.PAL.text,
    });
    if (inf.peerWantsAgain) {
      kit.text(g, TEXT.againPeer, p.x + p.w / 2, p.y + 290, { size: fitSize(TEXT.againPeer, p.w - 60, 30), bold: true, align: 'center', baseline: 'middle', color: kit.PAL.green });
    }
    bigButton(g, kit, hand, OVER_BTNS.again, inf.wantAgain ? TEXT.againWaiting : TEXT.again, { pressed: !!inf.wantAgain });
    bigButton(g, kit, hand, OVER_BTNS.exit, TEXT.exit);
  }

  function drawLost(g, kit, inf, hand) {
    backdrop(g, 0.6);
    const p = LOST_PANEL;
    kit.panel(g, p.x, p.y, p.w, p.h, { title: TEXT.title });
    const msg = isStr(inf.error) && TEXT.errors[inf.error] ? TEXT.errors[inf.error] : TEXT.errors.lost;
    kit.text(g, msg, p.x + p.w / 2, p.y + 150, { size: fitSize(msg, p.w - 50, 32), bold: true, align: 'center', baseline: 'middle', color: kit.PAL.red });
    bigButton(g, kit, hand, LOST_BTN, TEXT.toMenu);
  }

  function draw(g, info, hand) {
    const s = S;
    const kit = ctx.kit;
    sync(info, hand);
    const inf = s.info;
    const ph = s.phase;
    if (!s.rValid && FIGHT_PHASES.includes(ph)) updateRival(0);
    switch (ph) {
      case 'ready':
      case 'fight':
        drawScene(g, kit, inf);
        drawPopups(g, s);
        if (ph === 'ready') drawCountdown(g, inf);
        drawVignette(g, s);
        break;
      case 'over':
        drawOver(g, kit, inf, s.hand);
        break;
      case 'help': drawHelpScreen(g, kit, inf, s.hand); break;
      case 'creating': drawCreating(g, kit, inf, s.hand); break;
      case 'waiting': drawWaiting(g, kit, inf, s.hand); break;
      case 'join': drawJoin(g, kit, inf, s.hand); break;
      case 'joining': drawJoining(g, kit, inf, s.hand); break;
      case 'lost': drawLost(g, kit, inf, s.hand); break;
      default: drawMenu(g, kit, inf, s.hand); break;
    }
  }

  return {
    reset, release, event, update, draw,
    get s() { return S; },
  };
}

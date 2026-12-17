// Tests of the spell duel's view (src/games/spell/view.js, scene.js, hud.js): the three villains, the new
// burst/repair states, the stage select, the HP bar for any HP, and the purity rules of the view.
// Snapshots are built by hand on top of a real `game.info`, so these tests do not depend on how far the rules
// work has got: every new field is spread over the old snapshot.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as spell from '../src/games/spell.js';
import * as kit from '../src/ui/kit.js';
import { createView } from '../src/games/spell/view.js';
import { VILLAINS } from '../src/games/spell/villains.js';
import { BAR, STAGE_CARDS } from '../src/games/spell/layout.js';
import { SIGNS } from '../src/games/spell/text.js';
import { makeHand, emptyHand, fakeCtx, fakeG } from './helpers.mjs';

const { TUNING, TEXT } = spell;
const DT = 1 / 60;
const NONE = emptyHand();

// ---------------------------------------------------------------- helpers

// A real picture of the game, to spread overrides over.
function baseInfo() {
  const game = spell.createGame(fakeCtx({ kit }));
  return game.info;
}

function tuningOf(stage, extra = {}) {
  return { ...TUNING, ...VILLAINS[stage].tuning, ...extra };
}

// A snapshot of fight `phase` against villain `stage`, with all the v6 fields.
function snapFor(stage, over = {}) {
  const tuning = over.tuning || tuningOf(stage);
  const hp = tuning.printerHp;
  return {
    ...baseInfo(),
    phase: 'fight', stage, stageCount: VILLAINS.length, unlocked: stage, villain: VILLAINS[stage], tuning,
    printerMaxHp: hp, printerHp: hp, burstLeft: 0, repairsLeft: 3, mood: 'calm',
    printerState: 'idle', printerTimer: 0, printerTotal: 0, printerCharge: 0,
    ...over,
  };
}

function mkView(opts = {}) {
  const ctx = fakeCtx({ kit, ...opts });
  const view = createView(ctx, { TUNING, TEXT });
  return { ctx, view };
}

// Records every string written with fillText / strokeText and every fillRect.
function recorder() {
  const strings = [];
  const rects = [];
  const base = fakeG();
  const g = new Proxy(base, {
    get(target, prop) {
      if (prop === 'fillText' || prop === 'strokeText') return (s) => { strings.push(String(s)); };
      if (prop === 'fillRect') return (x, y, w, h) => { rects.push({ x, y, w, h, style: target.fillStyle }); };
      return target[prop];
    },
    set(target, prop, value) { target[prop] = value; return true; },
  });
  return { g, strings, rects };
}

function advance(view, snap, seconds, hand = NONE) {
  const n = Math.round(seconds / DT);
  for (let i = 0; i < n; i++) view.update(DT, snap, hand);
}

const hasText = (rec, str) => rec.strings.includes(str);
const count = (rec, str) => rec.strings.filter((x) => x === str).length;

// ---------------------------------------------------------------- stage select

test('select: all three villains are shown; cards above `unlocked` say Bloqueado', () => {
  for (const unlocked of [0, 1, 2]) {
    const { view } = mkView();
    const snap = snapFor(0, { phase: 'select', unlocked });
    view.reset();
    advance(view, snap, 0.5);
    const rec = recorder();
    assert.doesNotThrow(() => view.draw(rec.g, snap, NONE));
    for (const v of VILLAINS) assert.ok(hasText(rec, v.title), `unlocked ${unlocked}: card "${v.title}"`);
    assert.ok(hasText(rec, TEXT.selectTitle));
    assert.ok(hasText(rec, TEXT.selectHint));
    assert.equal(count(rec, TEXT.locked), VILLAINS.length - 1 - unlocked, `unlocked ${unlocked}: locked cards`);
    assert.equal(count(rec, TEXT.lockedHint), VILLAINS.length - 1 - unlocked);
    for (let i = 0; i < 3; i++) assert.ok(hasText(rec, `${TEXT.stage} ${i + 1}`), `card title "Fase ${i + 1}"`);
    // no duel HUD, no help button, no sign names in the select
    assert.ok(!hasText(rec, TEXT.you), 'no player HUD in the select');
    assert.ok(!hasText(rec, TEXT.help), 'no help button in the select');
  }
});

test('select: the hand over an unlocked card gets a frame; over a locked one it does not', () => {
  const { view } = mkView();
  const snap = snapFor(0, { phase: 'select', unlocked: 0 });
  view.reset();
  advance(view, snap, 0.3);
  const at = (c) => makeHand({ present: true, x: (c.x + c.w / 2) / 1280, y: (c.y + c.h / 2) / 720 });
  const frameCount = (hand) => {
    const rec = recorder();
    view.draw(rec.g, snap, hand);
    // the highlight frame is the only 14 px wider-than-card rectangle
    return rec.rects.filter((r) => r.w === STAGE_CARDS[0].w + 14 || r.w === STAGE_CARDS[1].w + 14).length;
  };
  assert.equal(frameCount(NONE), 0);
  assert.ok(frameCount(at(STAGE_CARDS[0])) > 0, 'frame on the unlocked card');
  assert.equal(frameCount(at(STAGE_CARDS[1])), 0, 'no frame on a locked card');
});

test('select: the outline layer comes back while choosing and goes off for the duel', () => {
  const modes = [];
  const ctx = fakeCtx({ kit });
  ctx.ghost = { draw() {}, poseHand() { return []; }, placeHand() { return []; }, layer: { setMode(m) { modes.push(m); } } };
  const view = createView(ctx, { TUNING, TEXT });
  view.reset();
  view.update(DT, snapFor(0, { phase: 'select' }), NONE);
  assert.equal(modes.at(-1), 'auto');
  view.update(DT, snapFor(0, { phase: 'intro' }), NONE);
  assert.equal(modes.at(-1), 'off');
});

// ---------------------------------------------------------------- the villain in the fight

test('the HUD panel carries the name of the villain and the rig is drawn small as its portrait', () => {
  for (let i = 0; i < VILLAINS.length; i++) {
    const { view } = mkView();
    const snap = snapFor(i);
    view.reset();
    advance(view, snap, 1);
    const rec = recorder();
    view.draw(rec.g, snap, NONE);
    assert.ok(hasText(rec, VILLAINS[i].name), `HUD names ${VILLAINS[i].name}`);
    for (let j = 0; j < VILLAINS.length; j++) {
      if (VILLAINS[j].name !== VILLAINS[i].name) assert.ok(!hasText(rec, VILLAINS[j].name), `HUD of ${VILLAINS[i].id} also shows ${VILLAINS[j].name}`);
    }
  }
});

test('the portrait is not the printer sprite any more', () => {
  const { ctx, view } = mkView();
  const snap = snapFor(1);
  view.reset();
  advance(view, snap, 1);
  view.draw(fakeG(), snap, NONE);
  assert.ok(!ctx.log.art.includes('printer'));
  assert.ok(!ctx.log.art.includes('printer_angry'));
});

test('burst: pose.burst follows the wind-up and stays up between the two shots', () => {
  const { view } = mkView();
  view.reset();
  let snap = snapFor(1, { printerState: 'burst', printerTimer: 0.55, printerTotal: 1.1, burstLeft: 2 });
  advance(view, snap, 0.2);
  assert.ok(view.s.pose.burst > 0.4 && view.s.pose.burst <= 1, `burst ${view.s.pose.burst}`);
  assert.equal(view.s.pose.repair, 0);
  assert.ok(Math.abs(view.s.pose.shakeX) > 0 || Math.abs(view.s.pose.shakeY) > 0);
  const early = snapFor(1, { printerState: 'burst', printerTimer: 1.0, printerTotal: 1.1, burstLeft: 2 });
  view.update(DT, early, NONE);
  const lowK = view.s.pose.burst;
  view.update(DT, snapFor(1, { printerState: 'burst', printerTimer: 0.1, printerTotal: 1.1, burstLeft: 2 }), NONE);
  assert.ok(view.s.pose.burst > lowK, 'the tell grows as the wind-up runs out');
  // between the shots: idle again, a spark still to come
  snap = snapFor(1, { printerState: 'idle', burstLeft: 1 });
  view.update(DT, snap, NONE);
  assert.ok(view.s.pose.burst > 0, 'burst stays visible while a shot is left');
  snap = snapFor(1, { printerState: 'idle', burstLeft: 0 });
  view.update(DT, snap, NONE);
  assert.equal(view.s.pose.burst, 0);
  // and it draws, without naming a sign
  const rec = recorder();
  view.update(DT, snapFor(1, { printerState: 'burst', printerTimer: 0.3, printerTotal: 1.1, burstLeft: 2 }), NONE);
  assert.doesNotThrow(() => view.draw(rec.g, snapFor(1, { printerState: 'burst', printerTimer: 0.3, printerTotal: 1.1, burstLeft: 2 }), NONE));
  for (const s of Object.values(SIGNS)) assert.ok(!rec.strings.includes(s.name), `burst screen names ${s.name}`);
});

test('burst and a spark are different tells (colour and shake)', () => {
  const { view } = mkView();
  view.reset();
  advance(view, snapFor(1, { printerState: 'spark', printerTimer: 0.2, printerTotal: 1.0 }), 0.3);
  const spark = { color: view.s.pose.glowColor, burst: view.s.pose.burst };
  advance(view, snapFor(1, { printerState: 'burst', printerTimer: 0.2, printerTotal: 1.1, burstLeft: 2 }), 0.3);
  assert.notEqual(view.s.pose.glowColor, spark.color);
  assert.equal(spark.burst, 0);
  assert.ok(view.s.pose.burst > 0);
});

test('repair: pose.repair is the progress, the glow is green, the face is calm', () => {
  const { view } = mkView();
  view.reset();
  const snap = snapFor(2, { printerState: 'repair', printerTimer: 1.2, printerTotal: 2.4, printerHp: 30 });
  advance(view, snap, 0.5);
  assert.ok(Math.abs(view.s.pose.repair - 0.5) < 0.01, `repair ${view.s.pose.repair}`);
  assert.equal(view.s.pose.burst, 0);
  assert.match(view.s.pose.glowColor, /^#[0-9a-f]{6}$/i);
  const rgb = parseInt(view.s.pose.glowColor.slice(1), 16);
  assert.ok(((rgb >> 8) & 255) > ((rgb >> 16) & 255) && ((rgb >> 8) & 255) > (rgb & 255), 'green dominates');
  assert.ok(['focus', 'smug', 'idle'].includes(view.s.pose.expr), `face ${view.s.pose.expr}`);
  const rec = recorder();
  assert.doesNotThrow(() => view.draw(rec.g, snap, NONE));
  for (const s of Object.values(SIGNS)) assert.ok(!rec.strings.includes(s.name), `repair screen names ${s.name}`);
  advance(view, snapFor(2, { printerState: 'idle' }), 0.05);
  assert.ok(view.s.pose.repair >= 0, 'idle afterwards');
  advance(view, snapFor(2, { printerState: 'idle' }), 1);
  assert.equal(view.s.pose.repair, 0);
});

test('printerRepair: +heal in green, "Reparado!", the heal sound, and the bar goes UP without a damage ghost', () => {
  const { ctx, view } = mkView();
  view.reset();
  const t = tuningOf(2);
  view.update(DT, snapFor(2, { phase: 'intro' }), NONE);
  advance(view, snapFor(2), 3);
  // damage first: the bar drops to 10
  view.event('printerHit', { damage: 12, level: 1, hp: 10, reflect: false, mood: 'calm' });
  let hurt = snapFor(2, { printerHp: 10 });
  advance(view, hurt, 8);   // long enough for the damage ghost to finish (it shrinks 6 HP per second)
  assert.ok(Math.abs(view.s.barCur - 10) < 0.01);
  const sfx0 = ctx.log.sfx.length;
  const fx0 = ctx.fx.log.length;
  view.event('printerRepair', { heal: 4, hp: 14 });
  assert.equal(ctx.log.sfx.slice(sfx0).filter((n) => n === 'heal').length, 1);
  const floats = ctx.fx.log.slice(fx0).filter((e) => e[0] === 'floatText');
  const plus = floats.find((e) => e[3] === '+4');
  assert.ok(plus, 'floating +4');
  assert.match(plus[4].color, /^#/);
  assert.ok(floats.some((e) => e[3] === TEXT.outcomes.repaired));
  hurt = snapFor(2, { printerHp: 14 });
  let prev = view.s.barCur;
  for (let i = 0; i < 30; i++) {
    view.update(DT, hurt, NONE);
    assert.ok(view.s.barCur >= prev - 1e-9, 'the bar never drops during a heal');
    assert.ok(view.s.barGhost <= view.s.barCur + 1e-9, 'no white damage ghost during a heal');
    prev = view.s.barCur;
  }
  assert.ok(view.s.barCur > 12, `bar rose to ${view.s.barCur}`);
  advance(view, hurt, 2);
  assert.ok(Math.abs(view.s.barCur - 14) < 0.05);
  assert.ok(t.printerHp >= 14);
});

test('printerRepairInterrupted: the "Reparo interrompido" feedback', () => {
  const { ctx, view } = mkView();
  view.reset();
  advance(view, snapFor(2, { printerState: 'repair', printerTimer: 1, printerTotal: 2.4 }), 0.3);
  view.event('printerHit', { damage: 2, level: 0, hp: 20, reflect: false, mood: 'calm' });
  view.event('printerRepairInterrupted', {});
  const floats = ctx.fx.log.filter((e) => e[0] === 'floatText').map((e) => e[3]);
  assert.ok(floats.includes(TEXT.outcomes.repairStopped));
  assert.ok(ctx.fx.log.some((e) => e[0] === 'ring'));
  advance(view, snapFor(2, { printerState: 'stun', printerTimer: 0.3, printerTotal: 0.5, printerHp: 20 }), 0.2);
  assert.ok(['hurt', 'dizzy'].includes(view.s.expr));
});

// ---------------------------------------------------------------- events

test('events stage, unlocked, an unknown one and empty data never throw', () => {
  const { ctx, view } = mkView();
  view.reset();
  advance(view, snapFor(0), 0.2);
  for (const type of ['stage', 'unlocked', 'printerRepair', 'printerRepairInterrupted', 'printerAction', 'printerHit', 'mend', 'over', 'launch']) {
    assert.doesNotThrow(() => view.event(type, undefined), `${type} with no data`);
    assert.doesNotThrow(() => view.event(type, {}), `${type} with {}`);
  }
  assert.doesNotThrow(() => view.event('somethingNew', { a: 1 }));
  assert.doesNotThrow(() => view.event(undefined));
  view.reset();
  view.event('unlocked', { stage: 1 });
  assert.ok(view.s.popups.some((p) => p.text === TEXT.unlocked), 'popup "Nova fase liberada!"');
  const rec = recorder();
  view.update(DT, snapFor(0), NONE);
  view.draw(rec.g, snapFor(0), NONE);
  assert.ok(hasText(rec, TEXT.unlocked));
  assert.ok(ctx);
});

test('a new stage starts with a clean bar for the new maximum HP (the old bar does not slide)', () => {
  const { view } = mkView();
  view.reset();
  advance(view, snapFor(0, { phase: 'intro' }), 0.1);
  advance(view, snapFor(0), 3);
  assert.ok(view.s.barCur > 20, 'stage 1 bar full');
  view.event('printerHit', { damage: 20, level: 1, hp: 6, reflect: false, mood: 'furious' });
  advance(view, snapFor(0, { printerHp: 6, mood: 'furious' }), 1);
  assert.equal(view.s.mood, 'furious');
  view.event('stage', { stage: 2, villain: 'server' });
  const next = snapFor(2, { phase: 'intro' });
  view.update(DT, next, NONE);
  assert.equal(view.s.barTarget, tuningOf(2).printerHp);
  assert.ok(view.s.barCur < 5, `bar restarts from the left (${view.s.barCur})`);
  assert.equal(view.s.barGhost, view.s.barCur);
  assert.equal(view.s.mood, 'calm');
  assert.equal(view.s.expr, 'idle');
  assert.equal(view.s.vil.id, 'server');
  advance(view, next, 0.3);
  advance(view, snapFor(2), 4);
  assert.ok(Math.abs(view.s.barCur - tuningOf(2).printerHp) < 0.1);
});

test('intro: the villain\'s popup, its word on the LCD and "Fase N de 3"', () => {
  for (let i = 0; i < VILLAINS.length; i++) {
    const v = VILLAINS[i];
    const { view } = mkView();
    view.reset();
    const intro = snapFor(i, { phase: 'intro' });
    // while it types
    let sawBanner = false;
    let sawPartial = false;
    const total = tuningOf(i).introTime;
    for (let t = 0; t < total + 0.05; t += DT) {
      view.update(DT, intro, NONE);
      const rec = recorder();
      view.draw(rec.g, intro, NONE);
      if (hasText(rec, `${TEXT.stage} ${i + 1} ${TEXT.stageOf} ${VILLAINS.length}`)) sawBanner = true;
      const lcd = view.s.pose.lcd;
      if (lcd && lcd !== v.word && v.word.startsWith(lcd.replace('_', '')) && lcd.length > 0) sawPartial = true;
    }
    assert.ok(sawBanner, `${v.id}: "Fase ${i + 1} de 3" shown during the intro`);
    assert.equal(view.s.pose.lcd, v.word, `${v.id}: the LCD ends on its word`);
    assert.ok(sawPartial || v.word.length <= 1, `${v.id}: the word is typed letter by letter`);
    assert.ok(view.s.popups.some((p) => p.text === v.intro) || view.s.possessed, `${v.id}: popup`);
    assert.ok(view.s.popups.every((p) => p.text !== TEXT.intro) || v.intro === TEXT.intro);
  }
});

// ---------------------------------------------------------------- numbers per stage

test('snapshots without any v6 field still draw the printer with the creation-time tuning', () => {
  const { ctx, view } = mkView();
  const old = baseInfo();
  for (const k of ['stage', 'stageCount', 'unlocked', 'villain', 'tuning', 'printerMaxHp', 'burstLeft', 'repairsLeft', 'againLabel']) delete old[k];
  old.phase = 'fight';
  view.reset();
  advance(view, old, 3);
  const rec = recorder();
  assert.doesNotThrow(() => view.draw(rec.g, old, NONE));
  assert.ok(hasText(rec, VILLAINS[0].name));
  assert.equal(view.s.vil.id, 'printer');
  assert.equal(view.s.maxHp, TUNING.printerHp);
  assert.ok(Math.abs(view.s.barCur - TUNING.printerHp) < 0.05);
  // intro of such a snapshot, a select phase with nothing unlocked, and a partial one
  const intro = { ...old, phase: 'intro' };
  assert.doesNotThrow(() => { view.update(DT, intro, NONE); view.draw(fakeG(), intro, NONE); });
  const sel = { ...old, phase: 'select' };
  assert.doesNotThrow(() => { view.update(DT, sel, NONE); view.draw(fakeG(), sel, NONE); });
  const bare = { phase: 'fight', projectiles: [] };
  assert.doesNotThrow(() => { view.update(DT, bare, NONE); view.draw(fakeG(), bare, NONE); });
  assert.ok(ctx);
});

test('the HP bar stays inside its panel for any HP from 10 to 60, marks included', () => {
  for (const hp of [10, 13, 26, 40, 50, 60]) {
    const { view } = mkView();
    view.reset();
    const tuning = tuningOf(0, { printerHp: hp, moodAngryHp: Math.round(hp / 2), moodFuriousHp: Math.round(hp / 4) });
    const snap = snapFor(0, { tuning, printerMaxHp: hp, printerHp: hp });
    advance(view, snap, 3);
    const rec = recorder();
    view.draw(rec.g, snap, NONE);
    const segs = rec.rects.filter((r) => r.y === BAR.y + 6 && r.h === BAR.h - 12);
    assert.ok(segs.length >= hp, `hp ${hp}: ${segs.length} segment rects`);
    for (const r of segs) {
      assert.ok(r.x >= BAR.x - 0.001, `hp ${hp}: segment starts at ${r.x}`);
      assert.ok(r.x + r.w <= BAR.x + BAR.w + 0.001, `hp ${hp}: segment ends at ${r.x + r.w}`);
      assert.ok(r.w > 1, `hp ${hp}: visible segment width ${r.w}`);
    }
    const marks = rec.rects.filter((r) => r.y === BAR.y + 6 - 5 && r.w === 2);
    assert.equal(marks.length, 2, `hp ${hp}: two mood marks`);
    for (const r of marks) assert.ok(r.x >= BAR.x && r.x + r.w <= BAR.x + BAR.w, `hp ${hp}: mark at ${r.x}`);
    assert.ok(hasText(rec, `${hp} / ${hp}`), `hp ${hp}: counter`);
  }
});

test('mood marks come from the villain\'s tuning', () => {
  const { view } = mkView();
  view.reset();
  const a = snapFor(0, { tuning: tuningOf(0, { moodAngryHp: 10, moodFuriousHp: 5 }) });
  const b = snapFor(0, { tuning: tuningOf(0, { moodAngryHp: 20, moodFuriousHp: 8 }) });
  advance(view, a, 1);
  const ra = recorder();
  view.draw(ra.g, a, NONE);
  const rb = recorder();
  view.draw(rb.g, b, NONE);
  const xs = (rec) => rec.rects.filter((r) => r.y === BAR.y + 1 && r.w === 2).map((r) => r.x).join(',');
  assert.notEqual(xs(ra), xs(rb));
});

test('the player\'s shield is at full size 0.06 s after wardUp', () => {
  const { view } = mkView();
  view.reset();
  const idle = snapFor(0, { wardUp: false });
  advance(view, idle, 0.2);
  assert.equal(view.s.shield, 0);
  const up = snapFor(0, { wardUp: true });
  for (let i = 0; i < 4; i++) view.update(DT, up, NONE);   // 4 frames = 0.067 s
  assert.ok(view.s.shield >= 0.99, `shield ${view.s.shield}`);
  advance(view, idle, 0.5);
  assert.equal(view.s.shield, 0, 'it still eases out');
  view.update(DT, idle, NONE);
  view.update(DT, up, NONE);
  assert.ok(view.s.shield < 0.6, 'and it is not a one-frame jump');
});

// ---------------------------------------------------------------- purity

test('drawing in every phase and for every villain never consumes ctx.rng', () => {
  let calls = 0;
  const rng = () => { calls += 1; return 0.5; };
  const { view } = mkView({ rng });
  view.reset();
  const g = fakeG();
  const hand = makeHand({ present: true, x: 0.3, y: 0.5, pose: 'palm', poseHeld: 1 });
  for (let stage = 0; stage < VILLAINS.length; stage++) {
    for (const phase of ['tutorial', 'intro', 'fight', 'help', 'over', 'select']) {
      for (const st of ['idle', 'gather', 'spark', 'blast', 'ward', 'stun', 'burst', 'repair']) {
        const snap = snapFor(stage, { phase, printerState: st, printerTimer: 0.5, printerTotal: 1, burstLeft: st === 'burst' ? 1 : 0, wardUp: st === 'ward', winner: phase === 'over' ? 'player' : null });
        for (let i = 0; i < 4; i++) { view.update(DT, snap, hand); view.draw(g, snap, hand); }
      }
    }
  }
  view.event('printerRepair', { heal: 4, hp: 20 });
  view.event('over', { winner: 'player', stage: 2, last: true });
  view.draw(g, snapFor(2, { phase: 'over', winner: 'player' }), hand);
  assert.equal(calls, 0);
});

test('the view files never read the clock or Math.random (not even in a comment)', () => {
  for (const f of ['view.js', 'scene.js', 'hud.js']) {
    const src = readFileSync(new URL(`../src/games/spell/${f}`, import.meta.url), 'utf8');
    assert.ok(!/Math\.random|Date\.now|performance\.now|new Date/.test(src), `${f} reads the clock or Math.random`);
  }
});

test('the fight screen of every villain never names a sign', () => {
  for (let i = 0; i < VILLAINS.length; i++) {
    const { view } = mkView();
    view.reset();
    const rec = recorder();
    for (const st of ['idle', 'gather', 'spark', 'blast', 'burst', 'repair', 'stun']) {
      const snap = snapFor(i, { printerState: st, printerTimer: 0.4, printerTotal: 1, burstLeft: st === 'burst' ? 2 : 0, sign: 'none', signRead: 'none' });
      for (let k = 0; k < 5; k++) { view.update(DT, snap, NONE); view.draw(rec.g, snap, NONE); }
    }
    const drawn = rec.strings.join('\n');
    for (const s of Object.values(SIGNS)) {
      assert.ok(!drawn.includes(s.name), `stage ${i + 1} names "${s.name}"`);
      assert.ok(!drawn.includes(s.hand), `stage ${i + 1} names "${s.hand}"`);
    }
  }
});

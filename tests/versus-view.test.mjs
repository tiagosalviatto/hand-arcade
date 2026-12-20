// Tests of the online duel's view (src/games/versus/view.js, layout.js, text.js): every phase draws, the lobby
// screens write what they must, the layout is usable with a pinch, the fight screen never names a sign, the
// opponent's hand is drawn mirrored, events give feedback, and the view stays pure (no rng, no clock).
// Duel snapshots come from the real rules (createDuel) and are spread into hand-made `info` objects.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as kit from '../src/ui/kit.js';
import { CLOSE_RECT } from '../src/ui/cursor.js';
import { poseHand, placeHand, drawHandGhost } from '../src/ui/ghost.js';
import { createDuel, TUNING } from '../src/games/versus/rules.js';
import { createView } from '../src/games/versus/view.js';
import { TEXT, SIGNS, SIGN_ORDER } from '../src/games/versus/text.js';
import * as L from '../src/games/versus/layout.js';
import { makeHand, emptyHand, fakeCtx, fakeG, fakeFx } from './helpers.mjs';

const DT = 1 / 60;
const NONE = emptyHand();
const SIGN_LIST = ['none', 'gather', 'cast', 'ward', 'mend'];
const ACT_LIST = ['free', 'windup', 'recover', 'stun'];

// ---------------------------------------------------------------- helpers

function realGhost(extra = {}) {
  const posed = [];
  const draws = { n: 0 };
  return {
    posed, draws,
    api: {
      draw(g, pts, opts) { draws.n += 1; drawHandGhost(g, pts, opts); },
      poseHand(pose, t) { posed.push(pose); return poseHand(pose, t); },
      placeHand,
      layer: null,
      ...extra,
    },
  };
}

function mkView(opts = {}) {
  const ctx = fakeCtx({ kit, ...opts });
  const gh = realGhost();
  ctx.ghost = opts.fakeGhost ? { draw() {}, poseHand() { return []; }, placeHand() { return []; }, layer: null } : gh.api;
  const view = createView(ctx, { TUNING, TEXT });
  return { ctx, view, gh };
}

// Records every string written (with the fill colour at that moment) and every fillRect.
function recorder() {
  const strings = [];
  const colors = [];
  const rects = [];
  const base = fakeG();
  const g = new Proxy(base, {
    get(target, prop) {
      if (prop === 'fillText' || prop === 'strokeText') return (s) => { strings.push(String(s)); colors.push(prop === 'fillText' ? target.fillStyle : null); };
      if (prop === 'fillRect') return (x, y, w, h) => { rects.push({ x, y, w, h, style: target.fillStyle }); };
      return target[prop];
    },
    set(target, prop, value) { target[prop] = value; return true; },
  });
  return { g, strings, colors, rects };
}

const has = (rec, str) => rec.strings.includes(str);

// A real duel snapshot after `steps` frames of the given signs, optionally patched.
function duelSnap(signA = 'none', signB = 'none', steps = 30, patch) {
  const d = createDuel();
  for (let i = 0; i < steps; i++) d.step(DT, signA, signB);
  const snap = JSON.parse(JSON.stringify(d.snapshot()));
  if (patch) patch(snap);
  return snap;
}

function infoFor(phase, over = {}) {
  return {
    phase, role: 'host', code: '4271', typed: '', error: null, countdown: 0, me: 0, duel: null,
    mySign: 'none', myRead: 'none', myReadTime: 0, rtt: 42, peerSilence: 0, wantAgain: false,
    peerWantsAgain: false, match: 1, result: null,
    ...over,
  };
}

function fightInfo(over = {}, patch) {
  return infoFor('fight', { duel: duelSnap('gather', 'cast', 40, patch), mySign: 'gather', myRead: 'gather', myReadTime: 0.6, ...over });
}

function landmarkHand(pose) {
  const unit = poseHand(pose, 0);
  const lm = unit.map((p) => ({ x: 0.35 + p.x * 0.3, y: 0.3 + p.y * 0.4 }));
  return makeHand({ present: true, x: 0.3, y: 0.55, pose, landmarks: lm, point: { active: false, x: 0.5, y: 0.5, vx: 0, vy: 0, speed: 0 } });
}

const PALM = makeHand({ present: true, x: 0.3, y: 0.55, pose: 'palm', poseHeld: 1 });

function advance(view, info, seconds, hand = NONE) {
  const n = Math.round(seconds / DT);
  for (let i = 0; i < n; i++) view.update(DT, info, hand);
}

const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const inside = (r) => r.x >= 0 && r.y >= 0 && r.x + r.w <= 1280 && r.y + r.h <= 720;

// ---------------------------------------------------------------- text and layout

test('TEXT has every key the session and the view need', () => {
  for (const k of ['title', 'create', 'join', 'help', 'back', 'exit', 'again', 'creating', 'waitingTitle', 'waitingHint',
    'joinTitle', 'joinHint', 'del', 'joining', 'ready', 'go', 'you', 'rival', 'win', 'lose', 'draw', 'againWaiting',
    'againPeer', 'toMenu', 'helpTitle', 'helpResume', 'latency']) {
    assert.equal(typeof TEXT[k], 'string', `TEXT.${k}`);
    assert.ok(TEXT[k].length > 0, `TEXT.${k} is empty`);
  }
  for (const k of ['blocked', 'perfect', 'wardBroken', 'interrupted', 'charge', 'coffee']) assert.ok(TEXT.outcomes[k], `outcomes.${k}`);
  for (const k of ['windup', 'recover', 'stun']) assert.ok(TEXT.lock[k], `lock.${k}`);
  for (const k of ['offline', 'busy', 'full', 'version', 'noRoom', 'lost', 'peerLeft']) assert.ok(TEXT.errors[k], `errors.${k}`);
  assert.equal(TEXT.waitingHint, 'Passe este código ao adversário');
  assert.equal(TEXT.againWaiting, 'Aguardando o adversário…');
  assert.equal(TEXT.againPeer, 'O adversário quer revanche!');
  assert.deepEqual(SIGN_ORDER, ['gather', 'cast', 'ward', 'mend']);
  assert.ok(SIGNS.gather && SIGNS.cast && SIGNS.ward && SIGNS.mend);
});

test('layout: every rect is on screen, big, clear of the close button and of its neighbours', () => {
  const all = [
    ...Object.values(L.MENU_BTNS), L.BACK_BTN, ...L.KEYPAD, ...Object.values(L.OVER_BTNS), L.LOST_BTN,
  ];
  for (const r of all) {
    assert.ok(inside(r), `inside the canvas: ${JSON.stringify(r)}`);
    assert.ok(!overlap(r, CLOSE_RECT), `clear of the close button: ${JSON.stringify(r)}`);
    assert.ok(r.h >= 64, `tall enough to pinch: ${JSON.stringify(r)}`);
    assert.ok(r.w >= 64, `wide enough to pinch: ${JSON.stringify(r)}`);
  }
  for (const r of [L.OVER_PANEL, L.LOST_PANEL, L.WAIT_PANEL, ...L.PANELS, L.CLOCK, L.LATENCY, ...L.CODE_BOXES, ...L.CODE_PLATES]) {
    assert.ok(inside(r), `inside the canvas: ${JSON.stringify(r)}`);
    assert.ok(!overlap(r, CLOSE_RECT), `clear of the close button: ${JSON.stringify(r)}`);
  }
  const groups = {
    menu: Object.values(L.MENU_BTNS),
    over: Object.values(L.OVER_BTNS),
    join: [...L.KEYPAD, L.BACK_BTN],
  };
  for (const [name, list] of Object.entries(groups)) {
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) assert.ok(!overlap(list[i], list[j]), `${name}: buttons ${i} and ${j} overlap`);
    }
  }
  // a small gap between neighbours: a pinch near an edge must not hit the wrong one
  for (const [a, b] of [[L.MENU_BTNS.create, L.MENU_BTNS.join], [L.MENU_BTNS.join, L.MENU_BTNS.help], [L.OVER_BTNS.again, L.OVER_BTNS.exit]]) {
    const gap = Math.max(b.x - (a.x + a.w), b.y - (a.y + a.h));
    assert.ok(gap >= 16, `gap ${gap}`);
  }
  // the buttons stay inside their dialogs
  for (const b of Object.values(L.OVER_BTNS)) assert.ok(b.x >= L.OVER_PANEL.x && b.x + b.w <= L.OVER_PANEL.x + L.OVER_PANEL.w && b.y + b.h <= L.OVER_PANEL.y + L.OVER_PANEL.h);
  const lb = L.LOST_BTN;
  assert.ok(lb.x >= L.LOST_PANEL.x && lb.x + lb.w <= L.LOST_PANEL.x + L.LOST_PANEL.w && lb.y + lb.h <= L.LOST_PANEL.y + L.LOST_PANEL.h);
});

test('layout: the keypad has exactly the 11 keys, none overlapping, and the panels do not meet the clock', () => {
  assert.equal(L.KEYPAD.length, 11);
  assert.deepEqual(L.KEYPAD.map((k) => k.key).sort(), ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', 'del']);
  for (let i = 0; i < L.KEYPAD.length; i++) {
    for (let j = i + 1; j < L.KEYPAD.length; j++) assert.ok(!overlap(L.KEYPAD[i], L.KEYPAD[j]), `${L.KEYPAD[i].key} / ${L.KEYPAD[j].key}`);
  }
  assert.ok(!overlap(L.PANELS[0], L.CLOCK) && !overlap(L.PANELS[1], L.CLOCK));
  assert.ok(!overlap(L.PANELS[0], L.PANELS[1]));
  assert.ok(!overlap(L.CLOCK, L.LATENCY));
  // the opponent's panel mirrors the local one
  assert.equal(L.PANELS[0].x, 1280 - (L.PANELS[1].x + L.PANELS[1].w));
});

test('hearts fit their panel for any HP from 1 to 40, one or two rows, and mirror on the right', () => {
  const a = { x: 0, y: 0, size: 0 };
  for (const n of [1, 6, 8, 9, 14, 20, 30, 40]) {
    for (let side = 0; side < 2; side++) {
      const p = L.PANELS[side];
      for (let i = 0; i < n; i++) {
        L.heartSlot(side, i, n, a);
        assert.ok(a.x - a.size / 2 >= p.x + 2 && a.x + a.size / 2 <= p.x + p.w - 2, `n ${n} side ${side} heart ${i} x ${a.x}`);
        assert.ok(a.y - a.size / 2 >= p.y + 30 && a.y + a.size / 2 <= p.y + p.h, `n ${n} side ${side} heart ${i} y ${a.y}`);
        assert.ok(a.size >= 6);
      }
    }
  }
  const b = { x: 0, y: 0, size: 0 };
  L.heartSlot(0, 3, 8, a);
  L.heartSlot(1, 3, 8, b);
  assert.ok(Math.abs(a.x - (1280 - b.x)) < 1e-9 && a.y === b.y, 'mirrored');
  // coffees stay clear of the hearts
  const c = { x: 0, y: 0, size: 0 };
  for (let side = 0; side < 2; side++) {
    L.heartSlot(side, 7, 8, a);
    L.coffeeSlot(side, 0, c);
    assert.ok(Math.abs(c.x - a.x) > (a.size + c.size) / 2, 'coffee clear of the last heart');
  }
});

// ---------------------------------------------------------------- lobby screens

test('every phase draws without throwing (fake ghost and real ghost), with and without a hand', () => {
  const phases = ['menu', 'help', 'creating', 'waiting', 'join', 'joining', 'ready', 'fight', 'over', 'lost'];
  const hands = [NONE, PALM, landmarkHand('point'), landmarkHand('fist')];
  for (const fake of [true, false]) {
    const { view } = mkView({ fakeGhost: fake });
    view.reset();
    const g = fakeG();
    for (const phase of phases) {
      const info = infoFor(phase, { duel: duelSnap('cast', 'ward', 50), countdown: 2.4, typed: '42', result: 'win', error: phase === 'lost' ? 'peerLeft' : null });
      for (let i = 0; i < 6; i++) {
        const hand = hands[i % hands.length];
        view.update(DT, info, hand);
        assert.doesNotThrow(() => view.draw(g, info, hand), `${phase} (${fake ? 'fake' : 'real'} ghost)`);
      }
    }
    view.release();
  }
});

test('menu: title, three buttons, and the error sentence in red when set', () => {
  const { view } = mkView();
  view.reset();
  const rec = recorder();
  view.update(DT, infoFor('menu'), NONE);
  view.draw(rec.g, infoFor('menu'), NONE);
  for (const s of [TEXT.title, TEXT.create, TEXT.join, TEXT.help]) assert.ok(has(rec, s), s);
  for (const e of Object.values(TEXT.errors)) assert.ok(!has(rec, e), 'no error sentence without an error');
  for (const key of Object.keys(TEXT.errors)) {
    const r = recorder();
    const info = infoFor('menu', { error: key });
    view.update(DT, info, NONE);
    view.draw(r.g, info, NONE);
    assert.ok(has(r, TEXT.errors[key]), `error ${key}`);
  }
});

test('help: shows the four sign cards (the only place that names them)', () => {
  const { view } = mkView();
  view.reset();
  const rec = recorder();
  const info = infoFor('help');
  view.update(DT, info, NONE);
  view.draw(rec.g, info, NONE);
  for (const sign of SIGN_ORDER) {
    assert.ok(has(rec, SIGNS[sign].name), SIGNS[sign].name);
    assert.ok(has(rec, SIGNS[sign].hand), SIGNS[sign].hand);
  }
  assert.ok(has(rec, TEXT.helpTitle));
  assert.ok(has(rec, TEXT.helpResume));
});

test('creating and joining: their text, a spinner that moves, and a back button', () => {
  for (const [phase, label] of [['creating', TEXT.creating], ['joining', TEXT.joining]]) {
    const { view } = mkView();
    view.reset();
    const info = infoFor(phase, { typed: '4271' });
    view.update(DT, info, NONE);
    const a = recorder();
    view.draw(a.g, info, NONE);
    advance(view, info, 0.3);
    const b = recorder();
    view.draw(b.g, info, NONE);
    assert.ok(has(a, label) && has(b, label), label);
    assert.ok(has(a, TEXT.back), 'back button');
    assert.ok(a.g.calls.stroke > 0, 'spinner strokes');
  }
});

test('waiting: the four digits of the code, the hint, a back button; a pulse that changes over time', () => {
  const { view } = mkView();
  view.reset();
  const info = infoFor('waiting', { code: '0493' });
  view.update(DT, info, NONE);
  const rec = recorder();
  view.draw(rec.g, info, NONE);
  for (const d of '0493') assert.ok(has(rec, d), `digit ${d}`);
  assert.equal(rec.strings.filter((s) => /^\d$/.test(s)).length, 4);
  assert.ok(has(rec, TEXT.waitingTitle) && has(rec, TEXT.waitingHint) && has(rec, TEXT.back));
  // the digits are big
  const sizes = [];
  const g2 = new Proxy(fakeG(), {
    get(t, p) { if (p === 'fillText') return (s) => { if (/^\d$/.test(s)) sizes.push(parseInt(/(\d+)px/.exec(t.font)[1], 10)); }; return t[p]; },
    set(t, p, v) { t[p] = v; return true; },
  });
  view.draw(g2, info, NONE);
  assert.ok(sizes.length === 4 && sizes.every((s) => s >= 120), `digit sizes ${sizes}`);
  // without a code it still draws
  assert.doesNotThrow(() => view.draw(fakeG(), infoFor('waiting', { code: null }), NONE));
});

test('join: the typed digits in their boxes, the keypad, the next box blinks, the error sentence', () => {
  const { view } = mkView();
  view.reset();
  const info = infoFor('join', { typed: '42', error: 'noRoom' });
  view.update(DT, info, NONE);
  const rec = recorder();
  view.draw(rec.g, info, NONE);
  assert.ok(has(rec, '4') && has(rec, '2'));
  for (const k of L.KEYPAD) assert.ok(has(rec, k.key === 'del' ? TEXT.del : k.key), `key ${k.key}`);
  assert.ok(has(rec, TEXT.joinTitle) && has(rec, TEXT.joinHint) && has(rec, TEXT.back));
  assert.ok(has(rec, TEXT.errors.noRoom));
  // the blink: the frame around box 2 is there in some frames and not in others
  const frames = [];
  for (let i = 0; i < 40; i++) {
    view.update(DT * 3, info, NONE);
    const r = recorder();
    view.draw(r.g, info, NONE);
    const box = L.CODE_BOXES[2];
    frames.push(r.rects.some((x) => x.w === box.w + 10 && x.h === box.h + 10));
  }
  assert.ok(frames.includes(true) && frames.includes(false), 'blinks');
  // an array of digits works too, and four digits show all four
  const r4 = recorder();
  view.draw(r4.g, infoFor('join', { typed: ['1', '9', '8', '0'] }), NONE);
  for (const d of '1980') assert.ok(has(r4, d));
  // a hand over a key lights it up
  const key5 = L.KEYPAD.find((k) => k.key === '5');
  const hot = makeHand({ present: true, x: (key5.x + key5.w / 2) / 1280, y: (key5.y + key5.h / 2) / 720 });
  const calm = recorder();
  view.draw(calm.g, info, NONE);
  const lit = recorder();
  view.draw(lit.g, info, hot);
  const frame = (rec) => rec.rects.filter((x) => x.x === key5.x - 5 && x.y === key5.y - 5 && x.w === key5.w + 10).length;
  assert.equal(frame(calm), 0);
  assert.ok(frame(lit) > 0, 'hot key frame');
});

test('lost: the error sentence (or the generic one) and the way back to the menu', () => {
  const { view } = mkView();
  view.reset();
  for (const key of ['lost', 'peerLeft', 'full', 'version', 'offline', null, 'weird']) {
    const info = infoFor('lost', { error: key });
    view.update(DT, info, NONE);
    const rec = recorder();
    view.draw(rec.g, info, NONE);
    const want = TEXT.errors[key] || TEXT.errors.lost;
    assert.ok(has(rec, want), `lost / ${key}`);
    assert.ok(has(rec, TEXT.toMenu));
  }
});

test('over: Vitória / Derrota / Empate, both final HPs, and the rematch lines', () => {
  const { view } = mkView();
  view.reset();
  const snap = duelSnap('none', 'none', 5, (s) => { s.over = true; s.winner = 0; s.f[0].hp = 9; s.f[1].hp = 0; });
  for (const [result, title] of [['win', TEXT.win], ['lose', TEXT.lose], ['draw', TEXT.draw]]) {
    const info = infoFor('over', { duel: snap, result });
    view.update(DT, info, NONE);
    const rec = recorder();
    view.draw(rec.g, info, NONE);
    assert.ok(has(rec, title), title);
    assert.ok(has(rec, `${TEXT.you} 9   x   0 ${TEXT.rival}`), 'both final HPs');
    assert.ok(has(rec, TEXT.again) && has(rec, TEXT.exit));
    assert.ok(!has(rec, TEXT.againWaiting) && !has(rec, TEXT.againPeer));
  }
  // I am guest (me = 1): the HPs swap with the seats
  const guest = infoFor('over', { me: 1, role: 'guest', duel: snap, result: 'lose' });
  view.update(DT, guest, NONE);
  const rg = recorder();
  view.draw(rg.g, guest, NONE);
  assert.ok(has(rg, `${TEXT.you} 0   x   9 ${TEXT.rival}`));
  // rematch
  const asked = infoFor('over', { duel: snap, result: 'win', wantAgain: true });
  const ra = recorder();
  view.draw(ra.g, asked, NONE);
  assert.ok(has(ra, TEXT.againWaiting) && !has(ra, TEXT.again));
  const peer = infoFor('over', { duel: snap, result: 'win', peerWantsAgain: true });
  const rp = recorder();
  view.draw(rp.g, peer, NONE);
  assert.ok(has(rp, TEXT.againPeer) && has(rp, TEXT.again));
  // no result given: it is read from the winner
  const bare = infoFor('over', { duel: snap, result: null });
  const rb = recorder();
  view.draw(rb.g, bare, NONE);
  assert.ok(has(rb, TEXT.win));
});

test('ready: the countdown number (ceil) and the call to get ready, then "Duelo!" at zero', () => {
  const { view } = mkView();
  view.reset();
  for (const [c, shown] of [[2.6, '3'], [1.2, '2'], [0.3, '1']]) {
    const info = infoFor('ready', { countdown: c, duel: duelSnap('none', 'none', 0) });
    view.update(DT, info, NONE);
    const rec = recorder();
    view.draw(rec.g, info, NONE);
    assert.ok(has(rec, shown), `countdown ${c} shows ${shown}`);
    assert.ok(has(rec, TEXT.ready));
    assert.ok(has(rec, TEXT.you) && has(rec, TEXT.rival), 'the fight scene is behind the number');
  }
  const zero = infoFor('ready', { countdown: 0, duel: duelSnap('none', 'none', 0) });
  view.update(DT, zero, NONE);
  view.update(DT, zero, NONE);
  const rec = recorder();
  view.draw(rec.g, zero, NONE);
  assert.ok(has(rec, TEXT.go), 'Duelo! pop at zero');
});

// ---------------------------------------------------------------- fight screen

test('fight: panels, hearts, clock and latency chip', () => {
  const { ctx, view } = mkView();
  view.reset();
  const info = fightInfo({ rtt: 120.4 }, (s) => { s.t = 30; s.f[0].hp = 5; s.f[1].hp = 14; });
  advance(view, info, 1);
  const rec = recorder();
  ctx.log.art.length = 0;
  view.draw(rec.g, info, PALM);
  assert.ok(has(rec, TEXT.you) && has(rec, TEXT.rival));
  assert.ok(has(rec, `5 / ${TUNING.hp}`) && has(rec, `${TUNING.hp} / ${TUNING.hp}`), 'hp counters');
  assert.ok(has(rec, '01:30'), `clock 120 - 30 = 90 s -> 01:30 (${rec.strings.filter((s) => s.includes(':'))})`);
  assert.ok(has(rec, `${TEXT.latency} 120 ms`));
  assert.equal(ctx.log.art.filter((n) => n === 'heart').length, 2 * TUNING.hp, 'one heart per HP point for each fighter');
  assert.ok(ctx.log.art.includes('coffee'));
});

test('fight: the clock turns red under 15 s; the latency chip is hidden without rtt and amber above 250 ms', () => {
  const { view } = mkView();
  view.reset();
  const colorOf = (rec, str) => rec.colors[rec.strings.indexOf(str)];
  const normal = fightInfo({}, (s) => { s.t = 60; });
  const urgent = fightInfo({}, (s) => { s.t = 110; });
  advance(view, normal, 0.2);
  const a = recorder();
  view.draw(a.g, normal, NONE);
  advance(view, urgent, 0.2);
  const b = recorder();
  view.draw(b.g, urgent, NONE);
  assert.ok(has(a, '01:00') && has(b, '00:10'));
  assert.notEqual(colorOf(a, '01:00'), colorOf(b, '00:10'));
  assert.equal(colorOf(b, '00:10'), kit.PAL.red);
  // latency
  const none = recorder();
  view.draw(none.g, fightInfo({ rtt: null }), NONE);
  assert.ok(!none.strings.some((s) => s.startsWith(TEXT.latency)), 'hidden when null');
  const slow = recorder();
  view.draw(slow.g, fightInfo({ rtt: 300 }), NONE);
  const fast = recorder();
  view.draw(fast.g, fightInfo({ rtt: 30 }), NONE);
  const chip = (rec) => rec.colors[rec.strings.findIndex((s) => s.startsWith(TEXT.latency))];
  assert.notEqual(chip(slow), chip(fast));
  assert.equal(chip(slow), '#b06000');
});

test('fight: hearts for a big HP (two rows) and a small one all draw inside the panel', () => {
  for (const hp of [3, 8, 9, 14, 25]) {
    const T2 = { ...TUNING, hp };
    const ctx = fakeCtx({ kit });
    ctx.ghost = realGhost().api;
    const view = createView(ctx, { TUNING: T2, TEXT });
    view.reset();
    const info = fightInfo({}, (s) => { s.f[0].hp = hp; s.f[1].hp = hp - 1; });
    advance(view, info, 0.3);
    ctx.log.art.length = 0;
    assert.doesNotThrow(() => view.draw(fakeG(), info, NONE));
    assert.equal(ctx.log.art.filter((n) => n === 'heart').length, 2 * hp, `hp ${hp}`);
  }
});

test('fight: the opponent is on the right, mirrored, its hand is drawn, and mine is on the left', () => {
  const { view, gh } = mkView();
  view.reset();
  const info = fightInfo({}, (s) => { s.f[1].sign = 'cast'; });
  advance(view, info, 1, landmarkHand('palm'));
  const before = gh.draws.n;
  view.draw(fakeG(), info, landmarkHand('palm'));
  assert.ok(gh.draws.n - before >= 2, `ghost.draw called ${gh.draws.n - before} times: mine and the rival's`);
  const S = view.s;
  const cx = (pts) => pts.reduce((a, p) => a + p.x, 0) / pts.length;
  assert.ok(cx(S.pts) < 640, `local hand on the left (${cx(S.pts)})`);
  assert.ok(cx(S.rOut) > 640, `rival hand on the right (${cx(S.rOut)})`);
  assert.ok(gh.posed.includes('point'), 'the rival is posed from its committed sign (cast -> point)');
  // flipped horizontally: the thumb of the rival is on the other side of the same shape
  const unit = poseHand('point', 0);
  const ux = unit[4].x - unit[0].x;
  const rx = S.rOut[4].x - S.rOut[0].x;
  assert.ok(Math.sign(ux) !== Math.sign(rx) || Math.abs(ux) < 1e-3, 'mirrored');
});

test('fight: the rival hand eases between signs in about 0.15 s', () => {
  const { view } = mkView();
  view.reset();
  const a = fightInfo({}, (s) => { s.f[1].sign = 'gather'; });
  const b = fightInfo({}, (s) => { s.f[1].sign = 'ward'; });
  advance(view, a, 0.5);
  const S = view.s;
  const fist = S.rOut.map((p) => ({ x: p.x, y: p.y }));
  view.update(0.05, b, NONE);
  const mid = S.rOut.map((p) => ({ x: p.x, y: p.y }));
  advance(view, b, 0.3);
  const palm = S.rOut.map((p) => ({ x: p.x, y: p.y }));
  const dist = (p, q) => p.reduce((s, v, i) => s + Math.hypot(v.x - q[i].x, v.y - q[i].y), 0);
  const total = dist(fist, palm);
  assert.ok(total > 100, 'the two poses differ');
  const part = dist(fist, mid);
  assert.ok(part > 0.05 * total && part < 0.95 * total, `mid-blend ${part} of ${total}`);
  // and it really is the target pose in the end (bobbing and shake aside)
  assert.ok(S.rBlend >= 1);
});

test('fight: the wind-up tell grows with the wind-up and changes colour with the level', () => {
  const { view } = mkView();
  view.reset();
  const mk = (actT, lvl) => fightInfo({}, (s) => { s.f[1].sign = 'cast'; s.f[1].act = 'windup'; s.f[1].actT = actT; s.f[1].actTotal = 0.9; s.f[1].lvl = lvl; });
  const glowCount = (info) => { const r = recorder(); view.draw(r.g, info, NONE); return r.g.calls.createRadialGradient || 0; };
  advance(view, mk(0.9, 0), 0.1);
  const idle = glowCount(fightInfo({}, (s) => { s.f[1].sign = 'cast'; }));
  const early = glowCount(mk(0.8, 0));
  assert.ok(early > idle, 'a wind-up draws extra glow layers');
  // the hand shakes harder late in the wind-up
  const jitter = (info) => {
    const S = view.s;
    let acc = 0;
    let prev = null;
    for (let i = 0; i < 30; i++) {
      view.update(DT, info, NONE);
      if (prev) acc += Math.hypot(S.rOut[8].x - prev.x, S.rOut[8].y - prev.y);
      prev = { x: S.rOut[8].x, y: S.rOut[8].y };
    }
    return acc;
  };
  const calm = jitter(fightInfo({}, (s) => { s.f[1].sign = 'cast'; }));
  const late = jitter(mk(0.05, 3));
  assert.ok(late > calm * 2, `shake ${late} vs ${calm}`);
  // colours by level: the options handed to the ghost differ for each level
  const colors = new Set();
  for (const lvl of [0, 1, 2, 3]) {
    const opts = [];
    const ctx = fakeCtx({ kit });
    ctx.ghost = { draw(g, pts, o) { opts.push({ ...o }); }, poseHand, placeHand, layer: null };
    const v = createView(ctx, { TUNING, TEXT });
    v.reset();
    const info = mk(0.3, lvl);
    for (let i = 0; i < 4; i++) v.update(DT, info, NONE);
    v.draw(fakeG(), info, NONE);
    colors.add(opts.at(-1).color);
  }
  assert.equal(colors.size, 4, `one colour per level: ${[...colors]}`);
});

test('fight: shots fly between the hands, mine to the right and the rival\'s to the left', () => {
  const { view } = mkView();
  view.reset();
  const mkShots = (t) => fightInfo({}, (s) => {
    s.shots = [
      { id: 1, o: 0, k: 'spell', lvl: 2, dmg: 3, left: 0.9 * (1 - t), total: 0.9 },
      { id: 2, o: 1, k: 'spark', lvl: 0, dmg: 1, left: 0.9 * (1 - t), total: 0.9 },
    ];
  });
  const at = (t, me) => {
    const info = mkShots(t);
    info.me = me;
    view.update(DT, info, NONE);
    const S = view.s;
    return { mineT: S.shots[0].t, theirsT: S.shots[1].t, sides: [S.shots[0].side, S.shots[1].side], n: S.nShots };
  };
  const early = at(0.1, 0);
  const late = at(0.9, 0);
  assert.equal(early.n, 2);
  assert.deepEqual(late.sides, [0, 1]);
  assert.ok(late.mineT > early.mineT);
  // as the guest (me = 1) the owners swap
  assert.deepEqual(at(0.5, 1).sides, [1, 0]);
  // drawing a shot paints discs between x = 410 and x = 870
  const rec = recorder();
  const xs = [];
  const g = new Proxy(rec.g, {
    get(t, p) { if (p === 'arc') return (x, y, r) => { xs.push(x); }; return t[p]; },
    set(t, p, v) { t[p] = v; return true; },
  });
  view.draw(g, mkShots(0.5), NONE);
  assert.ok(xs.some((x) => x > 520 && x < 760), 'a shot is in the middle');
});

test('fight: the screen never writes a sign name or a hand description, whatever both fighters do', () => {
  const names = Object.values(SIGNS).flatMap((s) => [s.name, s.hand]);
  const { view } = mkView();
  view.reset();
  const rec = recorder();
  let n = 0;
  for (const a of SIGN_LIST) {
    for (const b of SIGN_LIST) {
      for (const act of ACT_LIST) {
        for (const me of [0, 1]) {
          const info = fightInfo({ me, mySign: a, myRead: a === 'none' ? 'cast' : a, myReadTime: 0.1 + 0.2 * n % 1 }, (s) => {
            s.f[0].sign = a; s.f[1].sign = b;
            s.f[0].act = act; s.f[1].act = ACT_LIST[(ACT_LIST.indexOf(act) + 1) % 4];
            s.f[0].actT = 0.4; s.f[0].actTotal = 0.9; s.f[1].actT = 0.4; s.f[1].actTotal = 0.9;
            s.f[0].lvl = 2; s.f[1].lvl = 3; s.f[0].charge = 3; s.f[1].charge = 2;
            s.f[0].ward = a === 'ward'; s.f[1].ward = b === 'ward'; s.f[0].wardFor = 0.2;
            s.f[0].broken = act === 'stun'; s.f[1].broken = act === 'recover'; s.f[0].brokenT = 1.1; s.f[1].brokenT = 0.5;
            s.f[0].mend = a === 'mend' ? 0.5 : 0; s.f[1].mend = b === 'mend' ? 0.5 : 0;
            s.f[0].gather = 0.4;
          });
          for (let i = 0; i < 3; i++) { view.update(DT, info, PALM); view.draw(rec.g, info, PALM); }
          n += 1;
        }
      }
    }
  }
  for (const phase of ['ready', 'over']) {
    const info = { ...fightInfo(), phase, countdown: 1.5 };
    view.update(DT, info, PALM);
    if (phase === 'ready') view.draw(rec.g, info, PALM);
  }
  assert.ok(n >= 200);
  const drawn = rec.strings.join('\n');
  for (const name of names) assert.ok(!drawn.includes(name), `the fight screen wrote "${name}"`);
  // the in-fight feedback texts are not sign names either
  const { ctx, view: v2 } = mkView();
  v2.reset();
  for (const type of ['launch', 'windup', 'charge', 'hit', 'block', 'perfect', 'wardBroken', 'mend', 'over']) {
    for (const mine of [true, false]) v2.event(type, { mine, p: mine ? 0 : 1, dmg: 2, hp: 5, canceled: true, lvl: 2, charge: 2, winner: 0 });
  }
  for (const entry of ctx.fx.log) {
    if (entry[0] !== 'floatText') continue;
    for (const name of names) assert.ok(!String(entry[3]).includes(name), `floatText "${entry[3]}" names "${name}"`);
  }
});

test('fight: the local hand uses the landmarks when present and the posed sign otherwise; none shows the empty slot', () => {
  const { view, gh } = mkView();
  view.reset();
  const info = fightInfo();
  advance(view, info, 0.5, landmarkHand('fist'));
  const lmPts = view.s.pts.map((p) => ({ x: p.x, y: p.y }));
  assert.ok(lmPts.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y)));
  view.reset();
  gh.posed.length = 0;
  advance(view, info, 0.5, makeHand({ present: true, x: 0.3, y: 0.5, pose: 'thumb_up' }));
  assert.ok(gh.posed.includes('thumb_up'), 'posed from the hand.pose when there are no landmarks');
  assert.equal(view.s.ptsValid, true);
  const rec = recorder();
  advance(view, info, 0.5, NONE);
  assert.equal(view.s.ptsValid, false);
  view.draw(rec.g, info, NONE);
  assert.ok(has(rec, TEXT.showHand));
  // the empty-slot text is for the fight, not for the end dialog
  const over = recorder();
  const oi = { ...info, phase: 'over' };
  view.update(DT, oi, NONE);
  view.draw(over.g, oi, NONE);
  assert.ok(!has(over, TEXT.showHand));
});

test('fight: the shield and the stamina of both hands come from the snapshot', () => {
  const { view } = mkView();
  view.reset();
  const idle = fightInfo({}, (s) => { s.f[0].ward = false; s.f[1].ward = false; });
  advance(view, idle, 0.3);
  assert.equal(view.s.v[0].shield, 0);
  assert.equal(view.s.v[1].shield, 0);
  const up = fightInfo({}, (s) => { s.f[0].ward = true; s.f[1].ward = true; });
  for (let i = 0; i < 4; i++) view.update(DT, up, NONE);   // 4 frames = 0.067 s
  assert.ok(view.s.v[0].shield >= 0.99 && view.s.v[1].shield >= 0.99);
  advance(view, idle, 0.5);
  assert.equal(view.s.v[1].shield, 0, 'eases out');
  // the lock chip fades in for a locked fighter and shows its sentence
  const locked = fightInfo({}, (s) => { s.f[0].act = 'stun'; s.f[0].actT = 0.3; s.f[0].actTotal = 0.5; });
  advance(view, locked, 0.5);
  const rec = recorder();
  view.draw(rec.g, locked, NONE);
  assert.ok(has(rec, TEXT.lock.stun));
  const broken = fightInfo({}, (s) => { s.f[1].broken = true; s.f[1].brokenT = 1.5; });
  const rb = recorder();
  view.draw(rb.g, broken, NONE);
  assert.ok(rb.strings.some((s) => s.startsWith(TEXT.wardBroken)), 'shield broken chip');
});

test('the outline layer is shown for the lobby and the end, hidden for the fight, and restored on release', () => {
  const modes = [];
  const ctx = fakeCtx({ kit });
  ctx.ghost = { draw() {}, poseHand() { return []; }, placeHand() { return []; }, layer: { setMode(m) { modes.push(m); } } };
  const view = createView(ctx, { TUNING, TEXT });
  view.reset();
  view.update(DT, infoFor('menu'), NONE);
  assert.equal(modes.at(-1), 'auto');
  for (const phase of ['join', 'waiting']) { view.update(DT, infoFor(phase), NONE); assert.equal(modes.at(-1), 'auto', phase); }
  view.update(DT, infoFor('ready', { countdown: 3 }), NONE);
  assert.equal(modes.at(-1), 'off');
  view.update(DT, fightInfo(), NONE);
  assert.equal(modes.at(-1), 'off');
  view.update(DT, infoFor('over', { duel: duelSnap() }), NONE);
  assert.equal(modes.at(-1), 'auto', 'the player has to aim at the end buttons');
  view.update(DT, fightInfo(), NONE);
  view.release();
  assert.equal(modes.at(-1), 'auto');
});

test('buttons light up under the hand (menu, over, lost)', () => {
  const { view } = mkView();
  view.reset();
  const frames = (info, rect, hand) => {
    view.update(DT, info, hand);
    const r = recorder();
    view.draw(r.g, info, hand);
    return r.rects.filter((x) => x.x === rect.x - 5 && x.y === rect.y - 5 && x.w === rect.w + 10 && x.h === rect.h + 10).length;
  };
  const over = (r) => makeHand({ present: true, x: (r.x + r.w / 2) / 1280, y: (r.y + r.h / 2) / 720 });
  const menu = infoFor('menu');
  assert.equal(frames(menu, L.MENU_BTNS.create, NONE), 0);
  assert.ok(frames(menu, L.MENU_BTNS.create, over(L.MENU_BTNS.create)) > 0);
  assert.equal(frames(menu, L.MENU_BTNS.join, over(L.MENU_BTNS.create)), 0);
  const ov = infoFor('over', { duel: duelSnap(), result: 'win' });
  assert.ok(frames(ov, L.OVER_BTNS.again, over(L.OVER_BTNS.again)) > 0);
  assert.ok(frames(ov, L.OVER_BTNS.exit, over(L.OVER_BTNS.exit)) > 0);
  assert.ok(frames(infoFor('lost', { error: 'lost' }), L.LOST_BTN, over(L.LOST_BTN)) > 0);
  assert.ok(frames(infoFor('creating'), L.BACK_BTN, over(L.BACK_BTN)) > 0);
});

// ---------------------------------------------------------------- events

const EVENTS = [
  ['launch', { k: 'spark', lvl: 0, dmg: 1, id: 1 }],
  ['launch', { k: 'spell', lvl: 3, dmg: 4, id: 2 }],
  ['windup', { lvl: 0 }],
  ['windup', { lvl: 2 }],
  ['charge', { charge: 1 }],
  ['charge', { charge: 3 }],
  ['hit', { dmg: 1, hp: 7, canceled: false, brokeWard: false, reflect: false }],
  ['hit', { dmg: 4, hp: 3, canceled: true, brokeWard: true, reflect: false }],
  ['hit', { dmg: 1, hp: 6, canceled: false, brokeWard: false, reflect: true }],
  ['wardUp', {}],
  ['wardDown', {}],
  ['block', { k: 'spark', lvl: 0 }],
  ['perfect', { k: 'spell', lvl: 2, charge: 2 }],
  ['wardBroken', { byBlast: true }],
  ['wardBroken', { byBlast: false }],
  ['wardReady', {}],
  ['mend', { hp: 6, coffees: 0 }],
  ['over', { winner: 0 }],
  ['over', { winner: 1 }],
  ['over', { winner: -1 }],
];

test('every rules event gives feedback through ctx.fx and ctx.sfx, for me and for the rival, without throwing', () => {
  for (const [type, data] of EVENTS) {
    for (const mine of [true, false]) {
      const { ctx, view } = mkView();
      view.reset();
      view.update(DT, fightInfo(), NONE);
      const p = mine ? 0 : 1;
      const winner = type === 'over' ? (data.winner === -1 ? -1 : mine ? data.winner : data.winner) : undefined;
      assert.doesNotThrow(() => view.event(type, { ...data, p: winner !== undefined ? winner : p, mine }), `${type} mine=${mine}`);
      if (type === 'wardDown') continue;   // nothing to show
      assert.ok(ctx.fx.log.length > 0, `${type} mine=${mine}: fx feedback`);
      assert.doesNotThrow(() => { view.update(DT, fightInfo(), NONE); view.draw(fakeG(), fightInfo(), NONE); });
    }
  }
});

test('events place their feedback at the fighter they are about', () => {
  const where = (type, data, mine) => {
    const { ctx, view } = mkView();
    view.reset();
    view.update(DT, fightInfo(), NONE);
    view.event(type, { ...data, p: mine ? 0 : 1, mine });
    return ctx.fx.log.filter((e) => e[0] === 'floatText' || e[0] === 'ring');
  };
  for (const [type, data] of [['block', {}], ['perfect', {}], ['wardBroken', {}], ['hit', { dmg: 2, hp: 5 }]]) {
    const mineLog = where(type, data, true);
    const theirLog = where(type, data, false);
    assert.ok(mineLog.length && theirLog.length, type);
    const meanX = (log) => log.reduce((a, e) => a + (typeof e[1] === 'number' ? e[1] : 0), 0) / log.length;
    assert.ok(meanX(mineLog) < 640, `${type}: mine on the left`);
    assert.ok(meanX(theirLog) > 640, `${type}: the rival's on the right`);
  }
});

test('the outcome texts are the ones of TEXT; a cancelled wind-up says "Interrompido!"', () => {
  const texts = (type, data, mine) => {
    const { ctx, view } = mkView();
    view.reset();
    view.update(DT, fightInfo(), NONE);
    view.event(type, { ...data, p: mine ? 0 : 1, mine });
    return ctx.fx.log.filter((e) => e[0] === 'floatText').map((e) => e[3]);
  };
  assert.ok(texts('block', {}, true).includes(TEXT.outcomes.blocked));
  assert.ok(texts('perfect', {}, false).includes(TEXT.outcomes.perfect));
  assert.ok(texts('perfect', {}, true).includes(TEXT.outcomes.charge));
  assert.ok(texts('wardBroken', {}, true).includes(TEXT.outcomes.wardBroken));
  assert.ok(texts('hit', { dmg: 2, hp: 4, canceled: true }, false).includes(TEXT.outcomes.interrupted));
  assert.ok(!texts('hit', { dmg: 2, hp: 4, canceled: false }, false).includes(TEXT.outcomes.interrupted));
  assert.ok(texts('hit', { dmg: 3, hp: 4 }, true).includes('-3'));
  assert.ok(texts('mend', { hp: 5 }, true).includes(TEXT.outcomes.coffee));
});

test('hit-stop and the red flash are only for the local player', () => {
  const log = (mine) => {
    const { ctx, view } = mkView();
    view.reset();
    view.update(DT, fightInfo(), NONE);
    view.event('hit', { dmg: 4, hp: 3, canceled: false, p: mine ? 0 : 1, mine });
    view.event('block', { p: mine ? 0 : 1, mine });
    view.event('perfect', { p: mine ? 0 : 1, mine });
    return ctx.fx.log.map((e) => e[0]);
  };
  assert.ok(log(true).includes('hitStop') && log(true).includes('flash'));
  assert.ok(!log(false).includes('hitStop'), 'no hit-stop for the rival\'s hits');
  assert.ok(!log(false).includes('flash'));
});

test('events play the sounds of the spell duel and a hit on me is a different sound from a hit on the rival', () => {
  const sounds = (type, data, mine) => {
    const { ctx, view } = mkView();
    view.reset();
    view.update(DT, fightInfo(), NONE);
    ctx.log.sfx.length = 0;
    view.event(type, { ...data, p: mine ? 0 : 1, mine });
    return ctx.log.sfx.slice();
  };
  assert.deepEqual(sounds('hit', { dmg: 1, hp: 3 }, true), ['hurt']);
  assert.deepEqual(sounds('hit', { dmg: 1, hp: 3 }, false), ['hit']);
  assert.deepEqual(sounds('block', {}, true), ['block']);
  assert.deepEqual(sounds('mend', { hp: 3 }, true), ['heal']);
  assert.deepEqual(sounds('launch', { k: 'spark', lvl: 0 }, false), ['whoosh']);
  assert.deepEqual(sounds('launch', { k: 'spell', lvl: 2 }, true), ['blast']);
});

test('unknown events, malformed data and a missing fx / sfx are ignored', () => {
  const { ctx, view } = mkView();
  view.reset();
  const before = ctx.fx.log.length;
  assert.doesNotThrow(() => {
    view.event('nope', { mine: true });
    view.event('', null);
    view.event(undefined, undefined);
    view.event('printerHit', { damage: 3 });
    view.event('hit');
    view.event('hit', null);
    view.event('mend', { hp: 'x' });
    view.event('hit', { dmg: NaN, hp: -4, mine: true });
    view.event('over', { winner: 7 });
  });
  const log = ctx.fx.log.slice(before);
  assert.ok(!log.some((e) => e.includes('nope')));
  const bare = fakeCtx({ kit });
  bare.fx = null;
  bare.sfx = null;
  bare.ghost = null;
  const v2 = createView(bare, { TUNING, TEXT });
  v2.reset();
  for (const [type, data] of EVENTS) assert.doesNotThrow(() => v2.event(type, { ...data, mine: true, p: 0 }));
  for (const phase of ['menu', 'help', 'fight', 'over', 'ready']) assert.doesNotThrow(() => { v2.update(DT, infoFor(phase, { duel: duelSnap() }), PALM); v2.draw(fakeG(), infoFor(phase, { duel: duelSnap() }), PALM); });
  v2.release();
});

// ---------------------------------------------------------------- robustness and purity

test('info = {} / null / undefined and a snapshot with missing fields never throw', () => {
  const { view } = mkView();
  view.reset();
  const g = fakeG();
  const bad = [
    {}, null, undefined, { phase: 'fight' }, { phase: 'fight', duel: {} }, { phase: 'fight', duel: { f: [] } },
    { phase: 'fight', duel: { f: [null, 7], shots: [null, {}, 3, { o: 1 }] } }, { phase: 'ready' }, { phase: 'over' },
    { phase: 'over', duel: { f: [{ hp: 'x' }, {}], winner: 1 }, result: 'weird' }, { phase: 'join', typed: 12 },
    { phase: 'waiting', code: 5 }, { phase: 'lost', error: 42 }, { phase: 'menu', error: {} }, { phase: 'help' },
    { phase: 'nope' }, { phase: 'fight', me: 5, rtt: 'slow', duel: { t: 'x', f: [{ sign: 'bogus', act: 'bogus', hp: NaN }, { charge: -4, lvl: 99 }] } },
    { phase: 'fight', duel: { f: [{ hp: 1e9 }, { hp: -3 }], shots: new Array(80).fill({ o: 0, k: 'spell', lvl: 9, left: 1, total: 0 }) } },
  ];
  for (const info of bad) {
    for (const hand of [NONE, PALM, null, undefined, makeHand({ present: true, landmarks: [{ x: NaN, y: 0 }] })]) {
      assert.doesNotThrow(() => { view.update(DT, info, hand); view.draw(g, info, hand); }, JSON.stringify(info));
    }
  }
  assert.doesNotThrow(() => view.update(0, {}, NONE));
  assert.doesNotThrow(() => view.update(NaN, {}, NONE));
  assert.doesNotThrow(() => view.update(-1, {}, NONE));
  // drawing before any update, and a view that was never reset
  const fresh = mkView().view;
  assert.doesNotThrow(() => fresh.draw(fakeG(), fightInfo(), PALM));
});

test('drawing and updating in every phase never consume ctx.rng', () => {
  let calls = 0;
  const { view } = mkView({ rng: () => { calls += 1; return 0.5; } });
  view.reset();
  const g = fakeG();
  for (const phase of ['menu', 'help', 'creating', 'waiting', 'join', 'joining', 'ready', 'fight', 'over', 'lost']) {
    const info = infoFor(phase, { duel: duelSnap('cast', 'ward', 80), countdown: 1.5, typed: '12', result: 'draw' });
    for (let i = 0; i < 5; i++) { view.update(DT, info, PALM); view.draw(g, info, PALM); }
  }
  for (const [type, data] of EVENTS) { view.event(type, { ...data, mine: true, p: 0 }); view.event(type, { ...data, mine: false, p: 1 }); }
  assert.equal(calls, 0);
});

test('same inputs, same pictures: the view is deterministic and dt = 0 advances nothing', () => {
  const run = () => {
    const { view } = mkView();
    view.reset();
    const rec = recorder();
    const info = fightInfo({}, (s) => { s.f[1].act = 'windup'; s.f[1].sign = 'cast'; s.f[1].actT = 0.3; s.f[1].actTotal = 0.9; s.f[1].lvl = 2; });
    for (let i = 0; i < 40; i++) { view.update(DT, info, PALM); view.draw(rec.g, info, PALM); }
    return { calls: JSON.stringify(rec.g.calls), strings: rec.strings.join('|'), clock: view.s.clock };
  };
  assert.deepEqual(run(), run());
  const { view } = mkView();
  view.reset();
  const info = fightInfo();
  advance(view, info, 0.5);
  const c = view.s.clock;
  view.update(0, info, NONE);
  assert.equal(view.s.clock, c);
});

test('every canvas save has its restore, in every phase', () => {
  const { view } = mkView();
  view.reset();
  for (const phase of ['menu', 'help', 'creating', 'waiting', 'join', 'joining', 'ready', 'fight', 'over', 'lost']) {
    const g = fakeG();
    const info = infoFor(phase, { duel: duelSnap('gather', 'cast', 60, (s) => { s.f[0].ward = true; s.f[1].act = 'windup'; s.f[1].actT = 0.4; s.f[1].actTotal = 0.9; s.f[1].broken = true; s.shots = [{ id: 1, o: 0, k: 'spell', lvl: 3, dmg: 4, left: 0.4, total: 0.9 }]; }), countdown: 1.2, typed: '1', result: 'win' });
    for (let i = 0; i < 8; i++) view.update(DT, info, PALM);
    view.draw(g, info, PALM);
    assert.equal(g.calls.save || 0, g.calls.restore || 0, `${phase}: save ${g.calls.save} restore ${g.calls.restore}`);
  }
});

test('the view files never read the clock or Math.random (not even in a comment)', () => {
  for (const f of ['view.js', 'layout.js', 'text.js']) {
    const src = readFileSync(new URL(`../src/games/versus/${f}`, import.meta.url), 'utf8');
    assert.ok(!/Math\.random|Date\.now|performance\.now|new Date/.test(src), `${f} reads the clock or Math.random`);
    assert.ok(!/ctx\.rng/.test(src), `${f} touches ctx.rng`);
  }
});

test('a view works for a guest too: me = 1 puts the guest on the left', () => {
  const { view } = mkView();
  view.reset();
  const snap = duelSnap('none', 'none', 5, (s) => { s.f[0].hp = 4; s.f[1].hp = 11; s.f[0].charge = 1; s.f[1].charge = 3; });
  const info = fightInfo({ me: 1, role: 'guest', duel: snap, mySign: 'none', myRead: 'none' });
  advance(view, info, 0.3);
  assert.equal(view.s.fi[0].hp, 11, 'the local side shows fighter 1');
  assert.equal(view.s.fi[1].hp, 4);
  assert.equal(view.s.fi[0].charge, 3);
  const rec = recorder();
  view.draw(rec.g, info, NONE);
  assert.ok(has(rec, `11 / ${TUNING.hp}`) && has(rec, `4 / ${TUNING.hp}`));
});

test('the lobby and fight draw with the real kit and ghost over many frames without allocating unbounded state', () => {
  const { view } = mkView();
  view.reset();
  const g = fakeG();
  const info = fightInfo({}, (s) => { s.shots = [{ id: 1, o: 0, k: 'spell', lvl: 1, dmg: 2, left: 0.5, total: 0.9 }]; });
  for (let i = 0; i < 600; i++) { view.update(DT, info, landmarkHand('point')); view.draw(g, info, landmarkHand('point')); }
  const S = view.s;
  assert.ok(S.popups.length <= 5);
  assert.equal(S.pts.length, 21);
  assert.equal(S.rOut.length, 21);
  assert.equal(S.shots.length, 24);
});

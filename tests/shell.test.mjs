import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fakeG, fakeFx, makeHand, emptyHand } from './helpers.mjs';
import * as kit from '../src/ui/kit.js';
import { createLifecycle } from '../src/ui/lifecycle.js';
import { createDesktop, iconRects, TUNING } from '../src/ui/desktop.js';
import { poseHand, placeHand } from '../src/ui/ghost.js';
import { createCursor, CLOSE_RECT, drawCloseButton } from '../src/ui/cursor.js';

// ---------- lifecycle ----------

function fakeGameModule(id, log, opts = {}) {
  return {
    meta: { id, title: id, icon: 'icon_' + id },
    createGame(ctx) {
      log.push(`${id}:create`);
      return {
        start() { log.push(`${id}:start`); if (opts.exitOnStart) ctx.exit(); },
        update(dt, hand) {
          log.push(`${id}:update:${dt}`);
          if (opts.exitOnUpdate) {
            ctx.exit();
            log.push(`${id}:after-exit-call`);
          }
        },
        draw() { log.push(`${id}:draw`); },
        stop() { log.push(`${id}:stop`); },
        get state() { return { phase: 'play' }; },
      };
    },
  };
}

function setup(opts = {}) {
  const log = [];
  const games = [fakeGameModule('a', log, opts), fakeGameModule('b', log)];
  const lc = createLifecycle({ games, makeCtx: (exit) => ({ exit }) });
  return { log, lc };
}

test('lifecycle: open, current, close', () => {
  const { log, lc } = setup();
  assert.equal(lc.current(), null);
  assert.equal(lc.open('a'), true);
  assert.deepEqual(log, ['a:create', 'a:start']);
  const cur = lc.current();
  assert.equal(cur.id, 'a');
  assert.equal(cur.meta.id, 'a');
  assert.ok(cur.game);
  lc.close();
  assert.equal(lc.current(), null);
  assert.equal(log.at(-1), 'a:stop');
});

test('lifecycle: unknown id changes nothing', () => {
  const { log, lc } = setup();
  assert.equal(lc.open('zzz'), false);
  assert.equal(lc.current(), null);
  lc.open('a');
  log.length = 0;
  assert.equal(lc.open('zzz'), false);
  assert.equal(lc.current().id, 'a');
  assert.deepEqual(log, []);
});

test('lifecycle: opening another game stops the first', () => {
  const { log, lc } = setup();
  lc.open('a');
  lc.open('b');
  assert.deepEqual(log, ['a:create', 'a:start', 'a:stop', 'b:create', 'b:start']);
  assert.equal(lc.current().id, 'b');
});

test('lifecycle: ctx.exit() closes only after update finishes', () => {
  const { log, lc } = setup({ exitOnUpdate: true });
  lc.open('a');
  log.length = 0;
  lc.update(0.01, emptyHand());
  assert.deepEqual(log, ['a:update:0.01', 'a:after-exit-call', 'a:stop']);
  assert.equal(lc.current(), null);
});

test('lifecycle: exit outside update closes immediately; stale exit is ignored', () => {
  const log = [];
  let exitA = null;
  const games = [{
    meta: { id: 'a', title: 'a', icon: 'icon_rps' },
    createGame(ctx) {
      exitA = ctx.exit;
      return { start() {}, update() {}, draw() {}, stop() { log.push('stop'); }, get state() { return { phase: 'x' }; } };
    },
  }, fakeGameModule('b', log)];
  const lc = createLifecycle({ games, makeCtx: (exit) => ({ exit }) });
  lc.open('a');
  exitA();
  assert.equal(lc.current(), null);
  assert.deepEqual(log, ['stop']);
  lc.open('b');
  log.length = 0;
  exitA(); // stale
  assert.equal(lc.current().id, 'b');
  assert.deepEqual(log, []);
});

test('lifecycle: dt is clamped to 0.05', () => {
  const { log, lc } = setup();
  lc.open('a');
  log.length = 0;
  lc.update(1, emptyHand());
  lc.update(0.02, emptyHand());
  assert.deepEqual(log, ['a:update:0.05', 'a:update:0.02']);
});

test('lifecycle: update, draw and close are no-ops when empty', () => {
  const { log, lc } = setup();
  lc.update(0.016, emptyHand());
  lc.draw(fakeG());
  lc.close();
  lc.close();
  assert.equal(lc.current(), null);
  assert.deepEqual(log, []);
});

test('lifecycle: draw is forwarded to the open game', () => {
  const { log, lc } = setup();
  lc.open('b');
  lc.draw(fakeG());
  assert.equal(log.at(-1), 'b:draw');
});

// ---------- kit ----------

test('kit: every function runs against fakeG', () => {
  const g = fakeG();
  const hand = makeHand({ present: true, x: 0.5, y: 0.5 });
  assert.doesNotThrow(() => {
    kit.text(g, 'oi', 10, 10);
    kit.text(g, 'oi', 10, 10, { size: 30, color: '#f00', align: 'center', bold: true, baseline: 'middle' });
    kit.panel(g, 0, 0, 100, 100);
    kit.panel(g, 0, 0, 100, 100, { title: 'Janela', sunken: true });
    kit.bar(g, 0, 0, 100, 20, 0.5);
    kit.bar(g, 0, 0, 100, 20, 7, { color: '#f00', label: 'x' });
    kit.bar(g, 0, 0, 100, 20, -1);
    kit.button(g, 0, 0, 100, 40, 'OK');
    kit.button(g, 0, 0, 100, 40, 'OK', { hot: true, pressed: true });
    kit.endScreen(g, {}, hand, { title: 'Fim', lines: ['a', 'b'] });
    kit.endScreen(g, {}, emptyHand(), { title: 'Fim', lines: [] });
    kit.endScreenAction({}, hand);
  });
  assert.ok(g.calls.fillRect > 0);
  assert.equal(kit.PAL.desk, '#008080');
  assert.ok(kit.FONT.includes('Tahoma'));
});

test('kit: hit', () => {
  assert.equal(kit.hit(makeHand({ present: true, x: 0.5, y: 0.5 }), 600, 340, 100, 50), true);
  assert.equal(kit.hit(makeHand({ present: true, x: 0.1, y: 0.1 }), 600, 340, 100, 50), false);
  assert.equal(kit.hit(emptyHand(), 0, 0, 1280, 720), false);
  assert.equal(kit.hit(makeHand({ present: false, x: 0.5, y: 0.5 }), 0, 0, 1280, 720), false);
});

test('kit: END_BUTTONS are large, inside the canvas and do not overlap', () => {
  const { again, exit } = kit.END_BUTTONS;
  for (const b of [again, exit]) {
    assert.ok(b.w >= 220 && b.h >= 72);
    assert.ok(b.x >= 0 && b.y >= 0 && b.x + b.w <= 1280 && b.y + b.h <= 720);
  }
  const overlap = again.x < exit.x + exit.w && exit.x < again.x + again.w
    && again.y < exit.y + exit.h && exit.y < again.y + again.h;
  assert.equal(overlap, false);
});

test('kit: endScreenAction needs pinchStart AND position', () => {
  const { again, exit } = kit.END_BUTTONS;
  const at = (b) => ({ x: (b.x + b.w / 2) / 1280, y: (b.y + b.h / 2) / 720 });
  const ctx = {};
  assert.equal(kit.endScreenAction(ctx, makeHand({ present: true, ...at(again), pinchStart: true })), 'again');
  assert.equal(kit.endScreenAction(ctx, makeHand({ present: true, ...at(exit), pinchStart: true })), 'exit');
  // over a button but no pinchStart (held pinch or just hovering)
  assert.equal(kit.endScreenAction(ctx, makeHand({ present: true, ...at(again), pinch: true })), null);
  assert.equal(kit.endScreenAction(ctx, makeHand({ present: true, ...at(exit) })), null);
  // pinchStart elsewhere
  assert.equal(kit.endScreenAction(ctx, makeHand({ present: true, x: 0.02, y: 0.02, pinchStart: true })), null);
  // pinchStart but hand absent
  assert.equal(kit.endScreenAction(ctx, makeHand({ present: false, ...at(again), pinchStart: true })), null);
});

// ---------- kit additions ----------

test('kit: shadowText, placePoints and lerpPoints', () => {
  const g = fakeG();
  assert.doesNotThrow(() => kit.shadowText(g, 'Oi', 10, 10, 40, '#fff'));
  assert.ok(g.calls.fillText >= 2); // shadow + text
  const unit = poseHand('palm', 0);
  const out = [];
  const placed = kit.placePoints(out, unit, 100, 200, 100);
  assert.equal(placed, out);
  assert.equal(out.length, 21);
  const ref = placeHand(unit, 100, 200, 100);
  for (let i = 0; i < 21; i++) {
    assert.ok(Math.abs(out[i].x - ref[i].x) < 1e-9 && Math.abs(out[i].y - ref[i].y) < 1e-9);
  }
  const first = out[0];
  kit.placePoints(out, unit, 100, 200, 100, 0.3);
  assert.equal(out[0], first, 'scratch objects are reused');
  const a = poseHand('palm', 0);
  const b = poseHand('fist', 0);
  const mid = kit.lerpPoints([], a, b, 0.5);
  assert.equal(mid.length, 21);
  assert.ok(Math.abs(mid[8].x - (a[8].x + b[8].x) / 2) < 1e-9);
  assert.ok(Math.abs(kit.lerpPoints([], a, b, 0)[8].y - a[8].y) < 1e-9);
});

// ---------- desktop ----------

const THREE = ['a', 'b', 'c'].map((id) => ({ meta: { id, title: id, icon: 'icon_' + id } }));
const rects3 = iconRects(3);
const MID = { x: 0.5, y: 312 / 720 };
const over = (i) => ({ x: (rects3[i].x + rects3[i].w / 2) / 1280, y: (rects3[i].y + rects3[i].h / 2) / 720 });
const TR = (state, extra = {}) => ({ state, since: 0, justFound: false, justLost: false, paused: false, resume: 0, ...extra });

function makeDesktop(opts = {}) {
  const played = [];
  const drawn = [];
  const fx = opts.noFx ? undefined : fakeFx();
  const desktop = createDesktop({
    games: THREE, kit, fx,
    art: { draw(g, name) { drawn.push(name); } },
    sfx: { play(n) { played.push(n); } },
    ghost: opts.ghost,
  });
  return { desktop, played, drawn, fx };
}

// Runs the frames of `seconds` with the same hand, returns the first non-null id and the time it came at.
function runFor(desktop, seconds, hand, tracking, dt = 1 / 60) {
  let t = 0;
  for (let i = 0; i < Math.round(seconds / dt); i++) {
    t += dt;
    const id = desktop.update(dt, hand, tracking);
    if (id) return { id, t };
  }
  return { id: null, t };
}

test('desktop: iconRects(3) inside canvas, non-overlapping, wide enough', () => {
  const rects = iconRects(3);
  assert.equal(rects.length, 3);
  for (const r of rects) {
    assert.ok(r.w >= 180);
    assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.w <= 1280 && r.y + r.h <= 720);
  }
  for (let i = 0; i < rects.length; i++) {
    for (let j = i + 1; j < rects.length; j++) {
      const a = rects[i];
      const b = rects[j];
      const overlap = a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
      assert.equal(overlap, false);
    }
  }
  assert.deepEqual(iconRects(0), []);
  assert.equal(iconRects(1).length, 1);
});

test('desktop: pinch on an icon returns the id only after the open transition', () => {
  const { desktop, played, fx } = makeDesktop();
  desktop.update(0.016, makeHand({ present: true, ...over(0) }));
  assert.equal(desktop.opening(), false);
  assert.equal(desktop.update(0.016, makeHand({ present: true, ...over(0), pinchStart: true, pinch: true })), null);
  assert.equal(desktop.opening(), true);
  assert.equal(played.filter((n) => n === 'open').length, 1);
  assert.ok(fx.log.some((e) => e[0] === 'burst'), 'icon burst');
  assert.ok(fx.log.some((e) => e[0] === 'ring'), 'icon ring');

  // keep the hand there (the same pinch must not leak or repeat); the id arrives after openTime
  const held = makeHand({ present: true, ...over(0), pinch: true });
  const { id, t } = runFor(desktop, 1, held);
  assert.equal(id, 'a');
  assert.ok(t >= TUNING.openTime - 1e-9, `id came too early: ${t}`);
  assert.ok(t <= TUNING.openTime + 0.05, `id came too late: ${t}`);
  assert.equal(desktop.opening(), false);
  assert.equal(played.filter((n) => n === 'open').length, 1, 'open sound only once');

  // nothing re-opens by itself afterwards
  assert.equal(runFor(desktop, 1, held).id, null);
});

test('desktop: a transition cannot be redirected by another pinch', () => {
  const { desktop } = makeDesktop();
  desktop.update(0.016, makeHand({ present: true, ...over(0), pinchStart: true }));
  assert.equal(desktop.update(0.1, makeHand({ present: true, ...over(2), pinchStart: true }), undefined), null);
  const { id } = runFor(desktop, 1, makeHand({ present: true, ...over(2) }));
  assert.equal(id, 'a');
});

test('desktop: a pinch on a side game brings it to the middle, a second one there opens it', () => {
  for (let i = 0; i < 3; i++) {
    const { desktop } = makeDesktop();
    if (i > 0) {
      desktop.update(0.016, makeHand({ present: true, ...over(i), pinchStart: true }));
      assert.equal(desktop.opening(), false);
      assert.equal(runFor(desktop, 1, emptyHand()).id, null);
    }
    assert.equal(desktop.featured(), i);
    desktop.update(0.016, makeHand({ present: true, ...MID, pinchStart: true }));
    assert.equal(runFor(desktop, 1, makeHand({ present: true, ...MID })).id, ['a', 'b', 'c'][i]);
  }
});

test('carousel: resting on a side passes the games one at a time, slowly, and loops', () => {
  const { desktop } = makeDesktop();
  const right = makeHand({ present: true, x: 0.72, y: 0.45 });
  runFor(desktop, TUNING.firstWait - 0.05, right);
  assert.equal(desktop.featured(), 0, 'a quick pass moves nothing');
  runFor(desktop, 0.1, right);
  assert.equal(desktop.featured(), 1);
  runFor(desktop, TUNING.fastWait - 0.1, right);
  assert.equal(desktop.featured(), 1, 'rests before the next one');
  runFor(desktop, TUNING.slowWait, right);
  assert.equal(desktop.featured(), 2);
  runFor(desktop, 3, makeHand({ present: true, ...MID }));
  assert.equal(desktop.featured(), 2, 'the middle never moves it');
  runFor(desktop, TUNING.slowWait + 0.1, right);
  assert.equal(desktop.featured(), 0, 'past the last comes the first');
  runFor(desktop, TUNING.firstWait + 0.1, makeHand({ present: true, x: 0.28, y: 0.45 }));
  assert.equal(desktop.featured(), 2, 'and backwards');
});

test('carousel: the edge is faster than next to the middle; outside the band nothing moves', () => {
  const steps = (x, y = 0.45) => {
    const { desktop, played } = makeDesktop();
    runFor(desktop, 8, makeHand({ present: true, x, y }));
    return played.filter((n) => n === 'tick').length;
  };
  assert.ok(steps(0.97) > steps(0.67), `${steps(0.97)} > ${steps(0.67)}`);
  assert.equal(steps(0.97, 0.05), 0, 'reaching for the close button');
  assert.equal(steps(0.15, 0.95), 0, 'reaching for the taskbar');
});

test('carousel: the middle game is the biggest target, and coming back from a game keeps the place', () => {
  for (const n of [3, 4, 5, 6, 9]) {
    const r = iconRects(n);
    assert.ok(r.slice(1).every((x) => r[0].w >= x.w * 1.5), `n=${n}`);
  }
  const { desktop } = makeDesktop();
  runFor(desktop, TUNING.firstWait + 0.1, makeHand({ present: true, x: 0.72, y: 0.45 }));
  desktop.enter();
  assert.equal(desktop.featured(), 1);
});

test('carousel: one and two games stay put at the ends; none does not throw', () => {
  for (const n of [0, 1, 2]) {
    const desktop = createDesktop({ games: THREE.slice(0, n), kit, art: { draw() {} }, sfx: { play() {} } });
    runFor(desktop, 5, makeHand({ present: true, x: 0.9, y: 0.45 }));
    assert.equal(desktop.featured(), n - 1);
    desktop.draw(fakeG(), '12:00');
  }
});

test('desktop: pinch only counts on pinchStart over an icon, elsewhere never opens', () => {
  const { desktop, played } = makeDesktop();
  assert.equal(desktop.update(0.016, emptyHand()), null);
  assert.equal(desktop.update(0.016, makeHand({ present: true, ...over(1) })), null);              // hover only
  assert.equal(desktop.update(0.016, makeHand({ present: true, ...over(1), pinch: true })), null); // held, no start
  assert.equal(desktop.update(0.016, makeHand({ present: true, x: 0.02, y: 0.02, pinchStart: true })), null); // wrong place
  assert.equal(desktop.update(0.016, makeHand({ present: false, ...over(1), pinchStart: true })), null);      // hand absent
  assert.equal(desktop.opening(), false);
  // and for a long time after: still nothing
  assert.equal(runFor(desktop, 3, makeHand({ present: true, x: 0.02, y: 0.02, pinchStart: true, pinch: true })).id, null);
  assert.equal(runFor(desktop, 3, makeHand({ present: true, ...over(0) })).id, null, 'no dwell selection');
  assert.equal(played.includes('open'), false);
});

test('desktop: hover sound fires once per icon entry', () => {
  const { desktop, played } = makeDesktop();
  const hovers = () => played.filter((n) => n === 'hover').length;
  desktop.update(0.016, emptyHand());
  for (let i = 0; i < 20; i++) desktop.update(0.016, makeHand({ present: true, ...over(0) }));
  assert.equal(hovers(), 1);
  assert.equal(desktop.hovered(), 0);
  for (let i = 0; i < 5; i++) desktop.update(0.016, makeHand({ present: true, x: 0.02, y: 0.5 })); // leave
  assert.equal(desktop.hovered(), -1);
  assert.equal(hovers(), 1);
  for (let i = 0; i < 5; i++) desktop.update(0.016, makeHand({ present: true, ...over(0) })); // re-enter
  assert.equal(hovers(), 2);
  for (let i = 0; i < 5; i++) desktop.update(0.016, makeHand({ present: true, ...over(2) })); // straight to another icon
  assert.equal(hovers(), 3);
  assert.equal(desktop.hovered(), 2);
  // jitter across the border of the same icon does not repeat the sound
  for (let i = 0; i < 3; i++) {
    desktop.update(0.016, makeHand({ present: true, x: 0.02, y: 0.5 }));
    desktop.update(0.016, makeHand({ present: true, ...over(2) }));
  }
  assert.equal(hovers(), 3);
});

test('desktop: the hovered icon lifts (drawn bigger) and the frame appears', () => {
  const sizes = [];
  const desktop = createDesktop({
    games: THREE, kit, art: { draw(g, name, x, y, size) { if (name === 'icon_a') sizes.push(size); } }, sfx: { play() {} },
  });
  for (let i = 0; i < 60; i++) desktop.update(1 / 60, emptyHand()); // intro done
  desktop.draw(fakeG(), '12:00');
  const rest = sizes.pop();
  for (let i = 0; i < 40; i++) desktop.update(1 / 60, makeHand({ present: true, ...over(0) }));
  const g = fakeG();
  desktop.draw(g, '12:00');
  assert.ok(sizes.pop() > rest + 5, 'hovered icon grows');
  assert.ok(g.calls.strokeRect >= 1, 'selection frame');
});

test('desktop: draws every game icon and never throws in any tracking state', () => {
  const { desktop, drawn } = makeDesktop();
  desktop.update(1, emptyHand()); // let the icons pop in
  const states = [
    TR('never'), TR('ok', { justFound: true }), TR('ok', { since: 3 }), TR('weak', { since: 0.4 }),
    TR('lost', { justLost: true }), TR('lost', { since: 0.5 }), TR('lost', { since: 2 }), TR('lost', { since: 9, paused: true }),
    TR('weak', { justFound: true }), TR('ok', { justFound: true }), TR('ok', { since: 1 }),
  ];
  for (const st of states) {
    for (let k = 0; k < 8; k++) {
      desktop.update(0.1, makeHand({ present: st.state === 'ok' || st.state === 'weak', ...over(k % 3), pinch: k % 2 === 0 }), st);
      assert.doesNotThrow(() => desktop.draw(fakeG(), '12:34'));
      assert.doesNotThrow(() => desktop.draw(fakeG(), '12:34', { tracking: st }));
    }
  }
  assert.deepEqual([...new Set(drawn)].sort(), ['icon_a', 'icon_b', 'icon_c']);
});

test('desktop: draws with fakeG before any update, and during the window transition', () => {
  const { desktop } = makeDesktop();
  assert.doesNotThrow(() => desktop.draw(fakeG()));
  desktop.update(1, emptyHand());
  desktop.update(0.016, makeHand({ present: true, ...over(0), pinchStart: true }));
  for (let i = 0; i < 25; i++) {
    desktop.update(0.016, makeHand({ present: true, ...over(0) }));
    assert.doesNotThrow(() => desktop.draw(fakeG(), '08:00'));
  }
});

test('desktop: works without fx and without ghost', () => {
  const { desktop, played } = makeDesktop({ noFx: true });
  desktop.update(0.016, makeHand({ present: true, ...over(0) }));
  desktop.update(0.016, makeHand({ present: true, ...over(0), pinchStart: true }));
  assert.equal(runFor(desktop, 1, makeHand({ present: true, ...over(0) })).id, 'a');
  assert.ok(played.includes('open'));
  assert.doesNotThrow(() => desktop.draw(fakeG(), '12:34'));
  // tracking events with no ghost layer and no fx
  desktop.update(0.016, makeHand({ present: true, x: 0.5, y: 0.9 }), TR('ok', { justFound: true }));
  assert.doesNotThrow(() => desktop.draw(fakeG(), '12:34'));
});

test('desktop: first detection plays detect once, shows the outline and a toast', () => {
  const shown = [];
  const { desktop, played } = makeDesktop({ ghost: { show(s) { shown.push(s); } } });
  const hand = makeHand({ present: true, x: 0.5, y: 0.5 });
  desktop.update(0.016, hand, TR('ok', { justFound: true }));
  assert.equal(played.filter((n) => n === 'detect').length, 1);
  assert.equal(shown.length, 1);
  assert.ok(shown[0] > 0);
  const g = fakeG();
  desktop.draw(g, '12:00');
  assert.ok(g.calls.fillText > 0);
  // later frames and a second "found" do not replay the first-detection sequence
  desktop.update(0.016, hand, TR('ok', { since: 1 }));
  desktop.update(0.016, hand, TR('ok', { justFound: true }));
  assert.equal(played.filter((n) => n === 'detect').length, 1);
});

test('desktop: lost toast after a while, reconnection toast and sounds', () => {
  const shown = [];
  const { desktop, played } = makeDesktop({ ghost: { show(s) { shown.push(s); } } });
  const hand = makeHand({ present: true });
  desktop.update(0.016, hand, TR('ok', { justFound: true }));
  desktop.update(2.5, hand, TR('ok', { since: 2.5 })); // sequence is over
  played.length = 0;
  const gone = emptyHand();
  desktop.update(0.016, gone, TR('lost', { justLost: true }));
  desktop.update(0.5, gone, TR('lost', { since: 0.5 }));
  assert.equal(played.includes('lost'), false, 'no toast for a short loss');
  desktop.update(0.8, gone, TR('lost', { since: 1.3 }));
  assert.equal(played.filter((n) => n === 'lost').length, 1);
  desktop.update(0.5, gone, TR('lost', { since: 1.8 }));
  assert.equal(played.filter((n) => n === 'lost').length, 1, 'only once per loss');
  for (let i = 0; i < 10; i++) {
    desktop.update(0.1, gone, TR('lost', { since: 2 + i * 0.1 }));
    assert.doesNotThrow(() => desktop.draw(fakeG(), '12:00'));
  }
  const before = shown.length;
  desktop.update(0.016, hand, TR('ok', { justFound: true }));
  assert.equal(played.filter((n) => n === 'resume').length, 1);
  assert.equal(shown.length, before + 1, 'outline shown again on reconnection');
  assert.equal(played.filter((n) => n === 'detect').length, 0);
  for (let i = 0; i < 40; i++) {
    desktop.update(0.1, hand, TR('ok', { since: i * 0.1 }));
    assert.doesNotThrow(() => desktop.draw(fakeG(), '12:00'));
  }
});

test('desktop: a short loss that recovers makes no reconnection sound', () => {
  const { desktop, played } = makeDesktop();
  const hand = makeHand({ present: true });
  desktop.update(0.016, hand, TR('ok', { justFound: true }));
  played.length = 0;
  desktop.update(0.3, emptyHand(), TR('lost', { since: 0.3 }));
  desktop.update(0.016, hand, TR('ok', { justFound: true }));
  assert.equal(played.includes('resume'), false);
  assert.equal(played.includes('lost'), false);
});

test('desktop: without a tracking argument it falls back to its own monitor', () => {
  const { desktop, played } = makeDesktop();
  desktop.update(0.016, makeHand({ present: true, x: 0.5, y: 0.5 }));
  assert.ok(played.includes('detect'));
  assert.doesNotThrow(() => desktop.draw(fakeG(), '12:34'));
});

test('desktop: enter() replays the intro and cancels a transition', () => {
  const { desktop } = makeDesktop();
  desktop.update(0.016, makeHand({ present: true, ...over(0), pinchStart: true }));
  assert.equal(desktop.opening(), true);
  desktop.enter();
  assert.equal(desktop.opening(), false);
  assert.equal(runFor(desktop, 1, makeHand({ present: true, ...over(0) })).id, null);
});

test('desktop: TUNING is exported', () => {
  assert.ok(TUNING.openTime > 0.2 && TUNING.openTime < 0.6);
});

// ---------- cursor ----------

test('cursor: draws only when the hand is present; close button draws', () => {
  const cursor = createCursor();
  const g = fakeG();
  cursor.draw(g, emptyHand());
  assert.equal(g.calls.arc || 0, 0);
  cursor.draw(g, makeHand({ present: true, x: 0.3, y: 0.4 }));
  assert.ok(g.calls.arc > 0);
  const g2 = fakeG();
  cursor.draw(g2, makeHand({ present: true, pinch: true }));
  assert.ok(g2.calls.fill > 0);

  assert.deepEqual(CLOSE_RECT, { x: 1208, y: 0, w: 72, h: 72 }); // reaches the screen corner
  const names = [];
  drawCloseButton(fakeG(), kit, { draw(g_, n) { names.push(n); } }, true);
  assert.deepEqual(names, ['icon_close']);
});

test('cursor: update + draw never throw in any tracking state, with and without fx', () => {
  for (const withFx of [true, false]) {
    const cursor = createCursor(withFx ? { fx: fakeFx() } : undefined);
    const hands = [
      emptyHand(), makeHand({ present: true, x: 0.5, y: 0.5 }), makeHand({ present: true, x: 0, y: 0, pinch: true, pinchStart: true }),
      makeHand({ present: true, x: 1, y: 1, pinch: true }), makeHand({ present: true, x: 0.5, y: 0.5, pinchEnd: true }), emptyHand(),
    ];
    for (const state of ['never', 'ok', 'weak', 'lost']) {
      for (const hand of hands) {
        for (const hot of [false, true]) {
          assert.doesNotThrow(() => {
            cursor.update(0.016, hand, TR(state), hot);
            cursor.draw(fakeG(), hand);
          });
        }
      }
    }
    assert.doesNotThrow(() => { cursor.update(0, null); cursor.draw(fakeG(), null); });
  }
});

test('cursor: a pinch start bursts through fx.ring and fx.burst, once', () => {
  const fx = fakeFx();
  const cursor = createCursor({ fx });
  const hand = makeHand({ present: true, x: 0.25, y: 0.5 });
  cursor.update(0.016, hand, TR('ok'));
  assert.equal(fx.log.length, 0);
  const start = makeHand({ present: true, x: 0.25, y: 0.5, pinch: true, pinchStart: true });
  cursor.update(0.016, start, TR('ok'));
  assert.equal(fx.log.filter((e) => e[0] === 'ring').length, 1);
  assert.equal(fx.log.filter((e) => e[0] === 'burst').length, 1);
  const [, bx, by] = fx.log.find((e) => e[0] === 'burst');
  assert.ok(Math.abs(bx - 320) < 1e-6 && Math.abs(by - 360) < 1e-6);
  cursor.update(0.016, makeHand({ present: true, x: 0.25, y: 0.5, pinch: true }), TR('ok'));
  assert.equal(fx.log.filter((e) => e[0] === 'burst').length, 1);
});

test('cursor: the ring shrinks while pinched and the cursor fades when the hand is lost', () => {
  const radii = (hand) => {
    const cursor = createCursor();
    for (let i = 0; i < 30; i++) cursor.update(1 / 60, hand, TR('ok'));
    const arcs = [];
    const g = fakeG();
    g.arc = (x, y, r) => { arcs.push(r); g.calls.arc = (g.calls.arc || 0) + 1; };
    cursor.draw(g, hand);
    return Math.max(...arcs);
  };
  const open = radii(makeHand({ present: true, x: 0.5, y: 0.5 }));
  const pinched = radii(makeHand({ present: true, x: 0.5, y: 0.5, pinch: true }));
  assert.ok(pinched < open - 8, `${pinched} < ${open}`);

  const cursor = createCursor();
  const hand = makeHand({ present: true, x: 0.5, y: 0.5 });
  for (let i = 0; i < 20; i++) cursor.update(1 / 60, hand, TR('ok'));
  const gone = emptyHand();
  cursor.update(0.1, gone, TR('lost'));
  const g1 = fakeG();
  cursor.draw(g1, gone);
  assert.ok(g1.calls.arc > 0, 'still fading');
  for (let i = 0; i < 40; i++) cursor.update(1 / 60, gone, TR('lost'));
  const g2 = fakeG();
  cursor.draw(g2, gone);
  assert.equal(g2.calls.arc || 0, 0, 'gone');
});

test('cursor: follows aim, agrees with kit.hit, and closes as the fingers approach', () => {
  const aim = { x: 0.6, y: 0.3 };
  const biggest = (pinchDist) => {
    const hand = makeHand({ present: true, x: 0.5, y: 0.5, aim, pinchDist });
    const cursor = createCursor();
    for (let i = 0; i < 60; i++) cursor.update(1 / 60, hand, TR('ok'));
    const g = fakeG();
    const at = [];
    const arcs = [];
    g.translate = (x, y) => at.push([x, y]);
    g.arc = (x, y, r) => arcs.push(r);
    cursor.draw(g, hand);
    assert.deepEqual(at[0], [0.6 * 1280, 0.3 * 720]);
    return Math.max(...arcs);
  };
  assert.ok(biggest(1) > biggest(0.7) && biggest(0.7) > biggest(0.4));
  const hand = makeHand({ present: true, x: 0.5, y: 0.5, aim });
  assert.equal(kit.hit(hand, 760, 210, 20, 20), true);
  assert.equal(kit.hit(hand, 630, 350, 20, 20), false);
});

// ---------- main ----------

test('main.js imports in Node without throwing', async (t) => {
  const ready = fs.existsSync(new URL('../src/core/hand.js', import.meta.url))
    && fs.existsSync(new URL('../src/art/sprites.js', import.meta.url))
    && fs.existsSync(new URL('../src/core/sources/camera.js', import.meta.url))
    && fs.existsSync(new URL('../src/core/sources/mouse.js', import.meta.url))
    && fs.existsSync(new URL('../src/art/sfx.js', import.meta.url));
  if (!ready) { t.skip('hand engine / art files not present yet'); return; }
  await assert.doesNotReject(import('../src/main.js'));
});

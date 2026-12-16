import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fakeG, makeHand, emptyHand } from './helpers.mjs';
import * as kit from '../src/ui/kit.js';
import { createLifecycle } from '../src/ui/lifecycle.js';
import { createDesktop, iconRects } from '../src/ui/desktop.js';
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

// ---------- desktop ----------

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
});

test('desktop: update returns the id only on pinchStart over an icon', () => {
  const games = ['a', 'b', 'c'].map((id) => ({ meta: { id, title: id, icon: 'icon_' + id } }));
  const played = [];
  const drawn = [];
  const desktop = createDesktop({
    games, kit,
    art: { draw(g, name) { drawn.push(name); } },
    sfx: { play(n) { played.push(n); } },
  });
  const rects = iconRects(3);
  const over = (i) => ({ x: (rects[i].x + rects[i].w / 2) / 1280, y: (rects[i].y + rects[i].h / 2) / 720 });

  assert.equal(desktop.update(0.016, emptyHand()), null);
  assert.equal(desktop.update(0.016, makeHand({ present: true, ...over(1) })), null);       // hover only
  assert.equal(desktop.update(0.016, makeHand({ present: true, ...over(1), pinch: true })), null); // held, no start
  assert.equal(desktop.update(0.016, makeHand({ present: true, x: 0.02, y: 0.02, pinchStart: true })), null); // wrong place
  assert.deepEqual(played, []);
  assert.equal(desktop.update(0.016, makeHand({ present: true, ...over(0), pinchStart: true })), 'a');
  assert.equal(desktop.update(0.016, makeHand({ present: true, ...over(1), pinchStart: true })), 'b');
  assert.equal(desktop.update(0.016, makeHand({ present: true, ...over(2), pinchStart: true })), 'c');
  assert.deepEqual(played, ['open', 'open', 'open']);

  desktop.update(0.016, makeHand({ present: true, ...over(2) }));
  assert.doesNotThrow(() => desktop.draw(fakeG(), '12:34'));
  assert.deepEqual([...new Set(drawn)].sort(), ['icon_a', 'icon_b', 'icon_c']);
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

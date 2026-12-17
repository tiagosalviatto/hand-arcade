// Camera preview tests (src/ui/preview.js). node:test + node:assert only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeG, makeHand, emptyHand } from './helpers.mjs';
import * as kit from '../src/ui/kit.js';
import { iconRects, TUNING as DESKTOP } from '../src/ui/desktop.js';
import { CLOSE_RECT } from '../src/ui/cursor.js';
import { reduceLandmarks, TUNING as TRACK } from '../src/core/tracker.js';
import { createCameraSource } from '../src/core/sources/camera.js';
import {
  createCameraPreview, HAND_CONNECTIONS, FINGERTIPS, TUNING, MESSAGES, handLabel, toPreview,
} from '../src/ui/preview.js';

const W = 1280;
const H = 720;
const ICONS = iconRects(3);
const LABEL_H = 56; // desktop.js LABEL_H (the clickable title strip under an icon)
const TASKBAR_Y = H - 56;

function make(opts = {}) {
  return createCameraPreview({ W, H, kit, avoid: ICONS, ...opts });
}

// A g that records every call with its arguments (property reads still return recorders, like fakeG).
function recG() {
  const log = [];
  const store = {};
  const g = new Proxy(store, {
    get(t, p) {
      if (p in t) return t[p];
      if (typeof p === 'symbol') return undefined;
      return (...args) => {
        log.push([p, ...args]);
        if (p === 'measureText') return { width: 0 };
        return undefined;
      };
    },
    set(t, p, v) { t[p] = v; return true; },
  });
  return { g, log, calls: (name) => log.filter((c) => c[0] === name) };
}

// 21 image-space landmarks (un-mirrored, as MediaPipe reports them), all distinct.
function imageLandmarks() {
  return Array.from({ length: 21 }, (_, i) => ({ x: 0.3 + i * 0.02, y: 0.25 + i * 0.015, z: 0 }));
}

function handWithLandmarks(extra = {}) {
  const raw = reduceLandmarks(imageLandmarks(), 'Open_Palm', 'Right');
  return makeHand({ present: true, x: raw.x, y: raw.y, pose: 'palm', landmarks: raw.landmarks, ...extra });
}

function fakeVideo(over = {}) {
  return { readyState: 4, videoWidth: 640, videoHeight: 480, ...over };
}

const intersects = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

// ---------- coordinate mapping ----------

test('mapping: a landmark ends at the mirrored preview pixel, boxMargin included', () => {
  const m = TRACK.boxMargin;
  assert.ok(m > 0);
  const p = make();
  const hand = handWithLandmarks();
  const r = recG();
  p.draw(r.g, hand, null);
  const c = p.contentRect();
  const arcs = r.calls('arc');
  for (let i = 0; i < 21; i++) {
    const xi = 0.3 + i * 0.02;
    const yi = 0.25 + i * 0.015;
    // HandState landmark -> preview fraction, by the documented formula
    const lx = ((1 - xi) - m) / (1 - 2 * m);
    const ly = (yi - m) / (1 - 2 * m);
    assert.ok(Math.abs(hand.landmarks[i].x - lx) < 1e-9);
    assert.ok(Math.abs(hand.landmarks[i].y - ly) < 1e-9);
    const u = lx * (1 - 2 * m) + m;
    const v = ly * (1 - 2 * m) + m;
    assert.ok(Math.abs(u - (1 - xi)) < 1e-9, 'mirrored: u = 1 - x_img');
    assert.ok(Math.abs(v - yi) < 1e-9, 'v = y_img');
    const px = c.x + u * c.w;
    const py = c.y + v * c.h;
    assert.ok(arcs.some((a) => Math.abs(a[1] - px) < 1e-6 && Math.abs(a[2] - py) < 1e-6), `dot ${i} at ${px},${py}`);
  }
});

test('mapping: toPreview is the inverse of the tracker mapping for the whole frame', () => {
  const m = TRACK.boxMargin;
  assert.equal(toPreview(0), m);
  assert.ok(Math.abs(toPreview(1) - (1 - m)) < 1e-12);
  assert.ok(Math.abs(toPreview(0.5) - 0.5) < 1e-12);
  assert.ok(Math.abs(toPreview(0.5, 0) - 0.5) < 1e-12);
  assert.equal(toPreview(0.25, 0), 0.25);
  // a hand at the centre of the frame stays at the centre of the preview
  const raw = reduceLandmarks(Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.5, z: 0 })), 'None', '');
  assert.ok(Math.abs(toPreview(raw.landmarks[0].x) - 0.5) < 1e-12);
  assert.ok(Math.abs(toPreview(raw.landmarks[0].y) - 0.5) < 1e-12);
});

test('mapping: dots land inside the image for in-frame hands and the zone box uses boxMargin', () => {
  const p = make();
  const r = recG();
  p.draw(r.g, handWithLandmarks(), null);
  const c = p.contentRect();
  for (const a of r.calls('arc')) {
    assert.ok(a[1] >= c.x && a[1] <= c.x + c.w && a[2] >= c.y && a[2] <= c.y + c.h);
  }
  const m = TRACK.boxMargin;
  const zone = r.calls('strokeRect').find((s) => Math.abs(s[3] - c.w * (1 - 2 * m)) < 1e-6);
  assert.ok(zone, 'play-area box drawn');
  assert.ok(Math.abs(zone[1] - (c.x + m * c.w + 0.5)) < 1e-6);
  assert.ok(Math.abs(zone[2] - (c.y + m * c.h + 0.5)) < 1e-6);
  assert.ok(Math.abs(zone[4] - c.h * (1 - 2 * m)) < 1e-6);
});

// ---------- connections ----------

test('HAND_CONNECTIONS: the 21 standard MediaPipe bones', () => {
  assert.equal(HAND_CONNECTIONS.length, 21);
  const key = (b) => `${Math.min(b[0], b[1])}-${Math.max(b[0], b[1])}`;
  const set = new Set(HAND_CONNECTIONS.map(key));
  assert.equal(set.size, 21, 'no duplicates');
  const expected = [
    '0-1', '1-2', '2-3', '3-4',            // wrist -> thumb chain
    '5-6', '6-7', '7-8',                   // index
    '9-10', '10-11', '11-12',              // middle
    '13-14', '14-15', '15-16',             // ring
    '17-18', '18-19', '19-20',             // pinky
    '0-5', '5-9', '9-13', '13-17', '0-17', // palm: wrist-index base, knuckle row, wrist-pinky base
  ];
  assert.deepEqual([...set].sort(), expected.sort());
  const used = new Set(HAND_CONNECTIONS.flat());
  for (let i = 0; i <= 20; i++) assert.ok(used.has(i), `landmark ${i} is connected`);
  assert.equal(used.size, 21);
  for (const [a, b] of HAND_CONNECTIONS) assert.ok(a >= 0 && a <= 20 && b >= 0 && b <= 20 && a !== b);
  assert.deepEqual([...FINGERTIPS], [4, 8, 12, 16, 20]);
});

// ---------- drawing never throws ----------

test('draw: never throws for no hand, one hand, two hands, mouse hand, null video', () => {
  const p = make();
  const lm = handWithLandmarks();
  const two = makeHand({
    present: true, x: lm.x, y: lm.y, landmarks: lm.landmarks,
    hands: [lm.hands[0], { ...lm.hands[0], id: 2, held: true, landmarks: lm.landmarks.map((q) => ({ x: q.x * 0.5, y: q.y })) }],
  });
  const cases = [
    undefined, null, emptyHand(), lm, two,
    makeHand({ present: true, x: 0.4, y: 0.6, pinch: true }),                  // mouse: no landmarks
    makeHand({ present: true, x: NaN, y: 0.5 }),
    { ...lm, landmarks: lm.landmarks.slice(0, 5) },                            // malformed landmarks
    makeHand({ present: true, landmarks: lm.landmarks.map(() => ({ x: NaN, y: undefined })) }),
    makeHand({ present: true, landmarks: [] }),
  ];
  for (const input of ['mouse', 'camera']) {
    p.setInput(input);
    for (const mode of ['desktop', 'game', 'opening']) {
      p.setMode(mode);
      p.setVisible(true);
      for (const h of cases) {
        for (const v of [null, undefined, fakeVideo(), fakeVideo({ readyState: 1 }), fakeVideo({ videoWidth: 0 }), {}]) {
          p.update(0.016, h);
          assert.doesNotThrow(() => p.draw(fakeG(), h, v));
        }
      }
    }
  }
  assert.doesNotThrow(() => p.update(undefined, undefined));
  assert.doesNotThrow(() => p.update(NaN, makeHand({ present: true })));
});

test('draw: a video that throws in drawImage is survived and the canvas state is restored', () => {
  const p = make();
  const r = recG();
  const g = new Proxy(r.g, {
    get(t, prop) {
      if (prop === 'drawImage') return () => { r.log.push(['drawImage!']); throw new Error('InvalidStateError'); };
      return t[prop];
    },
    set(t, prop, v) { t[prop] = v; return true; },
  });
  assert.doesNotThrow(() => p.draw(g, handWithLandmarks(), fakeVideo()));
  const saves = r.calls('save').length;
  const restores = r.calls('restore').length;
  assert.equal(saves, restores, 'save/restore balanced');
});

test('draw: video with frames is drawn once, mirrored, into the image area', () => {
  const p = make();
  const v = fakeVideo();
  const r = recG();
  p.draw(r.g, emptyHand(), v);
  const c = p.contentRect();
  const draws = r.calls('drawImage');
  assert.equal(draws.length, 1);
  assert.deepEqual(draws[0], ['drawImage', v, 0, 0, c.w, c.h]);
  const iDraw = r.log.findIndex((e) => e[0] === 'drawImage');
  const scale = r.log.slice(0, iDraw).filter((e) => e[0] === 'scale');
  assert.equal(scale.length, 1);
  assert.deepEqual(scale[0], ['scale', -1, 1]);
  const tr = r.log.slice(0, iDraw).filter((e) => e[0] === 'translate');
  assert.deepEqual(tr.at(-1), ['translate', c.x + c.w, c.y], 'origin moved to the right edge before the flip');
  const iSave = r.log.slice(0, iDraw).map((e) => e[0]).lastIndexOf('save');
  const iRestore = r.log.findIndex((e, i) => i > iDraw && e[0] === 'restore');
  assert.ok(iSave >= 0 && iRestore > iDraw, 'wrapped in save/restore');
  // the skeleton is drawn after the image, outside the flip
  const p2 = make();
  const r2 = recG();
  p2.draw(r2.g, handWithLandmarks(), v);
  const iImg = r2.log.findIndex((e) => e[0] === 'drawImage');
  const iFirstArc = r2.log.findIndex((e) => e[0] === 'arc');
  assert.ok(iImg >= 0 && iFirstArc > iImg);
});

test('draw: no drawImage without frames (readyState < 2), no video, or when hidden', () => {
  for (const v of [null, undefined, fakeVideo({ readyState: 0 }), fakeVideo({ readyState: 1 }), {}]) {
    const r = recG();
    make().draw(r.g, emptyHand(), v);
    assert.equal(r.calls('drawImage').length, 0);
  }
  const hidden = make();
  hidden.setVisible(false);
  const r = recG();
  hidden.draw(r.g, emptyHand(), fakeVideo());
  assert.equal(r.calls('drawImage').length, 0);
  assert.equal(r.calls('fillText').length, 1, 'only the taskbar button label is drawn');
});

test('draw: panel title is "Câmera"; skeleton draws bones and dots for every tracked hand', () => {
  const p = make();
  const lm = handWithLandmarks();
  const r1 = recG();
  p.draw(r1.g, lm, null);
  assert.ok(r1.calls('fillText').some((c) => c[1] === 'Câmera'));
  // one hand: 21 bones, 21 dots
  const dots1 = r1.calls('arc').length;
  assert.equal(dots1, 21);
  assert.equal(r1.calls('lineTo').length, 21);
  const two = makeHand({ present: true, landmarks: lm.landmarks, hands: [lm.hands[0], { ...lm.hands[0], id: 2 }] });
  const r2 = recG();
  p.draw(r2.g, two, null);
  assert.equal(r2.calls('arc').length, 42);
  assert.equal(r2.calls('lineTo').length, 42);
});

test('draw: mouse mode shows the neutral message and a dot at the hand position', () => {
  const p = make();
  const r = recG();
  p.draw(r.g, emptyHand(), null);
  assert.ok(r.calls('fillText').some((c) => c[1] === MESSAGES.mouse));
  assert.equal(r.calls('arc').length, 0, 'no hand, no dot');
  const hand = makeHand({ present: true, x: 0.25, y: 0.75 });
  const r2 = recG();
  p.draw(r2.g, hand, null);
  const c = p.contentRect();
  const arcs = r2.calls('arc');
  assert.equal(arcs.length, 1);
  assert.ok(Math.abs(arcs[0][1] - (c.x + toPreview(0.25) * c.w)) < 1e-9);
  assert.ok(Math.abs(arcs[0][2] - (c.y + toPreview(0.75) * c.h)) < 1e-9);
  // camera input still starting: another message
  p.setInput('camera');
  const r3 = recG();
  p.draw(r3.g, emptyHand(), null);
  assert.ok(r3.calls('fillText').some((c2) => c2[1] === MESSAGES.starting));
  assert.ok(!r3.calls('fillText').some((c2) => c2[1] === MESSAGES.mouse));
});

// ---------- visibility ----------

test('visibility: shown on the desktop by default, hidden in a game, C-style toggle per mode', () => {
  const p = make();
  assert.equal(p.mode(), 'desktop');
  assert.equal(p.visible(), true);
  p.setMode('game');
  assert.equal(p.visible(), false);
  const r = recG();
  p.draw(r.g, emptyHand(), fakeVideo());
  assert.equal(r.calls('drawImage').length, 0, 'nothing drawn in a game by default');
  p.toggle();
  assert.equal(p.visible(), true);
  const r2 = recG();
  p.draw(r2.g, emptyHand(), fakeVideo());
  assert.equal(r2.calls('drawImage').length, 1);
  p.setMode('desktop');
  assert.equal(p.visible(), true, 'desktop choice is remembered separately');
  p.toggle();
  assert.equal(p.visible(), false);
  p.setMode('game');
  assert.equal(p.visible(), true, 'game choice is remembered');
  p.setMode('desktop');
  p.setVisible(true);
  assert.equal(p.visible(), true);
  p.setVisible(false);
  assert.equal(p.visible(), false);
  p.setVisible(1);
  assert.equal(p.visible(), true);
  p.toggle();
  p.toggle();
  assert.equal(p.visible(), true);
});

test('visibility: nothing is drawn while a game window zooms out (opening)', () => {
  const p = make();
  p.setMode('opening');
  const r = recG();
  p.draw(r.g, handWithLandmarks(), fakeVideo());
  assert.equal(r.log.length, 0);
});

test('visibility: in a game the frame is semi-transparent', () => {
  const p = make();
  p.setMode('game');
  p.setVisible(true);
  const alphas = [];
  const base = recG();
  const g = new Proxy(base.g, {
    set(t, prop, v) { if (prop === 'globalAlpha') alphas.push(v); t[prop] = v; return true; },
    get(t, prop) { return t[prop]; },
  });
  p.draw(g, emptyHand(), null);
  assert.ok(alphas.includes(TUNING.gameAlpha) && TUNING.gameAlpha < 1);
  const desk = make();
  const alphas2 = [];
  const g2 = new Proxy(recG().g, { set(t, prop, v) { if (prop === 'globalAlpha') alphas2.push(v); t[prop] = v; return true; }, get(t, prop) { return t[prop]; } });
  desk.draw(g2, emptyHand(), null);
  assert.equal(alphas2.length, 0);
});

// ---------- geometry ----------

test('rect: the desktop panel never covers an icon (with its title strip and hover margin) nor the taskbar', () => {
  for (const n of [1, 2, 3]) {
    const icons = iconRects(n);
    for (const aspect of [4 / 3, 16 / 9, 1]) {
      const p = createCameraPreview({ W, H, kit, avoid: icons });
      p.update(0.016, makeHand({ present: true, aspect }));
      const r = p.rect();
      for (const ic of icons) {
        const box = {
          x: ic.x - DESKTOP.hoverMargin, y: ic.y - DESKTOP.hoverMargin,
          w: ic.w + 2 * DESKTOP.hoverMargin, h: ic.h + LABEL_H + 2 * DESKTOP.hoverMargin,
        };
        assert.equal(intersects(r, box), false, `n=${n} aspect=${aspect}`);
        assert.equal(intersects(r, ic), false);
      }
      assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.w <= W && r.y + r.h <= TASKBAR_Y, 'inside the canvas, above the taskbar');
      const c = p.contentRect();
      assert.ok(c.w >= TUNING.minContentW && c.w <= TUNING.contentW);
      assert.ok(Math.abs(c.w / c.h - aspect) < 0.02, 'image keeps the camera aspect');
    }
  }
});

test('rect: with the real 3-icon desktop the preview is as big as the free space allows', () => {
  const p = make();
  const c = p.contentRect();
  assert.ok(c.w >= 200, `content ${c.w}x${c.h}`);
  const open = createCameraPreview({ W, H, kit, avoid: [] });
  assert.equal(open.contentRect().w, TUNING.contentW);
  assert.equal(open.contentRect().h, 240, '320x240 when nothing is in the way');
});

test('rect: follows the camera aspect (video or hand) and stays in range', () => {
  const p = createCameraPreview({ W, H, kit });
  p.draw(fakeG(), emptyHand(), fakeVideo({ videoWidth: 1280, videoHeight: 720 }));
  const c = p.contentRect();
  assert.equal(c.w, 320);
  assert.equal(c.h, 180);
  p.update(0.016, makeHand({ present: true, aspect: 4 / 3 }));
  p.draw(fakeG(), emptyHand(), null);
  assert.equal(p.contentRect().h, 240);
  p.update(0.016, makeHand({ present: true, aspect: 99 }));
  assert.ok(Math.abs(p.contentRect().w / p.contentRect().h - TUNING.maxAspect) < 0.02);
  p.update(0.016, makeHand({ present: true, aspect: NaN }));
  assert.doesNotThrow(() => p.rect());
});

test('rect: game mode is a small corner window clear of the close button', () => {
  const p = make();
  p.setMode('game');
  const r = p.rect();
  assert.ok(r.w < 240);
  assert.equal(r.x, TUNING.gameMargin);
  assert.equal(r.y + r.h, H - TUNING.gameMargin);
  assert.equal(intersects(r, CLOSE_RECT), false);
  assert.ok(p.rect().w < make().rect().w + 1);
});

test('rect: returns a copy', () => {
  const p = make();
  const r = p.rect();
  r.x = 999;
  assert.notEqual(p.rect().x, 999);
});

test('toggle button: inside the taskbar, clear of "Iniciar" and the tray', () => {
  const b = make().buttonRect();
  assert.ok(b.y >= TASKBAR_Y && b.y + b.h <= H);
  assert.ok(b.x >= 6 + 130, 'right of Iniciar (6..136)');
  assert.ok(b.x + b.w <= 864 - 8, 'left of the tray (starts at 864)');
});

// ---------- toggle button (pinch) ----------

test('toggle button: a pinch start over it toggles on the desktop only', () => {
  const p = make();
  const b = p.buttonRect();
  const over = { present: true, x: (b.x + b.w / 2) / W, y: (b.y + b.h / 2) / H };
  assert.equal(p.visible(), true);
  p.update(0.016, makeHand({ ...over }));                       // hover alone does nothing
  assert.equal(p.visible(), true);
  p.update(0.016, makeHand({ ...over, pinch: true }));          // held pinch without the start edge
  assert.equal(p.visible(), true);
  p.update(0.016, makeHand({ ...over, pinch: true, pinchStart: true }));
  assert.equal(p.visible(), false);
  p.update(0.016, makeHand({ ...over, pinch: true, pinchStart: true }));
  assert.equal(p.visible(), true);
  p.update(0.016, makeHand({ present: true, x: 0.5, y: 0.2, pinch: true, pinchStart: true }));
  assert.equal(p.visible(), true, 'pinch elsewhere');
  p.update(0.016, makeHand({ ...over, present: false, pinchStart: true }));
  assert.equal(p.visible(), true, 'absent hand');
  p.setMode('game');
  p.update(0.016, makeHand({ ...over, pinch: true, pinchStart: true }));
  assert.equal(p.visible(), false, 'no button inside a game (game flag untouched)');
  p.setMode('desktop');
  assert.equal(p.visible(), true);
});

test('toggle button: drawn on the desktop (also while the panel is hidden), never in a game', () => {
  const p = make();
  p.setVisible(false);
  const r = recG();
  p.draw(r.g, emptyHand(), null);
  assert.ok(r.calls('fillText').some((c) => c[1] === TUNING.buttonLabel));
  p.setMode('game');
  const r2 = recG();
  p.draw(r2.g, emptyHand(), null);
  assert.equal(r2.log.length, 0);
});

// ---------- label ----------

test('label: pose, pinça and lâmina in Portuguese', () => {
  assert.equal(handLabel(emptyHand()), MESSAGES.noHand);
  assert.equal(handLabel(undefined), MESSAGES.noHand);
  assert.match(handLabel(makeHand({ present: true, pose: 'fist' })), /Punho/);
  assert.match(handLabel(makeHand({ present: true, pose: 'palm' })), /Palma/);
  assert.match(handLabel(makeHand({ present: true, pose: 'victory' })), /Vit/);
  assert.match(handLabel(makeHand({ present: true, pose: 'thumb_up' })), /Joinha/);
  assert.match(handLabel(makeHand({ present: true, pose: 'point' })), /Apontando/);
  assert.equal(handLabel(makeHand({ present: true })), MESSAGES.handNoGesture);
  assert.match(handLabel(makeHand({ present: true, pinch: true })), /pinça/);
  // blade: only with real landmarks (the mouse is always "armed")
  const lm = handWithLandmarks({ point: { active: true, x: 0.5, y: 0.5, vx: 0, vy: 0, speed: 0 } });
  assert.match(handLabel(lm), /lâmina/);
  const mouse = makeHand({ present: true });
  assert.equal(mouse.point.active, true);
  assert.doesNotMatch(handLabel(mouse), /lâmina/);
  const both = handWithLandmarks({ pinch: true, pose: 'fist', point: { active: true, x: 0, y: 0, vx: 0, vy: 0, speed: 0 } });
  assert.match(handLabel(both), /Punho.*pinça.*lâmina/);
  assert.doesNotMatch(handLabel(handWithLandmarks({ pose: 'palm', point: { active: false, x: 0, y: 0, vx: 0, vy: 0, speed: 0 } })), /lâmina/);
  assert.equal(handLabel(makeHand({ present: true, pose: 'bogus' })), MESSAGES.handNoGesture);
});

test('label: drawn in the panel for the primary hand', () => {
  const p = make();
  const r = recG();
  p.draw(r.g, makeHand({ present: true, pose: 'fist', pinch: true }), null);
  assert.ok(r.calls('fillText').some((c) => /Punho · pinça/.test(c[1])));
});

// ---------- fps ----------

test('fps: counts changes of hand.t over the window and only shows for the camera', () => {
  const p = make();
  p.setInput('camera');
  let t = 0;
  for (let i = 0; i < 90; i++) {            // 60 ticks/s of the shell, a new tracker frame every other tick = 30 fps
    if (i % 2 === 0) t += 1 / 30;
    p.update(1 / 60, makeHand({ present: true, t }));
  }
  assert.ok(Math.abs(p.fps() - 30) < 4, `fps ${p.fps()}`);
  const r = recG();
  p.draw(r.g, makeHand({ present: true, t }), null);
  assert.ok(r.calls('fillText').some((c) => /^\d+ fps$/.test(c[1])));
  p.setInput('mouse');
  const r2 = recG();
  p.draw(r2.g, makeHand({ present: true, t }), null);
  assert.ok(!r2.calls('fillText').some((c) => /fps$/.test(c[1])));
});

// ---------- camera source accessor ----------

test('camera source exposes its video element read-only (null before start)', () => {
  const src = createCameraSource();
  assert.equal(typeof src.video, 'function');
  assert.equal(src.video(), null);
  src.stop();
  assert.equal(src.video(), null);
});

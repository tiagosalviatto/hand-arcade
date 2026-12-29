// Problem diagnosis (src/ui/diagnosis.js) and the camera window that opens by itself (src/ui/preview.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as kit from '../src/ui/kit.js';
import { createDiagnosis, ISSUES, TUNING } from '../src/ui/diagnosis.js';
import { createTrackingMonitor } from '../src/ui/tracking.js';
import { createCameraPreview, TUNING as PREVIEW } from '../src/ui/preview.js';
import { createHandInput } from '../src/core/hand.js';
import { fakeG, makeHand, emptyHand } from './helpers.mjs';

const OK = makeHand({ present: true });
const HELD = makeHand({ present: true, held: true });
const EDGE = makeHand({ present: true, x: 0.01 });
const GONE = emptyHand();

// feed(seconds, hand, overrides) -> id of the issue on screen at the end
function rig(base = {}) {
  const diag = createDiagnosis();
  const mon = createTrackingMonitor();
  let clock = 0;
  let frames = 0;
  return (seconds, hand, { fps = 30, ...over } = {}) => {
    let out = null;
    for (let i = 0; i < Math.round(seconds * 60); i++) {
      clock += fps / 60;
      if (clock >= 1) { clock -= 1; frames += 1; }
      out = diag.update(1 / 60, { camera: true, frames, inGame: true, captureFailed: false, net: null, tr: mon.update(1 / 60, hand), hand, ...base, ...over });
    }
    return out && out.id;
  };
}

test('a healthy hand shows nothing', () => {
  assert.equal(rig()(10, OK), null);
});

test('lost at once, then reconnected, then nothing', () => {
  const feed = rig();
  feed(1, OK);
  assert.equal(feed(0.1, GONE), 'lost');
  assert.equal(feed(3, GONE), 'lost');
  assert.equal(feed(0.2, OK), 'found');
  assert.equal(feed(TUNING.foundFor + TUNING.linger + 0.1, OK), null);
});

test('no hand ever: reported in a game after a while, never on the desktop', () => {
  assert.equal(rig()(3, GONE), null);
  assert.equal(rig()(5, GONE), 'never');
  assert.equal(rig({ inGame: false })(20, GONE), null);
});

test('edge and flicker only when they last', () => {
  const edge = rig();
  assert.equal(edge(0.4, EDGE), null);
  assert.equal(edge(0.5, EDGE), 'edge');
  const swipes = rig(); // slicing brushes the edges all the time
  for (let i = 0; i < 20; i++) { swipes(0.2, EDGE); assert.equal(swipes(0.4, OK), null); }
  assert.equal(rig()(1, HELD), 'flicker');
});

test('a failed capture, a frozen camera and a slow one', () => {
  const feed = rig();
  feed(1, OK);
  assert.equal(feed(0.1, OK, { captureFailed: true }), 'capture');
  assert.equal(feed(1.2, OK, { captureFailed: true }), 'capture');
  assert.equal(feed(TUNING.linger + 0.1, OK), null);
  assert.equal(feed(1.2, OK, { fps: 0 }), 'stalled');
  assert.equal(rig()(4, OK, { fps: 8 }), 'lowFps');
  assert.equal(rig()(6, OK, { fps: 15 }), null);
});

test('online room: reconnecting, slow or silent; quiet when there is no room or no opponent', () => {
  const net = (o = {}) => ({ code: '1234', status: 'joined', peerSilence: () => 0.3, stats: { rttAvg: 60 }, ...o });
  assert.equal(rig({ net: net() })(1, OK), null);
  assert.equal(rig({ net: net({ status: 'reconnecting' }) })(1, OK), 'netDown');
  assert.equal(rig({ net: net({ stats: { rttAvg: 500 } }) })(1, OK), 'netWeak');
  assert.equal(rig({ net: net({ peerSilence: () => 3 }) })(1, OK), 'netWeak');
  assert.equal(rig({ net: net({ peerSilence: () => Infinity }) })(1, OK), null);
  assert.equal(rig({ net: net({ code: null, status: 'reconnecting' }) })(1, OK), null);
  // with the mouse only the network can be a problem
  assert.equal(rig({ camera: false })(9, GONE), null);
  assert.equal(rig({ camera: false, net: net({ status: 'reconnecting' }) })(1, OK), 'netDown');
});

test('preview: opens by itself in a game for a problem, closes after it, and C dismisses it until the next one', () => {
  const p = createCameraPreview({ kit });
  p.setInput('camera');
  p.setMode('game');
  const painted = () => {
    for (let i = 0; i < 30; i++) p.update(1 / 60, OK);
    const g = fakeG();
    p.draw(g, OK, null);
    return !!g.calls.fillRect;
  };
  assert.equal(painted(), false);
  p.setAlert(ISSUES.lost);
  assert.equal(p.visible(), true);
  assert.equal(painted(), true);
  assert.equal(p.contentRect().w, PREVIEW.alertContentW);
  p.setAlert(null);
  assert.equal(p.visible(), false);
  assert.equal(painted(), false);
  p.setAlert(ISSUES.capture);
  p.toggle();
  assert.equal(p.visible(), false);
  assert.equal(painted(), false);
  p.toggle(); // asked for: now it stays, problem or not
  p.setAlert(null);
  assert.equal(p.visible(), true);
  p.toggle();
  p.setAlert(ISSUES.lost);
  assert.equal(p.visible(), true, 'a new problem opens it again');
});

test('hand input counts camera frames', async () => {
  const queue = [{ t: 0, hands: [] }, null, { t: 0.1, hands: [] }];
  const input = createHandInput({ async start() {}, stop() {}, read: () => queue.shift() ?? null });
  await input.start();
  for (let i = 0; i < 5; i++) input.read(i / 60);
  assert.equal(input.frames(), 2);
  input.stop();
  assert.equal(input.frames(), 0);
});

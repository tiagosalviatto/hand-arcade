// Sign reading for Pedra, Papel, Tesoura (src/games/rps/sign.js) on a synthetic 3D hand seen from many angles.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readSign, fingerExtension, signEvidence } from '../src/games/rps/sign.js';
import { reduceLandmarks, createTracker } from '../src/core/tracker.js';
import { makeHand, seededRng } from './helpers.mjs';

const DEG = Math.PI / 180;
// Joint bends in degrees [knuckle, middle, tip] per finger: textbook signs and the lazy versions people really make.
const OPEN = [5, 5, 5];
const LAZY = [25, 30, 15];
const SHUT = [80, 100, 60];
const LOOSE = [55, 85, 45];
const HANDS = {
  fist: [[SHUT, SHUT, SHUT, SHUT], [LOOSE, LOOSE, LOOSE, LOOSE]],
  palm: [[OPEN, OPEN, OPEN, OPEN], [LAZY, LAZY, LAZY, LAZY]],
  victory: [[OPEN, OPEN, SHUT, SHUT], [LAZY, LAZY, LOOSE, LOOSE]],
};
const LEN = [[4, 2.5, 2], [4.5, 2.8, 2.2], [4.2, 2.6, 2.1], [3.3, 2, 1.8]].map((f) => f.map((v) => v / 100));

// 21 points in metres: x right, y down, z away from the camera; upright, palm to the lens (fingers curl to -z).
function hand3d(bends) {
  const p = new Array(21);
  p[0] = [0, 0, 0];
  for (let i = 1; i <= 4; i++) p[i] = [0.02 + 0.012 * i, -0.02 * i, -0.005 * i];
  bends.forEach((bend, f) => {
    let [x, y, z] = [0.027 - 0.018 * f, -0.09 + 0.004 * Math.abs(f - 1), 0];
    const fan = (1 - f) * 6 * DEG;
    p[5 + 4 * f] = [x, y, z];
    let a = 0;
    bend.forEach((deg, j) => {
      a += deg * DEG;
      const l = LEN[f][j];
      x += Math.sin(fan) * Math.cos(a) * l;
      y -= Math.cos(fan) * Math.cos(a) * l;
      z -= Math.sin(a) * l;
      p[6 + 4 * f + j] = [x, y, z];
    });
  });
  return p;
}

// roll: turned sideways in the image. pitch: fingers tipped towards the lens. yaw: seen from the side.
function rotate(p, roll, pitch, yaw) {
  const [cr, sr, cp, sp, cy, sy] = [roll, pitch, yaw].flatMap((d) => [Math.cos(d * DEG), Math.sin(d * DEG)]);
  return p.map(([x0, y0, z0]) => {
    const [x1, z1] = [x0 * cy + z0 * sy, -x0 * sy + z0 * cy];
    const [y2, z2] = [y0 * cp - z1 * sp, y0 * sp + z1 * cp];
    return [x1 * cr - y2 * sr, x1 * sr + y2 * cr, z2];
  });
}

const world = (p, noise = () => 0) => p.map(([x, y, z]) => ({ x: x + noise(), y: y + noise(), z: z + noise() }));
// Pinhole camera, `d` metres away, as un-mirrored 4:3 image fractions.
const image = (p, d) => p.map(([x, y, z]) => ({ x: 0.5 + (x / (d + z)) * 0.8, y: 0.6 + (y / (d + z)) * 0.8 * (4 / 3), z: 0 }));

const ROLLS = [-90, -60, -30, 0, 30, 60, 90];
const PITCHES = [-30, 0, 30, 60, 80];
const YAWS = [-60, 0, 60];

function eachView(fn) {
  for (const [sign, variants] of Object.entries(HANDS)) {
    variants.forEach((bends, v) => {
      for (const roll of ROLLS) for (const pitch of PITCHES) for (const yaw of YAWS) {
        fn(sign, rotate(hand3d(bends), roll, pitch, yaw), `${sign} v${v} roll ${roll} pitch ${pitch} yaw ${yaw}`);
      }
    });
  }
}

test('every sign is read from every angle, sideways and pointed at the camera, without a MediaPipe label', () => {
  eachView((sign, p, name) => {
    assert.equal(readSign(makeHand({ present: true, pose: 'none', world: world(p) })), sign, name);
  });
});

test('a wrong MediaPipe label does not overturn clear fingers', () => {
  for (const [sign, [bends]] of Object.entries(HANDS)) {
    for (const pose of ['fist', 'palm', 'victory', 'thumb_up', 'point']) {
      assert.equal(readSign(makeHand({ present: true, pose, world: world(hand3d(bends)) })), sign, `${sign} labelled ${pose}`);
    }
  }
});

test('4 mm of noise on every 3D point keeps at least 95% of single frames right', () => {
  const rng = seededRng(3);
  const noise = () => (rng() + rng() + rng() + rng() - 2) * Math.sqrt(3) * 0.004;
  let ok = 0;
  let n = 0;
  eachView((sign, p) => { n += 1; if (readSign(makeHand({ present: true, world: world(p, noise) })) === sign) ok += 1; });
  assert.ok(ok / n >= 0.95, `${ok}/${n}`);
});

test('without 3D points the image landmarks are used, at any roll and close to the lens', () => {
  for (const [sign, [bends]] of Object.entries(HANDS)) {
    for (const roll of ROLLS) for (const d of [0.25, 0.6]) {
      const lm = reduceLandmarks(image(rotate(hand3d(bends), roll, 15, 0), d), 'None', 'Right').landmarks;
      assert.equal(readSign(makeHand({ present: true, landmarks: lm, aspect: 4 / 3 })), sign, `${sign} roll ${roll} d ${d}`);
    }
  }
});

test('in-between hands are not a sign; no hand, a held hand and broken points are safe', () => {
  const read = (b) => readSign(makeHand({ present: true, world: world(hand3d(b)) }));
  assert.equal(read([OPEN, SHUT, SHUT, SHUT]), null, 'index only');
  assert.equal(read([OPEN, OPEN, OPEN, SHUT]), null, 'three fingers');
  assert.equal(readSign(null), null);
  assert.equal(readSign(makeHand({ present: false, pose: 'fist' })), null);
  assert.equal(signEvidence(makeHand({ present: true, held: true, pose: 'fist' })), null);
  const broken = makeHand({ present: true, pose: 'palm', world: [{ x: NaN }], landmarks: [{ x: 0, y: NaN }] });
  assert.equal(fingerExtension(broken), null);
  assert.equal(readSign(broken), 'palm');
});

test('the tracker carries the 3D points to the hand state', () => {
  const p = hand3d(HANDS.palm[0]);
  const w = world(p);
  const raw = reduceLandmarks(image(p, 0.5), 'Open_Palm', 'Right', w);
  const tracker = createTracker();
  assert.equal(tracker.update({ t: 0, hands: [raw] }).world, w);
  assert.equal(tracker.update({ t: 0.05, hands: [] }).world, w, 'kept while held, like the landmarks');
  assert.equal(tracker.update({ t: 9, hands: [] }).world, null);
});

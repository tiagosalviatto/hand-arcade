// Hand tracker: turns raw MediaPipe landmarks into smoothed, debounced HandState frames.
// Pure logic, no DOM, no clock. See CONTRACTS.md section 2.
import { emptyHand, OUTLINE_SCALE, CANVAS_ASPECT } from './handstate.js';

// Every threshold lives here. createTracker(opts) can override any key per instance;
// changing TUNING at runtime affects trackers created without that override.
export const TUNING = {
  // Fraction of the camera frame ignored on EACH side. The inner box is stretched to 0..1,
  // so the player never has to reach the frame edges.
  boxMargin: 0.15,

  // One Euro filter (position smoothing), applied per axis in normalized units.
  minCutoff: 1.5,   // Hz. Lower = steadier when the hand is slow, but more lag.
  beta: 6,          // Cutoff gain per unit/second of speed. Higher = less lag on fast moves.
  dCutoff: 1.0,     // Hz. Cutoff of the internal speed estimate.

  // Pinch hysteresis on pinchDist (thumb-index distance / hand size).
  pinchDown: 0.35,  // pinch begins when pinchDist drops below this.
  pinchUp: 0.5,     // pinch ends when pinchDist rises above this.

  // Seconds a new gesture must be seen continuously before the reported pose changes.
  poseDebounce: 0.08,

  // Seconds `present` stays true (holding the last position, velocity 0) after the last
  // frame that contained the hand.
  lostGrace: 0.25,

  // Frame-to-frame gap (seconds) above which a hand is treated as a fresh start:
  // filter reset to the raw position, velocity 0.
  maxGap: 0.25,
  jumpReset: 0.3,     // normalized; a hand that dropped out and returns farther than this restarts with velocity 0

  // Fingertip blade (`point`): a finger counts as extended when its tip is this many times farther
  // from the wrist than its middle joint; curled when below pointCurl. In between keeps the last answer.
  pointExtend: 1.25,
  pointCurl: 1.1,
  // Seconds `point.active` survives after the last frame that showed the pointing shape
  // (motion blur in a fast swipe makes single frames unreadable).
  pointGrace: 0.15,

  // Cursor (`aim`): the middle of the thumb and index tips sits above and beside the palm. Within this
  // distance of an edge (normalized) that offset fades out, so the whole screen stays reachable.
  aimEdge: 0.35,

  // Hands tracked at once.
  maxHands: 2,

  // Normalized distance within which an unlabelled hand is matched to an existing slot
  // instead of starting a new one.
  matchRadius: 0.3,
  // Extra distance charged when the handedness labels disagree: decides who is who when two hands cross.
  labelPenalty: 0.25,
};

const EPS = 1e-9;

const GESTURES = {
  Closed_Fist: 'fist',
  Open_Palm: 'palm',
  Victory: 'victory',
  Thumb_Up: 'thumb_up',
  Pointing_Up: 'point',
};

export function mapGesture(categoryName) {
  return Object.prototype.hasOwnProperty.call(GESTURES, categoryName) ? GESTURES[categoryName] : 'none';
}

const PALM_POINTS = [0, 5, 9, 13, 17];

function dist2d(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

// Aspect (width / height) assumed for the source image until a frame reports its own.
export const DEFAULT_ASPECT = 4 / 3;

// landmarks: 21 x {x,y,z} in un-mirrored image coords. Returns a RawHand.
// `landmarks` on the result: the 21 points mapped like x/y (mirrored, boxMargin stretched) but
// neither clamped nor smoothed, so the outline keeps its true shape near the frame edges.
// `world` (optional): MediaPipe's 21 x {x,y,z} in metres around the hand centre, passed through untouched.
export function reduceLandmarks(landmarks, gestureName, handedness, world) {
  let sx = 0;
  let sy = 0;
  for (const i of PALM_POINTS) {
    sx += landmarks[i].x;
    sy += landmarks[i].y;
  }
  const n = PALM_POINTS.length;
  const mirroredX = 1 - sx / n;
  const rawY = sy / n;
  const m = TUNING.boxMargin;
  const span = 1 - 2 * m;
  const x = clamp01((mirroredX - m) / span);
  const y = clamp01((rawY - m) / span);
  const size = dist2d(landmarks[0], landmarks[9]);
  const pinchDist = size > 1e-6 ? dist2d(landmarks[4], landmarks[8]) / size : 1;
  const mapped = new Array(landmarks.length);
  for (let i = 0; i < landmarks.length; i++) {
    mapped[i] = { x: ((1 - landmarks[i].x) - m) / span, y: (landmarks[i].y - m) / span };
  }
  const raw = { x, y, pinchDist, gesture: gestureName ?? 'None', handedness: handedness || '', landmarks: mapped };
  if (world) raw.world = world;
  return raw;
}

// ---- One Euro filter ----

function lowpassAlpha(cutoff, dt) {
  const tau = 1 / (2 * Math.PI * cutoff);
  return 1 / (1 + tau / dt);
}

function newFilter() {
  return { init: false, x: 0, dx: 0 };
}

// dt must be > 0.
function filterStep(f, v, dt, P) {
  if (!f.init) {
    f.init = true;
    f.x = v;
    f.dx = 0;
    return v;
  }
  const rate = (v - f.x) / dt;
  f.dx += lowpassAlpha(P.dCutoff, dt) * (rate - f.dx);
  const cutoff = P.minCutoff + P.beta * Math.abs(f.dx);
  f.x += lowpassAlpha(cutoff, dt) * (v - f.x);
  return f.x;
}

// ---- Per-hand state ----

function newSlot(id) {
  return {
    id,            // stable for as long as this hand stays tracked
    held: false,   // the previous update had no observation for this hand
    ptx: newFilter(), pty: newFilter(),
    point: { active: false, x: 0.5, y: 0.5, vx: 0, vy: 0, speed: 0 },
    aim: null, ax: newFilter(), ay: newFilter(), // smoothed cursor spot; null without landmarks
    pointSeenT: -Infinity, ext: [false, false, false, false],
    landmarks: null, // latest mapped landmarks (kept while held); null when the source has none
    world: null,     // latest 3D landmarks, same rules
    seen: false,
    handedness: '',
    fx: newFilter(), fy: newFilter(),
    x: 0.5, y: 0.5, vx: 0, vy: 0,
    lastT: 0,      // time base for dt
    lastSeenT: 0,  // time of the last frame that contained this hand
    pinch: false, pinchStart: false, pinchEnd: false, pinchDist: 1,
    pose: 'none', poseHeld: 0, candidate: 'none', candSince: 0,
  };
}

const FINGER_TIP = [8, 12, 16, 20];
const FINGER_PIP = [6, 10, 14, 18];

// Fingertip blade: index extended (middle optional) with ring and pinky curled. The blade is the index
// tip, or the midpoint of index and middle tips when both are out. Position follows the outline's
// placement rule, so the blade sits on the drawn fingertip.
function observePoint(s, t, raw, P, aspect, fresh, gap) {
  const p = s.point;
  const lm = s.landmarks;
  if (!lm) {
    // No landmarks (mouse): the whole hand is the blade.
    p.active = true; p.x = s.x; p.y = s.y; p.vx = s.vx; p.vy = s.vy; p.speed = Math.hypot(s.vx, s.vy);
    return;
  }
  const w = lm[0];
  for (let f = 0; f < 4; f++) {
    const tip = lm[FINGER_TIP[f]];
    const pip = lm[FINGER_PIP[f]];
    const dt = Math.hypot((tip.x - w.x) * aspect, tip.y - w.y);
    const dp = Math.hypot((pip.x - w.x) * aspect, pip.y - w.y);
    const r = dp > 1e-6 ? dt / dp : 0;
    if (r >= P.pointExtend) s.ext[f] = true;
    else if (r <= P.pointCurl) s.ext[f] = false;
  }
  if (s.ext[0] && !s.ext[2] && !s.ext[3]) s.pointSeenT = t;
  p.active = t - s.pointSeenT <= P.pointGrace + EPS;

  let cx = 0;
  let cy = 0;
  for (const i of PALM_POINTS) { cx += lm[i].x; cy += lm[i].y; }
  cx /= PALM_POINTS.length;
  cy /= PALM_POINTS.length;
  let tx = lm[8].x;
  let ty = lm[8].y;
  if (s.ext[1]) { tx = (tx + lm[12].x) / 2; ty = (ty + lm[12].y) / 2; }
  const rx = raw.x + (tx - cx) * aspect * OUTLINE_SCALE / CANVAS_ASPECT;
  const ry = raw.y + (ty - cy) * OUTLINE_SCALE;
  if (!Number.isFinite(rx + ry)) return; // a malformed landmark must not poison the filter
  if (fresh) {
    s.ptx = newFilter();
    s.pty = newFilter();
    p.x = filterStep(s.ptx, rx, 1, P);
    p.y = filterStep(s.pty, ry, 1, P);
    p.vx = 0; p.vy = 0;
  } else if (gap > 0) {
    const nx = filterStep(s.ptx, rx, gap, P);
    const ny = filterStep(s.pty, ry, gap, P);
    p.vx = (nx - p.x) / gap;
    p.vy = (ny - p.y) / gap;
    p.x = nx; p.y = ny;
  }
  p.speed = Math.hypot(p.vx, p.vy);
}

// Palm position `p` plus offset `o`, the offset fading out near the edge it points away from.
function reach(p, o, edge) {
  const room = o < 0 ? 1 - p : p;
  return clamp01(p + o * Math.min(1, room / edge));
}

// Cursor spot: the middle of the thumb and index tips, by the outline's placement rule. Closing the
// pinch brings both tips towards this spot, so the click lands close to where the cursor already was.
function observeAim(s, raw, P, aspect, fresh, gap) {
  const lm = s.landmarks;
  if (!lm) { s.aim = null; return; }
  let cx = 0;
  let cy = 0;
  for (const i of PALM_POINTS) { cx += lm[i].x; cy += lm[i].y; }
  const ox = ((lm[4].x + lm[8].x) / 2 - cx / PALM_POINTS.length) * aspect * OUTLINE_SCALE / CANVAS_ASPECT;
  const oy = ((lm[4].y + lm[8].y) / 2 - cy / PALM_POINTS.length) * OUTLINE_SCALE;
  if (!Number.isFinite(ox + oy)) return; // a malformed landmark must not poison the filter
  const restart = fresh || !s.aim;
  if (!restart && !(gap > 0)) return;
  if (restart) { s.ax = newFilter(); s.ay = newFilter(); }
  const dt = restart ? 1 : gap;
  s.aim = {
    x: filterStep(s.ax, reach(raw.x, ox, P.aimEdge), dt, P),
    y: filterStep(s.ay, reach(raw.y, oy, P.aimEdge), dt, P),
  };
}

function observe(s, t, raw, P, aspect) {
  const g = mapGesture(raw.gesture);
  const gap = t - s.lastT;
  // A hand that dropped out and comes back somewhere else is not a swipe: restart its motion
  // so the jump does not read as a huge velocity.
  const jumped = s.held && Math.hypot(raw.x - s.x, raw.y - s.y) > P.jumpReset;
  const fresh = !s.seen || gap > P.maxGap || jumped;
  s.held = false;

  if (fresh) {
    s.fx = newFilter();
    s.fy = newFilter();
    s.x = filterStep(s.fx, raw.x, 1, P);
    s.y = filterStep(s.fy, raw.y, 1, P);
    s.vx = 0;
    s.vy = 0;
    s.candidate = g;
    s.candSince = t;
    s.lastT = t;
  } else if (gap > 0) {
    const nx = filterStep(s.fx, raw.x, gap, P);
    const ny = filterStep(s.fy, raw.y, gap, P);
    s.vx = (nx - s.x) / gap;
    s.vy = (ny - s.y) / gap;
    s.x = nx;
    s.y = ny;
    s.lastT = t;
  } else if (gap < 0) {
    s.lastT = t; // time went backwards: resync, skip the time-based update
  }
  const advance = fresh ? 0 : Math.max(0, gap);
  s.seen = true;
  s.lastSeenT = t;
  s.landmarks = Array.isArray(raw.landmarks) && raw.landmarks.length >= 21 ? raw.landmarks : null;
  s.world = Array.isArray(raw.world) && raw.world.length >= 21 ? raw.world : null;
  if (raw.handedness) s.handedness = raw.handedness;
  observePoint(s, t, raw, P, aspect, fresh, gap);
  observeAim(s, raw, P, aspect, fresh, gap);

  // Pinch with hysteresis.
  const d = raw.pinchDist;
  s.pinchDist = d;
  s.pinchStart = false;
  s.pinchEnd = false;
  if (!s.pinch && d < P.pinchDown) {
    s.pinch = true;
    s.pinchStart = true;
  } else if (s.pinch && d > P.pinchUp) {
    s.pinch = false;
    s.pinchEnd = true;
  }

  // Pose debounce.
  if (g !== s.candidate) {
    s.candidate = g;
    s.candSince = t;
  }
  if (g !== s.pose && t - s.candSince >= P.poseDebounce - EPS) {
    s.pose = g;
    s.poseHeld = 0;
  } else {
    s.poseHeld += advance;
  }
}

// No frame contained this hand: hold the last position (velocity 0) while inside the grace.
function hold(s) {
  s.held = true;
  s.vx = 0;
  s.vy = 0;
  s.pinchStart = false;
  s.pinchEnd = false;
  s.point.vx = 0;
  s.point.vy = 0;
  s.point.speed = 0;
}

function slotView(s) {
  return {
    id: s.id,
    x: s.x, y: s.y, vx: s.vx, vy: s.vy, speed: Math.hypot(s.vx, s.vy),
    pinch: s.pinch, pose: s.pose, handedness: s.handedness,
    held: s.held, landmarks: s.landmarks,
    point: { ...s.point },
    aim: s.aim,
  };
}

export function createTracker(opts) {
  const P = Object.assign(Object.create(TUNING), opts || {});
  let slots = [];
  let lastPrimary = null;
  let nextId = 1;
  let aspect = DEFAULT_ASPECT; // last aspect reported by a frame

  function validHand(h) {
    return h && Number.isFinite(h.x) && Number.isFinite(h.y);
  }

  function match(raws) {
    const assign = new Array(raws.length).fill(null);
    const used = new Set();
    // Pass 1: the closest hand/slot pairs first. A different handedness label only adds to the distance: two
    // people playing side by side show two RIGHT hands, and the label alone would swap or merge them.
    const pairs = [];
    raws.forEach((r, i) => {
      for (const s of slots) {
        const same = !!r.handedness && s.handedness === r.handedness;
        const differ = !!r.handedness && !!s.handedness && !same;
        const d = Math.hypot(s.x - r.x, s.y - r.y);
        if (same || d <= P.matchRadius) pairs.push({ i, s, cost: d + (differ ? P.labelPenalty : 0) });
      }
    });
    pairs.sort((a, b) => a.cost - b.cost);
    for (const p of pairs) {
      if (assign[p.i] || used.has(p.s)) continue;
      assign[p.i] = p.s;
      used.add(p.s);
    }
    // Pass 2: a hand nobody claimed opens a new slot, or takes over the nearest free one when all are taken.
    raws.forEach((r, i) => {
      if (assign[i]) return;
      let s = null;
      if (slots.length < P.maxHands) {
        s = newSlot(nextId++);
        slots.push(s);
      } else {
        let bestD = Infinity;
        for (const c of slots) {
          if (used.has(c)) continue;
          const d = Math.hypot(c.x - r.x, c.y - r.y);
          if (d < bestD) { s = c; bestD = d; }
        }
      }
      assign[i] = s;
      used.add(s);
    });
    return assign;
  }

  return {
    update(rawFrame) {
      const t = rawFrame.t;
      if (Number.isFinite(rawFrame.aspect) && rawFrame.aspect > 0) aspect = rawFrame.aspect;
      const raws = (rawFrame.hands || []).filter(validHand).slice(0, P.maxHands);

      // Retire hands that have been gone longer than the grace period.
      let primaryEndedPinch = false;
      slots = slots.filter((s) => {
        if (t - s.lastSeenT <= P.lostGrace + EPS) return true;
        if (s === lastPrimary && s.pinch) primaryEndedPinch = true;
        if (s === lastPrimary) lastPrimary = null;
        return false;
      });

      const assign = match(raws);
      const observed = new Set();
      raws.forEach((r, i) => {
        observe(assign[i], t, r, P, aspect);
        observed.add(assign[i]);
      });
      for (const s of slots) if (!observed.has(s)) hold(s);

      // The primary hand is sticky: it stays primary for as long as it is tracked, whatever
      // order the recognizer lists the hands in. Only when it is gone does another take over.
      let primary = slots.includes(lastPrimary) ? lastPrimary : null;
      if (!primary) primary = raws.length > 0 ? assign[0] : slots[0] || null;
      lastPrimary = primary;

      const ordered = primary ? [primary, ...slots.filter((s) => s !== primary)] : [];
      const hands = ordered.map(slotView);

      if (!primary) {
        const e = emptyHand();
        e.t = t;
        e.aspect = aspect;
        e.pinchEnd = primaryEndedPinch;
        return e;
      }
      const v = hands[0];
      return {
        t,
        present: true,
        x: v.x, y: v.y,
        vx: v.vx, vy: v.vy, speed: v.speed,
        pinch: v.pinch,
        pinchStart: primary.pinchStart,
        pinchEnd: primary.pinchEnd || primaryEndedPinch,
        pinchDist: primary.pinchDist,
        pose: v.pose,
        poseHeld: primary.poseHeld,
        held: v.held,
        aspect,
        landmarks: v.landmarks,
        world: primary.world,
        point: v.point,
        aim: v.aim,
        hands,
      };
    },
    reset() {
      slots = [];
      lastPrimary = null;
      aspect = DEFAULT_ASPECT;
    },
  };
}

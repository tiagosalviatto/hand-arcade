// HandState: the per-frame hand snapshot every game receives. See CONTRACTS.md sections 1 and 7.

// Outline size: canvas pixels per landmark unit = H * OUTLINE_SCALE (x also times the source aspect).
// Shared by the hand outline (ui/ghost.js) and the fingertip `point` (core/tracker.js) so they agree.
export const OUTLINE_SCALE = 0.85;
export const CANVAS_ASPECT = 16 / 9;

export const POSES = ['none', 'fist', 'palm', 'victory', 'thumb_up', 'point'];

export function emptyHand() {
  return {
    t: 0,
    present: false,
    x: 0.5, y: 0.5,
    vx: 0, vy: 0, speed: 0,
    pinch: false, pinchStart: false, pinchEnd: false, pinchDist: 1,
    pose: 'none', poseHeld: 0,
    held: false, aspect: 4 / 3, landmarks: null, world: null, aim: null,
    point: { active: false, x: 0.5, y: 0.5, vx: 0, vy: 0, speed: 0 },
    hands: [],
  };
}

// Where the hand points: the middle of the thumb and index tips, or the hand itself without landmarks
// (mouse, tests). The cursor and every "is the hand over this?" check use it, so they always agree.
export function aimOf(hand) {
  return (hand && hand.aim) || hand;
}

// Build a HandState from a partial. If `present` is true and `hands` was not given,
// a single matching entry is synthesized so games that iterate `hand.hands` work.
export function makeHand(partial = {}) {
  const h = { ...emptyHand(), ...partial };
  if (partial.speed === undefined) h.speed = Math.hypot(h.vx, h.vy);
  // Without landmarks (mouse, tests) the whole hand is the blade.
  if (partial.point === undefined) h.point = { active: h.present, x: h.x, y: h.y, vx: h.vx, vy: h.vy, speed: h.speed };
  if (h.present && partial.hands === undefined) {
    h.hands = [{
      x: h.x, y: h.y, vx: h.vx, vy: h.vy, speed: h.speed,
      pinch: h.pinch, pose: h.pose, handedness: 'Right',
      id: 1, held: h.held, landmarks: h.landmarks, point: h.point, aim: h.aim,
    }];
  }
  return h;
}

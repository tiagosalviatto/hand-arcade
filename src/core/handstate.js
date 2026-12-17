// HandState: the per-frame hand snapshot every game receives. See CONTRACTS.md sections 1 and 7.

export const POSES = ['none', 'fist', 'palm', 'victory', 'thumb_up', 'point'];

export function emptyHand() {
  return {
    t: 0,
    present: false,
    x: 0.5, y: 0.5,
    vx: 0, vy: 0, speed: 0,
    pinch: false, pinchStart: false, pinchEnd: false, pinchDist: 1,
    pose: 'none', poseHeld: 0,
    held: false, aspect: 4 / 3, landmarks: null,
    hands: [],
  };
}

// Build a HandState from a partial. If `present` is true and `hands` was not given,
// a single matching entry is synthesized so games that iterate `hand.hands` work.
export function makeHand(partial = {}) {
  const h = { ...emptyHand(), ...partial };
  if (partial.speed === undefined) h.speed = Math.hypot(h.vx, h.vy);
  if (h.present && partial.hands === undefined) {
    h.hands = [{
      x: h.x, y: h.y, vx: h.vx, vy: h.vy, speed: h.speed,
      pinch: h.pinch, pose: h.pose, handedness: 'Right',
      id: 1, held: h.held, landmarks: h.landmarks,
    }];
  }
  return h;
}

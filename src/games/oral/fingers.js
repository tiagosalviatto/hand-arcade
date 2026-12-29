// Finger counting from hand landmarks (CONTRACTS.md section 7). Pure: no DOM, no clock, no randomness.
// One hand shows 0..5, two hands 0..10. A lone thumbs-up is not a number: it is the "confirm" sign.

export const FINGER_TUNING = {
  // A finger (index..pinky) is extended when its tip is this many times farther from the wrist than its
  // middle joint (same measure the tracker uses for the fingertip blade).
  extend: 1.2,
  // The thumb is out when its tip is at least this many palm lengths (wrist -> middle knuckle) away from
  // the middle knuckle. Tucked across the palm or wrapped over a fist it stays well below.
  thumbOut: 0.72,
  // Lone thumb counts as a thumbs-up when its tip is this many palm lengths above the highest knuckle.
  thumbUpRise: 0.12,
};

const TIPS = [8, 12, 16, 20];
const MIDS = [6, 10, 14, 18];
const KNUCKLES = [5, 9, 13, 17];

function dist(a, b, aspect) {
  return Math.hypot((a.x - b.x) * aspect, a.y - b.y);
}

// One hand -> { ext: [thumb, index, middle, ring, pinky], count, joinha, thumbOnly } or null without landmarks.
export function readHand(h, aspect = 4 / 3, T = FINGER_TUNING) {
  const lm = h && h.landmarks;
  if (!Array.isArray(lm) || lm.length < 21) return null;
  const wrist = lm[0];
  const palm = dist(wrist, lm[9], aspect) || 1e-6;
  const ext = [false, false, false, false, false];
  let fingers = 0;
  for (let f = 0; f < 4; f++) {
    const mid = dist(lm[MIDS[f]], wrist, aspect) || 1e-6;
    ext[f + 1] = dist(lm[TIPS[f]], wrist, aspect) / mid >= T.extend;
    if (ext[f + 1]) fingers += 1;
  }
  ext[0] = dist(lm[4], lm[9], aspect) / palm >= T.thumbOut;
  const thumbOnly = ext[0] && fingers === 0;
  let top = Infinity;
  for (let i = 0; i < 4; i++) top = Math.min(top, lm[KNUCKLES[i]].y);
  const thumbRaised = thumbOnly && (top - lm[4].y) / palm >= T.thumbUpRise;
  const joinha = h.pose === 'thumb_up' ? fingers === 0 : thumbRaised;
  return { ext, count: fingers + (ext[0] ? 1 : 0), joinha, thumbOnly };
}

// Whole HandState -> what the player is showing right now.
//   kind: 'none'    no hand, or hands without landmarks (mouse: the game falls back to the keyboard)
//         'number'  value 0..10
//         'joinha'  one thumbs-up, every other hand closed or away
//         'unclear' a lone sideways thumb: neither a number nor a confirmation
export function readInput(hand, T = FINGER_TUNING) {
  const out = { kind: 'none', value: 0, hands: [], landmarks: false };
  if (!hand || !hand.present) return out;
  const list = hand.hands && hand.hands.length ? hand.hands : [hand];
  let total = 0;
  let joinhas = 0;
  let others = 0;       // fingers shown by hands that are not a thumbs-up
  let unclear = false;
  for (let i = 0; i < list.length && i < 2; i++) {
    const r = readHand(list[i], hand.aspect || 4 / 3, T);
    if (!r) continue;
    out.landmarks = true;
    out.hands.push(r);
    total += r.count;
    if (r.joinha) joinhas += 1;
    else {
      others += r.count;
      if (r.thumbOnly) unclear = true;
    }
  }
  if (!out.landmarks) return out;
  if (joinhas > 0 && others === 0 && !unclear) { out.kind = 'joinha'; return out; }
  // A lone sideways thumb with nothing else is ambiguous; next to another hand's fingers it simply counts 1
  // (the natural "six": an open hand plus a thumb).
  if (unclear && others === 1 && joinhas === 0) { out.kind = 'unclear'; return out; }
  out.kind = 'number';
  out.value = Math.min(10, total);
  return out;
}

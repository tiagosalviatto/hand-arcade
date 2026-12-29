// Pedra, Papel, Tesoura: which sign is the hand making? Pure: no DOM, no clock, no randomness.
//
// MediaPipe's own gesture label is reliable for an upright hand facing the camera and weak for a hand held
// sideways or pointed at the lens. Here each finger is measured by how straight it is and how far its tip reaches,
// in 3D when the source gives `hand.world`: neither changes with the rotation, the size or the tilt of the hand.
// The label is only a second opinion. createSignVote() then joins the readings of the whole capture window.

export const SIGNS = ['fist', 'palm', 'victory']; // pedra, papel, tesoura

export const SIGN_TUNING = {
  bent: 0.62,        // straightness (knuckle-to-tip distance / length along the bones) at or below which a finger is closed
  straight: 0.9,     // ...and at or above which it is fully extended
  reachShut: 1.02,   // wrist-to-tip over wrist-to-middle-joint distance: closed at or below this (real photos: up to 1.03)...
  reachOpen: 1.18,   // ...and open at or above this (real photos: from 1.20)
  contrast: 1.2,     // how much closer the best sign must be than the second to give full confidence
  labelWeight: 0.3,  // share of MediaPipe's label when it names one of the three signs
  minRead: 0.25,     // confidence below which a frame reads as "no sign"
  voteTau: 0.16,     // s, memory of the vote: recent frames weigh more, so opening the hand beats the closed fist before it
  settled: 0.45,     // vote level at which a sign is decided...
  margin: 0.15,      // ...if it also leads the second one by this much
  minVote: 0.2,      // least vote accepted when the capture window runs out
};

const BASES = [5, 9, 13, 17]; // knuckle of index, middle, ring, pinky; the next three points go up to the tip
const IDEAL = { fist: [0, 0, 0, 0], palm: [1, 1, 1, 1], victory: [1, 1, 0, 0] };

function usable(p) {
  if (!Array.isArray(p) || p.length < 21) return false;
  for (let i = 0; i < 21; i++) if (!p[i] || !Number.isFinite(p[i].x) || !Number.isFinite(p[i].y)) return false;
  return true;
}

function dist(a, b, ax) {
  const dz = Number.isFinite(a.z) && Number.isFinite(b.z) ? a.z - b.z : 0;
  return Math.hypot((a.x - b.x) * ax, a.y - b.y, dz);
}

// How extended each finger is, index to pinky, 0..1. Null without usable points.
export function fingerExtension(hand, T = SIGN_TUNING) {
  const world = usable(hand.world);
  if (!world && !usable(hand.landmarks)) return null;
  const p = world ? hand.world : hand.landmarks;
  const ax = world ? 1 : hand.aspect > 0 ? hand.aspect : 4 / 3;
  return BASES.map((b) => {
    const len = dist(p[b], p[b + 1], ax) + dist(p[b + 1], p[b + 2], ax) + dist(p[b + 2], p[b + 3], ax);
    if (!(len > 1e-9)) return 0;
    const k = (dist(p[b], p[b + 3], ax) / len - T.bent) / (T.straight - T.bent);
    // A fist seen from the side can come out with fairly straight fingers, but its tips still fall back to the palm.
    const reach = dist(p[b + 3], p[0], ax) / (dist(p[b + 1], p[0], ax) || 1e-9);
    const out = (reach - T.reachShut) / (T.reachOpen - T.reachShut);
    return Math.min(1, Math.max(0, Math.min(k, out)));
  });
}

// One frame -> { fist, palm, victory }, each 0..1. Null when the hand is not being observed right now.
export function signEvidence(hand, T = SIGN_TUNING) {
  if (!hand || !hand.present || hand.held) return null;
  const out = { fist: 0, palm: 0, victory: 0 };
  const labelled = SIGNS.includes(hand.pose);
  const ext = fingerExtension(hand, T);
  if (!ext) { // mouse: the pose is all there is
    if (labelled) out[hand.pose] = 1;
    return out;
  }
  const d = SIGNS.map((s) => ext.reduce((sum, e, i) => sum + (e - IDEAL[s][i]) ** 2, 0));
  const order = [0, 1, 2].sort((a, b) => d[a] - d[b]);
  out[SIGNS[order[0]]] = Math.min(1, (d[order[1]] - d[order[0]]) / T.contrast);
  if (labelled) {
    for (const s of SIGNS) out[s] = out[s] * (1 - T.labelWeight) + (s === hand.pose ? T.labelWeight : 0);
  }
  return out;
}

function best(scores) {
  let top = SIGNS[0];
  for (const s of SIGNS) if (scores[s] > scores[top]) top = s;
  let second = 0;
  for (const s of SIGNS) if (s !== top) second = Math.max(second, scores[s]);
  return { sign: top, score: scores[top], lead: scores[top] - second };
}

// The sign shown in this frame, or null.
export function readSign(hand, T = SIGN_TUNING) {
  const e = signEvidence(hand, T);
  if (!e) return null;
  const b = best(e);
  return b.score >= T.minRead && b.lead > 0 ? b.sign : null;
}

// Joins the frames of a capture window. Frames without an observed hand (motion blur) neither add nor erase.
export function createSignVote(T = SIGN_TUNING) {
  const v = { fist: 0, palm: 0, victory: 0 };
  let now = null; // sign of the last observed frame
  return {
    reset() { v.fist = 0; v.palm = 0; v.victory = 0; now = null; },
    add(d, hand) {
      const e = d > 0 ? signEvidence(hand, T) : null;
      if (!e) return;
      const k = 1 - Math.exp(-d / T.voteTau);
      for (const s of SIGNS) v[s] += (e[s] - v[s]) * k;
      now = readSign(hand, T);
    },
    // A clear winner that the hand is still showing, else null (the hand is changing, or unreadable).
    settled() {
      const b = best(v);
      return b.score >= T.settled && b.lead >= T.margin && b.sign === now ? b.sign : null;
    },
    // The best guess when time is up, else null.
    final() {
      const b = best(v);
      return b.score >= T.minVote && b.lead > 0 ? b.sign : null;
    },
  };
}

// Two players, one hand each, in front of the same camera. Pure: no DOM, no clock, no randomness.
// Who is who comes from WHERE the hand is (left side of the mirrored picture = player 1), never from the
// recognizer's left/right label: both players use the right hand, and that label flickers on a closed fist.
import { readHand, FINGER_TUNING } from '../oral/fingers.js';

export const HAND_TUNING = {
  forget: 2.5,          // s a missing hand's place is remembered (a lone hand goes to the nearest remembered place)
  openFingers: 4,       // extended fingers (thumb included) that count as an open hand: the button is pressed
  closedFingers: 1,     // at most this many (a thumb read loosely over a fist still counts as closed)
  // Thumbs-down (leave the game): a lone thumb whose tip is this many palm lengths BELOW both the wrist and every
  // knuckle. An upright fist with a loose thumb never gets there: its wrist is the lowest point.
  thumbDown: 0.25,
  sameHand: 0.05,       // two "hands" closer than this (picture widths) are one hand detected twice
  fingers: FINGER_TUNING,
};

const PALM = [0, 5, 9, 13, 17];
const TIPS = [8, 12, 16, 20];
const MIDS = [6, 10, 14, 18];

function palmCentre(lm) {
  let x = 0;
  let y = 0;
  for (const i of PALM) { x += lm[i].x; y += lm[i].y; }
  return { x: x / PALM.length, y: y / PALM.length };
}

// How open the hand is, as one continuous number (about 0.7 for a fist, 1.4 for a stretched palm). It only
// decides who was first when both hands open inside the same camera frame.
function openness(lm, aspect) {
  const d = (a, b) => Math.hypot((a.x - b.x) * aspect, a.y - b.y);
  let s = 0;
  for (let f = 0; f < 4; f++) s += d(lm[TIPS[f]], lm[0]) / (d(lm[MIDS[f]], lm[0]) || 1e-6);
  return s / 4;
}

export function emptySeat() {
  return { present: false, held: false, x: 0.5, y: 0.5, count: 0, value: 0, open: false, closed: false, joinha: false, down: false, openness: 0, landmarks: null };
}

function readSeat(h, aspect, T) {
  const r = readHand(h, aspect, T.fingers);
  const c = palmCentre(h.landmarks);
  const seat = emptySeat();
  seat.present = true;
  seat.held = !!h.held;
  seat.x = c.x;
  seat.y = c.y;
  seat.count = r.count;
  const lm = h.landmarks;
  const palm = Math.hypot((lm[0].x - lm[9].x) * aspect, lm[0].y - lm[9].y) || 1e-6;
  seat.down = r.thumbOnly && (lm[4].y - Math.max(lm[0].y, lm[5].y, lm[9].y, lm[13].y, lm[17].y)) / palm >= T.thumbDown;
  seat.joinha = r.joinha && !seat.down;
  seat.open = r.count >= T.openFingers && r.ext[1] && r.ext[2] && r.ext[3];
  seat.closed = !r.joinha && !seat.down && r.count <= T.closedFingers && !r.ext[1] && !r.ext[2] && !r.ext[3] && !r.ext[4];
  // The answer: 1 to 4 fingers. A lone thumb is not a "1" (a fist often reads like that); four fingers is a 4
  // only without the thumb, because an open hand is the button.
  seat.value = r.thumbOnly || r.count > 4 ? 0 : r.count;
  seat.openness = openness(h.landmarks, aspect);
  seat.landmarks = h.landmarks;
  return seat;
}

// Stateful: remembers where each player's hand was, so a lone hand near the middle is not given to the other player.
export function createSeats(T = HAND_TUNING) {
  let last = [null, null];      // { x, age }
  const usable = (h) => h && Array.isArray(h.landmarks) && h.landmarks.length >= 21;

  return {
    reset() { last = [null, null]; },

    // -> { landmarks: the source has hand points at all, seats: [player 1, player 2] }
    read(dt, hand) {
      for (const l of last) if (l) l.age += dt;
      last = last.map((l) => (l && l.age <= T.forget ? l : null));
      const seats = [emptySeat(), emptySeat()];
      if (!hand || !hand.present) return { landmarks: false, seats };
      const aspect = hand.aspect || 4 / 3;
      let list = (hand.hands || []).filter(usable).slice(0, 2).map((h) => readSeat(h, aspect, T));
      if (list.length === 2 && Math.hypot(list[0].x - list[1].x, list[0].y - list[1].y) < T.sameHand) {
        list = [list[0].held ? list[1] : list[0]];
      }
      if (list.length === 2) {
        if (list[0].x > list[1].x) list.reverse();
        seats[0] = list[0];
        seats[1] = list[1];
      } else if (list.length === 1) {
        const x = list[0].x;
        let who = x < 0.5 ? 0 : 1;
        if (last[0] && last[1]) who = Math.abs(x - last[0].x) <= Math.abs(x - last[1].x) ? 0 : 1;
        seats[who] = list[0];
      }
      seats.forEach((s, i) => { if (s.present) last[i] = { x: s.x, age: 0 }; });
      return { landmarks: list.length > 0, seats };
    },
  };
}

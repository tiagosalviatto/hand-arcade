// Tracking monitor: a pure state machine that watches the primary hand and reports whether
// tracking is healthy, weak or lost, plus the auto-pause / resume countdown the shell uses.
// No DOM, no clock: time comes from dt. See CONTRACTS.md section 9.

export const TUNING = {
  // A hand whose x or y is closer than this (normalized 0..1) to a canvas edge is "weak":
  // it is about to leave the camera box.
  weakEdge: 0.04,
  // Seconds without a hand (hand.present false) before the state turns 'lost'. 0 = at once.
  // (hand.present already stays true for the tracker's lostGrace, shown as 'weak' via hand.held.)
  lostAfter: 0.0,
  // Seconds in the 'lost' state before `paused` turns on (only after a hand was seen once).
  pauseAfter: 1.0,
  // Seconds the hand must be continuously back (ok or weak) before `paused` turns off.
  resumeHold: 0.6,
  // Optional (hand) => boolean: positions where being near the edge is intended (the close button).
  edgeExempt: null,
};

export function createTrackingMonitor(opts) {
  const P = Object.assign(Object.create(TUNING), opts || {});

  let state = 'never';
  let since = 0;
  let absent = 0;       // seconds the hand has been missing
  let seen = false;     // a hand has been present at least once
  let paused = false;
  let resumeT = 0;      // seconds of the resume countdown

  function edgeWeak(hand) {
    const e = P.weakEdge;
    if (typeof P.edgeExempt === 'function' && P.edgeExempt(hand)) return false;
    return hand.x < e || hand.x > 1 - e || hand.y < e || hand.y > 1 - e;
  }

  return {
    update(dt, hand) {
      const d = Number.isFinite(dt) && dt > 0 ? dt : 0;
      const present = !!(hand && hand.present);

      let next;
      if (present) {
        seen = true;
        absent = 0;
        next = hand.held || edgeWeak(hand) ? 'weak' : 'ok';
      } else {
        absent += d;
        if (!seen) next = 'never';
        else if (absent >= P.lostAfter) next = 'lost';
        else next = state === 'lost' ? 'lost' : 'weak'; // inside lostAfter: still counts as a wobble
      }

      const prev = state;
      let justFound = false;
      let justLost = false;
      if (next !== prev) {
        justFound = (prev === 'never' || prev === 'lost') && (next === 'ok' || next === 'weak');
        justLost = (prev === 'ok' || prev === 'weak') && next === 'lost';
        state = next;
        since = 0;
      } else {
        since += d;
      }

      // Auto-pause: only after a hand has been seen; resume needs the hand continuously back.
      let resume = 0;
      if (!paused) {
        if (state === 'lost' && since >= P.pauseAfter) {
          paused = true;
          resumeT = 0;
        }
      } else if (state === 'ok' || state === 'weak') {
        resumeT += d;
        if (resumeT >= P.resumeHold) {
          paused = false;
          resumeT = 0;
        } else {
          resume = P.resumeHold > 0 ? resumeT / P.resumeHold : 1;
        }
      } else {
        resumeT = 0; // lost (or never) again: the countdown starts over
      }

      return { state, since, justFound, justLost, paused, resume };
    },

    reset() {
      state = 'never';
      since = 0;
      absent = 0;
      seen = false;
      paused = false;
      resumeT = 0;
    },
  };
}

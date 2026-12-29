// Hand input: wraps a source (camera / mouse / replay) and a tracker into one HandState reader.
import { emptyHand } from './handstate.js';
import { createTracker, TUNING } from './tracker.js';

function messageOf(e) {
  return (e && e.message) || String(e);
}

export function createHandInput(source) {
  const tracker = createTracker();
  let status = 'idle';
  let error = null;
  let state = emptyHand();
  let lastHandT = -Infinity; // time of the last raw frame that contained a hand
  let frames = 0;            // raw frames received since start

  function repeatState() {
    state = { ...state, pinchStart: false, pinchEnd: false, hands: state.hands.map((h) => ({ ...h })) };
    return state;
  }

  return {
    async start() {
      status = 'loading';
      error = null;
      try {
        await source.start();
        status = 'ready';
      } catch (e) {
        status = 'error';
        error = messageOf(e);
      }
    },

    stop() {
      try { source.stop(); } catch (e) { /* stopping must never throw */ }
      tracker.reset();
      state = emptyHand();
      lastHandT = -Infinity;
      frames = 0;
      status = 'idle';
    },

    read(tSec) {
      if (status !== 'ready') return repeatState();
      let frame = null;
      try {
        frame = source.read(tSec);
      } catch (e) {
        status = 'error';
        error = messageOf(e);
        return repeatState();
      }
      if (frame) {
        frames += 1;
        if (frame.hands && frame.hands.length > 0) lastHandT = frame.t;
        state = tracker.update(frame);
        return state;
      }
      repeatState();
      // No new frame: once the grace period has run out, let the tracker retire the hand.
      if (state.present && tSec - lastHandT > TUNING.lostGrace) {
        state = tracker.update({ t: tSec, hands: [] });
      }
      return state;
    },

    // Raw frames received so far: stands still when the camera freezes.
    frames() { return frames; },

    status() { return status; },
    error() { return error; },
  };
}

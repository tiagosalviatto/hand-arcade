// Replay source: plays back recorded rawFrames against the clock passed to read().

export function createReplaySource(frames, { loop = false } = {}) {
  const n = frames.length;
  const first = n > 0 ? frames[0].t : 0;
  const last = n > 0 ? frames[n - 1].t : 0;
  const step = n > 1 ? (last - first) / (n - 1) : 1 / 30;
  // Time from the first frame of one cycle to the first frame of the next.
  const period = Math.max((last - first) + step, 1 / 30);
  let idx = 0;
  let offset = 0;

  return {
    async start() {
      idx = 0;
      offset = 0;
    },

    stop() {},

    read(tSec) {
      if (n === 0) return null;
      let due = -1;
      for (;;) {
        while (idx < n && frames[idx].t + offset <= tSec) {
          due = idx;
          idx += 1;
        }
        if (idx >= n && loop && tSec >= first + offset + period) {
          const cycles = Math.floor((tSec - (first + offset)) / period);
          offset += cycles * period;
          idx = 0;
          continue;
        }
        break;
      }
      if (due < 0) return null;
      const f = frames[due];
      return offset === 0 ? f : { ...f, t: f.t + offset };
    },
  };
}

// Synthesized retro sound effects (WebAudio). No audio files.
// In Node, or anywhere without WebAudio, every method is a silent no-op.

export const SOUNDS = [
  'click', 'open', 'close', 'countdown', 'go', 'win', 'lose', 'draw',
  'slice', 'combo', 'miss', 'memo', 'strike', 'gameover', 'block', 'blast', 'hit', 'hurt', 'heal', 'charge',
  'hover', 'detect', 'lost', 'resume', 'whoosh', 'pop',
];

const MASTER_GAIN = 0.25;

// Each recipe schedules its notes through the helper `h`:
//   h.tone(type, f0, f1, start, dur, vol)         oscillator with a frequency sweep f0 -> f1
//   h.noise(filterType, f0, f1, start, dur, vol)  filtered noise with a cutoff sweep f0 -> f1
// Every sound ends well under 0.6 s.
const RECIPES = {
  click: (h) => h.tone('square', 1400, 900, 0, 0.04, 0.5),
  open: (h) => {
    h.tone('triangle', 500, 520, 0, 0.07, 0.6);
    h.tone('triangle', 800, 820, 0.07, 0.09, 0.6);
  },
  close: (h) => {
    h.tone('triangle', 800, 780, 0, 0.07, 0.6);
    h.tone('triangle', 450, 430, 0.07, 0.09, 0.6);
  },
  countdown: (h) => h.tone('square', 880, 880, 0, 0.14, 0.45),
  go: (h) => {
    h.tone('square', 1320, 1320, 0, 0.32, 0.4);
    h.tone('square', 1760, 1760, 0.02, 0.28, 0.2);
  },
  win: (h) => {
    [523, 659, 784, 1047].forEach((f, i) => h.tone('square', f, f, i * 0.1, i === 3 ? 0.2 : 0.1, 0.4));
  },
  lose: (h) => {
    [392, 330, 262, 196].forEach((f, i) => h.tone('sawtooth', f, f * 0.97, i * 0.12, 0.12, 0.4));
  },
  draw: (h) => {
    h.tone('triangle', 523, 523, 0, 0.12, 0.6);
    h.tone('triangle', 523, 523, 0.16, 0.14, 0.6);
  },
  slice: (h) => {
    h.noise('bandpass', 2500, 9000, 0, 0.13, 0.9);
    h.tone('square', 1800, 500, 0, 0.08, 0.15);
  },
  combo: (h) => {
    [659, 880, 1175].forEach((f, i) => h.tone('square', f, f, i * 0.07, 0.08, 0.4));
    h.tone('triangle', 2350, 2350, 0.21, 0.12, 0.3);
  },
  miss: (h) => h.tone('sawtooth', 300, 110, 0, 0.26, 0.45),
  memo: (h) => {
    h.tone('sawtooth', 90, 85, 0, 0.32, 0.6);
    h.tone('square', 96, 90, 0, 0.32, 0.3);
  },
  strike: (h) => {
    h.tone('square', 620, 600, 0, 0.14, 0.45);
    h.tone('square', 310, 290, 0.15, 0.2, 0.45);
  },
  gameover: (h) => {
    [392, 311, 262, 174].forEach((f, i) => h.tone('square', f, f * 0.98, i * 0.11, i === 3 ? 0.2 : 0.11, 0.4));
  },
  block: (h) => {
    h.tone('square', 1800, 900, 0, 0.05, 0.5);
    h.tone('triangle', 2700, 2650, 0, 0.14, 0.35);
    h.noise('bandpass', 4000, 3500, 0, 0.06, 0.5);
  },
  blast: (h) => {
    h.noise('lowpass', 2400, 150, 0, 0.45, 1);
    h.tone('sawtooth', 130, 40, 0, 0.4, 0.5);
  },
  hit: (h) => {
    h.tone('square', 220, 70, 0, 0.12, 0.6);
    h.noise('lowpass', 3000, 500, 0, 0.08, 0.5);
  },
  hurt: (h) => {
    h.tone('sawtooth', 240, 80, 0, 0.3, 0.55);
    h.noise('lowpass', 1500, 300, 0, 0.1, 0.3);
  },
  heal: (h) => {
    [523, 659, 784].forEach((f, i) => h.tone('sine', f, f, i * 0.1, 0.16, 0.5));
  },
  charge: (h) => {
    h.tone('sawtooth', 150, 900, 0, 0.5, 0.35);
    h.tone('square', 75, 450, 0, 0.5, 0.2);
  },
  // Shell sounds. `hover` fires often, so it is a tiny, very quiet tick.
  hover: (h) => h.tone('sine', 1500, 1700, 0, 0.025, 0.07),
  detect: (h) => {
    h.tone('triangle', 660, 660, 0, 0.08, 0.4);
    h.tone('triangle', 990, 990, 0.08, 0.12, 0.4);
  },
  lost: (h) => {
    h.tone('triangle', 520, 480, 0, 0.09, 0.4);
    h.tone('triangle', 330, 300, 0.09, 0.16, 0.4);
  },
  resume: (h) => {
    [440, 587, 880].forEach((f, i) => h.tone('triangle', f, f, i * 0.07, i === 2 ? 0.13 : 0.07, 0.4));
  },
  whoosh: (h) => {
    h.noise('bandpass', 400, 3000, 0, 0.22, 0.35);
    h.tone('sine', 300, 900, 0, 0.18, 0.08);
  },
  pop: (h) => {
    h.tone('sine', 900, 300, 0, 0.07, 0.5);
    h.noise('highpass', 2500, 4000, 0, 0.03, 0.15);
  },
};

function findAudioContextClass() {
  if (typeof AudioContext !== 'undefined') return AudioContext;
  if (typeof webkitAudioContext !== 'undefined') return webkitAudioContext; // eslint-disable-line no-undef
  return null;
}

export function createSfx() {
  let ac = null;
  let master = null;
  let noiseBuf = null;
  let muted = false;
  let failed = false;

  function ensure() {
    if (ac) return ac;
    if (failed) return null;
    const Ctor = findAudioContextClass();
    if (!Ctor) { failed = true; return null; }
    try {
      ac = new Ctor();
      master = ac.createGain();
      master.gain.value = muted ? 0 : MASTER_GAIN;
      master.connect(ac.destination);
    } catch (e) {
      ac = null;
      master = null;
      failed = true;
    }
    return ac;
  }

  function getNoise() {
    if (noiseBuf) return noiseBuf;
    const len = Math.floor(ac.sampleRate * 0.6);
    noiseBuf = ac.createBuffer(1, len, ac.sampleRate);
    const data = noiseBuf.getChannelData(0);
    let seed = 12345;                                  // local LCG: audio noise needs no shared rng
    for (let i = 0; i < len; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      data[i] = seed / 2147483648 - 1;
    }
    return noiseBuf;
  }

  function envelope(t0, dur, vol) {
    const gn = ac.createGain();
    gn.gain.setValueAtTime(0.0001, t0);
    gn.gain.linearRampToValueAtTime(vol, t0 + 0.004);
    gn.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    gn.connect(master);
    return gn;
  }

  function makeHelper(base) {
    return {
      tone(type, f0, f1, start, dur, vol) {
        const t0 = base + start;
        const osc = ac.createOscillator();
        osc.type = type;
        osc.frequency.setValueAtTime(f0, t0);
        if (f1 !== f0) osc.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t0 + dur);
        osc.connect(envelope(t0, dur, vol));
        osc.start(t0);
        osc.stop(t0 + dur + 0.02);
      },
      noise(filterType, f0, f1, start, dur, vol) {
        const t0 = base + start;
        const src = ac.createBufferSource();
        src.buffer = getNoise();
        const filt = ac.createBiquadFilter();
        filt.type = filterType;
        filt.Q.value = 1.2;
        filt.frequency.setValueAtTime(f0, t0);
        filt.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t0 + dur);
        src.connect(filt);
        filt.connect(envelope(t0, dur, vol));
        src.start(t0);
        src.stop(t0 + dur + 0.02);
      },
    };
  }

  function resume() {
    try {
      if (ac && ac.state === 'suspended' && typeof ac.resume === 'function') {
        const p = ac.resume();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      }
    } catch (e) { /* ignore */ }
  }

  return {
    unlock() {
      try {
        ensure();
        resume();
      } catch (e) { /* ignore */ }
    },
    setMuted(value) {
      muted = !!value;
      try {
        if (master) master.gain.value = muted ? 0 : MASTER_GAIN;
      } catch (e) { /* ignore */ }
    },
    play(name) {
      if (muted) return;
      if (!Object.prototype.hasOwnProperty.call(RECIPES, name)) return;
      try {
        if (!ensure()) return;
        resume();
        RECIPES[name](makeHelper(ac.currentTime + 0.005));
      } catch (e) { /* never throw from sound */ }
    },
  };
}

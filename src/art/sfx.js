// Synthesized retro sound effects (WebAudio). No audio files. Background music lives in music.js.
// In Node, or anywhere without WebAudio, every method is a silent no-op.

import { createMusic } from './music.js';

export const SOUNDS = [
  'click', 'open', 'close', 'countdown', 'go', 'win', 'lose', 'draw',
  'slice', 'combo', 'miss', 'memo', 'strike', 'gameover', 'block', 'blast', 'hit', 'hurt', 'heal', 'charge',
  'hover', 'detect', 'lost', 'resume', 'whoosh', 'pop',
  // Chamada Oral
  'blip', 'blip2', 'paper', 'tick', 'tock', 'lock', 'stamp', 'slam', 'ding', 'buzzer', 'alarm', 'fanfare', 'grumble',
  // Office Quizz
  'buzz1', 'buzz2', 'roll', 'beat', 'applause', 'aww', 'spot', 'jingle',
];

const MASTER_GAIN = 0.25;
const MUSIC_GAIN = 0.6;           // under the effects: a buzzer or a bell must always cut through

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
  // ---- Chamada Oral
  // the boss's voice: two mumbled syllables the view alternates while a question is written
  blip: (h) => {
    h.tone('sawtooth', 150, 118, 0, 0.055, 0.32);
    h.noise('bandpass', 700, 500, 0, 0.04, 0.12);
  },
  blip2: (h) => {
    h.tone('sawtooth', 186, 140, 0, 0.05, 0.3);
    h.noise('bandpass', 900, 600, 0, 0.035, 0.1);
  },
  paper: (h) => {
    h.noise('highpass', 1800, 6500, 0, 0.16, 0.4);
    h.noise('bandpass', 900, 2400, 0.03, 0.1, 0.25);
  },
  tick: (h) => {
    h.noise('highpass', 5000, 7000, 0, 0.018, 0.5);
    h.tone('sine', 2300, 2100, 0, 0.03, 0.22);
  },
  tock: (h) => {
    h.noise('highpass', 3500, 5000, 0, 0.02, 0.5);
    h.tone('sine', 1500, 1350, 0, 0.035, 0.26);
  },
  lock: (h) => {
    h.tone('triangle', 660, 660, 0, 0.06, 0.55);
    h.tone('triangle', 990, 990, 0.055, 0.11, 0.6);
    h.tone('sine', 1980, 1980, 0.055, 0.09, 0.12);
  },
  stamp: (h) => {
    h.tone('sine', 170, 55, 0, 0.16, 0.95);
    h.noise('lowpass', 1400, 200, 0, 0.09, 0.8);
    h.noise('highpass', 3000, 5000, 0, 0.02, 0.25);
  },
  slam: (h) => {
    h.tone('sine', 120, 38, 0, 0.3, 1.0);
    h.tone('triangle', 82, 40, 0, 0.22, 0.6);
    h.noise('lowpass', 900, 120, 0, 0.2, 0.9);
    h.noise('bandpass', 2600, 1800, 0.05, 0.12, 0.22);   // things rattling on the desk
    h.noise('bandpass', 3400, 2400, 0.13, 0.1, 0.14);
  },
  ding: (h) => {
    h.tone('sine', 2093, 2093, 0, 0.55, 0.5);
    h.tone('sine', 3136, 3136, 0, 0.4, 0.22);
    h.tone('sine', 4186, 4186, 0, 0.28, 0.14);
    h.tone('triangle', 1046, 1046, 0, 0.2, 0.18);
  },
  buzzer: (h) => {
    h.tone('sawtooth', 116, 104, 0, 0.42, 0.55);
    h.tone('square', 123, 110, 0, 0.42, 0.3);
    h.tone('sawtooth', 58, 52, 0, 0.42, 0.35);
  },
  alarm: (h) => {
    for (let i = 0; i < 9; i++) {
      h.tone('square', i % 2 ? 1568 : 1865, i % 2 ? 1568 : 1865, i * 0.055, 0.05, 0.3);
      h.noise('highpass', 6000, 8000, i * 0.055, 0.02, 0.2);
    }
  },
  fanfare: (h) => {
    [523, 659, 784, 1047, 1319].forEach((f, i) => {
      h.tone('triangle', f, f, i * 0.07, i === 4 ? 0.24 : 0.09, 0.5);
      h.tone('square', f * 2, f * 2, i * 0.07, i === 4 ? 0.2 : 0.06, 0.1);
    });
  },
  grumble: (h) => {
    h.tone('sawtooth', 96, 78, 0, 0.14, 0.45);
    h.tone('sawtooth', 88, 70, 0.15, 0.12, 0.4);
    h.tone('sawtooth', 104, 66, 0.28, 0.22, 0.5);
    h.noise('lowpass', 500, 300, 0, 0.5, 0.2);
  },
  // ---- Office Quizz
  // each player's button has its own voice: low for player 1, high for player 2
  buzz1: (h) => {
    h.tone('square', 392, 392, 0, 0.3, 0.5);
    h.tone('sawtooth', 196, 196, 0, 0.34, 0.45);
    h.noise('lowpass', 2000, 300, 0, 0.05, 0.7);
  },
  buzz2: (h) => {
    h.tone('square', 659, 659, 0, 0.13, 0.45);
    h.tone('square', 784, 784, 0.13, 0.2, 0.45);
    h.tone('sawtooth', 330, 330, 0, 0.32, 0.3);
    h.noise('lowpass', 2000, 300, 0, 0.05, 0.7);
  },
  // half a second of drum roll: the view replays it for as long as the suspense lasts
  roll: (h) => {
    for (let i = 0; i < 14; i++) h.noise('bandpass', 420, 260, i * 0.036, 0.05, i % 2 ? 0.55 : 0.75);
    h.tone('triangle', 92, 98, 0, 0.5, 0.25);
  },
  beat: (h) => {
    h.tone('sine', 96, 46, 0, 0.13, 0.9);
    h.tone('sine', 84, 42, 0.17, 0.12, 0.6);
  },
  applause: (h) => {
    for (let i = 0; i < 22; i++) {
      const f = 1300 + ((i * 577) % 1500);
      h.noise('bandpass', f, f * 0.8, (i * 0.0237) % 0.52, 0.035, 0.35 + ((i * 7) % 5) * 0.08);
    }
  },
  aww: (h) => {
    [330, 262, 392].forEach((f) => h.tone('triangle', f, f * 0.72, 0, 0.5, 0.3));
    h.noise('bandpass', 700, 450, 0, 0.45, 0.2);
  },
  spot: (h) => {
    h.tone('square', 90, 70, 0, 0.05, 0.6);
    h.noise('highpass', 2500, 4000, 0, 0.04, 0.5);
    h.tone('sine', 1200, 1180, 0.04, 0.2, 0.08);
  },
  jingle: (h) => {
    [392, 523, 659, 523, 784].forEach((f, i) => {
      h.tone('square', f, f, i * 0.09, i === 4 ? 0.2 : 0.08, 0.35);
      h.tone('triangle', f / 2, f / 2, i * 0.09, i === 4 ? 0.2 : 0.08, 0.45);
    });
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
  let music = null;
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
    // Background music: a track name (see MUSIC in music.js) or null to stop. Asking for the current one is free.
    music(name) {
      try {
        if (!name) { if (music) music.play(null); return; }
        if (!ensure()) return;
        resume();
        if (!music) {
          const bus = ac.createGain();
          bus.gain.value = MUSIC_GAIN;
          bus.connect(master);
          music = createMusic(ac, bus, getNoise());
        }
        music.play(name);
      } catch (e) { /* never throw from sound */ }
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

// Background music, synthesized like the sound effects: original tunes on a 16-step sequencer, no audio files.
// All tracks share one tempo and one clock, so changing track in the middle of a bar never stumbles.
// Notes are written a little ahead of the audio clock (LOOKAHEAD), so a slow video frame does not break the beat.

const BPM = 112;
const STEP = 60 / BPM / 4;        // a sixteenth note, s
const LOOKAHEAD = 0.3;            // s of music scheduled in advance
const TICK_MS = 60;

const hz = (midi) => 440 * Math.pow(2, (midi - 69) / 12);

// Each track draws one step: n(type, midi, steps, volume[, slideTo]) is a note, hit(kind, volume) is percussion.
// `i` is the step inside the bar (0..15), `bar` counts bars.
const SHOW_CHORDS = [[48, 64, 67, 71], [45, 64, 67, 72], [50, 65, 69, 72], [43, 65, 67, 71]];   // C, Am, Dm, G
const SHOW_TUNE = [
  [76, 0, 0, 79, 0, 0, 76, 0, 74, 0, 72, 0, 0, 0, 0, 0],
  [72, 0, 0, 76, 0, 0, 72, 0, 69, 0, 67, 0, 0, 0, 0, 0],
  [69, 0, 0, 72, 0, 0, 77, 0, 76, 0, 74, 0, 0, 0, 72, 0],
  [71, 0, 0, 74, 0, 0, 79, 0, 77, 0, 74, 0, 71, 0, 74, 0],
];
const THINK_CHORDS = [[45, 57, 60, 64], [41, 57, 60, 65], [38, 57, 62, 65], [40, 56, 59, 64]];  // Am, F, Dm, E

const TRACKS = {
  // lobby, cards and the prize: a bouncy variety-show groove
  show(i, bar, n, hit) {
    const c = SHOW_CHORDS[bar % 4];
    if ([0, 3, 6, 8, 11, 14].includes(i)) n('triangle', i === 6 || i === 14 ? c[0] + 7 : c[0], 1.7, 0.5);
    if ([2, 5, 10, 13].includes(i)) for (const m of c.slice(1)) n('square', m, 0.8, 0.055);
    const lead = SHOW_TUNE[bar % 4][i];
    if (lead && bar % 8 >= 4) { n('square', lead, 1.5, 0.085); n('triangle', lead, 1.7, 0.16); }
    if (i % 8 === 0) hit('kick', 0.6);
    if (i === 4 || i === 12) hit('clap', 0.32);
    hit('hat', i % 4 === 2 ? 0.16 : 0.07);
    if (i === 15 && bar % 4 === 3) hit('clap', 0.25);
  },
  // the question is up: a clock and a sneaky plucked line
  think(i, bar, n, hit) {
    const c = THINK_CHORDS[bar % 4];
    if (i % 8 === 0) n('triangle', c[0], 3, 0.5);
    if (i === 14) n('triangle', c[0] + 7, 1.4, 0.32);
    if (i % 2 === 0) n('triangle', c[1 + ((i / 2) % 3)] + 12, 1, i % 4 ? 0.12 : 0.17);
    if (i % 4 === 0) hit('wood', i % 8 ? 0.16 : 0.24);
    if (i % 8 === 4) hit('hat', 0.1);
  },
  // somebody has the turn: the same harmony on a racing heartbeat
  tense(i, bar, n, hit) {
    const c = THINK_CHORDS[bar % 4];
    if (i % 2 === 0) n('sawtooth', c[0], 0.9, 0.13);
    if (i % 2 === 0) n('triangle', c[0], 1, 0.36);
    if (i % 4 === 0) hit('kick', 0.6);
    if (i % 4 === 2) hit('hat', 0.15);
    if (i === 0 || i === 6) n('square', c[3] + 12, 1.2, 0.06);
    if (i === 8 || i === 14) n('square', c[3] + 13, 1.2, 0.06);
  },
};

export const MUSIC = Object.keys(TRACKS);

// ac: an AudioContext (or OfflineAudioContext), out: the node to play into, noise: an AudioBuffer of white noise.
export function createMusic(ac, out, noise) {
  let track = null;
  let bus = null;               // gain of the current track: a new one per change, so old tails fade by themselves
  let crowd = null;             // the audience talking in the background
  let step = 0;
  let nextT = 0;
  let timer = null;

  function envelope(t, dur, vol) {
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    g.connect(bus);
    return g;
  }
  function noiseHit(t, type, freq, dur, vol) {
    const src = ac.createBufferSource();
    src.buffer = noise;
    const f = ac.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, t);
    src.connect(f);
    f.connect(envelope(t, dur, vol));
    src.start(t);
    src.stop(t + dur + 0.02);
  }
  function tone(t, type, f0, f1, dur, vol) {
    const o = ac.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    o.connect(envelope(t, dur, vol));
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  function writeStep(t) {
    const n = (type, midi, steps, vol) => tone(t, type, hz(midi), hz(midi), steps * STEP, vol);
    const hit = (kind, vol) => {
      if (kind === 'kick') tone(t, 'sine', 130, 42, 0.16, vol);
      else if (kind === 'clap') noiseHit(t, 'bandpass', 1700, 0.11, vol);
      else if (kind === 'wood') tone(t, 'sine', 1150, 900, 0.045, vol);
      else noiseHit(t, 'highpass', 7000, 0.04, vol);
    };
    TRACKS[track](step % 16, Math.floor(step / 16), n, hit);
  }

  // Writes every step that falls before `until` (seconds of the audio clock).
  function schedule(until) {
    if (!track) return;
    // the page slept (hidden tab): skip what was missed instead of playing it all at once
    if (nextT < ac.currentTime) nextT = ac.currentTime + 0.02;
    while (nextT < until) { writeStep(nextT); nextT += STEP; step += 1; }
  }

  function fadeOut(node, seconds) {
    if (!node) return;
    const t = ac.currentTime;
    node.gain.setValueAtTime(node.gain.value, t);
    node.gain.linearRampToValueAtTime(0.0001, t + seconds);
  }

  function openCrowd() {
    if (crowd) return;
    const gain = ac.createGain();
    gain.gain.setValueAtTime(0.0001, ac.currentTime);
    gain.gain.linearRampToValueAtTime(1, ac.currentTime + 1.2);
    gain.connect(out);
    // three bands of slowly swelling noise at the pitch of voices read as people chatting far away
    const nodes = [[420, 0.11, 0.31], [680, 0.08, 0.47], [1050, 0.045, 0.73]].map(([freq, vol, rate], k) => {
      const src = ac.createBufferSource();
      src.buffer = noise;
      src.loop = true;
      const f = ac.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.setValueAtTime(freq, ac.currentTime);
      f.Q.value = 2.5;
      const v = ac.createGain();
      v.gain.value = vol;
      const lfo = ac.createOscillator();
      const depth = ac.createGain();
      lfo.frequency.setValueAtTime(rate * 4, ac.currentTime);
      depth.gain.value = vol * 0.5;
      lfo.connect(depth);
      depth.connect(v.gain);
      src.connect(f);
      f.connect(v);
      v.connect(gain);
      src.start(ac.currentTime + k * 0.01);
      lfo.start();
      return [src, lfo];
    }).flat();
    crowd = { gain, nodes };
  }

  return {
    // name: one of MUSIC, or null to stop.
    play(name) {
      const next = Object.prototype.hasOwnProperty.call(TRACKS, name) ? name : null;
      if (next === track) return;
      fadeOut(bus, next ? 0.25 : 0.4);
      const fresh = !track;
      track = next;
      if (!track) {
        bus = null;
        if (timer !== null) { clearInterval(timer); timer = null; }
        if (crowd) {
          fadeOut(crowd.gain, 0.5);
          for (const o of crowd.nodes) o.stop(ac.currentTime + 0.6);
          crowd = null;
        }
        return;
      }
      bus = ac.createGain();
      bus.gain.setValueAtTime(1, ac.currentTime);
      bus.connect(out);
      if (fresh) { step = 0; nextT = ac.currentTime + 0.05; openCrowd(); }
      schedule(ac.currentTime + LOOKAHEAD);
      if (timer === null && typeof setInterval === 'function') {
        timer = setInterval(() => schedule(ac.currentTime + LOOKAHEAD), TICK_MS);
        if (timer && typeof timer.unref === 'function') timer.unref();   // Node: never keeps a test alive
      }
    },
    schedule,
    get track() { return track; },
  };
}

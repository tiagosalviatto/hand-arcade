import test from 'node:test';
import assert from 'node:assert/strict';
import { SPRITES, draw } from '../src/art/sprites.js';
import { SOUNDS, createSfx } from '../src/art/sfx.js';
import { MUSIC, createMusic } from '../src/art/music.js';
import { fakeG } from './helpers.mjs';

const EXPECTED_SPRITES = [
  'floppy', 'crt', 'mouse', 'pager', 'stapler', 'cdrom', 'keyboard', 'mug', 'memo', 'warning',
  'hand_rock', 'hand_paper', 'hand_scissors', 'pc_tower',
  'printer', 'printer_angry', 'printer_open', 'paper_ball', 'toner_blast', 'shield', 'shockwave', 'coffee', 'heart',
  'icon_rps', 'icon_duel', 'icon_slice', 'icon_versus', 'icon_oral', 'icon_quiz', 'icon_close',
];

const EXPECTED_SOUNDS = [
  'click', 'open', 'close', 'countdown', 'go', 'win', 'lose', 'draw',
  'slice', 'combo', 'miss', 'memo', 'strike', 'gameover', 'block', 'blast', 'hit', 'hurt', 'heal', 'charge',
  'hover', 'detect', 'lost', 'resume', 'whoosh', 'pop',
  'blip', 'blip2', 'paper', 'tick', 'tock', 'lock', 'stamp', 'slam', 'ding', 'buzzer', 'alarm', 'fanfare', 'grumble',
  'buzz1', 'buzz2', 'roll', 'beat', 'applause', 'aww', 'spot', 'jingle',
];

function balanced(g) {
  return (g.calls.save || 0) === (g.calls.restore || 0);
}

test('SPRITES is exactly the contract list, no duplicates', () => {
  assert.equal(EXPECTED_SPRITES.length, 30);
  assert.equal(new Set(SPRITES).size, SPRITES.length);
  assert.deepEqual([...SPRITES].sort(), [...EXPECTED_SPRITES].sort());
});

test('SOUNDS is exactly the contract list, no duplicates', () => {
  assert.equal(EXPECTED_SOUNDS.length, 47);
  assert.equal(new Set(SOUNDS).size, SOUNDS.length);
  assert.deepEqual([...SOUNDS].sort(), [...EXPECTED_SOUNDS].sort());
});

for (const name of EXPECTED_SPRITES) {
  test(`sprite "${name}" draws without throwing and balances save/restore`, () => {
    const variants = [
      undefined,
      {},
      { rot: 0.7, alpha: 0.5 },
      { half: 'left' },
      { half: 'right' },
      { rot: -1.2, alpha: 0.3, half: 'left' },
    ];
    for (const opts of variants) {
      const g = fakeG();
      assert.doesNotThrow(() => draw(g, name, 300, 200, 110, opts));
      assert.ok((g.calls.save || 0) >= 1, 'uses save()');
      assert.ok(balanced(g), `save=${g.calls.save} restore=${g.calls.restore} opts=${JSON.stringify(opts)}`);
      const g2 = fakeG();
      assert.doesNotThrow(() => draw(g2, name, 640, 360, 200, opts));
      assert.ok(balanced(g2));
    }
  });
}

test('unknown sprite name draws a placeholder, does not throw, balances save/restore', () => {
  const g = fakeG();
  assert.doesNotThrow(() => draw(g, 'does_not_exist', 10, 10, 100));
  assert.doesNotThrow(() => draw(g, undefined, 10, 10, 100, { rot: 1, half: 'left' }));
  assert.doesNotThrow(() => draw(g, 'toString', 10, 10, 100));
  assert.ok(balanced(g));
  assert.ok((g.calls.fillRect || 0) >= 3);
});

test('createSfx in Node: every method is a silent no-op', () => {
  assert.equal(typeof AudioContext, 'undefined');
  const sfx = createSfx();
  assert.equal(typeof sfx.play, 'function');
  assert.equal(typeof sfx.setMuted, 'function');
  assert.equal(typeof sfx.unlock, 'function');
  assert.doesNotThrow(() => sfx.unlock());
  for (const name of EXPECTED_SOUNDS) assert.doesNotThrow(() => sfx.play(name));
  assert.doesNotThrow(() => sfx.play('unknown'));
  assert.doesNotThrow(() => sfx.play(undefined));
  assert.doesNotThrow(() => sfx.setMuted(true));
  assert.doesNotThrow(() => sfx.play('click'));
  assert.doesNotThrow(() => sfx.setMuted(false));
});

// A minimal fake WebAudio, to check that each recipe schedules something and stays short.
function installFakeAudio() {
  const log = { oscillators: 0, noises: 0, maxStop: 0, starts: 0 };
  const param = () => ({
    value: 0,
    setValueAtTime() {},
    linearRampToValueAtTime() {},
    exponentialRampToValueAtTime() {},
  });
  class FakeAudioContext {
    constructor() { this.currentTime = 0; this.sampleRate = 8000; this.state = 'running'; this.destination = {}; }
    resume() { return Promise.resolve(); }
    createGain() { return { gain: param(), connect() {} }; }
    createOscillator() {
      log.oscillators++;
      return {
        type: 'sine', frequency: param(), connect() {},
        start() { log.starts++; },
        stop(t) { log.maxStop = Math.max(log.maxStop, t); },
      };
    }
    createBufferSource() {
      log.noises++;
      return {
        buffer: null, connect() {},
        start() { log.starts++; },
        stop(t) { log.maxStop = Math.max(log.maxStop, t); },
      };
    }
    createBiquadFilter() { return { type: 'lowpass', frequency: param(), Q: { value: 1 }, connect() {} }; }
    createBuffer(ch, len) { const d = new Float32Array(len); return { getChannelData: () => d }; }
  }
  globalThis.AudioContext = FakeAudioContext;
  return log;
}

test('with a fake WebAudio: every sound schedules audio, ends under 0.6 s, mute silences', () => {
  const log = installFakeAudio();
  try {
    for (const name of EXPECTED_SOUNDS) {
      const sfx = createSfx();
      sfx.unlock();
      const before = log.starts;
      log.maxStop = 0;
      sfx.play(name);
      assert.ok(log.starts > before, `${name} schedules at least one source`);
      assert.ok(log.maxStop < 0.6, `${name} ends at ${log.maxStop}s`);
    }
    const sfx = createSfx();
    sfx.setMuted(true);
    const before = log.starts;
    sfx.play('click');
    assert.equal(log.starts, before, 'muted play schedules nothing');
    sfx.setMuted(false);
    sfx.play('click');
    assert.ok(log.starts > before);
    const n = log.starts;
    sfx.play('unknown');
    assert.equal(log.starts, n);
  } finally {
    delete globalThis.AudioContext;
  }
});

test('music: every track writes notes, changing and stopping never throws, a sleep does not pile up', () => {
  const log = installFakeAudio();
  try {
    const ac = new globalThis.AudioContext();
    for (const name of MUSIC) {
      const m = createMusic(ac, ac.createGain(), ac.createBuffer(1, 8, 8000));
      m.play(name);
      const before = log.starts;
      m.schedule(ac.currentTime + 4);
      assert.ok(log.starts - before > 20, name);
      ac.currentTime += 600;
      const slept = log.starts;
      m.schedule(ac.currentTime + 0.3);
      assert.ok(log.starts - slept < 40, 'missed bars are skipped');
      m.play('nope');
      assert.equal(m.track, null);
    }
    const sfx = createSfx();
    for (const n of [null, 'show', 'think', 'tense', 'tense', null]) assert.doesNotThrow(() => sfx.music(n));
  } finally {
    delete globalThis.AudioContext;
  }
});

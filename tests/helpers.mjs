// Shared test helpers. Owned by the orchestrator; do not edit.
import { makeHand, emptyHand } from '../src/core/handstate.js';

export { makeHand, emptyHand };

// Deterministic rng (mulberry32).
export function seededRng(seed = 1) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// rng that returns the given values in order, then repeats the last one.
export function fixedRng(values) {
  let i = 0;
  return () => values[Math.min(i++, values.length - 1)];
}

// A stand-in for CanvasRenderingContext2D: every method is a counted no-op,
// every property can be set. `g.calls` counts method calls by name.
export function fakeG() {
  const calls = {};
  const store = { calls };
  const gradient = { addColorStop() {} };
  return new Proxy(store, {
    get(target, prop) {
      if (prop in target) return target[prop];
      if (typeof prop === 'symbol') return undefined;
      return (...args) => {
        calls[prop] = (calls[prop] || 0) + 1;
        if (prop === 'measureText') return { width: String(args[0] ?? '').length * 8 };
        if (prop === 'createLinearGradient' || prop === 'createRadialGradient') return gradient;
        return undefined;
      };
    },
    set(target, prop, value) { target[prop] = value; return true; },
  });
}

// Fallback kit used when the real src/ui/kit.js is not passed in. Same button geometry
// is NOT guaranteed; tests that click end-screen buttons should pass the real kit, or
// use `ctx.kit.forceAction('again' | 'exit')` on this fake.
export function fakeKit() {
  let forced = null;
  return {
    PAL: { desk: '#008080', face: '#c0c0c0', light: '#fff', shadow: '#808080', dark: '#000',
      title: '#000080', titleText: '#fff', text: '#000', red: '#c00000', green: '#008000',
      yellow: '#ffff00', blue: '#0000c0' },
    FONT: 'sans-serif',
    text() {}, panel() {}, bar() {}, button() {}, endScreen() {},
    hit(hand, x, y, w, h) {
      if (!hand || !hand.present) return false;
      const px = hand.x * 1280, py = hand.y * 720;
      return px >= x && px <= x + w && py >= y && py <= y + h;
    },
    endScreenAction() { const a = forced; forced = null; return a; },
    forceAction(action) { forced = action; },
  };
}

// No-op FX engine (CONTRACTS.md section 8). `fx.log` records the calls made by a game.
export function fakeFx() {
  const log = [];
  const rec = (name) => (...args) => { log.push([name, ...args]); };
  return {
    log,
    update() {}, burst: rec('burst'), ring: rec('ring'), flash: rec('flash'), shake: rec('shake'),
    hitStop: rec('hitStop'), floatText: rec('floatText'),
    timeScale() { return 1; }, offset() { return { x: 0, y: 0 }; },
    begin() {}, end() {}, draw() {}, drawOverlay() {}, clear() {}, count() { return 0; }, setReducedMotion() {},
  };
}

// Game context for tests. ctx.log records sfx plays, art draws and exits.
export function fakeCtx(opts = {}) {
  const log = { sfx: [], art: [], exits: 0 };
  return {
    W: 1280, H: 720,
    rng: opts.rng || seededRng(opts.seed ?? 1),
    sfx: { play(name) { log.sfx.push(name); } },
    art: opts.art || { draw(g, name) { log.art.push(name); } },
    kit: opts.kit || fakeKit(),
    fx: opts.fx || fakeFx(),
    ghost: { draw() {}, poseHand() { return []; }, placeHand() { return []; }, layer: null },
    exit() { log.exits += 1; },
    log,
  };
}

// Advance a game by `seconds`, calling update at `fps` with the hand returned by handAt(t)
// (or a fixed HandState). Returns the last hand used.
export function run(game, seconds, handAt = emptyHand(), fps = 60) {
  const dt = 1 / fps;
  const steps = Math.round(seconds * fps);
  let hand = emptyHand();
  for (let i = 0; i < steps; i++) {
    hand = typeof handAt === 'function' ? handAt(i * dt, i) : handAt;
    game.update(dt, hand);
  }
  return hand;
}

// Step until predicate(game.state) is true, or fail after maxSeconds.
export function runUntil(game, predicate, handAt = emptyHand(), maxSeconds = 120, fps = 60) {
  const dt = 1 / fps;
  const max = Math.round(maxSeconds * fps);
  for (let i = 0; i < max; i++) {
    if (predicate(game.state)) return i * dt;
    const hand = typeof handAt === 'function' ? handAt(i * dt, i, game.state) : handAt;
    game.update(dt, hand);
  }
  if (predicate(game.state)) return maxSeconds;
  throw new Error(`runUntil: condition not reached in ${maxSeconds}s; state=${JSON.stringify(game.state)}`);
}

# Hand Arcade — Contracts

This file is the single source of truth for how modules talk to each other.
**Agents may not edit this file.** If a contract is wrong or missing something, stop and report it.

## Ground rules (all code)

- Plain JavaScript ES modules. No build step, no npm packages, no frameworks.
- Every file under `src/` must be **importable in Node** (`node --check` and `import`):
  no DOM/`window`/`document`/`navigator`/`localStorage`/`AudioContext` access at module top level.
  Touch those only inside functions, guarded (`typeof document !== 'undefined'`).
- Game logic never reads the clock (`Date.now`, `performance.now`) or `Math.random`.
  Time comes from `dt`; randomness comes from `ctx.rng()`.
- Logical canvas is always **1280 x 720** (`ctx.W`, `ctx.H`). All game coordinates are in these pixels.
- All on-screen text is Brazilian Portuguese. Code, comments and identifiers are English.
- Write only the files your task owns. Never edit another task's files.
- Tests: `node --test "tests/*.test.mjs"` must pass (run from the project root; Node 24).
  To run one file: `node --test tests/<name>.test.mjs`. Tests use only `node:test` and `node:assert`.

## File ownership

| Path | Owner |
|---|---|
| `CONTRACTS.md`, `SPEC.md`, `package.json`, `src/core/handstate.js`, `src/games/index.js`, `src/games/stub.js`, `tests/helpers.mjs`, `tests/contract.test.mjs` | Orchestrator |
| `src/core/hand.js`, `src/core/tracker.js`, `src/core/sources/*.js`, `tests/hand.test.mjs`, `tests/fixtures/hand-*.json` | Hand engine |
| `index.html`, `css/*`, `src/main.js`, `src/ui/*`, `tests/shell.test.mjs` | UI shell |
| `src/art/*`, `tools/gallery.html`, `tests/art.test.mjs` | Art and sound |
| `src/games/rps.js`, `tests/rps.test.mjs` | Game: RPS |
| `src/games/duel.js`, `tests/duel.test.mjs` | Game: Duel |
| `src/games/slice.js`, `tests/slice.test.mjs` | Game: Slicing |

## 1. HandState (what games receive every frame)

Defined in `src/core/handstate.js` (`emptyHand()`, `makeHand(partial)`, `POSES`).

```js
{
  t: 0,               // seconds since input start
  present: false,     // a hand is tracked (stays true ~0.25 s after loss)
  x: 0.5, y: 0.5,     // primary hand, normalized 0..1 over the game canvas.
                      // Mirrored: moving your hand to YOUR right increases x. y grows downward.
  vx: 0, vy: 0,       // normalized units per second
  speed: 0,           // hypot(vx, vy)
  pinch: false,       // thumb+index pinch held (hysteresis applied)
  pinchStart: false,  // true only on the frame the pinch began
  pinchEnd: false,    // true only on the frame the pinch ended
  pinchDist: 1,       // thumb-index distance / hand size (smaller = closer)
  pose: 'none',       // debounced: 'none' | 'fist' | 'palm' | 'victory' | 'thumb_up' | 'point'
  poseHeld: 0,        // seconds the current pose has been held continuously
  hands: []           // 0..2 entries, primary first, each:
                      // { id, x, y, vx, vy, speed, pinch, pose, handedness: 'Left'|'Right'|'' }
                      // id is stable while that hand stays tracked. The primary hand is sticky: it
                      // stays hands[0] until it is lost, whatever order the recognizer reports.
}
```

To get pixels: `px = hand.x * ctx.W`, `py = hand.y * ctx.H`.

## 2. Hand engine (`src/core/`)

```js
// src/core/tracker.js  — pure, no DOM, Node-testable
export const TUNING = { /* every threshold lives here, documented */ };
export function reduceLandmarks(landmarks, gestureName, handedness) -> RawHand
   // landmarks: 21 x {x,y,z} from MediaPipe (un-mirrored image coords)
   // RawHand: { x, y, pinchDist, gesture, handedness }  (x already mirrored, 0..1)
export function mapGesture(categoryName) -> pose
   // 'Closed_Fist'->'fist', 'Open_Palm'->'palm', 'Victory'->'victory',
   // 'Thumb_Up'->'thumb_up', 'Pointing_Up'->'point', anything else -> 'none'
export function createTracker(opts?) -> { update(rawFrame) -> HandState, reset() }
   // rawFrame: { t: seconds, hands: RawHand[] }   (gesture is a MediaPipe category name)

// src/core/sources/*.js — each source: { start(): Promise<void>, stop(), read(tSec) -> rawFrame | null }
//   read() returns null when there is no NEW frame since the last call.
// camera.js  export function createCameraSource(opts?)   // MediaPipe Gesture Recognizer, numHands 2
// mouse.js   export function createMouseSource(targetElement)
//              mouse position = hand position, left button = pinch,
//              keys: 1 fist, 2 palm, 3 victory, 4 thumb_up, 5 point, 0 none. Hand "present" while pointer is over target.
// replay.js  export function createReplaySource(frames, { loop? })   // frames: rawFrame[]

// src/core/hand.js
export function createHandInput(source) -> {
  start(): Promise<void>, stop(),
  read(tSec) -> HandState,      // always returns a HandState; repeats last state (edges cleared) if no new frame
  status() -> 'idle' | 'loading' | 'ready' | 'error',
  error() -> string | null
}
```

MediaPipe (camera source only, loaded inside `start()` with dynamic `import()`):

- Module: `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.35/vision_bundle.mjs`
- WASM: `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.35/wasm`
- Model: `https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task`
- `GestureRecognizer.createFromOptions(fileset, { baseOptions: { modelAssetPath, delegate: 'GPU' }, runningMode: 'VIDEO', numHands: 2 })`
- Per frame: `recognizer.recognizeForVideo(video, performance.now())` -> `{ landmarks, gestures, handednesses }`

## 3. Game interface (`src/games/<id>.js`)

```js
export const meta = { id: 'rps', title: 'Pedra, Papel, Tesoura', icon: 'icon_rps' };
export function createGame(ctx) -> {
  start(),              // (re)initialize and begin
  update(dt, hand),     // dt in seconds (clamped by the shell to <= 0.05), hand is a HandState
  draw(g),              // g is a CanvasRenderingContext2D sized ctx.W x ctx.H; draw the full frame
  stop(),               // release anything held; safe to call twice
  get state()           // plain serializable snapshot; MUST contain `phase` (string). See SPEC.md
}
```

`ctx` passed to `createGame`:

```js
{
  W: 1280, H: 720,
  rng(),                 // 0 <= n < 1, seeded in tests
  sfx: { play(name) },   // see sound names below; unknown names are ignored, never throw
  art: { draw(g, name, x, y, size, opts?) },   // see sprite names below
  kit,                   // the UI kit module (section 4)
  exit()                 // ask the shell to return to the desktop
}
```

Rules for games:

- A game ends in `phase === 'over'`. While over it shows `kit.endScreen(...)` and reacts to
  `kit.endScreenAction(...)`: `'again'` -> restart (same as `start()`), `'exit'` -> `ctx.exit()`.
- The shell draws the hand cursor and the close button on top; games do not draw a cursor.
- Each game keeps its own Portuguese strings in its own file.
- Every tunable number is a named constant in a `TUNING` object exported from the game file.

## 4. UI kit (`src/ui/kit.js`) — Windows-95 look, canvas drawing helpers

```js
export const PAL = { desk:'#008080', face:'#c0c0c0', light:'#ffffff', shadow:'#808080', dark:'#000000',
                     title:'#000080', titleText:'#ffffff', text:'#000000',
                     red:'#c00000', green:'#008000', yellow:'#ffff00', blue:'#0000c0' };
export const FONT = '"MS Sans Serif","Microsoft Sans Serif",Tahoma,Arial,sans-serif';
export function text(g, str, x, y, opts?)      // opts: { size=24, color=PAL.text, align='left', bold=false, baseline='alphabetic' }
export function panel(g, x, y, w, h, opts?)    // bevelled grey box; opts: { title?, sunken=false }. Title bar is 30 px high.
export function bar(g, x, y, w, h, frac, opts?)   // sunken track + fill; frac 0..1; opts: { color=PAL.title, label? }
export function button(g, x, y, w, h, label, opts?)   // opts: { hot=false, pressed=false }
export function hit(hand, x, y, w, h) -> boolean       // hand.present && its pixel position is inside the rect
export function endScreen(g, ctx, hand, { title, lines })   // centered dialog + buttons "Jogar de novo" and "Sair"
export function endScreenAction(ctx, hand) -> 'again' | 'exit' | null   // non-null only on hand.pinchStart over a button
```

## 5. Art and sound (`src/art/`)

```js
// src/art/sprites.js
export const SPRITES = [ /* every name below */ ];
export function draw(g, name, x, y, size, opts?)
   // Draws the sprite centered at (x,y) fitting a size x size box. Pixel-art, drawn with canvas calls only.
   // opts: { rot=0 (radians), alpha=1, half: undefined|'left'|'right' }  (half clips to that half — used by slicing)
   // Unknown name: draw a magenta placeholder square, never throw.

// src/art/sfx.js
export const SOUNDS = [ /* every name below */ ];
export function createSfx() -> { play(name), setMuted(bool), unlock() }
   // WebAudio synthesis only. Lazy AudioContext creation. In Node / without WebAudio: all methods are no-ops.
```

Sprite names (exact):

- Slicing items: `floppy`, `crt`, `mouse`, `pager`, `stapler`, `cdrom`, `keyboard`, `mug`; hazard: `memo`; strike marker: `warning`
- RPS: `hand_rock`, `hand_paper`, `hand_scissors`, `pc_tower`
- Duel: `printer`, `printer_angry`, `printer_open`, `paper_ball`, `toner_blast`, `shield`, `shockwave`, `coffee`, `heart`
- Icons: `icon_rps`, `icon_duel`, `icon_slice`, `icon_close`

Sound names (exact): `click`, `open`, `close`, `countdown`, `go`, `win`, `lose`, `draw`,
`slice`, `combo`, `miss`, `memo`, `strike`, `gameover`, `block`, `blast`, `hit`, `hurt`, `heal`, `charge`

## 6. Shell (`index.html`, `src/main.js`, `src/ui/`)

- `index.html` holds `<canvas id="game" width="1280" height="720">`, scaled by CSS to fit the window (letterboxed).
- URL parameter `?input=camera` (default) | `mouse`. `?game=<id>` opens that game directly.
- Desktop menu lists `GAMES` from `src/games/index.js`. Hover an icon with the hand and pinch to open it.
- While a game runs: close button (top-right corner, 72x72 px hit area reaching the screen edges). Hover + pinch closes the game -> desktop.
- Loop: `requestAnimationFrame` -> `hand = input.read(t)` -> `game.update(dt, hand)` -> `game.draw(g)` -> cursor on top.
- If the camera or MediaPipe fails, show a dialog with the error and a button to continue with the mouse.
- `src/ui/lifecycle.js` (pure, Node-testable): `createLifecycle({ games, makeCtx })` ->
  `{ open(id), close(), current(), update(dt, hand), draw(g) }`. `open` calls `createGame(ctx)` then `start()`;
  `close` calls `stop()`. `ctx.exit()` triggers `close()`.

---

# Contracts v2 — UX revamp, stage 1 (hand outline, shell, effects)

Everything above still holds. v2 only ADDS. The three games are NOT touched in stage 1 and must keep
working unchanged (all existing tests keep passing).

## v2 file ownership (stage 1)

| Path | Owner |
|---|---|
| `CONTRACTS.md`, `src/core/handstate.js`, `tests/helpers.mjs`, `tests/contract.test.mjs` | Orchestrator |
| `src/fx/fx.js`, `tests/fx.test.mjs`, `src/art/sfx.js`, `tests/art.test.mjs` | FX + audio |
| `src/ui/ghost.js`, `src/ui/tracking.js`, `src/core/tracker.js`, `src/core/hand.js`, `src/core/sources/*.js`, `tests/ghost.test.mjs`, `tests/tracking.test.mjs`, `tests/hand.test.mjs` | Hand outline |
| `index.html`, `css/*`, `src/main.js`, `src/ui/desktop.js`, `src/ui/cursor.js`, `src/ui/lifecycle.js`, `src/ui/kit.js`, `tests/shell.test.mjs` | Shell v2 |

`proposta/mock/*.js` are the APPROVED visual prototypes. They are the visual reference: port from them,
never import them from `src/`, never edit them.

## 7. HandState v2 (added fields)

```js
{
  ...v1 fields,
  held: false,        // present, but the latest frame had no observation of the primary hand (inside lostGrace)
  aspect: 4 / 3,      // width/height of the source image the landmarks came from
  landmarks: null,    // primary hand: 21 x {x, y}, or null when the source has no landmarks (mouse)
  hands: [ { ...v1 fields, held, landmarks } ]
}
```

Landmark coordinates use the SAME mapping as `x`/`y` (mirrored, boxMargin stretched) but are NOT clamped
and NOT smoothed: `lx = ((1 - lm.x) - m) / (1 - 2m)`, `ly = (lm.y - m) / (1 - 2m)`. MediaPipe index order
(0 wrist, 4 thumb tip, 8 index tip, 12 middle tip, 16 ring tip, 20 pinky tip).

- `RawHand` gains optional `landmarks` (already mapped as above). `reduceLandmarks` fills it.
- `rawFrame` gains optional `aspect`. The camera source sets it from `video.videoWidth / video.videoHeight`.
- While a hand is held (no observation) its last landmarks are kept.
- `emptyHand()` / `makeHand()` include the new fields (done by the orchestrator).

## 8. FX engine (`src/fx/fx.js`) — pure, Node-testable, no DOM, no clock, no Math.random

```js
export const TUNING = { maxParticles: 600, shakeMax: 18, shakeDecay: 1.6, hitStopMax: 0.12, /* ... documented */ };
export const ease = { linear, inQuad, outQuad, inOutQuad, outCubic, inCubic, inOutCubic, outBack, outElastic, outBounce };  // (k 0..1) -> number
export function spring(state, target, dt, { stiffness = 170, damping = 22 } = {})   // state {x, v}, mutated and returned; stable for dt <= 0.05
export function createFx({ rng, reducedMotion = false } = {}) -> {
  update(dt),                 // REAL dt. Advances everything. Particles/rings/texts do not move while a hit-stop is running.
  burst(x, y, opts?),         // opts: { count=12, colors=['#fff'], speed=[120,360], angle=0, spread=Math.PI*2,
                              //         life=[0.3,0.7], size=[3,7], gravity=900, drag=1.5, shape='square'|'circle'|'spark'|'paper',
                              //         spin=0, blend='normal'|'add' }
  ring(x, y, opts?),          // expanding ring: { r0=8, r1=90, life=0.35, color='#fff', width=4 }
  flash(color = '#fff', alpha = 0.6, life = 0.15),     // full-screen flash, drawn by drawOverlay
  shake(trauma),              // adds 0..1 (clamped to 1). Offset = shakeMax * trauma^2 * noise. Decays linearly.
  hitStop(seconds),           // clamped to TUNING.hitStopMax; overlapping calls take the max, never add up
  floatText(x, y, str, opts?),// { color='#fff', size=28, life=0.8, rise=60 }
  timeScale(),                // 0 while a hit-stop is running, else 1. The shell multiplies the GAME dt by this.
  offset(),                   // { x, y } current shake offset in px
  begin(g), end(g),           // g.save()+translate(offset) / g.restore(). Wrap the world drawing.
  draw(g),                    // particles, rings, float texts (call between begin/end, after the world)
  drawOverlay(g, W, H),       // flashes (call after end)
  clear(), count(),           // count() = live particles
  setReducedMotion(bool)
}
```

Rules: never exceed `maxParticles` (oldest are recycled); no allocation per particle per frame (pool);
`reducedMotion` => no shake, no hit-stop, particle counts halved, flash alpha capped at 0.25.
Unknown `shape`/`blend` values fall back to the default, never throw. Drawing uses only Canvas 2D calls
that `fakeG()` accepts.

New sounds added to `SOUNDS` (same synthesis rules as v1): `hover`, `detect`, `lost`, `resume`, `whoosh`, `pop`.

## 9. Hand outline (`src/ui/ghost.js`) and tracking monitor (`src/ui/tracking.js`)

Visual reference: `proposta/mock/ghost.js` (`drawHandGhost`, `syntheticHand`, `placeHand`, `GHOST_STATES`).

```js
// src/ui/ghost.js — importable in Node; any offscreen canvas is created lazily and guarded.
//   With a context that cannot do offscreen compositing (fakeG, no document) it draws directly and never throws.
export const GHOST = { ok: {...}, weak: {...}, lost: {...} };          // colour/alpha per tracking state
export function poseHand(pose, t = 0) -> 21 x {x, y}                 // synthetic hand in a unit box, for 'none'|'fist'|'palm'|'victory'|'thumb_up'|'point'|'pinch'
export function placeHand(points, cx, cy, size, { mirror = false, rot = 0 } = {}) -> 21 x {x, y} in px
export function drawHandGhost(g, pts, opts?)                         // pts in px. opts: { state='ok', alpha=1, glow=true, color?, highlight?: string[] (finger names), lineWidth? }
export function createGhostLayer({ W = 1280, H = 720 } = {}) -> {
  update(dt, hand),          // smooths the 21 points, runs the show/hide fade
  show(seconds = 1.5),       // force it visible for a while (detection, reconnection, a game asking for it)
  setMode(mode),             // 'auto' (default: visible on first detection, on reconnection, while tracking is weak/lost,
                             //          and after show(); otherwise faded out) | 'always' | 'off'
  draw(g, hand, { state = 'ok', alpha = 1 } = {}),
  points(),                  // current smoothed 21 px points or null
  visible()                  // current fade 0..1
}
```

Placement rule (so outline and cursor always agree): take the landmark palm centre (mean of 0,5,9,13,17),
and draw each point at `px = hand.x*W + (lx - cx) * hand.aspect * S`, `py = hand.y*H + (ly - cy) * S`,
with `S = H * GHOST scale constant` (correct proportions: the source image is 4:3, the canvas 16:9).
When `hand.landmarks` is null (mouse), use `poseHand(hand.pinch ? 'pinch' : hand.pose)` placed at the hand position.
After a hand is lost the outline stays at its last points in the `lost` style and fades.

```js
// src/ui/tracking.js — pure
export const TUNING = { weakEdge: 0.04, lostAfter: 0.0, pauseAfter: 1.0, resumeHold: 0.6 /* documented */ };
export function createTrackingMonitor(opts?) -> {
  update(dt, hand) -> {
    state: 'never' | 'ok' | 'weak' | 'lost',   // never: no hand seen since start. weak: hand.held, or hand within weakEdge of a canvas edge
    since,                 // seconds in the current state
    justFound, justLost,   // true only on the transition frame (never->ok counts as justFound)
    paused,                // true once lost for pauseAfter; stays true until the hand has been ok/weak for resumeHold
    resume                 // 0..1 progress of the resumeHold countdown while paused and a hand is back, else 0
  },
  reset()
}
```

## 10. Shell v2 (`src/main.js`, `src/ui/*`, `index.html`, `css/*`)

Visual reference: `proposta/mock/desktop.js` (`frame(g, t)`), approved as is. Selection is **pinch only** (no dwell).

- One shared `fx = createFx({ rng: Math.random, reducedMotion })`, one `ghost = createGhostLayer()`, one tracking monitor.
- `reducedMotion` = `?motion=reduced` or `matchMedia('(prefers-reduced-motion: reduce)')`.
- Frame order: read hand -> monitor.update -> `fx.update(dt)` -> game/desktop update with `dt * fx.timeScale()`
  (skipped entirely while `paused` and a game is open) -> `fx.begin` -> world draw -> `fx.draw` -> `fx.end`
  -> `fx.drawOverlay` -> ghost -> pause overlay -> cursor.
- Auto-pause: while a game is open and the monitor says `paused`, the game is not updated; a dim overlay shows
  "Mostre a mão para continuar", the outline target, and the resume countdown. The close button still works after resume only.
- Desktop: animated wallpaper, icons with hover lift / magnet highlight, window-open transition when a game starts,
  taskbar tray widget with a mini outline + status text (`Mão detectada` / `Rastreio fraco` / `Sem mão`),
  first-detection sequence, pinch burst on the cursor, toast messages. Sounds: `hover`, `detect`, `lost`, `resume`, `whoosh`, `pop`.
- Game `ctx` gains `fx` and `ghost: { draw: drawHandGhost, poseHand, placeHand, layer }` (used by the games in stage 2).
- `createDesktop({ games, art, kit, sfx, fx })` keeps `update(dt, hand) -> id | null` and `draw(g, clockText, extra?)`;
  `iconRects(count)` stays exported. `CLOSE_RECT` unchanged. `createLifecycle` API unchanged.
- Everything still importable in Node; the shell tests run with `fakeG()`.

### v2 notes added after the stage 1 review

- `createTrackingMonitor({ edgeExempt })`: optional `(hand) => boolean`; where it returns true the edge rule does not make the state `weak` (the shell exempts the close button).
- Ghost layer: a gap shorter than 0.15 s without observation is a dropped camera frame, not a reconnection, and does not show the outline.
- `desktop.update(dt, hand, tracking?)`, `createDesktop({ ..., ghost? })` returns `{ update, draw, enter, hovered, opening }`; `createCursor({ fx }?)` returns `{ update(dt, hand, tracking, hot), draw(g, hand) }`.
- After an auto-pause the shell hides the `poseHeld` accumulated during the pause from the game, and calls `fx.clear()` whenever a game opens or closes.

---

# Contracts v3 — UX revamp, stage 2 (the three games)

Everything above still holds. Game RULES (SPEC.md: phases, scoring, timings, `state` shape, TUNING names,
required tests) do not change, except the slicing input in section 11. What changes is how the games look and feel.

## v3 file ownership

| Path | Owner |
|---|---|
| `CONTRACTS.md`, `SPEC.md`, `src/core/*`, `src/ui/*`, `src/fx/*`, `src/art/*`, `src/main.js`, `tests/helpers.mjs`, every test not listed below | Orchestrator (frozen for agents) |
| `src/games/rps.js`, `src/games/rps/*.js` (optional helpers), `tests/rps.test.mjs` | Game: RPS v2 |
| `src/games/duel.js`, `src/games/duel/*.js`, `tests/duel.test.mjs` | Game: Duel v2 |
| `src/games/slice.js`, `src/games/slice/*.js`, `tests/slice.test.mjs` | Game: Slicing v2 |

Visual reference, APPROVED by the user: `proposta/mock/rps.js`, `proposta/mock/duel.js`, `proposta/mock/slice.js`
(`frame(g, t)` is a scripted timeline of the target look). Port the look into real state-driven code. Never import
`proposta/` from `src/`, never edit it. No new sounds or sprites in shared files: use the existing `SOUNDS`
(26 names in `src/art/sfx.js`) and draw any new art with canvas calls inside your own files.

## 11. HandState v3: fingertip blade

```js
hand.point           // primary hand; also on every hands[i].point
  = { active, x, y, vx, vy, speed }
```

- `active`: index finger extended (middle finger optional) with ring and pinky curled. Survives 0.15 s of unreadable frames.
- `x, y`: the blade position, normalized like `hand.x/y` (may slightly leave 0..1): the index fingertip, or the midpoint of
  index and middle tips when both are out. It sits on the fingertip of the drawn hand outline. Smoothed; `speed` in units/s.
- Sources without landmarks (mouse; `makeHand()` in tests): `active` is true whenever the hand is present and
  the blade is the hand position itself.

**Slicing rule change (replaces "for every tracked hand ... when its speed >= 1.2" in SPEC.md section 3):** a hand cuts only
while `hands[i].point.active`; the tested segment runs between successive `point.x/y` positions of that hand (keyed by hand
`id`), and the speed that must reach `TUNING.sliceSpeed` is `point.speed`. A hand that is not pointing (open palm, fist)
never cuts, however fast. The segment chain of a hand is broken whenever its `point.active` turns off. The blade trail
is drawn at the blade position. The game must teach the gesture on screen (short Portuguese hint + the hand outline with
index/middle highlighted) and show clearly whether the blade is armed.

## 12. What games get in v2/v3 (`ctx`)

- `ctx.fx` — the shared FX engine (section 8). The shell already calls `fx.update`, wraps the game draw in
  `fx.begin/end` (screen shake) and draws particles/rings/float texts after the game's `draw`, then flashes. Games only
  CALL `burst / ring / flash / shake / hitStop / floatText`. Positions are canvas px. In tests `ctx.fx` is `fakeFx()` (records calls).
  During a hit-stop the shell passes `dt = 0` to `update`: handle `dt === 0` without dividing by it.
- `ctx.ghost = { draw: drawHandGhost(g, pts, opts), poseHand(pose, t), placeHand(points, cx, cy, size, opts), layer }`.
  `layer` is the shell's live outline layer (null in tests: always guard). A game that draws the player's hand itself
  may call `layer.setMode('off')` in `start()` and MUST restore `layer.setMode('auto')` in `stop()`.
  To draw the player's real hand in a panel: take `hand.landmarks` (21 points, see section 7), fit them into the panel
  keeping proportions (x offsets times `hand.aspect`), and call `ctx.ghost.draw`. When `hand.landmarks` is null use
  `ctx.ghost.poseHand(hand.pose)` + `placeHand`.
- The shell auto-pauses the game when the hand is lost (no `update` calls); games need no pause logic.
- All motion derives from accumulated `dt` inside the game (no clock). Easing/springs: import `ease`, `spring` from `src/fx/fx.js`.
- Reduced motion is handled inside `fx`; game-drawn full-screen flashes must go through `fx.flash` so the cap applies.
- 60 fps: no per-frame allocation in hot loops where avoidable; cache gradients/offscreen art; no `shadowBlur` on large shapes.
- Everything must run against `fakeG()` (never read properties back from `g`; it returns functions for unknown props).

## v4 — spell duel prototype

| Path | Owner |
|---|---|
| `src/games/spell.js`, `src/games/spell/*.js`, `tests/spell.test.mjs` | Game: Spell duel (SPEC.md section 4) |
| `tools/calibra.html`, `tools/calibra.js` | Calibration tool |

`meta = { id: 'spell', title: 'Duelo de Feitiços', icon: 'icon_duel' }`. The game may import (read-only) `src/games/duel/printer.js`
and `src/fx/fx.js` (`ease`, `spring`). Everything else as in contracts v3 section 12.

## v5 — tutorials, slicing v3, old duel retired

`duel` is retired: `GAMES = [rps, spell, slice]`; the printer rig now lives in `src/games/spell/printer.js`.

| Path | Owner |
|---|---|
| `src/games/rps.js`, `src/games/rps/*.js`, `tests/rps.test.mjs` | RPS tutorial (SPEC.md section 5.1) |
| `src/games/slice.js`, `src/games/slice/*.js`, `tests/slice.test.mjs` | Slicing v3 + tutorial (SPEC.md sections 5.1 and 5.2) |

`src/games/spell.js` and `src/games/spell/*` are the reference for how a tutorial phase and its "Pular" button are built.
`tests/review.test.mjs` and `tests/contract.test.mjs` are frozen: if one of them breaks because of the new tutorial phase or physics,
report it precisely instead of editing it.

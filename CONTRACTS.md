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
  aim: null,          // { x, y } smoothed middle of thumb and index tips; null without landmarks (mouse).
                      // Read it through aimOf(hand) (core/handstate.js): the cursor and kit.hit use it.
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
  world: null,        // primary hand: 21 x {x, y, z} in metres (MediaPipe worldLandmarks, not mirrored), or null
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

---

# Contracts v6: spell duel stages (three villains) and a faster ward

Goal: the printer is stage 1 of 3. Two more villains, each with ONE new move the player has to learn, for
players who already beat the printer easily. Also: the ward is quicker to raise and to rebuild.

Files prepared by the orchestrator and shared by everyone (read them first): `src/games/spell/villains.js`
(villain data), `src/games/spell/rigs/index.js` (`RIGS`, `rigFor(id)`), `src/games/spell/layout.js`
(`SELECT_TITLE`, `STAGE_CARDS`), `src/games/spell/text.js` (new TEXT keys: `outcomes.repaired`,
`outcomes.repairStopped`, `stage`, `stageOf`, `selectTitle`, `selectHint`, `locked`, `lockedHint`, `unlocked`,
`next`, `retry`, `again`).

## 13. Rules (owner: rules agent; files `src/games/spell.js`, `src/games/spell/villains.js` tuning only,
`src/ui/kit.js` endScreen label only, `tests/spell.test.mjs`, `tools/spell-bots.mjs`)

### 13.1 Stages
- `stage` 0..2 indexes `VILLAINS`. Effective tuning of a fight: `T = { ...TUNING, ...villain.tuning }`, rebuilt
  in `resetFight()` (TUNING may be mutated by tools before a fight). ALL rule code reads `T`, never `TUNING`,
  after that. Pure helpers get an optional last parameter `tuning = TUNING`: `moodFor(hp, tuning)`,
  `idleGapFor(hp, tuning)`, `aiWeights(mood, charge, wardCooling, tuning)`.
- `unlocked` (0..2) = highest stage the player may pick. Winning stage n (< 2) sets `unlocked = max(unlocked, n+1)`.
  Persistence: `ctx.storage` if present (`{ get(key) -> string|null, set(key, string) }`), else
  `globalThis.localStorage` ONLY when `typeof window !== 'undefined'`, always inside try/catch; key
  `'hand-arcade:spell:unlocked'`. In Node tests there is no storage: `unlocked` starts at 0.
- Flow. `start()`: tutorial first if not done (unchanged). Then, if `unlocked > 0`: phase `'select'`, else
  stage 0 and the intro exactly as today (existing tests keep passing).
  `'select'`: `hand.pinchStart` inside `STAGE_CARDS[i]` with `i <= unlocked` -> stage i, click sound, intro.
  A pinch on a locked card plays `'miss'` and does nothing else.
- End screen (kit.endScreen gains an optional `againLabel`, default `'Jogar de novo'`, nothing else changes):
  - won, stage < 2: text `villain.win`, button `TEXT.next`; "again" -> next stage, straight to its intro.
  - won, stage 2: text `villain.win`, button `TEXT.again`; "again" -> `'select'`.
  - lost: text `villain.lose`, button `TEXT.retry`; "again" -> the same stage, straight to its intro.
  Player HP, coffees, charge, ward: full reset at every fight (resetFight as today).
- Test/tool entry point: `game.startStage(n)` = skip tutorial and select, reset, begin the intro of stage n
  (does not change `unlocked`).

### 13.2 New villain moves (printerState gains `'burst'` and `'repair'`)
- `burst` (Rajada): wind-up `T.burstWindup` (the tell), then `T.burstCount` sparks, `T.burstGap` apart, each a
  normal printer spark (`kind: 'spark'`, `T.printerSparkDamage`, `T.printerFlight`). Not interruptible (like a
  spark). After the last one: idle. Events: `printerAction { action: 'burst' }`, then the usual `launch`.
- `repair` (Reparo): lasts `T.repairTime`; when it completes the villain heals `T.repairHeal` (capped at
  `T.printerHp`), event `printerRepair { heal, hp }`, then idle. ANY hit that deals damage during it
  interrupts it: no heal, stun (`T.printerStun`), event `printerRepairInterrupted {}` (and the usual
  `printerHit`). Only picked when `printerHp <= T.printerHp - T.repairHeal` and fewer than `T.repairMax`
  repairs were STARTED this fight. The villain has no ward while repairing.
- Weights tables gain `burst` and `repair` (missing or 0 = never). `ACTION_ORDER` becomes
  `['gather', 'spark', 'ward', 'blast', 'burst', 'repair']`: with both at 0 the rng consumption and every pick
  are identical to today (the printer must behave exactly as before, same seeds same fights).
- New base TUNING keys (starting values, tune with the bots): `burstWindup 1.1, burstGap 0.6, burstCount 2,
  repairTime 2.4, repairHeal 4, repairMax 3`.
- Villains: stage 1 printer = today's numbers, no burst, no repair. Stage 2 monitor: more HP, shorter idle
  gaps, slightly shorter tells, has `burst`. Stage 3 server: most HP, has `burst` and `repair`, reads the
  player more often. Tells must stay readable by a human: no wind-up below 0.8 s, `printerFlight` >= 0.8,
  `repairTime` >= 2.0.

### 13.3 Faster ward
- A per-sign commit hold: `TUNING.wardSignHold = 0.06` (the ward commits after 0.06 s of continuous `ward`
  reading; every other sign keeps `signHold` 0.2). Tutorial holds are unchanged.
- `wardBreakCooldown 3.0 -> 2.2`, `wardRegen 0.5 -> 0.7`.

### 13.4 Snapshot / state / events (what the view receives)
- `snapshot()` adds: `stage`, `stageCount` (3), `unlocked`, `villain` (the VILLAINS entry), `tuning` (the
  effective T), `printerMaxHp` (= T.printerHp), `burstLeft` (sparks still to fire), `repairsLeft`,
  `againLabel` (string for the end screen). `phase` may be `'select'`. `mood` uses the effective tuning.
- `state` adds `stage` and `villain` (the id). Nothing is removed.
- New events: `stage { stage, villain }` (emitted by resetFight when a fight is set up), `unlocked { stage }`,
  `printerRepair`, `printerRepairInterrupted`; `over` gains `{ stage, last }`.

### 13.5 Balance targets (tools/spell-bots.mjs, `--stage=N`, 100 seeds; bots learn to ward a burst tell and to
cast at a repairing villain)
| row | stage 1 | stage 2 | stage 3 |
|---|---|---|---|
| human anticipating, switch 1.1 s | 62-80% | 38-55% | 18-35% |
| human anticipating, switch 0.8 s | >= 80% | 58-78% | 38-60% |
| ideal bot | >= 90% | >= 85% | >= 75% |
| idle, turtle, spark-spam, undefended charging | <= 5% | <= 5% | <= 5% |
Median fight of the 1.1 s human: 40-90 s on every stage. Stage 3 must be harder than stage 2 on every human row.

## 14. Rigs (owners: one agent per file; `src/games/spell/rigs/monitor.js`, `src/games/spell/rigs/server.js`)
- `export function drawMonitor(g, x, y, size, pose)` / `drawServer(...)`: same signature, same pose object and
  same local box as `drawPrinter` (read `src/games/spell/printer.js` top to bottom first; reuse
  `printer-util.js`): local x -48..48, y -52..48, feet on y = 48, `size` maps 100 local units, squash keeps
  volume and pivots on the feet, `rot` about the feet. All 11 `EXPRESSIONS` must look different, with
  cross-fade (`prevExpr`, `mix`). Honour: `squash, shakeX, shakeY, rot, tint, glowColor, glow, eyeLook, eyeOpen,
  lcd, sweat, smoke, t, feed` (`feed` 0..1 = attack about to leave: the emitter opens/glows). `tray` is ignored.
  Two optional extra pose fields, 0..1, default 0: `burst` (burst tell) and `repair` (repair progress).
- The villain's projectiles start at local (-11, 15) (screen MOUTH): the emitter/mouth must be there.
- Same rules as the printer rig: pure canvas 2D, importable in Node, no clock, no `Math.random` (not even in a
  comment: a source scan test forbids the string), no allocation of arrays/objects per frame beyond what
  printer.js does, never throws on a missing or partial pose, always balances save/restore.
- Look: retro 90s office, beige plastic, black 3 px outlines, same palette family as the printer.

## 15. View (owner: view agent; `src/games/spell/view.js`, `scene.js`, `hud.js`, new `tests/spell-view.test.mjs`)
- Draw the villain with `rigFor(snap.villain.id)`. Every printer-side number comes from
  `snap.tuning` (fall back to the creation-time TUNING when a snapshot has none): HP bar length and mood marks,
  intro time, etc. HUD name = `snap.villain.name`; HUD portrait = the rig itself drawn small, not the sprite.
- Intro: popup `snap.villain.intro`, the LCD types `snap.villain.word`, plus a "Fase N de 3" line.
- New states: `'burst'` (a tell that is clearly NOT a single spark: pose.burst, different colour/shake) and
  `'repair'` (pose.repair, green glow; `printerRepair` -> floatText `+N` and TEXT.outcomes.repaired,
  `printerRepairInterrupted` -> TEXT.outcomes.repairStopped). The fight screen still never names a sign.
- Phase `'select'`: title TEXT.selectTitle, one card per villain on `STAGE_CARDS` (rig, "Fase N", title;
  locked cards dimmed with TEXT.locked / TEXT.lockedHint; hot state under the hand), hint TEXT.selectHint.
- `unlocked` event: popup TEXT.unlocked. The player's shield reaches full size in about 0.06 s.
- Unknown events and snapshots without the new fields must not throw.

---

# Contracts v7: Duelo Online (PvP spell duel, two players, 4-digit room code)

A new game, id `versus`, title `Duelo Online`, registered after `spell`. Two humans duel with the four signs of
the spell duel. Transport: Supabase Realtime broadcast (same approach as the author's other game: a tiny
Phoenix-protocol client, no dependency). The HOST (who created the room) runs the simulation; the GUEST sends
its committed sign and draws what the host sends. Video never leaves the machine: only signs cross the network.

## 16. Net (`src/net/realtime.js`, test `tests/net.test.mjs`)
`export function createRealtime(config, env = {})` -> one object (one room at a time). `config` =
`src/config.js` (`supabaseUrl`, `supabaseAnonKey`, `channelPrefix`). `env` injects everything impure so tests
run in Node: `{ WebSocket, now() (ms, monotonic), setTimeout, clearTimeout, setInterval, clearInterval,
random(n) (-> n random integers, default crypto.getRandomValues), storage (sessionStorage-like or null),
doc (document-like or null, for visibilitychange) }`, each defaulting to the browser global when present.
Port of the reference client (given to the agent) with these changes: ES module, no globals, no DOM debug line,
topic `'realtime:' + channelPrefix + code`, codes are 4 digits `0000`-`9999`.
API (all the reference has): `configured` (getter), `connect(code) -> Promise`, `close()`, `send(event, payload)
-> boolean`, `on(event, fn) -> unsubscribe`, `onStatus(fn) -> unsubscribe`, `setPeer(id, nonce)`, `isForMe(p)`,
`peerSilence()` (seconds), `newCode()`, `isCode(s)`, getters `status` (`idle|connecting|joined|reconnecting|
closed`), `code`, `stats` (`rtt`, `rttAvg` in ms or null, ...), `clientId`, `pageNonce`. Every payload carries
`_f` (client id) and `_n` (page nonce); ping/pong are handled inside.

## 17. Rules (`src/games/versus/rules.js`, test `tests/versus-rules.test.mjs`) : pure, no drawing, no network
- `export const TUNING` (PvP numbers) and `export function createSignTracker(tuning = TUNING)` ->
  `{ update(dt, hand) -> committedSign, reset(), get committed(), get read(), get readTime() }`: the sign commit
  logic of `src/games/spell.js` `trackSign` (per-sign hold: `wardSignHold` for ward, `signHold` otherwise;
  `signDropGrace`), using `readSign` imported from `../spell.js`. Signs: `'none'|'gather'|'cast'|'ward'|'mend'`.
- `export function createDuel(tuning = TUNING)` -> `{ reset(), step(dt, signA, signB), snapshot(), restore(snap),
  drainEvents() }`. Two symmetric fighters, index 0 and 1. `step` takes each fighter's COMMITTED sign for this
  step. Fully deterministic, no rng at all. `snapshot()` is a plain JSON-serialisable object, COMPACT (it
  crosses the network 10 times a second) and complete: `restore(snapshot())` on another instance followed by the
  same steps gives identical snapshots (tested).
- Snapshot shape: `{ t (fight clock), over, winner (0 | 1 | -1 draw | null), f: [F, F], shots: [...] }` with
  `F = { hp, charge, coffees, sign (committed), act ('free'|'windup'|'recover'|'stun'), actT, actTotal, lvl
  (wind-up level), gather (0..1 progress), mend (0..1), ward (up?), wardFor, stam, broken, brokenT }` and
  shot `{ id, o (owner 0|1), k ('spark'|'spell'), lvl, dmg, left, total }`. Numbers rounded to 3 decimals.
- Events (`drainEvents()` returns and clears `[{ e, p (fighter index it is about), ...data }]`): `launch`,
  `windup`, `charge`, `hit` (`dmg`, `hp`, `canceled`, `brokeWard`), `wardUp`, `wardDown`, `block`, `perfect`,
  `wardBroken` (`byBlast`), `wardReady`, `mend`, `over` (`winner`).
- Rules = the player side of the spell duel made symmetric (read `stepPlayer`, `resolveOnPlayer`, `hurtPlayer`,
  `doCast` in `src/games/spell.js` and keep their semantics: gather with grace, cast edge, spark with no charge,
  spell with wind-up, being hit loses charge and cancels a wind-up, ward stamina / break / cooldown, perfect
  ward = +1 charge and `reflectDamage` to the attacker (a reflect cannot be blocked), level >= 2 spell breaks a
  non-perfect ward and deals damage minus `wardBreakReduction`, coffee with mendGrace). Differences, because a
  human cannot react to a shot in flight (a sign switch takes about 1.1 s) and the opponent's visible hand is
  the only tell: a spark also has a wind-up (`sparkWindup`), and flights are long.
- Starting TUNING (the agent may adjust after bot fights, and must report): `hp 8, maxCharge 3, coffees 1,
  signHold 0.2, wardSignHold 0.06, signDropGrace 0.15, gatherTime 1.2, gatherGrace 2.5, sparkWindup 0.6,
  sparkDamage 1, sparkRecover 0.8, castWindup 0.9, spellDamage [2, 3, 5], spellRecover 1.0, flightTime 0.9,
  wardStamina 3.0, wardDrain 1, wardRegen 0.7, wardBreakCooldown 2.2, perfectWindow 0.9, reflectDamage 1,
  wardBreakLevel 2, wardBreakReduction 1, mendTime 1.5, mendGrace 0.6, hitStun 0.5, matchTime 120`.
  At `matchTime` the fight ends: more HP wins, equal HP = draw (`winner -1`). Both at 0 HP in one step = draw.
- The test file also holds simple scripted bots (aggressor, turtle, balanced) with a ~1.1 s switch delay to
  check: no strategy wins by doing nothing; pure turtle does not beat a balanced player; mirror matches are
  symmetric (swapping the seats swaps the result).

## 18. Session + game (`src/games/versus.js`, `src/games/versus/session.js`, test `tests/versus.test.mjs`)
- `src/games/versus.js`: `export const meta = { id: 'versus', title: 'Duelo Online', icon: 'icon_versus' }`,
  `createGame(ctx)` with the usual interface (`start, update(dt, hand), draw(g), stop, state`, plus `info`).
  It uses `ctx.net` (an object with the section 16 API; `main.js` creates it from `src/config.js`). Without
  `ctx.net`, or when `ctx.net.configured` is false, the game shows TEXT.offline and only "Sair" works.
  Time only from `dt`; never the clock, never randomness (room codes come from `ctx.net.newCode()`).
- Phases (`state.phase`): `'menu'` (buttons Criar sala / Entrar / ? help) -> `'creating'` (host: finding a free
  code) -> `'waiting'` (host: code on screen) | `'join'` (guest: pinch keypad 0-9, apagar, 4 digits then
  auto-connect) -> `'joining'` -> `'ready'` (paired: 3 s countdown) -> `'fight'` -> `'over'` (Revanche / Sair;
  a rematch starts when BOTH asked) ; `'lost'` (peer silent > `lostAfter` 5 s or socket closed: message + Voltar
  ao menu); `'help'` only from the menu. A "Voltar" button exists in creating / waiting / join / joining.
  `stop()` says `bye` and closes the net.
- Free-code check (host, phase `'creating'`): connect to a random code, send `probe`, wait `probeTime` 1.2 s;
  any host already in that room answers `taken` (addressed with `to`/`tn`); on `taken` close and try another
  code (max 5 tries, then TEXT.busy). After the wait the room is ours: phase `'waiting'`, and we answer later
  probes with `taken`.
- Wire protocol (events of `net.send`; `PROTO = 1` in every hello/welcome; mismatched -> `ver`, both show
  TEXT.version):
  - guest -> `hello { v }` every 1.5 s until welcomed. host -> `welcome { v, to, tn }` and `net.setPeer`; a
    second guest gets `full { to, tn }` (guest shows TEXT.full). guest on welcome: `net.setPeer`.
  - host -> `go { n }` when the countdown starts (n = match number, repeated every second until the fight
    starts; the guest starts its own countdown display from it).
  - guest -> `in { s (committed sign), q (sequence number) }` on every change and at least once a second.
  - host -> `snap { n, k (snapshot sequence), s (duel snapshot), ev: [[seq, event], ...], d (input delay ms) }`
    10 times a second during ready/fight/over; `ev` repeats every event of the last 1.0 s so a dropped snap
    loses nothing; the guest plays each `seq` once.
  - either -> `again {}` (wants a rematch), `bye {}`.
- Fairness: the host applies its OWN committed sign `d` ms late, `d = clamp(rttAvg / 2, 0, 200)` (0 while rtt is
  unknown), through a small delay queue, so both players' signs reach the simulation with about the same lag.
  The host steps the duel at a fixed 60 Hz (accumulator) with fighter 0 = host, fighter 1 = guest.
- The guest never simulates: between snaps it advances the timers of the last snapshot by dt for smooth
  drawing (`actT`, shot `left`, `wardFor`, `t`), and applies each new snap as it comes. Its own hand slot shows
  its local tracker's sign at once (no waiting for the echo).
- `info` (the view-model, also what `draw` hands to the view) =
  `{ phase, role ('host'|'guest'|null), code, typed (digits typed so far), error (TEXT key or null), countdown,
  me (0|1), duel (latest duel snapshot or null), mySign, myRead, myReadTime, rtt, peerSilence, wantAgain,
  peerWantsAgain, match, result ('win'|'lose'|'draw'|null) }`. View events go through
  `view.event(type, data)` with the rules events (section 17) plus `{ mine: boolean }` telling whether the
  event is about the local player.

## 19. View (`src/games/versus/view.js`, `layout.js`, `text.js`, test `tests/versus-view.test.mjs`)
- `createView(ctx, { TUNING, TEXT })` -> `{ reset(), release(), event(type, data), update(dt, info, hand),
  draw(g, info, hand) }`, same pattern as `src/games/spell/view.js`. `layout.js` exports every button rect the
  session needs for hit tests: `MENU_BTNS { create, join, help }`, `BACK_BTN`, `KEYPAD` (array of
  `{ key: '0'..'9' | 'del', x, y, w, h }`), `OVER_BTNS { again, exit }`, `LOST_BTN`. `text.js` exports `TEXT`
  (Portuguese) and re-exports `SIGNS`, `SIGN_ORDER` from `../spell/text.js`.
- Fight screen: the local player on the LEFT (same hand slot, sign ring, charge pips, shield arc and stamina as
  the spell duel: reuse `src/games/spell/scene.js` pieces where they fit, do not edit that file), the opponent
  on the RIGHT as a mirrored ghost hand outline posed from its committed sign (`ctx.ghost.poseHand(pose)`,
  flipped horizontally, in a different colour), with its own ring, pips, shield and wind-up glow so the tell
  is readable. HUD: hearts and coffees for both, the match clock, a small latency chip (`rtt` ms). Projectiles
  fly between the two hands. Outcome texts through `ctx.fx.floatText` as the spell duel does. The fight screen
  never tells the player which sign to use.
- Lobby screens: menu, big 4-digit code while waiting ("Passe este código ao adversário"), keypad with the
  typed digits, connecting spinner, countdown, end screen (Vitória / Derrota / Empate, Revanche shows
  "Aguardando o adversário…" once asked and "O adversário quer revanche!" when the peer asked), connection lost.
  Help = the four sign cards of the spell duel.
- New sprite `icon_versus` is NOT required: the shell draws `meta.icon` through `ctx.art`; see section 20.

## 20. Shell (orchestrator): `src/games/index.js` (register), `src/main.js` (`ctx.net`), `src/art/sprites.js`
(`icon_versus`), desktop layout for four icons, registry tests.

## Problem window (`src/ui/diagnosis.js`)

`createDiagnosis(opts?) -> { update(dt, s) -> issue | null, reset() }` (pure) picks at most one problem out of what the shell knows:
lost / never seen / reconnected hand, hand at the edge, flickering tracking, frozen or slow camera, failed capture, and the online
room reconnecting or slow. The shell hands it to `preview.setAlert(issue)`, and the camera window opens by itself while there is one
(also during the auto-pause). `C` closes it until the next problem.

- `createHandInput().frames()`: camera frames received since start.
- Optional game member `captureFailed` (boolean getter): the game could not read the player's hand just now.

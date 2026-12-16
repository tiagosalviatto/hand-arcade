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

// Fixed screen layout of the online duel (1280 x 720 canvas pixels). The button rects are shared by the session
// (hit tests) and the view (drawing). Every button is hit with a hand pinch, so they are big and well apart, and
// none touches the shell's close button (top-right corner, CLOSE_RECT in src/ui/cursor.js: x >= 1208, y <= 72).
import {
  HX, HY, RING_R, PIP_R, WARD_R0, WARD_R1, WARD_STAM_R, WARD_HALF, HAND_PALM,
} from '../spell/layout.js';

export const W = 1280;
export const H = 720;
export { HY, RING_R, PIP_R, WARD_R0, WARD_R1, WARD_STAM_R, WARD_HALF, HAND_PALM };

// ---------------------------------------------------------------- fight

// Side 0 is the local player (left, the same slot as the spell duel), side 1 the opponent (right, the mirror image).
export const SIDE_X = [HX, W - HX];
export const SIDE_DIR = [1, -1];
export const SIDE_Y = HY;
export const TIP_DX = 120;                         // where the shots leave, from the hand centre (towards the rival)
export const TIP_DY = -40;
export const HIT_DX = WARD_R1 - 4;                 // where the shots land: the shield, on the side facing the rival
export const LOCK_Y = 634;                         // lock chip (centre), under each hand
export const MEND_Y = 688;                         // coffee progress bar (centre)
export const BROKEN_DX = 235;                      // "shield broken" chip: this far towards the rival ...
export const BROKEN_DY = 208;                      // ... and this far below the hand (centre)

// HUD: one panel per fighter, stopping short of the close button, and the clock between them.
export const PANELS = [
  { x: 96, y: 14, w: 410, h: 102 },
  { x: W - 96 - 410, y: 14, w: 410, h: 102 },
];
export const CLOCK = { x: 566, y: 20, w: 148, h: 58 };
export const LATENCY = { x: 574, y: 86, w: 132, h: 28 };
export const COUNTDOWN = { x: 640, y: 290 };

// Hearts: one row up to 8, two rows above that. `out` is filled and returned (no allocation per call).
const HEART_AREA = 252;
export function heartSlot(side, i, n, out) {
  const p = PANELS[side];
  const two = n > 8;
  const per = two ? Math.ceil(n / 2) : n;
  const dx = Math.min(two ? 40 : 44, HEART_AREA / Math.max(1, per));
  const size = two ? Math.min(26, dx * 0.9) : Math.min(38, dx * 0.9);
  const row = two ? Math.floor(i / per) : 0;
  const col = two ? i % per : i;
  const x0 = p.x + 38 + (side === 0 ? 0 : p.w - 76);
  out.x = x0 + (side === 0 ? col * dx : -col * dx);
  out.y = p.y + (two ? 55 + row * 31 : 68);
  out.size = size;
  return out;
}

export function coffeeSlot(side, j, out) {
  const p = PANELS[side];
  out.x = side === 0 ? p.x + 300 + j * 40 : p.x + p.w - 300 - j * 40;
  out.y = p.y + 68;
  out.size = 36;
  return out;
}

// ---------------------------------------------------------------- lobby

export const MENU_BTNS = {
  create: { x: 400, y: 210, w: 480, h: 100 },
  join: { x: 400, y: 340, w: 480, h: 100 },
  help: { x: 560, y: 480, w: 160, h: 90 },
};
export const BACK_BTN = { x: 40, y: 600, w: 220, h: 80 };

// Join screen: the typed code on the left, the keypad on the right (3 x 4, "del" bottom left, "0" in the middle).
const KEY_W = 110;
const KEY_H = 90;
const KEY_GAP = 16;
const KEY_X0 = 800;
const KEY_Y0 = 170;
const KEY_ROWS = [['1', '2', '3'], ['4', '5', '6'], ['7', '8', '9'], ['del', '0', null]];
export const KEYPAD = [];
for (let r = 0; r < KEY_ROWS.length; r++) {
  for (let c = 0; c < 3; c++) {
    const key = KEY_ROWS[r][c];
    if (key) KEYPAD.push({ key, x: KEY_X0 + c * (KEY_W + KEY_GAP), y: KEY_Y0 + r * (KEY_H + KEY_GAP), w: KEY_W, h: KEY_H });
  }
}
export const CODE_BOXES = [0, 1, 2, 3].map((i) => ({ x: 100 + i * 126, y: 170, w: 110, h: 140 }));
export const JOIN_TITLE = { x: 344, y: 110 };
export const JOIN_HINT = { x: 344, y: 356 };
export const JOIN_ERROR = { x: 640, y: 640 };       // under the keypad, clear of the back button

// Waiting screen: four plates with the code.
export const CODE_PLATES = [0, 1, 2, 3].map((i) => ({ x: 640 - 2 * 150 + i * 150 + 15, y: 236, w: 120, h: 190 }));

// End of the match and connection lost: dialogs with the buttons inside.
export const OVER_PANEL = { x: 300, y: 150, w: 680, h: 440 };
export const OVER_BTNS = {
  again: { x: 330, y: 482, w: 310, h: 84 },
  exit: { x: 690, y: 482, w: 260, h: 84 },
};
export const LOST_PANEL = { x: 260, y: 180, w: 760, h: 360 };
export const LOST_BTN = { x: 440, y: 430, w: 400, h: 84 };

// The centre panel of the "creating" / "joining" screens.
export const WAIT_PANEL = { x: 340, y: 200, w: 600, h: 300 };

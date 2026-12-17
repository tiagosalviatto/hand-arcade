// Fixed screen layout of the duel (1280 x 720 canvas pixels). Positions follow the approved prototype.

export const W = 1280;
export const H = 720;

// The printer.
export const PX = 990;
export const PY = 327;
export const PS = 360;
export const PRINTER_FRONT = { x: PX - 48 * (PS / 100), y: PY };       // the face the player is shooting at
export const MOUTH = { x: 950, y: 380 };                                // where paper and toner come out
export const WEAK = { x: PX, y: PY + 31 * (PS / 100) };                 // the golden spot inside the tray
export const ORB = { x: 790, y: 376 };                                  // toner charge orb, in front of the printer
export const RING = { x: PX, y: 340, r: 200 };                          // attack timer ring around the printer

// The player's hand slot.
export const HX = 300;
export const HY = 360;
export const HS = 280;                                                  // size of a synthetic hand
export const SC = { x: HX + 30, y: HY };                                // centre of the shield arc
export const WAVE_O = { x: HX + 40, y: HY };                            // origin of the shockwave
export const SHIELD = { r0: 150, r1: 205, half: 0.82 };

// HUD.
export const HEARTS = { x0: 70, dx: 56, y: 82, size: 44 };
export const PLAYER_PANEL = { x: 24, y: 14, w: 440, h: 102 };
export const PRINTER_PANEL = { x: 760, y: 14, w: 430, h: 102 };         // stops short of the shell's close button
export const BAR = { x: 822, y: 54, w: 354, h: 52 };                    // sunken track of the printer HP bar
export const CARD = { x: 300, y: 622, w: 420, h: 140 };                 // hint card, centred here
export const HEAL_CHIP = { x: 790, y: 596, w: 440, h: 90 };
export const DETECT_PILL = { x: HX, y: 531 };
export const POPUP_Y = 236;

export function heartPos(i) {
  return { x: HEARTS.x0 + i * HEARTS.dx, y: HEARTS.y };
}

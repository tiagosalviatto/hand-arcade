// Fixed screen layout of the spell duel (1280 x 720 canvas pixels). Shared by the rules (button hit boxes)
// and the view. The printer stays where the old duel puts it so the two games read alike.

export const W = 1280;
export const H = 720;

// The printer.
export const PX = 990;
export const PY = 327;
export const PS = 360;
export const PRINTER_FRONT = { x: PX - 48 * (PS / 100), y: PY };      // where the player's projectiles land
export const MOUTH = { x: 950, y: 380 };                               // where the printer's projectiles start
export const PRINTER_PIPS = { x: PX, y: 150, dx: 46 };                 // the printer's charge pips

// The player's hand slot and the things drawn around it.
export const HX = 290;
export const HY = 392;
export const HAND_PALM = 112;                                          // palm length of the drawn hand, in px
export const RING_R = 172;                                             // sign ring radius
export const PIP_R = 214;                                              // radius of the charge pips (on the top arc)
export const WARD_R0 = 188;
export const WARD_R1 = 238;                                            // the shield / stamina arc (on the right side of the hand)
export const WARD_STAM_R = 254;                                        // stamina arc, outside the shield
export const WARD_HALF = 0.78;                                         // half angle of the shield arc
export const HAND_TIP = { x: HX + 120, y: HY - 40 };                   // where player projectiles leave
export const HAND_HIT = { x: HX + WARD_R1 - 4, y: HY };                // where printer projectiles land (the shield)
export const LABEL = { x: HX, y: HY + RING_R + 18 };                    // sign being read
export const LOCK = { x: HX, y: 634 };                                 // lock indicator chip (centre)
export const MEND = { x: HX, y: 688 };                                 // coffee progress bar (centre)
export const BROKEN = { x: HX + 235, y: HY + 208 };                    // "shield broken" chip (centre)

// Buttons (hit with a pinch).
export const HELP_BTN = { x: 24, y: 14, w: 58, h: 58 };
export const SKIP_BTN = { x: 1040, y: 616, w: 200, h: 64 };

// Stage select (phase 'select'): one card per villain, hit with a pinch. Title line above them.
export const SELECT_TITLE = { x: 640, y: 150 };
export const STAGE_CARDS = [
  { x: 130, y: 210, w: 320, h: 400 },
  { x: 480, y: 210, w: 320, h: 400 },
  { x: 830, y: 210, w: 320, h: 400 },
];

// HUD.
export const PLAYER_PANEL = { x: 96, y: 14, w: 410, h: 102 };
export const PRINTER_PANEL = { x: 760, y: 14, w: 430, h: 102 };       // stops short of the shell's close button
export const BAR = { x: 822, y: 54, w: 354, h: 52 };
export const HEARTS = { x0: 134, dx: 48, y: 82, size: 40 };
export const COFFEES = { x0: 394, dx: 46, y: 84, size: 38 };

export function heartPos(i) {
  return { x: HEARTS.x0 + i * HEARTS.dx, y: HEARTS.y };
}

export function coffeePos(i) {
  return { x: COFFEES.x0 + i * COFFEES.dx, y: COFFEES.y };
}

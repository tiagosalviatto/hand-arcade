// UI kit: Windows-95 look, canvas drawing helpers. See CONTRACTS.md section 4.
// Pure canvas calls; no DOM access.
import { aimOf } from '../core/handstate.js';

export const PAL = {
  desk: '#008080', face: '#c0c0c0', light: '#ffffff', shadow: '#808080', dark: '#000000',
  title: '#000080', titleText: '#ffffff', text: '#000000',
  red: '#c00000', green: '#008000', yellow: '#ffff00', blue: '#0000c0',
};

export const FONT = '"MS Sans Serif","Microsoft Sans Serif",Tahoma,Arial,sans-serif';

const CANVAS_W = 1280;
const CANVAS_H = 720;
const TITLE_H = 30;

export function text(g, str, x, y, opts = {}) {
  const { size = 24, color = PAL.text, align = 'left', bold = false, baseline = 'alphabetic' } = opts;
  g.font = `${bold ? 'bold ' : ''}${size}px ${FONT}`;
  g.fillStyle = color;
  g.textAlign = align;
  g.textBaseline = baseline;
  g.fillText(String(str), x, y);
}

// Two-pixel bevel. Raised: light top/left, shadow+dark bottom/right. Sunken: inverted.
function bevel(g, x, y, w, h, sunken) {
  const tl = sunken ? PAL.shadow : PAL.light;
  const tlInner = sunken ? PAL.dark : PAL.face;
  const br = sunken ? PAL.light : PAL.dark;
  const brInner = sunken ? PAL.face : PAL.shadow;
  // outer
  g.fillStyle = tl;
  g.fillRect(x, y, w - 1, 1);
  g.fillRect(x, y, 1, h - 1);
  g.fillStyle = br;
  g.fillRect(x, y + h - 1, w, 1);
  g.fillRect(x + w - 1, y, 1, h);
  // inner
  g.fillStyle = tlInner;
  g.fillRect(x + 1, y + 1, w - 3, 1);
  g.fillRect(x + 1, y + 1, 1, h - 3);
  g.fillStyle = brInner;
  g.fillRect(x + 1, y + h - 2, w - 2, 1);
  g.fillRect(x + w - 2, y + 1, 1, h - 2);
}

export function panel(g, x, y, w, h, opts = {}) {
  const { title, sunken = false } = opts;
  g.fillStyle = PAL.face;
  g.fillRect(x, y, w, h);
  bevel(g, x, y, w, h, sunken);
  if (title) {
    g.fillStyle = PAL.title;
    g.fillRect(x + 3, y + 3, w - 6, TITLE_H);
    text(g, title, x + 12, y + 3 + TITLE_H / 2, { size: 20, color: PAL.titleText, bold: true, baseline: 'middle' });
  }
}

export function bar(g, x, y, w, h, frac, opts = {}) {
  const { color = PAL.title, label } = opts;
  const f = Math.max(0, Math.min(1, Number.isFinite(frac) ? frac : 0));
  g.fillStyle = PAL.face;
  g.fillRect(x, y, w, h);
  bevel(g, x, y, w, h, true);
  const fw = Math.round((w - 6) * f);
  if (fw > 0) {
    g.fillStyle = color;
    g.fillRect(x + 3, y + 3, fw, h - 6);
  }
  if (label) {
    text(g, label, x + w / 2, y + h / 2, { size: Math.max(12, Math.min(22, h - 8)), align: 'center', baseline: 'middle', color: f > 0.5 ? PAL.titleText : PAL.text });
  }
}

export function button(g, x, y, w, h, label, opts = {}) {
  const { hot = false, pressed = false } = opts;
  g.fillStyle = hot && !pressed ? '#d4d4d4' : PAL.face;
  g.fillRect(x, y, w, h);
  bevel(g, x, y, w, h, pressed);
  const off = pressed ? 2 : 0;
  if (hot) {
    // focus rectangle
    g.strokeStyle = PAL.dark;
    g.lineWidth = 1;
    g.setLineDash([2, 2]);
    g.strokeRect(x + 7.5 + off, y + 7.5 + off, w - 15, h - 15);
    g.setLineDash([]);
  }
  text(g, label, x + w / 2 + off, y + h / 2 + off, { size: Math.min(28, Math.max(14, h * 0.4)), bold: true, align: 'center', baseline: 'middle' });
}

export function hit(hand, x, y, w, h) {
  if (!hand || !hand.present) return false;
  const a = aimOf(hand);
  const px = a.x * CANVAS_W;
  const py = a.y * CANVAS_H;
  return px >= x && px <= x + w && py >= y && py <= y + h;
}

// End-screen geometry (1280x720 coordinates).
const DIALOG = { x: 360, y: 200, w: 560, h: 320 };
const BTN_W = 220;
const BTN_H = 72;
const BTN_GAP = 40;
const BTN_Y = DIALOG.y + DIALOG.h - BTN_H - 24;
const BTN_X0 = DIALOG.x + (DIALOG.w - (BTN_W * 2 + BTN_GAP)) / 2;

export const END_BUTTONS = {
  again: { x: BTN_X0, y: BTN_Y, w: BTN_W, h: BTN_H },
  exit: { x: BTN_X0 + BTN_W + BTN_GAP, y: BTN_Y, w: BTN_W, h: BTN_H },
};

export function endScreen(g, ctx, hand, { title = '', lines = [], againLabel = 'Jogar de novo' } = {}) {
  // dim the game behind the dialog
  g.fillStyle = 'rgba(0,0,0,0.45)';
  g.fillRect(0, 0, CANVAS_W, CANVAS_H);
  panel(g, DIALOG.x, DIALOG.y, DIALOG.w, DIALOG.h, { title });
  const lineH = 36;
  const textTop = DIALOG.y + TITLE_H + 24 + 28;
  lines.forEach((line, i) => {
    text(g, line, DIALOG.x + DIALOG.w / 2, textTop + i * lineH, { size: 28, align: 'center' });
  });
  const hotAgain = hit(hand, END_BUTTONS.again.x, END_BUTTONS.again.y, END_BUTTONS.again.w, END_BUTTONS.again.h);
  const hotExit = hit(hand, END_BUTTONS.exit.x, END_BUTTONS.exit.y, END_BUTTONS.exit.w, END_BUTTONS.exit.h);
  button(g, END_BUTTONS.again.x, END_BUTTONS.again.y, END_BUTTONS.again.w, END_BUTTONS.again.h, againLabel, { hot: hotAgain });
  button(g, END_BUTTONS.exit.x, END_BUTTONS.exit.y, END_BUTTONS.exit.w, END_BUTTONS.exit.h, 'Sair', { hot: hotExit });
}

export function endScreenAction(ctx, hand) {
  if (!hand || !hand.pinchStart) return null;
  const a = END_BUTTONS.again;
  const e = END_BUTTONS.exit;
  if (hit(hand, a.x, a.y, a.w, a.h)) return 'again';
  if (hit(hand, e.x, e.y, e.w, e.h)) return 'exit';
  return null;
}

// ---------------------------------------------------------------------------
// Shell v2 additions (additive: nothing above changes).

// Bold text with a hard black drop shadow, centred. Used by the shell for titles on busy backgrounds.
export function shadowText(g, str, x, y, size, color, opts = {}) {
  const off = Math.max(2, Math.round(size / 16));
  text(g, str, x + off, y + off, { size, color: '#000000', bold: true, align: 'center', baseline: 'middle', ...opts });
  text(g, str, x, y, { size, color, bold: true, align: 'center', baseline: 'middle', ...opts });
}

// Writes `pts` (unit-box points, e.g. ghost.poseHand) scaled to `size` px, centred on (cx, cy) and
// rotated by `rot`, into `out` (an array of {x, y}, grown on demand). No allocation once `out` has 21 entries.
export function placePoints(out, pts, cx, cy, size, rot = 0) {
  const cs = Math.cos(rot);
  const sn = Math.sin(rot);
  for (let i = 0; i < pts.length; i++) {
    const x = (pts[i].x - 0.5) * size;
    const y = (pts[i].y - 0.5) * size;
    const o = out[i] || (out[i] = { x: 0, y: 0 });
    o.x = cx + x * cs - y * sn;
    o.y = cy + x * sn + y * cs;
  }
  out.length = pts.length;
  return out;
}

// out[i] = a[i] + (b[i] - a[i]) * k, for unit-box or px points alike. Same no-allocation rule as placePoints.
export function lerpPoints(out, a, b, k) {
  for (let i = 0; i < a.length; i++) {
    const o = out[i] || (out[i] = { x: 0, y: 0 });
    o.x = a[i].x + (b[i].x - a[i].x) * k;
    o.y = a[i].y + (b[i].y - a[i].y) * k;
  }
  out.length = a.length;
  return out;
}

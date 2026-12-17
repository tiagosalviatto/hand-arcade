// Heads-up display and overlays of the spell duel: hearts, coffees, printer HP bar, the "?" button, the
// tutorial and the help overlay (the ONLY places where the four signs are named and drawn), pop-up texts.
import {
  clamp01, seg, easeOutBack, px, outlined,
} from './util.js';
import {
  HELP_BTN, SKIP_BTN, PLAYER_PANEL, PRINTER_PANEL, BAR, HEARTS, COFFEES, heartPos, coffeePos, W, H,
} from './layout.js';
import { SIGNS, SIGN_ORDER } from './text.js';

// ---------------------------------------------------------------- panels

export function drawHud(g, S, env, snap) {
  const { kit, art, T, TEXT } = env;
  const pp = PLAYER_PANEL;
  kit.panel(g, pp.x, pp.y, pp.w, pp.h, { title: TEXT.you });
  for (let i = 0; i < T.playerHp; i++) {
    const h = S.hearts[i];
    if (!h) continue;
    const p = heartPos(i);
    let sc = 1;
    if (h.pop < 0.45) sc = 0.3 + 0.7 * easeOutBack(h.pop / 0.4);
    let ox = 0;
    if (h.hurt < 0.35) ox = Math.sin(h.hurt * 90) * 5 * (1 - h.hurt / 0.35);
    g.save();
    g.translate(p.x + ox, p.y);
    g.scale(sc, sc);
    art.draw(g, 'heart', 0, 0, HEARTS.size, { alpha: h.a });
    g.restore();
  }
  // coffees left
  for (let i = 0; i < T.coffees; i++) {
    const p = coffeePos(i);
    art.draw(g, 'coffee', p.x, p.y, COFFEES.size, { alpha: i < snap.coffees ? 1 : 0.2 });
  }
  const pr = PRINTER_PANEL;
  kit.panel(g, pr.x, pr.y, pr.w, pr.h, { title: TEXT.printer });
  kit.text(g, `${Math.max(0, Math.round(S.barTarget))} / ${T.printerHp}`, pr.x + pr.w - 14, pr.y + 18,
    { size: 18, color: '#ffffff', bold: true, align: 'right', baseline: 'middle' });
  art.draw(g, snap.printerState === 'blast' || snap.printerState === 'spark' ? 'printer_angry' : 'printer', pr.x + 38, pr.y + 74, 52);
  kit.panel(g, BAR.x - 6, BAR.y, BAR.w + 6, BAR.h, { sunken: true });
  drawPrinterBar(g, S, env);
}

function drawPrinterBar(g, S, env) {
  const { T } = env;
  const n = T.printerHp;
  const x0 = BAR.x + 2;
  const inner = BAR.w - 10;
  const sw = (inner - (n - 1) * 3) / n;
  const y = BAR.y + 6;
  const h = BAR.h - 12;
  const col = S.mood === 'furious' ? '#e01818' : S.mood === 'angry' ? '#d03010' : '#c00000';
  for (let i = 0; i < n; i++) {
    const x = x0 + i * (sw + 3);
    px(g, '#3a0a0a', x, y, sw, h);
    const gf = clamp01(S.barGhost - i);
    if (gf > 0) px(g, '#ffffff', x, y, sw * gf, h);
    const cf = clamp01(S.barCur - i);
    if (cf > 0) {
      px(g, col, x, y, sw * cf, h);
      px(g, '#ff5a5a', x, y, sw * cf, 5);
    }
  }
  // mood thresholds (the printer gets angrier below these)
  for (const hp of [T.moodAngryHp, T.moodFuriousHp]) {
    const x = x0 + hp * (sw + 3) - 3 + 0.5;
    px(g, '#ffd040', x, y - 5, 2, h + 10);
  }
}

export function drawHelpButton(g, S, env, hand) {
  const { kit, TEXT } = env;
  const b = HELP_BTN;
  const hot = kit.hit(hand, b.x, b.y, b.w, b.h);
  kit.button(g, b.x, b.y, b.w, b.h, TEXT.help, { hot, pressed: S.phase === 'help' });
}

// ---------------------------------------------------------------- sign cards (tutorial + help)

function demo(g, env, pose, cx, cy, size, opts) {
  const unit = env.unit(pose);
  if (!unit) return;
  const ghost = env.ghost;
  if (typeof ghost.placeHand !== 'function' || typeof ghost.draw !== 'function') return;
  const pts = ghost.placeHand(unit, cx, cy, size, { mirror: false, rot: 0 });
  if (!pts || pts.length < 21) return;
  ghost.draw(g, pts, opts);
}

function wrapLines(g, kit, lines, x, y, size, color, lineH, align) {
  for (let i = 0; i < lines.length; i++) {
    kit.text(g, lines[i], x, y + i * lineH, { size, color, align });
  }
}

// One sign: dark box with the demo outline, name, hand description and what it does.
function signCard(g, env, sign, x, y, w, h, o) {
  const { kit } = env;
  const info = SIGNS[sign];
  const live = !!o.live;
  g.save();
  px(g, live ? info.color : '#1c1c24', x - 3, y - 3, w + 6, h + 6);
  px(g, '#c0c0c0', x, y, w, h);
  const bx = x + 12;
  const by = y + 12;
  const bw = w - 24;
  const bh = Math.min(bw, 200);
  px(g, '#101a2a', bx, by, bw, bh);
  demo(g, env, info.pose, bx + bw / 2, by + bh / 2, bh * 0.92, {
    state: 'ok', lineWidth: 2.5, glowStrength: 0.8, highlight: info.fingers, color: live ? info.color : undefined,
  });
  kit.text(g, info.name, x + w / 2, by + bh + 32, { size: 28, bold: true, align: 'center', color: kit.PAL.title });
  kit.text(g, info.hand, x + w / 2, by + bh + 58, { size: 20, align: 'center', color: kit.PAL.shadow });
  wrapLines(g, kit, info.lines, x + w / 2, by + bh + 90, 19, kit.PAL.text, 23, 'center');
  g.restore();
}

export function drawDim(g, alpha) {
  g.save();
  g.fillStyle = `rgba(4,8,18,${alpha})`;
  g.fillRect(0, 0, W, H);
  g.restore();
}

// ---------------------------------------------------------------- tutorial

export function drawTutorial(g, S, env, snap, hand) {
  const { kit, TEXT } = env;
  const x = 520;
  const y = 120;
  const w = 720;
  const h = 470;
  kit.panel(g, x, y, w, h, { title: TEXT.tutorialTitle });
  const step = Math.min(SIGN_ORDER.length - 1, snap.tutorialStep);
  const sign = SIGN_ORDER[step];
  const info = SIGNS[sign];
  // step dots
  for (let i = 0; i < SIGN_ORDER.length; i++) {
    const dx = x + w - 150 + i * 32;
    const done = i < snap.tutorialStep;
    px(g, '#1c1c24', dx - 11, y + 46, 22, 22);
    px(g, done ? kit.PAL.green : i === step ? info.color : '#808080', dx - 8, y + 49, 16, 16);
  }
  kit.text(g, `${step + 1} / ${SIGN_ORDER.length}`, x + 22, y + 66, { size: 22, bold: true, color: kit.PAL.shadow });
  // demo hand
  const bx = x + 28;
  const by = y + 86;
  px(g, '#1c1c24', bx - 3, by - 3, 266, 266);
  px(g, '#101a2a', bx, by, 260, 260);
  const pop = 1 + 0.06 * Math.max(0, 1 - S.tutFlash * 4);
  demo(g, env, info.pose, bx + 130, by + 130, 230 * pop, {
    state: 'ok', lineWidth: 3, glowStrength: 1.1, highlight: info.fingers,
    color: snap.tutorialProgress >= 1 ? '#5dff7a' : info.color,
  });
  // text
  const tx = x + 330;
  kit.text(g, info.name, tx, y + 140, { size: 44, bold: true, color: kit.PAL.title });
  kit.text(g, info.hand, tx, y + 178, { size: 28, color: kit.PAL.text });
  wrapLines(g, kit, info.lines, tx, y + 226, 24, kit.PAL.text, 32, 'left');
  kit.text(g, TEXT.tutorialHint, tx, y + 350, { size: 24, bold: true, color: kit.PAL.red });
  kit.bar(g, tx, y + 372, 340, 34, snap.tutorialProgress, { color: kit.PAL.green });
  if (S.tutFlash < 0.8) {
    outlined(g, TEXT.tutorialDone, x + w / 2, y + 440, 34, '#7dffa0', 1 - seg(S.tutFlash, 0.4, 0.8));
  }
  // skip
  const b = SKIP_BTN;
  kit.button(g, b.x, b.y, b.w, b.h, TEXT.skip, { hot: kit.hit(hand, b.x, b.y, b.w, b.h) });
}

// ---------------------------------------------------------------- help overlay

export function drawHelp(g, S, env, snap) {
  const { kit, TEXT } = env;
  drawDim(g, 0.62);
  const x = 80;
  const y = 112;
  const w = 1120;
  const h = 520;
  kit.panel(g, x, y, w, h, { title: TEXT.helpTitle });
  const cw = 250;
  const gap = (w - 40 - cw * 4) / 3;
  for (let i = 0; i < SIGN_ORDER.length; i++) {
    const sign = SIGN_ORDER[i];
    signCard(g, env, sign, x + 20 + i * (cw + gap), y + 52, cw, 380, { live: snap.sign === sign });
  }
  kit.text(g, TEXT.helpResume, x + w / 2, y + h - 24, { size: 24, bold: true, align: 'center', color: kit.PAL.title });
}

// ---------------------------------------------------------------- pop-ups (intro / "Duelo!")

export function drawPopups(g, S) {
  for (const p of S.popups) {
    const tau = S.clock - p.t0;
    if (tau < 0 || tau > p.dur) continue;
    const sc = 0.4 + 0.6 * easeOutBack(seg(tau, 0, 0.22));
    const a = 1 - seg(tau, p.dur - 0.3, p.dur);
    g.save();
    g.translate(p.x, p.y);
    g.scale(sc, sc);
    outlined(g, p.text, 0, 0, p.size, p.color, a);
    g.restore();
  }
}


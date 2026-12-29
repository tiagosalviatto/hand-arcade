// Heads-up display and overlays of the spell duel: hearts, coffees, printer HP bar, the "?" button, the
// tutorial and the help overlay (the ONLY places where the four signs are named and drawn), pop-up texts.
import {
  clamp01, seg, easeOutBack, px, outlined, disc, glow,
} from './util.js';
import {
  HELP_BTN, SKIP_BTN, PLAYER_PANEL, PRINTER_PANEL, BAR, HEARTS, COFFEES, heartPos, coffeePos, W, H,
  SELECT_TITLE, STAGE_CARDS,
} from './layout.js';
import { SIGNS, SIGN_ORDER } from './text.js';
import { rigFor } from './rigs/index.js';
import { VILLAINS } from './villains.js';
import { aimOf } from '../../core/handstate.js';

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
  kit.panel(g, pr.x, pr.y, pr.w, pr.h, { title: (S.vil && S.vil.name) || TEXT.printer });
  kit.text(g, `${Math.max(0, Math.round(S.barTarget))} / ${Math.round(S.maxHp)}`, pr.x + pr.w - 14, pr.y + 18,
    { size: 18, color: '#ffffff', bold: true, align: 'right', baseline: 'middle' });
  drawVillainPortrait(g, S, snap, pr.x + 38, pr.y + 68, 52);
  kit.panel(g, BAR.x - 6, BAR.y, BAR.w + 6, BAR.h, { sunken: true });
  drawPrinterBar(g, S, env);
}

// The villain's own rig, small, at the left of its bar: a calm face, an angry one while it winds up an attack.
function drawVillainPortrait(g, S, snap, x, y, size) {
  const p = S.hudPose;
  const st = snap.printerState;
  const winding = st === 'spark' || st === 'blast' || st === 'burst';
  const won = S.overT >= 0 && S.overWinner === 'player';
  p.expr = won ? 'defeated' : S.pHurtT < 0.22 ? 'hurt' : winding ? 'angry' : 'idle';
  p.prevExpr = p.expr;
  p.mix = 1;
  p.t = S.clock;
  p.eyeLook.x = -0.3;
  p.eyeLook.y = 0.1;
  p.shakeX = winding ? Math.sin(S.clock * 60) * 1.5 : 0;
  p.burst = st === 'burst' ? 1 : 0;
  p.repair = st === 'repair' ? 1 : 0;
  p.glowColor = st === 'burst' ? '#38e0ff' : st === 'repair' ? '#58e070' : null;
  p.glow = 0.6;
  rigFor(S.vil.id)(g, x, y, size, p);
}

// Segments of the HP bar: the bar always fits inside BAR. The gap between segments shrinks (3 -> 1 -> 0 px)
// when the villain has too many of them.
function barGeometry(n) {
  const inner = BAR.w - 10;
  let gap = 3;
  if ((inner - (n - 1) * gap) / n < 4.5) gap = 1;
  if ((inner - (n - 1) * gap) / n < 2.5) gap = 0;
  return { inner, gap, sw: (inner - (n - 1) * gap) / n };
}

function drawPrinterBar(g, S, env) {
  const tn = S.tun || env.T;
  const n = Math.max(1, Math.round(S.maxHp));
  const x0 = BAR.x + 2;
  const { gap, sw } = barGeometry(n);
  const y = BAR.y + 6;
  const h = BAR.h - 12;
  const heal = S.pRepairT < 0.7 ? 1 - S.pRepairT / 0.7 : 0;
  let col = S.mood === 'furious' ? '#e01818' : S.mood === 'angry' ? '#d03010' : '#c00000';
  if (heal > 0.01) col = heal > 0.5 ? '#40c860' : '#a0a040';
  for (let i = 0; i < n; i++) {
    const x = x0 + i * (sw + gap);
    px(g, '#3a0a0a', x, y, sw, h);
    const gf = clamp01(S.barGhost - i);
    if (gf > 0) px(g, '#ffffff', x, y, sw * gf, h);
    const cf = clamp01(S.barCur - i);
    if (cf > 0) {
      px(g, col, x, y, sw * cf, h);
      px(g, heal > 0.01 ? '#a8ffb8' : '#ff5a5a', x, y, sw * cf, 5);
    }
  }
  // mood thresholds (the villain gets angrier below these)
  for (const hp of [tn.moodAngryHp, tn.moodFuriousHp]) {
    if (!Number.isFinite(hp) || hp <= 0 || hp >= n) continue;
    const x = Math.min(x0 + n * sw + (n - 1) * gap - 2, x0 + hp * (sw + gap) - gap + 0.5);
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

// ---------------------------------------------------------------- stage banner (intro) and stage select

// "Fase 2 de 3" above the intro pop-up.
export function drawStageBanner(g, S, env) {
  const { TEXT } = env;
  const dur = S.introTime || 1;
  const a = seg(S.phaseT, 0.05, 0.35) * (1 - seg(S.phaseT, dur - 0.25, dur));
  if (a <= 0.01) return;
  const str = `${TEXT.stage} ${S.stageIdx + 1} ${TEXT.stageOf} ${S.stageCount}`;
  outlined(g, str, 640, 188, 38, '#ffe27a', a);
}

function padlock(g, cx, cy) {
  px(g, '#10131c', cx - 22, cy - 6, 44, 36);
  px(g, '#c8c8d0', cx - 18, cy - 2, 36, 28);
  px(g, '#8a8a98', cx - 18, cy + 14, 36, 12);
  px(g, '#10131c', cx - 4, cy + 6, 8, 12);
  g.save();
  g.lineWidth = 7;
  g.lineCap = 'butt';
  g.strokeStyle = '#10131c';
  g.beginPath();
  g.arc(cx, cy - 6, 14, Math.PI, 0);
  g.stroke();
  g.lineWidth = 3.5;
  g.strokeStyle = '#c8c8d0';
  g.beginPath();
  g.arc(cx, cy - 6, 14, Math.PI, 0);
  g.stroke();
  g.restore();
}

// Phase 'select': one card per villain. Locked ones (index > unlocked) are dimmed and drawn as a silhouette.
export function drawStageSelect(g, S, env, snap, hand) {
  const { kit, TEXT } = env;
  outlined(g, TEXT.selectTitle, SELECT_TITLE.x, SELECT_TITLE.y, 50, '#ffe27a');
  const unlocked = S.unlocked;
  for (let i = 0; i < STAGE_CARDS.length; i++) {
    const c = STAGE_CARDS[i];
    const v = VILLAINS[i];
    if (!v) continue;
    const locked = i > unlocked;
    const hot = !locked && kit.hit(hand, c.x, c.y, c.w, c.h);
    const cx = c.x + c.w / 2;
    if (hot) {
      const pulse = 0.5 + 0.5 * Math.sin(S.clock * 8);
      glow(g, cx, c.y + c.h / 2, 260, '#ffe27a', 0.18 + 0.1 * pulse);
      px(g, '#ffe27a', c.x - 7, c.y - 7, c.w + 14, c.h + 14);
      px(g, '#10131c', c.x - 3, c.y - 3, c.w + 6, c.h + 6);
    }
    kit.panel(g, c.x, c.y, c.w, c.h, { title: `${TEXT.stage} ${i + 1}` });
    // the rig, on a dark stage
    px(g, '#18202f', c.x + 14, c.y + 40, c.w - 28, 222);
    px(g, '#26324a', c.x + 14, c.y + 246, c.w - 28, 16);
    const p = S.selPose;
    p.expr = hot ? 'focus' : 'idle';
    p.prevExpr = p.expr;
    p.mix = 1;
    p.t = S.clock + i * 1.7;
    p.squash = 1 + 0.012 * Math.sin(S.clock * 2.2 + i * 2);
    p.eyeLook.x = 0.5 * Math.sin(S.clock * 0.8 + i * 1.3);
    p.eyeLook.y = 0.1 + 0.1 * Math.sin(S.clock * 0.6 + i);
    p.shakeX = 0;
    p.rot = hot ? 0.02 * Math.sin(S.clock * 6) : 0;
    rigFor(v.id)(g, cx, c.y + 154 + (hot ? -4 : 0), hot ? 200 : 190, p);
    p.rot = 0;
    kit.text(g, v.title, cx, c.y + 312, { size: 24, bold: true, align: 'center', color: kit.PAL.title });
    if (locked) {
      g.save();
      g.fillStyle = 'rgba(8,12,24,0.74)';
      g.fillRect(c.x + 4, c.y + 28, c.w - 8, c.h - 32);
      g.restore();
      padlock(g, cx, c.y + 130);
      kit.text(g, TEXT.locked, cx, c.y + 350, { size: 28, bold: true, align: 'center', color: '#ffffff' });
      kit.text(g, TEXT.lockedHint, cx, c.y + 378, { size: 18, align: 'center', color: '#c8d0e8' });
    }
  }
  kit.text(g, TEXT.selectHint, 640, 664, { size: 26, bold: true, align: 'center', color: '#ffffff' });
  // a marker where the hand points (what a pinch would hit)
  if (hand && hand.present && Number.isFinite(hand.x) && Number.isFinite(hand.y)) {
    const a = aimOf(hand);
    const x = a.x * W;
    const y = a.y * H;
    disc(g, x, y, 14 + 3 * Math.sin(S.clock * 9), 'rgba(255,255,255,0.25)', '#ffffff', 3);
    disc(g, x, y, 3.5, '#ffffff', null);
  }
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


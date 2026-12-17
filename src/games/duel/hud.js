// Heads-up display of the duel: hearts, printer HP bar, the gesture hint card, the heal chip, the
// "what the camera sees" pill, pop-up texts, heart shards and the damage vignette. Pure canvas drawing.
import {
  clamp01, seg, hash, easeOutBack, px, popText,
} from './util.js';
import {
  PLAYER_PANEL, PRINTER_PANEL, BAR, CARD, HEAL_CHIP, DETECT_PILL, HEARTS, heartPos,
} from './layout.js';

const POSE_FINGERS = { victory: ['index', 'middle'], thumb_up: ['thumb'] };
const ATTACK_COLOR = { jam: '#ff9a20', toner: '#b060ff', tray: '#ffd040' };

// ---------------------------------------------------------------- panels, hearts, HP bar

export function drawHud(g, S, env) {
  const { kit, art, T, TEXT } = env;
  kit.panel(g, PLAYER_PANEL.x, PLAYER_PANEL.y, PLAYER_PANEL.w, PLAYER_PANEL.h, { title: TEXT.you });
  for (let i = 0; i < T.PLAYER_HP; i++) {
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

  const pp = PRINTER_PANEL;
  kit.panel(g, pp.x, pp.y, pp.w, pp.h, { title: TEXT.printer });
  kit.text(g, `${Math.max(0, Math.round(S.barTarget))} / ${T.PRINTER_HP}`, pp.x + pp.w - 14, pp.y + 18,
    { size: 18, color: '#ffffff', bold: true, align: 'right', baseline: 'middle' });
  drawPortrait(g, S, env, pp.x + 38, pp.y + 74);
  kit.panel(g, BAR.x - 6, BAR.y, BAR.w + 6, BAR.h, { sunken: true });
  drawPrinterBar(g, S, env);
}

function drawPortrait(g, S, env, x, y) {
  const { art, T } = env;
  let sprite = 'printer';
  const tele = S.phase === 'telegraph';
  if (tele && S.attack === 'tray') sprite = 'printer_open';
  else if ((tele && (S.attack === 'jam' || S.attack === 'toner')) || S.barTarget <= T.ANGRY_HP || S.furyT < 1.5) sprite = 'printer_angry';
  const wob = S.furyT < 1.5 ? Math.sin(S.clock * 40) * 2 : 0;
  art.draw(g, sprite, x + wob, y, 52);
}

function drawPrinterBar(g, S, env) {
  const { T } = env;
  const n = T.PRINTER_HP;
  const x0 = BAR.x + 2;
  const inner = BAR.w - 10;
  const sw = (inner - (n - 1) * 3) / n;
  const y = BAR.y + 6;
  const h = BAR.h - 12;
  const tierCol = S.tier >= 2 ? '#e01818' : S.tier === 1 ? '#d03010' : '#c00000';
  const cur = Math.min(S.barCur, S.introFill);
  const ghost = Math.min(S.barGhost, S.introFill);
  for (let i = 0; i < n; i++) {
    const x = x0 + i * (sw + 3);
    px(g, '#3a0a0a', x, y, sw, h);
    const gf = clamp01(ghost - i);
    if (gf > 0) px(g, '#ffffff', x, y, sw * gf, h);
    const cf = clamp01(cur - i);
    if (cf > 0) {
      px(g, tierCol, x, y, sw * cf, h);
      px(g, '#ff5a5a', x, y, sw * cf, 5);
    }
  }
  // Tier thresholds: the printer gets furious when its HP crosses these.
  for (const hp of [T.MID_HP_MAX, T.LOW_HP_MAX]) {
    const x = x0 + hp * (sw + 3) - 3 + 0.5;
    px(g, '#ffd040', x, y - 5, 2, h + 10);
  }
}

// ---------------------------------------------------------------- hint card

export function drawHintCard(g, S, env) {
  if (!S.attack) return;
  const { kit, T, TEXT, ghost } = env;
  let kIn;
  let out = 1;
  if (S.phase === 'telegraph') kIn = easeOutBack(seg(S.attackT, 0, 0.3));
  else if (S.phase === 'resolve') { kIn = 1; out = 1 - seg(S.resolveT, 0, 0.25); } else return;
  if (out <= 0.01) return;
  const att = S.attack;
  const req = T.POSE[att];
  const hint = String(TEXT.hints[att] || '');
  const cut = hint.indexOf(' = ');
  const head = cut >= 0 ? hint.slice(0, cut + 2) : hint;
  const tail = cut >= 0 ? hint.slice(cut + 3) : '';
  const w = CARD.w;
  const h = CARD.h;
  const frac = S.phase === 'telegraph' ? clamp01(S.attackT / S.L) : clamp01(S.counterAt / S.L);
  const sc = 0.6 + 0.4 * clamp01(kIn);
  g.save();
  g.translate(CARD.x, CARD.y);
  g.scale(sc, sc);
  g.globalAlpha = clamp01(out) * clamp01(kIn * 2);
  kit.panel(g, -w / 2, -h / 2, w, h, { title: TEXT.names[att] });
  px(g, '#101a2a', -w / 2 + 14, -h / 2 + 40, 100, 66);
  if (ghost && typeof ghost.poseHand === 'function' && typeof ghost.placeHand === 'function' && typeof ghost.draw === 'function') {
    const pts = ghost.placeHand(ghost.poseHand(req, 0), -w / 2 + 64, -h / 2 + 73, 80, { mirror: false, rot: 0 });
    if (pts && pts.length >= 21) {
      ghost.draw(g, pts, {
        state: 'ok', lineWidth: 2.5, glowStrength: 0.8, highlight: POSE_FINGERS[req] || [],
        color: S.armed ? '#5dff7a' : undefined,
      });
    }
  }
  kit.text(g, head, -w / 2 + 128, -h / 2 + 76, { size: 28, bold: true, color: kit.PAL.blue });
  kit.text(g, tail, -w / 2 + 128, -h / 2 + 106, { size: 28, bold: true, color: kit.PAL.text });
  const by = h / 2 - 26;
  kit.bar(g, -w / 2 + 14, by, w - 28, 16, frac, { color: ATTACK_COLOR[att] === '#ffd040' ? '#d0a000' : kit.PAL.red });
  if (S.armed) {
    g.lineWidth = 5;
    g.strokeStyle = '#5dff7a';
    g.strokeRect(-w / 2 + 2, -h / 2 + 2, w - 4, h - 4);
    px(g, '#008000', w / 2 - 138, -h / 2 + 5, 128, 24);
    kit.text(g, TEXT.armed, w / 2 - 74, -h / 2 + 18, { size: 20, bold: true, color: '#ffffff', align: 'center', baseline: 'middle' });
  }
  g.restore();
}

// ---------------------------------------------------------------- heal chip, detection pill

export function drawHealChip(g, S, env) {
  const { kit, art, T, TEXT } = env;
  const c = HEAL_CHIP;
  kit.panel(g, c.x, c.y, c.w, c.h, { title: TEXT.coffee });
  const bob = S.healProgress > 0 ? Math.sin(S.clock * 12) * 2 : 0;
  art.draw(g, 'coffee', c.x + 44, c.y + 64 + bob, 50);
  kit.text(g, TEXT.heal, c.x + 86, c.y + 58, { size: 24, bold: true });
  if (S.healProgress > 0) {
    kit.bar(g, c.x + 86, c.y + 64, c.w - 104, 18, S.healProgress, { color: kit.PAL.green });
  } else if (S.healCooldown > 0) {
    kit.text(g, `Café esfriando: ${Math.ceil(S.healCooldown)} s`, c.x + 86, c.y + 80, { size: 20, color: kit.PAL.red });
  } else if (S.playerHp >= T.PLAYER_HP) {
    kit.text(g, 'Vida cheia', c.x + 86, c.y + 80, { size: 20, color: kit.PAL.shadow });
  } else {
    kit.text(g, 'Pronto!', c.x + 86, c.y + 80, { size: 20, color: kit.PAL.green, bold: true });
  }
}

export function drawDetectPill(g, S, env, hand) {
  const { kit, TEXT } = env;
  const present = !!(hand && hand.present);
  const seen = present ? (TEXT.poses[hand.pose] || TEXT.poses.none) : TEXT.noHand;
  const str = `Detectando: ${seen}`;
  const w = 44 + str.length * 11.5;
  g.save();
  g.fillStyle = 'rgba(6,12,24,0.72)';
  g.fillRect(DETECT_PILL.x - w / 2, DETECT_PILL.y - 15, w, 30);
  g.restore();
  kit.text(g, str, DETECT_PILL.x, DETECT_PILL.y, {
    size: 22, bold: true, align: 'center', baseline: 'middle', color: present ? '#bfe9ff' : '#ff8a8a',
  });
}

// ---------------------------------------------------------------- texts, shards, vignette

export function drawPopups(g, S) {
  for (const p of S.popups) popText(g, p.text, p.x, p.y, p.size, p.color, S.clock, p.t0, p.dur);
}

// A heart splitting into red shards that fall away.
export function drawHeartShards(g, S) {
  for (const sh of S.shards) {
    const tau = S.clock - sh.t0;
    if (tau < 0 || tau > 0.9) continue;
    const p = heartPos(sh.idx);
    g.save();
    g.globalAlpha = 1 - seg(tau, 0.5, 0.9);
    for (let i = 0; i < 8; i++) {
      const a = hash(i + 80) * Math.PI * 2;
      const sp = 90 + 130 * hash(i + 90);
      const X = p.x + Math.cos(a) * sp * tau;
      const Y = p.y + Math.sin(a) * sp * tau + 650 * tau * tau;
      const s = 6 + 6 * hash(i + 100);
      g.save();
      g.translate(X, Y);
      g.rotate(tau * (6 + i) * (i % 2 ? 1 : -1));
      px(g, '#1c1c24', -s / 2 - 2, -s / 2 - 2, s + 4, s + 4);
      px(g, i % 2 ? '#b01828' : '#d02828', -s / 2, -s / 2, s, s);
      g.restore();
    }
    g.restore();
  }
}

// Red edges: a damage flash that fades smoothly, and a faint ring of anger during the fury lighting.
export function drawVignette(g, S) {
  const hit = S.hurtT < 0.8 ? (1 - seg(S.hurtT, 0, 0.8)) * 0.7 : 0;
  const base = 0.14 * seg(S.furyT, 0, 0.5) * (1 - seg(S.furyT, 2.0, 2.3));
  const a = Math.max(hit, base);
  if (a <= 0.005) return;
  g.save();
  const grd = g.createRadialGradient(640, 360, 260, 640, 360, 780);
  grd.addColorStop(0, 'rgba(220,0,0,0)');
  grd.addColorStop(1, 'rgba(220,0,0,1)');
  g.globalAlpha = clamp01(a);
  g.fillStyle = grd;
  g.fillRect(0, 0, 1280, 720);
  g.restore();
}


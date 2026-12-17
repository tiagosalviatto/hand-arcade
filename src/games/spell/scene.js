// World layers of the spell duel: the room, the printer's extras (ward tray, charge glow orb and pips),
// the player's hand with its sign ring, charge pips, ward arc and shield, the lock chip, and the projectiles.
// Pure canvas drawing driven by the view's state S (never reads anything back from g).
import {
  clamp01, lerp, seg, hash, easeOutBack, px, disc, arc, glow, withAlpha, outlined,
} from './util.js';
import {
  PX, PY, PS, PRINTER_FRONT, MOUTH, PRINTER_PIPS, HX, HY, RING_R, PIP_R, WARD_R0, WARD_R1, WARD_STAM_R, WARD_HALF,
  HAND_TIP, HAND_HIT, LABEL, LOCK, MEND, BROKEN, W, H,
} from './layout.js';
import { SIGNS } from './text.js';
import { rigFor } from './rigs/index.js';

// A sign that has been read for less than this long (a stray read on the way between two signs) shows no label,
// no commit glow and no tint: it must cost nothing visible.
export const SIGN_SHOW_AFTER = 0.3;

export const PLAYER_LV = ['#6fd8ff', '#6fd8ff', '#c070ff', '#ffd040'];   // by charge level 0..3
export const PRINTER_LV = ['#b060ff', '#b060ff', '#ff9a20', '#ff3a30'];
export const BURST_COLOR = '#38e0ff';      // the burst tell (cold cyan: a spark is orange, a blast purple to red)
export const REPAIR_COLOR = '#58e070';     // the repair
const NO_FINGERS = [];

// ---------------------------------------------------------------- room

export function drawBackground(g, art, S) {
  const light = S.light;
  g.save();
  const wall = g.createLinearGradient(0, 0, 0, 480);
  wall.addColorStop(0, '#131a29');
  wall.addColorStop(1, '#232d44');
  g.fillStyle = wall;
  g.fillRect(-14, -14, W + 28, 494);
  px(g, '#1b2438', -14, 404, W + 28, 70);
  px(g, '#2f3b58', -14, 400, W + 28, 4);
  // window with a night skyline
  const wx = 500;
  const wy = 130;
  const ww = 300;
  const wh = 215;
  px(g, '#10141f', wx - 10, wy - 10, ww + 20, wh + 20);
  const sky = g.createLinearGradient(0, wy, 0, wy + wh);
  sky.addColorStop(0, '#0b1430');
  sky.addColorStop(1, '#22335f');
  g.fillStyle = sky;
  g.fillRect(wx, wy, ww, wh);
  disc(g, wx + 235, wy + 50, 20, '#eef3ff', null);
  for (let i = 0; i < 11; i++) {
    const bh = 40 + hash(i + 3) * 70;
    const bx = wx + 4 + i * 27;
    px(g, '#080d1c', bx, wy + wh - bh, 24, bh);
    for (let r = 0; r < 5; r++) {
      for (let c = 0; c < 3; c++) {
        if (hash(i * 17 + r * 5 + c) > 0.62) px(g, '#f4d878', bx + 3 + c * 7, wy + wh - bh + 6 + r * 11, 4, 5);
      }
    }
  }
  px(g, '#10141f', wx + ww / 2 - 4, wy, 8, wh);
  px(g, '#2a3350', wx - 20, wy + wh + 10, ww + 40, 12);
  // desk
  const desk = g.createLinearGradient(0, 472, 0, H);
  desk.addColorStop(0, '#54402f');
  desk.addColorStop(0.45, '#3a2b22');
  desk.addColorStop(1, '#241a15');
  g.fillStyle = desk;
  g.fillRect(-14, 472, W + 28, H - 472 + 14);
  px(g, '#1d1410', -14, 472, W + 28, 6);
  px(g, 'rgba(255,230,200,0.12)', -14, 478, W + 28, 2);
  art.draw(g, 'mug', 700, 530, 60, { alpha: 0.9 });
  art.draw(g, 'stapler', 620, 538, 68, { alpha: 0.9 });
  // fluorescent tube
  const v = Math.round(110 + 130 * light);
  px(g, '#2a3350', 484, -14, 312, 34);
  px(g, `rgb(${v},${v},${Math.min(255, v + 12)})`, 496, 4, 288, 12);
  g.restore();
  // mood lighting: a red wash while the printer is furious
  if (S.red > 0.01) {
    g.save();
    g.globalCompositeOperation = 'lighter';
    g.fillStyle = `rgba(120,10,5,${0.16 * S.red})`;
    g.fillRect(-14, -14, W + 28, H + 28);
    g.restore();
  }
}

export function drawVignette(g, S) {
  const a = Math.max(S.hurtT < 0.8 ? (1 - seg(S.hurtT, 0, 0.8)) * 0.65 : 0, S.moodFlash < 1.2 ? 0.14 * (1 - seg(S.moodFlash, 0, 1.2)) : 0);
  if (a <= 0.005) return;
  g.save();
  const grd = g.createRadialGradient(640, 360, 260, 640, 360, 780);
  grd.addColorStop(0, 'rgba(220,0,0,0)');
  grd.addColorStop(1, 'rgba(220,0,0,1)');
  g.globalAlpha = clamp01(a);
  g.fillStyle = grd;
  g.fillRect(0, 0, W, H);
  g.restore();
}

// ---------------------------------------------------------------- printer layer

function pip(g, x, y, level, filled, pop, t, palette, scale) {
  const sc = scale * (pop < 0.4 ? 0.4 + 0.6 * easeOutBack(pop / 0.35) : 1);
  const col = palette[level];
  g.save();
  g.translate(x, y);
  g.scale(sc, sc);
  if (!filled) {
    disc(g, 0, 0, 13, 'rgba(8,12,24,0.7)', 'rgba(255,255,255,0.3)', 3);
    g.restore();
    return;
  }
  const r = 13 + level * 3;
  glow(g, 0, 0, r * 2.6, col, 0.55 + 0.1 * level);
  if (level >= 3) {
    g.save();
    g.globalCompositeOperation = 'lighter';
    g.fillStyle = withAlpha(col, 0.55);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + t * 1.5;
      g.beginPath();
      g.moveTo(Math.cos(a - 0.12) * r, Math.sin(a - 0.12) * r);
      g.lineTo(Math.cos(a) * r * 2.1, Math.sin(a) * r * 2.1);
      g.lineTo(Math.cos(a + 0.12) * r, Math.sin(a + 0.12) * r);
      g.closePath();
      g.fill();
    }
    g.restore();
  }
  disc(g, 0, 0, r, col, '#10131c', 3);
  disc(g, -r * 0.3, -r * 0.3, r * 0.35, 'rgba(255,255,255,0.75)', null);
  if (level >= 2) {
    const a = t * 4;
    disc(g, Math.cos(a) * (r + 7), Math.sin(a) * (r + 7), 3.5, '#ffffff', null);
  }
  g.restore();
}

function drawPrinterWard(g, S) {
  const a = S.pShield;
  const broken = S.pBrokenT < 0.7;
  if (a < 0.02 && !broken) return;
  const cx = PX + 40;
  const cy = PY + 14;
  const R = 246;
  const half = 0.62;
  g.save();
  g.translate(cx, cy);
  if (broken) {
    // shards flying out
    const tau = S.pBrokenT;
    g.globalAlpha = 1 - seg(tau, 0.2, 0.7);
    for (let i = 0; i < 12; i++) {
      const ang = Math.PI + (hash(i + 5) - 0.5) * 2 * half;
      const d = R + tau * (120 + 160 * hash(i + 9));
      const sx = Math.cos(ang) * d;
      const sy = Math.sin(ang) * d + 300 * tau * tau;
      g.save();
      g.translate(sx, sy);
      g.rotate(tau * (4 + i));
      px(g, i % 2 ? '#e8dcb0' : '#a59e84', -9, -5, 18, 10);
      g.restore();
    }
    g.restore();
    return;
  }
  const sc = easeOutBack(a);
  g.scale(sc, sc);
  g.globalAlpha = clamp01(a * 1.3);
  const flash = S.pBlockT < 0.3 ? 1 - S.pBlockT / 0.3 : 0;
  arc(g, 0, 0, R, Math.PI - half, Math.PI + half, '#1c1c24', 34);
  arc(g, 0, 0, R, Math.PI - half, Math.PI + half, flash > 0 ? '#ffffff' : '#e8dcb0', 26);
  arc(g, 0, 0, R - 8, Math.PI - half, Math.PI + half, '#a59e84', 8);
  arc(g, 0, 0, R + 9, Math.PI - half, Math.PI + half, '#fff6d0', 4);
  g.globalCompositeOperation = 'lighter';
  arc(g, 0, 0, R + 4, Math.PI - half, Math.PI + half, withAlpha('#ffd040', 0.25 + 0.4 * flash), 18);
  g.restore();
}

// Burst tell: a ring of small cyan orbs spinning fast around the mouth, one per shot still to fire (at least
// two), pulsing faster as the wind-up ends. Nothing like the single orange spark.
function drawBurstOrbs(g, S, snap, k) {
  const t = S.clock;
  const n = Math.max(2, Math.min(5, Math.round(snap.burstLeft || 0) || 2));
  const cx = MOUTH.x - 44;
  const cy = MOUTH.y - 40;
  const r = 22 + 10 * k;
  glow(g, cx, cy, 70 + 50 * k, BURST_COLOR, 0.35 + 0.4 * k);
  for (let i = 0; i < n; i++) {
    const a = t * (9 + 8 * k) + (i / n) * Math.PI * 2;
    const x = cx + Math.cos(a) * r;
    const y = cy + Math.sin(a) * r * 0.8;
    glow(g, x, y, 26, BURST_COLOR, 0.7);
    disc(g, x, y, 5 + 3 * k, '#e8ffff', BURST_COLOR, 2);
  }
  disc(g, cx, cy, 4 + 5 * k, '#ffffff', null);
}

// Repair: a green progress ring around the villain and small plus signs drifting up.
function drawRepairFx(g, S, snap) {
  const st = snap.printerState;
  const t = S.clock;
  if (st === 'repair') {
    const k = clamp01(1 - (snap.printerTimer || 0) / Math.max(0.01, snap.printerTotal || 1));
    g.save();
    g.globalAlpha = 0.85;
    arc(g, PX, PY, 236, 0, Math.PI * 2, 'rgba(10,30,14,0.5)', 14, 'butt');
    arc(g, PX, PY, 236, -Math.PI / 2, -Math.PI / 2 + k * Math.PI * 2, REPAIR_COLOR, 10, 'butt');
    g.restore();
    for (let i = 0; i < 6; i++) {
      const ph = (t * 0.7 + hash(i + 21)) % 1;
      const x = PX - 150 + hash(i + 3) * 300;
      const y = PY + 120 - ph * 300;
      const sz = 12 + 8 * hash(i + 8);
      g.save();
      g.globalAlpha = Math.sin(ph * Math.PI) * 0.9;
      px(g, '#10301a', x - sz / 2 - 2, y - 3, sz + 4, 10);
      px(g, '#10301a', x - 3, y - sz / 2 - 2, 10, sz + 4);
      px(g, REPAIR_COLOR, x - sz / 2, y - 1, sz, 6);
      px(g, REPAIR_COLOR, x - 1, y - sz / 2, 6, sz);
      g.restore();
    }
  }
}

function drawPrinterOrb(g, S, snap) {
  const st = snap.printerState;
  const lv = snap.printerCharge || 0;
  const t = S.clock;
  if (st === 'burst') {
    drawBurstOrbs(g, S, snap, clamp01(1 - (snap.printerTimer || 0) / Math.max(0.01, snap.printerTotal || 1)));
  } else if (snap.burstLeft > 0) {
    drawBurstOrbs(g, S, snap, 0.5);
  } else if (st === 'spark') {
    const k = clamp01(1 - snap.printerTimer / Math.max(0.01, snap.printerTotal));
    const x = MOUTH.x - 36;
    const y = MOUTH.y - 34;
    glow(g, x, y, 30 + 34 * k, '#ff9a20', 0.5 + 0.4 * k);
    disc(g, x, y, 6 + 10 * k, '#ffd9a0', '#ff7a20', 2);
  } else if (st === 'blast') {
    const k = clamp01(1 - snap.printerTimer / Math.max(0.01, snap.printerTotal));
    const x = MOUTH.x - 44;
    const y = MOUTH.y - 40;
    const col = PRINTER_LV[Math.max(1, lv)];
    const r = (12 + 26 * k) * (0.8 + 0.2 * lv);
    glow(g, x, y, r * 3.4, col, 0.6 + 0.3 * k);
    disc(g, x + Math.sin(t * 50) * 2, y + Math.cos(t * 43) * 2, r, '#1a0f2a', col, 4);
    disc(g, x - r * 0.25, y - r * 0.25, r * 0.3, withAlpha('#ffffff', 0.7), null);
  }
}

export function drawPrinterLayer(g, S, env, snap) {
  g.save();
  g.fillStyle = 'rgba(0,0,0,0.38)';
  g.beginPath();
  g.ellipse(PX, 506, 205, 22, 0, 0, Math.PI * 2);
  g.fill();
  g.restore();
  rigFor(S.vil.id)(g, PX, PY, PS, S.pose);
  drawPrinterWard(g, S);
  drawRepairFx(g, S, snap);
  drawPrinterOrb(g, S, snap);
  // charge pips, growing with each level
  const lv = snap.printerCharge || 0;
  for (let i = 0; i < 3; i++) {
    pip(g, PRINTER_PIPS.x + (i - 1) * PRINTER_PIPS.dx, PRINTER_PIPS.y, i + 1, i < lv, S.pPipPop[i], S.clock, PRINTER_LV, 0.8);
  }
}

// ---------------------------------------------------------------- player layer

const handOpts = {
  state: 'ok', alpha: 1, color: undefined, progress: 0, progressColor: undefined, highlight: NO_FINGERS,
  glowStrength: undefined, fillAlpha: undefined, lineWidth: undefined,
};

function handStyle(S, snap, o) {
  o.alpha = S.handA;
  o.color = undefined;
  o.progress = 0;
  o.progressColor = undefined;
  o.highlight = NO_FINGERS;
  o.glowStrength = undefined;
  o.fillAlpha = undefined;
  o.lineWidth = undefined;
  const sign = snap.sign;
  const read = snap.signRead;
  if (S.hurtT < 0.55) {
    const k = S.hurtT / 0.55;
    o.color = '#ff4040';
    o.alpha = S.handA * (0.95 * (1 - k) + 0.3 * k);
    o.fillAlpha = 0.3 * (1 - k);
    o.glowStrength = 2 * (1 - k) + 0.3;
    return o;
  }
  if (snap.playerAction === 'stun') {
    o.color = '#ff6a6a';
    o.glowStrength = 0.5;
  } else if (snap.playerAction === 'windup') {
    o.color = PLAYER_LV[snap.windupLevel];
    o.glowStrength = 1.4 + 0.6 * Math.sin(S.clock * 18);
    o.fillAlpha = 0.18;
  } else if (snap.playerAction === 'recover') {
    o.color = '#9aa4c0';
    o.alpha = S.handA * 0.7;
    o.glowStrength = 0.3;
  } else if (sign !== 'none' && SIGNS[sign] && snap.signAge >= SIGN_SHOW_AFTER) {
    o.color = SIGNS[sign].color;
    o.glowStrength = 1.1 + 0.2 * snap.charge * (sign === 'gather' ? 1 : 0);
  }
  if (read !== 'none' && SIGNS[read]) {
    o.highlight = SIGNS[read].fingers;
    o.progress = sign === read ? 1 : snap.signProgress;
    o.progressColor = SIGNS[read].color;
  }
  return o;
}

function drawAura(g, S, snap) {
  const lv = snap.charge;
  const t = S.clock;
  // soft light under the hand
  glow(g, S.handX, S.handY, 230, '#5ac8dc', 0.16);
  if (lv <= 0) return;
  const col = PLAYER_LV[lv];
  const pulse = 0.85 + 0.15 * Math.sin(t * (5 + 2 * lv));
  glow(g, S.handX, S.handY, (110 + 48 * lv) * pulse, col, 0.2 + 0.1 * lv);
  if (lv >= 2) {
    g.save();
    g.globalCompositeOperation = 'lighter';
    g.strokeStyle = withAlpha(col, 0.5);
    g.lineWidth = 3;
    for (let i = 0; i < lv * 2; i++) {
      const a = t * (1.4 + 0.5 * lv) + (i / (lv * 2)) * Math.PI * 2;
      const r = 120 + 12 * Math.sin(t * 3 + i);
      g.beginPath();
      g.arc(S.handX, S.handY, r, a, a + 0.35);
      g.stroke();
    }
    g.restore();
  }
  if (lv >= 3) {
    g.save();
    g.globalCompositeOperation = 'lighter';
    g.fillStyle = withAlpha(col, 0.22);
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 - t * 0.9;
      g.beginPath();
      g.moveTo(S.handX + Math.cos(a - 0.1) * 80, S.handY + Math.sin(a - 0.1) * 80);
      g.lineTo(S.handX + Math.cos(a) * 190, S.handY + Math.sin(a) * 190);
      g.lineTo(S.handX + Math.cos(a + 0.1) * 80, S.handY + Math.sin(a + 0.1) * 80);
      g.closePath();
      g.fill();
    }
    g.restore();
  }
}

// The ring around the hand: which sign is being read, and how far its commit is.
function drawSignRing(g, S, snap) {
  const cx = S.handX;
  const cy = S.handY;
  arc(g, cx, cy, RING_R, 0, Math.PI * 2, 'rgba(255,255,255,0.13)', 8);
  const read = snap.signRead;
  if (read === 'none' || !SIGNS[read]) return;
  const col = SIGNS[read].color;
  const committed = snap.sign === read;
  const shown = snap.signAge >= SIGN_SHOW_AFTER;
  const frac = committed ? 1 : snap.signProgress;
  if (frac > 0.002) arc(g, cx, cy, RING_R, -Math.PI / 2, -Math.PI / 2 + frac * Math.PI * 2, col, 10);
  if (!shown) return;
  if (committed) {
    g.save();
    g.globalCompositeOperation = 'lighter';
    g.globalAlpha = 0.3 + 0.12 * Math.sin(S.clock * 9);
    arc(g, cx, cy, RING_R, 0, Math.PI * 2, col, 22);
    g.restore();
  }
  // label pill (what the camera reads, not an instruction)
  const name = SIGNS[read].name;
  const w = 36 + name.length * 13;
  g.save();
  g.globalAlpha = 0.9;
  px(g, 'rgba(6,12,24,0.8)', LABEL.x - w / 2, LABEL.y - 16, w, 32);
  g.globalAlpha = 1;
  g.fillStyle = col;
  g.fillRect(LABEL.x - w / 2, LABEL.y + 14, w * frac, 3);
  g.restore();
  outlined(g, name, LABEL.x, LABEL.y, 22, committed ? '#ffffff' : col);
}

function drawChargePips(g, S, snap) {
  const lv = snap.charge;
  for (let i = 0; i < 3; i++) {
    const a = -Math.PI / 2 + (i - 1) * 0.42;
    const x = S.handX + Math.cos(a) * PIP_R;
    const y = S.handY + Math.sin(a) * PIP_R;
    pip(g, x, y, i + 1, i < lv, S.pipPop[i], S.clock, PLAYER_LV, 1);
  }
  // progress of the next level (gathering)
  if (snap.gatherProgress > 0.01 && lv < 3) {
    const i = lv;
    const a = -Math.PI / 2 + (i - 1) * 0.42;
    const x = S.handX + Math.cos(a) * PIP_R;
    const y = S.handY + Math.sin(a) * PIP_R;
    arc(g, x, y, 21, -Math.PI / 2, -Math.PI / 2 + snap.gatherProgress * Math.PI * 2, PLAYER_LV[i + 1], 5);
  }
}

function sector(g, r0, r1, a0, a1) {
  g.beginPath();
  g.arc(0, 0, r1, a0, a1);
  g.arc(0, 0, r0, a1, a0, true);
  g.closePath();
}

// The ward: stamina arc (always), the shield body while it is up, the perfect-window shimmer, and the
// broken state.
function drawWard(g, S, snap) {
  const A = WARD_HALF;
  const cx = S.handX;
  const cy = S.handY;
  const frac = clamp01(snap.wardStamina / S.wardMax);
  g.save();
  g.translate(cx, cy);
  if (S.shield > 0.02) {
    const sc = easeOutBack(S.shield);
    g.save();
    g.scale(sc, sc);
    g.globalAlpha = clamp01(S.shield * 1.2);
    const rows = 2;
    for (let r = 0; r < rows; r++) {
      const ra = lerp(WARD_R0, WARD_R1, r / rows);
      const rb = lerp(WARD_R0, WARD_R1, (r + 1) / rows);
      for (let c = 0; c < 8; c++) {
        const da = (2 * A) / 8;
        const aa = -A + (c + (r % 2 ? 0.5 : 0)) * da;
        const a0 = Math.max(-A, aa);
        const a1 = Math.min(A, aa + da);
        if (a1 <= a0) continue;
        sector(g, ra, rb, a0, a1);
        g.fillStyle = (c + r) % 2 ? 'rgba(80,130,245,0.6)' : 'rgba(40,90,205,0.6)';
        g.fill();
        g.lineWidth = 3;
        g.strokeStyle = 'rgba(190,215,255,0.85)';
        g.stroke();
      }
    }
    sector(g, WARD_R0, WARD_R1, -A, A);
    g.lineWidth = 5;
    g.lineJoin = 'round';
    g.strokeStyle = '#1c1c24';
    g.stroke();
    // perfect window: the shield flares for the first perfectWindow seconds after it goes up
    const pk = snap.wardUp ? 1 - clamp01(snap.wardUpFor / S.perfectWindow) : 0;
    g.globalCompositeOperation = 'lighter';
    g.strokeStyle = withAlpha('#fff6a0', 0.15 + 0.7 * pk);
    g.lineWidth = 8 + 14 * pk;
    g.beginPath();
    g.arc(0, 0, WARD_R1 + 3, -A, A);
    g.stroke();
    if (S.blockT < 0.3) {
      g.globalAlpha = 1 - S.blockT / 0.3;
      g.fillStyle = 'rgba(200,230,255,0.55)';
      sector(g, WARD_R0, WARD_R1, -A, A);
      g.fill();
    }
    g.restore();
  }
  // stamina arc
  const base = snap.wardBroken ? 'rgba(255,60,60,0.25)' : 'rgba(255,255,255,0.16)';
  arc(g, 0, 0, WARD_STAM_R, -A, A, '#10131c', 14, 'butt');
  arc(g, 0, 0, WARD_STAM_R, -A, A, base, 10, 'butt');
  if (!snap.wardBroken && frac > 0.003) {
    const col = frac > 0.5 ? '#6aa8ff' : frac > 0.25 ? '#ffc850' : '#ff5040';
    arc(g, 0, 0, WARD_STAM_R, -A, -A + frac * 2 * A, col, 10, 'butt');
  }
  if (snap.wardBroken) {
    // broken: dashed red arc that refills as the cooldown runs, with crack marks
    const kk = 1 - clamp01(snap.wardBrokenLeft / S.breakCooldown);
    g.save();
    g.setLineDash([10, 8]);
    arc(g, 0, 0, WARD_STAM_R, -A, A, 'rgba(255,70,60,0.9)', 8, 'butt');
    g.setLineDash([]);
    arc(g, 0, 0, WARD_STAM_R + 12, -A, -A + kk * 2 * A, '#ff9080', 4, 'butt');
    g.strokeStyle = '#ff5040';
    g.lineWidth = 3;
    for (let i = 0; i < 5; i++) {
      const ang = -A + ((i + 0.5) / 5) * 2 * A;
      const x0 = Math.cos(ang) * (WARD_STAM_R - 22);
      const y0 = Math.sin(ang) * (WARD_STAM_R - 22);
      const j = (hash(i + 11) - 0.5) * 16;
      g.beginPath();
      g.moveTo(x0, y0);
      g.lineTo(x0 + 8 + j, y0 + 14);
      g.lineTo(x0 - 6, y0 + 26 + j);
      g.stroke();
    }
    g.restore();
  }
  g.restore();
}

function drawBrokenChip(g, S, snap, env) {
  if (!snap.wardBroken) return;
  const w = 232;
  env.kit.panel(g, BROKEN.x - w / 2, BROKEN.y - 20, w, 40, { sunken: true });
  env.kit.text(g, `${env.TEXT.wardBroken} ${snap.wardBrokenLeft.toFixed(1)} s`, BROKEN.x, BROKEN.y, {
    size: 18, bold: true, align: 'center', baseline: 'middle', color: env.kit.PAL.red,
  });
}

// "Why does nothing happen": the player is locked (wind-up, recovery, stun).
function drawLockChip(g, S, snap, env) {
  if (S.lockA < 0.02) return;
  const { kit, TEXT } = env;
  const w = 250;
  const h = 44;
  const x = LOCK.x - w / 2;
  const y = LOCK.y - h / 2;
  const act = S.lockKind;
  g.save();
  g.globalAlpha = clamp01(S.lockA);
  kit.panel(g, x, y, w, h, { sunken: true });
  // padlock icon
  const ix = x + 24;
  const iy = y + h / 2;
  const col = act === 'stun' ? '#c00000' : act === 'windup' ? '#c08000' : '#505870';
  px(g, '#1c1c24', ix - 10, iy - 2, 20, 16);
  px(g, col, ix - 8, iy, 16, 12);
  arc(g, ix, iy - 3, 6, Math.PI, 0, '#1c1c24', 4, 'butt');
  kit.text(g, TEXT.lock[act] || '', x + 46, y + h / 2 - 3, { size: 20, bold: true, baseline: 'middle', color: kit.PAL.text });
  const frac = snap.actionTotal > 0 ? clamp01(snap.actionTimer / snap.actionTotal) : 0;
  px(g, '#808080', x + 46, y + h - 12, w - 58, 5);
  px(g, col, x + 46, y + h - 12, (w - 58) * frac, 5);
  g.restore();
}

function drawMend(g, S, snap, env) {
  const k = snap.mendProgress;
  if (k <= 0.001 && S.healT > 1) return;
  const { kit, art } = env;
  const w = 220;
  art.draw(g, 'coffee', MEND.x - w / 2 - 22, MEND.y, 36 + (k > 0 ? Math.sin(S.clock * 12) * 2 : 0));
  kit.bar(g, MEND.x - w / 2, MEND.y - 10, w, 20, k, { color: kit.PAL.green });
}

function drawEmptySlot(g, S, env) {
  g.save();
  g.strokeStyle = 'rgba(255,255,255,0.35)';
  g.lineWidth = 4;
  g.setLineDash([14, 12]);
  g.lineDashOffset = -S.clock * 20;
  g.beginPath();
  g.arc(S.handX, S.handY, 130, 0, Math.PI * 2);
  g.stroke();
  g.restore();
  env.kit.text(g, env.TEXT.showHand, S.handX, S.handY + 8, { size: 30, bold: true, align: 'center', color: '#ffffff' });
}

export function drawPlayerLayer(g, S, env, snap) {
  drawAura(g, S, snap);
  if (S.ptsValid && S.handA > 0.01 && env.ghost && typeof env.ghost.draw === 'function') {
    env.ghost.draw(g, S.pts, handStyle(S, snap, handOpts));
  } else if (!S.ptsValid) {
    drawEmptySlot(g, S, env);
  }
  drawSignRing(g, S, snap);
  drawChargePips(g, S, snap);
  drawWard(g, S, snap);
  drawBrokenChip(g, S, snap, env);
  drawLockChip(g, S, snap, env);
  drawMend(g, S, snap, env);
  // heal: coffee cup rising above the hand
  if (S.healT < 0.9) {
    const out = 1 - seg(S.healT, 0.55, 0.85);
    const sc = Math.max(0.001, easeOutBack(seg(S.healT, 0, 0.3)) * out);
    g.save();
    g.translate(S.handX, S.handY - 200);
    g.scale(sc, sc);
    g.globalAlpha = clamp01(out);
    env.art.draw(g, 'coffee', 0, 0, 90);
    g.restore();
  }
}

// ---------------------------------------------------------------- projectiles

function trail(g, x0, y0, x1, y1, color, n, r) {
  g.save();
  g.globalCompositeOperation = 'lighter';
  for (let i = 1; i <= n; i++) {
    const k = i / (n + 1);
    g.globalAlpha = (1 - k) * 0.5;
    disc(g, lerp(x0, x1, k), lerp(y0, y1, k), r * (1 - k * 0.7), color, null);
  }
  g.restore();
}

function playerPos(t, lift) {
  return {
    x: lerp(HAND_TIP.x, PRINTER_FRONT.x, t),
    y: lerp(HAND_TIP.y, PRINTER_FRONT.y, t) - Math.sin(Math.PI * t) * lift,
  };
}

function printerPos(t, lift) {
  return {
    x: lerp(MOUTH.x, HAND_HIT.x, t),
    y: lerp(MOUTH.y, HAND_HIT.y, t) - Math.sin(Math.PI * t) * lift,
  };
}

export function drawProjectiles(g, S, env, snap) {
  const list = snap.projectiles || [];
  for (let i = 0; i < list.length; i++) {
    const p = list[i];
    const t = clamp01(1 - p.left / Math.max(0.001, p.total));
    if (p.owner === 'player') {
      const lv = p.level;
      const col = PLAYER_LV[lv];
      const lift = 30 + lv * 8;
      const q = playerPos(t, lift);
      const back = playerPos(Math.max(0, t - 0.22), lift);
      trail(g, q.x, q.y, back.x, back.y, col, 7, 10 + lv * 6);
      const r = p.kind === 'spark' ? 11 : 20 + lv * 9;
      glow(g, q.x, q.y, r * 3, col, 0.7);
      disc(g, q.x, q.y, r, col, '#ffffff', 3);
      disc(g, q.x, q.y, r * 0.45, '#ffffff', null);
      if (lv >= 2) {
        g.save();
        g.globalCompositeOperation = 'lighter';
        g.strokeStyle = withAlpha(col, 0.7);
        g.lineWidth = 3;
        for (let k = 0; k < 3 + lv; k++) {
          const a = S.clock * 9 + (k / (3 + lv)) * Math.PI * 2;
          g.beginPath();
          g.moveTo(q.x + Math.cos(a) * r, q.y + Math.sin(a) * r);
          g.lineTo(q.x + Math.cos(a) * (r + 12 + 6 * lv), q.y + Math.sin(a) * (r + 12 + 6 * lv));
          g.stroke();
        }
        g.restore();
      }
    } else {
      const q = printerPos(t, 70);
      const back = printerPos(Math.max(0, t - 0.2), 70);
      if (p.kind === 'spark') {
        trail(g, q.x, q.y, back.x, back.y, '#ffb060', 5, 9);
        env.art.draw(g, 'paper_ball', q.x, q.y, 46, { rot: S.clock * 12 + p.id });
      } else {
        const col = PRINTER_LV[p.level];
        trail(g, q.x, q.y, back.x, back.y, col, 8, 16 + 6 * p.level);
        glow(g, q.x, q.y, 70 + 26 * p.level, col, 0.55);
        env.art.draw(g, 'toner_blast', q.x, q.y, 62 + 30 * p.level, { rot: S.clock * 3 });
      }
    }
  }
}


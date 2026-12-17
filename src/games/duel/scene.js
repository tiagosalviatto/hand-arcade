// World layers of the duel: the printer and its attack telegraphs, the player's hand with the
// shield, and the projectiles and impacts. Ported from the approved prototype (proposta/mock/duel.js)
// but driven by the view's state `S` instead of a scripted timeline. Pure canvas drawing.
import {
  clamp01, lerp, seg, hash, fract, easeOutCubic, easeOutQuad, easeOutBack, easeInOut,
  px, disc, ellipseFill, star, burst,
} from './util.js';
import {
  PX, PY, PS, PRINTER_FRONT, MOUTH, WEAK, ORB, RING, SC, SHIELD, WAVE_O, heartPos,
} from './layout.js';

const ATTACK_COLOR = { jam: '#ff9a20', toner: '#b060ff', tray: '#ffd040' };
const POSE_FINGERS = { victory: ['index', 'middle'], thumb_up: ['thumb'] };
const NO_FINGERS = [];

// ---------------------------------------------------------------- printer layer

export function drawPrinterLayer(g, S, env) {
  ellipseFill(g, PX, 506, 205, 22, 'rgba(0,0,0,0.38)');
  drawTimerRing(g, S);
  env.drawPrinter(g, PX, PY, PS, S.pose);
  drawSuction(g, S);
  drawReticle(g, S);
}

function drawTimerRing(g, S) {
  if (!S.attack) return;
  let alpha;
  let k;
  if (S.phase === 'telegraph') {
    alpha = 1;
    k = clamp01(S.attackT / S.L);
  } else if (S.phase === 'resolve') {
    alpha = 1 - seg(S.resolveT, 0, 0.25);
    k = clamp01(S.counterAt / S.L);
  } else {
    return;
  }
  if (alpha <= 0.01) return;
  const color = ATTACK_COLOR[S.attack] || '#fff';
  const R = RING.r * (1 + 0.1 * (1 - k)); // the ring closes in as the attack gets closer
  g.save();
  g.globalAlpha = alpha;
  g.lineCap = 'round';
  g.lineWidth = 10;
  g.strokeStyle = 'rgba(255,255,255,0.14)';
  g.beginPath();
  g.arc(RING.x, RING.y, R, 0, Math.PI * 2);
  g.stroke();
  g.strokeStyle = color;
  g.beginPath();
  g.arc(RING.x, RING.y, R, -Math.PI / 2, -Math.PI / 2 + k * Math.PI * 2);
  g.stroke();
  g.globalCompositeOperation = 'lighter';
  g.globalAlpha = alpha * 0.35;
  g.lineWidth = 22;
  g.beginPath();
  g.arc(RING.x, RING.y, R, -Math.PI / 2, -Math.PI / 2 + k * Math.PI * 2);
  g.stroke();
  g.restore();
}

// Dark toner dust sucked into (cx, cy) from radius R.
function suction(g, cx, cy, R, u, n, intensity) {
  if (intensity <= 0.01) return;
  g.save();
  for (let i = 0; i < n; i++) {
    const ph = fract(u * 0.8 + i / n + hash(i) * 0.37);
    const ang = hash(i + 40) * Math.PI * 2 + ph * 2.2;
    const r = R * Math.pow(1 - ph, 1.7) + 10;
    const sz = 2.5 + 4.5 * hash(i + 12) * (0.4 + ph);
    g.globalAlpha = clamp01(ph * 5) * intensity * 0.95;
    disc(g, cx + Math.cos(ang) * r, cy + Math.sin(ang) * r * 0.8, sz, i % 3 === 0 ? '#3a2060' : '#25182f', '#8a50d0', 1.5);
  }
  g.restore();
}

function drawSuction(g, S) {
  if (S.attack !== 'toner') return;
  let k;
  if (S.phase === 'telegraph') k = seg(S.attackT, 0, 0.3);
  else if (S.phase === 'resolve' && S.outcome === 'interrupted') k = S.pendingImpact ? 1 : 0;
  else return;
  suction(g, PX - 10, 360, 330, S.clock, 30, k);
}

// A target mark on the weak spot while the tray is open.
function drawReticle(g, S) {
  if (S.attack !== 'tray' || S.outcome === 'crit') return;
  const k = S.pose.tray;
  if (k < 0.3) return;
  const pulse = 0.5 + 0.5 * Math.sin(S.clock * 8);
  g.save();
  g.globalAlpha = (k - 0.3) / 0.7 * 0.9;
  g.strokeStyle = '#fff6a0';
  g.lineWidth = 3;
  g.lineCap = 'round';
  const r = 30 + 5 * pulse;
  g.beginPath();
  g.arc(WEAK.x, WEAK.y, r, 0, Math.PI * 2);
  g.stroke();
  g.beginPath();
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + S.clock * 0.8;
    g.moveTo(WEAK.x + Math.cos(a) * (r + 4), WEAK.y + Math.sin(a) * (r + 4));
    g.lineTo(WEAK.x + Math.cos(a) * (r + 14), WEAK.y + Math.sin(a) * (r + 14));
  }
  g.stroke();
  g.restore();
}

// ---------------------------------------------------------------- player layer

const handOpts = {
  state: 'ok', alpha: 1, color: undefined, progress: 0, progressColor: undefined, highlight: NO_FINGERS,
  glowStrength: undefined, fillAlpha: undefined, lineWidth: undefined,
};

export function handStyle(S, env, o) {
  const T = env.T;
  o.alpha = S.handA;
  o.color = undefined;
  o.progress = 0;
  o.progressColor = undefined;
  o.highlight = NO_FINGERS;
  o.glowStrength = undefined;
  o.fillAlpha = undefined;
  o.lineWidth = undefined;
  const att = S.phase === 'telegraph' ? S.attack : null;
  if (S.hurtT < 0.55) {
    const k = S.hurtT / 0.55;
    o.color = '#ff4040';
    o.alpha = S.handA * (0.95 * (1 - k) + 0.3 * k);
    o.fillAlpha = 0.3 * (1 - k);
    o.glowStrength = 2 * (1 - k) + 0.3;
  } else if (att) {
    const req = T.POSE[att];
    const fingers = POSE_FINGERS[req] || NO_FINGERS;
    if (S.armed) {
      o.color = '#5dff7a';
      o.progress = 1;
      o.progressColor = '#9dffb4';
      o.highlight = fingers;
      o.glowStrength = 1.6 + 0.5 * Math.sin(S.clock * 14);
    } else if (S.progress > 0) {
      o.progress = S.progress;
      o.progressColor = '#ffe27a';
      o.highlight = fingers;
    } else {
      o.color = '#ffbf3f'; // wrong pose: amber nudge
      o.glowStrength = 0.9;
    }
  } else if (S.healProgress > 0) {
    o.progress = S.healProgress;
    o.progressColor = '#6dff90';
    o.highlight = POSE_FINGERS.thumb_up;
  }
  return o;
}

export function drawPlayerLayer(g, S, env) {
  const cx = S.handX;
  const cy = S.handY;
  // soft light under the hand
  g.save();
  g.globalCompositeOperation = 'lighter';
  const gl = g.createRadialGradient(cx, cy, 10, cx, cy, 230);
  gl.addColorStop(0, 'rgba(90,200,220,0.16)');
  gl.addColorStop(1, 'rgba(90,200,220,0)');
  g.fillStyle = gl;
  g.fillRect(cx - 230, cy - 230, 460, 460);
  g.restore();

  if (S.ptsValid && S.handA > 0.01 && env.ghost && typeof env.ghost.draw === 'function') {
    env.ghost.draw(g, S.pts, handStyle(S, env, handOpts));
  } else if (!S.ptsValid) {
    drawEmptySlot(g, S, env, cx, cy);
  }
  drawTipCharge(g, S, env);
  drawShield(g, S);
}

function drawEmptySlot(g, S, env, cx, cy) {
  g.save();
  g.strokeStyle = 'rgba(255,255,255,0.35)';
  g.lineWidth = 4;
  g.setLineDash([14, 12]);
  g.lineDashOffset = -S.clock * 20;
  g.beginPath();
  g.arc(cx, cy, 130, 0, Math.PI * 2);
  g.stroke();
  g.restore();
  env.kit.text(g, env.TEXT.showHand, cx, cy + 8, { size: 30, bold: true, align: 'center', color: '#ffffff' });
}

// Fingertips of a victory sign charge up while the pose is being held.
function drawTipCharge(g, S, env) {
  if (!S.ptsValid || S.phase !== 'telegraph' || S.attack !== 'tray' || S.progress <= 0) return;
  const k = S.progress;
  g.save();
  g.globalCompositeOperation = 'lighter';
  for (const tp of [S.pts[8], S.pts[12]]) {
    disc(g, tp.x, tp.y, 6 + 14 * k, `rgba(255,236,120,${0.35 + 0.4 * k})`, null);
  }
  g.restore();
}

function sectorPath(g, ra, rb, aa, bb) {
  g.beginPath();
  g.arc(0, 0, rb, aa, bb);
  g.arc(0, 0, ra, bb, aa, true);
  g.closePath();
}

export function shieldPoint(i) {
  const th = (((i * 3) % 8) - 3.5) * 0.15;
  const r = SHIELD.r1 + 4;
  return { x: SC.x + Math.cos(th) * r, y: SC.y + Math.sin(th) * r, th };
}

function drawShield(g, S) {
  const sc = easeOutBack(S.shield);
  if (S.shield < 0.02 || sc < 0.02) return;
  const A = SHIELD.half;
  g.save();
  g.translate(SC.x, SC.y);
  g.scale(sc, sc);
  g.globalAlpha = clamp01(S.shield * 1.2);
  const da = (2 * A) / 8;
  g.save();
  sectorPath(g, SHIELD.r0, SHIELD.r1, -A, A);
  g.clip();
  for (let r = 0; r < 2; r++) {
    const ra = lerp(SHIELD.r0, SHIELD.r1, r / 2);
    const rb = lerp(SHIELD.r0, SHIELD.r1, (r + 1) / 2);
    for (let c = -1; c < 9; c++) {
      const aa = -A + (c + (r % 2 ? 0.5 : 0)) * da;
      sectorPath(g, ra, rb, aa, aa + da);
      g.fillStyle = (c + r) % 2 ? 'rgba(80,130,245,0.62)' : 'rgba(40,90,205,0.62)';
      g.fill();
      g.lineWidth = 3;
      g.strokeStyle = 'rgba(190,215,255,0.85)';
      g.stroke();
    }
  }
  g.restore();
  sectorPath(g, SHIELD.r0, SHIELD.r1, -A, A);
  g.lineWidth = 5;
  g.lineJoin = 'round';
  g.strokeStyle = '#1c1c24';
  g.stroke();
  // flame emblem on the front brick
  px(g, '#ff8030', SHIELD.r1 - 28, -3, 14, 6);
  px(g, '#ffd040', SHIELD.r1 - 24, -9, 7, 6);
  g.globalCompositeOperation = 'lighter';
  g.strokeStyle = 'rgba(120,200,255,0.4)';
  g.lineWidth = 10;
  g.beginPath();
  g.arc(0, 0, SHIELD.r1 + 3, -A, A);
  g.stroke();
  g.restore();
}

// ---------------------------------------------------------------- projectiles and impacts

export function drawEffects(g, S, env) {
  drawJam(g, S, env);
  drawToner(g, S, env);
  drawShockwave(g, S);
  drawBolts(g, S);
  drawHeal(g, S, env);
}

function ballLaunch(i, S, FX) { return S.L - FX.BALL_FLIGHT + FX.BALL_GAP * i; }

// A volley of paper balls: loaded around the mouth during the telegraph, launched so the first one lands
// exactly when the telegraph ends (the moment the counter is judged), the rest a few frames later.
function drawJam(g, S, env) {
  if (S.attack !== 'jam') return;
  if (S.phase !== 'telegraph' && S.phase !== 'resolve' && S.phase !== 'over') return;
  const { art, FX } = env;
  const N = FX.BALL_COUNT;
  const a = S.attackT;
  const L = S.L;
  const hurt = S.outcome === 'hurt';
  const blocked = S.outcome === 'blocked';
  for (let i = 0; i < N; i++) {
    const launch = ballLaunch(i, S, FX);
    const land = L + FX.BALL_GAP * i;
    const ready = (L - FX.BALL_FLIGHT) * (i / N) * 0.9;
    if (a < ready) continue;
    const cx0 = MOUTH.x - 22 - (i % 3) * 24;
    const cy0 = MOUTH.y - 40 + Math.floor(i / 3) * 34 + Math.sin(S.clock * 9 + i * 1.7) * 3;
    const sp = shieldPoint(i);
    const hx = S.handX + 70 + (i % 2) * 14;
    const hy = S.handY - 60 + i * 22;
    if (a < launch) {
      const pop = easeOutBack(seg(a, ready, ready + 0.2));
      art.draw(g, 'paper_ball', cx0, cy0, 14 + 24 * pop, { rot: S.clock * 6 + i });
      continue;
    }
    if (a < land) {
      const s = (a - launch) / FX.BALL_FLIGHT;
      let tx;
      let ty;
      if (blocked) { tx = sp.x; ty = sp.y; } else if (hurt) { tx = hx; ty = hy; } else {
        tx = lerp(hx, sp.x, S.shield);
        ty = lerp(hy, sp.y, S.shield);
      }
      const e = s * s * (3 - 2 * s);
      const X = lerp(cx0, tx, e);
      const Y = lerp(cy0, ty, e) - Math.sin(Math.PI * s) * (60 + (i % 3) * 30);
      burst(g, a, launch, 0.25, MOUTH.x - 20, MOUTH.y, { n: 4, speed: 70, size: 5, colors: ['#fafafa', '#d8d8e0'], seed: i * 7 + 1, a0: Math.PI * 0.6, spread: Math.PI * 0.8, square: true, alpha: 0.8 });
      art.draw(g, 'paper_ball', X, Y, 34 + 14 * s, { rot: S.clock * 9 + i });
      continue;
    }
    // landed
    const t = a - land;
    if (blocked) {
      if (t < 0.95) {
        const spd = 220 + 40 * (i % 3);
        const X = sp.x + Math.cos(sp.th) * spd * t;
        const Y = sp.y + (Math.sin(sp.th) * spd - 260) * t + 750 * t * t;
        art.draw(g, 'paper_ball', X, Y, 46, { rot: S.clock * 14 + i, alpha: 1 - seg(t, 0.6, 0.95) });
      }
      burst(g, a, land, 0.3, sp.x, sp.y, { n: 8, speed: 280, size: 4.5, colors: ['#ffffff', '#bfe0ff'], seed: i * 11, square: true, additive: true });
      if (t < 0.3) {
        g.save();
        g.globalCompositeOperation = 'lighter';
        g.globalAlpha = (1 - t / 0.3) * 0.9;
        disc(g, sp.x, sp.y, 24 * (1 - t / 0.3) + 6, 'rgba(180,225,255,0.8)', null);
        g.restore();
      }
    } else if (hurt) {
      burst(g, a, land, 0.35, hx, hy, { n: 10, speed: 300, size: 5, colors: ['#ff5040', '#ffd0c0', '#ffffff'], seed: i * 13 + 2, square: true, additive: true });
    }
  }
}

// The toner orb: grows in front of the printer, flies at the player at the very end, or is
// shattered by the shockwave.
function drawToner(g, S, env) {
  if (S.attack !== 'toner') return;
  const { art, FX } = env;
  const L = S.L;
  const interrupted = S.outcome === 'interrupted';
  const cut = interrupted ? Math.min(S.attackT, S.counterAt) : S.attackT;
  if (S.phase === 'telegraph' || (interrupted && S.pendingImpact)) {
    const k = seg(cut, 0, L);
    let x = ORB.x;
    let y = ORB.y;
    let size = 60 + 150 * k;
    const f = seg(cut, L - FX.ORB_FLIGHT, L);
    if (f > 0) {
      const e = f * f;
      x = lerp(ORB.x, S.handX + 80, e);
      y = lerp(ORB.y, S.handY, e);
      size = lerp(size, 130, e);
    }
    art.draw(g, 'toner_blast', x + Math.sin(S.clock * 40) * 2 * k, y + Math.cos(S.clock * 33) * 2 * k, size);
  } else if (S.outcome === 'hurt' && S.phase !== 'idle') {
    // the orb bursts on the hand
    burst(g, S.attackT, L, 0.55, S.handX + 80, S.handY, { n: 16, speed: 360, size: 6, colors: ['#25182f', '#6a38a8', '#8a50d0'], seed: 31, square: true });
    const tau = S.attackT - L;
    if (tau >= 0 && tau < 0.3) art.draw(g, 'toner_blast', S.handX + 80, S.handY, 130 * (1 - tau / 0.3) + 40, { alpha: 1 - tau / 0.3 });
  }
  // dust cloud from the printer's front after an interrupt hit
  if (S.impactKind === 'interrupted' && S.impactT < 1) {
    const tau = S.impactT;
    const bx = PRINTER_FRONT.x;
    const by = PRINTER_FRONT.y - 10;
    g.save();
    for (let i = 0; i < 10; i++) {
      const hh = hash(i + 60);
      const k = easeOutCubic(clamp01(tau / 0.9));
      const X = bx - (30 + hh * 160) * k;
      const Y = by + (hash(i + 70) - 0.6) * 150 * k - 20 * k;
      g.globalAlpha = (1 - seg(tau, 0.3, 1)) * 0.9;
      disc(g, X, Y, 12 + 26 * k * (0.5 + hh), i % 2 ? '#3a2060' : '#25182f', '#8a50d0', 3);
    }
    g.restore();
  }
}

function drawShockwave(g, S) {
  if (S.waveT0 < 0) return;
  const tau = S.clock - S.waveT0;
  if (tau < 0 || tau > 0.7) return;
  const r = tau < 0.26 ? 30 + 560 * easeOutQuad(tau / 0.26) : 590 + (tau - 0.26) * 500;
  const a = 1 - seg(tau, 0.2, 0.7);
  const half = lerp(Math.PI, 1.1, seg(r, 60, 260));
  g.save();
  g.translate(WAVE_O.x, WAVE_O.y);
  g.globalCompositeOperation = 'lighter';
  g.lineCap = 'round';
  const arc = (rad, lw, col, al) => {
    g.globalAlpha = a * al;
    g.lineWidth = lw;
    g.strokeStyle = col;
    g.beginPath();
    g.arc(0, 0, Math.max(1, rad), -half, half);
    g.stroke();
  };
  arc(r, 30, '#4aa8e0', 0.28);
  arc(r, 11, '#7ad8f8', 1);
  arc(r - 9, 5, '#ffffff', 1);
  arc(r - 24, 3, '#7ad8f8', 0.6);
  g.globalAlpha = a;
  g.fillStyle = '#ffffff';
  for (let i = 0; i < 10; i++) {
    const ang = (hash(i + 4) - 0.5) * 2 * half * 0.95;
    g.fillRect(Math.cos(ang) * (r + 6) - 3, Math.sin(ang) * (r + 6) - 3, 6, 6);
  }
  g.restore();
}

// The two fingertips of the victory sign shoot lightning at the weak spot.
function drawBolts(g, S) {
  if (S.boltT0 < 0 || !S.ptsValid) return;
  const tau = S.clock - S.boltT0;
  const FL = 0.22;
  if (tau < 0 || tau >= FL + 0.12) return;
  const tips = [S.pts[8], S.pts[12]];
  g.save();
  g.globalCompositeOperation = 'lighter';
  const k = clamp01(tau / FL);
  const head = k * k;
  const tail = Math.max(0, head - 0.35);
  tips.forEach((tp, bi) => {
    const ty = WEAK.y + (bi ? 6 : -6);
    const N = 8;
    const path = [];
    for (let n = 0; n <= N; n++) {
      const f = lerp(tail, head, n / N);
      const off = Math.sin(n * 2.1 + S.clock * 70 + bi * 3) * 7 * (1 - Math.abs(n / N - 0.5));
      path.push([lerp(tp.x, WEAK.x, f), lerp(tp.y, ty, f) + off]);
    }
    const stroke = (lw, col, al) => {
      g.globalAlpha = al;
      g.lineWidth = lw;
      g.strokeStyle = col;
      g.lineCap = 'round';
      g.lineJoin = 'round';
      g.beginPath();
      path.forEach((q, n) => { if (n === 0) g.moveTo(q[0], q[1]); else g.lineTo(q[0], q[1]); });
      g.stroke();
    };
    stroke(18, '#ffb020', 0.35);
    stroke(9, '#ffe27a', 0.8);
    stroke(4, '#ffffff', 1);
    const hd = path[path.length - 1];
    g.globalAlpha = 1;
    disc(g, hd[0], hd[1], 9, '#ffffff', null);
  });
  g.restore();
}

// Coffee cup floating above the hand and green motes rising: the heal.
function drawHeal(g, S, env) {
  const tau = S.healT;
  if (tau < 0 || tau > 0.9) return;
  const out = 1 - seg(tau, 0.55, 0.85);
  const sc = easeOutBack(seg(tau, 0, 0.3)) * out;
  const cx = S.handX;
  g.save();
  g.translate(cx, S.handY - 190 + Math.sin(S.clock * 4) * 3);
  g.scale(Math.max(0.001, sc), Math.max(0.001, sc));
  g.globalAlpha = clamp01(out);
  env.art.draw(g, 'coffee', 0, 0, 90);
  g.restore();
  g.save();
  g.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 16; i++) {
    const ph = fract(tau * 0.9 + hash(i));
    const X = cx + (hash(i + 20) - 0.5) * 280;
    const Y = S.handY + 110 - ph * 270;
    g.globalAlpha = Math.sin(Math.PI * ph) * 0.65 * out;
    disc(g, X, Y, 4 + 6 * hash(i + 31), '#6dff90', null);
  }
  g.restore();
  // sparkles flying from the cup toward the restored heart
  g.save();
  g.globalCompositeOperation = 'lighter';
  const hp = heartPos(S.healIdx);
  for (let i = 0; i < 10; i++) {
    const k = (tau - 0.05 - i * 0.03) / 0.35;
    if (k < 0 || k > 1) continue;
    const e = easeInOut(k);
    const X = lerp(cx, hp.x, e) + Math.sin(k * 9 + i) * 26 * (1 - e);
    const Y = lerp(S.handY - 190, hp.y, e);
    g.globalAlpha = 1 - k * 0.3;
    star(g, X, Y, 3, '#9dffb4');
  }
  g.restore();
}


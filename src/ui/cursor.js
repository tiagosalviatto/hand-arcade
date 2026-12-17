// Hand cursor and close button, always drawn on top of everything.
// Ring cursor ported from the approved prototype (proposta/mock/desktop.js, drawRingCursor):
// a soft ring that shrinks when the fingers pinch, a small burst on pinchStart, and it fades with the
// tracking state. See CONTRACTS.md section 10.

import { spring, ease } from '../fx/fx.js';

const W = 1280;
const H = 720;
const TAU = Math.PI * 2;

export const TUNING = {
  ringRadius: 26,          // px: open ring
  pinchRadius: 13,         // px: ring while pinched
  outlineExtra: 3,         // px: dark contrast outline outside the ring
  accent: '#ffffff',       // ring colour
  accentHot: '#ffe14a',    // ring colour while hovering something selectable
  haloAlpha: 0.38,         // hover halo opacity
  weakAlpha: 0.7,          // cursor opacity while tracking is 'weak'
  appearTime: 0.15,        // s: fade-in when the hand shows up
  fadeTime: 0.3,           // s: fade-out when the hand is gone
  popTime: 0.25,           // s: scale pop (easeOutBack) when the cursor appears
  pinchSpring: { stiffness: 420, damping: 30 }, // the ring shrink follows the pinch with this spring
  burstRing: { r0: 16, r1: 62, life: 0.4, color: '#ffe14a', width: 7 },
  burst: {
    count: 8, colors: ['#ffffff', '#ffe14a'], shape: 'spark', speed: [140, 300],
    gravity: 0, drag: 3.2, life: [0.18, 0.36], size: [4, 7],
  },
};

// Reaches the screen edges on purpose: hand coordinates are clamped to the canvas, so a hand
// pushed into the top-right corner must still land inside the rect.
export const CLOSE_RECT = { x: 1280 - 72, y: 0, w: 72, h: 72 };

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

// `fx` is optional: without it the pinch burst is simply skipped.
export function createCursor({ fx } = {}) {
  let ready = false;     // step() has run at least once
  let driven = false;    // update() was called from outside: otherwise draw() steps on its own, without fades
  let x = W / 2;
  let y = H / 2;
  let alpha = 0;
  let wasVisible = false;
  let popT = 1;          // seconds since the cursor appeared (>= popTime: finished)
  const pin = { x: 0, v: 0 };
  let present = false;
  let hot = false;

  // Takes the hand (and optionally the monitor result and a "hovering something" flag) for this frame.
  function update(dt, hand, tracking, isHot = false) {
    driven = true;
    step(dt, hand, tracking, isHot);
  }

  function step(dt, hand, tracking, isHot) {
    const d = Number.isFinite(dt) && dt > 0 ? dt : 0;
    present = !!(hand && hand.present);
    hot = !!isHot;
    if (present) {
      if (Number.isFinite(hand.x)) x = hand.x * W;
      if (Number.isFinite(hand.y)) y = hand.y * H;
    }
    const weak = !!tracking && tracking.state === 'weak';
    const target = present ? (weak ? TUNING.weakAlpha : 1) : 0;
    if (!ready) {
      // first sight: no fade, so a cursor drawn without ever being updated still shows at once
      alpha = target;
      pin.x = present && hand.pinch ? 1 : 0;
      pin.v = 0;
      popT = 1;
      ready = true;
    } else if (target > alpha) {
      alpha = Math.min(target, alpha + d / TUNING.appearTime);
    } else if (target < alpha) {
      alpha = Math.max(target, alpha - d / TUNING.fadeTime);
    }
    if (present && !wasVisible) popT = 0;
    else popT += d;
    wasVisible = present;

    spring(pin, present && hand.pinch ? 1 : 0, d, TUNING.pinchSpring);

    if (present && hand.pinchStart && fx) {
      fx.ring(x, y, TUNING.burstRing);
      fx.burst(x, y, TUNING.burst);
    }
  }

  function draw(g, hand) {
    if (!driven) {
      // standalone use (no update() calls): show the cursor exactly as the hand is, no fades
      ready = false;
      step(0, hand, null, false);
    }
    if (alpha <= 0.003) return;
    const k = clamp01(pin.x);
    const pinched = present && !!hand && !!hand.pinch;
    const R = TUNING.ringRadius + (TUNING.pinchRadius - TUNING.ringRadius) * k;
    const scale = popT >= TUNING.popTime ? 1 : ease.outBack(popT / TUNING.popTime);
    const accent = hot ? TUNING.accentHot : TUNING.accent;

    g.save();
    g.globalAlpha = alpha;
    g.translate(x, y);
    if (scale !== 1) g.scale(scale, scale);

    // hover halo
    if (hot && !pinched) {
      g.beginPath();
      g.arc(0, 0, R + 11, 0, TAU);
      g.strokeStyle = `rgba(255,225,74,${TUNING.haloAlpha})`;
      g.lineWidth = 3;
      g.stroke();
    }
    // dark outline, so the ring reads on any background
    g.beginPath();
    g.arc(0, 0, R + TUNING.outlineExtra, 0, TAU);
    g.strokeStyle = 'rgba(0,0,0,0.65)';
    g.lineWidth = 8;
    g.stroke();
    // ring
    g.beginPath();
    g.arc(0, 0, R, 0, TAU);
    if (pinched) {
      g.fillStyle = accent;
      g.fill();
    }
    g.strokeStyle = accent;
    g.lineWidth = 4;
    g.stroke();
    // centre dot so the exact pointing spot is visible
    g.beginPath();
    g.arc(0, 0, 3 + 2 * k, 0, TAU);
    g.fillStyle = pinched ? '#000000' : accent;
    g.fill();
    g.restore();
  }

  return { update, draw };
}

export function drawCloseButton(g, kit, art, hot) {
  const r = CLOSE_RECT;
  kit.button(g, r.x, r.y, r.w, r.h, '', { hot: !!hot });
  art.draw(g, 'icon_close', r.x + r.w / 2, r.y + r.h / 2, r.w - 16);
}

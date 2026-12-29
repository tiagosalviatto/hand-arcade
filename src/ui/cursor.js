// Hand cursor and close button, always drawn on top of everything.
// Ring cursor ported from the approved prototype (proposta/mock/desktop.js, drawRingCursor):
// a small translucent ring between thumb and index that closes as they approach (the click is seen coming),
// with a small burst on pinchStart; it fades with the
// tracking state. See CONTRACTS.md section 10.

import { spring, ease } from '../fx/fx.js';
import { aimOf } from '../core/handstate.js';

const W = 1280;
const H = 720;
const TAU = Math.PI * 2;

export const TUNING = {
  ringRadius: 16,          // px: open ring
  pinchRadius: 7,          // px: ring while pinched
  ringWidth: 2.5,          // px
  outlineExtra: 1.5,       // px: dark contrast outline outside the ring
  outlineWidth: 5,         // px
  haloExtra: 7,            // px: hover halo outside the ring
  alpha: 0.7,              // cursor opacity
  nearOpen: 1.0,           // pinchDist at which the ring starts to close
  nearClosed: 0.35,        // pinchDist of the click (the tracker's pinchDown)
  nearMax: 0.75,           // how far the ring closes before the click; the click itself snaps the rest
  accent: '#ffffff',       // ring colour
  accentHot: '#ffe14a',    // ring colour while hovering something selectable
  haloAlpha: 0.38,         // hover halo opacity
  weakAlpha: 0.45,         // cursor opacity while tracking is 'weak'
  appearTime: 0.15,        // s: fade-in when the hand shows up
  fadeTime: 0.3,           // s: fade-out when the hand is gone
  popTime: 0.25,           // s: scale pop (easeOutBack) when the cursor appears
  pinchSpring: { stiffness: 420, damping: 30 }, // the ring shrink follows the pinch with this spring
  burstRing: { r0: 9, r1: 40, life: 0.35, color: '#ffe14a', width: 4 },
  burst: {
    count: 8, colors: ['#ffffff', '#ffe14a'], shape: 'spark', speed: [140, 300],
    gravity: 0, drag: 3.2, life: [0.18, 0.36], size: [4, 7],
  },
};

// Reaches the screen edges on purpose: hand coordinates are clamped to the canvas, so a hand
// pushed into the top-right corner must still land inside the rect.
export const CLOSE_RECT = { x: 1280 - 72, y: 0, w: 72, h: 72 };

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

// 0 open .. 1 clicked: how closed the ring is for this hand.
function closing(hand) {
  if (!hand || !hand.present) return 0;
  if (hand.pinch) return 1;
  if (!Number.isFinite(hand.pinchDist)) return 0;
  return TUNING.nearMax * clamp01((TUNING.nearOpen - hand.pinchDist) / (TUNING.nearOpen - TUNING.nearClosed));
}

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
      const a = aimOf(hand);
      if (Number.isFinite(a.x)) x = a.x * W;
      if (Number.isFinite(a.y)) y = a.y * H;
    }
    const weak = !!tracking && tracking.state === 'weak';
    const target = present ? (weak ? TUNING.weakAlpha : TUNING.alpha) : 0;
    if (!ready) {
      // first sight: no fade, so a cursor drawn without ever being updated still shows at once
      alpha = target;
      pin.x = closing(hand);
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

    spring(pin, closing(hand), d, TUNING.pinchSpring);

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
      g.arc(0, 0, R + TUNING.haloExtra, 0, TAU);
      g.strokeStyle = `rgba(255,225,74,${TUNING.haloAlpha})`;
      g.lineWidth = 2;
      g.stroke();
    }
    // dark outline, so the ring reads on any background
    g.beginPath();
    g.arc(0, 0, R + TUNING.outlineExtra, 0, TAU);
    g.strokeStyle = 'rgba(0,0,0,0.65)';
    g.lineWidth = TUNING.outlineWidth;
    g.stroke();
    // ring
    g.beginPath();
    g.arc(0, 0, R, 0, TAU);
    if (pinched) {
      g.fillStyle = accent;
      g.fill();
    }
    g.strokeStyle = accent;
    g.lineWidth = TUNING.ringWidth;
    g.stroke();
    // centre dot so the exact pointing spot is visible
    g.beginPath();
    g.arc(0, 0, 2 + k, 0, TAU);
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

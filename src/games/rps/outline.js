// The player's own hand as an outline inside the player panel.
// Landmarks (CONTRACTS.md section 7) are fitted with their proportions kept (x offsets times hand.aspect),
// normalised by palm length so the size does not depend on the distance to the camera.
// Without landmarks (mouse) a synthetic hand from ctx.ghost.poseHand is used instead.
import { P_CX, P_CY, P_SIZE, PALM_Y, clamp } from './layout.js';

const PALM_POINTS = [0, 5, 9, 13, 17];
const MIN_PALM = 0.02; // landmark units: below this the hand is edge-on and the palm length is not trusted

function alloc21() {
  const a = new Array(21);
  for (let i = 0; i < 21; i++) a[i] = { x: 0, y: 0 };
  return a;
}

function validPoints(p) {
  if (!p || p.length < 21) return false;
  for (let i = 0; i < 21; i++) {
    const q = p[i];
    if (!q || !Number.isFinite(q.x) || !Number.isFinite(q.y)) return false;
  }
  return true;
}

export function createPlayerOutline(ctx, T) {
  const pts = alloc21();      // smoothed live points (px)
  const tgt = alloc21();      // where they want to be this frame
  const snap = alloc21();     // frozen copy taken at the capture moment
  const work = alloc21();     // points handed to the renderer (scale / bob applied)
  let targetPts = null;       // cached "show your hand" target
  let have = false;
  let wasOk = false;
  let frozen = false;
  let vis = 0;                // 0..1 fade of the live hand
  let palmLen = 0;
  let live = false;           // the last pose came from real landmarks

  function fillFromLandmarks(hand, d) {
    const lm = hand.landmarks;
    if (!validPoints(lm)) return false;
    const asp = Number.isFinite(hand.aspect) && hand.aspect > 0 ? hand.aspect : 4 / 3;
    let cx = 0;
    let cy = 0;
    for (let k = 0; k < PALM_POINTS.length; k++) {
      cx += lm[PALM_POINTS[k]].x;
      cy += lm[PALM_POINTS[k]].y;
    }
    cx /= PALM_POINTS.length;
    cy /= PALM_POINTS.length;
    const len = Math.hypot((lm[9].x - lm[0].x) * asp, lm[9].y - lm[0].y);
    if (len > MIN_PALM) {
      if (!(palmLen > 0)) palmLen = len;
      else if (d > 0) palmLen += (len - palmLen) * (1 - Math.exp(-d / T.palmTau));
    }
    if (!(palmLen > 0)) return false;
    const sc = clamp(T.outlinePalm / palmLen, 40, 6000);
    for (let i = 0; i < 21; i++) {
      tgt[i].x = P_CX + (lm[i].x - cx) * asp * sc;
      tgt[i].y = PALM_Y + (lm[i].y - cy) * sc;
    }
    return true;
  }

  function fillFromSynthetic(hand) {
    const g = ctx.ghost;
    if (!g || typeof g.poseHand !== 'function' || typeof g.placeHand !== 'function') return false;
    const src = g.poseHand(hand.pose || 'none', 0);
    const placed = validPoints(src) ? g.placeHand(src, P_CX, P_CY, P_SIZE) : null;
    if (!validPoints(placed)) return false;
    for (let i = 0; i < 21; i++) { tgt[i].x = placed[i].x; tgt[i].y = placed[i].y; }
    return true;
  }

  return {
    // d is a non-negative dt (0 during a hit-stop: nothing moves).
    update(d, hand) {
      const present = !!(hand && hand.present);
      let ok = false;
      if (present) {
        live = validPoints(hand.landmarks);
        ok = live ? fillFromLandmarks(hand, d) : fillFromSynthetic(hand);
      }
      if (ok) {
        if (!have || !wasOk) {
          for (let i = 0; i < 21; i++) { pts[i].x = tgt[i].x; pts[i].y = tgt[i].y; }
        } else if (d > 0) {
          const k = 1 - Math.exp(-d / T.outlineTau);
          for (let i = 0; i < 21; i++) {
            pts[i].x += (tgt[i].x - pts[i].x) * k;
            pts[i].y += (tgt[i].y - pts[i].y) * k;
          }
        }
        have = true;
      }
      wasOk = ok;
      if (d > 0) vis = clamp(vis + (ok ? 1 : -1) * T.outlineFade * d, 0, 1);
      else if (!have) vis = 0;
    },

    reset() {
      have = false;
      wasOk = false;
      frozen = false;
      vis = 0;
      palmLen = 0;
      live = false;
    },

    // Keep the current points as a "photo" of the captured pose.
    freeze() {
      if (!have) { frozen = false; return; }
      for (let i = 0; i < 21; i++) { snap[i].x = pts[i].x; snap[i].y = pts[i].y; }
      frozen = true;
    },
    unfreeze() { frozen = false; },
    isFrozen() { return frozen; },
    visible() { return frozen ? 1 : vis; },
    hasHand() { return have; },
    isLive() { return live; },

    // The points to draw, scaled about the palm anchor and shifted down by dy. Null when there is nothing to draw.
    place(scale = 1, dy = 0, dx = 0) {
      if (!have) return null;
      const base = frozen ? snap : pts;
      for (let i = 0; i < 21; i++) {
        work[i].x = P_CX + (base[i].x - P_CX) * scale + dx;
        work[i].y = PALM_Y + (base[i].y - PALM_Y) * scale + dy;
      }
      return work;
    },

    // Static open-palm outline asking the player to show their hand. Null when the ghost helpers give nothing.
    target() {
      if (targetPts) return targetPts;
      const g = ctx.ghost;
      if (!g || typeof g.poseHand !== 'function' || typeof g.placeHand !== 'function') return null;
      const src = g.poseHand('palm', 0);
      const placed = validPoints(src) ? g.placeHand(src, P_CX, P_CY, P_SIZE) : null;
      if (!validPoints(placed)) return null;
      targetPts = placed;
      return targetPts;
    },
  };
}

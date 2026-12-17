// The office behind the slicing game (look ported from proposta/mock/slice.js).
// The static parts are painted ONCE into offscreen canvases and blitted every frame with a small
// parallax offset; only the animated bits (clouds, blinds, clock hands, the manager in the door,
// light bands) are drawn live. Where no offscreen canvas exists (Node tests, fakeG) the same painters
// draw directly, so nothing ever throws.

import { TAU, clamp, lerp, easeOutCubic, hash, poly, rrect } from './util.js';

const W = 1280;
const H = 720;
const M = 30;                 // margin of every cached layer (room for parallax and screen shake)
export const DESK_Y = 650;    // top edge of the foreground desk
export const FLOOR_Y = 590;

/* ------------------------------------------------------------------ static painters (origin = screen) */

function paintBack(g) {
  // wall
  const gr = g.createLinearGradient(0, 0, 0, FLOOR_Y);
  gr.addColorStop(0, '#e6dec6');
  gr.addColorStop(1, '#cdc3a6');
  g.fillStyle = gr;
  g.fillRect(-M, -M, W + 2 * M, FLOOR_Y + M);
  g.fillStyle = 'rgba(0,0,0,0.05)';
  for (let x = 0; x < W + 160; x += 160) g.fillRect(x - 20, 0, 2, FLOOR_Y);
  g.fillStyle = 'rgba(255,255,245,0.85)';
  for (let x = 40; x < W; x += 300) g.fillRect(x, 0, 150, 12);
  g.fillStyle = 'rgba(0,0,0,0.07)';
  g.fillRect(-M, 12, W + 2 * M, 4);

  // window: frame, sky and skyline (clouds and blinds are live)
  const wx = 470;
  const wy = 62;
  g.fillStyle = '#8f999c';
  g.fillRect(wx - 10, wy - 10, 350, 250);
  const sky = g.createLinearGradient(0, wy, 0, wy + 230);
  sky.addColorStop(0, '#bcd9ea');
  sky.addColorStop(1, '#eaf2f4');
  g.fillStyle = sky;
  g.fillRect(wx, wy, 330, 230);
  g.fillStyle = '#a9bdc9';
  const hs = [70, 110, 85, 130, 60, 100, 90, 120];
  for (let i = 0; i < hs.length; i++) g.fillRect(wx + i * 42, wy + 230 - hs[i], 36, hs[i]);
  g.fillStyle = '#96abb8';
  for (let i = 0; i < 6; i++) g.fillRect(wx + 12 + i * 55, wy + 230 - 48 - (i % 3) * 14, 40, 60);

  // clock face (hands are live)
  const cx = 350;
  const cy = 132;
  g.beginPath();
  g.arc(cx, cy, 40, 0, TAU);
  g.fillStyle = '#2a2a30';
  g.fill();
  g.beginPath();
  g.arc(cx, cy, 34, 0, TAU);
  g.fillStyle = '#f4f0e0';
  g.fill();
  g.strokeStyle = '#2a2a30';
  g.lineWidth = 2;
  g.beginPath();
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU;
    g.moveTo(cx + Math.cos(a) * 28, cy + Math.sin(a) * 28);
    g.lineTo(cx + Math.cos(a) * 32, cy + Math.sin(a) * 32);
  }
  g.stroke();

  // door to the hallway (the manager is live, between the frame and the open leaf)
  const x = 950;
  g.fillStyle = '#5f4f3d';
  g.fillRect(x, 120, 150, 320);
  const hall = g.createLinearGradient(0, 132, 0, 428);
  hall.addColorStop(0, '#b9b09a');
  hall.addColorStop(1, '#85806e');
  g.fillStyle = hall;
  g.fillRect(x + 12, 132, 126, 296);
  g.fillStyle = 'rgba(0,0,0,0.10)';
  g.fillRect(x + 12, 360, 126, 68);
  poly(g, [[x + 138, 132], [x + 172, 150], [x + 172, 440], [x + 138, 428]]);
  g.fillStyle = '#7a6850';
  g.fill();
  g.fillStyle = '#d4c04a';
  g.fillRect(x + 150, 300, 6, 10);
  g.fillStyle = '#2a2a30';
  g.fillRect(x + 36, 98, 78, 16);

  // floor
  const fl = g.createLinearGradient(0, FLOOR_Y, 0, H);
  fl.addColorStop(0, '#8e8d86');
  fl.addColorStop(1, '#6e6d66');
  g.fillStyle = fl;
  g.fillRect(-M, FLOOR_Y, W + 2 * M, H - FLOOR_Y + M);
  g.fillStyle = '#6a6a62';
  g.fillRect(-M, FLOOR_Y - 8, W + 2 * M, 8);
  g.strokeStyle = 'rgba(0,0,0,0.07)';
  g.lineWidth = 2;
  g.beginPath();
  for (let i = -8; i <= 24; i++) {
    const xt = i * 80;
    g.moveTo(xt, FLOOR_Y);
    g.lineTo(640 + (xt - 640) * 1.9, H);
  }
  g.moveTo(-M, 622);
  g.lineTo(W + M, 622);
  g.moveTo(-M, 668);
  g.lineTo(W + M, 668);
  g.stroke();
}

function paintCubicles(g) {
  const tops = [345, 330, 350, 325, 340, 332, 348, 336];
  for (let i = 0; i < tops.length; i++) {
    const x = -60 + i * 180;
    const top = tops[i];
    g.fillStyle = i % 2 ? '#8e9a92' : '#98a59c';
    g.fillRect(x, top, 176, FLOOR_Y - top);
    const shade = g.createLinearGradient(0, top, 0, FLOOR_Y);
    shade.addColorStop(0, 'rgba(0,0,0,0)');
    shade.addColorStop(1, 'rgba(0,0,0,0.22)');
    g.fillStyle = shade;
    g.fillRect(x, top, 176, FLOOR_Y - top);
    g.fillStyle = '#6f7a73';
    g.fillRect(x, top, 176, 10);
    g.fillStyle = 'rgba(0,0,0,0.25)';
    g.fillRect(x + 174, top, 3, FLOOR_Y - top);
    if (i % 2 === 0) {
      g.fillStyle = '#f6e27a';
      g.fillRect(x + 30, top + 40, 26, 26);
      g.fillStyle = '#f4a3b8';
      g.fillRect(x + 64, top + 52, 22, 22);
    } else {
      g.fillStyle = '#e8e4d0';
      g.fillRect(x + 80, top + 36, 54, 70);
      g.fillStyle = '#c05040';
      g.fillRect(x + 88, top + 46, 38, 8);
      g.fillStyle = '#7a8a9a';
      g.fillRect(x + 88, top + 62, 38, 4);
      g.fillRect(x + 88, top + 72, 30, 4);
    }
  }
}

function paintPlants(g) {
  // plant
  const bx = 110;
  const by = 520;
  for (let i = 0; i < 9; i++) {
    const a = -Math.PI / 2 + (i - 4) * 0.3;
    const len = 130 + (i % 3) * 32;
    g.save();
    g.translate(bx, by);
    g.rotate(a);
    g.beginPath();
    g.ellipse(len / 2, 0, len / 2, 21, 0, 0, TAU);
    g.fillStyle = i % 2 ? '#2f6b3a' : '#3e8a48';
    g.fill();
    g.strokeStyle = 'rgba(0,0,0,0.25)';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(len, 0);
    g.stroke();
    g.restore();
  }
  poly(g, [[bx - 44, by], [bx + 44, by], [bx + 34, by + 78], [bx - 34, by + 78]]);
  g.fillStyle = '#9a5a3a';
  g.fill();
  g.fillStyle = '#b8714d';
  g.fillRect(bx - 48, by - 6, 96, 14);
  g.fillStyle = 'rgba(0,0,0,0.18)';
  g.fillRect(bx - 34, by + 60, 68, 18);

  // water cooler
  const x = 1195;
  g.fillStyle = '#aab6c0';
  g.fillRect(x - 32, 470, 64, 120);
  g.fillStyle = 'rgba(0,0,0,0.18)';
  g.fillRect(x - 32, 470, 6, 120);
  g.fillStyle = '#889aa8';
  g.fillRect(x - 32, 470, 64, 8);
  g.fillStyle = '#2d6fc0';
  g.fillRect(x - 12, 500, 10, 10);
  g.fillStyle = '#c03030';
  g.fillRect(x + 4, 500, 10, 10);
  g.fillStyle = 'rgba(150,205,240,0.85)';
  rrect(g, x - 26, 376, 52, 96, 18);
  g.fill();
  g.fillStyle = 'rgba(255,255,255,0.35)';
  g.fillRect(x - 18, 390, 6, 60);
}

function paintDesk(g) {
  const x = -40;
  const w = W + 80;
  const gr = g.createLinearGradient(0, DESK_Y, 0, H);
  gr.addColorStop(0, '#a8794a');
  gr.addColorStop(1, '#8a5c34');
  g.fillStyle = gr;
  g.fillRect(x, DESK_Y, w, H - DESK_Y + M);
  g.fillStyle = '#d0a070';
  g.fillRect(x, DESK_Y, w, 3);
  g.fillStyle = 'rgba(60,30,10,0.18)';
  for (let i = 0; i < 14; i++) {
    const gy = DESK_Y + 8 + hash(i * 3.3) * 40;
    const gx = x + hash(i * 7.7) * (w - 300);
    g.fillRect(gx, gy, 140 + hash(i * 1.9) * 160, 2);
  }
  g.fillStyle = '#5e3b1f';
  g.fillRect(x, H - 16, w, 40);
}

/* ------------------------------------------------------------------ offscreen layers */

function createCanvas(w, h) {
  try {
    if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
    if (typeof document !== 'undefined' && document && typeof document.createElement === 'function') {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      return c;
    }
  } catch (e) { /* no offscreen canvas here */ }
  return null;
}

function makeLayer(paint) {
  return { paint, canvas: null, tried: false };
}

// Blit the layer at horizontal offset ox. Falls back to painting directly (same result, more calls).
function blit(g, layer, ox) {
  if (!layer.tried) {
    layer.tried = true;
    const c = createCanvas(W + 2 * M, H + 2 * M);
    const cg = c && typeof c.getContext === 'function' ? c.getContext('2d') : null;
    if (cg) {
      try {
        cg.translate(M, M);
        layer.paint(cg);
        layer.canvas = c;
      } catch (e) {
        layer.canvas = null;
      }
    }
  }
  if (layer.canvas) {
    g.drawImage(layer.canvas, ox - M, -M);
    return;
  }
  g.save();
  g.translate(ox, 0);
  layer.paint(g);
  g.restore();
}

/* ------------------------------------------------------------------ live bits */

function drawWindowLive(g, ox, t) {
  const x = 470 + ox;
  const y = 62;
  g.save();
  g.beginPath();
  g.rect(x, y, 330, 230);
  g.clip();
  g.fillStyle = 'rgba(255,255,255,0.8)';
  const cx = ((t * 6) % 420) - 60;
  g.fillRect(x + cx, y + 40, 90, 14);
  g.fillRect(x + cx + 18, y + 28, 54, 14);
  g.restore();
  for (let i = 0; i < 9; i++) {
    const sy = y + i * 18;
    g.fillStyle = '#ece6d2';
    g.fillRect(x, sy, 330, 12);
    g.fillStyle = 'rgba(0,0,0,0.12)';
    g.fillRect(x, sy + 12, 330, 3);
  }
  g.fillStyle = '#b8b09a';
  g.fillRect(x + 300, y + 160, 2, 60);
  g.fillRect(x + 298, y + 218, 6, 8);
  g.fillStyle = '#b4ad98';
  g.fillRect(x - 16, y + 240, 362, 10);
}

function drawClockHands(g, ox, t) {
  const cx = 350 + ox;
  const cy = 132;
  const hand = (a, len, w, col) => {
    g.beginPath();
    g.moveTo(cx, cy);
    g.lineTo(cx + Math.sin(a) * len, cy - Math.cos(a) * len);
    g.strokeStyle = col;
    g.lineWidth = w;
    g.stroke();
  };
  hand(1.0 + t * 0.01, 17, 4, '#2a2a30');
  hand(2.2 + t * 0.12, 26, 3, '#2a2a30');
  hand(Math.floor(t) * (TAU / 60) * 5, 28, 1.5, '#c03030');
}

// The manager peeks through the door as strikes pile up. m: 0 (absent) .. 1 (peeking) .. 2 (arms crossed).
function drawManager(g, m, ox) {
  if (m <= 0.01) return;
  const p = clamp(m);
  const k = clamp(m - 1);
  const eo = easeOutCubic;
  const dx = m <= 1 ? lerp(92, 40, eo(p)) : lerp(40, 0, eo(k));
  const s = 1 + 0.14 * k;
  const lean = -(m <= 1 ? lerp(0.35, 0.22, eo(p)) : lerp(0.22, 0, eo(k)));
  const cx = 1025 + ox + dx;
  g.save();
  g.beginPath();
  g.rect(962 + ox, 132, 126, 296);
  g.clip();
  g.globalAlpha = Math.min(1, p * 1.4);
  g.translate(cx, 430);
  g.rotate(lean);
  g.scale(s, s);
  g.fillStyle = '#25253c';
  g.beginPath();
  g.moveTo(-70, 0);
  g.lineTo(-68, -110);
  g.quadraticCurveTo(-64, -136, -34, -140);
  g.lineTo(34, -140);
  g.quadraticCurveTo(64, -136, 68, -110);
  g.lineTo(70, 0);
  g.closePath();
  g.fill();
  g.strokeStyle = 'rgba(120,120,170,0.55)';
  g.lineWidth = 3;
  g.stroke();
  g.fillStyle = '#25253c';
  g.fillRect(-12, -152, 24, 16);
  g.beginPath();
  g.ellipse(0, -178, 27, 31, 0, 0, TAU);
  g.fillStyle = '#2a2a42';
  g.fill();
  g.stroke();
  poly(g, [[-20, -140], [0, -116], [20, -140]]);
  g.fillStyle = 'rgba(235,235,235,0.5)';
  g.fill();
  poly(g, [[-7, -126], [7, -126], [11, -72], [0, -56], [-11, -72]]);
  g.fillStyle = '#a01818';
  g.fill();
  g.fillStyle = '#f0e8c0';
  g.fillRect(-15, -184, 11, 4);
  g.fillRect(4, -184, 11, 4);
  g.strokeStyle = '#25253c';
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(-18, -192);
  g.lineTo(-3, -186);
  g.moveTo(18, -192);
  g.lineTo(3, -186);
  g.stroke();
  const ar = clamp((m - 1.1) / 0.6);
  if (ar > 0) {
    g.globalAlpha = Math.min(1, p * 1.4) * ar;
    g.lineCap = 'round';
    g.lineWidth = 24;
    g.strokeStyle = '#31314e';
    g.beginPath();
    g.moveTo(-60, -104);
    g.lineTo(38, -62);
    g.moveTo(60, -104);
    g.lineTo(-38, -64);
    g.stroke();
    g.lineCap = 'butt';
  }
  g.restore();
}

function drawLightBands(g, t) {
  const drift = Math.sin(t * 0.4) * 14;
  g.fillStyle = 'rgba(255,246,208,0.075)';
  const xs = [420, 560, 720];
  for (let i = 0; i < xs.length; i++) {
    const x0 = xs[i] + drift * (i + 1) * 0.5;
    poly(g, [[x0, 305], [x0 + 70, 305], [x0 + 70 + 300, H], [x0 + 300, H]]);
    g.fill();
  }
}

/* ------------------------------------------------------------------ scene */

export function createScene() {
  const back = makeLayer(paintBack);
  const cub = makeLayer(paintCubicles);
  const plants = makeLayer(paintPlants);
  const desk = makeLayer(paintDesk);

  return {
    // Everything behind the action. `par(amp)` = parallax offsets are given as an amplitude multiplier
    // `px` in -1..1 (hand position); t = animation time, m = manager progress (0..3).
    drawBack(g, px, t, m) {
      const ox = -px * 3;
      blit(g, back, ox);
      drawWindowLive(g, ox, t);
      drawClockHands(g, ox, t);
      if (m > 0) {
        drawManager(g, m, ox);
        g.fillStyle = `rgba(190,20,20,${(0.1 * clamp(m / 2)).toFixed(3)})`;
        g.fillRect(962 + ox, 132, 126, 296);
      }
      blit(g, cub, -px * 7);
      drawLightBands(g, t);
      blit(g, plants, -px * 11);
    },
    drawDesk(g, px) {
      blit(g, desk, -px * 16);
    },
    // test hook
    layers: { back, cub, plants, desk },
  };
}


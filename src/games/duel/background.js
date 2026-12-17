// The office at night behind the duel: wall, window, desk, fluorescent light. Ported from the
// approved prototype (proposta/mock/duel.js). `light` (0..1) dims or flickers the tube, `red` (0..1)
// turns the room red while the printer is furious. Pure canvas drawing.
import { px, poly, disc, hash, withAlpha } from './util.js';

const W = 1280;
const H = 720;

export function drawBackground(g, art, light, red) {
  g.save();
  const wall = g.createLinearGradient(0, 0, 0, 480);
  wall.addColorStop(0, '#131a29');
  wall.addColorStop(1, '#232d44');
  g.fillStyle = wall;
  g.fillRect(-14, -14, W + 28, 494);
  px(g, '#1b2438', -14, 404, W + 28, 70);
  px(g, '#2f3b58', -14, 400, W + 28, 4);
  // window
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
  const moonG = g.createRadialGradient(wx + 235, wy + 50, 4, wx + 235, wy + 50, 54);
  moonG.addColorStop(0, 'rgba(210,225,255,0.55)');
  moonG.addColorStop(1, 'rgba(210,225,255,0)');
  g.fillStyle = moonG;
  g.fillRect(wx + 170, wy - 10, 130, 120);
  disc(g, wx + 235, wy + 50, 20, '#eef3ff', null);
  for (let i = 0; i < 11; i++) {
    const bw = 24;
    const bx = wx + 4 + i * 27;
    const bh = 40 + hash(i + 3) * 70;
    px(g, '#080d1c', bx, wy + wh - bh, bw, bh);
    for (let r = 0; r < 5; r++) {
      for (let c = 0; c < 3; c++) {
        if (hash(i * 17 + r * 5 + c) > 0.62) px(g, '#f4d878', bx + 3 + c * 7, wy + wh - bh + 6 + r * 11, 4, 5);
      }
    }
  }
  px(g, '#10141f', wx + ww / 2 - 4, wy, 8, wh);
  // blinds
  for (let y = wy; y < wy + 128; y += 16) {
    px(g, '#5a6783', wx, y, ww, 9);
    px(g, '#8896b8', wx, y, ww, 2);
    px(g, '#3a4560', wx, y + 7, ww, 2);
  }
  px(g, '#46526b', wx, wy + 128, ww, 8);
  px(g, '#8896b8', wx + 40, wy + 136, 3, 40);
  px(g, '#8896b8', wx + 36, wy + 174, 11, 9);
  px(g, '#2a3350', wx - 20, wy + wh + 10, ww + 40, 12);
  // desk surface
  const desk = g.createLinearGradient(0, 472, 0, H);
  desk.addColorStop(0, '#54402f');
  desk.addColorStop(0.45, '#3a2b22');
  desk.addColorStop(1, '#241a15');
  g.fillStyle = desk;
  g.fillRect(-14, 472, W + 28, H - 472 + 14);
  px(g, '#1d1410', -14, 472, W + 28, 6);
  px(g, 'rgba(255,230,200,0.12)', -14, 478, W + 28, 2);
  for (let i = 0; i < 8; i++) {
    const gy = 500 + i * 26;
    g.fillStyle = i % 2 ? 'rgba(0,0,0,0.10)' : 'rgba(255,230,200,0.05)';
    g.fillRect(40 + hash(i) * 200, gy, 380 + hash(i + 5) * 500, 2);
  }
  // moonlight bands from the window, falling down-left over wall and desk
  g.save();
  g.globalAlpha = 0.07 * light;
  for (let k = 0; k < 5; k++) {
    const x0 = wx + 16 + k * 62;
    poly(g, [[x0, wy + wh + 24], [x0 + 30, wy + wh + 24], [x0 + 30 - 250, 580], [x0 - 250, 580]], '#a0c0ff', null);
  }
  g.restore();
  // desk props
  art.draw(g, 'mug', 700, 530, 60, { alpha: 0.9 });
  art.draw(g, 'stapler', 620, 538, 68, { alpha: 0.9 });
  // ceiling fluorescent fixture and its cone of light
  const v = Math.round(110 + 130 * light);
  px(g, '#2a3350', 484, -14, 312, 34);
  px(g, red > 0.3 ? `rgb(${v},${Math.round(v * 0.35)},${Math.round(v * 0.3)})` : `rgb(${v},${v},${Math.min(255, v + 12)})`, 496, 4, 288, 12);
  g.save();
  g.globalCompositeOperation = 'lighter';
  const cone = g.createLinearGradient(0, 16, 0, 480);
  cone.addColorStop(0, withAlpha('#cfe0ff', 0.16 * light * (1 - red)));
  cone.addColorStop(1, withAlpha('#cfe0ff', 0));
  poly(g, [[496, 16], [784, 16], [1090, 480], [190, 480]], cone, null);
  if (red > 0.005) {
    const coneR = g.createLinearGradient(0, 16, 0, 480);
    coneR.addColorStop(0, withAlpha('#ff3020', 0.2 * red));
    coneR.addColorStop(1, withAlpha('#ff3020', 0));
    poly(g, [[496, 16], [784, 16], [1090, 480], [190, 480]], coneR, null);
  }
  g.restore();
  g.restore();
}

// Darkening while the lights flicker on, and a red wash while the printer rages (kept dim: the strong
// flash itself goes through fx.flash).
export function drawAmbient(g, light, red) {
  g.save();
  const dark = (1 - light) * 0.6;
  if (dark > 0.005) {
    g.fillStyle = `rgba(4,6,14,${dark})`;
    g.fillRect(-14, -14, W + 28, H + 28);
  }
  if (red > 0.005) {
    g.globalCompositeOperation = 'lighter';
    g.fillStyle = `rgba(120,10,5,${0.16 * red})`;
    g.fillRect(-14, -14, W + 28, H + 28);
  }
  g.restore();
}

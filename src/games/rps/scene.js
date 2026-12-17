// Pedra, Papel, Tesoura: the static-ish look (window, arena, computer, scoreboard, chips, banners).
// Everything is a pure function of the arguments: no clock, no randomness, nothing read back from `g`.
import { ease } from '../../fx/fx.js';
import {
  ARENA, C_CX, CRT_Y, CRT_SIZE, HAND_Y, HAND_SIZE, P_CX, P_CY, CTR_X, COL_P, COL_C, clamp, seg, lerp,
} from './layout.js';

const BOTTOM_BAR = { x: 56, y: 658, w: 1168, h: 30 };

export function createScene(ctx) {
  const { kit, art } = ctx;
  const FONT = kit.FONT || 'sans-serif';
  const cache = { g: null, bg: null, glowP: null, glowC: null, disc: null, lamp: null };

  // Gradients are built once per canvas and reused every frame.
  function ensure(g) {
    if (cache.g === g) return;
    cache.g = g;
    cache.bg = g.createLinearGradient(0, ARENA.y, 0, ARENA.y + ARENA.h);
    cache.bg.addColorStop(0, '#080c28');
    cache.bg.addColorStop(1, '#141c54');
    cache.glowP = g.createRadialGradient(P_CX, P_CY, 20, P_CX, P_CY, 300);
    cache.glowP.addColorStop(0, 'rgba(61,240,255,0.16)');
    cache.glowP.addColorStop(1, 'rgba(61,240,255,0)');
    cache.glowC = g.createRadialGradient(C_CX, 300, 20, C_CX, 300, 300);
    cache.glowC.addColorStop(0, 'rgba(255,184,74,0.13)');
    cache.glowC.addColorStop(1, 'rgba(255,184,74,0)');
    cache.disc = g.createRadialGradient(0, 0, 10, 0, 0, 190);
    cache.disc.addColorStop(0, 'rgba(61,240,255,0.14)');
    cache.disc.addColorStop(1, 'rgba(61,240,255,0)');
    cache.lamp = g.createRadialGradient(0, 0, 4, 0, 0, 34);
    cache.lamp.addColorStop(0, 'rgba(53,255,107,0.55)');
    cache.lamp.addColorStop(1, 'rgba(53,255,107,0)');
  }

  function txt(g, s, x, y, size, color, align, bold, outlineColor, outlineW) {
    g.font = (bold ? 'bold ' : '') + size + 'px ' + FONT;
    g.textAlign = align || 'center';
    g.textBaseline = 'alphabetic';
    if (outlineColor) {
      g.lineJoin = 'round';
      g.lineWidth = outlineW || 8;
      g.strokeStyle = outlineColor;
      g.strokeText(s, x, y);
    }
    g.fillStyle = color;
    g.fillText(s, x, y);
  }

  function windowFrame(g, title) {
    g.imageSmoothingEnabled = false;
    g.fillStyle = kit.PAL.desk;
    g.fillRect(0, 0, 1280, 720);
    kit.panel(g, 40, 24, 1200, 672, { title });
    kit.panel(g, ARENA.x - 4, ARENA.y - 4, ARENA.w + 8, ARENA.h + 8, { sunken: true });
  }

  function arena(g, vt) {
    ensure(g);
    g.save();
    g.beginPath();
    g.rect(ARENA.x, ARENA.y, ARENA.w, ARENA.h);
    g.clip();
    g.fillStyle = cache.bg;
    g.fillRect(ARENA.x, ARENA.y, ARENA.w, ARENA.h);
    // grid
    g.strokeStyle = 'rgba(120,160,255,0.08)';
    g.lineWidth = 1;
    g.beginPath();
    for (let x = ARENA.x; x <= ARENA.x + ARENA.w; x += 48) { g.moveTo(x + 0.5, ARENA.y); g.lineTo(x + 0.5, ARENA.y + ARENA.h); }
    const off = (vt * 12) % 48;
    for (let y = ARENA.y - 48 + off; y <= ARENA.y + ARENA.h; y += 48) { g.moveTo(ARENA.x, y + 0.5); g.lineTo(ARENA.x + ARENA.w, y + 0.5); }
    g.stroke();
    // scanlines
    g.strokeStyle = 'rgba(0,0,0,0.16)';
    g.beginPath();
    for (let y = ARENA.y; y < ARENA.y + ARENA.h; y += 4) { g.moveTo(ARENA.x, y + 0.5); g.lineTo(ARENA.x + ARENA.w, y + 0.5); }
    g.stroke();
    // sweeping band
    const by = ARENA.y - 80 + ((vt * 80) % (ARENA.h + 160));
    g.fillStyle = 'rgba(130,200,255,0.045)';
    g.fillRect(ARENA.x, by, ARENA.w, 70);
    // side glows
    g.globalCompositeOperation = 'lighter';
    g.fillStyle = cache.glowP;
    g.fillRect(ARENA.x, ARENA.y, 600, ARENA.h);
    g.fillStyle = cache.glowC;
    g.fillRect(640, ARENA.y, 584, ARENA.h);
    g.restore();
    // centre divider
    g.strokeStyle = 'rgba(160,190,255,0.22)';
    g.lineWidth = 2;
    g.setLineDash([10, 10]);
    g.beginPath();
    g.moveTo(640, 170);
    g.lineTo(640, 560);
    g.stroke();
    g.setLineDash([]);
    // corner brackets
    g.strokeStyle = 'rgba(127,255,212,0.45)';
    g.lineWidth = 3;
    const x0 = ARENA.x + 8;
    const y0 = ARENA.y + 8;
    const x1 = ARENA.x + ARENA.w - 8;
    const y1 = ARENA.y + ARENA.h - 8;
    g.beginPath();
    g.moveTo(x0, y0 + 28); g.lineTo(x0, y0); g.lineTo(x0 + 28, y0);
    g.moveTo(x1 - 28, y0); g.lineTo(x1, y0); g.lineTo(x1, y0 + 28);
    g.moveTo(x0, y1 - 28); g.lineTo(x0, y1); g.lineTo(x0 + 28, y1);
    g.moveTo(x1 - 28, y1); g.lineTo(x1, y1); g.lineTo(x1, y1 - 28);
    g.stroke();
    g.globalAlpha = 1;
    g.globalCompositeOperation = 'source-over';
  }

  // `f` is 0..1 (1 right at a countdown beat).
  function beatFlash(g, f) {
    if (!(f > 0)) return;
    g.strokeStyle = 'rgba(127,255,212,' + (0.7 * f).toFixed(3) + ')';
    g.lineWidth = 5;
    g.strokeRect(ARENA.x + 2.5, ARENA.y + 2.5, ARENA.w - 5, ARENA.h - 5);
  }

  function headers(g, withComputer = true) {
    txt(g, 'VOCÊ', P_CX, 118, 28, COL_P, 'center', true);
    if (withComputer) txt(g, 'COMPUTADOR', C_CX, 118, 28, COL_C, 'center', true);
  }

  function drawFace(g, cx, cy, size, mood, vt) {
    const s = size / 100;
    g.save();
    g.translate(cx, cy);
    g.scale(s, s);
    g.fillStyle = '#082a2d';
    g.fillRect(-31, -30, 62, 42);
    g.fillStyle = 'rgba(0,0,0,0.25)';
    for (let y = -30; y < 12; y += 3) g.fillRect(-31, y, 62, 1);
    const FG = '#9dffe6';
    const bl = (vt / 3.1) % 1;
    const blink = bl > 0.955 ? 0.15 : 1;
    const look = mood === 'neutral' ? -3 : mood === 'focused' ? -2 : 0;
    g.fillStyle = FG;
    g.strokeStyle = FG;
    g.lineCap = 'round';
    g.lineWidth = 2.5;
    const ey = -15;
    for (let side = -1; side <= 1; side += 2) {
      const ex = side * 13 + look;
      if (mood === 'neutral') {
        g.fillRect(ex - 3.5, ey - 4.5 * blink, 7, 9 * blink);
      } else if (mood === 'focused') {
        g.fillRect(ex - 4, ey - 2, 8, 4 * blink + 0.5);
        g.beginPath();
        g.moveTo(ex - 6, ey - (side < 0 ? 7 : 3));
        g.lineTo(ex + 6, ey - (side < 0 ? 3 : 7));
        g.stroke();
      } else if (mood === 'smug') {
        g.fillRect(ex - 4.5, ey - 1, 9, 4);
        g.fillRect(ex - 5, ey - 3, 10, 2);
      } else {
        g.lineWidth = 1.8;
        g.beginPath();
        g.arc(ex, ey, 5, 0, Math.PI * 2);
        g.stroke();
        g.beginPath();
        g.arc(ex + Math.sin(vt * 40) * 0.8, ey, 1.8, 0, Math.PI * 2);
        g.fill();
        g.lineWidth = 2.5;
      }
    }
    g.beginPath();
    if (mood === 'neutral') { g.moveTo(-7, 3); g.lineTo(7, 3); g.stroke(); }
    else if (mood === 'focused') { g.moveTo(-5, 4); g.lineTo(5, 4); g.stroke(); }
    else if (mood === 'smug') {
      g.moveTo(-9, 3); g.quadraticCurveTo(2, 9, 11, -1); g.stroke();
      g.beginPath(); g.moveTo(11, -1); g.lineTo(12.5, -4); g.stroke();
    } else {
      g.fillStyle = '#041a1c';
      g.beginPath();
      g.ellipse(0, 4, 4, 6, 0, 0, Math.PI * 2);
      g.fill();
      g.lineWidth = 2;
      g.stroke();
      g.fillStyle = '#9fe8ff'; // sweat drop
      g.beginPath();
      g.moveTo(24, -26); g.quadraticCurveTo(28, -19, 24, -17); g.quadraticCurveTo(20, -19, 24, -26);
      g.fill();
    }
    g.restore();
  }

  // p: { vt, mood, bob, sprite, scale, alpha, dx, dim }
  function computer(g, p) {
    const crtY = CRT_Y + 2 * Math.sin(Math.PI * p.vt);
    art.draw(g, 'crt', C_CX, crtY, CRT_SIZE);
    drawFace(g, C_CX, crtY, CRT_SIZE, p.mood, p.vt);
    // the tower next to the monitor: set dressing
    art.draw(g, 'pc_tower', 1120, 470, 120, { alpha: 0.9 });
    g.save();
    if (p.dim) g.filter = 'grayscale(1) brightness(0.7)';
    art.draw(g, p.sprite, C_CX + p.dx, HAND_Y + p.bob, HAND_SIZE * p.scale, { alpha: p.alpha });
    g.restore();
  }

  function pulseRing(g, cx, cy, r0, r1, u, color, w) {
    if (!(u > 0) || u >= 1) return;
    g.strokeStyle = color;
    g.globalAlpha = 0.65 * (1 - u);
    g.lineWidth = w * (1 - u) + 1.5;
    g.beginPath();
    g.arc(cx, cy, lerp(r0, r1, ease.outCubic(u)), 0, Math.PI * 2);
    g.stroke();
    g.globalAlpha = 1;
  }

  // Soft glow behind the player's hand.
  function playerGlow(g, cx, cy, scale, alpha) {
    if (!(alpha > 0.003)) return;
    ensure(g);
    g.save();
    g.globalCompositeOperation = 'lighter';
    g.globalAlpha = clamp(alpha, 0, 1);
    g.translate(cx, cy);
    g.scale(scale, scale);
    g.fillStyle = cache.disc;
    g.fillRect(-200, -200, 400, 400);
    g.restore();
  }

  function lamp(g, x, y, litAt, vt) {
    const on = litAt >= 0 && vt >= litAt;
    let s = 1;
    if (on) {
      const k = seg(vt, litAt, litAt + 0.45);
      s = 1 + 0.55 * (1 - ease.outCubic(k)) + 0.2 * Math.sin(k * Math.PI);
    }
    g.save();
    g.translate(x, y);
    g.scale(s, s);
    g.fillStyle = '#101010';
    g.beginPath(); g.arc(0, 0, 14, 0, Math.PI * 2); g.fill();
    g.fillStyle = on ? '#35ff6b' : '#0e3a16';
    g.beginPath(); g.arc(0, 0, 11, 0, Math.PI * 2); g.fill();
    g.fillStyle = on ? 'rgba(255,255,255,0.7)' : 'rgba(255,255,255,0.15)';
    g.beginPath(); g.arc(-3.5, -4, 3.5, 0, Math.PI * 2); g.fill();
    if (on) {
      ensure(g);
      g.globalCompositeOperation = 'lighter';
      g.fillStyle = cache.lamp;
      g.fillRect(-34, -34, 68, 68);
    }
    g.restore();
  }

  // playerLit / cpuLit: per pip, the visual time it lights up (-1 = unlit).
  function scoreboard(g, vt, playerLit, cpuLit) {
    kit.panel(g, 490, 74, 300, 76, {});
    txt(g, 'Melhor de 3', 640, 99, 20, '#000000', 'center', true);
    g.fillStyle = '#808080';
    g.fillRect(639, 108, 2, 30);
    const n = playerLit.length;
    for (let i = 0; i < n; i++) {
      lamp(g, 640 - 30 - 40 * (n - 1 - i), 126, playerLit[i], vt);
      lamp(g, 640 + 30 + 40 * i, 126, cpuLit[i], vt);
    }
  }

  const CHIPS = [
    { label: 'Pedra', sprite: 'hand_rock', x: 330 },
    { label: 'Papel', sprite: 'hand_paper', x: 550 },
    { label: 'Tesoura', sprite: 'hand_scissors', x: 770 },
  ];
  // lit[i] 0..1: how strongly each pose chip shows "what I see".
  function chips(g, lit) {
    const y = 586;
    txt(g, 'EU VEJO', 316, y + 34, 20, '#7fd8c8', 'right', true);
    for (let i = 0; i < CHIPS.length; i++) {
      const ch = CHIPS[i];
      const l = clamp(lit[i], 0, 1);
      g.fillStyle = 'rgba(10,16,48,0.9)';
      g.fillRect(ch.x, y, 200, 50);
      g.strokeStyle = 'rgba(140,170,255,0.4)';
      g.lineWidth = 2;
      g.strokeRect(ch.x + 1, y + 1, 198, 48);
      if (l > 0.001) {
        g.fillStyle = 'rgba(255,248,170,' + (0.92 * l).toFixed(3) + ')';
        g.fillRect(ch.x, y, 200, 50);
        g.strokeStyle = 'rgba(255,232,74,' + l.toFixed(3) + ')';
        g.lineWidth = 4;
        g.strokeRect(ch.x + 2, y + 2, 196, 46);
        g.save();
        g.globalCompositeOperation = 'lighter';
        g.fillStyle = 'rgba(255,232,74,' + (0.14 * l).toFixed(3) + ')';
        g.fillRect(ch.x - 8, y - 8, 216, 66);
        g.restore();
      }
      art.draw(g, ch.sprite, ch.x + 32, y + 26, 40, { alpha: 0.45 + 0.55 * l });
      txt(g, ch.label, ch.x + 62, y + 34, 24, l > 0.5 ? '#000000' : '#9fb0d8', 'left', true);
    }
  }

  // k = slide-in progress 0..1, al = opacity 0..1
  function banner(g, s, y, size, color, k, al) {
    if (!(al > 0.001)) return;
    g.font = 'bold ' + size + 'px ' + FONT;
    const w = g.measureText(s).width;
    const yy = y + (1 - k) * 28;
    g.globalAlpha = clamp(al, 0, 1);
    g.fillStyle = 'rgba(2,4,24,0.62)';
    g.fillRect(CTR_X - w / 2 - 22, yy - size + 2, w + 44, size + 14);
    txt(g, s, CTR_X, yy, size, color, 'center', true, '#02030f', 5);
    g.globalAlpha = 1;
  }

  function statusBar(g, left, centre, right) {
    kit.panel(g, BOTTOM_BAR.x, BOTTOM_BAR.y, BOTTOM_BAR.w, BOTTOM_BAR.h, { sunken: true });
    const cy = BOTTOM_BAR.y + 21;
    txt(g, left, BOTTOM_BAR.x + 14, cy, 18, '#000000', 'left', true);
    txt(g, centre, BOTTOM_BAR.x + BOTTOM_BAR.w / 2, cy, 18, '#000000', 'center', false);
    txt(g, right, BOTTOM_BAR.x + BOTTOM_BAR.w - 14, cy, 18, kit.PAL.blue, 'right', true);
  }

  return { txt, windowFrame, arena, beatFlash, headers, computer, pulseRing, playerGlow, scoreboard, chips, banner, statusBar };
}

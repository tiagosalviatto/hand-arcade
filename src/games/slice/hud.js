// HUD and on-screen feedback of the slicing game, in the style of proposta/mock/slice.js:
// score, MEMO-card strike markers, rubber stamp, combo counter and banner, and the gesture hints.
// Every function is a pure function of the numbers it receives (ages in seconds); no state in here.

import { TAU, clamp, lerp, seg, easeOutCubic, easeInCubic, easeOutBack, smooth, hash, rrect, stext } from './util.js';
import { TEXT } from './text.js';

const W = 1280;
const H = 720;

export function createHud({ kit, art, ghost }) {
  const st = (g, str, x, y, size, color, o) => stext(kit, g, str, x, y, size, color, o);

  function drawScore(g, score, age) {
    kit.panel(g, 16, 12, 262, 66);
    kit.text(g, 'Pontos', 34, 46, { size: 24, bold: true, baseline: 'middle' });
    const pop = 1 + 0.25 * (1 - easeOutCubic(seg(age, 0, 0.2)));
    g.save();
    g.translate(228, 46);
    g.scale(pop, pop);
    kit.text(g, String(score), 0, 0, { size: 38, bold: true, align: 'center', baseline: 'middle', color: pop > 1.01 ? '#c00000' : '#000000' });
    g.restore();
  }

  // f: 0 = blank card, 1 = stamped. Flips around the vertical axis like a MEMO card turning over.
  function drawStrikeCard(g, x, y, f) {
    const w = 76;
    const h = 92;
    const sx = f <= 0 ? 1 : Math.abs(Math.cos(f * Math.PI));
    const stamped = f >= 0.5;
    g.save();
    g.translate(x + w / 2, y + h / 2);
    g.scale(Math.max(0.03, sx), 1 + 0.07 * Math.sin(f * Math.PI));
    kit.panel(g, -w / 2, -h / 2, w, h);
    g.fillStyle = stamped ? '#c00000' : '#808080';
    g.fillRect(-w / 2 + 4, -h / 2 + 4, w - 8, 26);
    kit.text(g, 'MEMO', 0, -h / 2 + 17, { size: 20, bold: true, color: '#ffffff', align: 'center', baseline: 'middle' });
    if (!stamped) {
      g.fillStyle = '#9a9a9a';
      g.fillRect(-w / 2 + 10, -h / 2 + 42, w - 20, 4);
      g.fillRect(-w / 2 + 10, -h / 2 + 54, w - 30, 4);
      g.fillRect(-w / 2 + 10, -h / 2 + 66, w - 24, 4);
    } else {
      art.draw(g, 'warning', 0, 18, 46, {});
      g.save();
      g.translate(0, 26);
      g.rotate(-0.25);
      g.globalAlpha = 0.9;
      g.strokeStyle = '#c8202a';
      g.lineWidth = 3;
      g.strokeRect(-26, -12, 52, 24);
      kit.text(g, 'ADV.', 0, 0, { size: 20, bold: true, color: '#c8202a', align: 'center', baseline: 'middle' });
      g.restore();
    }
    g.restore();
  }

  // ages[i] = seconds since strike i landed (undefined / negative: not yet struck)
  function drawStrikes(g, strikes, ages) {
    const x0 = 954;
    for (let i = 0; i < 3; i++) {
      const f = i < strikes ? seg(ages[i] === undefined ? 1 : ages[i], 0, 0.32) : 0;
      drawStrikeCard(g, x0 + i * 84, 12, f);
    }
  }

  // Rubber stamp "ADVERTÊNCIA": slams in, holds, fades.
  function drawStamp(g, age, n) {
    if (age < 0) return;
    const fade = 1 - seg(age, 1.35, 1.8);
    if (fade <= 0) return;
    const slam = easeInCubic(seg(age, 0, 0.14));
    let s = lerp(2.2, 1, slam);
    if (age > 0.14) s = 1 + 0.045 * Math.sin(seg(age, 0.14, 0.34) * Math.PI) * (1 - seg(age, 0.14, 0.34));
    const a = Math.min(1, age / 0.06) * fade;
    const ink = '#c8202a';
    const cx = W / 2;
    const cy = H / 2 + 6;
    g.save();
    g.globalAlpha = a;
    g.translate(cx, cy);
    g.rotate(-0.13);
    g.scale(s, s);
    g.lineJoin = 'round';
    rrect(g, -330, -82, 660, 164, 20);
    g.strokeStyle = ink;
    g.lineWidth = 11;
    g.stroke();
    rrect(g, -314, -66, 628, 132, 12);
    g.lineWidth = 4;
    g.stroke();
    g.globalAlpha = a * 0.35;
    kit.text(g, 'ADVERTÊNCIA', 3, -9, { size: 88, bold: true, color: ink, align: 'center', baseline: 'middle' });
    g.globalAlpha = a * 0.95;
    kit.text(g, 'ADVERTÊNCIA', 0, -12, { size: 88, bold: true, color: ink, align: 'center', baseline: 'middle' });
    kit.text(g, `COMUNICADO DA GERÊNCIA · ${n} de 3`, 0, 48, { size: 22, bold: true, color: ink, align: 'center', baseline: 'middle' });
    g.restore();
    if (age >= 0.14) {
      g.save();
      g.globalAlpha = a * 0.9;
      g.fillStyle = ink;
      for (let i = 0; i < 18; i++) {
        const ang = hash(i * 4.1 + n) * TAU;
        const dist = 1 + hash(i * 2.7 + n * 3) * 0.55;
        const x = cx + Math.cos(ang) * 350 * dist;
        const y = cy + Math.sin(ang) * 115 * dist;
        const r = (3 + hash(i * 9.3) * 10) * easeOutBack(seg(age - 0.14, 0, 0.12));
        if (r <= 0) continue;
        g.beginPath();
        g.arc(x, y, r, 0, TAU);
        g.fill();
      }
      g.restore();
    }
  }

  // Live chain counter ("COMBO x2", "COMBO x3") under the top bar.
  function drawComboCounter(g, n, age, t) {
    if (n < 2 || age > 0.75 + 0.1) return;
    const big = n >= 3;
    const sc = easeOutBack(seg(age, 0, 0.18)) * (1 + (big ? 0.06 : 0.03) * Math.sin(t * 30));
    const jx = (big ? 3 : 1.2) * Math.sin(t * 90);
    const jy = (big ? 3 : 1.2) * Math.cos(t * 83);
    const a = 1 - seg(age, 0.6, 0.85);
    if (a <= 0) return;
    g.save();
    g.globalAlpha = a;
    g.translate(W / 2 + jx, 168 + jy);
    kit.text(g, 'COMBO', 0, -46, { size: 22, bold: true, color: '#ffffff', align: 'center', baseline: 'middle' });
    g.scale(sc, sc);
    st(g, `x${n}`, 0, 0, big ? 78 : 54, big ? '#ff9a1f' : '#ffe14a');
    g.restore();
  }

  function ring(g, cx, cy, tau, delay, maxR, col) {
    const k = seg(tau - delay, 0, 0.5);
    if (k <= 0 || k >= 1) return;
    g.save();
    g.globalAlpha = 1 - k;
    g.beginPath();
    g.arc(cx, cy, 30 + maxR * easeOutCubic(k), 0, TAU);
    g.lineWidth = lerp(16, 2, k);
    g.strokeStyle = col;
    g.stroke();
    g.restore();
  }

  function drawComboBanner(g, n, age) {
    if (age < 0 || age > 1.5) return;
    const cx = W / 2;
    const cy = 330;
    ring(g, cx, cy, age, 0, 330, '#ffe14a');
    ring(g, cx, cy, age, 0.08, 260, '#ffffff');
    const sc = lerp(2.6, 1, easeOutBack(seg(age, 0, 0.24)));
    const a = Math.min(1, age / 0.06) * (1 - seg(age, 1.1, 1.5));
    g.save();
    g.globalAlpha = a;
    g.translate(cx, cy);
    g.rotate(-0.035);
    g.scale(sc, sc);
    g.fillStyle = 'rgba(28,28,36,0.82)';
    g.fillRect(-400, -62, 800, 124);
    g.fillStyle = '#ffe14a';
    g.fillRect(-400, -62, 800, 5);
    g.fillRect(-400, 57, 800, 5);
    st(g, `COMBO x${n}!  +${n}`, 0, 2, 74, '#ffe14a');
    g.restore();
  }

  // A demo hand (outline) of the given pose, swiping, with the blade fingers highlighted.
  function drawDemoHand(g, pose, cx, cy, size, t, alpha) {
    if (!ghost || typeof ghost.poseHand !== 'function' || typeof ghost.placeHand !== 'function' || typeof ghost.draw !== 'function') return;
    const phase = (t % 1.7) / 1.7;
    const e = smooth(seg(phase, 0.1, 0.6));
    const ox = lerp(-24, 24, e);
    const oy = lerp(14, -14, e);
    const pts = ghost.placeHand(ghost.poseHand(pose, t), cx + ox, cy + oy, size);
    if (!pts || pts.length < 21) return;
    const hl = pose === 'victory' ? ['index', 'middle'] : ['index'];
    ghost.draw(g, pts, { state: 'ok', alpha, highlight: hl });
    // the blade sits on the fingertip (index, or between index and middle)
    let tx = pts[8].x;
    let ty = pts[8].y;
    if (pose === 'victory') { tx = (tx + pts[12].x) / 2; ty = (ty + pts[12].y) / 2; }
    g.save();
    // short trail of the tip while it swipes
    for (let j = 5; j >= 1; j--) {
      const pe = smooth(seg(phase - j * 0.025, 0.1, 0.6));
      const px = tx - ox + lerp(-24, 24, pe);
      const py = ty - oy + lerp(14, -14, pe);
      g.globalAlpha = alpha * 0.5 * (1 - j / 6) * (phase > 0.1 && phase < 0.75 ? 1 : 0);
      g.fillStyle = '#7ae6ff';
      g.beginPath();
      g.arc(px, py, 9 - j, 0, TAU);
      g.fill();
    }
    g.globalAlpha = alpha;
    g.fillStyle = 'rgba(70,215,255,0.3)';
    g.beginPath();
    g.arc(tx, ty, 16, 0, TAU);
    g.fill();
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.arc(tx, ty, 5, 0, TAU);
    g.fill();
    g.restore();
  }

  // Shown when the player swipes fast with an unarmed hand more than once.
  function drawUnarmedHint(g, alpha, t) {
    if (alpha <= 0.01) return;
    g.save();
    g.globalAlpha = alpha;
    const y = H - 168;
    kit.panel(g, 360, y, 560, 84);
    drawDemoHand(g, 'point', 420, y + 44, 84, t, 1);
    g.globalAlpha = alpha;
    kit.text(g, TEXT.unarmedTitle, 486, y + 32, { size: 22, bold: true, baseline: 'middle' });
    kit.text(g, TEXT.unarmedLine, 486, y + 60, { size: 18, color: '#404040', baseline: 'middle' });
    g.restore();
  }

  // The "Pular" button of the tutorial (hit with a pinch; the rules own the hit box).
  function drawSkipButton(g, box, hot) {
    kit.button(g, box.x, box.y, box.w, box.h, TEXT.skip, { hot });
  }

  // Tutorial panel at the top centre (the middle of the screen stays free for the practice items).
  // o: { step, progress (0..1, step 0 hold), t (seconds), armed, notice, noticeAge, doneFlash }
  function drawTutorial(g, o) {
    const x = 150;
    const y = 14;
    const w = 980;
    const h = 176;
    const step = clamp(o.step, 0, TEXT.steps.length - 1);
    const info = TEXT.steps[step];
    kit.panel(g, x, y, w, h, { title: TEXT.tutorialTitle });
    // step dots (title bar)
    for (let i = 0; i < TEXT.steps.length; i++) {
      const dx = x + w - 96 + i * 30;
      g.fillStyle = '#1c1c24';
      g.fillRect(dx - 10, y + 8, 20, 20);
      g.fillStyle = i < o.step ? kit.PAL.green : i === o.step ? '#ffe14a' : '#808080';
      g.fillRect(dx - 7, y + 11, 14, 14);
    }
    kit.text(g, `${step + 1} / ${TEXT.steps.length}`, x + w - 150, y + 18, { size: 18, bold: true, color: '#ffffff', align: 'right', baseline: 'middle' });
    // the sign to make: demo outline, index (and middle) highlighted
    const bx = x + 18;
    const by = y + 46;
    const bw = 172;
    const bh = 118;
    g.save();
    g.fillStyle = '#101a2a';
    g.fillRect(bx, by, bw, bh);
    g.beginPath();
    g.rect(bx, by, bw, bh);
    g.clip();
    const pose = Math.floor(o.t / 1.7) % 2 === 1 ? 'victory' : 'point';
    drawDemoHand(g, pose, bx + bw / 2, by + bh / 2 + 4, 104, o.t, 1);
    g.restore();
    g.strokeStyle = '#1c1c24';
    g.lineWidth = 3;
    g.strokeRect(bx - 1.5, by - 1.5, bw + 3, bh + 3);
    // text
    const tx = x + 212;
    kit.text(g, info.head, tx, y + 64, { size: 20, bold: true, baseline: 'middle', color: kit.PAL.title });
    for (let i = 0; i < info.lines.length; i++) {
      kit.text(g, info.lines[i], tx, y + 92 + i * 24, { size: 20, baseline: 'middle' });
    }
    // step 0: hold progress; the others: the instruction in red
    if (o.step === 0 && !o.notice) {
      kit.bar(g, tx, y + 134, 320, 28, o.progress, { color: o.progress >= 1 ? kit.PAL.green : kit.PAL.title });
      kit.text(g, info.hint, tx + 334, y + 148, { size: 20, bold: true, baseline: 'middle', color: kit.PAL.red });
    } else if (!o.notice) {
      kit.text(g, info.hint, tx, y + 148, { size: 22, bold: true, baseline: 'middle', color: kit.PAL.red });
    }
    // right column: is the blade armed right now?
    const sx = x + w - 250;
    const sy = y + 46;
    g.fillStyle = o.armed ? '#0c4a2a' : '#3a3a42';
    g.fillRect(sx, sy, 232, 40);
    g.strokeStyle = '#1c1c24';
    g.lineWidth = 3;
    g.strokeRect(sx + 1.5, sy + 1.5, 229, 37);
    g.beginPath();
    g.arc(sx + 22, sy + 20, 9, 0, TAU);
    g.fillStyle = o.armed ? '#5dff7a' : '#9a9aa6';
    g.fill();
    kit.text(g, o.armed ? TEXT.armed : TEXT.unarmed, sx + 42, sy + 21, { size: 20, bold: true, baseline: 'middle', color: o.armed ? '#bfffd0' : '#d8d8e0' });
    // the thing this step is about
    if (o.step >= 1) art.draw(g, o.step === 2 ? 'memo' : 'floppy', x + w - 140, y + 128, 64, {});
    // result message
    if (o.notice) {
      const a = Math.min(1, o.noticeAge / 0.15);
      g.save();
      g.globalAlpha = a;
      st(g, o.notice, tx + 200, y + 150, 30, o.noticeColor || '#7dffa0');
      g.restore();
    }
  }

  return { drawScore, drawStrikes, drawStamp, drawComboCounter, drawComboBanner, drawUnarmedHint, drawTutorial, drawSkipButton, drawDemoHand };
}


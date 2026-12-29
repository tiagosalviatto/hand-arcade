// Bare test view of Chamada Oral: no art, only what is needed to judge difficulty, timer and hand reading.
// Shows the tuning numbers on screen on purpose (question number, tier, time limit, per-finger reading).

const BG = '#1c2a30';
const INK = '#e8f0f0';
const DIM = '#8fa3a8';
const GOOD = '#5fe08a';
const BAD = '#ff6b5e';
const WARN = '#ffd24a';
const FINGER_NAMES = ['P', 'I', 'M', 'A', 'm'];   // polegar, indicador, médio, anelar, mínimo

export function createNakedView(ctx, { TUNING, TIERS, START_BTN }) {
  const { kit, W, H } = ctx;
  let flash = 0;          // feedback colour pulse
  let tickAt = 0;         // last whole second announced by the countdown beep
  let pop = 0;            // candidate number pop animation

  function txt(g, str, x, y, size, color = INK, align = 'center', bold = true) {
    kit.text(g, str, x, y, { size, color, align, bold, baseline: 'middle' });
  }

  function drawFingers(g, read, cx, y) {
    const hands = read.hands || [];
    if (!hands.length) {
      txt(g, read.landmarks === false ? 'Teclado: 0-9, X = 10' : 'Mostre a mão', cx, y, 20, DIM, 'center', false);
      return;
    }
    const gap = 34;
    const handW = gap * 5 + 30;
    const x0 = cx - (hands.length * handW) / 2;
    hands.forEach((h, i) => {
      const hx = x0 + i * handW + 15;
      for (let f = 0; f < 5; f++) {
        g.fillStyle = h.ext[f] ? (h.joinha ? WARN : GOOD) : '#3a4d54';
        g.fillRect(hx + f * gap, y - 12, 26, 26);
        txt(g, FINGER_NAMES[f], hx + f * gap + 13, y + 2, 16, h.ext[f] ? '#06281a' : DIM);
      }
    });
  }

  function drawIntro(g, info) {
    txt(g, 'CHAMADA ORAL', W / 2, 110, 64);
    txt(g, 'versão de teste', W / 2, 165, 22, DIM, 'center', false);
    const lines = [
      'Responda com os dedos, de 0 a 10. Punho fechado = 0.',
      'Segure o número até registrar.',
      'Errou? Tente outro.',
      `${TUNING.lives} estouros de tempo e acabou.`,
    ];
    lines.forEach((l, i) => txt(g, l, W / 2, 250 + i * 50, 32, INK));
    txt(g, 'JOINHA: começar', W / 2, 520, 32, WARN);
    kit.bar(g, W / 2 - 150, 540, 300, 12, info.introFrac, { color: WARN });
    kit.button(g, START_BTN.x, START_BTN.y, START_BTN.w, START_BTN.h, 'Começar', {});
    drawFingers(g, info.read, W / 2, 670);
  }

  function drawPlay(g, info) {
    const q = info.question;
    const tier = q ? q.tier : 0;
    // header
    txt(g, `Pergunta ${info.n + 1}`, 40, 40, 26, INK, 'left');
    txt(g, `Nível ${tier + 1}: ${q ? q.kind : ''}`, 40, 74, 20, DIM, 'left', false);
    txt(g, `Pontos ${info.score}`, 1160, 40, 26, INK, 'right');
    let hearts = '';
    for (let i = 0; i < Math.min(info.maxLives, 10); i++) hearts += i < info.lives ? '♥' : '♡';
    txt(g, `${hearts}   sequência ${info.streak}`, 1160, 74, 22, info.lives <= 1 ? BAD : DIM, 'right', false);

    // timer
    const frac = info.timeLimit > 0 ? Math.max(0, info.timeLeft / info.timeLimit) : 0;
    const tcol = frac > 0.5 ? GOOD : frac > 0.25 ? WARN : BAD;
    g.fillStyle = '#0f181c';
    g.fillRect(140, 112, 1000, 26);
    g.fillStyle = tcol;
    g.fillRect(140, 112, 1000 * frac, 26);
    txt(g, `${info.timeLeft.toFixed(1)} s  de  ${info.timeLimit.toFixed(1)} s`, W / 2, 158, 20, DIM, 'center', false);

    // question
    if (q) {
      const size = q.text.length > 30 ? 52 : q.text.length > 18 ? 68 : 104;
      txt(g, q.text, W / 2, 260, size);
    }

    // answer read back
    const fb = info.phase === 'feedback' ? info.feedback : null;
    const boxCol = fb ? (fb.result === 'right' ? GOOD : BAD) : info.candidate === null ? '#3a4d54' : BAD;
    g.strokeStyle = boxCol;
    g.lineWidth = 6;
    g.strokeRect(W / 2 - 110, 350, 220, 190);
    txt(g, 'SUA RESPOSTA', W / 2, 332, 18, DIM);
    const shown = fb ? fb.given : info.candidate;
    txt(g, shown === null || shown === undefined ? '?' : String(shown), W / 2, 448, 130 + pop * 30, boxCol);

    // left: live reading with the hold progress
    const r = info.read;
    const label = r.kind === 'number' ? String(r.value) : r.kind === 'joinha' ? 'JOINHA' : r.kind === 'unclear' ? '…' : '-';
    txt(g, 'LENDO AGORA', 330, 380, 18, DIM);
    txt(g, label, 330, 440, r.kind === 'number' ? 80 : 44, r.kind === 'joinha' ? WARN : INK);
    kit.bar(g, 230, 494, 200, 12, r.kind === 'number' ? info.holdFrac : 0, { color: GOOD });
    txt(g, 'segure', 330, 524, 16, DIM, 'center', false);

    // right: the light warning after a wrong number
    if (!fb && info.wrongNote) {
      txt(g, 'ERRADO', 950, 432, 44, BAD);
      txt(g, 'tente outro', 950, 472, 20, INK, 'center', false);
    }

    // feedback line
    if (fb) {
      const msg = fb.result === 'right' ? `CERTO!  +${fb.points}`
        : `TEMPO!  Era ${fb.answer}`;
      txt(g, msg, W / 2, 600, 44, fb.result === 'right' ? GOOD : BAD);
    }
    drawFingers(g, info.read, W / 2, 670);
  }

  // Per-tier accuracy and average answer time: the numbers to quote when giving feedback.
  function drawReport(g, info) {
    const rows = TIERS.map((t, i) => {
      const items = info.log.filter((e) => e.nivel === i + 1);
      if (!items.length) return null;
      const ok = items.filter((e) => e.resultado === 'right');
      const avg = ok.length ? ok.reduce((s, e) => s + e.tempo, 0) / ok.length : 0;
      const miss = items.reduce((s2, e) => s2 + (e.erros || 0), 0);
      return `N${i + 1}  ${ok.length}/${items.length}  ${ok.length ? avg.toFixed(1) + ' s' : '-'}  ${miss} erro(s)`;
    }).filter(Boolean);
    kit.panel(g, 16, 110, 330, 70 + rows.length * 30, { title: 'Por nível (tempo médio)' });
    rows.forEach((row, i) => kit.text(g, row, 30, 172 + i * 30, { size: 19 }));
    const last = info.log.slice(-9);
    kit.panel(g, 934, 110, 330, 70 + last.length * 30, { title: 'Últimas perguntas' });
    last.forEach((e, i) => {
      const mark = e.resultado === 'right' ? (e.erros ? '±' : '✓') : '⏱';
      kit.text(g, `${mark} ${e.pergunta.slice(0, 16)} = ${e.resposta}  ${e.tempo}s`, 946, 172 + i * 30, { size: 17 });
    });
  }

  return {
    reset() { flash = 0; tickAt = 0; pop = 0; },
    release() {},
    event(type, data) {
      const { sfx, fx } = ctx;
      if (type === 'start') sfx.play('go');
      else if (type === 'question') tickAt = 4;
      else if (type === 'miss') { sfx.play('miss'); pop = 1; }
      else if (type === 'right') { sfx.play(data.streak >= 3 ? 'combo' : 'heal'); flash = 1; pop = 1; fx.floatText(W / 2, 330, `+${data.points}`, { color: GOOD, size: 40 }); }
      else if (type === 'timeout') { sfx.play('strike'); flash = 1; fx.shake(0.4); }
      else if (type === 'over') sfx.play('gameover');
    },
    update(dt, info) {
      flash = Math.max(0, flash - dt * 2.5);
      pop = Math.max(0, pop - dt * 6);
      if (info.phase === 'ask' && info.timeLeft <= 3) {
        const sec = Math.ceil(info.timeLeft);
        if (sec < tickAt && sec > 0) { tickAt = sec; ctx.sfx.play('countdown'); }
      }
    },
    draw(g, info, hand) {
      g.fillStyle = BG;
      g.fillRect(0, 0, W, H);
      if (info.phase === 'intro') { drawIntro(g, info); return; }
      drawPlay(g, info);
      if (flash > 0 && info.feedback) {
        g.fillStyle = info.feedback.result === 'right' ? `rgba(95,224,138,${0.18 * flash})` : `rgba(255,107,94,${0.25 * flash})`;
        g.fillRect(0, 0, W, H);
      }
      if (info.phase === 'over') {
        const top = Math.max(0, ...info.log.map((e) => e.nivel));
        kit.endScreen(g, ctx, hand || { present: false }, {
          title: 'Reunião encerrada',
          lines: info.report
            ? [`Nota ${info.report.grade.toFixed(1)} · ${info.score} pontos`, `De primeira: ${info.report.clean} de ${info.report.total} · nível ${top}`,
              `${info.report.right} de ${info.report.goal} até o máximo · joinha: de novo`]
            : [`Pontos: ${info.score}`],
        });
        drawReport(g, info);
      }
    },
  };
}

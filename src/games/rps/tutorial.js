// Pedra, Papel, Tesoura: the tutorial phase (SPEC.md section 5.1) — step data, the hold timer and the panel drawing.
// The rules of the game itself live in ../rps.js; nothing here reads the clock, Math.random or ctx.rng.
// Drawing never reads a property back from `g` (it must run against fakeG()).
import { ease } from '../../fx/fx.js';
import { clamp, seg } from './layout.js';

export const TUTORIAL_STEPS = [
  { pose: 'fist', name: 'Pedra', line: 'Punho fechado', highlight: undefined },
  { pose: 'palm', name: 'Papel', line: 'Mão aberta, dedos esticados', highlight: undefined },
  { pose: 'victory', name: 'Tesoura', line: 'Indicador e médio em V', highlight: ['index', 'middle'] },
];
export const SIGN_STEPS = TUTORIAL_STEPS.length; // steps that ask for a sign (0..2); the last step (3) is the demo
export const STEP_COUNT = SIGN_STEPS + 1;
export const DEMO_STEP = SIGN_STEPS;

export const TEXT = {
  title: 'Aprenda os 3 sinais',
  hint: 'Faça o sinal e segure.',
  done: 'Pronto!',
  skip: 'Pular',
  demo: 'Mostre o sinal no PÔ! — melhor de 3',
  status: 'Tutorial',
};

export const PANEL = { x: 650, y: 96, w: 560, h: 480 };
export const SKIP_BTN = { x: 1020, y: 586, w: 180, h: 50 };
export const BOX = { x: PANEL.x + 24, y: PANEL.y + 84, size: 264 }; // the dark box holding the big outline
export const BOX_CENTRE = { x: BOX.x + BOX.size / 2, y: BOX.y + BOX.size / 2 };

const EPS = 1e-6;

// Accumulates the time the wanted pose has been shown. A gap (no hand, another pose) shorter than `grace` seconds
// neither counts nor resets; a longer one resets to zero.
export function createHoldTracker(grace) {
  let held = 0;
  let gap = 0;
  return {
    update(d, ok) {
      if (ok) {
        held += d;
        gap = 0;
      } else {
        gap += d;
        if (gap > grace + EPS) held = 0;
      }
      return held;
    },
    reset() { held = 0; gap = 0; },
    value() { return held; },
  };
}

function px(g, color, x, y, w, h) {
  g.fillStyle = color;
  g.fillRect(x, y, w, h);
}

export function createTutorialView(ctx) {
  const { kit } = ctx;
  const cache = [null, null, null];
  const opts = { state: 'ok', alpha: 1, lineWidth: 3.5, glow: true, glowStrength: 1.1, color: '#ffffff', highlight: undefined };

  // The big outline of the sign, placed once per step. Null when the ghost helpers give nothing (test fakes).
  function bigHand(step) {
    if (cache[step]) return cache[step];
    const gh = ctx.ghost;
    if (!gh || typeof gh.poseHand !== 'function' || typeof gh.placeHand !== 'function') return null;
    const unit = gh.poseHand(TUTORIAL_STEPS[step].pose, 0);
    if (!unit || unit.length < 21) return null;
    const pts = gh.placeHand(unit, BOX_CENTRE.x, BOX_CENTRE.y, BOX.size * 0.9, { mirror: false, rot: 0 });
    if (!pts || pts.length < 21) return null;
    cache[step] = pts;
    return pts;
  }

  function skipButton(g, hand) {
    const b = SKIP_BTN;
    const hot = !!(hand && kit.hit(hand, b.x, b.y, b.w, b.h));
    kit.button(g, b.x, b.y, b.w, b.h, TEXT.skip, { hot });
  }

  return {
    skipButton,

    // The right-hand panel of steps 0..2. s: { step, frac (hold progress 0..1), stepAge (s since the step began) }
    panel(g, s, hand) {
      const step = clamp(s.step, 0, SIGN_STEPS - 1);
      const info = TUTORIAL_STEPS[step];
      const { x, y, w, h } = PANEL;
      kit.panel(g, x, y, w, h, { title: TEXT.title });
      // step dots (4: three signs and the demo)
      for (let i = 0; i < STEP_COUNT; i++) {
        const dx = x + w - 130 + i * 32;
        px(g, '#1c1c24', dx - 11, y + 46, 22, 22);
        px(g, i < s.step ? kit.PAL.green : i === s.step ? '#e0b000' : '#808080', dx - 8, y + 49, 16, 16);
      }
      kit.text(g, `${s.step + 1} / ${STEP_COUNT}`, x + 24, y + 66, { size: 22, bold: true, color: kit.PAL.shadow });
      // the big outline
      px(g, '#1c1c24', BOX.x - 3, BOX.y - 3, BOX.size + 6, BOX.size + 6);
      px(g, '#101a2a', BOX.x, BOX.y, BOX.size, BOX.size);
      const pts = bigHand(step);
      if (pts) {
        const k = 0.9 + 0.1 * ease.outBack(seg(s.stepAge, 0, 0.3));
        g.save();
        g.translate(BOX_CENTRE.x, BOX_CENTRE.y);
        g.scale(k, k);
        g.translate(-BOX_CENTRE.x, -BOX_CENTRE.y);
        opts.color = s.frac > 0 ? '#7fffd4' : '#ffffff';
        opts.highlight = info.highlight;
        if (ctx.ghost && typeof ctx.ghost.draw === 'function') ctx.ghost.draw(g, pts, opts);
        g.restore();
      }
      // name and one short line
      const tx = x + 312;
      kit.text(g, info.name, tx, y + 170, { size: 46, bold: true, color: kit.PAL.title });
      kit.text(g, info.line, tx, y + 212, { size: 22, color: kit.PAL.text });
      // hold progress
      kit.bar(g, x + 24, y + 372, w - 48, 34, clamp(s.frac, 0, 1), { color: kit.PAL.green });
      kit.text(g, TEXT.hint, x + w / 2, y + 444, { size: 24, bold: true, align: 'center', color: kit.PAL.red });
      skipButton(g, hand);
    },
  };
}

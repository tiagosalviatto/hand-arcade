// Pedra, Papel, Tesoura (rps): best of 3 against the computer. Rules: SPEC.md section 1. Look: CONTRACTS.md v3,
// ported from the approved prototype proposta/mock/rps.js (player's hand outline, computer reveal, beats, reactions).
import { emptyHand } from '../core/handstate.js';
import { ease } from '../fx/fx.js';
import {
  P_CX, P_CY, PALM_Y, C_CX, CTR_X, CTR_Y, OUTLINE_STYLES, BURST_COLORS,
  clamp, seg, lerp, createCosmeticRng,
} from './rps/layout.js';
import { createScene } from './rps/scene.js';
import { createPlayerOutline } from './rps/outline.js';
import { SIGNS, readSign, createSignVote } from './rps/sign.js';
import {
  TUTORIAL_STEPS, SIGN_STEPS, DEMO_STEP, TEXT as TUT_TEXT, SKIP_BTN, BOX_CENTRE,
  createHoldTracker, createTutorialView,
} from './rps/tutorial.js';

export const meta = { id: 'rps', title: 'Pedra, Papel, Tesoura', icon: 'icon_rps' };

export const TUNING = {
  introTime: 1.5,        // s, "Mostre a mão para a câmera"
  countdownFrom: 3,      // beats of the call: JO, KEN, PÔ
  countdownTick: 0.8,    // s per beat
  captureTime: 0.9,      // s after the PÔ during which the hand is read (players open the hand ON the PÔ, not before)
  captureMax: 1.4,       // s: the window stretches up to this while the sign is still changing or unclear
  minPoseHeld: 0.15,     // s a sign must be held to be shown as "read" (cosmetic)
  retryTime: 1.2,        // s of "Não entendi. De novo!"
  revealTime: 2.0,       // s showing both moves and the round result
  winScore: 2,           // first to this many wins the match
  endGuard: 0.5,         // s after the match ends before the end-screen buttons accept a pinch
  // ---- visuals (cosmetic only: none of these changes the rules)
  beatLen: 0.7,          // s a countdown beat pump (hands dip and return) lasts
  bobAmp: 40,            // px both hands dip on every countdown beat
  numberPop: 0.12,       // s the countdown number takes to pop from 1.6x to 1x
  captureHitStop: 0.08,  // s of hit-stop on the capture
  revealPop: 0.14,       // s the computer's hand takes to slam in (1.5x -> 1x)
  resolveDelay: 0.3,     // s after the capture until the round result lands (banner, pip, burst, shake)
  outlineTau: 0.05,      // s, smoothing of the player's outline points
  outlineFade: 8,        // outline visibility units per second (fade in / out)
  palmTau: 0.25,         // s, smoothing of the measured palm length
  outlinePalm: 106,      // px: palm length (wrist to middle knuckle) of the drawn outline; fits the player panel
  chipTau: 0.04,         // s, smoothing of the "EU VEJO" chips
  confettiEvery: 0.55,   // s between confetti volleys while the player has won the match
  // ---- tutorial (first start only)
  tutorialHold: 0.6,     // s the asked-for sign must be shown to pass a tutorial step
  tutorialGrace: 0.15,   // s of dropout (no hand / another pose) that does not reset the hold
  tutorialDemoTime: 3,   // s the JO-KEN-PÔ demo step lasts before the game starts on its own
};

export const MOVES = SIGNS; // pedra, papel, tesoura

const MOVE_NAME = { fist: 'Pedra', palm: 'Papel', victory: 'Tesoura' };
const MOVE_SPRITE = { fist: 'hand_rock', palm: 'hand_paper', victory: 'hand_scissors' };
const MOVE_VERB = { fist: 'quebra', palm: 'cobre', victory: 'corta' };
const BEATS = { fist: 'victory', palm: 'fist', victory: 'palm' }; // key beats value
const BEAT_WORDS = ['JO…', 'KEN…', 'PÔ!'];
const BEAT_COLORS = ['#ffe84a', '#ffb84a', '#e8fff8'];
const HL_VICTORY = ['index', 'middle'];

// Result from the player's point of view.
export function judge(playerMove, cpuMove) {
  if (playerMove === cpuMove) return 'draw';
  return BEATS[playerMove] === cpuMove ? 'win' : 'lose';
}

export function pickCpuMove(rng) {
  const i = Math.min(MOVES.length - 1, Math.floor(rng() * MOVES.length));
  return MOVES[i];
}

const RESULT_TEXT = {
  win: 'Você ganhou a rodada!',
  lose: 'O computador ganhou a rodada',
  draw: 'Empate — de novo!',
};

function detectedLabel(hand, sign) {
  if (!hand || !hand.present) return 'nenhuma mão';
  if (sign) return MOVE_NAME[sign];
  if (hand.pose === 'none') return '—';
  return 'pose desconhecida';
}

const NO_FX = {
  burst() {}, ring() {}, flash() {}, shake() {}, hitStop() {}, floatText() {},
};

export function createGame(ctx) {
  const T = TUNING;
  const fx = ctx.fx || NO_FX;
  const scene = createScene(ctx);
  const outline = createPlayerOutline(ctx, T);
  const cosmetic = createCosmeticRng();
  const tutView = createTutorialView(ctx);
  const hold = createHoldTracker(T.tutorialGrace);
  const vote = createSignVote();

  let phase = 'intro';
  let started = false;      // start() has run once: later starts skip the tutorial
  let tutorialStep = -1;    // 0..3 inside the tutorial, -1 outside
  let tutFlashAt = -99;     // visual time of the last completed step ("Pronto!")
  let timer = 0;
  let tick = 0; // index of the countdown number currently shown (0 = first)
  let round = 1;
  let playerScore = 0;
  let cpuScore = 0;
  let playerMove = null;
  let cpuMove = null;
  let lastResult = null;
  let winner = null;
  let last = null;
  let sign = null;          // sign the hand shows right now, or null
  let signHeld = 0;         // s it has been shown without a change
  let overTime = 0;

  // visual-only state
  let vt = 0;               // accumulated dt, drives every animation
  let resolved = false;     // the round result of the current reveal has landed (fx fired)
  let confettiT = 0;
  const playerLit = [];     // per score pip: visual time it lights up (-1 = unlit)
  const cpuLit = [];
  const chipV = [0, 0, 0];  // smoothed "EU VEJO" chips
  const chipOut = [0, 0, 0];
  const compParams = { vt: 0, mood: 'focused', bob: 0, sprite: 'hand_rock', scale: 1, alpha: 1, dx: 0, dim: false };
  const go = { state: 'ok', alpha: 1 }; // options for ctx.ghost.draw, reused

  function resetPips() {
    playerLit.length = 0;
    cpuLit.length = 0;
    for (let i = 0; i < T.winScore; i++) { playerLit.push(-1); cpuLit.push(-1); }
  }

  function init() {
    phase = 'intro';
    tutorialStep = -1;
    tutFlashAt = -99;
    hold.reset();
    timer = 0;
    tick = 0;
    round = 1;
    playerScore = 0;
    cpuScore = 0;
    playerMove = null;
    cpuMove = null;
    lastResult = null;
    winner = null;
    overTime = 0;
    sign = null;
    signHeld = 0;
    vt = 0;
    resolved = false;
    confettiT = 0;
    chipV[0] = chipV[1] = chipV[2] = 0;
    outline.reset();
    resetPips();
  }

  // ---------------------------------------------------------------- game logic (rules unchanged)

  function beatFx() {
    fx.ring(CTR_X, CTR_Y, { r0: 30, r1: 290, life: 0.5, color: '#ffffff', width: 7 });
  }

  function enterCountdown() {
    phase = 'countdown';
    timer = 0;
    tick = 0;
    playerMove = null;
    cpuMove = null;
    lastResult = null;
    resolved = false;
    outline.unfreeze();
    ctx.sfx.play('countdown');
    beatFx();
  }

  // The PÔ: from here on the hand is being read. The closed fist of the JO and KEN does not count.
  function enterCapture() {
    phase = 'capture';
    timer = 0;
    vote.reset();
    ctx.sfx.play('go');
    beatFx();
  }

  // Ends the window as soon as captureTime has passed and the sign is clear; waits a little for a late hand.
  function stepCapture(d, hand) {
    vote.add(d, hand);
    if (timer < T.captureTime - 1e-6) return;
    const move = vote.settled();
    if (move) resolveMove(move);
    else if (timer >= T.captureMax - 1e-6) resolveMove(vote.final());
  }

  // ---------------------------------------------------------------- tutorial (nothing here touches ctx.rng or the score)

  function enterIntro() {
    phase = 'intro';
    tutorialStep = -1;
    timer = 0;
    tick = 0;
    hold.reset();
  }

  function enterDemo() {
    tutorialStep = DEMO_STEP;
    timer = 0;
    tick = 0;
    ctx.sfx.play('countdown');
    beatFx();
  }

  function completeStep() {
    ctx.sfx.play('pop');
    fx.ring(BOX_CENTRE.x, BOX_CENTRE.y, { r0: 40, r1: 190, life: 0.5, color: '#7fffd4', width: 6 });
    fx.ring(P_CX, PALM_Y, { r0: 50, r1: 200, life: 0.45, color: '#7fffd4', width: 5 });
    fx.burst(BOX_CENTRE.x, BOX_CENTRE.y, { count: 16, colors: BURST_COLORS, speed: [140, 380], life: [0.4, 0.8], size: [5, 10], gravity: 700 });
    tutFlashAt = vt;
    hold.reset();
    if (tutorialStep + 1 >= DEMO_STEP) {
      enterDemo();
    } else {
      tutorialStep += 1;
      timer = 0;
    }
  }

  function stepTutorial(d, hand) {
    if (hand && hand.pinchStart && ctx.kit.hit(hand, SKIP_BTN.x, SKIP_BTN.y, SKIP_BTN.w, SKIP_BTN.h)) {
      ctx.sfx.play('click');
      enterIntro();
      return;
    }
    if (tutorialStep < SIGN_STEPS) {
      const want = TUTORIAL_STEPS[tutorialStep].pose;
      const ok = !!(hand && hand.present && sign === want);
      if (hold.update(d, ok) >= T.tutorialHold - 1e-6) completeStep();
      return;
    }
    // demo: JO… KEN… PÔ! on the game's own countdown rhythm, then the game starts by itself
    const idx = Math.min(T.countdownFrom - 1, Math.floor(timer / T.countdownTick));
    if (idx !== tick) {
      tick = idx;
      ctx.sfx.play(idx >= T.countdownFrom - 1 ? 'go' : 'countdown');
      beatFx();
    }
    if (timer >= T.tutorialDemoTime - 1e-6) enterIntro();
  }

  function resolveMove(move) {
    if (!move) {
      phase = 'retry';
      timer = 0;
      fx.flash('#ffbf3f', 0.2, 0.14);
      fx.shake(0.22);
      return;
    }
    playerMove = move;
    cpuMove = pickCpuMove(ctx.rng);
    lastResult = judge(playerMove, cpuMove);
    if (lastResult === 'win') {
      playerScore += 1;
      playerLit[playerScore - 1] = vt + T.resolveDelay;
    } else if (lastResult === 'lose') {
      cpuScore += 1;
      cpuLit[cpuScore - 1] = vt + T.resolveDelay;
    }
    phase = 'reveal';
    timer = 0;
    resolved = false;
    outline.freeze();
    ctx.sfx.play(lastResult);
    // the capture: a white flash, a beat of stillness, a ring around the captured hand
    fx.flash('#ffffff', 0.55, 0.14);
    fx.hitStop(T.captureHitStop);
    fx.ring(P_CX, PALM_Y, { r0: 60, r1: 230, life: 0.4, color: '#7fffd4', width: 6 });
  }

  // The round result lands: burst / shake / float text.
  function resolveRound() {
    resolved = true;
    if (lastResult === 'win') {
      fx.burst(P_CX, P_CY, { count: 26, colors: BURST_COLORS, speed: [160, 460], angle: -Math.PI / 2, spread: Math.PI * 2, life: [0.4, 0.8], size: [6, 12], gravity: 900 });
      fx.ring(P_CX, PALM_Y, { r0: 40, r1: 220, life: 0.5, color: '#7fffd4', width: 6 });
      fx.flash('#7fffd4', 0.22, 0.18);
      fx.floatText(520, 290, '+1 ponto', { color: '#5dff7a', size: 40, life: 1 });
    } else if (lastResult === 'lose') {
      fx.shake(0.6);
      fx.burst(C_CX, 270, { count: 16, colors: ['#ff7b7b', '#ffffff', '#ffb84a'], speed: [140, 380], angle: -Math.PI / 2, spread: Math.PI * 2, life: [0.4, 0.7], size: [6, 11], gravity: 900 });
      fx.flash('#ff3b3b', 0.18, 0.18);
      fx.floatText(760, 290, '+1 ponto', { color: '#ff7b7b', size: 40, life: 1 });
    } else {
      fx.ring(CTR_X, CTR_Y, { r0: 20, r1: 150, life: 0.45, color: '#ffe84a', width: 6 });
      fx.floatText(CTR_X, 290, 'Empate!', { color: '#ffe84a', size: 44, life: 0.9 });
    }
  }

  function enterOver() {
    phase = 'over';
    winner = playerScore >= T.winScore ? 'player' : 'cpu';
    timer = 0;
    overTime = 0;
    confettiT = 0;
    if (winner === 'player') {
      fx.flash('#ffe84a', 0.35, 0.25);
      for (let i = 0; i < 3; i++) {
        fx.burst(P_CX + i * 310, 160, { count: 22, colors: [...BURST_COLORS, '#ff7bd5'], speed: [160, 420], angle: Math.PI / 2, spread: Math.PI * 1.2, life: [1.0, 1.8], size: [6, 11], gravity: 380, drag: 0.8, shape: 'paper' });
      }
    } else {
      fx.shake(0.9);
      fx.flash('#ff3b3b', 0.3, 0.25);
    }
  }

  function finishReveal() {
    if (!resolved) resolveRound();
    if (playerScore >= T.winScore || cpuScore >= T.winScore) {
      enterOver();
      return;
    }
    if (lastResult !== 'draw') round += 1;
    enterCountdown();
  }

  // Confetti while the player has won the match. Uses the cosmetic generator, never ctx.rng.
  function celebrate(d) {
    if (winner !== 'player') return;
    confettiT += d;
    while (confettiT >= T.confettiEvery) {
      confettiT -= T.confettiEvery;
      const x = lerp(160, 1120, cosmetic());
      fx.burst(x, 110, { count: 10, colors: [...BURST_COLORS, '#ff7bd5'], speed: [60, 220], angle: Math.PI / 2, spread: Math.PI * 0.9, life: [1.2, 2.0], size: [6, 10], gravity: 320, drag: 0.8, shape: 'paper' });
    }
  }

  // ---------------------------------------------------------------- visual state (cosmetic only)

  function updateChips(d) {
    let target = -1;
    let level = 0;
    if ((phase === 'reveal' || phase === 'over') && playerMove) {
      target = MOVES.indexOf(playerMove);
      level = 1;
    } else if (sign && phase !== 'retry') {
      target = MOVES.indexOf(sign);
      level = signHeld >= T.minPoseHeld ? 1 : 0.55;
    }
    const k = d > 0 ? 1 - Math.exp(-d / T.chipTau) : 0;
    for (let i = 0; i < 3; i++) chipV[i] += ((i === target ? level : 0) - chipV[i]) * k;
  }

  // A held hand (dropout) keeps the last sign on screen; only a hand that is gone clears it.
  function updateSign(d, hand) {
    if (hand && hand.present && hand.held) return;
    const next = readSign(hand);
    if (next === sign) signHeld += d;
    else { sign = next; signHeld = 0; }
  }

  const inDemo = () => phase === 'tutorial' && tutorialStep === DEMO_STEP;

  // How far the current tutorial sign has been held, 0..1 (0 outside the sign steps).
  function tutorialFrac() {
    if (phase !== 'tutorial' || tutorialStep < 0 || tutorialStep >= SIGN_STEPS) return 0;
    return clamp(hold.value() / T.tutorialHold, 0, 1);
  }

  // Countdown beat pump: 0 outside a beat, a dip of bobAmp px and back inside it (also in the tutorial demo).
  function bobNow() {
    if (phase !== 'countdown' && phase !== 'capture' && !inDemo()) return 0;
    const u = (phase === 'capture' ? timer : timer - tick * T.countdownTick) / T.beatLen;
    if (u < 0 || u >= 1) return 0;
    return T.bobAmp * (u < 0.5 ? ease.inOutQuad(u * 2) : ease.inOutQuad(2 - u * 2));
  }

  // Age of the round result in seconds (negative while it has not landed yet).
  function resultAge() {
    if (phase === 'over') return 99;
    if (phase === 'reveal') return timer - T.resolveDelay;
    return -1;
  }

  // 0..1 build-up of the capture window (0 outside it).
  const tension = () => (phase === 'capture' ? seg(timer, 0.15, T.captureTime) : 0);

  function moodNow() {
    if (phase === 'retry') return 'neutral';
    if (phase === 'reveal' || phase === 'over') {
      if (resultAge() < 0) return 'focused';
      if (lastResult === 'win') return 'shocked';
      if (lastResult === 'lose') return 'smug';
      return 'neutral';
    }
    return 'focused';
  }

  // ---------------------------------------------------------------- drawing

  function drawComputer(g, bob) {
    const p = compParams;
    p.vt = vt;
    p.mood = moodNow();
    p.bob = bob;
    p.sprite = 'hand_rock';
    p.scale = 1;
    p.alpha = 1;
    p.dx = 0;
    p.dim = false;
    if ((phase === 'reveal' || phase === 'over') && cpuMove) {
      const age = phase === 'reveal' ? timer : 99;
      const ra = resultAge();
      p.sprite = MOVE_SPRITE[cpuMove];
      p.scale = 1.5 - 0.5 * ease.outBack(seg(age, 0, T.revealPop));
      if (ra >= 0) {
        if (lastResult === 'win') {
          const k = ease.outCubic(seg(ra, 0, 0.3));
          p.scale *= lerp(1, 0.85, k);
          p.alpha = lerp(1, 0.7, k);
          p.dim = true;
          p.dx = Math.sin(ra * 62) * 12 * (1 - seg(ra, 0, 0.7));
        } else {
          const amp = lastResult === 'lose' ? 0.1 : 0.06;
          p.scale *= 1 + amp * (1 - ease.outCubic(seg(ra, 0, 0.5)));
        }
      }
    } else if (phase === 'countdown' || inDemo()) {
      p.scale = lerp(0.85, 1, ease.outCubic(seg(timer, 0, 0.3)));
    } else if (phase === 'capture') { // it holds its hand back, trembling harder and harder
      const k = tension();
      p.dx = Math.sin(vt * 70) * 7 * k;
      p.scale = 1 + 0.12 * k;
    } else if (phase === 'retry') {
      p.alpha = 0.7;
    }
    scene.computer(g, p);
  }

  function drawPlayer(g, bob) {
    const hand = last;
    const frozen = outline.isFrozen();
    const vis = outline.visible();
    const live = hand && hand.present;
    // pump with the beats, as the hands do in the prototype
    const cy = PALM_Y + bob;
    let alpha = 1;
    let scale = 1;
    let style = OUTLINE_STYLES.neutral;
    let color;
    let progress;
    let highlight;
    let dx = 0;

    if (phase === 'intro') {
      alpha = ease.outCubic(seg(timer, 0, 0.7));
      scale = 0.8 + 0.2 * alpha;
    } else if (phase === 'countdown') {
      style = OUTLINE_STYLES.reading;
    } else if (phase === 'capture') {
      style = OUTLINE_STYLES.reading;
      progress = clamp(timer / T.captureTime, 0, 1);
    } else if (phase === 'tutorial') {
      const frac = tutorialFrac();
      style = frac > 0 || inDemo() ? OUTLINE_STYLES.reading : OUTLINE_STYLES.neutral;
      if (frac > 0) progress = frac;
    } else if (phase === 'retry') {
      style = OUTLINE_STYLES.weak;
      dx = Math.sin(vt * 90) * 7 * (1 - seg(timer, 0, 0.45));
    } else if (phase === 'reveal' || phase === 'over') {
      style = OUTLINE_STYLES.recognised;
      if (phase === 'reveal') scale *= 1 + 0.12 * (1 - ease.outCubic(seg(timer, 0, 0.35)));
      const ra = resultAge();
      if (ra >= 0 && lastResult === 'lose') {
        const k = ease.outCubic(seg(ra, 0, 0.5));
        alpha *= lerp(1, 0.5, k);
        scale *= lerp(1, 0.94, k);
        if (ra < 0.45) color = '#ff3b3b';
      } else if (ra >= 0 && lastResult === 'win') {
        scale *= 1 + 0.05 * (1 - ease.outCubic(seg(ra, 0, 0.4)));
      }
    }

    const shownPose = frozen ? playerMove : (live ? sign : null);
    if (shownPose === 'victory' && (frozen || signHeld >= T.minPoseHeld || phase === 'capture' || phase === 'tutorial')) highlight = HL_VICTORY;

    scene.playerGlow(g, P_CX, cy, scale, alpha * vis);

    let drawn = false;
    const pts = outline.place(scale, bob, dx);
    if (pts && vis > 0.003 && ctx.ghost && typeof ctx.ghost.draw === 'function') {
      go.alpha = (style.alpha * alpha * vis) / 0.9; // drawHandGhost applies the 'ok' preset alpha (0.9) on top
      go.color = color || style.color;
      go.fillAlpha = style.fillAlpha;
      go.lineWidth = style.lineWidth;
      go.glow = style.glow;
      go.glowStrength = style.glowStrength;
      go.progressColor = style.progressColor;
      go.progress = progress;
      go.highlight = highlight;
      ctx.ghost.draw(g, pts, go);
      drawn = true;
    }

    // "show your hand" target while there is no hand
    if (!frozen && vis < 1 && phase !== 'over') {
      const tp = outline.target();
      if (tp && ctx.ghost && typeof ctx.ghost.draw === 'function') {
        const pulse = 0.65 + 0.35 * Math.sin(vt * 3);
        go.alpha = (OUTLINE_STYLES.target.alpha * pulse * (1 - vis) * (phase === 'intro' ? alpha : 1)) / 0.9;
        go.color = OUTLINE_STYLES.target.color;
        go.fillAlpha = OUTLINE_STYLES.target.fillAlpha;
        go.lineWidth = OUTLINE_STYLES.target.lineWidth;
        go.glow = OUTLINE_STYLES.target.glow;
        go.glowStrength = OUTLINE_STYLES.target.glowStrength;
        go.progress = undefined;
        go.highlight = undefined;
        ctx.ghost.draw(g, tp, go);
      }
    }

    // the capture window: a ring closing in on the hand
    if (phase === 'capture') {
      const k = tension();
      g.save();
      g.globalAlpha = 0.25 + 0.6 * k;
      g.strokeStyle = '#7fffd4';
      g.lineWidth = 3 + 4 * k;
      g.beginPath();
      g.arc(P_CX, cy, lerp(260, 165, ease.outCubic(k)), 0, Math.PI * 2);
      g.stroke();
      g.restore();
    }

    // capture pulse
    if (phase === 'reveal') {
      g.save();
      g.globalCompositeOperation = 'lighter';
      scene.pulseRing(g, P_CX, cy, 130, 250, seg(timer, 0, 0.6) || -1, '#7fffd4', 8);
      g.restore();
    }

    // what the game reads, in words
    const showName = frozen ? playerMove : (live ? sign : null);
    if (phase === 'tutorial' && vt - tutFlashAt < 0.8) {
      const k = ease.outBack(seg(vt - tutFlashAt, 0, 0.25));
      g.save();
      g.translate(P_CX, 164);
      g.scale(k, k);
      g.globalAlpha = 1 - seg(vt - tutFlashAt, 0.55, 0.8);
      scene.txt(g, TUT_TEXT.done, 0, 0, 34, '#5dff7a', 'center', true, '#02030f', 6);
      g.restore();
    } else if (frozen && phase !== 'retry') {
      const k = ease.outBack(seg(timer, 0, 0.25));
      g.save();
      g.translate(P_CX, 164);
      g.scale(k, k);
      scene.txt(g, MOVE_NAME[playerMove], 0, 0, 34, '#ffe84a', 'center', true, '#02030f', 6);
      g.restore();
    } else if (!live && !drawn) {
      scene.txt(g, 'Mostre sua mão', P_CX, 164, 30, '#ffffff', 'center', true, '#02030f', 6);
    } else if (!live) {
      g.globalAlpha = 1 - vis;
      scene.txt(g, 'Mostre sua mão', P_CX, 164, 30, '#ffffff', 'center', true, '#02030f', 6);
      g.globalAlpha = 1;
    } else if (showName) {
      const ready = signHeld >= T.minPoseHeld;
      scene.txt(g, MOVE_NAME[showName], P_CX, 164, 30, ready ? '#7fffd4' : '#bfeeff', 'center', true, '#02030f', 6);
    } else {
      scene.txt(g, '?', P_CX, 166, 36, '#ffbf3f', 'center', true, '#02030f', 6);
    }
  }

  function drawDemoCentre(g) {
    // the three words of the call, one per beat; "PÔ!" stays until the demo ends
    const age = timer - tick * T.countdownTick;
    const s = lerp(1.6, 1, ease.outBack(seg(age, 0, T.numberPop)));
    const last3 = tick >= T.countdownFrom - 1;
    const al = last3 ? 1 : 1 - seg(age, 0.5, 0.78);
    if (!(al > 0.001)) return;
    const ci = clamp(tick, 0, 2);
    g.save();
    g.globalAlpha = al;
    g.translate(CTR_X, CTR_Y + 30);
    g.scale(s, s);
    scene.txt(g, BEAT_WORDS[ci], 0, 0, last3 ? 130 : 96, BEAT_COLORS[ci], 'center', true, '#0a0a40', 12);
    g.restore();
  }

  function drawCentre(g) {
    if (inDemo()) {
      drawDemoCentre(g);
    } else if (phase === 'countdown') {
      const age = timer - tick * T.countdownTick;
      const s = lerp(1.6, 1, ease.outBack(seg(age, 0, T.numberPop)));
      const al = 1 - seg(age, 0.4, 0.74);
      if (al > 0.001) {
        const ci = clamp(tick, 0, 2);
        g.save();
        g.globalAlpha = al;
        g.translate(CTR_X, CTR_Y + 30);
        g.scale(s, s);
        scene.txt(g, BEAT_WORDS[ci], 0, 0, 96, BEAT_COLORS[ci], 'center', true, '#0a0a40', 12);
        g.restore();
      }
    } else if (phase === 'capture') { // the PÔ stays up, swelling and shaking, until the hands are revealed
      const k = tension();
      const s = lerp(1.6, 1, ease.outBack(seg(timer, 0, T.numberPop))) * (1 + 0.15 * k);
      g.save();
      g.translate(CTR_X + Math.sin(vt * 83) * 4 * k, CTR_Y + 30 + Math.sin(vt * 97) * 4 * k);
      g.scale(s, s);
      scene.txt(g, BEAT_WORDS[2], 0, 0, 130, BEAT_COLORS[2], 'center', true, '#0a0a40', 12);
      g.restore();
    } else if (phase === 'retry') {
      const k = ease.outBack(seg(timer, 0, 0.2));
      g.save();
      g.translate(CTR_X, CTR_Y + 40);
      g.scale(k, k);
      scene.txt(g, '?', 0, 0, 130, '#ff7b7b', 'center', true, '#0a0a40', 12);
      g.restore();
    }
  }

  function drawBanners(g) {
    if (inDemo()) {
      const k = ease.outCubic(seg(timer, 0, 0.3));
      scene.banner(g, TUT_TEXT.demo, 530, 40, '#ffffff', k, k);
    } else if (phase === 'intro') {
      const k = ease.outCubic(seg(timer, 0.1, 0.35));
      scene.banner(g, 'Mostre a mão para a câmera', 530, 40, '#ffffff', k, k * (1 - seg(timer, T.introTime - 0.25, T.introTime)));
    } else if (phase === 'countdown') {
      if (timer < T.countdownTick) {
        const k = ease.outCubic(seg(timer, 0, 0.25));
        scene.banner(g, `Rodada ${round}`, 530, 40, '#ffffff', k, k * (1 - seg(timer, T.countdownTick - 0.15, T.countdownTick)));
      }
    } else if (phase === 'retry') {
      const k = ease.outCubic(seg(timer, 0, 0.25));
      scene.banner(g, 'Não entendi. De novo!', 530, 40, '#ff7b7b', k, k * (1 - seg(timer, T.retryTime - 0.25, T.retryTime)));
    } else if (phase === 'reveal' && lastResult && playerMove && cpuMove) {
      const ra = timer - T.resolveDelay;
      if (ra >= 0) {
        const k = ease.outCubic(seg(ra, 0, 0.25));
        const al = k * (1 - seg(timer, T.revealTime - 0.25, T.revealTime));
        let main;
        if (lastResult === 'win') main = `${MOVE_NAME[playerMove]} ${MOVE_VERB[playerMove]} ${MOVE_NAME[cpuMove]}!`;
        else if (lastResult === 'lose') main = `${MOVE_NAME[cpuMove]} ${MOVE_VERB[cpuMove]} ${MOVE_NAME[playerMove]}!`;
        else main = `Os dois jogaram ${MOVE_NAME[playerMove]}!`;
        scene.banner(g, main, 512, 40, '#ffffff', k, al);
        scene.banner(g, RESULT_TEXT[lastResult], 552, 28, lastResult === 'win' ? '#5dff7a' : lastResult === 'lose' ? '#ff7b7b' : '#ffe84a', k, al);
      }
    }
  }

  function drawScene(g) {
    const bob = bobNow();
    scene.windowFrame(g, meta.title);
    scene.arena(g, vt);
    if (phase === 'countdown' || phase === 'capture' || inDemo()) {
      const u = (phase === 'capture' ? timer : timer - tick * T.countdownTick) / 0.25;
      if (u >= 0 && u < 1) scene.beatFlash(g, 1 - u);
    }
    const tutSigns = phase === 'tutorial' && !inDemo(); // steps 0..2 give the computer's half to the lesson panel
    scene.headers(g, !tutSigns);
    if (!tutSigns) drawComputer(g, bob);
    drawPlayer(g, bob);
    drawCentre(g);
    if (!tutSigns) scene.scoreboard(g, vt, playerLit, cpuLit);
    for (let i = 0; i < 3; i++) chipOut[i] = chipV[i];
    scene.chips(g, chipOut);
    drawBanners(g);
    const live = phase === 'intro' || phase === 'countdown' || phase === 'capture' || phase === 'retry' || phase === 'tutorial';
    scene.statusBar(
      g,
      phase === 'tutorial' ? TUT_TEXT.status : `Rodada ${round}`,
      'Punho = Pedra · Mão aberta = Papel · V = Tesoura',
      live ? `Detectando: ${detectedLabel(last, sign)}` : '',
    );
  }

  function drawFinale(g) {
    const won = winner === 'player';
    const k = ease.outBack(seg(overTime, 0, 0.45));
    g.save();
    g.translate(CTR_X, 172);
    g.scale(k, k);
    scene.txt(g, won ? 'VOCÊ VENCEU!' : 'O COMPUTADOR VENCEU', 0, 0, won ? 68 : 54, won ? '#ffe84a' : '#ff7b7b', 'center', true, '#02030f', 10);
    g.restore();
  }

  return {
    start() {
      init();
      if (!started) { // only the very first start() of this game instance teaches; "Jogar de novo" goes straight to the intro
        phase = 'tutorial';
        tutorialStep = 0;
      }
      started = true;
      const layer = ctx.ghost && ctx.ghost.layer;
      if (layer) layer.setMode('off'); // this game draws the player's hand itself
    },

    // Leave the tutorial for the normal intro. Harmless in any other phase.
    skipTutorial() {
      if (phase === 'tutorial') enterIntro();
    },

    update(dt, hand) {
      last = hand;
      const d = dt > 0 ? dt : 0; // a hit-stop passes dt = 0: nothing may advance, nothing may divide by it
      vt += d;
      outline.update(d, hand);
      updateSign(d, hand);
      updateChips(d);
      if (phase === 'over') {
        overTime += d;
        celebrate(d);
        if (overTime < T.endGuard) return;
        const action = ctx.kit.endScreenAction(ctx, hand);
        if (action === 'again') this.start();
        else if (action === 'exit') ctx.exit();
        return;
      }
      timer += d;
      if (phase === 'tutorial') {
        if (d > 0) stepTutorial(d, hand);
      } else if (phase === 'intro') {
        if (timer >= T.introTime) enterCountdown();
      } else if (phase === 'countdown') {
        const idx = Math.floor(timer / T.countdownTick);
        if (idx >= T.countdownFrom - 1) {
          enterCapture();
        } else if (idx !== tick) {
          tick = idx;
          ctx.sfx.play('countdown');
          beatFx();
        }
      } else if (phase === 'capture') {
        stepCapture(d, hand);
      } else if (phase === 'retry') {
        if (timer >= T.retryTime) enterCountdown();
      } else if (phase === 'reveal') {
        if (!resolved && timer >= T.resolveDelay) resolveRound();
        if (timer >= T.revealTime) finishReveal();
      }
    },

    draw(g) {
      drawScene(g);
      if (phase === 'tutorial') {
        if (inDemo()) {
          ctx.kit.bar(g, CTR_X - 150, 556, 300, 14, clamp(timer / T.tutorialDemoTime, 0, 1), { color: ctx.kit.PAL.title });
          tutView.skipButton(g, last);
        } else {
          tutView.panel(g, { step: tutorialStep, frac: tutorialFrac(), stepAge: timer }, last);
        }
      }
      if (phase === 'over') {
        const won = winner === 'player';
        ctx.kit.endScreen(g, ctx, last || emptyHand(), {
          title: won ? 'Você venceu!' : 'O computador venceu',
          lines: [`Placar final: ${playerScore} x ${cpuScore}`],
        });
        drawFinale(g);
      }
    },

    stop() {
      const layer = ctx.ghost && ctx.ghost.layer;
      if (layer) layer.setMode('auto');
    },

    // Read by the shell: the last capture failed, so it can show the player what the camera sees.
    get captureFailed() { return phase === 'retry'; },

    get state() {
      return { phase, round, playerScore, cpuScore, playerMove, cpuMove, lastResult, winner, tutorialStep };
    },
  };
}

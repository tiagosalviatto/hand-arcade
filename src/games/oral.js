// Chamada Oral: the boss fires mental-maths questions, every answer is a number from 0 to 10 shown with the
// fingers. A number held long enough is noted down and IS the answer: right ends the question at once, wrong
// only gets a light red stamp on the note and the player may try again while the timer lasts.
// This file holds the RULES only. Drawing and sound live in a view (oral/naked.js is the bare test view).
import { readInput, FINGER_TUNING } from './oral/fingers.js';
import { makeQuestion, tierFor, TIERS } from './oral/questions.js';
import { createNakedView } from './oral/naked.js';
import { createView } from './oral/view.js';

export const meta = { id: 'oral', title: 'Chamada Oral', icon: 'icon_oral' };

export const TUNING = {
  lives: 3,               // timeouts before the boss gives up on you (a wrong number costs no life)
  // ---- timer: limit = max(minTime, startTime * timeDecay ^ questionNumber) + question.extra
  startTime: 12,          // seconds for the first question
  timeDecay: 0.96,        // multiplied in at every question
  minTime: 5.5,           // floor (reading the hand + confirming already costs about 2 s)
  // ---- difficulty
  tierEvery: 3,           // a new tier of questions unlocks every N questions
  topChance: 0.6,         // chance that a question comes from the highest unlocked tier
  // ---- reading the hand
  numberHold: 0.45,       // a number must be held this long to be registered
  zeroHold: 0.8,          // ... a zero (closed fist) longer: hands pass through a fist when changing
  readGrace: 0.12,        // a reading may flicker for this long without restarting the hold
  // ---- flow
  introHold: 0.6,         // thumbs-up held this long on the intro screen starts the game
  rightTime: 0.8,         // feedback after a right answer
  wrongTime: 1.7,         // feedback after a timeout (shows the right answer)
  missTimePenalty: 0,     // seconds taken off the timer by each wrong number (0 = only the light warning)
  endGuard: 0.5,          // seconds before the end screen accepts a pinch or a thumbs-up
  againHold: 0.7,         // thumbs-up held this long on the end screen plays again
  // ---- grade (0..10) on the end screen: how far you came plus how clean the answers were
  gradeProgress: 7,       // points for right answers on the way to full difficulty (see fullAt)
  gradePrecision: 3,      // points for the share of questions answered right at the first number
  // ---- score
  basePoints: 100,
  speedPoints: 100,       // times the fraction of the timer left
  streakPoints: 10,       // times the current streak
  missFactor: 0.5,        // the points of a question are multiplied by this for each wrong number given
  fingers: FINGER_TUNING,
};

export const START_BTN = { x: 490, y: 560, w: 300, h: 72 };

export function timeLimitFor(n, question, T = TUNING) {
  return Math.max(T.minTime, T.startTime * Math.pow(T.timeDecay, n)) + ((question && question.extra) || 0);
}

// How many right answers it takes to see everything the game has today: the last tier unlocked AND the timer
// down to its floor. Past that the questions only repeat at the same difficulty.
export function fullAt(T = TUNING) {
  const lastTier = T.tierEvery * (TIERS.length - 1);
  const floor = T.timeDecay < 1 && T.minTime < T.startTime ? Math.ceil(Math.log(T.minTime / T.startTime) / Math.log(T.timeDecay)) : 0;
  return Math.max(lastTier, floor) + 1;
}

// The end-of-meeting report. Pure: `log` is the per-question record the game keeps.
export function reportFor(log, score, bestStreak, T = TUNING) {
  const total = log.length;
  const right = log.filter((e) => e.resultado === 'right').length;
  const clean = log.filter((e) => e.resultado === 'right' && !e.erros).length;
  const goal = fullAt(T);
  const progress = Math.min(1, right / goal);
  const precision = total > 0 ? clean / total : 0;
  const grade = Math.round((T.gradeProgress * progress + T.gradePrecision * precision) * 10) / 10;
  const tier = log.reduce((m, e) => Math.max(m, e.nivel), 0);      // highest tier seen, 1-based (0 = none)
  return { score, right, clean, total, bestStreak, goal, progress, precision, grade, tier, tiers: TIERS.length, beyond: Math.max(0, right - goal) };
}

// Test-run options from the address bar: ?nivel=12 starts at question 12, ?vidas=99 changes the lives.
// ?arte=0 switches to the bare view.
function urlOptions() {
  const out = { level: 0, lives: null, art: true };
  if (typeof window === 'undefined' || !window.location) return out;
  try {
    const p = new URLSearchParams(window.location.search);
    const level = parseInt(p.get('nivel'), 10);
    const lives = parseInt(p.get('vidas'), 10);
    if (Number.isFinite(level) && level > 0) out.level = level;
    if (Number.isFinite(lives) && lives > 0) out.lives = lives;
    out.art = p.get('arte') !== '0';
  } catch (e) { /* no address bar: defaults */ }
  return out;
}

export function createGame(ctx) {
  // The full-dress view is the game; ?arte=0 brings back the bare tuning view (numbers on screen).
  const makeView = ctx.oralView || (urlOptions().art ? createView : createNakedView);
  const view = makeView(ctx, { TUNING, TIERS, START_BTN });
  let phase = 'intro';
  let n = 0;                  // question number, 0-based (drives tier and timer)
  let startLevel = 0;
  let lives = TUNING.lives;
  let maxLives = TUNING.lives;
  let score = 0;
  let streak = 0;
  let bestStreak = 0;
  let right = 0;
  let question = null;
  let timeLimit = 0;
  let timeLeft = 0;
  let candidate = null;       // the last number noted down (a wrong one stays there, stamped, until replaced)
  let misses = 0;             // wrong numbers given to the current question
  let stableVal = null;       // number currently being held
  let stableT = 0;
  let graceT = 0;
  let introT = 0;
  let feedback = null;        // { result: 'right'|'wrong'|'timeout', given, answer, points }
  let feedbackT = 0;
  let overT = 0;
  let againT = 0;
  let report = null;
  let read = readInput(null);
  let lastHand = null;
  let log = [];
  // Keyboard fallback (mouse input has no fingers): digits, X = 10, Enter/space = thumbs-up.
  const keys = { number: null, confirm: false };
  let listening = false;

  function onKey(ev) {
    if (ev.repeat || ev.ctrlKey || ev.metaKey || ev.altKey) return;
    game.key(ev.key);
  }

  function emit(type, data) { view.event(type, data || {}); }

  function nextQuestion() {
    const tier = tierFor(n, ctx.rng, TUNING);
    question = makeQuestion(tier, ctx.rng, question ? question.text : '');
    timeLimit = timeLimitFor(n, question);
    timeLeft = timeLimit;
    candidate = null;
    misses = 0;
    stableVal = null;
    stableT = 0;
    graceT = 0;
    feedback = null;
    phase = 'ask';
    emit('question', { n, tier: question.tier, text: question.text, limit: timeLimit });
  }

  function resolve(result, given) {
    const used = timeLimit - timeLeft;
    let points = 0;
    if (result === 'right') {
      streak += 1;
      bestStreak = Math.max(bestStreak, streak);
      right += 1;
      points = Math.round((TUNING.basePoints + TUNING.speedPoints * Math.max(0, timeLeft / timeLimit) + TUNING.streakPoints * (streak - 1))
        * Math.pow(TUNING.missFactor, misses));
      score += points;
    } else {
      streak = 0;
      lives -= 1;
    }
    log.push({
      n: n + 1, nivel: question.tier + 1, tipo: question.kind, pergunta: question.text, resposta: question.answer,
      dada: given === null ? '' : given, erros: misses, resultado: result, tempo: +used.toFixed(2), limite: +timeLimit.toFixed(2),
    });
    feedback = { result, given, answer: question.answer, points };
    feedbackT = result === 'right' ? TUNING.rightTime : TUNING.wrongTime;
    phase = 'feedback';
    emit(result, { given, answer: question.answer, points, streak, lives, used, limit: timeLimit });
  }

  function finish() {
    phase = 'over';
    overT = 0;
    againT = 0;
    report = reportFor(log, score, bestStreak);
    emit('over', report);
    if (typeof window !== 'undefined') {
      window.__oralLog = log;
      if (typeof console !== 'undefined' && console.table) console.table(log);
    }
  }

  // A number was noted down: right answers the question, wrong is only a warning.
  function note(value) {
    candidate = value;
    if (value === question.answer) return true;
    misses += 1;
    streak = 0;
    timeLeft -= TUNING.missTimePenalty;
    emit('miss', { value, misses });
    return false;
  }

  // The 'ask' phase: hold a number to note it down. Returns true when the right one was given.
  function trackAnswer(dt) {
    keys.confirm = false;
    if (keys.number !== null) {
      const v = keys.number;
      keys.number = null;
      stableVal = null;
      if (v !== candidate) return note(v);
    }
    if (read.kind === 'number') {
      if (read.value === stableVal) { stableT += dt; graceT = 0; }
      else { stableVal = read.value; stableT = 0; graceT = 0; }
      const need = read.value === 0 ? TUNING.zeroHold : TUNING.numberHold;
      if (stableT >= need && candidate !== read.value) return note(read.value);
    } else {
      graceT += dt;
      if (graceT > TUNING.readGrace) { stableVal = null; stableT = 0; }
    }
    return false;
  }

  const game = {
    start() {
      const opt = urlOptions();
      startLevel = opt.level;
      maxLives = opt.lives || TUNING.lives;
      phase = 'intro';
      n = startLevel;
      lives = maxLives;
      score = 0;
      streak = 0;
      bestStreak = 0;
      right = 0;
      question = null;
      candidate = null;
      introT = 0;
      feedback = null;
      report = null;
      againT = 0;
      log = [];
      keys.number = null;
      keys.confirm = false;
      if (!listening && typeof window !== 'undefined' && window.addEventListener) {
        window.addEventListener('keydown', onKey);
        listening = true;
      }
      view.reset();
      emit('intro');
    },

    // Keyboard fallback, also the test entry point: '0'..'9', 'x' (10); 'Enter' / ' ' starts the game.
    key(k) {
      if (k === 'Enter' || k === ' ') keys.confirm = true;
      else if (k === 'x' || k === 'X') keys.number = 10;
      else if (typeof k === 'string' && k.length === 1 && k >= '0' && k <= '9') keys.number = +k;
    },

    update(dt, hand) {
      lastHand = hand;
      read = readInput(hand, TUNING.fingers);
      if (phase === 'intro') {
        introT = read.kind === 'joinha' ? introT + dt : 0;
        const clicked = hand && hand.pinchStart && ctx.kit.hit(hand, START_BTN.x, START_BTN.y, START_BTN.w, START_BTN.h);
        if (introT >= TUNING.introHold || clicked || keys.confirm) {
          keys.confirm = false;
          keys.number = null;
          emit('start');
          nextQuestion();
        }
      } else if (phase === 'ask') {
        timeLeft -= dt;
        if (trackAnswer(dt)) resolve('right', candidate);
        else if (timeLeft <= 0) { timeLeft = 0; resolve('timeout', candidate); }
      } else if (phase === 'feedback') {
        feedbackT -= dt;
        keys.number = null;
        keys.confirm = false;
        if (feedbackT <= 0) {
          if (lives <= 0) finish();
          else { n += 1; nextQuestion(); }
        }
      } else if (phase === 'over') {
        overT += dt;
        if (overT >= TUNING.endGuard) {
          const action = ctx.kit.endScreenAction(ctx, hand);
          // a held thumbs-up (or Enter) plays again; the pinch buttons still work
          againT = read.kind === 'joinha' ? againT + dt : 0;
          if (action === 'again' || againT >= TUNING.againHold || keys.confirm) { game.start(); return; }
          if (action === 'exit') { ctx.exit(); return; }
        }
      }
      view.update(dt, game.info, hand);
    },

    draw(g) { view.draw(g, game.info, lastHand); },

    stop() {
      if (listening && typeof window !== 'undefined' && window.removeEventListener) window.removeEventListener('keydown', onKey);
      listening = false;
      view.release();
    },

    // Everything a view needs to draw the frame.
    get info() {
      const need = stableVal === 0 ? TUNING.zeroHold : TUNING.numberHold;
      return {
        phase, n, startLevel, lives, maxLives, score, streak, bestStreak, right, total: log.length,
        question, timeLimit, timeLeft, candidate, misses, read,
        holdValue: stableVal, holdFrac: stableVal === null ? 0 : Math.min(1, stableT / need),
        wrongNote: phase === 'ask' && candidate !== null,
        introFrac: Math.min(1, introT / TUNING.introHold),
        report, againFrac: Math.min(1, againT / TUNING.againHold),
        feedback, log, topTier: Math.min(TIERS.length - 1, Math.floor(n / TUNING.tierEvery)),
      };
    },

    get state() {
      return {
        phase, n, lives, score, streak, right, candidate, misses,
        question: question ? question.text : null, answer: question ? question.answer : null,
        timeLeft: +timeLeft.toFixed(3), timeLimit: +timeLimit.toFixed(3),
        result: feedback ? feedback.result : null,
      };
    },
  };
  return game;
}

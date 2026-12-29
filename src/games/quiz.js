// Office Quizz: a game show for two players, one hand each, in front of the same camera.
// Both keep the hand closed. The question goes up alone, then its four options, and only then the buttons go live:
// opening the hand IS pressing the button, and opening it early is a false start. Whoever opens first answers with 1 to 4 fingers. A wrong answer (or
// none) hands the question to the other player. Every question is worth the same single point from the first to
// the last, right, wrong or stolen, so no round can decide the match by itself: what grows is the difficulty.
// First to 10 wins, but only two points clear. Each player has one help, the cards, called with a thumbs-up while
// answering: two wrong options leave the screen.
// This file holds the RULES only. Drawing and sound live in quiz/view.js.
import { createSeats, emptySeat, HAND_TUNING } from './quiz/hands.js';
import { createDealer, TIERS } from './quiz/questions.js';
import { createView } from './quiz/view.js';

export const meta = { id: 'quiz', title: 'Office Quizz', icon: 'icon_quiz' };

export const TUNING = {
  goal: 10,               // points to win...
  lead: 2,                // ...with at least this many more than the rival, so one question never settles a close match
  value: 1,               // points for a right answer, the same in every block
  // ---- the blocks only change the questions. tiers: the levels it takes turns between. askTime: seconds to press
  // the button. answerTime: seconds to answer after pressing. suspense: drum roll before the result.
  rounds: [
    { name: 'Aquecimento', questions: 5, tiers: [0], askTime: 10, answerTime: 5.5, suspense: 0.7, hint: 'Perguntas fáceis: ganha a mão mais rápida' },
    { name: 'Esquentou', questions: 7, tiers: [1, 1, 0], askTime: 10, answerTime: 5.5, suspense: 0.9, hint: 'Agora precisa pensar um pouco' },
    { name: 'Hora da verdade', questions: Infinity, tiers: [2, 1], askTime: 12, answerTime: 5.5, suspense: 1.2, hint: 'As mais difíceis entram em jogo' },
  ],
  penalty: 1,             // points lost by a player who pressed and got it wrong (never below zero)
  stealValue: 1,          // points for answering a question the other player missed
  stealExtra: 1.5,        // extra answer time for a steal: that hand starts closed and its owner was not ready
  maxQuestions: 40,       // from here on whoever leads wins, so an even match also ends
  // ---- the cards: once per player and match
  helpHold: 0.7,          // thumbs-up held this long while answering
  helpGuard: 0.5,         // not right after the turn starts: the hand is still moving
  helpTime: 3,            // seconds given back
  helpLeaves: 2,          // options left on the screen
  // ---- reading time: nobody can press before it ends
  readBase: 1.3,          // s the question stays alone on the screen...
  readPerChar: 0.035,     // ...plus this for each character of it
  readMax: 3.8,
  optionsTime: 1.6,       // s the options are up before the buttons go live
  burnTime: 1.5,          // false start: that player's button stays dead this long after the others go live
  // ---- leaving: a thumbs-down from either player
  exitHold: 1.6,          // s it must be held...
  exitShow: 0.25,         // ...and from when the warning is on the screen
  // ---- reading the hands
  buzzHold: 0.05,         // an open hand must last this long: two camera frames, so one bad frame never presses
  answerHold: 0.6,        // 1 to 4 fingers held this long lock the answer
  readGrace: 0.12,        // a reading may flicker for this long without restarting the hold
  answerGuard: 0.25,      // right after the press the hand is still moving: nothing is read
  disarmAfter: 0.45,      // a hand out of sight for this long must be seen closed again before it can press
  rearmHold: 0.1,
  hands: HAND_TUNING,
  // ---- flow
  introHold: 0.9,         // lobby: both buttons tested, then both hands closed for this long
  roundTime: 3.4,         // round card
  readyMin: 0.9,          // shortest "hands closed" wait before a question
  readyHold: 0.45,        // both hands closed for this long releases the question
  rightTime: 2.0,
  wrongTime: 1.5,
  stealTime: 1.1,         // "passed on" card before the other player's clock starts
  nobodyTime: 2.6,        // nobody got it: the right option is shown
  endGuard: 1.2,
  againHold: 0.8,         // a thumbs-up from either player plays again
};

export const START_BTN = { x: 520, y: 358, w: 240, h: 52 };

const emptyStats = () => ({ right: 0, wrong: 0, steals: 0, buzzes: 0, best: null });

// Test-run option from the address bar: ?rodada=3 starts at round 3.
function startRound() {
  if (typeof window === 'undefined' || !window.location) return 0;
  try {
    const n = parseInt(new URLSearchParams(window.location.search).get('rodada'), 10);
    return Number.isFinite(n) ? Math.max(0, Math.min(TUNING.rounds.length - 1, n - 1)) : 0;
  } catch (e) { return 0; }
}

export function createGame(ctx) {
  const T = TUNING;
  const view = (ctx.quizView || createView)(ctx, { TUNING, START_BTN });
  const reader = createSeats(T.hands);
  const dealer = createDealer(ctx.rng);

  let phase = 'intro';
  let phaseT = 0;
  let roundIndex = 0;
  let qIndex = 0;             // question inside the round
  let asked = 0;
  let question = null;
  let struck = [];            // options already given wrong
  let removed = [];           // options taken away by the cards, for this answer only
  let timeLimit = 0;
  let timeLeft = 0;
  let turn = -1;              // who is answering
  let stealing = false;
  let locked = null;          // option waiting for the result
  let gain = 0;               // points moved by the last result (negative = lost)
  let manual = false;         // started from the keyboard: nobody is asked to close a hand
  let winner = -1;
  let gateT = 0;
  let againT = 0;
  let exitT = 0;
  let exitWho = -1;
  let readTime = 0;           // s the current question stays alone
  let optionsUp = false;
  let lastHand = null;
  let seats = [emptySeat(), emptySeat()];
  let landmarks = false;
  let players = [];
  let listening = false;
  const keys = { buzz: [false, false], option: null, confirm: false, help: false };

  const freshPlayer = () => ({
    score: 0, stats: emptyStats(), tested: false, help: true, helpT: 0, burned: false, blockT: 0,
    armed: false, goneT: 0, closedT: 0, openT: 0, onset: 0,
    value: 0, holdT: 0, graceT: 0,
  });

  const round = () => T.rounds[roundIndex];
  const dead = (o) => struck.includes(o) || removed.includes(o);
  const prize = () => (stealing ? T.stealValue : T.value);
  const wins = (mine, other) => mine >= T.goal && mine - other >= T.lead;
  const emit = (type, data) => view.event(type, data || {});

  function clearKeys() { keys.buzz[0] = false; keys.buzz[1] = false; keys.option = null; keys.confirm = false; keys.help = false; }
  function go(next) { phase = next; phaseT = 0; }
  function clearHold(p) { p.value = 0; p.holdT = 0; p.graceT = 0; }

  function beginMatch() {
    players = [freshPlayer(), freshPlayer()];
    roundIndex = startRound();
    qIndex = 0;
    asked = 0;
    question = null;
    winner = -1;
    turn = -1;
    emit('start');
    enterRound();
  }

  function enterRound() {
    question = null;
    struck = [];
    removed = [];
    turn = -1;
    stealing = false;
    locked = null;
    go('round');
    emit('round', { index: roundIndex, round: round() });
  }

  // A right answer to the coming question ends the match for this player.
  const canWin = () => players.map((p) => p.score + T.value).map((v, i) => wins(v, players[1 - i].score));

  function enterReady() {
    question = null;
    struck = [];
    removed = [];
    turn = -1;
    stealing = false;
    locked = null;
    gateT = 0;
    go('ready');
    emit('ready', { round: round(), index: qIndex, point: canWin() });
  }

  // The question alone, then the options, both with dead buttons.
  function enterRead() {
    const { tiers } = round();
    question = dealer.next(tiers[qIndex % tiers.length]);
    asked += 1;
    readTime = Math.min(T.readMax, T.readBase + question.text.length * T.readPerChar);
    optionsUp = false;
    for (const p of players) { p.burned = false; p.blockT = 0; p.openT = 0; }
    go('read');
    emit('question', { question });
  }

  // Opening the hand (or hitting the key) before the buttons go live.
  function watchFalseStart(dt) {
    seats.forEach((s, i) => {
      const p = players[i];
      p.openT = s.present && !s.held && s.open ? p.openT + dt : 0;
      if (p.burned || !(keys.buzz[i] || p.openT >= T.buzzHold)) return;
      p.burned = true;
      emit('burn', { who: i });
    });
  }

  function enterAsk() {
    timeLimit = round().askTime;
    timeLeft = timeLimit;
    for (const p of players) {
      p.armed = !p.burned;
      p.blockT = p.burned ? T.burnTime : 0;
      p.goneT = 0; p.closedT = 0; p.openT = 0;
      clearHold(p);
    }
    go('ask');
    emit('live');
  }

  function enterAnswer(who, steal) {
    turn = who;
    stealing = steal;
    locked = null;
    timeLimit = round().answerTime + (steal ? T.stealExtra : 0);
    timeLeft = timeLimit;
    removed = [];
    players[who].helpT = 0;
    clearHold(players[who]);
    keys.option = null;
    go('answer');
    emit('answer', { who, steal });
  }

  function press(who) {
    const p = players[who];
    const time = timeLimit - timeLeft;
    p.stats.buzzes += 1;
    if (p.stats.best === null || time < p.stats.best) p.stats.best = time;
    emit('buzz', { who, time });
    enterAnswer(who, false);
  }

  // The cards: wrong options leave the screen until two are left. If the answer is still wrong they come back
  // for the other player (see enterAnswer), so calling them never hands over a free point.
  function playCards() {
    const p = players[turn];
    const wrong = [0, 1, 2, 3].filter((o) => o !== question.answer && !dead(o));
    while (wrong.length > T.helpLeaves - 1) removed.push(wrong.splice(Math.min(wrong.length - 1, Math.floor(ctx.rng() * wrong.length)), 1)[0]);
    p.help = false;
    p.helpT = 0;
    clearHold(p);
    timeLeft += T.helpTime;
    timeLimit = Math.max(timeLimit, timeLeft);
    emit('help', { who: turn, removed: removed.slice() });
  }

  function lock(option) {
    locked = option;
    go('suspense');
    emit('lock', { who: turn, option });
  }

  function settle() {
    const p = players[turn];
    if (locked === question.answer) {
      gain = prize();
      p.score += gain;
      p.stats.right += 1;
      if (stealing) p.stats.steals += 1;
      go('right');
      emit('right', { who: turn, option: locked, gain, steal: stealing });
    } else fail(false);
  }

  // Wrong option, or the answer clock ran out.
  function fail(timeout) {
    const p = players[turn];
    p.stats.wrong += 1;
    gain = stealing ? 0 : -Math.min(p.score, T.penalty);   // only the player who pressed pays
    p.score += gain;
    if (!timeout) struck.push(locked);
    go('wrong');
    emit('wrong', { who: turn, option: timeout ? null : locked, gain, timeout, steal: stealing });
  }

  function showAnswer() {
    turn = -1;
    go('nobody');
    emit('nobody', { answer: question.answer });
  }

  function nextQuestion() {
    const [a, b] = players.map((p) => p.score);
    if (wins(a, b) || wins(b, a) || (asked >= T.maxQuestions && a !== b)) { finish(); return; }
    qIndex += 1;
    if (qIndex < round().questions) { enterReady(); return; }
    qIndex = 0;
    roundIndex += 1;
    enterRound();
  }

  function finish() {
    winner = players[0].score > players[1].score ? 0 : 1;
    question = null;
    turn = -1;
    againT = 0;
    go('over');
    emit('over', { winner, scores: players.map((p) => p.score) });
  }

  // ---- hands

  // Who pressed in this frame, or -1. Both players are read before anybody wins.
  function readButtons(dt) {
    const hits = [];
    seats.forEach((s, i) => {
      const p = players[i];
      if (p.blockT > 0) { p.blockT = Math.max(0, p.blockT - dt); if (p.blockT > 0) return; }
      if (!s.present) { p.goneT += dt; p.openT = 0; p.closedT = 0; if (p.goneT > T.disarmAfter) p.armed = false; return; }
      p.goneT = 0;
      if (s.held) return;                       // no fresh picture of this hand: wait for one
      if (!p.armed) {
        p.closedT = s.closed ? p.closedT + dt : 0;
        if (p.closedT >= T.rearmHold) p.armed = true;
        return;
      }
      if (!s.open) { p.openT = 0; return; }
      if (p.openT === 0) p.onset = s.openness;
      p.openT += dt;
      if (p.openT >= T.buzzHold) hits.push(i);
    });
    keys.buzz.forEach((b, i) => { if (b && players[i].blockT <= 0 && !hits.includes(i)) hits.push(i); });
    if (hits.length < 2) return hits.length ? hits[0] : -1;
    // Same camera frame: the longer-open hand, then the wider one, then a coin.
    const [a, b] = players;
    if (a.openT !== b.openT) return a.openT > b.openT ? 0 : 1;
    if (a.onset !== b.onset) return a.onset > b.onset ? 0 : 1;
    return ctx.rng() < 0.5 ? 0 : 1;
  }

  // The option the answering player has just locked, or -1.
  function readAnswer(dt) {
    if (keys.option !== null) {
      const o = keys.option;
      keys.option = null;
      if (!dead(o)) return o;
    }
    const p = players[turn];
    const s = seats[turn];
    if (phaseT < T.answerGuard) return -1;
    const v = s.present && !dead(s.value - 1) ? s.value : 0;
    if (v > 0 && v === p.value) { p.holdT += dt; p.graceT = 0; }
    else if (v > 0) { p.value = v; p.holdT = 0; p.graceT = 0; }
    else { p.graceT += dt; if (p.graceT > T.readGrace) clearHold(p); }
    return p.value > 0 && p.holdT >= T.answerHold ? p.value - 1 : -1;
  }

  // True when the answering player has just called the cards.
  function readHelp(dt) {
    const p = players[turn];
    if (!p.help) return false;
    p.helpT = seats[turn].joinha && phaseT >= T.helpGuard ? p.helpT + dt : 0;
    return keys.help || p.helpT >= T.helpHold;
  }

  // Thumbs-down held by the same player: leaves the game from any screen.
  function readExit(dt) {
    const who = seats[0].down ? 0 : seats[1].down ? 1 : -1;
    if (who < 0 || (exitWho >= 0 && who !== exitWho)) { exitWho = who; exitT = 0; return false; }
    if (exitWho < 0) emit('leaving', { who });
    exitWho = who;
    exitT += dt;
    return exitT >= T.exitHold;
  }

  const bothClosed = () => manual || (seats[0].closed && seats[1].closed);

  function onKey(ev) {
    if (ev.repeat || ev.ctrlKey || ev.metaKey || ev.altKey) return;
    game.key(ev.key);
  }

  const game = {
    start() {
      players = [freshPlayer(), freshPlayer()];
      reader.reset();
      manual = false;
      question = null;
      struck = [];
      turn = -1;
      winner = -1;
      roundIndex = 0;
      qIndex = 0;
      gateT = 0;
      exitT = 0;
      exitWho = -1;
      clearKeys();
      go('intro');
      if (!listening && typeof window !== 'undefined' && window.addEventListener) {
        window.addEventListener('keydown', onKey);
        listening = true;
      }
      const layer = ctx.ghost && ctx.ghost.layer;
      if (layer) layer.setMode('off');         // each player's hand is drawn on their own desk
      view.reset();
      emit('intro');
    },

    // Keyboard version (no camera), also the test entry point: A and L are the two buttons, 1 to 4 answer,
    // J calls the cards, N turns the music off and on, Enter or space
    // starts.
    key(k) {
      if (k === 'a' || k === 'A') keys.buzz[0] = true;
      else if (k === 'l' || k === 'L') keys.buzz[1] = true;
      else if (k === 'j' || k === 'J') keys.help = true;
      else if (k === 'n' || k === 'N') view.toggleMusic();
      else if (k === 'Enter' || k === ' ') keys.confirm = true;
      else if (k === '1' || k === '2' || k === '3' || k === '4') keys.option = +k - 1;
    },

    update(dt, hand) {
      lastHand = hand;
      const r = reader.read(dt, hand);
      seats = r.seats;
      landmarks = r.landmarks;
      if (readExit(dt)) { ctx.exit(); return; }
      phaseT += dt;

      if (phase === 'intro') {
        const clicked = hand && hand.pinchStart && !landmarks && ctx.kit.hit(hand, START_BTN.x, START_BTN.y, START_BTN.w, START_BTN.h);
        seats.forEach((s, i) => {
          const p = players[i];
          p.openT = s.open && !s.held ? p.openT + dt : 0;
          if (!p.tested && p.openT >= T.buzzHold) { p.tested = true; emit('test', { who: i }); }
        });
        gateT = players[0].tested && players[1].tested && seats[0].closed && seats[1].closed ? gateT + dt : 0;
        if (keys.confirm || clicked) { manual = true; beginMatch(); }
        else if (gateT >= T.introHold) beginMatch();
      } else if (phase === 'round') {
        if (phaseT >= T.roundTime) enterReady();
      } else if (phase === 'ready') {
        gateT = bothClosed() ? gateT + dt : 0;
        if (phaseT >= T.readyMin && gateT >= T.readyHold) enterRead();
      } else if (phase === 'read') {
        watchFalseStart(dt);
        if (!optionsUp && phaseT >= readTime) { optionsUp = true; emit('options'); }
        if (phaseT >= readTime + T.optionsTime) enterAsk();
      } else if (phase === 'ask') {
        timeLeft = Math.max(0, timeLeft - dt);
        const who = readButtons(dt);
        if (who >= 0) press(who);
        else if (timeLeft <= 0) showAnswer();
      } else if (phase === 'answer') {
        timeLeft = Math.max(0, timeLeft - dt);
        const o = readAnswer(dt);
        if (o < 0 && readHelp(dt)) playCards();
        else if (o >= 0) lock(o);
        else if (timeLeft <= 0) fail(true);
      } else if (phase === 'suspense') {
        if (phaseT >= round().suspense) settle();
      } else if (phase === 'right') {
        if (phaseT >= T.rightTime) nextQuestion();
      } else if (phase === 'wrong') {
        if (phaseT >= T.wrongTime) {
          if (stealing) showAnswer();
          else { turn = 1 - turn; go('steal'); emit('steal', { who: turn }); }
        }
      } else if (phase === 'steal') {
        if (phaseT >= T.stealTime) enterAnswer(turn, true);
      } else if (phase === 'nobody') {
        if (phaseT >= T.nobodyTime) nextQuestion();
      } else if (phase === 'over' && phaseT >= T.endGuard) {
        const action = ctx.kit.endScreenAction(ctx, hand);
        againT = seats[0].joinha || seats[1].joinha ? againT + dt : 0;
        if (action === 'exit') { ctx.exit(); return; }
        if (action === 'again' || againT >= T.againHold || keys.confirm) beginMatch();
      }
      clearKeys();
      view.update(dt, game.info, hand);
    },

    draw(g) { view.draw(g, game.info, lastHand); },

    stop() {
      if (listening && typeof window !== 'undefined' && window.removeEventListener) window.removeEventListener('keydown', onKey);
      listening = false;
      const layer = ctx.ghost && ctx.ghost.layer;
      if (layer) layer.setMode('auto');
      view.release();
    },

    // Read by the shell: the ring cursor would follow only one of the two hands. The end screen has buttons,
    // and a hand reaching for the close button gets the ring back.
    get hideCursor() {
      const reaching = lastHand && lastHand.x > 0.8 && lastHand.y < 0.3;
      return landmarks && phase !== 'over' && !reaching;
    },

    // Everything the view needs to draw the frame.
    get info() {
      const r = round();
      return {
        phase, phaseT, round: r, roundIndex, qIndex, asked, question, struck, removed, timeLimit, timeLeft,
        turn, stealing, locked, gain, manual, winner, seats, landmarks, players,
        goal: T.goal, lead: T.lead, prize: prize(), canWin: canWin(), last: asked + 1 >= T.maxQuestions,
        // points the answering player would lose right now
        risk: turn >= 0 && !stealing ? Math.min(players[turn].score, T.penalty) : 0,
        helpFrac: turn >= 0 && phase === 'answer' ? Math.min(1, players[turn].helpT / T.helpHold) : 0,
        hold: turn >= 0 && phase === 'answer' && players[turn].value > 0
          ? { option: players[turn].value - 1, frac: Math.min(1, players[turn].holdT / T.answerHold) } : null,
        gateFrac: Math.min(1, gateT / (phase === 'intro' ? T.introHold : T.readyHold)),
        exitFrac: exitT > T.exitShow ? Math.min(1, exitT / T.exitHold) : 0, exitWho,
        optionsUp: phase !== 'read' || optionsUp,
        readFrac: phase === 'read' ? Math.min(1, phaseT / (readTime + T.optionsTime)) : 1,
        againFrac: Math.min(1, againT / T.againHold),
      };
    },

    get state() {
      return {
        phase, round: roundIndex, qIndex, asked, turn, stealing, locked, winner, manual,
        scores: players.map((p) => p.score), stats: players.map((p) => ({ ...p.stats })),
        armed: players.map((p) => p.armed), burned: players.map((p) => p.burned), optionsUp, tested: players.map((p) => p.tested),
        question: question ? question.text : null, answer: question ? question.answer : null,
        struck: struck.slice(), removed: removed.slice(), help: players.map((p) => p.help), timeLeft: +timeLeft.toFixed(3), tiers: TIERS.length,
      };
    },
  };
  players = [freshPlayer(), freshPlayer()];
  return game;
}

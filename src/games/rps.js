// Pedra, Papel, Tesoura (rps): best of 3 against the computer. See SPEC.md section 1.
import { emptyHand } from '../core/handstate.js';

export const meta = { id: 'rps', title: 'Pedra, Papel, Tesoura', icon: 'icon_rps' };

export const TUNING = {
  introTime: 1.5,        // s, "Mostre a mão para a câmera"
  countdownFrom: 3,      // numbers shown: 3, 2, 1
  countdownTick: 0.8,    // s per number
  minPoseHeld: 0.15,     // s the pose must be held when the move is read
  retryTime: 1.2,        // s of "Não entendi. De novo!"
  revealTime: 2.0,       // s showing both moves and the round result
  winScore: 2,           // first to this many wins the match
  endGuard: 0.5,         // s after the match ends before the end-screen buttons accept a pinch
};

export const MOVES = ['fist', 'palm', 'victory']; // pedra, papel, tesoura

const MOVE_NAME = { fist: 'Pedra', palm: 'Papel', victory: 'Tesoura' };
const MOVE_SPRITE = { fist: 'hand_rock', palm: 'hand_paper', victory: 'hand_scissors' };
const BEATS = { fist: 'victory', palm: 'fist', victory: 'palm' }; // key beats value

// Result from the player's point of view.
export function judge(playerMove, cpuMove) {
  if (playerMove === cpuMove) return 'draw';
  return BEATS[playerMove] === cpuMove ? 'win' : 'lose';
}

// The player's move if it is readable (hand present, one of the three poses, held long enough), else null.
export function readPlayerMove(hand, tuning = TUNING) {
  if (!hand || !hand.present) return null;
  if (!MOVES.includes(hand.pose)) return null;
  if (!(hand.poseHeld >= tuning.minPoseHeld)) return null;
  return hand.pose;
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

function detectedLabel(hand) {
  if (!hand || !hand.present) return 'nenhuma mão';
  if (MOVE_NAME[hand.pose]) return MOVE_NAME[hand.pose];
  if (hand.pose === 'none') return '—';
  return 'pose desconhecida';
}

export function createGame(ctx) {
  const T = TUNING;
  let phase = 'intro';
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
  let overTime = 0;

  function init() {
    phase = 'intro';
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
  }

  function enterCountdown() {
    phase = 'countdown';
    timer = 0;
    tick = 0;
    playerMove = null;
    cpuMove = null;
    lastResult = null;
    ctx.sfx.play('countdown');
  }

  function readMove(hand) {
    ctx.sfx.play('go');
    const move = readPlayerMove(hand, T);
    if (!move) {
      phase = 'retry';
      timer = 0;
      return;
    }
    playerMove = move;
    cpuMove = pickCpuMove(ctx.rng);
    lastResult = judge(playerMove, cpuMove);
    if (lastResult === 'win') playerScore += 1;
    else if (lastResult === 'lose') cpuScore += 1;
    phase = 'reveal';
    timer = 0;
    ctx.sfx.play(lastResult);
  }

  function finishReveal() {
    if (playerScore >= T.winScore || cpuScore >= T.winScore) {
      phase = 'over';
      winner = playerScore >= T.winScore ? 'player' : 'cpu';
      timer = 0;
      return;
    }
    if (lastResult !== 'draw') round += 1;
    enterCountdown();
  }

  function drawScene(g) {
    const { kit, art, W, H } = ctx;
    const { PAL } = kit;
    g.fillStyle = PAL.desk;
    g.fillRect(0, 0, W, H);
    kit.panel(g, 60, 50, 1160, 620, { title: meta.title });

    // Scoreboard
    kit.panel(g, 500, 95, 280, 90, { sunken: true });
    kit.text(g, 'Melhor de 3', 640, 124, { size: 20, align: 'center', bold: true });
    kit.text(g, `${playerScore}  x  ${cpuScore}`, 640, 170, { size: 40, align: 'center', bold: true });

    // Sides
    kit.text(g, 'Você', 320, 140, { size: 32, align: 'center', bold: true });
    kit.text(g, 'Computador', 960, 140, { size: 32, align: 'center', bold: true });
    kit.panel(g, 170, 200, 300, 300, { sunken: true });
    kit.panel(g, 810, 200, 300, 300, { sunken: true });

    const showMoves = phase === 'reveal' || phase === 'over';
    if (showMoves && playerMove && cpuMove) {
      art.draw(g, MOVE_SPRITE[playerMove], 320, 350, 240);
      art.draw(g, MOVE_SPRITE[cpuMove], 960, 350, 240);
      kit.text(g, MOVE_NAME[playerMove], 320, 480, { size: 24, align: 'center', bold: true });
      kit.text(g, MOVE_NAME[cpuMove], 960, 480, { size: 24, align: 'center', bold: true });
      kit.text(g, 'x', 640, 380, { size: 72, align: 'center', bold: true });
    } else {
      kit.text(g, '?', 320, 400, { size: 120, align: 'center', bold: true, color: PAL.shadow });
      art.draw(g, 'pc_tower', 960, 350, 240);
    }

    // Centre: countdown number
    if (phase === 'countdown') {
      kit.text(g, String(T.countdownFrom - tick), 640, 420, { size: 160, align: 'center', bold: true, color: PAL.title });
    } else if (phase === 'retry') {
      kit.text(g, '?', 640, 400, { size: 120, align: 'center', bold: true, color: PAL.red });
    }

    // Status line
    let status = '';
    let statusColor = PAL.text;
    if (phase === 'intro') status = 'Mostre a mão para a câmera';
    else if (phase === 'countdown') status = `Rodada ${round}`;
    else if (phase === 'retry') { status = 'Não entendi. De novo!'; statusColor = PAL.red; }
    else if (showMoves && lastResult) {
      status = RESULT_TEXT[lastResult];
      statusColor = lastResult === 'win' ? PAL.green : lastResult === 'lose' ? PAL.red : PAL.text;
    }
    if (status) kit.text(g, status, 640, 548, { size: 36, align: 'center', bold: true, color: statusColor });

    if (phase === 'intro' || phase === 'countdown' || phase === 'retry') {
      kit.text(g, 'Punho = Pedra · Mão aberta = Papel · V = Tesoura', 640, 594, { size: 24, align: 'center' });
      kit.text(g, `Detectando: ${detectedLabel(last)}`, 640, 636, { size: 22, align: 'center', color: PAL.blue });
    }
  }

  return {
    start() { init(); },

    update(dt, hand) {
      last = hand;
      if (phase === 'over') {
        overTime += dt;
        if (overTime < T.endGuard) return;
        const action = ctx.kit.endScreenAction(ctx, hand);
        if (action === 'again') this.start();
        else if (action === 'exit') ctx.exit();
        return;
      }
      timer += dt;
      if (phase === 'intro') {
        if (timer >= T.introTime) enterCountdown();
      } else if (phase === 'countdown') {
        const idx = Math.min(T.countdownFrom - 1, Math.floor(timer / T.countdownTick));
        if (idx !== tick) {
          tick = idx;
          ctx.sfx.play('countdown');
        }
        if (timer >= T.countdownFrom * T.countdownTick) readMove(hand);
      } else if (phase === 'retry') {
        if (timer >= T.retryTime) enterCountdown();
      } else if (phase === 'reveal') {
        if (timer >= T.revealTime) finishReveal();
      }
    },

    draw(g) {
      drawScene(g);
      if (phase === 'over') {
        const won = winner === 'player';
        ctx.kit.endScreen(g, ctx, last || emptyHand(), {
          title: won ? 'Você venceu!' : 'O computador venceu',
          lines: [`Placar final: ${playerScore} x ${cpuScore}`],
        });
      }
    },

    stop() {},

    get state() {
      return { phase, round, playerScore, cpuScore, playerMove, cpuMove, lastResult, winner };
    },
  };
}

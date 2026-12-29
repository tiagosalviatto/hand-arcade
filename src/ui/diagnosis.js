// Diagnosis: turns what the shell already knows (tracking state, camera frames, the game's failed capture, the online
// room) into at most one problem to show the player, over the live camera window (src/ui/preview.js).
// Pure: no DOM, no clock (time comes from dt).

export const TUNING = {
  weakAfter: 0.7,        // s the hand must be at the edge / flickering before it is reported
  neverAfter: 4,         // s in a game without ever seeing a hand
  stallAfter: 1,         // s without a new camera frame: the camera froze
  fpsWindow: 1,          // s over which the camera rate is measured
  lowFps: 12,            // frames per second below which tracking misses gestures...
  lowFpsAfter: 2,        // ...for this long
  foundFor: 1.2,         // s "Mão reconectada" stays after a loss
  netSilence: 2.5,       // s without a word from the other player
  netForget: 6,          // s after which the silence is no longer a weak link (the game itself gives up at 5)
  slowRtt: 350,          // ms of average round trip
  linger: 1.6,           // s the window stays after the problem is over (long enough to be read)
};

// level: 'bad' | 'warn' | 'good'
export const ISSUES = {
  stalled: { id: 'stalled', level: 'bad', text: 'Câmera travada' },
  lost: { id: 'lost', level: 'bad', text: 'Mão perdida' },
  never: { id: 'never', level: 'warn', text: 'Nenhuma mão à vista' },
  capture: { id: 'capture', level: 'bad', text: 'Sinal não reconhecido' },
  netDown: { id: 'netDown', level: 'bad', text: 'Reconectando à sala…' },
  netWeak: { id: 'netWeak', level: 'warn', text: 'Conexão fraca' },
  lowFps: { id: 'lowFps', level: 'warn', text: 'Câmera lenta' },
  edge: { id: 'edge', level: 'warn', text: 'Mão saindo do quadro' },
  flicker: { id: 'flicker', level: 'warn', text: 'Rastreio instável' },
  found: { id: 'found', level: 'good', text: 'Mão reconectada' },
};

export function createDiagnosis(opts) {
  const P = { ...TUNING, ...(opts || {}) };
  let shown = null;      // the issue on screen
  let lingerT = 0;
  let foundT = 0;        // s left of "Mão reconectada"
  let weakT = 0;
  let weakHeld = 0;      // s of that time the hand was a dropout
  let stallT = 0;
  let lastFrames = -1;
  let winT = 0;
  let winFrames = 0;
  let lowT = 0;

  function reset() {
    shown = null;
    lingerT = 0; foundT = 0; weakT = 0; weakHeld = 0;
    stallT = 0; lastFrames = -1; winT = 0; winFrames = 0; lowT = 0;
  }

  function watchCamera(d, frames) {
    const fresh = lastFrames < 0 ? 0 : Math.max(0, frames - lastFrames);
    if (fresh > 0 || lastFrames < 0) stallT = 0;
    else stallT += d;
    lastFrames = frames;
    winT += d;
    winFrames += fresh;
    if (winT >= P.fpsWindow) {
      lowT = winFrames / winT < P.lowFps ? lowT + winT : 0;
      winT = 0;
      winFrames = 0;
    }
  }

  function netIssue(net) {
    if (!net || !net.code) return null;
    if (net.status === 'reconnecting') return ISSUES.netDown;
    if (net.status !== 'joined') return null;
    const quiet = typeof net.peerSilence === 'function' ? net.peerSilence() : Infinity;
    if (quiet > P.netForget) return null; // nobody else in the room
    const rtt = net.stats ? net.stats.rttAvg : null;
    return quiet > P.netSilence || rtt > P.slowRtt ? ISSUES.netWeak : null;
  }

  // s: { camera: a camera is the source and it is running, frames: camera frames so far, tr: tracking monitor result,
  //      hand, inGame, captureFailed, net }
  function current(d, s) {
    let hand = null;
    if (s.camera) {
      watchCamera(d, s.frames);
      const { tr } = s;
      if (tr.justFound && shown && shown.id === 'lost') foundT = P.foundFor;
      else foundT = Math.max(0, foundT - d);
      if (tr.state === 'weak') {
        weakT += d;
        if (s.hand.held) weakHeld += d;
      } else if (weakT > 0) { // a flicker comes and goes: forget it gradually, not at the first good frame
        weakT = Math.max(0, weakT - 2 * d);
        if (weakT === 0) weakHeld = 0;
      }
      if (stallT >= P.stallAfter) return ISSUES.stalled;
      if (tr.state === 'lost') hand = ISSUES.lost;
      else if (s.captureFailed) hand = ISSUES.capture;
      else if (s.inGame && tr.state === 'never' && tr.since >= P.neverAfter) hand = ISSUES.never;
    }
    if (hand) return hand;
    const link = netIssue(s.net);
    if (link || !s.camera) return link;
    if (foundT > 0) return ISSUES.found;
    if (lowT >= P.lowFpsAfter) return ISSUES.lowFps;
    if (weakT >= P.weakAfter) return weakHeld > weakT / 2 ? ISSUES.flicker : ISSUES.edge;
    return null;
  }

  return {
    // The issue to show now, or null.
    update(dt, s) {
      const d = Number.isFinite(dt) && dt > 0 ? dt : 0;
      const issue = current(d, s);
      if (issue) {
        shown = issue;
        lingerT = P.linger;
      } else if (shown) {
        lingerT -= d;
        if (lingerT <= 0) shown = null;
      }
      return shown;
    },
    reset,
  };
}

// Duelo Online: the SESSION of the online spell duel (lobby state machine + host / guest netcode).
// Contract: CONTRACTS.md v7, section 18. The rules live in ./rules.js (pure), the look in ./view.js; this file only
// decides WHO is in which phase and what crosses the wire.
//
// PURITY. Time comes only from the `dt` handed to update(): every timeout below is a counter that update() advances.
// There is no clock, no timer and no randomness here (room codes come from ctx.net.newCode()). Network callbacks may
// fire at any moment, so they only RECORD what arrived (a flag on the room, a message in the inbox); every state
// transition happens inside update().
//
// SOUND. The view plays the sounds of the fight (events, countdown, win / lose); the session only plays the click of
// a button and the sound of a lost connection.
//
// ROLES. The HOST (who created the room) simulates the duel (fighter 0) at a fixed 60 Hz and sends snapshots; the
// GUEST (fighter 1) never simulates: it sends its committed sign, draws the last snapshot (timers advanced by dt) and
// plays the rules events the host numbered, each one once.
//
// WIRE (events of ctx.net.send; every payload also carries _f / _n added by the net layer):
//   probe {}                       creating host -> room: "is anybody hosting here?"
//   taken { to, tn }               host already in the room -> the prober
//   hello { v }                    guest -> room, every helloEvery until welcomed
//   welcome { v, to, tn }          host -> guest (both then net.setPeer each other)
//   full { to, tn } / ver { to, tn }  host -> a late guest / a guest with another PROTO
//   go { n }                       host -> guest, match n starts its countdown (repeated until the fight starts)
//   in { s, q }                    guest -> host, committed sign and its sequence number (on change + every inEvery)
//   snap { n, k, s, ev, d }        host -> guest: match, snapshot sequence, duel snapshot, [[seq, event]...], delay ms
//   again {} / bye {}              either side: wants a rematch / is leaving
import { emptyHand } from '../../core/handstate.js';
import { TUNING, createSignTracker, createDuel } from './rules.js';
import { MENU_BTNS, BACK_BTN, KEYPAD, OVER_BTNS, LOST_BTN } from './layout.js';

export const PROTO = 1;

export const SESSION = {
  countdown: 3,        // seconds of "ready" before the fight
  probeTime: 1.2,      // how long a creating host waits for a `taken`
  probeTries: 5,       // codes tried before TEXT.busy
  helloEvery: 1.5,     // guest repeats hello until welcomed
  welcomeWait: 8,      // guest gives up (noRoom) this long after it joined without a welcome
  connectWait: 15,     // connect() that neither resolves nor rejects in this long counts as offline
  goEvery: 1.0,        // host repeats go until the fight starts
  snapEvery: 0.1,      // snapshot period (ready / fight)
  snapEveryOver: 0.5,  // snapshot period on the end screen
  inEvery: 1.0,        // guest keepalive of its sign
  againEvery: 1.0,     // rematch request repeat
  lostAfter: 5,        // paired peer silent for longer than this: lost
  evKeep: 1.0,         // every snap repeats the events of the last evKeep seconds
  step: 1 / 60,        // fixed simulation step of the host
  maxCatchup: 0.25,    // the host never simulates more than this per update
  delayMax: 200,       // ms: cap of the host's own input delay
  endGuard: 0.5,       // seconds after the end before a pinch on the end buttons counts
};

const EPS = 1e-9;
const WIRE_EVENTS = ['probe', 'taken', 'hello', 'welcome', 'full', 'ver', 'go', 'in', 'snap', 'again', 'bye'];
const RULE_EVENTS = ['launch', 'windup', 'charge', 'hit', 'wardUp', 'wardDown', 'block', 'perfect', 'wardBroken',
  'wardReady', 'mend', 'over'];
const SIGNS = ['none', 'gather', 'cast', 'ward', 'mend'];
const PAIRED = ['ready', 'fight', 'over'];

const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const isObj = (v) => !!v && typeof v === 'object';

export function createSession(ctx, view) {
  const S = SESSION;
  const tracker = createSignTracker(TUNING);
  const duel = createDuel(TUNING);   // host: the simulation. guest: only restore() / snapshot(), to sanitise snapshots

  let net = null;
  let offline = false;       // no usable ctx.net: only "Sair" works

  // ---- flow
  let phase = 'menu';
  let role = null;           // 'host' | 'guest' | null
  let code = null;
  let typed = '';
  let error = null;          // a TEXT key
  let match = 0;
  let result = null;
  let overTime = 0;
  let countdown = S.countdown;
  let waitingGo = false;     // guest: welcomed, the host has not started a countdown yet
  let wantAgain = false;
  let peerWants = false;
  let againTimer = 0;
  let lastHand = emptyHand();

  // ---- room (one at a time)
  let peer = null;           // { id, nonce } once paired
  let room = null;           // { joined, failed } of the current connect()
  let subs = [];
  let inbox = [];
  let roomAge = 0;
  let tries = 0;
  let probeLeft = null;
  let probeResent = false;
  let helloTimer = null;
  let welcomeAge = 0;

  // ---- host simulation
  let acc = 0;
  let fclock = 0;            // seconds of ready + fight (the clock of the input delay queue)
  let evClock = 0;           // like fclock, but frozen on the end screen so the last events stay in every snap
  let ownSign = 'none';
  let guestSign = 'none';
  let guestQ = -1;
  let queue = [];            // the host's own committed signs, waiting for their delay: { at, sign }
  let lastQueued = 'none';
  let lastAt = 0;
  let evSeq = 0;
  let evList = [];           // { seq, born, ev }
  let snapK = 0;
  let snapTimer = 0;
  let goTimer = 0;
  let delay = 0;             // ms (host: what it applies to its own sign; guest: what the last snap said)

  // ---- guest
  let lastK = -1;
  let evHigh = 0;            // highest event seq already played
  let inQ = 0;
  let inSent = null;
  let inTimer = 0;

  let duelSnap = null;       // the snapshot shown (host: its own; guest: the last received, advanced by dt)

  const me = () => (role === 'guest' ? 1 : 0);
  const play = (name) => { if (ctx.sfx && typeof ctx.sfx.play === 'function') ctx.sfx.play(name); };
  const pinched = (hand, r) => !!(r && hand && hand.pinchStart && ctx.kit.hit(hand, r.x, r.y, r.w, r.h));
  const send = (event, payload) => {
    try { return !!net && net.send(event, payload || {}) !== false; } catch { return false; }
  };
  const reply = (event, p) => send(event, { to: p._f, tn: p._n });
  const fromPeer = (p) => !!peer && isObj(p) && p._f === peer.id && p._n === peer.nonce;
  const forMe = (p) => !!net && isObj(p) && net.isForMe(p);
  const rttNow = () => {
    const st = net && net.stats;
    return st && Number.isFinite(st.rttAvg) ? st.rttAvg : null;
  };

  // ---------------------------------------------------------------- room handling

  function leaveRoom(sayBye) {
    if (!room) return;
    if (sayBye) send('bye', {});
    for (const u of subs) { try { if (typeof u === 'function') u(); } catch { /* ignore */ } }
    subs = [];
    inbox = [];
    room = null;
    peer = null;
    try { net.close(); } catch { /* ignore */ }
  }

  function enterRoom(roomCode) {
    leaveRoom(false);
    code = roomCode;
    const mine = { joined: false, failed: false };
    room = mine;
    inbox = [];
    roomAge = 0;
    for (const ev of WIRE_EVENTS) {
      const off = net.on(ev, (p) => { if (room === mine) inbox.push({ ev, p: isObj(p) ? p : {} }); });
      subs.push(off);
    }
    try {
      Promise.resolve(net.connect(roomCode)).then(() => { mine.joined = true; }, () => { mine.failed = true; });
    } catch { mine.failed = true; }
  }

  function toMenu(err) {
    leaveRoom(false);
    phase = 'menu';
    role = null;
    code = null;
    typed = '';
    error = err || null;
    peer = null;
    result = null;
    match = 0;
    wantAgain = false;
    peerWants = false;
    waitingGo = false;
    probeLeft = null;
    duelSnap = null;
  }

  // Leaving by choice: tell a paired peer, close the room, go back to the menu.
  function back() {
    leaveRoom(!!peer);
    toMenu(null);
  }

  function lost(err) {
    leaveRoom(false);
    phase = 'lost';
    error = err;
    result = null;
    wantAgain = false;
    peerWants = false;
    play('lost');
  }

  function peerGone() {
    if (!peer || !net) return false;
    if (net.status === 'closed') return true;
    const s = typeof net.peerSilence === 'function' ? net.peerSilence() : 0;
    return s > S.lostAfter;
  }

  // ---------------------------------------------------------------- events for the view

  function deliver(e) {
    if (!isObj(e) || !RULE_EVENTS.includes(e.e)) return;
    const { e: type, ...data } = e;
    if (data.p !== 0 && data.p !== 1) return;
    const mine = data.p === me();
    view.event(type, { ...data, mine });
  }

  function finish(winner) {
    phase = 'over';
    overTime = 0;
    wantAgain = false;
    peerWants = false;
    againTimer = 0;
    result = winner === me() ? 'win' : (winner === 0 || winner === 1) ? 'lose' : 'draw';
  }

  // ---------------------------------------------------------------- host: match

  function startMatchHost() {
    match += 1;
    view.reset();
    duel.reset();
    tracker.reset();
    duelSnap = duel.snapshot();
    ownSign = 'none';
    guestSign = 'none';
    queue = [];
    lastQueued = 'none';
    lastAt = 0;
    acc = 0;
    result = null;
    wantAgain = false;
    peerWants = false;
    againTimer = 0;
    overTime = 0;
    phase = 'ready';
    countdown = S.countdown;
    snapTimer = S.snapEvery;
    send('go', { n: match });
    goTimer = S.goEvery;
  }

  function pair(p) {
    peer = { id: p._f, nonce: p._n };
    try { net.setPeer(peer.id, peer.nonce); } catch { /* ignore */ }
    send('welcome', { v: PROTO, to: p._f, tn: p._n });
    error = null;
    snapK = 0;
    startMatchHost();
  }

  function sendSnap() {
    send('snap', {
      n: match,
      k: ++snapK,
      s: duelSnap,
      ev: evList.map((x) => [x.seq, x.ev]),
      d: Math.round(delay),
    });
  }

  function runSteps() {
    let winner = null;
    while (phase === 'fight' && acc >= S.step - EPS) {
      acc -= S.step;
      const now = fclock - acc;
      while (queue.length && queue[0].at <= now + EPS) ownSign = queue.shift().sign;
      duel.step(S.step, ownSign, guestSign);
      for (const e of duel.drainEvents()) {
        evList.push({ seq: ++evSeq, born: evClock, ev: e });
        deliver(e);
        if (e.e === 'over') winner = e.winner;
      }
      if (winner !== null) {
        duelSnap = duel.snapshot();
        finish(winner);
        acc = 0;
        snapTimer = 0;
        sendSnap();
      }
    }
  }

  function tickHost(d, hand) {
    const dd = Math.min(d, S.maxCatchup);
    if (phase !== 'over') { fclock += dd; evClock += dd; }
    const rtt = rttNow();
    delay = rtt === null ? 0 : clamp(rtt / 2, 0, S.delayMax);

    if (phase === 'ready' || phase === 'fight') {
      const c = tracker.update(dd, hand);
      if (c !== lastQueued) {
        lastAt = Math.max(fclock + delay / 1000, lastAt);
        queue.push({ at: lastAt, sign: c });
        lastQueued = c;
      }
    }
    if (phase === 'ready') {
      countdown = Math.max(0, countdown - d);
      goTimer -= d;
      if (countdown > EPS && goTimer <= EPS) { send('go', { n: match }); goTimer += S.goEvery; }
      if (countdown <= EPS) { phase = 'fight'; acc = 0; }
    } else if (phase === 'fight') {
      acc = Math.min(acc + dd, S.maxCatchup);
      runSteps();
    } else if (phase === 'over') {
      overTime += d;
    }

    evList = evList.filter((x) => evClock - x.born <= S.evKeep + EPS);
    if (phase !== 'over') duelSnap = duel.snapshot();
    snapTimer += d;
    const period = phase === 'over' ? S.snapEveryOver : S.snapEvery;
    if (snapTimer >= period - EPS) {
      snapTimer = snapTimer - period > period ? 0 : Math.max(0, snapTimer - period);
      sendSnap();
    }
    if (phase === 'over' && wantAgain && peerWants) startMatchHost();
  }

  // ---------------------------------------------------------------- guest: match

  function beginMatchGuest(n) {
    match = n;
    view.reset();
    tracker.reset();
    duel.reset();
    duelSnap = duel.snapshot();
    phase = 'ready';
    countdown = S.countdown;
    waitingGo = false;
    result = null;
    wantAgain = false;
    peerWants = false;
    againTimer = 0;
    overTime = 0;
    inSent = null;
    inTimer = 0;
  }

  function advance(s, d) {
    s.t += d;
    for (const f of s.f) {
      if (f.act !== 'free') f.actT = Math.max(0, f.actT - d);
      if (f.ward) f.wardFor += d;
    }
    for (const sh of s.shots) sh.left = Math.max(0, sh.left - d);
  }

  function sendIn(d) {
    const c = tracker.committed;
    inTimer += d;
    if (c === inSent && inTimer < S.inEvery - EPS) return;
    if (c !== inSent) inQ += 1;
    if (send('in', { s: c, q: inQ })) { inSent = c; inTimer = 0; }
  }

  function tickGuest(d, hand) {
    if (phase === 'ready' || phase === 'fight') tracker.update(d, hand);
    sendIn(d);
    if (phase === 'ready' && !waitingGo) {
      countdown = Math.max(0, countdown - d);
      if (countdown <= EPS) { phase = 'fight'; }
    } else if (phase === 'fight' && duelSnap) {
      advance(duelSnap, d);
    } else if (phase === 'over') {
      overTime += d;
    }
  }

  function onSnap(p) {
    if (role !== 'guest' || !fromPeer(p)) return;
    if (!Number.isFinite(p.n) || !Number.isFinite(p.k) || !isObj(p.s)) return;
    if (p.k <= lastK || p.n < match) return;
    lastK = p.k;
    if (p.n > match) beginMatchGuest(p.n);   // the go was lost: start from the snap
    duel.restore(p.s);
    duelSnap = duel.snapshot();
    waitingGo = false;
    if (Number.isFinite(p.d)) delay = clamp(p.d, 0, S.delayMax);
    if (Array.isArray(p.ev)) {
      const list = p.ev.filter((x) => Array.isArray(x) && Number.isFinite(x[0])).sort((a, b) => a[0] - b[0]);
      for (const [seq, e] of list) {
        if (seq <= evHigh) continue;
        evHigh = seq;
        deliver(e);
      }
    }
    if (phase === 'ready' && (duelSnap.t > 0 || duelSnap.over)) { phase = 'fight'; countdown = 0; }
    if (duelSnap.over && phase !== 'over' && (phase === 'fight' || phase === 'ready')) finish(duelSnap.winner);
  }

  // ---------------------------------------------------------------- incoming messages (run inside update)

  function handle(ev, p) {
    switch (ev) {
      case 'probe': {
        if (role !== 'host') break;
        if (phase === 'creating') {
          // two hosts creating the same code at once: the greater id yields
          const mineKey = String(net.clientId || '') + String(net.pageNonce || '');
          const theirs = String(p._f || '') + String(p._n || '');
          if (mineKey > theirs) retryCode();
        } else if (phase === 'waiting' || PAIRED.includes(phase)) {
          if (!fromPeer(p)) reply('taken', p);
        }
        break;
      }
      case 'taken':
        if (role === 'host' && phase === 'creating' && forMe(p)) retryCode();
        break;
      case 'hello': {
        if (role !== 'host' || phase === 'creating') break;
        if (peer) {
          if (fromPeer(p)) { if (p.v === PROTO) send('welcome', { v: PROTO, to: p._f, tn: p._n }); } else reply('full', p);
        } else if (phase === 'waiting') {
          if (p.v !== PROTO) { reply('ver', p); error = 'version'; } else pair(p);
        }
        break;
      }
      case 'welcome':
        if (role === 'guest' && phase === 'joining' && forMe(p)) {
          if (p.v !== PROTO) { leaveRoom(false); toMenu('version'); break; }
          peer = { id: p._f, nonce: p._n };
          try { net.setPeer(peer.id, peer.nonce); } catch { /* ignore */ }
          phase = 'ready';
          waitingGo = true;
          match = 0;
          lastK = -1;
          evHigh = 0;
          countdown = S.countdown;
                tracker.reset();
          duel.reset();
          duelSnap = duel.snapshot();
          inSent = null;
          inTimer = 0;
          error = null;
        }
        break;
      case 'full':
        if (role === 'guest' && phase === 'joining' && forMe(p)) toMenu('full');
        break;
      case 'ver':
        if (role === 'guest' && phase === 'joining' && forMe(p)) toMenu('version');
        break;
      case 'go':
        if (role === 'guest' && PAIRED.includes(phase) && fromPeer(p) && Number.isFinite(p.n) && p.n > match) beginMatchGuest(p.n);
        break;
      case 'in':
        if (role === 'host' && fromPeer(p) && Number.isFinite(p.q) && p.q >= guestQ && SIGNS.includes(p.s)) {
          guestQ = p.q;
          guestSign = p.s;
        }
        break;
      case 'snap':
        onSnap(p);
        break;
      case 'again':
        if (fromPeer(p) && phase === 'over') peerWants = true;
        break;
      case 'bye':
        if (fromPeer(p) && PAIRED.includes(phase)) lost('peerLeft');
        break;
      default:
        break;
    }
  }

  function drain() {
    const batch = inbox;
    inbox = [];
    const mine = room;
    for (const m of batch) {
      if (room !== mine) break;   // a handler left the room: the rest belongs to the old one
      handle(m.ev, m.p);
    }
  }

  // ---------------------------------------------------------------- host: creating a room

  function tryCode() {
    tries += 1;
    const c = net.newCode();
    if (!net.isCode(c)) { toMenu('offline'); return; }
    enterRoom(c);
    phase = 'creating';
    role = 'host';
    probeLeft = null;
    probeResent = false;
  }

  function retryCode() {
    leaveRoom(false);
    if (tries >= S.probeTries) toMenu('busy');
    else tryCode();
  }

  function startCreate() {
    error = null;
    tries = 0;
    snapK = 0;
    evSeq = 0;
    evList = [];
    match = 0;
    tryCode();
  }

  function stepCreating(d) {
    if (!room) return;
    if (room.failed) { toMenu('offline'); return; }
    roomAge += d;
    if (!room.joined) {
      if (roomAge > S.connectWait) toMenu('offline');
      return;
    }
    if (probeLeft === null) {
      probeLeft = S.probeTime;
      send('probe', {});
      return;
    }
    probeLeft -= d;
    if (!probeResent && probeLeft <= S.probeTime / 2) { probeResent = true; send('probe', {}); }
    if (probeLeft <= EPS) { phase = 'waiting'; probeLeft = null; }
  }

  // ---------------------------------------------------------------- guest: joining a room

  function startJoin(c) {
    error = null;
    role = 'guest';
    enterRoom(c);
    phase = 'joining';
    helloTimer = null;
    welcomeAge = 0;
  }

  function stepJoining(d) {
    if (pinched(lastHand, BACK_BTN)) { play('click'); back(); return; }
    if (!room) return;
    if (room.failed) { toMenu('offline'); return; }
    roomAge += d;
    if (!room.joined) {
      if (roomAge > S.connectWait) toMenu('offline');
      return;
    }
    welcomeAge += d;
    if (welcomeAge >= S.welcomeWait - EPS) { leaveRoom(false); toMenu('noRoom'); return; }
    if (helloTimer === null) { send('hello', { v: PROTO }); helloTimer = S.helloEvery; return; }
    helloTimer -= d;
    if (helloTimer <= EPS) { send('hello', { v: PROTO }); helloTimer += S.helloEvery; }
  }

  function stepJoin() {
    const hand = lastHand;
    if (pinched(hand, BACK_BTN)) { play('click'); back(); return; }
    for (const k of KEYPAD) {
      if (!pinched(hand, k)) continue;
      play('click');
      if (k.key === 'del') typed = typed.slice(0, -1);
      else if (typed.length < 4 && /^\d$/.test(k.key)) typed += k.key;
      if (typed.length === 4 && net.isCode(typed)) startJoin(typed);
      return;
    }
  }

  // ---------------------------------------------------------------- menu and the other screens

  function stepMenu() {
    const hand = lastHand;
    if (offline) {
      if (pinched(hand, OVER_BTNS.exit) || pinched(hand, BACK_BTN)) { play('click'); ctx.exit(); }
      return;
    }
    if (pinched(hand, MENU_BTNS.create)) { play('click'); startCreate(); }
    else if (pinched(hand, MENU_BTNS.join)) { play('click'); error = null; typed = ''; phase = 'join'; }
    else if (pinched(hand, MENU_BTNS.help)) { play('click'); error = null; phase = 'help'; }
  }

  function stepOver(d) {
    if (overTime < S.endGuard - EPS) return;
    const hand = lastHand;
    if (pinched(hand, OVER_BTNS.again) && !wantAgain) {
      play('click');
      wantAgain = true;
      againTimer = S.againEvery;
      send('again', {});
    } else if (pinched(hand, OVER_BTNS.exit)) {
      play('click');
      back();
      ctx.exit();
      return;
    }
    if (wantAgain) {
      againTimer -= d;
      if (againTimer <= EPS) { send('again', {}); againTimer += S.againEvery; }
    }
  }

  function step(d) {
    if (phase === 'menu') stepMenu();
    else if (phase === 'help') {
      if (lastHand.pinchStart) { play('click'); phase = 'menu'; }
    } else if (phase === 'creating') {
      if (pinched(lastHand, BACK_BTN)) { play('click'); back(); } else stepCreating(d);
    } else if (phase === 'waiting') {
      if (pinched(lastHand, BACK_BTN)) { play('click'); back(); }
    } else if (phase === 'join') stepJoin();
    else if (phase === 'joining') stepJoining(d);
    else if (PAIRED.includes(phase)) {
      if (peerGone()) { lost('lost'); return; }
      if (role === 'host') tickHost(d, lastHand);
      else tickGuest(d, lastHand);
      if (phase === 'over') stepOver(d);
    } else if (phase === 'lost') {
      if (pinched(lastHand, LOST_BTN)) { play('click'); toMenu(null); }
    }
  }

  // ---------------------------------------------------------------- the game interface

  function buildInfo() {
    const paired = PAIRED.includes(phase);
    const rtt = rttNow();
    const silence = paired && net && typeof net.peerSilence === 'function' ? net.peerSilence() : 0;
    return {
      phase, role, code, typed, error, offline,
      countdown: phase === 'ready' ? countdown : 0,
      me: me(),
      duel: paired ? duelSnap : null,
      mySign: tracker.committed, myRead: tracker.read, myReadTime: tracker.readTime,
      rtt: rtt === null ? null : Math.round(rtt),
      peerSilence: Number.isFinite(silence) ? silence : 99,
      wantAgain, peerWantsAgain: peerWants, match, result,
      delay, overTime: phase === 'over' ? overTime : 0,
    };
  }

  function reset() {
    leaveRoom(!!peer);
    net = ctx.net || null;
    offline = !(net && net.configured !== false && typeof net.connect === 'function');
    toMenu(offline ? 'offline' : null);
    view.reset();
    tracker.reset();
    duel.reset();
    inQ = 0;
    guestQ = -1;
    delay = 0;
    waitingGo = false;
    lastHand = emptyHand();
  }

  const api = {
    start() { reset(); },

    update(dt, hand) {
      const d = Number.isFinite(dt) && dt > 0 ? dt : 0;
      lastHand = isObj(hand) ? hand : emptyHand();
      drain();
      step(d);
      view.update(d, buildInfo(), lastHand);
    },

    draw(g) { view.draw(g, buildInfo(), lastHand); },

    stop() {
      leaveRoom(!!peer);
      toMenu(offline ? 'offline' : null);
      view.release();
    },

    get state() { return { phase, role, code, result, match }; },
    get info() { return buildInfo(); },
  };
  return api;
}

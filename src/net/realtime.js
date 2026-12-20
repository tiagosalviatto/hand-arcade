// Minimal Supabase Realtime "Broadcast" client for 2-player rooms: both players
// join the channel "realtime:<prefix><CODE>" and relay small JSON messages
// through Supabase (no server of our own). Speaks the Phoenix protocol
// (vsn 1.0.0) over one WebSocket, so the game keeps having no dependencies.
//
// Port of the reference client the author ships in another game. What it adds
// to the bare protocol, for every room: a ping/pong (round-trip time + "is the
// other player still there?"), dead-socket detection with automatic reconnect,
// and a peer lock (once the game knows its opponent, everybody else in the
// room is ignored).
//
// Everything impure (WebSocket, clock, timers, randomness, storage, document)
// comes through `env`, defaulting to the browser globals, so the module
// imports and runs in Node and every instance keeps all of its state in its
// own closure (several can coexist, e.g. in tests).
//
// Every message carries the sender's id (`_f`) and page nonce (`_n`).

const HEARTBEAT_MS = 8000;      // also our dead-socket probe: unanswered -> reopen
const PING_MS = 1500;           // max quiet time before a ping (liveness + RTT); game traffic also counts
const PING_REFRESH_MS = 10000;  // ...but one ping this often even while game traffic flows (fresh RTT)
const PING_TICK_MS = 500;       // how often we look at whether a ping is due
const JOIN_RETRY_MS = 1200;     // Realtime answers "initializing" on a cold project
const OPEN_DEADLINE_MS = 10000; // socket open + channel join must finish by then
const MAX_BUFFERED = 64 * 1024; // drop state messages when the uplink is backed up
const HIDDEN_REOPEN_MS = 3000;  // back from background after this long: fresh socket
const BACKOFF_START_MS = 500;
const BACKOFF_MAX_MS = 4000;
const FAILURES_BEFORE_REJECT = 3; // connect() is rejected after this many failed attempts in a row
const RATES_TICK_MS = 500;
const ID_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no 0/O/1/I/L: ids are read out loud sometimes
const ID_LEN = 8;
const NONCE_LEN = 6;
const CODE_LEN = 4;
const STORAGE_KEY = 'hand-arcade-client';

// -- Browser defaults (only touched when `env` does not supply a replacement) -

const defaultSetTimeout = (fn, ms) => globalThis.setTimeout(fn, ms);
const defaultClearTimeout = (h) => globalThis.clearTimeout(h);
const defaultSetInterval = (fn, ms) => globalThis.setInterval(fn, ms);
const defaultClearInterval = (h) => globalThis.clearInterval(h);
const defaultNow = () => globalThis.performance.now();

function defaultRandom(n) {
  const buf = new Uint32Array(n);
  globalThis.crypto.getRandomValues(buf);
  return Array.from(buf);
}

// sessionStorage lives as long as the tab: a reload (e.g. a phone reloading a
// tab it evicted) comes back as the same player. Not in iframes: two frames of
// one tab would share it and look like one player.
function defaultStorage() {
  try {
    const w = globalThis.window;
    if (w && w.top === w) return w.sessionStorage || null;
  } catch (e) { /* cross-origin top or storage blocked */ }
  return null;
}

function defaultDoc() {
  return typeof globalThis.document !== 'undefined' ? globalThis.document : null;
}

// `undefined` means "use the default"; `null` means "explicitly none".
function pick(value, fallback) { return value === undefined ? fallback : value; }

// A config that still holds the template text is as good as no config.
function looksLikePlaceholder(s) {
  return /SEUPROJETO|YOUR[-_ ]?PROJECT|PROJECT[-_ ]?REF|<[^>]*>|^(SUA|SEU|YOUR|COLE|PASTE|CHANGE|TODO|XXX)/i.test(s);
}

export function createRealtime(config, env = {}) {
  const cfg = config || {};
  const WS = pick(env.WebSocket, globalThis.WebSocket) || null;
  const now = env.now || defaultNow;
  const setT = env.setTimeout || defaultSetTimeout;
  const clearT = env.clearTimeout || defaultClearTimeout;
  const setI = env.setInterval || defaultSetInterval;
  const clearI = env.clearInterval || defaultClearInterval;
  const random = env.random || defaultRandom;
  const storage = env.storage === undefined ? defaultStorage() : env.storage;
  const doc = env.doc === undefined ? defaultDoc() : env.doc;

  function randomString(len, alphabet) {
    const nums = random(len);
    let out = '';
    for (let i = 0; i < len; i++) out += alphabet[nums[i] % alphabet.length];
    return out;
  }

  // Tells our messages apart. Kept in storage so a reload is the same player.
  const clientId = (function () {
    let id = null;
    try { if (storage) id = storage.getItem(STORAGE_KEY); } catch (e) { /* ignore */ }
    if (!id || id.length !== ID_LEN) {
      id = randomString(ID_LEN, ID_ALPHABET);
      try { if (storage) storage.setItem(STORAGE_KEY, id); } catch (e) { /* ignore */ }
    }
    return id;
  })();
  // Differs on every page load (and every instance): a duplicated tab (same
  // storage, same id) or a reload can be told apart from the page that was
  // already there.
  const pageNonce = randomString(NONCE_LEN, ID_ALPHABET);

  let ws = null;
  let code = null;        // room code we want to be in (null = none)
  let topic = null;
  let status = 'idle';    // idle | connecting | joined | reconnecting | closed
  let destroyed = false;
  let ref = 0;
  let joinRef = null;
  let peerId = null;      // partner we listen to (null = anyone)...
  let peerNonce = null;   // ...and which page of it (a reload or a duplicated tab is another page)
  let retryTimer = null;  // reconnect or join retry (one at a time)
  let deadlineTimer = null;
  let heartbeatTimer = null;
  let pingTimer = null;
  let ratesTimer = null;  // lives as long as we hold a room; not part of clearTimers
  let pendingHb = null;   // ref of an unanswered heartbeat
  let failures = 0;       // failed opens/joins since the last successful join
  let lastSentAt = -Infinity;
  let lastPingAt = -Infinity;
  let backoff = BACKOFF_START_MS;
  let hiddenAt = null;
  let joinWaiters = [];   // resolvers of connect() promises

  const handlers = Object.create(null); // event -> [fn]
  const statusFns = [];

  const stats = {
    rtt: null,          // last round trip in ms
    rttAvg: null,       // smoothed
    lastPeerAt: 0,      // now() of the last message from the partner
    sentRate: 0, recvRate: 0, // messages per second (last full second)
    sent: 0, recv: 0, dropped: 0,
    joinErrors: 0, lastError: ''
  };
  let sentThisSec = 0, recvThisSec = 0, secStart = 0;

  function setStatus(s) {
    if (status === s) return;
    status = s;
    for (const fn of statusFns.slice()) { try { fn(s); } catch (e) { console.error(e); } }
  }

  const configured = !!(
    typeof cfg.supabaseUrl === 'string' && typeof cfg.supabaseAnonKey === 'string' &&
    /^https?:\/\//i.test(cfg.supabaseUrl) && cfg.supabaseAnonKey &&
    !looksLikePlaceholder(cfg.supabaseUrl) && !looksLikePlaceholder(cfg.supabaseAnonKey)
  );

  function wsUrl() {
    return cfg.supabaseUrl.replace(/\/+$/, '').replace(/^http/i, 'ws') +
      '/realtime/v1/websocket?apikey=' + encodeURIComponent(cfg.supabaseAnonKey) + '&vsn=1.0.0';
  }

  function raw(obj) {
    if (!ws || ws.readyState !== 1) return false;
    ws.send(JSON.stringify(obj));
    return true;
  }

  function join() {
    retryTimer = null;
    joinRef = String(++ref);
    raw({
      topic, event: 'phx_join', ref: joinRef, join_ref: joinRef,
      payload: {
        config: {
          broadcast: { self: false, ack: false },
          presence: { key: '', enabled: false },
          postgres_changes: [],
          private: false
        },
        access_token: cfg.supabaseAnonKey
      }
    });
  }

  function clearTimers() {
    clearT(retryTimer); retryTimer = null;
    clearT(deadlineTimer); deadlineTimer = null;
    clearI(heartbeatTimer); heartbeatTimer = null;
    clearI(pingTimer); pingTimer = null;
    pendingHb = null;
  }

  // A connect() that keeps failing is reported to its caller (who shows an
  // error) while retries go on in the background.
  function failWaiters(reason) {
    if (!joinWaiters.length) return;
    const w = joinWaiters; joinWaiters = [];
    w.forEach(r => r.reject(new Error(reason)));
  }

  function scheduleReconnect() {
    if (!code) return;
    clearTimers();
    if (++failures >= FAILURES_BEFORE_REJECT) failWaiters(stats.lastError || 'no connection to the server');
    setStatus('reconnecting');
    retryTimer = setT(open, backoff);
    backoff = Math.min(BACKOFF_MAX_MS, backoff * 2);
  }

  function heartbeat() {
    if (pendingHb) { scheduleReconnect(); return; } // last one never answered: socket is dead
    pendingHb = String(++ref);
    raw({ topic: 'phoenix', event: 'heartbeat', payload: {}, ref: pendingHb });
  }

  function open() {
    if (!code) return;
    clearTimers();
    if (ws) { ws.onclose = ws.onmessage = ws.onopen = null; try { ws.close(); } catch (e) { /* ignore */ } }
    if (status !== 'reconnecting') setStatus('connecting');
    let sock;
    try { sock = new WS(wsUrl()); } catch (e) { ws = null; scheduleReconnect(); return; }
    ws = sock;
    // Socket open + channel join must complete in time, or start over.
    deadlineTimer = setT(() => { if (sock === ws) scheduleReconnect(); }, OPEN_DEADLINE_MS);
    sock.onopen = () => {
      if (sock !== ws) return;
      join();
      heartbeatTimer = setI(heartbeat, HEARTBEAT_MS);
    };
    sock.onmessage = (m) => { if (sock === ws) onMessage(m.data); };
    sock.onerror = () => { /* onclose follows */ };
    sock.onclose = () => { if (sock === ws) scheduleReconnect(); };
  }

  function onMessage(data) {
    let msg;
    try { msg = JSON.parse(data); } catch (e) { return; }
    if (!msg) return;

    if (msg.topic === 'phoenix') {
      if (msg.ref === pendingHb) pendingHb = null; // socket is alive
      return;
    }
    if (msg.topic !== topic) return;

    if (msg.event === 'phx_reply' && msg.ref === joinRef) {
      if (msg.payload && msg.payload.status === 'ok') {
        clearT(deadlineTimer); deadlineTimer = null;
        backoff = BACKOFF_START_MS;
        failures = 0;
        stats.joinErrors = 0;
        stats.lastError = '';
        startPing();
        const w = joinWaiters; joinWaiters = [];
        w.forEach(r => r.resolve());
        setStatus('joined'); // last: a listener may close/switch rooms
      } else {
        // "InitializingProjectConnection" right after a cold start is normal;
        // anything else (bad key, private-only channels...) is kept in stats.lastError.
        const reason = (msg.payload && msg.payload.response && msg.payload.response.reason) || 'join refused';
        stats.joinErrors++;
        stats.lastError = String(reason).slice(0, 80);
        const transient = /Initializing/i.test(reason);
        if (!transient || stats.joinErrors >= 5) failWaiters(stats.lastError);
        clearT(retryTimer);
        retryTimer = setT(join, transient ? JOIN_RETRY_MS : Math.min(15000, JOIN_RETRY_MS * stats.joinErrors));
      }
      return;
    }
    if (msg.event === 'phx_error' || msg.event === 'phx_close') {
      if (msg.join_ref && msg.join_ref !== joinRef) return; // about an older join
      if (code) {
        clearT(retryTimer);
        clearI(pingTimer); pingTimer = null;
        setStatus('reconnecting');
        retryTimer = setT(join, JOIN_RETRY_MS);
      }
      return;
    }
    if (msg.event !== 'broadcast' || !msg.payload) return;

    const ev = msg.payload.event;
    const payload = msg.payload.payload || {};
    const from = payload._f;
    // Anyone but the partner's page (a third player, a duplicated tab, a
    // reloaded page of the partner) is ignored, except for hello and probe,
    // which a host answers even while paired (a probe asks "is this room code
    // taken?"). Such messages also don't count as the partner being alive.
    const fromPeer = !peerId || (from === peerId && (!peerNonce || payload._n === peerNonce));
    if (!fromPeer && ev !== 'hello' && ev !== 'probe') return;
    stats.recv++; recvThisSec++;
    if (fromPeer) stats.lastPeerAt = now();

    if (ev === 'ping') { send('pong', { t: payload.t, to: from, tn: payload._n }); return; }
    if (ev === 'pong') {
      if (isForMe(payload)) {
        stats.rtt = now() - payload.t;
        stats.rttAvg = stats.rttAvg == null ? stats.rtt : stats.rttAvg * 0.8 + stats.rtt * 0.2;
      }
      return;
    }
    const list = handlers[ev];
    if (list) for (const fn of list.slice()) { try { fn(payload); } catch (e) { console.error(e); } }
  }

  // The ping proves we're alive and measures RTT. It goes out whenever we've
  // been quiet for PING_MS (so the partner never hears silence much longer
  // than that), but not while game traffic already flows (fewer billed
  // messages), except one every PING_REFRESH_MS to keep the RTT fresh.
  function startPing() {
    clearI(pingTimer);
    pingTimer = setI(() => {
      const t = now();
      if (t - lastSentAt < PING_MS && t - lastPingAt < PING_REFRESH_MS) return;
      lastPingAt = t;
      send('ping', { t });
    }, PING_TICK_MS);
  }

  function tickRates() {
    const t = now();
    if (t - secStart >= 1000) {
      stats.sentRate = sentThisSec; stats.recvRate = recvThisSec;
      sentThisSec = 0; recvThisSec = 0; secStart = t;
    }
  }

  // The reference ticks rates forever; here the ticker only runs while we hold
  // a room, so an idle client owns no timer (and a forgotten one cannot keep a
  // Node process alive).
  function startRates() {
    if (ratesTimer != null) return;
    secStart = now();
    ratesTimer = setI(tickRates, RATES_TICK_MS);
  }

  function stopRates() {
    clearI(ratesTimer); ratesTimer = null;
    stats.sentRate = 0; stats.recvRate = 0;
    sentThisSec = 0; recvThisSec = 0;
  }

  // Broadcast `payload` as `event` to the partner. Dropped (returns false)
  // while not joined or while the uplink is backed up: callers send state
  // continuously and the next message supersedes this one.
  function send(event, payload) {
    if (status !== 'joined' || !ws) return false;
    if (ws.bufferedAmount > MAX_BUFFERED) { stats.dropped++; return false; }
    const data = Object.assign({}, payload, { _f: clientId, _n: pageNonce });
    const ok = raw({
      topic, event: 'broadcast', ref: String(++ref), join_ref: joinRef,
      payload: { type: 'broadcast', event, payload: data }
    });
    if (ok) { stats.sent++; sentThisSec++; lastSentAt = now(); }
    return ok;
  }

  // Join room `roomCode`. Resolves once joined (reconnects keep retrying).
  function connect(roomCode) {
    if (destroyed) return Promise.reject(new Error('destroyed'));
    if (!isCode(roomCode)) return Promise.reject(new Error('bad room code'));
    if (!configured) return Promise.reject(new Error('realtime not configured'));
    if (!WS) return Promise.reject(new Error('WebSocket is not available in this environment'));
    if (code === roomCode && status === 'joined') return Promise.resolve();
    const p = new Promise((resolve, reject) => joinWaiters.push({ resolve, reject }));
    if (code === roomCode) return p; // already on its way
    if (code) leaveRoom();
    code = roomCode;
    topic = 'realtime:' + (cfg.channelPrefix || '') + roomCode;
    peerId = null; peerNonce = null;
    stats.rtt = stats.rttAvg = null;
    stats.lastPeerAt = 0;
    stats.joinErrors = 0; stats.lastError = '';
    failures = 0;
    backoff = BACKOFF_START_MS;
    startRates();
    open();
    return p;
  }

  function leaveRoom() {
    code = null;
    clearTimers();
    stopRates();
    if (ws) {
      if (status === 'joined') raw({ topic, event: 'phx_leave', ref: String(++ref), join_ref: joinRef, payload: {} });
      ws.onclose = ws.onmessage = ws.onopen = null;
      try { ws.close(); } catch (e) { /* ignore */ }
      ws = null;
    }
    peerId = null; peerNonce = null;
  }

  // Leave the room for good (no reconnect).
  function close() {
    const wasIn = !!code;
    leaveRoom();
    const w = joinWaiters; joinWaiters = [];
    w.forEach(r => r.reject(new Error('closed')));
    if (wasIn) setStatus('closed');
  }

  // Lock onto the partner's page: only its messages count from now on. Its
  // silence is measured from now (not from whoever spoke last before).
  function setPeer(id, nonce) {
    peerId = id || null;
    peerNonce = (peerId && nonce) || null;
    if (peerId) stats.lastPeerAt = now();
  }

  // A reply addressed to this page ({to: clientId, tn: pageNonce}). `tn` is
  // what tells this page apart from a duplicated tab with the same id.
  function isForMe(p) {
    return !!p && p.to === clientId && (p.tn == null || p.tn === pageNonce);
  }

  // Subscribe to an event; returns an unsubscribe function.
  function on(event, fn) {
    (handlers[event] = handlers[event] || []).push(fn);
    return () => {
      const l = handlers[event];
      if (l) { const i = l.indexOf(fn); if (i >= 0) l.splice(i, 1); }
    };
  }

  function onStatus(fn) {
    statusFns.push(fn);
    return () => { const i = statusFns.indexOf(fn); if (i >= 0) statusFns.splice(i, 1); };
  }

  // Seconds since the partner was last heard from (Infinity = never).
  function peerSilence() {
    return stats.lastPeerAt ? (now() - stats.lastPeerAt) / 1000 : Infinity;
  }

  // Phones suspend or silently kill sockets in the background (and on Wi-Fi
  // <-> 4G switches) while still reporting them open: after a real absence,
  // start a fresh socket instead of trusting the old one.
  function onVisibility() {
    if (doc.hidden) { hiddenAt = now(); return; }
    if (!code) return;
    const away = hiddenAt == null ? 0 : now() - hiddenAt;
    if (!ws || ws.readyState > 1 || away > HIDDEN_REOPEN_MS) {
      if (status === 'joined') setStatus('reconnecting');
      backoff = BACKOFF_START_MS;
      open();
    }
  }
  if (doc && doc.addEventListener) doc.addEventListener('visibilitychange', onVisibility);

  // Closes the room and releases everything the instance holds (visibility
  // listener, every timer, subscriptions). The game calls it when it stops.
  function destroy() {
    if (destroyed) return;
    close();
    destroyed = true;
    if (doc && doc.removeEventListener) doc.removeEventListener('visibilitychange', onVisibility);
    clearTimers();
    stopRates();
    for (const k of Object.keys(handlers)) delete handlers[k];
    statusFns.length = 0;
  }

  // -- Room codes ------------------------------------------------------------

  // Exactly four decimal digits, '0000'..'9999'.
  function newCode() {
    const nums = random(CODE_LEN);
    let out = '';
    for (let i = 0; i < CODE_LEN; i++) out += String(nums[i] % 10);
    return out;
  }

  function isCode(s) { return typeof s === 'string' && /^\d{4}$/.test(s); }

  return {
    connect, close, destroy, send, on, onStatus, setPeer, isForMe, peerSilence,
    newCode, isCode,
    get configured() { return configured; },
    get status() { return status; },
    get code() { return code; },
    stats,
    clientId,
    pageNonce
  };
}

// Tests for src/net/realtime.js (Contracts v7, section 16).
// No network, no real timers: a fake WebSocket and a hand-driven scheduler.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRealtime } from '../src/net/realtime.js';

const CONFIG = { supabaseUrl: 'https://example.supabase.co', supabaseAnonKey: 'test-key', channelPrefix: 'test-' };
const CODE = '0427';
const TOPIC = 'realtime:test-0427';

// -- Test doubles ----------------------------------------------------------

// Tiny scheduler: `advance(ms)` runs every timer that falls due, in order,
// moving the clock to each timer's own time so handlers see the right now().
function createClock(start = 1000) {
  let t = start;
  let seq = 0;
  const timers = new Map(); // id -> { at, fn, every }
  const add = (fn, ms, every) => { const id = ++seq; timers.set(id, { at: t + ms, fn, every }); return id; };
  return {
    now: () => t,
    setTimeout: (fn, ms) => add(fn, ms, 0),
    setInterval: (fn, ms) => add(fn, ms, ms),
    clearTimeout: (id) => { timers.delete(id); },
    clearInterval: (id) => { timers.delete(id); },
    pending: () => timers.size,
    advance(ms) {
      const end = t + ms;
      for (;;) {
        let best = null;
        for (const [id, tm] of timers) if (tm.at <= end && (!best || tm.at < best.tm.at)) best = { id, tm };
        if (!best) break;
        t = Math.max(t, best.tm.at);
        if (best.tm.every) best.tm.at += best.tm.every; else timers.delete(best.id);
        best.tm.fn();
      }
      t = end;
    }
  };
}

function createWebSocketClass() {
  const sockets = [];
  class FakeWebSocket {
    constructor(url) {
      this.url = url;
      this.readyState = 0;
      this.bufferedAmount = 0;
      this.sent = [];
      this.closed = false;
      sockets.push(this);
    }
    send(s) { this.sent.push(JSON.parse(s)); }
    close() { this.closed = true; this.readyState = 3; }
    // -- test controls
    open() { this.readyState = 1; if (this.onopen) this.onopen(); }
    receive(obj) { if (this.onmessage) this.onmessage({ data: JSON.stringify(obj) }); }
    drop() { this.readyState = 3; if (this.onclose) this.onclose(); }
    frames(event) { return this.sent.filter(f => f.event === event); }
    broadcasts(name) { return this.sent.filter(f => f.event === 'broadcast' && f.payload.event === name); }
  }
  return { FakeWebSocket, sockets };
}

function createDoc() {
  const listeners = new Set();
  return {
    hidden: false,
    addEventListener(type, fn) { if (type === 'visibilitychange') listeners.add(fn); },
    removeEventListener(type, fn) { if (type === 'visibilitychange') listeners.delete(fn); },
    count: () => listeners.size,
    setHidden(h) { this.hidden = h; for (const fn of [...listeners]) fn(); }
  };
}

function createStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, map: m };
}

// Deterministic "random": counts up, so ids differ between calls.
function counterRandom(seed = 1) {
  let c = seed;
  return (n) => Array.from({ length: n }, () => c++);
}

function make(over = {}) {
  const clock = createClock();
  const { FakeWebSocket, sockets } = createWebSocketClass();
  const doc = createDoc();
  const env = {
    WebSocket: FakeWebSocket, now: clock.now,
    setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout,
    setInterval: clock.setInterval, clearInterval: clock.clearInterval,
    random: counterRandom(), storage: null, doc, ...over
  };
  const net = createRealtime(over.config || CONFIG, env);
  return { net, clock, sockets, doc };
}

const okReply = (sock) => {
  const j = sock.frames('phx_join').at(-1);
  sock.receive({ topic: j.topic, event: 'phx_reply', ref: j.ref, payload: { status: 'ok', response: {} } });
};

// connect + socket opens + join accepted
async function joined(h, code = CODE) {
  const p = h.net.connect(code);
  const sock = h.sockets.at(-1);
  sock.open();
  okReply(sock);
  await p;
  return sock;
}

const bcast = (event, payload) => ({ topic: TOPIC, event: 'broadcast', payload: { type: 'broadcast', event, payload } });

// -- Tests -----------------------------------------------------------------

test('socket URL and join payload on open', () => {
  const h = make();
  h.net.connect(CODE).catch(() => {});
  assert.equal(h.sockets.length, 1);
  assert.equal(h.sockets[0].url, 'wss://example.supabase.co/realtime/v1/websocket?apikey=test-key&vsn=1.0.0');
  assert.equal(h.net.status, 'connecting');
  assert.equal(h.sockets[0].sent.length, 0, 'nothing is sent before the socket is open');
  h.sockets[0].open();
  const [join] = h.sockets[0].sent;
  assert.equal(join.topic, TOPIC);
  assert.equal(join.event, 'phx_join');
  assert.equal(join.ref, join.join_ref);
  assert.deepEqual(join.payload.config.broadcast, { self: false, ack: false });
  assert.equal(join.payload.config.private, false);
  assert.equal(join.payload.access_token, 'test-key');
  h.net.destroy();
});

test('connect resolves on an ok phx_reply and status goes connecting -> joined', async () => {
  const h = make();
  const seen = [];
  h.net.onStatus(s => seen.push(s));
  assert.equal(h.net.status, 'idle');
  const p = h.net.connect(CODE);
  const sock = h.sockets[0];
  sock.open();
  okReply(sock);
  await p;
  assert.deepEqual(seen, ['connecting', 'joined']);
  assert.equal(h.net.code, CODE);
  assert.equal(await h.net.connect(CODE), undefined, 'already joined: resolves at once');
  assert.equal(h.sockets.length, 1);
  h.net.destroy();
});

test('connect rejects a bad code, a missing config and a missing WebSocket', async () => {
  const h = make();
  for (const bad of ['abc', '12345', '123', 'ABCD', '12a4', '', null, undefined, 4271]) {
    await assert.rejects(h.net.connect(bad), /bad room code/, String(bad));
  }
  assert.equal(h.sockets.length, 0);
  assert.equal(h.net.status, 'idle');

  const unconfigured = [
    {}, { supabaseUrl: 'https://example.supabase.co' }, { supabaseAnonKey: 'k' },
    { supabaseUrl: 'https://SEUPROJETO.supabase.co', supabaseAnonKey: 'k' },
    { supabaseUrl: 'https://example.supabase.co', supabaseAnonKey: 'SUA_CHAVE_AQUI' },
    { supabaseUrl: '', supabaseAnonKey: '' }
  ];
  for (const config of unconfigured) {
    const u = make({ config });
    assert.equal(u.net.configured, false, JSON.stringify(config));
    await assert.rejects(u.net.connect(CODE), /not configured/);
  }
  assert.equal(h.net.configured, true);

  const noWs = make({ WebSocket: null });
  assert.equal(noWs.net.configured, true);
  await assert.rejects(noWs.net.connect(CODE), /WebSocket/);
});

test('the module constructs in Node with default env and opens nothing by itself', () => {
  const net = createRealtime(CONFIG);
  assert.equal(net.configured, true);
  assert.equal(net.status, 'idle');
  assert.match(net.newCode(), /^\d{4}$/);
  assert.equal(net.clientId.length, 8);
  net.destroy();
});

test('join is retried after a transient "Initializing" reply', async () => {
  const h = make();
  let settled = false;
  const p = h.net.connect(CODE).then(() => { settled = true; });
  const sock = h.sockets[0];
  sock.open();
  const first = sock.frames('phx_join')[0];
  sock.receive({ topic: TOPIC, event: 'phx_reply', ref: first.ref, payload: { status: 'error', response: { reason: 'InitializingProjectConnection' } } });
  assert.equal(sock.frames('phx_join').length, 1);
  h.clock.advance(1199);
  assert.equal(sock.frames('phx_join').length, 1, 'not yet');
  h.clock.advance(1);
  const joins = sock.frames('phx_join');
  assert.equal(joins.length, 2);
  assert.notEqual(joins[1].ref, joins[0].ref, 'a retry is a new join ref');
  assert.equal(settled, false);
  assert.equal(h.net.stats.lastError, 'InitializingProjectConnection');
  okReply(sock);
  await p;
  assert.equal(settled, true);
  assert.equal(h.net.stats.lastError, '');
  h.net.destroy();
});

test('a refused join (not transient) rejects connect but keeps retrying', async () => {
  const h = make();
  const p = h.net.connect(CODE);
  const sock = h.sockets[0];
  sock.open();
  const j = sock.frames('phx_join')[0];
  sock.receive({ topic: TOPIC, event: 'phx_reply', ref: j.ref, payload: { status: 'error', response: { reason: 'Unauthorized' } } });
  await assert.rejects(p, /Unauthorized/);
  h.clock.advance(1200);
  assert.equal(sock.frames('phx_join').length, 2, 'still retrying in the background');
  h.net.destroy();
});

test('send wraps the payload with _f/_n in a broadcast frame; false before joined', async () => {
  const h = make();
  assert.equal(h.net.send('in', { s: 'ward' }), false, 'idle');
  const p = h.net.connect(CODE);
  const sock = h.sockets[0];
  sock.open();
  assert.equal(h.net.send('in', { s: 'ward' }), false, 'connecting');
  assert.equal(sock.broadcasts('in').length, 0);
  okReply(sock);
  await p;
  const joinRef = sock.frames('phx_join')[0].join_ref;
  assert.equal(h.net.send('in', { s: 'ward', q: 3 }), true);
  const [frame] = sock.broadcasts('in');
  assert.equal(frame.topic, TOPIC);
  assert.equal(frame.join_ref, joinRef);
  assert.equal(typeof frame.ref, 'string');
  assert.deepEqual(frame.payload, {
    type: 'broadcast', event: 'in',
    payload: { s: 'ward', q: 3, _f: h.net.clientId, _n: h.net.pageNonce }
  });
  assert.equal(h.net.stats.sent >= 1, true);
  h.net.destroy();
});

test('incoming broadcast reaches on() handlers; unsubscribe stops it; handler errors are contained', async () => {
  const h = make();
  const sock = await joined(h);
  const got = [];
  const off = h.net.on('snap', p => got.push(p.n));
  h.net.on('snap', () => { throw new Error('boom'); });
  const origError = console.error;
  console.error = () => {};
  try {
    sock.receive(bcast('snap', { n: 1, _f: 'PEERPEER', _n: 'aaaaaa' }));
    sock.receive(bcast('other', { n: 99, _f: 'PEERPEER', _n: 'aaaaaa' }));
    off();
    sock.receive(bcast('snap', { n: 2, _f: 'PEERPEER', _n: 'aaaaaa' }));
  } finally { console.error = origError; }
  assert.deepEqual(got, [1]);
  assert.equal(h.net.stats.recv, 3);
  // frames for other topics, garbage and unknown events are ignored
  sock.receive({ topic: 'realtime:test-9999', event: 'broadcast', payload: { type: 'broadcast', event: 'snap', payload: { n: 3 } } });
  sock.onmessage({ data: 'not json' });
  sock.onmessage({ data: 'null' });
  assert.deepEqual(got, [1]);
  h.net.destroy();
});

test('peer lock ignores a stranger, ignores the right id with a wrong page nonce, but lets hello through', async () => {
  const h = make();
  const sock = await joined(h);
  const got = [];
  h.net.on('in', p => got.push(['in', p._f]));
  h.net.on('hello', p => got.push(['hello', p._f]));
  assert.equal(h.net.peerSilence(), Infinity);

  sock.receive(bcast('in', { _f: 'ANYONE01', _n: 'zzzzzz' }));
  assert.deepEqual(got, [['in', 'ANYONE01']], 'no lock yet: everybody is heard');
  got.length = 0;

  h.net.setPeer('PEER0001', 'nonce1');
  assert.equal(h.net.peerSilence(), 0, 'silence is measured from the lock');
  h.clock.advance(2500);
  assert.equal(h.net.peerSilence(), 2.5);

  sock.receive(bcast('in', { _f: 'STRANGER', _n: 'nonce1' }));
  sock.receive(bcast('in', { _f: 'PEER0001', _n: 'other!' }));
  assert.deepEqual(got, []);
  assert.equal(h.net.peerSilence(), 2.5, 'strangers do not count as the partner being alive');

  sock.receive(bcast('hello', { _f: 'STRANGER', _n: 'nonce1', v: 1 }));
  assert.deepEqual(got, [['hello', 'STRANGER']]);
  assert.equal(h.net.peerSilence(), 2.5, 'a stranger hello does not reset the partner silence either');

  sock.receive(bcast('in', { _f: 'PEER0001', _n: 'nonce1' }));
  assert.deepEqual(got.at(-1), ['in', 'PEER0001']);
  assert.equal(h.net.peerSilence(), 0);

  // without a nonce the lock is by id only
  h.net.setPeer('PEER0002');
  sock.receive(bcast('in', { _f: 'PEER0002', _n: 'whatever' }));
  assert.deepEqual(got.at(-1), ['in', 'PEER0002']);

  // unlocking
  h.net.setPeer(null);
  sock.receive(bcast('in', { _f: 'STRANGER', _n: 'x' }));
  assert.deepEqual(got.at(-1), ['in', 'STRANGER']);
  h.net.destroy();
});

test('an incoming ping is answered with a pong addressed to the sender', async () => {
  const h = make();
  const sock = await joined(h);
  sock.receive(bcast('ping', { t: 5, _f: 'PEER0001', _n: 'nonce1' }));
  const [pong] = sock.broadcasts('pong');
  assert.ok(pong);
  assert.equal(pong.payload.payload.t, 5);
  assert.equal(pong.payload.payload.to, 'PEER0001');
  assert.equal(pong.payload.payload.tn, 'nonce1');
  h.net.destroy();
});

test('RTT is measured from a pong addressed to us, not from one addressed to somebody else', async () => {
  const h = make();
  const sock = await joined(h);
  assert.equal(h.net.stats.rtt, null);

  h.clock.advance(500); // first ping tick: we have been quiet since the join
  const [ping] = sock.broadcasts('ping');
  assert.ok(ping, 'a quiet client pings');
  const t0 = ping.payload.payload.t;
  assert.equal(t0, h.clock.now());

  h.clock.advance(40);
  sock.receive(bcast('pong', { t: t0, to: 'SOMEONE1', tn: 'zzzzzz', _f: 'PEER0001', _n: 'nonce1' }));
  assert.equal(h.net.stats.rtt, null, 'addressed to another player');
  sock.receive(bcast('pong', { t: t0, to: h.net.clientId, tn: 'zzzzzz', _f: 'PEER0001', _n: 'nonce1' }));
  assert.equal(h.net.stats.rtt, null, 'right id, wrong page (duplicated tab)');

  sock.receive(bcast('pong', { t: t0, to: h.net.clientId, tn: h.net.pageNonce, _f: 'PEER0001', _n: 'nonce1' }));
  assert.equal(h.net.stats.rtt, 40);
  assert.equal(h.net.stats.rttAvg, 40);

  h.clock.advance(100);
  sock.receive(bcast('pong', { t: h.clock.now() - 140, to: h.net.clientId, tn: h.net.pageNonce, _f: 'PEER0001', _n: 'nonce1' }));
  assert.equal(h.net.stats.rtt, 140);
  assert.ok(Math.abs(h.net.stats.rttAvg - (40 * 0.8 + 140 * 0.2)) < 1e-9, 'smoothed');
  assert.equal(h.net.isForMe({ to: h.net.clientId }), true, 'no tn: addressed to the id only');
  assert.equal(h.net.isForMe({ to: 'x', tn: h.net.pageNonce }), false);
  h.net.destroy();
});

test('ping goes out only when quiet, plus one every 10 s while game traffic flows', async () => {
  const h = make();
  const sock = await joined(h);
  const pings = () => sock.broadcasts('ping').length;
  h.clock.advance(500);
  assert.equal(pings(), 1);
  // keep talking every 500 ms: no more pings until the 10 s refresh
  for (let i = 0; i < 18; i++) { h.net.send('in', { s: 'none' }); h.clock.advance(500); }
  assert.equal(pings(), 1);
  for (let i = 0; i < 4; i++) { h.net.send('in', { s: 'none' }); h.clock.advance(500); }
  assert.equal(pings(), 2, 'refresh after 10 s');
  // go quiet: a ping within PING_MS
  h.clock.advance(2000);
  assert.ok(pings() >= 3);
  h.net.destroy();
});

test('an answered heartbeat keeps the socket; an unanswered one reopens it (reconnecting -> joined)', async () => {
  const h = make();
  const seen = [];
  h.net.onStatus(s => seen.push(s));
  const sock = await joined(h);
  const answer = () => {
    const hb = sock.frames('heartbeat').at(-1);
    sock.receive({ topic: 'phoenix', event: 'phx_reply', ref: hb.ref, payload: { status: 'ok', response: {} } });
  };

  h.clock.advance(8000);
  assert.equal(sock.frames('heartbeat').length, 1);
  assert.equal(sock.frames('heartbeat')[0].topic, 'phoenix');
  answer();
  h.clock.advance(8000);
  assert.equal(sock.frames('heartbeat').length, 2);
  assert.equal(h.sockets.length, 1, 'answered: still the same socket');
  assert.equal(h.net.status, 'joined');

  // second heartbeat is never answered: the next one finds it pending
  h.clock.advance(8000);
  assert.equal(h.net.status, 'reconnecting');
  assert.equal(h.sockets.length, 1);
  h.clock.advance(499);
  assert.equal(h.sockets.length, 1);
  h.clock.advance(1);
  assert.equal(h.sockets.length, 2);
  assert.equal(sock.closed, true, 'the dead socket is dropped when the new one starts');
  const fresh = h.sockets[1];
  assert.equal(h.net.status, 'reconnecting', 'stays reconnecting until the join is answered');
  fresh.open();
  okReply(fresh);
  assert.equal(h.net.status, 'joined');
  assert.deepEqual(seen, ['connecting', 'joined', 'reconnecting', 'joined']);
  h.net.destroy();
});

test('a closed socket reconnects with growing backoff, reset after a successful join', async () => {
  const h = make();
  const sock = await joined(h);
  sock.drop();
  assert.equal(h.net.status, 'reconnecting');
  h.clock.advance(499);
  assert.equal(h.sockets.length, 1);
  h.clock.advance(1);
  assert.equal(h.sockets.length, 2);

  h.sockets[1].drop(); // never opened: second failure, 1000 ms
  h.clock.advance(999);
  assert.equal(h.sockets.length, 2);
  h.clock.advance(1);
  assert.equal(h.sockets.length, 3);

  h.sockets[2].drop(); // 2000 ms
  h.clock.advance(1999);
  assert.equal(h.sockets.length, 3);
  h.clock.advance(1);
  assert.equal(h.sockets.length, 4);

  h.sockets[3].drop(); // 4000 ms (cap)
  h.clock.advance(3999);
  assert.equal(h.sockets.length, 4);
  h.clock.advance(1);
  assert.equal(h.sockets.length, 5);
  h.sockets[4].drop(); // capped: still 4000
  h.clock.advance(4000);
  assert.equal(h.sockets.length, 6);

  // a good join resets the backoff to the start
  h.sockets[5].open();
  okReply(h.sockets[5]);
  assert.equal(h.net.status, 'joined');
  h.sockets[5].drop();
  h.clock.advance(500);
  assert.equal(h.sockets.length, 7);
  h.net.destroy();
});

test('connect rejects after repeated failures while retries go on; a socket that never opens hits the deadline', async () => {
  const h = make();
  const p = h.net.connect(CODE);
  p.catch(() => {});
  h.clock.advance(10000); // never opens: deadline -> failure 1
  assert.equal(h.net.status, 'reconnecting');
  h.clock.advance(500);   // second socket
  assert.equal(h.sockets.length, 2);
  h.sockets[1].drop();    // failure 2
  h.clock.advance(1000);
  assert.equal(h.sockets.length, 3);
  h.sockets[2].drop();    // failure 3: connect gives up on its caller
  await assert.rejects(p);
  h.clock.advance(2000);
  assert.equal(h.sockets.length, 4, 'but the client keeps retrying');
  h.net.destroy();
});

test('close() leaves the room, stops everything and the status is closed', async () => {
  const h = make();
  const seen = [];
  h.net.onStatus(s => seen.push(s));
  const sock = await joined(h);
  h.net.setPeer('PEER0001', 'nonce1');
  const waiting = h.net.connect('1111'); // switch rooms: leaves 0427 first
  waiting.catch(() => {});
  assert.equal(sock.closed, true);
  assert.equal(sock.frames('phx_leave').length, 1, 'politely leaves the old channel');
  assert.equal(h.sockets.length, 2);
  assert.equal(h.net.code, '1111');

  h.net.close();
  await assert.rejects(waiting, /closed/);
  assert.equal(h.net.status, 'closed');
  assert.equal(h.net.code, null);
  assert.equal(h.sockets[1].closed, true);
  assert.equal(h.clock.pending(), 0, 'no timer survives close()');
  assert.equal(h.net.send('in', {}), false);
  h.clock.advance(60000);
  assert.equal(h.sockets.length, 2, 'no reconnect after close');
  assert.equal(seen.at(-1), 'closed');

  // and the instance is reusable afterwards
  const p = h.net.connect(CODE);
  h.sockets[2].open();
  okReply(h.sockets[2]);
  await p;
  assert.equal(h.net.status, 'joined');
  assert.equal(h.net.peerSilence(), Infinity, 'peer lock does not survive a room change');
  h.net.destroy();
});

test('a server phx_close/phx_error re-joins on the same socket; one about an older join is ignored', async () => {
  const h = make();
  const sock = await joined(h);
  const joinRef = sock.frames('phx_join')[0].join_ref;
  sock.receive({ topic: TOPIC, event: 'phx_close', join_ref: 'old', payload: {} });
  assert.equal(h.net.status, 'joined');
  sock.receive({ topic: TOPIC, event: 'phx_error', join_ref: joinRef, payload: {} });
  assert.equal(h.net.status, 'reconnecting');
  assert.equal(h.net.send('in', {}), false);
  h.clock.advance(1200);
  assert.equal(sock.frames('phx_join').length, 2);
  okReply(sock);
  assert.equal(h.net.status, 'joined');
  h.net.destroy();
});

test('newCode and isCode: exactly four decimal digits', () => {
  const net = createRealtime(CONFIG, { WebSocket: null, random: () => [0, 4, 2, 7], storage: null, doc: null });
  assert.equal(net.newCode(), '0427');
  const wrap = createRealtime(CONFIG, { WebSocket: null, random: () => [10, 19, 123456789, 4294967295], storage: null, doc: null });
  assert.equal(wrap.newCode(), '0995', 'each digit is value mod 10');

  for (const ok of ['0000', '0427', '9999', '1234']) assert.equal(net.isCode(ok), true, ok);
  for (const bad of ['', '123', '12345', 'abcd', '12a4', ' 123', '123 ', '１２３４', '-123', '1.23', 1234, null, undefined, {}, '0427\n']) {
    assert.equal(net.isCode(bad), false, String(bad));
  }

  const real = createRealtime(CONFIG, { WebSocket: null, storage: null, doc: null });
  const seen = new Set();
  for (let i = 0; i < 300; i++) {
    const c = real.newCode();
    assert.match(c, /^\d{4}$/);
    assert.equal(real.isCode(c), true);
    seen.add(c);
  }
  assert.ok(seen.size > 100, 'default randomness varies');
});

test('client id is kept in storage under hand-arcade-client; the page nonce is per instance', () => {
  const storage = createStorage();
  const a = make({ storage });
  assert.equal(storage.map.get('hand-arcade-client'), a.net.clientId);
  assert.equal(a.net.clientId.length, 8);
  assert.equal(a.net.pageNonce.length, 6);
  const b = make({ storage });
  assert.equal(b.net.clientId, a.net.clientId, 'same tab storage: same player after a reload');
  assert.notEqual(b.net.pageNonce, a.net.pageNonce);
  const c = make({ storage: null });
  assert.equal(c.net.clientId.length, 8);
  // a throwing storage is survivable
  const bad = make({ storage: { getItem() { throw new Error('x'); }, setItem() { throw new Error('x'); } } });
  assert.equal(bad.net.clientId.length, 8);
});

test('two instances do not share state', async () => {
  const a = make({ random: counterRandom(1) });
  const b = make({ random: counterRandom(500) });
  const sa = await joined(a, '1111');
  assert.equal(b.net.status, 'idle');
  assert.equal(b.net.code, null);
  assert.equal(a.net.code, '1111');
  assert.notEqual(a.net.clientId, b.net.clientId);
  assert.notEqual(a.net.pageNonce, b.net.pageNonce);
  assert.notEqual(a.net.stats, b.net.stats);

  const sb = await (async () => {
    const p = b.net.connect('2222');
    const s = b.sockets[0];
    s.open();
    s.receive({ topic: 'realtime:test-2222', event: 'phx_reply', ref: s.frames('phx_join')[0].ref, payload: { status: 'ok' } });
    await p;
    return s;
  })();

  const gotA = [], gotB = [];
  a.net.on('x', p => gotA.push(p.v));
  b.net.on('x', p => gotB.push(p.v));
  a.net.setPeer('ONLYINA1', 'n');
  sa.receive({ topic: 'realtime:test-1111', event: 'broadcast', payload: { type: 'broadcast', event: 'x', payload: { v: 1, _f: 'ONLYINA1', _n: 'n' } } });
  sb.receive({ topic: 'realtime:test-2222', event: 'broadcast', payload: { type: 'broadcast', event: 'x', payload: { v: 2, _f: 'ELSEWHER', _n: 'n' } } });
  assert.deepEqual(gotA, [1]);
  assert.deepEqual(gotB, [2], 'a peer lock on A does not filter B');
  assert.equal(a.net.stats.recv, 1);
  assert.equal(b.net.stats.recv, 1);

  a.net.destroy();
  assert.equal(b.net.status, 'joined');
  assert.equal(b.net.send('x', { v: 3 }), true);
  b.net.destroy();
});

test('a backed-up uplink drops a send instead of queueing it', async () => {
  const h = make();
  const sock = await joined(h);
  sock.bufferedAmount = 64 * 1024 + 1;
  assert.equal(h.net.send('in', { s: 'cast' }), false);
  assert.equal(h.net.stats.dropped, 1);
  assert.equal(sock.broadcasts('in').length, 0);
  sock.bufferedAmount = 64 * 1024;
  assert.equal(h.net.send('in', { s: 'cast' }), true);
  assert.equal(sock.broadcasts('in').length, 1);
  h.net.destroy();
});

test('send/recv rates are reported per full second', async () => {
  const h = make();
  const sock = await joined(h);
  h.net.setPeer('PEER0001', 'n');
  const base = h.net.stats.sent;
  for (let i = 0; i < 3; i++) h.net.send('in', { i });
  sock.receive(bcast('in', { _f: 'PEER0001', _n: 'n' }));
  sock.receive(bcast('in', { _f: 'PEER0001', _n: 'n' }));
  assert.equal(h.net.stats.recvRate, 0, 'nothing reported before a full second');
  h.clock.advance(1000);
  assert.equal(h.net.stats.recvRate, 2);
  assert.equal(h.net.stats.sentRate >= 3, true);
  assert.equal(h.net.stats.sent - base >= 3, true);
  h.clock.advance(1000);
  assert.equal(h.net.stats.recvRate, 0);
  h.net.destroy();
});

test('back from a long background: fresh socket; a short one keeps the old socket', async () => {
  const h = make();
  const sock = await joined(h);
  h.doc.setHidden(true);
  h.clock.advance(1000);
  h.doc.setHidden(false);
  assert.equal(h.sockets.length, 1, 'short absence');
  assert.equal(h.net.status, 'joined');

  h.doc.setHidden(true);
  h.clock.advance(3500);
  h.doc.setHidden(false);
  assert.equal(h.sockets.length, 2, 'long absence: new socket at once');
  assert.equal(sock.closed, true);
  assert.equal(h.net.status, 'reconnecting');
  h.sockets[1].open();
  okReply(h.sockets[1]);
  assert.equal(h.net.status, 'joined');

  // a socket the browser already killed is replaced even after a short absence
  h.sockets[1].readyState = 3;
  h.doc.setHidden(true);
  h.doc.setHidden(false);
  assert.equal(h.sockets.length, 3);

  // outside a room the listener does nothing
  h.net.close();
  h.doc.setHidden(true);
  h.clock.advance(5000);
  h.doc.setHidden(false);
  assert.equal(h.sockets.length, 3);
  h.net.destroy();
});

test('destroy() closes the room and leaves no listener and no pending timer', async () => {
  const h = make();
  assert.equal(h.doc.count(), 1);
  const sock = await joined(h);
  h.net.on('in', () => {});
  const seen = [];
  h.net.onStatus(s => seen.push(s));
  const waiter = h.net.connect('5555'); // in flight when destroyed
  waiter.catch(() => {});
  assert.ok(h.clock.pending() > 0);

  h.net.destroy();
  await assert.rejects(waiter, /closed/);
  assert.equal(h.clock.pending(), 0, 'every timer is gone');
  assert.equal(h.doc.count(), 0, 'visibility listener removed');
  assert.equal(h.net.status, 'closed');
  assert.equal(h.net.send('in', {}), false);
  await assert.rejects(h.net.connect(CODE), /destroyed/);
  assert.equal(h.sockets.at(-1).closed, true);
  assert.equal(sock.closed, true);
  h.clock.advance(120000);
  assert.equal(h.sockets.length, 2, 'nothing wakes up later');
  h.net.destroy(); // idempotent
  assert.equal(h.clock.pending(), 0);

  // an instance that never connected owns nothing either
  const idle = make();
  assert.equal(idle.clock.pending(), 0, 'idle client holds no timer');
  idle.net.destroy();
  assert.equal(idle.doc.count(), 0);
});

test('a throwing WebSocket constructor is treated as a failed attempt and retried', () => {
  let tries = 0;
  class Flaky {
    constructor() { tries++; if (tries === 1) throw new Error('blocked'); this.readyState = 0; this.sent = []; }
    send() {}
    close() {}
  }
  const h = make({ WebSocket: Flaky });
  h.net.connect(CODE).catch(() => {});
  assert.equal(h.net.status, 'reconnecting');
  h.clock.advance(500);
  assert.equal(tries, 2);
  h.net.destroy();
});

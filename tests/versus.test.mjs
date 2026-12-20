// Tests for the online duel: lobby state machine and host / guest netcode (CONTRACTS.md v7, section 18).
// No network and no clock: a loopback hub stands in for the realtime client (section 16) and the test advances its
// simulated clock together with the games, so every run is deterministic.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createSession, SESSION, PROTO } from '../src/games/versus/session.js';
import { createGame, meta, TUNING } from '../src/games/versus.js';
import { TEXT } from '../src/games/versus/text.js';
import { MENU_BTNS, BACK_BTN, KEYPAD, OVER_BTNS, LOST_BTN } from '../src/games/versus/layout.js';
import { emptyHand, makeHand, fakeCtx, fakeG, seededRng } from './helpers.mjs';

const DT = 1 / 60;
const NONE = emptyHand();
const mk = (pose) => makeHand({ present: true, x: 0.5, y: 0.5, pose, poseHeld: 1 });
const FIST = mk('fist');
const PALM = mk('palm');
const POINT = mk('point');
const THUMB = mk('thumb_up');

const pinchAt = (r) => makeHand({
  present: true, x: (r.x + r.w / 2) / 1280, y: (r.y + r.h / 2) / 720, pinch: true, pinchStart: true,
});
const keyRect = (k) => KEYPAD.find((x) => x.key === k);

// ---------------------------------------------------------------- the loopback hub

// A fake of the section 16 client. Messages go only between clients on the same code, are cloned (as JSON would),
// arrive `latency` simulated seconds later, honour setPeer like the real client (hello always passes), and can be
// dropped by `hub.drop(event, payload, sender)`. peerSilence is computed from the hub clock.
function createHub({ latency = 0 } = {}) {
  let now = 0;
  let seq = 0;
  let ids = 0;
  const clients = [];
  let queue = [];
  const hub = {
    latency, drop: null, blackhole: false, log: [],
    get now() { return now; },
    advance(dt) {
      now += dt;
      for (;;) {
        const due = queue.filter((m) => m.at <= now + 1e-9).sort((a, b) => a.at - b.at || a.seq - b.seq);
        if (!due.length) break;
        queue = queue.filter((m) => !due.includes(m));
        for (const m of due) m.run();
      }
    },
    client(o = {}) {
      const n = ++ids;
      const clientId = o.id || `CL${String(n).padStart(6, '0')}`;
      const pageNonce = `PN${String(n).padStart(4, '0')}`;
      let status = 'idle';
      let code = null;
      let peerId = null;
      let peerNonce = null;
      let lastPeerAt = null;
      const handlers = {};
      const statusFns = [];
      const codes = (o.codes || []).slice();
      let autoCode = 1000 + n * 111;
      const setStatus = (s) => { status = s; for (const f of statusFns.slice()) f(s); };
      const c = {
        configured: o.configured !== false,
        forced: null,
        stats: { rtt: null, rttAvg: null },
        clientId, pageNonce,
        get status() { return c.forced || status; },
        get code() { return code; },
        connect(cd) {
          if (o.failConnect) return Promise.reject(new Error('no network'));
          if (!/^\d{4}$/.test(cd)) return Promise.reject(new Error('bad room code'));
          code = cd; peerId = null; peerNonce = null; lastPeerAt = null;
          setStatus('joined');
          return Promise.resolve();
        },
        close() { const was = !!code; code = null; peerId = null; peerNonce = null; if (was) setStatus('closed'); },
        destroy() { c.close(); },
        send(ev, payload) {
          if (status !== 'joined') return false;
          const msg = { ...payload, _f: clientId, _n: pageNonce };
          const room = code;
          hub.log.push({ t: now, from: clientId, code: room, ev, payload: msg });
          if (hub.blackhole || (hub.drop && hub.drop(ev, msg, c))) return true;
          for (const other of clients) {
            if (other === c) continue;
            queue.push({ at: now + latency, seq: ++seq, run: () => other._deliver(room, ev, JSON.parse(JSON.stringify(msg))) });
          }
          return true;
        },
        _deliver(room, ev, p) {
          if (status !== 'joined' || code !== room) return;
          const fromPeer = !peerId || (p._f === peerId && (!peerNonce || p._n === peerNonce));
          if (!fromPeer && ev !== 'hello') return;
          if (fromPeer) lastPeerAt = now;
          for (const fn of (handlers[ev] || []).slice()) fn(p);
        },
        on(ev, fn) {
          (handlers[ev] = handlers[ev] || []).push(fn);
          return () => { const l = handlers[ev]; const i = l.indexOf(fn); if (i >= 0) l.splice(i, 1); };
        },
        onStatus(fn) { statusFns.push(fn); return () => { const i = statusFns.indexOf(fn); if (i >= 0) statusFns.splice(i, 1); }; },
        setPeer(id, nonce) { peerId = id || null; peerNonce = (peerId && nonce) || null; if (peerId) lastPeerAt = now; },
        peer() { return peerId; },
        isForMe(p) { return !!p && p.to === clientId && (p.tn == null || p.tn === pageNonce); },
        peerSilence() { return lastPeerAt === null ? Infinity : now - lastPeerAt; },
        newCode() { return codes.length ? codes.shift() : String(autoCode++); },
        isCode(s) { return typeof s === 'string' && /^\d{4}$/.test(s); },
        handlerCount() { return Object.values(handlers).reduce((a, l) => a + l.length, 0); },
      };
      clients.push(c);
      return c;
    },
  };
  return hub;
}

// ---------------------------------------------------------------- worlds: hub + games, driven in lockstep

function recView() {
  const v = {
    events: [], resets: 0, releases: 0, updates: 0, last: null, draws: 0,
    reset() { v.resets += 1; },
    release() { v.releases += 1; },
    event(type, data) { v.events.push({ type, data }); },
    update(dt, info) { v.updates += 1; v.last = info; },
    draw() { v.draws += 1; },
  };
  return v;
}

function makeWorld({ latency = 0, real = false } = {}) {
  const hub = createHub({ latency });
  const players = [];
  const w = {
    hub, players, n: 0,
    add(netOpts = {}) {
      const net = hub.client(netOpts);
      const ctx = fakeCtx();
      if (!netOpts.noNet) ctx.net = net;
      let view = null;
      let game;
      if (real) game = createGame(ctx);
      else { view = recView(); game = createSession(ctx, view); game.start(); }
      const pl = { net, ctx, game, view, hand: NONE, script: null };
      players.push(pl);
      return pl;
    },
    async tick(dt = DT) {
      hub.advance(dt);
      for (let i = 0; i < 4; i++) await null;   // let connect() promises settle
      for (const p of players) p.game.update(dt, p.script ? p.script(p) : p.hand);
      w.n += 1;
    },
    async run(seconds) { for (let i = 0, n = Math.round(seconds * 60); i < n; i++) await w.tick(); },
    async until(pred, max = 30, what = 'condition') {
      for (let i = 0, n = Math.round(max * 60); i < n; i++) {
        if (pred()) return i * DT;
        await w.tick();
      }
      if (pred()) return max;
      throw new Error(`not reached in ${max}s: ${what}; ${players.map((p) => JSON.stringify(p.game.state)).join(' | ')}`);
    },
    async pinch(pl, rect) {
      const prev = pl.hand;
      const sc = pl.script;
      pl.hand = pinchAt(rect);
      pl.script = null;
      await w.tick();
      pl.hand = prev;
      pl.script = sc;
    },
  };
  return w;
}

const phaseOf = (pl) => pl.game.state.phase;
const infoOf = (pl) => pl.game.info;

async function createRoom(w, host) {
  await w.pinch(host, MENU_BTNS.create);
  await w.until(() => phaseOf(host) === 'waiting', 5, 'host waiting');
}

async function typeCode(w, guest, digits) {
  await w.pinch(guest, MENU_BTNS.join);
  for (const d of digits) await w.pinch(guest, keyRect(d));
}

// Host + guest paired and both in 'ready'.
async function pairUp(opts = {}) {
  const w = makeWorld(opts);
  const A = w.add({ codes: ['4321'] });
  const B = w.add();
  await createRoom(w, A);
  await typeCode(w, B, '4321');
  await w.until(() => phaseOf(A) === 'ready' && phaseOf(B) === 'ready', 5, 'paired');
  return { w, A, B };
}

async function pairToFight(opts = {}) {
  const p = await pairUp(opts);
  await p.w.until(() => phaseOf(p.A) === 'fight' && phaseOf(p.B) === 'fight', 8, 'both fighting');
  return p;
}

function withTuning(patch, fn) {
  const saved = {};
  for (const k of Object.keys(patch)) saved[k] = TUNING[k];
  Object.assign(TUNING, patch);
  const restore = () => Object.assign(TUNING, saved);
  return fn().then((r) => { restore(); return r; }, (e) => { restore(); throw e; });
}

// Scripts: the host gathers three charges and casts; the guest throws one spark early and then idles.
const hostAggressor = (p) => {
  const d = p.game.info.duel;
  if (phaseOf(p) !== 'fight' || !d) return NONE;
  return d.f[0].charge >= 3 ? POINT : FIST;
};
const guestSpark = (p) => {
  const d = p.game.info.duel;
  if (phaseOf(p) !== 'fight' || !d) return NONE;
  return d.t > 1 && d.t < 1.5 ? POINT : NONE;
};

const stripMine = ({ type, data }) => {
  const { mine, ...rest } = data;
  return { type, ...rest };
};

// ---------------------------------------------------------------- offline

test('no ctx.net: offline message, only exit works', async () => {
  const w = makeWorld();
  const A = w.add({ noNet: true });
  assert.equal(phaseOf(A), 'menu');
  assert.equal(infoOf(A).error, 'offline');
  assert.equal(infoOf(A).offline, true);
  await w.pinch(A, MENU_BTNS.create);
  await w.pinch(A, MENU_BTNS.join);
  await w.pinch(A, MENU_BTNS.help);
  assert.equal(phaseOf(A), 'menu');
  assert.equal(A.ctx.log.exits, 0);
  await w.pinch(A, OVER_BTNS.exit);
  assert.equal(A.ctx.log.exits, 1);
});

test('net not configured: same as no net', async () => {
  const w = makeWorld();
  const A = w.add({ configured: false });
  assert.equal(infoOf(A).error, 'offline');
  await w.pinch(A, MENU_BTNS.create);
  assert.equal(phaseOf(A), 'menu');
  assert.equal(A.net.status, 'idle');
});

test('a connection that fails goes back to the menu with offline (and the menu works again)', async () => {
  const w = makeWorld();
  const A = w.add({ failConnect: true, codes: ['1111'] });
  await w.pinch(A, MENU_BTNS.create);
  await w.until(() => phaseOf(A) === 'menu', 3, 'back to the menu');
  assert.equal(infoOf(A).error, 'offline');
  assert.equal(infoOf(A).offline, false);
  assert.equal(A.net.handlerCount(), 0);
});

test('the game module follows the interface and meta', async () => {
  assert.deepEqual(meta, { id: 'versus', title: 'Duelo Online', icon: 'icon_versus' });
  assert.equal(typeof TUNING, 'object');
  const game = createGame(fakeCtx());
  for (const fn of ['start', 'update', 'draw', 'stop']) assert.equal(typeof game[fn], 'function', fn);
  JSON.stringify(game.state);
  assert.equal(game.state.phase, 'menu');
});

// ---------------------------------------------------------------- creating a room

test('create: a 4-digit code, probe wait, then waiting', async () => {
  const w = makeWorld();
  const A = w.add({ codes: ['0427'] });
  await w.pinch(A, MENU_BTNS.create);
  assert.equal(phaseOf(A), 'creating');
  assert.equal(A.game.state.role, 'host');
  const t0 = w.hub.now;
  await w.until(() => phaseOf(A) === 'waiting', 5, 'waiting');
  const took = w.hub.now - t0;
  assert.ok(took >= SESSION.probeTime - 0.05 && took <= SESSION.probeTime + 0.2, `probe wait ${took}`);
  assert.equal(infoOf(A).code, '0427');
  assert.match(infoOf(A).code, /^\d{4}$/);
  assert.ok(w.hub.log.some((m) => m.ev === 'probe' && m.code === '0427'));
  assert.equal(A.net.code, '0427');
  // Voltar from waiting closes the room
  await w.pinch(A, BACK_BTN);
  assert.equal(phaseOf(A), 'menu');
  assert.equal(A.net.status, 'closed');
  assert.equal(A.net.handlerCount(), 0);
});

test('a taken code is skipped: the second host gets another one', async () => {
  const w = makeWorld();
  const A = w.add({ codes: ['1234'] });
  const B = w.add({ codes: ['1234', '5678'] });
  await createRoom(w, A);
  await w.pinch(B, MENU_BTNS.create);
  await w.until(() => phaseOf(B) === 'waiting', 8, 'B waiting');
  assert.equal(infoOf(A).code, '1234');
  assert.equal(infoOf(B).code, '5678');
  assert.ok(w.hub.log.some((m) => m.ev === 'taken'));
  assert.equal(phaseOf(A), 'waiting');
});

test('five taken codes in a row: busy', async () => {
  const w = makeWorld();
  const A = w.add({ codes: ['1234'] });
  const B = w.add({ codes: ['1234', '1234', '1234', '1234', '1234', '9999'] });
  await createRoom(w, A);
  await w.pinch(B, MENU_BTNS.create);
  await w.until(() => phaseOf(B) === 'menu', 15, 'B gives up');
  assert.equal(infoOf(B).error, 'busy');
  assert.equal(B.net.status, 'closed');
  assert.equal(B.net.handlerCount(), 0);
  assert.equal(w.hub.log.filter((m) => m.ev === 'probe' && m.from === B.net.clientId).length >= 5, true);
});

test('two hosts creating the same code at once: exactly one keeps it', async () => {
  const w = makeWorld();
  const A = w.add({ codes: ['2222', '3333'] });
  const B = w.add({ codes: ['2222', '3333'] });
  A.hand = pinchAt(MENU_BTNS.create);
  B.hand = pinchAt(MENU_BTNS.create);
  await w.tick();
  A.hand = NONE;
  B.hand = NONE;
  await w.until(() => phaseOf(A) === 'waiting' && phaseOf(B) === 'waiting', 8, 'both waiting');
  assert.notEqual(infoOf(A).code, infoOf(B).code);
});

// ---------------------------------------------------------------- joining a room

test('join: a wrong code ends in noRoom after the welcome wait', async () => {
  const w = makeWorld();
  const B = w.add();
  await typeCode(w, B, '9999');
  assert.ok(['joining'].includes(phaseOf(B)));
  const t0 = w.hub.now;
  await w.until(() => phaseOf(B) === 'menu', 12, 'noRoom');
  assert.equal(infoOf(B).error, 'noRoom');
  const took = w.hub.now - t0;
  assert.ok(took >= SESSION.welcomeWait - 0.2 && took <= SESSION.welcomeWait + 0.5, `waited ${took}`);
  assert.ok(w.hub.log.filter((m) => m.ev === 'hello').length >= 4, 'hello is repeated');
  assert.equal(B.net.status, 'closed');
  assert.equal(B.net.handlerCount(), 0);
});

test('join by keypad pinches, with del, then auto-connect at four digits', async () => {
  const w = makeWorld();
  const A = w.add({ codes: ['3456'] });
  const B = w.add();
  await createRoom(w, A);
  await w.pinch(B, MENU_BTNS.join);
  assert.equal(phaseOf(B), 'join');
  const seen = [];
  for (const k of ['3', '4', '9', 'del', 'del', '4', '5']) {
    await w.pinch(B, keyRect(k));
    seen.push(infoOf(B).typed);
  }
  assert.deepEqual(seen, ['3', '34', '349', '34', '3', '34', '345']);
  assert.equal(phaseOf(B), 'join');
  await w.pinch(B, keyRect('6'));
  assert.equal(infoOf(B).typed, '3456');
  assert.equal(phaseOf(B), 'joining');
  assert.ok(B.ctx.log.sfx.includes('click'));
  await w.until(() => phaseOf(B) === 'ready', 5, 'welcomed');
  assert.equal(B.game.state.role, 'guest');
  assert.equal(B.net.peer(), A.net.clientId);
  assert.equal(A.net.peer(), B.net.clientId);
});

test('Voltar on the join screen and while joining', async () => {
  const w = makeWorld();
  const B = w.add();
  await w.pinch(B, MENU_BTNS.join);
  await w.pinch(B, BACK_BTN);
  assert.equal(phaseOf(B), 'menu');
  await typeCode(w, B, '7777');
  assert.equal(phaseOf(B), 'joining');
  await w.pinch(B, BACK_BTN);
  assert.equal(phaseOf(B), 'menu');
  assert.equal(B.net.status, 'closed');
  assert.equal(B.net.handlerCount(), 0);
  assert.equal(infoOf(B).typed, '');
});

test('help opens from the menu and a pinch closes it', async () => {
  const w = makeWorld();
  const A = w.add();
  await w.pinch(A, MENU_BTNS.help);
  assert.equal(phaseOf(A), 'help');
  await w.pinch(A, MENU_BTNS.create);
  assert.equal(phaseOf(A), 'menu');
});

// ---------------------------------------------------------------- pairing

test('pairing: countdown, then the fight starts on both sides', async () => {
  const { w, A, B } = await pairUp({ latency: 0.03 });
  assert.equal(infoOf(A).role, 'host');
  assert.equal(infoOf(B).role, 'guest');
  assert.equal(infoOf(A).me, 0);
  assert.equal(infoOf(B).me, 1);
  assert.equal(infoOf(A).match, 1);
  await w.until(() => infoOf(B).match === 1, 2, 'guest got go');
  assert.ok(infoOf(A).countdown > 2.5 && infoOf(A).countdown <= 3);
  assert.ok(w.hub.log.some((m) => m.ev === 'go' && m.payload.n === 1));
  assert.ok(w.hub.log.some((m) => m.ev === 'welcome' && m.payload.v === PROTO));
  const t0 = w.hub.now;
  await w.until(() => phaseOf(A) === 'fight', 6, 'host fights');
  const took = w.hub.now - t0;
  assert.ok(took > 2 && took < 3.2, `countdown ${took}`);
  await w.until(() => phaseOf(B) === 'fight', 2, 'guest fights');
  assert.ok(infoOf(A).duel && infoOf(B).duel);
  assert.equal(infoOf(A).countdown, 0);
});

test('a third player gets full and the pair is not disturbed', async () => {
  const { w, A, B } = await pairToFight();
  const C = w.add();
  await typeCode(w, C, '4321');
  await w.until(() => phaseOf(C) === 'menu', 5, 'C refused');
  assert.equal(infoOf(C).error, 'full');
  assert.equal(C.net.status, 'closed');
  await w.run(1);
  assert.equal(phaseOf(A), 'fight');
  assert.equal(phaseOf(B), 'fight');
});

test('a hello that repeats from the paired guest is welcomed again, not refused', async () => {
  const { w, A } = await pairUp();
  const before = w.hub.log.filter((m) => m.ev === 'welcome').length;
  const guestId = A.net.peer();
  const B = w.players[1];
  B.net.send('hello', { v: PROTO });
  await w.run(0.2);
  assert.equal(w.hub.log.filter((m) => m.ev === 'welcome').length, before + 1);
  assert.equal(w.hub.log.filter((m) => m.ev === 'full').length, 0);
  assert.equal(A.net.peer(), guestId);
});

test('version mismatch: the host answers ver and shows it; a guest shows it on a foreign welcome or ver', async () => {
  // 1) a raw guest speaking another protocol hits a waiting host
  const w = makeWorld();
  const A = w.add({ codes: ['1111'] });
  await createRoom(w, A);
  const R = w.hub.client();
  await R.connect('1111');
  const got = [];
  R.on('ver', (p) => got.push(p));
  R.on('welcome', (p) => got.push(p));
  R.send('hello', { v: PROTO + 1 });
  await w.run(0.3);
  assert.equal(got.length, 1);
  assert.ok(R.isForMe(got[0]));
  assert.equal(phaseOf(A), 'waiting');
  assert.equal(infoOf(A).error, 'version');
  assert.equal(A.net.peer(), null);
  // 2) a real guest meets a host that welcomes with another PROTO
  const B = w.add();
  const H = w.hub.client();
  await H.connect('2222');
  H.on('hello', (p) => H.send('welcome', { v: PROTO + 1, to: p._f, tn: p._n }));
  await typeCode(w, B, '2222');
  await w.until(() => phaseOf(B) === 'menu', 4, 'B leaves');
  assert.equal(infoOf(B).error, 'version');
  // 3) ... or answers ver
  const C = w.add();
  const H2 = w.hub.client();
  await H2.connect('3333');
  H2.on('hello', (p) => H2.send('ver', { to: p._f, tn: p._n }));
  await typeCode(w, C, '3333');
  await w.until(() => phaseOf(C) === 'menu', 4, 'C leaves');
  assert.equal(infoOf(C).error, 'version');
});

test('a welcome or full addressed to somebody else is ignored', async () => {
  const w = makeWorld();
  const B = w.add();
  const H = w.hub.client();
  await H.connect('5555');
  H.on('hello', () => { H.send('full', { to: 'SOMEONE1', tn: 'XXXX' }); });
  await typeCode(w, B, '5555');
  await w.run(2);
  assert.equal(phaseOf(B), 'joining');
});

// ---------------------------------------------------------------- the fight

async function playToEnd(w, A, B, max = 90) {
  A.script = hostAggressor;
  B.script = guestSpark;
  await w.until(() => phaseOf(A) === 'over' && phaseOf(B) === 'over', max, 'both over');
  A.script = null;
  B.script = null;
  await w.run(1.5);
}

test('a full fight where the host wins: opposite results, same final HP on both sides', async () => {
  const { w, A, B } = await pairToFight({ latency: 0.04 });
  const hist = [];
  const key = (d) => `${d.f[0].hp},${d.f[1].hp},${d.f[0].charge},${d.f[1].charge}`;
  let worst = 0;
  A.script = hostAggressor;
  B.script = guestSpark;
  const wasFight = (pl) => phaseOf(pl) === 'fight';
  for (let i = 0; i < 90 * 60 && !(phaseOf(A) === 'over' && phaseOf(B) === 'over'); i++) {
    await w.tick();
    const dA = infoOf(A).duel;
    const dB = infoOf(B).duel;
    hist.push({ t: w.hub.now, k: key(dA) });
    if (wasFight(A) && wasFight(B) && dB) {
      // the guest's picture is always one the host had within the last latency + snapshot period + a frame
      const recent = hist.filter((h) => h.t >= w.hub.now - 0.35).map((h) => h.k);
      if (!recent.includes(key(dB))) worst += 1;
    }
  }
  assert.equal(worst, 0, 'the guest never shows a state the host did not have recently');
  A.script = null;
  B.script = null;
  await w.run(1.5);
  assert.equal(phaseOf(A), 'over');
  assert.equal(phaseOf(B), 'over');
  assert.equal(infoOf(A).result, 'win');
  assert.equal(infoOf(B).result, 'lose');
  assert.equal(A.game.state.result, 'win');
  const dA = infoOf(A).duel;
  const dB = infoOf(B).duel;
  assert.equal(dA.over, true);
  assert.equal(dB.over, true);
  assert.equal(dA.winner, 0);
  assert.equal(dB.winner, 0);
  for (let i = 0; i < 2; i++) {
    assert.equal(dB.f[i].hp, dA.f[i].hp, `hp of fighter ${i}`);
    assert.equal(dB.f[i].charge, dA.f[i].charge, `charge of fighter ${i}`);
  }
  assert.equal(dA.f[1].hp, 0);
  assert.ok(dA.f[0].hp > 0);
});

test('every rules event reaches the guest view exactly once, even with 30% of the snaps dropped', async () => {
  const rng = seededRng(7);
  const { w, A, B } = await pairToFight({ latency: 0.03, real: false });
  let dropped = 0;
  w.hub.drop = (ev) => { const d = ev === 'snap' && rng() < 0.3; if (d) dropped += 1; return d; };
  await playToEnd(w, A, B);
  const host = A.view.events.map(stripMine);
  const guest = B.view.events.map(stripMine);
  assert.ok(host.length > 20, `a fight with events (${host.length})`);
  assert.deepEqual(guest, host);
  for (const e of A.view.events) assert.equal(e.data.mine, e.data.p === 0);
  for (const e of B.view.events) assert.equal(e.data.mine, e.data.p === 1);
  assert.equal(host[host.length - 1].type, 'over');
  assert.equal(infoOf(B).result, 'lose');
  const sent = w.hub.log.filter((m) => m.ev === 'snap').length;
  assert.ok(sent > 100 && dropped > sent * 0.2, `sent ${sent}, dropped ${dropped}`);
});

test('a snap with an old k or another match is ignored', async () => {
  const { w, A, B } = await pairToFight();
  await w.run(1);
  const t = infoOf(B).duel.t;
  // forge a stale snap from the host's identity through the hub
  const forged = { n: 1, k: 1, s: infoOf(A).duel, ev: [], d: 0 };
  B.net._deliver(B.net.code, 'snap', { ...forged, _f: A.net.clientId, _n: A.net.pageNonce });
  B.net._deliver(B.net.code, 'snap', { ...forged, k: 99999, n: 0, _f: A.net.clientId, _n: A.net.pageNonce });
  B.game.update(DT, NONE);
  assert.ok(infoOf(B).duel.t >= t, 'time never goes back');
  assert.equal(infoOf(B).match, 1);
});

test('the guest advances its timers between snaps and never below zero', async () => {
  const { w, A, B } = await pairToFight({ latency: 0.02 });
  B.script = null;
  A.script = hostAggressor;
  await w.until(() => infoOf(B).duel.f[0].act === 'windup' || infoOf(B).duel.f[0].act === 'recover', 40, 'a lock');
  w.hub.blackhole = true;                // no snap reaches the guest from now on, no silence yet
  const t0 = infoOf(B).duel.t;
  const a0 = infoOf(B).duel.f[0].actT;
  await w.run(0.2);
  assert.ok(infoOf(B).duel.t > t0 + 0.15);
  assert.ok(infoOf(B).duel.f[0].actT < a0 || a0 === 0);
  await w.run(2);
  const d = infoOf(B).duel;
  assert.ok(d.f.every((f) => f.actT >= 0 && f.wardFor >= 0));
  assert.ok(d.shots.every((s) => s.left >= 0));
});

test('a guest that never heard the go starts the match from the first snap', async () => {
  const w = makeWorld({ latency: 0.02 });
  const A = w.add({ codes: ['6543'] });
  const B = w.add();
  w.hub.drop = (ev) => ev === 'go';
  await createRoom(w, A);
  await typeCode(w, B, '6543');
  await w.until(() => phaseOf(A) === 'fight' && phaseOf(B) === 'fight', 10, 'both fight without any go');
  assert.equal(infoOf(B).match, 1);
  await w.run(0.5);
  assert.ok(infoOf(B).duel.t > 0);
});

test('host input delay grows with rtt and is capped at 200 ms', async () => {
  const { w, A } = await pairUp();
  const lastD = async () => {
    await w.run(0.4);
    const snaps = w.hub.log.filter((m) => m.ev === 'snap' && m.from === A.net.clientId);
    return snaps[snaps.length - 1].payload.d;
  };
  assert.equal(await lastD(), 0, 'unknown rtt: no delay');
  A.net.stats.rttAvg = 100;
  assert.equal(await lastD(), 50);
  assert.equal(infoOf(A).delay, 50);
  A.net.stats.rttAvg = 300;
  assert.equal(await lastD(), 150);
  A.net.stats.rttAvg = 1000;
  assert.equal(await lastD(), 200);
  assert.equal(infoOf(A).rtt, 1000);
  A.net.stats.rttAvg = 40;
  assert.equal(await lastD(), 20);
});

test('the host applies its own sign d ms late', async () => {
  async function signLag(rtt) {
    const { w, A } = await pairUp();
    A.net.stats.rttAvg = rtt;
    A.script = (p) => (phaseOf(p) === 'fight' ? FIST : NONE);
    await w.until(() => phaseOf(A) === 'fight', 6, 'fight');
    const t0 = w.hub.now;
    await w.until(() => infoOf(A).duel.f[0].sign === 'gather', 3, 'gather applied');
    return w.hub.now - t0;
  }
  const plain = await signLag(null);
  const slow = await signLag(300);   // d = 150 ms
  const extra = slow - plain;
  assert.ok(extra > 0.1 && extra < 0.2, `extra lag ${extra}`);
});

test('the guest sends in on change and as a keepalive, and the host ignores an older q', async () => {
  const w = makeWorld();
  const A = w.add({ codes: ['8080'] });
  await createRoom(w, A);
  const R = w.hub.client();
  await R.connect('8080');
  R.on('welcome', (p) => { if (R.isForMe(p)) R.setPeer(p._f, p._n); });
  R.send('hello', { v: PROTO });
  await w.until(() => phaseOf(A) === 'ready', 3, 'raw guest paired');
  R.send('in', { s: 'ward', q: 5 });
  R.send('in', { s: 'none', q: 3 });   // older: ignored
  await w.until(() => phaseOf(A) === 'fight', 6, 'fight');
  await w.run(0.2);
  assert.equal(infoOf(A).duel.f[1].sign, 'ward');
  R.send('in', { s: 'mend', q: 6 });
  R.send('in', { s: 'bogus', q: 7 });  // not a sign: ignored
  await w.run(0.2);
  assert.equal(infoOf(A).duel.f[1].sign, 'mend');

  // a real guest: a change is sent at once, an unchanged sign is repeated about once a second
  const { w: w2, A: A2, B: B2 } = await pairToFight();
  B2.script = (p) => (phaseOf(p) === 'fight' ? FIST : NONE);
  await w2.run(0.5);
  const mine = () => w2.hub.log.filter((m) => m.ev === 'in' && m.from === B2.net.clientId);
  const gathered = mine().filter((m) => m.payload.s === 'gather');
  assert.ok(gathered.length >= 1);
  const before = mine().length;
  await w2.run(3.1);
  const added = mine().slice(before);
  assert.ok(added.length >= 3 && added.length <= 4, `keepalives ${added.length}`);
  assert.ok(added.every((m) => m.payload.s === 'gather' && m.payload.q === gathered[0].payload.q));
  assert.equal(infoOf(A2).duel.f[1].sign, 'gather');
});

test('both sides run a sign tracker on their own hand', async () => {
  const { w, A, B } = await pairToFight();
  A.hand = PALM;
  B.hand = THUMB;
  await w.run(0.5);
  assert.equal(infoOf(A).mySign, 'ward');
  assert.equal(infoOf(B).mySign, 'mend');
  assert.equal(infoOf(A).myRead, 'ward');
  assert.ok(infoOf(B).myReadTime > 0.3);
  A.hand = NONE;
  B.hand = NONE;
  await w.run(0.5);
  assert.equal(infoOf(A).mySign, 'none');
});

// ---------------------------------------------------------------- rematch

test('rematch needs both players and the host starts match 2', async () => {
  await withTuning({ matchTime: 2 }, async () => {
    const { w, A, B } = await pairToFight();
    await w.until(() => phaseOf(A) === 'over' && phaseOf(B) === 'over', 10, 'both over');
    assert.equal(infoOf(A).result, 'draw');
    assert.equal(infoOf(B).result, 'draw');
    // inside the guard a pinch does nothing
    await w.pinch(B, OVER_BTNS.again);
    assert.equal(infoOf(B).wantAgain, false);
    await w.until(() => infoOf(B).overTime > SESSION.endGuard + 0.05, 2, 'guard over');
    await w.pinch(B, OVER_BTNS.again);
    assert.equal(infoOf(B).wantAgain, true);
    await w.run(3);
    assert.equal(phaseOf(A), 'over');
    assert.equal(phaseOf(B), 'over');
    assert.equal(infoOf(A).peerWantsAgain, true);
    assert.equal(infoOf(B).wantAgain, true);
    assert.ok(w.hub.log.filter((m) => m.ev === 'again' && m.from === B.net.clientId).length >= 3, 'again is repeated');
    await w.pinch(A, OVER_BTNS.again);
    await w.until(() => phaseOf(A) === 'ready' && phaseOf(B) === 'ready', 3, 'match 2 starts');
    assert.equal(infoOf(A).match, 2);
    assert.equal(infoOf(B).match, 2);
    assert.equal(infoOf(B).wantAgain, false);
    assert.equal(infoOf(B).result, null);
    assert.ok(w.hub.log.some((m) => m.ev === 'go' && m.payload.n === 2));
    const againCount = w.hub.log.filter((m) => m.ev === 'again').length;
    await w.until(() => phaseOf(A) === 'fight' && phaseOf(B) === 'fight', 8, 'match 2 fights');
    assert.equal(infoOf(B).duel.t < 1, true, 'a fresh duel');
    await w.run(0.5);
    assert.equal(w.hub.log.filter((m) => m.ev === 'again').length, againCount, 'again stops once the match restarted');
    await w.until(() => phaseOf(A) === 'over' && phaseOf(B) === 'over', 10, 'match 2 ends');
    assert.equal(infoOf(A).match, 2);
  });
});

test('the guest asking again first is not enough either, and pinching exit leaves with a bye', async () => {
  await withTuning({ matchTime: 1 }, async () => {
    const { w, A, B } = await pairToFight();
    await w.until(() => phaseOf(A) === 'over' && phaseOf(B) === 'over', 10, 'both over');
    await w.run(0.7);
    await w.pinch(A, OVER_BTNS.again);
    await w.run(2);
    assert.equal(phaseOf(A), 'over');
    assert.equal(infoOf(B).peerWantsAgain, true);
    await w.pinch(B, OVER_BTNS.exit);
    assert.equal(B.ctx.log.exits, 1);
    assert.equal(B.net.status, 'closed');
    await w.until(() => phaseOf(A) === 'lost', 2, 'host learns');
    assert.equal(infoOf(A).error, 'peerLeft');
  });
});

// ---------------------------------------------------------------- leaving and losing

test('a bye from the peer: lost with peerLeft, on both sides', async () => {
  for (const leaver of ['guest', 'host']) {
    const { w, A, B } = await pairToFight({ latency: 0.02 });
    const [gone, stays] = leaver === 'guest' ? [B, A] : [A, B];
    gone.game.stop();
    assert.equal(gone.net.status, 'closed');
    await w.until(() => phaseOf(stays) === 'lost', 2, 'peer leaves');
    assert.equal(infoOf(stays).error, 'peerLeft');
    assert.equal(stays.net.status, 'closed');
    assert.equal(stays.net.handlerCount(), 0);
    assert.equal(infoOf(stays).duel, null);
    await w.pinch(stays, LOST_BTN);
    assert.equal(phaseOf(stays), 'menu');
    assert.equal(infoOf(stays).error, null);
  }
});

test('silence longer than lostAfter: lost with the lost message, on both sides', async () => {
  const { w, A, B } = await pairToFight();
  await w.run(1);
  w.hub.blackhole = true;
  // the host hears the guest once a second (its keepalive), so its silence may already be up to a second old
  await w.run(SESSION.lostAfter - 1.5);
  assert.equal(phaseOf(A), 'fight');
  assert.equal(phaseOf(B), 'fight');
  assert.ok(infoOf(A).peerSilence > 3);
  await w.run(2.5);
  assert.equal(phaseOf(A), 'lost');
  assert.equal(phaseOf(B), 'lost');
  assert.equal(infoOf(A).error, 'lost');
  assert.equal(infoOf(B).error, 'lost');
  assert.equal(A.net.status, 'closed');
});

test('while the socket is reconnecting the fight goes on, only the lost timer decides', async () => {
  const { w, A, B } = await pairToFight();
  A.net.forced = 'reconnecting';
  B.net.forced = 'reconnecting';
  await w.run(3);
  assert.equal(phaseOf(A), 'fight');
  assert.equal(phaseOf(B), 'fight');
  A.net.forced = 'closed';
  await w.run(0.1);
  assert.equal(phaseOf(A), 'lost');
});

test('stop() closes the room, says bye, and a later start() works', async () => {
  const w = makeWorld();
  const A = w.add({ codes: ['1234', '2345'] });
  await createRoom(w, A);
  assert.ok(A.net.handlerCount() > 0);
  A.game.stop();
  assert.equal(A.net.status, 'closed');
  assert.equal(A.net.code, null);
  assert.equal(A.net.handlerCount(), 0);
  assert.equal(phaseOf(A), 'menu');
  A.game.stop();                         // twice is fine
  A.game.start();
  A.game.start();                        // twice is fine
  assert.equal(phaseOf(A), 'menu');
  await createRoom(w, A);
  assert.equal(infoOf(A).code, '2345');
  assert.equal(A.view.releases, 2);

  // stop while paired: the peer is told
  const { w: w2, A: A2, B: B2 } = await pairToFight();
  A2.game.stop();
  assert.ok(w2.hub.log.some((m) => m.ev === 'bye' && m.from === A2.net.clientId));
  A2.game.start();
  assert.equal(phaseOf(A2), 'menu');
  await w2.pinch(A2, MENU_BTNS.create);
  await w2.until(() => phaseOf(B2) === 'lost', 2, 'guest lost');
  assert.ok(['creating', 'waiting'].includes(phaseOf(A2)));
});

test('robustness: missing hands, odd dt, drawing every phase, stop at any moment', async () => {
  const g = fakeG();
  for (const k of [0, 3, 40, 80, 100, 130, 150, 190, 300, 420, 500]) {
    const w = makeWorld({ latency: 0.02, real: true });
    const A = w.add({ codes: ['4321'] });
    const B = w.add();
    const keys = ['4', '3', '2', '1'];
    A.script = () => (w.n === 2 ? pinchAt(MENU_BTNS.create) : NONE);
    B.script = () => {
      if (w.n === 130) return pinchAt(MENU_BTNS.join);
      const i = [140, 145, 150, 155].indexOf(w.n);
      return i >= 0 ? pinchAt(keyRect(keys[i])) : NONE;
    };
    for (let i = 0; i < k; i++) {
      await w.tick();
      for (const p of w.players) p.game.draw(g);
    }
    for (const p of w.players) {
      p.game.update(DT, undefined);
      p.game.update(DT, null);
      p.game.update(NaN, NONE);
      p.game.update(-1, NONE);
      p.game.update(0, NONE);
      p.game.draw(g);
      p.game.stop();
      p.game.stop();
      assert.equal(p.net.status === 'joined', false);
      assert.equal(p.net.handlerCount(), 0);
      p.game.draw(g);
      JSON.stringify(p.game.state);
    }
  }
});

test('drawing works in every phase (the real view)', async () => {
  await withTuning({ matchTime: 2 }, async () => {
    const g = fakeG();
    const w = makeWorld({ latency: 0.02, real: true });
    const A = w.add({ codes: ['4321'] });
    const B = w.add();
    const seen = new Set();
    const look = async (n) => {
      for (let i = 0; i < n; i++) {
        await w.tick();
        for (const p of w.players) { seen.add(phaseOf(p)); p.game.draw(g); }
      }
    };
    A.script = null;
    B.script = null;
    await w.pinch(B, MENU_BTNS.help);
    await look(2);
    await w.pinch(B, MENU_BTNS.create);   // closes the help
    await look(2);
    await w.pinch(A, MENU_BTNS.create);
    await look(2);
    while (phaseOf(A) !== 'waiting') await look(1);
    await w.pinch(B, MENU_BTNS.join);
    await look(2);
    for (const d of '4321') { await w.pinch(B, keyRect(d)); await look(1); }
    while (phaseOf(A) !== 'fight' || phaseOf(B) !== 'fight') await look(1);
    A.script = hostAggressor;
    B.script = guestSpark;
    while (phaseOf(A) !== 'over' || phaseOf(B) !== 'over') await look(1);
    await look(40);
    A.game.stop();
    await look(10);
    for (const ph of ['menu', 'help', 'creating', 'waiting', 'join', 'joining', 'ready', 'fight', 'over', 'lost']) {
      assert.ok(seen.has(ph), `phase ${ph} was drawn`);
    }
  });
});

// ---------------------------------------------------------------- source hygiene

test('error keys are TEXT keys', () => {
  for (const k of ['offline', 'busy', 'full', 'version', 'noRoom', 'lost', 'peerLeft']) {
    assert.equal(typeof TEXT.errors[k], 'string', k);
  }
});

test('the session files hold no clock, timer or randomness', () => {
  const banned = ['Math.random', 'Date.now', 'performance.now', 'setTimeout', 'setInterval'];
  for (const f of ['../src/games/versus.js', '../src/games/versus/session.js']) {
    const src = readFileSync(new URL(f, import.meta.url), 'utf8');
    for (const b of banned) assert.equal(src.includes(b), false, `${f} contains ${b}`);
  }
});

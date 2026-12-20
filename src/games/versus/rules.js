// Duelo Online: the RULES of a two-player spell duel. Pure and deterministic: no rng, no clock, no DOM, no network.
// Contract: CONTRACTS.md v7, section 17. It is the PLAYER side of src/games/spell.js made symmetric: two fighters,
// each with the same gather / cast / ward / coffee rules, and nobody else (no printer).
//
// FRAME ORDER inside step(dt, signA, signB). Both fighters go through every phase together, so nothing depends on
// which seat a fighter has:
//   1. advance the fight clock and the flight of the shots already in the air;
//   2. lock timers of both fighters (wind-up / recover / stun); a finished wind-up LAUNCHES its shot (a shot launched
//      now keeps its full flight: it was not in the air when the flight was advanced);
//   3. the new committed signs; then, for both fighters, the cast edge (starts a wind-up) and the free actions:
//      gather, coffee, ward;
//   4. resolve every shot that arrived. All of them are judged against the state that exists after phase 3, BEFORE
//      any of their effects is applied (a ward that is perfect at the impact is perfect for every shot that arrives
//      in this step, whatever the effects of the other shots). Then the effects are applied per fighter in a fixed
//      order that does not look at the seat: damage first (a direct hit before a reflect), then the charge a perfect
//      ward earned. So a perfect ward's +1 charge is never wiped by a hit that lands in the same step;
//   5. end check: both at 0 HP in the same step is a draw; else one at 0 HP loses; else the match clock.
//
// SNAPSHOT EXACTNESS. snapshot() rounds every number to 3 decimals and restore() reads them back. For the copy to
// keep stepping exactly like the original, the original must live on the same grid: so every number of the
// internal state is rounded to 3 decimals at the end of EVERY step (and progress bars are stored as the 0..1
// fractions the snapshot shows, not as seconds). The price is that a step of 1/60 s counts as 0.017 s of a timer
// (+2%): all durations in TUNING are "nominal" and run a little fast at 60 Hz. The bot fights in
// tests/versus-rules.test.mjs run on this grid, so TUNING is balanced for it.
//
// The sign tracker (createSignTracker) is a separate pure machine: the duel takes COMMITTED signs, never hands.
import { readSign } from '../spell.js';

export const TUNING = {
  // Times are tuned for human speeds (a sign switch takes about 1.1 s) and for a rival that can only be read through
  // its hand: every attack has a visible wind-up, flights are long, and a ward is never a pure win button.
  hp: 14,                  // with a ward that only reflects when raised late, spells break wards: fights need the room
  maxCharge: 3,
  coffees: 1,
  signHold: 0.2,            // a sign counts once it has been read continuously this long
  wardSignHold: 0.06,       // ... except the ward: a shield is a reflex
  signDropGrace: 0.15,      // a committed sign survives this long of 'none' (tracking dropout)
  gatherTime: 1.2,          // seconds per charge level
  gatherGrace: 2.5,         // partial gather progress survives this long while the sign is none/ward
  sparkWindup: 0.6,         // the tell of a spark: a human cannot react to a shot in flight, only to the opponent's hand
  sparkDamage: 1,
  sparkRecover: 0.8,
  castWindup: 0.9,          // wind-up of a spell (with charge)
  spellDamage: [2, 3, 4],   // by charge level 1 / 2 / 3 (a broken ward takes 1 off: level 3 = 3 on a ward, 4 bare)
  spellRecover: 1.0,
  flightTime: 0.9,
  wardStamina: 3.0,         // seconds of ward from full stamina
  wardDrain: 1,
  wardRegen: 0.7,
  wardBreakCooldown: 2.2,
  perfectWindow: 0.4,       // PERFECT when the ward has been up for at most this long at the impact
  reflectDamage: 1,
  wardBreakLevel: 2,        // a spell of at least this level breaks a non-perfect ward ...
  wardBreakReduction: 1,    // ... and deals its damage minus this (minimum 1)
  mendTime: 1.5,
  mendGrace: 0.6,
  hitStun: 0.5,
  matchTime: 120,
};

const EPS = 1e-9;
const SIGNS = ['none', 'gather', 'cast', 'ward', 'mend'];
const ACTS = ['free', 'windup', 'recover', 'stun'];

// Round to 3 decimals (never -0: JSON would print it as 0 and deepEqual would call them different).
const q = (x) => {
  const r = Math.round(x * 1000) / 1000;
  return r === 0 ? 0 : r;
};
const isDt = (dt) => Number.isFinite(dt) && dt > 0;

// ---------------------------------------------------------------- sign tracker

// Same commit logic as trackSign in spell.js: a sign is committed once it has been read continuously for its hold
// (wardSignHold for the ward, signHold for the rest); a committed sign survives up to signDropGrace of 'none'
// (and the same sign coming back), so a tracking flicker neither loses it nor re-fires the cast edge; another
// sign replaces it with no grace. `tuning` is read live, so a test may change it between updates.
export function createSignTracker(tuning = TUNING) {
  let read = 'none';       // what the hand is making right now
  let readTime = 0;        // how long it has been read continuously
  let committed = 'none';
  let dropTime = 0;        // how long the committed sign has been missing (raw 'none')

  const holdOf = (sign) => (sign === 'ward' && tuning.wardSignHold > 0 ? tuning.wardSignHold : tuning.signHold);

  return {
    update(dt, hand) {
      if (!isDt(dt)) return committed;
      const raw = readSign(hand);
      if (raw !== read) {
        read = raw;
        readTime = 0;
      } else {
        readTime += dt;
      }
      const before = committed;
      let c = raw !== 'none' && readTime >= holdOf(raw) - EPS ? raw : 'none';
      if (before !== 'none' && c !== before) {
        if (raw === before) { c = before; dropTime = 0; }
        else if (raw === 'none' && dropTime + dt <= tuning.signDropGrace + EPS) { dropTime += dt; c = before; }
      }
      if (raw !== 'none' && raw === c) dropTime = 0;
      committed = c;
      return committed;
    },
    reset() {
      read = 'none';
      readTime = 0;
      committed = 'none';
      dropTime = 0;
    },
    get committed() { return committed; },
    get read() { return read; },
    get readTime() { return readTime; },
  };
}

// ---------------------------------------------------------------- the duel

function newFighter(T) {
  return {
    hp: T.hp, charge: 0, coffees: T.coffees,
    sign: 'none', prev: 'none',     // committed sign of this step and of the last one (the cast edge needs both)
    act: 'free', actT: 0, actTotal: 0, lvl: 0,
    gather: 0, gi: 0,               // progress 0..1; seconds it has been waiting (sign none/ward)
    mend: 0, mg: 0,                 // progress 0..1; seconds of coffee grace left
    ward: false, wardFor: 0, stam: T.wardStamina, broken: false, brokenT: 0,
  };
}

const num = (v, d = 0) => (Number.isFinite(v) ? q(v) : d);
const pick = (v, list, d) => (list.includes(v) ? v : d);

export function createDuel(tuning = TUNING) {
  const T = tuning;   // read live, like the sign tracker
  let t = 0;
  let over = false;
  let winner = null;
  let F = [newFighter(T), newFighter(T)];
  let shots = [];     // { id, o, k, lvl, dmg, left, total }
  let nid = 1;
  let events = [];

  const emit = (e, p, data) => { events.push({ e, p, ...data }); };

  function reset() {
    t = 0;
    over = false;
    winner = null;
    F = [newFighter(T), newFighter(T)];
    shots = [];
    nid = 1;
    events = [];
  }

  // ---- launching and casting

  function launch(i, k, lvl, dmg) {
    shots.push({ id: nid++, o: i, k, lvl, dmg, left: T.flightTime, total: T.flightTime });
    emit('launch', i, { k, lvl, dmg, flight: T.flightTime, id: nid - 1 });
  }

  // The wind-up of fighter i has run out: the shot leaves and the caster recovers. Level 0 is the spark.
  function finishWindup(f, i) {
    if (f.lvl <= 0) {
      launch(i, 'spark', 0, T.sparkDamage);
      f.act = 'recover';
      f.actT = T.sparkRecover;
    } else {
      const lvl = f.lvl;
      launch(i, 'spell', lvl, T.spellDamage[Math.max(0, Math.min(T.spellDamage.length - 1, lvl - 1))]);
      f.charge = 0;
      f.lvl = 0;
      f.act = 'recover';
      f.actT = T.spellRecover;
    }
    f.actTotal = f.actT;
  }

  // The cast edge: with no charge a spark winds up for sparkWindup (the opponent's only tell); with charge it is a
  // spell at that level, winding up for castWindup.
  function startCast(f, i) {
    f.act = 'windup';
    f.lvl = f.charge > 0 ? f.charge : 0;
    f.actT = f.lvl > 0 ? T.castWindup : T.sparkWindup;
    f.actTotal = f.actT;
    emit('windup', i, { lvl: f.lvl });
  }

  // ---- being hit

  function breakWard(f, i, byBlast) {
    f.ward = false;
    f.wardFor = 0;
    f.broken = true;
    f.brokenT = T.wardBreakCooldown;
    f.stam = 0;
    emit('wardBroken', i, { byBlast: !!byBlast });
  }

  // Like hurtPlayer: damage, charge and gather lost, a wind-up cancelled, a stun that never shortens a longer lock.
  function hurt(f, i, dmg, info) {
    const lost = f.charge;
    const canceled = f.act === 'windup';
    f.hp = Math.max(0, f.hp - dmg);
    f.charge = 0;
    f.lvl = 0;
    f.gather = 0;
    f.gi = 0;
    f.mend = 0;
    f.mg = 0;
    const keep = f.act === 'recover' || f.act === 'stun' ? f.actT : 0;
    f.act = 'stun';
    f.actT = Math.max(T.hitStun, keep);
    f.actTotal = f.actT;
    emit('hit', i, {
      dmg, hp: f.hp, lost, canceled,
      brokeWard: !!(info && info.brokeWard), reflect: !!(info && info.reflect),
    });
  }

  // ---- the frame

  function lockTimer(f, i, d) {
    if (f.act === 'free') return;
    f.actT -= d;
    if (f.actT > EPS) return;
    if (f.act === 'windup') finishWindup(f, i);
    else { f.act = 'free'; f.actT = 0; f.actTotal = 0; }
  }

  function freeActions(f, i, d) {
    if (f.act === 'free' && f.sign === 'cast' && f.prev !== 'cast') startCast(f, i);
    const free = f.act === 'free';

    // Gather. gather is the 0..1 progress of the next charge level.
    if (free && f.sign === 'gather' && f.charge < T.maxCharge) {
      f.gather += d / T.gatherTime;
      while (f.gather >= 1 - EPS && f.charge < T.maxCharge) {
        f.gather = Math.max(0, f.gather - 1);
        f.charge += 1;
        emit('charge', i, { charge: f.charge });
      }
      f.gi = 0;
      if (f.charge >= T.maxCharge) f.gather = 0;
    } else if (free && f.gather > 0 && f.charge < T.maxCharge && (f.sign === 'ward' || f.sign === 'none')) {
      // gather -> block -> gather continues: the partial progress waits up to gatherGrace seconds
      f.gi += d;
      if (f.gi > T.gatherGrace + EPS) { f.gather = 0; f.gi = 0; }
    } else {
      f.gather = 0;
      f.gi = 0;
    }

    // Coffee, before the ward: while it waits for a flaky thumb, a ward read must not raise the shield.
    let mendPaused = false;
    const mendOk = free && f.hp < T.hp && f.coffees > 0;
    if (mendOk && f.sign === 'mend') {
      f.mend += d / T.mendTime;
      f.mg = T.mendGrace;
      if (f.mend >= 1 - EPS) {
        f.mend = 0;
        f.mg = 0;
        f.hp = Math.min(T.hp, f.hp + 1);
        f.coffees -= 1;
        emit('mend', i, { hp: f.hp, coffees: f.coffees });
      }
    } else if (mendOk && f.mend > 0 && f.mg > EPS) {
      f.mg -= d;
      if (f.mg <= EPS) { f.mend = 0; f.mg = 0; } else mendPaused = true;
    } else {
      f.mend = 0;
      f.mg = 0;
    }

    // Ward
    if (f.broken) {
      f.brokenT -= d;
      if (f.brokenT <= EPS) {
        f.broken = false;
        f.brokenT = 0;
        f.stam = T.wardStamina;
        emit('wardReady', i, {});
      }
    }
    if (free && f.sign === 'ward' && !f.broken && !mendPaused) {
      if (!f.ward) {
        f.ward = true;
        f.wardFor = 0;
        emit('wardUp', i, {});
      } else {
        f.wardFor += d;
      }
      f.stam = Math.max(0, f.stam - T.wardDrain * d);
      if (f.stam <= EPS) breakWard(f, i, false);
    } else {
      if (f.ward) {
        f.ward = false;
        f.wardFor = 0;
        emit('wardDown', i, {});
      }
      if (!f.broken) f.stam = Math.min(T.wardStamina, f.stam + T.wardRegen * d);
    }
  }

  // Judge every arrived shot against the state of phase 3, then apply the effects (see the header, phase 4).
  function resolveArrived() {
    const due = [];
    const keep = [];
    for (const s of shots) (s.left <= EPS ? due : keep).push(s);
    if (!due.length) return;
    shots = keep;
    // the ward as it is before anything of this phase changes it
    const wards = F.map((f) => ({ up: f.ward, wardFor: f.wardFor }));
    const fx = [{ direct: [], reflect: [], perfects: [] }, { direct: [], reflect: [], perfects: [] }];
    for (const s of due) {
      const target = 1 - s.o;
      const w = wards[target];
      if (w.up) {
        if (w.wardFor <= T.perfectWindow + EPS) {
          fx[target].perfects.push({ k: s.k, lvl: s.lvl });
          fx[s.o].reflect.push({ dmg: T.reflectDamage, reflect: true });
        } else if (s.k === 'spell' && s.lvl >= T.wardBreakLevel) {
          if (F[target].ward) breakWard(F[target], target, true);
          fx[target].direct.push({ dmg: Math.max(1, s.dmg - T.wardBreakReduction), brokeWard: true });
        } else {
          emit('block', target, { k: s.k, lvl: s.lvl });
        }
      } else {
        fx[target].direct.push({ dmg: s.dmg });
      }
    }
    for (let i = 0; i < 2; i++) {
      const f = F[i];
      for (const h of fx[i].direct) hurt(f, i, h.dmg, h);
      for (const h of fx[i].reflect) hurt(f, i, h.dmg, h);   // a reflect ignores the ward: it never went through one
      for (const p of fx[i].perfects) {
        f.charge = Math.min(T.maxCharge, f.charge + 1);
        emit('perfect', i, { k: p.k, lvl: p.lvl, charge: f.charge });
      }
    }
  }

  function endMatch(w) {
    over = true;
    winner = w;
    for (const f of F) { f.ward = false; f.wardFor = 0; }
    emit('over', w, { winner: w });
  }

  function checkEnd() {
    const dead0 = F[0].hp <= 0;
    const dead1 = F[1].hp <= 0;
    if (dead0 && dead1) endMatch(-1);
    else if (dead0) endMatch(1);
    else if (dead1) endMatch(0);
    else if (t >= T.matchTime - EPS) endMatch(F[0].hp > F[1].hp ? 0 : F[1].hp > F[0].hp ? 1 : -1);
  }

  // Everything the snapshot shows lives on the 3-decimal grid (see "SNAPSHOT EXACTNESS" at the top).
  function settle() {
    t = q(t);
    for (const f of F) {
      f.actT = q(f.actT); f.actTotal = q(f.actTotal);
      f.gather = q(f.gather); f.gi = q(f.gi); f.mend = q(f.mend); f.mg = q(f.mg);
      f.wardFor = q(f.wardFor); f.stam = q(f.stam); f.brokenT = q(f.brokenT);
    }
    for (const s of shots) s.left = q(s.left);
  }

  function step(dt, signA, signB) {
    if (over || !isDt(dt)) return;
    t += dt;
    for (const s of shots) s.left -= dt;
    for (let i = 0; i < 2; i++) lockTimer(F[i], i, dt);
    const signs = [pick(signA, SIGNS, 'none'), pick(signB, SIGNS, 'none')];
    for (let i = 0; i < 2; i++) {
      F[i].prev = F[i].sign;
      F[i].sign = signs[i];
    }
    // cast edge and free actions: each fighter only touches itself here, so the order is irrelevant
    for (let i = 0; i < 2; i++) freeActions(F[i], i, dt);
    resolveArrived();
    checkEnd();
    settle();
  }

  // ---- snapshots

  function snapshot() {
    return {
      t, over, winner, nid,
      f: F.map((f) => ({
        hp: f.hp, charge: f.charge, coffees: f.coffees, sign: f.sign, act: f.act, actT: f.actT, actTotal: f.actTotal,
        lvl: f.lvl, gather: f.gather, mend: f.mend, ward: f.ward, wardFor: f.wardFor, stam: f.stam,
        broken: f.broken, brokenT: f.brokenT,
        prev: f.prev, gi: f.gi, mg: f.mg,   // bookkeeping the next steps need
      })),
      shots: shots.map((s) => ({ id: s.id, o: s.o, k: s.k, lvl: s.lvl, dmg: s.dmg, left: s.left, total: s.total })),
    };
  }

  function readFighter(s) {
    const d = newFighter(T);
    if (!s || typeof s !== 'object') return d;
    return {
      hp: num(s.hp, d.hp), charge: num(s.charge, 0), coffees: num(s.coffees, 0),
      sign: pick(s.sign, SIGNS, 'none'), prev: pick(s.prev, SIGNS, 'none'),
      act: pick(s.act, ACTS, 'free'), actT: num(s.actT), actTotal: num(s.actTotal), lvl: num(s.lvl),
      gather: num(s.gather), gi: num(s.gi), mend: num(s.mend), mg: num(s.mg),
      ward: !!s.ward, wardFor: num(s.wardFor), stam: num(s.stam, d.stam), broken: !!s.broken, brokenT: num(s.brokenT),
    };
  }

  // Replace the whole state. Whatever arrives from the network is coerced to the shape and grid of the rules.
  function restore(snap) {
    const s = snap && typeof snap === 'object' ? snap : {};
    t = num(s.t);
    over = !!s.over;
    winner = s.winner === 0 || s.winner === 1 || s.winner === -1 ? s.winner : null;
    const f = Array.isArray(s.f) ? s.f : [];
    F = [readFighter(f[0]), readFighter(f[1])];
    shots = (Array.isArray(s.shots) ? s.shots : []).filter((x) => x && typeof x === 'object').map((x) => ({
      id: num(x.id), o: x.o === 1 ? 1 : 0, k: x.k === 'spell' ? 'spell' : 'spark',
      lvl: num(x.lvl), dmg: num(x.dmg), left: num(x.left), total: num(x.total),
    }));
    nid = Math.max(num(s.nid, 1), 1 + shots.reduce((m, x) => Math.max(m, x.id), 0));
    events = [];
  }

  function drainEvents() {
    const out = events;
    events = [];
    return out;
  }

  return { reset, step, snapshot, restore, drainEvents };
}

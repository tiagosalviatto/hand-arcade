// Balance bots for the spell duel (src/games/spell.js). Run from the project root:
//   node tools/spell-bots.mjs                 table of win rate / fight length for every strategy, seeds 1-50
//   node tools/spell-bots.mjs --seeds=100     more seeds
//   node tools/spell-bots.mjs --rows='anticip|spam'     only the strategies whose name matches
//   node tools/spell-bots.mjs --stage=2       the same against villain 2 (monitor); --stage=3 the server (default 1, the printer)
//   TUNE='{"printerHp":18}' node tools/spell-bots.mjs   override TUNING values (shallow), before the fight
//   VTUNE='{"idleGap":{"calm":1}}' node tools/spell-bots.mjs --stage=2   merge into the chosen villain's own tuning
//                                             (villain tuning is laid over TUNING, so TUNE cannot change a key the villain sets)
//
// A bot is a DECISION (game.info -> the sign it wants: 'none' | 'gather' | 'cast' | 'ward' | 'mend') wrapped by a
// HUMAN MODEL that turns decisions into the hand the game sees. The model comes from a real calibration run
// (webcam, 38.8 hand frames/s), see SPEC.md section 4:
//   * a change of sign takes `switch` seconds from the decision to the COMMIT of the new sign (cue reading, moving
//     the hand, the 0.2 s commit), redrawn per switch within +-25%; gather -> ward costs 1.5x;
//   * leaving a sign (hand relaxes) takes 0.3 s, relaxing to nothing 0.25 s;
//   * 8% of switches fail: the sign does not appear and the bot retries (another full switch time);
//   * while holding `mend`, about 21% of the frames are read as `ward`, in bursts of 5-12 frames.
// Fights run at 60 Hz with fakeCtx and a seeded rng, so every number is reproducible.
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import * as spell from '../src/games/spell.js';
import { VILLAINS } from '../src/games/spell/villains.js';
import { makeHand, emptyHand, fakeCtx, seededRng } from '../tests/helpers.mjs';

const { TUNING } = spell;
TUNING.endGuard = 0;
if (process.env.TUNE) Object.assign(TUNING, JSON.parse(process.env.TUNE));

const DT = 1 / 60;
const mk = (pose) => makeHand({ present: true, x: 0.5, y: 0.5, pose, poseHeld: 1 });
const POSE = { gather: mk('fist'), ward: mk('palm'), cast: mk('point'), mend: mk('thumb_up'), none: mk('none') };
const NONE = emptyHand();

const shotOf = (i) => i.projectiles.find((p) => p.owner === 'printer');
// A tell is any wind-up of an attack. A burst counts for its whole length (windup AND the gaps between its sparks), so a
// bot that wards at the tell keeps the ward up until the last spark has been launched, and the shot in flight keeps
// it up until that one has landed.
const tellOf = (i) => i.printerState === 'spark' || i.printerState === 'blast' || i.printerState === 'burst';

function makeRnd(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---- the human model ----

export function humanize(decide, { switchSec = 1.1, fail = 0.08, jitter = 0.25, mendFlake = true, seed = 0x51ed } = {}) {
  return () => {
    const rnd = makeRnd(seed);
    let intent = 'none';
    let shown = 'none';
    let lastSign = 'none';      // the last non-none sign that was shown (for the gather -> ward penalty)
    let queue = [];             // [{ at, sign }] sorted by time
    let burst = 0;
    const switchTime = (from, to) => switchSec * (from === 'gather' && to === 'ward' ? 1.5 : 1) * (1 - jitter + 2 * jitter * rnd());
    return (info) => {
      const now = info.clock;
      const want = decide(info);
      if (want !== intent) {
        intent = want;
        queue = [];
        if (want === 'none') {
          if (shown !== 'none') queue.push({ at: now + 0.25, sign: 'none' });
        } else if (want !== shown) {
          const T = switchTime(lastSign, want);
          if (shown !== 'none') queue.push({ at: now + 0.3, sign: 'none' });
          queue.push({ at: now + Math.max(0.35, T - TUNING.signHold), sign: want, retry: T });
        }
      }
      while (queue.length && queue[0].at <= now) {
        const ev = queue.shift();
        if (ev.sign !== 'none' && ev.retry != null && rnd() < fail) {
          // the switch failed: nothing appears, the bot notices at once and tries again
          const T = switchTime(lastSign, ev.sign);
          queue.push({ at: now + Math.max(0.35, T - TUNING.signHold), sign: ev.sign, retry: T });
          continue;
        }
        shown = ev.sign;
        if (shown !== 'none') lastSign = shown;
      }
      if (shown === 'mend' && mendFlake) {
        if (burst > 0) burst -= 1;
        else if (rnd() < 0.031) burst = 5 + Math.floor(rnd() * 8);
        if (burst > 0) return POSE.ward;
      } else burst = 0;
      return POSE[shown];
    };
  };
}

// ---- decisions ----

const D = {};

D.spam = (i) => (i.playerAction === 'free' ? 'cast' : 'none');
D.gather = (castAt) => (i) => (i.playerAction !== 'free' ? 'none' : i.charge >= castAt ? 'cast' : 'gather');

// The human-like player: defends (ward), sparks a gathering printer, concentrates, casts at `castAt`, drinks coffee
// when low and safe. `defence`: 'anticipate' starts raising the ward at the printer's wind-up (the tell),
// 'react' only when the shot has left the printer, 'none' never. sparkOnly: never concentrates.
// timed (seconds or null): the player knows the perfect window and waits with the ward until the impact is at most
// perfectWindow + timed away (so the ward commits just inside the window instead of as early as possible).
function human({ castAt = 3, defence = 'anticipate', sparkOnly = false, timed = null } = {}) {
  return (i) => {
    const shot = shotOf(i);
    let threat = defence === 'anticipate' ? tellOf(i) || shot : defence === 'react' ? shot : false;
    if (threat && timed != null) {
      const tn = i.tuning;
      // the burst's later sparks are still ahead while it winds up or waits between sparks: aim at the NEXT one
      const remaining = shot ? shot.left : i.printerTimer + tn.printerFlight;
      if (remaining > tn.perfectWindow + timed) threat = false;
    }
    if (threat && !i.wardBroken) return 'ward';
    const ps = i.printerState;
    if (ps === 'gather' || ps === 'repair') return 'cast';   // a hit interrupts both a gathering and a repairing villain
    if (i.playerHp <= 2 && i.coffees > 0 && !shot && (ps === 'idle' || ps === 'stun')) return 'mend';
    if (i.playerAction !== 'free' && i.playerAction !== 'recover') return 'none';
    if (sparkOnly) return ps === 'ward' ? 'none' : 'cast';
    if (ps === 'ward') return 'gather';
    if (i.charge >= (ps === 'stun' ? Math.min(castAt, 2) : castAt)) return 'cast';
    return 'gather';
  };
}

const S = {};
const H = (decide, opts) => humanize(decide, opts);

S.idle = () => () => NONE;
S.turtle = () => () => POSE.ward;

for (const sw of [0.8, 1.1, 1.4]) {
  const tag = `switch ${sw.toFixed(1)} s`;
  S[`spark-spam, no defence, ${tag}`] = H(D.spam, { switchSec: sw });
  S[`gather 3 -> cast, no defence, ${tag}`] = H(D.gather(3), { switchSec: sw });
}
S['gather 2 -> cast, no defence, switch 1.1 s'] = H(D.gather(2), { switchSec: 1.1 });
S['ideal (switch 0.2 s, times the window)'] = H(human({ timed: 0.3 }), { switchSec: 0.2, fail: 0, mendFlake: false });
for (const sw of [0.8, 1.1, 1.4]) {
  const tag = `switch ${sw.toFixed(1)} s`;
  S[`human anticipating, ${tag}`] = H(human(), { switchSec: sw });
}
for (const sw of [0.8, 1.1, 1.4]) {
  S[`human anticipating, times the window, switch ${sw.toFixed(1)} s`] = H(human({ timed: sw }), { switchSec: sw });
}
for (const sw of [0.8, 1.1, 1.4]) {
  S[`human reacting to launch, switch ${sw.toFixed(1)} s`] = H(human({ defence: 'react' }), { switchSec: sw });
}
for (const sw of [0.8, 1.1, 1.4]) {
  S[`human cast-at-2, switch ${sw.toFixed(1)} s`] = H(human({ castAt: 2 }), { switchSec: sw });
}
for (const sw of [0.8, 1.1, 1.4]) {
  S[`spark-only + defence, switch ${sw.toFixed(1)} s`] = H(human({ sparkOnly: true }), { switchSec: sw });
}

// ---- simulation ----

// opts.stage: 0-based villain (0 printer, 1 monitor, 2 server), through game.startStage (no tutorial, no select).
export function playFight(makeStrategy, seed, maxSec = 600, opts = {}) {
  const ctx = fakeCtx({ rng: seededRng(seed) });
  const game = spell.createGame(ctx);
  game.startStage(opts.stage || 0);
  for (let i = 0; i < Math.round((game.info.tuning.introTime + 0.05) / DT); i++) game.update(DT, NONE);
  const strat = makeStrategy();
  let t = 0;
  let shots = 0;
  let lastId = 0;
  for (; t < maxSec; t += DT) {
    const info = game.info;
    if (info.phase === 'over') break;
    const sh = shotOf(info);
    if (sh && sh.id !== lastId) { lastId = sh.id; shots += 1; }
    game.update(DT, strat(info));
  }
  const log = ctx.fx.log.filter((e) => e[0] === 'floatText').map((e) => e[3]);
  const count = (s) => log.filter((x) => x === s).length;
  return {
    win: game.state.winner === 'player', time: t, hp: game.state.playerHp,
    shots, perfect: count('Escudo perfeito!'), absorbed: count('Absorvido!'), interrupted: count('Interrompido!'),
    broken: count('Escudo quebrado!'),
  };
}

export const STRATEGIES = S;

function main() {
  const arg = process.argv.find((a) => a.startsWith('--seeds='));
  const n = arg ? Number(arg.slice(8)) : 50;
  const seeds = Array.from({ length: n }, (_, i) => i + 1);
  const stArg = process.argv.find((a) => a.startsWith('--stage='));
  const stageNo = stArg ? Number(stArg.slice(8)) : 1;
  if (!(stageNo >= 1 && stageNo <= VILLAINS.length)) throw new Error(`--stage must be 1..${VILLAINS.length}`);
  const stage = stageNo - 1;
  if (process.env.VTUNE) Object.assign(VILLAINS[stage].tuning, JSON.parse(process.env.VTUNE));
  console.log(`stage ${stageNo} (${VILLAINS[stage].id}), seeds 1-${n}`);
  const eff = { ...TUNING, ...VILLAINS[stage].tuning };
  console.log(JSON.stringify(Object.fromEntries(Object.entries(eff).filter(([k]) => k !== 'weights'))));
  console.log(JSON.stringify(eff.weights));
  console.log(`${'strategy'.padEnd(42)} ${'wins'.padStart(7)} ${'win%'.padStart(5)} ${'median s'.padStart(9)} ${'win med'.padStart(8)} ${'HP left'.padStart(8)} ${'perf/fight'.padStart(10)} ${'perf/shot'.padStart(9)} ${'absorb'.padStart(7)} ${'interr'.padStart(7)}`);
  const rowArg = process.argv.find((a) => a.startsWith('--rows='));
  const rowRe = rowArg ? new RegExp(rowArg.slice(7), 'i') : null;
  for (const [name, make] of Object.entries(S)) {
    if (rowRe && !rowRe.test(name)) continue;
    const rs = seeds.map((s) => playFight(make, s, 600, { stage }));
    const wins = rs.filter((r) => r.win);
    const med = (a) => { if (!a.length) return NaN; const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
    const avg = (a, k) => (a.length ? a.reduce((x, r) => x + r[k], 0) / a.length : 0);
    const f1 = (x) => (Number.isNaN(x) ? '-' : x.toFixed(1));
    const shots = rs.reduce((x, r) => x + r.shots, 0);
    const perf = rs.reduce((x, r) => x + r.perfect, 0);
    console.log(`${name.padEnd(42)} ${`${wins.length}/${n}`.padStart(7)} ${String(Math.round((100 * wins.length) / n)).padStart(5)} ${f1(med(rs.map((r) => r.time))).padStart(9)} ${f1(med(wins.map((r) => r.time))).padStart(8)} ${(wins.length ? avg(wins, 'hp').toFixed(1) : '-').padStart(8)} ${avg(rs, 'perfect').toFixed(1).padStart(10)} ${(perf / Math.max(1, shots)).toFixed(2).padStart(9)} ${avg(rs, 'absorbed').toFixed(1).padStart(7)} ${avg(rs, 'interrupted').toFixed(1).padStart(7)}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main();

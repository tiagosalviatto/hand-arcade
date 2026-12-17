// Balance bots for the spell duel (src/games/spell.js). Run from the project root:
//   node tools/spell-bots.mjs                 table of win rate / fight length for every strategy, seeds 1-50
//   node tools/spell-bots.mjs --seeds=100     more seeds
//   node tools/spell-bots.mjs --rows='lag 0.30|spam'     only the strategies whose name matches
//   TUNE='{"sparkRecover":0.9,"printerHp":14}' node tools/spell-bots.mjs     override TUNING values (shallow)
// The bots only read game.info (the same picture the view gets) and answer with a HandState; the "lag"
// variants see that picture N seconds late, like a human with a reaction time. Fights are simulated at 60 Hz
// with fakeCtx and a seeded rng, so every number is reproducible.
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import * as spell from '../src/games/spell.js';
import { SKIP_BTN } from '../src/games/spell/layout.js';
import { makeHand, emptyHand, fakeCtx, seededRng } from '../tests/helpers.mjs';

const { TUNING } = spell;
TUNING.endGuard = 0;
if (process.env.TUNE) Object.assign(TUNING, JSON.parse(process.env.TUNE));

const DT = 1 / 60;
const mk = (pose) => makeHand({ present: true, x: 0.5, y: 0.5, pose, poseHeld: 1 });
const FIST = mk('fist');
const PALM = mk('palm');
const POINT = mk('point');
const THUMB = mk('thumb_up');
const NONE = emptyHand();

const shotOf = (i) => i.projectiles.find((p) => p.owner === 'printer');

// ---- strategies: factory () -> (info) -> hand ----

const S = {};

S.idle = () => () => NONE;
S.turtle = () => () => PALM;
S['spark-spam (no defence)'] = () => (i) => (i.playerAction === 'free' ? POINT : NONE);
S['gather 3 -> cast (no defence)'] = () => (i) => (i.playerAction !== 'free' ? NONE : i.charge >= 3 ? POINT : FIST);
S['gather 2 -> cast (no defence)'] = () => (i) => (i.playerAction !== 'free' ? NONE : i.charge >= 2 ? POINT : FIST);

// Ideal player: wards the instant a shot leaves the printer (always perfect), never misses, no reaction time.
S['ideal bot (no lag, no misses)'] = () => (i) => {
  const t = shotOf(i);
  if (t && !i.wardBroken && i.playerAction === 'free') return PALM;
  if (t && i.wardUp) return PALM;
  if (i.playerAction !== 'free') return NONE;
  const ps = i.printerState;
  if (ps === 'gather' || ps === 'blast') return POINT;
  if (i.playerHp <= 2 && i.coffees > 0 && !t && ps === 'idle') return THUMB;
  if (ps === 'ward') return i.charge >= 2 ? POINT : FIST;
  if (ps === 'spark' || t) return NONE;
  return i.charge >= 2 ? POINT : FIST;
};

// Human-like: blocks when it SEES a shot leave the printer, sparks a gathering printer or a blast wind-up,
// gathers while it is safe, casts at `castAt` charge, drinks coffee when low and safe.
// sparkOnly: never gathers, answers everything else with faiscas (but not into a ward).
// miss: chance per printer shot that the player simply does not react to it (humans slip).
const MISS = Number(process.env.MISS ?? 0.2);
function human({ castAt = 3, sparkOnly = false } = {}) {
  let a = 0x1234567;
  const rnd = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  let lastShot = 0;
  let ignoring = false;
  return (i) => {
    const raw = shotOf(i);
    if (raw && raw.id !== lastShot) { lastShot = raw.id; ignoring = rnd() < MISS; }
    const t = raw && !ignoring ? raw : undefined;
    if (t && !i.wardBroken && i.playerAction === 'free') return PALM;
    if (t && i.wardUp) return PALM;
    if (i.playerAction !== 'free') return NONE;
    const ps = i.printerState;
    if (ps === 'gather' || ps === 'blast') return POINT;
    if (i.playerHp <= 2 && i.coffees > 0 && !t && (ps === 'idle' || ps === 'stun')) return THUMB;
    if (sparkOnly) return ps === 'ward' ? NONE : POINT;
    if (ps === 'ward') return FIST;
    if (i.charge >= (ps === 'stun' ? Math.min(castAt, 2) : castAt)) return POINT;
    return FIST;
  };
}

// A human does not react in exactly the same time twice: every time a new printer shot appears the reaction
// time is redrawn, uniformly within +-30% of `seconds` (own seeded generator, so runs are reproducible).
function lagged(strategyFactory, seconds) {
  return () => {
    const strat = strategyFactory();
    const q = [];
    let a = 0x9e3779b9;
    const rnd = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    let frames = Math.round(seconds / DT);
    let lastShot = 0;
    return (i) => {
      const sh = shotOf(i);
      if (sh && sh.id !== lastShot) { lastShot = sh.id; frames = Math.round((seconds * (0.7 + 0.6 * rnd())) / DT); }
      q.push(i);
      if (q.length > 60) q.shift();
      return strat(q[Math.max(0, q.length - 1 - frames)]);
    };
  };
}

for (const lag of [0, 0.15, 0.3, 0.45]) {
  S[`human-like, lag ${lag.toFixed(2)} s`] = lagged(() => human(), lag);
}
S['human-like castAt 2, lag 0.30 s'] = lagged(() => human({ castAt: 2 }), 0.3);
for (const lag of [0.15, 0.3, 0.45]) {
  S[`spark-only + defence, lag ${lag.toFixed(2)} s`] = lagged(() => human({ sparkOnly: true }), lag);
}

// ---- simulation ----

export function playFight(makeStrategy, seed, maxSec = 400) {
  const ctx = fakeCtx({ rng: seededRng(seed) });
  const game = spell.createGame(ctx);
  game.start();
  const b = SKIP_BTN;
  game.update(DT, makeHand({ present: true, x: (b.x + b.w / 2) / 1280, y: (b.y + b.h / 2) / 720, pinch: true, pinchStart: true }));
  for (let i = 0; i < Math.round((TUNING.introTime + 0.05) / DT); i++) game.update(DT, NONE);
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
  };
}

export const STRATEGIES = S;

function main() {
  const arg = process.argv.find((a) => a.startsWith('--seeds='));
  const n = arg ? Number(arg.slice(8)) : 50;
  const seeds = Array.from({ length: n }, (_, i) => i + 1);
  console.log(`seeds 1-${n}   printerHp ${TUNING.printerHp}  sparkRecover ${TUNING.sparkRecover}  printerFlight ${TUNING.printerFlight}  perfectWindow ${TUNING.perfectWindow}  gatherTime ${TUNING.gatherTime}  spellDamage ${JSON.stringify(TUNING.spellDamage)}  printerWardCooldown ${TUNING.printerWardCooldown}`);
  console.log(`${'strategy'.padEnd(36)} ${'wins'.padStart(7)} ${'win%'.padStart(5)} ${'median s'.padStart(9)} ${'win med'.padStart(8)} ${'HP left'.padStart(8)} ${'perfect'.padStart(8)} ${'perf/shot'.padStart(9)} ${'absorb'.padStart(7)} ${'interr'.padStart(7)}`);
  const rowArg = process.argv.find((a) => a.startsWith('--rows='));
  const rowRe = rowArg ? new RegExp(rowArg.slice(7), 'i') : null;
  for (const [name, make] of Object.entries(S)) {
    if (rowRe && !rowRe.test(name)) continue;
    const rs = seeds.map((s) => playFight(make, s));
    const wins = rs.filter((r) => r.win);
    const med = (a) => { if (!a.length) return NaN; const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
    const avg = (a, k) => (a.length ? a.reduce((x, r) => x + r[k], 0) / a.length : 0);
    const f1 = (x) => (Number.isNaN(x) ? '-' : x.toFixed(1));
    console.log(`${name.padEnd(36)} ${`${wins.length}/${n}`.padStart(7)} ${String(Math.round((100 * wins.length) / n)).padStart(5)} ${f1(med(rs.map((r) => r.time))).padStart(9)} ${f1(med(wins.map((r) => r.time))).padStart(8)} ${(wins.length ? avg(wins, 'hp').toFixed(1) : '-').padStart(8)} ${avg(rs, 'perfect').toFixed(1).padStart(8)} ${(rs.reduce((x, r) => x + r.perfect, 0) / Math.max(1, rs.reduce((x, r) => x + r.shots, 0))).toFixed(2).padStart(9)} ${avg(rs, 'absorbed').toFixed(1).padStart(7)} ${avg(rs, 'interrupted').toFixed(1).padStart(7)}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main();

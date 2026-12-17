// Calibration tool: measures, with the user's own webcam, how reliably and how fast the hand engine
// reads the four spell-duel signs (gather = fist, ward = palm, mend = thumb up, cast = index pointing).
//
// Two halves:
//  1. Pure measurement logic (readSign, createCommitter, createRunner, summarize, verdictFor, reportText).
//     No DOM, no clock, no Math.random unless injected: importable and testable in Node.
//  2. boot(): the browser page (camera input, live view, guided test, results). Only runs when the
//     page has a #view canvas, so importing this module in Node never touches the DOM.
//
// Nothing leaves the browser: the camera image is never drawn and no request is made except the
// ones the camera source already makes to load MediaPipe.

import { createHandInput } from '../src/core/hand.js';
import { createCameraSource } from '../src/core/sources/camera.js';
import { createMouseSource } from '../src/core/sources/mouse.js';
import { createGhostLayer, drawHandGhost, poseHand, placeHand } from '../src/ui/ghost.js';

/* ------------------------------------------------------------------ */
/* 1. Signs                                                            */
/* ------------------------------------------------------------------ */

export const SIGNS = ['gather', 'cast', 'ward', 'mend'];
export const READS = ['gather', 'cast', 'ward', 'mend', 'none'];

// Portuguese names, how to make the sign, which synthetic pose draws it.
export const SIGN_INFO = {
  gather: { label: 'Concentrar', short: 'punho', hint: 'punho fechado', pose: 'fist' },
  cast: { label: 'Lançar', short: 'apontar', hint: 'dedo indicador apontando, os outros fechados', pose: 'point', highlight: ['index'] },
  ward: { label: 'Escudo', short: 'palma', hint: 'palma aberta, dedos esticados', pose: 'palm' },
  mend: { label: 'Café', short: 'polegar', hint: 'polegar para cima, resto fechado', pose: 'thumb_up' },
  none: { label: 'Mão relaxada', short: 'nada', hint: 'mão relaxada, sem fazer sinal', pose: 'none' },
};

export function signLabel(s) {
  return SIGN_INFO[s] ? SIGN_INFO[s].label : String(s);
}

// Same rule as the spell game (SPEC.md section 4). Copied on purpose: this page does not import the game.
export function readSign(hand) {
  if (!hand || !hand.present) return 'none';
  const pose = hand.pose;
  if (pose === 'fist') return 'gather';
  if (pose === 'palm') return 'ward';
  if (pose === 'thumb_up') return 'mend';
  if (hand.landmarks) return hand.point && hand.point.active ? 'cast' : 'none';
  return pose === 'point' ? 'cast' : 'none';
}

// A sign is committed once it has been read continuously for `hold` seconds; any change restarts the timer.
export function createCommitter(hold = 0.2) {
  let cur = 'none';
  let heldFor = 0;
  let committed = 'none';
  return {
    update(dt, read) {
      const d = Number.isFinite(dt) && dt > 0 ? dt : 0;
      if (read === cur) heldFor += d;
      else { cur = read; heldFor = 0; }
      committed = cur !== 'none' && heldFor >= hold ? cur : 'none';
      return committed;
    },
    committed() { return committed; },
    candidate() { return cur; },
    progress() { return cur === 'none' ? 0 : Math.min(1, heldFor / hold); },
    reset() { cur = 'none'; heldFor = 0; committed = 'none'; },
  };
}

/* ------------------------------------------------------------------ */
/* 2. Test plan and thresholds                                         */
/* ------------------------------------------------------------------ */

export const CFG = {
  signHold: 0.2,       // s: commit time of a sign (same as the game)
  holdReady: 1.5,      // s: "get ready" before a hold block records
  holdRecord: 4,       // s: recording length of a hold block
  holdRepeats: 2,      // each sign is held this many times (shuffled)
  transReps: 4,        // trials per transition
  stableTime: 0.5,     // s: the starting sign must stay committed this long before the cue
  startTimeout: 8,     // s: give up waiting for the starting sign
  cueTimeout: 4,       // s: give up waiting for the new sign after the cue
  trialGap: 0.7,       // s: pause after a trial
  restReady: 1.5,
  restRecord: 10,
};

// The transitions that matter in the duel. `none` = hand relaxed (shield reflex starts from there).
export const TRANSITIONS = [
  { from: 'gather', to: 'cast' },
  { from: 'cast', to: 'ward' },
  { from: 'ward', to: 'gather' },
  { from: 'gather', to: 'ward' },
  { from: 'none', to: 'ward' },
  { from: 'gather', to: 'mend' },
];

// Verdict thresholds (displayed on the results page).
export const THRESHOLDS = {
  okHold: 90,          // % of frames read as the target while holding
  badHold: 70,         // below this: problemático
  okRestFalse: 0,      // false commits in the rest block allowed for "confiável"
  badRestFalse: 3,     // this many or more: problemático
  badFailRate: 0.25,   // share of attempts (holds + transitions) that never committed: problemático at or above
  slowMedian: 1.5,     // s: median time to commit in transitions above this: atenção
  okTransFalse: 2,     // false commits of the sign inside transitions: this many or more: atenção
};

function shuffle(arr, rng) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const t = a[i]; a[i] = a[j]; a[j] = t;
  }
  return a;
}

export function buildPlan(rng = Math.random, cfg = CFG) {
  const holds = [];
  let last = null;
  for (let r = 0; r < cfg.holdRepeats; r++) {
    const round = shuffle(SIGNS, rng);
    if (round[0] === last && round.length > 1) round.push(round.shift());
    last = round[round.length - 1];
    for (const sign of round) holds.push({ kind: 'hold', sign });
  }
  const trans = TRANSITIONS.map((t) => ({ kind: 'trans', from: t.from, to: t.to, reps: cfg.transReps }));
  return [...holds, ...trans, { kind: 'rest' }];
}

/* ------------------------------------------------------------------ */
/* 3. Accumulators                                                     */
/* ------------------------------------------------------------------ */

function zeroCounts() {
  return { gather: 0, cast: 0, ward: 0, mend: 0, none: 0 };
}

// Hold block: how often the target is read, what it is confused with, dropouts, time to commit.
// `s` per tick: { read, committed, newFrame }. Percentages use NEW hand frames only.
export function createHoldAccumulator(target) {
  const counts = zeroCounts();
  let frames = 0;
  let seen = false;
  let left = false;
  let dropouts = 0;
  let firstCommit = null;
  let uncommits = 0;
  let wasCommitted = false;
  let t = 0;
  let ticks = 0;
  return {
    tick(dt, s) {
      t += dt;
      if (s.newFrame) {
        frames++;
        counts[s.read] = (counts[s.read] || 0) + 1;
        if (s.read === target) {
          if (left) { dropouts++; left = false; }
          seen = true;
        } else if (seen) {
          left = true;
        }
      }
      const c = s.committed === target;
      if (c && firstCommit === null) firstCommit = ticks === 0 ? 0 : t;
      if (wasCommitted && !c) uncommits++;
      wasCommitted = c;
      ticks++;
    },
    summary() {
      return { sign: target, frames, counts: { ...counts }, dropouts, uncommits, firstCommit };
    },
  };
}

// Rest block: committed signs while doing nothing (Midas touch).
export function createRestAccumulator() {
  const falseCommits = zeroCounts();
  let prev = 'none';
  let seconds = 0;
  let activeTime = 0;
  return {
    tick(dt, s) {
      seconds += dt;
      if (s.committed !== 'none') activeTime += dt;
      if (s.committed !== prev && s.committed !== 'none') falseCommits[s.committed]++;
      prev = s.committed;
    },
    summary() {
      return { seconds, activeTime, falseCommits: { ...falseCommits } };
    },
  };
}

/* ------------------------------------------------------------------ */
/* 4. The test runner (a state machine fed one sample per tick)        */
/* ------------------------------------------------------------------ */

// sample per tick: { read: sign, committed: sign, newFrame: bool }
export function createRunner(opts = {}) {
  const cfg = { ...CFG, ...(opts.cfg || {}) };
  const rng = opts.rng || Math.random;

  let plan = [];
  let bi = 0;
  let phase = 'idle';       // 'idle' | 'running' | 'done'
  let paused = false;
  let b = null;             // state of the current block
  let clock = 0;            // unpaused seconds since start()
  let frameCount = 0;
  let firstFrameAt = null;
  let lastFrameAt = null;
  let maxGap = 0;
  let holds = [];
  let transitions = [];
  let rest = null;
  let lastOutcome = null;

  function enter(i) {
    const d = plan[i];
    lastOutcome = null;
    if (d.kind === 'trans') {
      b = { d, step: 'wait', t: 0, stable: 0, trial: 0, trials: [], prev: 'none', falses: [], cueT: 0 };
    } else {
      b = { d, step: 'ready', t: 0, acc: null };
    }
  }

  function finishBlock(skipped) {
    const d = b.d;
    if (d.kind === 'hold') {
      if (skipped || !b.acc) holds.push({ sign: d.sign, skipped: true, frames: 0, counts: zeroCounts(), dropouts: 0, uncommits: 0, firstCommit: null });
      else holds.push({ ...b.acc.summary(), skipped: false });
    } else if (d.kind === 'trans') {
      transitions.push({ from: d.from, to: d.to, skipped: !!skipped, trials: b.trials.slice() });
    } else {
      rest = skipped || !b.acc ? { skipped: true, seconds: 0, activeTime: 0, falseCommits: zeroCounts() } : { ...b.acc.summary(), skipped: false };
    }
    bi++;
    if (bi >= plan.length) { phase = 'done'; b = null; } else enter(bi);
  }

  // `from` is the sign to reach first; for 'none' it is enough to read nothing.
  function startOk(from, s) {
    return from === 'none' ? s.read === 'none' : s.committed === from;
  }

  function endTrial(rec) {
    b.trials.push(rec);
    lastOutcome = rec;
    b.step = 'gap';
    b.t = 0;
  }

  function tickTrans(dt, s) {
    const d = b.d;
    if (b.step === 'wait') {
      b.t += dt;
      b.stable = startOk(d.from, s) ? b.stable + dt : 0;
      if (b.stable >= cfg.stableTime) {
        b.step = 'cue';
        b.cueT = 0;
        b.prev = s.committed;
        b.falses = [];
      } else if (b.t >= cfg.startTimeout) {
        endTrial({ status: 'noStart', time: null, falseCommits: [] });
      }
    } else if (b.step === 'cue') {
      b.cueT += dt;
      if (s.committed !== b.prev) {
        const c = s.committed;
        b.prev = c;
        if (c === d.to) {
          endTrial({ status: 'ok', time: b.cueT, falseCommits: b.falses.slice() });
          return;
        }
        if (c !== 'none' && c !== d.from) b.falses.push(c);
      }
      if (b.cueT >= cfg.cueTimeout) endTrial({ status: 'timeout', time: null, falseCommits: b.falses.slice() });
    } else if (b.step === 'gap') {
      b.t += dt;
      if (b.t >= cfg.trialGap) {
        b.trial++;
        if (b.trial >= d.reps) finishBlock(false);
        else { b.step = 'wait'; b.t = 0; b.stable = 0; lastOutcome = null; }
      }
    }
  }

  function tickTimed(dt, s, readyT, recordT, makeAcc) {
    b.t += dt;
    if (b.step === 'ready') {
      if (b.t >= readyT) { b.step = 'record'; b.t = 0; b.acc = makeAcc(); }
    } else if (b.step === 'record') {
      b.acc.tick(dt, s);
      if (b.t >= recordT) finishBlock(false);
    }
  }

  const api = {
    start() {
      plan = buildPlan(rng, cfg);
      bi = 0; clock = 0; paused = false;
      frameCount = 0; firstFrameAt = null; lastFrameAt = null; maxGap = 0;
      holds = []; transitions = []; rest = null;
      phase = 'running';
      enter(0);
    },
    restart() { api.start(); },
    pause(on) { paused = on === undefined ? !paused : !!on; },
    skip() {
      if (phase !== 'running' || !b) return;
      finishBlock(true);
    },

    tick(dt, s) {
      if (phase !== 'running' || paused) return;
      const d = Math.min(Math.max(Number.isFinite(dt) ? dt : 0, 0), 0.25);
      clock += d;
      if (s.newFrame) {
        frameCount++;
        if (firstFrameAt === null) firstFrameAt = clock;
        else maxGap = Math.max(maxGap, clock - lastFrameAt);
        lastFrameAt = clock;
      }
      if (b.d.kind === 'hold') tickTimed(d, s, cfg.holdReady, cfg.holdRecord, () => createHoldAccumulator(b.d.sign));
      else if (b.d.kind === 'rest') tickTimed(d, s, cfg.restReady, cfg.restRecord, () => createRestAccumulator());
      else tickTrans(d, s);
    },

    phase() { return phase; },
    paused() { return paused; },

    view() {
      if (phase !== 'running' || !b) {
        return { phase, paused, blockIndex: phase === 'done' ? plan.length : 0, blockCount: plan.length, progress: phase === 'done' ? 1 : 0, kind: null, step: null, target: null };
      }
      const d = b.d;
      const v = { phase, paused, blockIndex: bi, blockCount: plan.length, kind: d.kind, step: b.step, target: null, stable: 0, timeLeft: 0, stepDuration: 0, cue: false, cueAge: 0, lastOutcome };
      let frac = 0;
      if (d.kind === 'trans') {
        v.from = d.from; v.to = d.to; v.trial = b.trial + 1; v.trials = d.reps;
        v.stable = Math.min(1, b.stable / cfg.stableTime);
        if (b.step === 'wait') { v.target = d.from; v.stepDuration = cfg.startTimeout; v.timeLeft = Math.max(0, cfg.startTimeout - b.t); }
        else if (b.step === 'cue') { v.target = d.to; v.cue = true; v.cueAge = b.cueT; v.stepDuration = cfg.cueTimeout; v.timeLeft = Math.max(0, cfg.cueTimeout - b.cueT); }
        else { v.target = d.to; v.stepDuration = cfg.trialGap; v.timeLeft = Math.max(0, cfg.trialGap - b.t); }
        frac = (b.trial + (b.step === 'gap' ? 1 : 0)) / d.reps;
      } else {
        v.target = d.kind === 'hold' ? d.sign : 'none';
        const readyT = d.kind === 'hold' ? cfg.holdReady : cfg.restReady;
        const recordT = d.kind === 'hold' ? cfg.holdRecord : cfg.restRecord;
        v.stepDuration = b.step === 'ready' ? readyT : recordT;
        v.timeLeft = Math.max(0, v.stepDuration - b.t);
        frac = ((b.step === 'ready' ? 0 : readyT) + b.t) / (readyT + recordT);
      }
      v.progress = Math.min(1, (bi + Math.min(1, frac)) / plan.length);
      return v;
    },

    // Raw data so far (also valid while the test is still running).
    results() {
      const span = firstFrameAt !== null && lastFrameAt > firstFrameAt ? lastFrameAt - firstFrameAt : 0;
      return {
        completed: phase === 'done',
        activeSeconds: clock,
        frames: { count: frameCount, fps: span > 0 ? (frameCount - 1) / span : null, maxGap: frameCount > 1 ? maxGap : null },
        holds: holds.slice(),
        transitions: transitions.slice(),
        rest,
      };
    },
  };
  return api;
}

/* ------------------------------------------------------------------ */
/* 5. Statistics, verdicts, report                                     */
/* ------------------------------------------------------------------ */

export function median(list) {
  const a = (list || []).filter((v) => Number.isFinite(v)).sort((x, y) => x - y);
  if (!a.length) return null;
  const m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}

export function worst(list) {
  const a = (list || []).filter((v) => Number.isFinite(v));
  return a.length ? Math.max(...a) : null;
}

export function verdictFor(m, th = THRESHOLDS) {
  if (m.holdFrames === 0) return { verdict: 'sem dados', reasons: ['bloco de segurar não foi medido'] };
  const reasons = [];
  let bad = false;
  let warn = false;
  const pct = m.pctTarget;
  if (pct < th.badHold) { bad = true; reasons.push(`lido como esse sinal em só ${pct.toFixed(0)}% dos quadros (mínimo ${th.badHold}%)`); }
  else if (pct < th.okHold) { warn = true; reasons.push(`lido como esse sinal em ${pct.toFixed(0)}% dos quadros (meta ${th.okHold}%)`); }
  if (m.restFalse === null) { warn = true; reasons.push('bloco de repouso não foi medido'); }
  else if (m.restFalse >= th.badRestFalse) { bad = true; reasons.push(`disparou ${m.restFalse}x sozinho com a mão relaxada`); }
  else if (m.restFalse > th.okRestFalse) { warn = true; reasons.push(`disparou ${m.restFalse}x sozinho com a mão relaxada`); }
  if (m.attempts > 0) {
    const rate = m.fails / m.attempts;
    if (rate >= th.badFailRate) { bad = true; reasons.push(`não confirmou em ${m.fails} de ${m.attempts} tentativas`); }
    else if (m.fails > 0) { warn = true; reasons.push(`não confirmou em ${m.fails} de ${m.attempts} tentativas`); }
  }
  if (m.transInMedian !== null && m.transInMedian > th.slowMedian) { warn = true; reasons.push(`mediana de ${m.transInMedian.toFixed(2)} s para confirmar nas trocas (limite ${th.slowMedian} s)`); }
  if (m.transFalse >= th.okTransFalse) { warn = true; reasons.push(`apareceu ${m.transFalse}x como sinal falso no meio de trocas`); }
  if (bad) return { verdict: 'problemático', reasons };
  if (warn) return { verdict: 'atenção', reasons };
  return { verdict: 'confiável', reasons: ['sem problemas nos critérios medidos'] };
}

export function summarize(res, th = THRESHOLDS) {
  const out = { completed: !!res.completed, seconds: res.activeSeconds || 0, fps: res.frames ? res.frames.fps : null, maxGap: res.frames ? res.frames.maxGap : null, frameCount: res.frames ? res.frames.count : 0 };
  const restDone = !!res.rest && !res.rest.skipped;
  const trialsAll = [];
  for (const tr of res.transitions || []) for (const t of tr.trials) trialsAll.push({ from: tr.from, to: tr.to, ...t });

  out.signs = {};
  out.confusion = [];
  for (const sign of SIGNS) {
    const blocks = (res.holds || []).filter((h) => h.sign === sign && !h.skipped);
    const counts = zeroCounts();
    let frames = 0;
    let dropouts = 0;
    let uncommits = 0;
    for (const h of blocks) {
      frames += h.frames;
      dropouts += h.dropouts;
      uncommits += h.uncommits;
      for (const k of READS) counts[k] += h.counts[k] || 0;
    }
    const pct = {};
    for (const k of READS) pct[k] = frames ? (counts[k] / frames) * 100 : null;
    const commitTimes = blocks.map((h) => h.firstCommit).filter((v) => v !== null);
    const holdFails = blocks.length - commitTimes.length;

    const into = trialsAll.filter((t) => t.to === sign && (t.status === 'ok' || t.status === 'timeout'));
    const intoOk = into.filter((t) => t.status === 'ok').map((t) => t.time);
    const noStart = trialsAll.filter((t) => t.from === sign && t.status === 'noStart').length;
    const transFalse = trialsAll.reduce((n, t) => n + t.falseCommits.filter((x) => x === sign).length, 0);

    const m = {
      sign,
      holdBlocks: blocks.length,
      holdFrames: frames,
      counts,
      pct,
      pctTarget: pct[sign],
      dropouts,
      uncommits,
      commitTimes,
      commitMedian: median(commitTimes),
      commitWorst: worst(commitTimes),
      holdFails,
      transInAttempts: into.length,
      transInFails: into.length - intoOk.length,
      transInMedian: median(intoOk),
      transInWorst: worst(intoOk),
      noStart,
      transFalse,
      restFalse: restDone ? res.rest.falseCommits[sign] : null,
    };
    m.attempts = blocks.length + into.length + noStart;
    m.fails = holdFails + m.transInFails + noStart;
    const v = verdictFor(m, th);
    m.verdict = v.verdict;
    m.reasons = v.reasons;
    out.signs[sign] = m;
    out.confusion.push({ sign, frames, pct, counts });
  }

  out.transitions = [];
  for (const tr of TRANSITIONS) {
    const rec = (res.transitions || []).find((x) => x.from === tr.from && x.to === tr.to);
    const trials = rec ? rec.trials : [];
    const ok = trials.filter((t) => t.status === 'ok').map((t) => t.time);
    const falseMap = {};
    let falseTotal = 0;
    for (const t of trials) for (const f of t.falseCommits) { falseMap[f] = (falseMap[f] || 0) + 1; falseTotal++; }
    out.transitions.push({
      from: tr.from,
      to: tr.to,
      measured: !!rec,
      trials: trials.length,
      ok: ok.length,
      timeouts: trials.filter((t) => t.status === 'timeout').length,
      noStart: trials.filter((t) => t.status === 'noStart').length,
      median: median(ok),
      worst: worst(ok),
      falseMap,
      falseTotal,
    });
  }

  out.rest = restDone ? { seconds: res.rest.seconds, activeTime: res.rest.activeTime, falseCommits: { ...res.rest.falseCommits }, total: SIGNS.reduce((n, s) => n + res.rest.falseCommits[s], 0) } : null;
  return out;
}

const dash = '—';
const fmtPct = (v) => (v === null || v === undefined ? dash : `${v.toFixed(0)}%`);
export const fmtSec = (v) => (v === null || v === undefined ? dash : `${v.toFixed(2)} s`);
const fmtNum = (v, d = 1) => (v === null || v === undefined ? dash : v.toFixed(d));

function transName(from, to) {
  return `${signLabel(from)} -> ${signLabel(to)}`;
}

// Compact plain-text report to paste into a chat. No personal data: only numbers, user agent and sizes.
export function reportText(sum, env = {}) {
  const L = [];
  L.push('CALIBRAÇÃO DOS SINAIS DE MÃO');
  if (env.date) L.push(`data: ${env.date}`);
  L.push(`entrada: ${env.input || '?'}${sum.completed ? '' : ' (teste incompleto)'}`);
  if (env.ua) L.push(`navegador: ${env.ua}`);
  if (env.canvas) L.push(`canvas: ${env.canvas}`);
  if (env.video) L.push(`vídeo: ${env.video}`);
  L.push(`rastreamento: ${fmtNum(sum.fps)} quadros novos/s em média, maior intervalo ${sum.maxGap === null ? dash : `${(sum.maxGap * 1000).toFixed(0)} ms`}, ${sum.frameCount} quadros em ${fmtNum(sum.seconds, 0)} s`);
  L.push('');
  L.push('VEREDITO POR SINAL');
  for (const s of SIGNS) {
    const m = sum.signs[s];
    L.push(`${signLabel(s)} (${s}): ${m.verdict.toUpperCase()} - ${m.reasons.join('; ')}`);
  }
  L.push('');
  L.push('SEGURAR 4 s x2: % dos quadros lidos como (linha = alvo)');
  L.push(`alvo       ${READS.map((k) => k.padEnd(7)).join(' ')} falhas quedas  mediana  pior`);
  for (const s of SIGNS) {
    const m = sum.signs[s];
    L.push(`${s.padEnd(10)} ${READS.map((k) => fmtPct(m.pct[k]).padEnd(7)).join(' ')} ${String(m.uncommits).padEnd(6)} ${String(m.dropouts).padEnd(6)} ${fmtSec(m.commitMedian).padEnd(8)} ${m.holdFails ? `${m.holdFails} sem confirmar` : fmtSec(m.commitWorst)}`);
  }
  L.push('(falhas = vezes que o sinal confirmado se perdeu; quedas = alvo -> outro -> alvo; tempo = do início da gravação até confirmar, 0 = já firme)');
  L.push('');
  L.push('TROCAS (4 tentativas cada; tempo da dica até confirmar, inclui o tempo de reação humana)');
  for (const t of sum.transitions) {
    if (!t.measured) { L.push(`${transName(t.from, t.to)}: não medida`); continue; }
    const fl = t.falseTotal ? ` | confirmações falsas: ${Object.entries(t.falseMap).map(([k, n]) => `${k} x${n}`).join(', ')}` : ' | sem confirmações falsas';
    const bad = t.timeouts || t.noStart ? ` | sem resposta: ${t.timeouts}, não chegou ao sinal inicial: ${t.noStart}` : '';
    L.push(`${transName(t.from, t.to)}: ${t.ok}/${t.trials} ok, mediana ${fmtSec(t.median)}, pior ${fmtSec(t.worst)}${bad}${fl}`);
  }
  L.push('');
  if (sum.rest) {
    const parts = SIGNS.map((s) => `${s} ${sum.rest.falseCommits[s]}`).join(', ');
    L.push(`REPOUSO ${fmtNum(sum.rest.seconds, 0)} s (mão relaxada): ${sum.rest.total} confirmações falsas (${parts}); ${fmtNum(sum.rest.activeTime)} s com algum sinal confirmado`);
  } else {
    L.push('REPOUSO: não medido');
  }
  L.push('');
  L.push(`CRITÉRIOS: confiável = acerto >= ${THRESHOLDS.okHold}%, ${THRESHOLDS.okRestFalse} disparos em repouso, nenhuma falha de confirmação, mediana nas trocas <= ${THRESHOLDS.slowMedian} s, < ${THRESHOLDS.okTransFalse} falsos nas trocas. Problemático = acerto < ${THRESHOLDS.badHold}% ou >= ${THRESHOLDS.badRestFalse} disparos em repouso ou >= ${THRESHOLDS.badFailRate * 100}% de falhas. Entre os dois = atenção.`);
  return L.join('\n');
}

/* ------------------------------------------------------------------ */
/* 6. Browser page                                                     */
/* ------------------------------------------------------------------ */

const W = 1280;
const H = 720;
const LOAD_TIMEOUT_MS = 30000;
const AUTOSTART_HAND_S = 0.6;

// Browser/library errors arrive in English; explain them in Portuguese (same wording as the game shell).
export function friendlyError(raw) {
  const s = String(raw || '');
  if (/NotAllowed|Permission|denied/i.test(s)) return 'A permissão da câmera foi negada. Libere a câmera no navegador (ícone de cadeado ao lado do endereço) e recarregue a página.';
  if (/NotFound|Requested device not found|no camera/i.test(s)) return 'Nenhuma câmera foi encontrada neste computador.';
  if (/NotReadable|in use|Could not start video/i.test(s)) return 'A câmera está em uso por outro programa. Feche-o e recarregue a página.';
  if (/insecure|mediaDevices/i.test(s)) return 'Este navegador só libera a câmera em páginas seguras (https ou localhost).';
  if (/fetch|import|network|load/i.test(s)) return 'Não foi possível baixar o rastreamento de mão. Verifique a conexão com a internet.';
  if (/timeout/i.test(s)) return 'A câmera ou o rastreamento demorou demais para responder.';
  return 'Ocorreu um erro ao iniciar o rastreamento de mão.';
}

const SIGN_COLOR = { gather: '#ffb347', cast: '#5ad1ff', ward: '#7fffd4', mend: '#ffe066', none: '#9fb4bb' };

function boot() {
  const $ = (id) => document.getElementById(id);
  const canvas = $('view');
  const g = canvas.getContext('2d');
  const params = new URLSearchParams(window.location.search);
  const mouseParam = params.get('input') === 'mouse';

  const ghost = createGhostLayer({ W, H });
  ghost.setMode('always');
  const committer = createCommitter(CFG.signHold);
  const runner = createRunner();

  let input = null;
  let inputKind = null;
  let frameFlag = false;
  let liveFrames = 0;
  let liveFps = null;
  let liveWindowStart = null;
  let wantTest = false;       // user pressed Começar and the input is ready
  let handSeenFor = 0;
  let last = null;
  let t0 = null;
  let lastView = runner.view();
  let lastHand = null;
  let readNow = 'none';
  let committedNow = 'none';
  let showedResults = false;

  const ui = {
    intro: $('intro'), startBtn: $('startBtn'), msg: $('msg'), mouseBtn: $('mouseBtn'),
    stage: $('stage'), blockLine: $('blockLine'), promptTitle: $('promptTitle'), promptSub: $('promptSub'),
    promptBox: $('promptBox'), bar: $('bar'), progress: $('progress'),
    pauseBtn: $('pauseBtn'), skipBtn: $('skipBtn'), restartBtn: $('restartBtn'),
    results: $('results'), resultsBody: $('resultsBody'), copyBtn: $('copyBtn'), copyNote: $('copyNote'),
    reportDetails: $('reportDetails'), reportText: $('reportText'), restartBtn2: $('restartBtn2'),
  };
  const ro = {
    mode: $('roMode'), pose: $('roPose'), held: $('roHeld'), point: $('roPoint'), pinch: $('roPinch'),
    hands: $('roHands'), read: $('roRead'), committed: $('roCommitted'), fps: $('roFps'),
  };
  const roCache = {};
  function setRo(key, text) {
    if (roCache[key] !== text) { roCache[key] = text; ro[key].textContent = text; }
  }

  function setMsg(text, kind) {
    ui.msg.textContent = text || '';
    ui.msg.className = kind ? `msg ${kind}` : 'msg';
  }

  function countedSource(inner) {
    return {
      start: () => inner.start(),
      stop: () => inner.stop(),
      read(t) {
        const f = inner.read(t);
        if (f) { frameFlag = true; liveFrames++; }
        return f;
      },
    };
  }

  function showError(raw, canFallback = true) {
    console.warn('[calibra] hand tracking error:', raw);
    setMsg(friendlyError(raw), 'err');
    ui.startBtn.disabled = false;
    ui.startBtn.textContent = 'Tentar de novo';
    ui.mouseBtn.hidden = !canFallback;
  }

  async function begin(kind) {
    ui.startBtn.disabled = true;
    ui.mouseBtn.hidden = true;
    if (input) { try { input.stop(); } catch (e) { /* ignore */ } input = null; }
    inputKind = kind;
    $('inputKind').textContent = kind === 'mouse' ? 'mouse (teste do fluxo, não mede a câmera)' : 'câmera';
    ui.stage.hidden = false;
    $('mouseHelp').hidden = kind !== 'mouse';
    if (kind === 'camera' && !(navigator.mediaDevices && navigator.mediaDevices.getUserMedia)) {
      ui.stage.hidden = true;
      showError('mediaDevices insecure');
      return;
    }
    setMsg(kind === 'mouse' ? 'Usando o mouse no lugar da câmera.' : 'Carregando a câmera e o rastreamento de mão… o navegador pode pedir permissão. Pode levar alguns segundos.', 'info');
    const inner = kind === 'mouse' ? createMouseSource(canvas) : createCameraSource();
    const mine = createHandInput(countedSource(inner));
    input = mine;
    const timer = window.setTimeout(() => {
      if (input === mine && mine.status() === 'loading') {
        try { mine.stop(); } catch (e) { /* ignore */ }
        input = null;
        ui.stage.hidden = true;
        showError('timeout');
      }
    }, LOAD_TIMEOUT_MS);
    await mine.start();
    window.clearTimeout(timer);
    if (input !== mine) return;
    if (mine.status() === 'error') {
      input = null;
      ui.stage.hidden = true;
      showError(mine.error() || 'unknown');
      return;
    }
    ui.intro.hidden = true;
    setMsg('', '');
    committer.reset();
    handSeenFor = 0;
    wantTest = true;
    liveWindowStart = null;
    liveFrames = 0;
  }

  ui.startBtn.addEventListener('click', () => begin(mouseParam ? 'mouse' : 'camera'));
  ui.mouseBtn.addEventListener('click', () => begin('mouse'));

  function restart() {
    runner.restart();
    showedResults = false;
    ui.results.hidden = true;
    ui.pauseBtn.textContent = 'Pausar';
    wantTest = false;
    committer.reset();
  }
  ui.restartBtn.addEventListener('click', restart);
  ui.restartBtn2.addEventListener('click', () => { restart(); ui.stage.scrollIntoView({ behavior: 'smooth' }); });
  ui.pauseBtn.addEventListener('click', () => {
    runner.pause();
    ui.pauseBtn.textContent = runner.paused() ? 'Continuar' : 'Pausar';
  });
  ui.skipBtn.addEventListener('click', () => runner.skip());
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && runner.phase() === 'running' && !runner.paused()) {
      runner.pause(true);
      ui.pauseBtn.textContent = 'Continuar';
    }
  });

  /* ---- environment info for the report ---- */
  function envInfo() {
    let video = null;
    try {
      const v = document.querySelector('video');
      if (v && v.videoWidth) {
        video = `${v.videoWidth}x${v.videoHeight}`;
        const tr = v.srcObject && v.srcObject.getVideoTracks && v.srcObject.getVideoTracks()[0];
        const st = tr && tr.getSettings ? tr.getSettings() : null;
        if (st && st.frameRate) video += ` @ ${Math.round(st.frameRate)} fps pedidos`;
      }
    } catch (e) { /* ignore */ }
    const r = canvas.getBoundingClientRect();
    return {
      date: new Date().toISOString().slice(0, 16).replace('T', ' '),
      input: inputKind === 'mouse' ? 'mouse (teclas simulam os sinais, NÃO é medição da câmera)' : 'câmera',
      ua: navigator.userAgent,
      canvas: `${canvas.width}x${canvas.height} (exibido em ${Math.round(r.width)}x${Math.round(r.height)} px)`,
      video: video || (inputKind === 'mouse' ? 'sem vídeo (mouse)' : 'indisponível'),
    };
  }

  /* ---- results page ---- */
  function el(tag, attrs, ...kids) {
    const e = document.createElement(tag);
    if (attrs) for (const [k, v] of Object.entries(attrs)) { if (k === 'class') e.className = v; else e.setAttribute(k, v); }
    for (const k of kids) { if (k === null || k === undefined) continue; e.append(k.nodeType ? k : document.createTextNode(String(k))); }
    return e;
  }
  function table(head, rows, cls) {
    const wrap = el('div', { class: 'tablewrap' });
    const t = el('table', cls ? { class: cls } : null);
    t.append(el('thead', null, el('tr', null, ...head.map((h) => el('th', null, h)))));
    t.append(el('tbody', null, ...rows.map((r) => el('tr', null, ...r.map((c) => (c && c.nodeType ? c : el('td', null, c)))))));
    wrap.append(t);
    return wrap;
  }
  const td = (text, cls) => el('td', cls ? { class: cls } : null, text);
  const vClass = (v) => ({ 'confiável': 'good', 'atenção': 'warn', 'problemático': 'bad' }[v] || 'none');

  function renderResults() {
    const res = runner.results();
    const sum = summarize(res);
    const env = envInfo();
    const body = ui.resultsBody;
    body.textContent = '';

    body.append(el('h3', null, 'Veredito por sinal'));
    const cards = el('div', { class: 'cards' });
    for (const s of SIGNS) {
      const m = sum.signs[s];
      cards.append(el('div', { class: `card ${vClass(m.verdict)}` },
        el('div', { class: 'cardhead' }, el('strong', null, signLabel(s)), el('span', { class: `badge ${vClass(m.verdict)}` }, m.verdict)),
        el('div', { class: 'cardsub' }, SIGN_INFO[s].hint),
        el('ul', null, ...m.reasons.map((r) => el('li', null, r)))));
    }
    body.append(cards);

    body.append(el('h3', null, 'Matriz de confusão (segurar 4 s, 2 vezes cada)'));
    body.append(el('p', { class: 'note' }, 'Cada linha é o sinal pedido; cada coluna é o que o motor leu, em % dos quadros novos da câmera. A diagonal é o acerto.'));
    body.append(table(['Pedido', ...READS.map((k) => (k === 'none' ? 'nada' : SIGN_INFO[k].label)), 'Quedas', 'Perdeu firme'],
      sum.confusion.map((row) => {
        const m = sum.signs[row.sign];
        return [td(signLabel(row.sign), 'rowhead'),
          ...READS.map((k) => td(fmtPct(row.pct[k]), k === row.sign ? 'diag' : (row.pct[k] > 5 ? 'off' : ''))),
          td(String(m.dropouts)), td(String(m.uncommits))];
      })));
    body.append(el('p', { class: 'note' }, 'Quedas = o sinal lido saiu do alvo e voltou. Perdeu firme = o sinal já confirmado (0,2 s) se perdeu.'));

    body.append(el('h3', null, 'Tempo para confirmar ao segurar'));
    body.append(el('p', { class: 'note' }, 'Contado do início da gravação até o sinal ficar confirmado. 0 s = você já estava firme quando a gravação começou; o que vale mesmo é o teste de trocas abaixo.'));
    body.append(table(['Sinal', 'Mediana', 'Pior', 'Sem confirmar'],
      SIGNS.map((s) => { const m = sum.signs[s]; return [td(signLabel(s), 'rowhead'), td(fmtSec(m.commitMedian)), td(fmtSec(m.commitWorst)), td(String(m.holdFails))]; })));

    body.append(el('h3', null, 'Trocas de sinal'));
    body.append(el('p', { class: 'note' }, 'Tempo da dica na tela até o novo sinal ficar confirmado. Inclui o seu tempo de reação (cerca de 0,3 a 0,6 s) mais os 0,2 s de confirmação; compare as trocas entre si, não com zero. "Falsos" = outro sinal que ficou confirmado no meio do caminho.'));
    body.append(table(['Troca', 'Ok', 'Mediana', 'Pior', 'Sem resposta', 'Falsos'],
      sum.transitions.map((t) => [
        td(transName(t.from, t.to), 'rowhead'),
        td(t.measured ? `${t.ok}/${t.trials}` : dash),
        td(fmtSec(t.median)), td(fmtSec(t.worst)),
        td(t.measured ? String(t.timeouts + t.noStart) : dash),
        td(t.measured ? (t.falseTotal ? Object.entries(t.falseMap).map(([k, n]) => `${signLabel(k)} x${n}`).join(', ') : '0') : dash, t.falseTotal ? 'off' : ''),
      ])));

    body.append(el('h3', null, 'Mão relaxada (10 s)'));
    if (sum.rest) {
      body.append(table(['', ...SIGNS.map(signLabel), 'Total'],
        [[td('Confirmações falsas', 'rowhead'), ...SIGNS.map((s) => td(String(sum.rest.falseCommits[s]), sum.rest.falseCommits[s] ? 'off' : '')), td(String(sum.rest.total))]]));
      body.append(el('p', { class: 'note' }, `Tempo com algum sinal confirmado: ${fmtNum(sum.rest.activeTime)} s de ${fmtNum(sum.rest.seconds, 0)} s.`));
    } else {
      body.append(el('p', { class: 'note' }, 'Bloco não medido.'));
    }

    body.append(el('h3', null, 'Rastreamento'));
    body.append(el('p', null, `${fmtNum(sum.fps)} quadros novos por segundo em média (quadros em que a câmera entregou uma nova leitura da mão, não os quadros da tela), maior intervalo entre dois quadros: ${sum.maxGap === null ? dash : `${(sum.maxGap * 1000).toFixed(0)} ms`}.`));

    body.append(el('h3', null, 'Critérios do veredito'));
    body.append(el('ul', { class: 'criteria' },
      el('li', null, el('span', { class: 'badge good' }, 'confiável'), ` acerto >= ${THRESHOLDS.okHold}%, ${THRESHOLDS.okRestFalse} disparos com a mão relaxada, nenhuma falha de confirmação, mediana nas trocas <= ${THRESHOLDS.slowMedian} s e menos de ${THRESHOLDS.okTransFalse} falsos nas trocas.`),
      el('li', null, el('span', { class: 'badge bad' }, 'problemático'), ` acerto < ${THRESHOLDS.badHold}%, ou ${THRESHOLDS.badRestFalse} ou mais disparos em repouso, ou ${THRESHOLDS.badFailRate * 100}% ou mais das tentativas sem confirmar.`),
      el('li', null, el('span', { class: 'badge warn' }, 'atenção'), ' qualquer coisa entre os dois.')));

    const txt = reportText(sum, env);
    ui.reportText.value = txt;
    ui.copyNote.textContent = '';
    return txt;
  }

  ui.copyBtn.addEventListener('click', async () => {
    const txt = ui.reportText.value;
    let ok = false;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) { await navigator.clipboard.writeText(txt); ok = true; }
    } catch (e) { ok = false; }
    if (ok) {
      ui.copyNote.textContent = 'Resultado copiado. Cole na conversa.';
    } else {
      ui.reportDetails.open = true;
      ui.reportText.focus();
      ui.reportText.select();
      ui.copyNote.textContent = 'Não consegui copiar sozinho: o texto abaixo está selecionado, use Ctrl+C.';
    }
  });

  /* ---- prompt text ---- */
  const KIND_NAME = { hold: 'Segurar', trans: 'Trocar', rest: 'Repouso' };
  function describePrompt(v, hand) {
    if (v.phase === 'idle') {
      return { block: 'Pronto', title: 'Mostre a mão para a câmera', sub: inputKind === 'mouse' ? 'Mova o mouse para dentro do quadro. O teste começa sozinho.' : 'O teste começa sozinho quando a sua mão aparecer. Afaste a mão da câmera até o contorno aparecer inteiro.', cls: '' };
    }
    if (v.phase === 'done') return { block: 'Concluído', title: 'Teste concluído', sub: 'Resultados abaixo.', cls: 'done' };
    const block = `Bloco ${v.blockIndex + 1} de ${v.blockCount} · ${KIND_NAME[v.kind]}`;
    const secs = (x) => x.toFixed(1).replace('.', ',');
    if (v.kind === 'hold') {
      const info = SIGN_INFO[v.target];
      if (v.step === 'ready') return { block, title: `Prepare: ${info.label}`, sub: `${info.hint}. Gravando em ${secs(v.timeLeft)} s`, cls: 'ready' };
      return { block, title: `Segure: ${info.label}`, sub: `${info.hint}. Gravando… ${secs(v.timeLeft)} s`, cls: 'rec' };
    }
    if (v.kind === 'rest') {
      if (v.step === 'ready') return { block, title: 'Prepare: relaxe a mão', sub: `Mão relaxada, sem fazer sinal. Gravando em ${secs(v.timeLeft)} s`, cls: 'ready' };
      return { block, title: 'Mão relaxada, sem fazer sinal', sub: `Deixe a mão parada, como se não estivesse jogando. ${secs(v.timeLeft)} s`, cls: 'rec' };
    }
    const tn = `troca ${v.trial} de ${v.trials}`;
    if (v.step === 'wait') {
      const info = SIGN_INFO[v.from];
      return { block, title: v.from === 'none' ? 'Relaxe a mão (sem sinal)' : `Faça: ${info.label}`, sub: `${info.hint}. Segure firme até a barra encher · ${tn}`, cls: 'ready' };
    }
    if (v.step === 'cue') {
      return { block, title: `AGORA: ${signLabel(v.to)}`, sub: `${SIGN_INFO[v.to].hint}. Troque o mais rápido que conseguir`, cls: 'cue' };
    }
    const o = v.lastOutcome;
    if (o && o.status === 'ok') return { block, title: `Boa: ${o.time.toFixed(2)} s`, sub: o.falseCommits.length ? `Passou por: ${o.falseCommits.map(signLabel).join(', ')} (sinal falso)` : 'Sem sinal falso no caminho', cls: 'ok' };
    return { block, title: 'Não deu tempo', sub: o && o.status === 'noStart' ? 'Não consegui ler o sinal inicial. Seguindo.' : 'O novo sinal não foi confirmado. Seguindo.', cls: 'fail' };
  }

  /* ---- canvas ---- */
  function drawTarget(v, t) {
    const sign = v.target;
    if (!sign) return;
    const info = SIGN_INFO[sign];
    const color = SIGN_COLOR[sign];
    const x = 24, y = 24, w = 330, h = 440;
    g.save();
    g.fillStyle = 'rgba(8,22,28,0.78)';
    g.fillRect(x, y, w, h);
    const flash = v.cue ? 0.5 + 0.5 * Math.sin(t * 18) : 0;
    g.lineWidth = v.cue ? 10 : 4;
    g.strokeStyle = v.cue ? `rgba(255,${Math.round(200 + 55 * flash)},60,1)` : color;
    g.strokeRect(x, y, w, h);
    const unit = poseHand(info.pose, t);
    const pts = placeHand(unit, x + w / 2, y + 205, 300);
    drawHandGhost(g, pts, { state: 'ok', color, highlight: info.highlight, alpha: 1 });
    g.fillStyle = color;
    g.font = 'bold 50px system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'alphabetic';
    g.fillText(info.label, x + w / 2, y + 392);
    g.fillStyle = '#c9dde2';
    g.font = '28px system-ui, sans-serif';
    g.fillText(info.short, x + w / 2, y + 428);
    g.restore();
  }

  function drawScene(v, hand, t) {
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalAlpha = 1;
    g.clearRect(0, 0, W, H);
    g.fillStyle = '#0c1a20';
    g.fillRect(0, 0, W, H);
    g.strokeStyle = 'rgba(127,255,212,0.06)';
    g.lineWidth = 1;
    g.beginPath();
    for (let x = 0; x <= W; x += 80) { g.moveTo(x, 0); g.lineTo(x, H); }
    for (let y = 0; y <= H; y += 80) { g.moveTo(0, y); g.lineTo(W, y); }
    g.stroke();

    ghost.draw(g, hand, { state: hand.present && hand.held ? 'weak' : 'ok' });

    if (v.phase === 'running' && v.target) drawTarget(v, t);

    g.save();
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    if (v.phase === 'running' && v.cue) {
      const flash = 0.5 + 0.5 * Math.sin(t * 18);
      g.strokeStyle = `rgba(255,${Math.round(190 + 60 * flash)},60,0.95)`;
      g.lineWidth = 16;
      g.strokeRect(8, 8, W - 16, H - 16);
      g.fillStyle = 'rgba(8,22,28,0.8)';
      g.fillRect(W / 2 - 330, 40, 660, 96);
      g.fillStyle = '#ffd24a';
      g.font = 'bold 66px system-ui, sans-serif';
      g.fillText(`AGORA: ${signLabel(v.to).toUpperCase()}`, W / 2, 90);
    } else if (v.phase === 'idle') {
      g.fillStyle = 'rgba(8,22,28,0.8)';
      g.fillRect(W / 2 - 400, 40, 800, 96);
      g.fillStyle = '#e8f4f2';
      g.font = 'bold 56px system-ui, sans-serif';
      g.fillText('Mostre a mão para começar', W / 2, 90);
    }
    // live read / committed chips
    g.font = 'bold 36px system-ui, sans-serif';
    g.textAlign = 'left';
    g.fillStyle = 'rgba(8,22,28,0.8)';
    g.fillRect(W - 560, H - 130, 540, 110);
    g.fillStyle = '#9fb4bb';
    g.fillText('lido', W - 540, H - 98);
    g.fillText('confirmado', W - 540, H - 50);
    g.fillStyle = SIGN_COLOR[readNow];
    g.fillText(signLabel(readNow), W - 290, H - 98);
    g.fillStyle = SIGN_COLOR[committedNow];
    g.fillText(committedNow === 'none' ? dash : signLabel(committedNow), W - 290, H - 50);
    // commit progress of the sign being read
    const prog = committer.progress();
    if (prog > 0 && prog < 1) {
      g.fillStyle = 'rgba(255,255,255,0.15)';
      g.fillRect(W - 540, H - 28, 500, 8);
      g.fillStyle = SIGN_COLOR[readNow];
      g.fillRect(W - 540, H - 28, 500 * prog, 8);
    }
    if (v.paused) {
      g.fillStyle = 'rgba(0,10,14,0.7)';
      g.fillRect(0, 0, W, H);
      g.fillStyle = '#fff';
      g.textAlign = 'center';
      g.font = 'bold 84px system-ui, sans-serif';
      g.fillText('Pausado', W / 2, H / 2);
    }
    g.restore();
  }

  /* ---- frame loop ---- */
  function frame(ts) {
    window.requestAnimationFrame(frame);
    if (!input || input.status() !== 'ready') {
      if (!ui.stage.hidden) { g.fillStyle = '#0c1a20'; g.fillRect(0, 0, W, H); }
      return;
    }
    if (t0 === null) { t0 = ts; last = ts; }
    const t = (ts - t0) / 1000;
    const dt = Math.min(Math.max((ts - last) / 1000, 0), 0.25);
    last = ts;
    try {
      frameFlag = false;
      const hand = input.read(t);
      lastHand = hand;
      const newFrame = frameFlag;
      readNow = readSign(hand);
      committedNow = committer.update(dt, readNow);
      ghost.update(dt, hand);

      if (liveWindowStart === null) liveWindowStart = ts;
      if (ts - liveWindowStart >= 1000) {
        liveFps = (liveFrames * 1000) / (ts - liveWindowStart);
        liveFrames = 0;
        liveWindowStart = ts;
      }

      if (wantTest && runner.phase() === 'idle') {
        handSeenFor = hand.present ? handSeenFor + dt : 0;
        if (handSeenFor >= AUTOSTART_HAND_S) { runner.start(); wantTest = false; }
      }
      runner.tick(dt, { read: readNow, committed: committedNow, newFrame });
      const v = runner.view();
      lastView = v;

      if (v.phase === 'done' && !showedResults) {
        showedResults = true;
        renderResults();
        ui.results.hidden = false;
        ui.results.scrollIntoView({ behavior: 'smooth' });
      }

      drawScene(v, hand, t);

      const p = describePrompt(v, hand);
      if (ui.blockLine.textContent !== p.block) ui.blockLine.textContent = p.block;
      if (ui.promptTitle.textContent !== p.title) ui.promptTitle.textContent = p.title;
      if (ui.promptSub.textContent !== p.sub) ui.promptSub.textContent = p.sub;
      const cls = `prompt ${p.cls}`;
      if (ui.promptBox.className !== cls) ui.promptBox.className = cls;
      const barV = v.kind === 'trans' && v.step === 'wait' ? v.stable : (v.step === 'cue' ? Math.min(1, v.cueAge / v.stepDuration) : (v.stepDuration ? 1 - v.timeLeft / v.stepDuration : 0));
      ui.bar.style.width = `${Math.round(barV * 100)}%`;
      ui.progress.style.width = `${Math.round(v.progress * 100)}%`;
      const running = v.phase === 'running';
      ui.pauseBtn.disabled = !running;
      ui.skipBtn.disabled = !running;
      ui.restartBtn.disabled = v.phase === 'idle';

      setRo('mode', inputKind === 'mouse' ? 'mouse' : 'câmera');
      setRo('pose', hand.pose);
      setRo('held', `${hand.poseHeld.toFixed(1)} s`);
      setRo('point', hand.point && hand.point.active ? 'sim' : 'não');
      setRo('pinch', hand.pinch ? 'sim' : 'não');
      setRo('hands', `${hand.hands ? hand.hands.length : 0}${hand.present && hand.held ? ' (sem leitura nova)' : ''}`);
      setRo('read', signLabel(readNow));
      setRo('committed', committedNow === 'none' ? dash : signLabel(committedNow));
      setRo('fps', liveFps === null ? dash : `${liveFps.toFixed(0)} /s`);
    } catch (e) {
      console.error('[calibra] frame error:', e);
    }
  }

  window.requestAnimationFrame(frame);
  window.__calibra = { runner, committer, get input() { return input; }, renderResults };

  if (mouseParam) {
    setMsg('Modo mouse: teclas 1 punho, 2 palma, 4 polegar, 5 apontar, 0 nada. Serve para testar o fluxo; não mede a câmera.', 'info');
  }
}

if (typeof document !== 'undefined' && typeof window !== 'undefined' && document.getElementById && document.getElementById('view')) boot();

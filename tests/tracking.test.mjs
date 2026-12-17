// Tracking monitor tests (src/ui/tracking.js). node:test + node:assert only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TUNING, createTrackingMonitor } from '../src/ui/tracking.js';
import { makeHand, emptyHand } from './helpers.mjs';

const DT = 1 / 60;
const present = (o = {}) => makeHand({ present: true, x: 0.5, y: 0.5, ...o });
const NONE = emptyHand();

// Feed `seconds` of the same hand; returns the last result.
function feed(mon, seconds, hand) {
  let r = null;
  const n = Math.max(1, Math.round(seconds / DT));
  for (let i = 0; i < n; i++) r = mon.update(DT, hand);
  return r;
}

test('tuning exposes the documented keys', () => {
  assert.equal(TUNING.weakEdge, 0.04);
  assert.equal(TUNING.lostAfter, 0);
  assert.equal(TUNING.pauseAfter, 1);
  assert.equal(TUNING.resumeHold, 0.6);
});

test('never until the first present hand, and it never pauses', () => {
  const m = createTrackingMonitor();
  const r = feed(m, 5, NONE);
  assert.equal(r.state, 'never');
  assert.equal(r.paused, false);
  assert.equal(r.justFound, false);
  assert.equal(r.justLost, false);
  assert.equal(r.resume, 0);
  assert.ok(r.since > 4);
});

test('never -> ok sets justFound on exactly one frame', () => {
  const m = createTrackingMonitor();
  feed(m, 0.5, NONE);
  const first = m.update(DT, present());
  assert.equal(first.state, 'ok');
  assert.equal(first.justFound, true);
  assert.equal(first.justLost, false);
  assert.equal(first.since, 0);
  const second = m.update(DT, present());
  assert.equal(second.justFound, false);
  assert.ok(second.since > 0);
});

test('weak when the hand is held or within weakEdge of an edge', () => {
  const m = createTrackingMonitor();
  assert.equal(m.update(DT, present()).state, 'ok');
  assert.equal(m.update(DT, present({ held: true })).state, 'weak');
  assert.equal(m.update(DT, present()).state, 'ok');
  assert.equal(m.update(DT, present({ x: 0.03 })).state, 'weak');
  assert.equal(m.update(DT, present({ x: 0.97 })).state, 'weak');
  assert.equal(m.update(DT, present({ y: 0.02 })).state, 'weak');
  assert.equal(m.update(DT, present({ y: 0.99 })).state, 'weak');
  assert.equal(m.update(DT, present({ x: 0.05, y: 0.95 })).state, 'ok');
});

test('first sight at an edge counts as found (never -> weak)', () => {
  const m = createTrackingMonitor();
  const r = m.update(DT, present({ x: 0.01 }));
  assert.equal(r.state, 'weak');
  assert.equal(r.justFound, true);
});

test('ok -> lost flags justLost once; lost -> ok flags justFound once', () => {
  const m = createTrackingMonitor();
  feed(m, 0.3, present());
  const lost = m.update(DT, NONE);
  assert.equal(lost.state, 'lost');
  assert.equal(lost.justLost, true);
  assert.equal(lost.justFound, false);
  assert.equal(m.update(DT, NONE).justLost, false);
  const back = m.update(DT, present());
  assert.equal(back.state, 'ok');
  assert.equal(back.justFound, true);
  assert.equal(back.justLost, false);
  assert.equal(m.update(DT, present()).justFound, false);
});

test('held -> lost also flags justLost', () => {
  const m = createTrackingMonitor();
  feed(m, 0.2, present());
  m.update(DT, present({ held: true }));
  const r = m.update(DT, NONE);
  assert.equal(r.state, 'lost');
  assert.equal(r.justLost, true);
});

test('since counts seconds in the current state and restarts on change', () => {
  const m = createTrackingMonitor();
  m.update(DT, present());
  const r = feed(m, 1, present());
  assert.ok(Math.abs(r.since - 1) < 0.05, `since ${r.since}`);
  assert.equal(m.update(DT, NONE).since, 0);
});

test('lostAfter delays the lost state', () => {
  const m = createTrackingMonitor({ lostAfter: 0.5 });
  feed(m, 0.2, present());
  assert.notEqual(m.update(DT, NONE).state, 'lost');
  const r = feed(m, 0.6, NONE);
  assert.equal(r.state, 'lost');
});

test('paused arms after pauseAfter seconds lost, not before', () => {
  const m = createTrackingMonitor();
  feed(m, 0.3, present());
  let r = feed(m, 0.9, NONE);
  assert.equal(r.state, 'lost');
  assert.equal(r.paused, false);
  r = feed(m, 0.2, NONE);
  assert.equal(r.paused, true);
  assert.equal(r.resume, 0);
});

test('paused never arms when no hand was ever seen', () => {
  const m = createTrackingMonitor();
  assert.equal(feed(m, 30, NONE).paused, false);
});

test('resume needs the hand continuously back for resumeHold', () => {
  const m = createTrackingMonitor();
  feed(m, 0.3, present());
  feed(m, 1.5, NONE);
  let r = m.update(DT, present());
  assert.equal(r.paused, true);
  assert.ok(r.resume > 0 && r.resume < 0.1, `resume ${r.resume}`);
  r = feed(m, 0.3, present());
  assert.equal(r.paused, true);
  assert.ok(r.resume > 0.4 && r.resume < 0.7, `resume ${r.resume}`);
  r = feed(m, 0.4, present());
  assert.equal(r.paused, false);
  assert.equal(r.resume, 0);
  assert.equal(r.state, 'ok');
});

test('a weak hand counts as back for the resume countdown', () => {
  const m = createTrackingMonitor();
  feed(m, 0.3, present());
  feed(m, 1.5, NONE);
  const r = feed(m, 0.7, present({ x: 0.01 }));
  assert.equal(r.state, 'weak');
  assert.equal(r.paused, false);
});

test('a new loss during the countdown resets it', () => {
  const m = createTrackingMonitor();
  feed(m, 0.3, present());
  feed(m, 1.5, NONE);
  let r = feed(m, 0.45, present());
  assert.equal(r.paused, true);
  assert.ok(r.resume > 0.6);
  r = m.update(DT, NONE);
  assert.equal(r.paused, true);
  assert.equal(r.resume, 0);
  // 0.45 s back is not enough any more: the countdown restarted from zero
  r = feed(m, 0.45, present());
  assert.equal(r.paused, true);
  r = feed(m, 0.3, present());
  assert.equal(r.paused, false);
});

test('after resuming, a fresh loss needs pauseAfter again', () => {
  const m = createTrackingMonitor();
  feed(m, 0.3, present());
  feed(m, 1.5, NONE);
  feed(m, 1, present());
  assert.equal(feed(m, 0.5, NONE).paused, false);
  assert.equal(feed(m, 0.7, NONE).paused, true);
});

test('reset() returns to never, unpaused, with no memory of a hand', () => {
  const m = createTrackingMonitor();
  feed(m, 0.3, present());
  feed(m, 1.5, NONE);
  assert.equal(m.update(DT, NONE).paused, true);
  m.reset();
  let r = m.update(DT, NONE);
  assert.equal(r.state, 'never');
  assert.equal(r.paused, false);
  assert.equal(feed(m, 5, NONE).paused, false);
  r = m.update(DT, present());
  assert.equal(r.justFound, true);
});

test('options override the tuning per instance without touching the shared one', () => {
  const m = createTrackingMonitor({ pauseAfter: 0.2, resumeHold: 0.1 });
  feed(m, 0.2, present());
  assert.equal(feed(m, 0.3, NONE).paused, true);
  assert.equal(feed(m, 0.2, present()).paused, false);
  assert.equal(TUNING.pauseAfter, 1);
});

test('tolerates a missing hand argument and a bad dt', () => {
  const m = createTrackingMonitor();
  assert.equal(m.update(DT, undefined).state, 'never');
  assert.doesNotThrow(() => m.update(NaN, present()));
  assert.doesNotThrow(() => m.update(-1, null));
});

test('edgeExempt: a hand at the edge inside an exempt area is ok, not weak', () => {
  const m = createTrackingMonitor({ edgeExempt: (h) => h.x > 0.9 && h.y < 0.1 });
  assert.equal(m.update(0.016, makeHand({ present: true, x: 0.99, y: 0.02 })).state, 'ok');
  assert.equal(m.update(0.016, makeHand({ present: true, x: 0.99, y: 0.5 })).state, 'weak');
});

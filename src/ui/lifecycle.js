// Game lifecycle: open / close / update / draw. Pure and Node-testable. See CONTRACTS.md section 6.

const MAX_DT = 0.05;

export function createLifecycle({ games, makeCtx }) {
  let cur = null;          // { id, meta, game }
  let busy = false;        // inside the current game's update() or draw()
  let pendingExit = null;  // entry whose exit() was requested while busy

  function teardown() {
    const entry = cur;
    cur = null;
    pendingExit = null;
    if (entry && entry.game && typeof entry.game.stop === 'function') entry.game.stop();
  }

  function requestExit(entry) {
    if (cur !== entry) return; // stale ctx from a game that is already closed
    if (busy) pendingExit = entry;
    else teardown();
  }

  function flushExit() {
    if (pendingExit && pendingExit === cur) teardown();
    else pendingExit = null;
  }

  function open(id) {
    const mod = games.find((m) => m && m.meta && m.meta.id === id);
    if (!mod) return false;
    teardown();
    const entry = { id: mod.meta.id, meta: mod.meta, game: null };
    const ctx = makeCtx(() => requestExit(entry));
    entry.game = mod.createGame(ctx);
    cur = entry;
    entry.game.start();
    return true;
  }

  function close() {
    teardown();
  }

  function current() {
    return cur ? { id: cur.id, meta: cur.meta, game: cur.game } : null;
  }

  function update(dt, hand) {
    if (!cur) return;
    const entry = cur;
    const step = dt > 0 ? Math.min(dt, MAX_DT) : 0;
    busy = true;
    try {
      entry.game.update(step, hand);
    } finally {
      busy = false;
    }
    flushExit();
  }

  function draw(g) {
    if (!cur) return;
    busy = true;
    try {
      cur.game.draw(g);
    } finally {
      busy = false;
    }
    flushExit();
  }

  return { open, close, current, update, draw };
}

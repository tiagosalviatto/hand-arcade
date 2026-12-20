// Duelo Online: two humans duel with the four signs of the spell duel, over a 4-digit room code.
// Contract: CONTRACTS.md v7, section 18. This file is only the game interface; the lobby state machine and the
// host / guest netcode live in ./versus/session.js, the rules in ./versus/rules.js, the look in ./versus/view.js.
import { createView } from './versus/view.js';
import { TEXT } from './versus/text.js';
import { TUNING } from './versus/rules.js';
import { createSession } from './versus/session.js';

export const meta = { id: 'versus', title: 'Duelo Online', icon: 'icon_versus' };

export { TEXT, TUNING };

// ctx.net (section 16) is read when the game starts: without it, or when it is not configured, the game shows
// TEXT.offline and only the exit button works.
export function createGame(ctx) {
  const view = createView(ctx, { TUNING, TEXT });
  const session = createSession(ctx, view);
  session.start();
  return session;
}

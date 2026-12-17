// Game registry. The shell lists these on the desktop, in this order.
import * as rps from './rps.js';
import * as duel from './duel.js';
import * as slice from './slice.js';
import * as spell from './spell.js';

export const GAMES = [rps, duel, slice, spell];

export function findGame(id) {
  return GAMES.find((game) => game.meta.id === id) || null;
}

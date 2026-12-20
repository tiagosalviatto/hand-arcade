// Game registry. The shell lists these on the desktop, in this order.
import * as rps from './rps.js';
import * as slice from './slice.js';
import * as spell from './spell.js';
import * as versus from './versus.js';

export const GAMES = [rps, spell, versus, slice];

export function findGame(id) {
  return GAMES.find((game) => game.meta.id === id) || null;
}

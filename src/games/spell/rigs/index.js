// Villain rigs of the spell duel, by villain id. Every rig has the signature and the pose object of
// drawPrinter (../printer.js): draw(g, x, y, size, pose). See CONTRACTS.md "v6".
import { drawPrinter } from '../printer.js';
import { drawMonitor } from './monitor.js';
import { drawServer } from './server.js';

export const RIGS = { printer: drawPrinter, monitor: drawMonitor, server: drawServer };

export function rigFor(id) {
  return RIGS[id] || drawPrinter;
}

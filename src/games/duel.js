// STUB — replaced by the Duel game task. See SPEC.md section 2.
import { createStubGame } from './stub.js';

export const meta = { id: 'duel', title: 'Duelo com a Impressora', icon: 'icon_duel' };
export const TUNING = {};
export function createGame(ctx) { return createStubGame(ctx, meta.title); }

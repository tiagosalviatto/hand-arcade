// STUB — replaced by the RPS game task. See SPEC.md section 1.
import { createStubGame } from './stub.js';

export const meta = { id: 'rps', title: 'Pedra, Papel, Tesoura', icon: 'icon_rps' };
export const TUNING = {};
export function createGame(ctx) { return createStubGame(ctx, meta.title); }

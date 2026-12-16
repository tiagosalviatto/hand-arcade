// STUB — replaced by the Slicing game task. See SPEC.md section 3.
import { createStubGame } from './stub.js';

export const meta = { id: 'slice', title: 'Corte de Custos', icon: 'icon_slice' };
export const TUNING = {};
export function createGame(ctx) { return createStubGame(ctx, meta.title); }

// Question bank of the oral quiz. Every answer is an integer 0..10. Pure: randomness only from the rng passed in.
// Tiers go from plain sums to two-step algebra and short logic. `extra` = seconds added to the timer for
// questions that take longer to READ (not to solve).

const int = (rng, lo, hi) => lo + Math.floor(rng() * (hi - lo + 1));
const pick = (rng, list) => list[Math.min(list.length - 1, Math.floor(rng() * list.length))];
const q = (text, answer, kind, extra = 0) => ({ text, answer, kind, extra });

// ---- tier 1: sums and subtractions
function sum(rng) {
  const ans = int(rng, 2, 10);
  const a = int(rng, 1, ans - 1);
  return q(`${a} + ${ans - a}`, ans, 'soma');
}
function sub(rng) {
  const ans = int(rng, 0, 9);
  const b = int(rng, 1, 9);
  return q(`${ans + b} − ${b}`, ans, 'subtração');
}

// ---- tier 2: missing term
function missing(rng) {
  const ans = int(rng, 2, 10);
  const b = int(rng, 1, 9);
  const form = int(rng, 0, 2);
  if (form === 0) return q(`${b} + ? = ${ans + b}`, ans, 'termo faltando');
  if (form === 1) { const s = int(rng, 1, ans - 1); return q(`? − ${s} = ${ans - s}`, ans, 'termo faltando'); }
  return q(`${ans + b} − ? = ${b}`, ans, 'termo faltando');
}

// ---- tier 3: times tables whose answer fits two hands, exact divisions
const PRODUCTS = [[2, 2], [2, 3], [2, 4], [2, 5], [3, 3], [3, 2], [4, 2], [5, 2], [1, 7], [0, 6], [3, 1]];
function times(rng) {
  const [a, b] = pick(rng, PRODUCTS);
  return q(`${a} × ${b}`, a * b, 'multiplicação');
}
function divide(rng) {
  const ans = int(rng, 2, 10);
  const d = int(rng, 2, 9);
  return q(`${ans * d} ÷ ${d}`, ans, 'divisão');
}

// ---- tier 4: one-step equations
function oneStep(rng) {
  const x = int(rng, 1, 10);
  const form = int(rng, 0, 3);
  if (form === 0) { const b = int(rng, 2, 9); return q(`x + ${b} = ${x + b}`, x, 'equação 1 passo'); }
  if (form === 1) { const b = int(rng, 1, Math.max(1, x - 1)); return q(`x − ${b} = ${x - b}`, x, 'equação 1 passo'); }
  if (form === 2) { const k = int(rng, 2, 9); return q(`${k}x = ${k * x}`, x, 'equação 1 passo'); }
  const k = int(rng, 2, 5);
  return q(`${k * x} ÷ x = ${k}`, x, 'equação 1 passo');
}

// ---- tier 5: sequences, double and half
function sequence(rng) {
  const form = int(rng, 0, 2);
  if (form === 0) {            // rising arithmetic
    const step = int(rng, 1, 3);
    const ans = int(rng, 3 * step + 1, 10);
    return q(`${ans - 3 * step}, ${ans - 2 * step}, ${ans - step}, ?`, ans, 'sequência', 1);
  }
  if (form === 1) {            // falling arithmetic
    const step = int(rng, 2, 5);
    const ans = int(rng, 0, 8);
    return q(`${ans + 3 * step}, ${ans + 2 * step}, ${ans + step}, ?`, ans, 'sequência', 1);
  }
  return pick(rng, [
    q('1, 2, 4, ?', 8, 'sequência', 1), q('80, 40, 20, ?', 10, 'sequência', 1),
    q('64, 32, 16, ?', 8, 'sequência', 1), q('27, 9, 3, ?', 1, 'sequência', 1),
  ]);
}
function halfDouble(rng) {
  if (rng() < 0.5) { const ans = int(rng, 2, 10); return q(`Metade de ${ans * 2}`, ans, 'metade e dobro', 0.5); }
  const n = int(rng, 1, 5);
  return q(`Dobro de ${n}`, n * 2, 'metade e dobro', 0.5);
}

// ---- tier 6: two-step equations and order of operations
function twoStep(rng) {
  const x = int(rng, 1, 10);
  const k = int(rng, 2, 5);
  const b = int(rng, 1, 9);
  if (rng() < 0.5) return q(`${k}x + ${b} = ${k * x + b}`, x, 'equação 2 passos', 1);
  if (k * x - b < 0) return q(`${k}x + ${b} = ${k * x + b}`, x, 'equação 2 passos', 1);
  return q(`${k}x − ${b} = ${k * x - b}`, x, 'equação 2 passos', 1);
}
function order(rng) {
  const form = int(rng, 0, 2);
  if (form === 0) {            // a + b × c
    const b = int(rng, 2, 3); const c = int(rng, 1, 3); const a = int(rng, 0, 10 - b * c);
    return q(`${a} + ${b} × ${c}`, a + b * c, 'ordem das operações', 1);
  }
  if (form === 1) {            // a − b × c
    const b = int(rng, 2, 4); const c = int(rng, 2, 4); const ans = int(rng, 0, 9);
    return q(`${ans + b * c} − ${b} × ${c}`, ans, 'ordem das operações', 1);
  }
  const d = int(rng, 2, 4); const ans = int(rng, 1, 6); const b = int(rng, 1, 9);
  return q(`(${ans * d + b} − ${b}) ÷ ${d}`, ans, 'ordem das operações', 1);
}

// ---- tier 7: powers, roots, percentages and short logic
const LOGIC = [
  q('√49', 7, 'raiz'), q('√81', 9, 'raiz'), q('√36', 6, 'raiz'), q('√100', 10, 'raiz'), q('√16', 4, 'raiz'),
  q('3²', 9, 'potência'), q('2³', 8, 'potência'), q('2² + 2²', 8, 'potência', 1), q('3² − 2³', 1, 'potência', 1),
  q('x² = 64  (x > 0)', 8, 'potência', 1), q('x² = 25  (x > 0)', 5, 'potência', 1),
  q('10% de 70', 7, 'porcentagem', 1), q('20% de 40', 8, 'porcentagem', 1), q('25% de 36', 9, 'porcentagem', 1),
  q('50% de 18', 9, 'porcentagem', 1), q('5% de 100', 5, 'porcentagem', 1),
  q('Três quartos de 12', 9, 'lógica', 2), q('Um terço de 27', 9, 'lógica', 2),
  q('Média de 4, 6 e 8', 6, 'lógica', 2), q('Média de 2 e 10', 6, 'lógica', 2),
  q('1, 1, 2, 3, 5, ?', 8, 'lógica', 2), q('1, 4, 9, ?  (÷ 2)', 8, 'lógica', 3),
  q('Lados de um triângulo + lados de um quadrado', 7, 'lógica', 3),
  q('Uma dúzia menos cinco', 7, 'lógica', 2), q('Meia dúzia mais três', 9, 'lógica', 2),
  q('Minutos em um sexto de hora', 10, 'lógica', 3),
  q('Quantos números primos até 10?', 4, 'lógica', 3),
  q('x ÷ 3 + 2 = 5', 9, 'equação 2 passos', 1), q('2(x + 1) = 12', 5, 'equação 2 passos', 1),
  q('Dias úteis em duas semanas', 10, 'lógica', 2),
];
function logic(rng) { return pick(rng, LOGIC); }

export const TIERS = [
  { name: 'Soma e subtração', gens: [sum, sub] },
  { name: 'Termo faltando', gens: [missing] },
  { name: 'Multiplicação e divisão', gens: [times, divide] },
  { name: 'Equação de 1 passo', gens: [oneStep] },
  { name: 'Sequências, metade e dobro', gens: [sequence, halfDouble] },
  { name: 'Equação de 2 passos e ordem', gens: [twoStep, order] },
  { name: 'Potências, % e lógica', gens: [logic] },
];

// Tier (0-based) -> a fresh question, never the text in `avoid`.
export function makeQuestion(tier, rng, avoid = '') {
  const t = TIERS[Math.max(0, Math.min(TIERS.length - 1, tier | 0))];
  let out = null;
  for (let tries = 0; tries < 6; tries++) {
    out = pick(rng, t.gens)(rng);
    if (out.text !== avoid && Number.isInteger(out.answer) && out.answer >= 0 && out.answer <= 10) break;
  }
  return { ...out, tier: TIERS.indexOf(t) };
}

// Which tier question number `n` (0-based) comes from: the highest unlocked tier most of the time, an
// earlier one otherwise (so the easy ones keep coming back as breathers).
export function tierFor(n, rng, { tierEvery = 3, topChance = 0.6 } = {}) {
  const top = Math.min(TIERS.length - 1, Math.floor(n / tierEvery));
  if (top === 0 || rng() < topChance) return top;
  return Math.min(top - 1, Math.floor(rng() * top));
}

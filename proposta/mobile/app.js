// Phone-first validation page for the UX revamp proposal.
// Each screen is a card: animated prototype (with a before/after switch), what changes, verdict.

const MODULES = {
  ghost: () => import('./p/mock/ghost.js'),
  rps: () => import('./p/mock/rps.js'),
  duel: () => import('./p/mock/duel.js'),
  slice: () => import('./p/mock/slice.js'),
  desktop: () => import('./p/mock/desktop.js'),
};

const SCREENS = [
  {
    id: 'mao', title: 'Contorno da mão',
    sub: 'A peça central: você vê a própria mão, e a cor diz o estado do rastreio.',
    views: [{ label: 'Estados', mock: 'ghost.mountGhostStates' }],
    caption: 'Cinco estados: neutro, lendo a pose, reconhecida, rastreio fraco, perdida. Mão sintética.',
    changes: [
      ['Aparece nos momentos que importam', 'primeira detecção, leitura de pose, perda e retomada.'],
      ['Recua durante a ação', 'vira um cursor discreto para não cobrir o jogo.'],
      ['Mão perdida pausa o jogo', 'o contorno congela, fica vermelho e uma mão fantasma mostra o que fazer.'],
    ],
  },
  {
    id: 'desktop', title: 'Desktop e navegação',
    sub: 'O menu ganha entrada, resposta ao cursor e um indicador permanente de rastreio.',
    views: [{ label: 'Depois', mock: 'desktop.mountAfter' }, { label: 'Antes', mock: 'desktop.mountBefore' }],
    caption: 'Entrada estilo BIOS, "Mão detectada!", ícone magnético, janela que abre do ícone, aviso de perda.',
    changes: [
      ['Indicador de mão na barra de tarefas', 'sempre visível: detectada, fraca ou sem mão.'],
      ['Cursor em anel que fecha com a pinça', 'você vê a pinça se formando antes de ela disparar.'],
      ['Ícones magnéticos e janelas que abrem do ícone', 'em 260 ms, e voltam em 190 ms.'],
    ],
  },
  {
    id: 'jokenpo', title: 'Pedra, Papel, Tesoura',
    sub: 'De um "?" e um número para um duelo de mãos com ritmo e clímax.',
    views: [{ label: 'Depois', mock: 'rps.mountAfter' }, { label: 'Antes', mock: 'rps.mountBefore' }],
    caption: 'Entrada, "JO… KEN… PÔ!", revelação, vitória, derrota e uma perda de rastreio.',
    changes: [
      ['Sua mão em contorno na arena', 'grande, do seu lado, durante toda a rodada.'],
      ['"JO… KEN… PÔ!" em três batidas', 'as duas mãos balançam juntas; a ficha "EU VEJO" mostra a pose lida.'],
      ['O computador vira personagem', 'um monitor com rosto, convencido quando ganha e chocado quando perde.'],
    ],
  },
  {
    id: 'impressora', title: 'Duelo com a Impressora',
    sub: 'A impressora deixa de ser três desenhos fixos e vira uma personagem que reage.',
    views: [
      { label: 'Depois', mock: 'duel.mountAfter' },
      { label: 'Expressões', mock: 'duel.mountExpressions' },
      { label: 'Antes', mock: 'duel.mountBefore' },
    ],
    caption: 'Uma luta completa: firewall, onda de choque, tiro duplo, fúria, dano e café.',
    changes: [
      ['Impressora animada por partes', 'olhos, sobrancelhas, boca, bandeja e visor se movem; oito estados.'],
      ['Cada ataque tem cor e pose próprias', 'dá para reagir sem ler o texto.'],
      ['Sua mão é o personagem', 'escudo, onda de choque e tiros saem do contorno da mão.'],
    ],
  },
  {
    id: 'corte', title: 'Corte de Custos',
    sub: 'Cortar passa a ter peso, e errar passa a ter consequência visível.',
    views: [{ label: 'Depois', mock: 'slice.mountAfter' }, { label: 'Antes', mock: 'slice.mountBefore' }],
    caption: 'Cortes com destroços, combo, carimbo de advertência e o gerente espiando.',
    changes: [
      ['Destroços por objeto', 'café que mancha a mesa, cacos do CD, faísca do monitor, teclas voando.'],
      ['Combo que cresce', 'contador, faixa "COMBO x3!" e som subindo a cada acerto.'],
      ['Advertência como carimbo', 'bate na tela com tremor; o gerente se aproxima a cada uma.'],
    ],
  },
];

// ---- state (survives reloads on this phone, and a republish of the page) ----
const KEY = 'revamp-validacao-v1';
const fresh = () => ({ verdict: {}, notes: {}, sel: 'sel-pinca', escopo: 'escopo-duas', clarao: 'clarao-suave', obs: '' });
let state = fresh();
function load(data) {
  let saved = data && Object.keys(data).length ? data : null;
  if (!saved) { try { saved = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { saved = null; } }
  if (saved && typeof saved === 'object') state = { ...fresh(), ...saved, verdict: { ...(saved.verdict || {}) }, notes: { ...(saved.notes || {}) } };
}
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* storage may be unavailable */ }
}

// ---- prototype mounting: only the canvas on screen animates ----
const running = new Map(); // canvas -> stop | null
const reduceMotion = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

async function mount(canvas) {
  if (running.has(canvas)) return;
  running.set(canvas, null);
  const spec = canvas.dataset.mock;
  const [modName, fnName] = spec.split('.');
  try {
    const mod = await MODULES[modName]();
    if (canvas.dataset.mock !== spec || !running.has(canvas)) return; // switched or scrolled away meanwhile
    const stop = mod[fnName](canvas);
    running.set(canvas, typeof stop === 'function' ? stop : null);
    if (reduceMotion && typeof stop === 'function') { // show one settled frame, then hold still
      setTimeout(() => { if (running.get(canvas) === stop) { stop(); running.set(canvas, null); } }, 1200);
    }
  } catch (err) {
    running.delete(canvas);
    const g = canvas.getContext('2d');
    canvas.width = 1280; canvas.height = 720;
    g.fillStyle = '#06121c'; g.fillRect(0, 0, 1280, 720);
    g.fillStyle = '#ffb65c'; g.font = '36px sans-serif'; g.textAlign = 'center';
    g.fillText('Não foi possível carregar esta animação.', 640, 360);
    console.error('[revamp]', spec, err);
  }
}
function unmount(canvas) {
  const stop = running.get(canvas);
  running.delete(canvas);
  if (typeof stop === 'function') { try { stop(); } catch (e) { /* ignore */ } }
}
const observer = new IntersectionObserver((entries) => {
  for (const e of entries) { if (e.isIntersecting) mount(e.target); else unmount(e.target); }
}, { rootMargin: '80px' });

// ---- build the cards ----
const root = document.getElementById('screens');
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };

SCREENS.forEach((s, i) => {
  const card = el('section', 'card');
  card.id = `tela-${s.id}`;
  card.append(el('p', 'num', `TELA ${i + 1} DE ${SCREENS.length}`), el('h2', '', s.title), el('p', 'sub', s.sub));

  const stage = el('div', 'stage');
  const canvas = document.createElement('canvas');
  canvas.width = 1280; canvas.height = 720;
  canvas.dataset.mock = s.views[0].mock;
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', `${s.title}: ${s.caption}`);
  stage.append(canvas);
  card.append(stage);

  const bar = el('div', 'stage-bar');
  if (s.views.length > 1) {
    const seg = el('div', 'seg');
    seg.setAttribute('role', 'group');
    seg.setAttribute('aria-label', 'Versão exibida');
    s.views.forEach((v, k) => {
      const b = el('button', '', v.label);
      b.type = 'button';
      b.setAttribute('aria-pressed', k === 0 ? 'true' : 'false');
      b.addEventListener('click', () => {
        seg.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', x === b ? 'true' : 'false'));
        unmount(canvas);
        canvas.dataset.mock = v.mock;
        mount(canvas);
      });
      seg.append(b);
    });
    bar.append(seg);
  }
  const bigBtn = el('button', 'ghost-btn', 'Ver grande');
  bigBtn.type = 'button';
  bigBtn.addEventListener('click', () => openBig(canvas.dataset.mock));
  bar.append(bigBtn);
  card.append(bar, el('p', 'caption', s.caption));

  card.append(el('h3', '', 'O que muda'));
  const ul = el('ul', 'changes');
  s.changes.forEach(([strong, rest]) => { const li = el('li'); li.append(el('strong', '', strong), `: ${rest}`); ul.append(li); });
  card.append(ul);

  const verdict = el('div', 'verdict');
  const ok = el('button', 'ok', 'Aprovar'); ok.type = 'button'; ok.id = `ok-${s.id}`;
  const fix = el('button', 'fix', 'Pedir ajuste'); fix.type = 'button'; fix.id = `fix-${s.id}`;
  verdict.append(ok, fix);
  const note = el('div', 'note');
  const lab = el('label', '', 'O que você mudaria?'); lab.htmlFor = `nota-${s.id}`;
  const ta = document.createElement('textarea'); ta.id = `nota-${s.id}`; ta.placeholder = 'Ex.: a mão está grande demais; o ritmo está lento…';
  note.append(lab, ta);
  card.append(verdict, note);

  const paint = () => {
    const v = state.verdict[s.id];
    ok.setAttribute('aria-pressed', v === 'ok' ? 'true' : 'false');
    fix.setAttribute('aria-pressed', v === 'fix' ? 'true' : 'false');
    card.classList.toggle('done-ok', v === 'ok');
    card.classList.toggle('done-fix', v === 'fix');
    note.classList.toggle('show', v === 'fix');
    ta.value = state.notes[s.id] || '';
  };
  const choose = (v) => { state.verdict[s.id] = state.verdict[s.id] === v ? undefined : v; save(); paint(); paintProgress(); if (v === 'fix' && state.verdict[s.id] === 'fix') ta.focus(); };
  ok.addEventListener('click', () => choose('ok'));
  fix.addEventListener('click', () => choose('fix'));
  ta.addEventListener('input', () => { state.notes[s.id] = ta.value; save(); });
  s.paint = paint;

  root.append(card);
  observer.observe(canvas);
});

// ---- decisions ----
const GROUPS = ['sel', 'escopo', 'clarao'];
function paintDecisions() {
  GROUPS.forEach((gname) => { const input = document.getElementById(state[gname]); if (input) input.checked = true; });
  document.getElementById('obs').value = state.obs || '';
}
GROUPS.forEach((gname) => {
  document.querySelectorAll(`input[name="${gname}"]`).forEach((input) => {
    input.addEventListener('change', () => { if (input.checked) { state[gname] = input.id; save(); } });
  });
});
document.getElementById('obs').addEventListener('input', (e) => { state.obs = e.target.value; save(); });

// ---- progress + answer ----
const progress = document.getElementById('progress');
function paintProgress() {
  const n = SCREENS.filter((s) => state.verdict[s.id]).length;
  progress.innerHTML = `<b>${n} de ${SCREENS.length}</b> telas avaliadas`;
}
function answerText() {
  const lines = ['VALIDAÇÃO DO REVAMP', ''];
  SCREENS.forEach((s) => {
    const v = state.verdict[s.id];
    const note = (state.notes[s.id] || '').trim();
    if (v === 'ok') lines.push(`${s.title}: APROVADO`);
    else if (v === 'fix') lines.push(`${s.title}: AJUSTAR${note ? ` — ${note}` : ' (sem detalhe)'}`);
    else lines.push(`${s.title}: não avaliado`);
  });
  lines.push('');
  const val = (id) => { const i = document.getElementById(id); return i ? i.value : id; };
  lines.push(`Seleção: ${val(state.sel)}`);
  lines.push(`Escopo: ${val(state.escopo)}`);
  lines.push(`Clarão de fúria: ${val(state.clarao)}`);
  const obs = (state.obs || '').trim();
  if (obs) lines.push('', `Observações: ${obs}`);
  return lines.join('\n');
}
const toast = document.getElementById('toast');
const fallback = document.getElementById('fallback');
const out = document.getElementById('out');
async function copyAnswer() {
  const text = answerText();
  out.value = text;
  try {
    await navigator.clipboard.writeText(text);
    toast.textContent = 'Copiado. Agora cole na conversa com o Claude.';
    fallback.classList.remove('show');
  } catch (e) {
    toast.textContent = '';
    fallback.classList.add('show');
    out.focus(); out.select();
  }
  document.getElementById('resposta').scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'center' });
}
document.getElementById('copy-1').addEventListener('click', copyAnswer);
document.getElementById('copy-2').addEventListener('click', copyAnswer);

// ---- "Ver grande": fills the phone, turned sideways when the phone is upright ----
const big = document.getElementById('big');
const bigCanvas = document.getElementById('big-canvas');
function layoutBig() {
  const vw = window.innerWidth, vh = window.innerHeight;
  const upright = vh > vw;
  const longSide = upright ? vh : vw, shortSide = upright ? vw : vh;
  const w = Math.min(longSide, shortSide * 16 / 9);
  bigCanvas.style.width = `${w}px`;
  bigCanvas.style.height = `${w * 9 / 16}px`;
  bigCanvas.style.transform = upright ? 'rotate(90deg)' : 'none';
}
function openBig(spec) {
  bigCanvas.dataset.mock = spec;
  big.classList.add('show');
  layoutBig();
  mount(bigCanvas);
  document.getElementById('big-close').focus();
}
function closeBig() {
  unmount(bigCanvas);
  big.classList.remove('show');
}
document.getElementById('big-close').addEventListener('click', closeBig);
window.addEventListener('resize', () => { if (big.classList.contains('show')) layoutBig(); });
window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && big.classList.contains('show')) closeBig(); });

// ---- boot ----
function start(data) {
  load(data);
  SCREENS.forEach((s) => s.paint());
  paintDecisions();
  paintProgress();
}
const hot = window.claude && window.claude.hot;
if (hot && typeof hot.snapshot === 'function') hot.snapshot(() => state);
if (hot && typeof hot.ready === 'function') hot.ready(start); else start((hot && hot.data) || {});

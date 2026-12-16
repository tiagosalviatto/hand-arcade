// Mounts each prototype canvas only while it is on screen, so the page never runs
// every animation loop at once.
const MODULES = {
  ghost: () => import('./mock/ghost.js'),
  rps: () => import('./mock/rps.js'),
  duel: () => import('./mock/duel.js'),
  slice: () => import('./mock/slice.js'),
  desktop: () => import('./mock/desktop.js'),
};

const running = new Map(); // canvas -> stop()

function showError(canvas, err) {
  const box = document.createElement('div');
  box.className = 'mock-error';
  box.textContent = `Protótipo indisponível (${canvas.dataset.mock}): ${err && err.message ? err.message : err}`;
  canvas.insertAdjacentElement('afterend', box);
  console.error('[proposta]', canvas.dataset.mock, err);
}

async function start(canvas) {
  if (running.has(canvas) || canvas.dataset.failed) return;
  running.set(canvas, null); // reserve
  const [modName, fnName] = canvas.dataset.mock.split('.');
  try {
    const mod = await MODULES[modName]();
    if (typeof mod[fnName] !== 'function') throw new Error(`função ${fnName} não existe`);
    const stop = mod[fnName](canvas);
    if (!running.has(canvas)) { if (typeof stop === 'function') stop(); return; } // scrolled away meanwhile
    running.set(canvas, typeof stop === 'function' ? stop : null);
  } catch (err) {
    running.delete(canvas);
    canvas.dataset.failed = '1';
    showError(canvas, err);
  }
}

function stop(canvas) {
  const fn = running.get(canvas);
  running.delete(canvas);
  if (typeof fn === 'function') { try { fn(); } catch (e) { /* ignore */ } }
}

const observer = new IntersectionObserver((entries) => {
  for (const entry of entries) {
    if (entry.isIntersecting) start(entry.target);
    else if (!entry.target.dataset.mock.endsWith('mountBefore')) stop(entry.target); // static frames stay
  }
}, { rootMargin: '120px' });

document.querySelectorAll('canvas[data-mock]').forEach((c) => observer.observe(c));

// Live hand-outline demo (real camera), started only on the user's click.
const liveBtn = document.getElementById('live-btn');
const liveStatus = document.getElementById('live-status');
const liveCanvas = document.getElementById('live-canvas');
let liveStop = null;
liveBtn.addEventListener('click', async () => {
  if (liveStop) {
    try { liveStop(); } catch (e) { /* ignore */ }
    liveStop = null;
    liveBtn.textContent = 'Ligar a câmera e testar';
    liveStatus.textContent = 'Câmera desligada.';
    return;
  }
  liveBtn.disabled = true;
  liveStatus.textContent = 'Carregando…';
  try {
    const mod = await MODULES.ghost();
    liveStop = await mod.mountGhostLive(liveCanvas, liveStatus);
    liveBtn.textContent = 'Desligar a câmera';
  } catch (err) {
    liveStatus.textContent = `Não foi possível iniciar: ${err && err.message ? err.message : err}`;
  } finally {
    liveBtn.disabled = false;
  }
});

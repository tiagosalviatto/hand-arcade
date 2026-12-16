// Corte de Custos (slice): endless swipe-to-cut arcade game. See SPEC.md section 3.
// Office hardware is thrown up; cut it with fast hand swipes. Cutting a manager's memo or
// letting hardware fall earns an "advertencia"; three end the game.

export const meta = { id: 'slice', title: 'Corte de Custos', icon: 'icon_slice' };

export const TUNING = {
  // item size and hit area (pixels)
  drawSize: 110,
  hitRadius: 64,           // deliberately generous
  // slicing
  sliceSpeed: 1.2,         // normalized units / second; slower hands never cut
  maxSegment: 560,         // px; a longer one-frame jump is a tracking glitch and never cuts
  comboWindow: 0.3,        // seconds
  comboMinCount: 3,        // cuts inside the window that trigger the bonus (bonus = count)
  // physics
  gravity: 1000,           // px / s^2
  spawnMargin: 60,         // items spawn this far below the bottom edge
  spawnXMin: 0.15,         // spawn x range as screen fractions (middle 70%)
  spawnXMax: 0.85,
  apexMin: 0.25,           // apex height as a fraction of screen height (measured from the bottom)
  apexMax: 0.60,
  driftMax: 140,           // max sideways speed at launch, px / s
  rotSpeedMax: 1.6,        // max rotation speed, rad / s
  halfSpeed: 170,          // sideways speed of cut halves, px / s
  halfSpin: 2.5,           // extra spin of cut halves, rad / s
  // spawning and difficulty ramp
  autoSpawn: true,         // read at update time; tests switch it off
  firstSpawnDelay: 0.8,    // seconds before the first spawn
  spawnIntervalStart: 1.2, // seconds between spawns at t = 0
  spawnIntervalEnd: 0.45,  // seconds between spawns at t = rampSeconds
  memoChanceStart: 0.12,
  memoChanceEnd: 0.25,
  rampSeconds: 90,
  group2At: 30,            // from this time spawns may come in groups of up to 2
  group3At: 60,            // from this time groups of up to 3
  // rules
  maxStrikes: 3,
  missCountsAsStrike: true,
  endGuard: 0.5,           // s after game over before the end-screen buttons accept a pinch
  // caps
  maxItems: 40,
  maxHalves: 80,
  maxTrailPoints: 24,      // total; split evenly between the two hands
  maxFloatTexts: 12,
  // presentation
  trailLife: 0.25,         // seconds a blade trail point stays visible
  floatTextLife: 0.8,
  hintSeconds: 5,
};

const HARDWARE = ['floppy', 'crt', 'mouse', 'pager', 'stapler', 'cdrom', 'keyboard', 'mug'];
const MAX_HANDS = 2;

// Best score of this session (module level on purpose; no storage).
let best = 0;

// True if segment A-B passes within r of C (endpoints may both be outside the circle).
export function segmentHitsCircle(ax, ay, bx, by, cx, cy, r) {
  const dx = bx - ax;
  const dy = by - ay;
  const l2 = dx * dx + dy * dy;
  let t = 0;
  if (l2 > 0) {
    t = ((cx - ax) * dx + (cy - ay) * dy) / l2;
    if (t < 0) t = 0;
    else if (t > 1) t = 1;
  }
  const px = ax + t * dx - cx;
  const py = ay + t * dy - cy;
  return px * px + py * py <= r * r;
}

// Difficulty at `t` seconds of play time.
export function difficultyAt(t) {
  const T = TUNING;
  const u = Math.max(0, Math.min(1, t / T.rampSeconds));
  return {
    spawnInterval: T.spawnIntervalStart + (T.spawnIntervalEnd - T.spawnIntervalStart) * u,
    memoChance: T.memoChanceStart + (T.memoChanceEnd - T.memoChanceStart) * u,
    maxGroup: t >= T.group3At ? 3 : t >= T.group2At ? 2 : 1,
  };
}

export function createGame(ctx) {
  const { W, H } = ctx;
  const TRAIL_RING = Math.max(2, Math.floor(TUNING.maxTrailPoints / MAX_HANDS));

  let phase = 'play';
  let score = 0;
  let strikes = 0;
  let time = 0;
  let spawnTimer = 0;
  let lastHand = null;
  let overTime = 0;
  let items = [];
  let halves = [];
  let texts = [];
  const recentCuts = [];
  const prevX = [0, 0];
  const prevY = [0, 0];
  const prevOk = [false, false];
  const trails = [];
  for (let h = 0; h < MAX_HANDS; h++) {
    const pts = [];
    for (let i = 0; i < TRAIL_RING; i++) pts.push({ x: 0, y: 0, age: 1e9 });
    trails.push({ pts, head: 0, count: 0 });
  }

  function resetAll() {
    phase = 'play';
    overTime = 0;
    score = 0;
    strikes = 0;
    time = 0;
    spawnTimer = TUNING.firstSpawnDelay;
    items = [];
    halves = [];
    texts = [];
    recentCuts.length = 0;
    for (let h = 0; h < MAX_HANDS; h++) {
      prevOk[h] = false;
      trails[h].head = 0;
      trails[h].count = 0;
    }
  }

  function addText(str, x, y, color, size) {
    if (texts.length >= TUNING.maxFloatTexts) texts.splice(0, 1);
    texts.push({ str, x, y, color, size, age: 0 });
  }

  function spawnItem(kind, x, y, vx, vy) {
    if (items.length >= TUNING.maxItems) return null;
    const it = {
      kind, x, y, vx, vy,
      rot: 0,
      vr: (ctx.rng() * 2 - 1) * TUNING.rotSpeedMax,
      memo: kind === 'memo',
      dead: false,
    };
    items.push(it);
    return it;
  }

  // Random launch from below the bottom edge.
  function launchRandom(memoChance) {
    const T = TUNING;
    const kind = ctx.rng() < memoChance ? 'memo' : HARDWARE[Math.floor(ctx.rng() * HARDWARE.length) % HARDWARE.length];
    const x = W * (T.spawnXMin + (T.spawnXMax - T.spawnXMin) * ctx.rng());
    const y = H + T.spawnMargin;
    const apexFrac = T.apexMin + (T.apexMax - T.apexMin) * ctx.rng();
    const rise = y - (H - apexFrac * H);
    const vy = -Math.sqrt(2 * T.gravity * rise);
    const vx = (ctx.rng() * 2 - 1) * T.driftMax;
    spawnItem(kind, x, y, vx, vy);
  }

  function addStrike(x, y) {
    if (strikes >= TUNING.maxStrikes) return;
    strikes += 1;
    addText('ADVERTÊNCIA!', x, y, '#ff3030', 30);
    if (strikes >= TUNING.maxStrikes) {
      phase = 'over';
      if (score > best) best = score;
      ctx.sfx.play('gameover');
    }
  }

  function addHalves(it) {
    const T = TUNING;
    for (let s = 0; s < 2; s++) {
      if (halves.length >= T.maxHalves) halves.splice(0, 1);
      const sign = s === 0 ? -1 : 1;
      halves.push({
        kind: it.kind,
        side: s === 0 ? 'left' : 'right',
        x: it.x, y: it.y,
        vx: it.vx + sign * T.halfSpeed,
        vy: it.vy * 0.5,
        rot: it.rot,
        vr: it.vr + sign * T.halfSpin,
      });
    }
  }

  function cutItem(it) {
    it.dead = true;
    if (it.memo) {
      ctx.sfx.play('memo');
      ctx.sfx.play('strike');
      addStrike(it.x, it.y - 40);
      return;
    }
    score += 1;
    ctx.sfx.play('slice');
    addHalves(it);
    addText('+1', it.x, it.y - 40, '#ffffff', 28);
    recentCuts.push(time);
  }

  // Previous positions are kept per hand IDENTITY (hand.id from the tracker), not per array
  // index: the order of `hands` can change between frames, and mixing two hands' positions
  // would draw a phantom cut line between them.
  const prevId = [null, null];
  const slotUsed = [false, false];

  function slotFor(id) {
    for (let k = 0; k < MAX_HANDS; k++) if (prevOk[k] && prevId[k] === id && !slotUsed[k]) return k;
    for (let k = 0; k < MAX_HANDS; k++) {
      if (!slotUsed[k] && !prevOk[k]) { prevId[k] = id; return k; }
    }
    for (let k = 0; k < MAX_HANDS; k++) {
      if (!slotUsed[k]) { prevId[k] = id; prevOk[k] = false; return k; }
    }
    return -1;
  }

  function processCuts(hands) {
    const T = TUNING;
    const n = Math.min(hands.length, MAX_HANDS);
    slotUsed[0] = false;
    slotUsed[1] = false;
    for (let h = 0; h < n; h++) {
      const hd = hands[h];
      const k = slotFor(hd.id === undefined ? h : hd.id);
      if (k < 0) continue;
      slotUsed[k] = true;
      const cx = hd.x * W;
      const cy = hd.y * H;
      // Between camera frames the hand state repeats unchanged: nothing new to test or draw.
      if (prevOk[k] && cx === prevX[k] && cy === prevY[k]) continue;
      const fast = hd.speed >= T.sliceSpeed;
      if (fast && prevOk[k]) {
        const ax = prevX[k];
        const ay = prevY[k];
        // A single-frame jump longer than maxSegment is a tracking glitch, not a swipe.
        if (Math.hypot(cx - ax, cy - ay) <= T.maxSegment) {
          for (let i = 0; i < items.length; i++) {
            const it = items[i];
            if (it.dead) continue;
            if (segmentHitsCircle(ax, ay, cx, cy, it.x, it.y, T.hitRadius)) {
              cutItem(it);
              if (phase === 'over') break;
            }
          }
        }
      }
      if (fast) {
        const tr = trails[k];
        const p = tr.pts[tr.head];
        p.x = cx; p.y = cy; p.age = 0;
        tr.head = (tr.head + 1) % tr.pts.length;
        if (tr.count < tr.pts.length) tr.count += 1;
      }
      prevX[k] = cx;
      prevY[k] = cy;
      prevOk[k] = true;
      if (phase === 'over') break;
    }
    for (let k = 0; k < MAX_HANDS; k++) if (!slotUsed[k]) prevOk[k] = false;

    // compact cut items
    let w = 0;
    for (let i = 0; i < items.length; i++) if (!items[i].dead) items[w++] = items[i];
    items.length = w;

    // combo bonus
    let k = 0;
    for (let i = 0; i < recentCuts.length; i++) if (time - recentCuts[i] <= T.comboWindow) recentCuts[k++] = recentCuts[i];
    recentCuts.length = k;
    if (k >= T.comboMinCount && phase === 'play') {
      score += k;
      ctx.sfx.play('combo');
      addText(`COMBO x${k}!`, W / 2, H / 2 - 60, '#ffff00', 40);
      recentCuts.length = 0;
    }
  }

  function spawnTick(dt) {
    spawnTimer -= dt;
    let guard = 0;
    while (spawnTimer <= 0 && guard++ < 4) {
      const d = difficultyAt(time);
      const count = 1 + Math.floor(ctx.rng() * d.maxGroup);
      for (let i = 0; i < count; i++) launchRandom(d.memoChance);
      spawnTimer += d.spawnInterval;
    }
  }

  function physicsTick(dt) {
    const T = TUNING;
    const gy = T.gravity;
    const floorY = H + T.spawnMargin;
    let w = 0;
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      it.vy += gy * dt;
      it.x += it.vx * dt;
      it.y += it.vy * dt;
      it.rot += it.vr * dt;
      if (it.vy > 0 && it.y > floorY) {
        if (!it.memo && T.missCountsAsStrike && phase === 'play') {
          ctx.sfx.play('miss');
          addStrike(Math.max(120, Math.min(W - 120, it.x)), H - 60);
        }
        continue; // removed
      }
      items[w++] = it;
    }
    items.length = w;

    w = 0;
    for (let i = 0; i < halves.length; i++) {
      const hf = halves[i];
      hf.vy += gy * dt;
      hf.x += hf.vx * dt;
      hf.y += hf.vy * dt;
      hf.rot += hf.vr * dt;
      if (hf.y > H + 100) continue;
      halves[w++] = hf;
    }
    halves.length = w;
  }

  function ageEffects(dt) {
    let w = 0;
    for (let i = 0; i < texts.length; i++) {
      const t = texts[i];
      t.age += dt;
      if (t.age < TUNING.floatTextLife) texts[w++] = t;
    }
    texts.length = w;
    for (let h = 0; h < MAX_HANDS; h++) {
      const pts = trails[h].pts;
      for (let i = 0; i < pts.length; i++) pts[i].age += dt;
    }
  }

  const game = {
    start() { resetAll(); },

    update(dt, hand) {
      lastHand = hand || null;
      if (phase === 'over') {
        overTime += dt;
        if (overTime < TUNING.endGuard) return;
        const action = ctx.kit.endScreenAction(ctx, hand);
        if (action === 'again') game.start();
        else if (action === 'exit') ctx.exit();
        return;
      }
      time += dt;
      const hands = hand && hand.hands ? hand.hands : [];
      processCuts(hands);
      if (phase === 'over') return;
      if (TUNING.autoSpawn) spawnTick(dt);
      physicsTick(dt);
      ageEffects(dt);
    },

    // Test hook (not part of the shell contract): insert one live item, bypassing the spawner.
    spawn(kind, x, y, vx, vy) {
      return spawnItem(kind, x, y, vx || 0, vy || 0);
    },

    draw(g) {
      drawBackground(g);
      drawWorld(g);
      drawTrails(g);
      drawTexts(g);
      drawHud(g);
      if (phase === 'over') {
        ctx.kit.endScreen(g, ctx, lastHand || { present: false }, {
          title: 'Você foi demitido!',
          lines: [`Pontos: ${score}`, `Recorde da sessão: ${best}`],
        });
      }
    },

    stop() {},

    get state() {
      return {
        phase, score, strikes, best, time,
        items: items.map((it) => ({ kind: it.kind, x: it.x, y: it.y, cut: false })),
      };
    },
  };

  // ------------------------------------------------------------------ drawing

  function drawBackground(g) {
    // wall
    g.fillStyle = '#d9d0b6';
    g.fillRect(0, 0, W, H);
    // wall panel seams
    g.fillStyle = 'rgba(0,0,0,0.05)';
    for (let x = 160; x < W; x += 160) g.fillRect(x, 0, 2, H - 90);
    // window with blinds
    g.fillStyle = '#b8c0c2';
    g.fillRect(494, 64, 292, 242);
    g.fillStyle = '#d3e0e6';
    g.fillRect(502, 72, 276, 226);
    g.fillStyle = '#e8e2cf';
    for (let y = 74; y < 296; y += 20) g.fillRect(502, y, 276, 9);
    g.fillStyle = 'rgba(0,0,0,0.08)';
    for (let y = 83; y < 296; y += 20) g.fillRect(502, y, 276, 2);
    // cubicle partitions
    g.fillStyle = '#a3ada6';
    g.fillRect(0, 250, 130, H - 340);
    g.fillRect(W - 130, 250, 130, H - 340);
    g.fillStyle = '#8d968f';
    g.fillRect(0, 250, 130, 10);
    g.fillRect(W - 130, 250, 130, 10);
    g.fillStyle = 'rgba(0,0,0,0.06)';
    g.fillRect(64, 260, 2, H - 350);
    g.fillRect(W - 66, 260, 2, H - 350);
    // chair rail
    g.fillStyle = '#c9be9f';
    g.fillRect(130, 440, W - 260, 8);
    // floor carpet with subtle grid
    g.fillStyle = '#a19f94';
    g.fillRect(0, H - 90, W, 90);
    g.fillStyle = 'rgba(0,0,0,0.07)';
    for (let x = 0; x < W; x += 80) g.fillRect(x, H - 90, 2, 90);
    g.fillRect(0, H - 45, W, 2);
    // baseboard
    g.fillStyle = '#7b7a72';
    g.fillRect(0, H - 96, W, 6);
  }

  function drawWorld(g) {
    const T = TUNING;
    for (let i = 0; i < halves.length; i++) {
      const hf = halves[i];
      ctx.art.draw(g, hf.kind, hf.x, hf.y, T.drawSize, { rot: hf.rot, half: hf.side });
    }
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (it.memo) {
        const pulse = 0.5 + 0.5 * Math.sin(time * 6);
        g.beginPath();
        g.arc(it.x, it.y, T.hitRadius, 0, Math.PI * 2);
        g.fillStyle = `rgba(192,0,0,${(0.12 + 0.1 * pulse).toFixed(3)})`;
        g.fill();
        g.lineWidth = 3;
        g.strokeStyle = `rgba(192,0,0,${(0.45 + 0.3 * pulse).toFixed(3)})`;
        g.stroke();
      }
      ctx.art.draw(g, it.kind, it.x, it.y, T.drawSize, { rot: it.rot });
    }
  }

  function drawTrails(g) {
    const life = TUNING.trailLife;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    for (let h = 0; h < MAX_HANDS; h++) {
      const tr = trails[h];
      const n = tr.count;
      const size = tr.pts.length;
      let prev = null;
      for (let k = 0; k < n; k++) {
        const p = tr.pts[(tr.head - n + k + size * 2) % size];
        if (p.age >= life) { prev = null; continue; }
        if (prev) {
          const f = 1 - p.age / life; // 1 = newest
          g.beginPath();
          g.moveTo(prev.x, prev.y);
          g.lineTo(p.x, p.y);
          g.lineWidth = 4 + 14 * f;
          g.strokeStyle = `rgba(0,220,255,${(0.55 * f).toFixed(3)})`;
          g.stroke();
          g.beginPath();
          g.moveTo(prev.x, prev.y);
          g.lineTo(p.x, p.y);
          g.lineWidth = 2 + 6 * f;
          g.strokeStyle = `rgba(255,255,255,${(0.9 * f).toFixed(3)})`;
          g.stroke();
        }
        prev = p;
      }
    }
  }

  function drawTexts(g) {
    const life = TUNING.floatTextLife;
    for (let i = 0; i < texts.length; i++) {
      const t = texts[i];
      const f = t.age / life;
      const y = t.y - 60 * t.age;
      g.globalAlpha = Math.max(0, 1 - f * f);
      ctx.kit.text(g, t.str, t.x + 2, y + 2, { size: t.size, color: '#000000', align: 'center', bold: true });
      ctx.kit.text(g, t.str, t.x, y, { size: t.size, color: t.color, align: 'center', bold: true });
    }
    g.globalAlpha = 1;
  }

  function drawHud(g) {
    const { kit } = ctx;
    // score, top-left
    kit.panel(g, 16, 12, 230, 58);
    kit.text(g, `Pontos: ${score}`, 131, 41, { size: 28, bold: true, align: 'center', baseline: 'middle' });
    // strikes, top-right (left of the shell's close button)
    kit.panel(g, W - 330, 12, 250, 100, { title: 'Advertências' });
    for (let i = 0; i < TUNING.maxStrikes; i++) {
      ctx.art.draw(g, 'warning', W - 330 + 52 + i * 73, 80, 48, { alpha: i < strikes ? 1 : 0.25 });
    }
    if (phase === 'play' && time < TUNING.hintSeconds) {
      kit.panel(g, 90, H - 84, W - 180, 56, { sunken: true });
      kit.text(g, 'Corte o hardware com um golpe rápido. Não corte os comunicados da gerência!', W / 2, H - 56, {
        size: 22, align: 'center', baseline: 'middle',
      });
    }
  }

  resetAll();
  return game;
}

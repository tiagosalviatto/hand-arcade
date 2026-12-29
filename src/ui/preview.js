// Camera preview: a small Win95-style window with the mirrored webcam image and, over it, the MediaPipe
// hand skeleton (21 landmark dots + bone lines) of every tracked hand, a label with what the engine reads
// for the primary hand, the tracking fps and the faint play-area box. Look follows the JARVIS `--preview` HUD
// (cyan 2 px bones, white-ringed joints, gold fingertips, dim "tracking zone" rectangle).
//
// Importable in Node: nothing here touches the DOM. The <video> element is handed in by the shell on every
// draw (it is owned by the camera source); it may be null (mouse mode, camera still starting). Nothing is
// read back from `g`, and the image is never sent or stored anywhere: it is only blitted to the canvas.
import { TUNING as TRACK } from '../core/tracker.js';
import { aimOf } from '../core/handstate.js';

const TAU = Math.PI * 2;

// MediaPipe Hands: 21 landmarks (0 wrist, 1-4 thumb, 5-8 index, 9-12 middle, 13-16 ring, 17-20 pinky).
// The standard HAND_CONNECTIONS list: 6 palm links + a 3-bone chain per digit = 21 bones.
export const HAND_CONNECTIONS = Object.freeze([
  // palm
  [0, 1], [0, 5], [5, 9], [9, 13], [13, 17], [0, 17],
  // thumb
  [1, 2], [2, 3], [3, 4],
  // index
  [5, 6], [6, 7], [7, 8],
  // middle
  [9, 10], [10, 11], [11, 12],
  // ring
  [13, 14], [14, 15], [15, 16],
  // pinky
  [17, 18], [18, 19], [19, 20],
].map((b) => Object.freeze(b)));

export const FINGERTIPS = Object.freeze([4, 8, 12, 16, 20]);
const IS_TIP = new Array(21).fill(false);
for (const i of FINGERTIPS) IS_TIP[i] = true;

export const TUNING = {
  contentW: 320,         // px: preferred image width on the desktop (4:3 -> 320x240)
  minContentW: 160,      // px: the desktop panel shrinks (steps of widthStep) until it clears the icons
  widthStep: 8,
  gameContentW: 176,     // px: image width while a game is open (small corner window)
  marginX: 10,           // px from the left edge (desktop)
  gameMargin: 12,        // px from the left/bottom edges (game)
  taskbarH: 56,          // mirrors desktop.js TASKBAR_H
  bottomGap: 8,          // px between the panel and the taskbar
  iconLabelH: 56,        // mirrors desktop.js LABEL_H: the clickable title strip under each icon
  avoidMargin: 22,       // px kept clear around an icon box (desktop hover margin 10 + a gap)
  gameAlpha: 0.8,        // whole window opacity while a game is open
  alertContentW: 232,    // px: image width when the window opened by itself in a game, to show a problem
  alertFade: 8,          // 1/s: fade of a window that opens or closes by itself
  alertColors: { bad: '#c01818', warn: '#a86400', good: '#0b7a3b' },
  minAspect: 1,          // the preview follows the camera aspect inside this range
  maxAspect: 2.2,
  fpsWindow: 0.5,        // s: fps is the number of new tracker frames over this window
  button: { x: 148, w: 130 },   // taskbar toggle, right of "Iniciar" (6..136); the tray starts at 864
  buttonLabel: 'Câmera',
  title: 'Câmera',
  zoneColor: 'rgba(127,255,212,0.45)',
  zoneTextColor: 'rgba(127,255,212,0.7)',
  boneColors: ['#00e5ff', '#ff8ad8'],   // primary hand, second hand
  heldColor: '#4f8a94',                 // a hand kept from the last frame (not observed right now)
  tipColor: '#ffc94d',
  jointRing: '#ffffff',
};

export const MESSAGES = {
  mouse: 'Sem câmera — modo mouse',
  starting: 'Iniciando câmera…',
  noHand: 'Sem mão',
  handNoGesture: 'Mão detectada',
};

const POSE_LABEL = {
  none: null, fist: 'Punho', palm: 'Palma aberta', victory: 'Vitória', thumb_up: 'Joinha', point: 'Apontando',
};
const POSE_INDEX = { none: 0, fist: 1, palm: 2, victory: 3, thumb_up: 4, point: 5 };

const labelCache = [];

// What the engine reads for the primary hand, in Portuguese: pose, "pinça" while pinching, "lâmina" while
// the fingertip blade is armed (only meaningful with real landmarks: the mouse always "has" a blade).
export function handLabel(hand) {
  if (!hand || !hand.present) return MESSAGES.noHand;
  const pose = Object.prototype.hasOwnProperty.call(POSE_INDEX, hand.pose) ? hand.pose : 'none';
  const pinch = !!hand.pinch;
  const blade = !!(hand.landmarks && hand.point && hand.point.active);
  const key = POSE_INDEX[pose] + 6 * (pinch ? 1 : 0) + 12 * (blade ? 1 : 0);
  let s = labelCache[key];
  if (s === undefined) {
    const parts = [];
    if (POSE_LABEL[pose]) parts.push(POSE_LABEL[pose]);
    if (pinch) parts.push('pinça');
    if (blade) parts.push('lâmina');
    s = parts.length ? parts.join(' · ') : MESSAGES.handNoGesture;
    labelCache[key] = s;
  }
  return s;
}

// Where a hand landmark sits inside the mirrored preview image, as a fraction of its width (or height).
// HandState landmarks are lx = ((1 - x_img) - m) / (1 - 2m) and ly = (y_img - m) / (1 - 2m); the preview
// shows the whole frame mirrored, so the image-space fraction is u = lx * (1 - 2m) + m (= 1 - x_img) and
// v = ly * (1 - 2m) + m (= y_img).
export function toPreview(l, m = TRACK.boxMargin) {
  return l * (1 - 2 * m) + m;
}

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const finite = (v) => typeof v === 'number' && Number.isFinite(v);
const validPoint = (p) => !!p && finite(p.x) && finite(p.y);

function anyLandmarks(hand) {
  if (Array.isArray(hand.landmarks)) return true;
  const hs = hand.hands;
  if (!Array.isArray(hs)) return false;
  for (let i = 0; i < hs.length; i++) if (hs[i] && Array.isArray(hs[i].landmarks)) return true;
  return false;
}

function videoReady(video) {
  return !!video && typeof video.readyState === 'number' && video.readyState >= 2;
}

function videoAspect(video) {
  if (!video) return 0;
  const w = video.videoWidth;
  const h = video.videoHeight;
  return finite(w) && finite(h) && w > 0 && h > 0 ? w / h : 0;
}

export function createCameraPreview({ W = 1280, H = 720, kit, avoid = [] } = {}) {
  const PAL = (kit && kit.PAL) || { face: '#c0c0c0', text: '#000000' };
  const T = TUNING;

  // Boxes the desktop panel must not cover: icon boxes + their title strip + a margin.
  const avoidBoxes = (Array.isArray(avoid) ? avoid : []).map((r) => ({
    x: r.x - T.avoidMargin, y: r.y - T.avoidMargin,
    w: r.w + 2 * T.avoidMargin, h: r.h + T.iconLabelH + 2 * T.avoidMargin,
  }));

  const button = { x: T.button.x, y: H - T.taskbarH + 6, w: T.button.w, h: T.taskbarH - 12 };

  let input = 'mouse';          // 'camera' | 'mouse'
  let mode = 'desktop';         // 'desktop' | 'game' | 'opening' (a game window is zooming out: draw nothing)
  const vis = { desktop: true, game: false };   // remembered per mode for the session
  let aspect = 4 / 3;
  let dirty = true;
  let alert = null;             // problem being shown ({ id, level, text }), see src/ui/diagnosis.js
  let dismissed = false;        // the player closed the window during this alert
  let auto = 0;                 // 0..1 fade of the window opened by an alert
  let shownAlert = null;        // last alert, still painted while it fades out
  const L = { x: 0, y: 0, w: 0, h: 0, cx: 0, cy: 0, cw: 0, ch: 0 };

  // fps: number of new tracker frames (changes of hand.t) over a short window
  let lastT = NaN;
  let frames = 0;
  let acc = 0;
  let fps = 0;
  let fpsText = '';
  let hot = false;

  const chromeH = 36 + 3;   // title bar + padding below the image (kit.panel: 3 + 30 title, image starts at +36)

  function setAspect(a) {
    const v = clamp(finite(a) && a > 0 ? a : 4 / 3, T.minAspect, T.maxAspect);
    if (Math.abs(v - aspect) > 1e-3) { aspect = v; dirty = true; }
  }

  function fill(x, y, cw, ch) {
    L.x = x; L.y = y; L.w = cw + 6; L.h = ch + chromeH;
    L.cx = x + 3; L.cy = y + 36; L.cw = cw; L.ch = ch;
  }

  function hits(x, y, w, h) {
    for (let i = 0; i < avoidBoxes.length; i++) {
      const b = avoidBoxes[i];
      if (x < b.x + b.w && b.x < x + w && y < b.y + b.h && b.y < y + h) return true;
    }
    return false;
  }

  function layout() {
    if (!dirty) return;
    dirty = false;
    if (mode === 'game') {
      const cw = vis.game || !shownAlert ? T.gameContentW : T.alertContentW;
      const ch = Math.round(cw / aspect);
      fill(T.gameMargin, H - T.gameMargin - (ch + chromeH), cw, ch);
      return;
    }
    const bottom = H - T.taskbarH - T.bottomGap;
    let cw = T.contentW;
    for (;;) {
      const ch = Math.round(cw / aspect);
      const x = T.marginX;
      const y = bottom - (ch + chromeH);
      if (cw <= T.minContentW || !hits(x, y, cw + 6, ch + chromeH)) { fill(x, y, cw, ch); return; }
      cw -= T.widthStep;
    }
  }

  const alerting = () => !!alert && !dismissed;

  const key = () => (mode === 'game' ? 'game' : 'desktop');

  function overButton(hand) {
    if (!hand || !hand.present || !finite(hand.x) || !finite(hand.y)) return false;
    const a = aimOf(hand);
    const px = a.x * W;
    const py = a.y * H;
    return px >= button.x && px <= button.x + button.w && py >= button.y && py <= button.y + button.h;
  }

  function update(dt, hand) {
    const d = finite(dt) && dt > 0 ? dt : 0;
    if (hand && finite(hand.aspect)) setAspect(hand.aspect);
    if (hand && finite(hand.t)) {
      if (hand.t !== lastT) { if (!Number.isNaN(lastT)) frames++; lastT = hand.t; }
    }
    acc += d;
    if (acc >= T.fpsWindow) {
      fps = frames / acc;
      frames = 0;
      acc = 0;
      fpsText = `${Math.round(fps)} fps`;
    }
    auto = clamp(auto + (alerting() ? 1 : -1) * T.alertFade * d, 0, 1);
    hot = mode === 'desktop' && overButton(hand);
    if (hot && hand.pinchStart) toggle();
  }

  /* ---------------- drawing ---------------- */

  function drawVideo(g, video) {
    // mirrored (selfie) view, like the game's coordinates: flip around the image's vertical axis
    g.save();
    try {
      g.translate(L.cx + L.cw, L.cy);
      g.scale(-1, 1);
      g.drawImage(video, 0, 0, L.cw, L.ch);
    } catch (e) {
      // a video that cannot be drawn yet (decoder hiccup) just shows the dark background this frame
    } finally {
      g.restore();
    }
  }

  function drawMessage(g, str) {
    const size = clamp(Math.floor((L.cw * 0.9) / (str.length * 0.55)), 11, 17);
    kit.text(g, str, L.cx + L.cw / 2, L.cy + L.ch / 2, { size, align: 'center', baseline: 'middle', color: '#9fb8bc' });
  }

  function drawZone(g) {
    const m = TRACK.boxMargin;
    if (!(m > 0.005)) return;
    g.strokeStyle = T.zoneColor;
    g.lineWidth = 1;
    g.setLineDash([4, 4]);
    g.strokeRect(L.cx + m * L.cw + 0.5, L.cy + m * L.ch + 0.5, L.cw * (1 - 2 * m), L.ch * (1 - 2 * m));
    g.setLineDash([]);
    if (L.cw >= 224 && !alerting()) { // the alert strip covers this corner
      kit.text(g, 'zona ativa', L.cx + m * L.cw + 5, L.cy + m * L.ch + 13, { size: 11, color: T.zoneTextColor });
    }
  }

  // One hand: bones as a single path, then the joints, then the fingertips (gold, larger).
  function drawSkeleton(g, lms, idx, held) {
    if (!Array.isArray(lms) || lms.length < 21) return false;
    const m = TRACK.boxMargin;
    const k = 1 - 2 * m;
    const cx = L.cx;
    const cy = L.cy;
    const cw = L.cw;
    const ch = L.ch;
    const scale = cw / T.contentW;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.lineWidth = Math.max(1.5, 2 * scale + 0.4);
    g.strokeStyle = held ? T.heldColor : T.boneColors[idx] || T.boneColors[0];
    g.beginPath();
    let any = false;
    for (let i = 0; i < HAND_CONNECTIONS.length; i++) {
      const a = lms[HAND_CONNECTIONS[i][0]];
      const b = lms[HAND_CONNECTIONS[i][1]];
      if (!validPoint(a) || !validPoint(b)) continue;
      g.moveTo(cx + (a.x * k + m) * cw, cy + (a.y * k + m) * ch);
      g.lineTo(cx + (b.x * k + m) * cw, cy + (b.y * k + m) * ch);
      any = true;
    }
    if (!any) return false;
    g.stroke();
    g.lineWidth = Math.max(1, 1.3 * scale);
    g.strokeStyle = T.jointRing;
    for (let pass = 0; pass < 2; pass++) {
      const tips = pass === 1;
      const r = (tips ? 4.5 : 3) * Math.max(0.75, scale);
      g.fillStyle = tips ? T.tipColor : held ? T.heldColor : T.boneColors[idx] || T.boneColors[0];
      g.beginPath();
      for (let i = 0; i < 21; i++) {
        if (IS_TIP[i] !== tips) continue;
        const p = lms[i];
        if (!validPoint(p)) continue;
        const x = cx + (p.x * k + m) * cw;
        const y = cy + (p.y * k + m) * ch;
        g.moveTo(x + r, y);
        g.arc(x, y, r, 0, TAU);
      }
      g.fill();
      g.stroke();
    }
    return true;
  }

  // Mouse mode / no landmarks: just a dot where the engine thinks the hand is, inside the play-area box.
  function drawDot(g, hand) {
    const x = L.cx + toPreview(hand.x) * L.cw;
    const y = L.cy + toPreview(hand.y) * L.ch;
    g.beginPath();
    g.arc(x, y, 5, 0, TAU);
    g.fillStyle = hand.pinch ? T.tipColor : T.boneColors[0];
    g.fill();
    g.lineWidth = 1.5;
    g.strokeStyle = T.jointRing;
    g.stroke();
  }

  function drawHands(g, hand) {
    let drew = false;
    const hs = hand.hands;
    if (Array.isArray(hs)) {
      for (let i = 0; i < hs.length && i < 2; i++) {
        const h = hs[i];
        if (h && drawSkeleton(g, h.landmarks, i, !!h.held)) drew = true;
      }
    }
    if (!drew && drawSkeleton(g, hand.landmarks, 0, !!hand.held)) drew = true;
    if (!drew && hand.present && finite(hand.x) && finite(hand.y)) drawDot(g, hand);
  }

  function drawLabel(g, hand) {
    const size = clamp(Math.round(L.cw / 22), 11, 16);
    const bh = size + 8;
    const y = L.cy + L.ch - bh;
    g.fillStyle = 'rgba(15,20,25,0.72)';
    g.fillRect(L.cx, y, L.cw, bh);
    const present = !!(hand && hand.present);
    kit.text(g, handLabel(hand), L.cx + 6, y + bh / 2, {
      size, baseline: 'middle', bold: present, color: present ? T.boneColors[0] : '#8a9a9e',
    });
    if (input === 'camera' && fpsText) {
      kit.text(g, fpsText, L.cx + L.cw - 6, y + bh / 2, { size: size - 1, align: 'right', baseline: 'middle', color: '#c8c8c8' });
    }
  }

  // The problem, in words, on a strip across the top of the image.
  function drawAlert(g) {
    const size = clamp(Math.floor((L.cw * 0.9) / (shownAlert.text.length * 0.55)), 11, 20);
    const color = T.alertColors[shownAlert.level] || T.alertColors.warn;
    g.fillStyle = color;
    g.fillRect(L.cx, L.cy, L.cw, size + 12);
    kit.text(g, shownAlert.text, L.cx + L.cw / 2, L.cy + (size + 12) / 2, { size, bold: true, align: 'center', baseline: 'middle', color: '#ffffff' });
    g.strokeStyle = color;
    g.lineWidth = 4;
    g.strokeRect(L.cx + 2, L.cy + 2, L.cw - 4, L.ch - 4);
  }

  function drawToggle(g) {
    kit.button(g, button.x, button.y, button.w, button.h, T.buttonLabel, { hot, pressed: vis.desktop });
  }

  function draw(g, hand, video) {
    if (mode === 'opening') return;
    const isGame = mode === 'game';
    if (!isGame) drawToggle(g);
    const pinned = vis[key()];
    if (!pinned && !(auto > 0)) return;

    const ready = videoReady(video);
    const va = ready ? videoAspect(video) : 0;
    if (va > 0) setAspect(va);
    else if (hand && finite(hand.aspect)) setAspect(hand.aspect);
    layout();

    g.save();
    if (!pinned) g.globalAlpha = auto;
    else if (isGame) g.globalAlpha = alerting() ? 1 : T.gameAlpha;
    kit.panel(g, L.x, L.y, L.w, L.h, { title: T.title });
    g.fillStyle = '#0e2224';
    g.fillRect(L.cx, L.cy, L.cw, L.ch);

    g.save();
    g.beginPath();
    g.rect(L.cx, L.cy, L.cw, L.ch);
    g.clip();
    const h = hand || null;
    const hasLandmarks = !!h && anyLandmarks(h);
    if (ready) drawVideo(g, video);
    else if (!hasLandmarks) drawMessage(g, input === 'camera' ? MESSAGES.starting : MESSAGES.mouse);
    drawZone(g);
    if (h) drawHands(g, h);
    g.restore();

    drawLabel(g, h);
    if (shownAlert && (alerting() || !pinned)) drawAlert(g);
    g.strokeStyle = '#000000';
    g.lineWidth = 1;
    g.strokeRect(L.cx + 0.5, L.cy + 0.5, L.cw - 1, L.ch - 1);
    g.restore();
  }

  /* ---------------- control ---------------- */

  const shown = () => vis[key()] || alerting();
  function setVisible(v) {
    if (vis[key()] !== !!v) dirty = true;
    vis[key()] = !!v;
    if (!v && alert) dismissed = true; // closing it by hand holds until the next problem
  }
  function toggle() { setVisible(!shown()); }

  // The current problem, or null. Opens the window by itself while there is one.
  function setAlert(a) {
    const next = a || null;
    if (next === alert) return;
    if (!next) dismissed = false;
    alert = next;
    if (next) shownAlert = next;
    dirty = true;
  }

  return {
    update,
    draw,
    toggle,
    setVisible,
    setAlert,
    visible: shown,
    // Panel rectangle for the current mode (a copy; the panel may resize with the camera aspect).
    rect() {
      layout();
      return { x: L.x, y: L.y, w: L.w, h: L.h };
    },
    // Image area inside the panel (where landmarks are drawn).
    contentRect() {
      layout();
      return { x: L.cx, y: L.cy, w: L.cw, h: L.ch };
    },
    // Taskbar toggle button (desktop only).
    buttonRect: () => ({ x: button.x, y: button.y, w: button.w, h: button.h }),
    // 'desktop' | 'game' | 'opening'. The shell calls it every frame.
    setMode(m) {
      const next = m === 'game' || m === 'opening' ? m : 'desktop';
      if (next !== mode) { mode = next; dirty = true; auto = 0; }
    },
    mode: () => mode,
    // 'camera' | 'mouse': what the "no image" message says, and whether the fps is shown.
    setInput(kind) { input = kind === 'camera' ? 'camera' : 'mouse'; },
    fps: () => fps,
  };
}

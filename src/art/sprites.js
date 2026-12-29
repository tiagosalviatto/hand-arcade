// Pixel-art sprites drawn with Canvas 2D calls only. No image files.
// Every sprite is authored in a local box of -50..50 on both axes and scaled to the requested size.

export const SPRITES = [
  'floppy', 'crt', 'mouse', 'pager', 'stapler', 'cdrom', 'keyboard', 'mug', 'memo', 'warning',
  'hand_rock', 'hand_paper', 'hand_scissors', 'pc_tower',
  'printer', 'printer_angry', 'printer_open', 'paper_ball', 'toner_blast', 'shield', 'shockwave', 'coffee', 'heart',
  'icon_rps', 'icon_duel', 'icon_slice', 'icon_versus', 'icon_oral', 'icon_quiz', 'icon_close',
];

// ---------------------------------------------------------------- palette
const OUT = '#1c1c24';        // outline
const BEIGE = '#d9d2b6';
const BEIGE_HI = '#efe9d3';
const BEIGE_LO = '#a59e84';
const GREY = '#b4b4bc';
const GREY_LO = '#6e6e7a';
const SCREEN = '#2fb5b0';
const SCREEN_HI = '#8de6df';
const WHITE = '#fafafa';
const RED = '#d02828';
const YELLOW = '#f8d800';
const SKIN = '#f2c08a';
const SKIN_LO = '#c98f5c';

// ---------------------------------------------------------------- helpers
function px(g, color, x, y, w, h) {
  g.fillStyle = color;
  g.fillRect(x, y, w, h);
}

// Rectangle with a dark outline of thickness t.
function box(g, x, y, w, h, fill, t = 3, line = OUT) {
  px(g, line, x, y, w, h);
  px(g, fill, x + t, y + t, w - 2 * t, h - 2 * t);
}

function poly(g, pts, fill, stroke = OUT, lw = 3) {
  g.beginPath();
  g.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
  g.closePath();
  if (fill) { g.fillStyle = fill; g.fill(); }
  if (stroke) {
    g.lineWidth = lw;
    g.lineJoin = 'round';
    g.strokeStyle = stroke;
    g.stroke();
  }
}

function disc(g, x, y, r, fill, stroke = OUT, lw = 3) {
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  if (fill) { g.fillStyle = fill; g.fill(); }
  if (stroke) { g.lineWidth = lw; g.strokeStyle = stroke; g.stroke(); }
}

function line(g, x0, y0, x1, y1, color, lw = 3) {
  g.beginPath();
  g.moveTo(x0, y0);
  g.lineTo(x1, y1);
  g.lineWidth = lw;
  g.lineCap = 'butt';
  g.strokeStyle = color;
  g.stroke();
}

// Sub-drawing with its own transform, used by composite icons.
function sub(g, fn, x, y, s, rot = 0) {
  g.save();
  g.translate(x, y);
  if (rot) g.rotate(rot);
  g.scale(s, s);
  fn(g);
  g.restore();
}

// A bold "!" made of rectangles, centered on x, top at y.
function bang(g, x, y, h, color, w = 8) {
  px(g, color, x - w / 2, y, w, h * 0.65);
  px(g, color, x - w / 2, y + h * 0.78, w, h * 0.22);
}

// ---------------------------------------------------------------- slicing items
function floppy(g) {
  box(g, -40, -40, 80, 80, '#2c3f9a');
  px(g, '#4a63c8', -37, -37, 74, 4);                 // top highlight
  px(g, '#1c1c24', 33, -40, 7, 7);                   // cut corner
  box(g, -20, -40, 40, 28, GREY, 3);                 // metal shutter
  px(g, GREY_LO, -20, -18, 40, 3);
  px(g, OUT, 6, -35, 9, 17);                         // shutter window
  px(g, '#8c8c98', -16, -36, 6, 4);
  box(g, -28, 4, 56, 36, WHITE, 3);                  // label
  px(g, RED, -24, 8, 48, 5);
  px(g, '#6a6a80', -24, 18, 40, 3);
  px(g, '#6a6a80', -24, 25, 32, 3);
  px(g, '#6a6a80', -24, 32, 24, 3);
}

function crt(g) {
  box(g, -44, -42, 88, 66, BEIGE, 3);
  px(g, BEIGE_HI, -41, -39, 82, 3);
  box(g, -34, -33, 68, 48, OUT, 3);                  // bezel
  px(g, SCREEN, -31, -30, 62, 42);
  px(g, SCREEN_HI, -28, -27, 18, 4);                 // glare
  px(g, SCREEN_HI, -28, -23, 4, 10);
  px(g, '#1a7f7b', -31, 4, 62, 8);                   // shaded bottom of screen
  px(g, '#1a7f7b', -20, -8, 22, 3);                  // text lines on screen
  px(g, '#1a7f7b', -20, -14, 30, 3);
  px(g, '#30d030', 30 - 12, 18, 6, 3);               // power led
  box(g, -22, 24, 44, 9, BEIGE, 3);                  // neck
  box(g, -32, 32, 64, 12, BEIGE, 3);                 // base
  px(g, BEIGE_LO, -29, 39, 58, 2);
}

function mouse(g) {
  line(g, 0, -12, 0, -26, OUT, 3);                   // cable
  g.beginPath();
  g.moveTo(0, -26);
  g.quadraticCurveTo(-18, -34, -10, -44);
  g.lineWidth = 3;
  g.strokeStyle = OUT;
  g.stroke();
  box(g, -24, -14, 48, 60, BEIGE, 3);
  px(g, BEIGE_HI, -21, -11, 42, 3);
  px(g, OUT, -24, 8, 48, 3);                         // button split (horizontal)
  px(g, OUT, -1, -14, 3, 22);                        // button split (vertical)
  px(g, BEIGE_HI, -21, -8, 19, 13);                  // left button
  px(g, BEIGE_HI, 3, -8, 18, 13);                    // right button
  px(g, BEIGE_LO, -21, 36, 42, 7);                   // lower shade
  disc(g, 0, 26, 7, GREY, OUT, 2);                   // ball cover
}

function pager(g) {
  box(g, -28, -36, 56, 72, '#25252e', 3);
  px(g, '#44444f', -25, -33, 50, 3);
  box(g, -21, -29, 42, 26, '#9bd36b', 3);            // LCD
  px(g, '#4b7a2c', -17, -25, 6, 4);                  // digits
  px(g, '#4b7a2c', -9, -25, 6, 4);
  px(g, '#4b7a2c', 1, -25, 14, 4);
  px(g, '#4b7a2c', -17, -17, 30, 4);
  px(g, '#4b7a2c', -17, -10, 20, 3);
  for (let i = 0; i < 3; i++) box(g, -19 + i * 14, 5, 11, 9, GREY, 2); // buttons
  for (let i = 0; i < 4; i++) px(g, '#55555f', -19, 20 + i * 4, 38, 2); // speaker
  px(g, GREY, 20, -36, 8, 14);                       // belt clip
  px(g, GREY_LO, 24, -36, 2, 14);
}

function stapler(g) {
  box(g, -44, 8, 88, 18, '#2d2d36', 3);              // base
  px(g, '#505060', -41, 11, 82, 3);
  g.beginPath();                                     // top arm
  g.moveTo(-44, 8);
  g.lineTo(-44, -14);
  g.lineTo(-30, -26);
  g.lineTo(40, -22);
  g.lineTo(44, -8);
  g.lineTo(44, 8);
  g.closePath();
  g.fillStyle = RED;
  g.fill();
  g.lineWidth = 3;
  g.lineJoin = 'round';
  g.strokeStyle = OUT;
  g.stroke();
  px(g, '#f06060', -34, -20, 60, 4);                 // highlight
  px(g, '#9a1818', -40, -2, 82, 6);                  // shade
  px(g, GREY, 30, 26, 14, 6);                        // staple slot
  px(g, OUT, -10, -26, 3, 8);
  box(g, -46, -2, 8, 12, GREY, 2);                   // hinge
  px(g, GREY, 18, 14, 18, 4);                        // staple strip
}

function cdrom(g) {
  disc(g, 0, 0, 42, '#d6dde6', OUT, 3);
  g.lineWidth = 5;
  const rings = ['#f06aa0', '#f0d060', '#60d8a0', '#6aa8f0'];
  for (let i = 0; i < rings.length; i++) {
    g.beginPath();
    g.arc(0, 0, 34 - i * 4, -0.9 + i * 0.3, 0.6 + i * 0.3);
    g.strokeStyle = rings[i];
    g.stroke();
  }
  g.beginPath();
  g.arc(-8, -10, 28, 3.3, 4.4);                      // shine
  g.lineWidth = 4;
  g.strokeStyle = WHITE;
  g.stroke();
  disc(g, 0, 0, 14, '#a8b0bc', OUT, 3);
  g.beginPath();                                     // hole (even-odd so the background shows)
  g.arc(0, 0, 14, 0, Math.PI * 2);
  g.arc(0, 0, 6, 0, Math.PI * 2);
  g.fillStyle = '#a8b0bc';
  g.fill('evenodd');
  disc(g, 0, 0, 6, null, OUT, 3);
}

function keyboard(g) {
  box(g, -46, -20, 92, 46, BEIGE, 3);
  px(g, BEIGE_HI, -43, -17, 86, 3);
  px(g, BEIGE_LO, -43, 21, 86, 2);
  const rows = [[-38, -13, 10], [-35, -3, 9], [-32, 7, 8]];
  for (const [x0, y, n] of rows) {
    for (let i = 0; i < n; i++) box(g, x0 + i * 9, y, 7, 8, WHITE, 2);
  }
  box(g, -22, 17, 40, 6, WHITE, 2);                  // space bar
  px(g, '#30d030', 36, -16, 4, 3);                   // led
  px(g, '#30d030', 30, -16, 4, 3);
  px(g, OUT, -36, -34, 3, 14);                       // cable stub
  px(g, OUT, -36, -36, 20, 3);
}

function mug(g) {
  // steam
  g.lineWidth = 3;
  g.strokeStyle = '#c8d0d8';
  for (const sx of [-12, 4]) {
    g.beginPath();
    g.moveTo(sx, -16);
    g.quadraticCurveTo(sx + 9, -26, sx, -34);
    g.quadraticCurveTo(sx - 8, -42, sx + 2, -48);
    g.stroke();
  }
  // handle
  g.beginPath();
  g.arc(24, 12, 14, -Math.PI / 2, Math.PI / 2);
  g.lineWidth = 9;
  g.strokeStyle = OUT;
  g.stroke();
  g.beginPath();
  g.arc(24, 12, 14, -Math.PI / 2, Math.PI / 2);
  g.lineWidth = 4;
  g.strokeStyle = '#e8e8f0';
  g.stroke();
  box(g, -28, -16, 56, 62, '#e8e8f0', 3);            // body
  px(g, '#7a4a28', -25, -13, 50, 7);                 // coffee
  px(g, '#a8a8b8', -25, 36, 50, 7);                  // shade
  px(g, '#3060c0', -20, 8, 40, 8);                   // stripe
  px(g, WHITE, -22, -2, 4, 36);                      // shine
}

// ---------------------------------------------------------------- hazard and markers
function memo(g) {
  box(g, -34, -44, 68, 88, WHITE, 3, RED);
  px(g, RED, -34, -44, 68, 22);                      // red header
  bang(g, -20, -41, 16, WHITE, 6);                   // header "!"
  px(g, WHITE, -8, -38, 34, 4);                      // header text
  px(g, WHITE, -8, -30, 24, 3);
  for (let i = 0; i < 5; i++) px(g, '#6a6a76', -26, -14 + i * 9, i === 4 ? 30 : 52, 3);
  px(g, RED, 14, 28, 14, 10);                        // stamp
  px(g, WHITE, 17, 31, 8, 4);
  poly(g, [[34, 30], [34, 44], [20, 44]], '#c8c8d0', RED, 2); // folded corner
}

function warning(g) {
  poly(g, [[0, -44], [46, 38], [-46, 38]], YELLOW, OUT, 5);
  poly(g, [[0, -32], [34, 30], [-34, 30]], null, '#a08800', 2);
  bang(g, 0, -14, 40, OUT, 10);
}

// ---------------------------------------------------------------- hands (RPS)
function fingerBox(g, x, y, w, h) {
  box(g, x, y, w, h, SKIN, 3);
  px(g, SKIN_LO, x + w - 6, y + 4, 3, h - 8);
}

function handRock(g) {
  box(g, -34, -14, 68, 56, SKIN, 3);                 // back of fist
  for (let i = 0; i < 4; i++) {                      // curled fingers
    box(g, -34 + i * 17, -32, 17, 28, SKIN, 3);
    px(g, SKIN_LO, -34 + i * 17 + 3, -12, 11, 3);
  }
  box(g, -38, 4, 58, 20, SKIN, 3);                   // thumb across front
  px(g, SKIN_LO, -34, 18, 50, 3);
  px(g, '#f8d8b0', -30, -29, 10, 4);
  px(g, '#e8e8f0', -34, 42, 68, 6);                  // cuff
  px(g, OUT, -34, 42, 68, 3);
}

function handPaper(g) {
  box(g, -28, -6, 56, 50, SKIN, 3);                  // palm
  const tops = [-34, -46, -50, -42];
  for (let i = 0; i < 4; i++) fingerBox(g, -28 + i * 14, tops[i], 14, -tops[i] + 2);
  g.save();
  g.translate(-28, 22);
  g.rotate(-0.9);
  fingerBox(g, -30, -7, 34, 15);                     // thumb
  g.restore();
  px(g, SKIN, -25, -3, 50, 6);                       // hide finger/palm seams
  px(g, '#e8e8f0', -28, 44, 56, 6);
  px(g, OUT, -28, 44, 56, 3);
}

function handScissors(g) {
  box(g, -28, 0, 56, 44, SKIN, 3);                   // palm
  for (let i = 0; i < 2; i++) {                      // folded ring and pinky
    box(g, 2 + i * 13, -2, 13, 20, SKIN, 3);
  }
  g.save();
  g.translate(-8, 2);
  g.rotate(-0.32);
  fingerBox(g, -8, -50, 15, 54);                     // index
  g.restore();
  g.save();
  g.translate(8, 2);
  g.rotate(0.32);
  fingerBox(g, -7, -50, 15, 54);                     // middle
  g.restore();
  box(g, -34, 14, 34, 16, SKIN, 3);                  // thumb over folded fingers
  px(g, SKIN, -31, 11, 8, 6);
  px(g, '#e8e8f0', -28, 44, 56, 6);
  px(g, OUT, -28, 44, 56, 3);
}

function pcTower(g) {
  box(g, -28, -46, 56, 92, BEIGE, 3);
  px(g, BEIGE_HI, -25, -43, 3, 86);
  for (let i = 0; i < 2; i++) {                      // 5.25" bays
    box(g, -20, -38 + i * 17, 40, 13, BEIGE_LO, 2);
    px(g, OUT, -14, -33 + i * 17, 28, 3);
  }
  box(g, -20, -4, 28, 11, BEIGE_LO, 2);              // 3.5" floppy bay
  px(g, OUT, -14, 1, 16, 2);
  box(g, -20, 14, 14, 14, GREY, 2);                  // power button
  px(g, '#30d030', 4, 16, 5, 4);                     // leds
  px(g, '#f08030', 4, 23, 5, 4);
  for (let i = 0; i < 4; i++) px(g, BEIGE_LO, -20, 34 + i * 3, 40, 1.5); // vents
  px(g, BEIGE_LO, -25, 42, 50, 1);
}

// ---------------------------------------------------------------- printer family
// mode: 'normal' | 'angry' | 'open'
function printerBase(g, mode) {
  const body = mode === 'angry' ? '#dcb8a8' : BEIGE;
  // paper stack on top
  box(g, -26, -42, 52, 22, WHITE, 3);
  px(g, '#8a8a96', -20, -35, 40, 2);
  px(g, '#8a8a96', -20, -29, 30, 2);
  // main body
  box(g, -46, -22, 92, 52, body, 3);
  px(g, mode === 'angry' ? '#f0d0c0' : BEIGE_HI, -43, -19, 86, 3);
  px(g, mode === 'angry' ? '#b08878' : BEIGE_LO, -43, 24, 86, 3);
  // control panel
  box(g, 18, -17, 24, 12, OUT, 2);
  px(g, mode === 'angry' ? '#ff4040' : SCREEN, 20, -15, 20, 8);
  px(g, WHITE, 22, -13, 8, 2);
  // feet
  px(g, OUT, -42, 30, 12, 8);
  px(g, OUT, 30, 30, 12, 8);

  if (mode === 'open') {
    box(g, -34, -2, 68, 30, '#3a2a18', 3);           // open bay
    const glow = g.createRadialGradient(0, 14, 2, 0, 14, 22);
    glow.addColorStop(0, '#ffffe0');
    glow.addColorStop(0.5, '#ffd020');
    glow.addColorStop(1, 'rgba(255,120,0,0)');
    g.fillStyle = glow;
    g.fillRect(-26, -2, 52, 30);
    disc(g, 0, 14, 7, '#fff8a0', '#ff8000', 2);      // weak spot
    poly(g, [[-38, 30], [38, 30], [44, 44], [-44, 44]], BEIGE, OUT, 3); // tray flap
    px(g, BEIGE_LO, -36, 33, 72, 3);
  } else {
    box(g, -34, 8, 68, 8, OUT, 2);                   // output slot
    px(g, WHITE, -28, 11, 40, 4);                    // paper peeking out
  }
  if (mode === 'angry') {
    for (const ex of [-20, 6]) {
      px(g, '#ffe8e8', ex - 1, -12, 18, 14);
      px(g, '#ff1010', ex + 3, -9, 10, 10);
      px(g, '#ff8080', ex + 4, -8, 3, 3);
    }
    poly(g, [[-26, -17], [-2, -9], [-2, -14], [-26, -22]], OUT, OUT, 1); // angry brows
    poly(g, [[28, -17], [4, -9], [4, -14], [28, -22]], OUT, null, 1);
    px(g, OUT, -16, 18, 32, 3);                      // frown
    px(g, OUT, -20, 21, 6, 3);
    px(g, OUT, 14, 21, 6, 3);
  }
}

function printer(g) { printerBase(g, 'normal'); }
function printerAngry(g) { printerBase(g, 'angry'); }
function printerOpen(g) { printerBase(g, 'open'); }

// ---------------------------------------------------------------- duel effects
function paperBall(g) {
  const pts = [[-8, -38], [14, -34], [32, -20], [38, 2], [30, 26], [12, 38], [-12, 36], [-32, 24], [-38, 0], [-30, -24]];
  poly(g, pts, WHITE, OUT, 3);
  const creases = [[-20, -22, 4, -6], [4, -6, 28, -14], [-30, 6, -6, 10], [-6, 10, 10, 30], [10, 0, 30, 14], [-12, -30, -16, -8]];
  for (const [a, b, c, d] of creases) line(g, a, b, c, d, '#9a9aa8', 2);
  px(g, '#d8d8e0', 6, 14, 12, 10);
  px(g, '#d8d8e0', -26, -10, 10, 8);
}

function tonerBlast(g) {
  const blobs = [[0, 0, 28], [-26, 8, 20], [24, 6, 22], [-10, -24, 20], [14, -22, 18], [-14, 26, 18], [18, 26, 16]];
  for (const [x, y, r] of blobs) disc(g, x, y, r + 3, OUT, null);
  blobs.forEach(([x, y, r], i) => disc(g, x, y, r, i % 2 ? '#3a2060' : '#25182f', null));
  for (const [x, y, r] of blobs) {
    g.beginPath();
    g.arc(x - r * 0.25, y - r * 0.25, r * 0.55, 3.3, 4.7);
    g.lineWidth = 3;
    g.strokeStyle = '#8a50d0';
    g.stroke();
  }
  for (const [x, y] of [[-34, -26], [36, -12], [30, 36], [-36, 34]]) px(g, '#6a38a8', x, y, 6, 6);
}

function shield(g) {
  const outline = [[-38, -42], [38, -42], [38, 8], [0, 46], [-38, 8]];
  poly(g, outline, '#2858c8', OUT, 5);
  g.save();
  g.beginPath();
  g.moveTo(-38, -42);
  g.lineTo(38, -42);
  g.lineTo(38, 8);
  g.lineTo(0, 46);
  g.lineTo(-38, 8);
  g.closePath();
  g.clip();
  for (let r = 0; r < 7; r++) {                      // brick rows
    const y = -40 + r * 12;
    px(g, '#7aa0f0', -40, y, 80, 2);
    const off = r % 2 ? 0 : 10;
    for (let x = -40 - off; x < 42; x += 20) px(g, '#7aa0f0', x, y, 2, 12);
    px(g, '#4a7ae0', -40, y + 3, 80, 3);
  }
  g.restore();
  poly(g, outline, null, OUT, 5);
  px(g, '#ff8030', -8, -6, 16, 4);                   // flame emblem (firewall)
  px(g, '#ffd040', -4, -12, 8, 6);
  px(g, '#ff8030', -6, -2, 12, 8);
}

function shockwave(g) {
  disc(g, 0, 0, 40, null, '#7ad8f8', 6);
  disc(g, 0, 0, 30, null, WHITE, 5);
  disc(g, 0, 0, 20, null, '#7ad8f8', 3);
  const a = [0.3, 1.7, 3.2, 4.6];
  for (const t of a) {                               // pixel sparks
    px(g, WHITE, Math.cos(t) * 46 - 3, Math.sin(t) * 46 - 3, 6, 6);
  }
}

function coffee(g) {
  g.lineWidth = 3;
  g.strokeStyle = '#c8d0d8';
  for (const sx of [-12, 6]) {
    g.beginPath();
    g.moveTo(sx, -12);
    g.quadraticCurveTo(sx + 8, -22, sx, -30);
    g.stroke();
  }
  g.beginPath();                                     // handle
  g.arc(26, 8, 12, -Math.PI / 2, Math.PI / 2);
  g.lineWidth = 8;
  g.strokeStyle = OUT;
  g.stroke();
  box(g, -30, -12, 56, 48, WHITE, 3);
  px(g, '#7a4a28', -27, -9, 50, 6);
  px(g, '#b8b8c8', -27, 28, 50, 5);
  px(g, '#20a040', -4, 4, 8, 22);                    // plus sign
  px(g, '#20a040', -11, 11, 22, 8);
  box(g, -42, 36, 84, 10, BEIGE, 3);                 // saucer
}

function heart(g) {
  const rows = [
    '.XX...XX.',
    'XXXX.XXXX',
    'XXXXXXXXX',
    'XXXXXXXXX',
    '.XXXXXXX.',
    '..XXXXX..',
    '...XXX...',
    '....X....',
  ];
  const c = 9;
  const x0 = -(rows[0].length * c) / 2;
  const y0 = -(rows.length * c) / 2;
  const at = (r, k) => rows[r] && rows[r][k] === 'X';
  // outline pass
  for (let r = -1; r <= rows.length; r++) {
    for (let k = -1; k <= rows[0].length; k++) {
      if (at(r, k)) continue;
      if (at(r - 1, k) || at(r + 1, k) || at(r, k - 1) || at(r, k + 1)) px(g, OUT, x0 + k * c, y0 + r * c, c, c);
    }
  }
  for (let r = 0; r < rows.length; r++) {
    for (let k = 0; k < rows[r].length; k++) {
      if (rows[r][k] === 'X') px(g, r > 3 || k > 6 ? '#b01828' : RED, x0 + k * c, y0 + r * c, c, c);
    }
  }
  px(g, '#ff9090', x0 + c, y0 + c, c, c);
  px(g, '#ff9090', x0 + c, y0 + 2 * c, c / 2, c);
}

// ---------------------------------------------------------------- icons
function iconRps(g) {
  sub(g, handRock, -22, 6, 0.62, -0.15);
  sub(g, handScissors, 24, -2, 0.62, 0.2);
}

function iconDuel(g) {
  sub(g, printer, -6, 6, 0.85);
  poly(g, [[34, -48], [10, -4], [24, -4], [14, 36], [46, -14], [30, -14], [42, -48]], YELLOW, OUT, 3);
}

// Two open hands facing each other with a bolt between them: the online duel.
function iconVersus(g) {
  sub(g, handPaper, -30, 8, 0.6);
  g.save();
  g.scale(-1, 1);
  sub(g, handPaper, -30, 8, 0.6);
  g.restore();
  poly(g, [[5, -46], [-14, -4], [-3, -4], [-11, 34], [14, -12], [2, -12], [11, -46]], YELLOW, OUT, 3);
}

// Chamada Oral: a flipchart with a sum and a red question mark.
function iconOral(g) {
  line(g, -26, 30, -38, 48, OUT, 8);
  line(g, 26, 30, 38, 48, OUT, 8);
  box(g, -46, -44, 92, 76, WHITE, 4);
  px(g, '#c9ccd6', -42, -40, 84, 6);
  px(g, '#1d2d6b', -34, -12, 20, 6);                 // +
  px(g, '#1d2d6b', -27, -19, 6, 20);
  px(g, '#1d2d6b', -6, -16, 16, 5);                  // =
  px(g, '#1d2d6b', -6, -7, 16, 5);
  px(g, RED, 18, -22, 16, 6);                        // ?
  px(g, RED, 28, -22, 6, 16);
  px(g, RED, 20, -10, 14, 6);
  px(g, RED, 20, -10, 6, 12);
  px(g, RED, 20, 8, 6, 6);
  px(g, YELLOW, -34, 14, 68, 6);                     // timer bar
  px(g, OUT, 6, 14, 28, 6);
}

// Office Quizz: two players' buzzers under a marquee with a question mark.
function iconQuiz(g) {
  box(g, -46, -46, 92, 58, '#7a1f4d', 4);
  for (let i = 0; i < 8; i++) {                      // marquee bulbs
    px(g, i % 2 ? YELLOW : WHITE, -40 + i * 10.6, -41, 6, 6);
    px(g, i % 2 ? WHITE : YELLOW, -40 + i * 10.6, 1, 6, 6);
  }
  px(g, YELLOW, -10, -31, 20, 7);                    // ?
  px(g, YELLOW, 4, -31, 7, 16);
  px(g, YELLOW, -3, -19, 14, 6);
  px(g, YELLOW, -3, -19, 7, 9);
  px(g, YELLOW, -3, -7, 7, 6);
  for (const [x, hi, lo] of [[-25, '#4aa3ff', '#1c5fb0'], [25, '#ffa63d', '#b8630c']]) {
    g.beginPath();                                   // button dome
    g.arc(x, 32, 15, Math.PI, 0);
    g.closePath();
    g.fillStyle = hi; g.fill();
    g.lineWidth = 4; g.strokeStyle = OUT; g.stroke();
    px(g, WHITE, x - 8, 22, 6, 4);
    box(g, x - 21, 32, 42, 14, lo, 4);
  }
}

function iconSlice(g) {
  sub(g, floppy, 0, 0, 0.9);
  line(g, -46, 40, 46, -40, OUT, 9);                 // slash
  line(g, -46, 40, 46, -40, WHITE, 4);
}

function iconClose(g) {
  box(g, -40, -40, 80, 80, RED, 4);
  px(g, '#f06060', -36, -36, 72, 4);
  g.lineCap = 'butt';
  line(g, -20, -20, 20, 20, WHITE, 11);
  line(g, 20, -20, -20, 20, WHITE, 11);
}

const DRAWERS = {
  floppy, crt, mouse, pager, stapler, cdrom, keyboard, mug, memo, warning,
  hand_rock: handRock, hand_paper: handPaper, hand_scissors: handScissors, pc_tower: pcTower,
  printer, printer_angry: printerAngry, printer_open: printerOpen,
  paper_ball: paperBall, toner_blast: tonerBlast, shield, shockwave, coffee, heart,
  icon_rps: iconRps, icon_duel: iconDuel, icon_slice: iconSlice, icon_versus: iconVersus, icon_oral: iconOral, icon_quiz: iconQuiz, icon_close: iconClose,
};

// ---------------------------------------------------------------- public API
export function draw(g, name, x, y, size, opts) {
  const o = opts || {};
  const fn = Object.prototype.hasOwnProperty.call(DRAWERS, name) ? DRAWERS[name] : null;
  g.save();
  g.translate(x, y);
  if (o.rot) g.rotate(o.rot);
  g.globalAlpha = o.alpha === undefined ? 1 : o.alpha;
  if (!fn) {
    g.fillStyle = '#ff00ff';
    g.fillRect(-size / 2, -size / 2, size, size);
    g.restore();
    return;
  }
  const s = size / 100;
  g.scale(s, s);
  if (o.half === 'left' || o.half === 'right') {
    g.beginPath();
    g.rect(o.half === 'left' ? -70 : 0, -70, 70, 140);
    g.clip();
  }
  g.lineCap = 'butt';
  g.lineJoin = 'miter';
  fn(g);
  g.restore();
}

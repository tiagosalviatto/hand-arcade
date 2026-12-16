// Hand cursor and close button, always drawn on top of everything.

const W = 1280;
const H = 720;
const RING_RADIUS = 22;
const RING_PINCH_RADIUS = 12;

// Reaches the screen edges on purpose: hand coordinates are clamped to the canvas, so a hand
// pushed into the top-right corner must still land inside the rect.
export const CLOSE_RECT = { x: 1280 - 72, y: 0, w: 72, h: 72 };

export function createCursor() {
  function draw(g, hand) {
    if (!hand || !hand.present) return;
    const x = hand.x * W;
    const y = hand.y * H;
    const r = hand.pinch ? RING_PINCH_RADIUS : RING_RADIUS;

    // dark outline
    g.beginPath();
    g.arc(x, y, r + 3, 0, Math.PI * 2);
    g.strokeStyle = '#000000';
    g.lineWidth = 8;
    g.stroke();

    // white ring
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    if (hand.pinch) {
      g.fillStyle = '#ffffff';
      g.fill();
    }
    g.strokeStyle = '#ffffff';
    g.lineWidth = 4;
    g.stroke();

    // centre dot so the exact pointing spot is visible
    g.beginPath();
    g.arc(x, y, 3, 0, Math.PI * 2);
    g.fillStyle = hand.pinch ? '#000000' : '#ffffff';
    g.fill();
  }
  return { draw };
}

export function drawCloseButton(g, kit, art, hot) {
  const r = CLOSE_RECT;
  kit.button(g, r.x, r.y, r.w, r.h, '', { hot: !!hot });
  art.draw(g, 'icon_close', r.x + r.w / 2, r.y + r.h / 2, r.w - 16);
}

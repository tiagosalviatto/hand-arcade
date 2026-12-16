// Mouse source: pointer = hand, left button = pinch, number keys pick the gesture.

const KEY_GESTURES = {
  '1': 'Closed_Fist',
  '2': 'Open_Palm',
  '3': 'Victory',
  '4': 'Thumb_Up',
  '5': 'Pointing_Up',
  '0': 'None',
};

export function createMouseSource(target) {
  let inside = false;
  let down = false;
  let x = 0.5;
  let y = 0.5;
  let gesture = 'None';
  let win = null;
  let listening = false;

  function locate(e) {
    const r = target.getBoundingClientRect();
    if (r.width > 0) x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    if (r.height > 0) y = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
  }

  const onMove = (e) => { inside = true; locate(e); down = (e.buttons & 1) === 1; };
  const onEnter = (e) => { inside = true; locate(e); };
  const onLeave = () => { inside = false; };
  // `pressed` latches a click until the next read(), so a press and release that both
  // land between two frames still produces one pinched frame.
  let pressed = false;
  const onDown = (e) => { inside = true; locate(e); if (e.button === 0) { down = true; pressed = true; } };
  const onUp = (e) => { if (e.button === 0) down = false; };
  const onKey = (e) => {
    if (Object.prototype.hasOwnProperty.call(KEY_GESTURES, e.key)) gesture = KEY_GESTURES[e.key];
  };

  return {
    async start() {
      if (listening) return;
      listening = true;
      win = (target.ownerDocument && target.ownerDocument.defaultView) ||
        (typeof window !== 'undefined' ? window : null);
      target.addEventListener('pointermove', onMove);
      target.addEventListener('pointerenter', onEnter);
      target.addEventListener('pointerleave', onLeave);
      target.addEventListener('pointerdown', onDown);
      if (win) {
        win.addEventListener('pointerup', onUp);
        win.addEventListener('keydown', onKey);
      }
    },

    stop() {
      if (!listening) return;
      listening = false;
      target.removeEventListener('pointermove', onMove);
      target.removeEventListener('pointerenter', onEnter);
      target.removeEventListener('pointerleave', onLeave);
      target.removeEventListener('pointerdown', onDown);
      if (win) {
        win.removeEventListener('pointerup', onUp);
        win.removeEventListener('keydown', onKey);
      }
      win = null;
      inside = false;
      down = false;
    },

    read(tSec) {
      const pinching = down || pressed;
      pressed = false;
      if (!inside) return { t: tSec, hands: [] };
      return {
        t: tSec,
        hands: [{ x, y, pinchDist: pinching ? 0.1 : 1.0, gesture, handedness: 'Right' }],
      };
    },
  };
}

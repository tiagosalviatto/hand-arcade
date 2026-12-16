// Desktop menu drawn on the canvas: teal background, taskbar, one big icon per game.

const W = 1280;
const H = 720;
const ICON_SIZE = 200;
const ICON_GAP = 80;
const ICON_TOP = 190;
const TASKBAR_H = 56;

// Icon boxes spread across the screen centre.
export function iconRects(count) {
  const n = Math.max(0, count | 0);
  const total = n * ICON_SIZE + Math.max(0, n - 1) * ICON_GAP;
  const x0 = (W - total) / 2;
  const rects = [];
  for (let i = 0; i < n; i++) {
    rects.push({ x: x0 + i * (ICON_SIZE + ICON_GAP), y: ICON_TOP, w: ICON_SIZE, h: ICON_SIZE });
  }
  return rects;
}

export function createDesktop({ games, art, kit, sfx }) {
  const rects = iconRects(games.length);
  let hovered = -1;

  function update(dt, hand) {
    hovered = -1;
    for (let i = 0; i < rects.length; i++) {
      const r = rects[i];
      if (kit.hit(hand, r.x, r.y, r.w, r.h)) { hovered = i; break; }
    }
    if (hovered >= 0 && hand && hand.pinchStart) {
      sfx.play('open');
      return games[hovered].meta.id;
    }
    return null;
  }

  function draw(g, clockText = '') {
    const { PAL } = kit;
    g.fillStyle = PAL.desk;
    g.fillRect(0, 0, W, H);

    kit.text(g, 'Sala de Jogos', W / 2, 96, { size: 48, bold: true, align: 'center', color: PAL.light });
    kit.text(g, 'Aponte para um ícone e faça a pinça para abrir', W / 2, 140, { size: 24, align: 'center', color: PAL.light });

    games.forEach((mod, i) => {
      const r = rects[i];
      const hot = i === hovered;
      if (hot) {
        g.fillStyle = PAL.title;
        g.fillRect(r.x - 8, r.y - 8, r.w + 16, r.h + 16 + 56);
        g.strokeStyle = PAL.yellow;
        g.lineWidth = 3;
        g.strokeRect(r.x - 8, r.y - 8, r.w + 16, r.h + 16 + 56);
      }
      art.draw(g, mod.meta.icon, r.x + r.w / 2, r.y + r.h / 2, hot ? 176 : 160);
      kit.text(g, mod.meta.title, r.x + r.w / 2, r.y + r.h + 40, {
        size: 21, bold: true, align: 'center', color: PAL.light,
      });
    });

    // taskbar
    const ty = H - TASKBAR_H;
    kit.panel(g, 0, ty, W, TASKBAR_H);
    kit.button(g, 6, ty + 6, 130, TASKBAR_H - 12, 'Iniciar');
    kit.panel(g, W - 140, ty + 6, 132, TASKBAR_H - 12, { sunken: true });
    kit.text(g, clockText, W - 74, ty + TASKBAR_H / 2, { size: 24, align: 'center', baseline: 'middle' });
  }

  return { update, draw };
}

// Placeholder game used until the real games land. Exercises the whole game contract.

export function createStubGame(ctx, title) {
  let phase = 'play';
  let time = 0;
  let pinches = 0;
  let last = null;

  return {
    start() { phase = 'play'; time = 0; pinches = 0; },
    update(dt, hand) {
      last = hand;
      if (phase === 'over') {
        const action = ctx.kit.endScreenAction(ctx, hand);
        if (action === 'again') this.start();
        else if (action === 'exit') ctx.exit();
        return;
      }
      time += dt;
      if (hand.pinchStart) { pinches += 1; ctx.sfx.play('click'); }
      if (pinches >= 3) phase = 'over';
    },
    draw(g) {
      const { kit, W, H } = ctx;
      g.fillStyle = kit.PAL.desk;
      g.fillRect(0, 0, W, H);
      kit.panel(g, 340, 200, 600, 260, { title });
      kit.text(g, 'Em construção', W / 2, 310, { size: 36, align: 'center', bold: true });
      kit.text(g, `Pinças: ${pinches} / 3`, W / 2, 370, { size: 26, align: 'center' });
      if (last) kit.text(g, `Pose: ${last.pose}`, W / 2, 410, { size: 22, align: 'center' });
      if (phase === 'over' && last) {
        kit.endScreen(g, ctx, last, { title, lines: ['Stub concluído.'] });
      }
    },
    stop() {},
    get state() { return { phase, time, pinches }; },
  };
}

// Runs inside the page. Steps the real game deterministically, much faster than real time.
window.__drive = (() => {
  const o = window.__omc; const { sim } = o;
  let plan = null; let hold = 0; let again = null;
  const bot = (dt) => {
    const s = sim.state; const p = s.player;
    if (s.phase !== 'run') return;
    if (hold > 0) { hold -= dt * s.tempo; if (hold <= 0) sim.release(); }
    if (p.grounded && plan?.id !== p.candle) {
      const i = s.candles.findIndex((c) => c.id === p.candle);
      const [c, n, m] = [s.candles[i], s.candles[i + 1], s.candles[i + 2]];
      const skip = !n.green && m.green && m.top - c.top < 3;
      plan = { id: p.candle, x: c.rugT >= 0 ? p.x + 0.4 : c.x + c.w / 2 - (skip ? 0.3 : 0.9), hold: skip || n.top - c.top > 1.1 ? 0.3 : 0.16, target: skip ? m : n, skip };
    }
    if (p.grounded && plan && p.x >= plan.x) { sim.press(); hold = plan.hold; again = plan.skip ? 'apex' : 'rescue'; }
    else if (!p.grounded && again && ((again === 'apex' && p.vy < 1.5) || (again === 'rescue' && p.vy < -5 && p.y < plan.target.top + 0.5 && p.x < plan.target.x - plan.target.w / 2))) { sim.press(); hold = 0.2; again = null; }
  };
  const restart = (seed) => { sim.reset(seed); plan = null; hold = 0; again = null; };
  // Advance game time; draw only the last `draw` seconds. `until(s)` can stop early.
  const go = (sec, { useBot = true, draw = 0.5, dt = 1 / 60, until } = {}) => {
    const render = o.stage.render; const n = Math.round(sec / dt);
    // Pop-ups fade in real time, so skipped game time must not pile them up in the picture.
    const { popup, banner } = o.hud; const mute = () => {};
    for (let i = 0; i < n; i++) {
      const drawing = i >= n - draw / dt;
      o.hud.popup = drawing ? popup : mute; o.hud.banner = drawing ? banner : mute;
      o.stage.render = drawing && i % 4 === 0 ? render : () => {};
      if (useBot) bot(dt);
      o.tick(dt);
      if (until?.(sim.state, o.show)) break;
    }
    Object.assign(o.hud, { popup, banner });
    o.stage.render = render; render(dt);
    return sim.state.phase;
  };
  const pixel = () => {
    const g = o.stage.renderer.getContext(); o.stage.render(0.016);
    const w = g.drawingBufferWidth; const h = g.drawingBufferHeight; const b = new Uint8Array(4); let sum = 0;
    for (let i = 1; i < 8; i++) for (let j = 1; j < 8; j++) { g.readPixels((w * i) >> 3, (h * j) >> 3, 1, 1, g.RGBA, g.UNSIGNED_BYTE, b); sum += b[0] + b[1] + b[2]; }
    return Math.round(sum / 147);
  };
  o.paused = true;
  return { go, restart, pixel, bot };
})();

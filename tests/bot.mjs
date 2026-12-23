// A bot with human-like limits: reaction delay, timing noise and a chance to misread the situation.
// `sellWhen(state, next)` may decide to sell, looked at every 0.1 s like a person would.
export const playRun = (createSim, seed, skill, maxT = 180, sellWhen = null) => {
  const sim = createSim(seed);
  let r = seed * 7919 + 13;
  const rnd = () => { r = (r * 1103515245 + 12345) & 0x7fffffff; return r / 0x7fffffff; };
  const gauss = () => rnd() + rnd() + rnd() - 1.5;
  sim.start();
  const dt = 1 / 120;
  let plan = null; let holdLeft = 0; let doubleAt = null; let cause = 'timeout'; const log = {};
  let look = 0; let sale = null;
  while (sim.state.t < maxT) {
    const s = sim.state; const p = s.player;
    look -= dt;
    if (sellWhen && look <= 0) {
      look = 0.1;
      const next = s.candles.find((c) => !c.touched && c.x + c.w / 2 > p.x);
      if (sellWhen(s, next) && sim.sell()) sale = sim.drain().find((e) => e.type === 'sold');
      if (sale) break;
    }
    if (p.grounded && (!plan || plan.id !== p.candle)) {
      const i = s.candles.findIndex((c) => c.id === p.candle);
      const [c, n, m] = [s.candles[i], s.candles[i + 1], s.candles[i + 2]];
      const rise = n.top - c.top;
      const skip = !n.green && m?.green && m.top - c.top < 3 && rnd() < skill.read;
      const lead = skip ? 0.25 : clampLead((n.x - (c.x + c.w / 2)) > 3.6 ? 0.3 : 0.9);
      const jumpX = (c.rugT >= 0 ? p.x + 0.6 : c.x + c.w / 2 - lead) + gauss() * skill.noise * 7.2 * s.tempo;
      plan = { id: p.candle, jumpX, hold: skip || rise > 1.1 ? 0.3 : rise > 0.3 ? 0.17 : 0.07, skip, target: skip ? m : n };
    }
    if (p.grounded && plan && p.x >= plan.jumpX) {
      sim.press(); holdLeft = plan.hold + gauss() * skill.noise * 0.5;
      doubleAt = plan.skip ? 'apex' : 'rescue'; plan.done = true;
    }
    if (holdLeft > 0) { holdLeft -= dt * s.tempo; if (holdLeft <= 0) sim.release(); }
    if (!p.grounded && doubleAt && plan) {
      const t = plan.target;
      const late = doubleAt === 'apex' ? p.vy < 1.5 + gauss() : (p.vy < -5 && p.y < t.top + 0.5 && p.x < t.x - t.w / 2 && rnd() < skill.read * 0.2);
      if (late) { sim.press(); holdLeft = 0.2; doubleAt = null; }
    }
    sim.step(dt);
    for (const e of sim.drain()) { log[e.type] = (log[e.type] || 0) + 1; if (e.type === 'dead') cause = e.cause; }
    if (sim.state.phase !== 'run') break;
  }
  const s = sim.state;
  return { t: s.t, value: s.value, peak: s.peak, cause, landings: s.landings, moon: s.phase === 'moon', log, sold: !!sale, top: sale?.after === 'dump', state: s };
};
const clampLead = (v) => v;
export const SKILLS = {
  novice: { noise: 0.075, read: 0.35 }, decent: { noise: 0.045, read: 0.75 }, expert: { noise: 0.02, read: 0.97 },
};

// How long does the wardrobe last, and when do the titles come? A simulated player buys the cheapest thing he can. node tests/career.mjs
import { createSim } from '../game/js/sim.js';
import { createMeta, HATS, HOODIES } from '../game/js/meta.js';
import { playRun, SKILLS } from './bot.mjs';

const goods = [...HATS, ...HOODIES].filter((i) => i.price > 0).sort((a, b) => a.price - b.price);
const WAYS = { 'never sells': null, 'sells over $3K': (s, n) => s.value >= 3000 && n && !n.green && s.player.grounded };
for (const [name, skill] of Object.entries(SKILLS)) for (const [way, when] of Object.entries(WAYS)) {
  const meta = createMeta({ getItem: () => null, setItem: () => {} });
  const titles = []; const bought = []; let sec = 0; let done = 0;
  for (let i = 1; i <= 400 && !done; i++) {
    const r = playRun(createSim, i, skill, 180, when); const s = r.state; sec += s.t + 4;
    const out = meta.finishRun({ sold: r.sold || r.moon, top: r.top, moon: r.moon, value: s.value, seconds: s.t, progress: s.progress, zone: s.zone, bestCombo: s.bestCombo,
      coinsTaken: s.coinsTaken, perfects: 0, rugsEscaped: 0, maxLev: 0, redsHit: 1, doubles: 0 });
    if (out.fame.up) titles.push(`${i} ${out.fame.title}`);
    for (const g of goods) if (meta.buy(g.id)) bought.push(`${i} ${g.id}`);
    if (bought.length === goods.length) done = i;
  }
  console.log(`\n${name}, ${way}: wardrobe complete ${done ? `after ${done} runs, ${Math.round(sec / 60)} min` : 'not within 400 runs'}\n  titles ${titles.join(', ')}\n  last buys ${bought.slice(-4).join(', ')}`);
}

// Which way of playing pays best? Coins per minute (4 s between runs) and money banked, for each skill level.
import { createSim } from '../game/js/sim.js';
import { createMeta } from '../game/js/meta.js';
import { playRun, SKILLS } from './bot.mjs';

const RUNS = +process.argv[2] || 250;
const beforeRed = (s, next) => next && !next.green && s.player.grounded;
const WAYS = {
  'never sell': null,
  'panic (sell when falling)': (s) => !s.player.grounded && s.player.vy < -14,
  'sell at $2K': (s) => s.value >= 2000,
  'sell at $10K': (s) => s.value >= 10000,
  'first red after 5 s': (s, n) => s.t > 5 && beforeRed(s, n),
  'red once over $3K': (s, n) => s.value >= 3000 && beforeRed(s, n),
  'red once over $10K': (s, n) => s.value >= 10000 && beforeRed(s, n),
  'red once over $50K': (s, n) => s.value >= 50000 && beforeRed(s, n),
};
for (const [name, skill] of Object.entries(SKILLS)) {
  console.log(`\n${name}`);
  for (const [way, sellWhen] of Object.entries(WAYS)) {
    const meta = createMeta({ getItem: () => null, setItem: () => {} });
    let coins = 0; let sec = 0; let sold = 0; const banked = [];
    for (let i = 1; i <= RUNS; i++) {
      const r = playRun(createSim, i, skill, 180, sellWhen); const s = r.state;
      const out = meta.finishRun({ sold: r.sold || r.moon, top: r.top, moon: r.moon, value: s.value, seconds: s.t, progress: s.progress, zone: s.zone, bestCombo: s.bestCombo,
        coinsTaken: s.coinsTaken, perfects: 0, rugsEscaped: 0, maxLev: 0, redsHit: 1, doubles: 0 });
      coins += out.found - out.lost + out.bonus.reduce((a, b) => a + b.n, 0); sec += s.t + 4; sold += r.sold; banked.push(out.banked);
    }
    banked.sort((a, b) => a - b);
    console.log(`  ${way.padEnd(27)} sold ${`${Math.round(sold / RUNS * 100)}%`.padStart(4)} | ${(sec / RUNS - 4).toFixed(0).padStart(3)} s | coins/run ${(coins / RUNS).toFixed(0).padStart(4)} | coins/min ${(coins / sec * 60).toFixed(0).padStart(4)} | banked median $${Math.round(banked[RUNS >> 1]).toLocaleString('en-US')}`);
  }
}

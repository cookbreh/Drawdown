// Try numbers of TUNE against the simulated players: node tests/tune.mjs seaRoom=1.2 seaRoom=1.2,tempoRate=.01 [runs=300]
// "low" = share of the time after 12 s with the next candle less than 1.6 out of the wax, "alarm" = share with the wax warning on.
import { createSim, TUNE } from '../game/js/sim.js';
import { playRun, SKILLS } from './bot.mjs';

const args = process.argv.slice(2);
const N = +(args.find((a) => a.startsWith('runs=')) || 'runs=300').slice(5);
const kept = { ...TUNE };
for (const arg of ['', ...args.filter((a) => !a.startsWith('runs='))]) {
  Object.assign(TUNE, kept, Object.fromEntries(arg.split(',').filter(Boolean).map((p) => p.split('=')).map(([k, v]) => [k, +v])));
  console.log(`\n${arg || 'now'}`);
  for (const [name, skill] of Object.entries(SKILLS)) {
    let frames = 0; let low = 0; let alarm = 0;
    const watched = (seed) => {
      const sim = createSim(seed); const { step } = sim;
      sim.step = (dt) => {
        step(dt); const s = sim.state;
        if (s.phase !== 'run' || s.t < 12) return;
        const next = s.candles.find((c) => c.x - c.w / 2 > s.player.x);
        frames++; if (next && next.top - s.seaY < 1.6) low++; if (s.margin < 0.3) alarm++;
      };
      return sim;
    };
    const runs = Array.from({ length: N }, (_, i) => playRun(watched, i + 1, skill, 180));
    const mid = (f) => runs.map(f).sort((a, b) => a - b)[N >> 1];
    const share = (n) => `${((100 * n) / Math.max(1, frames)).toFixed(0)}%`;
    const wax = runs.filter((r) => r.cause === "sea" && !r.moon).length;
    console.log(`  ${name.padEnd(7)} wax caught ${((100 * wax) / N).toFixed(0)}%, ${mid((r) => r.t).toFixed(0)} s, peak $${(mid((r) => r.peak) / 1000).toFixed(1)}K, moon ${((100 * runs.filter((r) => r.moon).length) / N).toFixed(1)}%, low ${share(low)}, alarm ${share(alarm)}`);
  }
}

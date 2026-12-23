// What does every hat do to the balance? node tests/hats.mjs [runs]
import { createSim, HAT_RULES } from '../game/js/sim.js';
import { playRun, SKILLS } from './bot.mjs';

const N = +process.argv[2] || 200;
const dressed = (hat) => (seed) => { const sim = createSim(seed); sim.reset(seed, { hat }); return sim; };
for (const hat of [null, ...Object.keys(HAT_RULES)]) {
  const cells = Object.entries(SKILLS).map(([name, skill]) => {
    const runs = Array.from({ length: N }, (_, i) => playRun(dressed(hat), i + 1, skill, 180));
    const mid = (f) => runs.map(f).sort((a, b) => a - b)[N >> 1];
    const moon = Math.round((runs.filter((r) => r.moon).length / N) * 100);
    return `${name} ${mid((r) => r.t).toFixed(0).padStart(2)} s $${(mid((r) => r.peak) / 1000).toFixed(1)}K coins ${mid((r) => r.state.coinsTaken)} moon ${moon}%`;
  });
  console.log(String(hat).padEnd(10), cells.join(' | '));
}

// How does every twist play? node tests/twists.mjs [runs]
import { createSim, TWISTS } from '../game/js/sim.js';
import { playRun, SKILLS } from './bot.mjs';

const N = +process.argv[2] || 200;
const withTwist = (twist) => (seed) => { const sim = createSim(seed); sim.reset(seed, { twist }); return sim; };
for (const twist of [null, ...Object.keys(TWISTS)]) {
  const cells = Object.entries(SKILLS).map(([name, skill]) => {
    const runs = Array.from({ length: N }, (_, i) => playRun(withTwist(twist), i + 1, skill, 180));
    const mid = (f) => runs.map(f).sort((a, b) => a - b)[N >> 1];
    const moon = Math.round(runs.filter((r) => r.moon).length / N * 100);
    return `${name} ${mid((r) => r.t).toFixed(0).padStart(2)} s $${(mid((r) => r.peak) / 1000).toFixed(1)}K coins ${mid((r) => r.state.coinsTaken)} moon ${moon}%`;
  });
  console.log(String(twist).padEnd(12), cells.join(' | '));
}

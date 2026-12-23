// Compare trip lengths and zone positions with bot players: node tests/sweep.mjs 600,.16,.38,.66 520,.18,.42,.7
import { createSim, TUNE, ZONES } from '../game/js/sim.js';
import { playRun, SKILLS } from './bot.mjs';

const RUNS = 300;
for (const arg of process.argv.slice(2)) {
  const [moonX, z1, z2, z3] = arg.split(',').map(Number);
  TUNE.moonX = moonX;
  [z1, z2, z3].forEach((at, i) => { ZONES[i + 1].at = at; });
  console.log(`\nmoon at ${moonX}, zones ${z1} / ${z2} / ${z3}`);
  for (const [name, skill] of Object.entries(SKILLS)) {
    let last;
    const far = []; const times = []; const peaks = [];
    for (let i = 1; i <= RUNS; i++) {
      const run = playRun((seed) => { last = createSim(seed); return last; }, i, skill);
      far.push(last.state.progress); times.push(run.t); peaks.push(run.peak);
    }
    times.sort((a, b) => a - b); peaks.sort((a, b) => a - b);
    const share = (k) => `${((far.filter((x) => x >= k).length / RUNS) * 100).toFixed(k === 1 ? 1 : 0)}%`.padStart(5);
    console.log(`  ${name.padEnd(7)} ${times[RUNS >> 1].toFixed(0)} s, $${(peaks[RUNS >> 1] / 1000).toFixed(1)}K | storm ${share(z1)} sunrise ${share(z2)} space ${share(z3)} moon ${share(1)}`);
  }
}

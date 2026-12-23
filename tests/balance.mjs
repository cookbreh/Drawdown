import { createSim } from '../game/js/sim.js';
import { playRun, SKILLS } from './bot.mjs';
const n = +process.argv[2] || 400;
const q = (a, k) => a[Math.floor((a.length - 1) * k)];
for (const [name, skill] of Object.entries(SKILLS)) {
  const runs = Array.from({ length: n }, (_, i) => playRun(createSim, i + 1, skill));
  const t = runs.map((r) => r.t).sort((a, b) => a - b); const v = runs.map((r) => r.peak).sort((a, b) => a - b);
  const sum = (k) => (runs.reduce((a, r) => a + (r.log[k] || 0), 0) / n).toFixed(1);
  console.log(name.padEnd(7), 'sec p10/50/90', [0.1, 0.5, 0.9].map((k) => q(t, k).toFixed(0)).join('/'),
    '| peak $', [0.1, 0.5, 0.9, 1].map((k) => Math.round(q(v, k)).toLocaleString('en-US')).join(' / '),
    '| fell', runs.filter((r) => r.cause === 'fell').length, 'sea', runs.filter((r) => r.cause === 'sea').length,
    'moon', runs.filter((r) => r.moon).length, '| per run: green', sum('green'), 'red', sum('red'), 'double', sum('double'), 'mantle', sum('mantle'), 'rug', sum('rugged'), 'saved', sum('saved'));
}

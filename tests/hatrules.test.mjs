import test from 'node:test';
import assert from 'node:assert/strict';
import { createSim } from '../game/js/sim.js';

const DT = 1 / 120;
const dressed = (hat) => { const sim = createSim(5); sim.reset(5, { hat, opening: false }); sim.start(); for (let i = 0; i < 20; i++) sim.step(DT); return sim; };
// Time in the air of one jump, with the finger down the whole time or only for a moment.
const airTime = (hat, held, taps = 1) => {
  const sim = dressed(hat); const p = sim.state.player; const from = p.y; let t = 0; let used = 1;
  sim.press(); if (!held) sim.release();
  do {
    sim.step(DT); t += DT;
    if (used < taps && p.vy < 1) { if (held) sim.release(); sim.press(); if (!held) sim.release(); used++; }
  } while (t < 3 && sim.state.phase === 'run' && !(p.grounded && t > 0.1) && p.y > from - 0.2);
  return t;
};

test('propeller: holding slows the fall, letting go does not', () => {
  assert.ok(airTime('propeller', true) > airTime(null, true) + 0.04);
  assert.ok(Math.abs(airTime('propeller', false) - airTime(null, false)) < 0.02);
});

test('the moon jumps three times, everybody else twice', () => {
  assert.ok(airTime('moon', false, 3) > airTime('moon', false, 2) + 0.05);
  assert.ok(Math.abs(airTime(null, false, 3) - airTime(null, false, 2)) < 0.02);
});

test('cone: a carpet holds longer before it goes', () => {
  const untilGone = (hat) => {
    const sim = dressed(hat); const c = sim.state.candles.find((k) => k.id === 2); c.type = 'rug'; c.rugT = 0; let t = 0;
    while (c.fallV === 0 && t < 2) { sim.step(DT); t += DT; }
    return t;
  };
  assert.ok(untilGone('cone') > untilGone(null) * 1.4);
});

test('candle on the head: coins come from further away', () => {
  const reaches = (hat, dy) => {
    const sim = dressed(hat); const p = sim.state.player;
    sim.state.coins.push({ id: 9999, x: p.x + 0.3, y: p.y + 1.05 + dy, taken: false, owner: 1 });
    sim.step(DT); return sim.state.coins.find((c) => c.id === 9999)?.taken !== false;
  };
  assert.equal(reaches(null, 2.2), false); assert.equal(reaches('candle', 2.2), true);
});

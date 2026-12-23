import test from 'node:test';
import assert from 'node:assert/strict';
import { createSim, HAT_RULES } from '../game/js/sim.js';
import { HATS } from '../game/js/meta.js';

const shape = (sim) => sim.state.candles.map((c) => [c.x, c.w, c.type, c.green].join()).join(';');

test('hats have rules, but never change the chart', () => {
  for (const hat of Object.keys(HAT_RULES)) {
    const plain = createSim(5); plain.reset(5);
    const dressed = createSim(5); dressed.reset(5, { hat });
    assert.equal(shape(plain), shape(dressed), hat);
  }
});

test('a hat can be changed on the title screen, not during a run', () => {
  for (const hat of Object.keys(HAT_RULES)) {
    const dressed = createSim(5); dressed.reset(5, { hat });
    const late = createSim(5); late.reset(5); late.wear(hat);
    assert.equal(late.state.shield, dressed.state.shield, hat);
    assert.equal(late.state.lev, dressed.state.lev, hat);
    late.start(); late.wear(null);
    assert.equal(late.state.shield, dressed.state.shield, `${hat} stays on`);
    assert.equal(late.state.lev, dressed.state.lev, `${hat} stays on`);
  }
});

test('every rule belongs to a hat from the shop', () => {
  for (const id of Object.keys(HAT_RULES)) assert.ok(HATS.some((h) => h.id === id), id);
});

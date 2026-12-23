import test from 'node:test';
import assert from 'node:assert/strict';
import { SEEDS, codeOf, readCode } from '../game/js/card.js';
import { TWISTS } from '../game/js/sim.js';

const ids = Object.keys(TWISTS);

test('a chart code survives the trip to a friend, whatever they type around it', () => {
  for (const seed of [0, 1, 77, 123456, SEEDS - 1]) for (const twist of [null, ...ids]) {
    const code = codeOf(seed, twist, ids);
    assert.match(code, /^[2-9A-HJKMNP-Z]{5}$/);
    assert.deepEqual(readCode(code, ids), { seed, twist });
    assert.deepEqual(readCode(` ${code.toLowerCase().slice(0, 2)} ${code.slice(2)} `, ids), { seed, twist });
  }
});

test('nonsense is not a code', () => {
  for (const text of ['', 'abc', 'hello!', '00000', 'ILOVE', 'ZZZZZ', 'ABCDEFG', null, undefined]) assert.equal(readCode(text, ids), null, String(text));
});

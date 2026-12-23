import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { MODELS, packed } from '../tools/pack.mjs';

test('packed models are up to date (run: node tools/pack.mjs)', async () => {
  for (const name of MODELS) {
    const at = (ext) => new URL(`../game/assets/${name}.${ext}`, import.meta.url);
    assert.ok(packed(await readFile(at('glb'))) === await readFile(at('json'), 'utf8'), `${name}.json is old`);
  }
});

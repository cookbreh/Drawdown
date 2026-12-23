import test from 'node:test';
import { RANKS, followersFor, rankOf } from '../game/js/meta.js';
import assert from 'node:assert/strict';
import { createMeta, HATS, HOODIES } from '../game/js/meta.js';

const store = (init) => { const m = new Map(init ? [['one-more-candle', init]] : []); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }; };
const run = (o = {}) => ({ sold: false, moon: false, daily: false, value: 1500, seconds: 12, progress: 0.1, zone: 0, bestCombo: 3, coinsTaken: 5, perfects: 1, rugsEscaped: 0, maxLev: 2, redsHit: 1, doubles: 2, ...o });

test('losing costs the rent, selling banks, and it survives a reload', () => {
  const s = store(); const m = createMeta(s);
  m.finishRun(run()); assert.equal(m.save.lifetime, -1000); assert.equal(m.save.best, 0);
  const r = m.finishRun(run({ sold: true, value: 4000 }));
  assert.equal(r.isBest, true); assert.equal(m.save.lifetime, 2000);
  assert.deepEqual(createMeta(s).save, m.save);
});
test('selling at once is not a new best', () => assert.equal(createMeta(store()).finishRun(run({ sold: true, value: 1000 })).isBest, false));
test('broken or old saves never crash the game', () => {
  for (const bad of ['{', 'null', '5', '[]', '{"coins":"x","owned":3,"active":["nope"],"hat":"crown","have":null}', '{"best":3000,"runs":4,"lifetime":-2000,"muted":true}']) {
    const m = createMeta(store(bad));
    assert.equal(m.missions().length, 3); assert.equal(m.save.hat, ''); assert.ok(Number.isFinite(m.save.coins)); m.finishRun(run());
  }
  assert.equal(createMeta({ getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } }).save.runs, 0);
});
test('missions add up, pay once and are replaced without duplicates', () => {
  const m = createMeta(store()); let paid = 0;
  for (let i = 0; i < 200; i++) {
    const before = m.save.coins; const r = m.finishRun(run({ sold: i % 2 === 0, value: 2500, coinsTaken: 9, bestCombo: i % 14 }));
    assert.equal(m.save.coins - before, r.coins); paid += r.missions.filter((x) => x.done).length;
    assert.equal(new Set(m.save.active).size, 3);
  }
  assert.ok(paid > 40, `an average player must keep finishing missions, got ${paid} in 200 runs`);
});
test('shop: no debt, no double buying, moon hat only from the moon', () => {
  const m = createMeta(store());
  assert.equal(m.buy('cone'), false); m.save.coins = 100;
  assert.equal(m.buy('cone'), true); assert.equal(m.buy('cone'), false); assert.equal(m.save.coins, 60);
  assert.equal(m.buy('moon'), false); assert.equal(m.wear('crown'), false); assert.equal(m.wear('cone'), true); assert.equal(m.save.hat, 'cone');
  m.finishRun(run({ sold: true, moon: true })); assert.equal(m.wear('moon'), true);
  assert.equal(m.shop().length, HATS.length + HOODIES.length);
});
test('daily chart: same seed all day, new seed and score tomorrow', () => {
  let d = new Date(2026, 11, 23, 9); const m = createMeta(store(), () => d);
  const a = m.dailySeed(); m.finishRun(run({ sold: true, daily: true, value: 5000 })); assert.equal(m.today().best, 5000);
  d = new Date(2026, 11, 23, 23, 59); assert.equal(m.dailySeed(), a);
  d = new Date(2026, 11, 24, 0, 1); assert.notEqual(m.dailySeed(), a); assert.equal(m.today().best, 0);
});
test('dying drops half the coins, selling pays more, selling the top doubles it', () => {
  const quiet = (o) => run({ bestCombo: 0, coinsTaken: 11, perfects: 0, ...o });
  const dead = createMeta(store('{"followers":500000}')).finishRun(quiet()); assert.deepEqual([dead.found, dead.lost, dead.coins], [11, 6, 5]);
  const sold = createMeta(store('{"followers":500000}')).finishRun(quiet({ sold: true, value: 1900 })); assert.equal(sold.lost, 0); assert.equal(sold.coins, 11 + 15);
  const top = createMeta(store('{"followers":500000}')).finishRun(quiet({ sold: true, top: true, value: 1900 })); assert.equal(top.coins, 2 * (11 + 15));
  assert.equal(createMeta(store('{"followers":500000}')).finishRun(quiet({ sold: true, top: true, value: 800 })).coins, 11, 'no reward for selling at a loss');
});

test('he gets famous by losing: disasters bring followers, profits bring few', () => {
  const lose = followersFor({ sold: false, value: 20000, seconds: 30 }); const win = followersFor({ sold: true, value: 20000, seconds: 30 });
  assert.ok(lose > 4 * win && win >= 1);
  assert.ok(followersFor({ sold: false, value: 200000, seconds: 30 }) > 2 * lose, 'the bigger the disaster, the more famous');
  assert.equal(rankOf(0), 0); assert.equal(rankOf(99), 0); assert.equal(rankOf(100), 1); assert.equal(rankOf(1e9), RANKS.length - 1);
});

test('a new title pays once, and followers survive a reload', () => {
  const box = store(); const meta = createMeta(box);
  const first = meta.finishRun(run({ sold: false, value: 20000, seconds: 40 }));
  assert.ok(first.fame.up && first.fame.reward > 0 && first.fame.followers === first.fame.gain);
  const again = createMeta(box); assert.equal(again.fame().followers, first.fame.followers);
  const small = again.finishRun(run({ sold: true, value: 1100, seconds: 6 })); assert.equal(small.fame.up, false); assert.equal(small.fame.reward, 0);
});

test('the best pieces need a title first, then coins', () => {
  const poor = createMeta(store('{"coins":9000,"followers":0}'));
  assert.equal(poor.shop().find((i) => i.id === 'crown').locked, true); assert.equal(poor.buy('crown'), false);
  assert.match(poor.shop().find((i) => i.id === 'crown').lockText, /^Title: /);
  const known = createMeta(store('{"coins":9000,"followers":500000}'));
  assert.equal(known.shop().find((i) => i.id === 'crown').locked, false); assert.equal(known.buy('crown'), true);
  assert.equal(poor.shop().find((i) => i.id === 'cone').locked, false);
});

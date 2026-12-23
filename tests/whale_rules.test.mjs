// node --test tests/whale_rules.test.mjs : the promises the whale game makes, checked against its rules.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSim } from '../whale/js/sim.js';
import { TRICKS, CROWDS, EVENTS, ITEMS, BASE } from '../whale/js/deck.js';

const DT = 1 / 60;
const calm = (S) => { S.glance.t = 0; S.glance.next = 99; S.rival.at = 999; };
const start = (seed = 5) => { const sim = createSim(seed); sim.newNight(seed); sim.state.event = null; calm(sim.state); return sim; };
const climb = (sim, to, { pace = 0.1, quiet = true, log = [] } = {}) => {
  const { state: S } = sim; let target = S.p;
  for (let i = 0; i < 3600 && S.phase === 'play' && S.p < to; i += 1) { if (quiet) calm(S); target = Math.min(1, target + pace * DT); sim.step(DT, { target, open: true }); log.push(...sim.drain()); }
  return log;
};
const slam = (sim, log = []) => {
  const { state: S } = sim; let target = S.p;
  for (let i = 0; i < 900 && S.phase !== 'result' && S.phase !== 'over'; i += 1) { target = Math.max(0.05, target - 5 * DT); sim.step(DT, { target, open: true }); log.push(...sim.drain()); }
  return log;
};

test('money: wallet = earned minus paid, and every landing is counted once', () => {
  const sim = start(); const { state: S } = sim; climb(sim, 0.7); const log = slam(sim);
  const lands = log.filter((e) => e.type === 'land');
  assert.equal(S.phase, 'result');
  assert.equal(lands.reduce((a, e) => a + e.worth, 0), S.result.cash);
  assert.equal(S.result.crowd, lands.length);
  assert.equal(S.total, S.result.cash);
  assert.equal(S.wallet, S.total - (S.result.paid ? S.result.item.price : 0));
  assert.equal(S.result.paid, S.result.had >= S.result.item.price);
});

test('too poor: no tricks are offered and nothing is bought', () => {
  const sim = start(); const { state: S } = sim; S.item = { ...S.item, price: 1e12 }; climb(sim, 0.5); slam(sim);
  assert.equal(S.result.paid, false); assert.equal(S.offer, null); assert.deepEqual(S.bought, []);
});

test('the last thing on the list ends the night with the moon', () => {
  const sim = start(); const { state: S } = sim; S.level = ITEMS.length - 1; S.item = ITEMS.at(-1); S.wallet = 1e9; climb(sim, 0.5); const log = slam(sim);
  assert.equal(log.find((e) => e.type === 'result').moon, true); assert.equal(S.offer, null);
});

test('staring gets you caught, shut eyes never do', () => {
  for (const open of [true, false]) {
    const sim = createSim(3); sim.newNight(3); const { state: S } = sim; S.event = null; climb(sim, 0.6); S.glance.next = 0; S.rival.at = 999;
    for (let i = 0; i < 60 * 14 && S.phase === 'play'; i += 1) sim.step(DT, { target: S.p, open });
    assert.equal(S.phase, open ? 'spotted' : 'play');
  }
});

test('dropping them while they stare pays double', () => {
  const pay = (eye) => { const sim = start(9); const { state: S } = sim; climb(sim, 0.6); if (eye) Object.assign(S.glance, { state: 'look', t: 0, len: 9 }); slam(sim); return S.result; };
  const [plain, brave] = [pay(false), pay(true)];
  assert.equal(brave.eye, true); assert.ok(Math.abs(brave.mult / plain.mult - BASE.eye) < 0.05, `${brave.mult} / ${plain.mult}`);
});

test('every trick changes the game in its own way', () => {
  for (const t of TRICKS) { const m = { ...BASE }; t.use(m); assert.notDeepEqual(m, BASE, t.id); const twice = { ...m }; t.use(twice); assert.notDeepEqual(twice, m, `${t.id} taken twice`); }
});

test('the cloud costume saves you exactly once', () => {
  const sim = createSim(4); sim.newNight(4); const { state: S } = sim; climb(sim, 0.7); slam(sim); assert.ok(S.offer); sim.next('cloud'); sim.drain(); S.event = null;
  climb(sim, 0.6); S.rival.at = 999; const log = [];
  for (let i = 0; i < 60 * 40 && S.phase === 'play'; i += 1) { S.rival.t = 0; S.glance.next = Math.min(S.glance.next, 1); sim.step(DT, { target: S.p, open: true }); log.push(...sim.drain()); }
  assert.equal(log.filter((e) => e.type === 'costume').length, 1); assert.equal(S.phase, 'spotted');
});

test('every surprise starts, ends, and survives a slam in the middle', () => {
  for (const id of Object.keys(EVENTS)) for (const cut of [false, true]) {
    const sim = start(7); const { state: S } = sim; climb(sim, 0.4); S.event = { id, at: 0, t: 0, on: false }; const log = [];
    for (let i = 0; i < 60 * (cut ? 1 : EVENTS[id].len + 1) && S.phase === 'play'; i += 1) { calm(S); S.exposure = 0; sim.step(DT, { target: S.p, open: true }); log.push(...sim.drain()); }
    assert.ok(log.some((e) => e.type === 'event' && e.id === id), id);
    if (!cut) { assert.ok(log.some((e) => e.type === 'eventEnd' && e.id === id), `${id} ends`); continue; }
    slam(sim); assert.equal(S.phase, 'result', `${id} cut short`);
  }
});

test('while it is dark or the dog is there, nobody catches you', () => {
  for (const id of ['dark', 'dog']) {
    const sim = start(8); const { state: S } = sim; climb(sim, 0.4); S.event = { id, at: 0, t: 0, on: false }; S.glance.next = 0.5; S.glance.t = 0; const log = [];
    for (let i = 0; i < 60 * (EVENTS[id].len - 0.5); i += 1) { S.rival.t = 0; sim.step(DT, { target: S.p, open: true }); log.push(...sim.drain()); }
    assert.ok(!log.some((e) => e.type === 'look'), id);
  }
});

const hand = (sim, list) => { const log = []; for (const [seconds, to, open] of list) { const { state: S } = sim; const from = sim.last ?? S.p; const n = Math.round(seconds / DT); for (let i = 1; i <= n && S.phase === 'play'; i += 1) { calm(S); const target = open ? from + ((to - from) * i) / n : S.p; sim.step(DT, { target, open }); sim.last = open ? target : undefined; log.push(...sim.drain()); } } return log; };

test('a fast swipe up, let go, touch again is not a drop', () => {
  const sim = start(); climb(sim, 0.4); hand(sim, [[0.1, 0.95, true], [0.1, 0, false], [0.2, sim.state.p, true]]); assert.equal(sim.state.phase, 'play');
});

test('flicks work from every height that is high enough, and say so when it is not', () => {
  for (const from of [0.36, 0.42, 0.5, 0.7, 0.95]) for (const seconds of [0.08, 0.15, 0.22]) { const sim = start(2); climb(sim, from + 0.005); const log = hand(sim, [[seconds, 0.05, true], [0.3, 0.05, true]]); assert.ok(log.some((e) => e.type === 'slam'), `${from} in ${seconds} s`); slam(sim); assert.equal(sim.state.phase, 'result'); assert.ok(sim.state.result.crowd > 5); }
  const sim = start(2); climb(sim, 0.26); const log = hand(sim, [[0.1, 0.05, true], [0.3, 0.05, true]]); assert.ok(log.some((e) => e.type === 'low')); assert.equal(sim.state.phase, 'play');
});

test('a dip is never mistaken for a drop', () => {
  for (const from of [0.4, 0.6, 0.9]) { const sim = start(2); climb(sim, from); const log = hand(sim, [[0.25, from - 0.14 * from, true], [0.6, from + 0.02, true]]); assert.ok(!log.some((e) => e.type === 'slam'), `${from}`); assert.ok(log.some((e) => e.type === 'shake'), `${from} is bought`); }
});

test('the other whale can drop you from any height without hanging the game', () => {
  for (const at of [0.1, 0.2, 0.3, 0.6]) { const sim = start(6); const { state: S } = sim; climb(sim, at); Object.assign(S.rival, { state: 'near', t: 2.95 }); for (let i = 0; i < 60 * 9 && S.phase !== 'result'; i += 1) sim.step(DT, { target: S.p, open: true }); assert.equal(S.phase, 'result', `from ${at}`); assert.equal(S.result.kind, 'rival'); }
});

test('whole nights never get stuck, whatever the hand does', () => {
  for (let seed = 1; seed <= 24; seed += 1) {
    const sim = createSim(seed); const { state: S } = sim; sim.newNight(seed); let r = seed; const rnd = () => { r = (r * 16807) % 2147483647; return r / 2147483647; };
    let target = 0.07; let open = true; let stuck = 0; let phase = '';
    for (let i = 0; i < 60 * 150 && S.phase !== 'over'; i += 1) {
      if (rnd() < 0.03) open = !open; if (rnd() < 0.004) target = 0.05; target = Math.min(1, target + (rnd() - 0.3) * 0.006); if (!open) target = S.p;
      sim.step(DT, { target, open }); sim.drain();
      stuck = S.phase === phase && S.phase !== 'play' ? stuck + 1 : 0; phase = S.phase;
      assert.ok(stuck < 60 * 8, `seed ${seed} hangs in ${S.phase}`);
      assert.ok(Number.isFinite(S.p) && Number.isFinite(S.value) && S.wallet >= 0, `seed ${seed} has broken numbers`);
      if (S.phase === 'result') { if (!S.offer) break; sim.next(S.offer[Math.floor(rnd() * 3)]); target = 0.07; }
    }
  }
});

test('every crowd can come up and has a name and a line', () => {
  const seen = new Set();
  for (let seed = 1; seed <= 60; seed += 1) { const sim = createSim(seed); sim.newNight(seed); for (let k = 0; k < 6; k += 1) { seen.add(sim.state.crowdKind); assert.ok(CROWDS[sim.state.nextKind]?.name); sim.next(); } }
  assert.deepEqual([...seen].sort(), Object.keys(CROWDS).sort());
});

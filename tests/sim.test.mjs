import test from 'node:test';
import assert from 'node:assert/strict';
import { createSim, LEVS, TWISTS } from '../game/js/sim.js';
import { playRun, SKILLS } from './bot.mjs';

const dt = 1 / 120;
const median = (a) => a.sort((x, y) => x - y)[Math.floor(a.length / 2)];
const runs = (skill, n = 150) => Array.from({ length: n }, (_, i) => playRun(createSim, i + 1, skill));

test('same seed and inputs give the same run', () => {
  assert.deepEqual(playRun(createSim, 7, SKILLS.decent), playRun(createSim, 7, SKILLS.decent));
});

test('doing nothing kills you quickly, and only once', () => {
  const sim = createSim(3); sim.start();
  let deaths = 0;
  for (let i = 0; i < 120 * 10; i++) { sim.step(dt); deaths += sim.drain().filter((e) => e.type === 'dead').length; }
  assert.equal(sim.state.phase, 'dead');
  assert.equal(deaths, 1);
});

test('state stays finite, positive and bounded over many runs', () => {
  for (let seed = 1; seed <= 40; seed++) {
    const sim = createSim(seed); sim.start();
    for (let i = 0; i < 120 * 60 && sim.state.phase === 'run'; i++) {
      if (i % 47 === 0) sim.press(); if (i % 47 === 20) sim.release();
      sim.step(dt); sim.drain();
      const s = sim.state;
      assert.ok([s.value, s.seaY, s.player.x, s.player.y, s.mood, s.margin].every(Number.isFinite), `seed ${seed}`);
      assert.ok(s.value >= 1 && s.lev >= 0 && s.lev < LEVS.length && s.candles.length < 24);
      assert.ok(s.candles.every((c) => Number.isFinite(c.top) && c.bottom < c.top));
    }
  }
});

test('candles never overlap and gaps stay jumpable', () => {
  const sim = createSim(11); sim.start();
  for (let i = 1; i < sim.state.candles.length; i++) {
    const [a, b] = [sim.state.candles[i - 1], sim.state.candles[i]];
    const gap = b.x - b.w / 2 - (a.x + a.w / 2);
    assert.ok(gap > 1 && gap < 2.4, `gap ${gap}`);
  }
});

test('green pays, red costs and resets leverage', () => {
  let greens = 0; let reds = 0;
  for (let seed = 1; seed <= 30; seed++) {
    const sim = createSim(seed); sim.start(); let before = sim.state.value;
    for (let i = 0; i < 120 * 30 && sim.state.phase === 'run'; i++) {
      if (i % 80 === 60) sim.press(); if (i % 80 === 75) sim.release();
      before = sim.state.value; sim.step(dt);
      for (const e of sim.drain()) {
        if (e.type === 'green') { greens++; assert.ok(e.gain > 0); }
        if (e.type === 'red') { reds++; assert.ok(e.loss > 0 && sim.state.lev === 0 && sim.state.value < before * 1.05); }
      }
    }
  }
  assert.ok(greens > 20 && reds > 5, `${greens} ${reds}`);
});

test('selling banks the money, works mid-air, and lands on a candle', () => {
  for (const wait of [30, 160, 175, 190]) {
    const sim = createSim(5); sim.start();
    for (let i = 0; i < wait; i++) { if (i === 70) sim.press(); sim.step(dt); }
    if (sim.state.phase !== 'run') continue;
    const value = sim.state.value;
    assert.equal(sim.sell(), true);
    assert.equal(sim.sell(), false);
    for (let i = 0; i < 240; i++) sim.step(dt);
    const { player: p, candles } = sim.state;
    const c = candles.find((k) => k.id === p.candle);
    assert.equal(sim.state.phase, 'sold');
    assert.equal(sim.state.value, value);
    assert.ok(Math.abs(p.y - c.top) < 1e-6 && Math.abs(p.x - c.x) <= c.w / 2);
  }
});

test('difficulty: short runs for beginners, skill clearly pays', () => {
  const [novice, decent, expert] = ['novice', 'decent', 'expert'].map((k) => runs(SKILLS[k]));
  const t = [novice, decent, expert].map((r) => median(r.map((x) => x.t)));
  const v = [novice, decent, expert].map((r) => median(r.map((x) => x.peak)));
  assert.ok(t[0] > 9 && t[0] < 28, `novice ${t[0]}`);
  assert.ok(t[1] > t[0] * 1.4 && t[1] < 65, `decent ${t[1]}`);
  assert.ok(t[2] > t[1] && t[2] < 90, `expert ${t[2]}`);
  assert.ok(v[0] < v[1] && v[1] < v[2]);
  assert.ok(v[2] < 1e9, `expert money ${v[2]}`);
  const reach = expert.filter((r) => r.moon).length / expert.length;
  assert.ok(reach > 0.01 && reach < 0.3, `experts reaching the moon ${reach}`);
});

test('the first run teaches: starts with a free save and a fixed opening', () => {
  const sim = createSim(9); sim.reset(9, { teach: true });
  assert.equal(sim.state.shield, true);
  assert.deepEqual(sim.state.candles.slice(1, 7).map((c) => c.green), [true, true, true, true, false, true]);
});

test('zones arrive in order and the moon pays out and ends the run', () => {
  for (const seed of [1, 2, 3, 4, 8]) {
    const sim = createSim(seed); sim.start();
    const zones = []; let moon = null;
    for (let i = 0; i < 120 * 200 && !moon; i++) {
      // Walk on a flat magic floor with the sea held back: this checks the rules of the trip, not the platforming.
      const p = sim.state.player; const c = sim.state.candles.find((k) => p.x < k.x + k.w / 2 + 0.1);
      c.green = true; c.type = 'solid'; c.osc = 0;
      if (p.x + 0.12 > c.x + c.w / 2) { const n = sim.state.candles[sim.state.candles.indexOf(c) + 1]; n.green = true; n.type = 'solid'; n.osc = 0; p.x = n.x - n.w / 2 + 0.3; p.y = n.top; p.candle = n.id; p.grounded = true; }
      sim.state.seaY = p.y - 12;
      sim.step(dt);
      for (const e of sim.drain()) { if (e.type === 'zone') zones.push(e.zone); if (e.type === 'moon') moon = e; }
      if (sim.state.phase === 'dead') break;
    }
    assert.deepEqual(zones, [1, 2, 3], `seed ${seed}`);
    assert.ok(moon && sim.state.phase === 'moon' && moon.value > 0, `seed ${seed} reaches the moon`);
  }
});

test('selling is no parachute: refused when falling with no way back, allowed on the ground', () => {
  const sim = createSim(3); sim.start(); sim.step(dt);
  assert.equal(sim.state.canSell, true);
  const p = sim.state.player; const next = sim.state.candles[1];
  sim.press(); sim.release(); sim.press(); sim.release();
  Object.assign(p, { x: next.x - next.w / 2 - 0.6, y: next.top - 3, vy: -12, grounded: false });
  sim.step(dt); sim.drain();
  assert.equal(sim.state.canSell, false); assert.equal(sim.sell(), false);
  assert.equal(sim.state.phase, 'run'); assert.ok(sim.drain().some((e) => e.type === 'tooLate'));
});

test('after a sale the game tells the truth about the next candles; some reds turn green', () => {
  let turned = 0; let topped = 0;
  for (let seed = 1; seed <= 400; seed++) {
    const sim = createSim(seed); sim.start(); sim.step(dt); sim.drain();
    const wasRed = !sim.state.candles[1].green;
    assert.equal(sim.sell(), true); const e = sim.drain().find((k) => k.type === 'sold');
    const colours = sim.state.candles.slice(1).map((c) => c.green);
    const greens = colours.indexOf(false) < 0 ? colours.length : colours.indexOf(false);
    assert.equal(e.n, greens); assert.equal(e.after, greens ? 'pump' : 'dump'); assert.equal(e.turned, wasRed && greens > 0);
    assert.ok(greens ? e.would > e.value : e.would < e.value);
    if (wasRed) { if (e.turned) turned++; else topped++; }
  }
  const share = turned / (turned + topped);
  assert.ok(turned + topped > 20 && share > 0.12 && share < 0.5, `selling before a red stays a gamble: ${turned} of ${turned + topped} turned`);
});

test('every twist is playable for a decent player', () => {
  for (const twist of Object.keys(TWISTS)) {
    const start = (seed) => { const sim = createSim(seed); sim.reset(seed, { twist }); return sim; };
    const times = Array.from({ length: 40 }, (_, i) => playRun(start, i + 1, SKILLS.decent, 120).t).sort((a, b) => a - b);
    assert.ok(times[20] > 11 && times[20] < 60, `${twist}: decent players last ${times[20].toFixed(0)} s`);
  }
});

test('the next two candles are never under the wax', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const sim = createSim(seed); sim.start();
    for (let i = 0; i < 120 * 40 && sim.state.phase === 'run'; i++) {
      const p = sim.state.player; const c = sim.state.candles.find((k) => k.id === p.candle);
      if (p.grounded && c && p.x > c.x + c.w / 2 - 0.8) sim.press(); else if (p.vy < 9) sim.release();
      sim.step(dt); sim.drain();
      if (sim.state.phase !== 'run') break;
      const ahead = sim.state.candles.filter((k) => !k.touched && k.x + k.w / 2 > sim.state.player.x).slice(0, 2);
      for (const k of ahead) assert.ok(k.top > sim.state.seaY + 0.2, `seed ${seed}: candle ${k.id} is under the wax`);
    }
  }
});

test('surprises come from a deck: no repeats before all were seen, the first run starts kindly', () => {
  const NAMES = ['bull', 'whale', 'volatile', 'dark', 'dogs', 'call'];
  for (let seed = 1; seed <= 6; seed++) {
    const sim = createSim(seed); sim.reset(seed, { teach: seed % 2 === 0 }); sim.start(); const seen = []; let gift = 0; let mom = 0;
    for (let i = 0; i < 120 * 95 && seen.length < 7; i++) {
      const s = sim.state; const p = s.player; const c = s.candles.find((k) => k.id === p.candle);
      s.shield = true; s.seaY = Math.min(s.seaY, p.y - 6);
      if (p.grounded && c && p.x > c.x + c.w / 2 - 0.8) sim.press(); else if (p.vy < 9) sim.release();
      sim.step(dt);
      for (const e of sim.drain()) {
        if (NAMES.includes(e.type)) seen.push(e.type === 'whale' ? `whale ${e.dir}` : e.type);
        if (e.type === 'gift') gift++;
        if (e.type === 'call' && e.mom) mom++;
        if (e.type === 'dogs') assert.equal(s.candles.filter((k) => k.dog && k.green).length, 5);
      }
      assert.ok(s.dark >= 0 && s.dark <= 1);
      if (s.phase !== 'run') break;
    }
    assert.equal(new Set(seen).size, seen.length, seen.join());
    assert.ok(seen.length >= 5, `only ${seen.join()}`);
    assert.ok(gift <= mom, 'only mom sends money');
    if (seed % 2 === 0) assert.equal(seen[0], 'bull');
  }
});

test('the first lesson rewards doing what the hint says', () => {
  const play = (seed, from, goal, hold, lead, second) => {
    const sim = createSim(seed); sim.reset(seed, { teach: true }); sim.start(); let left = 0; let tapped = -1; let again = second;
    for (let i = 0; i < 120 * 14; i++) {
      const s = sim.state; const p = s.player; const c = s.candles.find((k) => k.id === p.candle); const here = p.candle === from;
      if (p.candle >= goal) return p.candle === goal;
      if (s.phase !== 'run' || !s.shield) return false;
      if (p.grounded && c && tapped !== p.candle && p.x > c.x + c.w / 2 - (here ? lead : 0.9)) { tapped = p.candle; sim.press(); left = here ? hold : p.candle === 2 ? 0.32 : 0.07; }
      if (here && !p.grounded && again !== null && p.vy < again) { again = null; sim.release(); sim.press(); left = hold; }
      if (left > 0) { left -= dt; if (left <= 0) sim.release(); }
      sim.step(dt); sim.drain();
    }
    return false;
  };
  for (let seed = 1; seed <= 8; seed++) for (const lead of [0.9, 0.5, 0.1]) {
    for (const hold of [0.2, 0.35, 0.8]) assert.ok(play(seed, 2, 3, hold, lead, null), `holding ${hold}s reaches the high candle`);
    assert.ok(!play(seed, 2, 3, 0.06, lead, null), 'a short tap does not');
    for (const hold of [0.08, 0.2]) assert.ok(play(seed, 4, 6, hold, lead, 3), 'two taps clear the red one');
  }
});

test('the same code gives the same chart to everybody, however they play', () => {
  const chart = (seed, skill, twist) => {
    const seen = new Map(); let sim;
    playRun((n) => { sim = createSim(n); sim.reset(n, { twist }); const { step } = sim; sim.step = (t) => { step(t); for (const c of sim.state.candles) if (!seen.has(c.id)) seen.set(c.id, [c.w, c.type].join()); }; return sim; }, seed, skill, 40);
    return seen;
  };
  for (const [seed, twist] of [[11, null], [12, 'carpets'], [13, null], [14, 'undecided']]) {
    const a = chart(seed, SKILLS.novice, twist); const b = chart(seed, SKILLS.expert, twist); let same = 0;
    for (const [id, v] of a) if (b.has(id)) { assert.equal(v.split(',')[0], b.get(id).split(',')[0], `seed ${seed} candle ${id}`); same++; }
    assert.ok(same > 15);
  }
});

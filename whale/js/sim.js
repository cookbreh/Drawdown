// The rules of the whale game, without any graphics. Same seed and same input = same round.
// Price `p` runs from 0 (sea level) to 1 (right in front of your eye).
import { BASE, TRICKS, trick, CROWDS, EVENTS, ITEMS, itemAt } from './deck.js';

export const H = 46; // world units between p = 0 and p = 1
export const R = 7; // radius of the candle top
export const MAX_ON = 150;
const FLOOR = 0.05;
const G = 62; // units per second squared, a little heavier than life so falls feel snappy
const SLAM_DROP = 0.3; const SLAM_TIME = 0.3; // this much down in this little time is a slam, not a dip
const SLAM_MIN = 0.34; // a flick that starts below this height hurts nobody
const FULL = 110; // people for a full house

export const makeRng = (seed) => {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, k) => a + (b - a) * k;
const smooth = (a, b, v) => { const k = clamp((v - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); };

// Where the helicopter is, from -1.7 (left) to 1.7 (right). It crosses your eye twice.
export const heliX = (t) => -1.7 * Math.cos((Math.PI * t) / 3.8);
const HELI_LIT = 0.42;

export const createSim = (seed = 1) => {
  let rng = makeRng(seed);
  let nextId = 1;
  const events = [];
  const emit = (type, data = {}) => { events.push({ type, ...data }); };
  const trail = []; // [time, finger, candle] of the last moments with open eyes, to tell a slam from a dip
  const S = { phase: 'title', level: 0, wallet: 0, total: 0, caught: 0, people: [], time: 0, tricks: [], crowdKind: 'people', event: null };
  let M = { ...BASE }; let C = CROWDS.people;

  const count = () => { let n = 0; for (const q of S.people) if (q.state === 'on') n += 1; return n; };
  const topY = () => S.p * H;
  const active = (id) => S.event?.id === id && S.event.on;

  // ---------------------------------------------------------------- people

  const spot = () => {
    let best = null; let far = -1;
    for (let i = 0; i < 7; i += 1) {
      const a = rng() * Math.PI * 2; const r = 1.7 + Math.sqrt(rng()) * (R - 2.9);
      const c = { x: Math.cos(a) * r, z: Math.sin(a) * r };
      let near = Math.hypot(c.x, c.z - 2.6) - 0.7; // keep a little room around our man
      for (const q of S.people) if (q.state === 'on' || q.state === 'climb') near = Math.min(near, Math.hypot(q.sx - c.x, q.sz - c.z));
      if (near > far) { far = near; best = c; }
    }
    return best;
  };

  const wealth = () => (40 + 260 * rng() ** 2.2) * 1.3 ** S.level * M.invest * (C.invest ?? 1);

  const addPerson = (state = 'climb', rich = false) => {
    const { x, z } = spot();
    // Most of them come up the side that faces you.
    const a = Math.atan2(z, x) * 0.35 + (Math.PI / 2 + (rng() - 0.5) * 2.4) * 0.65;
    const q = { id: nextId++, state, sx: x, sz: z, x, z, a, y: topY(), vy: 0, t: 0, depth: 7 + rng() * 5, seed: rng(), kind: S.crowdKind,
      invest: Math.round(wealth()), nerve: Math.max(0.05, 0.08 + 0.55 * rng() + M.nerve + (C.nerve ?? 0)), quit: 0, eager: rng() };
    if (rich || rng() < M.rich) { q.rich = true; q.kind = 'vip'; q.invest = Math.round(2200 * 1.3 ** S.level * M.invest); q.nerve = 0.16 + M.nerve; }
    if (state === 'climb') { q.x = Math.cos(a) * (R + 0.45); q.z = Math.sin(a) * (R + 0.45); q.y -= q.depth; }
    S.people.push(q);
    return q;
  };

  const leave = (q, how) => {
    if (q.hero || q.state === 'gone') return;
    const a = Math.atan2(q.z, q.x) + (rng() - 0.5) * 0.6; const out = how === 'chute' ? 5 + rng() * 5 : 8 + rng() * 5;
    q.state = how; q.t = 0; q.vx = Math.cos(a) * out; q.vz = Math.sin(a) * out; q.vy = how === 'chute' ? 13 + rng() * 6 : 9 + rng() * 6;
  };

  // ---------------------------------------------------------------- a night and its candles

  const pickOf = (list) => list[Math.floor(rng() * list.length)];

  const startCandle = () => {
    M = { ...BASE }; for (const id of S.tricks) trick(id).use(M);
    M.costume = Math.max(0, M.costume - S.spent);
    const kinds = Object.keys(CROWDS).filter((k) => CROWDS[k].from <= S.level && k !== S.crowdKind);
    S.crowdKind = S.level === 0 ? 'people' : S.nextKind || pickOf(kinds);
    C = CROWDS[S.crowdKind];
    const after = Object.keys(CROWDS).filter((k) => CROWDS[k].from <= S.level + 1 && k !== S.crowdKind && k !== 'people');
    S.nextKind = pickOf(after);
    const surprises = Object.keys(EVENTS).filter((k) => EVENTS[k].from <= S.level && k !== S.lastEvent);
    const event = surprises.length ? { id: pickOf(surprises), at: 4 + rng() * 5, t: 0, on: false } : null;
    if (M.dog && event?.id !== 'dog') Object.assign(event || (S.dogOnly = {}), { id: 'dog', at: 4 + rng() * 4, t: 0, on: false });
    S.lastEvent = event?.id;
    Object.assign(S, { phase: 'play', p: 0.07, v: 0, target: 0.07, ref: 0.07, high: 0.07, clock: 0, mult: 1, shakes: 0, lastShake: 0, dipAt: -1,
      queue: 0, bored: 0, exposure: 0, cash: 0, victims: 0, value: 0, crowd: 0, people: [], open: true, hot: 0, lit: 0, slamT: 0, result: null, event, wasOpen: true,
      eye: false, full: false, enough: false, item: itemAt(S.level), offer: null,
      glance: { state: 'calm', t: 0, next: 3.2 + rng() * 2, again: false },
      rival: { state: 'far', at: Math.max(17, 36 - 1.8 * S.level + (rng() - 0.5) * 8) + M.rival, t: 0 } });
    trail.length = 0;
    const hero = addPerson('on'); Object.assign(hero, { hero: true, rich: false, kind: 'hero', x: 0, z: 2.6, sx: 0, sz: 2.6, nerve: 99, invest: 7 });
    S.hero = hero;
    for (let i = 1; i < M.start; i += 1) addPerson('on');
    S.crowd = M.start;
    emit('candle', { level: S.level });
  };

  const newNight = (s = seed) => {
    rng = makeRng(s);
    Object.assign(S, { level: 0, wallet: 0, total: 0, caught: 0, looks: 0, tricks: [], spent: 0, bought: [], crowdKind: '', nextKind: '', lastEvent: '', biggest: 0 });
    startCandle();
  };

  const offer = () => {
    const free = TRICKS.filter((t) => S.tricks.filter((id) => id === t.id).length < 2);
    const out = [];
    while (out.length < 3 && free.length) out.push(free.splice(Math.floor(rng() * free.length), 1)[0].id);
    return out;
  };

  // ---------------------------------------------------------------- slam, caught, pay

  const multAt = (p) => (1 + M.height * Math.max(0, p) ** 1.5) * (1 + M.shake * S.shakes);

  const beginSlam = (whose) => {
    S.eye = whose === 'you' && S.glance.state === 'look';
    S.full = whose === 'you' && S.crowd >= FULL;
    S.phase = 'slam'; S.slamT = 0; S.whose = whose; S.from = S.high; S.lastLand = 0;
    S.mult = multAt(S.from) * (S.eye ? M.eye : 1) * (S.full ? 1.25 : 1); S.victims = 0; S.cash = 0; S.glance.state = 'calm'; S.hot = 0; S.lit = 0;
    for (const q of S.people) {
      if (q.state === 'on') { q.falling = true; q.quit = 0; q.worth = Math.round(q.invest * S.mult); q.bounce = whose === 'you' && q.seed < M.bounce; } else if (q.state === 'climb') leave(q, 'fall');
    }
    emit('slam', { whose, crowd: S.crowd, from: S.from, eye: S.eye, full: S.full, times: M.eye });
  };

  const spotted = (by) => {
    if (M.costume > 0) {
      M.costume -= 1; S.spent += 1; S.exposure = 0; S.hot = 0;
      Object.assign(S.glance, { state: 'calm', t: 0, next: 3, again: false });
      emit('costume');
      return;
    }
    S.phase = 'spotted'; S.slamT = 0;
    for (const q of S.people) if (q.state === 'on' || q.state === 'climb') q.quit = 0.05 + rng() * 0.7;
    emit('spotted', { crowd: count(), value: S.value, by });
  };

  const finish = () => {
    const win = S.whose === 'you'; const { item } = S;
    if (win) { S.total += S.cash; S.wallet += S.cash; S.caught += S.victims; S.biggest = Math.max(S.biggest, S.cash); }
    const had = S.wallet; const paid = had >= item.price;
    if (paid) { S.wallet -= item.price; S.bought.push(item.id); }
    S.result = { kind: win ? 'win' : 'rival', cash: S.cash, crowd: S.victims, mult: S.mult, shakes: S.shakes, eye: S.eye, full: S.full, times: M.eye, item, had, paid, left: S.wallet };
    if (!win) S.cash = 0;
    const moon = paid && S.level >= ITEMS.length - 1;
    S.offer = paid && !moon ? offer() : null;
    S.phase = 'result';
    emit('result', { ...S.result, moon, offer: S.offer, next: S.nextKind });
  };

  // ---------------------------------------------------------------- being watched

  const stepGlance = (dt) => {
    const g = S.glance; g.t += dt;
    if (active('dark') || active('dog')) { if (g.state !== 'calm') emit('unlook', { hidden: true }); Object.assign(g, { state: 'calm', t: Math.min(g.t, g.next - 1.2) }); S.hot = 0; }
    if (g.state === 'calm') {
      if (!S.lit) S.exposure = Math.max(0, S.exposure - 0.09 * dt);
      if (S.p < 0.22) g.t = Math.min(g.t, g.next - 1);
      if (g.t < g.next) return;
      g.state = 'tell'; g.t = 0; emit('tell', { again: g.again });
      return;
    }
    if (g.state === 'tell') {
      const len = (g.again ? 0.5 : S.looks < 2 ? 1.7 - 0.45 * S.looks : Math.max(0.5, 0.9 - 0.045 * S.level)) + M.ear;
      if (g.t < len) return;
      g.state = 'look'; g.t = 0; S.looks += 1; g.len = (g.again ? 0.8 : 1) + rng() * 0.5; emit('look');
      return;
    }
    const seen = S.open && g.t > 0.2;
    S.hot = seen ? 1 : 0;
    if (seen) S.exposure += dt * (0.8 + 1.2 * S.p) * M.see * (C.see ?? 1) * (1 + 0.04 * S.level);
    if (S.exposure >= 1) return void spotted('crowd');
    if (g.t < g.len) return;
    S.hot = 0;
    // The double take: they look away, and right back again.
    const again = !g.again && S.level >= 2 && rng() < Math.min(0.5, 0.16 + 0.05 * S.level);
    const calm = lerp(5.2, 2.6, S.p) * (0.7 + 0.6 * rng()) * M.look * (C.look ?? 1) / (1 + 0.05 * S.level);
    emit('unlook', { hidden: !S.open, again });
    Object.assign(g, { state: 'calm', t: 0, again, next: again ? 0.35 + rng() * 0.45 : Math.max(1.4, calm) });
  };

  const stepRival = (dt) => {
    const r = S.rival; r.t += dt;
    if (r.state === 'far' && r.t >= r.at && S.crowd > 14) { r.state = 'near'; r.t = 0; emit('rival'); }
    if (r.state === 'near' && r.t > 3) { S.high = S.p; beginSlam('rival'); }
  };

  const stepEvent = (dt) => {
    const e = S.event;
    if (!e || e.done) return;
    e.t += dt;
    if (!e.on) {
      if (e.t < e.at || S.p < 0.2 || S.glance.state !== 'calm') return;
      e.on = true; e.t = 0; e.blinks = 0;
      emit('event', { id: e.id });
      if (e.id === 'news') S.queue += 14;
      if (e.id === 'vip') { const q = addPerson('climb', true); q.invest = Math.round(Math.max(q.invest * 2.2, (S.value / Math.max(S.mult, 1)) * 0.55)); q.vip = true; q.sx = 2.4; q.sz = 1.4; e.who = q.id; }
      return;
    }
    if (e.id === 'heli') {
      S.lit = Math.abs(heliX(e.t)) < HELI_LIT ? 1 : 0;
      if (S.lit && S.open) { S.exposure += dt * 2.1 * M.see; S.hot = 1; if (S.exposure >= 1) return void spotted('heli'); } else if (S.glance.state !== 'look') S.hot = 0;
    }
    if (e.id === 'gull' && !S.open && S.wasOpen) { e.blinks += 1; emit('blink', { n: e.blinks }); if (e.blinks >= 2) e.t = 99; }
    if (e.id === 'vip' && !S.people.some((q) => q.vip && (q.state === 'on' || q.state === 'climb'))) e.t = 99;
    if (e.t < EVENTS[e.id].len + (e.id === 'dog' ? 4 * M.dog : 0)) return;
    e.on = false; e.done = true; S.lit = 0; emit('eventEnd', { id: e.id, scared: e.blinks >= 2 });
  };

  // ---------------------------------------------------------------- the crowd as a whole

  const stepCrowd = (dt) => {
    const n = S.crowd;
    // A steady climb pulls people in; standing still or racing does not.
    const pull = smooth(0.012, 0.05, S.v) * (1 - smooth(0.35, 0.7, S.v));
    const mood = M.join * (C.join ?? 1) * (active('news') ? 2.4 : 1) * (active('dog') ? 1.6 : 1);
    S.queue += (4.2 + 0.045 * n) * pull * mood * dt;
    if (S.queue >= 1 && S.people.length < MAX_ON) {
      const k = Math.max(1, Math.floor(Math.min(S.queue, 24 * dt + (S.queue % 1))));
      for (let i = 0; i < k && S.queue >= 1 && S.people.length < MAX_ON; i += 1) { addPerson(); S.queue -= 1; }
    }
    S.queue = Math.min(S.queue, 90);
    S.bored = Math.abs(S.v) < 0.02 ? S.bored + dt * (C.dull ?? 1) : Math.max(0, S.bored - dt * 3);

    const dd = (S.ref - S.p) / Math.max(S.ref, 0.3);
    if (dd > 0.09 && S.dipAt < 0) { S.dipAt = S.clock; emit('dip'); }
    if (S.dipAt >= 0) {
      if (S.clock - S.dipAt > 4) S.dipAt = -1;
      else if (S.p >= S.ref * 0.985 && S.v > 0) {
        S.dipAt = -1;
        if (S.p > S.lastShake + 0.05 && S.p > 0.16) {
          S.lastShake = S.p; S.shakes = Math.min(6, S.shakes + 1);
          const more = Math.round((7 + n * 0.12) * M.more); S.queue += more;
          emit('shake', { n: S.shakes, more });
        }
      }
    }
    const dull = S.bored > 2.4 ? 0.05 + 0.05 * (S.bored - 2.4) : 0;
    for (const q of S.people) {
      if (q.state !== 'on' || q.hero) continue;
      if (q.quit > 0) { q.quit -= dt; if (q.quit <= 0) { leave(q, 'chute'); emit('left', { id: q.id, vip: q.vip }); } continue; }
      if (dd > q.nerve) { q.quit = 0.08 + rng() * 0.45; continue; }
      if (dull && rng() < dull * dt) { q.quit = 0.05; emit('bored', { id: q.id }); continue; }
      if (S.v > 0.62 && !C.strong && Math.hypot(q.x, q.z) > R * 0.5 && rng() < 1.1 * dt) { leave(q, 'fall'); emit('flung', { id: q.id }); }
    }
    // Sleepwalkers wake up when you are rough with them.
    if (S.crowdKind === 'sleepers' && S.v > 0.45 && S.glance.state === 'calm') S.glance.t += dt * 3;
  };

  const stepPerson = (q, dt, top, topV) => {
    q.t += dt;
    if (q.state === 'climb') {
      q.depth -= dt * 9 * (C.climb ?? 1);
      q.y = top - Math.max(q.depth, 0);
      if (q.depth > 0) return;
      const k = clamp(-q.depth / 5, 0, 1); // over the edge and to his place
      q.x = lerp(Math.cos(q.a) * (R + 0.45), q.sx, k); q.z = lerp(Math.sin(q.a) * (R + 0.45), q.sz, k);
      q.y = top + Math.sin(k * Math.PI) * 1.5;
      if (k >= 1) { q.state = 'on'; q.t = 0; q.vy = topV; emit('join', { id: q.id, vip: q.vip }); }
      return;
    }
    if (q.state === 'on') {
      // Feet leave the ground whenever the candle drops faster than they can fall.
      const hang = S.phase === 'slam' ? smooth(0.32, 0.6, S.slamT - q.seed * 0.12) : 1;
      if (S.phase === 'slam' && hang < 1) q.vy = Math.max(q.vy, 0) * 0.9;
      q.vy -= G * hang * dt; q.y += q.vy * dt;
      if (q.y > top) return;
      q.y = top; q.vy = topV;
      if (!q.falling || S.slamT < 0.45) return; // whoever lands after the drop has lost it all, however soft the landing
      S.lastLand = S.slamT;
      if (q.hero) { q.falling = false; emit('heroLand', { x: q.x, z: q.z }); return; }
      S.victims += 1; S.cash += q.worth;
      emit('land', { id: q.id, x: q.x, y: q.y, z: q.z, n: S.victims, worth: q.worth, rich: q.rich, again: q.again });
      if (q.bounce) { q.bounce = false; q.again = true; q.vy = 27 + q.seed * 9; q.y += 0.01; S.victims -= 1; return; }
      q.falling = false; q.state = 'gone';
      return;
    }
    if (q.state === 'chute') {
      const open = smooth(0.25, 0.7, q.t);
      q.vy += (lerp(-G, (-5 - q.seed * 3 - q.vy) * 6, open)) * dt;
      q.vx *= 1 - 0.4 * dt; q.vz *= 1 - 0.4 * dt;
    } else q.vy -= G * dt;
    q.x += q.vx * dt; q.z += q.vz * dt; q.y += q.vy * dt;
    if (q.y < 0.3 || q.t > 9) { if (q.y < 0.3) emit('splash', { x: q.x, z: q.z, how: q.state }); q.state = 'gone'; }
  };

  // ---------------------------------------------------------------- one step

  // `target` is where the finger wants the price, `open` whether the eyes are open.
  const step = (dt, { target, open }) => {
    S.time += dt;
    if (S.phase === 'title' || S.phase === 'over') return;
    const before = S.p;
    if (S.phase === 'play') {
      S.clock += dt; S.wasOpen = S.open; S.open = open;
      S.target = clamp(target, FLOOR, 1);
      if (!open || !S.wasOpen) { trail.length = 0; S.warned = false; }
      if (open) trail.push(S.time, S.target, S.p);
      while (trail[0] < S.time - SLAM_TIME) trail.splice(0, 3);
      let finger = 0; S.high = S.p; for (let i = 0; i < trail.length; i += 3) { finger = Math.max(finger, trail[i + 1]); S.high = Math.max(S.high, trail[i + 2]); }
      S.p += clamp((S.target - S.p) * (1 - Math.exp(-dt * 16)), -6 * dt, 1.1 * dt);
      if (!open && M.auto) S.p = Math.min(1, S.p + M.auto * dt);
      S.v = lerp(S.v, (S.p - before) / dt, 1 - Math.exp(-dt * 14));
      S.ref = Math.max(S.p, S.ref - 0.035 * dt);
      S.crowd = count();
      S.mult = multAt(S.p);
      let sum = 0; for (const q of S.people) if (q.state === 'on') sum += q.invest;
      S.value = Math.round(sum * S.mult * (S.crowd >= FULL ? 1.25 : 1));
      const enough = S.wallet + S.value >= S.item.price;
      if (enough && !S.enough) emit('enough');
      S.enough = enough;
      // The finger flicks down and the candle itself falls: that is a drop. A finger that only moves is not.
      const flick = open && Math.min(finger, S.high + 0.04) - S.target > Math.min(SLAM_DROP, S.high * 0.72) && S.high - S.p > 0.05;
      if (flick && S.high <= SLAM_MIN && S.high > 0.16 && !S.warned) { S.warned = true; emit('low'); }
      if (flick && S.high > SLAM_MIN) beginSlam('you');
      else { stepCrowd(dt); stepEvent(dt); if (S.phase === 'play') stepGlance(dt); if (S.phase === 'play') stepRival(dt); }
    } else if (S.phase === 'slam') {
      S.slamT += dt;
      S.p = Math.max(FLOOR, S.p - dt * 4.2 * smooth(0, 0.08, S.slamT));
      S.v = (S.p - before) / dt;
      const busy = S.people.some((q) => q.state === 'on' && q.falling);
      if ((S.slamT > 1.2 && !busy && S.slamT - S.lastLand > 0.8) || S.slamT > 7) finish();
    } else if (S.phase === 'spotted') {
      S.slamT += dt; S.v = 0;
      for (const q of S.people) if (q.quit > 0) { q.quit -= dt; if (q.quit <= 0) { if (q.state === 'climb') leave(q, 'fall'); else leave(q, 'chute'); } }
      if (S.slamT > 3) { S.phase = 'over'; emit('over', { why: 'spotted' }); }
    } else S.v = 0;

    const top = topY(); const topV = (S.p - before) * H / dt;
    for (const q of S.people) stepPerson(q, dt, top, topV);
    for (let i = S.people.length - 1; i >= 0; i -= 1) if (S.people[i].state === 'gone') S.people.splice(i, 1);
  };

  return {
    state: S, step, newNight,
    next: (id) => { if (id) S.tricks.push(id); S.level += 1; startCandle(); },
    drain: () => events.splice(0),
    get mods() { return M; },
  };
};

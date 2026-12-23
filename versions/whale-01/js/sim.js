// The rules of the whale game, without any graphics. Same seed and same input = same round.
// Price `p` runs from 0 (sea level) to 1 (right in front of your eye).
export const H = 46; // world units between p = 0 and p = 1
export const R = 7; // radius of the candle top
export const MAX_ON = 150;
const FLOOR = 0.05;
const G = 62; // units per second squared, a little heavier than life so falls feel snappy
const DEADLY = 37; // landing speed that empties a wallet
const SLAM_DROP = 0.3; const SLAM_TIME = 0.3; // this much down in this little time is a slam, not a dip
const SLAM_MIN = 0.34; // below this height nobody gets hurt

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

export const createSim = (seed = 1) => {
  let rng = makeRng(seed);
  let nextId = 1;
  const events = [];
  const emit = (type, data = {}) => { events.push({ type, ...data }); };
  const trail = []; // recent positions of the finger, to tell a slam from a dip
  const S = { phase: 'title', level: 0, total: 0, caught: 0, people: [], time: 0 };

  const count = () => { let n = 0; for (const q of S.people) if (q.state === 'on') n += 1; return n; };
  const topY = () => S.p * H;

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

  const addPerson = (state = 'climb') => {
    const { x, z } = spot();
    // Most of them come up the side that faces you.
    const a = Math.atan2(z, x) * 0.35 + (Math.PI / 2 + (rng() - 0.5) * 2.4) * 0.65;
    const q = { id: nextId++, state, sx: x, sz: z, x, z, a, y: topY(), vy: 0, t: 0, depth: 7 + rng() * 5, seed: rng(),
      invest: Math.round((20 + 180 * rng() ** 2.2) * 1.45 ** S.level), nerve: 0.08 + 0.55 * rng(), quit: 0, look: 0, eager: rng() };
    if (state === 'climb') { q.x = Math.cos(a) * (R + 0.45); q.z = Math.sin(a) * (R + 0.45); q.y -= q.depth; }
    S.people.push(q);
    return q;
  };

  const startCandle = () => {
    Object.assign(S, { phase: 'play', p: 0.07, v: 0, target: 0.07, ref: 0.07, clock: 0, mult: 1, shakes: 0, lastShake: 0, dipAt: -1, dipLow: 1,
      queue: 0, bored: 0, exposure: 0, cash: 0, victims: 0, value: 0, crowd: 0, people: [], open: true, hot: 0, slamT: 0, result: null, peakCrowd: 0,
      glance: { state: 'calm', t: 0, next: 3.2 + rng() * 2 },
      rival: { state: 'far', at: Math.max(19, 38 - 2.2 * S.level + (rng() - 0.5) * 9), t: 0 } });
    trail.length = 0;
    const hero = addPerson('on'); Object.assign(hero, { hero: true, x: 0, z: 2.6, sx: 0, sz: 2.6, nerve: 99, invest: 7 });
    S.hero = hero;
    for (let i = 0; i < 13; i += 1) addPerson('on');
    S.crowd = 14;
    emit('candle', { level: S.level });
  };

  const newNight = (s = seed) => { rng = makeRng(s); Object.assign(S, { level: 0, total: 0, caught: 0, looks: 0 }); startCandle(); };

  const leave = (q, how) => {
    if (q.hero || q.state === 'gone') return;
    const a = Math.atan2(q.z, q.x) + (rng() - 0.5) * 0.6; const out = how === 'chute' ? 5 + rng() * 5 : 8 + rng() * 5;
    q.state = how; q.t = 0; q.vx = Math.cos(a) * out; q.vz = Math.sin(a) * out; q.vy = how === 'chute' ? 13 + rng() * 6 : 9 + rng() * 6;
  };

  const everybodyOut = () => { for (const q of S.people) if (q.state === 'on' || q.state === 'climb') { q.quit = 0.05 + rng() * 0.7; } };

  const beginSlam = (whose) => {
    const from = S.high;
    S.phase = 'slam'; S.slamT = 0; S.whose = whose; S.from = from; S.lastLand = 0;
    S.mult = multAt(from); S.victims = 0; S.cash = 0; S.glance.state = 'calm';
    for (const q of S.people) { if (q.state === 'on') { q.falling = true; q.quit = 0; q.worth = Math.round(q.invest * S.mult); } else if (q.state === 'climb') leave(q, 'fall'); }
    S.crowdAtSlam = count();
    emit('slam', { whose, crowd: S.crowdAtSlam, from });
  };

  const multAt = (p) => (1 + 9 * Math.max(0, p) ** 1.5) * (1 + 0.35 * S.shakes);

  const spotted = () => {
    S.phase = 'spotted'; S.slamT = 0;
    everybodyOut();
    emit('spotted', { crowd: count(), value: S.value });
  };

  const stepGlance = (dt) => {
    const g = S.glance; g.t += dt;
    if (g.state === 'calm') {
      S.exposure = Math.max(0, S.exposure - 0.1 * dt);
      if (S.p < 0.22) g.t = Math.min(g.t, g.next - 1);
      if (g.t < g.next) return;
      g.state = 'tell'; g.t = 0; emit('tell');
      return;
    }
    if (g.state === 'tell') {
      if (g.t < (S.looks < 2 ? 1.7 - 0.45 * S.looks : Math.max(0.55, 0.9 - 0.05 * S.level))) return;
      g.state = 'look'; g.t = 0; S.looks += 1; g.len = 1 + rng() * 0.5; emit('look');
      return;
    }
    const seen = S.open && g.t > 0.22;
    S.hot = seen ? 1 : 0;
    if (seen) S.exposure += dt * (0.75 + 1.25 * S.p);
    if (S.exposure >= 1) return void spotted();
    if (g.t < g.len) return;
    emit('unlook', { hidden: !S.open });
    S.hot = 0;
    Object.assign(g, { state: 'calm', t: 0, next: lerp(5.2, 2.5, S.p) * (0.7 + 0.6 * rng()) / (1 + 0.07 * S.level) });
  };

  const stepRival = (dt) => {
    const r = S.rival; r.t += dt;
    if (r.state === 'far' && r.t >= r.at && S.crowd > 14) { r.state = 'near'; r.t = 0; emit('rival'); }
    if (r.state === 'near' && r.t > 3) { S.high = S.p; beginSlam('rival'); }
  };

  const stepCrowd = (dt) => {
    const n = S.crowd;
    // A steady climb pulls people in; standing still or racing does not.
    const pull = smooth(0.012, 0.05, S.v) * (1 - smooth(0.35, 0.7, S.v));
    S.queue += (2.6 + 0.1 * n) * pull * (1 + 0.1 * S.level) * dt;
    const waiting = Math.min(S.queue, 24 * dt + (S.queue % 1));
    if (S.queue >= 1 && S.people.length < MAX_ON) {
      const k = Math.max(1, Math.floor(waiting));
      for (let i = 0; i < k && S.queue >= 1 && S.people.length < MAX_ON; i += 1) { addPerson(); S.queue -= 1; }
    }
    S.bored = Math.abs(S.v) < 0.02 ? S.bored + dt : Math.max(0, S.bored - dt * 3);

    const dd = (S.ref - S.p) / Math.max(S.ref, 0.3);
    if (dd > 0.09 && S.dipAt < 0) { S.dipAt = S.clock; S.dipLow = S.p; emit('dip'); }
    if (S.dipAt >= 0) {
      S.dipLow = Math.min(S.dipLow, S.p);
      if (S.clock - S.dipAt > 4) S.dipAt = -1;
      else if (S.p >= S.ref * 0.985 && S.v > 0) {
        S.dipAt = -1;
        if (S.p > S.lastShake + 0.05 && S.p > 0.16) {
          S.lastShake = S.p; S.shakes = Math.min(6, S.shakes + 1);
          const more = Math.round(6 + n * 0.38); S.queue += more;
          emit('shake', { n: S.shakes, more });
        }
      }
    }
    const dull = S.bored > 2.4 ? 0.05 + 0.05 * (S.bored - 2.4) : 0;
    for (const q of S.people) {
      if (q.state !== 'on' || q.hero) continue;
      if (q.quit > 0) { q.quit -= dt; if (q.quit <= 0) { leave(q, 'chute'); emit('left', { id: q.id }); } continue; }
      if (dd > q.nerve) { q.quit = 0.08 + rng() * 0.45; continue; }
      if (dull && rng() < dull * dt) { q.quit = 0.05; emit('bored', { id: q.id }); continue; }
      if (S.v > 0.62 && Math.hypot(q.x, q.z) > R * 0.5 && rng() < 1.1 * dt) { leave(q, 'fall'); emit('flung', { id: q.id }); }
    }
  };

  const stepPerson = (q, dt, top, topV) => {
    q.t += dt;
    if (q.state === 'climb') {
      q.depth -= dt * 9;
      q.y = top - Math.max(q.depth, 0);
      if (q.depth > 0) return;
      const k = clamp(-q.depth / 5, 0, 1); // over the edge and to his place
      q.x = lerp(Math.cos(q.a) * (R + 0.45), q.sx, k); q.z = lerp(Math.sin(q.a) * (R + 0.45), q.sz, k);
      q.y = top + Math.sin(k * Math.PI) * 1.5;
      if (k >= 1) { q.state = 'on'; q.t = 0; q.vy = topV; emit('join', { id: q.id }); }
      return;
    }
    if (q.state === 'on') {
      // Feet leave the ground whenever the candle drops faster than they can fall.
      const hang = S.phase === 'slam' ? smooth(0.32, 0.6, S.slamT - q.seed * 0.12) : 1;
      if (S.phase === 'slam' && hang < 1) q.vy = Math.max(q.vy, 0) * 0.9;
      q.vy -= G * hang * dt; q.y += q.vy * dt;
      if (q.y > top) return;
      const hit = topV - q.vy;
      q.y = top; q.vy = topV;
      if (!q.falling || hit < DEADLY) return;
      q.falling = false; S.lastLand = S.slamT;
      if (q.hero) { q.flat = true; emit('heroLand', { x: q.x, z: q.z }); return; }
      q.state = 'gone'; S.victims += 1; S.cash += q.worth;
      emit('land', { id: q.id, x: q.x, y: q.y, z: q.z, n: S.victims, worth: q.worth });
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

  const finish = () => {
    if (S.whose === 'rival') { S.result = { kind: 'rival', lost: S.cash, crowd: S.victims }; S.cash = 0; } else {
      S.total += S.cash; S.caught += S.victims; S.result = { kind: 'win', cash: S.cash, crowd: S.victims, mult: S.mult, height: S.from };
    }
    S.phase = 'result'; emit('result', S.result);
  };

  // `target` is where the finger wants the price, `open` whether the eyes are open.
  const step = (dt, { target, open }) => {
    S.time += dt;
    if (S.phase === 'title' || S.phase === 'over') return;
    const before = S.p;
    if (S.phase === 'play') {
      S.clock += dt; S.open = open;
      S.target = clamp(target, FLOOR, 1);
      trail.push(S.time, S.target);
      while (trail[0] < S.time - SLAM_TIME) trail.splice(0, 2);
      let hi = 0; for (let i = 1; i < trail.length; i += 2) hi = Math.max(hi, trail[i]);
      S.high = Math.max(S.p, (S.high ?? 0) - dt * 0.6);
      S.p += clamp((S.target - S.p) * (1 - Math.exp(-dt * 16)), -6 * dt, 1.1 * dt);
      S.v = lerp(S.v, (S.p - before) / dt, 1 - Math.exp(-dt * 14));
      S.ref = Math.max(S.p, S.ref - 0.035 * dt);
      S.crowd = count(); S.peakCrowd = Math.max(S.peakCrowd, S.crowd);
      S.mult = multAt(S.p);
      let sum = 0; for (const q of S.people) if (q.state === 'on') sum += q.invest;
      S.value = Math.round(sum * S.mult);
      if (open && hi - S.target > SLAM_DROP && S.high > SLAM_MIN) beginSlam('you');
      else { stepCrowd(dt); stepGlance(dt); if (S.phase === 'play') stepRival(dt); }
    } else if (S.phase === 'slam') {
      S.slamT += dt;
      S.p = Math.max(FLOOR, S.p - dt * 4.2 * smooth(0, 0.08, S.slamT));
      S.v = (S.p - before) / dt;
      const busy = S.people.some((q) => q.state === 'on' && q.falling);
      if (S.slamT > 1.2 && !busy && S.slamT - S.lastLand > 0.9) finish();
    } else if (S.phase === 'spotted') {
      S.slamT += dt; S.v = 0;
      for (const q of S.people) if (q.quit > 0) { q.quit -= dt; if (q.quit <= 0) { if (q.state === 'climb') leave(q, 'fall'); else leave(q, 'chute'); } }
      if (S.slamT > 3.4) { S.phase = 'over'; emit('over', { total: S.total }); }
    } else S.v = 0;

    const top = topY(); const topV = (S.p - before) * H / dt;
    for (const q of S.people) stepPerson(q, dt, top, topV);
    for (let i = S.people.length - 1; i >= 0; i -= 1) if (S.people[i].state === 'gone') S.people.splice(i, 1);
  };

  return {
    state: S, step, newNight,
    next: () => { S.level += 1; startCandle(); },
    drain: () => events.splice(0),
  };
};

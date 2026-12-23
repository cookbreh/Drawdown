// Pure game logic: no DOM, no three.js, so bots can play it in Node.
export const LEVS = [1, 2, 3, 5, 10, 25, 50, 100];
const GAIN = [0.04, 0.055, 0.07, 0.09, 0.11, 0.13, 0.155, 0.185];
const NEED = [1, 1, 2, 3, 4, 4, 6]; // greens needed to climb from each leverage level: quick to 10x, then it must be earned
const ZONE_COINS = [0, 10, 25, 50]; // for making it to the next zone

// The trip to the moon. Each zone changes the look (world.js) and the mix of candles.
export const ZONES = [
  { name: 'Night session', at: 0, red: 0, flip: 0, rug: 0, osc: 0, pay: 1 },
  { name: 'The crash', at: 0.17, red: 0.08, flip: 0.02, rug: 0, osc: 0.3, pay: 1.1 },
  { name: 'Sunrise', at: 0.4, red: -0.06, flip: 0.08, rug: 0.05, osc: 0.05, pay: 1.2 },
  { name: 'Low orbit', at: 0.68, red: 0.02, flip: 0.12, rug: 0.06, osc: 0.2, pay: 1.35 },
];

export const TUNE = {
  moonX: 560, moonPay: 10,
  start: 1000,
  speed: 7.2, gravity: 40, holdGravity: 21, holdTime: 0.3,
  jumpV: 13.2, doubleV: 12.4, cut: 0.55,
  coyote: 0.1, buffer: 0.13, mantle: 0.95, wallR: 0.3,
  tempoRate: 0.0085, tempoMax: 1.7,
  seaBase: 0.55, seaGrow: 0.04, seaLev: 0.12, seaMaxGap: 13.5, seaRoom: 1, seaBack: 7,
  lateW: 0.3, lateGap: 0.8,
  redSink: 1.5, chartSink: 0.8, redHit: 0.45,
  perfect: 0.12, reach: 2.6, jumps: 2,
  spawnAhead: 45, keepBehind: 15,
};

const makeRng = (seed) => {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let z = s;
    z = Math.imul(z ^ (z >>> 15), z | 1);
    z ^= z + Math.imul(z ^ (z >>> 7), z | 61);
    return ((z ^ (z >>> 14)) >>> 0) / 4294967296;
  };
};
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, k) => a + (b - a) * k;

// One rule is different today. `tune` overrides TUNE for this run, the rest is read in spawn and stepEvents.
// What a hat does. None of them touches the chart, so a friend's code stays the same chart under every hat.
export const HAT_RULES = {
  cone: { rugSlow: 0.6 }, // carpets hold longer
  beanie: { tune: { perfect: 0.17 } },
  propeller: { glide: 0.55 }, // holding slows the fall
  chef: { pay: 1.2, burn: 1.35 },
  tinfoil: { shield: true },
  cowboy: { lev: 3 },
  candle: { magnet: 1.9 },
  moon: { jump: 1 },
};

export const TWISTS = {
  shoes: { tune: { jumps: 3 } },
  carpets: { rug: 0.42, tune: { pay: 1.4 } },
  wobbly: { osc: 1, tune: { pay: 1.2 } },
  coffee: { tune: { tempo: 1.22, tempoMax: 1.85, pay: 1.4 } },
  wallet: { coins: 1 },
  undecided: { flip: 0.42, tune: { pay: 1.8 } },
  loan: { lev: 4 },
  puppies: { dog: 0.6 },
  candlelight: { night: true },
  redday: { red: 0.14, tune: { pay: 1.7 } },
};
// How a run begins, so that the part people see most is not always the same. Candle ids 1 to 5; what is missing stays random.
const G = { green: true }; const R = { green: false, step: -0.4 };
const OPENINGS = [
  {},
  { 1: { ...G, step: 0.9 }, 2: { ...G, step: 0.9 }, 3: { ...G, step: 0.9 }, 4: { ...G, step: 0.9 } },
  { 1: R, 2: G, 3: R, 4: G },
  { 1: { ...G, step: -1.1 }, 2: { ...G, step: -1.1 }, 3: { ...G, step: 1.4 }, 4: R },
  { 1: G, 2: { ...G, type: 'rug', w: 3.4 }, 3: { ...G, step: 0.6 }, 4: R },
  { 1: { ...G, dog: true }, 2: { ...G, dog: true, step: 0.5 }, 3: R, 4: G },
  { 1: { ...G, w: 2.2 }, 2: { ...G, w: 2.2 }, 3: { ...G, w: 2.2 }, 4: { ...G, w: 2.2 }, 5: R },
  { 1: { ...G, coins: true }, 2: { ...G, coins: true }, 3: { ...R, coins: true }, 4: { ...G, coins: true }, event: 2 },
];

export const createSim = (firstSeed = 1) => {
  let T = TUNE;
  let rng = makeRng(firstSeed); // the chart
  let dice = makeRng(firstSeed + 1); // surprises, which depend on how he plays: they must not change the chart
  let teach = false;
  let hat = {};
  let state, events, lift, nextId, coinId, hold, holdT, buffer, air, jumps, greens, reds, nextEvent, sinceGem, ghost, sellArc, deck, darkT, callT, twist, opening, nightAt, sea, glide;

  const emit = (type, data = {}) => events.push({ type, ...data });
  const rand = (a, b) => lerp(a, b, rng());
  const difficulty = (x) => clamp((x - T.spawnAhead) / 370, 0, 1);
  const right = (c) => c.x + c.w / 2;
  const left = (c) => c.x - c.w / 2;

  const addCoinsBetween = (a, b) => {
    const skip = !b.green && b.type === 'solid';
    const n = skip ? 5 : 3;
    const x0 = right(a) - 0.2;
    const x1 = skip ? right(b) + 0.9 : left(b) + 0.4;
    const y0 = Math.max(a.top, b.top) + (skip ? 2.6 : 1.5);
    for (let i = 0; i < n; i++) {
      const k = i / (n - 1);
      state.coins.push({ id: coinId++, x: lerp(x0, x1, k), y: y0 + Math.sin(k * Math.PI) * (skip ? 1.5 : 0.9), taken: false, owner: b.id });
    }
  };

  const zoneAt = (x) => { let z = 0; while (ZONES[z + 1] && x / T.moonX >= ZONES[z + 1].at) z++; return z; };

  // First run ever: a fixed opening that introduces one idea at a time.
  // Candle 3 is high, far and wide: holding lands on it, a short tap does not reach it. Candle 6 is wide to catch the first double jump.
  const LESSONS = {
    1: { green: true, step: 0.2, gap: 1.2 }, 2: { green: true, step: 0.3, gap: 1.3 }, 3: { green: true, step: 2.0, gap: 2.8, w: 4.8 },
    4: { green: true, step: 0.2, gap: 1.3 }, 5: { green: false, step: -0.5, gap: 1.3, w: 2.8 }, 6: { green: true, step: -0.2, gap: 0.9, w: 6.4 },
    7: { green: true, step: 0.6, gap: 1.4 }, 8: { green: true, step: 0.4, gap: 1.4 },
  };

  const spawn = () => {
    const prev = state.candles[state.candles.length - 1];
    const d = difficulty(right(prev));
    const id = nextId++;
    const easy = id < 5;
    const zone = ZONES[zoneAt(right(prev))];
    const lesson = teach ? LESSONS[id] : opening[id];
    const redChance = id === 3 ? 1 : easy ? 0 : lerp(0.3, 0.44, d) + zone.red + (twist.red || 0);
    const green = lesson ? lesson.green : reds >= 2 ? true : rng() > redChance;
    reds = green ? 0 : reds + 1;
    let type = 'solid';
    if (id > 9 && rng() < lerp(0.08, 0.2, d) + zone.flip + (twist.flip || 0)) type = 'flip';
    else if (id > (twist.rug ? 5 : 14) && green && rng() < lerp(0.05, 0.12, d) + zone.rug + (twist.rug || 0)) type = 'rug';
    if (lesson?.type) type = lesson.type;
    // Towards the end the candles get narrower and the gaps wider: the last stretch is about jumping, not about drowning.
    const late = clamp((right(prev) - 220) / 300, 0, 1);
    const w = lesson?.w ?? rand(lerp(3.2, 2.7, d), 3.4) * (1 - T.lateW * late);
    const gap = lesson?.gap ?? (easy ? 1.3 : rand(1.35, lerp(1.7, 2.2, d)) + T.lateGap * late);
    const step = lesson?.step ?? (green ? rand(0.25, lerp(1.35, 1.9, d)) : rand(-1.3, 0.3));
    const top = prev.top + (easy && lesson?.step === undefined ? Math.min(step, 0.7) : step);
    const dog = !!lesson?.dog || (green && type === 'solid' && id > 5 && rng() < (twist.dog || 0));
    // Like on a real chart: mostly short bodies, now and then a very long one.
    const height = Math.max(dog ? 2.8 : 0, 1.3 + 6.7 * rng() ** 1.8);
    const candle = {
      id, x: right(prev) + gap + w / 2, w, top, bottom: top - height, green, type, dog,
      fake: !green && rng() < 0.3, // turns green the moment he sells: nobody can be sure
      pump: 0, melt: 0, flip: type === 'flip' ? rng() : 0, rugT: -1, touched: false, god: false,
      variant: Math.floor(rng() * 4), osc: id > (twist.osc ? 5 : 12) && rng() < zone.osc + (twist.osc || 0) ? rand(0.35, 0.7) : 0, oscY: 0, fallV: 0,
      zone: ZONES.indexOf(zone),
    };
    state.candles.push(candle);
    if (lesson?.coins || (rng() < 0.42 + (twist.coins || 0) && !easy)) addCoinsBetween(prev, candle);
    sinceGem++;
    if (id > 12 && sinceGem > 34 && rng() < 0.12) {
      sinceGem = 0;
      if (!state.shield) state.gems.push({ id: coinId++, x: candle.x, y: candle.top + 3.6, taken: false, owner: id });
    }
  };

  const wearRules = (id) => {
    hat = HAT_RULES[id] || {}; T = { ...TUNE, ...twist.tune, ...hat.tune };
    if (hat.jump) T.jumps += hat.jump;
    if (hat.pay) T.pay = (T.pay || 1) * hat.pay;
    if (hat.burn) T.redHit *= hat.burn;
  };
  // On the title screen he can still change his hat for the run that is already waiting.
  const wear = (id) => {
    if (state.phase !== 'title') return;
    wearRules(id); state.shield = teach || !!hat.shield; state.lev = twist.lev || hat.lev || 0;
  };
  const reset = (seed = firstSeed, opts = {}) => {
    rng = makeRng(seed); dice = makeRng(seed + 1); teach = !!opts.teach;
    twist = TWISTS[opts.twist] || {}; wearRules(opts.hat);
    opening = teach || opts.opening === false ? {} : OPENINGS[Math.floor(rng() * OPENINGS.length)];
    events = [];
    lift = []; nextId = 1; coinId = 1;
    hold = false; holdT = 0; buffer = 0; air = 0; jumps = 0; greens = 0; reds = 0;
    sea = -11; glide = null; nextEvent = opening.event || 11; nightAt = 3; deck = []; darkT = 0; callT = -1; sinceGem = 0; ghost = false; sellArc = null;
    state = {
      phase: 'title', t: 0, tempo: 1, value: T.start, peak: T.start, lev: twist.lev || hat.lev || 0, twist: opts.twist || null, levProgress: 0, combo: 0,
      seaY: -11, margin: 1, mood: 0, shield: teach || !!hat.shield, moodTarget: 0, moodT: 0, landings: 0,
      progress: 0, zone: 0, teach, perfects: 0, perfectRow: 0, dark: 0, events: 0, canSell: true, coinsTaken: 0, redsHit: 0, rugsEscaped: 0, doubles: 0, bestCombo: 0,
      player: { x: 0, y: 0, vy: 0, grounded: true, mode: 'idle', sinceLand: 9, sinceJump: 9, landPower: 0, onRed: false, candle: 0 },
      candles: [{ id: 0, x: 0.5, w: 9, top: 0, bottom: -4, green: true, type: 'solid', pump: 0, melt: 0, flip: 0,
        rugT: -1, touched: true, god: false, variant: 0, osc: 0, oscY: 0, fallV: 0 }],
      coins: [], gems: [], chart: [],
    };
    while (state.candles[state.candles.length - 1].x < T.spawnAhead) spawn();
  };

  const candleAt = (x, r = 0) => state.candles.find((c) => x >= left(c) - r && x <= right(c) + r);
  const byId = (id) => state.candles.find((c) => c.id === id);

  // The chart from `id` onwards moves by dy: greens lift everything ahead, reds drag it down.
  const moveChart = (id, dy) => {
    for (const c of state.candles) if (c.id > id) { c.top += dy; c.bottom += dy; }
    for (const c of state.coins) if (c.owner > id) c.y += dy;
    for (const g of state.gems) if (g.owner > id) g.y += dy;
  };

  const setValue = (v) => { state.value = Math.max(1, v); state.peak = Math.max(state.peak, state.value); };

  const landOn = (c, speed) => {
    const p = state.player;
    p.y = c.top; p.vy = 0; p.grounded = true; p.candle = c.id; ghost = false;
    p.sinceLand = 0; p.landPower = clamp(speed / 20, 0.15, 1); jumps = 0;
    p.onRed = !c.green;
    if (c.touched) return emit('step', { c });
    c.touched = true;
    state.landings++;
    const open = state.value;
    if (c.green) {
      const perfect = Math.abs(p.x - c.x) < c.w * T.perfect;
      const rug = c.type === 'rug';
      const pct = GAIN[state.lev] * (perfect ? 1.5 : 1) * (rug || c.dog ? 1.6 : 1) * ZONES[state.zone].pay * (T.pay || 1);
      state.perfectRow = perfect ? state.perfectRow + 1 : 0;
      if (perfect) state.perfects++;
      setValue(open * (1 + pct));
      state.combo++; state.bestCombo = Math.max(state.bestCombo, state.combo);
      greens += perfect ? 2 : 1;
      let levelled = false;
      while (state.lev < 7 && greens >= NEED[state.lev]) { greens -= NEED[state.lev]; state.lev++; levelled = true; }
      state.levProgress = state.lev < 7 ? greens / NEED[state.lev] : 1;
      c.pump = 1;
      if (!rug) lift.push({ id: c.id, left: 0.9 + (perfect ? 0.8 : 0) + state.lev * 0.06 });
      if (rug) c.rugT = 0;
      emit('green', { c, perfect, row: state.perfectRow, gain: state.value - open, combo: state.combo, lev: state.lev, rug });
      if (levelled) emit('level', { lev: state.lev });
    } else {
      const loss = open * clamp(0.1 + state.lev * 0.035, 0, 0.4);
      setValue(open - loss);
      const lost = state.lev;
      state.redsHit++;
      state.lev = 0; state.combo = 0; state.perfectRow = 0; greens = 0; state.levProgress = 0;
      c.top -= T.redHit; c.bottom -= T.redHit; p.y = c.top;
      moveChart(c.id, -T.redHit * 0.6);
      emit('red', { c, loss, lost });
    }
    state.chart.push({ o: open, c: state.value });
  };

  const jump = () => {
    const p = state.player;
    const double = !(p.grounded || air < T.coyote);
    if (double && jumps >= T.jumps) return false;
    p.vy = double ? T.doubleV : T.jumpV;
    jumps = double ? Math.max(2, jumps + 1) : 1;
    if (double) state.doubles++;
    if (byId(p.candle)?.rugT >= 0 && !double) state.rugsEscaped++;
    p.grounded = false; air = T.coyote; holdT = 0; buffer = 0; ghost = false;
    p.sinceJump = 0; p.mode = double ? 'double' : 'jump';
    emit(double ? 'double' : 'jump');
    return true;
  };

  const press = () => {
    if (state.phase !== 'run') return;
    hold = true;
    if (!jump()) buffer = T.buffer;
  };
  const release = () => {
    hold = false;
    if (state?.phase === 'run' && state.player.vy > 0 && !ghost && holdT < T.holdTime) state.player.vy *= T.cut;
  };

  const start = () => { state.phase = 'run'; state.player.mode = 'run'; emit('start'); };

  // Selling is a decision, not a parachute: it is off once he is falling and nothing can bring him back up.
  const saleOpen = () => {
    const p = state.player;
    if (p.grounded) return true;
    const target = state.candles.find((k) => right(k) + T.wallR > p.x);
    if (!target) return false;
    const reach = jumps < T.jumps ? T.reach : Math.max(0, p.vy) ** 2 / (2 * T.gravity);
    return p.y + reach > target.top - T.mantle;
  };

  // What the chart really had in store: greens in a row from here, and what he would own at the end of them.
  const outlook = () => {
    const ahead = state.candles.filter((k) => !k.touched && right(k) > state.player.x);
    let { value, lev } = state; let g = greens; let n = 0;
    for (const k of ahead) {
      if (!k.green) break;
      value *= 1 + GAIN[lev] * ZONES[state.zone].pay * (T.pay || 1); n++; g++;
      while (lev < 7 && g >= NEED[lev]) { g -= NEED[lev]; lev++; }
    }
    return { after: n ? 'pump' : 'dump', n, would: n ? value : value * (1 - clamp(0.1 + lev * 0.035, 0, 0.4)) };
  };

  const sell = () => {
    if (state.phase !== 'run') return false;
    if (!saleOpen()) { emit('tooLate'); return false; }
    const p = state.player;
    const first = state.candles.find((k) => !k.touched && right(k) > p.x);
    const turned = !!first?.fake && !first.green;
    if (turned) first.green = true;
    const next = { ...outlook(), turned };
    const c = candleAt(p.x) || state.candles.find((k) => k.x > p.x);
    state.phase = 'sold';
    p.onRed = false;
    c.type = 'solid'; c.rugT = -1; lift = [];
    sellArc = { c, x0: p.x, y0: p.y, k: 0, x1: clamp(p.x, c.x - 0.6, c.x + 0.4) };
    emit('sold', { value: state.value, ...next, c });
    return true;
  };

  const die = (cause) => {
    const p = state.player;
    if (state.shield) {
      state.shield = false;
      state.seaY = sea = Math.min(state.seaY, p.y - 3);
      const target = state.candles.find((c) => c.x > p.x + 4 && c.type !== 'rug') || state.candles[state.candles.length - 1];
      target.green = true; target.type = 'solid';
      p.y = Math.max(p.y, state.seaY + 0.5);
      const rise = Math.max(target.top + 2.6 - p.y, 3);
      p.vy = Math.sqrt(2 * T.gravity * rise);
      // Pace the flight so he comes down on the middle of the target candle.
      const time = p.vy / T.gravity + Math.sqrt((2 * 2.6) / T.gravity);
      ghost = { vx: (target.x - p.x) / time };
      p.grounded = false; jumps = 1; p.sinceJump = 0; p.mode = 'double';
      state.seaY = sea = Math.min(state.seaY, target.top - 9);
      return emit('saved', { free: teach });
    }
    state.phase = 'dead';
    p.mode = 'drown'; p.grounded = false;
    const ahead = state.candles.find((c) => c.x > p.x + 1);
    emit('dead', { cause, value: state.value, nextGreen: !!ahead?.green });
  };

  const arrive = () => {
    const p = state.player; const from = state.value;
    state.phase = 'moon'; p.onRed = false;
    setValue(from * T.moonPay);
    // The chart ends here. He glides over to the moon itself (world.land puts the ground there).
    state.candles = state.candles.filter((c) => c.id <= p.candle);
    state.coins = []; state.gems = []; lift = [];
    glide = { x0: p.x, y0: p.y, x1: p.x + 5.2, y1: p.y + 1.2, k: 0 };
    emit('moon', { from, value: state.value, x: glide.x1, y: glide.y1 });
  };

  // Surprises come from a shuffled deck: none returns before all the others were seen. The first one of all is a kind one.
  const mood = (target, sec) => { state.moodTarget = target; state.moodT = sec; };
  const EVENTS = {
    bull: (next) => { for (const c of next.slice(0, 7)) { c.green = true; c.type = 'solid'; } mood(1, 6); emit('bull'); },
    sell: (next) => { for (const c of next.slice(0, 4)) if (c.id % 3) { c.green = false; c.type = 'solid'; } mood(-1, 5); emit('whale', { dir: 'sell' }); },
    buy: (next) => { for (const c of next.slice(0, 4)) { c.green = true; c.type = 'solid'; c.god = true; } mood(1, 5); emit('whale', { dir: 'buy' }); },
    volatile: (next) => { for (const c of next.slice(0, 8)) c.osc = lerp(0.45, 0.8, dice()); mood(-0.4, 6); emit('volatile'); },
    // Only the flames give light for a while.
    dark: () => { darkT = 5.5; mood(-0.3, 5); emit('dark'); },
    // Five candles are dogs now and pay more. The sixth is red: it was only a dog.
    dogs: (next) => {
      next.slice(0, 6).forEach((c, i) => { c.green = i < 5; c.type = 'solid'; c.dog = i < 5; if (c.dog) c.bottom = Math.min(c.bottom, c.top - 2.8); });
      mood(0.6, 5); emit('dogs');
    },
    call: () => { const mom = teach || dice() < 0.4; callT = mom ? 2.8 : -1; emit('call', { mom, pick: dice() }); },
  };
  const runEvent = () => {
    if (!deck.length) {
      deck = Object.keys(EVENTS);
      for (let i = deck.length - 1; i > 0; i--) { const k = Math.floor(dice() * (i + 1)); [deck[i], deck[k]] = [deck[k], deck[i]]; }
      if (teach && !state.events) deck.push(...deck.splice(deck.indexOf('bull'), 1));
    }
    nextEvent = state.t + lerp(8, 12, dice());
    state.events++;
    EVENTS[deck.pop()](state.candles.filter((c) => c.id >= state.player.candle + 3 && !c.touched));
  };
  const stepEvents = (dt, realDt) => {
    if (state.t > nextEvent && state.progress < 0.96) runEvent();
    if (twist.night && state.t > nightAt) { emit('dark', { again: nightAt > 3 }); nightAt = state.t + 10; darkT = 6; }
    darkT = Math.max(0, darkT - dt);
    state.dark = clamp(state.dark + (darkT > 0 ? dt / 0.25 : -dt / 0.7), 0, 1);
    if (callT > 0) { callT -= realDt; // the phone rings in real time
      if (callT <= 0) { setValue(state.value + 50); emit('gift', { gain: 50 }); } }
  };

  const stepCandles = (dt) => {
    for (const l of lift) {
      const dy = Math.min(l.left, (l.left * 9 + 0.4) * dt);
      l.left -= dy;
      const c = byId(l.id);
      if (c) c.top += dy;
      moveChart(l.id, dy);
    }
    lift = lift.filter((l) => l.left > 0.001);
    for (const c of state.candles) {
      c.pump = Math.max(0, c.pump - dt * 1.8);
      if (c.type === 'flip' && !c.touched) {
        c.flip += dt / 1.25;
        if (c.flip >= 1) { c.flip -= 1; c.green = !c.green; if (Math.abs(c.x - state.player.x) < 16) emit('flip', { c }); }
      }
      if (c.osc && !c.touched && c.type !== 'rug') {
        const y = Math.sin(state.t * 3 + c.id * 1.3) * c.osc;
        c.top += y - c.oscY; c.bottom += y - c.oscY; c.oscY = y;
      }
      if (c.rugT >= 0) {
        const before = c.rugT;
        c.rugT += before < 0.26 ? dt * (hat.rugSlow || 1) : dt;
        if (before < 0.26 && c.rugT >= 0.26) emit('rugged', { c });
        if (c.rugT > 0.26) { c.fallV += 26 * dt; c.top -= c.fallV * dt; c.bottom -= c.fallV * dt; }
      }
    }
  };

  const stepPlayer = (dt) => {
    const p = state.player;
    p.sinceLand += dt; p.sinceJump += dt; buffer = Math.max(0, buffer - dt);
    let vx = ghost ? ghost.vx : T.speed;

    if (p.grounded) {
      const c = byId(p.candle);
      p.y = c.top;
      p.onRed = !c.green;
      p.mode = 'run';
      if (!c.green) {
        c.melt = clamp(c.melt + dt * 1.6, 0, 1);
        c.top -= T.redSink * dt; c.bottom -= T.redSink * dt; p.y = c.top;
        moveChart(c.id, -T.chartSink * dt);
        setValue(state.value * (1 - 0.25 * dt));
      }
      p.x += vx * dt;
      if (p.x > right(c) + 0.12) { p.grounded = false; air = 0; jumps = 0; p.vy = 0; p.onRed = false; }
      return;
    }

    air += dt;
    if (p.vy > 0 && hold && holdT < T.holdTime) { holdT += dt; p.vy -= T.holdGravity * dt; } else p.vy -= T.gravity * (hat.glide && hold && p.vy < 0 ? hat.glide : 1) * dt;
    if (p.vy < -1 && p.sinceJump > 0.18) p.mode = 'fall';
    const oldY = p.y;
    p.y += p.vy * dt;

    // Hitting the side of a candle: climb it when close to the top, otherwise get stuck and fall.
    const nx = p.x + vx * dt;
    const c = candleAt(nx + T.wallR * 0.6, 0);
    if (c && !ghost && p.y < c.top - 0.02 && nx + T.wallR * 0.6 > left(c) && p.x <= left(c) + 0.35 && oldY < c.top) {
      if (c.top - p.y < T.mantle && p.vy < 7) {
        p.x = left(c) + 0.36;
        emit('mantle', { c });
        landOn(c, 6);
        p.mode = 'mantle';
        return;
      }
      vx = 0;
      p.x = Math.min(p.x, left(c) - T.wallR * 0.6);
    }
    p.x += vx * dt;

    if (ghost && p.vy > 0) return;
    const under = candleAt(p.x, 0.22);
    if (under && p.vy <= 0 && p.y <= under.top && oldY >= under.top - 0.45) {
      landOn(under, -p.vy);
      if (buffer > 0) jump();
    }
  };

  const collect = () => {
    const p = state.player; const near = hat.magnet || 1;
    for (const c of state.coins) {
      if (c.taken || Math.abs(c.x - p.x) > 0.95 * near || Math.abs(c.y - (p.y + 1.05)) > 1.45 * near) continue;
      c.taken = true; state.coinsTaken++;
      const gain = Math.max(15, state.value * 0.015);
      setValue(state.value + gain);
      emit('coin', { x: c.x, y: c.y, gain });
    }
    for (const g of state.gems) {
      if (g.taken || Math.abs(g.x - p.x) > 1.2 || Math.abs(g.y - (p.y + 1.05)) > 1.6) continue;
      g.taken = true; state.shield = true;
      emit('gem', { x: g.x, y: g.y });
    }
  };

  const stepWorld = (dt) => {
    const p = state.player;
    state.progress = clamp(p.x / T.moonX, 0, 1);
    state.canSell = saleOpen();
    const zone = zoneAt(p.x);
    if (zone !== state.zone) { state.zone = zone; state.coinsTaken += ZONE_COINS[zone]; emit('zone', { zone, name: ZONES[zone].name, coins: ZONE_COINS[zone] }); }
    if (state.progress >= 1 && p.grounded) return arrive();
    const base = p.grounded ? p.y : Math.min(p.y, byId(p.candle)?.top ?? p.y);
    const calm = state.moodTarget > 0.5 ? 0.35 : 1;
    const early = clamp(state.t / 5, 0.15, 1);
    sea += (T.seaBase + T.seaGrow * state.t + T.seaLev * state.lev) * calm * early * dt;
    sea = Math.max(sea, base - T.seaMaxGap);
    // The next two candles stay above the wax: he may drown on the spot, but never because there was nowhere left to go.
    // The wax only makes room, it does not lose its strength: as soon as the way leads up again it is back.
    let room = sea; let n = 0;
    for (const c of state.candles) if (!c.touched && right(c) > p.x && n++ < 2) room = Math.min(room, c.top - T.seaRoom);
    state.seaY = room < state.seaY ? room : Math.min(room, state.seaY + T.seaBack * dt);
    state.margin = clamp((base - state.seaY) / 11, 0, 1);
    state.moodT -= dt;
    if (state.moodT <= 0) state.moodTarget = clamp(state.lev / 14, 0, 0.5) - (p.onRed ? 0.5 : 0);
    state.mood = lerp(state.mood, state.moodTarget, 1 - Math.exp(-dt * 2));
    while (state.candles[state.candles.length - 1].x < p.x + T.spawnAhead) spawn();
    const gone = p.x - T.keepBehind;
    if (state.candles[0].x + state.candles[0].w / 2 < gone) state.candles.shift();
    if (state.coins.length && state.coins[0].x < gone) state.coins.shift();
    if (state.gems.length && state.gems[0].x < gone) state.gems.shift();
  };

  const step = (realDt) => {
    if (state.phase === 'title') return;
    if (state.phase !== 'run') state.dark = Math.max(0, state.dark - realDt / 0.7); // the light is back for the ending
    const p = state.player;
    if (state.phase === 'dead') {
      p.sinceLand += realDt;
      p.y = Math.max(state.seaY - 1.5, p.y - realDt * (p.y > state.seaY - 0.6 ? 6 : 0.55));
      return;
    }
    if (state.phase === 'moon') {
      p.sinceLand += realDt; p.sinceJump += realDt;
      if (!glide) { p.mode = 'sold'; return; }
      glide.k = Math.min(1, glide.k + realDt / 1.7);
      const { k, x0, y0, x1, y1 } = glide;
      p.x = lerp(x0, x1, k); p.y = lerp(y0, y1, k) + Math.sin(k * Math.PI) * 2.4;
      p.vy = Math.cos(k * Math.PI) * 5; p.grounded = false; p.mode = 'double';
      if (k >= 1) { glide = null; Object.assign(p, { grounded: true, mode: 'sold', sinceLand: 0, landPower: 0.8, vy: 0 }); emit('touchdown', { x: p.x, y: p.y }); }
      return;
    }
    if (state.phase === 'sold') {
      if (sellArc) {
        sellArc.k = Math.min(1, sellArc.k + realDt / 0.42);
        const { k, c, x0, x1, y0 } = sellArc;
        p.x = lerp(x0, x1, k);
        p.y = p.grounded ? c.top : lerp(y0, c.top, k) + Math.sin(k * Math.PI) * 1.1;
        if (k >= 1) { p.grounded = true; p.sinceLand = 0; p.landPower = 0.5; p.candle = c.id; sellArc = null; emit('soldLanded', { c }); }
      }
      p.mode = 'sold'; p.sinceLand += realDt;
      return;
    }
    state.t += realDt;
    state.tempo = Math.min(T.tempoMax, (T.tempo || 1) + state.t * T.tempoRate);
    const dt = realDt * state.tempo;
    stepEvents(dt, realDt);
    stepCandles(dt);
    stepPlayer(dt);
    collect();
    stepWorld(dt);
    if (p.y < state.seaY - 0.15) die(p.grounded ? 'sea' : 'fell');
  };

  reset(firstSeed);
  return {
    get state() { return state; },
    reset, wear, start, press, release, sell, step, emit,
    drain: () => { const e = events; events = []; return e; },
  };
};

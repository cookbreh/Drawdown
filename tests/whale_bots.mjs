// node tests/whale_bots.mjs [runs] : players of different skill play whole nights. Shows how far they get and why they stop.
// Each kind of player runs in its own process, so all of them together take a few seconds.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createSim } from '../whale/js/sim.js';
import { ITEMS } from '../whale/js/deck.js';

const DT = 1 / 60;
// PRICES=4,15,45 (thousands) tries another shopping list without touching the game.
if (process.env.PRICES) process.env.PRICES.split(',').forEach((v, i) => { ITEMS[i].price = +v * 1000; });
// react: seconds until he shuts his eyes (with human scatter). miss: how often he does not notice at all. pace: climb per second.
// dips per candle, slamAt: height for the slam. brave: how often he waits for the stare to slam. eager: opens his eyes again after this many seconds.
const BOTS = {
  'first time ever': { react: 0.85, miss: 0.10, pace: 0.15, dips: 0, slamAt: 0.62, brave: 0, eager: 0.45 },
  beginner: { react: 0.62, miss: 0.05, pace: 0.13, dips: 1, slamAt: 0.75, brave: 0, eager: 0.4 },
  decent: { react: 0.46, miss: 0.025, pace: 0.095, dips: 3, slamAt: 0.88, brave: 0.15, eager: 0.35 },
  good: { react: 0.36, miss: 0.012, pace: 0.085, dips: 4, slamAt: 0.94, brave: 0.4, eager: 0.35 },
  expert: { react: 0.28, miss: 0.004, pace: 0.08, dips: 5, slamAt: 0.97, brave: 0.8, eager: 0.4 },
  'never hides': { react: 99, miss: 0, pace: 0.09, dips: 2, slamAt: 0.95, brave: 0, eager: 0 },
};

const play = (bot, seed) => {
  const sim = createSim(seed); const S = sim.state; const rnd = (() => { let s = seed * 7919 + 13; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; })();
  sim.newNight(seed);
  const log = { seconds: 0, rival: 0, cash: [], value: [], why: 'time', peak: [], eyes: 0, candles: 0 };
  let c;
  const fresh = () => { c = { target: 0.07, seen: 0, delay: bot.react, dip: 0, nextDip: 0.24, wait: 0, slam: false, dips: 0, shut: 0, back: 0, brave: rnd() < bot.brave, was: 'calm' }; };
  fresh();
  for (let guard = 0; guard < 60 * 900 && S.phase !== 'over'; guard += 1) {
    if (S.phase === 'play') {
      log.seconds += DT;
      const g = S.glance; const heli = S.event?.on && S.event.id === 'heli'; const near = heli && Math.abs(-1.7 * Math.cos((Math.PI * (S.event.t + 0.35)) / 3.8)) < 0.6;
      const danger = g.state !== 'calm' || near;
      if (danger && !c.danger) { c.delay = bot.react * (0.7 + 0.7 * rnd()) + (rnd() < bot.miss ? 1.6 : 0); c.seen = 0; }
      c.danger = danger; c.seen += DT;
      if (danger && c.seen > c.delay) { c.shut = 1; c.back = bot.eager * (0.6 + 0.8 * rnd()); } else if (!danger && c.shut) { c.back -= DT; if (c.back <= 0) c.shut = 0; }
      const ready = c.target >= bot.slamAt;
      // The brave ones slam while everybody is staring.
      if (ready && c.brave && g.state === 'look' && g.t > 0.12 && !c.slam) { c.slam = true; c.shut = 0; log.eyes += 1; }
      if (ready && c.brave && danger && !c.slam) c.shut = 0;
      const open = !c.shut || c.slam;
      if (open) {
        const scared = S.rival.state === 'near' && S.rival.t > bot.react + 0.3;
        if (c.slam || scared) { c.slam = true; c.target -= 4.5 * DT; } else if (c.dip > 0) { c.target -= 0.55 * DT; c.dip -= 0.55 * DT; c.wait = 0.2; } else if (c.wait > 0) c.wait -= DT;
        else if (ready) { if (!c.brave || S.clock > 28) c.slam = true; } else {
          c.target += bot.pace * (S.dipAt >= 0 ? 3 : 1) * DT;
          if (c.dips < bot.dips && c.target > c.nextDip) { c.dip = 0.13 * Math.max(c.target, 0.3); c.nextDip = c.target + 0.1; c.dips += 1; }
        }
        c.target = Math.min(1, Math.max(0.05, c.target));
      } else c.target = S.p;
      sim.step(DT, { target: c.target, open });
    } else { log.seconds += DT; sim.step(DT, { target: c.target, open: true }); }
    for (const e of sim.drain()) {
      if (e.type === 'over') log.why = 'caught';
      if (e.type !== 'result') continue;
      log.candles += 1; if (e.kind === 'rival') log.rival += 1; else log.cash.push(e.cash);
      log.seconds += 4; // reading and choosing
      if (e.moon) { log.why = 'moon'; S.phase = 'over'; break; }
      if (!e.paid) { log.why = 'broke'; S.phase = 'over'; break; }
      sim.next(e.offer[Math.floor(rnd() * e.offer.length)]); fresh();
    }
  }
  return { ...log, bought: S.bought.length, total: S.total };
};

const mid = (a, k = 0.5) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length * k)] ?? 0; };
const runs = +(process.argv[2] || 60);
const report = (name) => {
  const all = Array.from({ length: runs }, (_, i) => play(BOTS[name], i + 1));
  const share = (why) => `${Math.round((100 * all.filter((r) => r.why === why).length) / runs)}%`;
  const per = ITEMS.map((_, l) => mid(all.filter((r) => r.cash[l] != null).map((r) => r.cash[l]))).map((v) => (v ? `${Math.round(v / 1000)}k` : '-')).join(' ');
  console.log(`${name.padEnd(16)} things bought ${mid(all.map((r) => r.bought), 0.2)}/${mid(all.map((r) => r.bought))}/${mid(all.map((r) => r.bought), 0.9)}  night ${Math.round(mid(all.map((r) => r.seconds)))} s  ends: caught ${share('caught')} broke ${share('broke')} moon ${share('moon')}  rival took ${all.reduce((a, r) => a + r.rival, 0)}\n${' '.repeat(17)}earned per candle ${per}`);
};
if (process.argv[3]) report(process.argv[3]);
else {
  console.log(`prices ${ITEMS.map((i) => `${i.price / 1000}k`).join(' ')}   (things bought: weak 20% / middle / best 10%)`);
  await Promise.all(Object.keys(BOTS).map((name) => new Promise((done) => { spawn(process.execPath, [fileURLToPath(import.meta.url), String(runs), name], { stdio: ['ignore', 'inherit', 'inherit'] }).on('exit', done); })));
}

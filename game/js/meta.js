// Everything that lasts between runs: money, coins, wardrobe, missions, daily chart. Saved in this browser only.
const KEY = 'one-more-candle';
const START = 1000;
const SALE_COINS = 24; // for every ten-fold gain
const SALE_MAX = 120;
// What the money is worth in coins. The first step up counts extra, so that a small profit is not worth nothing.
export const saleCoins = (value) => {
  const x = value / START;
  return x <= 1 ? 0 : Math.min(SALE_MAX, Math.max(1, Math.round(Math.log10(x) * SALE_COINS + 8 * Math.min(1, (x - 1) / 0.5))));
};
const MAX_AGE = 4; // runs without progress

export const HATS = [
  { id: 'cone', price: 40, name: 'Traffic cone', rule: 'Falling carpets hold longer', line: 'Found it. Kept it.' },
  { id: 'beanie', price: 90, name: 'Tiny beanie', rule: 'Landing dead centre is easier', line: 'He has a podcast now.' },
  { id: 'propeller', price: 160, name: 'Propeller', rule: 'Hold to fall slower', line: 'Technically an aircraft.' },
  { id: 'chef', price: 240, name: 'Chef hat', rule: 'Green pays more, red burns more', line: 'Let him cook.' },
  { id: 'tinfoil', price: 340, name: 'Tinfoil', rule: 'Starts with a second life', line: 'They cannot see him now.' },
  { id: 'cowboy', price: 460, name: 'Cowboy', rule: 'Starts at 5x', line: 'Wild west, no sheriff.' },
  { id: 'candle', price: 620, name: 'Head candle', rule: 'Coins fly to him', line: 'Everything comes to the light.' },
  { id: 'halo', price: 800, fame: 3, name: 'Halo', rule: 'Keeps all coins when he dies', line: 'Heaven has a refund policy.' },
  { id: 'crown', price: 1200, fame: 4, name: 'Crown', rule: 'Selling pays double coins', line: 'King of the group chat.' },
  { id: 'moon', price: 0, name: 'The moon', rule: 'Jumps three times', line: 'He was actually there.', lock: 'moon' },
];
export const HOODIES = [
  { id: 'mustard', price: 0, name: 'Mustard', line: 'Was white once.', color: '#f6b62d' },
  { id: 'rent', price: 60, name: 'Eviction red', line: 'Matches the letters.', color: '#e5383b' },
  { id: 'up', price: 120, name: 'Up only', line: 'Green, in theory.', color: '#22b45e' },
  { id: 'night', price: 200, name: 'Night shift', line: 'Hides the coffee.', color: '#28424a' },
  { id: 'cream', price: 300, name: 'Clean laundry', line: 'A first.', color: '#d9c7a6' },
  { id: 'gold', price: 900, fame: 5, name: 'Solid gold', line: 'Sweaty but worth it.', color: '#ffc21a' },
];

// `have` reads one finished run; `sum` missions add up over several runs.
const MISSIONS = [
  { id: 'g10', text: 'Land on 10 greens in a row', need: 10, reward: 30, have: (r) => r.bestCombo },
  { id: 'c25', text: 'Grab 25 coins', need: 25, reward: 25, sum: true, have: (r) => r.coinsTaken },
  { id: 's2', text: 'Sell with at least $2,000', need: 1, reward: 30, have: (r) => +(r.sold && r.value >= 2000) },
  { id: 'p8', text: 'Land dead centre 8 times', need: 8, reward: 30, sum: true, have: (r) => r.perfects },
  { id: 'rug2', text: 'Jump off 2 carpets in time', need: 2, reward: 40, sum: true, have: (r) => r.rugsEscaped },
  { id: 't30', text: 'Survive 30 seconds', need: 30, reward: 40, have: (r) => Math.floor(r.seconds) },
  { id: 'x100', text: 'Reach 100x', need: 1, reward: 50, have: (r) => +(r.maxLev >= 7) },
  { id: 'l3', text: 'Lose everything 3 times', need: 3, reward: 25, sum: true, have: (r) => +(!r.sold) },
  { id: 'nored', text: 'Survive 20 seconds without touching red', need: 1, reward: 60, have: (r) => +(r.seconds >= 20 && r.redsHit === 0) },
  { id: 'z1', text: 'Reach the crash', need: 1, reward: 40, have: (r) => +(r.zone >= 1) },
  { id: 'd15', text: 'Double jump 15 times', need: 15, reward: 25, sum: true, have: (r) => r.doubles },
  { id: 's10', text: 'Sell with at least $10,000', need: 1, reward: 70, have: (r) => +(r.sold && r.value >= 10000) },
  { id: 'z2', text: 'See the sunrise', need: 1, reward: 80, have: (r) => +(r.zone >= 2) },
  { id: 'early', text: 'Sell in the first 5 seconds. Coward.', need: 1, reward: 20, have: (r) => +(r.sold && r.seconds <= 5) },
  { id: 's100', text: 'Sell with at least $100,000', need: 1, reward: 150, have: (r) => +(r.sold && r.value >= 100000) },
  { id: 'moon', text: 'Reach the moon', need: 1, reward: 500, have: (r) => +r.moon },
];

// He gets famous by losing: nobody follows a man who took profits. [followers, title, coins for getting there]
export const RANKS = [
  [0, 'Nobody', 0], [100, 'Reply guy', 20], [500, 'Has opinions', 30], [1500, 'Posts charts', 40], [4000, 'Sells a course', 60],
  [10000, 'Has a podcast', 80], [25000, 'Thought leader', 100], [60000, 'Cautionary tale', 150], [150000, 'Has a documentary', 200], [400000, 'Taught at universities', 300],
];
export const rankOf = (followers) => RANKS.findLastIndex(([need]) => followers >= need);
export const followersFor = ({ sold, moon, value, seconds }) => {
  const x = Math.max(0.1, value / START);
  if (moon) return 5000;
  if (sold) return x < 1 ? 40 : Math.round(12 * x ** 0.55 * (1 + seconds / 30)); // a fifth of what the same disaster brings
  return Math.round(60 * x ** 0.55 * (1 + seconds / 30));
};

const FRESH = { best: 0, runs: 0, lifetime: 0, muted: false, coins: 0, moons: 0, bestProgress: 0, owned: ['mustard'], hat: '',
  hoodie: 'mustard', followers: 0, active: ['g10', 'c25', 's2'], next: 3, have: {}, age: {}, daily: { day: '', best: 0, tries: 0 } };

export const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const daySeed = (key) => [...key].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261) || 1;

const clean = (raw) => {
  const s = { ...structuredClone(FRESH), ...(raw && typeof raw === 'object' ? raw : {}) };
  for (const k of ['best', 'runs', 'lifetime', 'coins', 'moons', 'bestProgress', 'next', 'followers']) if (!Number.isFinite(s[k])) s[k] = FRESH[k];
  if (!Array.isArray(s.owned) || !s.owned.includes('mustard')) s.owned = ['mustard'];
  if (!HOODIES.some((h) => h.id === s.hoodie && s.owned.includes(h.id))) s.hoodie = 'mustard';
  if (!HATS.some((h) => h.id === s.hat && s.owned.includes(h.id))) s.hat = '';
  const known = Array.isArray(s.active) ? s.active.filter((id) => MISSIONS.some((m) => m.id === id)) : [];
  s.active = known.length === Math.min(3, MISSIONS.length) ? known : [...FRESH.active];
  for (const k of ['have', 'age']) if (!s[k] || typeof s[k] !== 'object') s[k] = {};
  if (!s.daily || typeof s.daily !== 'object') s.daily = { ...FRESH.daily };
  return s;
};

export const createMeta = (storage = globalThis.localStorage, now = () => new Date()) => {
  let save;
  try { save = clean(JSON.parse(storage.getItem(KEY))); } catch { save = clean(null); }
  const persist = () => { try { storage.setItem(KEY, JSON.stringify(save)); } catch { /* private mode: play without saving */ } };
  const mission = (id) => MISSIONS.find((m) => m.id === id);
  const view = (id) => { const m = mission(id); const have = Math.min(save.have[id] || 0, m.need); return { id, text: m.text, have, need: m.need, reward: m.reward, done: have >= m.need }; };

  const today = () => {
    const day = dayKey(now());
    if (save.daily.day !== day) save.daily = { day, best: 0, tries: 0 };
    return save.daily;
  };

  // Called once per finished run. Returns what the end screen needs.
  const fame = () => {
    const rank = rankOf(save.followers); const next = RANKS[rank + 1];
    return { followers: save.followers, title: RANKS[rank][1], next: next ? { title: next[1], need: next[0] } : null };
  };
  const finishRun = (run) => {
    const banked = run.sold ? run.value : 0;
    save.runs++;
    save.lifetime += Math.round(banked - START);
    const isBest = banked > save.best && banked > START;
    if (banked > save.best) save.best = Math.round(banked);
    save.bestProgress = Math.max(save.bestProgress, run.progress);
    if (run.moon) { save.moons++; if (!save.owned.includes('moon')) save.owned.push('moon'); }
    if (run.daily) { const d = today(); d.tries++; d.best = Math.max(d.best, Math.round(banked)); }
    // Dying drops half the coins into the wax. Selling keeps them, pays a bonus, and doubles it all right before a red candle.
    const found = run.coinsTaken;
    const lost = run.sold || save.hat === 'halo' ? 0 : Math.ceil(found / 2);
    const bonus = [];
    if (run.sold) {
      const sale = saleCoins(banked);
      if (sale > 0) bonus.push({ label: 'Banked', n: sale });
      if (sale > 0 && save.hat === 'crown') bonus.push({ label: 'Royal tax', n: sale });
      if (run.top && banked > START) bonus.push({ label: 'Sold the top', n: found + (bonus[0]?.n || 0) });
    }
    let coins = found - lost + bonus.reduce((a, b) => a + b.n, 0);
    const missions = save.active.map((id) => {
      const m = mission(id); const got = m.have(run) || 0;
      save.have[id] = m.sum ? (save.have[id] || 0) + got : Math.max(save.have[id] || 0, got);
      return view(id);
    });
    for (const m of missions) if (m.done) coins += m.reward;
    save.active = save.active.map((id, i) => {
      // Nobody should be stuck with three missions that are too hard: unfinished ones rotate out.
      // Counting missions that move forward ("grab 25 coins") are never taken away half done.
      const m = mission(id);
      save.age[id] = m.sum && m.have(run) > 0 ? 0 : (save.age[id] || 0) + 1;
      if (!missions[i].done && save.age[id] < MAX_AGE) return id;
      delete save.have[id]; delete save.age[id];
      // Walk through the list, then start again from the top, never showing one mission twice at once.
      for (let k = 0; k < MISSIONS.length; k++) {
        const candidate = MISSIONS[save.next++ % MISSIONS.length].id;
        if (!save.active.includes(candidate)) return candidate;
      }
      return id;
    });
    const before = rankOf(save.followers);
    const gain = followersFor({ ...run, value: run.value });
    save.followers += gain;
    const rank = rankOf(save.followers);
    const reward = RANKS.slice(before + 1, rank + 1).reduce((a, [, , n]) => a + n, 0);
    coins += reward;
    save.coins += coins;
    persist();
    return { banked, isBest, coins, found, lost, bonus, missions, fame: { gain, up: rank > before, reward, ...fame() } };
  };

  const item = (id) => HATS.find((h) => h.id === id) || HOODIES.find((h) => h.id === id);
  // The best pieces are only sold to somebody people have heard of.
  const needsFame = (it) => (it.fame || 0) > rankOf(save.followers);
  const buy = (id) => {
    const it = item(id);
    if (!it || it.lock || needsFame(it) || save.owned.includes(id) || save.coins < it.price) return false;
    save.coins -= it.price; save.owned.push(id); persist();
    return true;
  };
  const wear = (id) => {
    if (!save.owned.includes(id)) return false;
    if (HOODIES.some((h) => h.id === id)) save.hoodie = id;
    else save.hat = save.hat === id ? '' : id;
    persist();
    return true;
  };
  const shop = () => [...HATS.map((h) => ({ ...h, kind: 'hat', worn: save.hat === h.id })), ...HOODIES.map((h) => ({ ...h, kind: 'hoodie', worn: save.hoodie === h.id }))]
    .map(({ lock, ...h }) => ({ ...h, owned: save.owned.includes(h.id), locked: (!!lock || needsFame(h)) && !save.owned.includes(h.id),
      lockText: lock ? 'Reach the moon' : needsFame(h) ? `Title: ${RANKS[h.fame][1]}` : '' }));

  return { get save() { return save; }, persist, today, fame, finishRun, buy, wear, shop, missions: () => save.active.map(view),
    dailySeed: () => daySeed(today().day), color: (id) => HOODIES.find((h) => h.id === id)?.color };
};

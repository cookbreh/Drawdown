// node tools/whale_shots.mjs [prefix] [sizes] [groups] : drives the real whale page frame by frame and takes one picture per scene.
// Groups run side by side in their own tabs: night (one candle from start to end), crowds, visitors, things.
import { chromium } from 'playwright-core';

const prefix = process.argv[2] || 'whale';
const sizes = (process.argv[3] || '1280x720,390x844').split(',').map((s) => s.split('x').map(Number));
const args = ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'];
const browser = await chromium.launch({ channel: 'msedge', headless: true, args }).catch(() => chromium.launch({ channel: 'chrome', headless: true, args }));

// Inside the page: a steady hand that climbs, dips, hides and slams on command.
const helpers = () => {
  const g = window.__game; window.__hold = true; const { S } = g;
  const run = (seconds, each = () => {}) => { const n = Math.round(seconds * 60); for (let i = 0; i < n; i += 1) { if (each(i / 60) === false) return; g.tick(1 / 60); } };
  const hide = () => { g.letGo(); run(0.3); run(3, () => S.glance.state !== 'calm'); g.grab(0); };
  const climb = (to, pace = 0.1) => { while (S.p < to - 0.01 && S.phase === 'play') { if (S.glance.state !== 'calm') hide(); g.hand.target = Math.min(1, g.hand.target + pace / 60); g.tick(1 / 60); } };
  const dip = () => { const at = S.p; run(0.25, () => { g.hand.target -= 0.13 * Math.max(at, 0.3) / 15; }); run(0.25); climb(at + 0.04, 0.35); };
  const slam = () => { S.glance.state = 'calm'; S.glance.t = 0; run(0.2, () => { g.hand.target = Math.max(0.05, g.hand.target - 0.09); }); };
  // A candle of a certain kind, with or without a certain visitor.
  const candle = (level, kind, event) => {
    if (g.mode === 'title') g.begin();
    S.level = level - 1; S.nextKind = kind; g.nextCandle('pizza');
    S.event = event ? { id: event, at: 0, t: 0, on: false } : null; S.rival.at = 99; S.glance.next = 99;
  };
  const buy = (i) => {
    const items = window.__items;
    candle(i || 1, 'people'); S.level = i; S.item = items[i]; S.wallet = items[i].price; S.bought = items.slice(0, i).map((o) => o.id);
    g.grab(0); climb(0.5, 0.3); slam(); run(7, () => S.phase !== 'result'); run(1.7);
  };
  window.__t = { g, S, run, climb, dip, hide, slam, candle, buy };
};
const GROUPS = {
  night: [
    ['title', '__t.run(0.6)'],
    ['wait', '__t.g.begin(); __t.run(1.2)'],
    ['mid', '__t.g.grab(0); __t.climb(0.3); __t.dip(); __t.climb(0.5); __t.dip(); __t.climb(0.62)'],
    ['look', "__t.S.glance.next = 0; __t.run(6, () => !(__t.S.glance.state === 'look' && __t.S.glance.t > 0.35))"],
    ['shut', '__t.g.letGo(); __t.run(0.35)'],
    ['high', "__t.run(3, () => __t.S.glance.state !== 'calm'); __t.g.grab(0); __t.S.rival.at = 99; __t.climb(0.9)"],
    ['hang', '__t.slam(); __t.run(0.55)'],
    ['land', '__t.run(1.55)'],
    ['result', "__t.run(6, () => __t.S.phase !== 'result'); __t.run(1.3)"],
    ['tricks', '__t.g.toTricks(); __t.run(0.6)'],
    ['spotted', "__t.g.nextCandle(); __t.g.grab(0); __t.climb(0.55); __t.S.glance.next = 0; __t.run(7, () => __t.S.phase !== 'spotted'); __t.run(0.9)"],
    ['over', '__t.run(4)'],
  ],
  crowds: [
    ['c_intro', "__t.candle(1, 'grandmas'); __t.run(0.7)"],
    ...['grandmas', 'dentists', 'influencers', 'gym', 'sleepers', 'detectives'].map((k) => [`c_${k}`, `__t.candle(3, '${k}'); __t.g.grab(0); __t.climb(0.72); __t.S.glance.next = 0; __t.run(6, () => !(__t.S.glance.state === 'look' && __t.S.glance.t > 0.3))`]),
  ],
  visitors: [
    ['v_gull', "__t.candle(3, 'people', 'gull'); __t.g.grab(0); __t.climb(0.5); __t.run(1.2)"],
    ['v_heli', "__t.candle(3, 'people', 'heli'); __t.g.grab(0); __t.climb(0.22); __t.run(1.0, () => !(__t.S.event.t > 1.1))"],
    ['v_lit', '__t.run(0.75)'],
    ['v_litshut', '__t.g.letGo(); __t.run(0.2)'],
    ['v_dog', "__t.candle(3, 'people', 'dog'); __t.g.grab(0); __t.climb(0.5); __t.run(0.6)"],
    ['v_dark', "__t.candle(3, 'people', 'dark'); __t.g.grab(0); __t.climb(0.4); __t.run(0.6)"],
    ['v_vip', "__t.candle(3, 'grandmas', 'vip'); __t.g.grab(0); __t.climb(0.45); __t.run(0.6)"],
    ['v_news', "__t.candle(3, 'people', 'news'); __t.g.grab(0); __t.climb(0.3); __t.run(0.2)"],
    ['v_brave', "__t.candle(3, 'influencers'); __t.g.grab(0); __t.climb(0.8); __t.S.glance.next = 0; __t.run(6, () => !(__t.S.glance.state === 'look' && __t.S.glance.t > 0.15)); __t.run(0.2, () => { __t.g.hand.target = Math.max(0.05, __t.g.hand.target - 0.09); }); __t.run(0.5)"],
  ],
  teach: [
    ['h_coach', "localStorage.clear(); __t.g.begin(); __t.S.glance.next = 99; __t.g.grab(0); __t.climb(0.45); __t.run(0.4)"],
    ['h_rival1', "__t.candle(2, 'people'); __t.g.grab(0); __t.climb(0.5); __t.S.rival.at = 0; __t.run(0.7)"],
    ['h_rival2', '__t.run(0.75)'],
    ['h_rival3', '__t.run(1.2)'],
    ['h_rivalwon', "__t.run(7, () => __t.S.phase !== 'result'); __t.run(0.8)"],
    ['h_poor', "__t.run(5, () => __t.g.mode !== 'over'); __t.run(0.6)"],
    ['h_owned', "__t.candle(4, 'dentists'); __t.S.tricks.push('ear', 'sleep', 'leash'); __t.g.nextCandle('cloud'); __t.S.event = null; __t.S.glance.next = 99; __t.g.grab(0); __t.climb(0.25)"],
  ],
  things: [
    ...['ring', 'watch', 'duck', 'tattoo', 'yacht', 'sign', 'island', 'light', 'rocket', 'moon'].map((id, i) => [`t_${id}`, `__t.buy(${i})`]),
    ['t_end', '__t.g.toTricks(); __t.run(2.4)'],
  ],
};

const shoot = async ([width, height], group) => {
  const page = await browser.newPage({ viewport: { width, height } });
  const errors = []; const log = [];
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) errors.push(m.text().slice(0, 700)); });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  try {
    await page.goto('http://localhost:5188/whale/?check');
    await page.waitForFunction(() => window.__ready === true, null, { timeout: 40000 });
    await page.evaluate(helpers);
    await page.evaluate(async () => { window.__items = (await import('./js/deck.js')).ITEMS; });
    for (const [name, script] of GROUPS[group]) {
      const info = await page.evaluate((src) => {
        (0, eval)(src); const { S, g } = window.__t; const r = g.stage.renderer.info.render;
        return `p ${S.p.toFixed(2)} ${S.phase}/${g.mode} crowd ${S.crowd} $${S.value} calls ${r.calls} tris ${r.triangles}`;
      }, script);
      await page.waitForTimeout(260);
      await page.screenshot({ path: `shots/${prefix}_${width < 600 ? 'phone' : 'desk'}_${name}.png` });
      log.push(`${name}: ${info}`);
    }
  } catch (e) { errors.push(`STOPPED ${e.message.slice(0, 300)}`); }
  await page.close();
  return `== ${width}x${height} ${group}\n${log.join('\n')}\nerrors: ${errors.length ? [...new Set(errors)].slice(0, 6).join('\n') : 'none'}`;
};
const groups = (process.argv[4] || Object.keys(GROUPS).join(',')).split(',');
try { for (const size of sizes) console.log((await Promise.all(groups.map((g) => shoot(size, g)))).join('\n')); } finally { await browser.close(); }

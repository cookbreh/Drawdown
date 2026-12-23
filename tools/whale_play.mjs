// node tools/whale_play.mjs [WxH] [url] : plays the whale game with a real mouse in real time.
// Checks: start button, pull, hide, dip, slam, next candle, getting caught, starting again. Measures frame times.
import { chromium } from 'playwright-core';

const [width, height] = (process.argv[2] || '1280x720').split('x').map(Number);
const url = process.argv[3] || 'http://localhost:5188/whale/';
const args = ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'];
const browser = await chromium.launch({ channel: 'msedge', headless: true, args }).catch(() => chromium.launch({ channel: 'chrome', headless: true, args }));
const page = await browser.newPage({ viewport: { width, height }, hasTouch: width < 600 });
const errors = []; page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 200)); });
const out = []; const check = (name, ok, more = '') => out.push(`${ok ? 'ok  ' : 'FAIL'} ${name} ${more}`);
const state = () => page.evaluate(() => { const { S, mode, hand } = window.__game; return { p: S.p, v: S.v, phase: S.phase, mode, crowd: S.crowd, glance: S.glance?.state, gt: S.glance?.t, exposure: S.exposure, shakes: S.shakes, total: S.total, wallet: S.wallet, bought: S.bought?.length, level: S.level, down: hand.down, lid: window.__stage.final.uniforms.uLid.value }; });
const wait = (ms) => page.waitForTimeout(ms);
const x = width / 2; const bottom = height * 0.86; const range = height * 0.62;

try {
  const t0 = Date.now();
  await page.goto(url); await page.waitForFunction(() => window.__ready === true, null, { timeout: 25000 });
  check('loads', true, `${Date.now() - t0} ms`);
  await page.evaluate(() => { window.__ft = []; let l = performance.now(); const f = (n) => { window.__ft.push(n - l); l = n; requestAnimationFrame(f); }; requestAnimationFrame(f); });
  await page.click('.start'); await wait(500);
  let s = await state(); check('start button starts', s.mode === 'play' && s.phase === 'play');
  check('eyes nearly shut before the first pull', s.lid < 0.6, s.lid.toFixed(2));

  // One hand: pull, let go when they look, dip twice, then slam.
  let y = bottom; let hidden = false; let hides = 0; let dips = 0; let goal = 0.3;
  const down = async () => { y = bottom - Math.max(0, (await state()).p - 0.07) * range; await page.mouse.move(x, y); await page.mouse.down(); };
  await down(); await wait(250); s = await state(); check('eyes open while holding', s.lid > 0.8, s.lid.toFixed(2));
  const end = Date.now() + 24000;
  while (Date.now() < end) {
    s = await state();
    if (s.phase !== 'play') break;
    if (s.glance !== 'calm' && !hidden) { await page.mouse.up(); hidden = true; hides += 1; } else if (s.glance === 'calm' && hidden) { await down(); hidden = false; }
    if (hidden) { await wait(40); continue; }
    if (dips < 2 && s.p > goal) { for (let i = 0; i < 5; i += 1) { y += range * 0.013; await page.mouse.move(x, y); await wait(30); } await wait(120); for (let i = 0; i < 12; i += 1) { y -= range * 0.012; await page.mouse.move(x, y); await wait(25); } dips += 1; goal += 0.22; continue; }
    if (s.p > 0.86) break;
    y -= range * 0.0065; await page.mouse.move(x, y); await wait(45);
  }
  s = await state();
  check('hiding works', hides > 0 && s.exposure < 1, `hid ${hides}x, suspicion ${(s.exposure || 0).toFixed(2)}`);
  check('dips are bought', s.shakes > 0, `${s.shakes}`); check('crowd grows', s.crowd > 25, `${s.crowd} people at ${(s.p * 100).toFixed(0)}%`);
  if (hidden) { await down(); hidden = false; }
  for (let i = 0; i < 6; i += 1) { y += range * 0.13; await page.mouse.move(x, y); await wait(12); }
  await wait(120); s = await state(); check('a flick down slams', s.phase === 'slam', s.phase);
  await page.mouse.up();
  await page.waitForFunction(() => window.__game.mode === 'result', null, { timeout: 9000 }); s = await state();
  check('money arrives', s.total > 0, `$${s.total}`);
  check('the ring is bought', s.bought === 1 && s.wallet < s.total, `wallet $${s.wallet}`);
  await page.waitForFunction(() => window.__game.mode === 'tricks', null, { timeout: 6000 }); await wait(500);
  const picks = await page.$$eval('.pick', (list) => list.map((e) => { const r = e.getBoundingClientRect(); return { name: e.innerText.split('\n')[0], ok: r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth && r.height >= 44 }; }));
  check('three tricks, all on the screen', picks.length === 3 && picks.every((q) => q.ok), picks.map((q) => q.name).join(' / '));
  await page.click('.pick:nth-child(2)'); await wait(300); s = await state(); check('next candle', s.mode === 'play' && s.level === 1);
  check('the new crowd is introduced', await page.$eval('.intro', (e) => e.classList.contains('on') && e.innerText.length > 5), await page.$eval('.intro', (e) => e.innerText.replace('\n', ': ')));

  // Second candle: never hide. They must catch you.
  await down(); const until = Date.now() + 26000;
  while (Date.now() < until) { s = await state(); if (s.phase !== 'play') break; if (s.p < 0.8) { y -= range * 0.011; await page.mouse.move(x, y); } await wait(45); }
  check('staring gets you caught', s.phase === 'spotted', s.phase); await page.mouse.up();
  await page.waitForFunction(() => window.__game.mode === 'over', null, { timeout: 9000 });
  await wait(750); await page.click('.card-go'); await wait(300); s = await state(); check('start again', s.mode === 'play' && s.level === 0 && s.total === 0);
  const ft = (await page.evaluate(() => window.__ft)).slice(5).sort((a, b) => a - b); const q = (k) => ft[Math.floor(ft.length * k)].toFixed(1);
  out.push(`frames ${ft.length}, middle ${q(0.5)} ms, 95% ${q(0.95)} ms, 99% ${q(0.99)} ms, worst ${ft.at(-1).toFixed(0)} ms`);
} catch (e) { out.push(`FAIL stopped: ${e.message.split('\n')[0]} ${JSON.stringify(await state().catch(() => 0))}`); }
console.log(`${width}x${height}\n${out.join('\n')}\nerrors: ${errors.length ? errors.join(' | ') : 'none'}`);
await browser.close();

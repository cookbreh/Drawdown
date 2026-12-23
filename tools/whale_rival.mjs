// node tools/whale_rival.mjs : the other whale is faster than you. Takes two pictures.
import { chromium } from 'playwright-core';

const args = ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'];
const browser = await chromium.launch({ channel: 'msedge', headless: true, args }).catch(() => chromium.launch({ channel: 'chrome', headless: true, args }));
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
const errors = []; page.on('pageerror', (e) => errors.push(e.message));
await page.goto('http://localhost:5188/whale/'); await page.waitForFunction(() => window.__ready === true);
const run = (stop, limit) => page.evaluate(([src, n]) => {
  const g = window.__game; window.__hold = true; const done = (0, eval)(`(${src})`);
  for (let i = 0; i < n * 60 && !done(g); i += 1) { if (g.hand.down) g.hand.target = Math.min(0.5, g.hand.target + 0.0016); g.S.glance.t = 0; g.tick(1 / 60); }
  return { phase: g.S.phase, rival: g.S.rival.state, total: g.S.total, result: g.S.result };
}, [stop.toString(), limit]);
await page.evaluate(() => { window.__game.begin(); window.__game.grab(0); window.__game.S.rival.at = 7; });
console.log('warned', JSON.stringify(await run((g) => g.S.rival.state === 'near' && g.S.rival.t > 0.6, 14))); await page.waitForTimeout(300);
await page.screenshot({ path: 'shots/w4_rival_a.png' });
console.log('after', JSON.stringify(await run((g) => g.mode === 'result', 9))); await page.waitForTimeout(400);
await page.screenshot({ path: 'shots/w4_rival_b.png' });
console.log('errors', errors.length ? errors : 'none');
await browser.close();

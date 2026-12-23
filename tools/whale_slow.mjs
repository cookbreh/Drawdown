// node tools/whale_slow.mjs [url] : a computer made 6 times slower, and a full crowd. Does the game notice and stay playable?
import { chromium } from 'playwright-core';

const url = process.argv[2] || 'http://localhost:5188/whale/';
const args = ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'];
const browser = await chromium.launch({ channel: 'msedge', headless: true, args }).catch(() => chromium.launch({ channel: 'chrome', headless: true, args }));
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3 });
const errors = []; page.on('pageerror', (e) => errors.push(e.message));
await page.goto(url); await page.waitForFunction(() => window.__ready === true, null, { timeout: 40000 });
const cdp = await page.context().newCDPSession(page); await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 });
await page.evaluate(() => {
  const g = window.__game; const { S } = g; g.begin(); g.grab(0); window.__ft = [];
  let l = performance.now(); const f = (n) => { window.__ft.push(n - l); l = n; S.glance.t = 0; S.rival.t = 0; S.bored = 0; if (S.phase === 'play') g.hand.target = Math.min(0.9, g.hand.target + 0.0024); requestAnimationFrame(f); }; requestAnimationFrame(f);
});
for (let i = 0; i < 4; i += 1) {
  await page.waitForTimeout(5000);
  console.log(await page.evaluate(() => { const a = window.__ft.splice(0).sort((x, y) => x - y); const g = window.__game; return `crowd ${g.S.crowd}, quality step ${g.quality.level}, middle ${a[Math.floor(a.length / 2)].toFixed(1)} ms, 95% ${a[Math.floor(a.length * 0.95)].toFixed(1)} ms, frames ${a.length}`; }));
}
console.log('errors', errors.length ? errors : 'none');
await browser.close();

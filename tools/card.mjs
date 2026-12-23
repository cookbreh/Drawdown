// Makes the shareable picture for every ending. node tools/card.mjs <tag> [dead,sold,moon]
import { writeFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';

const [tag = 'card', only = 'dead,sold,moon'] = process.argv.slice(2);
const browser = await chromium.launch({ channel: 'msedge', args: ['--enable-gpu', '--use-angle=d3d11', '--ignore-gpu-blocklist'] });
for (const kind of only.split(',')) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } }); const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => localStorage.setItem('one-more-candle', JSON.stringify({ runs: 6, best: 1500, coins: 40 })));
  await page.goto(`http://localhost:5188/${process.env.GAME_DIR || 'game'}/`);
  await page.waitForFunction(() => window.__ready, null, { timeout: 60000 }); await page.waitForTimeout(700);
  await page.evaluate(async (dir) => { const { TUNE } = await import(`/${dir}/js/sim.js`); window.__tune = TUNE; }, process.env.GAME_DIR || 'game');
  if (kind === 'moon') await page.evaluate(() => { window.__tune.moonX = 9; window.__omc.toTitle(); });
  await page.keyboard.press('Space'); await page.waitForTimeout(250);
  await page.evaluate((k) => { const s = window.__omc.sim.state; s.value = 48200; s.peak = 48200; if (k === 'dead') for (const c of s.candles) if (c.id > 0) { c.top += 9; c.bottom += 9; } }, kind);
  if (kind === 'sold') await page.keyboard.press('KeyS');
  if (kind === 'moon') await page.evaluate(() => { const { sim } = window.__omc; const t = setInterval(() => { const s = sim.state; if (s.phase !== 'run') return clearInterval(t); const c = s.candles.find((q) => q.id === s.player.candle); if (s.player.grounded && s.player.x > c.x + c.w / 2 - 0.9) { sim.press(); setTimeout(() => sim.release(), 100); } }, 10); });
  await page.waitForFunction(() => window.__omc.show.ended, null, { timeout: 25000 }); await page.waitForTimeout(3500);
  const t = await page.evaluate(async () => { const t0 = performance.now(); const c = await window.__omc.handlePicture(); return { ms: Math.round(performance.now() - t0), url: c.toDataURL('image/png'), code: window.__omc.show.result.code }; });
  const data = Buffer.from(t.url.split(',')[1], 'base64');
  await writeFile(`shots/${tag}_${kind}.png`, data);
  await page.screenshot({ path: `shots/${tag}_${kind}_after.png` });
  console.log(kind, `${t.ms} ms, ${Math.round(data.length / 1024)} KB, code ${t.code}`, errors.join(' ; '));
  await page.close();
}
await browser.close();

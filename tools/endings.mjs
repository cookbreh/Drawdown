// Every ending in real time with real keys: loss, sold before green, sold the top, death. Pictures plus the numbers behind the text.
// node tools/endings.mjs <tag> [WxH] [loss,pump,top,dead]
import { chromium } from 'playwright-core';
const [tag = 'end', size = '1280x720', only = 'loss,pump,top,dead'] = process.argv.slice(2);
const [width, height] = size.split('x').map(Number);
const browser = await chromium.launch({ channel: 'msedge', args: ['--enable-gpu', '--use-angle=d3d11', '--ignore-gpu-blocklist'] });
const one = async (kind) => {
  const page = await browser.newPage({ viewport: { width, height } }); const errors = [];
  page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.addInitScript(() => localStorage.setItem('one-more-candle', JSON.stringify({ runs: 6, best: 1500, coins: 40 })));
  await page.goto(`http://localhost:5188/${process.env.GAME_DIR || 'game'}/`); await page.waitForFunction(() => window.__ready, null, { timeout: 60000 }); await page.waitForTimeout(900);
  await page.keyboard.press('Space'); await page.waitForTimeout(200);
  await page.evaluate((k) => { const s = window.__omc.sim.state; const ahead = s.candles.filter((c) => !c.touched && c.x > s.player.x);
    s.value = k === 'loss' ? 640 : 4200; s.lev = 3; s.coinsTaken = 14; ahead.forEach((c, i) => { c.green = k === 'top' ? i > 0 : i < 3; c.type = 'solid'; });
    if (k === 'dead') for (const c of ahead) { c.top += 9; c.bottom += 9; } }, kind);
  if (kind === 'dead') { await page.waitForTimeout(700); await page.screenshot({ path: `shots/${tag}_${kind}_fall.png` }); } else { await page.waitForTimeout(60); await page.keyboard.press('KeyS'); await page.waitForTimeout(500); await page.screenshot({ path: `shots/${tag}_${kind}_sell.png` }); }
  await page.waitForFunction(() => window.__omc.show.ended, null, { timeout: 15000 }); await page.waitForTimeout(2200);
  await page.screenshot({ path: `shots/${tag}_${kind}_end.png` });
  const text = await page.evaluate(() => [...document.querySelectorAll('.end *')].filter((e) => !e.children.length && e.getClientRects().length && e.textContent.trim()).map((e) => e.textContent.trim()).join(' / ').slice(0, 420));
  await page.close(); return `${kind}: ${text}${errors.length ? `\n  ERRORS ${[...new Set(errors)].join(' ; ')}` : ''}`;
};
console.log((await Promise.all(only.split(',').map(one))).join('\n')); await browser.close();

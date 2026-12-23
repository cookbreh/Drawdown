// Every hat in the shop with its text: does it fit, does it say what the hat does? node tools/hatshop.mjs <tag> [WxH]
import { chromium } from 'playwright-core';

const [tag = 'hatshop', size = '390x844'] = process.argv.slice(2);
const [width, height] = size.split('x').map(Number);
const dir = process.env.GAME_DIR || 'game';
const browser = await chromium.launch({ channel: 'msedge', args: ['--enable-gpu', '--use-angle=d3d11', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width, height } });
const errors = []; page.on('pageerror', (e) => errors.push(e.message));
await page.addInitScript(() => localStorage.setItem('one-more-candle', JSON.stringify({ runs: 6, best: 1500, coins: 5000, owned: ['mustard', 'moon'] })));
await page.goto(`http://localhost:5188/${dir}/`);
await page.waitForFunction(() => window.__ready, null, { timeout: 60000 }); await page.waitForTimeout(600);
await page.locator('.wardrobe').click(); await page.waitForTimeout(700);
const items = page.locator('.shop button[data-id], .shop [role="radio"], .shop .item');
const n = await items.count(); console.log('items', n, errors.join(' ; '));
for (let i = 0; i < Math.min(n, 10); i++) {
  await items.nth(i).click(); await page.waitForTimeout(350);
  if (i === 2 || i === 8) await page.screenshot({ path: `shots/${tag}_${i}.png` });
  const text = await page.evaluate(() => {
    const cut = [...document.querySelectorAll('.shop *')].filter((e) => e.children.length === 0 && e.textContent.trim() && (e.scrollWidth > e.clientWidth + 1) && getComputedStyle(e).overflow !== 'visible').map((e) => e.textContent.trim());
    const all = document.querySelector('.shop').innerText.split('\n').slice(-4).join(' / ');
    return { all, cut };
  });
  console.log(i, JSON.stringify(text));
}
await browser.close();

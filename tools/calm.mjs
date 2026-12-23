// Title screen photographed after every fade has finished. GAME_DIR=versions/round-07 node tools/calm.mjs out.png [WxH] [runs]
import { chromium } from 'playwright-core';

const [out, size = '1280x720', runs = '0'] = process.argv.slice(2);
const [width, height] = size.split('x').map(Number);
const browser = await chromium.launch({ channel: 'msedge', args: ['--enable-gpu', '--use-angle=d3d11', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width, height } });
await page.goto(`http://localhost:5188/${process.env.GAME_DIR || 'game'}/`);
await page.waitForFunction(() => window.__ready, null, { timeout: 60000 });
if (+runs) await page.evaluate((n) => { const { meta, toTitle } = window.__omc; Object.assign(meta.save, { runs: n, coins: 340, best: 18400, followers: 5200 }); toTitle(); }, +runs);
await page.waitForTimeout(4500);
await page.screenshot({ path: out });
console.log('ok', out);
await browser.close();

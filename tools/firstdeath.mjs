// A real first death: a new player who only ever stands there. node tools/firstdeath.mjs out.png [WxH]
import { chromium } from 'playwright-core';

const [out, size = '390x844'] = process.argv.slice(2);
const [width, height] = size.split('x').map(Number);
const browser = await chromium.launch({ channel: 'msedge', args: ['--enable-gpu', '--use-angle=d3d11', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width, height } });
await page.goto(`http://localhost:5188/${process.env.GAME_DIR || 'game'}/`);
await page.waitForFunction(() => window.__ready, null, { timeout: 60000 }); await page.waitForTimeout(500);
await page.keyboard.press('Space');
await page.waitForFunction(() => window.__omc.sim.state.phase === 'dead', null, { timeout: 30000 });
await page.waitForTimeout(3800);
await page.screenshot({ path: out });
console.log(size, await page.evaluate(() => [document.querySelector('.end-headline').textContent, document.querySelector('.end-line').textContent]));
await browser.close();

// node tools/whale_moon.mjs [url] : wins the game with the real clock and watches whether the picture ever goes empty at the end.
import { chromium } from 'playwright-core';

const url = process.argv[2] || 'http://localhost:5188/whale/';
const args = ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'];
const browser = await chromium.launch({ channel: 'msedge', headless: true, args }).catch(() => chromium.launch({ channel: 'chrome', headless: true, args }));
const out = [];

const win = async (name, viewport) => {
  const page = await (await browser.newContext({ viewport, hasTouch: true })).newPage(); const bad = [];
  page.on('pageerror', (e) => bad.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') bad.push(m.text().slice(0, 160)); });
  await page.goto(url); await page.waitForFunction(() => window.__ready === true, null, { timeout: 40000 });
  await page.evaluate(() => {
    window.__lost = 0; document.querySelector('canvas').addEventListener('webglcontextlost', () => { window.__lost += 1; });
    const g = window.__game; g.begin(); g.S.level = 9; g.S.item = { id: 'moon', name: 'the moon', price: 100, joke: 'It is mostly dust.' }; g.S.event = null; g.S.glance.next = 999; g.S.rival.at = 999; g.grab(0);
  });
  await page.waitForTimeout(200); await page.keyboard.down('ArrowUp'); await page.waitForTimeout(3200); await page.keyboard.up('ArrowUp'); await page.keyboard.down('KeyS'); await page.waitForTimeout(300); await page.keyboard.up('KeyS');
  await page.waitForFunction(() => window.__game.mode === 'result', null, { timeout: 12000 });
  const seen = [];
  for (let i = 0; i < 9; i += 1) {
    await page.waitForTimeout(700); const file = `shots/moon_${name}_${i}.png`; await page.screenshot({ path: file });
    seen.push(await page.evaluate(() => {
      // the average brightness of the frame, read right after drawing it
      const { stage, mode } = window.__game; const c = document.querySelector('canvas'); const s = document.createElement('canvas'); s.width = 16; s.height = 16; const x = s.getContext('2d');
      return new Promise((done) => requestAnimationFrame(() => { x.drawImage(c, 0, 0, 16, 16); const d = x.getImageData(0, 0, 16, 16).data; let sum = 0; for (let k = 0; k < d.length; k += 4) sum += d[k] + d[k + 1] + d[k + 2]; done(`${mode}:${Math.round(sum / 768)}${stage ? '' : '?'}`); }));
    }));
  }
  const lost = await page.evaluate(() => window.__lost); out.push(`${name}: ${seen.join(' ')} lost ${lost} errors ${bad.length ? bad.join(' | ') : 'none'}`);
};
await win('phone', { width: 390, height: 844 }); await win('desk', { width: 1280, height: 720 });
console.log(out.join('\n')); await browser.close();

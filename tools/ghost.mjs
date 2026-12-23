// Can anything be seen behind the loading screen while the game warms up? node tools/ghost.mjs
// Takes pictures during loading and measures how much the area of the hidden end card differs from a smooth background.
import { writeFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';

const dir = process.env.GAME_DIR || 'game';
const browser = await chromium.launch({ channel: 'msedge', args: ['--enable-gpu', '--use-angle=d3d11', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1024, height: 768 } });
await page.goto(`http://localhost:5188/${dir}/`, { waitUntil: 'commit' });
const shots = [];
const t0 = Date.now();
while (Date.now() - t0 < 12000 && !(await page.evaluate(() => !!window.__ready).catch(() => false))) {
  shots.push(await page.screenshot().catch(() => null));
}
const seen = await page.evaluate(async (list) => {
  const out = [];
  for (const b64 of list) {
    const img = new Image(); img.src = `data:image/png;base64,${b64}`; await img.decode();
    const c = Object.assign(document.createElement('canvas'), { width: 1024, height: 768 }); const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 0, 0);
    // Sharpest step between neighbours in the card area, below the logo and the loading text.
    const { data } = g.getImageData(40, 420, 420, 320); let edge = 0;
    for (let y = 0; y < 320; y++) for (let x = 2; x < 420; x++) { const i = (y * 420 + x) * 4; for (let k = 0; k < 3; k++) edge = Math.max(edge, Math.abs(data[i + k] - data[i + k - 8])); }
    out.push(edge);
  }
  return out;
}, shots.filter(Boolean).map((b) => b.toString('base64')));
console.log(dir, 'sharpest step (0-255) per picture:', seen.join(' '));
if (shots.length > 2) await writeFile('shots/ghost_last.png', shots[shots.length - 2]);
await browser.close();

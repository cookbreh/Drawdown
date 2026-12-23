// Where does the loading time go? Prints network, long tasks and time to ready.
import { chromium } from 'playwright-core';
const browser = await chromium.launch({ channel: 'msedge', args: ['--enable-gpu', '--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = []; page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
await page.addInitScript(() => {
  window.__long = [];
  new PerformanceObserver((l) => l.getEntries().forEach((e) => window.__long.push([Math.round(e.startTime), Math.round(e.duration)]))).observe({ entryTypes: ['longtask'] });
});
const t0 = Date.now();
await page.goto(`http://localhost:5188/${process.argv[2] || 'game'}/`);
await page.waitForFunction(() => window.__ready, null, { timeout: 40000 });
const ready = Date.now() - t0;
const out = await page.evaluate(() => ({ long: window.__long.sort((a, b) => b[1] - a[1]).slice(0, 8),
  marks: performance.getEntriesByType('mark').map((m) => [m.name, Math.round(m.startTime)]),
  net: performance.getEntriesByType('resource').map((r) => [r.name.split('/').slice(-1)[0], Math.round(r.startTime), Math.round(r.responseEnd)]).sort((a, b) => b[2] - a[2]).slice(0, 8),
  hats: [...(window.__omc?.outfit?.hats?.keys() || [])] }));
console.log(JSON.stringify({ ready, ...out, errors }, null, 0));
await browser.close();

// What does the whole browser do in the first 0.5 s of a run? node tools/trace.mjs [folder]
import { chromium } from 'playwright-core';
const browser = await chromium.launch({ channel: 'msedge', args: ['--enable-gpu', '--use-angle=d3d11', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
await page.goto(`http://localhost:5188/${process.argv[2] || 'game'}/`);
await page.waitForFunction(() => window.__ready, null, { timeout: 30000 });
await page.waitForTimeout(1500);
await browser.startTracing(page, { categories: ['gpu', 'cc', 'viz', 'blink', 'devtools.timeline', 'disabled-by-default-gpu.service', 'toplevel', 'gpu.angle', 'blink.user_timing'] });
await page.evaluate(() => performance.mark('run-start')); await page.keyboard.press('Space'); await page.waitForTimeout(700);
const { traceEvents: ev } = JSON.parse((await browser.stopTracing()).toString());
await browser.close();
const t0 = ev.find((e) => e.name === 'run-start').ts;
const names = new Map(ev.filter((e) => e.name === 'thread_name').map((e) => [`${e.pid}:${e.tid}`, e.args.name]));
const total = new Map();
for (const e of ev) if (e.ph === 'X' && e.dur > 12000 && e.ts > t0 - 5000 && e.ts < t0 + 600000) {
  const k = `${names.get(`${e.pid}:${e.tid}`)} | ${e.name} ${e.args?.data?.url?.split('/').pop() || e.args?.data?.functionName || ''}`;
  const v = total.get(k) || { n: 0, ms: 0, max: 0, at: [] }; v.n++; v.ms += e.dur / 1000; v.max = Math.max(v.max, e.dur / 1000); v.at.push(Math.round((e.ts - t0) / 1000)); total.set(k, v);
}
for (const [k, v] of [...total].sort((a, b) => b[1].max - a[1].max).slice(0, 26)) console.log(`${Math.round(v.max)}ms max, ${v.n}x, at ${v.at.slice(0, 5).join(',')}  ${k}`);

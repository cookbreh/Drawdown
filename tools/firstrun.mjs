// The first run of a new player, driven by a bot, with a picture whenever a banner or hint changes. node tools/firstrun.mjs <tag> [WxH]
import { chromium } from 'playwright-core';

const [tag = 'first', size = '390x844'] = process.argv.slice(2);
const [width, height] = size.split('x').map(Number);
const browser = await chromium.launch({ channel: 'msedge', args: ['--enable-gpu', '--use-angle=d3d11', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width, height } });
const errors = []; page.on('pageerror', (e) => errors.push(e.message));
await page.goto(`http://localhost:5188/${process.env.GAME_DIR || 'game'}/`);
await page.waitForFunction(() => window.__ready, null, { timeout: 60000 }); await page.waitForTimeout(600);
await page.evaluate(() => {
  const { sim } = window.__omc; let up = 0;
  window.__said = [];
  const { hud } = window.__omc;
  if (hud) for (const k of ['banner', 'hint']) { const old = hud[k]; hud[k] = (d) => { if (d) window.__said.push([+sim.state.t.toFixed(1), k, d.title || d.text, d.sub || '']); return old(d); }; }
  setInterval(() => {
    const s = sim.state; const p = s.player; if (s.phase !== 'run') return;
    if (up && performance.now() > up) { sim.release(); up = 0; }
    const c = s.candles.find((q) => q.id === p.candle); const next = s.candles.find((q) => q.id > p.candle);
    if (!c || !next || up) return;
    if (p.grounded && p.x > c.x + c.w / 2 - 0.75) { sim.press(); up = performance.now() + (next.top - c.top > 1.2 || !next.green ? 230 : 70); }
    else if (!p.grounded && !next.green && p.vy < -2 && Math.abs(next.x - p.x) < 1.6) { sim.press(); up = performance.now() + 160; }
  }, 8);
});
await page.keyboard.press('Space');
let seen = 0;
for (let i = 0; i < 60; i++) {
  await page.waitForTimeout(250);
  const { n, phase, said } = await page.evaluate(() => ({ n: window.__said.length, phase: window.__omc.sim.state.phase, said: window.__said }));
  if (n > seen) { const from = seen; seen = n; await page.waitForTimeout(350); await page.screenshot({ path: `shots/${tag}_${String(n).padStart(2, '0')}.png` }); console.log(JSON.stringify(said.slice(from))); }
  if (phase !== 'run') break;
}
console.log('errors', errors.join(' ; ') || 'none');
await browser.close();

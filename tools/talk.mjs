// How much does the game talk? A returning player (bot) plays for a minute. node tools/talk.mjs [folder...] (45 s of run time each)
import { chromium } from 'playwright-core';

const dirs = process.argv.slice(2).length ? process.argv.slice(2) : ['game'];
await Promise.all(dirs.map(async (dir) => {
  const browser = await chromium.launch({ channel: 'msedge', args: ['--enable-gpu', '--use-angle=d3d11', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 800, height: 500 } });
  await page.goto(`http://localhost:5188/${dir}/`);
  await page.waitForFunction(() => window.__ready, null, { timeout: 60000 });
  await page.evaluate(() => {
    const { sim, hud, meta } = window.__omc; meta.save.runs = 10; meta.save.best = 5000; let up = 0; let last = performance.now();
    window.__talk = { sec: 0, runs: 0, lines: [] };
    const old = hud.banner; hud.banner = (d) => { window.__talk.lines.push(`${d.title} / ${d.sub}`); return old(d); };
    setInterval(() => {
      const now = performance.now(); const s = sim.state; const p = s.player;
      if (s.phase === 'run') window.__talk.sec += (now - last) / 1000; last = now;
      if (s.phase !== 'run') { if (now > (window.__again || 0)) { window.__again = now + 1500; window.__talk.runs++; window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', key: ' ' })); window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Space', key: ' ' })); } return; }
      if (up && now > up) { sim.release(); up = 0; }
      const c = s.candles.find((q) => q.id === p.candle); const next = s.candles.find((q) => q.id > p.candle);
      if (!c || !next || up) return;
      if (p.grounded && p.x > c.x + c.w / 2 - 0.75) { sim.press(); up = now + (next.top - c.top > 1.2 || !next.green ? 230 : 70); }
      else if (!p.grounded && !next.green && p.vy < -2 && Math.abs(next.x - p.x) < 1.6) { sim.press(); up = now + 160; }
    }, 8);
  });
  await page.waitForFunction(() => window.__talk.sec > 45, null, { timeout: 100000 }).catch(() => {});
  const t = await page.evaluate(() => window.__talk);
  const same = t.lines.length - new Set(t.lines).size;
  console.log(`${dir}: ${t.lines.length} messages in ${t.sec.toFixed(0)} s of running (${t.runs} runs), one every ${(t.sec / Math.max(1, t.lines.length)).toFixed(1)} s, ${same} repeated word for word`);
  await browser.close();
}));

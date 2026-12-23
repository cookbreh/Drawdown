// How does it run on a slower device? Phone size and pixel density, processor slowed down 1x, 4x, 6x. Real time, one after another.
import { chromium } from 'playwright-core';
const dirs = process.argv.slice(2).length ? process.argv.slice(2) : ['game'];
for (const dir of dirs) for (const rate of [4, 6]) {
  const browser = await chromium.launch({ channel: 'msedge', args: ['--enable-gpu', '--use-angle=d3d11', '--ignore-gpu-blocklist'] });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
  const page = await context.newPage(); const cdp = await context.newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate });
  await page.goto(`http://localhost:5188/${dir}/`); await page.waitForFunction(() => window.__ready, null, { timeout: 60000 });
  const ready = await page.evaluate(() => Math.round(performance.now())); await page.waitForTimeout(800);
  await page.locator('.start').tap();
  const out = await page.evaluate(() => new Promise((done) => {
    const { sim, quality } = window.__omc; const g = []; let last = performance.now(); const t0 = last;
    const loop = (now) => {
      g.push(now - last); last = now; const s = sim.state; const c = s.candles.find((k) => k.id === s.player.candle);
      if (s.phase === 'run' && s.player.grounded && c && s.player.x > c.x + c.w / 2 - 0.8) { sim.press(); setTimeout(() => sim.release(), 140); }
      if (now - t0 < 7000) return requestAnimationFrame(loop);
      g.sort((a, b) => a - b); const q = (k) => Math.round(g[Math.floor(g.length * k)]);
      return done({ fps: Math.round(g.length / 7), ms50: q(0.5), ms95: q(0.95), ms99: q(0.99), quality: quality.level ?? quality, t: +s.t.toFixed(1), dpr: window.__stage.renderer.getPixelRatio() });
    };
    requestAnimationFrame(loop);
  }));
  console.log(`${dir.padEnd(18)} cpu ${rate}x slower`, JSON.stringify({ ready, ...out })); await browser.close();
}

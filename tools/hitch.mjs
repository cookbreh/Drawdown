// Stutter in the first seconds of real play: node tools/hitch.mjs [folder...] (alternates, 2 rounds, ~45 s for two folders)
import { chromium } from 'playwright-core';
// `--without hud,fx,world,candles,audio` switches one part off per run to find the culprit.
const at = process.argv.indexOf('--without');
const without = at < 0 ? [''] : process.argv[at + 1].split(',');
const named = process.argv.slice(2, at < 0 ? undefined : at);
const dirs = named.length ? named : ['game'];
const OFF = {
  hud: () => { document.querySelector('#hud, .hud').style.display = 'none'; }, fx: () => { window.__omc.fx.group.visible = false; },
  candles: () => { window.__omc.candles.group.visible = false; }, audio: () => { for (const k of ['startMusic', 'unlock', 'ui']) window.__audio && (window.__audio[k] = () => {}); },
  hero: () => { window.__omc.hero.group.visible = false; }, shadow: () => { window.__stage.renderer.shadowMap.enabled = false; }, none: () => {},
};
for (let round = 0; round < (at < 0 ? 2 : 1); round++) for (const dir of dirs) for (const off of without) {
  const browser = await chromium.launch({ channel: 'msedge', args: ['--enable-gpu', '--use-angle=d3d11', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.goto(`http://localhost:5188/${dir}/`);
  await page.waitForFunction(() => window.__ready, null, { timeout: 30000 });
  const ready = await page.evaluate(() => Math.round(performance.now()));
  if (off) { await page.evaluate(OFF[off]); await page.evaluate(() => { window.__short = true; }); }
  const out = await page.evaluate(() => new Promise((resolve) => {
    const { sim } = window.__omc; const gaps = []; let last = performance.now(); const t0 = last; let started = false; const when = [];
    const loop = (now) => {
      const ms = Math.round(now - last); gaps.push(ms); if (ms > 45) when.push(`${ms}ms@${((now - t0) / 1000).toFixed(2)}s${started ? ` run ${sim.state.t.toFixed(1)}` : ''}`); last = now;
      const s = sim.state;
      if (!started && now - t0 > 1500) { started = true; dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', bubbles: true, cancelable: true })); dispatchEvent(new KeyboardEvent('keyup', { code: 'Space' })); }
      // Simple real-time player: jump near the edge of each candle.
      const c = s.candles.find((k) => k.id === s.player.candle);
      if (s.phase === 'run' && s.player.grounded && c && s.player.x > c.x + c.w / 2 - 0.55) { sim.press(); setTimeout(() => sim.release(), 150); }
      if (now - t0 < (window.__short ? 2600 : 6000)) return requestAnimationFrame(loop);
      const g = gaps.slice(2).sort((a, b) => b - a);
      return resolve({ frames: g.length, worst: g.slice(0, 6), over50: g.filter((x) => x > 50).length, median: g[g.length >> 1], when, phase: s.phase, t: +s.t.toFixed(1) });
    };
    requestAnimationFrame(loop);
  }));
  console.log((off ? `no ${off}` : dir).padEnd(14), JSON.stringify({ ready, ...out }));
  await browser.close();
}

// What does the graphics card still have to prepare during a run? Plays 4x faster through all zones without dying; lists new shaders and slow frames.
// node tools/late.mjs [folder]
import { chromium } from 'playwright-core';
const browser = await chromium.launch({ channel: 'msedge', args: ['--enable-gpu', '--use-angle=d3d11', '--ignore-gpu-blocklist'] });
for (const dir of process.argv.slice(2).length ? process.argv.slice(2) : ['game']) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.goto(`http://localhost:5188/${dir}/`); await page.waitForFunction(() => window.__ready, null, { timeout: 40000 });
  const ready = await page.evaluate(() => Math.round(performance.now())); await page.waitForTimeout(900); await page.keyboard.press('Space');
  const out = await page.evaluate(() => new Promise((done) => {
    const { sim } = window.__omc; const { renderer } = window.__stage; const names = () => renderer.info.programs.map((p) => `${p.name}#${p.id}`);
    const before = new Set(names()); const first = { programs: before.size, textures: renderer.info.memory.textures }; const late = []; const slow = []; let last = performance.now(); const t0 = last;
    const loop = (now) => {
      const s = sim.state; if (now - last > 40) slow.push(`${Math.round(now - last)}ms@x${Math.round(s.player.x)}`); last = now;
      for (const n of names()) if (!before.has(n)) { before.add(n); late.push(`${n}@x${Math.round(s.player.x)}`); }
      if (s.phase !== 'run' || now - t0 > 24000) return done({ first, end: { programs: before.size, textures: renderer.info.memory.textures }, x: Math.round(s.player.x), phase: s.phase, late, slow });
      for (let i = 0; i < 6; i++) { const c = s.candles.find((k) => k.id === s.player.candle); s.shield = true; s.seaY = Math.min(s.seaY, s.player.y - 6);
        if (s.player.grounded && c && s.player.x > c.x + c.w / 2 - 0.8) sim.press(); else if (s.player.vy < 9) sim.release(); sim.step(1 / 120); }
      return requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  }));
  console.log(dir, 'ready', ready, JSON.stringify(out)); await page.close();
}
await browser.close();

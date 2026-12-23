// Draws every frame of bot runs at a small size and reports dark or broken frames.
// node tools/blackscan.mjs [--sec 30] [--seeds 1,2,3] [--unguarded]
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';
const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(`--${k}`); return i < 0 ? d : argv[i + 1]; };
const seeds = opt('seeds', '1,2,3').split(',').map(Number); const sec = +opt('sec', 30);
const driver = await readFile(new URL('pagebot.js', import.meta.url), 'utf8');
const browser = await chromium.launch({ channel: 'msedge', headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const scan = async (seed) => {
  const page = await browser.newPage({ viewport: { width: 384, height: 216 } });
  const errors = []; page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 200)));
  await page.goto(`http://localhost:5188/${process.env.GAME_DIR || 'game'}/`);
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 30000 });
  await page.evaluate(driver);
  const r = await page.evaluate(({ seed, sec, unguarded }) => {
    const o = window.__omc; const d = window.__drive; const { sim, stage } = o;
    if (unguarded) for (const m of [stage.bloom.materialHighPassFilter, stage.final.material]) { m.fragmentShader = m.fragmentShader.replace('if (any(isnan(c)) || any(isinf(c))) return vec3(0.0);', '').replace('return clamp(c, vec3(0.0), vec3(48.0));', 'return c;'); m.needsUpdate = true; }
    d.restart(seed); dispatchEvent(new KeyboardEvent('keydown', { code: 'Space' }));
    const g = stage.renderer.getContext(); const w = g.drawingBufferWidth; const h = g.drawingBufferHeight;
    const buf = new Uint8Array(w * h * 4); const dark = []; const light = []; let frames = 0; const t0 = performance.now();
    for (let i = 0; i < sec * 60 && performance.now() - t0 < 40000; i++) {
      d.bot(1 / 60); o.tick(1 / 60);
      if (o.show.ended) { d.restart(seed + i); dispatchEvent(new KeyboardEvent('keydown', { code: 'Space' })); o.show.ended = false; }
      g.readPixels(0, 0, w, h, g.RGBA, g.UNSIGNED_BYTE, buf);
      let sum = 0; for (let k = 0; k < buf.length; k += 64) sum += buf[k] + buf[k + 1] + buf[k + 2];
      const v = sum / (buf.length / 64) / 3; const avg = light.length ? light.reduce((a, b) => a + b) / light.length : v;
      if (v < avg * 0.45) dark.push({ frame: i, light: +v.toFixed(1), avg: +avg.toFixed(1), phase: sim.state.phase });
      light.push(v); if (light.length > 20) light.shift(); frames++;
    }
    return { frames, dark: dark.length, first: dark.slice(0, 5) };
  }, { seed, sec, unguarded: argv.includes('--unguarded') });
  await page.close();
  return { seed, ...r, ...(errors.length && { errors: [...new Set(errors)] }) };
};
for (const r of await Promise.all(seeds.map(scan))) console.log(JSON.stringify(r));
await browser.close();

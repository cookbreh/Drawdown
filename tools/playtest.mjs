// Plays the real game in a browser with real key events and saves pictures of key moments.
// node tools/playtest.mjs [--size 1280x720] [--sec 25] [--sell 20] [--tag name] [--seed 5]
import { chromium } from 'playwright-core';

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(`--${k}`); return i < 0 ? d : argv[i + 1]; };
const [width, height] = opt('size', '1280x720').split('x').map(Number);
const sec = +opt('sec', 25); const sellAt = +opt('sell', 0); const tag = opt('tag', 'play');
const args = ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'];
const browser = await chromium.launch({ channel: 'msedge', headless: true, args });
const page = await browser.newPage({ viewport: { width, height } });
const errors = [];
page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(`pageerror: ${e.stack?.slice(0, 400)}`));
const t0 = Date.now();
await page.goto(`http://localhost:5188/${process.env.GAME_DIR || 'game'}/`);
await page.waitForFunction(() => window.__ready === true, null, { timeout: 25000 }).catch(() => errors.push('never ready'));
const loadMs = Date.now() - t0;
await page.waitForTimeout(700);
await page.screenshot({ path: `shots/${tag}_title.png` });

await page.evaluate((seed) => {
  const { sim } = window.__omc;
  if (seed) { const { reset } = sim; let used = false; sim.reset = (s) => reset(s); if (!used) { used = true; reset(seed); } }
  const key = (type) => dispatchEvent(new KeyboardEvent(type, { code: 'Space', key: ' ', bubbles: true, cancelable: true }));
  const log = window.__bot = { frames: [], events: {}, deaths: 0 };
  let plan = null; let up = 0; let again = null; let last = performance.now();
  const loop = (now) => {
    requestAnimationFrame(loop);
    log.frames.push(now - last); last = now;
    const s = sim.state; const p = s.player;
    if (s.phase !== 'run' || window.__stopBot) return;
    if (up && now > up) { key('keyup'); up = 0; }
    if (p.grounded && plan?.id !== p.candle) {
      const i = s.candles.findIndex((c) => c.id === p.candle);
      const [c, n, m] = [s.candles[i], s.candles[i + 1], s.candles[i + 2]];
      const skip = !n.green && m.green && m.top - c.top < 3;
      plan = { id: p.candle, x: c.rugT >= 0 ? p.x + 0.4 : c.x + c.w / 2 - (skip ? 0.45 : 0.95), hold: skip || n.top - c.top > 1.1 ? 300 : 150, target: skip ? m : n, skip };
    }
    if (p.grounded && plan && p.x >= plan.x) { key('keydown'); up = now + plan.hold / s.tempo; again = plan.skip ? 'apex' : 'rescue'; }
    else if (!p.grounded && again && ((again === 'apex' && p.vy < 1.5) || (again === 'rescue' && p.vy < -6 && p.y < plan.target.top + 0.4 && p.x < plan.target.x - plan.target.w / 2))) {
      key('keyup'); key('keydown'); up = now + 180; again = null;
    }
  };
  requestAnimationFrame(loop);
}, +opt('seed', 0));

await page.keyboard.press('Space');
const seen = []; const start = Date.now(); let sold = false; let n = 0;
while ((Date.now() - start) / 1000 < sec) {
  await page.waitForTimeout(sold ? 700 : 1500);
  const s = await page.evaluate(() => {
    const { sim, show } = window.__omc; const s = sim.state;
    return { phase: s.phase, t: +s.t.toFixed(1), value: Math.round(s.value), lev: s.lev, margin: +s.margin.toFixed(2), x: +s.player.x.toFixed(0), y: +s.player.y.toFixed(1), ended: show.ended };
  });
  seen.push(s);
  await page.screenshot({ path: `shots/${tag}_${String(n++).padStart(2, '0')}.png` });
  if (sellAt && !sold && s.phase === 'run' && s.t >= sellAt) { await page.keyboard.press('KeyS'); sold = true; }
  if (s.ended) break;
}
const perf = await page.evaluate(() => {
  const f = window.__bot.frames.slice(30).sort((a, b) => a - b); const q = (k) => +f[Math.floor(f.length * k)]?.toFixed(1);
  const r = window.__stage.renderer.info; const { quality } = window.__omc;
  return { ms50: q(0.5), ms95: q(0.95), ms99: q(0.99), calls: r.render.calls, tris: r.render.triangles, geometries: r.memory.geometries, textures: r.memory.textures, quality: quality.level };
});
console.log(JSON.stringify({ loadMs, perf, errors: [...new Set(errors)].slice(0, 12) }));
for (const s of seen) console.log(JSON.stringify(s));
await browser.close();

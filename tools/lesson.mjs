// Plays the very first run the way a careful beginner would: reads the hint, reacts 0.5 s after time slows down, does what it says.
// node tools/lesson.mjs [desktop|phone]
import { chromium } from 'playwright-core';
const phone = process.argv[2] === 'phone';
const browser = await chromium.launch({ channel: 'msedge', args: ['--enable-gpu', '--use-angle=d3d11', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 720 } });
await page.goto(`http://localhost:5188/${process.env.GAME_DIR || 'game'}/`); await page.waitForFunction(() => window.__ready, null, { timeout: 40000 });
await page.waitForTimeout(800); await page.keyboard.press('Space');
const out = await page.evaluate((tag) => new Promise((done) => {
  const { sim, show } = window.__omc; const log = []; let busy = false; const t0 = performance.now();
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const tap = async (ms) => { sim.press(); await wait(ms); sim.release(); };
  const act = async () => {
    const s = sim.state; const p = s.player; const id = p.candle; const c = s.candles.find((k) => k.id === id);
    if (busy || s.phase !== 'run') return;
    if (show.slow < 0.1 && show.lessonT > 0) {
      busy = true; await wait(500); log.push(`${id} ${p.mode} y${p.y.toFixed(1)}`);
      await tap(id === 2 ? 350 : 90); await wait(60); busy = false; return;
    }
    if (![0, 2, 4].includes(id) && p.grounded && c && p.x > c.x + c.w / 2 - 0.9) { busy = true; await tap(90); busy = false; }
  };
  const seen = new Set();
  const loop = () => { act(); const s = sim.state; if (s.player.grounded && !seen.has(s.player.candle)) { seen.add(s.player.candle); log.push(`landed ${s.player.candle}${s.player.onRed ? ' RED' : ''}`); }
    if (s.player.candle >= 8 || s.phase !== 'run' || performance.now() - t0 > 25000) return done({ log, phase: s.phase, shield: s.shield, sec: ((performance.now() - t0) / 1000).toFixed(1), value: Math.round(s.value) });
    return requestAnimationFrame(loop); };
  loop();
}), phone);
console.log(JSON.stringify(out)); await browser.close();

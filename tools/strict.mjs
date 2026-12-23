// Loads the game under the publishing rules (strict CSP, storage that throws) and lists everything that gets blocked.
import { chromium } from 'playwright-core';
const CSP = ["default-src 'none'", "script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net", "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src https://fonts.gstatic.com data:", "img-src 'self' data: blob:", "media-src 'self' data: blob:", "connect-src 'self'", "worker-src 'self' blob:"].join('; ');
const browser = await chromium.launch({ channel: 'msedge', args: ['--enable-gpu', '--use-angle=d3d11', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
const notes = [];
page.on('pageerror', (e) => notes.push(`pageerror ${e.message}`));
page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) notes.push(`${m.type()} ${m.text().slice(0, 260)}`); });
await page.addInitScript(() => { Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('blocked', 'SecurityError'); } }); });
await page.route('**/game/', async (r) => { const res = await r.fetch(); await r.fulfill({ response: res, headers: { ...res.headers(), 'content-security-policy': CSP } }); });
await page.goto(`http://localhost:5188/${process.env.GAME_DIR || 'game'}/`);
const ok = await page.waitForFunction(() => window.__ready, null, { timeout: 30000 }).then(() => true, () => false);
await page.waitForTimeout(600); await page.keyboard.press('Space'); await page.waitForTimeout(2500);
const state = await page.evaluate(() => { const s = window.__omc?.sim.state; return s && { phase: s.phase, t: +s.t.toFixed(1), value: Math.round(s.value) }; });
await page.screenshot({ path: 'shots/strict.png' });
console.log(JSON.stringify({ ready: ok, state })); for (const n of new Set(notes)) console.log('-', n);
await browser.close();

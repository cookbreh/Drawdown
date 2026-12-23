// Every hat in the real game, as one contact sheet: node tools/wardrobe.mjs [shop|run|jump]
import { chromium } from 'playwright-core';
import { readFile } from 'node:fs/promises';
const view = process.argv[2] || 'shop';
const driver = await readFile(new URL('pagebot.js', import.meta.url), 'utf8');
const browser = await chromium.launch({ channel: 'msedge', args: ['--enable-gpu', '--use-angle=d3d11', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = []; page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
await page.goto('http://localhost:5188/'+(process.env.GAME_DIR||'game')+'/?check');
await page.waitForFunction(() => window.__ready, null, { timeout: 30000 });
await page.evaluate(driver);
const url = await page.evaluate(async (v) => {
  const o = window.__omc; const d = window.__drive; const { hud } = o;
  const [cw, ch] = [320, 320]; const sheet = document.createElement('canvas'); sheet.width = cw * 5; sheet.height = ch * 2; const g = sheet.getContext('2d');
  if (v !== 'shop') { d.restart(5); dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', bubbles: true })); d.go(v === 'jump' ? 4 : 6); if (v === 'jump') d.go(3, { until: (s) => !s.player.grounded && Math.abs(s.player.vy) < 2 }); }
  const src = o.stage.renderer.domElement; const colors = o.meta.shop().filter((k) => k.kind === 'hoodie').map((k) => k.color);
  let i = 0;
  for (const id of o.outfit.hats.keys()) {
    o.outfit.wear(id, colors[i % colors.length]);
    if (v === 'shop') { if (i === 0) { hud.showShop ? o.handleShop() : 0; } d.go(0.35, { useBot: false, draw: 0.1 }); } else { o.outfit.update(0.016, 6); o.stage.render(0.016); }
    // Crop around his head, wherever the camera puts it.
    const p = o.hero.head.getWorldPosition(o.stage.camera.position.clone()).project(o.stage.camera);
    const [x, y] = [(p.x * 0.5 + 0.5) * src.width, (0.5 - p.y * 0.5) * src.height]; const size = v === 'shop' ? src.height * 0.95 : src.height * 0.42;
    g.drawImage(src, x - size / 2, y - size * 0.48, size, size, (i % 5) * cw, (i / 5 | 0) * ch, cw, ch);
    g.fillStyle = '#fff'; g.font = '700 20px sans-serif'; g.fillText(id, (i % 5) * cw + 10, (i / 5 | 0) * ch + 26); i++;
  }
  return sheet.toDataURL('image/png');
}, view).catch((e) => { errors.push(e.message); return ''; });
if (url) await (await import('node:fs/promises')).writeFile(`shots/wardrobe_${view}.png`, Buffer.from(url.split(',')[1], 'base64'));
console.log(view, JSON.stringify([...new Set(errors)]));
await browser.close();

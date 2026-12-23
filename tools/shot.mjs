// node tools/shot.mjs dev/page.html shots/out.png [--sizes 1280x720,390x844] [--wait 800] [--eval "js"] [--dpr 1]
// Sizes are captured in parallel; the 2nd and later files get a -WxH suffix. Bad pages fail fast.
import { chromium } from 'playwright-core';

const [rawPath, out, ...rest] = process.argv.slice(2);
const opt = (k, d) => { const i = rest.indexOf(`--${k}`); return i < 0 ? d : rest[i + 1]; };
// Git Bash rewrites a leading "/dev/x" to "C:/Program Files/Git/dev/x"; undo that.
const path = rawPath.replace(/^[A-Za-z]:.*?\/Git\//, '').replace(/^\//, '');
const sizes = opt('sizes', '1280x720').split(',').map((s) => s.split('x').map(Number));
const args = ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'];

const open = async () => {
  for (const channel of ['msedge', 'chrome']) {
    try { return await chromium.launch({ channel, headless: true, args }); } catch { /* try the next browser */ }
  }
  throw new Error('no Edge or Chrome found');
};

const shoot = async (browser, [width, height], i) => {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: +opt('dpr', 1) });
  const errors = [];
  let crashed;
  const failed = new Promise((r) => { crashed = r; });
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) errors.push(`${m.type()}: ${m.text()}`); });
  page.on('pageerror', (e) => { errors.push(`pageerror: ${e.message}`); crashed('pageerror'); });
  page.on('requestfailed', (r) => errors.push(`failed: ${r.url()}`));
  const res = await page.goto(`http://localhost:5188/${path}`);
  if (!res.ok()) return { path, status: res.status(), errors };
  const ready = page.waitForFunction(() => window.__ready === true, null, { timeout: +opt('timeout', 15000) }).then(() => 'ready', () => 'timeout');
  const how = await Promise.race([ready, failed]);
  if (how !== 'ready') errors.push(`page not ready: ${how}`);
  const result = opt('eval') ? await page.evaluate(opt('eval')).catch((e) => `eval failed: ${e.message}`) : undefined;
  await page.waitForTimeout(+opt('wait', 800));
  const file = i ? out.replace(/\.png$/, `-${width}x${height}.png`) : out;
  await page.screenshot({ path: file });
  const info = await page.evaluate(() => {
    const r = window.__stage?.renderer;
    if (!r) return null;
    const g = r.getContext(); const e = g.getExtension('WEBGL_debug_renderer_info');
    return { calls: r.info.render.calls, tris: r.info.render.triangles, gpu: e && g.getParameter(e.UNMASKED_RENDERER_WEBGL) };
  });
  return { file, eval: result, info, errors: [...new Set(errors)].slice(0, 20) };
};

const browser = await open();
try { console.log(JSON.stringify(await Promise.all(sizes.map((s, i) => shoot(browser, s, i))), null, 1)); }
finally { await browser.close(); }

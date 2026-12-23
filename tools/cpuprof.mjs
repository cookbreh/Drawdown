// Who blocks the page? Groups the time inside every freeze over 50 ms by function. node tools/cpuprof.mjs [folder]
import { chromium } from 'playwright-core';
const dir = process.argv[2] || 'game';
const browser = await chromium.launch({ channel: 'msedge', args: ['--enable-gpu', '--use-angle=d3d11', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const cdp = await page.context().newCDPSession(page);
await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 500 }); await cdp.send('Profiler.start');
await page.goto(`http://localhost:5188/${dir}/`);
await page.waitForFunction(() => window.__ready, null, { timeout: 40000 });
const ready = await page.evaluate(() => Math.round(performance.now()));
await page.waitForTimeout(400);
await page.keyboard.press('Space'); await page.waitForTimeout(4500);
const { profile } = await cdp.send('Profiler.stop');
await browser.close();
const nodes = new Map(profile.nodes.map((n) => [n.id, n])); const parent = new Map();
for (const n of profile.nodes) for (const c of n.children || []) parent.set(c, n.id);
const name = (n) => `${n.callFrame.functionName || '(anon)'}@${n.callFrame.url.split('/').pop().split('?')[0]}:${n.callFrame.lineNumber + 1}`;
const t0 = profile.startTime; let t = t0; let run = null; const freezes = [];
profile.samples.forEach((id, i) => {
  t += profile.timeDeltas[i]; const n = nodes.get(id); const idle = ['(idle)', '(program)'].includes(n.callFrame.functionName) && n.callFrame.functionName === '(idle)';
  if (idle) { if (run && t - run.start > 50000) freezes.push(run); run = null; return; }
  run ||= { start: t, self: new Map(), incl: new Map() }; run.end = t;
  const d = profile.timeDeltas[i]; run.self.set(name(n), (run.self.get(name(n)) || 0) + d);
  const seen = new Set(); for (let k = id; k; k = parent.get(k)) { const nm = name(nodes.get(k)); if (!seen.has(nm)) { seen.add(nm); run.incl.set(nm, (run.incl.get(nm) || 0) + d); } }
});
const top = (m, k) => [...m].sort((a, b) => b[1] - a[1]).slice(0, k).map(([n, v]) => `${n} ${Math.round(v / 1000)}`).join(' | ');
console.log(`ready ${ready} ms (slower while profiling)`);
for (const f of freezes.sort((a, b) => (b.end - b.start) - (a.end - a.start)).slice(0, 7)) {
  const own = new Map([...f.incl].filter(([n]) => /@(main|world|candles|fx|whale|degen|hud|stage|audio|outfit|sim)\.js/.test(n)));
  console.log(`\n@${Math.round((f.start - t0) / 1000)} ms, ${Math.round((f.end - f.start) / 1000)} ms\n  ours: ${top(own, 6)}\n  self: ${top(f.self, 5)}`);
}

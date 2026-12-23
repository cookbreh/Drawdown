// Jump straight to game moments and photograph them, several pages in parallel.
// node tools/scenes.mjs tag [--only a,b] [--size 1280x720] [--seed 5] [--list]
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';

const [tag = 'scene', ...rest] = process.argv.slice(2);
const opt = (k, d) => { const i = rest.indexOf(`--${k}`); return i < 0 ? d : rest[i + 1]; };
const seed = +opt('seed', 5);
const run = (sec, extra = '') => `const o=__omc,d=__drive;d.restart(${seed});__start();d.go(${sec},{draw:.6});${extra}`;
// Shortens the trip for this page only, so a bot gets to every zone. 4 = the landing.
const trip = (zone, after) => `(async()=>{const {TUNE}=await import('/${process.env.GAME_DIR || 'game'}/js/sim.js');const d=__drive;const far=TUNE.moonX;TUNE.moonX=${zone === 4 ? 70 : 150};
  for(let k=0;k<12;k++){__omc.toTitle();await new Promise((r)=>setTimeout(r,60));d.restart(${seed}+k);__start();d.go(30,{until:(s)=>s.phase!=='run'||(${zone}<4&&s.zone>=${zone}),draw:0});
    if(${zone}===4?__omc.sim.state.phase==='moon':__omc.sim.state.phase==='run')break;}
  d.go(${after},{useBot:${zone < 4},draw:3});TUNE.moonX=far})()`;
const scenes = {
  title: 'const d=__drive;d.go(1.2,{useBot:false})',
  early: run(2.4), mid: run(9), late: run(24), far: run(45),
  jump: run(4, 'd.go(3,{until:(s)=>!s.player.grounded&&s.player.vy<2&&s.player.vy>-2})'),
  red: run(4, 'd.go(20,{until:(s)=>s.player.onRed&&s.player.sinceLand>.18,draw:20})'),
  whale: run(10, "o.sim.state.t=10;__event('whale',{dir:'sell'});d.go(1.9,{draw:2})"),
  sold: run(8, 'o.sim.sell();d.go(1.1,{useBot:false,draw:1.1})'),
  soldPump: run(8, 'o.sim.sell();o.tick(.016);o.show.after="pump";d.go(2.9,{useBot:false,draw:3})'),
  soldEnd: run(8, 'o.sim.sell();o.tick(.016);o.show.after="pump";d.go(4.4,{useBot:false,draw:3})'),
  soldDump: run(8, 'o.sim.sell();o.tick(.016);o.show.after="dump";d.go(4.4,{useBot:false,draw:3})'),
  dead: run(8, "d.go(6,{useBot:false,until:(s,w)=>s.phase==='dead'&&w.phaseT>.35,draw:6})"),
  deadEnd: run(8, "d.go(9,{useBot:false,until:(s,w)=>s.phase==='dead'&&w.phaseT>2.6,draw:9})"),
  storm: trip(1, 3.2), sunrise: trip(2, 3.2), orbit: trip(3, 3.2),
  moon: trip(4, 2.2), moonEnd: trip(4, 7.2),
};
if (rest.includes('--list')) { console.log(Object.keys(scenes).join(' ')); process.exit(); }
const names = opt('only', Object.keys(scenes).join(',')).split(',');
const [width, height] = opt('size', '1280x720').split('x').map(Number);
const driver = await readFile(new URL('pagebot.js', import.meta.url), 'utf8');
const args = ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'];
const browser = await chromium.launch({ channel: 'msedge', headless: true, args });
const queue = [...names]; const results = [];
const worker = async () => {
  const page = await browser.newPage({ viewport: { width, height } });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)); });
  page.on('pageerror', (e) => errors.push(`pageerror ${e.stack?.slice(0, 300)}`));
  await page.goto('http://localhost:5188/'+(process.env.GAME_DIR||'game')+'/?check');
  const ok = await page.waitForFunction(() => window.__ready === true, null, { timeout: 25000 }).then(() => true, () => false);
  if (!ok) { results.push({ name: queue.shift(), errors: [...errors, 'never ready'] }); return page.close(); }
  await page.evaluate(driver);
  await page.evaluate(() => {
    window.__start = () => dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', bubbles: true, cancelable: true }));
    window.__event = (type, data) => window.__omc.sim.emit(type, data);
  });
  for (let name = queue.shift(); name; name = queue.shift()) {
    // One page plays many scenes: `toTitle` puts the game back, so a broken restart shows up here too.
    await page.evaluate(() => window.__omc.toTitle());
    const failed = await page.evaluate(scenes[name]).then(() => '', (e) => e.message.slice(0, 300));
    await page.waitForTimeout(180);
    await page.screenshot({ path: `shots/${tag}_${name}.png` });
    const info = await page.evaluate(() => { const s = window.__omc.sim.state; return { light: window.__drive.pixel(), phase: s.phase, t: +s.t.toFixed(1), v: Math.round(s.value), lev: s.lev, margin: +s.margin.toFixed(2) }; });
    results.push({ name, ...info, ...(failed && { failed }), ...(errors.length && { errors: [...new Set(errors.splice(0))] }) });
  }
  await page.close();
};
await Promise.all(Array.from({ length: Math.min(3, names.length) }, worker));
for (const n of names) console.log(JSON.stringify(results.find((r) => r.name === n)));
await browser.close();

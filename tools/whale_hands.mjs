// node tools/whale_hands.mjs [url] : clumsy hands. Two fingers, slow taps, holding on the title, keys and mouse together, a turned phone.
import { chromium } from 'playwright-core';

const url = process.argv[2] || 'http://localhost:5188/whale/';
const args = ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'];
const browser = await chromium.launch({ channel: 'msedge', headless: true, args }).catch(() => chromium.launch({ channel: 'chrome', headless: true, args }));
const out = []; const check = (name, ok, more = '') => out.push(`${ok ? 'ok  ' : 'FAIL'} ${name} ${more}`);

const open = async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  const page = await context.newPage(); page.on('pageerror', (e) => out.push(`FAIL error ${e.message}`));
  await page.goto(url); await page.waitForFunction(() => window.__ready === true, null, { timeout: 40000 });
  const cdp = await context.newCDPSession(page);
  const touch = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([id, x, y]) => ({ id, x, y })) });
  const state = () => page.evaluate(() => { const { S, mode, hand } = window.__game; return { phase: S.phase, mode, p: S.p, down: hand.down, lid: window.__stage.final.uniforms.uLid.value, level: S.level }; });
  const quiet = () => page.evaluate(() => { const { S } = window.__game; S.event = null; S.glance.next = 999; S.rival.at = 999; });
  return { page, touch, state, quiet, wait: (ms) => page.waitForTimeout(ms), close: () => context.close() };
};

const TESTS = {
  fingers: async ({ page, touch, state, quiet, wait }) => {
    await touch('touchStart', [[1, 200, 700]]); await wait(450); let s = await state(); await quiet();
    check('holding on the title starts and already pulls', s.mode === 'play' && s.down && s.lid > 0.8);
    let y = 700; for (let i = 0; i < 40; i += 1) { y -= 6; await touch('touchMove', [[1, 200, y]]); await wait(25); }
    await touch('touchStart', [[1, 200, y], [2, 300, 200]]); await wait(120); await touch('touchMove', [[1, 200, y - 4], [2, 300, 200]]); await wait(250); s = await state();
    check('a second finger does not drop the candle', s.phase === 'play' && s.p > 0.35, `p ${s.p.toFixed(2)}`);
    await touch('touchMove', [[1, 200, y]]); await wait(300); s = await state(); check('lifting the second finger keeps the eyes open', s.down && s.lid > 0.8);
    // the money is not enough on purpose: the card has to wait for a fresh tap
    await page.evaluate(() => { window.__game.S.item = { ...window.__game.S.item, price: 1e9 }; });
    for (let i = 0; i < 7; i += 1) { y += 45; await touch('touchMove', [[1, 200, y]]); await wait(14); } await wait(60); s = await state(); check('a flick with the finger drops them', s.phase === 'slam', s.phase); await touch('touchEnd', []);
    await page.waitForFunction(() => window.__game.mode === 'result', null, { timeout: 9000 }); await wait(800);
    const spot = [195, 740]; await touch('touchStart', [[1, ...spot]]); await wait(700); await touch('touchEnd', []); await wait(400); s = await state(); check('one slow tap does not skip the "Too poor" card', s.mode === 'over', s.mode);
    const text = await page.$eval('.card', (e) => e.innerText); check('it says how much was missing', /short of/.test(text), text.split('\n').filter(Boolean).slice(0, 2).join(' | '));
    await wait(500); await page.tap('.card-go'); await wait(300); s = await state(); check('the next tap starts a new night', s.mode === 'play' && s.level === 0);
  },
  keys: async ({ page, state, quiet, wait }) => {
    await page.keyboard.press('Enter'); await wait(400); let s = await state(); check('Enter starts', s.mode === 'play'); await quiet();
    await page.keyboard.down('ArrowUp'); await wait(3300); await page.mouse.move(100, 100); await page.mouse.move(104, 700); await wait(150); s = await state(); check('mouse moves do not disturb the keys', s.phase === 'play' && s.p > 0.4, `p ${s.p.toFixed(2)}`);
    await page.keyboard.up('ArrowUp'); await page.keyboard.down('KeyS'); await wait(400); s = await state(); check('S drops them', s.phase === 'slam', s.phase); await page.keyboard.up('KeyS');
    await page.waitForFunction(() => window.__game.mode === 'tricks', null, { timeout: 12000 }); await wait(600); await page.keyboard.press('Digit2'); await wait(300); s = await state(); check('number keys pick a trick', s.mode === 'play' && s.level === 1);
    await page.focus('.mute'); await page.keyboard.press('Space'); check('Space works on the sound button', await page.$eval('.mute', (e) => e.getAttribute('aria-pressed') === 'true'));
    await page.setViewportSize({ width: 844, height: 390 }); await wait(500);
    const box = await page.$$eval('.value, .goal, .intro-name', (list) => list.every((e) => { const r = e.getBoundingClientRect(); return r.top >= -2 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth; })); check('turned phone: everything still on the screen', box);
    await page.screenshot({ path: 'shots/whale_turned.png' });
  },
};
await Promise.all(Object.entries(TESTS).map(async ([name, run]) => { const kit = await open(); try { await run(kit); } catch (e) { out.push(`FAIL ${name} stopped: ${e.message.split('\n')[0]}`); } await kit.close(); }));
console.log(out.join('\n')); await browser.close();

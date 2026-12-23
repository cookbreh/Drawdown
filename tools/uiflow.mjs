// Clicks through the whole game like a person, in three screen sizes at once: node tools/uiflow.mjs <tag> [desktop,phone,side]
// Every step checks a fact and takes a picture. Exit code 1 when a check fails.
import { chromium } from 'playwright-core';

const [tag = 'ui', only = 'desktop,phone,side'] = process.argv.slice(2);
const DEVICES = {
  desktop: { viewport: { width: 1280, height: 720 } },
  phone: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
  side: { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
};
const browser = await chromium.launch({ channel: 'msedge', args: ['--enable-gpu', '--use-angle=d3d11', '--ignore-gpu-blocklist'] });
let failed = 0;

const play = async (device) => {
  const context = await browser.newContext(DEVICES[device]);
  const page = await context.newPage();
  const lines = []; const errors = [];
  page.on('pageerror', (e) => errors.push(e.message.slice(0, 200)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 200)); });
  const touch = !!DEVICES[device].hasTouch;
  const check = (what, ok, detail = '') => { if (!ok) failed++; lines.push(`${ok ? 'ok  ' : 'FAIL'} ${what}${detail === '' ? '' : `: ${detail}`}`); };
  const shot = (name) => page.screenshot({ path: `shots/${tag}_${device}_${name}.png` });
  const state = () => page.evaluate(() => { const { sim, meta, show } = window.__omc; const s = sim.state; return { phase: s.phase, t: s.t, teach: s.teach, ended: show.ended, coins: meta.save.coins, hat: meta.save.hat, runs: meta.save.runs, daily: show.daily }; });
  // A real click or tap in the middle of the button, so anything covering it makes the step fail.
  const press = async (selector) => {
    const button = page.locator(selector).first();
    await (touch ? button.tap({ timeout: 4000 }) : button.click({ timeout: 4000 }));
  };
  const until = (fn, ms = 12000) => page.waitForFunction(fn, null, { timeout: ms }).then(() => true, () => false);
  // Early in a run a touch on Sell is a jump. A sale by touch needs three landings behind him, so the test grants them.
  const sell = async () => { if (touch) { await page.waitForTimeout(260); await page.evaluate(() => { window.__omc.sim.state.landings = 3; }); } await press('.sell'); };
  try {
    await page.goto('http://localhost:5188/'+(process.env.GAME_DIR||'game')+'/?check');
    check('game loads', await until(() => window.__ready, 40000));
    await page.waitForTimeout(700); await shot('1_first_title');
    check('first visit hides the wardrobe', !(await page.locator('.wardrobe').isVisible()));
    check('first visit offers the chart of a friend', await page.locator('.friend').isVisible());

    await press('.start'); await page.waitForTimeout(900);
    let s = await state(); await shot('2_first_run');
    check('run starts, teaching is on', s.phase === 'run' && s.teach === true, `${s.phase} ${s.teach}`);

    await press('.pause-btn'); await page.waitForTimeout(400);
    const a = (await state()).t; await page.waitForTimeout(500); const b = (await state()).t;
    await shot('3_pause'); check('pause stops the game', a === b, `${a.toFixed(2)} ${b.toFixed(2)}`);
    await press('.resume'); await page.waitForTimeout(400);
    check('resume continues', (await state()).t > b || (await state()).phase !== 'run');

    check('doing nothing ends the run', await until(() => window.__omc.show.ended, 30000));
    await page.waitForTimeout(1500); await shot('4_rekt');
    const lost = await page.evaluate(() => ({ line: document.querySelector('.post-fans').textContent, have: window.__omc.meta.save.followers, up: !document.querySelector('.risen').hidden, title: window.__omc.meta.fame().title, named: document.querySelector('.risen span b').textContent }));
    check('losing brings followers', lost.line === `+${lost.have} followers`, lost.line);
    check('a new title is announced only when there is one', lost.up === (lost.title !== 'Nobody') && (!lost.up || lost.named === lost.title), `${lost.title}, ${lost.up}`);
    const fell = await page.evaluate(() => { const { value, peak } = window.__omc.sim.state; return { has: document.querySelector('.end-peak span').textContent, best: !document.querySelector('.end-best').hidden, value, peak }; });
    check('the crossed out number is what he really had', fell.has === `$${Math.round(fell.value).toLocaleString('en-US')}` && fell.best === fell.peak > fell.value * 1.15, `${fell.has}, had ${fell.value.toFixed(0)}, best ${fell.peak.toFixed(0)}`);
    await press('.again'); await page.waitForTimeout(500);
    check('one more candle restarts', (await state()).phase === 'run', (await state()).phase);
    // A thumb lands on Sell right after the start: he must jump, and nothing may be sold. The mouse has no thumb, so there it is a made-up touch.
    await page.evaluate(() => { const { sim } = window.__omc; const { release } = sim; window.__let = 0; sim.release = () => { window.__let++; release(); }; window.__hits = 0; new MutationObserver(() => { if (document.querySelector('.sell').matches('.is-hit')) window.__hits++; }).observe(document.querySelector('.sell'), { attributes: true, attributeFilter: ['class'] }); });
    const hop = () => page.evaluate(() => { const { sim, show } = window.__omc; const { player: p, phase } = sim.state; return { phase, air: !p.grounded, vy: p.vy, let: window.__let, ended: show.ended }; });
    if (touch) await press('.sell');
    else await page.evaluate(() => { const o = { bubbles: true, cancelable: true, pointerId: 7, pointerType: 'touch', isPrimary: true, button: 0 }; const n = document.querySelector('.sell'); n.dispatchEvent(new PointerEvent('pointerdown', o)); setTimeout(() => n.dispatchEvent(new PointerEvent('pointerup', o)), 60); });
    const up = await hop(); await page.waitForTimeout(150); const later = await hop();
    check('a touch on Sell at the start is a jump', up.air || later.air, `air ${up.air}/${later.air}, vy ${up.vy.toFixed(1)}`);
    check('it sells nothing, lets go again and does not look pressed', later.phase === 'run' && !later.ended && later.let > 0 && (await page.evaluate(() => window.__hits)) === 0, `${later.phase}, let go ${later.let}x`);
    await sell(); check('sell ends the run', await until(() => window.__omc.show.ended));
    await page.waitForTimeout(1500); await shot('5_sold');

    // Beat this idiot: the picture, the text, the same chart again.
    const shown = (await page.locator('.end-code').textContent()).replace('Code ', '');
    check('the result shows a code', /^[2-9A-HJKMNP-Z]{5}$/.test(shown), shown);
    await press('.send');
    check('the photo is developed', await until(() => document.querySelector('.photo.is-ready .print img')?.naturalWidth === 1080, 8000));
    await page.waitForTimeout(1100); await shot('5b_photo');
    const alt = await page.locator('.print img').getAttribute('alt'); check('the picture is described', alt.includes(shown), alt);
    await page.keyboard.press('Space'); await page.keyboard.press('KeyM'); await page.waitForTimeout(200);
    check('keys in the sheet do not reach the game', await page.evaluate(() => window.__omc.show.ended && !window.__omc.meta.save.muted && !!document.querySelector('.photo.is-on')));
    await press('.save'); await page.waitForFunction(() => document.querySelector('.save-hint').textContent || /Saved/.test(document.querySelector('.save').textContent), null, { timeout: 6000 });
    const hint = await page.locator('.save-hint').textContent(); check('no download here: the hint says how to save', touch ? hint.startsWith('Press and hold') : hint.startsWith('Right-click'), hint);
    await page.evaluate(() => { navigator.clipboard.writeText = (text) => { window.__copied = text; return Promise.resolve(); }; });
    await press('.copy'); check('the text has the dare and the code', new RegExp(`Beat this idiot\\. Same chart, code ${shown}(\\nhttps://\\S+)?$`).test(await page.evaluate(() => window.__copied || '')));
    await page.keyboard.press('Escape'); await page.waitForTimeout(250);
    check('escape closes it, focus returns, no run starts', await page.evaluate(() => !document.querySelector('.sheet.is-on') && document.activeElement.matches('.send') && window.__omc.show.ended));
    const tops = () => page.evaluate(() => JSON.stringify([window.__omc.show.played, window.__omc.sim.state.candles.slice(1, 7).map((c) => [c.w, c.green])]));
    await press('.same'); await page.waitForTimeout(350); const same = await tops();
    check('same chart again starts a run', (await state()).phase === 'run');
    await sell(); await until(() => window.__omc.show.ended); await page.waitForTimeout(1300);
    check('it has the same code', (await page.locator('.end-code').textContent()).endsWith(shown));

    await press('.menu'); await page.waitForTimeout(900);
    s = await state(); check('menu goes to the title', s.phase === 'title' && s.runs === 3, `${s.phase}, ${s.runs} runs`);
    await shot('6_title');
    check('the title says who he is by now', await page.evaluate(() => document.querySelector('.fame').offsetHeight > 0 && document.querySelector('.fame-title').textContent === window.__omc.meta.fame().title));

    // The chart of a friend.
    await press('.friend'); await page.waitForTimeout(250);
    check('the field has the focus', await page.evaluate(() => document.activeElement.matches('.ask-code')));
    await page.keyboard.type('ms p0'); await press('.ask-go'); await page.waitForTimeout(400); await shot('6b_code');
    check('a wrong code is refused', (await page.locator('.ask-wrong').textContent()) === 'That is not a code. Classic.' && (await state()).phase === 'title');
    check('typing M, S, P and Space did nothing else', await page.evaluate(() => !window.__omc.meta.save.muted && !window.__omc.show.paused));
    await page.locator('.ask-code').fill(''); await page.keyboard.type(` ${shown.toLowerCase().slice(0, 2)} ${shown.toLowerCase().slice(2)}`);
    check('spaces and small letters are fine', (await page.locator('.ask-code').inputValue()) === shown);
    await page.keyboard.press('Enter'); await page.waitForTimeout(350);
    check('the code starts the same chart', (await state()).phase === 'run' && (await tops()) === same && !(await page.locator('.ask').isVisible()));
    await sell(); await until(() => window.__omc.show.ended); await page.waitForTimeout(1500); await shot('6c_friend_end');
    check('the result says whose chart it was', (await page.locator('.end-friend').textContent()).includes(shown) && (await page.locator('.end-friend').isVisible()));
    await press('.menu'); await page.waitForTimeout(900);

    await page.evaluate(() => { window.__omc.meta.save.coins = 700; });
    await press('.wardrobe'); await page.waitForTimeout(1100); await shot('7_shop');
    await press('.shop-hats .tile:nth-child(6)'); await page.waitForTimeout(500); await shot('8_shop_preview');
    await press('.shop-act'); await page.waitForTimeout(400);
    s = await state(); check('buying takes the coins and wears it', s.coins < 700 && s.hat !== '', `${s.coins} coins, hat ${s.hat}`);
    await press('.shop-hats .tile:nth-child(9)'); await page.waitForTimeout(200);
    const { hat } = s; await press('.shop-close'); await page.waitForTimeout(900);
    check('a preview that was not bought is taken off', await page.evaluate((id) => window.__omc.outfit.hats.get(id)?.visible && [...window.__omc.outfit.hats.values()].filter((h) => h.visible).length === 1, hat));

    await press('.daily'); await page.waitForTimeout(500);
    const first = await page.evaluate(() => { const o = window.__omc; return { phase: o.sim.state.phase, daily: o.show.daily, tops: o.sim.state.candles.slice(1, 7).map((c) => c.h ?? c.w) }; });
    check('daily chart starts', first.phase === 'run' && first.daily, first.phase);
    // The picture may take longer than the first candle is wide: hold the world still for it.
    await page.evaluate(() => { window.__omc.paused = true; }); await shot('9_daily'); await page.evaluate(() => { window.__omc.paused = false; });
    await sell(); await until(() => window.__omc.show.ended); await page.waitForTimeout(700); await press('.again'); await page.waitForTimeout(700);
    const second = await page.evaluate(() => { const o = window.__omc; return { daily: o.show.daily, tops: o.sim.state.candles.slice(1, 7).map((c) => c.h ?? c.w) }; });
    check('daily chart is the same again', second.daily && JSON.stringify(first.tops) === JSON.stringify(second.tops));

    await page.reload(); await until(() => window.__ready, 40000); await page.waitForTimeout(500);
    s = await state(); check('reload keeps the save', s.hat === hat && s.runs >= 3, `hat ${s.hat}, ${s.runs} runs`);
  } catch (e) { check('flow', false, e.message.split('\n').slice(0, 3).join(' ').slice(0, 300)); await shot('x_failed').catch(() => {}); }
  check('no errors', errors.length === 0, [...new Set(errors)].join(' / '));
  console.log(`\n${device}\n  ${lines.join('\n  ')}`);
  await context.close();
};
await Promise.all(only.split(',').map(play));
await browser.close();
process.exit(failed ? 1 : 0);

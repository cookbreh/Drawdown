import * as THREE from 'three';
import { createHud } from './hud.js';
import { createStage } from './stage.js';
import { createSim } from './sim.js';
import { createWorld } from './world.js';
import { createCandles } from './candles.js';
import { loadDegen } from './degen.js';
import { createWhale } from './whale.js';
import { createFx } from './fx.js';
import { createAudio } from './audio.js';
import { createOutfit, loadHats } from './outfit.js';
import { createMeta, saleCoins } from './meta.js';
import { postFor } from './posts.js';
import { HOME, SEEDS, SHOT_SIZE, codeOf, drawCard, readCode } from './card.js';
import { BUBBLES, MILESTONES, CALLS, MOM_CALLS, TWISTS, SOLD_TURNED, SOLD_PUMP, SOLD_DUMP, SOLD_LOSS, REKT_FELL, REKT_SEA, REKT_NEXT_GREEN, MOON, ZONE_LINES, EVENTS, pick } from './lines.js';

const HERO_Z = 0.35;
const FIXED = 1 / 120;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const damp = (a, b, rate, dt) => a + (b - a) * (1 - Math.exp(-rate * dt));
const smooth = (k) => k * k * (3 - 2 * k);
const money = (v) => (v < 1e4 ? `$${Math.round(v).toLocaleString('en-US')}`
  : v < 1e6 ? `$${(v / 1e3).toFixed(1)}K` : v < 1e9 ? `$${(v / 1e6).toFixed(2)}M` : `$${(v / 1e9).toFixed(2)}B`);

let storage = null;
try { storage = globalThis.localStorage; } catch { /* sandboxed page without storage */ }
const meta = createMeta(storage);
const { save } = meta;

const canvas = document.getElementById('game');
const audio = createAudio();
const sim = createSim((Math.random() * 1e9) | 0);
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

// Everything about the current run that is presentation, not rules.
const show = {
  endAt: Infinity, ended: false, phaseT: 0, after: null, sellCandle: null, god: null, godK: 0,
  milestone: 0, coinRun: 0, coinT: 0, bubbleT: 0, bubble: '', bubbleGap: 0, hitstop: 0, slow: 1,
  trauma: 0, punch: 0, exposure: 1, aberration: 0, bestAtStart: 0, marginSaid: false, maxLev: 0, daily: false, paused: false, hint: '', twists: [], chart: null, played: null, result: null, dogT: -9, pressAt: -999, levelAt: -9, multSaid: false, levSaid: {},
};
const laserAt = new THREE.Vector3();
const cam = { x: 0, y: 0, pos: new THREE.Vector3(), look: new THREE.Vector3(), blend: 1, from: new THREE.Vector3(), fromLook: new THREE.Vector3(), shot: '' };
const V = { a: new THREE.Vector3(), b: new THREE.Vector3(), c: new THREE.Vector3() };
let outfit; let hud; let stage; let world; let candles; let hero; let whale; let fx;

const say = (kind, chance = 1, time = 1.5) => {
  if (Math.random() > chance || show.bubbleGap > 0) return;
  show.bubble = pick(BUBBLES[kind]); show.bubbleT = time; show.bubbleGap = time + 1.2;
};
const shake = (v) => { if (!reduced) show.trauma = Math.min(1, show.trauma + v); };
const punch = (v) => { if (!reduced) show.punch = Math.min(9, show.punch + v); };
const heroPos = (out, up = 0) => out.set(sim.state.player.x, sim.state.player.y + up, HERO_Z);
const toScreen = (v) => {
  V.c.copy(v).project(stage.camera);
  return { x: (V.c.x * 0.5 + 0.5) * stage.size.w, y: (-V.c.y * 0.5 + 0.5) * stage.size.h };
};
const popup = (text, kind, up = 2.6, dx = -0.9) => {
  // Narrow screens have room for one thing: amounts wait while an announcement is up, the big number shows them anyway.
  if (portrait() && /\d/.test(text) && clock - show.bannerAt < 1.1) return;
  const s = toScreen(heroPos(V.a, up).setX(sim.state.player.x + dx));
  const head = toScreen(heroPos(V.a, 2.3)).y;
  hud.popup({ text, kind, head, x: clamp(s.x, 60, stage.size.w - 60), y: clamp(s.y, 90, stage.size.h - Math.min(120, stage.size.h * 0.08)) });
};

const resetShow = () => {
  Object.assign(show, { levSaid: {}, endAt: Infinity, ended: false, phaseT: 0, after: null, sellCandle: null, godK: 0, milestone: 0,
    coinRun: 0, coinT: 0, bubbleT: 0, bubbleGap: 0, hitstop: 0, slow: 1, trauma: 0, punch: 0, aberration: 0,
    bestAtStart: save.best, marginSaid: false, maxLev: 0, bannerAt: -9, lessonId: -1, lessonT: 0 });
  show.god?.hide(); show.god = null;
  hud.hideBubble();
};

const handleStart = () => {
  if (!hero || sim.state.phase !== 'title') return;
  audio.unlock(); audio.ui(); audio.setTempo(1); audio.setIntensity(0.1); audio.startMusic();
  resetShow();
  sim.start();
  hud.showRun({ twist: TWISTS[sim.state.twist]?.[0] || (sim.state.shield ? '1 free life' : null) });
  cut('run', 0.55);
  const twist = TWISTS[sim.state.twist];
  if (twist) { banner({ title: twist[0], sub: twist[1], kind: 'gold' }); audio.milestone(); } else say('start', 1, 1.8);
};

// The first two runs open with a fixed lesson; the daily chart uses the same seed for the whole day.
const prepareRun = () => {
  dealRun();
  world.setNight?.(save.runs ? show.played.seed % 4 : 0); // another sky every run, the same one for the same chart
};
const dealRun = () => {
  show.hint = ''; show.dogT = -9;
  const teach = save.runs < 2 && !show.daily;
  if (show.chart) { // the same chart again, or the one of a friend
    sim.reset(show.chart.seed, { twist: show.chart.twist, hat: save.hat });
    return;
  }
  // From the fourth run on most runs have a twist, dealt like cards so that none comes back too soon. The daily chart has one for everybody.
  const seed = show.daily ? meta.dailySeed() % SEEDS : Math.floor(Math.random() * SEEDS);
  const ids = Object.keys(TWISTS);
  let twist = null;
  if (show.daily) twist = ids[seed % ids.length];
  else if (save.runs > 2 && Math.random() < 0.7) {
    if (!show.twists.length) show.twists = ids.slice().sort(() => Math.random() - 0.5);
    twist = show.twists.pop();
  }
  sim.reset(seed, { teach, twist, hat: save.hat });
  show.played = { seed, twist };
};
const showTitle = () => {
  const { label } = dailyInfo();
  hud.showTitle({ best: save.best, runs: save.runs, lifetime: save.lifetime, coins: save.coins, moons: save.moons,
    fame: meta.fame(), missions: meta.missions(), daily: { label, best: meta.today().best, tries: meta.today().tries } });
};
const dailyInfo = () => ({ label: new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) });
const dress = (hat = save.hat, hoodie = save.hoodie) => outfit?.wear(hat, meta.color(hoodie));

const clearRun = () => {
  // Empty lists make every view hand its meshes back before ids start again from zero.
  candles.update(0, clock, { ...sim.state, candles: [], coins: [], gems: [] });
  fx.lasers(false, hero.head, 0); world.finale?.(0); audio.setZone?.(0);
  prepareRun();
  cam.x = 0; cam.y = 0; cam.drop = 0;
};

const handleRestart = (same = false) => {
  if (!show.ended) return;
  show.chart = same === true || show.chart?.friend ? { ...show.played, friend: show.chart?.friend } : null;
  clearRun();
  handleStart();
  cam.blend = 1;
};
const toTitle = () => {
  show.daily = false; show.chart = null; show.paused = false; hud.hidePause?.();
  audio.stopMusic('sold');
  clearRun(); resetShow(); cut('title', 0.01); cam.blend = 1; cam.slide = 0;
  dress(); showTitle();
};
const handleDaily = () => {
  if (sim.state.phase !== 'title') return;
  show.daily = true; prepareRun(); handleStart();
};
const handlePause = () => {
  if (sim.state.phase !== 'run' || show.paused) return;
  show.paused = true; sim.release(); audio.setIntensity(0); hud.showPause?.();
};
const handleResume = () => {
  if (!show.paused) return;
  show.paused = false; hud.hidePause?.();
};
const handleShop = () => {
  if (sim.state.phase !== 'title') return;
  audio.unlock(); audio.ui(); cut('shop', 0.6);
  hud.showShop({ coins: save.coins, items: meta.shop() });
};
const handleCloseShop = () => { audio.ui(); dress(); cut('title', 0.6); showTitle(); };
const handlePreview = (id) => {
  const it = meta.shop().find((k) => k.id === id);
  if (!it) return;
  audio.ui();
  if (it.kind === 'hat') dress(id); else dress(save.hat, id);
};
const refreshShop = () => { dress(); hud.updateShop({ coins: save.coins, items: meta.shop() }); };
const handleBuy = (id) => {
  if (!meta.buy(id)) return (audio.denied || audio.landRed)();
  meta.wear(id); sim.wear(save.hat); (audio.buy || audio.sell)(true); fx.sellBurst(heroPos(V.a, 1.4)); refreshShop();
};
const handleWear = (id) => { if (meta.wear(id)) { audio.coin(3); sim.wear(save.hat); refreshShop(); } };

// One short hint at a time, shown just before the player needs it.
const HINTS = [
  [(s, id) => id <= 1, { text: 'Tap to jump', icon: 'tap' }],
  [(s, id) => id === 2, { text: 'Hold to jump higher', icon: 'hold' }],
  [(s, id) => id === 4 || (id === 5 && s.player.onRed), { text: 'Red is bad. Tap twice to jump over', icon: 'double' }],
  [(s, id) => id >= 7 && id <= 9, { text: 'Fall and it is all gone. Sell to keep it', icon: 'sell' }],
];
// Very first run only: time nearly stops at the edge until he does the right thing. Four seconds at most, then life goes on.
const LESSON_AT = [0, 2, 4];
const lessonPace = (s, dt) => {
  if (!s.teach || save.runs > 0 || s.phase !== 'run') return 1;
  const p = s.player; const c = s.candles.find((k) => k.id === p.candle);
  if (p.candle !== show.lessonId) { show.lessonId = p.candle; show.lessonT = 0; }
  if (!c || show.lessonT > 4 || !LESSON_AT.includes(p.candle)) return 1;
  const edge = p.grounded && p.x > c.x + c.w / 2 - 1.0;
  const second = p.candle === 4 && p.mode === 'jump' && p.vy < 3;
  if (!edge && !second) return 1;
  show.lessonT += dt;
  return 0.05;
};
const updateHints = (s) => {
  // Somebody who starts with a friend's code gets at least the two basics; the chart itself must stay the friend's.
  const known = s.teach ? HINTS : save.runs === 0 ? HINTS.slice(0, 2) : [];
  const found = known.find(([when]) => when(s, s.player.candle));
  const text = found ? found[1].text : '';
  if (text === show.hint) return;
  show.hint = text; hud.hint?.(found ? found[1] : null);
};

// On phones the button lies where a thumb likes to tap: at the start of a run it is a jump, right after a jump it does nothing.
const handleSell = ({ touch = false } = {}) => {
  if (sim.state.phase !== 'run' || show.paused) return false;
  if (touch && sim.state.landings < 3) { handlePress(); return false; }
  if (touch && performance.now() - show.pressAt < 250) return false;
  sim.sell();
  return true;
};
const handleMute = () => {
  save.muted = !save.muted; meta.persist();
  audio.unlock(); audio.setMuted(save.muted); hud.setMuted(save.muted);
};

// Another tab is in front: stop the run and the sound.
const handleVisibility = () => {
  if (document.hidden) handlePause();
  audio.setMuted(document.hidden || save.muted);
};

const handlePress = () => {
  audio.unlock();
  if (show.paused || cam.shot === 'shop') return;
  const { phase } = sim.state;
  if (phase === 'title') return handleStart();
  if (phase === 'run') { show.pressAt = performance.now(); return sim.press(); }
  // An impatient tap skips straight to the result, a second one restarts.
  if (!show.ended && show.phaseT > 0.5) show.endAt = 0;
};
const handleKeyDown = (e) => {
  if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
  if (['Space', 'ArrowUp', 'KeyW'].includes(e.code)) {
    if (e.target.closest?.('button, input, a') && sim.state.phase !== 'run') return;
    e.preventDefault();
    return handlePress();
  }
  if (e.code === 'KeyS' || e.code === 'ArrowDown') return handleSell();
  if (e.code === 'KeyM') return handleMute();
  if (e.code === 'KeyP' || e.code === 'Escape') return show.paused ? handleResume() : handlePause();
};
const handleKeyUp = (e) => { if (['Space', 'ArrowUp', 'KeyW'].includes(e.code)) sim.release(); };
const handlePointerDown = (e) => { if (e.button === 0) handlePress(); };
const handlePointerUp = () => sim.release();

const finish = () => {
  const s = sim.state;
  const moon = s.phase === 'moon';
  const sold = s.phase === 'sold' || moon;
  const loss = sold && !moon && s.value < 1000;
  const { banked, isBest, coins, found, lost, bonus, missions, fame } = meta.finishRun({ sold, moon, top: sold && !moon && show.after === 'dump', daily: show.daily, value: s.value, seconds: s.t,
    progress: s.progress, zone: s.zone, bestCombo: s.bestCombo, coinsTaken: s.coinsTaken, perfects: s.perfects,
    rugsEscaped: s.rugsEscaped, maxLev: show.maxLev, redsHit: s.redsHit, doubles: s.doubles });
  let headline; let line;
  if (moon) [headline, line] = pick(MOON);
  else if (sold) {
    [headline, line] = pick(loss ? SOLD_LOSS : show.next.turned ? SOLD_TURNED : show.after === 'pump' ? SOLD_PUMP : SOLD_DUMP);
    line = line.replace('{g}', show.next.n === 1 ? 'The next candle was green' : `The next ${show.next.n} candles were green`)
      .replace('{v}', money(show.next.would)).replace('{l}', money(1000 - s.value));
  } else {
    [headline, line] = pick(show.cause === 'sea' ? REKT_SEA : REKT_FELL);
    if (show.nextGreen && Math.random() < 0.15) line = REKT_NEXT_GREEN;
    // Until somebody has sold once, the screen says what the big button would have done.
    if (!save.best) line = `He had ${money(s.value)}. Press Sell before he falls and you keep it.`;
  }
  show.ended = true;
  const post = postFor({ kind: moon ? 'moon' : loss ? 'loss' : sold ? show.after : 'rekt', value: banked, peak: sold ? s.peak : s.value, seconds: s.t, money });
  const code = codeOf(show.played.seed, show.played.twist, Object.keys(TWISTS));
  const kind = moon ? 'moon' : sold ? 'sold' : 'rekt';
  show.result = { kind, headline, fans: fame.followers, loss, post, code, amount: money(sold ? banked : 0), lasted: `${sold ? 'after' : `lost ${money(s.value)} in`} ${s.t < 1.5 ? '1 second' : `${Math.round(s.t)} seconds`}` };
  if (missions.some((m) => m.done)) audio.mission?.();
  hud.hideBubble();
  hud.showEnd({ kind, progress: s.progress, headline, line, value: banked, last: s.value, peak: s.peak, link: HOME, seconds: s.t, best: save.best,
    isBest, lifetime: save.lifetime, chart: s.chart.slice(-40), coins: { found, lost, bonus, earned: coins, total: save.coins }, missions, loss,
    post, code, friend: !!show.chart?.friend, fame });
};

// A fresh picture of him for the card, whatever the screen looks like.
const handlePicture = async () => {
  window.claude?.use?.('downloads'); // asked early, so that the answer is there when he presses Save
  const { x, y } = sim.state.player; const { kind } = show.result; const { position } = hero.group; const kept = position.y;
  if (kind === 'rekt') position.y = sim.state.seaY - 1.05; // by now he has sunk: hold him up for the photo
  const shot = stage.shoot(...SHOT_SIZE, (c) => {
    if (kind === 'rekt') { c.position.set(x - 2.6, sim.state.seaY + 2.3, 6.4); c.lookAt(x + 0.5, sim.state.seaY + 0.9, 0); return; }
    c.position.set(x - 1.7, y + 1.5, kind === 'moon' ? 8.4 : 6.6); c.lookAt(x - 0.55, y + 0.95, 0);
  });
  position.y = kept;
  return drawCard(shot, show.result);
};
// Signed-in viewers get a real download; for everybody else the HUD shows the picture so that they can press and hold it.
const handleSavePicture = async (canvas) => {
  const blob = await new Promise((resolve) => { canvas.toBlob(resolve, 'image/png'); });
  const downloads = await Promise.race([window.claude?.use?.('downloads'), new Promise((r) => { setTimeout(r, 1500, null); })]);
  if (!downloads) return false;
  try { await downloads.save({ filename: `one-more-candle-${show.result.code}.png`, data: blob }); return true; } catch { return false; }
};
const handleCode = (text) => {
  const chart = readCode(text, Object.keys(TWISTS));
  if (!chart || sim.state.phase !== 'title') return false;
  show.chart = { ...chart, friend: true }; show.played = chart;
  prepareRun(); handleStart();
  return true;
};
const handleSame = () => handleRestart(true);

const MULT = [1, 2, 3, 5, 10, 25, 50, 100];
const MULT_LINE = 'Greens in a row: each one pays more';
const tellMult = () => save.runs < 2 && !show.multSaid;
const PRAISE = ['Nailed it', 'Like a cat', 'Pure accident', 'Mom saw that', 'Who is this guy'];
// Banners get room: an unimportant one is dropped when another was just up.
const banner = (data, important = true) => {
  if (!important && (clock - show.bannerAt < 4.5 || show.hint)) return false;
  show.bannerAt = clock; hud.banner(data);
  return true;
};
const onEvent = {
  // A tap ends the slow motion at once, so that holding still means holding.
  jump: () => { show.slow = Math.max(show.slow, 0.85); fx.jump(heroPos(V.a)); audio.jump(); },
  double: () => { show.slow = Math.max(show.slow, 0.85); fx.double(heroPos(V.a, 0.6)); audio.double(); punch(1.5); },
  mantle: () => { shake(0.18); popup('Phew', 'info', 2.4); },
  green: (e) => {
    fx.landGreen(heroPos(V.a), sim.state.player.landPower, e.perfect, e.lev, !!e.c.dog);
    audio.landGreen(e.combo);
    if (e.perfect) { audio.perfect(e.combo); show.hitstop = 0.045; }
    shake(0.12 + e.lev * 0.025 + (e.perfect ? 0.1 : 0)); punch(1 + e.lev * 0.35);
    popup(`+${money(e.gain)}`, 'green', 0.9, -1.7);
    // Praise is earned: every third perfect landing in a row. On the candle, never over him.
    if (e.perfect && e.row % 3 === 0 && !show.hint && !e.c.dog && !e.rug && clock - show.levelAt > 1.2) popup(pick(PRAISE), 'gold', -1.1, 0.1);
    if (e.c.dog) {
      audio.bark?.(e.combo);
      if (!show.hint && sim.state.t - show.dogT > 4) popup('Good boy', 'gold', 3.7); // once per pack, above his head
      show.dogT = sim.state.t;
    }
    // Once, in the first two runs and in a quiet moment: what the number beside the money means.
    if (tellMult() && e.lev > 1 && e.c.id > 9) show.multSaid = banner({ title: `${MULT[e.lev]}x`, sub: MULT_LINE, kind: 'green' }, false);
    if (e.rug) say('rug', 0.8);
    else say('green', 0.1);
  },
  level: (e) => {
    fx.levelUp(heroPos(V.a), e.lev); audio.levelUp(e.lev); show.levelAt = clock;
    const mult = MULT[e.lev];
    if ((e.lev === 5 || e.lev === 7) && !show.levSaid[e.lev]) { // each big number is news once per run
      const tell = tellMult(); // the first big number explains itself
      banner({ title: `${mult}x`, sub: tell ? MULT_LINE : pick(e.lev === 7 ? EVENTS.max : EVENTS.hot), kind: e.lev > 5 ? 'gold' : 'green' });
      show.multSaid ||= tell; show.levSaid[e.lev] = true;
    }
    if (e.lev > 2) say(e.lev === 7 ? 'max' : 'level', e.lev === 7 ? 1 : 0.45);
  },
  red: (e) => {
    fx.landRed(heroPos(V.a)); audio.landRed(); shake(0.42); show.hitstop = 0.05; show.aberration = 0.05;
    popup(`-${money(e.loss)}`, 'red', 0.9, -1.7);
    if (e.lost > 2) popup('Back to 1x', 'red', -1.1, 0.1);
    hud.flash('red'); say('red', 0.4);
  },
  coin: (e) => {
    show.coinRun = show.coinT > 0 ? show.coinRun + 1 : 0; show.coinT = 0.6;
    fx.coin(V.a.set(e.x, e.y, HERO_Z)); audio.coin(show.coinRun);
  },
  gem: (e) => {
    fx.gem(V.a.set(e.x, e.y, HERO_Z)); audio.gem();
    hud.banner({ title: 'Second chance', sub: 'He will waste it', kind: 'info' });
  },
  saved: (e) => {
    fx.splash(heroPos(V.a)); fx.gem(heroPos(V.a, 1)); world.splash(sim.state.player.x, HERO_Z, 1); audio.gem(); audio.levelUp(4);
    shake(0.7); punch(7); show.hitstop = 0.11; hud.flash('info'); if (e.free) hud.note?.(null);
    hud.banner({ title: 'Not today', sub: e.free ? 'That was his only free life' : 'Even the wax gave him back', kind: 'info' }); say('saved');
  },
  flip: (e) => {
    if (Math.abs(e.c.x - sim.state.player.x) > 11) return;
    fx.flip(V.a.set(e.c.x, e.c.top, HERO_Z), e.c.green); audio.flip(e.c.green);
  },
  rugged: (e) => { fx.rug(V.a.set(e.c.x, e.c.top, HERO_Z)); audio.rug(); popup('Trust me', 'red', 3.2); },
  bull: () => { banner({ title: 'Bull run', sub: pick(EVENTS.bull), kind: 'green' }); audio.milestone(); say('bull'); punch(4); },
  volatile: () => { banner({ title: 'Earthquake', sub: pick(EVENTS.quake), kind: 'info' }); audio.flip(false); },
  dark: (e) => { if (!e.again) banner({ title: 'Power cut', sub: pick(EVENTS.power), kind: 'info' }); audio.powerCut?.(); say('dark', 0.9); shake(0.15); },
  dogs: () => { banner({ title: 'Dog season', sub: pick(EVENTS.dogs), kind: 'gold' }); audio.bark?.(0); say('dogs', 0.9); },
  call: (e) => {
    const list = e.mom ? MOM_CALLS : CALLS; const call = list[Math.floor(e.pick * list.length)];
    hud.call?.(call); audio.ring?.(); say('call', 0.8);
  },
  gift: (e) => { popup(`+$${e.gain}`, 'gold', 2.6); fx.coin(heroPos(V.a, 1.2)); audio.coin(5); },
  whale: (e) => {
    const buy = e.dir === 'buy';
    whale.swim({ x: sim.state.player.x + 12, y: sim.state.player.y + 4.5, dir: buy ? 1 : -1 });
    audio.whale(); shake(0.3);
    banner({ title: 'Whale alert', sub: pick(buy ? EVENTS.buy : EVENTS.sell), kind: buy ? 'green' : 'red' });
    say(buy ? 'bull' : 'bear', 0.9);
  },
  tooLate: () => { popup('Too late', 'red', 2.4); (audio.denied || audio.landRed)(); },
  zone: (e) => {
    banner({ title: e.name, sub: `${pick(ZONE_LINES[e.zone])}. +${e.coins} coins`, kind: 'info' });
    fx.coin(heroPos(V.a, 1.2)); audio.coin(4);
    audio.setZone?.(e.zone); audio.milestone(); punch(4); shake(0.2);
  },
  moon: (e) => {
    show.phaseT = 0; show.endAt = 6.4; show.hitstop = 0.12; show.moon = e;
    world.land?.({ x: e.x, y: e.y, z: HERO_Z });
    fx.lasers(false, hero.head, 0); hud.hideBubble(); show.bubbleT = 0; hud.settle?.('sold');
    audio.stopMusic('sold');
    if (audio.moon) audio.moon(); else { audio.sell(true); audio.levelUp(7); }
    fx.sellBurst(heroPos(V.a, 0.4)); fx.levelUp(heroPos(V.b), 7); hud.flash('gold'); punch(8);
    hud.banner({ title: 'The moon', sub: `It was real. ${money(e.value)}.`, kind: 'gold' });
    cut('moon', 2.2);
  },
  touchdown: () => {
    world.touchdown?.(); shake(0.35); punch(5); audio.perfect(6); audio.milestone();
  },
  sold: (e) => {
    hud.settle?.('sold');
    const good = e.value >= 1000;
    show.after = e.after; show.next = e; show.phaseT = 0; show.sellCandle = e.c; show.endAt = 3.5;
    fx.lasers(false, hero.head, 0); hud.hideBubble(); show.bubbleT = 0;
    audio.sell(good); audio.stopMusic('sold');
    if (good) { fx.sellBurst(heroPos(V.a, 0.4)); hud.flash('gold'); punch(5); } else fx.sellSad?.(heroPos(V.a, 0.8));
    popup(`${good ? 'Banked' : 'Left with'} ${money(e.value)}`, good ? 'gold' : 'red', 3.2);
    cut('sold', 0.9);
  },
  soldLanded: () => { if (show.next?.value >= 1000) fx.sellBurst(heroPos(V.a, 0.2)); },
  dead: (e) => {
    hud.settle?.('rekt');
    show.phaseT = 0; show.endAt = 1.35; show.cause = e.cause; show.nextGreen = e.nextGreen; show.hitstop = 0.1; show.slow = 0.35;
    fx.lasers(false, hero.head, 0); hud.hideBubble(); show.bubbleT = 0;
    fx.splash(V.a.set(sim.state.player.x, sim.state.seaY, HERO_Z)); world.splash(sim.state.player.x, HERO_Z, 1.6);
    audio.liquidated(); audio.stopMusic('rekt'); shake(1); show.aberration = 0.12; hud.flash('red');
    cut('dead', 0.7);
  },
};

// Camera shots. Each writes a wanted position and look target; `cut` blends between them.
const portrait = () => stage.camera.aspect <= 1; // the menus switch at the same point
const sideways = () => !portrait() && stage.size.h <= 480;
const shots = {
  title: (t) => {
    const p = portrait();
    const { x, y } = sim.state.player;
    V.a.set(x - (p ? 1.6 : 3.0) + Math.sin(t * 0.25) * 0.25, y + 1.75 + Math.sin(t * 0.33) * 0.08, p ? 8.4 : 6.4);
    V.b.set(x + (p ? 0.35 : -0.55), y + (p ? 1.0 : 1.35), 0);
  },
  run: () => {
    const p = portrait();
    const heat = sim.state.lev / 7;
    // Portrait looks along the chart instead of across it, so three candles ahead stay in view.
    V.a.set(cam.x - (p ? 9.2 : 3.6) - heat * 0.4, cam.y + (p ? 5.6 : 3.5) - heat * 0.3, (p ? 9.6 : 11.2) - heat * 0.7 + cam.drop * (p ? 0.3 : 0.9));
    V.b.set(cam.x + (p ? 4.6 : 3.5), cam.y + (p ? 1.1 : 1.75) - cam.drop * (p ? 0.25 : 0.62), p ? 0 : -0.6);
  },
  sold: () => {
    const p = portrait();
    const { x, y } = sim.state.player;
    const up = show.after === 'pump' ? smooth(clamp((show.phaseT - 1.35) / 1.3, 0, 1)) * (1 - smooth(clamp((show.phaseT - 2.8) / 1.2, 0, 1)) * 0.72) : 0;
    // Low and close behind him, so the candle towers over the back of his head.
    V.a.set(x - (p ? 3.4 : 4.6) - up * 2.6, y + 1.3 - up * 0.5, (p ? 11 : 8.2) + up * 2.2);
    // Once the result is up he moves to the right half, clear of the text.
    const rest = smooth(clamp((show.phaseT - 2.9) / 1.1, 0, 1));
    V.b.set(x + (p ? 1.2 : 1.6) + up * 2.4 - rest * (p ? 0.6 : 3.1), y + (p ? 0.4 : 1.7) + up * 3.4 - (p ? rest * 1.6 : 0), -0.4);
  },
  shop: (t) => {
    const p = portrait();
    const { x, y } = sim.state.player;
    V.a.set(x - (p ? 0.9 : 1.5) + Math.sin(t * 0.4) * 0.25, y + 1.75, p ? 7.4 : 4.9);
    V.b.set(x + (p ? 0.1 : sideways() ? -1.35 : -0.95), y + (p ? -0.35 : 1.25), 0);
  },
  moon: (t) => {
    const p = portrait();
    const { x, y } = sim.state.player;
    const rest = p ? smooth(clamp((show.phaseT - 5.4) / 1.2, 0, 1)) : 0; // lifts him clear of the result panel
    V.a.set(x - (p ? 2.4 : 4.2) + Math.sin(t * 0.3) * 0.3, y + (p ? 1.25 : 1.7), p ? 9.0 : 8.4);
    V.b.set(x + (p ? 0.9 : 1.7), y + (p ? 1.0 : 1.35) - 1.7 * rest, -0.4);
  },
  dead: () => {
    const p = portrait();
    const { x } = sim.state.player;
    const y = sim.state.seaY;
    V.a.set(x - (p ? 1.75 : 2.2), y + (p ? 1.5 : 1.7), p ? 5.6 : 4.5);
    V.b.set(x + (p ? -0.55 : -0.45), y + (p ? 0.45 : 0.75), 0);
  },
};
const cut = (shot, time) => {
  if (cam.shot === shot) return;
  cam.shot = shot; cam.blend = 0; cam.time = time; cam.from.copy(cam.pos); cam.fromLook.copy(cam.look);
};

// The sold shot already moves him to the right by itself.
const slideAmount = () => (sim.state.phase !== 'sold' ? 1 : sideways() ? 1.15 : 0.15);

const updateCamera = (dt, t) => {
  const { player: p, phase } = sim.state;
  if (phase === 'run') {
    const ground = p.grounded ? p.y : Math.max(p.y - 1.9, Math.min(cam.y, p.y));
    const rate = p.y < cam.y - 1 ? 7 : p.y > cam.y + 1.6 ? 8 : 5;
    cam.x = damp(cam.x, p.x, 14, dt);
    cam.y = damp(cam.y, ground, rate, dt);
    const next = sim.state.candles.find((c) => c.x + c.w / 2 > p.x && c.id !== (p.grounded ? p.candle : -1));
    const drop = next ? clamp(cam.y - next.top - 0.6, 0, 6) : 0;
    cam.drop = damp(cam.drop || 0, drop, drop > (cam.drop || 0) ? 7 : 3, dt);
  }
  shots[cam.shot](t);
  cam.blend = Math.min(1, cam.blend + dt / (cam.time || 0.5));
  const k = smooth(cam.blend);
  cam.pos.lerpVectors(cam.from, V.a, k);
  cam.look.lerpVectors(cam.fromLook, V.b, k);
  const c = stage.camera;
  c.position.copy(cam.pos);
  c.lookAt(cam.look);
  // The result panel covers the left half (or the bottom on phones), so slide the picture out from under it.
  cam.slide = damp(cam.slide || 0, show.ended ? 1 : 0, 3.5, dt);
  const { w, h } = stage.size;
  if (cam.slide > 0.002) c.setViewOffset(w, h, portrait() ? 0 : -w * 0.2 * cam.slide * slideAmount(), portrait() ? h * (sim.state.phase === 'dead' ? 0.385 : 0.17) * cam.slide : 0, w, h); // dead: his arm above the banner
  else if (c.view) c.clearViewOffset();
  show.trauma = Math.max(0, show.trauma - dt * 1.7);
  const s = show.trauma * show.trauma;
  c.position.x += Math.sin(t * 71) * s * 0.35;
  c.position.y += Math.sin(t * 83 + 2) * s * 0.4;
  c.rotateZ(Math.sin(t * 59 + 1) * s * 0.035);
  show.punch *= Math.exp(-dt * 5);
  const fov = (c.aspect < 0.8 ? 58 : c.aspect < 1.2 ? 48 : 40) + show.punch + (phase === 'run' ? sim.state.lev * 0.45 : 0);
  if (Math.abs(fov - c.fov) > 0.01) { c.fov = fov; c.updateProjectionMatrix(); }
};

const updateSold = (dt) => {
  if (show.phaseT < 1.3) return;
  if (!show.god) {
    const c = show.sellCandle;
    show.godX = sim.state.player.x + 9.5;
    show.god = candles.previewGod(show.godX, c.top - 1);
    show.godFrom = c.top - 1;
    if (show.after === 'pump') audio.godPump(); else audio.godDump();
    show.bubble = pick(BUBBLES[show.after]); show.bubbleT = 1.9; show.bubbleGap = 9;
  }
  show.godK = Math.min(1, show.godK + dt / 2);
  const red = show.after === 'dump';
  show.god.grow(smooth(show.godK), { red });
  if (show.godK < 1) {
    fx.godTrail(V.a.set(show.godX, show.godFrom, -0.3), smooth(show.godK), red);
    shake(dt * 2.2);
  }
};

const pose = { mode: 'idle', speed: 0, vy: 0, sinceLand: 9, landPower: 0, lev: 0, onRed: false };
const updateHero = (dt, t) => {
  const { player: p, phase, lev, tempo } = sim.state;
  pose.mode = phase === 'title' ? 'idle' : phase === 'moon' ? 'sold' : phase === 'sold'
    ? (show.phaseT > 1.4 ? (show.after === 'pump' ? 'gape' : 'celebrate') : 'sold') : p.mode;
  pose.speed = phase === 'run' ? 7.2 * tempo : 0;
  pose.vy = p.vy; pose.sinceLand = p.sinceLand; pose.landPower = p.landPower; pose.lev = lev; pose.onRed = p.onRed;
  hero.group.position.set(p.x, p.y, HERO_Z);
  hero.setYaw(phase === 'title' || pose.mode === 'sold' || pose.mode === 'celebrate' ? -0.75 : 0);
  hero.update(dt, t, pose);
};

const updateBubble = (dt) => {
  show.bubbleGap -= dt;
  if (show.bubbleT <= 0) return;
  show.bubbleT -= dt;
  if (show.bubbleT <= 0) return hud.hideBubble();
  const s = toScreen(heroPos(V.a, 2.35));
  hud.bubble({ text: show.bubble, x: s.x, y: s.y });
};

const updateMilestones = () => {
  const next = MILESTONES[show.milestone];
  if (!next || sim.state.value < next[0]) return;
  let reached = show.milestone;
  while (MILESTONES[reached] && sim.state.value >= MILESTONES[reached][0]) reached++;
  const [, ...jokes] = MILESTONES[reached - 1];
  const [title, sub] = pick(jokes);
  if (!banner({ title, sub, kind: 'gold' }, false)) return; // too crowded: try again next frame
  show.milestone = reached;
  audio.milestone();
};

// Step quality down when the device cannot keep up; never bounce back up mid-game.
const quality = { level: 0, sum: 0, n: 0, warm: 0 };
const QUALITY = [[1.5, 2], [1.15, 2], [1, 1], [0.8, 0], [0.62, 0]];
const watchQuality = (ms) => {
  if (document.hidden || ms > 250 || quality.warm++ < 60) return;
  quality.sum += ms; quality.n++;
  if (quality.n < 50) return;
  const avg = quality.sum / quality.n;
  quality.sum = 0; quality.n = 0;
  if (avg < 20.5 || quality.level >= QUALITY.length - 1) return;
  const [dpr, level] = QUALITY[++quality.level];
  stage.setMaxDpr(dpr); world.setQuality(level);
  if (quality.level >= 2) stage.setShadowRate(2);
};

let last = 0; let clock = 0; let acc = 0;
const hudState = { value: 0, lev: 0, levProgress: 0, margin: 1, t: 0, mood: 0 };

const tick = (dt) => {
  clock += dt;
  show.hitstop -= dt;
  show.slow = Math.min(damp(show.slow, 1, 3.2, dt), lessonPace(sim.state, dt));
  const game = show.hitstop > 0 ? dt * 0.06 : dt * show.slow;
  if (!show.paused) acc += game;
  while (acc >= FIXED) { sim.step(FIXED); acc -= FIXED; }
  for (const e of sim.drain()) onEvent[e.type]?.(e);

  const s = sim.state;
  if (s.phase === 'moon') world.finale?.(clamp(show.phaseT / 2.6, 0, 1));
  if (s.phase === 'sold' || s.phase === 'dead' || s.phase === 'moon') {
    show.phaseT += dt;
    if (s.phase === 'sold') updateSold(dt);
    if (s.phase === 'moon' && !show.ended) { // the money climbs to ten times as much while he glides over
      const k = smooth(clamp((show.phaseT - 0.5) / 2.4, 0, 1));
      hudState.value = show.moon.from * (show.moon.value / show.moon.from) ** k; hud.update(hudState);
    }
    if (!show.ended && show.phaseT > show.endAt) finish();
  }
  if (s.phase === 'run') {
    show.coinT -= dt;
    updateMilestones();
    updateHints(s);
    show.maxLev = Math.max(show.maxLev, s.lev);
    if (s.margin < 0.3 && !show.marginSaid) { show.marginSaid = true; say('margin'); }
    if (s.margin > 0.6) show.marginSaid = false;
    if (!show.paused) audio.setIntensity(clamp(0.12 + s.lev / 7 * 0.8 + Math.max(0, s.mood) * 0.15, 0, 1));
    audio.setTempo(s.tempo);
    const target = s.lev >= 6 && s.candles.find((k) => !k.green && k.x > s.player.x + 3 && k.x < s.player.x + 19);
    fx.lasers(s.lev >= 6, hero.head, s.lev, target ? laserAt.set(target.x - target.w * 0.3, target.top, HERO_Z) : undefined);
    Object.assign(hudState, { canSell: s.canSell, saleCoins: saleCoins(s.value) * (save.hat === 'crown' ? 2 : 1), shield: s.shield, value: s.value, lev: s.lev, levProgress: s.levProgress, margin: s.margin, t: s.t, mood: s.mood, progress: s.progress, zone: s.zone, bestProgress: save.bestProgress });
    hud.update(hudState);
  }
  audio.margin(s.phase === 'run' ? s.margin : 1);
  fx.setSpeed?.(s.phase === 'run' ? clamp((s.tempo - 1) * 0.8 + s.lev / 14, 0, 1) : 0);

  updateHero(show.paused ? 0 : game, clock);
  outfit?.update(game, pose.speed);
  updateCamera(dt, clock);
  candles.update(game, clock, s);
  world.update(game, clock, { camera: stage.camera, x: s.player.x, y: s.player.y, seaY: s.seaY, heat: s.lev / 7, mood: s.mood, zone: s.zone, progress: s.progress, dark: s.dark, phase: s.phase });
  whale.update(game, clock, stage.camera);
  fx.update(game, clock);
  updateBubble(dt);

  show.aberration = damp(show.aberration, s.phase === 'run' ? s.lev * 0.004 : 0, 5, dt);
  stage.final.uniforms.uAberration.value = reduced ? 0 : show.aberration;
  stage.final.uniforms.uSaturation.value = damp(stage.final.uniforms.uSaturation.value, s.phase === 'dead' ? 0.82 : 1.08 + s.lev * 0.012, 3, dt);
  stage.render(dt);
};

const frame = (now) => {
  requestAnimationFrame(frame);
  if (window.__omc.paused) return;
  const ms = now - last; last = now;
  watchQuality(ms);
  tick(clamp(ms / 1000, 0.001, 0.05));
};

const boot = async () => {
  hud = createHud({ handleStart, handleSell, handleRestart: () => handleRestart(), handleMute, handleShop, handleCloseShop, handlePreview, handleBuy,
    handleWear, handleDaily, handlePause, handleResume, handleQuit: toTitle,
    handlePicture, handleSavePicture, handleCode, handleSame });
  hud.setMuted(save.muted); audio.setMuted(save.muted);
  hud.loading(0.1);
  const hats = loadHats();
  stage = createStage(canvas);
  world = createWorld(stage);
  hud.loading(0.35);
  world.onStrike = (strike) => audio.thunder?.(strike);
  candles = createCandles(stage);
  fx = createFx(stage);
  stage.warmUp(); // no waiting: the driver works while the models download
  const parts = [loadDegen(stage), createWhale(stage)];
  let done = 0;
  for (const p of parts) p.then(() => hud.loading(0.4 + 0.25 * ++done), () => {});
  [hero, whale] = await Promise.all([...parts, world.ready, candles.ready]);
  stage.scene.add(hero.group);
  outfit = createOutfit(hero, await hats);
  dress();
  prepareRun();

  cam.shot = 'title'; cam.time = 0.01;
  await stage.warmUp();
  tick(1 / 60);
  stage.rehearse();
  tick(1 / 60);
  await hud.warmUp?.();
  hud.loading(1);
  showTitle();
  canvas.addEventListener('pointerdown', handlePointerDown);
  addEventListener('pointerup', handlePointerUp);
  addEventListener('pointercancel', handlePointerUp);
  addEventListener('blur', handlePointerUp);
  addEventListener('keydown', handleKeyDown);
  document.addEventListener('visibilitychange', handleVisibility);
  addEventListener('keyup', handleKeyUp);
  Object.assign(window, { __omc: { paused: false, handlePicture, handleSavePicture, handleCode, handleSame, toTitle, meta, outfit, handlePause, handleResume, handleShop, handleDaily, sim, stage, show, tick, hero, world, candles, fx, whale, hud, quality }, __stage: stage, __ready: true });
  last = performance.now();
  requestAnimationFrame(frame);
};

boot().catch((e) => { console.error(e); hud?.fail?.(e); });

import * as THREE from 'three';
import { createStage } from './stage.js';
import { createSim, H, R } from './sim.js';
import { createScenery } from './scenery.js';
import { createCrowd, CLOTHS } from './crowd.js';
import { createFlippers } from './flippers.js';
import { loadDegen } from './degen.js';
import { createAudio } from './audio.js';
import { createSfx } from './sfx.js';
import { SAY, NEWS, RIVAL, CAUGHT, pick } from './words.js';

const $ = (s) => document.querySelector(s);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, k) => a + (b - a) * k;
const money = (v) => (v >= 1e9 ? `$${(v / 1e9).toFixed(2)}B` : v >= 1e7 ? `$${(v / 1e6).toFixed(1)}M` : `$${Math.round(v).toLocaleString('en-US')}`);
const store = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } } };

const canvas = $('#game');
const stage = createStage(canvas);
const { camera, final } = stage;
const sim = createSim(Date.now() % 1e6);
const S = sim.state;
const scenery = createScenery(stage);
const crowd = createCrowd(stage.scene, 190);
const flippers = createFlippers(stage);
const audio = createAudio();
const sfx = createSfx();
let hero = null;

// ---------------------------------------------------------------- input: hold = eyes open and hand on the thread

const hand = { down: false, y: 0, from: 0, target: 0.07, keys: new Set() };
let waiting = true; // the night only starts when you first take the thread
let mode = 'title'; // title, play, result, over
const reach = () => Math.max(300, stage.size.h) * 0.62;

const grab = (y) => { hand.down = true; hand.y = y; hand.from = S.p; hand.target = S.p; if (S.phase === 'play') { waiting = false; sfx.lid(true); } };
const letGo = () => { if (!hand.down) return; hand.down = false; hand.target = S.p; if (S.phase === 'play') sfx.lid(false); };
const handleDown = (e) => {
  if (e.target.closest('button')) return;
  audio.unlock(); sfx.unlock();
  if (mode === 'title') return void begin();
  if (mode === 'result') { if (S.phase === 'result' && resultT > 1) nextCandle(); return; }
  if (mode === 'play') { canvas.setPointerCapture?.(e.pointerId); grab(e.clientY); }
};
const handleMove = (e) => { if (hand.down) hand.target = clamp(hand.from + (hand.y - e.clientY) / reach(), 0.05, 1); };
const handleKey = (e) => {
  if (e.repeat) return;
  const { code } = e;
  if (code === 'Enter' && e.target.closest?.('button')) return;
  if (['ArrowUp', 'ArrowDown', 'Space', 'KeyS', 'Enter'].includes(code)) e.preventDefault();
  audio.unlock(); sfx.unlock();
  if (code === 'Enter' || code === 'Space') { if (mode === 'title') begin(); else if (mode === 'result' && resultT > 1) nextCandle(); else if (mode === 'over') begin(); }
  if (mode === 'play' && ['ArrowUp', 'ArrowDown', 'KeyS'].includes(code)) { if (!hand.keys.size) grab(0); hand.keys.add(code); }
};
const handleKeyUp = (e) => { if (hand.keys.delete(e.code) && !hand.keys.size) letGo(); };
addEventListener('pointerdown', handleDown);
addEventListener('pointermove', handleMove);
addEventListener('pointerup', letGo); addEventListener('pointercancel', letGo); addEventListener('blur', () => { hand.keys.clear(); letGo(); });
addEventListener('keydown', handleKey); addEventListener('keyup', handleKeyUp);
addEventListener('contextmenu', (e) => e.preventDefault());

// ---------------------------------------------------------------- words on screen

const hud = { value: $('.value'), people: $('.people'), total: $('.total b'), hint: $('.hint'), card: $('.card'), title: $('.title'), warn: $('.warn') };
let hintUntil = 0; let clock = 0;
const hint = (text, seconds = 4) => { hud.hint.textContent = text; hud.hint.classList.toggle('on', Boolean(text)); hintUntil = clock + seconds; };
const taught = new Set((store.get('whale.taught') || '').split(',').filter(Boolean));
const teach = (key, text, seconds = 5) => { if (taught.has(key)) return false; taught.add(key); store.set('whale.taught', [...taught].join(',')); hint(text, seconds); return true; };

const bubbles = Array.from({ length: 6 }, () => { const el = document.createElement('p'); el.className = 'say'; $('.says').append(el); return { el, id: 0, until: 0, w: 0 }; });
const say = (list, id = 0, kind = '', seconds = 1.9) => {
  const b = bubbles.find((q) => q.until < clock) || (kind ? bubbles.reduce((a, q) => (q.until < a.until ? q : a)) : null);
  if (!b) return;
  const on = S.people.filter((q) => q.state === 'on' && !q.hero && !bubbles.some((o) => o.id === q.id && o.until > clock));
  const q = id ? S.people.find((o) => o.id === id) : on[Math.floor(Math.random() * on.length)];
  if (!q) return;
  b.id = q.id; b.until = clock + seconds; b.el.textContent = pick(list); b.el.className = `say on ${kind}`; b.w = b.el.offsetWidth / 2;
};

// Where a point of the world ends up on the glass, including the bulge of the eye.
const v3 = new THREE.Vector3();
const toScreen = (x, y, z) => {
  v3.set(x, y, z).project(camera);
  const fish = final.uniforms.uFish.value; const a = camera.aspect; let [dx, dy] = [v3.x, v3.y];
  for (let i = 0; i < 4; i += 1) { const far = clamp(((dx * a) ** 2 + dy ** 2) / (a * a + 1), 0, 1); const s = lerp(1 - fish, 1, far); dx = v3.x / s; dy = v3.y / s; }
  return [(dx * 0.5 + 0.5) * stage.size.w, (0.5 - dy * 0.5) * stage.size.h];
};

// ---------------------------------------------------------------- flow

let gaze = 3; let resultT = 0; let slow = 0; let lean = 0; let shake = 0; let nextChat = 2; let lid = 0; let shutFor = 0; let cashShown = 0; let landed = 0;
const resetView = () => { hand.down = false; hand.keys.clear(); hand.target = 0.07; waiting = true; lean = 0; slow = 0; landed = 0; cashShown = 0; hud.card.classList.remove('on'); hud.warn.classList.remove('on'); for (const b of bubbles) { b.until = 0; b.el.className = 'say'; } };
const begin = () => {
  sim.newNight(Date.now() % 1e6); sim.drain(); resetView(); mode = 'play'; lid = 0;
  document.body.dataset.mode = 'play'; hud.total.textContent = '$0';
  audio.setZone(0); audio.startMusic(); audio.ui();
  hint('Hold and slowly pull up', 99);
};
const nextCandle = () => {
  sim.next(); sim.drain(); resetView(); mode = 'play'; lid = 0; document.body.dataset.mode = 'play';
  audio.setZone(S.level % 4); audio.ui(); hint(S.level < 2 ? 'One more candle. Hold and pull up' : 'One more candle', 99);
};
const showCard = (kind, big, small, news, button) => {
  hud.card.dataset.kind = kind; $('.card-big').textContent = big; $('.card-small').textContent = small; $('.card-news').textContent = news; $('.card-go').textContent = button;
  hud.card.classList.add('on'); hint('', 0);
};
const handleGo = () => { audio.unlock(); sfx.unlock(); if (mode === 'title' || mode === 'over') begin(); else if (mode === 'result') nextCandle(); };
$('.start').addEventListener('click', handleGo); $('.card-go').addEventListener('click', handleGo);
const setMuted = (m) => { audio.setMuted(m); sfx.setMuted(m); $('.mute').setAttribute('aria-pressed', String(m)); $('.mute').textContent = m ? 'Sound off' : 'Sound on'; store.set('whale.muted', m ? '1' : ''); };
const handleMute = () => setMuted($('.mute').getAttribute('aria-pressed') !== 'true');
$('.mute').addEventListener('click', handleMute);
const best = () => +(store.get('whale.best') || 0);

const HANDLE = {
  join: () => { sfx.join(S.crowd); if (Math.random() < 0.07) say(SAY.join); },
  dip: () => { say(SAY.dip); say(SAY.dip); },
  shake: ({ n, more }) => {
    audio.levelUp(Math.min(7, n)); scenery.candle.u.uFlash.value = 1.2; say(SAY.shake, 0, 'good'); say(SAY.shake, 0, 'good'); say(SAY.shake, 0, 'good');
    if (!teach('shake', `They bought the dip! ${more} more are coming`)) hint(`Bought the dip: ${more} more`, 1.8);
  },
  tell: () => { sfx.tell(); say(SAY.tell, 0, 'odd', 1.7); if (!taught.has('hide2')) { hint('They heard something. Let go to shut your eyes!', 2.6); if (taught.has('hide')) taught.add('hide2'); taught.add('hide'); } },
  look: () => { if (hand.down) sfx.look(); },
  unlook: ({ hidden }) => {
    say(hidden ? SAY.hidden : SAY.close, 0, hidden ? '' : 'odd');
    if (hidden && !teach('dip', 'Good. Now dip a little, then pull higher', 7) && !hand.down) hint('Safe. Hold again', 1.6);
  },
  bored: () => { if (Math.random() < 0.4) say(SAY.bored); sfx.chute(); },
  left: () => { sfx.chute(); if (Math.random() < 0.12) say(SAY.left); },
  flung: ({ id }) => { say(SAY.flung, id); teach('fast', 'Too fast! They fall off', 2.5); },
  rival: () => { audio.whale(); hud.warn.textContent = 'Another whale is coming. Slam it down now!'; hud.warn.classList.add('on'); },
  slam: ({ whose, crowd: n }) => {
    slow = 0.75; hud.warn.classList.remove('on'); hint('', 0); sfx.scream(n); audio.godDump();
    for (let i = 0; i < 5; i += 1) say(SAY.slam, 0, 'odd', 1.6);
    if (whose === 'rival') { hud.warn.textContent = 'He was faster'; hud.warn.classList.add('on'); }
    navigator.vibrate?.(30);
  },
  land: ({ x, y, z, n }) => {
    landed = n; sfx.thud(n); shake = Math.min(1, shake + 0.09);
    if (S.whose === 'you') { scenery.money.burst(x, y, z, n < 60 ? 4 : 2); if (n % 3 === 0) audio.coin(n % 12); }
    if (n === 1) { sfx.boom(); scenery.hitSea(); shake = 1; navigator.vibrate?.(60); }
  },
  heroLand: () => { shake = Math.min(1, shake + 0.4); say(SAY.hero, S.hero.id, 'hero', 3.5); },
  result: (r) => {
    mode = 'result'; resultT = 0; document.body.dataset.mode = 'result'; hud.warn.classList.remove('on');
    hud.total.textContent = money(S.total);
    if (r.kind === 'win') { audio.sell(true); showCard('win', `+${money(r.cash)}`, `${r.crowd} people wiped out`, pick(NEWS), 'One more candle'); } else { audio.denied(); showCard('rival', 'He was faster', `The other whale got ${money(r.lost)}`, pick(RIVAL), 'One more candle'); }
  },
  spotted: () => { shake = 1; audio.liquidated(); sfx.look(); hud.warn.textContent = 'They saw you!'; hud.warn.classList.add('on'); hint('', 0); for (let i = 0; i < 6; i += 1) say(SAY.spotted, 0, 'odd', 2.8); navigator.vibrate?.([40, 60, 120]); },
  over: () => {
    mode = 'over'; document.body.dataset.mode = 'over'; hud.warn.classList.remove('on');
    const record = S.total > best(); if (record) store.set('whale.best', S.total);
    showCard('over', S.total ? money(S.total) : 'They saw you', S.total ? `${S.caught} people, ${S.level + 1} candles${record ? '. New record!' : `. Best: ${money(best())}`}` : 'Shut your eyes when they look up', pick(CAUGHT), 'One more candle');
  },
};

// ---------------------------------------------------------------- drawing

let heroStare = 0;
const looks = new Map();
const lookAt = new THREE.Vector3(); const mouth = new THREE.Vector3();
const drawCrowd = (dt, t) => {
  const g = S.glance?.state; const slamming = S.phase === 'slam'; const panic = S.phase === 'spotted';
  const all = mode === 'title' || panic ? 1.01 : slamming ? 0.9 : g === 'look' ? 0.86 : g === 'tell' ? 0.14 : 0;
  crowd.begin(t);
  for (const q of S.people) {
    if (q.hero && hero) continue;
    let k = looks.get(q.id);
    if (!k) { k = { look: 0, cheer: 0, flail: 0, yaw: Math.atan2(-q.sx, -q.sz) + (q.seed - 0.5) * 1.6 }; looks.set(q.id, k); }
    const air = q.state === 'on' && q.falling && q.y > S.p * H + 0.5;
    const want = q.eager < all && q.state === 'on' ? 1 : 0;
    k.look += (want - k.look) * (1 - Math.exp(-dt * (want ? 9 : 5)));
    const happy = S.phase === 'play' && S.v > 0.02 && q.state === 'on' && q.seed > 0.35 ? 0.85 : 0;
    k.cheer += (happy - k.cheer) * (1 - Math.exp(-dt * 6));
    const wild = air || q.state === 'fall' || q.state === 'chute' || (panic && q.state === 'on') ? 1 : 0;
    k.flail += (wild - k.flail) * (1 - Math.exp(-dt * 10));
    const toYou = Math.atan2(camera.position.x - q.x, camera.position.z - q.z);
    const yaw = k.yaw + Math.atan2(Math.sin(toYou - k.yaw), Math.cos(toYou - k.yaw)) * Math.max(k.look, 0.25);
    const hop = q.state === 'on' && !air ? Math.abs(Math.sin(t * 7 + q.seed * 9)) * 0.28 * k.cheer : 0;
    const tilt = q.state === 'climb' && q.depth > 0 ? -0.5 : air ? Math.sin(t * 5 + q.seed * 9) * 0.5 : 0;
    crowd.push(q.x, q.y + hop, q.z, yaw, 0.92 + q.seed * 0.22, CLOTHS[q.id % CLOTHS.length], k.look, k.cheer, k.flail, q.seed, tilt);
    if (q.state === 'chute') crowd.chute(q.x, q.y, q.z, clamp(q.t * 2.6 - 0.5, 0.05, 1), t * 0.6 + q.seed * 6);
  }
  crowd.end();
  if (looks.size > 600) looks.clear();
};

const drawHero = (dt, t) => {
  if (!hero || !S.hero) return;
  const q = S.hero; const top = S.p * H; const air = q.y > top + 0.4;
  hero.group.position.set(q.x, q.y, q.z);
  const down = S.phase === 'slam' || S.phase === 'result';
  const pose = air ? 'fall' : down ? 'idle' : S.phase === 'spotted' || S.glance?.state === 'look' ? 'gape' : S.phase === 'play' && S.v > 0.02 ? 'celebrate' : 'idle';
  hero.setYaw(0); hero.group.scale.setScalar(1.22);
  const stare = mode === 'title' || pose === 'gape' || pose === 'fall' || down ? 1 : 0;
  heroStare += (stare - heroStare) * (1 - Math.exp(-dt * 8));
  hero.update(dt, t, { mode: mode === 'title' ? 'gape' : pose, vy: air ? -8 : 0, speed: 0, lev: 0, onRed: S.phase === 'slam', sinceLand: air ? 9 : 1, landPower: 0.8 });
  // Seen from this high up he would be nothing but hair, so he bends his neck further than a man should.
  hero.bones.head.rotateX(-0.75 * heroStare - 0.2); hero.bones.head.updateMatrixWorld(true);
};

const placeCamera = (dt, t) => {
  const top = S.p * H; // They hang in front of your eye first. Only then you bend down after them.
  const after = S.phase === 'result' || (S.phase === 'slam' && S.slamT > 0.95);
  lean += ((after ? 1 : 0) - lean) * (1 - Math.exp(-dt * (after ? 1.7 : 5)));
  const tall = camera.aspect < 0.8;
  shake *= Math.exp(-dt * 5);
  const j = shake * 0.35;
  camera.position.set(Math.sin(t * 0.31) * 0.5 + (Math.random() - 0.5) * j, 62 + Math.sin(t * 0.47) * 0.5 - lean * 22 + (Math.random() - 0.5) * j, (tall ? 15 : 14) + lean * 3);
  // During the slam the eye stays on the people, not on the candle that has already gone.
  let sum = 0; let n = 0;
  if (S.phase === 'slam') for (const q of S.people) if (q.falling) { sum += q.y; n += 1; }
  gaze = lerp(gaze, n ? Math.max(top, sum / n - 2) : top, 1 - Math.exp(-dt * (S.phase === 'slam' ? 14 : 30)));
  lookAt.set(0, lerp(gaze, 2, 0.12) + 0.4, tall ? 0.6 : 0.2);
  camera.lookAt(lookAt);
  camera.rotation.z += Math.sin(t * 0.23) * 0.012;
};

const setLid = (dt) => {
  // Open while you hold. A narrow slit is left when you let go, so you can peek.
  const free = mode !== 'play' || S.phase !== 'play';
  const want = free ? 1 : hand.down ? 1 : waiting ? 0.42 : 0.23;
  lid += (want - lid) * (1 - Math.exp(-dt * (want < lid ? 26 : 13)));
  shutFor = want < 0.3 ? shutFor + dt : 0;
  final.uniforms.uLid.value = lid;
  // The eye bulges for a moment when it opens and when everything drops.
  final.uniforms.uFish.value = 0.2 + 0.22 * clamp(1 - lid, 0, 1) + (S.phase === 'slam' ? 0.14 * Math.exp(-S.slamT * 2.5) : 0);
  const alarm = S.phase === 'spotted' ? 1 : S.phase === 'play' ? clamp((S.exposure || 0) * 1.1 + (S.hot ? 0.25 + 0.15 * Math.sin(clock * 30) : 0), 0, 1) : 0;
  const u = final.uniforms.uAlarm; u.value += (alarm - u.value) * (1 - Math.exp(-dt * 12));
  document.body.classList.toggle('shut', want < 0.3);
};

const drawWords = (dt) => {
  if (clock > hintUntil) hud.hint.classList.remove('on');
  for (const b of bubbles) {
    if (!b.id) continue;
    const q = S.people.find((o) => o.id === b.id);
    if (b.until < clock || !q) { b.id = 0; b.until = 0; b.el.className = 'say'; continue; }
    const [x, y] = toScreen(q.x, q.y + 1.9, q.z);
    b.el.style.visibility = y < 70 || y > stage.size.h ? 'hidden' : 'visible';
    b.el.style.transform = `translate(${clamp(x, b.w + 10, stage.size.w - b.w - 10).toFixed(1)}px, ${clamp(y, stage.size.w < 560 ? 172 : 142, stage.size.h - 90).toFixed(1)}px) translate(-50%, -100%)`;
  }
  const inSlam = S.phase === 'slam';
  const goal = inSlam ? S.cash : S.value || 0;
  cashShown = Math.abs(goal - cashShown) < 1 ? goal : lerp(cashShown, goal, 1 - Math.exp(-dt * (inSlam ? 14 : 8)));
  hud.value.textContent = money(cashShown);
  const n = inSlam ? landed : S.crowd || 0;
  hud.people.textContent = inSlam ? `${n} wiped out` : n === 1 ? '1 person on it' : `${n} people on it`;
  if (mode === 'play' && S.phase === 'play' && !waiting) {
    nextChat -= dt;
    if (nextChat < 0) { nextChat = 1.1 + Math.random() * 1.6; if (S.v > 0.015) say(SAY.pump); }
    if (S.p > 0.13) teach('slow', 'Slowly. Greedy people climb on', 5);
    if (S.p > 0.5 && S.crowd > 24 && S.glance.state === 'calm' && taught.has('shake')) teach('slam', 'Flick down fast to drop them all', 6);
  }
};

let last = performance.now(); let t = 0;
const tick = (dtReal) => {
  clock += dtReal; resultT += dtReal;
  slow = Math.max(0, slow - dtReal);
  const dt = dtReal * (slow > 0 ? 0.5 : 1);
  t += dt;
  if (hand.keys.size) { const up = hand.keys.has('ArrowUp') ? 0.16 : 0; const down = hand.keys.has('KeyS') ? 3 : hand.keys.has('ArrowDown') ? 0.45 : 0; hand.target = clamp(hand.target + (up - down) * dtReal, 0.05, 1); }
  if (!(mode === 'play' && waiting) && mode !== 'title') {
    const steps = Math.max(1, Math.round(dt * 120));
    for (let i = 0; i < steps; i += 1) sim.step(dt / steps, { target: hand.down ? hand.target : S.p, open: hand.down });
  }
  for (const e of sim.drain()) HANDLE[e.type]?.(e);
  placeCamera(dtReal, t); setLid(dtReal);
  const top = S.p * H; const red = S.phase === 'slam' || S.phase === 'result' || S.v < -0.04 ? 1 : 0;
  scenery.update(dt, t, { top, red, heat: clamp((S.p || 0) * 0.7 + (S.shakes || 0) * 0.08, 0, 1) });
  mouth.set(0, -5, -7).applyMatrix4(camera.matrixWorld); scenery.money.update(dt, mouth);
  drawCrowd(dt, t); drawHero(dt, t);
  flippers.update(dtReal, t, { top, v: S.v || 0, hold: mode === 'title' || (hand.down && S.phase === 'play'), slam: S.phase === 'slam' });
  sfx.update({ p: S.p, v: S.v || 0, crowd: S.crowd || 0, hold: hand.down, shut: shutFor > 0 });
  audio.setIntensity(S.phase === 'play' && !waiting ? clamp(S.p * 0.9 + (S.exposure || 0) * 0.3, 0, 1) : 0.1);
  drawWords(dtReal);
  stage.render(dtReal);
};
const frame = (now) => { const dt = clamp((now - last) / 1000, 0.001, 0.05); last = now; if (!window.__hold) tick(dt); requestAnimationFrame(frame); };

const boot = async () => {
  setMuted(store.get('whale.muted') === '1');
  // The title picture: a full candle, and everybody is looking at you.
  sim.newNight(3); S.glance.next = 1e9; S.rival.at = 1e9;
  for (let i = 0; i < 1000; i += 1) sim.step(1 / 60, { target: 0.07 + i * 0.00077, open: true });
  sim.drain(); S.phase = 'title'; S.v = 0;
  try { hero = await loadDegen(stage); } catch (e) { console.warn('hero missing', e); }
  await stage.warmUp();
  document.body.dataset.mode = 'title';
  window.__ready = true;
  requestAnimationFrame((n) => { last = n; requestAnimationFrame(frame); });
};
window.__game = { S, sim, hand, tick, grab, letGo, stage, begin, nextCandle, get mode() { return mode; } };
window.__stage = stage;
boot();

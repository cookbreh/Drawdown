import * as THREE from 'three';
import { createStage } from './stage.js';
import { createSim, heliX, H, R } from './sim.js';
import { createScenery } from './scenery.js';
import { createCrowd, clothOf, KIND } from './crowd.js';
import { createThings, PLACES } from './things.js';
import { createVisitors } from './visitors.js';
import { CROWDS, ITEMS, itemAt, trick } from './deck.js';
import { icon } from './icons.js';
import { createFlippers } from './flippers.js';
import { loadDegen } from './degen.js';
import { createAudio } from './audio.js';
import { createSfx } from './sfx.js';
import { SAY, CROWD_SAY, EVENT_SAY, HEADLINES, NEWS, RIVAL, CAUGHT, BROKE, CLOSE, pick } from './words.js';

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
const audio = createAudio();
const sfx = createSfx();
let hero = null; let flippers = null; let things = null; let visitors = null; // built once the lettering for the signs is there

// ---------------------------------------------------------------- input: hold = eyes open and hand on the thread

const hand = { down: false, id: null, y: 0, from: 0, target: 0.07, keys: new Set() };
let waiting = true; // the night only starts when you first take the thread
let mode = 'title'; // title, play, result, tricks, over
const reach = () => Math.max(300, stage.size.h) * 0.62;

const grab = (y) => { hand.down = true; hand.y = y; hand.from = S.p; hand.target = S.p; if (S.phase === 'play') { if (waiting) hintUntil = Math.min(hintUntil, clock + 1.4); waiting = false; sfx.lid(true); } };
const letGo = () => { if (!hand.down) return; hand.down = false; hand.target = S.p; if (S.phase === 'play') sfx.lid(false); };
let downIn = ''; // the screen on which the finger came down; a button only counts if it was already there
const handleDown = (e) => {
  if (e.target.closest('button')) { downIn = mode; return; }
  audio.unlock(); sfx.unlock();
  downIn = mode;
  if (mode === 'title') begin();
  if (mode === 'result') { if (resultT > 0.7) toTricks(); return; }
  if (mode === 'play' && !hand.down) { try { canvas.setPointerCapture?.(e.pointerId); } catch { /* finger already gone */ } hand.id = e.pointerId; grab(e.clientY); }
};
const handleMove = (e) => { if (hand.down && hand.id === e.pointerId) hand.target = clamp(hand.from + (hand.y - e.clientY) / reach(), 0.05, 1); };
const handleKey = (e) => {
  if (e.repeat) return;
  const { code } = e;
  if ((code === 'Enter' || code === 'Space') && e.target.closest?.('button')) return;
  if (['ArrowUp', 'ArrowDown', 'Space', 'KeyS', 'Enter'].includes(code)) e.preventDefault();
  audio.unlock(); sfx.unlock();
  if (code === 'Enter' || code === 'Space') { if (mode === 'title') begin(); else if (mode === 'result' && resultT > 0.7) toTricks(); else if (mode === 'over' && resultT > 0.7) begin(); }
  if (mode === 'tricks' && ['Digit1', 'Digit2', 'Digit3'].includes(code)) handlePick(S.offer[+code.at(-1) - 1]);
  if (mode === 'play' && ['ArrowUp', 'ArrowDown', 'KeyS'].includes(code)) { if (hand.id !== null) return; if (!hand.keys.size) grab(0); hand.keys.add(code); }
};
const handleKeyUp = (e) => { if (hand.keys.delete(e.code) && !hand.keys.size) letGo(); };
addEventListener('pointerdown', handleDown);
addEventListener('pointermove', handleMove);
const handleUp = (e) => { if (hand.id === e.pointerId) { hand.id = null; letGo(); } };
addEventListener('pointerup', handleUp); addEventListener('pointercancel', handleUp); addEventListener('blur', () => { hand.keys.clear(); hand.id = null; letGo(); });
addEventListener('keydown', handleKey); addEventListener('keyup', handleKeyUp);
addEventListener('contextmenu', (e) => e.preventDefault());

// ---------------------------------------------------------------- words on screen

const goal = { box: $('.goal'), bar: $('.goal i b'), saved: $('.goal i s'), over: null, id: '', name: $('.goal-name'), price: $('.goal-price') };
const intro = { box: $('.intro'), name: $('.intro-name'), text: $('.intro-text') };
const hud = { value: $('.value'), people: $('.people'), total: $('.total b'), hint: $('.hint'), card: $('.card'), title: $('.title'), warn: $('.warn') };
let hintUntil = 0; let clock = 0;
const soon = []; const later = (seconds, fn) => soon.push([clock + seconds, fn]);
let dangerUntil = 0; const coach = $('.coach');
const hint = (text, seconds = 4, danger = false) => {
  if (!danger && text && clock < dangerUntil) return;
  dangerUntil = danger ? clock + seconds : text ? dangerUntil : 0; hud.hint.textContent = text; hud.hint.classList.toggle('on', Boolean(text)); hintUntil = clock + seconds; };
const taught = new Set((store.get('whale.taught') || '').split(',').filter(Boolean));
const teach = (key, text, seconds = 5) => { if (taught.has(key) || clock < dangerUntil) return false; taught.add(key); store.set('whale.taught', [...taught].join(',')); hint(text, seconds); return true; };

const bubbles = Array.from({ length: 6 }, () => { const el = document.createElement('p'); el.className = 'say'; $('.says').append(el); return { el, id: 0, until: 0, w: 0, x: 0, y: 0, push: 0, fresh: true }; });
// Half of the time people talk like the kind of people they are.
const own = (list) => (CROWD_SAY[S.crowdKind] && Math.random() < 0.55 ? CROWD_SAY[S.crowdKind] : list);
const say = (list, id = 0, kind = '', seconds = 1.9) => {
  if (!kind && stage.size.w < 560 && bubbles.filter((q) => q.until > clock).length > 3) return; // small screens: leave room for the crowd
  const b = bubbles.find((q) => q.until < clock) || (kind ? bubbles.reduce((a, q) => (q.until < a.until ? q : a)) : null);
  if (!b) return;
  const on = S.people.filter((q) => q.state === 'on' && !q.hero && !bubbles.some((o) => o.id === q.id && o.until > clock));
  const q = id ? S.people.find((o) => o.id === id) : on[Math.floor(Math.random() * on.length)];
  if (!q) return;
  b.id = q.id; b.fresh = true; b.until = clock + seconds; b.el.textContent = pick(list); b.el.className = `say on ${kind}`; b.w = b.el.offsetWidth / 2;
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

let countdown = 0; let chop = 0; let gaze = 3; let resultT = 0; let slow = 0; let lean = 0; let shake = 0; let nextChat = 2; let lid = 0; let shutFor = 0; let cashShown = 0; let landed = 0;
const resetView = () => { crowd.dress(S.crowdKind); hand.down = false; hand.id = null; hand.keys.clear(); hand.target = 0.07; visitors.clear(); coach.classList.remove('on'); waiting = true; lean = 0; slow = 0; landed = 0; cashShown = 0; hud.card.classList.remove('on'); hud.warn.classList.remove('on'); $('.breaking').classList.remove('on'); goal.id = ''; for (const b of bubbles) { b.until = 0; b.el.className = 'say'; } };
const introduce = () => { const c = CROWDS[S.crowdKind]; intro.name.textContent = c.name; intro.text.textContent = c.text; intro.box.classList.add('on'); };
const begin = () => {
  sim.newNight(Date.now() % 1e6); sim.drain(); resetView(); mode = 'play'; lid = 0; things.clear(); flippers.strip(); intro.box.classList.remove('on');
  document.body.dataset.mode = 'play'; hud.total.textContent = '$0'; $('.owned').innerHTML = '';
  audio.setZone(0); audio.startMusic(); audio.ui();
  hint('Hold and slowly pull up', 99);
};
const toTricks = () => {
  if (mode !== 'result') return;
  if (!S.offer) return void nightOver(S.result.paid ? 'moon' : 'broke');
  mode = 'tricks'; resultT = 0; document.body.dataset.mode = 'tricks'; hud.card.classList.remove('on'); sfx.pop();
  $('.picks').innerHTML = S.offer.map((id) => { const t = trick(id); return `<button type="button" class="pick" data-id="${id}">${icon(id)}<b>${t.name}</b><span>${t.text}</span></button>`; }).join('');
  const c = CROWDS[S.nextKind]; $('.tricks-next').innerHTML = `Next candle: <b>${c.name}.</b> ${c.text}`;
};
const handlePick = (id) => { if (mode !== 'tricks' || resultT < 0.45 || !id) return; sfx.pick(); nextCandle(id); };
$('.picks').addEventListener('click', (e) => (e.detail && downIn !== 'tricks') || handlePick(e.target.closest('.pick')?.dataset.id));
const nextCandle = (id = S.offer?.[0]) => {
  sim.next(id); sim.drain(); $('.owned').innerHTML = S.tricks.map(icon).join(''); resetView(); mode = 'play'; lid = 0; document.body.dataset.mode = 'play';
  audio.setZone(S.level % 4); hint('Hold and pull up', 99); introduce();
};
const showCard = (kind, big, small, news, button) => {
  hud.card.dataset.kind = kind; $('.card-big').textContent = big; $('.card-small').textContent = small; $('.card-news').textContent = news; $('.card-go').textContent = button; $('.card-go').hidden = !button;
  hud.card.classList.add('on'); hint('', 0);
};
const handleGo = (e) => { audio.unlock(); sfx.unlock(); if (e.detail && downIn !== mode) return; if (mode === 'title' || (mode === 'over' && resultT > 0.5)) begin(); else if (mode === 'result') toTricks(); };
$('.start').addEventListener('click', handleGo); $('.card-go').addEventListener('click', handleGo);
const setMuted = (m) => { audio.setMuted(m); sfx.setMuted(m); $('.mute').setAttribute('aria-pressed', String(m)); $('.mute').textContent = m ? 'Sound off' : 'Sound on'; store.set('whale.muted', m ? '1' : ''); };
const handleMute = (e) => { if (e.detail) e.currentTarget.blur(); setMuted($('.mute').getAttribute('aria-pressed') !== 'true'); };
$('.mute').addEventListener('click', handleMute);
const best = () => +(store.get('whale.best') || 0);
const far = () => +(store.get('whale.far') || 0);
const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const listed = (ids) => ids.map((id) => ITEMS.find((i) => i.id === id).name).join(', ').replace(/, ([^,]*)$/, ' and $1');
const nightOver = (why) => {
  mode = 'over'; resultT = 0; document.body.dataset.mode = 'over'; hud.warn.classList.remove('on');
  const got = S.bought.length; const record = got > far() || (got === far() && S.total > best());
  if (got > far()) store.set('whale.far', got); if (S.total > best()) store.set('whale.best', S.total);
  const tally = `${got ? `You bought ${listed(S.bought)}.` : 'You bought nothing.'} ${record && got ? 'Your best night!' : far() ? `Best night: ${count(far(), 'thing', 'things')}.` : ''}`;
  if (why === 'moon') { audio.sell(true); showCard('moon', 'The moon is yours', 'You bought everything there is. It is mostly dust.', `${S.caught} people paid for it.`, 'One more night'); return; }
  if (why === 'broke') { audio.denied(); const short = S.item.price - S.result.had; showCard('over', 'Too poor', `${money(short)} short of ${S.item.name}. ${tally}`, pick(short < S.item.price * 0.4 ? CLOSE : BROKE), 'One more night'); return; }
  showCard('over', 'They saw you', `${tally}`, S.total ? pick(CAUGHT) : 'Let go when they look up. Your eyes shut.', 'One more night');
};
const EVENT = {
  news: () => { sfx.news(); $('.breaking span').textContent = pick(HEADLINES); $('.breaking').classList.add('on'); later(3.4, () => $('.breaking').classList.remove('on')); say(EVENT_SAY.news); say(EVENT_SAY.news); },
  dark: () => { sfx.dark(); for (let i = 0; i < 4; i += 1) say(EVENT_SAY.dark, 0, '', 3); hint('The candle went out. They cannot see you!', 4); },
  gull: () => { sfx.gull(3); hint('A seagull. Blink twice to scare it off', 5); say(EVENT_SAY.gull, 0, 'odd'); },
  dog: () => { sfx.dog(); for (let i = 0; i < 6; i += 1) say(EVENT_SAY.dog, 0, 'good', 2.6); hint('Nobody looks at you. There is a dog', 4); },
  vip: () => { sfx.rich(); say(EVENT_SAY.vip); say(EVENT_SAY.vip); hint('Somebody very rich. Do not scare him!', 4); },
  heli: () => { for (let i = 0; i < 3; i += 1) say(EVENT_SAY.heli, 0, 'odd'); hint('Searchlight! Shut your eyes when it hits you', 4.5, true); },
};

const HANDLE = {
  event: ({ id }) => EVENT[id](),
  eventEnd: ({ id, scared }) => { if (EVENT_SAY[`${id}End`]) say(EVENT_SAY[`${id}End`]); if (id === 'gull') { sfx.gull(1); hint(scared ? 'Scared it off' : 'It got bored and took your sandwich', 2.4); } },
  blink: () => { visitors.blink(); sfx.gull(1); },
  costume: () => { sfx.pick(); shake = 0.6; for (let i = 0; i < 3; i += 1) say(EVENT_SAY.costume, 0, '', 2.6); hint('They think you are a cloud. That was the costume', 4); },
  enough: () => { sfx.enough(); if (S.level < 3) hint(`Enough for ${S.item.name}!`, 2.6); },
  low: () => hint('Too low. Nobody gets hurt', 2),
  join: () => { sfx.join(S.crowd); if (Math.random() < 0.07) say(own(SAY.join)); },
  dip: () => { say(SAY.dip); say(SAY.dip); },
  shake: ({ n, more }) => {
    audio.levelUp(Math.min(7, n)); scenery.candle.u.uFlash.value = 1.2; say(SAY.shake, 0, 'good'); say(SAY.shake, 0, 'good'); say(SAY.shake, 0, 'good');
    if (!teach('shake', `They bought the dip! ${more} more are coming`)) hint(`Bought the dip: ${more} more`, 1.8);
  },
  tell: () => { sfx.tell(); say(SAY.tell, 0, 'odd', 1.7); if (!taught.has('hide2')) { hint('They heard something. Let go to shut your eyes!', 2.6, true); if (taught.has('hide')) taught.add('hide2'); taught.add('hide'); } },
  look: () => { if (hand.down) sfx.look(); },
  unlook: ({ hidden }) => {
    say(hidden ? SAY.hidden : SAY.close, 0, hidden ? '' : 'odd');
    dangerUntil = 0; if (hidden && !hand.down) hint('Safe. Hold again', 1.8);
  },
  bored: () => { if (Math.random() < 0.4) say(SAY.bored); sfx.chute(); },
  left: ({ vip }) => { sfx.chute(); if (vip) { say(EVENT_SAY.vipGone); hint('He took his money and left', 2.4); } else if (Math.random() < 0.12) say(SAY.left); },
  flung: ({ id }) => { say(SAY.flung, id); teach('fast', 'Too fast! They fall off', 2.5); },
  rival: () => { audio.whale(); hud.warn.classList.add('on'); countdown = 4; hint('', 0); },
  slam: ({ whose, crowd: n, eye, times }) => {
    coach.classList.remove('on'); if (whose === 'you') taught.add('slam'); store.set('whale.taught', [...taught].join(','));
    slow = eye ? 1.15 : 0.75; hud.warn.classList.remove('on'); $('.breaking').classList.remove('on');
    if (eye) { sfx.brave(); hud.warn.textContent = `Eye contact! Pays ${times}x`; hud.warn.classList.add('on'); } hint('', 0); sfx.scream(n); audio.godDump();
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
    hud.total.textContent = money(r.left);
    const extra = [r.shakes ? count(r.shakes, 'dip', 'dips') : '', r.eye ? `eye contact ${r.times}x` : '', r.full ? 'full house' : ''].filter(Boolean).join(', ');
    const lost = `The other whale got ${money(r.cash)}`;
    const shop = r.paid ? `You bought ${r.item.name}. ${r.item.joke}` : r.kind === 'win' ? pick(NEWS) : pick(RIVAL);
    if (r.kind === 'win') { audio.sell(true); showCard('win', `+${money(r.cash)}`, `${count(r.crowd, 'person', 'people')} wiped out${extra ? ` (${extra})` : ''}`, shop, ''); } else { audio.denied(); showCard('rival', 'He was faster', lost, shop, ''); }
    if (!r.paid) return;
    later(0.35, () => { if (things.buy(r.item.id)) sfx.drop(); else if (flippers.wear(r.item.id)) sfx.rich(); });
    if (S.level > 6) things.loadMoon();
  },
  spotted: () => { shake = 1; audio.liquidated(); sfx.look(); hud.warn.textContent = 'They saw you!'; hud.warn.classList.add('on'); hint('', 0); for (let i = 0; i < 6; i += 1) say(SAY.spotted, 0, 'odd', 2.8); navigator.vibrate?.([40, 60, 120]); },
  over: () => nightOver('spotted'),
};

// ---------------------------------------------------------------- drawing

let heroStare = 0;
const looks = new Map();
const focusAt = new THREE.Vector3(); let focus = 0; let near = 0;
const lookAt = new THREE.Vector3(); const mouth = new THREE.Vector3();
const drawCrowd = (dt, t) => {
  const g = S.glance?.state; const slamming = S.phase === 'slam'; const panic = S.phase === 'spotted';
  const all = mode === 'title' || panic ? 1.01 : slamming ? 0.9 : g === 'look' ? 0.86 : g === 'tell' ? 0.14 : 0;
  const dog = S.event?.on && S.event.id === 'dog' && S.phase === 'play';
  const dark = S.event?.on && S.event.id === 'dark' && S.phase === 'play';
  crowd.begin(t);
  for (const q of S.people) {
    if (q.hero && hero) continue;
    let k = looks.get(q.id);
    if (!k) { k = { look: 0, cheer: 0, flail: 0, yaw: Math.atan2(-q.sx, -q.sz) + (q.seed - 0.5) * 1.6 }; looks.set(q.id, k); }
    const air = q.state === 'on' && q.falling && q.y > S.p * H + 0.5;
    const want = q.state !== 'on' ? 0 : dog ? 0.62 : dark && q.seed < 0.7 ? 0.5 + 0.5 * q.eager : q.eager < all ? 1 : 0;
    k.look += (want - k.look) * (1 - Math.exp(-dt * (want ? 9 : 5)));
    const happy = q.kind === 'sleepers' ? 0.55 : S.phase === 'play' && S.v > 0.02 && q.state === 'on' && q.seed > 0.35 ? 0.85 : 0;
    k.cheer += (happy - k.cheer) * (1 - Math.exp(-dt * 6));
    const wild = air || q.state === 'fall' || q.state === 'chute' || (panic && q.state === 'on') ? 1 : 0;
    k.flail += (wild - k.flail) * (1 - Math.exp(-dt * 10));
    const toYou = dog ? Math.atan2(visitors.dogAt.x - q.x, visitors.dogAt.z - q.z) : Math.atan2(camera.position.x - q.x, camera.position.z - q.z);
    const yaw = k.yaw + Math.atan2(Math.sin(toYou - k.yaw), Math.cos(toYou - k.yaw)) * Math.max(k.look, 0.25);
    const hop = q.state === 'on' && !air ? Math.abs(Math.sin(t * 7 + q.seed * 9)) * 0.28 * k.cheer : 0;
    const tilt = q.state === 'climb' && q.depth > 0 ? -0.5 : air ? Math.sin(t * 5 + q.seed * 9) * 0.5 : 0;
    crowd.push(q.x, q.y + hop, q.z, yaw, (0.92 + q.seed * 0.22) * (q.vip ? 2.1 : q.rich ? 1.45 : CROWDS[q.kind]?.size ?? 1), clothOf(q), k.look, k.cheer, k.flail, q.seed, tilt, KIND[q.kind] ?? 0);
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
  const stare = mode === 'title' || mode === 'tricks' || mode === 'over' || pose === 'gape' || pose === 'fall' || down ? 1 : 0;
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
  near += ((mode === 'play' && S.phase === 'play' ? 15 * (1 - THREE.MathUtils.smoothstep(S.p, 0.08, 0.5)) : 0) - near) * (1 - Math.exp(-dt * 4));
  const j = shake * 0.35;
  camera.position.set(Math.sin(t * 0.31) * 0.5 + (Math.random() - 0.5) * j, 62 - near + Math.sin(t * 0.47) * 0.5 - lean * 22 + (Math.random() - 0.5) * j, (tall ? 15 : 14) + lean * 3);
  // During the slam the eye stays on the people, not on the candle that has already gone.
  let sum = 0; let n = 0;
  if (S.phase === 'slam') for (const q of S.people) if (q.falling) { sum += q.y; n += 1; }
  gaze = lerp(gaze, n ? Math.max(top, sum / n - 2) : top, 1 - Math.exp(-dt * (S.phase === 'slam' ? 14 : 30)));
  const place = mode === 'result' && S.result.paid ? PLACES[S.result.item.id] : null;
  if (place) focusAt.set(place[0], place[3] || 0, place[1]);
  focus += ((place ? 1 : 0) - focus) * (1 - Math.exp(-dt * (place ? 4.5 : 3)));
  camera.position.x += focusAt.x * 0.45 * focus; camera.position.z += (focusAt.z * 0.55 + 4) * focus; camera.position.y -= 7 * focus;
  lookAt.set(focusAt.x * 0.8 * focus, lerp(gaze, 2, 0.12) + 0.4, (tall ? 0.6 : 0.2) + (focusAt.z * 0.75 + (tall ? 5 : 3) - focusAt.y) * focus);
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
    b.x = clamp(x, b.w + 10, stage.size.w - b.w - 10); const free = clamp(y, stage.size.w < 560 ? 226 : 182, stage.size.h - 90); let push = 0;
    for (const o of bubbles) { if (o === b) break; if (o.id && Math.abs(o.x - b.x) < o.w + b.w + 4 && Math.abs(o.y - (free + push)) < 33) push = o.y + 34 - free; }
    b.push = b.fresh ? push : lerp(b.push, push, 1 - Math.exp(-dt * 9)); b.fresh = false; b.y = free + b.push;
    b.el.style.transform = `translate(${b.x.toFixed(1)}px, ${b.y.toFixed(1)}px) translate(-50%, -100%)`;
  }
  const inSlam = S.phase === 'slam';
  const amount = inSlam ? S.cash : S.value || 0;
  cashShown = Math.abs(amount - cashShown) < 1 ? amount : lerp(cashShown, amount, 1 - Math.exp(-dt * (inSlam ? 14 : 8)));
  hud.value.textContent = money(cashShown);
  if (S.item) {
    const have = S.wallet + cashShown; const over = have >= S.item.price && S.level < ITEMS.length - 1; const want = over ? itemAt(S.level + 1) : S.item; const base = over ? S.item.price : 0;
    goal.bar.style.transform = `scaleX(${clamp((have - base) / want.price, 0, 1).toFixed(3)})`; goal.saved.style.transform = `scaleX(${clamp((S.wallet - base) / want.price, 0, 1).toFixed(3)})`;
    if (goal.over !== over || goal.id !== S.item.id) { goal.over = over; goal.id = S.item.id; goal.box.classList.toggle('enough', over); goal.name.textContent = over ? `${S.item.name} \u2713 Next: ${want.name}` : S.item.name; goal.price.textContent = money(want.price); }
  }
  if (!waiting && intro.box.classList.contains('on')) intro.box.classList.remove('on');
  const n = inSlam ? landed : S.crowd || 0;
  hud.people.textContent = inSlam ? `${n} wiped out` : n === 1 ? '1 person on it' : `${n} people on it`;
  if (mode === 'play' && S.phase === 'play' && !waiting) {
    nextChat -= dt;
    if (nextChat < 0) { nextChat = 1.1 + Math.random() * 1.6; if (S.event?.on && EVENT_SAY[S.event.id] && Math.random() < 0.5) say(EVENT_SAY[S.event.id]); else if (S.v > 0.015) say(own(SAY.pump)); else if (Math.random() < 0.3 && CROWD_SAY[S.crowdKind]) say(CROWD_SAY[S.crowdKind]); }
    coach.classList.toggle('on', !taught.has('slam') && hand.down && S.p > 0.35 && S.glance.state === 'calm' && (S.enough || S.rival.state === 'near'));
    coach.classList.toggle('quiet', S.rival.state === 'near');
    if (S.rival.state === 'near') { const n = Math.max(1, Math.ceil(3 - S.rival.t)); if (n < countdown) { countdown = n; sfx.count(n); hud.warn.textContent = `Another whale! Flick down! ${n}`; } }
    if (S.event?.on && S.event.id === 'heli') { chop -= dt; if (chop < 0) { chop = 1 / 13; sfx.heli(clamp(1 - Math.abs(heliX(S.event.t)) / 1.7, 0, 1)); } }
    if (S.event?.on || S.rival.state === 'near' || coach.classList.contains('on')) return;
    if (S.p > 0.13) teach('slow', 'Slowly. Greedy people climb on', 5);
    if (S.level >= 1 && S.p > 0.2 && S.glance.state === 'calm') teach('dip', 'Dip a little, then pull higher. More people come', 6);
    if (S.level >= 1 && S.p > 0.4 && S.glance.state === 'calm') taught.has('shake') && teach('brave', `Feeling brave? Drop them while they stare. Pays ${sim.mods.eye}x`, 6);
  }
};

let last = performance.now(); let t = 0;
const tick = (dtReal) => {
  clock += dtReal; resultT += dtReal;
  for (let i = soon.length - 1; i >= 0; i -= 1) if (soon[i][0] <= clock) soon.splice(i, 1)[0][1]();
  slow = Math.max(0, slow - dtReal);
  const dt = dtReal * (slow > 0 ? 0.5 : 1);
  t += dt;
  if (hand.keys.size) { const up = hand.keys.has('ArrowUp') ? 0.16 : 0; const down = hand.keys.has('KeyS') ? 3 : hand.keys.has('ArrowDown') ? 0.45 : 0; hand.target = clamp(hand.target + (up - down) * dtReal, 0.05, 1); }
  if (mode === 'result' && resultT > (S.result.paid ? 3.2 : 2.6)) toTricks();
  if (!(mode === 'play' && waiting) && mode !== 'title') {
    const steps = Math.max(1, Math.round(dt * 120));
    for (let i = 0; i < steps; i += 1) sim.step(dt / steps, { target: hand.down ? hand.target : S.p, open: hand.down });
  }
  for (const e of sim.drain()) HANDLE[e.type]?.(e);
  placeCamera(dtReal, t); setLid(dtReal);
  const top = S.p * H; const red = S.phase === 'slam' || S.phase === 'result' || S.v < -0.04 ? 1 : 0;
  const out = Boolean(S.event?.on && S.event.id === 'dark' && S.phase === 'play');
  crowd.uDark.value += ((out ? 1 : 0) - crowd.uDark.value) * (1 - Math.exp(-dt * 6));
  if (things.update(dtReal, t)) { sfx.splash(); scenery.hitSea(); shake = 1; }
  visitors.update(dt, t, S.phase === 'play' && mode === 'play' && !waiting ? S.event : null, hand.down,
    mode !== 'title' && S.rival?.state === 'near' && (S.phase === 'play' || S.whose === 'rival') && mode !== 'tricks' && mode !== 'over' ? { t: S.phase === 'play' ? S.rival.t : 3, won: S.phase !== 'play' } : null);
  scenery.update(dt, t, { top, red, out, heat: clamp((S.p || 0) * 0.7 + (S.shakes || 0) * 0.08, 0, 1) });
  mouth.set(0, -5, -7).applyMatrix4(camera.matrixWorld); scenery.money.update(dt, mouth);
  drawCrowd(dt, t); drawHero(dt, t);
  flippers.update(dtReal, t, { top, v: S.v || 0, hold: mode === 'title' || (hand.down && S.phase === 'play'), slam: S.phase === 'slam', show: mode === 'result' && S.result.paid && ['ring', 'watch', 'tattoo'].includes(S.result.item.id) });
  sfx.update({ p: S.p, v: S.v || 0, crowd: S.crowd || 0, hold: hand.down, shut: shutFor > 0 });
  audio.setIntensity(S.phase === 'play' && !waiting ? clamp(S.p * 0.9 + (S.exposure || 0) * 0.3, 0, 1) : 0.1);
  drawWords(dtReal);
  stage.render(dtReal);
};
// Slow devices get a slightly coarser picture instead of a jerky one. Three steps, never back up.
const quality = { level: 0, sum: 0, n: 0 };
const STEPS = [[1.5, 1], [1.1, 2], [0.8, 3], [0.6, 4]];
const watchSpeed = (ms) => {
  if (ms > 250) return; // the tab was away
  quality.sum += ms; quality.n += 1;
  if (quality.n < 80) return;
  if (quality.sum / quality.n > 23 && quality.level < STEPS.length - 1) { quality.level += 1; const [dpr, shadows] = STEPS[quality.level]; stage.setMaxDpr(dpr); stage.setShadowRate(shadows); }
  quality.sum = 0; quality.n = 0;
};
const frame = (now) => { watchSpeed(now - last); const dt = clamp((now - last) / 1000, 0.001, 0.05); last = now; if (!window.__hold) tick(dt); requestAnimationFrame(frame); };

const boot = async () => {
  await Promise.race([Promise.all([document.fonts.load('40px "Bagel Fat One"'), document.fonts.load('700 20px Figtree')]).catch(() => {}), new Promise((r) => { setTimeout(r, 1800); })]);
  flippers = createFlippers(stage); things = createThings(stage); visitors = createVisitors(stage);
  crowd.dressAll();
  if (far()) $('.title-best').textContent = `Your best night: ${count(far(), 'thing', 'things')} bought`;
  setMuted(store.get('whale.muted') === '1');
  // The title picture: a full candle, and everybody is looking at you.
  sim.newNight(3); S.glance.next = 1e9; S.rival.at = 1e9;
  for (let i = 0; i < 1000; i += 1) sim.step(1 / 60, { target: 0.07 + i * 0.00077, open: true });
  sim.drain(); S.phase = 'title'; S.v = 0;
  try { hero = await loadDegen(stage); } catch (e) { console.warn('hero missing', e); }
  await stage.warmUp(); for (const kind of [...Object.keys(CROWDS).slice(1), 'people']) { crowd.dress(kind); drawCrowd(0.001, 0); stage.rehearse(); } // every costume is on the graphics card before you need it
  document.body.dataset.mode = 'title';
  window.__ready = true;
  requestAnimationFrame((n) => { last = n; requestAnimationFrame(frame); });
};
window.__game = { S, sim, hand, tick, grab, letGo, stage, begin, nextCandle, toTricks, things, quality, flippers: () => flippers, get mode() { return mode; } };
window.__stage = stage;
boot();

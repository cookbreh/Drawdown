// HUD, title and end screens. Pure DOM: no three.js import, so it is alive before the 3D scripts are.
// The markup lives in index.html; this file only drives it.

const LEV = [1, 2, 3, 5, 10, 25, 50, 100];
const START_MONEY = 1000;
// Far from the wax there is nothing to say: the meter only exists in the lower half and shouts in the last quarter.
const WAX_SHOW = 0.5;
const WAX_ALARM = 0.25;
const RESTART_GUARD = 350;
const SVG = 'http://www.w3.org/2000/svg';

const $ = (sel, root = document) => root.querySelector(sel);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const el = (tag, cls, parent) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (parent) parent.append(n);
  return n;
};
const svg = (tag, attrs, parent) => {
  const n = document.createElementNS(SVG, tag);
  Object.entries(attrs).forEach(([k, v]) => n.setAttribute(k, v));
  if (parent) parent.append(n);
  return n;
};

// ---------- numbers ----------

const UNITS = [[1e3, 'K'], [1e6, 'M'], [1e9, 'B'], [1e12, 'T']];

// Splits an amount into the integer that is shown, its decimals and its suffix: 48210 -> 482, 1, K.
const split = (v) => {
  if (v < 9999.5) return { n: v, dec: 0, unit: 1, suffix: '' };
  let i = v < 999500 ? 0 : v < 999.5e6 ? 1 : v < 999.5e9 ? 2 : 3;
  if (i === 3 && v >= 1e15) return { n: 999, dec: 0, unit: 1e12, suffix: 'T' };
  const [size, suffix] = UNITS[i];
  const s = v / size;
  // Two decimals from millions up, one for thousands: $48.2K, $3.41M.
  const dec = s >= 99.95 ? 0 : s >= 9.995 || i === 0 ? 1 : 2;
  return { n: s * 10 ** dec, dec, unit: size / 10 ** dec, suffix };
};

export const formatMoney = (value) => {
  const v = Number.isFinite(value) ? value : 0;
  const a = split(Math.abs(v));
  const n = Math.round(a.n);
  const body = a.suffix ? (n / 10 ** a.dec).toFixed(a.dec) + a.suffix : n.toLocaleString('en-US');
  return `${v < 0 && n ? '\u2212' : ''}$${body}`;
};
// Followers and likes: 9,312, then 12.4K.
const count = (n) => (n < 9999.5 ? Math.round(n).toLocaleString('en-US') : formatMoney(n).slice(1).replace(/\.0+(?=[A-Z])/, ''));
const signed = (v) => (Math.round(v) > 0 ? `+${formatMoney(v)}` : formatMoney(v));

const formatTime = (s) => {
  const n = Math.max(0, Math.round(s));
  return n < 60 ? `${n} s` : `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`;
};

// A mechanical counter: every digit is a strip that only ever gets a new translateY.
const createOdometer = (host) => {
  // Rows are 1.08em apart so a neighbour never peeks into the 1em window.
  const root = el('span', 'odo', host);
  let sig = '';
  let strips = [];
  let shown = NaN;
  let goal = 0;
  let pace = 0;

  const build = (digits, a) => {
    root.textContent = '';
    strips = [];
    el('span', 'p', root).textContent = '$';
    for (let i = digits - 1; i >= 0; i--) {
      const cell = el('span', 'd', root);
      const strip = el('b', '', cell);
      for (let k = 0; k <= 10; k++) el('i', '', strip).textContent = k % 10;
      strips[i] = { strip, pos: -1 };
      if (a.dec && i === a.dec) el('span', 'c', root).textContent = '.';
      if (!a.dec && i && i % 3 === 0) el('span', 'c', root).textContent = ',';
    }
    if (a.suffix) el('span', 'p', root).textContent = a.suffix;
  };

  const draw = () => {
    const a = split(shown);
    const digits = Math.max(a.dec + 1, String(Math.floor(a.n + 1e-6)).length);
    const key = `${digits}${a.dec}${a.suffix}`;
    if (key !== sig) { sig = key; build(digits, a); }
    const whole = Math.floor(a.n + 1e-6);
    // Digits rest on their number and flip in the last third, so the counter stays readable.
    const f = clamp((a.n - whole - 0.62) / 0.38, 0, 1);
    let carry = f * f * (3 - 2 * f);
    let rest = whole;
    for (let i = 0; i < digits; i++) {
      const digit = rest % 10;
      rest = Math.floor(rest / 10);
      const pos = Math.round((digit + carry) * 50) / 50;
      if (digit !== 9) carry = 0;
      if (pos === strips[i].pos) continue;
      strips[i].pos = pos;
      strips[i].strip.style.transform = `translateY(${(-pos * 100) / 11}%)`;
    }
  };

  return {
    root,
    set: (v) => { goal = Math.max(0, v); shown = goal = roundTo(goal); draw(); },
    step: (v, dt, speed = 10, least = 6, within = 0) => {
      const next = roundTo(Math.max(0, v));
      if (shown === next) { goal = next; return false; }
      const gap = next - shown;
      if (next !== goal) { goal = next; pace = within ? Math.abs(gap) / within : 0; }
      // Eases out, but is there `within` seconds and never slower than `least` units a second,
      // or the last digit would hang half-turned.
      const move = Math.max(Math.abs(gap) * (1 - Math.exp(-dt * speed)), pace * dt, split(goal).unit * least * dt);
      shown = move >= Math.abs(gap) ? goal : shown + Math.sign(gap) * move;
      draw();
      return true;
    },
  };
};
const roundTo = (v) => { const a = split(v); return Math.round(a.n) * a.unit; };

// ---------- shapes ----------

// A wax seal outline: a circle with `n` lobes of depth `amp`; `sharp` > 1 gives spikes.
const sealPath = (r, n, amp, sharp = 1) => {
  let d = '';
  const steps = 180;
  for (let i = 0; i < steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    const k = n ? 1 - Math.abs(Math.sin((a * n) / 2)) ** sharp : 0;
    const q = r * (1 + amp * (sharp > 1 ? k - 0.4 : 0.5 - k));
    d += `${i ? 'L' : 'M'}${(Math.cos(a) * q).toFixed(1)} ${(Math.sin(a) * q).toFixed(1)}`;
  }
  return `${d}Z`;
};

// One tongue of fire, base at the origin, tip at (3, -60).
const TONGUE = 'M0 14C-15 14-19 0-14-12-10-22-3-30-5-44-2-41 1-51 3-60 9-46 19-30 18-12 17 3 13 14 0 14Z';

const INK = '#07191b';
// flames: [x, height, width] of every tongue behind the badge.
const LEVELS = [
  { d: sealPath(40, 0, 0), s: 0.8, fill: '#14464a', side: '#061d20', ink: '#fff4e0', ring: '#fff4e0', gloss: 0.18, beat: 1.6, thump: 1.02, size: 38 },
  { d: sealPath(41, 8, 0.05), s: 0.84, fill: '#1c7f80', side: '#0b3a3e', ink: '#fff4e0', ring: '#fff4e0', gloss: 0.3, beat: 1.4, thump: 1.03, size: 39 },
  { d: sealPath(41, 10, 0.07), s: 0.88, fill: '#fff4e0', side: '#d99a5b', ink: INK, ring: '#fff4e0', gloss: 1, beat: 1.2, thump: 1.04, size: 40 },
  { d: sealPath(42, 11, 0.1), s: 0.94, fill: '#ffd98f', side: '#c07f2c', ink: INK, ring: '#ffd27a', gloss: 0.9, beat: 1.05, thump: 1.05, size: 41 },
  { d: sealPath(43, 12, 0.13), s: 1.02, fill: '#ffc53d', side: '#b86e0c', ink: INK, ring: '#ffc53d', gloss: 0.85, beat: 0.9, thump: 1.06, size: 36 },
  { d: sealPath(43, 12, 0.13), s: 1.1, fill: '#ffa22c', side: '#a8480a', ink: INK, ring: '#ffc53d', gloss: 0.7, beat: 0.76, thump: 1.08, size: 36, flames: [[-30, 0.62, 0.8], [30, 0.62, 0.8], [0, 0.86, 1]] },
  { d: sealPath(44, 13, 0.14), s: 1.2, fill: '#ff7f38', side: '#8a2408', ink: INK, ring: '#ffd27a', gloss: 0.6, beat: 0.6, thump: 1.1, size: 37, flames: [[-42, 0.62, 0.8], [42, 0.62, 0.8], [-22, 0.95, 1], [24, 0.9, 1], [1, 1.2, 1.15]] },
  { d: sealPath(41, 13, 0.1), s: 1.38, fill: 'url(#lev-hot)', side: '#ff5a36', ink: INK, ring: '#ffffff', gloss: 0, beat: 0.4, thump: 1.12, size: 32, flames: [[-54, 0.6, 0.85], [54, 0.6, 0.85], [-40, 1, 1.05], [41, 0.95, 1.05], [-20, 1.32, 1.15], [21, 1.26, 1.15], [0, 1.66, 1.35]] },
];

// Wax poured over the result: a body that ends at `base`, then drips of uneven length.
// Wide screens: the edge climbs back to the top on the right. Slim ones: the top edge is a wave.
const SWELL = 22;
const pourPath = (w, base, slim, drips, scale = 1, lift = 0) => {
  const cell = w / drips.length;
  const edge = (x) => {
    if (slim) return base;
    const k = clamp((x / w - 0.66) / 0.34, 0, 1);
    return base - (base + 40) * k * k * (3 - 2 * k);
  };
  // The edge swells above the panel, so that its light stripe never runs through the headline.
  const top = (k) => (k * 22 - SWELL).toFixed(1);
  const wave = `C${w * 0.1} ${top(-0.5)} ${w * 0.2} ${top(0.2)} ${w * 0.32} ${top(0.7)}S${w * 0.55} ${top(1.5)} ${w * 0.68} ${top(0.5)}S${w * 0.9} ${top(-0.3)} ${w} ${top(0.8)}`;
  let d = slim ? `M0 ${top(1)}${wave}V${base}` : `M0-60H${w}V${edge(w)}`;
  let lights = '';
  for (let i = drips.length - 1; i >= 0; i--) {
    const [len, fat] = drips[i];
    const r = (cell * fat) / 2;
    const cx = (i + 0.5) * cell;
    const g = cell / 2 - r;
    const right = edge(cx + cell / 2) + lift;
    const left = edge(cx - cell / 2) + lift;
    const y = Math.max(left, right) + g * 0.8;
    const tip = y + Math.max(len * scale, r * 1.2);
    d += `C${cx + r + g * 0.3} ${right} ${cx + r} ${right + g * 0.3} ${cx + r * 0.94} ${y + g * 0.3}L${cx + r * 0.84} ${tip - r}`
      + `C${cx + r * 1.22} ${tip + r * 0.5} ${cx - r * 1.22} ${tip + r * 0.5} ${cx - r * 0.84} ${tip - r}`
      + `L${cx - r * 0.94} ${y + g * 0.3}C${cx - r} ${left + g * 0.3} ${cx - r - g * 0.3} ${left} ${cx - r - g} ${left}`;
    if (len * scale > 15) lights += `M${cx - r * 0.4} ${y + 3}L${cx - r * 0.38} ${tip - r * 1.1}`;
  }
  return { body: `${d}Z`, lights, crest: slim ? `M0 ${+top(1) + 7}${wave.replace(/(-?[\d.]+) (-?[\d.]+)/g, (_, x, yy) => `${x} ${+yy + 7}`)}` : '' };
};
// [length, width]. The long ones stay clear of the figures underneath.
const DRIPS_WIDE = [[170, 0.6], [16, 0.5], [30, 0.62], [12, 0.5], [22, 0.6], [34, 0.55], [14, 0.6], [92, 0.6], [30, 0.46], [128, 0.62], [40, 0.5], [70, 0.56], [20, 0.5]];
// Above the posted card only the two ends run long.
const DRIPS_CARD = [[150, 0.6], [14, 0.5], [24, 0.6], [10, 0.5], [18, 0.6], [26, 0.55], [12, 0.6], [20, 0.6], [15, 0.46], [28, 0.6], [70, 0.5], [128, 0.6], [30, 0.5]];
const DRIPS_BACK = [[60, 0.5], [30, 0.6], [14, 0.6], [44, 0.6], [16, 0.5], [18, 0.6], [120, 0.55], [30, 0.6], [150, 0.6], [30, 0.5], [90, 0.6]];
const DRIPS_SLIM = [[16, 0.6], [6, 0.55], [12, 0.5], [20, 0.62], [8, 0.6], [14, 0.5], [6, 0.6], [30, 0.56]];

// ---------- run chart ----------

const MAX_BARS = 44;

// `plain` is the version he posts: no rent line, no ending.
const drawChart = (host, { chart, kind, loss = false, plain = false }) => {
  host.textContent = '';
  const w = host.clientWidth;
  const h = host.clientHeight;
  if (!w || !h || !chart.length) return;

  // Long runs are merged like a higher timeframe: first open, last close, real highs and lows.
  const per = Math.ceil(chart.length / Math.min(MAX_BARS, Math.floor(w / 5.5)));
  const bars = [];
  for (let i = 0; i < chart.length; i += per) {
    const part = chart.slice(i, i + per);
    const all = part.flatMap((b) => [b.o, b.c]);
    bars.push({ o: part[0].o, c: part[part.length - 1].c, hi: Math.max(...all), lo: Math.min(...all) });
  }
  const rekt = kind === 'rekt';
  const vals = bars.flatMap((b) => [b.hi, b.lo]);
  const hi = Math.max(...vals);
  const lo = Math.min(...vals);
  const floor = Math.min(...vals.filter((v) => v > 0), hi);
  // Big runs use a square-root axis: the first candles stay visible, the last ones stay dramatic.
  const root2 = lo >= 0 && hi / Math.max(floor, 1e-6) > 5;
  const f = (v) => (root2 ? Math.sqrt(v) : v);
  const small = h < 112;
  const top = plain ? 6 : small ? 12 : 24;
  const bottom = h - (plain ? 8 : small ? 9 : 20);
  const span = f(hi) - f(lo) || 1;
  const y = (v) => bottom - ((f(v) - f(lo)) / span) * (bottom - top);

  const root = svg('svg', { viewBox: `0 0 ${w} ${h}` }, host);
  const pitch = Math.min(30, (w - (rekt ? 4 : 10)) / bars.length);
  const bw = clamp(pitch * 0.62, 3, 17);
  const first = bars[0].o;

  if (!plain && first > START_MONEY * 0.8 && first < START_MONEY * 1.2) {
    svg('path', { d: `M0 ${y(first)}H${w}`, stroke: '#fff4e0', 'stroke-opacity': 0.34, 'stroke-dasharray': '3 6', 'stroke-width': 1.5, fill: 'none' }, root);
    // The word goes to the free end of the line.
    const free = 2 + pitch * bars.length < w - 130;
    if (!small) svg('text', { x: free ? w : 0, y: y(first) + 17, 'text-anchor': free ? 'end' : 'start', 'fill-opacity': 0.72 }, root).textContent = 'rent';
  }

  const step = Math.min(46, 620 / bars.length);
  bars.forEach((b, i) => {
    const up = b.c >= b.o;
    const x = 2 + pitch * i;
    const y0 = y(Math.max(b.o, b.c));
    const y1 = Math.max(y(Math.min(b.o, b.c)), y0 + 3);
    const g = svg('g', { fill: up ? '#17c964' : '#f0263c' }, root);
    const wick = Math.max(1.5, bw * 0.16);
    const wy0 = Math.min(y(b.hi), y0) - 3;
    svg('rect', { x: x + bw / 2 - wick / 2, y: wy0, width: wick, height: Math.max(y(b.lo), y1) + 3 - wy0, 'fill-opacity': 0.75 }, g);
    svg('rect', { x, y: y0, width: bw, height: y1 - y0, rx: Math.min(4, bw * 0.28) }, g);
    svg('rect', { x: x + bw * 0.2, y: y0 + 2, width: bw * 0.2, height: Math.max(0, y1 - y0 - 4), rx: bw * 0.1, fill: '#fff', 'fill-opacity': 0.34 }, g);
    if (calm()) return;
    g.style.transformOrigin = `${x}px ${up ? y1 : y0}px`;
    g.animate([{ transform: 'scaleY(0)', opacity: 0 }, { transform: 'scaleY(1.12)', opacity: 1, offset: 0.7 }, { transform: 'none', opacity: 1 }],
      { duration: 240, delay: 160 + i * step, easing: 'ease-out', fill: 'backwards' });
  });

  // Where the story ended.
  if (plain) return;
  const last = bars[bars.length - 1];
  const ex = 2 + pitch * (bars.length - 1) + bw / 2;
  const ey = clamp(y(last.c), top - 6, h - 12);
  const pin = svg('g', {}, root);
  const word = small ? '' : rekt ? 'Liquidated' : kind === 'moon' ? 'The moon' : 'Sold';
  const colour = rekt ? '#ff8a6b' : loss ? '#b4c2bb' : '#ffc53d';
  svg('circle', { cx: ex, cy: ey, r: 7, fill: colour, stroke: INK, 'stroke-width': 3 }, pin);
  const right = ex < w - 92;
  const label = svg('text', { x: right ? ex + 14 : ex - 14, y: ey + 5, 'text-anchor': right ? 'start' : 'end', style: `fill:${colour};font-size:15px;paint-order:stroke;stroke:${INK};stroke-width:5px;stroke-linejoin:round` }, pin);
  label.textContent = word;
  if (calm()) return;
  pin.style.transformOrigin = `${ex}px ${ey}px`;
  pin.animate([{ transform: 'scale(0)' }, { transform: 'scale(1.35)', offset: 0.6 }, { transform: 'none' }],
    { duration: 320, delay: 260 + bars.length * step, easing: 'ease-out', fill: 'backwards' });
};

const motion = matchMedia('(prefers-reduced-motion: reduce)');
// `still` is set while the interface is being prepared behind the loading screen.
let still = false;
const calm = () => still || motion.matches;

// ---------- share text ----------

const sparkline = (chart, kind) => {
  if (!chart.length) return '';
  const vals = [chart[0].o, ...chart.map((b) => b.c)];
  const n = Math.min(16, vals.length);
  const picked = Array.from({ length: n }, (_, i) => vals[Math.round((i * (vals.length - 1)) / Math.max(1, n - 1))]);
  if (kind === 'rekt') picked[n - 1] = Math.min(...vals);
  const f = (v) => Math.log(Math.max(v, 1));
  const lo = Math.min(...picked.map(f));
  const hi = Math.max(...picked.map(f));
  return picked.map((v) => '▁▂▃▄▅▆▇█'[Math.round(((f(v) - lo) / (hi - lo || 1)) * 7)]).join('');
};

const shareText = ({ kind, value, last, seconds, chart, post, code, link }) => {
  const time = `${Math.max(1, Math.round(seconds))} seconds`;
  const line = kind === 'rekt'
    ? `Had ${formatMoney(last)}. Have $0. Lasted ${time}. The landlord does not accept "almost".`
    : value >= START_MONEY
      ? `Turned $1,000 of rent money into ${formatMoney(value)} in ${time}. I am basically a fund now.`
      : `Turned $1,000 of rent money into ${formatMoney(value)} in ${time}. It is called risk management.`;
  const landed = `Turned $1,000 of rent money into ${formatMoney(value)} and walked to the moon in ${time}.`;
  // The handle stays out of it: pasted into a real network it could belong to somebody.
  const story = post ? [`What I posted: \u201c${post.text}\u201d`, `What actually happened: ${post.reality}`] : [];
  return ['One More Candle', sparkline(chart, kind), ...story, kind === 'moon' ? landed : line, code && `Beat this idiot. Same chart, code ${code}`, link].filter(Boolean).join('\n');
};

// ---------- wardrobe icons ----------

// Flat stickers on a 64 x 56 sheet. The same shapes, inflated in ink, make the outline. `l` marks thin lines.
const HAT_ART = {
  cone: '<path d="M27 5h10l12 40H15z" fill="#ff7f38"/><path d="M23 19h18l3.5 11h-25z" fill="#fff4e0"/><rect x="7" y="43" width="50" height="8" rx="4" fill="#e35d1b"/>',
  beanie: '<path d="M9 41C8 23 18 13 32 13s24 10 23 28z" fill="#e5383b"/><path class="l" d="M23 17c-3 6-5 13-5 21M41 17c3 6 5 13 5 21M32 15v23" stroke="#a91d28" stroke-width="2.5" fill="none"/><path d="M8 37c14 5 34 5 48 0 3 4 2 9-1 11-14 5-32 5-46 0-3-2-4-7-1-11z" fill="#ff6257"/>',
  propeller: '<path d="M12 45c0-17 9-26 20-26s20 9 20 26z" fill="#e5383b"/><path d="M24 21c-4 6-5 14-5 24h13V19z" fill="#4068dd"/><path d="M32 19v26h13c0-10-1-18-5-24z" fill="#f05252"/><path d="M40 21c5 4 11 12 12 24h-7c0-10-1-18-5-24z" fill="#4068dd"/><path d="M9 43h46c4 0 5 7 0 7H9c-5 0-4-7 0-7z" fill="#2bbf5f"/><path class="l" d="M32 19V10" stroke="#3a2416" stroke-width="3"/><ellipse cx="19" cy="9" rx="13" ry="4.5" fill="#ffc53d"/><ellipse cx="45" cy="9" rx="13" ry="4.5" fill="#e5383b"/><circle cx="32" cy="9" r="4" fill="#ffc53d"/>',
  chef: '<path d="M16 35C4 32 6 15 19 16c3-10 23-10 26 0 13-1 15 16 3 19z" fill="#fffaf0"/><path d="M17 32h30v18H17z" fill="#f0dfc0"/><path class="l" d="M25 36v8M32 36v8M39 36v8" stroke="#cdb68b" stroke-width="2.5" stroke-linecap="round"/>',
  tinfoil: '<path d="M31 4l10 15 9 25H14l8-22z" fill="#d5dfe0"/><path d="M31 4l-2 20-15 20 8-22z" fill="#9fb0b3"/><path d="M31 4l10 15-8 8 17 17H34l-5-20z" fill="#f3f8f7"/><path d="M8 43l9-4 8 4 8-4 8 4 7-4 8 4-3 8H11z" fill="#b7c6c8"/>',
  cowboy: '<path d="M16 38c0-16 3-28 9-28 3 0 4 3 7 3s4-3 7-3c6 0 9 12 9 28z" fill="#b0702f"/><path d="M17 29h30l1 8H16z" fill="#4a2a18"/><path d="M3 29c4 8 14 9 29 9s25-1 29-9c3 11-6 21-29 21S0 40 3 29z" fill="#cc8a44"/>',
  candle: '<path d="M9 45c-1-9 10-14 23-14s24 5 23 14c0 4-5 4-6 1-1 7-8 7-9 1-2 5-7 5-9 0-2 6-8 5-9-1-2 5-5 4-6 1-1 2-7 2-7-2z" fill="#23b45c"/><path d="M23 21h18v14c-5 4-13 4-18 0z" fill="#17a653"/><path d="M23 23c3 6 5 0 8 4s6 1 10-3v-1a4 4 0 0 0-4-4H27a4 4 0 0 0-4 4z" fill="#7dffb0"/><path class="l" d="M32 20v-3" stroke="#3a2416" stroke-width="3"/><path d="M32 17c-5 0-7-5-4-9 2-2 4-4 4-7 4 3 7 6 7 10s-3 6-7 6z" fill="#ff9a2b"/><path d="M32 15.5c-3 0-3-3 0-6 4 3 3 6 0 6z" fill="#fff0b8"/>',
  halo: '<path fill-rule="evenodd" d="M5 32a27 13 0 1 1 54 0a27 13 0 1 1-54 0zM15 32a17 6 0 1 0 34 0a17 6 0 1 0-34 0z" fill="#ffd54a"/><path class="l" d="M32 5v7M13 9l4 6M51 9l-4 6" stroke="#fff1b8" stroke-width="3.5" stroke-linecap="round"/>',
  crown: '<path d="M15 26c6-6 28-6 34 0l-3 16H18z" fill="#c3142a"/><path d="M8 15l12 15 12-14 12 14 12-15-5 30H13z" fill="#ffc53d"/><rect x="12" y="41" width="40" height="9" rx="3" fill="#e08f14"/><circle cx="32" cy="45.5" r="3" fill="#17c964"/><circle cx="21" cy="45.5" r="2.5" fill="#ff5a6b"/><circle cx="43" cy="45.5" r="2.5" fill="#ff5a6b"/><circle cx="8" cy="14" r="4" fill="#ffe08a"/><circle cx="32" cy="14" r="4" fill="#ffe08a"/><circle cx="56" cy="14" r="4" fill="#ffe08a"/>',
  moon: '<path d="M41 6A23 23 0 1 0 53 40 19 19 0 1 1 41 6z" fill="#fff1d6"/><circle cx="18" cy="24" r="3" fill="#e0c391"/><circle cx="22" cy="37" r="4" fill="#e0c391"/><circle cx="34" cy="46" r="2.5" fill="#e0c391"/>',
};
const hoodieArt = (color) => `<path d="M23 9c3-3 15-3 18 0l12 6 8 22-10 4-4-9v18H17V32l-4 9-10-4 8-22z" fill="${color}"/><path d="M22 9c2-4 18-4 20 0 1 9-4 13-10 13S21 18 22 9z" fill="#07191b" fill-opacity=".3"/><path d="M23 37h18l3 9H20z" fill="#07191b" fill-opacity=".2"/><path class="l" d="M28 21v8M36 21v8" stroke="#fff4e0" stroke-width="2.5" stroke-linecap="round"/>`;
const sticker = (it) => {
  const art = it.kind === 'hoodie' ? hoodieArt(it.color || '#f6b62d') : HAT_ART[it.id] || HAT_ART.beanie;
  return `<svg viewBox="-3 -3 70 62" aria-hidden="true"><g class="out">${art}</g><g class="art">${art}</g></svg>`;
};
// Who calls him: a 48 x 48 portrait each, cut to a circle. Anybody else gets an initial.
const INK_LINE = 'stroke="#07191b" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" fill="none"';
const CALLERS = {
  Mom: '<path d="M0 0h48v48H0z" fill="#ffc27d"/><g fill="#8a4a2a"><circle cx="11" cy="17" r="7"/><circle cx="17" cy="9" r="7"/><circle cx="26" cy="7" r="7"/><circle cx="34" cy="11" r="7"/><circle cx="38" cy="19" r="6.500"/><circle cx="38" cy="28" r="6"/><circle cx="10" cy="27" r="6"/></g><path d="M5 49c1-9 8-12 19-12s18 3 19 12z" fill="#d8566b"/><ellipse cx="24" cy="24" rx="12" ry="13" fill="#f8cda8"/><g fill="#f0877a"><circle cx="16" cy="28" r="3"/><circle cx="32" cy="28" r="3"/></g><path d="M16.500 23.500q2.200-2.600 4.400 0M27.100 23.500q2.200-2.600 4.400 0M16 18.500l4.500-2M32 18.500l-4.500-2" ' + INK_LINE + '/><path d="M18.500 29h11c-.8 3.800-2.800 5.500-5.500 5.500s-4.700-1.700-5.500-5.500z" fill="#fff" stroke="#07191b" stroke-width="2"/><g fill="#ffc53d"><circle cx="11.500" cy="31" r="2.200"/><circle cx="36.500" cy="31" r="2.200"/></g>',
  Landlord: '<path d="M0 0h48v48H0z" fill="#9dbcae"/><path d="M1 49c0-12 8-16 23-16s23 4 23 16z" fill="#6b4a35"/><path d="M19 33h10l-5 7z" fill="#fff4e0"/><g fill="#b9b2a6"><circle cx="13" cy="19" r="4"/><circle cx="35" cy="19" r="4"/></g><ellipse cx="24" cy="18" rx="11" ry="13" fill="#eeb08c"/><path d="M15 12.500l7 3M33 12.500l-7 3" stroke="#3b2a20" stroke-width="3.400" stroke-linecap="round"/><g fill="#07191b"><circle cx="19" cy="18.500" r="1.700"/><circle cx="29" cy="18.500" r="1.700"/></g><ellipse cx="24" cy="21" rx="3" ry="2.300" fill="#dd8e6b"/><path d="M24 23.500c-3-2.500-10-1-11 4.500 4 .8 9 .6 11-1.500 2 2.100 7 2.300 11 1.500-1-5.500-8-7-11-4.500z" fill="#3b2a20"/><path d="M4 44c7-5 14-4 21-1l14 1M44 44c-7-5-13-4-18-2" stroke="#07191b" stroke-width="10" stroke-linecap="round" fill="none"/><path d="M44 44c-7-5-13-4-18-2" stroke="#8a6248" stroke-width="6" stroke-linecap="round" fill="none"/><path d="M4 44c7-5 14-4 21-1l12 1" stroke="#8a6248" stroke-width="6" stroke-linecap="round" fill="none"/><circle cx="38" cy="43.500" r="3.500" fill="#eeb08c" stroke="#07191b" stroke-width="1.800"/>',
  Boss: '<path d="M0 0h48v48H0z" fill="#c3cfcb"/><path d="M2 49c0-11 8-14 22-14s22 3 22 14z" fill="#27465c"/><path d="M17 35h14l-7 11z" fill="#fff"/><path d="M22 37h4l1.500 12h-7z" fill="#f0263c"/><ellipse cx="24" cy="22" rx="11" ry="13" fill="#dba07a"/><path d="M12 21C10 9 17 4 25 4s14 5 12 16l-3-6c-7 1-13-.5-18-3-1 3-2 6-4 10z" fill="#1d2a2c"/><path d="M14 18.500h8.500v7H14zM25.500 18.500H34v7h-8.500zM22.500 21h3" fill="#fff" stroke="#07191b" stroke-width="2.200" stroke-linejoin="round"/><g fill="#07191b"><circle cx="18.300" cy="23.500" r="1.600"/><circle cx="29.800" cy="23.500" r="1.600"/></g><path d="M19.500 30.800h9" ' + INK_LINE + '/>',
  'Your bank': '<path d="M0 0h48v48H0z" fill="#2f8584"/><g fill="#fff4e0" stroke="#07191b" stroke-width="2.200" stroke-linejoin="round"><path d="M6 37h36v6H6z"/><path d="M9 23h6v14H9zM17 23h5.500v14H17zM25.500 23H31v14h-5.500zM33 23h6v14h-6z"/><path d="M4 23L24 6l20 17z"/></g><g fill="#07191b"><circle cx="20.300" cy="16.500" r="1.700"/><circle cx="27.700" cy="16.500" r="1.700"/></g><path d="M21.500 20.500q2.500-1.800 5 0" stroke="#07191b" stroke-width="1.800" stroke-linecap="round" fill="none"/>',
  Dentist: '<path d="M0 0h48v48H0z" fill="#ffb9a3"/><path d="M4 49c0-10 8-13 20-13s20 3 20 13z" fill="#fff"/><ellipse cx="24" cy="22" rx="11.500" ry="13" fill="#f3c39c"/><path d="M11.500 17C11 8 17 4 24 4s13 4 12.500 13c-8-3-17-3-25 0z" fill="#38988f"/><circle cx="24" cy="9" r="5" fill="#eaf4f4" stroke="#07191b" stroke-width="2"/><circle cx="24" cy="9" r="1.500" fill="#07191b"/><g fill="#fff" stroke="#07191b" stroke-width="1.800"><circle cx="18.500" cy="20.500" r="3.600"/><circle cx="29.500" cy="20.500" r="3.600"/></g><g fill="#07191b"><circle cx="19" cy="20.500" r="1.300"/><circle cx="29" cy="20.500" r="1.300"/></g><path d="M14.500 26.500c6-2 13-2 19 0l-1.500 8c-4 3.500-12 3.500-16 0z" fill="#d9f0ec" stroke="#07191b" stroke-width="2" stroke-linejoin="round"/><path d="M41.500 46L39 27" stroke="#07191b" stroke-width="6.500" stroke-linecap="round"/><path d="M41.500 46L39 27" stroke="#eaf4f4" stroke-width="3" stroke-linecap="round"/>',
  Ex: '<path d="M0 0h48v48H0z" fill="#f59aa0"/><path d="M8 49C5 20 11 4 24 4s19 16 16 45z" fill="#2e1c19"/><path d="M12 49c1-9 5-11 12-11s11 2 12 11z" fill="#17686b"/><ellipse cx="24" cy="23" rx="11" ry="13" fill="#f6cfae"/><path d="M12 19c1-10 7-12 12-12s11 2 12 12c-6-1-11-4-14-8-2 4-6 7-10 8z" fill="#2e1c19"/><path d="M12.500 19.500h23v2c0 4-2 6.500-5.500 6.500-3 0-5-2-5.300-5h-1.400c-.3 3-2.300 5-5.300 5-3.500 0-5.500-2.500-5.500-6.500z" fill="#07191b"/><path d="M15.500 22l3 3M28 22l3 3" stroke="#fff" stroke-width="1.800" stroke-linecap="round"/><path d="M20 32.500c3.500 1 7 0 9-3" stroke="#c3142a" stroke-width="2.800" stroke-linecap="round" fill="none"/>',
  Gym: '<path d="M0 0h48v48H0z" fill="#8fd0c0"/><path d="M15.500 21C10 8 17 5 24 5s14 3 8.500 16" stroke="#07191b" stroke-width="9" fill="none"/><path d="M15.500 21C10 8 17 5 24 5s14 3 8.500 16" stroke="#5f7477" stroke-width="4.500" fill="none"/><circle cx="24" cy="30" r="14" fill="#5f7477" stroke="#07191b" stroke-width="2.400"/><g fill="#fff"><circle cx="19" cy="28" r="3.400"/><circle cx="29" cy="28" r="3.400"/></g><g fill="#07191b"><circle cx="19.300" cy="29" r="1.600"/><circle cx="28.700" cy="29" r="1.600"/></g><path d="M14.500 24l5-2.500M33.500 24l-5-2.500M20 37q4-3.500 8 0" ' + INK_LINE + '/><path d="M32.500 31c2 3 2.500 4 2.500 5a2.500 2.500 0 0 1-5 0c0-1 .5-2 2.500-5z" fill="#a9e4ff" stroke="#07191b" stroke-width="1.400"/>',
};
const callerArt = (who) => CALLERS[who]
  || `<path d="M0 0h48v48H0z" fill="#17686b"/><text x="24" y="33" text-anchor="middle" fill="#fff4e0" font-size="27">${/[a-z0-9]/i.exec(who)?.[0].toUpperCase() || '?'}</text>`;
const icon = (id, cls = '') => `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true"><use href="#i-${id}"/></svg>`;

// ---------- HUD ----------

export const createHud = ({
  handleStart, handleSell, handleRestart, handleMute, handleShop, handleCloseShop, handlePreview, handleBuy, handleWear,
  handleDaily, handlePause, handleResume, handleQuit, handlePicture, handleSavePicture, handleCode, handleSame,
} = {}) => {
  const hud = $('#hud');
  const ui = {
    lit: $('.wm-lit', hud), start: $('.start', hud), record: $('.record', hud),
    lev: $('.lev', hud), levText: $('.lev-text', hud), ring: $('.lev-ring', hud), money: $('.money', hud),
    margin: $('.margin', hud), wax: $('.margin-move', hud),
    sell: $('.sell', hud), sellValue: $('.sell-value', hud), sellCoins: $('.sell-coins b', hud), edge: $('.edge', hud), flash: $('.flash', hud),
    bubble: $('.bubble', hud), bubbleText: $('.bubble p', hud), popups: $('.popups', hud), banner: $('.banner', hud),
    end: $('.end', hud), panel: $('.end-panel', hud), pour: $('.end-wax', hud), again: $('.again', hud),
    copy: $('.copy', hud), copyBox: $('.copy-box', hud), chart: $('.end-chart', hud), mute: $('.mute', hud), result: $('.result', hud),
    front: $('.front', hud), road: $('.road', hud), roadFill: $('.road-fill', hud), roadMove: $('.road-move', hud), roadFlag: $('.road-flag', hud), ticks: [...hud.querySelectorAll('.road-tick')],
    hint: $('.hint', hud), hintText: $('.hint-text', hud), hintKey: $('.hint-key', hud), wallet: $('.wallet', hud), walletTotal: $('.wallet-total', hud), haul: $('.haul', hud), gain: $('.wallet-gain', hud), flow: $('.flow', hud), call: $('.call', hud), purse: $('.purse', hud), photo: $('.photo', hud), print: $('.print img', hud), dark: $('.print-dark span', hud), save: $('.save', hud), saveHint: $('.save-hint', hud), ask: $('.ask', hud), code: $('.ask-code', hud), wrong: $('.ask-wrong', hud), gem: $('.gem', hud), twist: $('.twist', hud), twistText: $('.twist-text', hud), callCard: $('.call-card', hud), callSaid: $('.call-said', hud), callSr: $('.call-sr', hud),
    shop: $('.shop', hud), act: $('.shop-act', hud), shopCoins: $('.shop-coins b', hud), pause: $('.pause', hud), sound: $('.pause-sound', hud),
  };

  let state = 'loading';
  let endAt = 0;
  let endData = null;
  // Clean slate: nothing of a run may float over another screen, and no old animation may finish on top of a new one.
  const scripted = (node) => node.getAnimations({ subtree: true }).filter((a) => a.constructor === Animation);
  const clearMoments = () => {
    hideBubble();
    hint(null);
    hangUp();
    clearTimeout(quiet);
    clearTimeout(wordTimer);
    hud.classList.remove('has-banner', 'has-word', 'is-danger');
    now.danger = null;
    [ui.popups, ui.banner, ui.flash].forEach((n) => scripted(n).forEach((a) => a.cancel()));
  };
  const clearEnd = () => {
    cancelAnimationFrame(rollFrame);
    [ui.end, ui.flow, ui.wallet].forEach((n) => scripted(n).forEach((a) => a.cancel()));
    delete hud.dataset.kind;
    delete hud.dataset.settled;
  };
  // One sheet at a time may lie on top of a screen. It goes when the screen goes.
  let sheet = null;
  // Everything behind an open sheet is inert, so taps, focus and screen readers stay inside.
  const behind = [...hud.children].filter((n) => !n.matches('.sheet, .sr, .defs'));
  const closeSheet = (refocus = true) => {
    if (!sheet) return;
    const { node, back } = sheet;
    sheet = null;
    if (node.contains(document.activeElement)) document.activeElement.blur();
    node.classList.remove('is-on');
    behind.forEach((n) => { n.inert = false; });
    if (refocus && back?.isConnected) back.focus({ preventScroll: true });
  };
  // The picture of the last result. It is made when somebody asks for it, and only once.
  const photo = { data: null, canvas: null, url: '' };
  const dropPhoto = () => {
    if (photo.url) URL.revokeObjectURL(photo.url);
    Object.assign(photo, { data: null, canvas: null, url: '' });
    ui.photo.classList.remove('is-ready', 'is-lost', 'is-manual', 'has-copy');
    ui.print.removeAttribute('src');
    ui.print.alt = '';
    ui.dark.textContent = 'Developing the photo';
    ui.save.disabled = true;
    ui.save.firstElementChild.textContent = 'Save picture';
    ui.saveHint.textContent = '';
    ui.copyBox.hidden = true;
  };
  const setState = (next) => {
    if (state === 'end' && next !== 'end') clearEnd();
    if (['title', 'end', 'shop'].includes(next)) clearMoments();
    closeSheet(false);
    state = next;
    hud.dataset.state = next;
  };

  // ----- leverage badge -----
  const fires = [...hud.querySelectorAll('.lev-fire')];
  const drawFlames = (list) => {
    fires.forEach((n) => { n.textContent = ''; });
    // All outlines first, then the colours, so the tongues melt into one fire. The bright core is a picture of its own:
    // two whole pictures that sway against each other cost nothing, single tongues would be painted again every frame.
    [['#07191b', 1, 7], ['#ff5a36', 1], ['#ffa630', 0.74], ['#ffe9a8', 0.46]].forEach(([fill, k, line]) => {
      list.forEach(([x, h, w]) => {
        const g = svg('g', { transform: `translate(${x} ${-24 + Math.abs(x) * 0.32}) scale(${w * k} ${h * k})` }, fires[k < 1 ? 1 : 0]);
        const p = svg('path', { d: TONGUE, fill }, g);
        if (line) { p.setAttribute('stroke', fill); p.setAttribute('stroke-width', line * 2); p.setAttribute('vector-effect', 'non-scaling-stroke'); p.setAttribute('stroke-linejoin', 'round'); }
      });
    });
  };

  const drawLevel = (i) => {
    const l = LEVELS[i];
    ui.lev.dataset.lev = i;
    ui.lev.setAttribute('aria-label', `Leverage ${LEV[i]}x`);
    $('.lev-shape', hud).setAttribute('d', l.d);
    $('.lev-shape-back', hud).setAttribute('d', l.d);
    const s = ui.lev.style;
    ui.purse.style.setProperty('--s', l.s);
    s.setProperty('--s', l.s); s.setProperty('--lev-fill', l.fill); s.setProperty('--lev-side', l.side);
    s.setProperty('--lev-ink', l.ink); s.setProperty('--ring', l.ring); s.setProperty('--gloss', l.gloss);
    s.setProperty('--beat', `${l.beat}s`); s.setProperty('--thump', l.thump);
    ui.levText.style.fontSize = `${l.size}px`;
    ui.levText.setAttribute('y', l.size * 0.35);
    ui.levText.textContent = `${LEV[i]}x`;
    drawFlames(l.flames || []);
  };

  // ----- per-frame state, written to the DOM only when it changes -----
  const money = createOdometer($('.money-in', hud));
  const now = { road: -1, flag: -1, zone: -1, record: false, lev: -1, ring: -1, margin: -1, wax: null, danger: null, edge: -1, sell: '', reward: 0, open: null, tier: -1, up: false, down: false };
  let lastTick = 0;
  let lastValue = START_MONEY;
  let popBase = START_MONEY;
  let popAt = 0;
  let dropAt = 0;
  let peak = START_MONEY;

  const setMargin = (m) => {
    // A little hysteresis on both steps, so nothing flickers on a threshold.
    const wax = m <= (now.wax ? WAX_SHOW + 0.05 : WAX_SHOW);
    const q = Math.round(m * 100) / 100;
    // While it is hidden nobody needs it to move.
    if (wax && (q !== now.margin || !now.wax)) ui.wax.style.transform = `translateY(${q * 100}%)`;
    now.margin = q;
    if (wax !== now.wax) { now.wax = wax; ui.margin.classList.toggle('is-on', wax); }
    const danger = m < (now.danger ? WAX_ALARM + 0.04 : WAX_ALARM);
    if (danger !== now.danger) { now.danger = danger; hud.classList.toggle('is-danger', danger); }
    const edge = danger ? Math.round((0.42 + 0.58 * clamp((WAX_ALARM - m) / WAX_ALARM, 0, 1)) * 10) / 10 : 0;
    if (edge !== now.edge) { now.edge = edge; ui.edge.style.opacity = edge; }
  };

  // `open` is false once he is falling with no way back: nobody buys from a man in the air.
  // What a sale would pay right now. A number that only grows a little must not dance: one bump at a time.
  let bumpAt = 0;
  const setReward = (coins) => {
    const n = Math.max(0, Math.floor(coins));
    if (n === now.reward) return;
    const grew = n > now.reward;
    now.reward = n;
    ui.sell.classList.toggle('has-coins', n > 0);
    if (!n) return;
    ui.sellCoins.textContent = `+${n.toLocaleString('en-US')}`;
    const t = performance.now();
    if (!grew || calm() || t - bumpAt < 450) return;
    bumpAt = t;
    ui.sellCoins.parentElement.animate([{ scale: '1' }, { scale: '1.16', offset: 0.35 }, { scale: '1' }], { duration: 240, easing: 'ease-out' });
  };

  const setSell = (value, open = true) => {
    if (open !== now.open) {
      now.open = open;
      ui.sell.classList.toggle('is-late', !open);
      ui.sell.setAttribute('aria-disabled', String(!open));
    }
    const text = open ? formatMoney(value) : 'Too late';
    if (text === now.sell) return;
    now.sell = text;
    ui.sellValue.textContent = text;
    const tier = value < START_MONEY ? 0 : value < 2500 ? 1 : value < 10000 ? 2 : value < 50000 ? 3 : value < 250000 ? 4 : 5;
    if (tier !== now.tier) { now.tier = tier; ui.sell.dataset.tier = tier; }
  };

  const setRoad = (progress, zone, best) => {
    const p = Math.round(clamp(progress, 0, 1) * 250) / 250;
    if (p !== now.road) {
      now.road = p;
      ui.roadMove.style.transform = `translateX(${p * 100}%)`;
      ui.roadFill.style.transform = `translateX(${(p - 1) * 100}%)`;
    }
    const flag = Math.round(clamp(best, 0, 1) * 400) / 400;
    if (flag !== now.flag) { now.flag = flag; ui.roadFlag.style.setProperty('--at', flag); ui.roadFlag.style.opacity = flag > 0.02 ? 1 : 0; }
    if (zone !== now.zone) { now.zone = zone; ui.ticks.forEach((n, i) => n.classList.toggle('is-past', zone > i)); }
    const record = flag > 0.02 && p > flag;
    if (record !== now.record) { now.record = record; ui.road.classList.toggle('is-record', record); }
  };

  const setMood = (up, down) => {
    if (up !== now.up) { now.up = up; ui.money.classList.toggle('is-up', up); }
    if (down !== now.down) { now.down = down; ui.money.classList.toggle('is-down', down); }
  };

  const popMoney = (gain) => {
    if (calm()) return;
    const k = clamp(1.05 + gain * 0.35, 1.07, 1.26);
    ui.money.animate([{ transform: 'none' }, { transform: `scale(${k}) rotate(-1.5deg)`, offset: 0.22 }, { transform: 'scale(.97)', offset: 0.6 }, { transform: 'none' }],
      { duration: 340, easing: 'ease-out' });
  };

  // The free life: a diamond beside the badge. It pops in, and bursts along its cuts when it is used up.
  const cuts = [...ui.gem.querySelectorAll('g path')];
  const BURST = [[-13, -17, -80], [-3, -23, 60], [14, -17, 90], [-24, -5, -120], [25, -4, 130], [-15, 16, -70], [2, 25, 40], [17, 14, 100]];
  const setShield = (on, silent = calm()) => {
    if (now.shield === on) return;
    now.shield = on;
    scripted(ui.gem).forEach((a) => a.cancel());
    ui.gem.classList.toggle('is-on', on);
    ui.gem.classList.toggle('is-broken', !on && !silent);
    if (silent) return;
    if (on) { ui.gem.firstElementChild.animate([{ opacity: 0, transform: 'scale(.2) rotate(-50deg)' }, { opacity: 1, transform: 'scale(1.5) rotate(12deg)', offset: 0.5 }, { opacity: 1, transform: 'scale(.9) rotate(-4deg)', offset: 0.75 }, { opacity: 1, transform: 'none' }], { duration: 460, easing: 'ease-out' }); return; }
    cuts.forEach((cut, i) => {
      const [x, y, turn] = BURST[i];
      cut.animate([{ transform: 'none', opacity: 1 }, { transform: 'scale(1.16)', opacity: 1, offset: 0.14, easing: 'cubic-bezier(.1,.7,.3,1)' }, { transform: `translate(${x * 1.5}px, ${y * 1.5 + 12}px) rotate(${turn}deg) scale(.5)`, opacity: 0 }], { duration: 620, fill: 'forwards' })
        .onfinish = () => { if (i) return; scripted(ui.gem).forEach((a) => a.cancel()); ui.gem.classList.remove('is-broken'); };
    });
  };

  const resetRun = () => {
    setShield(false, true);
    lastValue = popBase = peak = START_MONEY;
    popAt = dropAt = 0;
    money.set(START_MONEY);
    setMood(false, false);
    now.lev = 0;
    drawLevel(0);
    now.ring = -1;
    setMargin(1);
    setSell(START_MONEY);
    setReward(0);
    setRoad(0, 0, Math.max(0, now.flag));
    delete hud.dataset.settled;
    ui.sell.classList.remove('is-hit');
  };

  const update = ({ value, lev = 0, levProgress = 0, margin = 1, progress = 0, zone = 0, bestProgress = 0, canSell = true, shield = false, saleCoins = 0 }) => {
    const t = performance.now();
    const dt = Math.min(0.05, (t - lastTick) / 1000);
    lastTick = t;
    peak = Math.max(peak, value);

    if (value > popBase * 1.012 && t - popAt > 130) { popMoney(value / popBase - 1); popAt = t; popBase = value; }
    if (value < lastValue * 0.9996) { dropAt = t; popBase = value; }
    lastValue = value;
    const down = t - dropAt < 170;
    setMood(!down && t - popAt < 300, down);
    money.step(value, dt, down ? 18 : 14, 6, 0.22); // two amounts on one screen must agree

    const i = clamp(Math.round(lev), 0, 7);
    if (i !== now.lev) {
      const up = i > now.lev;
      now.lev = i;
      drawLevel(i);
      if (!calm()) ui.lev.animate(up
        ? [{ transform: 'scale(.6) rotate(-24deg)' }, { transform: 'scale(1.32) rotate(9deg)', offset: 0.45 }, { transform: 'none' }]
        : [{ transform: 'scale(1.1)' }, { transform: 'scale(.78) rotate(8deg)', offset: 0.4 }, { transform: 'none' }], { duration: up ? 420 : 320, easing: 'ease-out' });
    }
    const ring = i === 7 ? 100 : Math.round(clamp(levProgress, 0, 1) * 100);
    if (ring !== now.ring) { now.ring = ring; ui.ring.style.strokeDasharray = `${ring} 100`; ui.ring.style.opacity = ring ? 1 : 0; }

    if (state !== 'run') return;
    setShield(!!shield);
    setMargin(canSell ? clamp(margin, 0, 1) : 1); // when it is too late to sell, a warning helps nobody
    setSell(value, canSell);
    setReward(canSell ? saleCoins : 0);
    setRoad(progress, zone, bestProgress);
  };

  // ----- floating moments -----
  const say = { text: '', w: 0, h: 0, x: NaN, y: NaN, on: false };
  const pool = Array.from({ length: 14 }, () => ({ node: el('span', 'pop', ui.popups), text: '', x: 0, y: 0, cx: 0, cy: 0, hw: 0, hh: 0, fit: 1, rise: 1, at: -1e9, until: 0 }));
  let nextPop = 0;
  let wordTimer = 0;
  let ceiling = 60;
  let edge = innerWidth;
  let floorLine = 60;
  const badge = { right: 0, bottom: 0 };
  const lesson = { on: false, right: 0, top: 0 };
  const measure = () => {
    ceiling = ui.road.getBoundingClientRect().bottom;
    floorLine = ui.money.getBoundingClientRect().bottom;
    const lev = ui.lev.getBoundingClientRect();
    Object.assign(badge, { right: lev.right, bottom: lev.bottom });
    edge = ui.mute.getBoundingClientRect().right;
  };
  // On phones he is small and stands at the left edge, so a word on top of him hides the game.
  // There the words get a place of their own: above his head, or left of him when the phone lies on its side.
  const HERO_LEFT = 0.27; // where he begins on a phone on its side, in widths of the screen
  const HERO_RIGHT = 0.36; // where he ends on an upright one
  // A word whose animation was cut off (new screen, new run) is gone, whatever its time says.
  const showing = (o, t) => t < o.until && o.node.getAnimations().length > 0;
  const pushOut = (o) => {
    o.until = 0;
    const from = getComputedStyle(o.node).transform;
    o.node.getAnimations().forEach((a) => a.cancel());
    if (!calm()) o.node.animate([{ opacity: 1, transform: from }, { opacity: 0, transform: `translateY(-24px) ${from}` }], { duration: 120, easing: 'ease-in' });
  };
  const covers = (p, left, top, right, bottom) => p.cx + p.hw > left && p.cx - p.hw < right && p.cy + p.hh > top && p.cy - p.hh < bottom;
  const shrink = (p, k) => { p.fit *= k; p.hw *= k; p.hh *= k; };
  // Finds the place on a phone. False: there is none, and a small number is not worth covering something for.
  const settlePop = (p, t, tall, y, head, word) => {
    const others = pool.filter((o) => o !== p && showing(o, t)).sort((m, n) => m.at - n.at);
    while (others.length > 1) pushOut(others.shift());
    const [other] = others;
    let roof = badge.bottom + 8;
    if (!tall) {
      const lane = innerWidth * HERO_LEFT;
      if (2 * p.hw > lane - 8) shrink(p, (lane - 8) / (2 * p.hw));
      p.cx = Math.min(p.cx, lane - p.hw);
      p.cy = clamp(y, roof + p.hh, innerHeight - 8 - p.hh);
    } else {
      // Under the road and beside the badge, higher than he ever jumps: he must not leap into a word that is still up.
      const floor = Math.min(head - 6, innerHeight * (innerWidth < 600 ? 0.275 : 0.215));
      roof = ceiling + 8;
      p.cx = Math.min(Math.max(p.cx, badge.right + 6 + p.hw), innerWidth - 8 - p.hw);
      if (2 * p.hh > floor - roof) shrink(p, clamp((floor - roof) / (2 * p.hh), 0.7, 1));
      p.cy = Math.max(roof, floor - 2 * p.hh) + p.hh;
    }
    if (other && covers(p, other.cx - other.hw, other.cy - other.hh, other.cx + other.hw, other.cy + other.hh)) {
      const above = other.cy - other.hh - p.hh;
      if (above - p.hh > roof) p.cy = above; else pushOut(other);
    }
    p.rise = clamp((p.cy - p.hh - roof) / 30, 0, 1);
    const talks = !word && say.on && covers(p, say.x - 4, say.y - 4, say.x + say.w + 4, say.y + say.h + 20);
    if (talks) {
      const above = say.y - p.hh - 6;
      if (above - p.hh < roof) return false;
      p.cy = above;
      p.rise = clamp((p.cy - p.hh - roof) / 30, 0, 1);
    }
    const busy = (t < loud.until && covers(p, loud.left - 6, 0, innerWidth, loud.bottom + 40)) || (phone.on && covers(p, phone.left, 0, innerWidth, phone.bottom + 40))
      || (lesson.on && covers(p, 0, lesson.top - 8, lesson.right, innerHeight));
    if (!busy) return true;
    if (!word || !tall) return false;
    // A word that matters steps to his right side, below the announcement.
    const left = innerWidth * HERO_RIGHT;
    if (2 * p.hw > innerWidth - 8 - left) shrink(p, (innerWidth - 8 - left) / (2 * p.hw));
    p.cx = left + p.hw;
    p.cy = Math.max(y, (t < loud.until ? loud.bottom : 0) + 40 + p.hh, (phone.on ? phone.bottom : 0) + 40 + p.hh);
    return !(lesson.on && covers(p, 0, lesson.top - 8, lesson.right, innerHeight));
  };

  const popup = ({ text, kind = 'info', x = innerWidth / 2, y = innerHeight / 2, head }) => {
    const t = performance.now();
    const word = !/\d/.test(text);
    // The same word twice says nothing new.
    if (word && pool.some((o) => showing(o, t) && o.text === text)) return;
    const p = pool[nextPop];
    nextPop = (nextPop + 1) % pool.length;
    // Words are moments, plain amounts are small change.
    const big = kind === 'gold' || word;
    p.node.getAnimations().forEach((a) => a.cancel());
    p.node.textContent = p.text = text;
    p.node.className = `pop k-${kind}${big ? ' is-big' : ''}`;
    const w = p.node.offsetWidth;
    const h = p.node.offsetHeight;
    const tilt = big ? -5 : ((nextPop % 3) - 1) * 4;
    // The box that must stay on the screen is the one at its largest: scaled, tilted and with the outline around it.
    // The springy start shoots past the 1.18 of the keyframe, up to about 1.27.
    const grow = calm() ? 1 : 1.28;
    const turn = calm() ? 0 : (Math.abs(tilt) * 1.3 * Math.PI) / 180;
    const wide = (w * Math.cos(turn) + h * Math.sin(turn) + h * 0.3) * grow;
    const high = (w * Math.sin(turn) + h * Math.cos(turn) + h * 0.3) * grow;
    const fit = Math.min(1, (innerWidth - 16) / wide);
    const hw = (wide * fit) / 2;
    const hh = (high * fit) / 2;
    Object.assign(p, { fit, hw, hh, rise: 1, until: 0, cx: clamp(x, 8 + hw, innerWidth - 8 - hw) });
    const tall = innerWidth <= innerHeight;
    if (tall || innerHeight <= 480) {
      if (!settlePop(p, t, tall, y, head ?? y - innerHeight * 0.08, word)) return;
    } else {
      // Calls that land together stack upwards instead of printing over each other.
      let py = y;
      pool.forEach((o) => { if (o !== p && t - o.at < 420 && Math.abs(o.x - x) < 170 && Math.abs(o.y - py) < h) py = o.y - h * 0.98; });
      // Never print over the speech bubble: go above it.
      if (say.on && Math.abs(x - say.x - say.w / 2) < (w + say.w) / 2 && py + h / 2 > say.y && py - h / 2 - 30 < say.y + say.h && say.y > h + 40) py = say.y - h * 0.6;
      Object.assign(p, { x, y: py });
      // Below the road to the moon, with room to drift upwards. Never across the money or a lesson.
      py = clamp(py, ceiling + 28 + hh, innerHeight - 8 - hh);
      if (p.cx - hw < ui.money.offsetLeft + ui.money.offsetWidth + 40) py = Math.max(py, floorLine + 28 + hh);
      // An announcement keeps its place: small words step aside, wide ones go below it.
      if (t < loud.until && p.cx + hw > loud.left - 6 && py - hh < loud.bottom + 40) {
        if (loud.left - 6 - 2 * hw > 8 && p.cx + hw - loud.left < hw) p.cx = loud.left - 6 - hw; else py = loud.bottom + 40 + hh;
      }
      if (phone.on && p.cx + hw > phone.left) py = Math.max(py, phone.bottom + 40 + hh);
      if (lesson.on && p.cx - hw < lesson.right) py = Math.min(py, lesson.top - hh - 8);
      p.cy = py;
    }
    const time = big ? 980 : 820;
    p.at = t;
    p.until = t + time;
    // He does not talk over a big word.
    if (big) { clearTimeout(wordTimer); hud.classList.add('has-word'); wordTimer = setTimeout(() => hud.classList.remove('has-word'), 860); }
    const at = (dy, s, r) => `translate(${p.cx - w / 2}px, ${p.cy - h / 2 + dy * (dy < 0 ? p.rise : 1)}px) scale(${s * p.fit}) rotate(${r}deg)`;
    p.node.animate(calm()
      ? [{ opacity: 1, transform: at(0, 1, 0) }, { opacity: 1, transform: at(0, 1, 0), offset: 0.8 }, { opacity: 0, transform: at(0, 1, 0) }]
      : [
        { opacity: 0, transform: at(16, 0.35, tilt * 2.4), easing: 'cubic-bezier(.2,1.5,.5,1)' },
        { opacity: 1, transform: at(-6, 1.18, tilt), offset: 0.16 },
        { opacity: 1, transform: at(-10, 1, tilt), offset: 0.3 },
        { opacity: 1, transform: at(-30, 1, tilt), offset: 0.72, easing: 'ease-in' },
        { opacity: 0, transform: at(-58, 0.86, tilt) },
      ], { duration: time });
  };

  // (x, y) is where the tail points, just above the hero's head.
  const bubble = ({ text, x, y }) => {
    if (text !== say.text || !say.on) {
      if (text !== say.text) ui.bubbleText.textContent = text;
      say.text = text;
      say.w = ui.bubble.offsetWidth;
      say.h = ui.bubble.offsetHeight;
      say.x = NaN;
      if (!say.on) { say.on = true; ui.bubble.classList.add('is-on'); }
    }
    const left = Math.round(clamp(x - 30, 12, innerWidth - say.w - 12) * 2) / 2;
    let topY = Math.round(clamp(y - say.h - 26, 12, innerHeight - say.h - 30) * 2) / 2;
    // He slips under the ringing phone as far as his own head allows. Where that is not enough, he listens.
    const near = phone.on && left + say.w > phone.left - 8 && topY < phone.bottom + 10;
    if (near) topY = Math.max(topY, Math.min(phone.bottom + 10, Math.round(y - say.h - 8)));
    const under = near && topY < phone.bottom + 4;
    if (under !== say.under) { say.under = under; ui.bubble.classList.toggle('is-under', under); }
    if (left === say.x && topY === say.y) return;
    say.x = left;
    say.y = topY;
    ui.bubble.style.transform = `translate(${left}px, ${topY}px)`;
    const tail = Math.round(clamp(x - left - 4, 18, say.w - 48));
    if (tail !== say.tail) { say.tail = tail; ui.bubble.style.setProperty('--tail', `${tail}px`); }
  };
  const hideBubble = () => { if (!say.on) return; say.on = false; ui.bubble.classList.remove('is-on'); };

  // Announcements stand where he never is: he stays left of 43 % of a wide screen and of 34 % of a tall one, however
  // high he jumps. Titles shrink a little, then break in two; `left` and `bottom` keep the floating words away.
  const loud = { at: 0, until: 0, left: 0, bottom: 0, kind: '', data: null, next: null };
  const halve = (text) => {
    const middle = text.length / 2;
    let cut = -1;
    for (let i = text.indexOf(' '); i > 0; i = text.indexOf(' ', i + 1)) if (cut < 0 || Math.abs(i - middle) < Math.abs(cut - middle)) cut = i;
    return cut < 0 ? text : `${text.slice(0, cut)}\n${text.slice(cut + 1)}`;
  };
  const fitBanner = () => {
    const [strong, span] = ui.banner.children;
    const tall = innerWidth <= innerHeight;
    const from = innerWidth * (tall ? 0.36 : 0.46);
    // Room for the outline, the tilt and the slow growth.
    const room = Math.min(edge - from, 620) / 1.1;
    strong.style.fontSize = '';
    const size = parseFloat(getComputedStyle(strong).fontSize);
    let k = room / strong.offsetWidth;
    if (k < 0.7) { strong.textContent = halve(strong.textContent); k = Math.min(0.72, room / strong.offsetWidth); }
    if (k < 1) strong.style.fontSize = `${size * k}px`;
    span.style.fontSize = '';
    if (span.offsetWidth > room) span.textContent = halve(span.textContent);
    if (span.offsetWidth > room) span.style.fontSize = `${(parseFloat(getComputedStyle(span).fontSize) * room) / span.offsetWidth}px`;
    const half = Math.max(strong.offsetWidth, span.offsetWidth) * 0.55;
    const x = Math.round(clamp(innerWidth * (tall ? 0.67 : 0.65), from + half, edge - half));
    ui.banner.style.translate = `${x}px`;
    loud.left = x - half;
    loud.bottom = ui.banner.offsetTop + ui.banner.offsetHeight;
  };

  let quiet = 0;
  const banner = (data) => {
    const { title, sub = '', kind = 'gold' } = data;
    // The phone wins. A joke waits until he has hung up, news would be old by then.
    if (phone.on) { if (kind === 'gold' || !loud.next) loud.next = { data, kind, at: performance.now() }; return; }
    // One voice at a time: the hero shuts up while an announcement is on.
    clearTimeout(quiet);
    hud.classList.add('has-banner');
    // The badge already shows the leverage, so its banners stay small and short. Only 100x gets the big one.
    const level = /^\d+x$/i.test(title);
    const max = /^100x$/i.test(title);
    const time = max ? 1200 : level ? 780 : 1000;
    ui.banner.classList.toggle('is-level', level && !max);
    ui.banner.classList.toggle('is-max', max);
    quiet = setTimeout(() => hud.classList.remove('has-banner'), time - 60);
    const [strong, span] = ui.banner.children;
    strong.textContent = title;
    strong.className = `k-${kind}`;
    span.textContent = sub;
    scripted(ui.banner).forEach((a) => a.cancel());
    fitBanner();
    Object.assign(loud, { data, kind, at: performance.now(), until: performance.now() + time });
    // Less slope on tall screens: its right end would climb into the little moon.
    const tilt = innerWidth <= innerHeight ? -2 : -3;
    ui.banner.animate(calm()
      ? [{ opacity: 1 }, { opacity: 1, offset: 0.85 }, { opacity: 0 }]
      : [
        { opacity: 0, transform: `scale(${max ? 2.1 : 1.5}) rotate(${tilt * 3}deg)`, easing: 'cubic-bezier(.5,0,.8,.4)' },
        { opacity: 1, transform: `scale(.93) rotate(${tilt}deg)`, offset: 0.12, easing: 'ease-out' },
        { opacity: 1, transform: `scale(1.04) rotate(${tilt}deg)`, offset: 0.22 },
        { opacity: 1, transform: `scale(1) rotate(${tilt}deg)`, offset: 0.32 },
        { opacity: 1, transform: `scale(1.03) rotate(${tilt * 0.8}deg)`, offset: 0.82, easing: 'ease-in' },
        { opacity: 0, transform: `scale(1.16, .5) rotate(${tilt * 0.7}deg) translateY(-50px)` },
      ], { duration: time });
  };

  // A wrapped line keeps the full width of its box, so a sign or a bubble is cut to the words.
  const hug = (node) => {
    node.style.width = '';
    const words = document.createRange();
    words.selectNodeContents(node);
    node.style.width = `${Math.ceil(words.getBoundingClientRect().width) + 2}px`;
  };

  // ----- somebody calls -----
  // It rings, he does not answer, a message arrives. Three moments, each written and measured once: nothing loops
  // and nothing is read per frame. `left` and `bottom` tell banners, popups and his own words where not to go.
  const RING = 2800;
  const READ = 2200;
  const phone = { on: false, left: 0, bottom: 0, timers: [] };
  // Two bursts with a breath between them, like a phone on a table.
  const buzz = (x, deg) => {
    const frames = [];
    [0, 0.6].forEach((from) => {
      for (let i = 0; i <= 18; i++) {
        const side = i % 18 ? (i % 2 ? 1 : -1) : 0;
        frames.push({ offset: from + (i / 18) * 0.4, transform: `translateX(${side * x}px) rotate(${side * deg}deg)` });
      }
    });
    return frames;
  };
  const BUZZ_CARD = buzz(2.5, 1.1);
  const BUZZ_HORN = buzz(0, 15);
  const hangUp = () => {
    phone.timers.forEach(clearTimeout);
    phone.timers.length = 0;
    if (!phone.on) return;
    phone.on = false;
    scripted(ui.call).forEach((a) => a.cancel());
    ui.call.className = 'call';
    ui.twist.classList.remove('is-shy');
    ui.callSr.textContent = '';
    loud.next = null;
  };
  const endCall = () => {
    const { next } = loud;
    hangUp();
    if (next && (next.kind === 'gold' || performance.now() - next.at < 1500)) banner(next.data);
  };
  const missCall = (who, missed, text) => {
    ui.call.classList.add('is-missed');
    $('small', ui.callCard).textContent = `Missed call (${missed})`;
    phone.bottom = ui.call.offsetTop + ui.call.offsetHeight;
    // Only the message is worth interrupting somebody for.
    ui.callSr.textContent = `${who}: ${text}`;
    if (calm()) return;
    ui.callSaid.animate([{ opacity: 0, transform: 'translateY(-14px) scale(.5)' }, { opacity: 1, transform: 'translateY(2px) scale(1.06)', offset: 0.6 }, { opacity: 1, transform: 'none' }], { duration: 280, easing: 'ease-out' });
  };
  const call = ({ who = '', missed = 1, text = '' } = {}) => {
    if (state !== 'run') return;
    hangUp();
    $('.call-face', ui.call).innerHTML = callerArt(who);
    $('b', ui.callCard).textContent = who;
    $('small', ui.callCard).textContent = 'is calling';
    ui.callSaid.firstElementChild.textContent = text;
    ui.call.className = 'call is-on';
    ui.twist.classList.add('is-shy');
    hug(ui.callSaid.firstElementChild);
    Object.assign(phone, { on: true, left: ui.call.offsetLeft, bottom: ui.call.offsetTop + ui.callCard.offsetHeight });
    // An announcement that was up makes way; one that nobody could read yet comes back later.
    if (hud.classList.contains('has-banner')) {
      clearTimeout(quiet);
      hud.classList.remove('has-banner');
      scripted(ui.banner).forEach((a) => a.cancel());
      loud.until = 0;
      if (loud.kind === 'gold' && performance.now() - loud.at < 600) loud.next = { data: loud.data, kind: 'gold', at: performance.now() };
    }
    phone.timers.push(setTimeout(missCall, RING, who, missed, text), setTimeout(() => {
      if (calm()) { endCall(); return; }
      ui.call.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateX(70%)' }], { duration: 240, easing: 'ease-in', fill: 'forwards' });
      phone.timers.push(setTimeout(endCall, 240));
    }, RING + READ));
    if (calm()) return;
    ui.call.animate([{ opacity: 0, transform: 'translateX(105%)' }, { opacity: 1, transform: 'translateX(-9px)', offset: 0.7 }, { opacity: 1, transform: 'none' }], { duration: 340, easing: 'ease-out' });
    ui.callCard.animate(BUZZ_CARD, { duration: 2000, delay: 380 });
    $('.call-phone', ui.call).animate(BUZZ_HORN, { duration: 2000, delay: 380 });
  };

  // One friendly teaching line with a finger that shows the move.
  const hint = (h) => {
    const on = !!(h && h.text) && (state === 'run' || state === 'pause');
    ui.hint.classList.toggle('is-on', on);
    hud.classList.toggle('is-hinting', on && h.icon === 'sell');
    // One voice at a time: the meter waits until the lesson is over.
    hud.classList.toggle('is-teaching', on);
    lesson.on = on;
    if (!on) { ui.hintText.textContent = ''; return; }
    ui.hint.dataset.icon = h.icon || 'tap';
    ui.hintText.textContent = h.text;
    ui.hintKey.textContent = h.icon === 'sell' ? 'S' : 'Space';
    hug(ui.hintText);
    Object.assign(lesson, { right: ui.hint.offsetLeft + ui.hint.offsetWidth + 12, top: ui.hint.offsetTop - 12 });
    if (!calm()) ui.hint.animate([{ transform: 'translateY(40px) scale(.8)' }, { transform: 'translateY(-5px) scale(1.04)', offset: 0.55 }, { transform: 'none' }], { duration: 300, easing: 'ease-out' });
  };

  const FLASH = { green: ['#7dffb0', 0.34], red: ['#f0263c', 0.5], gold: ['#ffd27a', 0.5], info: ['#fff4e0', 0.34] };
  const flash = (kind = 'info') => {
    const [colour, power] = FLASH[kind] || FLASH.info;
    ui.flash.style.setProperty('--flash', colour);
    ui.flash.getAnimations().forEach((a) => a.cancel());
    ui.flash.animate([{ opacity: calm() ? power * 0.4 : power }, { opacity: 0 }], { duration: 300, easing: 'ease-out' });
  };

  // ----- screens -----
  const setMoneyText = (node, text, value) => {
    node.textContent = text;
    node.classList.toggle('is-up', value > 0);
    node.classList.toggle('is-down', value < 0);
  };

  // Missions look the same on the title and on the result. Steps are only counted when there is more than one.
  const seen = new Map();
  const drawMissions = (host, list) => {
    host.textContent = '';
    list.forEach((m) => {
      const li = el('li', m.done ? 'is-done' : '', host);
      li.innerHTML = `${icon('check', 'm-check')}<span class="m-text"></span>${m.need > 1 ? '<span class="m-count"></span>' : ''}<span class="m-pay"><span></span>${icon('coin', 'coin')}</span>`;
      $('.m-text', li).textContent = m.text;
      $('.m-pay span', li).textContent = m.done ? `+${m.reward}` : m.reward;
      if (m.need > 1) $('.m-count', li).textContent = `${m.have}/${m.need}`;
      li.style.setProperty('--done', m.need > 1 ? clamp(m.have / m.need, 0, 1) : 0);
    });
  };

  // Who he is by now, and how far it is to the next title.
  const drawFame = (fame) => {
    const box = $('.fame', hud);
    box.hidden = !fame;
    ui.front.classList.toggle('has-fame', !!fame);
    if (!fame) return;
    const { followers, title, next } = fame;
    $('.fame-title', hud).textContent = title;
    $('.fame-count', hud).textContent = `${count(followers)} follower${followers === 1 ? '' : 's'}`;
    $('.fame-next', hud).textContent = next ? `Next: ${next.title}, ${count(next.need)}` : 'Nobody is more famous';
    $('.fame-bar i', hud).style.transform = `scaleX(${next ? clamp(followers / next.need, 0.02, 1) : 1})`;
  };

  const showTitle = ({ best = 0, runs = 0, lifetime = 0, coins = 0, moons = 0, missions = [], daily = null, fame = null } = {}) => {
    loading(1);
    // The very first screen stays empty: a name, a button, one sentence about the controls.
    ui.front.classList.toggle('is-back', runs > 0);
    ui.start.firstElementChild.textContent = runs > 0 ? 'Tap to make it worse' : 'Tap to start';
    $('.wardrobe-coins', hud).textContent = coins.toLocaleString('en-US');
    $('.daily', hud).hidden = !daily;
    if (daily) {
      $('.daily-day', hud).textContent = `${daily.label},`;
      $('.daily-line', hud).textContent = daily.best > 0 ? `best ${formatMoney(daily.best)}` : daily.tries > 0 ? 'best $0' : 'not tried';
    }
    drawFame(runs > 0 ? fame : null);
    $('.record-moon', hud).hidden = !moons;
    $('.record-moons', hud).textContent = moons;
    drawMissions($('.missions ul', hud), missions);
    missions.forEach((m) => seen.set(m.id || m.text, m.have));
    const has = runs > 0 || best > 0;
    ui.record.classList.toggle('is-empty', !has);
    if (has) {
      $('.record-best').textContent = best > 0 ? formatMoney(best) : 'none yet';
      setMoneyText($('.record-life'), signed(lifetime), lifetime);
    }
    setState('title');
  };

  // The special rule of this run stays in sight, small and quiet.
  const setTwist = (title) => {
    scripted(ui.twist).forEach((a) => a.cancel());
    ui.twist.classList.toggle('is-on', !!title);
    ui.twistText.textContent = title || '';
    if (!title) return;
    hug(ui.twistText);
    ui.twist.animate(calm() ? [{ opacity: 1 }, { opacity: 1, offset: 0.85 }, { opacity: 0.6 }]
      : [{ opacity: 0, scale: 0.6, easing: 'cubic-bezier(.2,1.5,.5,1)' }, { opacity: 1, scale: 1, offset: 0.08 }, { opacity: 1, scale: 1, offset: 0.85 }, { opacity: 0.6, scale: 1 }], { duration: 3600 });
  };

  const showRun = ({ twist = null } = {}) => {
    if (document.activeElement && hud.contains(document.activeElement)) document.activeElement.blur();
    clearMoments();
    resetRun();
    ui.result.textContent = '';
    lastTick = performance.now();
    measure();
    setState('run');
    setTwist(twist);
  };

  // The run is decided but the result is not up yet: Sell and the meter leave, the money turns gold,
  // or spins down to zero. The game calls it on every sale and every fall.
  const settle = (kind = 'sold') => {
    if (state !== 'run') return;
    // Whatever was being taught, it is over now. And nobody calls a drowning man.
    hint(null);
    hangUp();
    hud.dataset.settled = kind === 'sold' && lastValue < START_MONEY ? 'loss' : kind;
    now.danger = null;
    hud.classList.remove('is-danger');
    setMood(false, false);
    setState('settled');
    if (kind !== 'rekt') return;
    let last = performance.now();
    const drain = (t) => {
      const dt = Math.min(0.05, Math.max(0, t - last) / 1000);
      last = t;
      if (state === 'settled' && money.step(0, dt, 7)) requestAnimationFrame(drain);
    };
    requestAnimationFrame(drain);
  };

  // ----- pause -----
  const showPause = () => {
    if (state !== 'run') return;
    hangUp();
    $('.quit-line', hud).textContent = `Costs you ${formatMoney(lastValue)}`;
    setState('pause');
    $('.resume', hud).focus({ preventScroll: true });
  };
  const hidePause = () => {
    if (state !== 'pause') return;
    document.activeElement?.blur?.();
    lastTick = performance.now();
    setState('run');
  };

  // ----- wardrobe -----
  let stock = { coins: 0, items: [] };
  let pickId = '';
  let boughtAt = -1e9;
  const tiles = new Map();
  const picked = () => stock.items.find((it) => it.id === pickId);
  const paintShop = () => {
    ui.shopCoins.textContent = stock.coins.toLocaleString('en-US');
    stock.items.forEach((it) => {
      const t = tiles.get(it.id);
      if (!t) return;
      const poor = !it.owned && !it.locked && stock.coins < it.price;
      const own = it.worn ? 'Wearing' : it.owned ? 'Owned' : '';
      t.className = `tile${it.worn ? ' is-worn' : ''}${poor ? ' is-poor' : ''}${it.locked ? ' is-locked' : ''}`;
      t.setAttribute('aria-pressed', String(it.id === pickId));
      t.setAttribute('aria-label', `${it.name}, ${own || (it.locked ? `locked: ${it.lockText}` : `${it.price} coins`)}`);
      $('.tile-price', t).innerHTML = own ? own : it.locked ? icon('lock', 'lock') : `${icon('coin', 'coin')}${it.price.toLocaleString('en-US')}`;
    });
    const it = picked();
    if (!it) return;
    $('.shop-name', hud).textContent = it.name;
    $('.shop-line', hud).textContent = it.line;
    const rule = $('.shop-rule', hud);
    rule.textContent = it.rule || '';
    rule.hidden = !it.rule;
    const buy = !it.owned && !it.locked;
    const short = it.price - stock.coins;
    const idle = it.locked || (buy && short > 0) || (it.kind === 'hoodie' && it.worn);
    ui.act.classList.toggle('is-buy', buy && !idle);
    ui.act.disabled = idle;
    ui.act.firstElementChild.innerHTML = it.locked ? it.lockText || 'Locked'
      : buy ? (short > 0 ? `${short.toLocaleString('en-US')} more coins` : `Buy ${icon('coin', 'coin')}${it.price.toLocaleString('en-US')}`)
        : it.worn ? (it.kind === 'hat' ? 'Take off' : 'Wearing it') : 'Wear it';
  };
  const showShop = ({ coins = 0, items = [] } = {}) => {
    stock = { coins, items };
    tiles.clear();
    const hosts = { hat: $('.shop-hats', hud), hoodie: $('.shop-hoodies', hud) };
    Object.values(hosts).forEach((n) => { n.textContent = ''; });
    items.forEach((it) => {
      const t = el('button', 'tile', hosts[it.kind] || hosts.hat);
      t.type = 'button';
      t.dataset.id = it.id;
      t.innerHTML = `${sticker(it)}<span class="tile-price"></span><span class="tile-on">${icon('check')}</span>`;
      tiles.set(it.id, t);
    });
    pickId = (items.find((it) => it.worn && it.kind === 'hat') || items.find((it) => it.worn) || items[0] || {}).id || '';
    paintShop();
    setState('shop');
    if (!still) tiles.get(pickId)?.focus({ preventScroll: true });
  };
  const updateShop = ({ coins = stock.coins, items = stock.items } = {}) => {
    const before = stock;
    stock = { coins, items };
    const got = items.find((it) => it.owned && !before.items.find((o) => o.id === it.id)?.owned);
    paintShop();
    if (!got) return;
    boughtAt = performance.now();
    if (calm()) return;
    tiles.get(got.id)?.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.24) rotate(-5deg)', offset: 0.35 }, { transform: 'scale(.96) rotate(2deg)', offset: 0.7 }, { transform: 'none' }], { duration: 420, easing: 'ease-out' });
    ui.shopCoins.parentElement.animate([{ transform: 'none' }, { transform: 'scale(1.2)', offset: 0.3 }, { transform: 'none' }], { duration: 300, easing: 'ease-out' });
  };
  const handleTile = (e) => {
    const id = e.target.closest('.tile')?.dataset.id;
    if (!id) return;
    pickId = id;
    paintShop();
    handlePreview?.(id);
  };
  const handleAct = () => {
    const it = picked();
    // A double click on "Buy" must not take the new hat straight off again.
    if (!it || ui.act.disabled || performance.now() - boughtAt < 600) return;
    if (it.owned) handleWear?.(it.id); else handleBuy?.(it.id);
  };

  // The 3D scene could not start: say so where the loading line is.
  const fail = () => {
    setState('loading');
    const line = $('.front-load', hud);
    line.textContent = 'The candles would not light. This game needs WebGL: try another browser, or reload.';
    line.classList.add('is-error');
  };

  const finalMoney = createOdometer($('.end-final', hud));
  let rollFrame = 0;
  // It has arrived before the first dollar turns into a coin.
  const rollFinal = (from, to) => {
    cancelAnimationFrame(rollFrame);
    finalMoney.set(from);
    if (calm()) { finalMoney.set(to); return; }
    let last = performance.now();
    const tick = (t) => {
      const dt = Math.min(0.05, Math.max(0, t - last) / 1000);
      last = t;
      if (finalMoney.step(to, dt, 7, 20, 0.44)) rollFrame = requestAnimationFrame(tick);
    };
    rollFrame = requestAnimationFrame(tick);
  };

  const drawSeal = ({ value, isBest, loss }) => {
    const good = value >= START_MONEY;
    const box = $('.seal', hud);
    const d = sealPath(51, 13, 0.11);
    $('.seal-shape', hud).setAttribute('d', d);
    $('.seal-back', hud).setAttribute('d', d);
    box.style.setProperty('--seal', loss ? '#93a59f' : good ? 'var(--gold)' : '#e8c79d');
    box.style.setProperty('--seal-side', loss ? '#4a5c59' : good ? 'var(--gold-side)' : '#8d6236');
    const x = value / START_MONEY;
    const mult = `${x >= 100 ? Math.round(x).toLocaleString('en-US') : x.toFixed(x < 10 ? 1 : 0)}x`;
    const [a, b] = isBest ? ['New', 'best'] : [mult, good ? 'rent' : 'oof'];
    const ta = $('.seal-a', hud);
    const tb = $('.seal-b', hud);
    ta.textContent = a;
    tb.textContent = b;
    ta.style.fontSize = `${isBest ? 27 : clamp(96 / a.length, 17, 31)}px`;
    tb.style.fontSize = isBest ? '27px' : '19px';
    ta.setAttribute('y', isBest ? -1 : 5);
    tb.setAttribute('y', isBest ? 23 : 23);
    if (calm()) return;
    // Nothing to celebrate: the seal does not slam down, one side of it gives way.
    if (loss) { box.animate([{ transform: 'rotate(0deg)' }, { transform: 'rotate(34deg)', offset: 0.5 }, { transform: 'rotate(17deg)', offset: 0.75 }, { transform: 'rotate(24deg)' }], { duration: 900, delay: 900, easing: 'ease-in-out', fill: 'both' }); return; }
    box.animate([{ opacity: 0, transform: 'scale(2.6) rotate(26deg)' }, { opacity: 1, transform: 'scale(.9)', offset: 0.6 }, { opacity: 1, transform: 'none' }],
      { duration: 340, delay: 760, easing: 'cubic-bezier(.5,0,.6,1)', fill: 'backwards' });
  };

  const drawWax = () => {
    ui.pour.textContent = '';
    if (!endData || endData.kind === 'sold') return null;
    const gold = endData.kind === 'moon';
    const box = ui.panel.getBoundingClientRect();
    const slim = innerWidth <= innerHeight;
    const base = $('.end-head', hud).getBoundingClientRect().bottom - box.top + (slim ? 6 : 12);
    const card = !!endData.post;
    // On a sideways phone the card stands beside the headline, so the wax stops behind it.
    const beside = card && innerHeight <= 480 ? ($('.story', hud).getBoundingClientRect().left - box.left) * 1.3 : 0;
    const w = slim ? box.width : beside || box.width * 1.26;
    ui.pour.setAttribute('viewBox', `0 0 ${box.width} ${box.height}`);
    const defs = svg('defs', {}, ui.pour);
    const grad = svg('linearGradient', { id: 'end-pour', gradientUnits: 'userSpaceOnUse', x1: 0, y1: 0, x2: 0, y2: base + 130 }, defs);
    const stops = gold ? [[0, '#e8991a'], [0.5, '#ffc53d'], [1, '#ffdf86']] : slim ? [[0, '#f0263c'], [0.4, '#c3142a'], [1, '#e2223a']] : [[0, '#8f0c20'], [0.45, '#c3142a'], [0.75, '#e2223a'], [1, '#ff4a40']];
    stops.forEach(([o, c]) => svg('stop', { offset: o, 'stop-color': c }, grad));
    const g = svg('g', {}, ui.pour);
    const scale = clamp(box.height / 720, 0.45, 1.15);
    if (!slim && !card) svg('path', { d: pourPath(w * 1.05, base, false, DRIPS_BACK, scale, 10).body, fill: gold ? '#a86008' : '#5c0612' }, g);
    const { body, lights, crest } = pourPath(w, base, slim, slim ? DRIPS_SLIM : card ? DRIPS_CARD : DRIPS_WIDE, slim ? 1 : scale);
    svg('path', { d: body, fill: gold ? '#7a4405' : '#3c0410', transform: 'translate(0 8)' }, g);
    svg('path', { d: body, fill: 'url(#end-pour)' }, g);
    if (crest) svg('path', { d: crest, fill: 'none', stroke: gold ? '#fff3c9' : '#ff8a6b', 'stroke-width': 4, 'stroke-linecap': 'round', opacity: 0.85 }, g);
    svg('path', { d: lights, fill: 'none', stroke: gold ? '#fffbe9' : '#ffb09a', 'stroke-width': slim ? 4 : 5, 'stroke-linecap': 'round', opacity: 0.75 }, g);
    return g;
  };

  const pourWax = () => {
    const g = drawWax();
    if (!g || calm()) return;
    const slim = innerWidth <= innerHeight;
    g.animate(slim
      ? [{ transform: 'translateY(46%)' }, { transform: 'translateY(-2%)', offset: 0.75 }, { transform: 'none' }]
      : [{ transform: 'translateY(-70%) scaleY(.8)' }, { transform: 'scaleY(1.06)', offset: 0.7 }, { transform: 'none' }],
    { duration: 620, easing: 'cubic-bezier(.3,.7,.3,1)', fill: 'backwards' });
  };

  const enter = (node, delay, from) => {
    if (calm() || !node) return;
    node.animate([{ opacity: 0, transform: from }, { opacity: 1, transform: 'none' }], { duration: 380, delay, easing: 'cubic-bezier(.16,1,.3,1)', fill: 'backwards' });
  };

  const peakAt = (chart) => chart.reduce((k, b, i) => (b.c > chart[k].c ? i : k), 0);
  const drawStory = (d) => {
    if (!d.post) { drawChart(ui.chart, d); return; }
    // He posts the screenshot of the best second. The whole chart is on the other half of the card.
    drawChart($('.post-chart div', hud), { chart: d.peak > START_MONEY * 1.005 ? d.chart.slice(0, peakAt(d.chart) + 1) : [{ o: START_MONEY, c: START_MONEY * 1.01 }], kind: 'sold', plain: true });
    drawChart($('.truth-chart', hud), d);
  };
  const fillPost = (d) => {
    ui.end.classList.toggle('has-post', !!d.post);
    if (!d.post) return;
    $('.post-name', hud).textContent = d.post.name;
    $('.post-handle', hud).textContent = `@${d.post.handle}`;
    $('.post-text', hud).textContent = d.post.text;
    const likes = d.post.likes || 0;
    $('.post-likes span', hud).textContent = likes < 1 ? 'No likes yet' : likes === 1 ? '1 like (his own)' : `${count(likes)} likes`;
    const gain = Math.max(0, (d.peak / START_MONEY - 1) * 100);
    $('.post-chart b', hud).textContent = `+${gain < 9999.5 ? Math.round(gain).toLocaleString('en-US') : formatMoney(gain).slice(1)}%`;
    $('.truth-text', hud).textContent = d.post.reality;
    // Losing makes him famous. A sensible sale is worth three followers, and that is said just as proudly.
    const { gain: fans = 0, title = '', up = false, reward = 0 } = d.fame || {};
    const line = $('.post-fans', hud);
    line.hidden = !d.fame;
    line.textContent = `+${count(fans)} follower${fans === 1 ? '' : 's'}`;
    line.classList.toggle('is-many', fans > 50);
    const risen = $('.risen', hud);
    risen.hidden = !up;
    $('span b', risen).textContent = title;
    $('i', risen).hidden = !reward;
    $('i b', risen).textContent = `+${reward}`;
  };

  // Drops the least important parts, one step at a time, until the result fits its space.
  const STEPS = ['fit-1', 'fit-2', 'fit-3', 'fit-4', 'fit-5', 'fit-6', 'fit-7'];
  const fitEnd = () => {
    ui.end.classList.remove('is-high');
    shrinkEnd();
    if (innerWidth <= innerHeight && $('.end-head', hud).getBoundingClientRect().top < ui.mute.getBoundingClientRect().bottom) ui.end.classList.add('is-high');
    // A friend's chart, a new title and a long post at once: better without the small chart than without a headline.
    STEPS.slice(5).forEach((step) => { if (innerWidth <= innerHeight && $('.end-body', hud).offsetHeight > innerHeight) ui.end.classList.add(step); });
    // On portrait screens the finished missions stand on the edge of the panel, never across his face.
    const list = $('.end-missions', hud);
    const side = list.parentElement;
    const top = ui.panel.offsetTop - side.offsetTop - list.offsetHeight - (hud.dataset.kind === 'sold' ? 6 : SWELL);
    const tall = innerWidth <= innerHeight;
    list.style.top = tall ? `${Math.max(54, top)}px` : '';
    // A small screen with a long story has no edge left for them. The coins still count.
    list.style.visibility = tall && top < 44 ? 'hidden' : '';
    ui.haul.style.visibility = tall && ui.panel.offsetTop < 50 ? 'hidden' : '';
    const head = document.createRange();
    head.selectNodeContents($('.end-head', hud));
    const words = head.getBoundingClientRect();
    const purse = ui.wallet.getBoundingClientRect();
    ui.wallet.style.visibility = tall && words.top + 6 < purse.bottom ? 'hidden' : '';
  };
  const shrinkEnd = () => {
    ui.end.classList.remove(...STEPS);
    const body = $('.end-body', hud);
    const tall = innerWidth <= innerHeight;
    // On portrait screens he keeps the upper part for himself.
    const room = tall ? innerHeight * (innerWidth < 600 ? 0.62 : 0.66) : innerHeight;
    const need = () => {
      if (tall) return body.offsetHeight;
      const kids = [...body.children, $('.end-links', body)].filter((n) => n.offsetHeight);
      return Math.max(...kids.map((n) => n.offsetTop + n.offsetHeight)) - Math.min(...kids.map((n) => n.offsetTop)) + 40;
    };
    // The line is half of the joke: ordinary phones never lose it.
    const steps = !tall || innerHeight < 600 ? STEPS : STEPS.slice(0, 5);
    for (const step of steps) {
      if (need() <= room) break;
      ui.end.classList.add(step);
    }
    // What was dropped without winning any room comes back: beside a tall card there is space for the joke.
    [...steps].reverse().forEach((step) => {
      if (!ui.end.classList.contains(step)) return;
      const before = need();
      ui.end.classList.remove(step);
      if (need() > Math.max(before, room)) ui.end.classList.add(step);
    });
  };

  // Selling pays, dying costs. The total moves together with the line that says why, one line after the other.
  // d.coins: { found, lost, bonus: [{ label, n }], earned, total }; what is left of `earned` came from missions.
  let coinFrame = 0;
  const drawPool = (n) => {
    const root = svg('svg', { class: 'haul-pool', viewBox: '0 0 150 40' }, el('li', 'is-pool', ui.haul));
    const wax = 'M4 27C16 19 27 22 40 25S66 21 80 24 104 27 118 22 141 20 147 27C150 36 132 37 127 37 120 37 119 44 113 44S106 37 98 37H32C26 37 26 41 21 41S16 37 12 36 1 33 4 27Z';
    svg('path', { d: wax, fill: INK, stroke: INK, 'stroke-width': 9, 'stroke-linejoin': 'round' }, root);
    const count = Math.min(5, n);
    for (let i = 0; i < count; i++) {
      const g = svg('g', {}, svg('g', { transform: `translate(${75 + (i - (count - 1) / 2) * 25} ${21 + (i % 2) * 3}) rotate(${[-24, 14, -8, 30, -16][i]})` }, root));
      svg('circle', { r: 13.500, fill: INK }, g);
      svg('use', { href: '#i-coin', x: -11, y: -11, width: 22, height: 22 }, g);
      if (!calm()) g.animate([{ transform: 'translateY(-64px) rotate(-200deg)', opacity: 0, easing: 'ease-in' }, { opacity: 1, offset: 0.15 }, { transform: 'translateY(3px)', offset: 0.55 }, { transform: 'translateY(-4px)', offset: 0.72 }, { transform: 'none', opacity: 1 }],
        { duration: 760, delay: 1250 + i * 80, fill: 'backwards' });
    }
    svg('path', { d: wax, fill: '#e2223a' }, root);
    svg('path', { d: 'M10 27C20 22 30 25 42 28', fill: 'none', stroke: '#ff8a6b', 'stroke-width': 3, 'stroke-linecap': 'round' }, root);
  };
  // What he banked leaves the big number as coins and lands in the purse. The purse counts while they land.
  const FLIGHT = { start: 430, gap: 42, time: 400 };
  const LANDED = FLIGHT.start + FLIGHT.time;
  const purse = Array.from({ length: 7 }, () => { const c = svg('svg', { class: 'coin', viewBox: '0 0 24 24', focusable: 'false' }, ui.flow); svg('use', { href: '#i-coin' }, c); return c; });
  const flyCoins = (n) => {
    const from = $('.end-final', hud).getBoundingClientRect();
    const to = ui.wallet.firstElementChild.getBoundingClientRect();
    if (!to.width || !from.width) return;
    const x1 = to.left + to.width / 2;
    const y1 = to.top + to.height / 2;
    purse.slice(0, n).forEach((c, i) => {
      const x0 = from.left + from.width * (0.18 + (0.64 * ((i * 3) % n)) / n);
      const y0 = from.top + from.height * (i % 2 ? 0.62 : 0.4);
      const mx = x0 + (x1 - x0) * 0.42;
      const my = Math.min(y0, y1 + 60) + (y1 - y0) * 0.36 - 18 - (i % 3) * 16;
      const at = (x, y, k, r) => `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) scale(${k}) rotate(${r}deg)`;
      c.animate([
        { opacity: 0, transform: at(x0, y0, 0.3, -60), easing: 'ease-out' },
        { opacity: 1, transform: at(x0, y0 - 22, 1.25, 0), offset: 0.28, easing: 'ease-in' },
        { opacity: 1, transform: at(mx, my, 1.05, 90), offset: 0.64, easing: 'ease-in' },
        { opacity: 1, transform: at(x1, y1, 0.8, 200) },
      ], { duration: FLIGHT.time, delay: FLIGHT.start + i * FLIGHT.gap - 60, fill: 'none' });
    });
    $('.end-final', hud).animate([{ transform: 'none' }, { transform: 'scale(1.07)', offset: 0.3 }, { transform: 'scale(.965)', offset: 0.6 }, { transform: 'none' }], { duration: 420, delay: FLIGHT.start - 60, easing: 'ease-out' });
  };

  const showCoins = (d) => {
    cancelAnimationFrame(coinFrame);
    ui.haul.textContent = '';
    ui.gain.textContent = '';
    const c = d.coins;
    ui.wallet.classList.toggle('has-coins', !!c);
    if (!c) return;
    const { found = 0, lost = 0, bonus = [], earned = found - lost, total = earned } = c;
    const steps = [];
    // `by` coins are counted between `at` and `at + time`.
    const line = (cls, html, n, by, sign, at, time) => {
      const li = el('li', cls, ui.haul);
      li.innerHTML = html;
      $('b', li).textContent = `${sign}${Math.abs(n).toLocaleString('en-US')}`;
      steps.push({ by, li, at, time });
      return li;
    };
    let fly = 0;
    if (lost) {
      line('', '<span>Found</span><b></b>', found, found, '', 560, 380);
      line('is-lost', 'Dropped <b></b> in the wax', lost, -lost, '', 1040, 380);
      drawPool(lost);
    } else {
      const all = bonus.filter((b) => b.n > 0);
      // There is room for two lines: a third bonus is counted into the first.
      const extra = all.length > 2 ? [{ ...all[0], n: all[0].n + all[1].n }, ...all.slice(2)] : all;
      // With two bonuses so are the coins he found.
      const own = found > 0 && extra.length < 2;
      if (own) line('', '<span>Found</span><b></b>', found, found, '+', 180, 200);
      extra.forEach((b, i) => {
        const bank = /^banked/i.test(b.label);
        if (bank) fly = clamp(Math.round(b.n / 6) + 2, 3, purse.length);
        const li = line('is-won', '<span></span><b></b>', b.n, b.n + (i || own ? 0 : found), '+', i ? LANDED + 190 : bank ? LANDED : 560, i ? 160 : (fly || 4) * FLIGHT.gap);
        // The dollars on the left are the coins on the right: say it in one line.
        li.firstElementChild.textContent = bank ? `${formatMoney(d.value)} banked` : b.label;
        // The one bonus that doubles everything says so.
        if (/top/i.test(b.label)) el('i', '', li.firstElementChild).textContent = 'x2';
      });
    }
    // Beside the total on portrait screens: a very long line gets smaller instead of running into it.
    ui.haul.style.fontSize = '';
    ui.walletTotal.textContent = total.toLocaleString('en-US');
    const room = ui.wallet.offsetLeft - 38;
    if (innerWidth <= innerHeight && ui.haul.offsetWidth > room) ui.haul.style.fontSize = `${Math.max(13, (parseFloat(getComputedStyle(ui.haul).fontSize) * room) / ui.haul.offsetWidth)}px`;
    const rest = earned - steps.reduce((sum, k) => sum + k.by, 0);
    const end = steps.length ? Math.max(...steps.map((k) => k.at + k.time)) : 400;
    if (rest) steps.push({ by: rest, at: lost ? end + 100 : end, time: lost ? 380 : 180 });
    // Where the lines have no room, the purse says itself what came in.
    if (earned > 0 && !ui.haul.offsetWidth) ui.gain.textContent = `+${earned.toLocaleString('en-US')}`;
    let shown = NaN;
    const set = (v) => { const n = Math.max(0, Math.round(v)); if (n === shown) return; shown = n; ui.walletTotal.textContent = n.toLocaleString('en-US'); };
    if (calm() || !steps.length) { set(total); return; }
    set(total - earned);
    if (fly && ui.wallet.style.visibility !== 'hidden') flyCoins(fly);
    if (ui.gain.textContent) ui.gain.animate([{ opacity: 0, transform: 'translateY(16px) scale(.6)' }, { opacity: 1, transform: 'translateY(-3px) scale(1.15)', offset: 0.6 }, { opacity: 1, transform: 'none' }], { duration: 300, delay: LANDED - 80, easing: 'ease-out', fill: 'backwards' });
    steps.forEach(({ li, by, at, time }) => {
      if (li) li.animate([{ opacity: 0, transform: 'translateX(26px) scale(.7)' }, { opacity: 1, transform: 'translateX(-4px) scale(1.12)', offset: 0.55 }, { opacity: 1, transform: 'none' }], { duration: lost ? 340 : 260, delay: at - 120, easing: 'ease-out', fill: 'backwards' });
      ui.wallet.animate(by > 0
        ? [{ transform: 'none' }, { transform: 'scale(1.24)', offset: 0.35 }, { transform: 'none' }]
        : [{ transform: 'none', color: '#ff5a62' }, { transform: 'translateX(-6px) rotate(-4deg)', offset: 0.2 }, { transform: 'translateX(6px) rotate(4deg)', offset: 0.45 }, { transform: 'translateX(-3px)', color: '#ff5a62', offset: 0.8 }, { transform: 'none' }], { duration: by > 0 ? Math.min(380, time + 120) : 620, delay: at, easing: 'ease-out' });
    });
    const t0 = performance.now();
    const until = Math.max(...steps.map((k) => k.at + k.time)) + 30;
    const tick = () => {
      const t = performance.now() - t0;
      set(total - earned + steps.reduce((sum, k) => sum + k.by * clamp((t - k.at) / k.time, 0, 1), 0));
      if (t < until && state === 'end') coinFrame = requestAnimationFrame(tick);
    };
    coinFrame = requestAnimationFrame(tick);
  };
  const coinText = ({ found = 0, lost = 0, bonus = [] } = {}) => (lost
    ? ` You found ${found} coins and dropped ${lost} in the wax.`
    : `${found ? ` ${found} coins found.` : ''}${bonus.map((b) => ` ${b.label}: ${b.n} more coins.`).join('')}`);

  const showEnd = (data) => {
    const d = { kind: 'rekt', value: 0, peak, link: '', seconds: 0, best: 0, isBest: false, lifetime: 0, chart: [], missions: [], ...data };
    const rekt = d.kind === 'rekt';
    const moon = d.kind === 'moon';
    // What he really had when he fell. The best moment is worth a line of its own only when it was clearly better.
    d.last = d.last > 0 ? d.last : d.peak;
    const upTo = rekt && d.peak > d.last * 1.15 ? formatMoney(d.peak) : '';
    // Sold with less than he came with: no gold, no party.
    d.loss = !rekt && !moon && (d.loss ?? d.value < START_MONEY);
    if (d.loss) d.isBest = false;
    d.headline = d.headline || (rekt ? 'Rekt' : moon ? 'The moon' : 'Sold');
    d.line = d.line || (rekt ? 'The wax remembers.' : 'You can breathe again.');
    d.chart = (d.chart || []).filter((b) => b && Number.isFinite(b.o) && Number.isFinite(b.c));
    // The chart always ends where the story did, even when he fell before the first candle closed.
    const lastClose = d.chart.length ? d.chart[d.chart.length - 1].c : START_MONEY;
    if (rekt ? lastClose > 0 : !d.chart.length) d.chart = [...d.chart, { o: lastClose, c: d.value }];
    if (state === 'end') clearEnd();
    endData = d;
    if (!still && document.activeElement && hud.contains(document.activeElement)) document.activeElement.blur();
    hud.dataset.kind = d.kind;
    ui.end.classList.toggle('is-loss', d.loss);
    dropPhoto();
    const friend = $('.end-friend', hud);
    friend.hidden = !d.friend || !d.code;
    friend.textContent = `Friend’s chart ${d.code}`;
    $('.end-code', hud).textContent = d.code ? `Code ${d.code}` : '';
    $('.end-headline').textContent = d.headline;
    $('.end-line').textContent = d.line;
    $('.end-peak span').textContent = formatMoney(d.last);
    $('.end-best', hud).hidden = !upTo;
    $('.end-best b', hud).textContent = upTo;
    $('.stat-time').textContent = formatTime(d.seconds);
    $('.stat-best').textContent = d.best > 0 ? formatMoney(d.best) : 'none yet';
    setMoneyText($('.stat-life'), signed(d.lifetime), d.lifetime);
    $('.stat-moon', hud).hidden = d.progress == null;
    $('.stat-road', hud).textContent = `${Math.floor(clamp(d.progress || 0, 0, 1) * 100)}%`;
    fillPost(d);
    // Only what moved in this run; the rest would be noise.
    const moved = (d.missions || []).filter((m) => m.done || (m.need > 1 && m.have > (seen.get(m.id || m.text) || 0)));
    drawMissions($('.end-missions', hud), moved);
    (d.missions || []).forEach((m) => { if (m.done) seen.delete(m.id || m.text); else seen.set(m.id || m.text, m.have); });
    const title = d.headline.replace(/[.!?]$/, '');
    if (!still) ui.result.textContent = rekt
      ? `${title}. You had ${formatMoney(d.last)} and lost all of it after ${Math.round(d.seconds)} seconds.${upTo ? ` It was up to ${upTo}.` : ''}`
      : `${title}. Sold for ${formatMoney(d.value)} after ${Math.round(d.seconds)} seconds.${d.isBest ? ' New best.' : ''}`;
    if (!still) ui.result.textContent += coinText(d.coins);
    if (d.post && !still) ui.result.textContent += ` He posted: ${d.post.text} What actually happened: ${d.post.reality}`;
    if (d.fame && !still) ui.result.textContent += ` ${count(d.fame.gain)} new followers.${d.fame.up ? ` New title: ${d.fame.title}.` : ''}`;
    setState('end');
    hud.dataset.kind = d.kind;
    endAt = performance.now();

    finalMoney.set(d.value); // the counter needs its real size before anything is measured
    ui.wallet.classList.toggle('has-coins', !!d.coins);
    fitEnd();
    drawStory(d);
    showCoins(d);
    const poured = rekt || moon;
    [...$('.end-missions', hud).children].forEach((li, i) => enter(li, 760 + i * 110, 'translateX(40px)'));
    enter($('.end-headline'), poured ? 240 : 0, poured ? 'translateY(-60px)' : 'scale(.7)');
    enter($('.end-line'), 160 + (poured ? 200 : 0), 'translateY(10px)');
    enter($('.end-stats'), 420, 'translateY(12px)');
    if (d.post) { enter($('.story', hud), 320, 'translateY(34px) rotate(-1.5deg)'); enter($('.truth-text', hud), 1000, 'translateY(8px)'); }
    if (d.post && d.fame?.up && !calm()) $('.risen', hud).animate([
      { opacity: 0, transform: 'scale(.2) rotate(-16deg)' }, { opacity: 1, transform: 'scale(1.16) rotate(3deg)', offset: 0.45 },
      { transform: 'scale(.94) rotate(-3deg)', offset: 0.7 }, { opacity: 1, transform: 'rotate(-1.5deg)' }], { duration: 520, delay: 980, easing: 'ease-out', fill: 'backwards' });
    pourWax();
    if (!rekt) { drawSeal(d); rollFinal(START_MONEY, d.value); return; }
    finalMoney.set(0);
    if (calm()) return;
    $('.end-peak path').animate([{ strokeDasharray: '0 1' }, { strokeDasharray: '1 0' }], { duration: 260, delay: 620, easing: 'ease-in', fill: 'backwards' });
    $('.end-final').animate([
      { opacity: 0, transform: 'translateY(-130px) rotate(-14deg)', easing: 'cubic-bezier(.6,0,1,.7)' },
      { opacity: 1, transform: 'translateY(0) rotate(5deg)', offset: 0.55 },
      { transform: 'translateY(-12px) rotate(-2deg)', offset: 0.75 },
      { opacity: 1, transform: 'none' }], { duration: 480, delay: 840, fill: 'backwards' });
  };

  // ----- warm-up -----
  // The first paint of every stroke, gradient and shadow makes the browser build GPU programs, which used to freeze
  // the first jump. So a copy of each screen is really painted behind the loading screen, a few frames apiece.
  // The live interface is only posed and copied inside one task: nobody sees it, hears it or loses focus.
  const nextFrame = () => new Promise((resolve) => {
    const late = setTimeout(resolve, 150); // hidden tabs get no frames
    requestAnimationFrame(() => { clearTimeout(late); resolve(); });
  });
  const warmUp = async () => {
    if (state !== 'loading') return;
    // Letters are drawn with the real fonts or the work is wasted; a slow network must not hold up the game.
    await Promise.race([document.fonts?.ready, new Promise((resolve) => { setTimeout(resolve, 1500); })]);
    if (state !== 'loading') return;
    const root = el('div', 'hud is-warm');
    root.inert = true;
    root.setAttribute('aria-hidden', 'true');
    hud.after(root);
    const copy = (node, x, y, set) => {
      const c = node.cloneNode(true);
      [c, ...c.querySelectorAll('[aria-live]')].forEach((n) => n.removeAttribute('aria-live'));
      c.classList.add('is-forced');
      if (x != null) Object.assign(c.style, { position: 'absolute', left: `${x}px`, top: `${y}px`, right: 'auto', bottom: 'auto' });
      set?.(c);
      root.append(c);
      return c;
    };
    // pose() puts the live interface into a state; it is copied and put back before the browser can paint.
    const stage = async (name, pose, frames = 3) => {
      root.textContent = '';
      still = true;
      hud.classList.add('is-still');
      root.className = 'hud is-warm';
      delete root.dataset.kind;
      pose();
      root.dataset.state = name;
      if (hud.dataset.kind) root.dataset.kind = hud.dataset.kind;
      setState('loading');
      void hud.offsetWidth;
      hud.classList.remove('is-still');
      still = false;
      for (let i = 0; i < frames; i++) await nextFrame();
    };
    const w = innerWidth;
    const h = innerHeight;
    await stage('run', () => {
      copy($('.run', hud), null, null, (c) => { $('.gem', c).classList.add('is-on'); $('.twist', c).classList.add('is-on'); $('.twist-text', c).textContent = 'New shoes'; });
      LEV.forEach((_, i) => { drawLevel(i); copy(ui.lev, (w / 8) * i, h * 0.3 + (i % 2) * 90, (c) => { c.style.zIndex = 0; }); });
      drawLevel(0);
      ['is-up', 'is-down', ''].forEach((cls, i) => { money.set([4210, 48210, 3410000][i]); copy(ui.money, 20, 40 + i * 110, (c) => c.classList.toggle(cls || 'is-forced', true)); });
      money.set(START_MONEY);
    });
    await stage('run', () => {
      copy(ui.sell, w * 0.4, h * 0.3, (c) => { c.classList.add('is-late'); $('.sell-value', c).textContent = 'Too late'; });
      for (let i = 0; i < 6; i++) copy(ui.sell, (w / 6) * i, h * 0.05 + (i % 2) * 150, (c) => { c.dataset.tier = i; c.classList.add('has-coins'); $('.sell-coins b', c).textContent = '+123,456,7890'; });
      ['green', 'red', 'gold', 'info'].forEach((kind, i) => {
        [false, true].forEach((big, k) => { el('span', `pop is-forced k-${kind}${big ? ' is-big' : ''}`, root).style.transform = `translate(${20 + (w / 4) * i}px, ${h * 0.5 + k * 70}px) rotate(-5deg)`; root.lastChild.textContent = big ? 'Perfect entry' : '+$1,234'; });
        copy(ui.banner, (w / 4) * (i + 0.5), h * 0.66, (c) => { c.className += [' is-max', '', ' is-level', ''][i]; c.children[0].className = `k-${kind}`; c.children[0].textContent = ['100x', 'Bull run', '25x', 'Whale'][i]; c.children[1].textContent = 'Leverage up'; });
      });
    });
    await stage('run', () => {
      copy($('.run', hud), null, null, (c) => $('.margin', c).classList.add('is-on'));
      root.classList.add('is-danger', 'is-hinting');
      copy(ui.edge);
      copy(ui.flash, null, null, (c) => c.style.setProperty('--flash', '#ffd27a'));
      copy(ui.bubble, w * 0.5, h * 0.3, (c) => { c.classList.add('is-on'); c.firstElementChild.textContent = 'One candle, then bed.'; });
      ['Mom', 'Your bank'].forEach((who, i) => copy(ui.call, 20 + i * w * 0.4, h * 0.6, (c) => { c.classList.add('is-on'); if (i) c.classList.add('is-missed'); $('.call-face', c).innerHTML = callerArt(who); $('b', c).textContent = who; $('small', c).textContent = 'is calling'; $('.call-said span', c).textContent = 'Buy vegetables.'; }));
      ['tap', 'hold', 'double', 'sell'].forEach((name, i) => copy(ui.hint, (w / 4) * i, h * 0.4 + i * 90, (c) => { c.classList.add('is-on'); c.dataset.icon = name; $('.hint-text', c).textContent = 'Tap to jump'; $('.hint-key', c).textContent = 'S'; }));
    });
    const chart = [1.3, 0.8, 1.5, 1.4, 0.7, 1.8, 1.3].reduce((list, k) => { const o = list.length ? list[list.length - 1].c : START_MONEY; return [...list, { o, c: o * k }]; }, []);
    const mission = [{ text: 'Grab 25 coins', have: 25, need: 25, reward: 25, done: true }, { text: 'Land on 10 greens', have: 4, need: 10, reward: 30 }];
    for (const kind of ['sold', 'rekt', 'moon']) {
      await stage('end', () => {
        showEnd({ kind, headline: 'Paper hands', line: 'He is fine.', value: kind === 'rekt' ? 0 : 4210, peak: 4900, seconds: 20, best: 4210, isBest: kind === 'sold', lifetime: 300, progress: 0.3, chart, missions: mission,
          coins: kind === 'rekt' ? { found: 24, lost: 12, earned: 12, total: 412 } : { found: 24, bonus: [{ label: 'Banked', n: 18 }, { label: 'Sold the top', n: 42 }], earned: 84, total: 412 }, post: { name: 'rentmoney.', handle: 'due_friday', text: 'Never regret a winning trade.', reality: 'He is not fine.', likes: 1200 } });
        copy(ui.end);
        copy(ui.wallet);
      });
    }
    await stage('shop', () => {
      const hats = Object.keys(HAT_ART).map((id, i) => ({ id, kind: 'hat', name: 'Hat', line: 'It fits.', price: 40 * i, owned: i < 2, worn: i === 1, locked: i === 9 }));
      showShop({ coins: 200, items: [...hats, ...['#f6b62d', '#e5383b', '#22b45e', '#28424a', '#f3e6cf', '#ffc21a'].map((color, i) => ({ id: `h${i}`, kind: 'hoodie', name: 'Hoodie', line: '', price: 60, owned: !i, worn: !i, color }))] });
      pickId = 'chef';
      paintShop();
      copy(ui.shop);
      [ui.photo, ui.ask].forEach((n) => copy(n, null, null, (c) => c.classList.add('is-on')));
    });
    await stage('pause', () => copy(ui.pause), 2);
    root.remove();
    // Leave no trace: the first real screen starts from nothing.
    seen.clear();
    tiles.clear();
    pickId = '';
    stock = { coins: 0, items: [] };
    endData = null;
    endAt = 0;
    ui.wallet.classList.remove('has-coins');
    resetRun();
    // The GPU may still be busy with the last screen: wait until frames come evenly again.
    const until = performance.now() + 1200;
    for (let calmFrames = 0, last = performance.now(); calmFrames < 3 && performance.now() < until;) {
      await nextFrame();
      const t = performance.now();
      calmFrames = t - last < 30 ? calmFrames + 1 : 0;
      last = t;
    }
  };

  const setMuted = (muted) => {
    ui.mute.setAttribute('aria-pressed', String(!!muted));
    ui.mute.title = muted ? 'Sound is off' : 'Sound is on';
    ui.sound.setAttribute('aria-pressed', String(!muted));
    ui.sound.innerHTML = `${$('svg', ui.mute).outerHTML}<b>${muted ? 'Sound is off' : 'Sound is on'}</b>`;
    ui.sound.classList.toggle('is-off', !!muted);
  };

  const loading = (k) => {
    if (hud.classList.contains('is-cold')) {
      // Take over from the CSS-only warm-up without a jump back.
      const from = getComputedStyle(ui.lit).getPropertyValue('--k');
      ui.lit.style.setProperty('--k', from || 0);
      ui.lit.dataset.k = from || 0;
      hud.classList.remove('is-cold');
      void ui.lit.offsetWidth;
    }
    const next = Math.max(+ui.lit.dataset.k || 0, clamp(k, 0, 1));
    ui.lit.dataset.k = next;
    ui.lit.style.setProperty('--k', next);
  };

  // ----- input: title and result listen to the whole screen, the run only to its two buttons -----
  const guarded = () => performance.now() - endAt < RESTART_GUARD;
  let pressedAt = 0;
  const go = () => {
    if (state === 'title') { setState('leaving'); handleStart?.(); if (state === 'leaving') setState('run'); return; }
    if (state !== 'end' || guarded()) return;
    setState('leaving');
    handleRestart?.();
    if (state === 'leaving') setState('run');
  };

  // These keep their own clicks and keys; everything else on the screen means "play".
  const OWN = '.mute, .end-links, .front-more, .missions, .story, .end-missions';
  const handlePress = () => { pressedAt = performance.now(); };
  const handleScreenClick = (e) => {
    if (e.target.closest(OWN)) return;
    // A tap that began in the run, or before the guard, does not count.
    if (state === 'end' && e.detail && pressedAt - endAt < RESTART_GUARD) return;
    go();
  };
  const handleKey = (e) => {
    if (sheet) { handleSheetKey(e); return; }
    if (e.code === 'Escape' && state === 'shop') { e.stopImmediatePropagation(); handleCloseShop?.(); return; }
    if (state === 'pause' && ['Space', 'Enter', 'ArrowUp'].includes(e.code)) {
      // The game would eat Space during a run; a focused button keeps it, otherwise it means "go on".
      e.stopImmediatePropagation();
      if (e.target.closest?.('button')) return;
      e.preventDefault();
      if (!e.repeat) handleResume?.();
      return;
    }
    if (state !== 'title' && state !== 'end') return;
    if (e.code !== 'Space' && e.code !== 'Enter' && e.code !== 'ArrowUp') return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target.closest?.(OWN)) return;
    // Swallow it: the same key press must not also be the first jump.
    e.preventDefault();
    e.stopImmediatePropagation();
    if (!e.repeat) go();
  };

  const handleSellPress = (e) => {
    if (state !== 'run') return;
    e.preventDefault();
    e.stopPropagation();
    if (!now.open) return;
    // The game may take a thumb on the coin as a jump. Then nothing was sold, and nothing here may say so.
    if (handleSell?.({ touch: e.pointerType === 'touch' }) === false) return;
    ui.sell.classList.add('is-hit');
    setTimeout(() => ui.sell.classList.remove('is-hit'), 160);
  };

  const handleMutePress = (e) => { e.stopPropagation(); handleMute?.(); if (e.detail) ui.mute.blur(); };

  // ----- sheets: the picture for a friend, and the code of a friend -----
  const openSheet = (node, focus = node) => {
    if (sheet) return;
    sheet = { node, back: document.activeElement };
    behind.forEach((n) => { n.inert = true; });
    node.classList.add('is-on');
    focus.focus({ preventScroll: true });
  };
  const paintPhoto = async () => {
    const d = endData;
    dropPhoto();
    photo.data = d;
    $('.photo-code b', hud).textContent = d.code || '';
    try {
      // Two frames first: the message has to be on the screen before the renderer is busy.
      await new Promise((done) => { requestAnimationFrame(() => requestAnimationFrame(done)); });
      const canvas = await handlePicture();
      const blob = await new Promise((done) => { canvas.toBlob(done, 'image/png'); });
      if (photo.data !== d) return;
      photo.canvas = canvas;
      photo.url = URL.createObjectURL(blob);
      ui.print.src = photo.url;
      ui.print.alt = `${d.headline}. ${d.kind === 'rekt' ? `$0, after ${formatMoney(d.last)}` : formatMoney(d.value)}.${d.code ? ` Beat this idiot. Same chart, code ${d.code}.` : ''}`;
      await ui.print.decode();
      if (photo.data !== d) return;
      ui.save.disabled = false;
      ui.dark.textContent = '';
      ui.photo.classList.add('is-ready');
    } catch {
      if (photo.data !== d) return;
      ui.dark.textContent = 'The photo did not turn out. The text still works.';
      ui.photo.classList.add('is-lost');
    }
  };
  const handleSend = () => {
    if (!endData || guarded()) return;
    openSheet(ui.photo);
    if (photo.data !== endData || ui.photo.classList.contains('is-lost')) paintPhoto();
  };
  const handleSave = async () => {
    const { canvas, data } = photo;
    if (!canvas || ui.save.disabled) return;
    const word = ui.save.firstElementChild;
    ui.save.disabled = true;
    word.textContent = 'Saving';
    const saved = await Promise.resolve(handleSavePicture?.(canvas)).catch(() => false);
    if (photo.data !== data) return;
    ui.save.disabled = false;
    word.textContent = saved ? 'Saved' : 'Save picture';
    if (saved) { setTimeout(() => { if (photo.data === data) word.textContent = 'Save picture'; }, 1800); return; }
    // No download here: the picture itself can always be taken by hand.
    ui.photo.classList.add('is-manual');
    ui.saveHint.textContent = matchMedia('(pointer: coarse)').matches ? 'Press and hold the picture to save it' : 'Right-click the picture to save it';
    if (sheet && document.activeElement === document.body) ui.copy.focus({ preventScroll: true });
  };
  const showCopyBox = (text) => {
    const area = $('textarea', ui.copyBox);
    ui.copyBox.hidden = false;
    ui.photo.classList.add('has-copy');
    area.value = text;
    area.focus();
    area.select();
  };
  const handleCopy = async () => {
    if (!endData) return;
    const text = shareText(endData);
    const word = ui.copy.firstElementChild;
    try {
      await navigator.clipboard.writeText(text);
      word.textContent = 'Copied';
      setTimeout(() => { word.textContent = 'Copy text'; }, 1600);
    } catch {
      showCopyBox(text);
    }
  };

  const setWrong = (text) => {
    ui.wrong.textContent = text;
    if (text) ui.code.setAttribute('aria-invalid', 'true'); else ui.code.removeAttribute('aria-invalid');
  };
  const handleFriend = () => {
    ui.code.value = '';
    setWrong('');
    openSheet(ui.ask, ui.code);
  };
  const handleTyping = () => {
    const typed = ui.code.value;
    // Somebody pastes the whole message: the code is in there.
    const code = (/code\s+([a-z0-9]{5})\b/i.exec(typed)?.[1] || typed).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
    setWrong('');
    if (code === typed) return;
    const at = ui.code.selectionStart - (typed.length - code.length);
    ui.code.value = code;
    ui.code.setSelectionRange(Math.max(0, at), Math.max(0, at));
  };
  const handleAsk = (e) => {
    e.preventDefault();
    if (handleCode?.(ui.code.value)) { closeSheet(false); return; }
    setWrong('That is not a code. Classic.');
    ui.code.focus({ preventScroll: true });
    ui.code.select();
    if (!calm()) ui.code.animate([0, -9, 8, -6, 4, 0].map((x) => ({ transform: `translateX(${x}px)` })), { duration: 300 });
  };
  const handleAgain = () => {
    if (state !== 'end' || guarded()) return;
    setState('leaving');
    handleSame?.();
    if (state === 'leaving') setState('run');
  };
  // Nothing that is typed or pressed inside a sheet is meant for the game.
  const handleSheetKey = (e) => {
    e.stopImmediatePropagation();
    if (e.code === 'Escape') { e.preventDefault(); closeSheet(); return; }
    if (e.code !== 'Tab') return;
    const stops = [...sheet.node.querySelectorAll('button, input, textarea')].filter((n) => !n.disabled && n.checkVisibility({ visibilityProperty: true }));
    const at = stops.indexOf(document.activeElement);
    const last = stops.length - 1;
    if (at > 0 && at < last) return;
    if (at >= 0 && at === (e.shiftKey ? last : 0) && last > 0) return;
    e.preventDefault();
    stops[e.shiftKey ? last : 0].focus();
  };

  let resizeFrame = 0;
  const handleResize = () => {
    measure();
    if (phone.on) Object.assign(phone, { left: ui.call.offsetLeft, bottom: ui.call.offsetTop + (ui.call.classList.contains('is-missed') ? ui.call : ui.callCard).offsetHeight });
    cancelAnimationFrame(resizeFrame);
    resizeFrame = requestAnimationFrame(() => { if (state !== 'end') return; fitEnd(); drawStory(endData); drawWax(); });
  };
  const handleMenu = (e) => { if (!e.target.closest?.('textarea, input, .print')) e.preventDefault(); };

  $('.front', hud).addEventListener('click', handleScreenClick);
  ui.end.addEventListener('click', handleScreenClick);
  addEventListener('pointerdown', handlePress, true);
  addEventListener('keydown', handleKey, true);
  ui.sell.addEventListener('pointerdown', handleSellPress);
  ui.sell.addEventListener('click', (e) => { if (!e.detail) handleSellPress(e); });
  ui.mute.addEventListener('pointerdown', (e) => e.stopPropagation());
  ui.mute.addEventListener('click', handleMutePress);
  addEventListener('keyup', (e) => { if (sheet) e.stopImmediatePropagation(); }, true);
  hud.querySelectorAll('.sheet-close, .sheet-scrim').forEach((n) => n.addEventListener('click', () => closeSheet()));
  $('.ask-body', hud).addEventListener('submit', handleAsk);
  ui.code.addEventListener('input', handleTyping);
  const press = (sel, handle) => $(sel, hud).addEventListener('click', (e) => { e.stopPropagation(); handle?.(); });
  press('.wardrobe', handleShop);
  press('.daily', handleDaily);
  press('.send', handleSend);
  press('.same', handleAgain);
  press('.save', handleSave);
  press('.copy', handleCopy);
  press('.friend', handleFriend);
  press('.menu', () => { if (!guarded()) handleQuit?.(); });
  press('.shop-close', handleCloseShop);
  press('.shop-act', handleAct);
  press('.pause-btn', handlePause);
  press('.resume', handleResume);
  press('.quit', handleQuit);
  press('.pause-sound', handleMute);
  ui.shop.addEventListener('click', handleTile);
  $('.pause-btn', hud).addEventListener('pointerdown', (e) => e.stopPropagation());
  addEventListener('resize', handleResize);
  addEventListener('contextmenu', handleMenu);

  resetRun();

  return {
    showTitle, showRun, note: setTwist, settle, fail, update, popup, bubble, hideBubble, banner, flash, hint, call, showEnd, setMuted, loading, warmUp,
    showShop, updateShop, showPause, hidePause,
  };
};

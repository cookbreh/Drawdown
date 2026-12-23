// Everything you hear in One More Candle, synthesised with WebAudio. No files, no libraries.
//
// Signal path: music decks -> margin low-pass -> zone colour -> duck -> master
//              rain, thunder -> air (ducked harder) -----------------> master
//              effects ----------------------------------------------> master -> shelf -> compressor -> soft clip -> mute
//              Both feed one short generated room; low orbit adds a long hall.
// A power cut (see powerCut) only touches the running deck, so a new run can never start in the dark.
// Pitches are semitones above D4 (TONIC), plus `key`, which rises with leverage (LIFT).

const SR = 48000;
const BPM = 124;
const AHEAD = 0.16; // seconds of music scheduled in advance
const TICK_MS = 25;
const MUSIC = 0.32; // music bed level against the effects
const RAIN = 0.085; // rain bed, about 9 dB under the music
const TONIC = 62;
const TAU = Math.PI * 2;

const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const ramp = (v, from, to) => clamp((v - from) / (to - from));
const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);

const seeded = (seed) => {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let x = Math.imul(s ^ (s >>> 15), 1 | s);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
};

// ------------------------------------------------------------------ score

// root: bass note. tones: comping voicing. scale: the five notes effects may use over this chord.
// Slot n of every scale is within a semitone of slot n of the others, so a climb keeps climbing
// even when the chord changes underneath it.
const CHORDS = {
  Dm: { root: 0, third: 3, tones: [3, 7, 12], scale: [0, 3, 5, 7, 10] },
  Bb: { root: -4, third: 4, tones: [3, 8, 12], scale: [0, 3, 5, 8, 10] },
  A7: { root: -5, third: 4, tones: [2, 5, 11], scale: [-1, 2, 5, 7, 9] },
  F: { root: 3, third: 4, tones: [3, 7, 10], scale: [0, 3, 5, 7, 10] },
  Eb: { root: 1, third: 4, tones: [5, 8, 13], scale: [1, 3, 5, 8, 10] },
  Gm: { root: 5, third: 3, tones: [5, 8, 12], scale: [0, 3, 5, 8, 10] },
  C7: { root: -2, third: 4, tones: [2, 8, 10], scale: [0, 2, 5, 8, 10] },
};
const PROGRESSION = 'Dm Dm Bb A7 Dm F Gm A7 Gm C7 Dm Dm Bb C7 A7 A7'.split(' ');

// Semitones the whole tune is lifted at each leverage level.
const LIFT = [0, 0, 0, 2, 2, 4, 4, 5];

// One token per 16th. '.' is a rest, '-' holds the note. The G#-A nudge is the wink of the tune.
const HOOK = [
  'A4 . D5 F5 . A5 - . G#5 . A5 . F5 . D5 .',
  'F5 . F5 . . D5 . . C5 . D5 - - . . .',
  'Bb4 . D5 F5 . Bb5 - . A5 . Bb5 . F5 . D5 .',
  'C#5 . C#5 . . E5 . . G5 . E5 - - . . .',
  'A4 . D5 F5 . A5 - . G#5 . A5 . F5 . D5 .',
  'A5 . A5 . . F5 . . E5 . F5 - - . . .',
  'Bb4 . D5 G5 . Bb5 - . A5 . Bb5 . G5 . D5 .',
  'C#5 . E5 . G5 . A5 - . . C#6 . A5 - - .',
  'Bb5 - - . A5 . G5 - . . D5 - - . . .',
  'Bb5 - - . A5 . G5 - . . E5 - - . . .',
  'F5 - - . E5 . D5 - . . A4 - - . . .',
  '. . A4 . D5 . F5 . A5 - . G#5 - A5 - .',
  'Bb5 - . A5 - . F5 - . D5 - . F5 - - .',
  'C6 - . Bb5 - . G5 - . E5 - . G5 - - .',
  'A5 - . G5 - . E5 - . C#5 - . E5 . G5 .',
  'A5 . A5 . . A5 . . . . . . . . . .',
];
const NAMES = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const noteToRel = (name) => {
  const [, letter, mark, octave] = /^([A-G])([#b]?)(\d)$/.exec(name);
  return NAMES[letter] + { '#': 1, b: -1, '': 0 }[mark] + 12 * (Number(octave) + 1) - TONIC;
};
const parseBar = (text) => {
  const cells = text.split(' ');
  return cells.map((cell, i) => {
    if (cell === '.' || cell === '-') return null;
    let len = 1;
    while (cells[i + len] === '-') len += 1;
    return { rel: noteToRel(cell), len };
  });
};
const LEAD = HOOK.map(parseBar);

// Bass bars: [step, note, length in steps, velocity]. r root, o octave, f fifth, l low fifth, t third,
// a approach to the next chord.
const BASS = {
  bounce: [[0, 'r', 2.2, 1], [3, 'r', 0.9, 0.7], [6, 'o', 1.1, 0.85], [8, 'r', 1.7, 0.95], [10, 'f', 1, 0.7],
    [12, 'o', 1.1, 0.85], [14, 'a', 1.6, 0.8]],
  skip: [[0, 'r', 1.4, 1], [2, 'o', 0.7, 0.6], [3, 'r', 1.2, 0.8], [6, 'o', 1, 0.85], [7, 'f', 0.8, 0.6],
    [10, 'r', 0.9, 0.85], [11, 'r', 1.2, 0.8], [14, 'a', 1.6, 0.85]],
  walk: [[0, 'r', 2.8, 1], [4, 't', 2.6, 0.85], [7, 't', 0.7, 0.45], [8, 'f', 2.8, 0.9], [12, 'a', 2.2, 0.85],
    [15, 'a', 0.7, 0.5]],
  turn: [[0, 'r', 1.4, 1], [2, 'o', 0.7, 0.7], [3, 'r', 1.2, 0.8], [6, 'o', 1, 0.85], [8, 't', 1.2, 0.85],
    [10, 'f', 1.2, 0.9]],
  stop: [[0, 'r', 1, 1], [2, 'r', 1, 0.95], [5, 'r', 1.2, 1], [14, 'a', 1.6, 0.8]],
  pulse: [[0, 'r', 1.1, 1], [3, 'r', 0.8, 0.75], [6, 'r', 0.8, 0.8], [8, 'r', 1.1, 0.95], [10, 'r', 0.7, 0.6],
    [11, 'r', 0.8, 0.8], [14, 'a', 1.5, 0.9]],
  oompah: [[0, 'r', 1.7, 1], [4, 'l', 1.5, 0.85], [8, 'r', 1.7, 0.95], [12, 'l', 1.3, 0.85], [14, 'a', 1.2, 0.7]],
  float: [[0, 'r', 5, 1], [6, 'o', 2, 0.55], [10, 'f', 3.6, 0.75]],
};
const bassFor = (bar) => {
  if (bar === 15) return BASS.stop;
  if (bar === 7) return BASS.turn;
  if (bar >= 8 && bar < 14) return BASS.walk;
  return bar % 2 ? BASS.skip : BASS.bounce;
};
const ARP = [0, 1, 2, 3, 4, 3, 2, 1, 2, 3, 4, 5, 4, 3, 2, 1];

// Each layer fades in between two intensities, up to its place in the mix.
const LAYERS = {
  bass: { from: -1, to: 0, level: 0.72 },
  perc: { from: -1, to: 0, level: 3.3 },
  kick: { from: -0.6, to: 0.35, level: 1 },
  drums: { from: 0.14, to: 0.38, level: 2.7 },
  hook: { from: 0.1, to: 0.36, level: 2 },
  stab: { from: 0.32, to: 0.58, level: 4.2 },
  arp: { from: 0.55, to: 0.82, level: 3.5 },
  hats: { from: 0.62, to: 0.9, level: 3.2 },
  rise: { from: 0.7, to: 0.95, level: 3 },
  storm: { from: -0.6, to: 0.4, level: 1 },
  sun: { from: -0.6, to: 0.3, level: 3 },
  space: { from: -0.8, to: 0.2, level: 1 },
};
const PUMPED = ['bass', 'stab', 'arp', 'storm', 'sun', 'space'];

// The trip: 0 night session, 1 the crash, 2 sunrise, 3 low orbit. Every zone keeps the clock, the key
// and the chord vocabulary, so effects stay in tune, but brings its own tune, players and air.
// mix: layer levels against zone 0. color: low-pass on the music. hall, hallFx: sends to the big room.
const SONGS = [
  {
    chords: PROGRESSION, lead: LEAD, bass: bassFor, mix: { storm: 0, sun: 0, space: 0 },
    color: 18000, hall: 0, hallFx: 0, rain: 0,
  },
  {
    // The same nudge, an octave down and creeping, over a flat second that never settles.
    chords: 'Dm Dm Eb Dm Bb Gm Eb A7'.split(' '),
    lead: [
      'A3 . D4 F4 . A4 - . G#4 . A4 - . . . .',
      '. . . . F4 . E4 . F4 - - . . . . .',
      'Bb3 . Eb4 G4 . Bb4 - . A4 . Bb4 - . . . .',
      '. . . . F4 . D4 . A3 - - . . . . .',
      'Bb3 . D4 F4 . Bb4 - . A4 . Bb4 . F4 . D4 .',
      'G4 . G4 . . Bb4 . . A4 . G4 - - . . .',
      'G4 - - . Eb4 - - . Bb3 - - . Eb4 - G4 .',
      'A4 . A4 . . G#4 . A4 . . C#5 . E5 - - .',
    ].map(parseBar),
    bass: () => BASS.pulse,
    mix: { bass: 1.05, perc: 0.7, drums: 0.75, hook: 0.85, stab: 0, arp: 0.35, hats: 0.4, rise: 1.2, sun: 0, space: 0 },
    color: 3800, hall: 0.05, hallFx: 0, rain: 1,
  },
  {
    // Relative major, oompah bass, ukulele, a man whistling as if nothing had happened.
    chords: 'F C7 Dm Bb Gm C7 F C7'.split(' '),
    lead: [
      'C5 . F5 A5 . C6 - . A5 . C6 . A5 . F5 .',
      'Bb5 . Bb5 . . G5 . . E5 . G5 - - . . .',
      'A4 . D5 F5 . A5 - . F5 . A5 . F5 . D5 .',
      'D5 . D5 . . F5 . . Bb5 . F5 - - . D5 .',
      'D5 . G5 Bb5 . D6 - . Bb5 . D6 . Bb5 . G5 .',
      'E5 . E5 . . G5 . . Bb5 . C6 - - . . .',
      'A5 . . C6 . . A5 . F5 . . . F4 . F5 .',
      'G5 . E5 . C5 . E5 . G5 . A5 . Bb5 . C6 .',
    ].map(parseBar),
    bass: () => BASS.oompah,
    mix: { bass: 0.95, perc: 1.1, kick: 0.9, drums: 0.9, hook: 0.7, stab: 0, arp: 0.7, hats: 0.8, rise: 0.9, storm: 0, space: 0 },
    color: 18000, hall: 0.03, hallFx: 0, rain: 0,
  },
  {
    // The hook at half speed on a theremin, floating over a pad, with a chatty on-board computer.
    chords: 'Dm Bb F C7 Dm Bb Gm A7'.split(' '),
    lead: [
      'A4 - - - D5 - F5 - A5 - - - - - G#5 -',
      'A5 - - - - - F5 - D5 - - - - - . .',
      'C5 - - - F5 - A5 - C6 - - - - - Bb5 -',
      'G5 - - - - - E5 - C5 - - - - - . .',
      'A4 - - - D5 - F5 - A5 - - - - - G#5 -',
      'Bb5 - - - A5 - F5 - D5 - - - F5 - - -',
      'G5 - - - Bb5 - - - D6 - - - Bb5 - G5 -',
      'A5 - - - - - - . C#5 . E5 . A5 - - .',
    ].map(parseBar),
    bass: () => BASS.float,
    mix: { bass: 0.8, perc: 0.45, kick: 0.6, drums: 0.2, hook: 0, stab: 0, arp: 1.6, hats: 0.2, rise: 0.5, storm: 0, sun: 0 },
    color: 11000, hall: 0.4, hallFx: 0.12, rain: 0,
  },
];

// ------------------------------------------------------------------ baked noises and drums

// Topology-preserving state variable filter, for baking samples only.
const svf = (mode, rate = SR) => {
  let a = 0;
  let b = 0;
  return (x, fc, q) => {
    const g = Math.tan((Math.PI * Math.min(fc, rate * 0.45)) / rate);
    const k = 1 / q;
    const v1 = (a + g * (x - b)) / (1 + g * (g + k));
    const v2 = b + g * v1;
    a = 2 * v1 - a;
    b = 2 * v2 - b;
    if (mode === 'lp') return v2;
    if (mode === 'bp') return v1 * k;
    return x - k * v1 - v2;
  };
};

// Runs fn(t, i) per sample, blocks DC, fades the tail and normalises to 0.9. work(until) goes on until
// that time and says whether it is finished, so that baking never holds up a frame.
// loop: seconds of cross-fade that make the sample repeat without a seam. raw: leave it as computed.
const bake = (dur, fn, { rate = SR, loop = 0, raw = false } = {}) => {
  const n = Math.floor(dur * rate);
  const extra = Math.floor(loop * rate);
  const out = new Float32Array(n + extra);
  let i = 0;
  let x1 = 0;
  let y1 = 0;
  let peak = 1e-6;
  const work = (until) => {
    while (i < out.length) {
      for (const stop = Math.min(out.length, i + 256); i < stop; i += 1) {
        const x = fn(i / rate, i);
        if (raw) { out[i] = x; continue; }
        y1 = x - x1 + 0.9985 * y1;
        x1 = x;
        out[i] = loop ? y1 : y1 * Math.min(1, (n - 1 - i) / (0.01 * rate));
        peak = Math.max(peak, Math.abs(out[i]));
      }
      if (performance.now() > until) return false;
    }
    for (let j = 0; j < extra; j += 1) {
      const k = j / extra;
      out[j] = out[j] * Math.sqrt(k) + out[n + j] * Math.sqrt(1 - k);
    }
    if (!raw) for (let j = 0; j < n; j += 1) out[j] *= 0.9 / peak;
    return true;
  };
  return { data: extra ? out.subarray(0, n) : out, rate, work };
};

// A sine whose pitch falls from f0+f1 to f0.
const drop = (f0, f1, k) => {
  let ph = 0;
  return (t) => { ph += (f0 + f1 * Math.exp(-t * k)) / SR; return Math.sin(TAU * ph); };
};

// Little rising chirps: what makes a splash sound wet.
const bubbles = (rand, dur, count, from, to) => {
  const out = new Float32Array(Math.ceil(dur * SR));
  for (let b = 0; b < count; b += 1) {
    const start = Math.floor((from + (to - from) * rand() ** 1.4) * SR);
    const f = 280 + 620 * rand() ** 1.5;
    const len = Math.floor((0.025 + 0.05 * rand()) * SR);
    const amp = 0.4 + 0.6 * rand();
    let ph = 0;
    for (let i = 0; i < len && start + i < out.length; i += 1) {
      const k = i / len;
      ph += (f * (1 + 1.3 * k * k)) / SR;
      out[start + i] += amp * Math.sin(Math.PI * k) * Math.sin(TAU * ph);
    }
  }
  return out;
};

const hat = (dur, decay) => (noise) => {
  const hp = svf('hp');
  const lp = svf('lp');
  return bake(dur, (t) => {
    let metal = 0;
    for (const f of [3170, 4210, 5330, 6470]) metal += Math.sin(TAU * f * t + 2 * Math.sin(TAU * f * 1.47 * t));
    return lp(hp(noise() + metal * 0.22, 6200, 0.8), 11500, 0.7) * Math.min(1, t / 0.001) * Math.exp(-t * decay);
  });
};

const splat = (bright, wobble) => (noise, rand) => {
  const bp = svf('bp');
  const body = drop(80, 90, 30);
  const wet = bubbles(rand, 0.42, 7, 0.03, 0.24);
  return bake(0.42, (t, i) => {
    const slap = bp(noise(), 260 + bright * Math.exp(-t * 20), 1.8) * Math.exp(-t * 17) * (1 + 0.6 * Math.sin(TAU * wobble * t));
    return slap * Math.min(1, t / 0.003) * 2.2 + 0.2 * wet[i] + 0.5 * body(t) * Math.exp(-t * 22);
  });
};

// One channel of a room: noise that dies away and gets darker as it does.
const room = (dur, decay, gap) => (noise) => {
  let low = 0;
  return bake(dur, (t) => {
    const dull = 0.62 * Math.exp((-t * decay) / 2.1) + 0.06;
    low += dull * (noise() - low);
    return t < gap ? 0 : low * Math.exp(-t * decay) * (1 - t / dur);
  }, { raw: true });
};

// Rolls are [when, how long, how loud]. Nothing in thunder is bright, so a low sample rate will do.
const thunderRoll = (rolls) => (noise) => {
  const rate = 12000;
  const lp = svf('lp', rate);
  const body = svf('bp', rate);
  const shape = Array.from({ length: 502 }, (_, i) => rolls.reduce((sum, [at, len, level]) => {
    const x = i / 100 - at;
    return sum + level * (x < 0 ? Math.exp(-((x / (len * 0.3)) ** 2)) : Math.exp(-x / len));
  }, 0.3 * Math.min(1, i / 12) * Math.exp(-i / 170)));
  let flutter = 0;
  return bake(5, (t) => {
    const k = t * 100;
    const level = shape[Math.floor(k)] + (shape[Math.floor(k) + 1] - shape[Math.floor(k)]) * (k % 1);
    flutter += 0.006 * (noise() - flutter);
    const x = noise();
    return (1 - t / 5) * (lp(x, 95 + 520 * Math.exp(-t * 1.5), 0.8) - 0.5 * body(x, 260 + 260 * Math.exp(-t * 2), 0.9)) * level * (0.6 + 9 * Math.abs(flutter));
  }, { rate });
};

// What each sample is made of. The most urgent come first; from `rain` on they are for later.
const RECIPES = {
  snap: (noise) => {
    const bp = svf('bp');
    const body = drop(1750, 500, 90);
    return bake(0.14, (t) => {
      const env = Math.exp(-t * 200) * 0.6 + (t > 0.012 ? Math.exp(-(t - 0.012) * 62) : 0);
      return (bp(noise(), 2300, 3) + 0.22 * body(t)) * env;
    });
  },
  kick: (noise) => {
    const body = drop(50, 120, 38);
    const click = svf('lp');
    return bake(0.3, (t) => Math.tanh(1.7 * body(t) * Math.exp(-t * 12)) + click(noise(), 2600, 0.8) * 0.5 * Math.exp(-t * 260));
  },
  shaker: (noise) => {
    const bp = svf('bp');
    return bake(0.1, (t) => bp(noise(), 5200, 0.9) * Math.min(1, t / 0.014) ** 2 * Math.exp(-Math.max(0, t - 0.014) * 58));
  },
  puff: (noise) => {
    const bp = svf('bp');
    return bake(0.14, (t) => bp(noise(), 620 + 1300 * (t / 0.14), 1.6) * Math.sin(Math.PI * (t / 0.14) ** 0.7) ** 2);
  },
  thump: (noise) => {
    const body = drop(66, 110, 42);
    const wood = svf('bp');
    return bake(0.2, (t) => body(t) * Math.min(1, t / 0.002) * Math.exp(-t * 24) + wood(noise(), 620, 2) * 0.7 * Math.exp(-t * 85));
  },
  roomL: room(0.95, 6.8, 0.008),
  roomR: room(0.95, 6.8, 0.008),
  splat0: splat(1700, 36),
  splat1: splat(1300, 29),
  splat2: splat(2100, 43),
  clunk: (noise) => {
    const bp = svf('bp');
    const body = drop(170, 90, 60);
    const tap = (t) => (t < 0 ? 0 : Math.exp(-t * 95));
    return bake(0.2, (t) => (bp(noise(), 1500, 1.4) + 0.5 * body(t)) * (tap(t) + 0.8 * tap(t - 0.045) + 0.35 * tap(t - 0.075)));
  },
  clap: (noise) => {
    const bp = svf('bp');
    return bake(0.22, (t) => {
      const burst = Math.exp(-t * 190) + (t >= 0.011 ? Math.exp(-(t - 0.011) * 190) : 0) + (t >= 0.024 ? Math.exp(-(t - 0.024) * 190) : 0);
      return bp(noise(), 1350, 1.1) * (burst + (t > 0.024 ? 0.55 * Math.exp(-(t - 0.024) * 24) : 0));
    });
  },
  hat: hat(0.07, 75),
  heart: () => {
    const body = drop(52, 40, 30);
    return bake(0.28, (t) => Math.tanh(3 * body(t) * Math.min(1, t / 0.006) * Math.exp(-t * 17)));
  },
  cloth: (noise) => {
    const bp = svf('bp');
    return bake(0.36, (t) => {
      const k = t / 0.36;
      const flap = 1 + 0.55 * Math.sin(TAU * (34 - 18 * k) * t);
      return bp(noise(), 480 + 2300 * Math.sin(Math.PI * k ** 0.7), 1.3) * Math.sin(Math.PI * k ** 0.6) ** 1.4 * flap;
    });
  },
  splash: (noise, rand) => {
    const lp = svf('lp');
    const body = drop(34, 80, 7);
    const wet = bubbles(rand, 1.4, 26, 0.12, 1.15);
    return bake(1.4, (t, i) => {
      const env = Math.min(1, t / 0.008) * Math.exp(-t * 5) + 0.42 * Math.exp(-(((t - 0.4) / 0.11) ** 2));
      return lp(noise(), 420 + 4200 * Math.exp(-t * 4.5), 0.8) * env * 1.5 + 0.2 * wet[i] + 0.8 * body(t) * Math.exp(-t * 4);
    });
  },
  tom: (noise) => {
    const body = drop(98, 70, 26);
    return bake(0.26, (t) => Math.tanh(1.4 * body(t) * Math.exp(-t * 14)) + noise() * 0.12 * Math.exp(-t * 120));
  },
  crash: (noise) => {
    const hp = svf('hp');
    const lp = svf('lp');
    return bake(1.5, (t) => {
      let metal = 0;
      for (const f of [2130, 3170, 4390, 5870]) metal += Math.sin(TAU * f * t + 3 * Math.sin(TAU * f * 1.414 * t));
      return lp(hp(noise() + metal * 0.2, 2600, 0.7), 9000, 0.7) * Math.min(1, t / 0.002) * (0.6 * Math.exp(-t * 9) + 0.4 * Math.exp(-t * 3));
    });
  },
  white: (noise) => bake(1.6, noise),
  open: hat(0.28, 13),
  // Tuned to D5 + A5 so it can sit in the key.
  cowbell: () => {
    const bp = svf('bp');
    return bake(0.26, (t) => {
      let x = 0;
      for (const f of [587.33, 880]) for (const h of [1, 3, 5]) x += Math.sin(TAU * f * h * t) / h;
      return bp(x, 1100, 0.7) * (0.75 * Math.exp(-t * 34) + 0.25 * Math.exp(-t * 11)) * Math.min(1, t / 0.001);
    });
  },
  // Soft rain: a dull hiss with single drops in it. Loops.
  rain: (noise, rand) => {
    const rate = 24000;
    const dur = 4.3;
    const hiss = svf('bp', rate);
    const low = svf('lp', rate);
    const drops = new Float32Array(Math.ceil((dur + 0.4) * rate));
    for (let d = 0; d < 300; d += 1) {
      const start = Math.floor(rand() * (dur + 0.3) * rate);
      const w = (TAU * (900 + 3200 * rand())) / rate;
      const level = 0.25 + 1.1 * rand() ** 3;
      for (let i = 0; i < 180 && start + i < drops.length; i += 1) drops[start + i] += level * Math.sin(w * i * (1 + i / 900)) * Math.exp(-i / 34);
    }
    return bake(dur, (t, i) => {
      const x = noise();
      return hiss(x, 2600, 0.45) * 0.62 - low(x, 480, 0.6) * 0.5 + 0.32 * drops[i];
    }, { rate, loop: 0.4 });
  },
  thunder0: thunderRoll([[0.04, 0.1, 1], [0.38, 0.22, 0.8], [0.95, 0.35, 0.6], [1.75, 0.45, 0.42], [2.8, 0.6, 0.22]]),
  thunder1: thunderRoll([[0.2, 0.25, 0.55], [0.55, 0.16, 1], [0.95, 0.25, 0.7], [1.6, 0.3, 0.75], [2.3, 0.5, 0.45], [3.2, 0.5, 0.2]]),
  thunder2: thunderRoll([[0.05, 0.12, 0.9], [0.3, 0.1, 0.7], [1.15, 0.28, 1], [1.7, 0.35, 0.5], [2.6, 0.6, 0.28]]),
  // The sky tearing: a handful of snaps within a sixth of a second and a short hiss after them.
  crack: (noise, rand) => {
    const bp = svf('bp');
    const taps = Array.from({ length: 9 }, (_, i) => [0.004 + (i / 9) ** 1.5 * 0.17, 0.4 + 0.6 * rand()]);
    return bake(0.6, (t) => {
      let env = 0.22 * Math.min(1, t / 0.01) * Math.exp(-t * 11);
      for (const [at, level] of taps) if (t >= at) env += level * Math.exp(-(t - at) * 150);
      return bp(noise(), 850 + 1500 * Math.exp(-t * 9), 0.7) * env;
    });
  },
  // A phone walking over a table: every turn of the motor is a knock, no two alike.
  buzz: (noise, rand) => {
    const rate = 24000;
    const wood = svf('bp', rate);
    const glass = svf('bp', rate);
    let turn = 0;
    let level = 1;
    return bake(0.8, (t) => {
      turn += (172 * Math.min(1, 0.5 + t / 0.08)) / rate;
      if (turn >= 1) { turn -= 1; level = 0.4 + 0.6 * rand(); }
      const knock = level * Math.exp(-turn * 7);
      const env = Math.min(1, t / 0.03) * Math.min(1, (0.8 - t) / 0.06) * (0.72 + 0.28 * Math.sin(TAU * 23 * t));
      const x = noise() * knock;
      return env * (wood(x + 0.6 * knock, 410, 2) + 0.7 * glass(x, 2300, 1.3) + 0.3 * level * Math.sin(TAU * turn));
    }, { rate });
  },
  // Candle flames: a soft flutter and small dry pops that come in handfuls. Loops.
  crackle: (noise, rand) => {
    const rate = 24000;
    const dur = 3.7;
    const pops = new Float32Array(Math.ceil((dur + 0.4) * rate));
    for (let at = 0.05; at < dur + 0.3; at += rand() < 0.68 ? 0.008 + 0.045 * rand() : 0.1 + 0.24 * rand()) {
      const start = Math.floor(at * rate);
      const level = 0.12 + 0.7 * rand() ** 2;
      const decay = 8 + 34 * rand() ** 2;
      const w = (TAU * (1100 + 3300 * rand())) / rate;
      for (let i = 0; i < decay * 6 && start + i < pops.length; i += 1) pops[start + i] += level * (0.7 * noise() + Math.sin(w * i)) * Math.exp(-i / decay);
    }
    const low = svf('lp', rate);
    let flutter = 0;
    return bake(dur, (t, i) => {
      flutter += 0.0016 * (noise() - flutter);
      return pops[i] + low(noise(), 330, 0.7) * (0.1 + 9 * Math.abs(flutter));
    }, { rate, loop: 0.3 });
  },
  hallL: room(1.8, 3.1, 0.022),
  hallR: room(1.8, 3.1, 0.029),
};
const EXTRAS = Object.keys(RECIPES).length - Object.keys(RECIPES).indexOf('rain');

// The baked arrays need no context, so they are made ahead of the first click, a slice at a time.
const SLICE_MS = 6;
const baked = {};
const pending = Object.keys(RECIPES);
const bakery = { job: null, slices: 0, longest: 0 };
const bakeFor = (ms) => {
  const from = performance.now();
  while (pending.length && performance.now() - from < ms) {
    const name = pending[0];
    if (!bakery.job) {
      const rand = seeded(7 + 13 * Object.keys(RECIPES).indexOf(name));
      bakery.job = RECIPES[name](() => rand() * 2 - 1, rand);
      if (performance.now() - from > ms / 3) break; // the recipe had preparations of its own
    }
    if (!bakery.job.work(from + ms)) break;
    baked[name] = bakery.job;
    bakery.job = null;
    pending.shift();
  }
  bakery.slices += 1;
  bakery.longest = Math.max(bakery.longest, performance.now() - from);
};
const whenIdle = (fn, timeout) => {
  if (globalThis.requestIdleCallback) requestIdleCallback((idle) => fn(idle.timeRemaining()), { timeout });
  else setTimeout(() => fn(SLICE_MS), 30);
};

// Straight up to 0.7, then rounds off below 0.94. Input is pre-scaled by half, so it covers +-2.
const softClip = () => {
  const n = 4097;
  const curve = new Float32Array(n);
  for (let i = 0; i < n; i += 1) {
    const x = ((i / (n - 1)) * 2 - 1) * 2;
    const a = Math.abs(x);
    curve[i] = Math.sign(x) * (a < 0.7 ? a : 0.7 + 0.24 * Math.tanh((a - 0.7) / 0.24));
  }
  return curve;
};

// The power cut: how fast the record runs down, how long it stays dark, and what is left of the music.
const CUT = { run: 0.4, dark: 5.5, lid: 240, level: 0.62 };

// The ringtone, two bars of eight: [when, scale slot, length]. Nobody should be this happy to be called.
const JINGLE = [
  [[0, 6, 1], [1, 8, 1], [2, 9, 1], [3, 11, 1.7], [5, 9, 1], [6, 11, 1.8]],
  [[0, 12, 1], [1, 11, 1], [2, 9, 1], [3, 8, 1.7], [5, 7, 1], [6, 6, 1.8]],
];

// Five landings make one phrase: up, back, higher, and a howl. slot: the note it is about.
// mouth: size of the head, above 1 is a smaller dog. rough: how hoarse. peak: evens out the loudness.
const BARKS = [
  { slot: 1, len: 0.115, mouth: 0.95, rough: 1 },
  { slot: 4, len: 0.09, mouth: 1.2, rough: 0.6, peak: 1.15 },
  { slot: 2, len: 0.115, mouth: 1, rough: 1.1 },
  { slot: 5, len: 0.09, mouth: 1.25, rough: 0.5, peak: 1.12 },
  { slot: 7, len: 0.3, mouth: 1.15, rough: 0.25, peak: 0.8 },
];

// Playback rate 1 -> 0 as a pitch curve in cents.
const TAPE = Float32Array.from({ length: 64 }, (_, i) => 1200 * Math.log2(Math.max(0.02, 1 - i / 63)));

// ------------------------------------------------------------------ the instrument

// `context` (an OfflineAudioContext), `random`, `musicLevel` and `solo` (one layer) are for dev/audio_check.mjs.
export const createAudio = ({ context = null, random = Math.random, musicLevel = 1, solo = '' } = {}) => {
  const offline = Boolean(context);
  let ctx = null;
  let bus = null; // the graph, see build()
  let buffers = {};
  let unlocked = offline;
  let replaced = false;
  let muted = false;
  let intensity = 0;
  let tempoGoal = 1;
  let tempo = 1;
  let key = 0;
  let lev = 0;
  let danger = 0;
  let decks = [];
  let deck = null;
  let timer = 0;
  let runs = 0;
  let live = 0;
  let resumeBy = 0;
  let harmony = []; // [{ t, chord, key }], oldest first
  let zone = 0;
  let fade = { at: 0, len: 0, from: {} }; // the running cross-fade into `zone`
  let rain = null; // { out, sources }
  let missions = { next: -1, count: 0 };
  let rumble = 0;
  let phone = null; // the voice of a call that may still be ringing
  let power = null; // { on, fire } while the lights are out
  let barks = 0;
  const tails = new Set(); // outputs of long one-shots, to be hushed when a new run starts
  const lastCue = {};

  const jitter = (amount) => 1 + (random() * 2 - 1) * amount;
  const now = () => ctx.currentTime + 0.004;

  // ---------------- graph

  const gainNode = (value, to) => {
    const g = ctx.createGain();
    g.gain.value = value;
    if (to) g.connect(to);
    return g;
  };

  const build = () => {
    const mute = gainNode(muted ? 0 : 1, ctx.destination);
    const clip = ctx.createWaveShaper();
    clip.curve = softClip();
    clip.connect(mute);
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -15;
    comp.knee.value = 12;
    comp.ratio.value = 3.5;
    comp.attack.value = 0.004;
    comp.release.value = 0.16;
    comp.connect(gainNode(0.5, clip));
    const shelf = ctx.createBiquadFilter();
    shelf.type = 'highshelf';
    shelf.frequency.value = 6500;
    shelf.gain.value = -2.5;
    shelf.connect(comp);
    const master = gainNode(0.62, shelf);

    const roomIn = ctx.createBiquadFilter();
    roomIn.type = 'highpass';
    roomIn.frequency.value = 240;
    const small = ctx.createConvolver();
    roomIn.connect(small);
    small.connect(gainNode(0.9, master));

    const hall = gainNode(1); // stays unconnected until the long reverb exists
    hall.channelCount = 1;
    hall.channelCountMode = 'explicit';
    const duck = gainNode(1, master);
    duck.connect(gainNode(0.09, roomIn));
    const hallMusic = gainNode(0, hall);
    duck.connect(hallMusic);
    const color = ctx.createBiquadFilter();
    color.type = 'lowpass';
    color.frequency.value = 18000;
    color.Q.value = 0.4;
    color.connect(duck);
    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.value = 18000;
    tone.Q.value = 0.4;
    tone.connect(color);
    const sfx = gainNode(1, master);
    const hallFx = gainNode(0, hall);
    sfx.connect(hallFx);
    bus = {
      master, room: roomIn, small, hall, hallMusic, hallFx, duck, color, tone, mute, sfx,
      air: gainNode(1, master), music: gainNode(MUSIC * musicLevel, tone),
    };
    fitRooms();
    if (offline) { makeHall(); makeHall(); }
    if (zone) applyZone(0.05);
  };

  // Sample by name, or a moment of silence while it is still being baked.
  const sample = (name) => {
    if (buffers[name]) return buffers[name];
    const made = baked[name];
    const buffer = ctx.createBuffer(1, made ? made.data.length : 64, made ? made.rate : SR);
    if (!made) return buffer;
    buffer.copyToChannel(made.data, 0);
    buffers[name] = buffer;
    return buffer;
  };
  // Played at the context's own rate: a room a few percent longer or shorter sounds the same.
  const reverb = (names) => {
    const buffer = ctx.createBuffer(names.length, baked[names[0]].data.length, ctx.sampleRate);
    names.forEach((name, i) => buffer.copyToChannel(baked[name].data, i));
    return buffer;
  };
  // The hall is built one ear per call: loading a long reverb takes the browser several milliseconds.
  const makeHall = () => {
    if (!bus.ears) {
      bus.ears = ctx.createChannelMerger(2);
      bus.ears.connect(gainNode(0.9, bus.master));
      bus.earsDone = 0;
    }
    const ear = ctx.createConvolver();
    ear.buffer = reverb([bus.earsDone ? 'hallR' : 'hallL']);
    bus.hall.connect(ear);
    ear.connect(bus.ears, 0, bus.earsDone);
    bus.earsDone += 1;
  };
  // Plugs in whatever has been baked since the last look.
  const fitRooms = () => {
    if (!bus.small.buffer && baked.roomR) bus.small.buffer = reverb(['roomL', 'roomR']);
    if (zone && bus.earsDone !== 2 && baked.hallR) makeHall();
    if (rain && !rain.sources.length && baked.rain) pourRain();
  };

  // Everything slow is done on idle time before the first tap, one thing per slice: the context (the
  // browser asks the sound card, about 50 ms), the graph, the samples and their buffers, the hall.
  // Returns false when there is nothing left to do.
  const chore = (spare) => {
    if (!ctx) return open();
    if (!bus) { build(); return true; }
    const name = Object.keys(baked).find((k) => !buffers[k] && !/^(room|hall)/.test(k));
    if (name) { sample(name); return true; }
    if (!bus.small.buffer && baked.roomR) { fitRooms(); return true; }
    if (pending.length) { bakeFor(clamp(spare, 2, SLICE_MS)); return true; }
    if (bus.earsDone !== 2) { makeHall(); return true; }
    return false;
  };
  const prepare = () => {
    whenIdle((spare) => {
      let more = false;
      try { more = chore(spare); } catch (e) { console.warn('audio', e); }
      if (more) prepare();
    }, pending.length > EXTRAS ? 100 : 1500);
  };
  // A context made before the first tap waits, suspended, until unlock() resumes it.
  const open = () => {
    const Context = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!Context) return false;
    try { ctx = new Context({ latencyHint: 'interactive' }); } catch (e) { ctx = null; }
    return Boolean(ctx);
  };

  // ---------------- voices

  // A voice owns its nodes and unhooks them once its last source has ended.
  const voice = (dest, { gain = 1, pan = 0, wet = 0, bend = null, long = false } = {}) => {
    const out = gainNode(gain);
    if (long) tails.add(out);
    const nodes = [out];
    const sources = [];
    let open = 0;
    let tail = out;
    if (pan && ctx.createStereoPanner) {
      tail = ctx.createStereoPanner();
      tail.pan.value = pan;
      out.connect(tail);
      nodes.push(tail);
    }
    tail.connect(dest);
    if (wet) {
      const send = gainNode(wet, bus.room);
      tail.connect(send);
      nodes.push(send);
    }
    live += 1;

    const handleEnded = () => {
      open -= 1;
      if (open > 0) return;
      // The bend bus may be gone already when a run ends mid-note; some browsers then throw.
      for (const src of sources) if (bend && src.detune) try { bend.disconnect(src.detune); } catch { /* not connected any more */ }
      for (const node of nodes) node.disconnect();
      tails.delete(out);
      live -= 1;
    };
    const run = (src, from, to) => {
      open += 1;
      nodes.push(src);
      sources.push(src);
      if (bend && src.detune) bend.connect(src.detune);
      src.onended = handleEnded;
      src.start(from);
      src.stop(to);
      return src;
    };
    return {
      out,
      amp: (value = 0, to = out) => { const g = gainNode(value, to); nodes.push(g); return g; },
      filter: (type, freq, q = 0.7, to = out) => {
        const f = ctx.createBiquadFilter();
        f.type = type;
        f.frequency.value = freq;
        f.Q.value = q;
        f.connect(to);
        nodes.push(f);
        return f;
      },
      osc: (type, freq, from, until, to = out) => {
        const o = ctx.createOscillator();
        o.type = type;
        o.frequency.value = freq;
        o.connect(to);
        return run(o, from, until);
      },
      play: (name, from, { rate = 1, to = out, until = 0, loop = false } = {}) => {
        const b = ctx.createBufferSource();
        const buffer = sample(name);
        b.buffer = buffer;
        b.playbackRate.value = rate;
        b.loop = loop;
        b.connect(to);
        return run(b, from, until || from + buffer.duration / rate + 0.02);
      },
      stop: (at) => sources.forEach((src) => src.stop(at)),
    };
  };

  // Percussive envelope: up in `a`, then down 60 dB in `d`.
  const pluck = (param, t, peak, a, d) => {
    param.setValueAtTime(0, t);
    param.linearRampToValueAtTime(peak, t + a);
    param.exponentialRampToValueAtTime(peak * 0.001, t + a + d);
  };
  // Held envelope for brass and leads.
  const hold = (param, t, peak, a, len, r) => {
    param.setValueAtTime(0, t);
    param.linearRampToValueAtTime(peak, t + a);
    param.setValueAtTime(peak, t + Math.max(a, len));
    param.exponentialRampToValueAtTime(peak * 0.001, t + Math.max(a, len) + r);
  };
  const path = (param, t, points) => {
    param.setValueAtTime(points[0][1], t);
    for (const [at, value] of points.slice(1)) param.exponentialRampToValueAtTime(value, t + at);
  };
  const tone = (v, type, freq, t, peak, a, d, to = v.out) => {
    const g = v.amp(0, to);
    pluck(g.gain, t, peak, a, d);
    return v.osc(type, freq, t, t + a + d + 0.02, g);
  };
  const hit = (v, name, t, peak = 1, rate = 1) => v.play(name, t, { rate, to: v.amp(peak) });
  const wobble = (v, param, rate, depth, from, until) => {
    const g = v.amp(0, null);
    g.gain.setValueAtTime(0, from);
    g.gain.linearRampToValueAtTime(depth, from + (until - from) * 0.5);
    g.connect(param);
    v.osc('sine', rate, from, until, g);
  };

  // Mallet, bell and brass are shared by the effects.

  // High notes are trimmed so that a climb gets brighter, not louder.
  const trim = (midi) => 1 / (1 + 0.5 * Math.max(0, (midi - 76) / 12));

  const mallet = (v, midi, t, peak) => {
    const f = hz(midi);
    const g = peak * trim(midi);
    const d = clamp(0.62 * (440 / f) ** 0.4, 0.3, 0.75);
    tone(v, 'sine', f, t, g, 0.002, d);
    tone(v, 'triangle', f * 2, t, g * 0.12, 0.002, d * 0.5);
    if (f < 1500) tone(v, 'sine', f * 4, t, g * 0.2, 0.001, 0.09);
  };
  const bell = (v, midi, t, peak, d) => {
    const f = hz(midi);
    const g = peak * trim(midi);
    tone(v, 'sine', f, t, g, 0.002, d);
    tone(v, 'sine', f * 2.004, t, g * 0.35, 0.002, d * 0.6);
    if (f < 2200) tone(v, 'sine', f * 3.01, t, g * 0.2, 0.001, d * 0.3);
  };
  const brass = (v, midi, t, len, peak, { bright = 1, from = -60, fall = 0, shake = 0, shakeRate = 6.5 } = {}) => {
    const f = hz(midi);
    const end = t + len + 0.09;
    const g = v.amp(0);
    hold(g.gain, t, peak, 0.018, len, 0.07);
    const lp = v.filter('lowpass', 400, 2.2, g);
    path(lp.frequency, t, [[0, 380], [0.05, 2300 * bright], [Math.max(0.09, len), 900 * bright]]);
    for (const spread of [-5, 5]) {
      const o = v.osc('sawtooth', f, t, end, lp);
      o.detune.setValueAtTime(from + spread, t);
      o.detune.linearRampToValueAtTime(spread, t + 0.045);
      if (fall) {
        o.detune.setValueAtTime(spread, t + len * 0.55);
        o.detune.linearRampToValueAtTime(spread + fall, end);
      }
      if (shake) wobble(v, o.detune, shakeRate, shake, t + 0.05, end);
    }
  };
  // A smug little voice: two vowel formants and a puff of breath.
  const ha = (v, midi, t, len, peak, fall = -80) => {
    const f = hz(midi);
    const g = v.amp(0);
    hold(g.gain, t + 0.02, peak, 0.02, len, 0.06);
    const o = v.osc('sawtooth', f, t, t + len + 0.12, v.filter('bandpass', 820, 3.5, g));
    o.connect(v.filter('bandpass', 1250, 5, g));
    o.connect(v.filter('lowpass', 420, 0.7, g));
    o.detune.setValueAtTime(90, t);
    o.detune.linearRampToValueAtTime(0, t + 0.05);
    o.detune.linearRampToValueAtTime(fall, t + len + 0.08);
    const air = v.amp(0);
    pluck(air.gain, t, peak * 0.5, 0.012, 0.07);
    v.play('white', t, { to: v.filter('bandpass', 1500, 1.2, air), until: t + 0.1 });
  };

  // A small dog. The pitch jumps up to its note and falls off it, the mouth opens and shuts, and a
  // fast shake in the throat makes it hoarse. The breath goes through the same mouth.
  const woof = (v, midi, t, level, { len, mouth, rough, peak: even = 1 }) => {
    const peak = level * even;
    const f = hz(midi);
    const shut = len + 0.085;
    const g = v.amp(0);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + 0.016);
    g.gain.setValueAtTime(peak, t + len * 0.7);
    g.gain.exponentialRampToValueAtTime(peak * 0.002, t + shut);
    const jaw = v.filter('bandpass', 400, 2.4, g);
    const tongue = v.filter('bandpass', 800, 4, v.amp(0.8, g));
    path(jaw.frequency, t, [[0, 340 * mouth], [0.04, 980 * mouth], [len, 700 * mouth], [shut, 360 * mouth]]);
    path(tongue.frequency, t, [[0, 760 * mouth], [0.04, 1750 * mouth], [len, 1350 * mouth], [shut, 850 * mouth]]);
    const o = v.osc('sawtooth', f, t, t + shut, jaw);
    o.connect(tongue);
    o.connect(v.filter('lowpass', 520, 0.7, v.amp(0.5, g)));
    path(o.frequency, t, [[0, f * 0.5], [0.028, f * 1.05], [0.045, f], [len * 0.65, f], [len, f * 0.95], [shut, f * 0.5]]);
    const throat = v.amp(0, null);
    throat.gain.setValueAtTime(420 * rough, t);
    throat.gain.exponentialRampToValueAtTime(70 * rough, t + 0.06);
    throat.connect(o.detune);
    v.osc('sine', 83, t, t + shut, throat);
    if (len > 0.2) wobble(v, o.detune, 7.5, 60, t + 0.08, t + shut);
    const breath = v.amp(0, jaw);
    pluck(breath.gain, t, 1.5 * (0.4 + rough), 0.008, shut * 1.6);
    breath.connect(tongue);
    v.play('white', t, { to: breath, until: t + shut });
    const lips = v.amp(0); // the "ff"
    pluck(lips.gain, t + len * 0.8, peak * 0.32, 0.03, 0.12);
    v.play('white', t + len * 0.8, { to: v.filter('bandpass', 2500 * mouth, 0.9, lips), until: t + len * 0.8 + 0.17 });
  };

  // The tune through a comb and paper.
  const kazoo = (v, midi, t, len, peak) => {
    const g = v.amp(0);
    hold(g.gain, t, peak, 0.02, len, 0.05);
    const o = v.osc('sawtooth', hz(midi), t, t + len + 0.07, v.filter('bandpass', 1450, 1.6, g));
    o.detune.setValueAtTime(-130, t);
    o.detune.linearRampToValueAtTime(8, t + 0.05);
    wobble(v, o.detune, 7, 24, t, t + len + 0.07);
  };
  // A small choir on "aah".
  const aah = (v, midi, t, len, peak) => {
    const g = v.amp(0);
    hold(g.gain, t, peak, 0.14, len, 0.25);
    const o = v.osc('sawtooth', hz(midi), t, t + len + 0.27, v.filter('bandpass', 780, 3.5, g));
    o.connect(v.filter('bandpass', 1180, 5, g));
    wobble(v, o.detune, 5.2, 18, t, t + len + 0.25);
  };

  // ---------------- harmony

  const harmonyAt = (t) => {
    if (!deck || !harmony.length) return { chord: CHORDS.Dm, key };
    let found = harmony[0];
    for (const entry of harmony) if (entry.t <= t + 0.01) found = entry;
    return found;
  };
  // The same for a moment that the band has not reached yet.
  const harmonyAhead = (t) => {
    const bars = deck ? Math.floor((deck.step + (t - deck.next) / stepLength()) / 16 + 0.01) : 0;
    if (bars < 1) return harmonyAt(t);
    const { chords } = SONGS[zone];
    return { chord: CHORDS[chords[(deck.song === zone ? deck.bar + bars : bars - 1) % chords.length]], key };
  };
  const slotToMidi = (slot, at) => TONIC + at.key + 12 * Math.floor(slot / 5) + at.chord.scale[((slot % 5) + 5) % 5];

  // One scale step up per index, for ever: past `linear` the top octave fades out while the one
  // below fades in (a Shepard staircase), so it never stops climbing and never gets shrill.
  const climb = (index, first, linear, at) => {
    const i = Math.max(0, Math.floor(index) || 0);
    if (i < linear) return [{ midi: slotToMidi(first + i, at), g: 1 }];
    const turn = (i - linear) % 5;
    const top = first + linear + turn;
    const p = (turn / 5) * (Math.PI / 2);
    return [
      { midi: slotToMidi(top, at), g: Math.cos(p) },
      { midi: slotToMidi(top - 5, at), g: Math.sin(p) },
    ].filter(({ g }) => g > 0.01);
  };

  // ---------------- music

  const makeDeck = (bar) => {
    const lid = ctx.createBiquadFilter(); // lid and dim are for the power cut
    lid.type = 'lowpass';
    lid.frequency.value = 18000;
    lid.Q.value = 0.4;
    lid.connect(bus.music);
    const dim = gainNode(1, lid);
    const out = gainNode(1, dim);
    const pump = gainNode(1, out);
    const bend = ctx.createConstantSource();
    bend.offset.value = 0;
    bend.start();
    const layers = {};
    for (const name of Object.keys(LAYERS)) {
      layers[name] = gainNode(0, PUMPED.includes(name) ? pump : out);
    }
    return { out, dim, lid, pump, bend, layers, song: 0, bar, step: 0, next: ctx.currentTime + 0.06, end: Infinity, tape: 0, halt: 0, fresh: true };
  };

  // How far the current zone lets a layer through, gliding from the mix before it.
  const mixAt = (name, t) => {
    const goal = SONGS[zone].mix[name] ?? 1;
    const k = fade.len ? ramp(t, fade.at, fade.at + fade.len) : 1;
    return k < 1 ? fade.from[name] + (goal - fade.from[name]) * k : goal;
  };
  // Without power only the bass goes on, as soon as the record has run down.
  const unlit = () => Boolean(power && deck && !deck.tape);
  const layerLevel = (name, t = ctx.currentTime) => (
    name !== 'bass' && unlit() ? 0 : ramp(intensity, LAYERS[name].from, LAYERS[name].to) * mixAt(name, t)
  );

  const setLayers = (d, t) => {
    // The mix is pulled down a little as it fills up, so top intensity is denser rather than louder.
    const fit = 1.1 - 0.12 * intensity;
    for (const name of Object.keys(LAYERS)) {
      const goal = solo && solo !== name ? 0 : layerLevel(name, t) * LAYERS[name].level * fit;
      if (d.fresh) d.layers[name].gain.setValueAtTime(goal, t);
      else d.layers[name].gain.setTargetAtTime(goal, t, 0.12);
    }
    d.fresh = false;
  };

  const drum = (d, layer, name, t, vel, { rate = 1, pan = 0, wet = 0 } = {}) => {
    const v = voice(d.layers[layer], { pan, wet: wet * layerLevel(layer), bend: d.bend });
    v.play(name, t, { rate: rate * jitter(0.012), to: v.amp(vel * jitter(0.07)) });
  };

  const bassNote = (d, midi, t, len, vel) => {
    const v = voice(d.layers.bass, { bend: d.bend });
    const f = hz(midi);
    const g = v.amp(0);
    hold(g.gain, t, 0.5 * vel, 0.004, len, 0.05);
    const lp = v.filter('lowpass', 300, 5, g);
    const open = 750 + 700 * intensity;
    path(lp.frequency, t, [[0, open * vel], [0.13, 240 + 160 * intensity]]);
    const end = t + len + 0.08;
    const saw = v.osc('sawtooth', f, t, end, lp);
    path(saw.frequency, t, [[0, f * 1.35], [0.022, f]]); // the bounce
    v.osc('triangle', f, t, end, v.amp(0.85, g));
  };

  const leadNote = (d, midi, t, len, vel, step) => {
    const f = hz(midi);
    const v = voice(d.layers.hook, { pan: 0.08, wet: 0.16 * layerLevel('hook'), bend: d.bend });
    const g = v.amp(0);
    hold(g.gain, t, 0.2 * vel, 0.003, len, 0.12);
    const lp = v.filter('lowpass', 900, 1.6, g);
    const open = d.song === 1 ? 0.62 : 1;
    path(lp.frequency, t, [[0, Math.min(5200, f * 6) * open], [0.14, f * 1.9 * open], [Math.max(0.2, len + 0.1), f * 1.3]]);
    const end = t + len + 0.14;
    v.osc('sawtooth', f, t, end, lp).detune.value = -5;
    v.osc('square', f, t, end, v.amp(0.45, lp)).detune.value = 6;
    tone(v, 'sine', f * 2, t, 0.09 * vel, 0.002, 0.13);
    // Dotted-eighth echo, played as a note so that a tempo change never bends it.
    const e = voice(d.layers.hook, { pan: -0.45, wet: 0.2 * layerLevel('hook'), bend: d.bend });
    tone(e, 'triangle', f, t + step * 3, 0.07 * vel, 0.004, 0.2);
  };

  const stab = (d, chord, k, t, vel) => {
    const v = voice(d.layers.stab, { pan: -0.18, wet: 0.08 * layerLevel('stab'), bend: d.bend });
    const g = v.amp(0);
    pluck(g.gain, t, 0.13 * vel, 0.003, 0.17);
    const lp = v.filter('lowpass', 900, 1.5, g);
    path(lp.frequency, t, [[0, 2600], [0.1, 700]]);
    for (const rel of chord.tones) v.osc('sawtooth', hz(TONIC + k + rel), t, t + 0.2, lp).detune.value = rel * 0.8 - 5;
  };

  const arpNote = (d, chord, k, t, index, vel, pan) => {
    const v = voice(d.layers.arp, { pan, wet: 0.12 * layerLevel('arp'), bend: d.bend });
    const f = hz(TONIC + k + 12 + chord.tones[index % 3] + 12 * Math.floor(index / 3) - (index > 3 ? 12 : 0));
    tone(v, 'triangle', f, t, 0.12 * vel, 0.002, 0.15);
    tone(v, 'square', f, t, 0.018 * vel, 0.002, 0.07);
  };

  // Heist whistle: doubles the tune in the second half when the run is hot, and carries it at sunrise.
  const whistle = (d, layer, midi, t, len) => {
    const v = voice(d.layers[layer], { pan: 0.25, wet: 0.3 * layerLevel(layer), bend: d.bend });
    const g = v.amp(0);
    hold(g.gain, t, 0.075, 0.02, len, 0.09);
    const o = v.osc('sine', hz(midi + 12), t, t + len + 0.12, g);
    if (len > 0.15) wobble(v, o.detune, 5.8, 22, t + 0.06, t + len + 0.1);
  };

  // The crash: half a bar of bowed low strings, accents in threes, swelling at the end of a phrase.
  const tremolo = (d, chord, k, t, step, swell) => {
    const v = voice(d.layers.storm, { pan: -0.12, wet: 0.1 * layerLevel('storm'), bend: d.bend });
    const g = v.amp(0);
    [1, 0.4, 0.45, 0.85, 0.4, 0.45, 0.85, 0.5].forEach((vel, i) => {
      const at = t + i * step;
      const peak = 0.15 * vel * (swell ? 0.8 + 0.08 * i : 1);
      g.gain.setValueAtTime(peak * 0.1, at);
      g.gain.linearRampToValueAtTime(peak, at + 0.012);
      g.gain.exponentialRampToValueAtTime(peak * 0.1, at + step * 0.92);
    });
    const end = t + 8 * step;
    g.gain.linearRampToValueAtTime(0, end);
    const lp = v.filter('lowpass', 900, 1.2, g);
    path(lp.frequency, t, [[0, 850], [8 * step, swell ? 2100 : 950]]);
    const root = TONIC + k + chord.root - (chord.root > 3 ? 12 : 0);
    [[0, -6], [0, 6], [-12, 0], [chord.third, 3]].forEach(([rel, cents]) => {
      v.osc('sawtooth', hz(root + rel), t, end + 0.01, lp).detune.value = cents;
    });
  };

  // Sunrise: a ukulele, strummed down on the beat side and up on the other.
  const strum = (d, chord, k, t, vel, up) => {
    const v = voice(d.layers.sun, { pan: -0.22, wet: 0.1 * layerLevel('sun'), bend: d.bend });
    const notes = [...chord.tones, chord.tones[0] + 12];
    (up ? notes.reverse() : notes).forEach((rel, i) => {
      const f = hz(TONIC + k + rel);
      tone(v, 'triangle', f, t + i * 0.013, 0.13 * vel, 0.002, up ? 0.15 : 0.24);
      if (i < 2) tone(v, 'sawtooth', f * 2, t + i * 0.013, 0.012 * vel, 0.001, 0.05);
    });
  };
  // A jaw harp: one low note, chewed.
  const boing = (d, chord, k, t) => {
    const v = voice(d.layers.sun, { pan: 0.3, bend: d.bend });
    const g = v.amp(0);
    pluck(g.gain, t, 0.5, 0.003, 0.5);
    const bp = v.filter('bandpass', 500, 7, g);
    path(bp.frequency, t, [[0, 480], [0.07, 2100], [0.15, 620], [0.25, 1700], [0.42, 420]]);
    v.osc('sawtooth', hz(TONIC - 12 + k + chord.root - (chord.root > 3 ? 12 : 0)), t, t + 0.52, bp);
  };

  // Low orbit: a slow pad per bar.
  const pad = (d, chord, k, t, len) => {
    const v = voice(d.layers.space, { bend: d.bend });
    const g = v.amp(0);
    const end = t + len + 0.7;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.075, t + len * 0.45);
    g.gain.setValueAtTime(0.075, t + len);
    g.gain.linearRampToValueAtTime(0, end);
    const lp = v.filter('lowpass', 700, 0.8, g);
    path(lp.frequency, t, [[0, 620], [len * 0.6, 1700], [len + 0.7, 700]]);
    [chord.root - 12, ...chord.tones].forEach((rel, i) => {
      v.osc('sawtooth', hz(TONIC + k + rel), t, end, lp).detune.value = i % 2 ? 7 : -7;
      v.osc('triangle', hz(TONIC + k + rel), t, end, lp).detune.value = i % 2 ? -4 : 4;
    });
  };
  // A theremin that slides into every note from the last one.
  const theremin = (d, midi, t, len) => {
    const v = voice(d.layers.space, { pan: 0.1, wet: 0.2 * layerLevel('space'), bend: d.bend });
    const g = v.amp(0);
    hold(g.gain, t, 0.15, 0.07, len, 0.16);
    const end = t + len + 0.18;
    const f = hz(midi);
    const last = hz(d.last ?? midi - 5);
    for (const [type, level] of [['sine', 1], ['triangle', 0.35]]) {
      const o = v.osc(type, f, t, end, v.amp(level, g));
      path(o.frequency, t, [[0, last], [Math.min(0.13, len * 0.6), f]]);
      if (len > 0.2) wobble(v, o.detune, 6.2, 38, t + 0.1, end);
    }
    d.last = midi;
  };
  // The on-board computer has opinions.
  const chatter = (d, chord, k, t, seed) => {
    const v = voice(d.layers.space, { pan: seed % 2 ? 0.6 : -0.6, wet: 0.25 * layerLevel('space'), bend: d.bend });
    [0, 1, 2].slice(0, 2 + (seed % 2)).forEach((i) => {
      const f = hz(TONIC + k + 24 + chord.tones[(seed + i * 2) % 3]);
      path(tone(v, 'sine', f, t + i * 0.07, 0.05, 0.003, 0.09).frequency, t + i * 0.07, [[0, f * (i % 2 ? 0.8 : 1.25)], [0.025, f]]);
    });
  };

  const riser = (d, t, len) => {
    const v = voice(d.layers.rise, { bend: d.bend });
    const g = v.amp(0);
    g.gain.setValueAtTime(0.004, t);
    g.gain.exponentialRampToValueAtTime(0.13, t + len);
    g.gain.linearRampToValueAtTime(0, t + len + 0.03);
    const bp = v.filter('bandpass', 500, 1.4, g);
    path(bp.frequency, t, [[0, 500], [len, 5200]]);
    v.play('white', t, { to: bp, until: t + len + 0.05, loop: true });
  };

  const beat = (d, t, vel) => {
    drum(d, 'kick', 'kick', t, 0.62 * vel);
    d.pump.gain.setTargetAtTime(0.62, t, 0.004);
    d.pump.gain.setTargetAtTime(1, t + 0.05, 0.06);
  };

  const heartbeat = (t, step) => {
    const v = voice(bus.master);
    const g = 0.3 * danger ** 0.7;
    hit(v, 'heart', t, g, 1.06);
    hit(v, 'heart', t + step * 1.9, g * 0.72, 1.28);
  };

  // Kick strength at a step. On the always-there beats it does not depend on intensity.
  const kickAt = (song, bar, s) => {
    const full = layerLevel('drums') > 0.05 ? layerLevel('drums') : 0;
    if (song === 3) return { 0: 1, 10: 0.55 }[s] || 0;
    if (song === 1) return { 0: 1, 4: 0.8 * full, 8: 1, 11: 0.7, 12: 0.8 * full }[s] || 0;
    if (song === 0 && bar === 15) return s === 0 || s === 2 || s === 5 ? 1 : 0;
    if (s % 8 === 0) return 1;
    if (s % 8 === 4) return 0.92 * full;
    return s === 14 && bar % 4 === 1 ? 0.6 : 0;
  };

  const drums = (d, bar, s, t, step) => {
    const { song } = d;
    const stopped = song === 0 && bar === 15 && s > 6;
    const fill = bar % 8 === 7;

    const kick = kickAt(song, bar, s);
    if (kick) beat(d, t, kick);
    // Finger snaps on 2 and 4, shaker: always there.
    if (s % 8 === 4) drum(d, 'perc', 'snap', t, 0.36, { wet: 0.25, pan: 0.12 });
    if (!stopped) drum(d, 'perc', 'shaker', t, [0.13, 0.06, 0.2, 0.07][s % 4], { pan: -0.3 });

    if (layerLevel('drums') > 0.01) {
      if (s % 8 === 4 && !stopped) drum(d, 'drums', 'clap', t, 0.4, { wet: 0.12 });
      if (s % 2 === 0 && !stopped) drum(d, 'drums', 'hat', t, s % 4 === 2 ? 0.17 : 0.09, { pan: 0.25 });
      if ((s === 7 || s === 11) && !stopped) drum(d, 'drums', 'hat', t, 0.07, { pan: 0.25 });
      if (fill && s >= 12) drum(d, 'drums', 'tom', t, 0.3 + 0.05 * (s - 12), { rate: [1.7, 1.5, 1.25, 1][s - 12], pan: (s - 13.5) * -0.2 });
      if (s === 0 && bar % 8 === 0) drum(d, 'drums', 'crash', t, 0.2, { pan: -0.2 });
    }
    if (layerLevel('hats') > 0.01 && !stopped) {
      if (s % 4 === 2) drum(d, 'hats', 'open', t, 0.15, { pan: 0.2 });
      if ((bar >= 8 || song === 2) && [0, 3, 6, 10, 13].includes(s)) {
        drum(d, 'hats', 'cowbell', t, s ? 0.1 : 0.15, { rate: 2 ** (d.key / 12), pan: 0.35 });
      }
    }
    if (s === 0 && bar % 4 === 3 && layerLevel('rise') > 0.01) riser(d, t, step * 16);
  };

  // What only one zone has. `t` is swung, `grid` is not.
  const zonePlayers = (d, chord, bar, s, t, grid, step) => {
    if (layerLevel('storm') > 0.01) {
      if (s % 8 === 0) tremolo(d, chord, d.key, grid, step, bar % 4 === 3);
      // Timpani: a knock on the bar, a roll into the next phrase.
      if (s === 0 || (bar % 2 === 1 && s === 14)) drum(d, 'storm', 'tom', t, 0.5, { rate: 0.78 });
      if (bar % 4 === 3 && s >= 10) drum(d, 'storm', 'tom', t, 0.08 + 0.045 * (s - 9), { rate: 0.8 });
    }
    if (layerLevel('sun') > 0.01) {
      const vel = { 2: 0.8, 6: 1, 7: 0.6, 10: 0.8, 14: 1, 15: 0.6 }[s];
      if (vel) strum(d, chord, d.key, t, vel, s % 4 !== 2);
      if (bar % 4 === 3 && s === 12) boing(d, chord, d.key, t);
    }
    if (layerLevel('space') > 0.01) {
      if (s === 0) pad(d, chord, d.key, grid, step * 16);
      if (s === [3, 13, 6, 11][bar % 4]) chatter(d, chord, d.key, t, bar);
    }
  };

  const playStep = (d, grid, stretched) => {
    const step = Math.min(stretched, 2 * stepLength()); // or a tape stop would play very long notes
    const s = d.step;
    // A zone changes the tune on the bar line, in the middle of its cross-fade.
    if (d === deck && s === 0 && d.song !== zone) { d.song = zone; d.bar = 0; }
    const song = SONGS[d.song];
    const bar = d.bar % song.chords.length;
    const swing = s % 2 ? step * (0.17 - 0.09 * ramp(tempo, 1, 1.7)) : 0;
    const t = grid + swing;
    const chord = CHORDS[song.chords[bar]];
    const nextChord = CHORDS[song.chords[(bar + 1) % song.chords.length]];
    if (d === deck && s === 0) mark(grid, chord, d.key);
    if (s % 4 === 0) setLayers(d, grid);

    if (!unlit()) drums(d, bar, s, t, step);
    zonePlayers(d, chord, bar, s, t, grid, step);

    const low = TONIC - 24 + d.key;
    for (const [at, kind, len, vel] of song.bass(bar)) {
      if (at !== s) continue;
      const rel = { r: 0, o: 12, f: 7, l: -5, t: chord.third, a: nextChord.root - chord.root + (nextChord.root > chord.root ? -1 : 1) }[kind];
      bassNote(d, low + chord.root + rel, t, len * step * 0.92, vel * jitter(0.05));
    }

    const note = song.lead[bar][s];
    const midi = note && TONIC + d.key + note.rel;
    if (note && layerLevel('hook') > 0.01) leadNote(d, midi, t, note.len * step * 0.8, (s % 4 ? 0.9 : 1) * jitter(0.05), step);
    if (note && d.song === 0 && bar >= 8 && layerLevel('arp') > 0.01) whistle(d, 'arp', midi, t, note.len * step * 0.85);
    if (note && d.song === 2 && layerLevel('sun') > 0.01) whistle(d, 'sun', midi, t, note.len * step * 0.85);
    if (note && d.song === 3 && layerLevel('space') > 0.01) theremin(d, midi, grid, note.len * step);
    const quiet = d.song === 0 && bar === 15 && s > 6;
    if (s % 4 === 2 && !quiet && layerLevel('stab') > 0.01) stab(d, chord, d.key, t, s % 8 === 6 ? 1 : 0.8);
    if (bar < 8 && !quiet && layerLevel('arp') > 0.01) {
      arpNote(d, chord, d.key, t, ARP[s], s % 4 ? 0.75 : 1, s % 2 ? 0.5 : -0.5);
    }
    if (danger > 0.02 && d === deck && (danger > 0.5 ? s % 4 === 0 : s % 8 === 0)) heartbeat(grid, step);
  };

  const mark = (t, chord, k) => {
    harmony.push({ t, chord, key: k });
    if (harmony.length > 8) harmony.shift();
  };

  // The chord of the step that is scheduled next, zone change included.
  const comingChord = () => {
    const { chords } = SONGS[deck.step ? deck.song : zone];
    return CHORDS[chords[deck.step || deck.song === zone ? deck.bar % chords.length : 0]];
  };

  // Moves the running tune to another key from the next grid step on, and says when that is.
  const setLev = (level) => {
    lev = level;
    if (!deck) return now();
    key = LIFT[level];
    deck.key = key;
    mark(deck.next, comingChord(), key);
    return Math.max(deck.next, now());
  };

  const stepLength = () => 60 / BPM / tempo / 4;

  const advance = (d) => {
    let step = stepLength();
    // Tape stop: the grid stretches as the reel slows down, along with the pitch.
    if (d.tape) step /= Math.max(0.05, 1 - Math.max(0, d.next - d.tape) / (d.halt - d.tape));
    playStep(d, d.next, step);
    d.next += step;
    d.step += 1;
    if (d.step > 15) { d.step = 0; d.bar += 1; }
    if (d === deck) tempo += (tempoGoal - tempo) * 0.2;
    if (d.tape && d.halt < d.end && d.next >= d.halt) { d.tape = 0; d.next = d.halt + 0.1; } // run down, not over
  };

  const tick = () => {
    if (!bus) return;
    const t = ctx.currentTime;
    fitRooms();
    if (power && power.on < t + AHEAD) powerBack(Math.max(power.on, now()));
    for (const d of decks) {
      // After a hiccup, skip what was missed instead of playing it all at once.
      while (d.next < t - 0.03) {
        d.next += stepLength();
        d.step += 1;
        if (d.step > 15) { d.step = 0; d.bar += 1; if (d === deck) mark(d.next, comingChord(), d.key); }
      }
      while (d.next < Math.min(t + AHEAD, d.end)) advance(d);
      if (t < d.end + 4) continue;
      d.bend.stop();
      d.lid.disconnect();
      d.done = true;
    }
    if (decks.some((d) => d.done)) decks = decks.filter((d) => !d.done);
    if (!decks.length && timer) { clearInterval(timer); timer = 0; }
  };

  const release = (d, seconds) => {
    const t = now();
    d.out.gain.cancelScheduledValues(t);
    d.out.gain.setTargetAtTime(0, t, seconds / 4);
    d.end = Math.min(d.end, t + seconds);
  };

  // depth is the music level while the effect speaks.
  const duck = (depth, held, back) => {
    const t = now();
    bus.duck.gain.cancelScheduledValues(t);
    bus.duck.gain.setTargetAtTime(depth, t, 0.012);
    bus.duck.gain.setTargetAtTime(1, t + held, back / 3);
    // Weather steps back further than the band does.
    bus.air.gain.cancelScheduledValues(t);
    bus.air.gain.setTargetAtTime(depth * 0.55, t, 0.01);
    bus.air.gain.setTargetAtTime(1, t + held + 0.12, back / 2);
  };

  const hush = (seconds) => {
    for (const out of tails) out.gain.setTargetAtTime(0, now(), seconds / 4);
    tails.clear();
  };

  // ---------------- somebody calls, somebody pulls the plug

  const hangUp = () => {
    if (!phone) return;
    const t = ctx.currentTime;
    phone.out.gain.setTargetAtTime(0, t, 0.005);
    phone.stop(t + 0.04);
    phone = null;
  };

  const dowse = (at, seconds) => {
    const { fire } = power;
    power = null;
    fire.out.gain.cancelScheduledValues(at);
    fire.out.gain.setTargetAtTime(0, at, seconds / 4);
    fire.stop(at + seconds * 1.5);
  };

  // A relay, and neon tubes that need three goes. They hum in the key of the band.
  const relay = (at) => {
    const v = voice(bus.sfx, { wet: 0.06, long: true });
    hit(v, 'clunk', at, 0.5, 1.45);
    const g = v.amp(0);
    for (const [dt, level] of [[0.05, 0.6], [0.085, 0.05], [0.15, 0.8], [0.18, 0.1], [0.27, 1]]) {
      g.gain.setTargetAtTime(0.15 * level, at + dt, 0.004);
      if (level > 0.5) tone(v, 'sine', 2900 + 900 * level, at + dt, 0.035, 0.001, 0.06);
    }
    g.gain.setTargetAtTime(0, at + 0.42, 0.2);
    const lp = v.filter('lowpass', 1000, 0.8, g);
    const f = hz(TONIC - 17 + key);
    v.osc('sawtooth', f, at + 0.04, at + 1.5, lp);
    v.osc('square', f * 2, at + 0.04, at + 1.5, v.amp(0.5, lp)).detune.value = 6;
  };

  // The lights are on again at `at`: the record picks up speed and the band comes in with a small swell.
  const powerBack = (at = now()) => {
    if (!power) return;
    dowse(at, 0.5);
    relay(at);
    const { bend: { offset }, dim: { gain }, lid: { frequency } } = deck;
    for (const param of [offset, gain, frequency]) param.cancelScheduledValues(at);
    deck.tape = 0;
    offset.setTargetAtTime(-380, at, 0.012);
    offset.setTargetAtTime(0, at + 0.06, 0.1);
    gain.setTargetAtTime(1.25, at + 0.04, 0.16);
    gain.setTargetAtTime(1, at + 0.75, 0.3);
    frequency.setValueAtTime(CUT.lid, at);
    frequency.exponentialRampToValueAtTime(18000, at + 0.55);
    setLayers(deck, at);
  };

  // ---------------- zones

  const pourRain = () => {
    const buffer = sample('rain');
    rain.sources = [-0.7, 0.7].map((pan, i) => {
      const v = voice(rain.out, { pan });
      const src = v.play('rain', now(), { to: v.amp(1), rate: i ? 0.94 : 1, loop: true, until: 1e7 });
      src.loopEnd = buffer.duration;
      return src;
    });
  };

  const applyZone = (seconds) => {
    const t = ctx.currentTime;
    const { color, hall, hallFx, rain: wet } = SONGS[zone];
    const glide = (param, value) => {
      param.cancelScheduledValues(t);
      param.setTargetAtTime(value, t, seconds / 3);
      if (!value) param.setValueAtTime(0, t + seconds * 3); // truly closed, so the hall can sleep
    };
    glide(bus.color.frequency, color);
    glide(bus.hallMusic.gain, hall);
    glide(bus.hallFx.gain, hallFx);
    if (wet && !rain) rain = { out: gainNode(0, bus.air), sources: [] };
    if (wet) glide(rain.out.gain, RAIN * wet);
    if (!wet && rain) {
      const { out, sources } = rain;
      rain = null;
      glide(out.gain, 0);
      sources.forEach((src) => src.stop(t + seconds * 2.5));
      if (!sources.length) out.disconnect();
    }
    fitRooms();
  };

  // 0 night session, 1 the crash, 2 sunrise, 3 low orbit. Safe to call every frame.
  const setZone = (value) => {
    const z = clamp(Math.floor(Number(value)) || 0, 0, SONGS.length - 1);
    if (z === zone) return;
    const seconds = z ? 2.5 : 0.3;
    const t = ctx ? ctx.currentTime : 0;
    const from = {};
    for (const name of Object.keys(LAYERS)) from[name] = mixAt(name, t);
    zone = z;
    fade = { at: t, len: seconds, from };
    if (!bus) return;
    if (!z) hush(seconds);
    applyZone(seconds);
  };

  // Start time for an effect, or -1 when it must stay silent (no sound yet, or repeated too fast).
  const cue = (name, gap = 0.04) => {
    if (!offline && ctx.state !== 'running' && performance.now() > resumeBy) return -1;
    const t = now();
    if (t - (lastCue[name] ?? -1) < gap) return -1;
    lastCue[name] = t;
    return t;
  };

  // ---------------- public: transport

  const resume = () => {
    if (!ctx || offline || ctx.state === 'running') return;
    resumeBy = performance.now() + 500;
    ctx.resume()?.catch?.(() => {});
  };

  const handleVisibility = () => {
    if (!ctx || !unlocked) return;
    if (document.hidden) ctx.suspend()?.catch?.(() => {});
    else resume();
  };

  // Some browsers may never start a context that is older than the first tap: swap it for a new one.
  const replace = () => {
    replaced = true;
    const playing = Boolean(deck);
    ctx.close()?.catch?.(() => {});
    ctx = null;
    bus = null;
    buffers = {};
    decks = [];
    deck = null;
    rain = null;
    phone = null;
    power = null;
    live = 0;
    tails.clear();
    if (!open()) return;
    build();
    if (playing) startMusic();
  };

  // Call it from a tap or a key press, as often as you like.
  const unlock = () => {
    if (!ctx && !open()) return;
    if (!bus) build();
    if (!unlocked) document.addEventListener('visibilitychange', handleVisibility);
    if (unlocked && !replaced && ctx.state === 'suspended' && performance.now() > resumeBy + 700) replace();
    unlocked = true;
    resume();
  };

  const startMusic = () => {
    setZone(0); // every run starts in the night session
    hangUp();
    if (deck) { powerBack(); setLev(0); return; }
    fade.len = 0; // a new deck opens with its own mix at once
    for (const d of decks) release(d, 0.06);
    hush(0.15);
    key = 0;
    lev = 0;
    tempo = tempoGoal;
    harmony = [];
    // Short runs would otherwise always open on the same bars.
    deck = makeDeck([0, 4, 0, 8][runs % 4]);
    deck.key = 0;
    runs += 1;
    decks.push(deck);
    bus.duck.gain.cancelScheduledValues(ctx.currentTime);
    bus.duck.gain.setTargetAtTime(1, ctx.currentTime, 0.01);
    if (!offline && !timer) timer = setInterval(tick, TICK_MS);
    tick();
  };

  const stopMusic = (style = 'sold') => {
    hangUp();
    if (!deck) return;
    const d = deck;
    const t = now();
    deck = null;
    margin(1);
    if (power) {
      // It ends in the dark: the flames go out with the bass, and there is no tape left to stop.
      dowse(t, 0.4);
      d.next = Infinity;
    } else if (style === 'rekt') {
      d.tape = t;
      d.end = t + 0.8;
      d.halt = d.end;
      d.bend.offset.cancelScheduledValues(t);
      d.bend.offset.setValueCurveAtTime(TAPE, t, 0.8);
      d.out.gain.setValueAtTime(1, t + 0.45);
      d.out.gain.linearRampToValueAtTime(0, t + 0.8);
      return;
    }
    d.out.gain.setValueAtTime(1, t);
    d.out.gain.linearRampToValueAtTime(0, t + 0.7);
    d.end = t + 0.7;
  };

  // A run never asks for less than 0.1, so a plain 0 means that the game has been paused.
  const setIntensity = (value) => {
    intensity = clamp(Number(value) || 0);
    if (value === 0) hangUp();
  };
  const setTempo = (value) => { tempoGoal = clamp(Number(value) || 1, 0.5, 2); };

  const setMuted = (value) => {
    muted = Boolean(value);
    if (!bus) return;
    if (muted) hangUp();
    bus.mute.gain.cancelScheduledValues(ctx.currentTime);
    bus.mute.gain.setTargetAtTime(muted ? 0 : 1, ctx.currentTime, 0.03);
  };

  // Called every frame: only touches the graph when the value has really moved.
  const margin = (level) => {
    const goal = deck ? ramp(0.35 - clamp(Number(level) || 0), 0, 0.35) : 0;
    if (Math.abs(goal - danger) < 0.02 && !(goal === 0 && danger > 0)) return;
    danger = goal;
    bus.tone.frequency.setTargetAtTime(18000 * (1000 / 18000) ** (danger ** 0.8), ctx.currentTime, 0.09);
  };

  // ---------------- public: effects

  const jump = () => {
    const t = cue('jump', 0.06);
    if (t < 0) return;
    const v = voice(bus.sfx, { gain: jitter(0.12), pan: -0.1 });
    const f = hz(slotToMidi(5, harmonyAt(t)));
    hit(v, 'puff', t, 0.4, jitter(0.08));
    path(tone(v, 'sine', f, t, 0.23, 0.02, 0.16).frequency, t, [[0, f * 0.6 * jitter(0.04)], [0.09, f]]);
  };

  const double = () => {
    const t = cue('double', 0.06);
    if (t < 0) return;
    const v = voice(bus.sfx, { gain: jitter(0.12), pan: 0.1 });
    const f = hz(slotToMidi(8, harmonyAt(t)));
    hit(v, 'puff', t, 0.35, 1.3 * jitter(0.08));
    hit(v, 'puff', t + 0.055, 0.3, 1.7 * jitter(0.08));
    path(tone(v, 'sine', f, t, 0.18, 0.02, 0.17).frequency, t, [[0, f * 0.55 * jitter(0.04)], [0.1, f]]);
  };

  const landGreen = (combo = 0) => {
    const t = cue('landGreen');
    if (t < 0) return;
    const v = voice(bus.sfx, { gain: jitter(0.06), wet: 0.14 });
    hit(v, 'thump', t, 0.36, jitter(0.05));
    for (const { midi, g } of climb(combo, 0, 8, harmonyAt(t))) mallet(v, midi, t, 0.46 * g);
    duck(0.8, 0.05, 0.16);
  };

  const perfect = (combo = 0) => {
    const t = cue('perfect');
    if (t < 0) return;
    const at = harmonyAt(t);
    const v = voice(bus.sfx, { gain: jitter(0.06), wet: 0.4, pan: 0.15 });
    let slot = 5 + Math.max(0, Math.floor(combo) || 0);
    while (slot > 9) slot -= 5;
    [0, 2, 4].forEach((up, i) => {
      const f = hz(slotToMidi(slot + up, at));
      const g = (0.34 - 0.05 * i) * trim(slotToMidi(slot + up, at));
      const start = t + 0.03 + i * 0.045;
      tone(v, 'sine', f, start, g, 0.003, 0.42).detune.value = 5;
      tone(v, 'triangle', f, start, g * 0.45, 0.003, 0.3).detune.value = -5;
    });
  };

  const coin = (n = 0) => {
    const t = cue('coin', 0.03);
    if (t < 0) return;
    const v = voice(bus.sfx, { gain: jitter(0.08), wet: 0.14, pan: 0.2 });
    for (const { midi, g } of climb(n, 5, 5, harmonyAt(t))) {
      const peak = 0.54 * g * trim(midi);
      tone(v, 'triangle', hz(midi), t, peak, 0.001, 0.3);
      tone(v, 'sine', hz(midi) * 2, t, peak * 0.4, 0.001, 0.12);
      tone(v, 'sine', Math.min(7600, hz(midi) * 5.4), t, peak * 0.12, 0.001, 0.05);
    }
  };

  const landRed = () => {
    const t = cue('landRed');
    if (t < 0) return;
    const v = voice(bus.sfx, { gain: jitter(0.08), wet: 0.07 });
    hit(v, `splat${Math.floor(random() * 3) % 3}`, t, 0.92, jitter(0.1));
    // The down-bend slides from the chord's fifth to its low root, so even failure is in tune.
    const { chord, key: k } = harmonyAt(t);
    const root = hz(TONIC + k + chord.root);
    const lp = v.filter('lowpass', 2000, 3);
    const o = tone(v, 'sawtooth', root, t + 0.03, 0.42, 0.02, 0.42, lp);
    path(o.frequency, t + 0.03, [[0, root * 1.5], [0.06, root * 1.42], [0.27, root * 0.5]]);
    path(lp.frequency, t, [[0, 2000], [0.32, 480]]);
    wobble(v, o.detune, 17, 70, t + 0.03, t + 0.38);
    if (lev) setLev(0); // leverage gone, and the tune sags with it
    duck(0.6, 0.12, 0.25);
  };

  const flip = (green = true) => {
    const t = cue('flip', 0.03);
    if (t < 0) return;
    const at = harmonyAt(t);
    const v = voice(bus.sfx, { gain: jitter(0.1), pan: 0.25, wet: 0.05 });
    (green ? [5, 8] : [7, 4]).forEach((slot, i) => {
      const f = hz(slotToMidi(slot, at));
      tone(v, 'sine', f, t + i * 0.05, 0.36, 0.001, 0.13);
      tone(v, 'triangle', f * 2.7, t + i * 0.05, 0.08, 0.001, 0.025);
    });
  };

  const rug = () => {
    const t = cue('rug', 0.1);
    if (t < 0) return;
    const at = harmonyAt(t);
    const v = voice(bus.sfx, { gain: jitter(0.05), wet: 0.12 });
    hit(v, 'cloth', t, 0.6, jitter(0.06));
    const top = hz(slotToMidi(10, at));
    const g = v.amp(0);
    const o = v.osc('sine', top, t + 0.1, t + 0.86, g);
    hold(g.gain, t + 0.1, 0.21, 0.03, 0.62, 0.09);
    path(o.frequency, t + 0.1, [[0, top * 0.84], [0.07, top], [0.66, hz(TONIC + at.key + at.chord.root) * 0.5]]);
    wobble(v, o.detune, 8.5, 55, t + 0.14, t + 0.86);
    duck(0.6, 0.2, 0.45);
  };

  const gem = () => {
    const t = cue('gem', 0.08);
    if (t < 0) return;
    const { chord, key: k } = harmonyAt(t);
    const v = voice(bus.sfx, { gain: jitter(0.05), wet: 0.42 });
    [...chord.tones.map((rel) => rel + 12), chord.tones[0] + 24].forEach((rel, i) => {
      bell(v, TONIC + k + rel, t + i * 0.038, 0.19, 1.15);
      tone(v, 'sine', hz(TONIC + k + rel), t + i * 0.038, 0.06, 0.02, 0.9).detune.value = 9;
    });
    duck(0.75, 0.12, 0.4);
  };

  const whale = () => {
    const t = cue('whale', 0.5);
    if (t < 0) return;
    const { chord, key: k } = harmonyAt(t);
    const base = hz(TONIC - 24 + (k > 5 ? k - 12 : k) + chord.root);
    const v = voice(bus.sfx, { wet: 0.5, long: true });
    const g = v.amp(0);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.34, t + 0.55);
    g.gain.linearRampToValueAtTime(0.22, t + 1.3);
    g.gain.linearRampToValueAtTime(0.34, t + 1.9);
    g.gain.exponentialRampToValueAtTime(0.0004, t + 3.2);
    // Root, fifth, down to the fourth, a cry at the octave, and home.
    const song = [[0, 1], [0.7, 1.498], [1.25, 1.335], [1.8, 2.2], [2.1, 2], [3.1, 1]];
    const vowel = v.filter('bandpass', 420, 1.8, g);
    path(vowel.frequency, t, [[0, 260], [0.8, 520], [1.3, 330], [1.9, 760], [3.1, 240]]);
    for (const [type, mult, level] of [['sawtooth', 1, 0.9], ['sawtooth', 2, 0.8]]) {
      const o = v.osc(type, base, t, t + 3.25, v.amp(level, vowel));
      path(o.frequency, t, song.map(([at, x]) => [at, base * mult * x]));
      wobble(v, o.detune, 4.2, 26, t, t + 3.2);
    }
    const body = v.osc('triangle', base, t, t + 3.25, v.amp(0.42, g));
    path(body.frequency, t, song.map(([at, x]) => [at, base * x]));
    const swell = v.amp(0);
    swell.gain.setValueAtTime(0, t);
    swell.gain.linearRampToValueAtTime(0.24, t + 1.1);
    swell.gain.exponentialRampToValueAtTime(0.0004, t + 3);
    const sub = v.osc('sine', base * 0.75, t, t + 3.05, swell);
    path(sub.frequency, t, [[0, base * 0.75], [1.1, base], [3, base * 0.5]]);
    duck(0.62, 1.6, 1.2);
  };

  // A spray of tiny coins landing on scale notes, dense first and then thinning out.
  const coinShower = (t, count, span, peak, at) => {
    const sprays = [-0.45, 0, 0.45].map((pan) => voice(bus.sfx, { pan, wet: 0.22 }));
    for (let i = 0; i < count; i += 1) {
      const start = t + span * (i / count) ** 1.35 + random() * 0.03;
      const midi = slotToMidi(9 + Math.floor(random() * 8), at);
      const g = peak * trim(midi) * (1 - 0.6 * (i / count)) * jitter(0.3);
      const v = sprays[i % 3];
      tone(v, 'triangle', hz(midi), start, g, 0.001, 0.11 + 0.1 * random());
      tone(v, 'sine', Math.min(8200, hz(midi) * 2.76), start, g * 0.3, 0.001, 0.05);
    }
  };

  const chaChing = (v, t, peak, at, notes) => {
    hit(v, 'clunk', t, peak * 1.3, 1);
    notes.forEach((rel, i) => {
      const midi = TONIC + at.key + rel;
      bell(v, midi, t + 0.085 + i * 0.022, peak * 0.62, 0.6);
      tone(v, 'sine', Math.min(7800, hz(midi) * 2.76), t + 0.085 + i * 0.022, peak * 0.1, 0.001, 0.16);
    });
  };

  const levelUp = (level = 1) => {
    const t = cue('levelUp', 0.1);
    if (t < 0) return;
    const L = clamp(Math.floor(level) || 0, 0, 7);
    const lever = voice(bus.sfx, {});
    hit(lever, 'clunk', t, 0.5, 1.15);
    // Leverage lifts the whole tune, and a red candle drops it back (see landRed). The flourish waits
    // for the next grid step so that it lands together with the new key. A level far from the
    // current one is only a flourish: the tune keeps its key.
    const start = deck ? setLev(L > lev && L <= lev + 2 ? L : lev) : t + 0.05;
    const at = harmonyAt(start);
    const v = voice(bus.sfx, { wet: 0.22 });
    const count = 5 + L;
    const pace = stepLength() * 0.5;
    const first = L < 4 ? 2 : 0;
    for (let i = 0; i < count; i += 1) bell(v, slotToMidi(first + i, at), start + i * pace, 0.32, 0.24);
    const top = start + count * pace;
    // Slot machine trill on two chord notes, over the full chord.
    const trill = 6 + L * 2;
    const [low, , high] = at.chord.tones;
    for (let i = 0; i < trill; i += 1) {
      tone(v, 'triangle', hz(TONIC + at.key + 12 + (i % 2 ? low : high)), top + i * 0.036, 0.17 * (1 - (0.6 * i) / trill), 0.002, 0.07);
    }
    for (const rel of at.chord.tones) bell(v, TONIC + at.key + rel, top, 0.2, 0.65 + 0.06 * L);
    if (L >= 2) hit(v, 'crash', top, 0.12 + 0.02 * L);
    if (L >= 3) at.chord.tones.forEach((rel) => brass(v, TONIC + at.key + rel - 12, top, 0.2 + 0.04 * L, 0.06));
    if (L >= 4) coinShower(top + 0.05, L * 3, 0.5, 0.2, at);
    duck(0.55, top - t + 0.1, 0.4);
  };

  const milestone = () => {
    const t = cue('milestone', 0.1);
    if (t < 0) return;
    const at = harmonyAt(t);
    const v = voice(bus.sfx, { gain: jitter(0.04), wet: 0.18, pan: -0.12 });
    chaChing(v, t, 0.72, at, [at.chord.tones[1] + 12, at.chord.tones[2] + 12]);
    duck(0.72, 0.12, 0.35);
  };

  const sell = (good = true) => {
    const t = cue('sell', 0.2);
    if (t < 0) return;
    const at = harmonyAt(t);
    const v = voice(bus.sfx, { wet: 0.24 });
    if (!good) {
      // Barely worth the paperwork: one flat ching, five coins, a shrug.
      chaChing(v, t, 0.42, at, [at.chord.tones[0] + 12]);
      coinShower(t + 0.2, 5, 0.45, 0.24, at);
      brass(v, TONIC + at.key + at.chord.tones[0] - 12, t + 0.5, 0.3, 0.17, { bright: 0.5, fall: -260 });
      duck(0.5, 0.5, 0.6);
      return;
    }
    hit(v, 'thump', t + 0.08, 0.6, 0.85);
    chaChing(v, t, 0.46, at, [...at.chord.tones.map((rel) => rel + 12), at.chord.tones[0] + 24]);
    at.chord.tones.forEach((rel) => brass(v, TONIC + at.key + rel - 12, t + 0.1, 0.34, 0.075, { bright: 1.2 }));
    hit(v, 'crash', t + 0.09, 0.16, 1.1);
    coinShower(t + 0.17, 42, 1.25, 0.34, at);
    duck(0.3, 0.7, 0.7);
  };

  const liquidated = () => {
    const t = cue('liquidated', 0.5);
    if (t < 0) return;
    stopMusic('rekt');
    const v = voice(bus.sfx, { wet: 0.12 });
    hit(v, 'splash', t, 0.95, 0.95);
    // Sad trombone, down in half steps to the tonic. The last one gives up.
    const low = TONIC + (key > 4 ? key - 12 : key);
    const horn = voice(bus.sfx, { wet: 0.12, long: true });
    [[0.46, 3, 0.17], [0.68, 2, 0.17], [0.9, 1, 0.17]].forEach(([at, rel, len]) => {
      brass(horn, low + rel, t + at, len, 0.25, { bright: 0.75, from: -120, fall: -40 });
    });
    brass(horn, low, t + 1.12, 0.59, 0.27, { bright: 0.7, from: -140, fall: -190, shake: 75, shakeRate: 6 });
  };

  const godPump = () => {
    const t = cue('godPump', 0.5);
    if (t < 0) return;
    const at = { chord: CHORDS.F, key: key > 5 ? key - 12 : key };
    const base = TONIC + at.key;
    const up = 2;
    const v = voice(bus.sfx, { wet: 0.16, long: true });
    // Riser: noise, two climbing saws, and slot ticks that come faster and faster.
    const air = v.amp(0);
    air.gain.setValueAtTime(0.006, t);
    air.gain.exponentialRampToValueAtTime(0.26, t + up);
    air.gain.linearRampToValueAtTime(0, t + up + 0.03);
    const bp = v.filter('bandpass', 400, 1.3, air);
    path(bp.frequency, t, [[0, 400], [up, 5200]]);
    v.play('white', t, { to: bp, until: t + up + 0.05, loop: true });
    const pull = v.amp(0);
    pull.gain.setValueAtTime(0.02, t);
    pull.gain.exponentialRampToValueAtTime(0.2, t + up);
    pull.gain.linearRampToValueAtTime(0, t + up + 0.02);
    const lp = v.filter('lowpass', 500, 2, pull);
    path(lp.frequency, t, [[0, 420], [up, 3200]]);
    for (const [rel, cents] of [[-9, -7], [-2, 7]]) {
      const o = v.osc('sawtooth', hz(base + rel), t, t + up + 0.04, lp);
      path(o.frequency, t, [[0, hz(base + rel)], [up, hz(base + rel + 24)]]);
      o.detune.value = cents;
    }
    let tickAt = 0.1;
    for (let i = 0; tickAt < up - 0.03; i += 1) {
      const k = tickAt / up;
      tone(v, 'triangle', hz(slotToMidi(Math.min(13, Math.floor(i * 0.5)), at)), t + tickAt, 0.08 + 0.09 * k, 0.001, 0.09);
      tickAt += 0.17 - 0.125 * k;
    }
    // Fanfare for the one who sold too early. It ends on a laughing shake.
    const top = t + up + 0.03;
    const horn = voice(bus.sfx, { wet: 0.2, long: true });
    hit(horn, 'thump', top, 0.7, 0.8);
    hit(horn, 'crash', top, 0.2);
    [[0, 10, 0.08], [0.12, 10, 0.08], [0.24, 15, 0.16], [0.46, 18, 0.06], [0.54, 19, 0.13], [0.72, 15, 0.09]].forEach(([dt, rel, len]) => {
      brass(horn, base + rel, top + dt, len, 0.2, { bright: 1.25 });
      brass(horn, base + rel - (rel === 18 ? 1 : 0) - 12, top + dt, len, 0.1);
    });
    brass(horn, base + 19, top + 0.86, 0.6, 0.21, { bright: 1.3, shake: 150, shakeRate: 8.5, fall: -120 });
    brass(horn, base + 15, top + 0.86, 0.6, 0.12, { shake: 150, shakeRate: 8.5, fall: -120 });
  };

  const godDump = () => {
    const t = cue('godDump', 0.5);
    if (t < 0) return;
    const base = TONIC + (key > 5 ? key - 12 : key);
    const v = voice(bus.sfx, { wet: 0.18, long: true });
    hit(v, 'crash', t, 0.4, 0.8);
    hit(v, 'splash', t, 0.75, 0.75);
    hit(v, 'thump', t, 0.55, 0.7);
    const sub = tone(v, 'sine', 60, t, 0.5, 0.005, 1.1);
    path(sub.frequency, t, [[0, 150], [0.12, 72], [1.1, 34]]);
    // The price falling down the stairs.
    for (let i = 0; i < 9; i += 1) {
      tone(v, 'triangle', hz(slotToMidi(9 - i, { chord: CHORDS.Dm, key: base - TONIC })), t + 0.1 + i * 0.075, 0.16, 0.002, 0.12);
    }
    const smug = voice(bus.sfx, { wet: 0.12, long: true });
    ha(smug, base - 5, t + 1.12, 0.08, 0.62);
    ha(smug, base - 5, t + 1.3, 0.08, 0.56);
    ha(smug, base, t + 1.5, 0.3, 0.62, -260);
  };

  // `delay` is the time between flash and bang. Thunder lives on the air bus, under everything else.
  const thunder = (strike) => {
    const t = cue('thunder', 0.25);
    if (t < 0) return;
    const { power = 1, delay = 0 } = strike || {};
    const near = ramp(Number(power) || 0.8, 0.65, 1.1);
    const at = t + clamp(Number(delay) || 0, 0, 4);
    const pan = (random() * 2 - 1) * 0.45;
    rumble = (rumble + 1 + Math.floor(random() * 2)) % 3; // never the same roll twice in a row
    const v = voice(bus.air, { pan: pan * 0.5, long: true });
    const lp = v.filter('lowpass', 420 + 780 * near, 0.5);
    v.play(`thunder${rumble}`, at, { rate: 0.85 + 0.27 * random(), to: v.amp(0.46 + 0.06 * near, lp) });
    if (near < 0.35) return;
    const c = voice(bus.air, { pan, wet: 0.2, long: true });
    c.play('crack', at, { rate: jitter(0.12), to: c.amp(0.12 + 0.22 * near) });
  };

  // He made it. Boots in the dust, a drum roll, a brass band in F major, a slide whistle that
  // keeps everybody waiting, the chord, and a tuba that has the last word.
  const moon = () => {
    const t = cue('moon', 1);
    if (t < 0) return;
    stopMusic('sold');
    const at = { chord: CHORDS.F, key };
    const base = TONIC + key;
    const v = voice(bus.sfx, { wet: 0.22, long: true });
    const horn = voice(bus.sfx, { wet: 0.24, long: true });
    hit(v, 'thump', t, 0.7, 0.6);
    hit(v, 'puff', t + 0.03, 0.3, 0.45);
    for (let i = 0; i < 13; i += 1) hit(v, 'tom', t + 0.16 + i * 0.045, 0.07 + 0.026 * i, 1.3);
    for (let i = 0; i < 10; i += 1) bell(v, slotToMidi(i, at), t + 0.16 + i * 0.058, 0.1 + 0.012 * i, 0.35);

    const top = t + 0.78;
    const u = 0.13;
    const band = (when, len, notes, bass, peak = 0.17) => {
      const start = top + when * u;
      notes.forEach((rel, i) => brass(horn, base + rel, start, len * u, peak * (i ? 0.5 : 1), { bright: i ? 0.9 : 1.25 }));
      brass(horn, base + bass, start, len * u, peak * 0.75, { bright: 0.6 });
      kazoo(horn, base + notes[0], start, len * u, 0.1);
    };
    band(0, 0.6, [10, 7], -9);
    band(1, 0.6, [10, 7], -9);
    band(2, 0.6, [10, 7], -9);
    band(3, 2.6, [15, 10, 7], -9);
    band(6, 0.6, [12, 8], -4);
    band(7, 2.6, [15, 12, 8], -4);
    band(10, 0.6, [14, 10], -2);
    band(11, 2.7, [17, 14, 10], -14);
    for (const [when, level] of [[3, 0.55], [7, 0.55], [11, 0.6]]) hit(v, 'thump', top + when * u, level, 0.8);
    hit(v, 'crash', top + 3 * u, 0.14);
    hit(v, 'crash', top + 11 * u, 0.12, 1.1);

    // Wait for it.
    const slide = top + 14.2 * u;
    const g = v.amp(0);
    hold(g.gain, slide, 0.2, 0.03, 0.44, 0.05);
    const whistleUp = v.osc('sine', hz(base + 10), slide, slide + 0.52, g);
    path(whistleUp.frequency, slide, [[0, hz(base + 10)], [0.46, hz(base + 27)]]);
    wobble(v, whistleUp.detune, 9, 45, slide, slide + 0.5);

    // The G#-A nudge of the tune, now as the biggest chord in the game.
    const end = top + 18.4 * u;
    brass(horn, base + 18, end, 0.07, 0.16, { bright: 1.2 });
    const last = end + 0.1;
    [[19, 0.19], [15, 0.12], [10, 0.1], [7, 0.09]].forEach(([rel, peak], i) => {
      brass(horn, base + rel, last, 1.05, peak, { bright: i ? 1 : 1.3, shake: 60, shakeRate: 6.5 });
    });
    brass(horn, base - 9, last, 1.05, 0.13, { bright: 0.7 });
    [3, 10, 15].forEach((rel, i) => aah(horn, base + rel, last, 1.15, 0.2 - 0.03 * i));
    hit(v, 'thump', last, 0.75, 0.65);
    hit(v, 'crash', last, 0.26, 0.92);
    tone(v, 'sine', hz(base - 21), last, 0.3, 0.005, 0.9);
    for (let i = 0; i < 8; i += 1) bell(v, slotToMidi(6 + i, at), last + 0.05 + i * 0.05, 0.13, 0.5);
    coinShower(last + 0.12, 26, 1, 0.26, at);

    const button = last + 1.42;
    brass(horn, base - 21, button, 0.13, 0.3, { bright: 0.55, from: 60, fall: -150 });
    bell(v, base + 27, button + 0.26, 0.2, 0.7);
    duck(0.2, button - t, 0.6);
  };

  const buy = () => {
    const t = cue('buy', 0.15);
    if (t < 0) return;
    const at = deck ? harmonyAt(t) : { chord: CHORDS.F, key: 0 };
    const [a, b, c] = at.chord.tones;
    const v = voice(bus.sfx, { gain: jitter(0.04), wet: 0.18 });
    chaChing(v, t, 0.56, at, [b + 12, c + 12]);
    // Ta-da: two short horns and three bells going up.
    [[0.26, 0.06], [0.37, 0.2]].forEach(([dt, len], i) => {
      brass(v, TONIC + at.key + (i ? c : b), t + dt, len, 0.13, { bright: 1.2 });
      brass(v, TONIC + at.key + (i ? b : a), t + dt, len, 0.08);
    });
    [a, b, c].forEach((rel, i) => bell(v, TONIC + at.key + rel + 12, t + 0.37 + i * 0.06, 0.2, 0.45));
    coinShower(t + 0.42, 9, 0.4, 0.22, at);
    duck(0.6, 0.45, 0.4);
  };

  // An empty till or a missed exit: a thud and "nuh-uhh", the second note rubbing against its neighbour.
  // No reverb: there is nothing to celebrate.
  const denied = () => {
    const t = cue('denied', 0.12);
    if (t < 0) return;
    const v = voice(bus.sfx, { gain: jitter(0.04) });
    hit(v, 'clunk', t, 0.34, 0.72);
    [[0.04, [-9], 0.05], [0.14, [-10, -9], 0.14]].forEach(([dt, chord, len]) => {
      const g = v.amp(0);
      hold(g.gain, t + dt, 0.13, 0.003, len, 0.025);
      const lp = v.filter('lowpass', 1500, 2, g);
      for (const rel of chord) {
        const f = hz(TONIC + key + rel);
        v.osc('square', f, t + dt, t + dt + len + 0.04, v.amp(0.5, lp));
        v.osc('triangle', f, t + dt, t + dt + len + 0.04, lp).detune.value = 8;
      }
    });
  };

  // Mom, the landlord, the bank: the same phone for all of them. It buzzes when the card on the screen
  // shakes (0.38 and 1.58 s, see call() in hud.js) and keeps time with the band. Nobody answers.
  const ring = () => {
    const t = cue('ring', 0.3);
    if (t < 0) return;
    hangUp();
    const v = voice(bus.sfx, { pan: 0.3, wet: 0.05 });
    phone = v;
    for (const at of [0.38, 1.58]) hit(v, 'buzz', t + at, 0.5, jitter(0.03));

    const speaker = v.filter('bandpass', 1700, 0.55);
    const step = stepLength();
    const unit = step * 0.5 * Math.floor(0.3 / step);
    let bar = t + 0.1;
    if (deck) {
      let s = deck.step;
      for (bar = deck.next; bar < t + 0.1 || s % 2; bar += step) s += 1; // the next eighth note
    }
    for (const notes of JINGLE) {
      for (const [when, slot, len] of notes) {
        const start = bar + when * unit;
        const at = harmonyAhead(start);
        const midi = slotToMidi(slot, at);
        const peak = 0.34 * trim(midi);
        const d = len * unit * 1.25;
        tone(v, 'square', hz(midi), start, peak, 0.002, d, speaker);
        tone(v, 'triangle', hz(midi), start, peak * 1.2, 0.002, d, speaker);
        tone(v, 'square', hz(slotToMidi(slot - 2, at)), start, peak * 0.45, 0.002, d * 0.8, speaker);
      }
      bar += Math.ceil((8 * unit + 0.12) / (2 * step)) * 2 * step;
    }
    duck(0.6, 1, 0.4);

    // Missed. Then they write.
    const sad = harmonyAhead(t + 2.8);
    [[0, 8, 0.13], [0.13, 5, 0.4]].forEach(([dt, slot, d], i) => {
      const f = hz(slotToMidi(slot, sad));
      const o = tone(v, 'triangle', f, t + 2.8 + dt, 0.62, 0.004, d, speaker);
      tone(v, 'square', f, t + 2.8 + dt, 0.14, 0.004, d * 0.7, speaker);
      if (i) path(o.frequency, t + 2.8 + dt, [[0, f], [0.08, f], [d, f * 0.82]]);
    });
    const late = harmonyAhead(t + 3.1);
    [[0.32, 10, 0.18], [0.4, 12, 0.5]].forEach(([dt, slot, d]) => bell(v, slotToMidi(slot, late), t + 2.8 + dt, 0.42, d));
  };

  // Lands on a note that fits both the chord and landGreen(n), which plays at the same time.
  const bark = (n = 0) => {
    const t = cue('bark', 0.06);
    if (t < 0) return;
    const v = voice(bus.sfx, { gain: jitter(0.05), wet: 0.12, pan: -0.08 });
    if (!n) {
      barks = 0;
      woof(v, slotToMidi(1, harmonyAt(t)), t, 1.15, { len: 0.12, mouth: 0.9, rough: 0.9 });
      return;
    }
    const start = t + 0.035; // he lands first, then the dog has an opinion
    const at = harmonyAt(start);
    const dog = BARKS[barks % BARKS.length];
    barks += 1;
    const off = (((dog.slot - Math.floor(n)) % 5) + 5) % 5;
    const midi = slotToMidi(dog.slot + (off === 1 || off === 4 ? 1 : 0), at);
    if (dog.len < 0.2) { woof(v, midi, start, 1, dog); return; }
    woof(v, midi - 7, start, 0.8, { ...dog, len: 0.04 });
    woof(v, midi, start + 0.11, trim(midi) / trim(80), dog);
  };

  const powerCut = () => {
    const t = cue('powerCut', 0.5);
    if (t < 0) return;
    const v = voice(bus.sfx, {});
    hit(v, 'clunk', t, 0.42, 0.55); // the fuse
    if (!deck) return;
    const on = t + CUT.dark / tempoGoal; // the game's clock runs faster with the tempo
    if (power) { power.on = on; return; }

    const off = t + CUT.run;
    const { bend: { offset }, dim: { gain }, lid: { frequency }, layers } = deck;
    for (const param of [offset, gain, frequency]) param.cancelScheduledValues(t);
    deck.tape = t;
    deck.halt = off;
    offset.setValueCurveAtTime(TAPE, t, CUT.run);
    offset.setValueAtTime(0, off + 0.05);
    gain.setTargetAtTime(0, t + 0.24, 0.045);
    gain.setValueAtTime(0, off + 0.02);
    gain.setTargetAtTime(CUT.level, off + 0.08, 0.16);
    frequency.setValueAtTime(18000, t);
    frequency.exponentialRampToValueAtTime(CUT.lid, off);
    for (const name of Object.keys(LAYERS)) if (name !== 'bass') layers[name].gain.setTargetAtTime(0, off - 0.03, 0.01);

    const fire = voice(bus.air, { gain: 0, long: true });
    fire.out.gain.setTargetAtTime(1, t + 0.2, 0.2);
    fire.play('crackle', t + 0.1, { to: fire.amp(0.21), loop: true, until: 1e7 });
    power = { on, fire };
  };

  // Calls close together queue up and climb, so three missions in one run make one little ladder.
  const mission = () => {
    const t = cue('mission', 0);
    if (t < 0 || missions.next - t > 1.2) return;
    missions.count = t - missions.next < 1.5 ? Math.min(2, missions.count + 1) : 0;
    const start = Math.max(t, missions.next);
    missions.next = start + 0.46;
    const at = deck ? harmonyAt(start) : { chord: CHORDS.F, key };
    const v = voice(bus.sfx, { gain: jitter(0.04), wet: 0.26, pan: 0.1 * (missions.count - 1) });
    const slots = [[6, 7, 8], [7, 8, 11], [8, 11, 13]][missions.count];
    hit(v, 'thump', start, 0.4, 1.25); // the rubber stamp
    slots.forEach((slot, i) => bell(v, slotToMidi(slot, at), start + 0.02 + i * 0.075, i === 2 ? 0.5 : 0.4, i === 2 ? 0.6 : 0.22));
    tone(v, 'triangle', hz(slotToMidi(slots[2] - 5, at)), start + 0.17, 0.26, 0.004, 0.4);
    if (missions.count === 2) coinShower(start + 0.22, 8, 0.35, 0.2, at);
    duck(0.72, 0.2, 0.35);
  };

  const ui = () => {
    const t = cue('ui', 0.03);
    if (t < 0) return;
    const v = voice(bus.sfx, { gain: jitter(0.06) });
    path(tone(v, 'sine', 700, t, 0.3, 0.001, 0.07).frequency, t, [[0, 980], [0.03, 640]]);
    hit(v, 'snap', t, 0.07, 1.4);
  };

  // ---------------- wiring

  // Sound must never be able to stop the game.
  const guard = (fn) => (...args) => {
    try { fn(...args); } catch (e) { console.warn('audio', e); }
  };
  const safe = (fn) => {
    const run = guard(fn);
    return (...args) => { if (bus && unlocked) run(...args); };
  };

  if (offline) {
    ctx = context;
    bakeFor(Infinity);
    build();
  } else prepare();

  return {
    unlock: guard(unlock),
    setMuted: guard(setMuted),
    get muted() { return muted; },
    setIntensity: guard(setIntensity),
    setTempo,
    setZone: guard(setZone), // remembered when called before unlock()
    startMusic: safe(startMusic),
    stopMusic: safe(stopMusic),
    jump: safe(jump),
    double: safe(double),
    landGreen: safe(landGreen),
    landRed: safe(landRed),
    perfect: safe(perfect),
    coin: safe(coin),
    gem: safe(gem),
    flip: safe(flip),
    rug: safe(rug),
    whale: safe(whale),
    levelUp: safe(levelUp),
    milestone: safe(milestone),
    margin: safe(margin),
    sell: safe(sell),
    liquidated: safe(liquidated),
    godPump: safe(godPump),
    godDump: safe(godDump),
    ui: safe(ui),
    thunder: safe(thunder),
    moon: safe(moon),
    buy: safe(buy),
    denied: safe(denied),
    mission: safe(mission),
    ring: safe(ring),
    bark: safe(bark),
    powerCut: safe(powerCut),
    // For dev/audio.html and dev/audio_check.mjs only.
    lab: {
      tick,
      harmony: () => { const { chord, key: k } = harmonyAt(ctx.currentTime); return { scale: chord.scale, tones: chord.tones, root: chord.root, key: k }; },
      stats: () => ({ live, decks: decks.length, dark: Boolean(power), ringing: Boolean(phone), state: ctx?.state, bar: deck ? deck.bar % SONGS[deck.song].chords.length : -1, step: deck?.step, next: deck?.next, tempo, key, zone, song: deck?.song }),
      bakery: () => ({ left: pending.length, slices: bakery.slices, longest: bakery.longest }),
      tap: () => bus?.mute,
    },
  };
};

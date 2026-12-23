// Sounds only this game needs: the strain of the thread, the murmur of the crowd, the "hm?", eyelids and falling people.
export const createSfx = () => {
  let ctx = null; let out = null; let strain = null; let crowd = null; let muted = false; let screams = 0;

  const noise = () => {
    const b = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate); const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i += 1) d[i] = Math.random() * 2 - 1;
    const s = ctx.createBufferSource(); s.buffer = b; s.loop = true; s.start(); return s;
  };
  const gain = (v, to) => { const g = ctx.createGain(); g.gain.value = v; g.connect(to); return g; };
  const band = (type, f, q, to) => { const n = ctx.createBiquadFilter(); n.type = type; n.frequency.value = f; n.Q.value = q; n.connect(to); return n; };

  const unlock = () => {
    if (ctx) { ctx.resume(); return; }
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    ctx = new Ctx(); out = gain(muted ? 0 : 0.8, ctx.destination);
    const g = gain(0, out); const f = band('lowpass', 700, 4, g);
    const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = 90; o.connect(f); o.start();
    const o2 = ctx.createOscillator(); o2.type = 'sawtooth'; o2.frequency.value = 90; o2.connect(gain(0.25, f)); o2.start();
    strain = { g, f, o, o2 };
    const cg = gain(0, out); const a = band('bandpass', 420, 3, cg); const b = band('bandpass', 900, 4, cg); const n = noise(); n.connect(a); n.connect(b);
    crowd = { g: cg, a, b };
  };

  const blip = (freq, to, len, level, type = 'sine', wait = 0) => {
    if (!ctx) return;
    const t = ctx.currentTime + wait; const g = gain(0, out); const o = ctx.createOscillator();
    o.type = type; o.frequency.setValueAtTime(freq, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + len);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(level, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0008, t + len);
    o.connect(g); o.start(t); o.stop(t + len + 0.05); o.onended = () => g.disconnect();
  };
  const NOTES = [0, 2, 4, 7, 9];

  return {
    unlock,
    setMuted: (m) => { muted = m; if (out) out.gain.setTargetAtTime(m ? 0 : 0.8, ctx.currentTime, 0.02); },
    update: ({ p, v, crowd: n, hold, shut }) => {
      if (!ctx) return;
      const t = ctx.currentTime; const pull = Math.min(1, Math.abs(v) * 5) * (hold ? 1 : 0);
      strain.o.frequency.setTargetAtTime(80 * 2 ** (p * 2.2), t, 0.03); strain.o2.frequency.setTargetAtTime(80.6 * 2 ** (p * 2.2), t, 0.03);
      strain.f.frequency.setTargetAtTime(300 + 1400 * pull, t, 0.05); strain.g.gain.setTargetAtTime(0.10 * pull, t, 0.05);
      const mood = Math.max(-1, Math.min(1, v * 6));
      crowd.a.frequency.setTargetAtTime(420 + 160 * mood, t, 0.12); crowd.b.frequency.setTargetAtTime(900 + 420 * mood, t, 0.12);
      // With your eyes shut you hear them better.
      crowd.g.gain.setTargetAtTime(Math.min(1, n / 90) * (0.035 + 0.06 * Math.abs(mood) + (shut ? 0.05 : 0)) * (0.4 + p), t, 0.1);
    },
    join: (n) => blip(330 * 2 ** ((NOTES[n % 5] + 12 * (Math.floor(n / 5) % 2)) / 12), 660, 0.09, 0.045),
    tell: () => { blip(300, 470, 0.16, 0.16, 'triangle'); blip(360, 620, 0.22, 0.16, 'triangle', 0.17); },
    look: () => { blip(880, 870, 0.5, 0.07, 'sawtooth'); blip(932, 925, 0.5, 0.06, 'sawtooth'); },
    lid: (open) => blip(open ? 90 : 150, open ? 160 : 55, 0.12, 0.3),
    chute: () => blip(500, 900, 0.12, 0.05),
    scream: (amount) => {
      const k = Math.min(14, 2 + Math.floor(amount / 7)); screams += 1;
      for (let i = 0; i < k; i += 1) { const f = 420 + Math.random() * 620; blip(f, f * 0.32, 0.9 + Math.random() * 0.6, 0.035, i % 3 ? 'triangle' : 'sawtooth', 0.35 + Math.random() * 0.35); }
    },
    thud: (n) => { blip(170 + (n % 7) * 12, 50, 0.13, 0.10); blip(520 * 2 ** (Math.min(n, 60) / 40), 1040 * 2 ** (Math.min(n, 60) / 40), 0.10, 0.035); },
    gull: (n = 3) => { for (let i = 0; i < n; i += 1) { blip(1500, 820, 0.2, 0.07, 'sawtooth', i * 0.24); blip(1120, 640, 0.2, 0.06, 'square', i * 0.24); } },
    heli: (near) => blip(95, 42, 0.07, 0.07 + 0.11 * near, 'square'),
    count: (n) => { blip(n ? 330 : 880, n ? 325 : 870, 0.16, 0.16, 'square'); },
    dark: () => { blip(420, 40, 0.9, 0.16, 'sawtooth'); blip(2600, 300, 0.25, 0.05); },
    news: () => { [0, 0.11, 0.22, 0.33].forEach((w) => blip(988, 980, 0.07, 0.10, 'square', w)); },
    dog: () => { blip(320, 170, 0.12, 0.2, 'sawtooth', 0.1); blip(300, 160, 0.14, 0.2, 'sawtooth', 0.34); },
    rich: () => { [523, 659, 784, 1047, 1319].forEach((f, i) => blip(f, f, 0.24, 0.07, 'triangle', i * 0.06)); },
    enough: () => { [784, 988, 1175].forEach((f, i) => blip(f, f * 1.005, 0.2, 0.08, 'triangle', i * 0.07)); },
    drop: () => { blip(900, 90, 0.6, 0.09); },
    splash: () => { blip(150, 34, 0.5, 0.4); blip(900, 180, 0.3, 0.07, 'triangle'); },
    pick: () => { blip(440, 880, 0.12, 0.12, 'triangle'); blip(660, 1320, 0.14, 0.09, 'triangle', 0.07); },
    pop: () => blip(260, 520, 0.09, 0.08),
    brave: () => { blip(110, 440, 0.5, 0.16, 'sawtooth'); blip(220, 880, 0.5, 0.10, 'sawtooth', 0.04); },
    boom: () => { blip(120, 28, 0.7, 0.5); blip(70, 24, 1.1, 0.4, 'triangle'); },
  };
};

import * as THREE from 'three';
import { PAL } from './palette.js';
import { loadModel } from './models.js';

// Chart candlesticks that are real wax candles, plus their flames, rugs, coins and gems.
// Green candles burn, red ones are blown out: an ember and a thread of smoke. That tells them apart without colour.
//
// One parametric wax surface (top, lip, wall, bottom, lower wick) is instanced for every candle.
// Its vertices are laid out in the vertex shader from per-instance data, so a body can change height,
// width, colour and softness each frame while the lip and the drips keep their real size. Drips are
// baked once into a height/gradient texture array: 4 variants x (green, red).

const WICK_Z = -0.85;
// Only the start candle is this wide. Its wick stands near the left end, so the flame never covers the hero.
const WIDE = 6;
const WICK_LEFT = 0.2; // share of the width
const DEPTH = 3.2;
const HERO_Z = 0.35;
const TEX_W = 640;
const TEX_H = 192;
const DRIP_SPAN = 2.4; // units of wall covered by the drip texture
// Outline of a nominal 3.0 x 3.2 body: straight sides, then a small corner arc.
const NOM_RC = 0.24;
const LONG = [3 - 2 * NOM_RC, DEPTH - 2 * NOM_RC, 3 - 2 * NOM_RC, DEPTH - 2 * NOM_RC];
const ARC = NOM_RC * Math.PI / 2;
const PERIM = 2 * (LONG[0] + LONG[1]) + 4 * ARC;
// Body shape as [green, red]: rounding of the top edge and of the corners. Small, so a body reads as a chart bar.
const EDGE = [0.1, 0.17];
const CORNER = [0.2, 0.28];
const EDGE_MELT = 0.08;
const FOOT = 0.11;
const LINE = 0.062; // radius of the chart line above and below a body
const VARIANTS = 4;
const MAX = 30;
const MAX_NEAR = 5;
const MAX_QUADS = 128;
const MAX_COINS = 56;
const MAX_GEMS = 4;
const MAX_DROPS = 40;
const MAX_RUGS = 5;
const MAX_DOGS = 8;
const GOD_HEIGHT = 72;
const GOD_SCALE = 2.6;
const DUCK_REACH = 0.9;
const EMBER = 0.4; // how much an ember lights its own wax, a flame being 1
const LAMP = 4.6; // candlelight on the hero in a power cut, comparable to the sun's 3.1
const RISE_TIME = 0.85;

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smooth = (a, b, v) => { const k = clamp((v - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); };
const lerp = (a, b, k) => a + (b - a) * k;
// Drips keep their size on tall bodies and get shorter on low ones.
const dripScale = (wall, melt) => clamp(wall / 2.5, 0.42, 1.1) * (1 + 0.5 * melt);
const damp = (a, b, rate, dt) => lerp(a, b, 1 - Math.exp(-rate * dt));
const outBack = (k) => { const s = 1.5; const p = k - 1; return 1 + (s + 1) * p * p * p + s * p * p; };
const hash = (n) => { const s = Math.sin(n * 127.1 + 11.7) * 43758.5453; return s - Math.floor(s); };
const makeRng = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let r = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
  return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
};

// ---------------------------------------------------------------- baked textures

const makeDrips = (rng, red) => {
  const list = [];
  const n = red ? 17 : 12;
  for (let i = 0; i < n; i += 1) {
    const long = rng() < (red ? 0.62 : 0.3);
    const bulb = red ? lerp(0.13, 0.2, rng()) : lerp(0.1, 0.145, rng());
    const len = red ? (long ? lerp(1.0, 1.95, rng()) : lerp(0.4, 0.8, rng()))
      : (long ? lerp(0.75, 1.3, rng()) : lerp(0.38, 0.6, rng()));
    list.push({
      at: null,
      x: ((i + 0.5 + (rng() - 0.5) * 0.75) / n) * PERIM,
      len, bulb,
      r0: bulb * lerp(1.35, 1.8, rng()),
      r1: bulb * lerp(0.55, 0.72, rng()),
      bend: (rng() - 0.5) * 0.14,
      thick: (red ? 0.15 : 0.11) * lerp(0.85, 1.2, rng()),
    });
  }
  return list;
};

const MAX_DRIPS = 17;
const RUNS = 9;
// Pass 1: height and crease occlusion of one drip layer. The loops run to uCount and uRunCount because
// a constant bound makes Windows unroll them, which takes far longer to compile.
const DRIP_FIELD = `
  uniform vec4 dA[${MAX_DRIPS}]; // x, length, bulb, top radius
  uniform vec4 dB[${MAX_DRIPS}]; // stem radius, bend, thickness
  uniform vec3 uRuns[${RUNS}]; // frequency, phase, amplitude
  uniform int uCount, uRunCount; uniform float uRed, uPhase;
  const vec2 SIZE = vec2(${TEX_W}.0, ${TEX_H}.0);
  const float PERIM = ${PERIM.toFixed(2)}, SPAN = ${DRIP_SPAN.toFixed(2)}, TAU = 6.283185307;
  float ease(float a, float b, float v){ float k = clamp((v - a) / (b - a), 0.0, 1.0); return k * k * (3.0 - 2.0 * k); }
  float smin(float a, float b, float k){ float h = max(k - abs(a - b), 0.0) / k; return min(a, b) - h * h * k * 0.25; }
  void main(){
    vec2 t = floor(gl_FragCoord.xy);
    float x = (t.x + 0.5) / SIZE.x * PERIM, y = (t.y + 0.5) / SIZE.y * SPAN, a = x / PERIM * TAU;
    float sd = y - (mix(0.3, 0.4, uRed) + 0.045 * sin(a * 5.0 + uPhase) + 0.03 * sin(a * 11.0 + uPhase * 2.0));
    float thick = mix(0.06, 0.085, uRed), bump = 0.0;
    for (int i = 0; i < uCount; i++) {
      vec4 p = dA[i], q = dB[i];
      float dx = x - p.x;
      dx -= PERIM * step(PERIM * 0.5, dx) - PERIM * step(PERIM * 0.5, -dx);
      if (abs(dx) > 0.7 || y > p.y + 0.6) continue;
      float k = clamp(y / p.y, 0.0, 1.0);
      dx -= q.y * sin(k * 2.6);
      float stem = length(vec2(dx, max(y - p.y, 0.0))) - mix(p.w, q.x, ease(0.0, 0.55, k));
      float by = (y - p.y + p.z * 0.4) * 0.82, d2 = dx * dx + by * by;
      float one = smin(stem, sqrt(d2) - p.z, 0.12);
      thick = max(thick, mix(thick, q.z * mix(0.7, 1.0, k), ease(0.16, -0.08, one)));
      bump = max(bump, p.z * 0.55 * exp(-d2 / (p.z * p.z * 0.55)));
      sd = smin(sd, one, mix(0.14, 0.2, uRed));
    }
    // Faint old runs: vertical streaks that carry on below the texture because v clamps.
    float runs = 0.0;
    for (int i = 0; i < uRunCount; i++) runs += uRuns[i].z * sin(t.x / SIZE.x * TAU * uRuns[i].x + uRuns[i].y);
    float c = 1.0 - clamp(-sd / mix(0.12, 0.16, uRed), 0.0, 1.0);
    float cover = c < 1.0 ? pow(max(1.0 - c * c, 1e-6), 0.8) : 0.0;
    gl_FragColor = vec4((thick + bump) * cover * ease(0.0, 0.16, y) + runs * (1.0 - cover) * ease(0.1, 0.5, y),
      mix(0.3, 1.0, sd > 0.0 ? ease(0.0, 0.24, sd) : ease(0.0, 0.055, -sd)), 0.0, 1.0);
  }`;
// Pass 2, the final texel: height, dh/du, dh/dv (per unit), occlusion. The outline wraps round.
const DRIP_SLOPE = `
  uniform highp sampler2D uField;
  const ivec2 N = ivec2(${TEX_W}, ${TEX_H});
  float at(int x, int y){ return texelFetch(uField, ivec2((x + N.x) % N.x, clamp(y, 0, N.y - 1)), 0).x; }
  void main(){
    ivec2 t = ivec2(gl_FragCoord.xy);
    vec2 here = texelFetch(uField, t, 0).xy;
    vec2 slope = vec2(at(t.x + 1, t.y) - at(t.x - 1, t.y), at(t.x, t.y + 1) - at(t.x, t.y - 1));
    gl_FragColor = vec4(here.x, clamp(slope * vec2(N) / vec2(${PERIM.toFixed(2)}, ${DRIP_SPAN.toFixed(2)}) * 0.5, -1.7, 1.7), here.y);
  }`;

// Drawn by the GPU: the same loops in JavaScript froze the page for 400 ms. compile() only starts the
// shader compiler; calling draw() later, after other set-up work, lets the driver finish in parallel.
const bakeDrips = (renderer) => {
  const layers = Array.from({ length: VARIANTS * 2 }, (_, layer) => {
    const red = layer % 2;
    const rng = makeRng(911 + layer * 77);
    const list = makeDrips(rng, red === 1);
    const phase = rng() * 6.28;
    const runs = Array.from({ length: RUNS }, () => {
      const freq = 2 + Math.floor(rng() * 26);
      return new THREE.Vector3(freq, rng() * 6.28, (0.3 + rng()) / (1 + freq * 0.12) * (red ? 0.0075 : 0.0055));
    });
    return { red, list, phase, runs };
  });
  const target = new THREE.WebGLArrayRenderTarget(TEX_W, TEX_H, layers.length, {
    type: THREE.HalfFloatType, depthBuffer: false, wrapS: THREE.RepeatWrapping,
    minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, anisotropy: 2,
  });
  const vectors = () => Array.from({ length: MAX_DRIPS }, () => new THREE.Vector4());
  const u = {
    dA: { value: vectors() }, dB: { value: vectors() }, uRuns: { value: layers[0].runs }, uRunCount: { value: RUNS },
    uCount: { value: 0 }, uRed: { value: 0 }, uPhase: { value: 0 }, uField: { value: null },
  };
  const camera = new THREE.Camera();
  let passes = null;
  const compile = () => {
    const quad = new THREE.PlaneGeometry(2, 2);
    passes = [DRIP_FIELD, DRIP_SLOPE].map((fragmentShader) => {
      const mesh = new THREE.Mesh(quad, new THREE.ShaderMaterial({
        uniforms: u, fragmentShader, depthTest: false, depthWrite: false,
        vertexShader: 'void main(){ gl_Position = vec4(position.xy, 0.0, 1.0); }',
      }));
      mesh.frustumCulled = false;
      renderer.compile(mesh, camera);
      return mesh;
    });
  };
  const draw = () => {
    const field = new THREE.WebGLRenderTarget(TEX_W, TEX_H, {
      type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter,
    });
    const before = renderer.getRenderTarget();
    layers.forEach(({ red, list, phase, runs }, layer) => {
      list.forEach((p, i) => {
        u.dA.value[i].set(p.x, p.len, p.bulb, p.r0);
        u.dB.value[i].set(p.r1, p.bend, p.thick, 0);
      });
      u.uRuns.value = runs; u.uCount.value = list.length; u.uRed.value = red; u.uPhase.value = phase;
      u.uField.value = null;
      renderer.setRenderTarget(field);
      renderer.render(passes[0], camera);
      u.uField.value = field.texture;
      target.texture.generateMipmaps = layer === layers.length - 1;
      renderer.setRenderTarget(target, layer);
      renderer.render(passes[1], camera);
    });
    renderer.setRenderTarget(before);
    u.uField.value = null;
    field.dispose();
    passes[0].geometry.dispose();
    passes.forEach((mesh) => mesh.material.dispose());
    passes = null;
  };
  compile();
  // Render targets come back empty after a lost context (phones do that in the background).
  renderer.domElement.addEventListener('webglcontextrestored', () => { compile(); draw(); });
  return { tex: target.texture, drips: layers.map((l) => l.list), draw };
};

// Tileable: r = soft clouds, g = speckle, b = medium mottling.
const bakeNoise = () => {
  const N = 256;
  const rng = makeRng(5);
  const lattice = (n) => { const a = new Float32Array(n * n); for (let i = 0; i < a.length; i += 1) a[i] = rng(); return a; };
  const sample = (a, n, x, y) => {
    const xi = Math.floor(x); const yi = Math.floor(y);
    const fx = smooth(0, 1, x - xi); const fy = smooth(0, 1, y - yi);
    const at = (i, j) => a[((j + n) % n) * n + ((i + n) % n)];
    return lerp(lerp(at(xi, yi), at(xi + 1, yi), fx), lerp(at(xi, yi + 1), at(xi + 1, yi + 1), fx), fy);
  };
  const [a4, a9, a20, a44] = [lattice(4), lattice(9), lattice(20), lattice(44)];
  const data = new Uint8Array(N * N * 4);
  for (let j = 0; j < N; j += 1) for (let i = 0; i < N; i += 1) {
    const x = i / N; const y = j / N;
    const soft = 0.6 * sample(a4, 4, x * 4, y * 4) + 0.4 * sample(a9, 9, x * 9, y * 9);
    const mid = 0.6 * sample(a20, 20, x * 20, y * 20) + 0.4 * sample(a44, 44, x * 44, y * 44);
    const q = (j * N + i) * 4;
    data[q] = soft * 255; data[q + 1] = 110 + rng() * 60; data[q + 2] = mid * 255; data[q + 3] = 255;
  }
  // Sparse soft specks, like pigment and dust caught in the wax.
  for (let k = 0; k < 420; k += 1) {
    const cx = Math.floor(rng() * N); const cy = Math.floor(rng() * N); const v = rng() < 0.6 ? 255 : 0;
    for (let dy = -1; dy <= 1; dy += 1) for (let dx = -1; dx <= 1; dx += 1) {
      const q = (((cy + dy + N) % N) * N + ((cx + dx + N) % N)) * 4 + 1;
      data[q] = lerp(data[q], v, dx || dy ? 0.35 : 0.9);
    }
  }
  const tex = new THREE.DataTexture(data, N, N);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
};

// ---------------------------------------------------------------- wax geometry

// Outline samples of a rounded square, counted per side: front, right, back, left, corner.
const outline = ([front, right, back, left, corner]) => {
  const pts = [];
  const sides = [
    { n: front, a: [-1, 1], b: [1, 1], rot: Math.PI / 2 },
    { n: right, a: [1, 1], b: [1, -1], rot: 0 },
    { n: back, a: [1, -1], b: [-1, -1], rot: -Math.PI / 2 },
    { n: left, a: [-1, -1], b: [-1, 1], rot: Math.PI },
  ];
  let s = 0;
  sides.forEach((side, i) => {
    for (let k = 0; k < side.n; k += 1) {
      const f = k / side.n;
      pts.push({ q: [lerp(side.a[0], side.b[0], f), lerp(side.a[1], side.b[1], f)],
        n: [Math.cos(side.rot), Math.sin(side.rot)], u: (s + f * LONG[i]) / PERIM });
    }
    s += LONG[i];
    for (let k = 0; k < corner; k += 1) {
      const f = k / corner;
      const a = side.rot - f * Math.PI / 2;
      pts.push({ q: side.b, n: [Math.cos(a), Math.sin(a)], u: (s + f * ARC) / PERIM });
    }
    s += ARC;
  });
  pts.push({ ...pts[0], u: 1 });
  return pts;
};

// Outline position for a distance along the nominal outline: core corner factor and outward normal.
const outlineAt = (x) => {
  const ends = [[-1, 1], [1, 1], [1, -1], [-1, -1], [-1, 1]];
  let rest = x;
  for (let i = 0; i < 4; i += 1) {
    const rot = Math.PI / 2 * (1 - i);
    if (rest < LONG[i]) { const f = rest / LONG[i]; return { qx: lerp(ends[i][0], ends[i + 1][0], f), qz: lerp(ends[i][1], ends[i + 1][1], f), nx: Math.cos(rot), nz: Math.sin(rot) }; }
    rest -= LONG[i];
    if (rest < ARC) { const a = rot - rest / ARC * Math.PI / 2; return { qx: ends[i + 1][0], qz: ends[i + 1][1], nx: Math.cos(a), nz: Math.sin(a) }; }
    rest -= ARC;
  }
  return { qx: -1, qz: 1, nx: 0, nz: 1 };
};

const DZ = 2.2; // units of wall that carry dense rows for the drips
const makeRows = (rings, lip, wall, lower) => {
  const rows = [];
  const add = (s, th = 0, d = 0, tl = 0, b = 0, r = 0, rod = 0) => rows.push([s, th, d, tl, b, r, rod]);
  for (let i = 0; i < rings; i += 1) add(lerp(0.02, 1, Math.pow(i / (rings - 1), 0.92)));
  for (let i = 1; i <= lip; i += 1) add(1, i / lip);
  for (let i = 1; i <= wall; i += 1) add(1, 1, DZ * Math.pow(i / wall, 1.12));
  for (let i = 1; i <= lower; i += 1) add(1, 1, DZ, i / lower);
  add(1, 1, DZ, 1, 0.5); add(1, 1, DZ, 1, 1);
  add(1, 1, DZ, 1, 1, 0.45); add(1, 1, DZ, 1, 1, 0.85); add(1, 1, DZ, 1, 1, 1);
  add(1, 1, DZ, 1, 1, 1, 1);
  return rows;
};

const waxGeometry = (counts, rows, stepU, keepRow) => {
  const pts = outline(counts);
  const cols = pts.length;
  const total = cols * rows.length;
  const pos = new Float32Array(total * 3);
  const nor = new Float32Array(total * 3);
  const rowA = new Float32Array(total * 4);
  const rowB = new Float32Array(total * 3);
  rows.forEach((row, j) => pts.forEach((p, i) => {
    const q = j * cols + i;
    pos.set([p.q[0], p.q[1], p.u], q * 3);
    nor.set([p.n[0], 0, p.n[1]], q * 3);
    rowA.set(row.slice(0, 4), q * 4);
    rowB.set(row.slice(4), q * 3);
  }));
  const index = [];
  const quads = (is, js) => {
    // Narrow column bands keep neighbours in the GPU vertex cache; full rows would shade twice.
    for (let band = 0; band < is.length - 1; band += 10) for (let j = 0; j < js.length - 1; j += 1) {
      for (let i = band; i < Math.min(band + 10, is.length - 1); i += 1) {
        const a = js[j] * cols + is[i]; const b = js[j] * cols + is[i + 1];
        const c = js[j + 1] * cols + is[i]; const d = js[j + 1] * cols + is[i + 1];
        index.push(a, c, b, b, c, d);
      }
    }
  };
  const all = (n) => Array.from({ length: n }, (_, i) => i);
  quads(all(cols), all(rows.length));
  const main = index.length;
  const thinCols = all(cols).filter((i) => i % stepU === 0 || i === cols - 1);
  quads(thinCols, all(rows.length).filter((j) => keepRow(rows[j], j)));
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('aRow', new THREE.BufferAttribute(rowA, 4));
  g.setAttribute('aRow2', new THREE.BufferAttribute(rowB, 3));
  g.setIndex(index);
  g.setDrawRange(0, main);
  g.userData = { main, shadow: index.length - main };
  return g;
};

// The same vertices carry a coarse index range that only the shadow pass draws.
const useShadowRange = (mesh) => {
  const g = mesh.geometry;
  mesh.onBeforeShadow = () => g.setDrawRange(g.userData.main, g.userData.shadow);
  mesh.onAfterShadow = () => g.setDrawRange(0, g.userData.main);
};

const STRIDE = 16;
const instanceBuffer = (n) => {
  const buf = new THREE.InstancedInterleavedBuffer(new Float32Array(n * STRIDE), STRIDE, 1);
  buf.setUsage(THREE.DynamicDrawUsage);
  return buf;
};
const bindInstances = (g, buf) => {
  ['iPos', 'iSt', 'iFx', 'iEx'].forEach((name, i) => g.setAttribute(name, new THREE.InterleavedBufferAttribute(buf, 4, i * 4)));
  g.instanceCount = 0;
};

// ---------------------------------------------------------------- wax shader

// iPos: x, top, length, width.  iSt: red, variant, pump, melt.
// iFx: ring 0..1 (or -1), flame light, hero x (local), alarm.  iEx: scale, lower wick length, god, dog.
const INSTANCE_GLSL = `
  attribute vec4 iPos; attribute vec4 iSt; attribute vec4 iFx; attribute vec4 iEx;`;

// Dogs turn their face to the camera. The pivot lies on the hero's path, so the edges he lands on stay put.
const TURN_GLSL = `
  uniform float uTurn;
  vec2 turned(vec2 v, float dog){ float a = uTurn * dog, c = cos(a), s = sin(a); return vec2(c * v.x - s * v.y, s * v.x + c * v.y); }`;
const SAFE_GLSL = `
  float powp(float x, float p){ return pow(max(x, 1e-4), p); }
  // A vector that collapses returns the fallback instead of NaN.
  vec3 unit(vec3 v, vec3 fallback){ float l = dot(v, v); return l > 1e-8 ? v * inversesqrt(l) : fallback; }`;

const SHAPE_GLSL = `
  vec2 wickAt(vec2 hb){ return vec2(hb.x > ${(WIDE / 2).toFixed(1)} ? hb.x * ${(-2 * WICK_LEFT).toFixed(2)} : 0.0, ${WICK_Z.toFixed(2)}); }
  float edgeDist(vec2 p, vec2 hb, float rc){
    vec2 q = abs(p) - hb + rc; return rc - length(max(q, 0.0)) - min(max(q.x, q.y), 0.0);
  }
  // Height of the top surface relative to the walkable level: melt pool, raised lip, slumped
  // shoulders on red, and goo that closes around the hero's feet while it melts.
  float topH(vec2 p, vec2 hb, float rc, float red, float melt, float hx, float seed){
    float e = edgeDist(p, hb, rc) + 0.07 * sin(p.x * 2.7 + seed) * sin(p.y * 2.3 - seed * 1.3);
    float w = sin(p.x * 1.9 + seed * 2.1) * sin(p.y * 1.7 + seed * 3.7) * 0.5 + 0.5;
    float rp = length(p - wickAt(hb)) + (w - 0.5) * 0.16;
    float y = max(-0.12 * smoothstep(0.92, 0.55, rp), -0.075);
    y += 0.035 * smoothstep(0.1, 0.0, abs(rp - 0.93)) * (1.0 - red * 0.4);
    y += mix(0.055, 0.03, red) * smoothstep(0.75, 0.2, e) * (0.15 + 1.1 * w);
    y -= red * (0.02 + 0.1 * w) * smoothstep(0.5, 0.05, e);
    vec2 hp = p - vec2(hx, ${HERO_Z.toFixed(2)});
    float dh = length(hp * vec2(1.0, 1.15));
    y += melt * (0.17 * smoothstep(0.28, 0.62, dh) * smoothstep(1.5, 0.7, dh)
      + 0.02 * sin(dh * 9.0) * smoothstep(1.6, 0.4, dh));
    y -= melt * (0.1 + 0.32 * w) * smoothstep(0.8, 0.0, e);
    return y;
  }`;

// Candles that stand only a little out of the sea melt into it: a wide lumpy foot and drips that reach the surface.
const FOOT_GLSL = `
  uniform float uSea;
  float footing(float outOfSea, float S){ return smoothstep(3.0, 1.8, outOfSea) * step(S, 1.5); }`;

const WAX_VERTEX = `
  attribute vec4 aRow; attribute vec3 aRow2;
  ${INSTANCE_GLSL}
  uniform mediump sampler2DArray uWax; uniform float uLod;
  varying vec4 vAraw; varying vec4 vB; varying vec4 vLenRaw;
  flat varying vec4 vF0; flat varying vec4 vF1; flat varying vec4 vF2; flat varying vec4 vF3;
  ${SAFE_GLSL}
  ${TURN_GLSL}
  ${FOOT_GLSL}
  ${SHAPE_GLSL}
  float swell(float u, float k, float red, float melt, float seed){
    float a = u * 6.2831853;
    float lump = sin(a * 2.0 + seed * 1.7 + k * 2.0) * 0.5 + sin(a * 3.0 - seed * 2.3 - k * 3.1) * 0.5;
    float b = lump * mix(0.008, 0.018, red);
    b += red * 0.025 * smoothstep(0.35, 1.0, k);
    b += melt * 0.17 * exp(-k * 3.0) * (0.75 + 0.25 * lump);
    return b;
  }
  void waxVertex(out vec3 P, out vec3 N){
    float red = iSt.x, seed = iSt.y, pump = iSt.z, melt = iSt.w, S = iEx.x;
    float len = max(iPos.z / S, 0.35);
    vec2 hb = vec2(iPos.w * 0.5 / S, ${(DEPTH / 2).toFixed(2)});
    float rr = mix(${EDGE.join()}, red) + ${EDGE_MELT} * melt;
    float rc = mix(mix(${CORNER.join()}, red), 0.38, iEx.w); // dogs are softer, and the collar was sculpted for that corner
    float rb = ${FOOT};
    vec2 q = position.xy, n = normal.xz;
    // Real arc length, so wide bodies repeat the drip pattern instead of stretching it.
    float arcU = position.z * ${PERIM.toFixed(2)}, extra = hb.x * 2.0 - 3.0, around = ${PERIM.toFixed(2)} + 2.0 * extra;
    arcU += extra * (clamp(arcU / ${LONG[0].toFixed(3)}, 0.0, 1.0) + clamp((arcU - ${(PERIM / 2).toFixed(3)}) / ${LONG[0].toFixed(3)}, 0.0, 1.0));
    float u = arcU / around * max(1.0, floor(around / ${PERIM.toFixed(2)} + 0.5));
    float s = aRow.x, th = aRow.y, ang = th * 1.5707963;
    float W = max(len - rr - rb, 0.05);
    float dz = min(${DZ.toFixed(2)}, W);
    float dw = aRow.z / ${DZ.toFixed(2)} * dz + aRow.w * (W - dz);
    float k = dw / W;
    float outOfSea = clamp((iPos.y - uSea) / S, 0.0, 50.0), footed = footing(outOfSea, S);
    float stretch = max(clamp(W / 2.5, 0.42, 1.1), footed * clamp(outOfSea * 0.9, 0.6, 1.3)) * (1.0 + 0.5 * melt);
    float v = (ang * rr + dw) / (stretch * ${DRIP_SPAN.toFixed(2)});
    float h = textureLod(uWax, vec3(u, v, seed * 2.0 + step(0.5, red)), uLod).x;
    if (red > 0.0 && red < 1.0) h = mix(textureLod(uWax, vec3(u, v, seed * 2.0), uLod).x, textureLod(uWax, vec3(u, v, seed * 2.0 + 1.0), uLod).x, red);
    h *= (1.0 + 0.25 * melt) * (1.0 - 0.35 * iEx.w);

    vec2 lip = q * (hb - rc) + n * (rc - rr);
    vec2 wick = wickAt(hb);
    // On the wide start candle the rows stay close to the wick, where the pool needs them.
    if (wick.x < 0.0) s = mix(s * min(1.0, 1.7 / length(lip - wick)), 1.0, smoothstep(0.6, 1.0, s));
    vec2 xz = mix(wick, lip, s);
    float yTop = topH(xz, hb, rc, red, melt, iFx.z, seed);
    float sw = swell(u, k, red, melt, seed);
    float ringY = iFx.x * (len + 0.8);
    float hoop = iFx.x < 0.0 ? 0.0 : exp(-(dw + rr - ringY) * (dw + rr - ringY) / 0.176) * (1.0 - iFx.x);
    // A dog bulges like a cushion when he lands on it.
    float dog = iEx.w, belly = dog * (0.05 + 0.3 * max(pump, 0.0)) * sin(3.1416 * clamp(k * 0.85 + 0.1, 0.0, 1.0));
    float outward = (sw + 0.15 * hoop + 0.05 * pump + belly) * th + h + rr * sin(ang);
    float above = outOfSea - dw - rr * (1.0 - cos(ang));
    float lobes = sin(u * 31.4159 + seed * 2.0) * 0.5 + sin(u * 56.5487 - seed * 1.9) * 0.5;
    float foot = footed * exp(-4.0 * max(above, 0.0)) * (0.3 + 0.17 * lobes) * th;
    outward += foot;
    #ifdef WAX_HULL
    outward -= 0.05 * th;
    #endif
    float bAng = aRow2.x * 1.5707963;
    outward -= rb * (1.0 - cos(bAng));
    vec2 body = xz + n * outward;
    float hang = red * 0.1 * min(1.0, len * 0.3) * smoothstep(0.35, 1.0, sin(u * 62.8 + seed * 2.0)) * (0.55 + 0.45 * sin(u * 31.4 + seed));
    float y = yTop * (1.0 - k) - rr * (1.0 - cos(ang)) - dw - rb * sin(bAng) - max(hang, 0.0) * aRow2.x * (1.0 - aRow2.y);
    // The lower half of the chart line, straight below the burning wick.
    body = mix(body, wick + n * ${LINE}, aRow2.y);
    y -= 0.14 * aRow2.y * aRow2.y * aRow2.y * aRow2.y + aRow2.z * iEx.y / S;

    N = vec3(n.x * sin(ang), cos(ang), n.y * sin(ang));
    float e = 0.02;
    float du = (swell(u + e, k, red, melt, seed) - sw) / (e * ${PERIM.toFixed(2)});
    float dk = (swell(u, k + e, red, melt, seed) - sw) / (e * W);
    N += th * (-vec3(n.y, 0.0, -n.x) * du + vec3(0.0, 1.0, 0.0) * dk);
    N.y += 4.0 * foot * step(0.0, above);
    N = mix(N, vec3(n.x * cos(bAng), -sin(bAng), n.y * cos(bAng)), step(0.01, aRow2.x));
    N = unit(mix(N, vec3(n.x, 0.0, n.y), max(aRow2.z, step(0.99, aRow2.y))), vec3(0.0, 1.0, 0.0));

    vec2 spot = body * S;
    if (dog > 0.0) {
      spot = turned(spot - vec2(0.0, ${HERO_Z}), dog) + vec2(0.0, ${HERO_Z});
      N.xz = turned(N.xz, dog);
    }
    P = vec3(iPos.x + spot.x, iPos.y + y * S, spot.y);
    vAraw = vec4(body.x, -y, body.y, 1.0 - th);
    vB = vec4(u, v, n);
    vLenRaw = vec4(len, aRow2.x, smoothstep(0.9, 1.0, aRow2.y), outOfSea);
    vF0 = iSt; vF1 = iFx; vF2 = vec4(hb, rc, S); vF3 = iEx;
  }`;

const WAX_FRAGMENT = `
  uniform mediump sampler2DArray uWax; uniform sampler2D uNoise; uniform float uTime, uDark;
  uniform vec3 uGreen, uGreenDeep, uGreenGlow, uRed, uRedDeep, uRedGlow, uGold;
  varying vec4 vAraw; varying vec4 vB; varying vec4 vLenRaw;
  flat varying vec4 vF0; flat varying vec4 vF1; flat varying vec4 vF2; flat varying vec4 vF3;
  ${SAFE_GLSL}
  ${TURN_GLSL}
  ${FOOT_GLSL}
  ${SHAPE_GLSL}
  vec3 waxGrad; vec3 waxScatter; float waxThin; float waxPool; float waxGold; vec3 waxHot;`;

// Runs in place of <color_fragment>: colour, light inside the wax, and the drip gradient.
const WAX_COLOR = `
  // MSAA extrapolates varyings past the triangle, without limit on the long thin lower wick, so
  // exp(-depth) could reach infinity there. Bring them back into range once, here.
  vec4 vA = vec4(clamp(vAraw.x, -40.0, 40.0), clamp(vAraw.y, -0.6, 90.0), clamp(vAraw.z, -40.0, 40.0), clamp(vAraw.w, 0.0, 1.0));
  vec3 vLen = vec3(max(vLenRaw.x, 0.35), clamp(vLenRaw.yz, 0.0, 1.0));
  float outOfSea = clamp(vLenRaw.w, 0.0, 50.0);
  float soak = footing(outOfSea, vF2.w) * (1.0 - vA.w) * exp(-2.6 * clamp(outOfSea - vA.y, 0.0, 20.0));
  float red = vF0.x, melt = vF0.w, depth = vA.y, god = vF3.z;
  vec2 toWick = vA.xz - wickAt(vF2.xy);
  float wall = 1.0 - vA.w;
  vec2 duv = vB.xy;
  float giant = step(1.5, vF2.w), shaft = 1.0;
  // Below its lip the giant candle has beads of wax running down the shaft.
  if (giant * step(3.2, depth) > 0.5) {
    float run = depth - uTime * 2.4, tier = floor(run / 2.9);
    duv = vec2(vB.x + tier * 0.37, (run - tier * 2.9) / ${DRIP_SPAN.toFixed(2)});
    shaft = smoothstep(0.17, 0.42, duv.y);
  }
  // One fetch for a settled candle; the second layer is only read while it changes colour.
  vec2 dux = dFdx(duv), duy = dFdy(duv);
  vec4 wx = texture(uWax, vec3(duv, vF0.y * 2.0 + step(0.5, red)));
  if (red > 0.0 && red < 1.0) wx = mix(wx, textureGrad(uWax, vec3(duv, vF0.y * 2.0 + step(red, 0.4999)), dux, duy), 0.5 - abs(red - 0.5));
  wx = mix(vec4(0.0, 0.0, 0.0, 1.0), wx, step(0.001, duv.y) * shaft);
  vec2 nWall = vec2(vB.x * 3.0, depth * 0.27), nTop = vA.xz * 0.3;
  bool onTop = vA.w > 0.5;
  vec2 nx = onTop ? dFdx(nTop) : dFdx(nWall), ny = onTop ? dFdy(nTop) : dFdy(nWall);
  vec3 nz = textureGrad(uNoise, (onTop ? nTop : nWall) + vF0.y * 0.37, nx, ny).rgb;
  // A colour flip washes over the body from the top down instead of blending everywhere at once.
  float wash = smoothstep(0.0, 0.32, red * 1.5 - depth / max(vLen.x, 1.0) + (nz.r - 0.5) * 0.45);
  wash = mix(red, wash, step(0.001, red) * step(red, 0.999));
  float seam = wash * (1.0 - wash) * 4.0;
  vec3 cMain = mix(uGreen, uRed, wash), cDeep = mix(uGreenDeep, uRedDeep, wash), cGlow = mix(uGreenGlow, uRedGlow, wash);
  // Dog season: honey runs down over the old colour.
  float honey = smoothstep(0.0, 0.3, vF3.w * 1.45 - depth / max(vLen.x, 1.0) + (nz.r - 0.5) * 0.35) * step(0.01, vF3.w);
  honey = mix(honey, 1.0, step(0.999, vF3.w));
  cMain = mix(cMain, vec3(0.9, 0.405, 0.047), honey); cDeep = mix(cDeep, vec3(0.36, 0.115, 0.01), honey); cGlow = mix(cGlow, vec3(1.0, 0.62, 0.18), honey);
  // About to flip: amber heat creeps down from the flame, like a traffic light changing.
  float amber = smoothstep(0.0, 0.3, vF1.w * 1.45 - depth / max(vLen.x, 1.0) + (nz.r - 0.5) * 0.35) * step(0.01, vF1.w);
  cMain = mix(cMain, vec3(1.0, 0.185, 0.004), amber); cDeep = mix(cDeep, vec3(0.45, 0.065, 0.003), amber); cGlow = mix(cGlow, vec3(1.0, 0.36, 0.04), amber);
  float corner = smoothstep(0.0, 1.0, 2.0 * abs(vB.z * vB.w) / max(dot(vB.zw, vB.zw), 1e-3)) * wall;

  float drip = clamp(wx.x * 7.0, 0.0, 1.0);
  float lipBand = smoothstep(0.0, 0.5, wall) * smoothstep(0.75, 0.0, depth);
  float fromFlame = length(vec3(toWick.x, depth * 0.8, toWick.y));
  float inner = exp(-1.25 * fromFlame);
  // A very long body fades more slowly, so it stays one clear bar from top to bottom.
  float upper = exp(-mix(0.6, 0.66, wash) * depth * mix(min(1.0, 3.0 / vLen.x), 1.0, giant)) * mix(1.0, 0.7, smoothstep(0.7, 2.5, length(toWick)));
  float rp = length(toWick);
  waxPool = vA.w * smoothstep(0.86, 0.7, rp + (nz.r - 0.5) * 0.06);
  waxThin = clamp(0.7 * drip + 0.55 * lipBand + 0.4 * corner, 0.0, 1.0);

  float tone = clamp(0.17 + 0.58 * upper + 0.22 * drip + 0.12 * corner + 0.3 * soak + (nz.r - 0.5) * 0.45, 0.0, 1.0);
  vec3 wax = mix(cDeep * 0.5, cMain * 0.54, tone);
  wax *= 0.9 + 0.35 * (nz.g - 0.5) + 0.12 * (nz.b - 0.5);
  diffuseColor.rgb = wax * mix(0.55, 1.0, wx.w);

  // God candles wear their drips in gold.
  waxGold = god * (1.0 - wash) * smoothstep(0.03, 0.06, wx.x) * wall;
  diffuseColor.rgb = mix(diffuseColor.rgb, uGold, waxGold);

  float light = vF1.y;
  float cloud = 0.7 + 0.6 * nz.r;
  vec3 em = cMain * (0.03 + 0.5 * upper * upper * light * cloud);
  em += mix(cMain, cGlow, 0.45) * (0.8 * inner * light + 0.17 * waxThin * upper * light);
  em += mix(cMain, cGlow, 0.25) * 0.26 * exp(-2.4 * depth) * wall * light;
  vec3 fire = mix(vec3(1.0, 0.5, 0.12), vec3(1.0, 0.14, 0.03), wash);
  em += fire * (0.34 * exp(-2.3 * fromFlame) + 0.06 * waxPool) * light;
  em += cGlow * (0.07 * waxPool);
  em *= mix(0.62, 1.0, wx.w);
  em = mix(em, cMain * 0.34, vLen.z);
  em += mix(cMain, cGlow, 0.35) * 0.42 * soak; // the sea is hot: the foot glows and softens
  em += cMain * melt * (0.25 + 0.5 * drip) * upper;
  waxHot = mix(vec3(1.0, 0.62, 0.26), vec3(1.0, 0.2, 0.05) * 1.6, wash) * 0.5 * exp(-4.2 * fromFlame) * vA.w * min(light, 1.15);
  waxHot += cGlow * 0.3 * (1.0 - uDark) * soak * exp(-9.0 * abs(clamp(outOfSea - depth - 0.12, -5.0, 5.0)));
  if (vF1.x >= 0.0) {
    float d = clamp(depth - vF1.x * (vLen.x + 0.8), -20.0, 20.0), f = 1.0 - vF1.x;
    waxHot += cGlow * f * wall * wall * smoothstep(0.1, 0.4, depth) * (0.85 * exp(-d * d * 42.0) + 0.22 * exp(min(d, 0.0) * 1.8) * step(d, 0.0));
  }
  waxHot += vec3(1.0, 0.34, 0.04) * seam * 0.75;
  em += cMain * amber * 0.35 * upper;
  if (god > 0.0) {
    // Chevrons race up a green god candle and down a red one.
    float dir = 1.0 - 2.0 * wash;
    float across = abs(vB.z) > abs(vB.w) ? abs(vA.z) : abs(vA.x);
    float bands = smoothstep(0.45, 0.95, sin((depth - dir * across * 0.8) * mix(3.8, 1.9, giant) + dir * uTime * 8.0)) * (1.0 - 0.8 * corner);
    em += cMain * 0.2 * god;
    waxHot += (cMain * 0.45 + cGlow * 0.16) * bands * wall * god * (1.0 - waxGold);
    em += uGold * waxGold * 0.3;
  }
  if (uDark > 0.0) {
    // Power cut: the flame is the only light. It enters from above, gets caught in the wax and dies on the way down.
    float reach = clamp(vLen.x * 0.3, 0.6, 1.2);
    // Brightest in front of the wick, so the light seems to sit inside the body.
    float core = mix(0.62, 1.3, exp(-0.42 * dot(toWick, toWick) * (1.0 - vA.w) * 0.55));
    float sink = light * exp(-depth / reach) * core * (0.6 + 0.8 * nz.r);
    // Light that passed through a lot of wax keeps only its pure colour; a little wax lets warm light through.
    // Red barely shifts: orange belongs to the candles that are about to flip.
    vec3 warm = mix(mix(vec3(0.3, 1.0, 0.18), vec3(1.0, 0.115, 0.075), wash), mix(vec3(1.0, 0.36, 0.05), vec3(1.0, 0.33, 0.03), amber), max(amber, honey));
    vec3 lit = mix(cDeep * 0.6, cMain, smoothstep(0.02, 0.36, sink));
    lit = mix(lit, warm, 0.62 * smoothstep(0.4, 1.25, sink + 0.4 * waxThin));
    vec3 candle = lit * sink * (0.95 + 0.8 * waxThin) * wall;
    float pool = light / (1.0 + 0.75 * rp * rp);
    candle += (cMain * 0.7 + mix(cMain, vec3(1.0, 0.52, 0.14), mix(0.6, 0.3, wash)) * 0.75 * pool) * pool * vA.w;
    em = mix(em, candle * mix(0.42, 1.0, wx.w), uDark);
    waxHot += warm * lipBand * exp(-0.5 * dot(toWick, toWick) * 0.4) * 0.3 * light * uDark;
    waxHot *= 1.0 + 0.8 * uDark;
    diffuseColor.rgb *= 1.0 - 0.6 * uDark;
  }
  totalEmissiveRadiance = em;
  waxScatter = mix(cMain, cGlow, 0.3);
  waxGrad = wx.yzx;`;

const WAX_NORMAL = `
  float faceDirection = gl_FrontFacing ? 1.0 : -1.0;
  vec3 eye = unit(vViewPosition, vec3(0.0, 0.0, 1.0));
  vec3 oN = unit(vNormal, eye);
  vec3 baseN = oN;
  vec3 nonPerturbedNormal = vec3(0.0, 0.0, 1.0); // skip three's curvature roughness: it steps at mesh edges
  {
    vec3 wN = (vec4(oN, 0.0) * viewMatrix).xyz;
    if (vF3.w > 0.0) wN.xz = turned(wN.xz, -vF3.w); // drips and top are described in the candle's own frame
    vec3 T = vec3(vB.w, 0.0, -vB.z);
    vec3 B = vec3(vB.z, 0.0, vB.w) * wN.y - vec3(0.0, 1.0, 0.0) * length(wN.xz);
    wN -= (T * waxGrad.x + B * waxGrad.y);
    if (vA.w > 0.02) {
      const float E = 0.015;
      float h0 = topH(vA.xz, vF2.xy, vF2.z, red, melt, vF1.z, vF0.y);
      float hx = topH(vA.xz + vec2(E, 0.0), vF2.xy, vF2.z, red, melt, vF1.z, vF0.y);
      float hz = topH(vA.xz + vec2(0.0, E), vF2.xy, vF2.z, red, melt, vF1.z, vF0.y);
      wN -= vec3(hx - h0, 0.0, hz - h0) / E * vA.w * vA.w;
    }
    wN += ((nz.b - 0.5) * 0.06 * (T + B) + (nz.r - 0.5) * 0.16 * (T - B)) * (1.0 - waxPool);
    if (vF3.w > 0.0) wN.xz = turned(wN.xz, vF3.w);
    oN = unit((viewMatrix * vec4(wN, 0.0)).xyz, baseN);
    // Normals bent past the horizon would mirror whatever is behind the candle.
    oN = unit(oN + eye * max(0.12 - dot(oN, eye), 0.0), eye);
  }
  vec3 normal = oN;`;

// Light that enters the wax and leaks out again: wrapped diffuse and back-lit thin parts.
const WAX_LIGHTS = `
  #if NUM_DIR_LIGHTS > 0
  for (int i = 0; i < NUM_DIR_LIGHTS; i++) {
    vec3 L = directionalLights[i].direction;
    float nl = dot(normal, L);
    float wrap = pow2(saturate((nl + 0.55) / 1.55));
    float back = powp(dot(eye, -unit(L + normal * 0.45, L)), 3.0);
    reflectedLight.directDiffuse += directionalLights[i].color * waxScatter * diffuseColor.rgb
      * (0.16 * wrap + back * (0.12 + 0.5 * waxThin));
  }
  #endif
  {
    // The flame's own glint on the pool and the lip.
    vec3 fl = (viewMatrix * vec4(unit(vec3(-toWick.x, 0.75 + vA.y, -toWick.y), vec3(0.0, 1.0, 0.0)), 0.0)).xyz;
    float g = powp(min(dot(normal, unit(fl + eye, normal)), 1.0), mix(38.0, 220.0, waxPool));
    reflectedLight.directSpecular += vec3(1.0, 0.72, 0.38) * g * vF1.y * (0.25 + 1.1 * waxPool) * exp(-0.9 * rp);
    float fres = powp(1.0 - saturate(dot(baseN, eye)), 3.0);
    reflectedLight.directDiffuse += waxScatter * fres * 0.14 * (1.0 - vLen.y) * mix(1.0, exp(-depth), uDark);
    // In the dark the flames of both neighbours draw the edges of a body.
    if (uDark > 0.0) for (int i = 0; i < 2; i++) {
      vec3 to = vec3((i == 0 ? -4.8 : 4.8) - vA.x, 0.9 + depth, ${WICK_Z.toFixed(2)} - vA.z);
      float far = dot(to, to);
      vec3 L = (viewMatrix * vec4(to / sqrt(max(far, 1e-3)), 0.0)).xyz;
      float near = uDark * 9.0 / (4.0 + far) * exp(-0.35 * max(depth, 0.0));
      reflectedLight.directDiffuse += vec3(1.0, 0.62, 0.3) * waxScatter * cMain * saturate(dot(normal, L) * 0.8 + 0.2) * near * 0.45;
      reflectedLight.directSpecular += vec3(1.0, 0.66, 0.32) * powp(min(dot(normal, unit(L + eye, normal)), 1.0), 60.0) * near * 1.3;
    }
  }`;

const patchVertex = (shader, uniforms, pars, fn) => {
  Object.assign(shader.uniforms, uniforms);
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>\n${pars}`)
    .replace('#include <beginnormal_vertex>', `vec3 tP, tN; ${fn}(tP, tN); vec3 objectNormal = tN;`)
    .replace('#include <begin_vertex>', 'vec3 transformed = tP;');
};
// The depth shader has no normal stage, so position is computed where it is used.
const patchDepth = (shader, uniforms, pars, fn) => {
  Object.assign(shader.uniforms, uniforms);
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>\n${pars}`)
    .replace('#include <begin_vertex>', `vec3 tP, tN; ${fn}(tP, tN); vec3 transformed = tP;`);
};

const waxMaterials = (shared, lod) => {
  const uniforms = { ...shared, uLod: { value: lod } };
  const main = new THREE.MeshStandardMaterial({ roughness: 0.4, metalness: 0 });
  main.onBeforeCompile = (shader) => {
    patchVertex(shader, uniforms, WAX_VERTEX, 'waxVertex');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${WAX_FRAGMENT}`)
      .replace('#include <color_fragment>', WAX_COLOR)
      .replace('#include <roughnessmap_fragment>', `
        float roughnessFactor = mix(0.40, 0.24, wash) + (nz.r - 0.5) * 0.22 - 0.1 * drip - 0.12 * melt - 0.14 * soak;
        roughnessFactor = clamp(mix(roughnessFactor, 0.07, waxPool), 0.06, 1.0);`)
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = waxGold * 0.92;')
      .replace('#include <normal_fragment_begin>', WAX_NORMAL)
      .replace('#include <normal_fragment_maps>', '')
      // The hero's lamp is not for the wax: it has its own light inside.
      .replace('#include <lights_fragment_begin>', `${THREE.ShaderChunk.lights_fragment_begin.replaceAll('NUM_POINT_LIGHTS', '0')}\n${WAX_LIGHTS}`)
      // Haze may soften the row, not wash out its colours. The giant candle must stay vivid from far away.
      .replace('#include <fog_fragment>', THREE.ShaderChunk.fog_fragment.replace('mix( gl_FragColor.rgb, fogColor, fogFactor )', 'mix( gl_FragColor.rgb, fogColor, fogFactor * (1.0 - max(0.4, god * (0.4 + 0.45 * giant))) )'))
      // Hue-preserving shoulder: whatever the lights do, wax stays saturated and never blows out.
      // Only the heat (ring, seam, pool under the flame) is added on top.
      .replace('#include <opaque_fragment>', `
        vec3 bodyLight = totalDiffuse + totalEmissiveRadiance;
        float peak = max(bodyLight.r, max(bodyLight.g, bodyLight.b));
        float held = peak < 0.4 ? peak : 0.4 + 0.5 * (1.0 - exp(-(peak - 0.4) / 0.7));
        outgoingLight = bodyLight * held / max(peak, 1e-3) + totalSpecular + waxHot;
        #include <opaque_fragment>`)
      .replace('#include <aomap_fragment>', `
        float crease = mix(0.4, 1.0, wx.w) * (1.0 - 0.85 * vLen.y * (1.0 - vLen.z)) * (1.0 - 0.75 * smoothstep(0.55, 1.5, length(waxGrad.xy)) * wall);
        reflectedLight.indirectDiffuse *= mix(crease, 1.0, 0.3);
        // Highlights roll off so wax never blooms; only flames and hot rims may.
        crease = mix(crease, 1.0, 0.7 * waxGold);
        vec3 sp = reflectedLight.indirectSpecular * crease + reflectedLight.directSpecular * mix(crease, 1.0, 0.5);
        reflectedLight.indirectSpecular = 0.85 * sp / (1.0 + 1.1 * max(sp.r, max(sp.g, sp.b)));
        reflectedLight.directSpecular = vec3(0.0);`);
  };
  main.customProgramCacheKey = () => 'omc-wax';
  const depth = new THREE.MeshDepthMaterial();
  depth.onBeforeCompile = (shader) => patchDepth(shader, uniforms, `#define WAX_HULL\n${WAX_VERTEX}`, 'waxVertex');
  depth.customProgramCacheKey = () => 'omc-wax-depth';
  return { main, depth };
};

// ---------------------------------------------------------------- upper wick: dipped in wax, burnt at the tip

const WICK_LEN = 0.5;
const wickGeometry = () => {
  const radial = 12; const rows = 14;
  const pos = []; const nor = []; const uv = []; const idx = [];
  for (let j = 0; j <= rows; j += 1) {
    const k = j / rows;
    const lean = 0.16 * k * k;
    for (let i = 0; i <= radial; i += 1) {
      const a = (i / radial) * Math.PI * 2;
      // Three strands twisted round each other.
      const strand = Math.pow(Math.abs(Math.cos((a - k * 11) * 1.5)), 0.7);
      const r = (0.042 + 0.022 * strand) * (k > 0.93 ? 0.55 : 1) + 0.05 * Math.pow(1 - k, 8);
      pos.push(Math.cos(a) * r + lean, k, Math.sin(a) * r);
      nor.push(Math.cos(a) * (0.5 + strand * 0.5), 0.1, Math.sin(a) * (0.5 + strand * 0.5));
      uv.push(strand, k);
    }
  }
  for (let j = 0; j < rows; j += 1) for (let i = 0; i < radial; i += 1) {
    const a = j * (radial + 1) + i; const b = a + radial + 1;
    idx.push(a, b, a + 1, a + 1, b, b + 1);
  }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
};

const wickMaterial = (turn) => {
  const m = new THREE.MeshStandardMaterial({ color: 0x120c0a, roughness: 0.85 });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uTurn = turn;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${INSTANCE_GLSL}\n${TURN_GLSL}\nvarying vec4 vWick; varying float vLit;`)
      .replace('#include <begin_vertex>', `vec3 transformed = vec3(position.x, uv.y * iPos.z - 0.09, position.z) * iEx.x + vec3(iPos.x - (iPos.w > ${WIDE.toFixed(1)} * iEx.x ? iPos.w * ${WICK_LEFT.toFixed(2)} : 0.0), iPos.y, ${WICK_Z.toFixed(2)} * iEx.x);
        if (iEx.w > 0.0) transformed.xz += turned(vec2(0.0, ${WICK_Z - HERO_Z}), iEx.w) - vec2(0.0, ${WICK_Z - HERO_Z});
        vWick = vec4(uv.x, (1.0 - uv.y) * iPos.z, iSt.x, iEx.w); vLit = iFx.y; // y: distance from the tip`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec4 vWick; varying float vLit;')
      .replace('#include <emissivemap_fragment>', `
        diffuseColor.rgb *= 0.4 + vWick.x;
        float dipped = smoothstep(0.24, 0.36, vWick.y);
        vec3 coat = mix(mix(vec3(0.02, 0.5, 0.13), vec3(0.62, 0.015, 0.03), vWick.z), vec3(0.85, 0.36, 0.04), vWick.w);
        diffuseColor.rgb = mix(diffuseColor.rgb, coat, dipped);
        totalEmissiveRadiance += coat * dipped * 0.4 * vLit;
        float ember = smoothstep(0.19, 0.0, vWick.y);
        totalEmissiveRadiance += vec3(3.4, 0.75, 0.1) * ember * ember * (0.5 + 0.7 * vWick.x) * vLit;`);
  };
  m.customProgramCacheKey = () => 'omc-wick';
  return m;
};

// ---------------------------------------------------------------- flames, halos, glints (one draw call)

const QUAD = { flame: 0, glint: 1, halo: 2, beam: 3, smoke: 4, puff: 5 };
const quadMesh = (time, dark) => {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  const buf = new THREE.InstancedInterleavedBuffer(new Float32Array(MAX_QUADS * 12), 12, 1);
  buf.setUsage(THREE.DynamicDrawUsage);
  ['qPos', 'qShape', 'qTint'].forEach((name, i) => g.setAttribute(name, new THREE.InterleavedBufferAttribute(buf, 4, i * 4)));
  g.instanceCount = 0;
  const material = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {}]),
    fog: true, transparent: true, depthWrite: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    // qPos: xyz + kind.  qShape: width, height (half sizes), lean, seed.  qTint: rgb, power.
    vertexShader: `
      attribute vec4 qPos, qShape, qTint;
      varying vec2 vP; varying float vFog;
      flat varying vec4 vShape; flat varying vec4 vTint; flat varying float vKind;
      void main(){
        vP = position.xy; vShape = qShape; vTint = qTint; vKind = qPos.w;
        vec4 c = modelViewMatrix * vec4(qPos.xyz, 1.0);
        // Flames and beams stand upright in the world; glints and halos face the lens.
        vec3 up = (vKind < 0.5 || (vKind > 2.5 && vKind < 4.5)) ? normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz) : vec3(0.0, 1.0, 0.0);
        vec3 side = normalize(cross(up, vec3(0.0, 0.0, 1.0)) + vec3(1e-5, 0.0, 0.0));
        c.xyz += side * vP.x * qShape.x + up * vP.y * qShape.y;
        c.z += 0.12;
        vFog = -c.z;
        gl_Position = projectionMatrix * c;
      }`,
    fragmentShader: `
      uniform float uTime, uDark, fogDensity;
      varying vec2 vP; varying float vFog;
      flat varying vec4 vShape; flat varying vec4 vTint; flat varying float vKind;
      // A blown-out wick: the ember sits at (0, 0), the thread above it curls and widens. s: half size of the quad.
      vec4 smoke(vec2 p, vec2 s, float lean, float seed){
        float t = uTime + seed * 17.0, y = p.y / (2.0 * s.y - 0.5), up = clamp(y, 0.0, 1.0);
        float curl = (sin(up * 5.5 - t * 1.7) * 0.15 + sin(up * 12.0 - t * 2.9 + seed * 9.0) * 0.06) * smoothstep(0.0, 0.5, up) + lean * up * up * 0.5;
        float wide = 0.04 + 0.13 * up;
        float a = (p.x - curl) / wide, b = (p.x - curl - 0.17 * up * sin(up * 8.0 - t * 2.1 + 1.7)) / (wide * 0.75);
        float thread = (0.85 * exp(-a * a) + 0.6 * exp(-b * b)) * smoothstep(-0.01, 0.05, y) * pow(max(1.0 - up, 1e-4), 0.7);
        vec3 grey = mix(mix(vec3(0.5, 0.47, 0.5), vec3(0.75, 0.3, 0.16), exp(-7.0 * up)), vec3(0.34, 0.17, 0.09) + vec3(0.4, 0.09, 0.02) * exp(-5.0 * up), uDark);
        float d = dot(p, p);
        vec3 ember = vec3(4.2, 0.85, 0.12) * exp(-d * 170.0) + vec3(1.0, 0.16, 0.03) * (0.5 * exp(-d * 24.0) + 0.16 * exp(-d * 6.0));
        float alpha = clamp(thread * vTint.g, 0.0, 0.8);
        return vec4(grey * alpha + ember * vTint.a, alpha);
      }
      // The moment it goes out: vTint.a runs from 1 to 0.
      vec4 puff(vec2 p, float seed){
        float age = 1.0 - vTint.a, a = 0.0;
        for (int i = 0; i < 4; i++) {
          float k = float(i) * 1.7 + seed * 6.0; vec2 c = vec2(sin(k * 2.3), cos(k * 1.9) * 0.5 + age * 0.5 - 0.3) * (0.15 + 0.4 * age);
          float r = 0.2 + 0.32 * age; vec2 q = (p - c) / r; a = max(a, exp(-dot(q, q) * 1.6));
        }
        a *= 0.7 * vTint.a;
        return vec4(mix(vec3(0.55, 0.52, 0.55), vec3(0.3, 0.16, 0.1), uDark) * a, a);
      }
      // Teardrop: distance-like value, > 0 inside, for a flame from y = 0 to y = 1.
      float drop(vec2 p, float w, float h){
        float y = p.y / h;
        if (y < 0.0 || y > 1.0) return -1.0;
        float r = w * 2.05 * pow(max(y, 1e-4), 0.5) * pow(max(1.0 - y, 1e-4), 0.85);
        return 1.0 - abs(p.x) / max(r, 1e-3);
      }
      vec4 flame(vec2 p, float lean, float seed){
        float t = uTime + seed * 17.0;
        float y = clamp(p.y, 0.0, 1.3);
        p.x -= lean * y * y * 0.8;
        p.x -= (sin(t * 2.7) + sin(t * 4.3 + 1.0)) * (0.025 + 0.03 * uDark) * y + sin(y * 6.0 - t * 12.0) * 0.045 * y * y;
        float tall = 1.0 + 0.08 * uDark + 0.05 * sin(t * 9.0) + 0.04 * sin(t * 14.3 + seed);
        float a = drop(p + vec2(0.0, 0.05), 0.225, 1.04 * tall);
        float b = drop(p + vec2(0.0, 0.02), 0.15, 0.7 * tall);
        float c = drop(p + vec2(0.0, -0.05), 0.085, 0.42 * tall);
        float outer = smoothstep(0.0, 0.32, a), mid = smoothstep(0.0, 0.5, b), core = smoothstep(0.0, 0.6, c);
        float foot = smoothstep(0.22, 0.0, p.y);
        vec3 hot = mix(vec3(1.75, 0.42, 0.03), vec3(1.7, 0.2, 0.03), vTint.r);
        vec3 col = hot * mix(0.8, 1.2, y) * outer * (1.0 - 0.6 * foot);
        col = mix(col, vec3(2.3, 1.12, 0.14), mid);
        col = mix(col, vec3(2.9, 2.35, 1.25), core);
        col += vec3(0.05, 0.22, 0.75) * outer * foot * (1.0 - core);
        float d = length((p - vec2(0.0, 0.42)) * vec2(1.25, 0.9));
        vec3 halo = (mix(vec3(1.0, 0.46, 0.12), vTint.rgb, 0.25)) * (0.26 * exp(-3.2 * d) + 0.06 * exp(-1.4 * d));
        halo *= smoothstep(1.9, 0.9, d);
        return vec4(col * vTint.a + halo * vTint.a * (1.0 - outer), outer * mix(0.92, 0.45, foot));
      }
      void main(){
        vec4 o = vec4(0.0);
        float edge = smoothstep(1.0, 0.8, max(abs(vP.x), abs(vP.y)));
        if (vKind < 0.5) o = flame(vec2(vP.x * 1.45, vP.y * 1.45 + 0.75), vShape.z, vShape.w) * edge;
        else if (vKind < 1.5) {
          vec2 q = abs(vP);
          float star = 0.012 / (q.x * q.y * 14.0 + 0.012) * smoothstep(1.0, 0.0, length(vP));
          o.rgb = vTint.rgb * vTint.a * star * star * edge;
        } else if (vKind < 2.5) {
          float d = length(vP);
          o.rgb = vTint.rgb * vTint.a * (exp(-3.6 * d) - 0.027) * edge;
        } else if (vKind > 4.5) o = puff(vP, vShape.w) * edge;
        else if (vKind > 3.5) o = smoke(vec2(vP.x, vP.y + 1.0) * vShape.xy - vec2(0.0, 0.5), vShape.xy, vShape.z, vShape.w) * edge;
        else {
          float x = abs(vP.x);
          float b = exp(-5.0 * x) * smoothstep(1.0, 0.75, abs(vP.y));
          o.rgb = vTint.rgb * vTint.a * b * (0.85 + 0.15 * sin(vP.y * 30.0 - uTime * 14.0)) * smoothstep(1.0, 0.6, x);
        }
        float clear = exp(-min(fogDensity * fogDensity * vFog * vFog, 60.0));
        gl_FragColor = vec4(max(o.rgb, 0.0) * mix(0.35, 1.0, clear), clamp(o.a * clear, 0.0, 1.0));
      }`,
  });
  material.uniforms.uTime = time; material.uniforms.uDark = dark;
  const mesh = new THREE.Mesh(g, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 6;
  let n = 0;
  const push = (kind, x, y, z, w, h, lean, seed, color, power) => {
    if (n >= MAX_QUADS || power <= 0.001) return;
    const a = buf.array; const o = n * 12;
    a[o] = x; a[o + 1] = y; a[o + 2] = z; a[o + 3] = kind;
    a[o + 4] = w; a[o + 5] = h; a[o + 6] = lean; a[o + 7] = seed;
    a[o + 8] = color.r; a[o + 9] = color.g; a[o + 10] = color.b; a[o + 11] = power;
    n += 1;
  };
  const begin = () => { n = 0; };
  // Hidden meshes keep one instance, so the rehearsal behind the loading screen really draws them.
  const end = () => { g.instanceCount = Math.max(n, 1); mesh.visible = n > 0; buf.needsUpdate = true; };
  return { mesh, begin, push, end };
};

// ---------------------------------------------------------------- the rug

const RUG_LEN = 3.15;
const FRINGE = 0.2;
const RUG_HANG = 1.12;

const GLYPHS = {
  T: ['11111', '11111', '01110', '01110', '01110', '01110', '01110'],
  R: ['11110', '11011', '11011', '11110', '11110', '11011', '11011'],
  U: ['11011', '11011', '11011', '11011', '11011', '11111', '01110'],
  S: ['01111', '11000', '11000', '01110', '00011', '00011', '11110'],
  // The second line is short, so its letters are twice as wide with single-cell strokes.
  M: ['10001', '11011', '11111', '11111', '10101', '10001', '10001'],
  E: ['11111', '11111', '10000', '11110', '10000', '11111', '11111'],
};

// Woven pixel by pixel like a kilim. The front flap reads "TRUST ME".
const rugTexture = () => {
  const W = 96; const H = 128;
  const px = document.createElement('canvas');
  px.width = W; px.height = H;
  const c = px.getContext('2d');
  const [red, navy, cream, gold, teal] = ['#8d1420', '#14213f', '#efdcb4', '#d99a2b', '#1f6f6b'];
  const fringe = Math.round((FRINGE / RUG_LEN) * H);
  const top = fringe; const bot = H - fringe;
  const rect = (col, x, y, w, h) => { c.fillStyle = col; c.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h)); };
  const diamond = (col, cx, cy, r, sx = 1, sy = 1) => {
    c.fillStyle = col;
    for (let y = -r; y <= r; y += 1) { const w = (r - Math.abs(y)) * sx; c.fillRect(Math.round(cx - w), Math.round(cy + y * sy), Math.round(w * 2) + 1, Math.ceil(sy)); }
  };
  rect(navy, 0, top, W, bot - top);
  rect(gold, 2, top + 2, W - 4, bot - top - 4);
  rect(navy, 3, top + 3, W - 6, bot - top - 6);
  for (let y = top + 8; y < bot - 4; y += 8) { diamond(cream, 7, y, 2); diamond(red, 7, y, 1); diamond(cream, W - 8, y, 2); diamond(red, W - 8, y, 1); }
  for (let x = 14; x < W - 8; x += 8) { diamond(cream, x, top + 7, 2); diamond(red, x, top + 7, 1); diamond(cream, x, bot - 8, 2); diamond(red, x, bot - 8, 1); }
  rect(gold, 12, top + 12, W - 24, bot - top - 24);
  rect(red, 13, top + 13, W - 26, bot - top - 26);
  const flap = 33; // rows of the front flap inside the border
  const mid = (top + bot - 30) / 2;
  diamond(navy, W / 2, mid, 30, 1.05, 0.95); diamond(gold, W / 2, mid, 27, 1.05, 0.95); diamond(teal, W / 2, mid, 25, 1.05, 0.95);
  diamond(cream, W / 2, mid, 17); diamond(red, W / 2, mid, 14); diamond(gold, W / 2, mid, 7); diamond(navy, W / 2, mid, 4);
  [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([sx, sy]) => {
    const x = W / 2 + sx * 28; const y = mid + sy * 20;
    diamond(navy, x, y, 7); diamond(cream, x, y, 5); diamond(teal, x, y, 3); diamond(gold, x, y, 1);
  });
  rect(gold, 13, bot - 13 - flap, W - 26, flap); rect(cream, 14, bot - 12 - flap, W - 28, flap - 2);

  const K = 8;
  const cv = document.createElement('canvas');
  cv.width = W * K; cv.height = H * K;
  const g = cv.getContext('2d');
  g.imageSmoothingEnabled = false;
  g.drawImage(px, 0, 0, cv.width, cv.height);
  // The letters use their own, finer grid: two lines have to fit on the flap.
  g.fillStyle = navy;
  [['TRUST', 2.4, 1.4], ['ME', 4.7, 4]].forEach(([word, cell, gap], line) => word.split('').forEach((ch, i) => {
    const x0 = (W - word.length * (cell * 5 + gap) + gap) / 2 + i * (cell * 5 + gap); const y0 = bot - 11 - flap + line * 15.4;
    GLYPHS[ch].forEach((row, y) => row.split('').forEach((bit, x) => {
      if (bit === '1') g.fillRect((x0 + x * cell) * K, (y0 + y * 2) * K, cell * K + 1, 2 * K + 1);
    }));
  }));
  const rng = makeRng(3);
  // Knots: every woven cell gets its own shade and a chevron stitch.
  for (let y = top; y < bot; y += 1) for (let x = 0; x < W; x += 1) {
    const v = rng();
    g.fillStyle = v < 0.5 ? `rgba(0,0,0,${0.2 * (0.5 - v) * 2})` : `rgba(255,236,200,${0.13 * (v - 0.5) * 2})`;
    g.fillRect(x * K, y * K, K, K);
    g.fillStyle = 'rgba(0,0,0,.22)'; g.fillRect(x * K, y * K + K - 2, K, 2); g.fillRect(x * K + (y % 2 ? 0 : K / 2), y * K, 1, K);
    g.fillStyle = 'rgba(255,240,215,.10)'; g.fillRect(x * K, y * K, K, 2);
  }
  // Fringe strands live on transparent rows and are alpha-tested.
  g.clearRect(0, 0, cv.width, top * K); g.clearRect(0, bot * K, cv.width, cv.height - bot * K);
  for (let i = 0; i < 40; i += 1) {
    const x = ((i + 0.5) / 40) * cv.width; const w = 11 + rng() * 4;
    [[top * K, -1], [bot * K, 1]].forEach(([y, dir]) => {
      const len = fringe * K * lerp(0.72, 0.98, rng());
      g.fillStyle = `rgb(${225 + rng() * 25},${200 + rng() * 22},${150 + rng() * 25})`;
      g.beginPath(); g.moveTo(x - w / 2, y); g.lineTo(x + w / 2, y);
      g.lineTo(x + w * 0.62, y + dir * len); g.lineTo(x - w * 0.62, y + dir * len); g.fill();
      g.fillStyle = '#c98a2a'; g.fillRect(x - w * 0.5, y + dir * len * 0.3 - 3, w, 6);
    });
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
};

const rugGeometry = () => {
  const nx = 14; const ny = 42;
  const pos = []; const nor = []; const uv = []; const idx = [];
  const sheet = (side) => {
    const base = pos.length / 3;
    for (let j = 0; j <= ny; j += 1) for (let i = 0; i <= nx; i += 1) {
      pos.push((i / nx) * 2 - 1, (j / ny) * RUG_LEN, side);
      nor.push(0, side, 0); uv.push(i / nx, j / ny);
    }
    for (let j = 0; j < ny; j += 1) for (let i = 0; i < nx; i += 1) {
      const a = base + j * (nx + 1) + i; const b = a + nx + 1;
      if (side > 0) idx.push(a, a + 1, b, a + 1, b + 1, b); else idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
  };
  sheet(1); sheet(-1);
  const back = (ny + 1) * (nx + 1);
  for (let j = 0; j < ny; j += 1) [0, nx].forEach((i) => {
    const a = j * (nx + 1) + i; const b = a + nx + 1;
    if (i) idx.push(a, a + back, b, b, a + back, b + back); else idx.push(a, b, a + back, b, b + back, a + back);
  });
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
};

// iRug: x, top, half width, seconds since the yank (or -1).
const RUG_VERTEX = `
  attribute vec4 iRug;
  vec3 rugPoint(float x, float a){
    float t = max(iRug.w, 0.0);
    float pull = 2.2 * t + 26.0 * t * t;
    float l = a + pull;
    const float HANG = ${RUG_HANG.toFixed(2)}, R = 0.17, FRONT = ${(DEPTH / 2 + 0.13).toFixed(2)};
    float corner = R * 1.5707963;
    vec3 p;
    if (l < HANG) p = vec3(x, -(R + HANG - l), FRONT);
    else if (l < HANG + corner) { float g = (l - HANG) / R; p = vec3(x, -R + R * sin(g), FRONT - R + R * cos(g)); }
    else p = vec3(x, 0.0, FRONT - R - (l - HANG - corner));
    float lay = smoothstep(HANG, HANG - 0.9, l);
    p.z += lay * (0.05 * sin(x * 3.6 + 0.6) + 0.035 * sin(x * 7.0 + l * 2.0)) + 0.05 * lay;
    p.y += 0.012 * sin(x * 5.0 + a * 3.0) * (1.0 - lay);
    float whip = smoothstep(0.0, 0.18, t);
    float fly = max(-p.z - 0.3, 0.0);
    p.y += whip * (0.24 * sin(a * 3.4 - t * 34.0) * (0.35 + 0.35 * a) + 0.12 * sin(x * 3.0 + t * 25.0) + 0.3) + 0.42 * fly - 0.012 * fly * fly;
    p.x += whip * 0.16 * sin(a * 2.0 - t * 22.0) + 0.62 * pull * smoothstep(0.02, 0.3, t);
    return p;
  }
  void rugVertex(out vec3 P, out vec3 N){
    float x = position.x * iRug.z, a = position.y;
    vec3 p = rugPoint(x, a), px = rugPoint(x + 0.03, a) - p, pa = rugPoint(x, a + 0.03) - p;
    N = cross(px, pa);
    N = dot(N, N) > 1e-12 ? normalize(N) : vec3(0.0, 1.0, 0.0);
    float thick = 0.03 * smoothstep(0.0, 0.05, min(a, ${RUG_LEN.toFixed(2)} - a) - ${(FRINGE - 0.04).toFixed(2)});
    P = p + N * (0.036 + thick * position.z) + vec3(iRug.x, iRug.y, 0.0);
    N *= position.z;
  }`;

const makeRugs = (dark) => {
  const g = rugGeometry();
  const buf = new THREE.InstancedBufferAttribute(new Float32Array(MAX_RUGS * 4), 4);
  buf.setUsage(THREE.DynamicDrawUsage);
  g.setAttribute('iRug', buf);
  const map = rugTexture();
  const m = new THREE.MeshStandardMaterial({ map, roughness: 0.95, alphaTest: 0.5, side: THREE.FrontSide });
  m.onBeforeCompile = (shader) => {
    patchVertex(shader, { uDark: dark }, `${RUG_VERTEX}\nvarying float vAlong;`, 'rugVertex');
    shader.vertexShader = shader.vertexShader.replace('vec3 transformed = tP;', 'vec3 transformed = tP; vAlong = position.y;');
    // In a power cut the wick behind it lights the rug; the flap in front stays readable.
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vAlong; uniform float uDark;')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.66, 0.36) * uDark * mix(0.3, 0.95, smoothstep(0.7, 2.2, vAlong));');
  };
  m.customProgramCacheKey = () => 'omc-rug';
  const mesh = new THREE.Mesh(g, m);
  const depth = new THREE.MeshDepthMaterial({ map, alphaTest: 0.5 });
  depth.onBeforeCompile = (shader) => patchDepth(shader, {}, RUG_VERTEX, 'rugVertex');
  depth.customProgramCacheKey = () => 'omc-rug-depth';
  mesh.customDepthMaterial = depth;
  mesh.frustumCulled = false;
  mesh.castShadow = mesh.receiveShadow = true;
  let n = 0;
  const push = (x, top, hw, t) => { if (n < MAX_RUGS) { buf.setXYZW(n, x, top, hw, t); n += 1; } };
  return { mesh, begin: () => { n = 0; }, push, end: () => { g.instanceCount = Math.max(n, 1); mesh.visible = n > 0; buf.needsUpdate = true; } };
};

// ---------------------------------------------------------------- coins, gems, wax beads

const coinNormalMap = () => {
  const N = 256;
  const cv = document.createElement('canvas');
  cv.width = cv.height = N;
  const c = cv.getContext('2d', { willReadFrequently: true });
  c.fillStyle = '#000'; c.fillRect(0, 0, N, N);
  c.filter = 'blur(1.6px)';
  c.fillStyle = '#fff'; c.strokeStyle = '#fff'; c.lineCap = 'round';
  const m = N / 2;
  c.beginPath(); c.roundRect(m - 32, m - 38, 64, 80, 10); c.fill();
  c.lineWidth = 16;
  c.beginPath(); c.moveTo(m, m - 68); c.lineTo(m, m - 30); c.moveTo(m, m + 34); c.lineTo(m, m + 66); c.stroke();
  for (let i = 0; i < 32; i += 1) {
    const a = (i / 32) * Math.PI * 2;
    c.beginPath(); c.arc(m + Math.cos(a) * 101, m + Math.sin(a) * 101, 4.6, 0, 7); c.fill();
  }
  c.filter = 'none';
  const src = c.getImageData(0, 0, N, N).data;
  const out = new Uint8Array(N * N * 4);
  const at = (x, y) => src[(clamp(y, 0, N - 1) * N + clamp(x, 0, N - 1)) * 4] / 255;
  for (let y = 0; y < N; y += 1) for (let x = 0; x < N; x += 1) {
    const dx = (at(x - 1, y) - at(x + 1, y)) * 2.6; const dy = (at(x, y + 1) - at(x, y - 1)) * 2.6;
    const l = Math.hypot(dx, dy, 1); const q = ((N - 1 - y) * N + x) * 4;
    out[q] = (dx / l * 0.5 + 0.5) * 255; out[q + 1] = (-dy / l * 0.5 + 0.5) * 255; out[q + 2] = (1 / l * 0.5 + 0.5) * 255;
    out[q + 3] = at(x, y) * 255;
  }
  const tex = new THREE.DataTexture(out, N, N);
  tex.minFilter = THREE.LinearMipmapLinearFilter; tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true; tex.anisotropy = 4; tex.needsUpdate = true;
  return tex;
};

const COIN_R = 0.5;
const coinGeometry = () => {
  const seg = 30; const h = 0.075;
  // Radius, height, normal (radial, axial): sunken face, raised rim, rounded edge.
  const ring = [[0, 0.62, 0, 1], [0.76, 0.62, 0, 1], [0.79, 0.62, -0.6, 0.8], [0.85, 1, -0.5, 0.85], [0.88, 1, 0, 1], [0.95, 1, 0.1, 1], [1, 0.72, 0.85, 0.5]];
  const prof = [...ring, ...ring.slice().reverse().map(([r, y, nr, ny]) => [r, -y, nr, -ny])];
  const pos = []; const nor = []; const uv = []; const idx = [];
  prof.forEach(([r, y, nr, ny]) => {
    for (let i = 0; i <= seg; i += 1) {
      const a = (i / seg) * Math.PI * 2; const l = Math.hypot(nr, ny);
      pos.push(Math.cos(a) * r * COIN_R, Math.sin(a) * r * COIN_R, y * h);
      nor.push(Math.cos(a) * nr / l, Math.sin(a) * nr / l, ny / l);
      uv.push(0.5 + Math.cos(a) * r * 0.5 * Math.sign(y), 0.5 + Math.sin(a) * r * 0.5);
    }
  });
  for (let j = 0; j < prof.length - 1; j += 1) for (let i = 0; i < seg; i += 1) {
    const a = j * (seg + 1) + i; const b = a + seg + 1;
    idx.push(a, b, a + 1, a + 1, b, b + 1);
  }
  // Shadow pass: a plain ten-sided disc.
  const main = idx.length;
  const last = prof.length - 1;
  [[0, 5], [5, last - 5], [last - 5, last]].forEach(([j0, j1]) => {
    for (let i = 0; i < seg; i += 3) {
      const a = j0 * (seg + 1) + i; const b = j1 * (seg + 1) + i;
      idx.push(a, b, a + 3, a + 3, b, b + 3);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.setDrawRange(0, main);
  g.userData = { main, shadow: idx.length - main };
  return g;
};

const makeCoins = (time, dark) => {
  const map = coinNormalMap();
  const m = new THREE.MeshStandardMaterial({ color: PAL.gold, metalness: 1, roughness: 0.24, normalMap: map, emissive: PAL.gold, emissiveIntensity: 0.3 });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = time; shader.uniforms.uDark = dark;
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uTime, uDark;').replace('#include <emissivemap_fragment>', `
      float relief = texture2D(normalMap, vNormalMapUv).a;
      float face = saturate(dot(normal, normalize(vViewPosition)));
      // Sunken field darker and redder, raised parts brighter: reads as struck gold even in a dark sky.
      diffuseColor.rgb *= mix(vec3(1.0, 0.72, 0.42), vec3(1.08, 1.04, 0.95), relief);
      totalEmissiveRadiance *= mix(vec3(0.8, 0.6, 0.3), vec3(1.7, 1.75, 2.2), relief) * (0.7 + 0.9 * (1.0 - face) * (1.0 - face));
      if (uDark > 0.0) { // candlelight from the flames below, left and right
        vec3 wn = (vec4(normal, 0.0) * viewMatrix).xyz, we = (vec4(normalize(vViewPosition), 0.0) * viewMatrix).xyz;
        float a = max(dot(wn, normalize(vec3(-0.7, -0.5, 0.45) + we)), 1e-3), b = max(dot(wn, normalize(vec3(0.8, -0.35, 0.3) + we)), 1e-3);
        float flick = 0.85 + 0.15 * sin(uTime * 7.0 + vViewPosition.x * 2.0);
        vec3 glint = vec3(1.0, 0.56, 0.14) * (0.2 + 1.1 * (pow(a, 7.0) + pow(b, 7.0)) + 3.4 * (pow(a, 60.0) + pow(b, 60.0))) * mix(0.35, 1.0, relief) * flick;
        totalEmissiveRadiance = mix(totalEmissiveRadiance, glint, uDark);
      }`);
  };
  m.customProgramCacheKey = () => 'omc-coin';
  const mesh = new THREE.InstancedMesh(coinGeometry(), m, MAX_COINS);
  useShadowRange(mesh);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.castShadow = true;
  mesh.count = 0;
  return mesh;
};

const gemGeometry = () => {
  const pts = [];
  const ring = (n, r, y, off = 0) => Array.from({ length: n }, (_, i) => {
    const a = ((i + off) / n) * Math.PI * 2; return new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r);
  });
  const table = ring(8, 0.3, 0.24, 0.5); const star = ring(8, 0.43, 0.14); const girdle = ring(16, 0.52, 0.03);
  const under = ring(16, 0.52, -0.02); const lower = ring(8, 0.24, -0.34, 0.5); const tip = new THREE.Vector3(0, -0.6, 0); const top = new THREE.Vector3(0, 0.24, 0);
  const tri = (a, b, c) => pts.push(a, b, c);
  for (let i = 0; i < 8; i += 1) {
    const j = (i + 1) % 8; const g0 = girdle[i * 2]; const g1 = girdle[i * 2 + 1]; const g2 = girdle[(i * 2 + 2) % 16];
    tri(top, table[j], table[i]);
    tri(table[i], table[j], star[j]);
    tri(table[i], star[j], g1); tri(table[i], g1, star[i]);
    tri(star[i], g1, g0); tri(star[j], g2, g1);
    const u0 = under[i * 2]; const u1 = under[i * 2 + 1]; const u2 = under[(i * 2 + 2) % 16];
    tri(lower[i], u0, u1); tri(lower[i], u1, u2); tri(lower[i], u2, lower[j]);
    tri(tip, lower[i], lower[j]);
  }
  for (let i = 0; i < 16; i += 1) { const j = (i + 1) % 16; tri(girdle[i], girdle[j], under[j]); tri(girdle[i], under[j], under[i]); }
  const g = new THREE.BufferGeometry().setFromPoints(pts);
  g.computeVertexNormals();
  return g;
};

const makeGems = (time) => {
  const m = new THREE.MeshStandardMaterial({ color: 0x5fc4ff, roughness: 0.05, metalness: 0.0, flatShading: true, side: THREE.DoubleSide });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = time;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGem; varying mat3 vRot;')
      .replace('#include <begin_vertex>', 'vec3 transformed = position; vGem = position; vRot = mat3(instanceMatrix);');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vGem; varying mat3 vRot;
        // Two mirror bounces inside a cone stand in for real refraction.
        float bounce(vec3 d, vec3 p){
          vec3 n = normalize(vec3(cos(floor(atan(p.z, p.x) * 1.2732 + 0.5) * 0.7854), 0.75, sin(floor(atan(p.z, p.x) * 1.2732 + 0.5) * 0.7854)));
          d = reflect(d, -n); d = reflect(d, vec3(0.0, 1.0, 0.0));
          vec3 c = floor(d * 3.2 + p * 2.4);
          return pow(max(fract(sin(dot(c, vec3(12.99, 78.23, 37.72))) * 4375.85), 1e-4), 2.6);
        }`)
      .replace('#include <emissivemap_fragment>', `
        vec3 vw = normalize((vec4(-normalize(vViewPosition), 0.0) * viewMatrix).xyz);
        vec3 dl = normalize(vw * vRot);
        vec3 nl = normalize((vec4(normal, 0.0) * viewMatrix).xyz * vRot);
        vec3 fire = vec3(bounce(refract(dl, nl, 0.44), vGem), bounce(refract(dl, nl, 0.42), vGem), bounce(refract(dl, nl, 0.40), vGem));
        float edgeG = 1.0 - abs(dot(normal, normalize(vViewPosition))); edgeG *= edgeG;
        diffuseColor.rgb *= 0.25;
        totalEmissiveRadiance += mix(vec3(0.0, 0.10, 0.30), vec3(0.62, 1.02, 1.25), fire) * (0.25 + 0.95 * fire * fire) + vec3(0.2, 0.65, 1.0) * edgeG * 0.35;`);
  };
  m.customProgramCacheKey = () => 'omc-gem';
  const mesh = new THREE.InstancedMesh(gemGeometry(), m, MAX_GEMS);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.castShadow = true;
  mesh.count = 0;
  return mesh;
};

const makeDrops = () => {
  const g = new THREE.SphereGeometry(1, 10, 8);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i += 1) { const y = p.getY(i); if (y > 0) { const k = 1 - 0.62 * y; p.setXYZ(i, p.getX(i) * k, y * 1.9, p.getZ(i) * k); } }
  g.computeVertexNormals();
  const m = new THREE.MeshStandardMaterial({ roughness: 0.2 });
  m.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', 'diffuseColor.rgb *= 0.7; totalEmissiveRadiance += diffuseColor.rgb * 0.4;');
  };
  m.customProgramCacheKey = () => 'omc-drop';
  const mesh = new THREE.InstancedMesh(g, m, MAX_DROPS);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.setColorAt(0, PAL.red);
  mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.count = 0;
  return mesh;
};

// ---------------------------------------------------------------- dogs (one draw call)

// Every part of every dog is one mesh. A vertex knows its part; the pose of each part comes from a table.
const DOG_PARTS = ['earL', 'earR', 'tail', 'tongue', 'snout', 'eyeL', 'eyeR', 'collar', 'tag'];
const PART = Object.fromEntries(DOG_PARTS.map((name, i) => [name, i]));
const DOG_SHADOW = 4; // the first parts cast shadows
const DOG_KIND = { wax: 0, shiny: 1, gold: 2 };
// The eyeball as it was sculpted (tools/build_dog.py): radius, bulge, iris radius and where the iris sits.
const EYE = { r: 0.31, z: 0.2, iris: 0.232, x: 0.05, y: -0.03 };

// 0..1: how far a vertex goes along with the gaze. 2: sculpted lid, 3: brow.
const eyeRole = (kind, x, y) => {
  if (kind === DOG_KIND.wax) return y > 0.345 ? 3 : 2;
  return 1 - smooth(EYE.iris + 0.004, EYE.r + 0.02, Math.hypot(x - EYE.x, y - EYE.y));
};

const dogGeometry = (scene) => {
  const pos = []; const nor = []; const col = []; const tag = []; const idx = [];
  let shadow = 0;
  DOG_PARTS.forEach((part, id) => {
    const side = part.endsWith('R') ? -1 : 1;
    scene.getObjectByName(part.replace(/[LR]$/, ''))?.traverse((mesh) => {
      if (!mesh.isMesh) return;
      const { position, normal, color } = mesh.geometry.attributes; const index = mesh.geometry.index.array;
      const kind = DOG_KIND[mesh.material.name] ?? 0; const eye = part.startsWith('eye');
      const base = pos.length / 3;
      for (let i = 0; i < position.count; i += 1) {
        pos.push(position.getX(i) * side, position.getY(i), position.getZ(i));
        nor.push(normal.getX(i) * side, normal.getY(i), normal.getZ(i));
        col.push(color.getX(i), color.getY(i), color.getZ(i));
        tag.push(id, kind, eye ? eyeRole(kind, position.getX(i), position.getY(i)) : 0);
      }
      for (let i = 0; i < index.length; i += 3) idx.push(base + index[i], base + index[i + (side > 0 ? 1 : 2)], base + index[i + (side > 0 ? 2 : 1)]);
    });
    if (id < DOG_SHADOW) shadow = idx.length;
  });
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aDog', new THREE.Float32BufferAttribute(tag, 3));
  g.setIndex(idx);
  g.instanceCount = 1;
  g.userData = { main: idx.length, shadow };
  return g;
};
// Same attributes, one invisible triangle: lets the shader compile before the model has arrived.
const emptyDog = () => {
  const scene = new THREE.Group(); const g = new THREE.BufferGeometry();
  ['position', 'normal', 'color'].forEach((name) => g.setAttribute(name, new THREE.Float32BufferAttribute(new Float32Array(9), 3)));
  g.setIndex([0, 1, 2]);
  const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial()); mesh.name = 'snout'; scene.add(mesh);
  return dogGeometry(scene);
};

const EARS = [['earL', 1], ['earR', -1]];
const EYES = [['eyeL', 1], ['eyeR', -1]];
const DOG_VERTEX = `
  attribute vec3 aDog; // part, kind, role in the eye
  // One line per dog: three matrix rows for each part, then gaze x, y, eyelids 0..1 and the light of the flame.
  uniform highp sampler2D uPose;
  vec4 row(int i){ return texelFetch(uPose, ivec2(i, gl_InstanceID), 0); }
  varying vec3 vDog; // kind, depth below the top, light
  varying vec4 vEye; // place on the eyeball, how far the lids are shut, 1 on an eyeball
  float ball(vec2 p){ return ${EYE.z.toFixed(3)} * sqrt(max(1.0 - dot(p, p) / ${(EYE.r * EYE.r).toFixed(5)}, 0.02)); }
  void dogVertex(out vec3 P, out vec3 N){
    int at = int(aDog.x + 0.5) * 3;
    vec4 a = row(at), b = row(at + 1), c = row(at + 2), face = row(${DOG_PARTS.length * 3});
    vec3 p = position;
    vEye = vec4(0.0);
    if (aDog.z > 2.5) p.y += 0.07 * face.z;
    else if (aDog.z < 1.5 && aDog.y > 0.5 && aDog.x > ${PART.eyeL - 0.5} && aDog.x < ${PART.eyeR + 0.5}) {
      // The pupil glides over the eyeball instead of turning the whole eye.
      const float R = ${EYE.r.toFixed(3)};
      vec2 q = p.xy + face.xy * aDog.z;
      if (aDog.z > 0.0) { q *= min(1.0, 0.985 * R / max(length(q), 1e-3)); p.z += ball(q) - ball(p.xy); p.xy = q; }
      vEye = vec4(p.xy, face.z, 1.0);
    }
    P = vec3(dot(a, vec4(p, 1.0)), dot(b, vec4(p, 1.0)), dot(c, vec4(p, 1.0)));
    N = vec3(dot(a.xyz, normal), dot(b.xyz, normal), dot(c.xyz, normal));
    N = dot(N, N) > 1e-10 ? normalize(N) : vec3(0.0, 0.0, 1.0);
    vDog = vec3(aDog.y, max(row(${PART.collar * 3 + 1}).w - P.y, 0.0), face.w);
  }`;

const makeDogs = (dark, turn) => {
  const cells = DOG_PARTS.length * 3 + 1;
  const parts = new Float32Array(MAX_DOGS * cells * 4);
  const poses = new THREE.DataTexture(parts, cells, MAX_DOGS, THREE.RGBAFormat, THREE.FloatType);
  poses.needsUpdate = true;
  const uniforms = { uPose: { value: poses }, uDark: dark };
  const m = new THREE.MeshStandardMaterial({ vertexColors: true });
  m.onBeforeCompile = (shader) => {
    patchVertex(shader, uniforms, DOG_VERTEX, 'dogVertex');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vDog; varying vec4 vEye; uniform float uDark;')
      // Lids are painted on the eyeball: the upper one comes down in an arc, the cheek comes up last. Shut, he smiles with his eyes.
      .replace('#include <color_fragment>', `#include <color_fragment>
        float lid = 0.0;
        if (vEye.w > 0.5) {
          float shut = vEye.z, soft = fwidth(vEye.y) + 1e-4, arc = -1.7 * vEye.x * vEye.x;
          float upper = mix(0.36, 0.04, shut) + arc * shut, cheek = mix(-0.5, 0.04, smoothstep(0.55, 1.0, shut)) + arc;
          lid = max(smoothstep(-soft, soft, vEye.y - upper), smoothstep(soft, -soft, vEye.y - cheek));
          float lash = smoothstep(0.034 + soft, 0.034 - soft, abs(vEye.y - upper)) * smoothstep(0.1, 0.4, shut) * smoothstep(0.27, 0.23, abs(vEye.x));
          diffuseColor.rgb = mix(mix(diffuseColor.rgb, vec3(0.694, 0.319, 0.05), lid), vec3(0.05, 0.018, 0.008), lash);
        }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vDog.x < 0.5 ? 0.42 : vDog.x < 1.5 ? mix(0.1, 0.5, lid) : 0.34;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = step(1.5, vDog.x);')
      // Light inside the wax, and the flame above when nothing else shines.
      .replace('#include <emissivemap_fragment>', `
        float fromTop = exp(-0.55 * clamp(vDog.y, 0.0, 20.0));
        totalEmissiveRadiance += diffuseColor.rgb * (0.16 * fromTop * (1.0 - uDark) + vec3(1.0, 0.62, 0.3) * uDark * (0.16 + 0.75 * fromTop) * vDog.z);`)
      // Cream fur in the sun must not bloom; highlights may.
      .replace('#include <opaque_fragment>', `
        vec3 fur = totalDiffuse + totalEmissiveRadiance;
        float most = max(fur.r, max(fur.g, fur.b));
        outgoingLight = fur * (most < 0.4 ? 1.0 : (0.4 + 0.42 * (1.0 - exp(-(most - 0.4) / 0.6))) / most) + totalSpecular * 0.8;
        #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'omc-dog';
  const mesh = new THREE.Mesh(emptyDog(), m);
  const depth = new THREE.MeshDepthMaterial();
  depth.onBeforeCompile = (shader) => patchDepth(shader, uniforms, DOG_VERTEX, 'dogVertex');
  depth.customProgramCacheKey = () => 'omc-dog-depth';
  mesh.customDepthMaterial = depth;
  mesh.frustumCulled = false;
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.visible = false;
  useShadowRange(mesh);
  let ready = false; let n = 0;
  const loaded = loadModel('dog').then((file) => {
    const old = mesh.geometry; mesh.geometry = dogGeometry(file.scene); old.dispose(); ready = true;
  }).catch((e) => console.info('dogs without faces', e.message));

  const body = new THREE.Object3D(); const limb = new THREE.Object3D(); const nose = new THREE.Object3D(); const mtx = new THREE.Matrix4();
  const set = (part, parent) => {
    limb.updateMatrix(); mtx.multiplyMatrices(parent, limb.matrix);
    const e = mtx.elements; const o = (n * cells + PART[part] * 3) * 4;
    for (let row = 0; row < 3; row += 1) for (let k = 0; k < 4; k += 1) parts[o + row * 4 + k] = e[row + k * 4];
  };
  const pose = (x, y, z, rx, ry, rz, sx, sy = sx, sz = sx) => { limb.position.set(x, y, z); limb.rotation.set(rx, ry, rz); limb.scale.set(sx, sy, sz); };
  // s: candle slot, d: its mood (see stepDog), x and light already prepared by the caller.
  const push = (s, d, x, light) => {
    if (!ready || n >= MAX_DOGS) return;
    const len = s.top - s.bottom; const grow = outBack(clamp(s.dog * 1.2 - 0.2, 0, 1)); // the face pops out once the honey is there
    const size = grow;
    const belly = 0.3 * Math.max(s.pump, 0); // the same bulge as in the wax shader
    const front = DEPTH / 2 + 0.05 + 0.6 * belly; const half = s.w / 2;
    const eyes = -Math.min(0.66, len * 0.3); const mouth = eyes - Math.min(0.56, len * 0.24);
    const a = turn.value * s.dog;
    body.position.set(x + Math.sin(a) * HERO_Z, s.top + s.fall, HERO_Z * (1 - Math.cos(a)));
    body.rotation.y = -a; body.scale.set(1, 1 - 0.1 * d.squash, 1); body.updateMatrix();
    const at = body.matrix;
    const fat = 1 + 0.16 * d.squash; const flat = 1 - 0.16 * d.squash;
    EARS.forEach(([part, side]) => {
      pose(side * (half - 0.12), -0.14, front - 0.25, -0.2 * d.ear, side * 0.45, side * d.ear, size);
      set(part, at);
    });
    pose(-half - 0.02, Math.max(-1.3, -len * 0.5), -0.75, d.tail * 0.5, Math.PI + d.tail * 0.7, 0, size * 1.1); set('tail', at);
    nose.position.set(0, mouth, front); nose.rotation.set(d.nod, -a * 0.5, d.tilt); nose.scale.set(size * fat, size * flat, size); nose.updateMatrix();
    const snout = nose.matrix.premultiply(at);
    pose(0, 0, 0, 0, 0, 0, 1); set('snout', snout);
    pose(0, -0.235, 0.3, d.lick * 0.3 - 0.2, 0, d.sway, 1, 0.45 + 0.6 * d.lick, 1); set('tongue', snout);
    EYES.forEach(([part, side]) => { pose(side * 0.6, eyes, front, 0, 0, -d.tilt * 0.5, size * fat, size * flat, size); set(part, at); });
    const strap = len > 2.6 ? size : 0;
    const neck = DEPTH / 2 + 0.07 + belly;
    pose(0, mouth - 1.02, neck, 0, 0, 0, (s.w + 0.12 + 2 * belly) / 3.2 * strap, strap, strap); set('collar', at);
    pose(0, mouth - 1.1, neck + 0.07, 0.08, 0, d.sway * 1.6, strap); set('tag', at);
    parts.set([d.lookX, d.lookY, d.lids, light], ((n + 1) * cells - 1) * 4);
    n += 1;
  };
  return { mesh, loaded, begin: () => { n = 0; }, push, end: () => { mesh.geometry.instanceCount = Math.max(n, 1); mesh.visible = n > 0; if (n) poses.needsUpdate = true; } };
};

// ---------------------------------------------------------------- module

export const createCandles = (stage) => {
  const root = new THREE.Group();
  root.name = 'candles';
  stage.scene.add(root);

  const time = { value: 0 };
  const dark = { value: 0 }; // 1 = power cut
  const sea = { value: -99 };
  const turn = { value: 0 }; // how far dogs turn to the camera
  const { tex, drips, draw: drawDrips } = bakeDrips(stage.renderer);
  const shared = {
    uWax: { value: tex }, uNoise: { value: bakeNoise() }, uTime: time, uDark: dark, uTurn: turn, uSea: sea,
    uGreen: { value: PAL.green.clone().lerp(PAL.greenGlow, 0.13) }, // lighter green, deeper red: brightness alone must tell them apart
    uGreenDeep: { value: PAL.greenDeep }, uGreenGlow: { value: PAL.greenGlow.clone().lerp(PAL.green, 0.3) }, uGold: { value: PAL.gold },
    uRed: { value: PAL.red.clone().lerp(PAL.sea, 0.3).multiplyScalar(0.84) }, uRedDeep: { value: PAL.redDeep }, uRedGlow: { value: PAL.redGlow.clone().lerp(PAL.seaHot, 0.6) },
  };

  // Full detail around the hero, a light version of the same surface further away.
  const makeWax = (max, counts, rows, lod, stepU, keepRow) => {
    const buf = instanceBuffer(max);
    const g = waxGeometry(counts, rows, stepU, keepRow);
    bindInstances(g, buf);
    const mats = waxMaterials(shared, lod);
    const mesh = new THREE.Mesh(g, mats.main);
    mesh.customDepthMaterial = mats.depth;
    mesh.frustumCulled = false;
    mesh.castShadow = mesh.receiveShadow = true;
    useShadowRange(mesh);
    root.add(mesh);
    return { mesh, g, buf, max, n: 0 };
  };
  const near = makeWax(MAX_NEAR, [32, 10, 4, 22, 4], makeRows(9, 4, 18, 2), 2.0, 4, (r, j) => j % 3 === 0 || r[4] > 0 || (r[1] === 1 && r[2] === 0));
  const far = makeWax(MAX, [17, 6, 3, 13, 2], makeRows(6, 2, 10, 2), 3, 2, (r, j) => j % 2 === 0 || r[4] > 0);

  const wickBuf = instanceBuffer(MAX);
  const wickG = wickGeometry();
  bindInstances(wickG, wickBuf);
  const wicks = new THREE.Mesh(wickG, wickMaterial(turn));
  wicks.frustumCulled = false;
  root.add(wicks);

  const quads = quadMesh(time, dark);
  const rugs = makeRugs(dark);
  const coins = makeCoins(time, dark);
  const gems = makeGems(time);
  const dogs = makeDogs(dark, turn);
  const dropMesh = makeDrops();
  root.add(quads.mesh, rugs.mesh, coins, gems, dropMesh, dogs.mesh);
  // Candlelight on the hero during a power cut. Always there, because adding a light rebuilds every shader.
  const lamp = new THREE.PointLight(new THREE.Color(1, 0.58, 0.26), 0, 16);
  root.add(lamp);

  // ---- candle slots
  const makeSlot = () => ({
    id: -1, seen: 0, x: 0, top: 0, bottom: 0, w: 3, variant: 0, seed: 0, red: 0, pump: 0, lastPump: 0, melt: 0,
    ring: -1, flare: 0, alarm: 0, rise: 1, god: 0, hx: 0, dripIn: 1, rugT: -2, fall: 0, light: 1, scale: 1, dist: 0,
    duck: 0, duckV: 0, away: 1, gutter: 0, sway: 0,
    dog: 0, mood: null, wasTop: 0, goal: 0, wick: WICK_LEN, line: 1, fire: 1, puff: 0, glow: 1,
  });
  const pool = Array.from({ length: MAX }, makeSlot);
  const live = [];
  const byId = new Map();
  let frame = 0;
  let originX = 0;
  let lastX = null;
  let lean = 0;

  const acquire = (c, heroX) => {
    const s = pool.pop();
    if (!s) return null;
    s.id = c.id; s.x = c.x; s.w = c.w; s.top = c.top; s.bottom = c.bottom;
    s.variant = Math.abs(Math.floor(c.variant ?? c.id)) % VARIANTS;
    s.seed = hash(c.id + 0.5);
    s.red = s.goal = c.green ? 0 : 1;
    // Like on a chart, every candle has its own high and low.
    s.wick = c.w > WIDE ? WICK_LEN : lerp(0.55, 1.35, hash(c.id * 1.7 + 9));
    s.line = lerp(1.2, 3.2, hash(c.id * 2.3 + 4) ** 1.4);
    s.pump = s.lastPump = c.pump || 0;
    s.melt = 0; s.ring = -1; s.flare = 0; s.alarm = 0; s.fall = 0; s.hx = 0; s.rugT = -1;
    s.duck = s.duckV = 0; s.puff = 0;
    s.dog = c.dog ? 1 : 0; s.mood = null; s.wasTop = c.top;
    s.dripIn = s.seed * 1.4;
    // Whatever is already near the hero must stand there; only new arrivals grow out of the sea.
    s.rise = c.x - heroX > 14 ? 0 : 1;
    live.push(s);
    byId.set(c.id, s);
    return s;
  };
  const release = (i) => {
    const s = live[i];
    if (byId.get(s.id) === s) byId.delete(s.id);
    live[i] = live[live.length - 1];
    live.pop();
    pool.push(s);
  };

  // ---- wax beads
  const drops = Array.from({ length: MAX_DROPS }, () => ({ life: 0, x: 0, y: 0, z: 0, vy: 0, r: 0.08, hang: 0, red: 1 }));
  let dropAt = 0;
  const spawnDrop = (s, scale) => {
    const list = drips[s.variant * 2 + (s.red > 0.5 ? 1 : 0)];
    let p = list[Math.floor(Math.random() * list.length)];
    for (let k = 0; k < 4 && p.len < 0.7; k += 1) p = list[Math.floor(Math.random() * list.length)];
    const rr = lerp(...EDGE, s.red) + EDGE_MELT * s.melt;
    const rc = lerp(...CORNER, s.red);
    const len = s.top - s.bottom;
    p.at ??= outlineAt(p.x);
    const d = drops[dropAt];
    dropAt = (dropAt + 1) % MAX_DROPS;
    const wall = len - rr - FOOT;
    const out = rc + p.thick;
    d.x = s.x + p.at.qx * (s.w / 2 - rc) + p.at.nx * out;
    d.z = p.at.qz * (DEPTH / 2 - rc) + p.at.nz * out;
    d.y = s.top + s.fall + rr * 0.57 - p.len * dripScale(wall, s.melt);
    d.vy = 0; d.r = p.bulb * 0.55 * scale; d.life = 2.5; d.hang = 0.3; d.red = s.red;
  };

  // ---- coins and gems
  const makeItem = () => ({ id: -1, seen: 0, x: 0, y: 0, pop: -1, seed: 0 });
  const itemPool = Array.from({ length: MAX_COINS + MAX_GEMS + 8 }, makeItem);
  const coinItems = { live: [], byId: new Map(), max: MAX_COINS };
  const gemItems = { live: [], byId: new Map(), max: MAX_GEMS };
  const POP = 0.34;

  const syncItems = (set, list, dt) => {
    for (let i = 0; i < list.length; i += 1) {
      const c = list[i];
      let it = set.byId.get(c.id);
      if (it && Math.abs(it.x - c.x) > 6) { it.pop = POP; set.byId.delete(c.id); it = null; }
      if (!it) {
        if (c.taken || !itemPool.length || set.live.length >= set.max) continue;
        it = itemPool.pop();
        it.id = c.id; it.pop = -1; it.seed = hash(c.id + 3.3);
        set.live.push(it); set.byId.set(c.id, it);
      }
      it.seen = frame; it.x = c.x; it.y = c.y;
      if (c.taken && it.pop < 0) it.pop = 0;
    }
    for (let i = set.live.length - 1; i >= 0; i -= 1) {
      const it = set.live[i];
      if (it.pop >= 0) it.pop += dt;
      // A taken item may leave the state at once; let its pop finish first.
      const gone = it.pop >= POP || (it.pop < 0 && it.seen !== frame);
      if (!gone) continue;
      if (set.byId.get(it.id) === it && it.seen !== frame) set.byId.delete(it.id);
      if (it.seen === frame) continue;
      set.live[i] = set.live[set.live.length - 1]; set.live.pop();
      itemPool.push(it);
    }
  };

  const mtx = new THREE.Matrix4();
  const quat = new THREE.Quaternion();
  const eul = new THREE.Euler();
  const vPos = new THREE.Vector3();
  const vScale = new THREE.Vector3();
  const ICE = new THREE.Color(0.55, 0.9, 1.15);
  const GLINT = new THREE.Color(1.0, 0.86, 0.5);
  const CANDLELIGHT = new THREE.Color(1.0, 0.5, 0.16);
  const tint = new THREE.Color(); const vSmoke = new THREE.Color();
  const place = (mesh, i, x, y, z, rx, ry, rz, sx, sy, sz) => {
    quat.setFromEuler(eul.set(rx, ry, rz));
    mesh.setMatrixAt(i, mtx.compose(vPos.set(x, y, z), quat, vScale.set(sx, sy, sz)));
  };

  // ---- giant candle after a sell
  const god = { on: false, k: 0, red: false, x: 0, baseY: 0, slot: makeSlot() };

  const writeSlot = (target, s, seaY) => {
    if (target.n >= target.max) return;
    const a = target.buf.array; const o = target.n * STRIDE;
    target.n += 1;
    a[o] = s.x - originX; a[o + 1] = s.top + s.fall; a[o + 2] = s.top - s.bottom; a[o + 3] = s.w;
    a[o + 4] = s.red; a[o + 5] = s.variant; a[o + 6] = s.pump; a[o + 7] = s.melt;
    a[o + 8] = s.ring; a[o + 9] = s.light * (1 - lerp(0.45, 0.2, dark.value) * s.duck); a[o + 10] = s.hx; a[o + 11] = s.alarm;
    a[o + 12] = s.scale; a[o + 13] = s.god ? Math.max(s.bottom - seaY + 5, 1) : s.line; a[o + 14] = s.god; a[o + 15] = s.dog;
  };
  const writeWick = (s, seaY) => {
    writeSlot(wickTarget, s, seaY);
    const o = (wickTarget.n - 1) * STRIDE;
    wickBuf.array[o + 2] = wickLen(s); wickBuf.array[o + 9] = lerp(s.fire, 1.7 * s.glow, s.red);
  };
  const finish = (target) => {
    target.g.instanceCount = Math.max(target.n, 1);
    target.mesh.visible = target.n > 0;
    target.buf.needsUpdate = true;
  };
  const wickTarget = { mesh: wicks, g: wickG, buf: wickBuf, max: MAX, n: 0 };

  const wickLen = (s) => s.wick * (1 - 0.55 * s.duck);
  const wickX = (s) => (s.w > WIDE * s.scale ? -WICK_LEFT * s.w : 0);

  // A flame that would stand before or behind him on the screen ducks and leans away, and springs up again once he is past.
  const side = { x: 1, z: 0 }; // the camera's right-hand direction on the ground
  const stepDuck = (s, p, dt) => {
    const near = s.x + wickX(s) - p.x; const high = p.y - s.top;
    const gap = near * side.x + (WICK_Z - HERO_Z) * side.z;
    const covers = smooth(1.9, 1.15, Math.abs(gap)) * smooth(4.2, 2.6, Math.abs(near)) * smooth(3.2, 2.2, high) * smooth(-3.4, -2.2, high);
    const want = p.grounded && p.candle === s.id && Math.abs(near) < DUCK_REACH ? 1 : covers;
    if (want > 0.02 && want >= s.duck - 0.02) {
      s.duck = damp(s.duck, want, 20, dt); s.duckV = 0;
      s.away = damp(s.away, gap < 0 ? -1 : 1, 20, dt);
      return;
    }
    const h = Math.min(dt, 1 / 30);
    s.duckV += (290 * (want - s.duck) - 15 * s.duckV) * h;
    s.duck += s.duckV * h;
  };

  // A dog's day: pants and wags while he waits, is thrilled to be landed on, and stays content afterwards.
  const newMood = () => ({ ear: 0.1, earV: 0, squash: 0, squashV: 0, tail: 0, lick: 0.4, sway: 0, swayV: 0, nod: 0, tilt: 0, lookX: 0, lookY: 0, lids: 0.12, blinkIn: 0.4 + Math.random() * 2.5, joy: 0, met: false, wag: Math.random() * 6 });
  const stepDog = (s, c, p, dt, t) => {
    s.dog = c.dog ? Math.min(1, s.dog + dt / 0.45) : Math.max(0, s.dog - dt / 0.3);
    if (!s.dog) { s.mood = null; return; }
    const d = s.mood ??= newMood();
    const h = Math.min(dt, 1 / 30);
    const here = p.grounded && p.candle === s.id;
    if (here && !d.met) { d.met = true; d.joy = 1; d.earV += 19; d.squashV += 13; d.swayV += 5; }
    d.joy = Math.max(0, d.joy - dt / 0.9);
    const lift = dt > 0 ? clamp((s.top - s.wasTop) / dt, -8, 8) : 0; s.wasTop = s.top;
    const pant = Math.sin(t * 11 + s.seed * 30); const bounce = Math.sin(t * 5.5 + s.seed * 30);
    // Ears and tag hang on springs, so they follow whatever the candle does.
    d.earV += ((0.14 + 0.1 * bounce + 0.5 * d.joy - d.ear) * 95 - 7.5 * d.earV - lift * 5) * h; d.ear = clamp(d.ear + d.earV * h, -0.15, 2.5);
    d.squashV += (-330 * d.squash - 15 * d.squashV) * h; d.squash += d.squashV * h;
    d.swayV += (-70 * (d.sway - 0.08 * bounce) - 5 * d.swayV) * h; d.sway += d.swayV * h;
    d.wag += dt * lerp(8, 21, Math.max(d.joy, here ? 0.6 : 0)); d.tail = Math.sin(d.wag) * lerp(0.55, 1, d.joy);
    d.lick = damp(d.lick, (d.met ? 1 : 0.62) + 0.1 * pant + 0.35 * d.joy, 14, dt);
    d.nod = 0.03 * pant - 0.16 * d.joy; d.tilt = damp(d.tilt, 0.09 * Math.sin(t * 1.3 + s.seed * 9), 4, dt);
    // He watches the hero; the face is about 1.2 below the top, and the camera stands in front.
    const dx = p.x - s.x; const dy = p.y + 1 - (s.top - 0.9); const far = Math.hypot(dx, dy) + 1.5;
    d.lookX = damp(d.lookX, clamp(dx / far, -1, 1) * 0.085, 12, dt); d.lookY = damp(d.lookY, clamp(dy / far, -1, 1) * 0.08, 12, dt);
    d.blinkIn -= dt; if (d.blinkIn < -0.13) d.blinkIn = 1 + Math.random() * 2.6;
    const shut = d.joy > 0.35 ? 1 : d.blinkIn < 0 ? 1 : d.met ? 0.6 : 0.08;
    d.lids = damp(d.lids, shut, 30, dt);
  };

  const pushFlame = (s, t) => {
    const sc = s.scale;
    const dk = dark.value * (sc > 1 ? 0 : 1);
    const lit = s.red <= 0 ? 1 : s.goal ? clamp(1 - 2 * s.red, 0, 1) : outBack(1 - s.red); // out at once, up with a little jump
    const size = sc * 1.4 * lit * (1 + dk * s.gutter) * (1 + 0.42 * s.flare + (sc > 1 ? 1.5 : 0.45 * s.god)) * (1 - 0.8 * s.duck);
    tint.copy(PAL.greenGlow).lerp(PAL.redGlow, s.red);
    const a = turn.value * s.dog; const back = WICK_Z - HERO_Z;
    const x = s.x + wickX(s) - originX + 0.1 * sc - (s.dog ? Math.sin(a) * back : 0); const y = s.top + s.fall + (wickLen(s) - 0.2) * sc; const z = s.dog ? HERO_Z + Math.cos(a) * back : WICK_Z * sc;
    const hw = 1.3 * size;
    if (s.puff > 0) quads.push(QUAD.puff, x, y + (0.45 + 0.7 * (1 - s.puff)) * sc, z, 1.1 * sc, 1.1 * sc, 0, s.seed, tint, s.puff);
    if (s.red > 0.02) {
      const w = 0.85 * sc; const h = 1.45 * sc; const still = 1 - 0.75 * s.duck;
      quads.push(QUAD.smoke, x + 0.04 * sc, y + 0.1 * sc + h - 0.5, z, w, h, lerp(lean, 0.6 * s.away, s.duck), s.seed, vSmoke.setRGB(0, 0.95 * s.red * still, 0), s.red * s.glow);
    }
    if (lit < 0.03) return;
    // The quad spans -0.7..2.2 flame units, with the foot of the flame on the wick tip.
    quads.push(QUAD.flame, x, y + 0.75 / 1.45 * -hw + hw, z, hw, hw, lerp(lean + dk * s.sway, 1.1 * s.away, s.duck), s.seed, tint, s.fire * (1 - 0.6 * s.duck));
    if (dk > 0.01) quads.push(QUAD.halo, x, y + size * 0.45, z - 0.2, 3.4, 3.4, 0, 0, CANDLELIGHT, 0.2 * dk * lit * s.fire * (1 - 0.6 * s.duck));
    if (s.god > 0) quads.push(QUAD.halo, x, y + size * 0.4, z - 0.3 * sc, 4.2 * sc, 4.2 * sc, 0, 0, tint, 0.55 * s.god);
  };

  const stepSlot = (s, c, dt, t, state) => {
    const p = state.player;
    s.x = c.x; s.w = c.w; s.top = c.top; s.bottom = c.bottom;
    s.god = c.god ? 1 : 0;
    const target = c.green ? 0 : 1;
    // A red one that turns green because he sold: slower, with a ring of light, so nobody misses the joke.
    if (target !== s.goal) { s.goal = target; if (target) s.puff = 1; else s.flare = 1; if (c.fake) { s.ring = 0; s.flare = 1.4; } }
    s.puff = Math.max(0, s.puff - dt / 0.75);
    const wash = dt / (c.fake ? 0.45 : 0.26);
    s.red = target > s.red ? Math.min(target, s.red + wash) : Math.max(target, s.red - wash);
    if ((c.pump || 0) > s.lastPump + 0.15) { s.ring = 0; s.flare = 1; }
    s.lastPump = c.pump || 0;
    s.pump = s.lastPump * Math.cos((1 - s.lastPump) * 9);
    if (s.ring >= 0) { s.ring += dt / 0.55; if (s.ring > 1) s.ring = -1; }
    s.flare = damp(s.flare, 0, 4.5, dt);
    s.melt = damp(s.melt, c.melt || 0, 14, dt);
    if (c.melt > 0) s.hx = clamp(p.x - c.x, -c.w / 2, c.w / 2);

    // Telegraph: amber pulses that end on their peak at the very moment the colour flips.
    const warn = c.type === 'flip' && !c.touched ? clamp(((c.flip || 0) - 0.7) / 0.3, 0, 1) : 0;
    const alarm = warn > 0 ? (0.35 + 0.65 * warn) * (0.5 - 0.5 * Math.cos(warn * Math.PI * 3)) : 0;
    s.alarm = alarm > s.alarm ? alarm : damp(s.alarm, alarm, 16, dt);

    if (s.rise < 1) s.rise = Math.min(1, s.rise + dt / RISE_TIME);
    const reach = Math.max(s.top - state.seaY + 1.5, 6);
    s.fall = -reach * (1 - outBack(s.rise));
    // The simulation drops a rugged candle itself, so there is no extra fall here.
    s.rugT = c.type === 'rug' ? (c.rugT ?? -1) : -2;

    const f = t * (9 + 4 * s.seed) + s.seed * 40;
    const flick = 0.07 * Math.sin(f) + 0.05 * Math.sin(f * 1.73 + 1);
    s.fire = Math.max(0.2, 1 + flick + 0.28 * s.flare + 0.3 * s.god - 0.5 * warn * s.alarm);
    if (dark.value > 0) {
      // A slow draft wanders along the chart; now and then a flame gutters.
      const draft = 0.5 * Math.sin(t * 1.9 - s.x * 0.34) + 0.5 * Math.sin(t * 3.1 - s.x * 0.2 + s.seed * 6);
      const dip = Math.pow(Math.max(0, Math.sin(t * 1.1 + s.seed * 21)), 14);
      s.gutter = 0.38 + 0.14 * draft - 0.3 * dip;
      s.sway = 0.4 * draft;
      s.fire *= 1 + dark.value * (0.12 + 0.16 * draft - 0.3 * dip);
    }
    // An ember breathes slowly, and flares up when the flame is about to come back.
    s.glow = 1 + 0.16 * Math.sin(t * 2.3 + s.seed * 30) + 0.07 * Math.sin(t * 5.9 + s.seed * 11) + 1.3 * s.alarm;
    s.light = lerp(s.fire, lerp(EMBER, 0.72, dark.value) * s.glow, s.red);

    stepDuck(s, p, dt);
    stepDog(s, c, p, dt, t);
    if (s.mood) s.pump = Math.max(s.pump, 0) * 0.4 + s.mood.squash;

    if (s.red > 0.5 && s.rise >= 1) {
      s.dripIn -= dt * (1 + 9 * s.melt);
      if (s.dripIn <= 0 && c.x - p.x < 26) { s.dripIn = 0.7 + Math.random() * 1.1; spawnDrop(s, 1 + 0.3 * s.melt); }
    }
  };

  const updateDrops = (dt, seaY) => {
    let n = 0;
    for (let i = 0; i < MAX_DROPS; i += 1) {
      const d = drops[i];
      if (d.life <= 0) continue;
      d.life -= dt;
      if (d.hang > 0) d.hang -= dt; else { d.vy -= 22 * dt; d.y += d.vy * dt; }
      if (d.y < seaY || d.life <= 0) { d.life = 0; continue; }
      const st = 1 + Math.min(-d.vy * 0.05, 0.7);
      const size = d.r * (1 - 0.8 * Math.max(d.hang, 0) / 0.3);
      place(dropMesh, n, d.x - originX, d.y - (0.3 - Math.max(d.hang, 0)) * 0.4, d.z, 0, 0, 0, size, size * st, size);
      dropMesh.setColorAt(n, tint.copy(PAL.green).lerp(shared.uRed.value, d.red));
      n += 1;
    }
    dropMesh.count = Math.max(n, 1); dropMesh.visible = n > 0;
    if (n) { dropMesh.instanceMatrix.needsUpdate = true; dropMesh.instanceColor.needsUpdate = true; }
  };

  // What he collects shrinks at once and flies behind him in an arc to the money counter, top left on the screen.
  const flight = { x: 0, y: 0, z: 0, s: 1 };
  const counter = new THREE.Vector3(); const ray = new THREE.Vector3();
  const fly = (x, y, k) => {
    ray.set(x, y, HERO_Z).sub(stage.camera.position); const far = ray.length(); ray.divideScalar(far);
    const behind = 1.4 * smooth(0, 0.12, k);
    counter.set(-0.74, 0.8, 0.5).unproject(stage.camera).sub(stage.camera.position).setLength(far + 5).add(stage.camera.position);
    const go = k * k * (2 - k);
    flight.x = lerp(x + ray.x * behind, counter.x, go);
    flight.y = lerp(y + ray.y * behind, counter.y, go) + 1.1 * Math.sin(Math.PI * Math.sqrt(k)) * (1 - k);
    flight.z = lerp(HERO_Z + ray.z * behind, counter.z, go);
    flight.s = lerp(0.8, 0.3, smooth(0, 0.7, k)) * (1 - smooth(0.85, 1, k));
    return flight;
  };

  const updateCoins = (t) => {
    let n = 0;
    for (let i = 0; i < coinItems.live.length; i += 1) {
      const it = coinItems.live[i];
      if (it.pop >= POP) continue;
      const k = it.pop < 0 ? 0 : it.pop / POP;
      const y = it.y + Math.sin(t * 2.6 + it.x * 0.55) * 0.07;
      const spin = t * 3.0 - it.x * 0.45 + k * 16;
      if (it.pop >= 0) {
        const at = fly(it.x, y, k);
        if (at.s < 0.01) continue;
        place(coins, n, at.x - originX, at.y, at.z, 0, spin, 0.12, at.s, at.s, at.s);
        quads.push(QUAD.glint, at.x - originX, at.y, at.z, 1.3 * at.s, 1.3 * at.s, 0, 0, GLINT, 1.3);
        n += 1;
      } else {
        place(coins, n, it.x - originX, y, HERO_Z, 0, spin, 0.12, 1, 1, 1);
        n += 1;
        // One quick star as each face swings past the lens.
        const g = Math.pow(Math.max(Math.sin(spin + 0.9), 0), 40);
        if (g > 0.02) quads.push(QUAD.glint, it.x - originX + 0.24, y + 0.28, HERO_Z + 0.3, 0.55, 0.55, 0, 0, GLINT, 1.5 * g);
      }
    }
    coins.count = Math.max(n, 1); coins.visible = n > 0;
    if (n) coins.instanceMatrix.needsUpdate = true;
  };

  const updateGems = (t) => {
    let n = 0;
    for (let i = 0; i < gemItems.live.length; i += 1) {
      const it = gemItems.live[i];
      if (it.pop >= POP) continue;
      const k = it.pop < 0 ? 0 : it.pop / POP;
      const y = it.y + 0.1 + Math.sin(t * 1.9 + it.seed * 6) * 0.12;
      if (it.pop >= 0) {
        const at = fly(it.x, y, k);
        place(gems, n, at.x - originX, at.y, at.z, 0.28, t * 1.1 + k * 9, 0.1, at.s, at.s, at.s);
        quads.push(QUAD.glint, at.x - originX, at.y, at.z, 1.5 * at.s, 1.5 * at.s, 0, 0, ICE, 1.6);
        n += 1;
        continue;
      }
      const s = 1.25;
      const x = it.x - originX;
      place(gems, n, x, y, HERO_Z, 0.28, t * 1.1, 0.1, s, s, s);
      n += 1;
      quads.push(QUAD.halo, x, y, HERO_Z - 0.5, 1.6 * s, 1.6 * s, 0, 0, ICE, 0.2);
      for (let j = 0; j < 4; j += 1) {
        const ph = t * 0.9 + j * 0.25 + it.seed; const life = ph - Math.floor(ph);
        const a = hash(Math.floor(ph) + j * 7.1) * 6.28; const r = 0.62 * (0.4 + hash(Math.floor(ph) * 3 + j));
        const g = Math.sin(life * 3.1416);
        quads.push(QUAD.glint, x + Math.cos(a) * r, y + Math.sin(a) * r * 0.8, HERO_Z + 0.55, 0.62 * g * s, 0.62 * g * s, 0, 0, ICE, 1.9 * g * g);
      }
    }
    gems.count = Math.max(n, 1); gems.visible = n > 0;
    if (n) gems.instanceMatrix.needsUpdate = true;
  };

  const updateGod = (t, seaY) => {
    if (!god.on) return;
    const s = god.slot;
    const len = Math.max(GOD_HEIGHT * god.k, 0.6);
    s.x = god.x; s.w = 3 * GOD_SCALE; s.scale = GOD_SCALE; s.variant = god.red ? 1 : 0; s.seed = 0.31;
    s.red = god.red ? 1 : 0; s.god = 1; s.ring = -1;
    s.top = god.red ? god.baseY : god.baseY + len;
    s.bottom = god.red ? god.baseY - len : god.baseY;
    s.flare = 0.5 + 0.2 * Math.sin(t * 13);
    s.light = s.fire = 1.5 + 0.12 * Math.sin(t * 17); s.glow = 1.4;
    writeSlot(near, s, seaY);
    writeWick(s, seaY);
    pushFlame(s, t);
    tint.copy(PAL.green).lerp(PAL.red, s.red);
    const mid = (s.top + s.bottom) / 2;
    quads.push(QUAD.beam, s.x - originX, mid, -DEPTH * GOD_SCALE * 0.4, 15, len * 0.5 + 9, 0, 0, tint, 0.8);
    const tipY = god.red ? s.bottom : s.top;
    tint.copy(PAL.greenGlow).lerp(PAL.redGlow, s.red);
    quads.push(QUAD.halo, s.x - originX, tipY, 0, 13, 13, 0, 0, tint, 0.55);
  };

  // One light stands for all flames near the hero, pulled towards the camera so the side we see is lit.
  const updateLamp = (p) => {
    if (dark.value <= 0) { lamp.intensity = 0; return; }
    let sum = 1e-4; let x = 0; let y = 0; let glow = 0;
    for (let i = 0; i < live.length; i += 1) {
      const s = live[i]; const dx = s.x + wickX(s) - p.x;
      const w = (1.1 - s.red) / (0.6 + dx * dx * dx * dx * 0.12);
      sum += w; x += w * dx; y += w * (s.top + s.fall + 0.5 + s.wick); glow += w * s.light;
    }
    const eye = stage.camera.position; const ex = eye.x - p.x; const ez = eye.z - HERO_Z; const far = Math.max(Math.hypot(ex, ez), 1);
    const lx = 0.5 * x / sum + 1.8 * ex / far; const ly = lerp(y / sum, p.y + 0.9, 0.4); const lz = 1.8 * ez / far;
    lamp.position.set(p.x + lx - originX, ly, HERO_Z + lz);
    // The distance is paid back: he must stay visible at the top of a jump too.
    const dy = ly - p.y - 1.1;
    lamp.intensity = LAMP * dark.value * Math.max(glow / sum, 0.85) * clamp(lx * lx + dy * dy + lz * lz, 2, 18);
  };

  const byDistance = (a, b) => a.dist - b.dist;

  const update = (dt, t, state) => {
    frame += 1;
    time.value = t % 1000;
    dark.value = state.dark || 0;
    turn.value = stage.camera.aspect < 0.8 ? 0.42 : 0.22;
    sea.value = state.seaY;
    const heroX = state.player.x;
    const right = stage.camera.matrixWorld.elements; const flat = Math.hypot(right[0], right[2]) || 1;
    side.x = right[0] / flat; side.z = right[2] / flat;
    // Draw relative to a nearby origin so float precision holds up at x = 1500.
    originX = Math.round(heroX / 8) * 8;
    root.position.x = originX;
    const speed = lastX === null || dt <= 0 ? 0 : clamp((heroX - lastX) / dt, -30, 30);
    lastX = heroX;
    lean = damp(lean, clamp(-speed * 0.045, -0.75, 0.75), 5, dt);

    const list = state.candles;
    for (let i = 0; i < list.length; i += 1) {
      const c = list[i];
      let s = byId.get(c.id);
      // Ids can restart with a new run; a jump in x means it is a different candle.
      if (s && Math.abs(s.x - c.x) > 0.6) { byId.delete(c.id); s.id = -1; s = null; }
      if (!s) s = acquire(c, heroX);
      if (!s) continue;
      s.seen = frame;
      stepSlot(s, c, dt, t, state);
    }
    for (let i = live.length - 1; i >= 0; i -= 1) if (live[i].seen !== frame) release(i);

    near.n = 0; far.n = 0; wickTarget.n = 0;
    quads.begin(); rugs.begin(); dogs.begin();
    for (let i = 0; i < live.length; i += 1) live[i].dist = Math.abs(live[i].x - heroX - 4);
    live.sort(byDistance);
    const nearMax = god.on ? MAX_NEAR - 1 : MAX_NEAR;
    for (let i = 0; i < live.length; i += 1) {
      const s = live[i];
      writeSlot(i < nearMax && s.dist < 15 ? near : far, s, state.seaY);
      writeWick(s, state.seaY);
      pushFlame(s, t);
      if (s.mood) dogs.push(s, s.mood, s.x - originX, s.light);
      if (s.rugT > -1.5 && s.rugT < 1.5) rugs.push(s.x - originX, s.top + (s.rugT < 0 ? s.fall : 0), s.w * 0.43, s.rugT);
    }
    updateGod(t, state.seaY);
    updateLamp(state.player);

    syncItems(coinItems, state.coins, dt);
    syncItems(gemItems, state.gems, dt);
    updateCoins(t);
    updateGems(t);
    updateDrops(dt, state.seaY);

    finish(near); finish(far); finish(wickTarget);
    quads.end(); rugs.end(); dogs.end();
  };

  const previewGod = (x, baseY) => {
    god.on = true; god.x = x; god.baseY = baseY; god.k = 0; god.red = false;
    return {
      grow: (k, { red = false } = {}) => { god.on = true; god.k = clamp(k, 0, 1); god.red = red; },
      hide: () => { god.on = false; },
    };
  };

  drawDrips();
  return { update, previewGod, group: root, ready: dogs.loaded };
};

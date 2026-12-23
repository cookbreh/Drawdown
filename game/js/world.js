import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { PAL } from './palette.js';

const clamp = THREE.MathUtils.clamp;
const damp = THREE.MathUtils.damp;

// Sky stops from zenith to horizon. Teal and peach are complementary, so they pass through a pale
// sage step on purpose: a straight mix would go grey.
const NIGHT = {
  top: '#03191d', mid: '#0b4b51', sage: '#3f8f88', low: '#e08a68', hor: PAL.horizon, haze: '#b03a38',
  warmFar: [0.26, 0.20, 0.22], warmNear: [0.66, 0.60, 0.56], // brightness of the warm band away from / towards the glow
  moon: PAL.moon, seaDeep: PAL.seaDeep, sea: PAL.sea, seaHot: PAL.seaHot, grid: PAL.cream, sun: [0, 0, 0],
  key: '#ffe9cf', hemiSky: '#6fc4bd', hemiGround: '#b02a34', rim: PAL.moon, fog: [0.35, 0.034, 0.032],
  ember: [1.0, 0.34, 0.09], back: [1, 1, 1], stump: [0.100, 0.036, 0.034],
  keyI: 3.1, hemiI: 0.55, rimI: 1.15, envI: 0.55, fogK: 0.0088, curve: 1 / 6400, wind: 1, mood: 1,
  storm: 0, dawn: 0, orbit: 0, calm: 1, swell: 0, gloss: 1, vein: 1, stars: 1, aurora: 1, sunk: 0.8, streak: 0.62, pale: 0, relief: 0,
  moonX: 0, moonY: 0, moonR: 1, clear: 0, city: 0, // shift and size of the moon, cloud banks away, skyline of a far city
};
// Four openings, one per run. Only numbers differ, so switching costs nothing. They fade into the storm like night 0.
const NIGHTS = [NIGHT, { // violet dusk: a big low orange moon behind long clouds
  ...NIGHT, top: '#12082c', mid: '#3a1a66', sage: '#8c3c86', low: '#f0643e', hor: '#ff9c50', haze: '#8c2450',
  warmFar: [0.26, 0.20, 0.26], warmNear: [0.74, 0.62, 0.56], moon: '#ffa860', seaDeep: '#3e0424', sea: '#a81244', seaHot: '#ff6440',
  key: '#ffdcc4', hemiSky: '#9a80d8', hemiGround: '#9a2040', rim: '#ffb27a', fog: [0.24, 0.030, 0.070], ember: [1.0, 0.42, 0.16], stump: [0.080, 0.030, 0.052],
  mood: 0.45, stars: 0.7, aurora: 0, sunk: 0.55, streak: 1, moonX: -0.05, moonY: -0.20, moonR: 1.72, clear: 0.25,
}, { // cold and clear: aurora, a small white moon, dark ruby wax
  ...NIGHT, top: '#01071a', mid: '#052a5c', sage: '#12688c', low: '#3fa6a4', hor: '#9fe6d4', haze: '#0c3a58',
  warmFar: [0.20, 0.24, 0.28], warmNear: [0.42, 0.52, 0.56], moon: '#eef8ff', seaDeep: '#26030e', sea: '#8a0c22', seaHot: '#ff4436',
  key: '#eef4ff', hemiSky: '#66b0e0', hemiGround: '#6a1024', rim: '#bfeaff', fog: [0.022, 0.060, 0.085], ember: [0.55, 0.85, 1.0], back: [0.92, 1.0, 1.08], stump: [0.036, 0.048, 0.072],
  rimI: 1.6, mood: 0.4, stars: 2, aurora: 3.4, sunk: 0.3, streak: 0.12, vein: 0.8, gloss: 1.15, moonX: 0.12, moonY: 0.14, moonR: 0.60, clear: 0.85,
}, { // golden smog: a far city glows, the moon is half behind it
  ...NIGHT, top: '#0b1210', mid: '#33301a', sage: '#84621f', low: '#e08a2c', hor: '#ffc56c', haze: '#7c3c18',
  warmFar: [0.26, 0.21, 0.17], warmNear: [0.72, 0.60, 0.48], moon: '#ffdc94', seaDeep: '#4e0a0c', sea: '#b4201c', seaHot: '#ff7430',
  key: '#ffe6b8', hemiSky: '#c8b468', hemiGround: '#a03020', rim: '#ffd488', fog: [0.27, 0.105, 0.026], ember: [1.0, 0.60, 0.18], back: [1.05, 1.0, 0.85], stump: [0.084, 0.040, 0.022],
  mood: 0.4, stars: 0.25, aurora: 0, sunk: 0.45, streak: 0.85, moonX: -0.02, moonY: -0.27, moonR: 1.30, clear: 0.70, city: 1,
}];
// The trip: night session, the crash, sunrise, low orbit, and the finale on top of the last one.
const ZONES = [NIGHT, {
  ...NIGHT, top: '#04141a', mid: '#12363d', sage: '#1f5257', low: '#5c2c26', hor: '#a63a2a', haze: '#34151a',
  warmFar: [0.17, 0.14, 0.15], warmNear: [0.42, 0.36, 0.34], moon: '#d6e6dc', seaDeep: '#3c0610', sea: '#981526', seaHot: '#ff4d2c',
  key: '#f3fbff', hemiSky: '#6a9aa2', hemiGround: '#8a1f26', rim: '#c4ece6', fog: [0.045, 0.020, 0.023], ember: [1.0, 0.27, 0.06], back: [0.80, 0.86, 0.90], stump: [0.032, 0.066, 0.074],
  keyI: 3.9, hemiI: 0.62, rimI: 1.5, fogK: 0.0104, wind: 9, mood: 0.3,
  storm: 1, calm: 1.2, swell: 1, gloss: 1.15, vein: 0.75, stars: 0, aurora: 0, sunk: 0.4, streak: 0,
}, {
  ...NIGHT, top: '#0f6a8c', mid: '#45b4b8', sage: '#d2c49a', low: '#ff9a72', hor: '#ffc070', haze: '#ee5458',
  warmFar: [0.44, 0.32, 0.32], warmNear: [0.66, 0.56, 0.48], moon: '#fff4e2', seaDeep: '#b01436', sea: '#ff4640', seaHot: '#ff9a74', sun: [1.0, 0.66, 0.30],
  key: '#ffe0b0', hemiSky: '#a8e4da', hemiGround: '#f0785a', rim: '#ffc27a', fog: [0.42, 0.14, 0.10], ember: [1.0, 0.62, 0.22], back: [1.45, 1.35, 1.15], stump: [0.34, 0.120, 0.080],
  keyI: 3.5, hemiI: 0.60, rimI: 2.0, envI: 0.52, fogK: 0.0043, wind: 0.6, mood: 0.12,
  dawn: 1, calm: 0.55, swell: 0.34, gloss: 1.25, vein: 0.35, stars: 0, aurora: 0, sunk: 0.35, streak: 0.8, pale: 1, relief: 0.4,
}, {
  ...NIGHT, top: '#010507', mid: '#02141a', sage: '#0a3a40', low: '#2f9a94', hor: '#ffb58a', haze: '#0a2a30',
  warmFar: [0.10, 0.10, 0.10], warmNear: [0.20, 0.20, 0.20], moon: '#fff3dc',
  key: '#fffaf0', hemiSky: '#3b8288', hemiGround: '#b0382c', rim: '#fff0d2', fog: [0.004, 0.024, 0.028], ember: [1.0, 0.55, 0.26], back: [0.85, 0.90, 0.92], stump: [0.030, 0.062, 0.070],
  keyI: 4.0, hemiI: 0.40, rimI: 2.3, envI: 0.50, fogK: 0.0045, curve: 1 / 1500, wind: 0.4, mood: 0.2,
  orbit: 1, calm: 0.9, vein: 1.25, stars: 1.7, aurora: 0, sunk: 0, streak: 0, relief: 1,
}, {
  ...NIGHT, top: '#0d0a06', mid: '#33220e', sage: '#8a6430', low: '#ffcf86', hor: '#ffe2a8', haze: '#8a4a20',
  warmFar: [0.4, 0.4, 0.4], warmNear: [0.8, 0.8, 0.8], moon: '#fff0cc', seaHot: '#ffa050',
  key: '#ffe9bd', hemiSky: '#ffdca0', hemiGround: '#c06a3a', rim: '#ffdf9e', fog: [0.13, 0.066, 0.022], ember: [1.0, 0.70, 0.30], back: [1.25, 1.10, 0.90], stump: [0.090, 0.050, 0.022],
  keyI: 3.4, hemiI: 0.60, rimI: 2.3, envI: 0.58, fogK: 0.0045, curve: 1 / 1500, wind: 0.4, mood: 0,
  orbit: 1, calm: 0.9, vein: 1.25, stars: 1.2, aurora: 0, sunk: 0, streak: 0, relief: 1,
}];
const FINALE = 4;
// Mood only moves the sky stops, the moon and the fog.
const MOOD_KEYS = ['top', 'mid', 'sage', 'low', 'hor', 'haze', 'moon', 'fog'];
const BULL = { top: '#04201a', mid: '#0c5a48', sage: '#6fa765', low: '#efb566', hor: '#ffd486', haze: '#b8602f', moon: '#ffedbc', fog: [0.38, 0.09, 0.023] };
const BEAR = { top: '#070c0f', mid: '#17272b', sage: '#4a3a38', low: '#b0402c', hor: '#f0603a', haze: '#7a1a1e', moon: '#ffc3a2', fog: [0.155, 0.008, 0.010] };

// Backdrop rows: z, slot spacing, candle width, price offset, price unit, first slot, slots.
// The first two are ruins in the sea: burnt-down candles and low islands with tiny flames, far below the path.
// The last two are the distant chart: small lit candles in the haze, below eye height.
const LAYERS = [
  { z: -31, gap: 8.6, w: 3.4, off: 0, unit: 1, from: -4, n: 22 },
  { z: -56, gap: 11.5, w: 4.8, off: 0, unit: 1, from: -4, n: 23 },
  { z: -84, gap: 8.4, w: 4.4, off: -4.4, unit: 1.9, from: -5, n: 38 },
  { z: -122, gap: 10.5, w: 5.8, off: -1.8, unit: 2.9, from: -5, n: 40 },
];
const FAR = 2; // first row of the distant chart
const SLOTS = 256;
const RINGS = 6; // slot 0 is for ambient bubbles, the rest are for splash()
const KEY_DIR = new THREE.Vector3(-0.40, 1.0, 0.46).normalize();
const SUN_WHITE = new THREE.Color(1.0, 0.95, 0.87);
const EARTH_BLUE = new THREE.Color(0.30, 0.60, 1.0);
const EARTHSHINE = new THREE.Vector3(0.66, 0.13, -0.70).normalize();
const LOW_SUN = new THREE.Vector3(-0.88, 0.40, 0.16).normalize();

const f = (n) => { const s = String(+n.toFixed(6)); return /[.e]/.test(s) ? s : `${s}.0`; };

const FULLSCREEN = 'varying vec2 vUv; void main(){ vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }';

const triangle = () => {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  return g;
};

// ---------------------------------------------------------------- baked textures

const POST = new THREE.Camera();
// A texture drawn once by a shader. The texture object exists at once; `draw` fills it when the shader is ready.
const baked = (fragmentShader, w, h, { uniforms = {}, type = THREE.UnsignedByteType, wrap = THREE.RepeatWrapping, anisotropy = 1 } = {}) => {
  const rt = new THREE.WebGLRenderTarget(w, h, {
    type, wrapS: wrap, wrapT: wrap, generateMipmaps: true, depthBuffer: false,
    minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, anisotropy,
  });
  const material = new THREE.ShaderMaterial({ vertexShader: FULLSCREEN, fragmentShader, uniforms, depthTest: false, depthWrite: false });
  const mesh = new THREE.Mesh(triangle(), material);
  mesh.frustumCulled = false;
  const scene = new THREE.Scene();
  scene.add(mesh);
  const draw = (renderer) => {
    const previous = renderer.getRenderTarget();
    renderer.setRenderTarget(rt);
    renderer.render(scene, POST);
    renderer.setRenderTarget(previous);
    mesh.geometry.dispose();
    material.dispose();
  };
  return { texture: rt.texture, scene, draw };
};

const PERIODIC = `
  vec2 h2(vec2 p){ p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3))); return fract(sin(p) * 43758.5453); }
  float pn(vec2 p, float per){
    vec2 i = floor(p), k = p - i, u = k*k*k*(k*(k*6.0 - 15.0) + 10.0);
    vec2 a = h2(mod(i, per))*2.0 - 1.0, b = h2(mod(i + vec2(1,0), per))*2.0 - 1.0;
    vec2 c = h2(mod(i + vec2(0,1), per))*2.0 - 1.0, d = h2(mod(i + vec2(1,1), per))*2.0 - 1.0;
    return 1.5 * mix(mix(dot(a, k), dot(b, k - vec2(1,0)), u.x), mix(dot(c, k - vec2(0,1)), dot(d, k - vec2(1,1)), u.x), u.y);
  }
  float fbm(vec2 p, float per){
    float s = 0.0, a = 0.5;
    for (int i = 0; i < 5; i++) { s += a * pn(p, per); p *= 2.0; per *= 2.0; a *= 0.5; }
    return s;
  }`;

// Wax relief. RG = slope (dh/duv), B = height, A = distance to the nearest crack between skin plates.
const WAX_FRAG = `varying vec2 vUv; ${PERIODIC}
  vec2 cells(vec2 p, float per){
    vec2 i = floor(p), k = p - i; float a = 9.0, b = 9.0;
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      vec2 g = vec2(x, y); vec2 r = g + 0.15 + 0.7*h2(mod(i + g, per)) - k; float d = dot(r, r);
      if (d < a) { b = a; a = d; } else if (d < b) b = d;
    }
    return sqrt(vec2(a, b));
  }
  vec2 relief(vec2 uv){
    vec2 w = vec2(pn(uv*3.0, 3.0), pn(uv*3.0 + 17.0, 3.0));
    vec2 q = uv + w*0.11 + 0.020*vec2(pn(uv*8.0 + 5.0, 8.0), pn(uv*8.0 + 29.0, 8.0));
    float big = pn(q*4.0, 4.0);
    float mid = pn(q*9.0 + 3.0, 9.0);
    vec2 c = cells(q*6.0, 6.0); float edge = c.y - c.x;
    float plate = 1.0 - pow(1.0 - smoothstep(0.0, 0.62, edge), 2.0);
    float mask = smoothstep(0.05, 0.55, pn(uv*5.0 + 41.0, 5.0));
    float rope = sin(6.28318*(q.y*22.0 + big*3.0 + mid*1.4)) * mask * smoothstep(0.05, 0.3, edge);
    return vec2(0.66*big + 0.15*mid + 0.40*(plate - 0.6) + 0.003*rope, edge);
  }
  void main(){
    const float e = 1.0/512.0;
    vec2 h = relief(vUv); float x = relief(vUv + vec2(e, 0)).x, y = relief(vUv + vec2(0, e)).x;
    gl_FragColor = vec4((x - h.x)/e, (y - h.x)/e, h.x, h.y);
  }`;

const NOISE_FRAG = `varying vec2 vUv; ${PERIODIC}
  void main(){
    vec2 w = vec2(fbm(vUv*3.0 + 7.0, 3.0), fbm(vUv*3.0 + 19.0, 3.0));
    float a = fbm(vUv*4.0 + w*1.4, 4.0), b = fbm(vUv*6.0 + 31.0, 6.0), c = fbm(vUv*3.0 + w*0.6 + 53.0, 3.0);
    gl_FragColor = vec4(a, b, c, pn(vUv*4.0 + 3.0, 4.0)) * 0.9 + 0.5;
  }`;

// Eight cumulus banks (2 x 4 cells), raymarched once at startup and then used as flat sprites.
// R = light from below, G = moonlight from behind, B = depth, A = alpha.
// textureLod instead of texture: implicit gradients would force the compiler to unroll every loop.
const CLOUD_FRAG = `precision highp sampler3D; varying vec2 vUv; uniform sampler3D uVol; uniform vec4 uPuff[112];
  float n3(vec3 p){ return textureLod(uVol, p / 32.0, 0.0).r; }
  float fbm3(vec3 p){ return n3(p)*0.48 + n3(p*2.03 + 7.1)*0.27 + n3(p*4.1 + 3.7)*0.15 + n3(p*8.3 + 11.0)*0.10; }
  int first;
  float density(vec3 p){
    float m = -1.0; for (int i = 0; i < 14; i++) { vec4 s = uPuff[first + i]; m = max(m, 1.0 - length(p - s.xyz)/s.w); }
    if (m < -0.45) return 0.0;
    m = min(m, (p.y - 0.13 + 0.03*sin(p.x*7.0))*5.0);
    float n = fbm3(p*7.0 + float(first)*1.7);
    return clamp(m*2.6 + (n - 0.56)*2.7, 0.0, 1.0) * smoothstep(0.02, 0.10, p.y) * smoothstep(1.98, 1.80, abs(p.x));
  }
  float shade(vec3 p, vec3 dir){ float s = 0.0; for (int i = 1; i <= 4; i++) s += density(p + dir*float(i)*0.05); return exp(-s*0.8); }
  void main(){
    vec2 grid = vUv*vec2(2.0, 4.0), cell = floor(grid), uv = grid - cell; first = int(cell.x + cell.y*2.0)*14;
    vec3 p = vec3((uv.x*2.0 - 1.0)*2.0, uv.y, 0.52); float T = 1.0; vec3 L = vec3(0.0);
    for (int i = 0; i < 30; i++) {
      p.z -= 0.035; float d = density(p);
      if (d > 0.01) {
        float a = 1.0 - exp(-d*0.7);
        L += T*a*vec3(shade(p, normalize(vec3(-0.1, -1.0, 0.45))), shade(p, normalize(vec3(0.7, 0.62, -0.25))), 0.5 + p.z);
        T *= 1.0 - a; if (T < 0.02) break;
      }
    }
    float A = 1.0 - T;
    gl_FragColor = vec4(L / max(A, 1e-3), A);
  }`;

const cloudPuffs = () => {
  let s = 777;
  const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  return Array.from({ length: 112 }, (_, n) => {
    const i = n % 14;
    const low = i < 8;
    const x = low ? -1.5 + (3 * i) / 7 + (rnd() - 0.5) * 0.25 : (rnd() - 0.5) * 1.7;
    const arch = Math.max(1 - (x * x) / 3, 0.1);
    const radius = (low ? 0.24 + 0.10 * rnd() : 0.15 + 0.14 * rnd()) * (0.5 + 0.55 * arch);
    const y = low ? 0.13 + radius * 0.4 : 0.32 + arch * 0.34 * rnd();
    return new THREE.Vector4(x, Math.min(y, 0.93 - radius), (rnd() - 0.5) * 0.35, radius);
  });
};

const randomVolume = () => {
  const n = 32;
  const data = new Uint8Array(n * n * n);
  let s = 1337;
  for (let i = 0; i < data.length; i++) { s = (s * 16807) % 2147483647; data[i] = s & 255; }
  const tex = new THREE.Data3DTexture(data, n, n, n);
  tex.format = THREE.RedFormat;
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = tex.wrapR = THREE.RepeatWrapping;
  tex.unpackAlignment = 1;
  tex.needsUpdate = true;
  return tex;
};

// Rows 2-3: bottom, top, green, random of the distant chart.
// Rows 0-1: the light each ruin throws on the sea: x, z, strength, width.
const priceTable = (pools) => {
  const data = new Float32Array(SLOTS * 4 * 4);
  let s = 90210;
  const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  pools.forEach((row, l) => row.forEach((pool, i) => data.set(pool, (l * SLOTS + i) * 4)));
  LAYERS.forEach((layer, l) => {
    if (l < FAR) return;
    const close = [];
    let p = 0;
    let v = 0;
    for (let i = 0; i < SLOTS; i++) {
      v = v * 0.55 + (rnd() - 0.5) * 2.6 + (rnd() < 0.08 ? (rnd() - 0.5) * 5 : 0);
      p = p * 0.93 + v;
      close.push(p);
    }
    for (let i = 0; i < 20; i++) close[SLOTS - 1 - i] = THREE.MathUtils.lerp(close[0], close[SLOTS - 1 - i], i / 20);
    for (let i = 0; i < SLOTS; i++) {
      const o = close[(i + SLOTS - 1) % SLOTS];
      const c = close[i];
      const mid = (o + c) / 2;
      const half = Math.max(Math.abs(c - o) * 0.75, 1.3 + rnd() * 1.1);
      const at = (l * SLOTS + i) * 4;
      data.set([layer.off + (mid - half) * layer.unit, layer.off + (mid + half) * layer.unit, c >= o ? 1 : 0, rnd()], at);
    }
  });
  const tex = new THREE.DataTexture(data, SLOTS, 4, THREE.RGBAFormat, THREE.FloatType);
  tex.needsUpdate = true;
  return tex;
};

// ---------------------------------------------------------------- shared GLSL

// uCurve bends the far sea down: it lowers the horizon, frees sky for the moon and makes the planet in orbit.
const SKY = `
  uniform vec3 uTop, uMid, uSage, uLow, uHor, uHaze, uMoonCol, uMoonDir, uWarmFar, uWarmNear, uSunDir, uSunCol, uBack;
  uniform vec2 uGlowAz; uniform vec4 uBolt; // azimuth, seed, bolt brightness, sky flash
  uniform float uTime, uHeat, uMood, uSeaY, uFogK, uStorm, uDawn, uOrbit, uFinale, uDip, uDark, uOut;
  // The smooth part of the sky. Sea reflections and fog use the same function, so seams cannot show.
  vec3 skyBase(vec3 d){
    float level = max(length(d.xz), 1e-4), nearMoon = smoothstep(-0.35, 1.0, dot(d.xz, uGlowAz)/level);
    float e = d.y - 0.035*nearMoon + 0.018;
    vec3 warm = mix(uHaze, uHor, smoothstep(-0.115, -0.035, e));
    warm = mix(warm, uLow, smoothstep(-0.045, 0.02, e));
    warm *= mix(uWarmFar, uWarmNear, nearMoon);
    vec3 cool = mix(uSage*mix(0.40, 0.85, nearMoon), uMid, smoothstep(0.02, 0.10, e));
    cool = mix(cool, uTop, smoothstep(0.08, 0.46, e));
    vec3 c = mix(warm, cool, smoothstep(-0.040, 0.056, e));
    if (uDawn > 0.001) { float s = max(dot(d, uSunDir), 1e-4); c += uSunCol*(pow(s, 9.0)*0.10 + pow(s, 70.0)*0.24)*uDawn; }
    if (uOrbit > 0.001) {
      // Space: black, then the thin shell of air along the limb of the planet.
      float a = d.y + uDip, up = max(a, 0.0), dn = max(-a, 0.0), lit = 0.35 + 0.65*nearMoon;
      vec3 air = vec3(0.05, 0.42, 0.42)*(exp(-up*26.0)*0.62 + exp(-up*8.0)*0.07)*exp(-dn*13.0)*0.8 + vec3(1.0, 0.62, 0.40)*0.70*exp(-up*95.0)*exp(-dn*90.0);
      c = mix(c, uTop + air*lit*(1.0 - 0.93*uDark) + uFinale*uHor*vec3(0.105, 0.070, 0.030)*(0.25 + 0.75*nearMoon), uOrbit);
    }
    if (uBolt.w > 0.001) {
      float s = max(dot(d.xz, vec2(sin(uBolt.x), -cos(uBolt.x)))/level, 0.0);
      c += vec3(0.30, 0.56, 0.54)*uBolt.w*(0.08 + 0.20*pow(s, 9.0));
    }
    return c;
  }
  float fogAmount(float l){ float k = l*uFogK; return 1.0 - exp(-k*k); }
`;

const CHART = `
  float alight(float id){ return step(0.62, fract(id*0.618034 + 0.31)); } // burnt candles that still burn in the storm
  uniform highp sampler2D uPrices; uniform float uBase[4];
  uniform float uAnchor, uSeaLevel; // uSeaLevel == uSeaY; own name so this chunk combines with SKY
  const vec2 RUN[4] = vec2[4](${LAYERS.map((l) => `vec2(${f(l.from)}, ${f(l.n)})`).join(', ')});
  // Every object keeps its own slot until that slot leaves the picture, so shapes never swap in view.
  float slotOf(float id, int l){ float b = uBase[l] + RUN[l].x; return b + mod(id - b, RUN[l].y); }
  const vec4 LAY[4] = vec4[4](${LAYERS.map((l) => `vec4(${f(l.z)}, ${f(l.gap)}, ${f(l.w)}, ${f(l.unit)})`).join(', ')});
  uniform vec3 uMoonAz; // z widens the gap as the moon grows
  uniform float uCurve;
  vec4 price(float slot, int layer){ return texelFetch(uPrices, ivec2(int(mod(slot, ${f(SLOTS)})), layer), 0); }
  // Same row, anchored in the world: x = bottom, y = top, z = 1 green, 0 red, w = random.
  vec4 candle(float slot, int layer){
    vec4 p = price(slot, layer);
    p.xy += uAnchor;
    vec2 d = vec2(slot*LAY[layer].y, LAY[layer].x) - cameraPosition.xz; float l = length(d);
    p.xy += max(uSeaLevel + LAY[layer].z*1.1 - p.y, 0.0);
    p.xy -= max(p.y - uAnchor + 2.4, 0.0)*0.62;
    // Under the moon they sink further, until only the tips cross it.
    p.xy -= max(p.y - uAnchor + 2.6, 0.0)*0.8*smoothstep(0.90 - uMoonAz.z, 0.975 - uMoonAz.z*0.5, dot(d/l, uMoonAz.xy));
    return p;
  }
`;

// ---------------------------------------------------------------- sky and moon

const SKY_VERT = `varying vec2 vTan; varying vec3 vDir;
  void main(){
    vTan = position.xy / vec2(projectionMatrix[0][0], projectionMatrix[1][1]);
    vDir = vec3(vTan, -1.0) * mat3(viewMatrix);
    gl_Position = vec4(position.xy, 1.0, 1.0);
  }`;

const SKY_FRAG = `${SKY}
  uniform sampler2D uNoise, uMoonMap; uniform vec4 uMoonTan; uniform vec2 uMoonRot;
  varying vec2 vTan; varying vec3 vDir;
  float h1(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x*p.y); }
  uniform sampler2D uCrater; uniform vec4 uMoonLit; // light direction, strength of the baked crater relief
  vec3 moon(vec2 q, float r2){
    q = vec2(q.x*uMoonRot.x + q.y*uMoonRot.y, q.y*uMoonRot.x - q.x*uMoonRot.y);
    float z = sqrt(max(1.0 - r2, 0.0)); vec3 n = vec3(q, z);
    // Tilt the globe so the dark seas sit in the upper middle, as in the familiar near side.
    float lat = asin(clamp(n.y*0.98 + n.z*0.17, -1.0, 1.0));
    float lon = atan(n.x, n.z*0.98 - n.y*0.17);
    vec2 uv = vec2(0.462 + lon*0.159155, 0.5 + lat*0.31831);
    vec3 fine = texture2D(uMoonMap, uv, -0.6).rgb;
    float broad = textureLod(uMoonMap, uv, 3.6).r;
    const vec2 e = vec2(0.0016, 0.0032);
    float bx = textureLod(uMoonMap, uv + vec2(e.x, 0.0), 1.2).r - textureLod(uMoonMap, uv - vec2(e.x, 0.0), 1.2).r;
    float by = textureLod(uMoonMap, uv + vec2(0.0, e.y), 1.2).r - textureLod(uMoonMap, uv - vec2(0.0, e.y), 1.2).r;
    float sea = smoothstep(0.11, 0.26, broad), rough = mix(0.45, 1.0, sea);
    vec3 bump = vec3(-bx, -by, 0.0)*0.55*z; float pits = 0.0;
    if (uMoonLit.w > 0.001) {
      // The photo runs out of pixels on a huge moon, so real crater relief takes over.
      vec2 s = q * (r2 > 1e-5 ? acos(z)/sqrt(r2) : 1.0);
      vec4 k1 = texture2D(uCrater, s*0.36 + vec2(0.13, 0.41)), k2 = texture2D(uCrater, s.yx*1.15 + 0.27);
      bump += vec3(-(k1.xy*0.030 + k2.yx*0.012)*rough, 0.0)*uMoonLit.w; pits = (k1.z*0.7 + k2.z*0.5)*uMoonLit.w;
    }
    vec3 N = normalize(n + bump);
    float lit = clamp(dot(N, normalize(uMoonLit.xyz))*0.98 + 0.14, 0.0, 1.0);
    float alb = mix(0.36, 1.0, sea) * mix(0.50, 1.42, smoothstep(0.05, 0.50, fine.r)) * (1.0 + 0.5*pits);
    vec3 tint = mix(vec3(0.86, 0.70, 0.60), vec3(1.0, 0.90, 0.70), sea);
    vec3 c = tint * alb * (0.10 + 1.16*pow(max(lit, 1e-4), 0.8));
    c += vec3(1.0, 0.62, 0.42) * pow(max(1.0 - z, 1e-4), 3.0) * 0.22;
    return c * uMoonCol * vec3(1.08, 0.96, 0.85);
  }
  uniform sampler2D uCloud; uniform float uPixel, uStars, uAurora, uSunk, uStreak, uPale, uDrift, uClear, uCity;
  // One row of cumulus around the horizon. Each cloud spans two slots, so neighbours overlap.
  void bank(inout vec3 c, vec3 air, float az, float e, float slots, float base, float seed, float fade, float moonlight){
    float x = az*slots + seed*3.3 + uDrift*0.0025*seed, lod = max(log2(256.0*slots/uPixel), 0.0);
    for (int i = 1; i >= 0; i--) {
      float id = floor(x) - float(i), k = h1(vec2(id, seed)), k2 = h1(vec2(id + 0.5, seed + 4.0));
      vec2 uv = vec2((x - id)*0.5, (e - base)*slots*2.0/(mix(0.70, 1.35, k)*(1.0 + 0.55*uStorm))); if (uv.y <= 0.0 || uv.y >= 1.0) continue;
      if (k2 > 0.5) uv.x = 1.0 - uv.x;
      vec4 t = textureLod(uCloud, (uv*vec2(0.99, 0.96) + vec2(0.005, 0.02) + vec2(step(0.5, fract(k*7.0)), floor(fract(k2*5.0)*3.99)))*vec2(0.5, 0.25), lod);
      vec3 lit = mix(uHaze*0.85, uMid*1.1 + uLow*0.10, smoothstep(0.25, 0.85, uv.y))*(0.35 + 0.65*t.b) + uLow*vec3(1.0, 0.60, 0.52)*t.r*0.50*(0.55 + 0.45*moonlight);
      lit += uMoonCol*vec3(1.0, 0.82, 0.62)*t.g*(0.10 + 0.95*moonlight)*(1.0 - 0.82*uStorm) + vec3(0.42, 0.62, 0.60)*uBolt.w*t.g;
      c = mix(c, mix(lit, air, min(fade + 0.75*smoothstep(0.42, 0.10, uv.y), 1.0)), t.a);
    }
  }
  float jag(float y, float s){
    float v = 0.0, a = 1.0;
    for (int i = 0; i < 4; i++) { float k = floor(y); v += a*(mix(h1(vec2(k, s)), h1(vec2(k + 1.0, s)), y - k) - 0.5); y *= 2.3; a *= 0.52; s += 3.7; }
    return v;
  }
  vec3 bolt(float az, float e){
    float y = (e + 0.10)*24.0, s = uBolt.y, x = az - uBolt.x, w = 0.0011;
    float trunk = abs(x - jag(y*0.7, s)*0.075), g = w/(trunk + w*0.4) + 0.0013/(trunk + 0.012);
    for (int i = 0; i < 3; i++) {
      float k = s + float(i)*5.3, y0 = 2.0 + 4.0*h1(vec2(k, 1.0)), side = h1(vec2(k, 2.0)) > 0.5 ? 1.0 : -1.0, len = y0 - y;
      if (len < 0.0) continue;
      float b = abs(x - jag(y0*0.7, s)*0.075 - side*len*0.022 - (jag(y*1.1, k) - jag(y0*1.1, k))*0.05);
      g += 0.45*w/(b + w*0.5)*smoothstep(2.6, 0.6, len);
    }
    return vec3(0.80, 1.0, 0.94)*g*uBolt.z*4.6;
  }
  // Home, seen from the moon: small, blue, with tiny lights on the night side.
  uniform vec4 uEarth; // centre and radius on the screen, strength
  vec3 earth(vec3 c, vec2 p){
    float q2 = dot(p, p), q = sqrt(q2), edge = fwidth(q);
    float shine = smoothstep(-1.1, 0.9, dot(p, vec2(-0.90, 0.36))/max(q, 1.0));
    c += vec3(0.05, 0.24, 0.62)*(exp(-max(q - 1.0, 0.0)*7.0)*0.75 + exp(-max(q - 1.0, 0.0)*1.7)*0.09)*(0.15 + 0.85*shine)*uEarth.w;
    float inside = (1.0 - smoothstep(1.0 - edge, 1.0 + edge*0.5, q))*uEarth.w;
    if (inside <= 0.0) return c;
    float z = sqrt(max(1.0 - q2, 0.0)); vec3 n = vec3(p, z);
    float day = smoothstep(-0.10, 0.55, dot(n, normalize(vec3(-0.74, 0.30, 0.46))));
    vec2 g = vec2(atan(n.x*0.94 + n.y*0.34, z)*0.30 + uTime*0.0016, asin(clamp(n.y*0.94 - n.x*0.34, -1.0, 1.0))*0.34 + 0.37);
    float ground = smoothstep(0.50, 0.57, textureLod(uNoise, g*0.9, 1.0).r*0.7 + textureLod(uNoise, g*3.1, 1.0).g*0.3);
    float cloud = smoothstep(0.47, 0.70, textureLod(uNoise, g*vec2(1.3, 2.6) + vec2(uTime*0.0011, 0.5), 0.0).g*0.62 + textureLod(uNoise, g*vec2(4.2, 7.0), 0.0).r*0.38);
    vec3 e = mix(vec3(0.006, 0.075, 0.27), mix(vec3(0.05, 0.15, 0.06), vec3(0.34, 0.22, 0.10), smoothstep(0.2, 0.7, textureLod(uNoise, g*2.0, 1.0).b)), ground*0.85);
    e = mix(e, vec3(0.88, 0.95, 1.0), cloud*0.88)*(0.012 + 1.25*day);
    e += vec3(1.0, 0.46, 0.12)*0.8*ground*(1.0 - cloud)*(1.0 - smoothstep(0.0, 0.10, day))*step(0.60, textureLod(uNoise, g*23.0, 0.0).b);
    e += vec3(0.10, 0.42, 1.0)*pow(1.0 - z, 2.2)*(0.05 + 1.1*day);
    return mix(c, e, inside);
  }
  void main(){
    vec3 d = normalize(vDir);
    vec3 c = skyBase(d);
    float e = d.y, az = atan(d.x, -d.z);
    vec2 q = (vTan - uMoonTan.xy) / uMoonTan.z; float r2 = dot(q, q), r = sqrt(r2);
    float vis = uMoonTan.w;

    float high = max(smoothstep(0.02, 0.16, e), uOrbit*smoothstep(0.012, 0.09, e + uDip)) * max(uStars, 0.9*uDark);
    if (high > 0.0) {
      vec2 sph = vec2(az, asin(clamp(e, -1.0, 1.0))); float away = smoothstep(mix(1.2, 1.02, uOrbit), mix(3.0, 1.5, uOrbit), r + 3.0*(1.0 - vis));
      vec2 g = sph*52.0, id = floor(g); float k = h1(id);
      vec2 o = g - id - 0.2 - 0.6*vec2(h1(id + 3.1), h1(id + 7.7));
      float s = step(0.62, k) * pow(h1(id + 1.7), 5.0) * (0.65 + 0.35*sin(uTime*(1.0 + 3.0*k) + k*40.0));
      c += vec3(0.85, 1.0, 0.96) * s * high * 2.4 * exp(-dot(o, o)*420.0) * away;
      if (uOrbit > 0.001) {
        // Milky way: a tilted band with dust lanes, and a finer star field that thickens inside it.
        const vec3 mn = vec3(0.461, -0.864, 0.202), m1 = vec3(0.258, -0.087, -0.962), m2 = vec3(0.849, 0.496, 0.183);
        float w = dot(d, mn); vec2 mu = vec2(atan(dot(d, m2), dot(d, m1)), w);
        float cl = texture2D(uNoise, mu*vec2(0.42, 1.5) + 0.2).r*0.6 + texture2D(uNoise, mu*vec2(1.7, 5.0)).g*0.4;
        float lane = smoothstep(0.42, 0.66, texture2D(uNoise, mu*vec2(0.8, 3.4) + vec2(0.4, 0.1)).b);
        float band = exp(-w*w*46.0);
        vec3 way = mix(vec3(0.030, 0.105, 0.110), vec3(0.34, 0.27, 0.20), smoothstep(0.42, 0.78, cl)*exp(-w*w*150.0));
        c += way * band * (0.25 + 1.1*smoothstep(0.30, 0.75, cl)) * (1.0 - 0.72*lane) * uOrbit * away * smoothstep(0.0, 0.12, e + uDip) * (1.0 - 0.6*uFinale) * (1.0 - 0.80*uDark);
        vec2 g2 = sph*118.0, i2 = floor(g2); float k2 = h1(i2 + 11.0);
        vec2 o2 = g2 - i2 - 0.2 - 0.6*vec2(h1(i2 + 5.1), h1(i2 + 9.3));
        c += mix(vec3(1.0, 0.86, 0.70), vec3(0.72, 1.0, 1.0), k2) * step(0.70 - 0.55*band, k2) * pow(h1(i2 + 2.9), 7.0) * exp(-dot(o2, o2)*120.0) * 0.8 * high * away * uOrbit;
      }
    }

    // Halo: a tight glow hugging the limb, then a wide soft one.
    float o = max(r - 1.0, 0.0);
    float air = vis*(0.9 + 0.35*uHeat)*(1.0 - 0.55*uPale);
    c *= 1.0 + 1.5*exp(-o*1.5)*air*(1.0 - 0.6*uOrbit);
    c += uMoonCol*vec3(1.0, 0.90, 0.72)*(0.20*exp(-o*9.0) + 0.045*exp(-o*2.2) + uFinale*0.20*exp(-o*3.6))*air;

    float edge = fwidth(r);
    float disc = (1.0 - smoothstep(1.0 - edge*1.4, 1.0 + edge*0.4, r)) * vis;
    if (disc > 0.0) {
      vec3 m = moon(q*0.999, min(r2, 0.998));
      m = mix(m, skyBase(d)*0.72 + m*0.52, uPale) * (1.0 - 0.17*uOrbit);
      float sunk = 1.0 - smoothstep(-0.075, 0.02, e);
      c = mix(c, mix(m, skyBase(d)*1.25 + m*0.30, sunk*uSunk), disc);
    }
    // With the plug pulled only a thin cold edge of the moon is left.
    c += vec3(0.16, 0.27, 0.27)*uDark*vis*(1.0 - 0.75*uPale)*exp(-abs(r - 0.994)*mix(70.0, 26.0, step(1.0, r)))*(0.25 + 0.75*smoothstep(0.7, -0.9, dot(q/max(r, 1e-3), vec2(0.72, -0.60))));
    if (uEarth.w > 0.001) c = earth(c, (vTan - uEarth.xy)/uEarth.z);
    if (uDawn > 0.001) {
      float s = dot(d, uSunDir);
      c += vec3(1.0, 0.80, 0.50)*uDawn*(1.0 - uDark)*(2.6*smoothstep(0.99925, 0.99945, s) + 0.30*exp((s - 1.0)*600.0));
    }

    // Long stratus streaks, lit coral from the molten sea below and ivory near the moon.
    if (uStreak > 0.001) {
      vec2 uv = vec2(az*0.42 + uTime*0.0016, e*2.7);
      float n = texture2D(uNoise, uv*vec2(0.9, 1.9)).r*0.65 + texture2D(uNoise, uv*vec2(2.3, 5.2) + vec2(-uTime*0.0022, 0.31)).g*0.35;
      float band = smoothstep(-0.07, 0.0, e) * (1.0 - smoothstep(0.10, 0.34, e));
      float cl = smoothstep(0.50, 0.80, n + 0.05*uHeat + 0.06*uDawn) * band;
      vec3 lit = mix(uLow*0.55, uMid*1.5 + uLow*0.05, smoothstep(-0.03, 0.07, e)*(1.0 - uDawn)) + uMoonCol*vec3(1.0, 0.8, 0.6)*0.30*exp(-o*2.0)*vis;
      lit += uSunCol*vec3(1.0, 0.72, 0.62)*0.55*uDawn*(0.35 + 0.65*smoothstep(0.75, 1.0, dot(d, uSunDir)));
      c = mix(c, lit, cl*uStreak);
    }

    // A far city: towers like candlesticks with lit windows, drowned in their own glow.
    if (uCity > 0.001 && e < 0.17) {
      float glow = exp(-abs(e + 0.02)*16.0);
      c += uHor*vec3(1.0, 0.62, 0.30)*glow*(0.12 + 0.20*exp(-pow(abs(az - 0.35)*1.6, 2.0)))*uCity*(1.0 - 0.8*uDark);
      for (int i = 0; i < 2; i++) {
        float n = i == 0 ? 34.0 : 21.0, x = az*n + float(i)*0.37, id = floor(x), k = h1(vec2(id, 3.0 + float(i))), k2 = h1(vec2(id, 8.0)), q1 = abs(x - id - 0.5);
        float town = exp(-pow(abs(az - 0.42)*1.15, 2.0)), top = -0.050 + (0.018 + 0.105*k*k*town)*(i == 0 ? 1.0 : 0.72), w = 0.24 + 0.20*k2, px = n/uPixel;
        float body = (1.0 - smoothstep(w - px, w + px, q1))*(1.0 - smoothstep(top - 0.0012, top + 0.0012, e)), mast = (1.0 - smoothstep(0.02, 0.02 + px*1.5, q1))*(1.0 - smoothstep(top + 0.016, top + 0.018, e))*step(0.45, k);
        vec2 win = vec2((x - id)*9.0, e*430.0), wi = floor(win), wf = abs(fract(win) - 0.5);
        float lit = step(0.73, h1(wi + id*7.0))*step(wf.x, 0.30)*step(wf.y, 0.26)*step(q1, w - 0.05)*step(uOut, h1(wi.yx + id));
        vec3 wall = mix(uHaze*(i == 0 ? 0.46 : 0.17), uHor*vec3(1.0, 0.6, 0.3)*0.55, smoothstep(0.02, -0.055, e)*0.7)*(1.0 - 0.9*uDark);
        c = mix(c, wall + vec3(1.0, 0.66, 0.24)*lit*body*(i == 0 ? 0.55 : 1.0), max(body, mast)*uCity*0.94);
      }
    }

    // The crash: a low ceiling racing overhead, lit dirty red from below and white by the strikes.
    if (uStorm > 0.001) {
      vec2 p = d.xz/(abs(e + 0.05) + 0.11)*0.085 + vec2(-uDrift*0.0042, uDrift*0.0011), in1 = normalize(d.xz)*0.020;
      float n1 = texture2D(uNoise, p).r, n1b = texture2D(uNoise, p - in1).r;
      vec2 p2 = p*2.4 + n1*0.22 + vec2(-uDrift*0.003, 0.0);
      float n2 = texture2D(uNoise, p2).g, n2b = texture2D(uNoise, p2 - in1*1.3).g, n3 = texture2D(uNoise, p*6.4 - n2*0.14).b;
      float den = n1*0.52 + n2*0.31 + n3*0.17, thick = smoothstep(0.32, 0.66, den);
      float relief = clamp(0.5 + (n1 - n1b)*2.6 + (n2 - n2b)*1.5, 0.0, 1.0); // bellies that face the viewer catch the light
      vec3 roof = mix(uTop*0.9 + uMid*0.16, uSage*1.25, relief*relief*(0.40 + 0.60*thick));
      float under = exp(-max(e + 0.05, 0.0)*27.0);
      roof = mix(roof*mix(1.0, 1.35, smoothstep(0.10, 0.30, e)), uHor*vec3(0.56, 0.40, 0.36)*(0.08 + 0.85*relief), under);
      float hole = smoothstep(0.60, 0.42, den)*exp(-o*1.6)*vis;
      roof += uMoonCol*vec3(0.86, 1.0, 0.98)*(0.30*hole + 0.55*relief*exp(-o*3.0)*vis*smoothstep(0.66, 0.46, den));
      float s = max(cos(az - uBolt.x), 0.0);
      roof += vec3(0.42, 0.80, 0.76)*uBolt.w*(0.20 + 0.28*pow(s, 5.0) + 0.65*pow(s, 60.0))*(0.12 + 1.6*relief*relief);
      float cover = smoothstep(-0.095, -0.02, e)*(1.0 - 0.80*hole*disc*smoothstep(0.02, 0.10, e));
      c = mix(c, roof, cover*uStorm);
      if (uBolt.z > 0.001) c += bolt(az, e)*uStorm;
    }

    if (e < 0.10 + 0.05*uStorm && uOrbit < 0.995) {
      vec3 air = skyBase(d), before = c; float ml = exp(-o*0.9)*vis;
      bank(c, air, az, e, 3.4, -0.100, 1.0, 0.26, ml);
      bank(c, air, az, e, 5.6, -0.104, 2.0, 0.08, ml);
      c = mix(c, before, max(uOrbit, uClear));
    }

    // Slow aurora curtains, greener when the chart is green.
    if (uAurora > 0.001) {
      float cur = texture2D(uNoise, vec2(az*0.34 + uTime*0.003 + e*0.5, 0.17 + e*0.6)).b;
      float ray = texture2D(uNoise, vec2(az*1.5 - uTime*0.005 + e*0.9, 0.6 + e*0.25)).g;
      float aur = smoothstep(0.35, 1.10, cur) * (0.35 + 0.9*ray) * smoothstep(0.035, 0.10, e) * (1.0 - smoothstep(0.14, 0.42 + 0.10*min(uAurora - 1.0, 1.5)*step(1.0, uAurora), e));
      if (uAurora > 1.0) { float fold = texture2D(uNoise, vec2(az*3.0 + cur*0.42 + uTime*0.004, 0.3 + e*0.10)).r; aur *= mix(1.0, 0.25 + 1.6*smoothstep(0.38, 0.72, fold), min(uAurora - 1.0, 1.0)); }
      c += mix(mix(vec3(0.02, 0.30, 0.24), vec3(0.26, 0.10, 0.44), smoothstep(0.16, 0.40, e)*clamp(uAurora - 1.0, 0.0, 1.0)), vec3(0.16, 0.46, 0.10), max(uMood, 0.0)) * aur * max(0.42 + 0.22*uMood + 0.2*uHeat, 0.0) * (1.0 - disc) * uAurora;
    }
    gl_FragColor = vec4(max(c, 0.0), 1.0);
  }`;

const ENV_FRAG = `${SKY}
  varying vec3 vP; uniform vec3 uEnvSea, uEnvKey;
  float box(vec3 d, vec3 c, vec2 s, float soft){
    vec3 r = normalize(cross(vec3(0,1,0), c)), u = cross(c, r); float k = dot(d, c); if (k <= 0.0) return 0.0;
    vec2 p = abs(vec2(dot(d, r), dot(d, u))/k) - s; return 1.0 - smoothstep(0.0, soft, max(p.x, p.y));
  }
  void main(){
    vec3 d = normalize(vP);
    vec3 up = skyBase(vec3(d.x, d.y*0.55, d.z));
    vec3 down = mix(uEnvSea*0.78, uEnvSea*0.24, smoothstep(0.0, -0.8, d.y));
    vec3 c = mix(down, up, smoothstep(-0.06, 0.03, d.y));
    c += mix(vec3(0.05, 0.17, 0.17), uMid*0.5, uDawn) * smoothstep(0.1, 1.0, d.y);
    c += uSunCol * 1.1 * uDawn * smoothstep(0.86, 1.0, dot(d, normalize(vec3(uSunDir.x, 0.10, uSunDir.z))));
    c += uEnvKey * 7.0 * box(d, normalize(vec3(-0.55, 0.85, 0.62)), vec2(0.42, 0.22), 0.16);
    c += vec3(0.62, 0.95, 0.92) * 3.0 * box(d, normalize(vec3(-0.95, 0.30, -0.10)), vec2(0.14, 0.55), 0.18);
    c += vec3(1.0, 0.50, 0.30) * 1.0 * box(d, normalize(vec3(0.70, -0.10, 0.75)), vec2(0.60, 0.12), 0.20);
    c += vec3(1.0, 0.92, 0.78) * 1.1 * smoothstep(0.80, 0.99, dot(d, normalize(vec3(uMoonDir.x, 0.22, uMoonDir.z))));
    gl_FragColor = vec4(c, 1.0);
  }`;

// ---------------------------------------------------------------- sea

// Rolling swell: height and slope. Storm waves are exp(sin), so crests are sharp and troughs wide; they stay
// low along the chart itself, where the player has to judge the distance.
const SWELL = `
  uniform float uWave, uSwell;
  vec3 swells(vec2 p){
    vec3 r = vec3(sin(p.x*0.11 + uWave*0.42)*0.13 + sin(p.x*0.047 - p.y*0.13 + uWave*0.31)*0.13, cos(p.x*0.11 + uWave*0.42)*0.0143, 0.0);
    if (uSwell > 0.001) {
      float k = uSwell*mix(0.30, 1.0, smoothstep(2.0, 16.0, abs(p.y)));
      vec3 w1 = vec3(0.150, -0.085, 1.15), w2 = vec3(0.062, 0.190, 0.90), w3 = vec3(0.290, 0.130, 1.70);
      float a1 = dot(vec3(p, uWave), w1), a2 = dot(vec3(p, uWave), w2), a3 = dot(vec3(p, uWave), w3);
      float h1 = 1.45*exp(sin(a1) - 1.0), h2 = 1.10*exp(sin(a2) - 1.0), h3 = 0.42*exp(sin(a3) - 1.0);
      r += k*vec3(h1 + h2 + h3 - 1.35, h1*cos(a1)*w1.xy + h2*cos(a2)*w2.xy + h3*cos(a3)*w3.xy);
    }
    return r;
  }`;

const SEA_VERT = `${SWELL}
  uniform sampler2D uWax; uniform float uSeaY, uCurve; uniform vec3 uOrigin; uniform vec2 uYaw;
  varying vec3 vW; varying vec2 vP;
  void main(){
    vec2 p = vec2(position.x*uYaw.x - position.z*uYaw.y, position.x*uYaw.y + position.z*uYaw.x) + uOrigin.xz;
    float l = distance(p, cameraPosition.xz);
    float h = textureLod(uWax, p*0.019 + uWave*vec2(0.0036, 0.0021), 2.0 + l*0.02).b;
    float y = uSeaY + (h*0.62 + swells(p).x) * exp(-l*0.012) - l*l*uCurve;
    vP = p; vW = vec3(p.x, y, p.y);
    gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
  }`;

const SEA_FRAG = `${SKY} ${CHART} ${SWELL}
  uniform sampler2D uWax, uNoise; uniform float uDetail, uCalm, uGloss, uVein, uDead; uniform vec3 uArm; uniform vec3 uSeaDeep, uSea, uSeaHot, uKeyDir, uKeyCol;
  uniform vec4 uRing[${RINGS}]; uniform int uRings;
  varying vec3 vW; varying vec2 vP;
  float hs(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x*p.y); }
  // Light of the tiny flames on the wax: a pool around each island and a broken path towards the eye.
  float pools(vec2 g, float broken){
    float sum = 0.0;
    for (int l = 0; l < ${FAR}; l++) {
      vec4 L = LAY[l]; float a = vP.y - L.x; if (a < -9.0 || a > 24.0) continue;
      float x = cameraPosition.x + (vP.x - cameraPosition.x)*(L.x - cameraPosition.z)/(vP.y - cameraPosition.z) + g.x*7.0;
      float s0 = floor(x/L.y);
      for (int i = 0; i < 2; i++) {
        float slot = s0 + float(i); vec4 p = texelFetch(uPrices, ivec2(int(mod(slot, RUN[l].y)), l), 0); p.z = max(p.z, -p.z*max(uDark, uStorm*alight(mod(slot, RUN[l].y)))); if (p.z < 0.01) continue;
        float dx = (x - slot*L.y - p.x)/p.w; vec2 o = vP - vec2(slot*L.y + p.x, L.x + p.y);
        sum += p.z*(exp(-dx*dx*1.6)*exp(-max(a, 0.0)*0.105)*step(0.0, a)*smoothstep(24.0, 12.0, a)*broken + 0.75*exp(-dot(o, o)/(p.w*p.w*2.6)));
      }
    }
    return sum;
  }
  // Slow drips: one ring per cell, each on its own clock. Returns slope and height of the ring.
  vec3 drip(vec2 p, float cell, float period, float speed){
    vec2 id = floor(p/cell); float k = hs(id), age = fract(uTime/period + k)*period; id += floor(uTime/period + k)*7.0;
    vec2 o = p - (floor(p/cell) + 0.5 + (vec2(hs(id + 1.7), hs(id + 4.1)) - 0.5)*0.3)*cell; float d = length(o) + 1e-3;
    float w = (d - age*speed)/cell*11.0, env = exp(-w*w)*(1.0 - age/period)*smoothstep(0.35, 0.22, d/cell);
    return vec3(o/d*w*env, env);
  }
  // One ray against a whole chart layer: find the slot it hits and look its candle up in the price table.
  void mirror(inout vec3 c, vec3 R, int i, float blur){
    vec4 L = LAY[i]; if (R.z > -0.08) return;
    float t = (L.x - vP.y) / R.z; if (t < 0.0) return;
    vec2 h = vec2(vP.x + R.x*t, vW.y + R.y*t); float slot = floor(h.x/L.y + 0.5); vec4 p = candle(slot, i);
    float dx = abs(h.x - slot*L.y), y0 = p.x, y1 = p.y, s = 0.45 + blur*t, gap = (L.y - L.z)*0.48, sx = min(s, gap);
    float inside = smoothstep(L.y*0.5, L.y*0.5 - gap*0.6, dx);
    float body = smoothstep(L.z*0.5 + sx, L.z*0.5 - sx, dx) * smoothstep(y0 - s, y0 + s, h.y) * smoothstep(y1 + s, y1 - s, h.y);
    float stem = smoothstep(0.22*L.w + sx, 0.0, dx) * smoothstep(y0 + s, y0 - s, h.y) * 0.5;
    vec3 col = mix(vec3(0.24, 0.025, 0.03), vec3(0.025, 0.18, 0.09), p.z);
    float glow = exp(-max(y1 - h.y, 0.0)/(L.z*0.8))*mix(0.08, 1.3, p.z);
    col = col*(0.7 + 1.1*glow) + vec3(1.0, 0.42, 0.14)*glow*0.20;
    float far = fogAmount(t + distance(cameraPosition, vW));
    float keep = exp(-distance(cameraPosition, vW)*0.015) * inside;
    c = mix(c, mix(col, skyBase(normalize(vec3(R.x, -0.03, R.z))), far), max(body, stem)*keep);
    vec2 fl = vec2(dx, h.y - y1 - L.z*0.42) / (L.z*vec2(0.16, 0.40) + s*0.5);
    c += vec3(1.0, 0.29, 0.055) * 6.5 * p.z * keep * exp(-dot(fl, fl)) * (1.0 - far*0.8);
  }
  // Low orbit: the wax thins to a molten ring under the chart. Through the gaps you see the planet far
  // below; the view ray is continued to a deeper level so it moves with real parallax.
  vec3 orbit(vec3 wax, vec3 V, float l){
    vec2 q = cameraPosition.xz - V.xz*((cameraPosition.y - vW.y + 150.0)/max(V.y, 0.03));
    float land = texture2D(uNoise, q*0.00115 + 0.3).r, fire = texture2D(uWax, q*0.0021).a;
    float cloud = texture2D(uNoise, q*0.0026 + vec2(uTime*0.0006, land*0.2)).g*0.6 + texture2D(uNoise, q*0.0075 + land*0.3).r*0.4;
    float shore = smoothstep(0.44, 0.60, land);
    vec3 c = mix(vec3(0.002, 0.016, 0.020), vec3(0.020, 0.010, 0.010), shore);
    c += vec3(0.85, 0.15, 0.035)*(1.0 - smoothstep(0.0, 0.22, fire))*shore*0.55;
    c += vec3(0.10, 0.17, 0.165)*smoothstep(0.50, 0.80, cloud);
    float x = max(V.y - uDip, 0.0);
    c += vec3(0.05, 0.42, 0.42)*exp(-x*13.0)*0.40 + vec3(1.0, 0.62, 0.40)*0.70*exp(-x*90.0);
    c *= 1.0 - 0.88*uDark;
    float rag = texture2D(uNoise, vec2(vP.x*0.021 - uWave*0.004, vP.y*0.055)).r - 0.5, fray = texture2D(uNoise, vec2(vP.x*0.05 - uWave*0.010, vP.y*0.34)).g - 0.5;
    float z = abs(vP.y + 1.0) + rag*7.0 + fray*4.0;
    float band = 1.0 - smoothstep(12.9, 15.1, z), thin = 1.0 - smoothstep(0.5, 1.5, abs(vP.y + 23.5 + rag*4.0) + fray*2.4);
    float groove = 0.72 + 0.56*smoothstep(0.35, 0.65, texture2D(uNoise, vec2(vP.x*0.006 - uWave*0.006, vP.y*0.21)).b);
    float dim = exp(-l*0.0085);
    c = mix(c, wax*groove*1.25, band*dim);
    c += vec3(1.0, 0.36, 0.11)*(band*(1.0 - band)*2.6 + thin*0.55 + band*0.05)*dim*(1.0 - 0.70*uDark);
    return c;
  }
  void main(){
    vec3 V = cameraPosition - vW; float l = length(V); V /= l;
    vec4 a = texture2D(uWax, vP*0.019 + uWave*vec2(0.0036, 0.0021));
    vec4 b = texture2D(uWax, vec2(vP.x*0.8 - vP.y*0.6, vP.x*0.6 + vP.y*0.8)*0.058 + a.xy*0.0035 - uWave*vec2(0.0052, -0.0031));
    vec4 m = l < 60.0 ? textureLod(uWax, vP*0.21 + a.xy*0.004 + uWave*0.002, log2(max(l*0.09, 1.0))) : vec4(0.0);
    float near = 1.0 - smoothstep(25.0, 60.0, l);
    float heatMap = texture2D(uWax, vP*0.0061 + uWave*vec2(-0.0022, 0.0016)).b;
    float calm = exp(-l*0.022);
    vec2 g = a.xy*0.0118*exp(-l*0.0055) + vec2(b.x*0.8 + b.y*0.6, -b.x*0.6 + b.y*0.8)*0.0052*calm;
    g += m.xy*(0.0005 + 0.0012*uStorm)*near;
    vec3 roll = swells(vP); g = g*uCalm + roll.yz*(1.0 + 0.5*uSwell)*exp(-l*0.006);

    float ringGlow = 0.0;
    for (int i = 0; i < uRings; i++) {
      vec4 R = uRing[i]; vec2 o = vP - R.xy; float d = length(o) + 1e-3, age = uTime - R.z;
      if (age < 0.0 || age > 4.0) continue;
      float w = d - age*4.6; float env = exp(-w*w*0.55) * R.w * exp(-age*1.15);
      g += o/d * cos(w*3.0) * env * 0.75; ringGlow += env * R.w * smoothstep(0.2, 1.0, cos(w*3.0));
      ringGlow += exp(-d*d*0.35 - age*2.2) * R.w * 1.6;
    }

    float arm = 99.0;
    if (uDead > 0.001) {
      // Soft rings leave the arm, one after the other, and die out.
      vec2 o = vP - uArm.xz; arm = length(o) + 1e-3; float w = arm*4.6 - uTime*3.0, env = uDead*exp(-arm*0.38)*smoothstep(0.10, 0.45, arm);
      g += o/arm*cos(w)*env*0.20*(0.7 + 0.3*sin(uTime*0.9)); ringGlow += pow(0.5 + 0.5*sin(w), 3.0)*env*0.15 + 0.10*uDead*exp(-arm*arm*2.2);
    }
    if (uDetail > 0.5) {
      vec3 dr = drip(vP, 7.5, 5.5, 0.62)*near; g += dr.xy*0.20; ringGlow += dr.z*0.10;
      if (uStorm > 0.001) { vec3 rn = drip(vP + 3.1, 1.7, 0.75, 1.0)*near*uStorm; g += rn.xy*0.22; ringGlow += rn.z*0.03; }
    }

    vec3 N = normalize(vec3(-g.x, 1.0, -g.y));
    float NV = max(dot(N, V), 0.0), h = a.b*0.7 + b.b*0.35;
    float F = min(0.04*uGloss + 0.62*uGloss*pow(1.0 - NV, 4.4 - 1.4*uDawn), 0.92);

    // Thick wax: dark in the folds, bright where a crest is thin enough to let light through.
    float crest = smoothstep(-0.55, 0.75, h);
    vec3 body = mix(uSeaDeep*0.30, uSea*0.50, crest*crest);
    body *= 0.45 + 0.75*max(dot(N, uKeyDir), 0.0);
    body *= mix(0.60, 1.0, smoothstep(12.0, 48.0, l)) * mix(0.50, 1.10, smoothstep(-0.45, 0.60, heatMap)) * (1.0 + 0.22*m.b*near);
    float through = pow(max(dot(-V, normalize(uMoonDir + vec3(0.0, 0.25, 0.0) - N*0.5)), 0.0), 4.0);
    body += uSeaHot * vec3(1.0, 0.55, 0.45) * through * crest * 0.34;

    // Hot cracks between plates of congealed skin; each region swells and fades on its own clock.
    float swell = smoothstep(0.05, 0.75, heatMap + 0.30*sin(uWave*0.35 + heatMap*7.0 + vP.x*0.02) + 0.22*uHeat)*uVein;
    float crack = a.a + (b.b - 0.1)*0.10;
    float width = mix(0.05, 0.17, swell);
    float vein = 1.0 - smoothstep(0.0, width, crack);
    float aura = 1.0 - smoothstep(0.0, 0.55, crack);
    float far = exp(-l*0.016);
    float hot = (vein*vein*(0.62 + 0.55*smoothstep(-0.3, 0.5, b.b)) + aura*aura*0.16)*swell*mix(0.35, 1.0, far) + ringGlow*0.55;
    body = mix(body, body*0.4, vein*(1.0 - swell)*far);
    body += vec3(1.5, 0.62*hot, 0.24*hot*hot)*hot*1.5;
    body += uSeaHot*vec3(1.0, 0.45, 0.35)*0.26*uStorm*smoothstep(-0.2, 1.4, roll.x);
    body *= 1.0 - 0.45*uStorm*smoothstep(0.1, -0.8, roll.x);
    float line = exp(-abs(vP.y)*1.1);
    body += uSeaHot * line * 0.16 * far;

    vec3 R = reflect(-V, N); R.y = abs(R.y) + 0.004;
    vec3 refl = skyBase(R)*1.25;
    if (uDetail > 0.5 && uOrbit < 0.5) { float blur = 0.022 + 0.0005*l; mirror(refl, R, 2, blur); }
    // The moon path: a lobe stretched vertically, sharper near the camera.
    vec3 Rs = normalize(R*vec3(1.0, 0.42, 1.0)), Ms = normalize(uMoonDir*vec3(1.0, 0.42, 1.0));
    float md = max(dot(Rs, Ms), 1e-4);
    vec3 glint = uMoonCol*vec3(1.0, 0.82, 0.58)*(pow(md, 700.0)*3.6 + pow(md, 80.0)*0.20)*(1.0 - 0.75*max(uStorm, uDawn));
    if (uDawn > 0.001) { float sd = max(dot(Rs, normalize(uSunDir*vec3(1.0, 0.42, 1.0) + vec3(0.0, 0.05, 0.0))), 1e-4); glint += vec3(1.0, 0.68, 0.36)*(pow(sd, 420.0)*2.6 + pow(sd, 60.0)*0.55 + pow(sd, 12.0)*0.05)*uDawn*(1.0 - uDark);
      float side = dot(N.xz, normalize(uSunDir.xz))*5.0; body *= mix(1.0, clamp(1.0 + side, 0.45, 1.9), uDawn*(1.0 - uDark)); body += vec3(1.0, 0.42, 0.26)*max(side, 0.0)*0.34*exp(-l*0.010)*uDawn*(1.0 - uDark); }
    // Dim reflections would only turn the wax brown, so the bright ones get all the weight.
    refl *= mix(0.25 + 1.15*smoothstep(0.02, 0.55, dot(refl, vec3(0.30, 0.55, 0.15))), 1.0, uDawn)*1.0;
    refl = mix(refl, vec3(1.0, 0.43, 0.29)*dot(refl, vec3(0.30, 0.55, 0.15))*1.25, uDawn*0.86)*mix(1.0, 0.58, uDawn); body *= 1.0 + 0.40*uDawn;
    float skin = mix(1.0, 0.62, smoothstep(0.1, 0.5, a.a)*smoothstep(0.1, -0.4, heatMap));
    vec3 c = mix(body, refl, F*skin) + glint*(0.10 + F)*skin;
    vec3 H = normalize(V + uKeyDir);
    float nh = max(dot(N, H), 1e-4);
    c += uKeyCol * (pow(nh, 240.0)*0.85 + pow(nh, 28.0)*0.05) * skin;

    if (arm < 9.0) {
      // The phone keeps glowing over the wax: a pool, and a long broken reflection towards the eye.
      vec3 P = uArm + vec3(0.02, 0.95, 0.0) - vW; float d2 = dot(P, P); vec3 Lp = P/sqrt(d2);
      float mirror1 = max(dot(normalize(R*vec3(1.0, 0.55, 1.0)), normalize(Lp*vec3(1.0, 0.55, 1.0))), 1e-4);
      float broken1 = smoothstep(-0.30, 0.55, b.b + m.b*0.5 + 0.35*sin(vP.y*9.0 + a.x*6.0 - uTime*0.8));
      c += uDead*vec3(0.16, 0.92, 0.70)*(pow(mirror1, 160.0)*0.95*broken1 + pow(mirror1, 22.0)*0.09*(0.3 + 0.7*broken1) + max(dot(N, Lp), 0.0)*0.075/(0.35 + d2))*(0.92 + 0.08*sin(uTime*9.0));
    }

    // Broad sheen from the moon side: this is what makes the plates read as fat, rounded wax.
    vec3 Hb = normalize(V + normalize(vec3(uMoonDir.x, 0.62, uMoonDir.z)));
    float sb = max(dot(N, Hb), 1e-4);
    c += (uSeaHot*vec3(1.0, 0.30, 0.25)*pow(sb, 60.0)*0.045 + uLow*vec3(1.0, 0.72, 0.60)*pow(sb, 700.0)*0.17)*skin;

    // Candle light on the wax, broken up by the waves.
    float lamp = pools(g, 0.25 + 1.5*smoothstep(-0.15, 0.55, b.b + m.b*0.3*near))*(1.0 - uOrbit);
    float flick = mix(1.0, 0.45 + 0.55*smoothstep(0.35, 0.6, texture2D(uNoise, vec2(uTime*0.13, vP.x*0.004)).r), uStorm);
    c += lamp*flick*(vec3(1.0, 0.37, 0.085)*0.52 + vec3(1.0, 0.60, 0.24)*lamp*0.24)*mix(1.0 - 0.45*uDawn, 1.0, uDark);
    // Sunrise: glitter on the swell. Low orbit: grains of wax in the ring. Storm: ash-pale foam on the crests.
    float spark = (uDawn + 0.8*uOrbit)*(1.0 - uDark);
    if (spark > 0.001 && l < 95.0) {
      float cs = l < 26.0 ? 0.30 : l < 50.0 ? 0.62 : 1.25; vec2 sp = vP + vec2(uWave*0.12, 0.0), id = floor(sp/cs), o = (sp/cs - id - 0.5 - (vec2(hs(id + 2.0), hs(id + 6.0)) - 0.5)*0.6)*vec2(0.6, 1.5);
      float k = hs(id), tw = pow(max(sin(uTime*(1.4 + k*2.0) + k*60.0), 1e-4), 10.0);
      float lane = mix(0.25 + 0.75*pow(max(dot(normalize(-V.xz), normalize(uSunDir.xz)), 1e-4), 14.0), 0.55, uOrbit);
      c += vec3(1.0, 0.74, 0.42)*spark*step(0.62, k)*tw*exp(-dot(o, o)*70.0)*lane*2.2*(1.0 - smoothstep(60.0, 95.0, l));
    }
    c += vec3(0.20, 0.27, 0.26)*uStorm*(1.0 - 0.95*uDark*(1.0 - uBolt.w))*smoothstep(0.55, 1.5, roll.x + 0.7*b.b)*smoothstep(0.30, 0.02, a.a)*(0.35 + 2.0*uBolt.w)*smoothstep(8.0, 20.0, abs(vP.y));

    float fg = fogAmount(l); vec3 dir = -V;
    c = mix(c, skyBase(dir), fg);
    if (uOrbit > 0.001) c = mix(c, orbit(c, V, l), uOrbit);
    gl_FragColor = vec4(max(c, 0.0), 1.0);
  }`;

const seaGeometry = (rings, sectors) => {
  const pos = new Float32Array((rings + 1) * (sectors + 1) * 3);
  const index = [];
  const span = THREE.MathUtils.degToRad(165);
  let n = 0;
  for (let r = 0; r <= rings; r++) {
    const radius = 1.2 * Math.pow(400, r / rings);
    for (let s = 0; s <= sectors; s++) {
      const a = (s / sectors - 0.5) * span;
      pos[n++] = Math.sin(a) * radius; pos[n++] = 0; pos[n++] = -Math.cos(a) * radius;
      if (r === rings || s === sectors) continue;
      const i = r * (sectors + 1) + s;
      const j = i + sectors + 1;
      index.push(i, i + 1, j, i + 1, j + 1, j);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(index);
  return g;
};

// ---------------------------------------------------------------- backdrop chart

// Ruins are sculpted in metres above the sea. They sink with a rising sea so they stay far below the path,
// and in orbit, where there is no sea to stand in, the part below becomes the keel of a drifting island.
const RUIN = `
  vec3 ruin(vec3 q, float slot, int l){
    vec4 L = LAY[l]; float ph = slot*2.4 + float(l), dn = clamp(-q.y/3.0, 0.0, 1.0);
    q.y *= q.y > 0.0 ? clamp((uAnchor - 3.6 - uSeaLevel)/${f(5.0)}, 0.12, 1.0) : 1.0;
    q.xz *= 1.0 - uOrbit*dn*(0.55 + 0.38*dn);
    float tilt = uOrbit*0.10*sin(uTime*0.23 + ph); q.xy += vec2(-q.y, q.x)*tilt;
    q.y += uOrbit*(sin(uTime*0.31 + ph*1.7)*0.55 + 1.6*sin(ph*3.1));
    return vec3(slot*L.y, uSeaLevel, L.x) + q;
  }`;

const CANDLE_VERT = `${CHART} uniform float uTime, uOrbit; ${RUIN}
  attribute vec4 aTag; attribute vec2 aBake; // aTag: id, layer, part, tone. aBake: light of the tiny flames, shade.
  varying vec3 vW, vN; varying vec4 vI; varying vec2 vBake; varying float vLit;
  void main(){
    vLit = alight(aTag.x);
    int l = int(aTag.y); vec4 L = LAY[l]; float slot = slotOf(aTag.x, l), part = aTag.z; vN = normal; vBake = aBake;
    if (l < ${FAR}) {
      vW = ruin(position, slot, l); vI = vec4(2.0, part, 0.0, aTag.w);
      vN = normalize(normal - vec3(0.0, 1.4*uOrbit*clamp(-position.y/3.0, 0.0, 1.0), 0.0));
    } else {
      vec4 p = candle(slot, l); vec3 sgn = position;
      float y0 = p.x, y1 = p.y, hw = L.z*0.5, r = 0.24*hw, thin = 0.085*L.z;
      vec3 half3 = vec3(hw, (y1 - y0)*0.5, hw), mid = vec3(slot*L.y, (y0 + y1)*0.5, L.x);
      if (part > 1.5) { float hang = mix(40.0, L.z*0.42, uOrbit), tip = sgn.y < 0.0 ? mix(1.0, 0.12, uOrbit) : mix(1.0, 2.6, uOrbit); half3 = vec3(thin*tip, hang, thin*tip); mid.y = y0 + 0.5 - hang; r = 0.0; }
      else if (part > 0.5) { half3 = vec3(thin*0.6, L.z*0.15, thin*0.6); mid.y = y1 + L.z*0.15; r = 0.0; }
      vec3 q = sgn*(half3 - min(vec3(r), half3)) + normal*min(vec3(r), half3);
      // A sagging, half-molten shoulder keeps the far candles from looking like boxes.
      if (part < 0.5 && sgn.y > 0.0) q.y += (sin(slot*7.1 + sgn.x*2.0 + normal.x*1.6) - 0.3)*0.045*L.z*(1.0 - normal.y*0.5);
      vW = mid + q; vI = vec4(p.z, part, (y1 - vW.y)/L.z, p.w);
    }
    float d = distance(vW.xz, cameraPosition.xz); vec3 w = vW; w.y -= d*d*uCurve;
    gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
  }`;

const CANDLE_FRAG = `${SKY}
  uniform sampler2D uNoise; uniform vec3 uKeyDir, uStump, uSeaHot;
  varying vec3 vW, vN; varying vec4 vI; varying vec2 vBake; varying float vLit;
  void main(){
    vec3 N = normalize(vN), V = cameraPosition - vW; float l = length(V); V /= l;
    vec3 c; float key = max(dot(N, uKeyDir)*0.7 + 0.3, 0.0), haze = 0.0;
    float rim = pow(1.0 - max(dot(N, V), 0.0), 2.5) * max(dot(N, normalize(uMoonDir + vec3(0.0, 0.2, 0.0)))*0.8 + 0.2, 0.0);
    if (vI.x > 1.5) {
      // Burnt wax: blotches, never stripes; soot around the wick; a wet edge where it melts into the sea.
      float blot = texture2D(uNoise, vW.xz*0.13 + vW.y*vec2(0.09, 0.07) + vI.w*3.0).r, fine = texture2D(uNoise, vW.xy*0.31 + vW.z*0.23).g;
      vec3 base = uStump*(0.55 + 0.9*vI.w)*(0.70 + 0.75*smoothstep(0.32, 0.70, blot));
      if (vI.y > 0.5) base = vec3(0.012, 0.009, 0.008);
      float up = max(N.y, 0.0), wet = pow(max(dot(N, normalize(V + uKeyDir)), 1e-4), 38.0);
      c = base*(0.20 + 0.72*key)*vBake.y;
      c += (uLow*0.050*max(-N.y*0.5 + 0.5, 0.0) + uSage*0.085*up*key)*vBake.y*(1.0 - 0.6*uDawn) + uMoonCol*wet*0.055*vBake.y*(0.4 + fine);
      c += uMoonCol*vec3(1.0, 0.72, 0.52)*rim*0.32*vBake.y;
      c += vec3(0.13, 0.25, 0.27)*uStorm*(1.0 - uDark)*pow(1.0 - max(dot(N, V), 0.0), 2.2)*vBake.y;
      float foot = exp(-max(vW.y - uSeaY - 0.6*blot + 0.15, 0.0)*6.0)*(1.0 - uOrbit);
      c = c*(1.0 - 0.6*foot) + uSeaHot*vec3(0.80, 0.13, 0.05)*0.24*foot*(1.0 - 0.55*uDawn);
      float flick = mix(0.93 + 0.07*sin(uTime*6.0 + vI.w*40.0), 0.45 + 0.55*smoothstep(0.35, 0.6, texture2D(uNoise, vec2(uTime*0.13, vW.x*0.004)).r), uStorm);
      float lamp = max(vBake.x*(1.0 + 1.3*uDark), -vBake.x*max(uDark, 0.9*uStorm*vLit));
      c += (base*2.6*(1.0 - uDark) + mix(vec3(0.34, 0.100, 0.024), vec3(0.44, 0.150, 0.042), uDark))*lamp*flick*mix(1.0 - 0.35*uDawn, 1.0, uDark);
    } else {
      // The distant chart keeps only a hint of red and green.
      vec3 base = mix(vec3(0.33, 0.036, 0.044), vec3(0.028, 0.215, 0.125), vI.x)*uBack;
      vec3 ember = vI.y > 0.5 && vI.y < 1.5 ? vec3(1.0, 0.16, 0.03)*(1.0 - vI.x)*0.55*(0.75 + 0.25*sin(uTime*2.0 + vI.w*50.0)) : vec3(0.0);
      if (vI.y > 0.5) base = vI.y > 1.5 ? base*0.5 : vec3(0.05, 0.03, 0.03);
      float run = texture2D(uNoise, vec2((vW.x + vW.z)*0.16 + vI.w*7.0, vW.y*0.012 + vI.w)).r;
      base *= 0.72 + 0.62*smoothstep(0.35, 0.75, run);
      float glow = exp(-max(vI.z, 0.0)*1.55) * step(vI.y, 0.5) * (0.92 + 0.08*sin(uTime*7.0 + vI.w*50.0)) * step(uOut*0.18, vI.w) * mix(0.10, 1.45, vI.x);
      c = base*(0.22 + 0.62*key) + (base*2.2 + vec3(0.40, 0.11, 0.030))*glow*0.62 + uMoonCol*vec3(1.0, 0.72, 0.52)*rim*0.42 + ember;
      c += base*(uSunCol*uDawn*2.2*max(dot(N, uSunDir)*0.6 + 0.4, 0.0)); haze = 0.07;
      c += vec3(0.16, 0.30, 0.32)*uStorm*(1.0 - uDark)*(pow(1.0 - max(dot(N, V), 0.0), 1.6)*0.55 + 0.75*smoothstep(0.55, 0.95, N.y))*step(vI.y, 0.5);
    }
    c += (vI.x > 1.5 ? uStump*vBake.y : vec3(0.10, 0.08, 0.06))*vec3(2.0, 3.0, 2.9)*uBolt.w*max(dot(N, vec3(sin(uBolt.x), 0.3, -cos(uBolt.x))), 0.0);
    if (vI.x > 1.5) c += uStump*uSunCol*uDawn*1.9*max(dot(N, uSunDir)*0.6 + 0.4, 0.0)*vBake.y;
    float mist = exp(-max(vW.y - uSeaY, 0.0)*mix(0.20, 0.30, uOrbit)) * smoothstep(18.0, 110.0, l)*(0.75 - 0.28*uDawn)*(vI.x > 1.5 ? 1.0 - 0.8*uOrbit : 1.0);
    float fg = 1.0 - (1.0 - min(fogAmount(l)*1.08 + 0.05 + haze, 0.90))*(1.0 - mist);
    gl_FragColor = vec4(mix(c, skyBase(-V)*0.80, fg*0.90), 1.0);
  }`;

// aPos.w is the size: 0 a flame of the distant chart, above 0 a tiny one on an island, below 0 a thread of smoke.
const FLAME_VERT = `${CHART} uniform float uTime, uOrbit, uStorm, uDark, uOut; ${RUIN}
  attribute vec2 aInst; attribute vec4 aPos; varying vec2 vQ; varying vec3 vI;
  void main(){
    int l = int(aInst.y); vec4 L = LAY[l]; float slot = slotOf(aInst.x, l), rnd = fract(aInst.x*0.371 + aPos.x*3.7 + aPos.z), smoke = step(aPos.w, -0.001)*(1.0 - step(0.15 + 0.7*fract(aInst.x*0.618), max(uDark, step(0.5, uStorm)*alight(aInst.x))));
    vec3 c; vec2 size; float sway = sin(uTime*3.0 + rnd*40.0)*0.05;
    if (aPos.w == 0.0) { vec4 p = candle(slot, l); c = vec3(slot*L.y, p.y + L.z*0.60, L.x + L.z*0.12); size = L.z*vec2(0.46, 0.64)*step(uOut*0.18, p.w); rnd = p.w;
      if (p.z < 0.5) { smoke = 1.0; c.y += L.z*0.45; size = L.z*vec2(0.17, 0.95)*step(0.35, fract(p.w*7.3)); } }
    else { size = smoke > 0.5 ? vec2(0.20, 1.35)*-aPos.w : vec2(0.72, 1.0)*(aPos.w > 0.0 ? aPos.w : -aPos.w*0.30); c = ruin(aPos.xyz, slot, l) + vec3(0.0, size.y*0.92, 0.0); sway *= 1.0 + 9.0*uStorm; sway -= 0.55*uStorm; }
    float d = distance(c.xz, cameraPosition.xz); c.y -= d*d*uCurve;
    vQ = position.xy; vI = vec3(rnd, length(c - cameraPosition), smoke);
    vec4 v = viewMatrix * vec4(c, 1.0); v.xy += position.xy * size; v.x += (position.y + 1.0)*size.y*sway*(1.0 - smoke*0.6);
    gl_Position = projectionMatrix * v;
  }`;

const FLAME_FRAG = `varying vec2 vQ; varying vec3 vI; uniform float uTime, uHeat, uDawn, uStorm; uniform vec3 uSage, uLow;
  void main(){
    vec2 q = vQ; float y = q.y*0.5 + 0.5; vec3 c;
    if (vI.z > 0.5) {
      float t = uTime*0.55 + vI.x*30.0, bend = (sin(y*5.0 - t) + 0.5*sin(y*11.0 - t*1.7))*0.42*y;
      float w = 0.10 + 0.34*y, a = max(1.0 - abs(q.x*1.5 - bend)/w, 0.0);
      c = mix(uSage, uLow, 0.45)*a*a*smoothstep(0.0, 0.06, y)*(1.0 - y)*(1.0 - y)*0.62*(1.0 - 0.45*uDawn);
    } else {
      float fl = 0.9 + 0.1*sin(uTime*11.0 + vI.x*90.0)*sin(uTime*7.3 + vI.x*31.0);
      fl *= mix(1.0, 0.45 + 0.55*sin(uTime*5.0 + vI.x*70.0), uStorm*0.6);
      float w = 0.33*pow(max(sin(3.14159*pow(clamp(y*1.45 - 0.10, 0.0, 1.0), 0.62)), 1e-4), 0.9);
      float core = smoothstep(w, w*0.35, abs(q.x)) * step(0.07, y) * step(y, 0.76);
      float halo = max(1.0 - length(q*vec2(1.0, 0.95) + vec2(0.0, 0.18)), 0.0), heart = smoothstep(w, 0.0, abs(q.x)*1.25) * smoothstep(0.74, 0.22, y);
      c = mix(vec3(1.0, 0.26, 0.04)*1.5, vec3(1.0, 0.70, 0.30)*2.7, heart)*core*smoothstep(0.02, 0.22, y) + vec3(1.0, 0.36, 0.11)*halo*halo*halo*0.35;
      c *= fl*exp(-vI.y*0.0075)*(0.95 + 0.3*uHeat);
    }
    gl_FragColor = vec4(c, 1.0);
  }`;

// ---------------------------------------------------------------- ruins, sculpted once at the start

const TAU = Math.PI * 2;
const sculptRuins = () => {
  const out = { position: [], normal: [], tag: [], bake: [], index: [], flames: [], smoke: [], pools: [[], []] };
  let s = 7177;
  const rnd = (a = 0, b = 1) => { s = (s * 16807) % 2147483647; return a + (s / 2147483647) * (b - a); };
  const near = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

  // One closed skin: rows go up the outside, over the rim and down into the crater.
  const skin = (id, layer, part, tone, seg, rows, at, shade) => {
    const first = out.position.length / 3;
    const count = seg * rows;
    const p = new Float32Array(count * 3);
    const n = new Float32Array(count * 3);
    for (let j = 0; j < rows; j++) for (let i = 0; i < seg; i++) p.set(at((i / seg) * TAU, j, i), (j * seg + i) * 3);
    const face = (a, b, c) => {
      const [ax, ay, az] = [p[a * 3], p[a * 3 + 1], p[a * 3 + 2]];
      const [ux, uy, uz] = [p[b * 3] - ax, p[b * 3 + 1] - ay, p[b * 3 + 2] - az];
      const [vx, vy, vz] = [p[c * 3] - ax, p[c * 3 + 1] - ay, p[c * 3 + 2] - az];
      const [x, y, z] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
      for (const k of [a, b, c]) { n[k * 3] += x; n[k * 3 + 1] += y; n[k * 3 + 2] += z; }
      out.index.push(first + a, first + b, first + c);
    };
    for (let j = 0; j < rows - 1; j++) for (let i = 0; i < seg; i++) {
      const [a, b] = [j * seg + i, j * seg + ((i + 1) % seg)];
      face(a, b, a + seg); face(b, b + seg, a + seg);
    }
    for (let k = 0; k < count; k++) {
      const len = Math.hypot(n[k * 3], n[k * 3 + 1], n[k * 3 + 2]) || 1;
      out.position.push(p[k * 3], p[k * 3 + 1], p[k * 3 + 2]);
      out.normal.push(n[k * 3] / len, n[k * 3 + 1] / len, n[k * 3 + 2] / len);
      out.tag.push(id, layer, part, tone);
      out.bake.push(0, shade(Math.floor(k / seg)));
    }
  };

  // A burnt-down candle: collapsed on one side, a few thick drips, a sunken crater, a bent black wick.
  const candle = (id, layer, { x, z, r, h, lean = [0, 0], seg = 28, drips = 3, collapse = rnd(0.12, 0.42), crater = rnd(0.30, 0.55), flat = 1, wick = true }) => {
    const ph = [rnd(0, TAU), rnd(0, TAU), rnd(0, TAU), rnd(0, TAU)];
    const low = rnd(0, TAU);
    const side = low + rnd(-0.7, 0.7);
    const run = Array.from({ length: drips }, () => ({ a: side + rnd(-1.7, 1.7), w: rnd(0.20, 0.34), size: rnd(0.12, 0.24), end: h * rnd(0.02, 0.62) }));
    const fine = seg > 12;
    const wall = fine ? [-3, -1, 0.02, 0.10, 0.20, 0.32, 0.45, 0.58, 0.71, 0.83, 0.92, 0.975, 1] : [-1.5, 0.02, 0.5, 0.92, 1];
    const inner = fine ? [0.86, 0.72, 0.60, 0.34, 0] : [0.55, 0];
    const deep = [0.02, 0.22, 0.70, 0.95, 1];
    const wob = (a) => 0.13 * Math.sin(a + ph[0]) + 0.08 * Math.sin(2 * a + ph[1]) + 0.05 * Math.sin(3 * a + ph[2]);
    const rim = (a) => h * (1 - collapse * (0.5 + 0.5 * Math.cos(a - low)) ** 1.3 + 0.03 * Math.sin(3 * a + ph[3]));
    const floor = h * (1 - collapse * 0.55) - crater * Math.min(r, h) * 0.8;
    // Everything that depends on the angle alone is worked out once.
    const ring = Array.from({ length: seg }, (_, i) => {
      const a = (i / seg) * TAU;
      return { cos: Math.cos(a), sin: Math.sin(a), top: rim(a), wide: r * (1 + wob(a)), run: run.map((q) => r * q.size * Math.exp(-((near(a, q.a) / q.w) ** 2))) };
    });
    const at = (a, j, i) => {
      const { cos, sin, top, wide, run: weight } = ring[i];
      let [y, d] = [0, 0];
      if (j < wall.length) {
        const k = wall[j];
        y = k < 0 ? k : k * top;
        d = wide * (1 + 0.38 * Math.exp(-Math.max(y, 0) / 0.38)) * (1 - 0.06 * Math.max(k, 0) - 0.07 * THREE.MathUtils.smoothstep(k, 0.86, 1.02));
        for (let n = 0; n < run.length; n++) {
          if (weight[n] < 1e-3 || y < run[n].end - 0.22) continue;
          const { end } = run[n];
          d += weight[n] * THREE.MathUtils.smoothstep(y, end - 0.22, end + 0.10) * (1 + 0.7 * Math.exp(-(((y - end - 0.12) / 0.2) ** 2)));
        }
      } else {
        const k = j - wall.length;
        d = wide * 0.87 * inner[k];
        y = lerp(top, floor, fine ? deep[k] : (k + 1) / 2);
      }
      const up = Math.max(y, 0);
      return [x + cos * d + lean[0] * up, y, z - sin * d * flat + lean[1] * up];
    };
    const shade = (j) => (j < wall.length ? (wall[j] < 0.12 ? 0.8 : 1) : [0.95, 0.75, 0.50, 0.34, 0.30][j - wall.length]);
    skin(id, layer, 0, rnd(), seg, wall.length + inner.length, at, shade);
    const head = [x + lean[0] * floor, floor, z + lean[1] * floor];
    if (!wick) return head;
    const [bx, bz, tall] = [rnd(-0.55, 0.55), rnd(-0.3, 0.3), fine ? rnd(0.35, 0.7) * r + (h - floor) * 0.8 : 0.18];
    const thick = fine ? 0.11 : 0.03;
    skin(id, layer, 1, 0.5, 4, 5, (a, j) => {
      const k = j / 4;
      return [head[0] + Math.cos(a) * thick * (1 - 0.5 * k) + bx * k * k * tall, floor - 0.05 + k * tall * (1 - 0.18 * k), head[2] - Math.sin(a) * thick + bz * k * k * tall];
    }, () => 1);
    return [head[0] + bx * tall, floor + tall * 0.82, head[2] + bz * tall];
  };

  // Light of a few flames, baked into the wax around them.
  const glowOf = (from, lights, power) => {
    for (let k = from; k < out.position.length / 3; k++) {
      let sum = 0;
      for (const q of lights) {
        const [x, y, z] = [q[0] - out.position[k * 3], q[1] + 0.3 - out.position[k * 3 + 1], q[2] - out.position[k * 3 + 2]];
        const d = Math.hypot(x, y, z) || 1;
        sum += (Math.max((x * out.normal[k * 3] + y * out.normal[k * 3 + 1] + z * out.normal[k * 3 + 2]) / d, 0) * 0.75 + 0.25) / (0.35 + d * d * (power < 0 ? 0.7 : 1.6));
      }
      out.bake[k * 2] = clamp(sum * power, -1.6, 1.5);
    }
  };

  // Candles that melted into each other: one tall, the others leaning on it.
  const group = (id, layer, big, n) => {
    const from = out.position.length / 3;
    const dir = rnd(0, TAU);
    const [r, h] = [rnd(1.05, 1.55) * big, rnd(2.2, 3.8) * big];
    const tip = candle(id, layer, { x: 0, z: 0, r, h, lean: [rnd(-0.08, 0.08), 0], drips: 3 + Math.floor(rnd(0, 2)) });
    const lights = [tip];
    out.smoke.push([id, layer, ...tip, -rnd(2.6, 4.2) * big]);
    for (let i = 1; i < n; i++) {
      const a = dir + (i - 1) * rnd(1.7, 2.8);
      const r2 = r * rnd(0.55, 0.95);
      const away = (r + r2) * rnd(0.92, 1.15);
      const pull = -rnd(0.10, 0.30);
      const side = candle(id, layer, { x: Math.cos(a) * away, z: Math.sin(a) * away * 0.8, r: r2, h: h * rnd(0.22, 0.68), lean: [Math.cos(a) * pull, Math.sin(a) * pull], drips: 2 + Math.floor(rnd(0, 2)) });
      lights.push(side);
      out.smoke.push([id, layer, ...side, -rnd(1.6, 2.6) * big]);
    }
    glowOf(from, lights, -0.85);
    out.pools[layer][id] = [0, 0, -0.55, r * 1.3];
  };
  // Half gone already: a wide, low, tilted cake of wax.
  const melted = (id, layer, big) => {
    const from = out.position.length / 3;
    const tip = candle(id, layer, { x: rnd(-1, 1), z: 0, r: rnd(1.5, 2.3) * big, h: rnd(0.9, 1.5) * big, collapse: rnd(0.35, 0.6), crater: 0.35, drips: 4, flat: rnd(0.65, 0.95) });
    out.smoke.push([id, layer, ...tip, -rnd(2, 3.2) * big]);
    const second = candle(id, layer, { x: rnd(2, 2.8) * big * (rnd() < 0.5 ? -1 : 1), z: rnd(-1, 1), r: 0.6 * big, h: rnd(0.5, 1.6) * big, lean: [rnd(-0.3, 0.3), 0], drips: 2, seg: 18 });
    out.smoke.push([id, layer, ...second, -1.8 * big]);
    glowOf(from, [tip, second], -0.85);
    out.pools[layer][id] = [0, 0, -0.45, 1.9 * big];
  };
  // A low island of pooled wax crowded with stubs, each with a tiny flame.
  const island = (id, layer, big, stubs) => {
    const [r, h, flat] = [rnd(2.3, 3.1) * big, rnd(0.50, 0.72), rnd(0.6, 0.85)];
    const from = out.position.length / 3;
    candle(id, layer, { x: 0, z: 0, r, h, collapse: 0.2, crater: 0.1, drips: 4, flat, wick: false });
    const lights = [];
    for (let i = 0; i < stubs; i++) {
      const [a, d] = [i * 2.4 + rnd(-0.3, 0.3), Math.sqrt((i + 0.4) / stubs) * r * 0.86];
      const tall = rnd(0.25, 1.25) * (1.15 - 0.5 * (d / r)) * big ** 0.6;
      const tip = candle(id, layer, { x: Math.cos(a) * d, z: Math.sin(a) * d * flat, r: rnd(0.15, 0.30) * big ** 0.6, h: h * 0.7 + tall, seg: 7, drips: 1, collapse: rnd(0, 0.25), crater: 0.2, lean: [rnd(-0.06, 0.06), 0] });
      const size = rnd(0.52, 0.82) * big ** 0.6;
      lights.push(tip);
      out.flames.push([id, layer, tip[0], tip[1] - 0.08, tip[2], size]);
    }
    glowOf(from, lights, 0.62);
    out.pools[layer][id] = [0, 0, Math.min(0.55 + stubs * 0.09, 1.6), r * 1.1];
  };

  for (let layer = 0; layer < FAR; layer++) {
    const big = [1, 1.35][layer];
    for (let id = 0; id < LAYERS[layer].n; id++) {
      out.pools[layer][id] = [0, 0, 0, 1];
      // A fixed rhythm with random shapes: never two of the same kind side by side.
      const kind = [['group3', 'island', 'melted', 'group2', 'island', 'group3', 'melted'], ['island', 'group2', 'island', 'group3', 'island', 'melted']][layer];
      const pick = kind[id % kind.length];
      if (pick === 'island') island(id, layer, big, Math.floor(rnd(7, layer ? 13 : 10)));
      else if (pick === 'melted') melted(id, layer, big);
      else group(id, layer, big, pick === 'group3' ? 3 : 2);
    }
  }
  return out;
};

// Ruins and the distant chart in one geometry, so together they are a single draw call.
const backdropGeometry = (ruins) => {
  const { position, normal, tag, bake, index } = ruins;
  const parts = [new RoundedBoxGeometry(2, 2, 2, 1, 0.5), new THREE.BoxGeometry(2, 2, 2).toNonIndexed(), new THREE.BoxGeometry(2, 2, 2).toNonIndexed()];
  for (let l = FAR; l < LAYERS.length; l++) for (let id = 0; id < LAYERS[l].n; id++) parts.forEach((g, part) => {
    const { position: p, normal: n } = g.attributes;
    for (let i = 0; i < p.count; i++) {
      index.push(position.length / 3);
      position.push(Math.sign(p.getX(i)), Math.sign(p.getY(i)), Math.sign(p.getZ(i)));
      normal.push(n.getX(i), n.getY(i), n.getZ(i));
      tag.push(id, l, part, 0);
      bake.push(0, 1);
    }
  });
  parts.forEach((g) => g.dispose());
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  g.setAttribute('aTag', new THREE.Float32BufferAttribute(tag, 4));
  g.setAttribute('aBake', new THREE.Float32BufferAttribute(bake, 2));
  g.setIndex(index);
  return g;
};

// ---------------------------------------------------------------- clouds, embers, chart furniture

const CLOUD_VERT = `attribute vec4 aA; attribute vec4 aB; uniform float uDrift, uSeaY, uAnchor, uCurve;
  varying vec2 vUv; varying vec3 vW; varying float vLit, vSoft;
  void main(){
    float D = cameraPosition.z - aA.y, span = D*3.6;
    float mid = cameraPosition.x + D*0.95;
    float x = mid + mod(aA.x*span + uDrift*aB.w - mid + span*0.5, span) - span*0.5;
    vec3 c = vec3(x, uSeaY - 1.0, aA.y);
    float d = distance(c.xz, cameraPosition.xz), drop = d*d*uCurve; c.y -= drop;
    vec3 right = normalize(vec3(viewMatrix[0][0], 0.0, viewMatrix[2][0]));
    vW = c + right*position.x*aA.w*2.0 + vec3(0.0, (position.y + 1.0)*aA.w*aB.y, 0.0);
    vec2 u = position.xy*0.5 + 0.5; if (aB.z < 0.0) u.x = 1.0 - u.x;
    vUv = (u*vec2(0.99, 0.96) + vec2(0.005, 0.02) + vec2(mod(aB.x, 2.0), floor(aB.x*0.5)))*vec2(0.5, 0.25); vLit = aB.z; vSoft = vW.y + drop - uSeaY;
    gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
  }`;

const CLOUD_FRAG_LIT = `${SKY}
  uniform sampler2D uCloud; varying vec2 vUv; varying vec3 vW; varying float vLit, vSoft; uniform float uClear;
  void main(){
    vec4 t = texture2D(uCloud, vUv); if (t.a < 0.004) discard;
    vec3 d = vW - cameraPosition; float l = length(d); d /= l;
    float toMoon = pow(max(dot(d, uMoonDir), 0.0), 6.0);
    vec3 air = skyBase(normalize(vec3(d.x, min(d.y, 0.03), d.z)));
    vec3 c = mix(uHaze*0.8, air, 0.5)*(0.45 + 0.5*t.b);
    c += uLow*vec3(1.0, 0.62, 0.56)*t.r*0.50;
    c += uMoonCol*vec3(1.0, 0.86, 0.68)*t.g*(0.05 + 0.55*toMoon)*(1.0 - 0.7*uStorm);
    c += uSunCol*vec3(1.0, 0.74, 0.60)*uDawn*(t.r*0.25 + t.g*0.7*pow(max(dot(d, uSunDir), 0.0), 5.0));
    c = mix(c, air, min(fogAmount(l)*0.62, 0.7));
    gl_FragColor = vec4(c, t.a*abs(vLit)*(1.0 - uOrbit)*(1.0 - 0.40*uDawn)*(1.0 - 0.6*uClear)*smoothstep(24.0, 52.0, l)*smoothstep(0.0, 3.5, vSoft));
  }`;

const EMBER_VERT = `attribute vec4 aSeed; uniform float uTime, uDrift, uSeaY, uPixel, uHeat, uDawn; uniform vec3 uEmber; varying vec3 vC;
  void main(){
    float big = step(0.955, aSeed.w);
    float span = mix(64.0, 26.0, big);
    float z = mix(mix(-34.0, 5.0, aSeed.z), 6.5 + aSeed.z*2.0, big);
    float mid = cameraPosition.x + mix((cameraPosition.z - z)*0.75, 6.0, big);
    float life = fract(aSeed.y + uTime*(0.035 + 0.05*aSeed.w)*(1.0 - 0.7*big));
    float x = mid + mod(aSeed.x*span*7.0 - uDrift*0.9*(1.0 - big) - mid + sin(uTime*0.7 + aSeed.y*40.0)*1.2 + span*0.5, span) - span*0.5;
    float y = uSeaY + 0.3 + life*mix(20.0, 9.0, big);
    vec4 v = viewMatrix * vec4(x, y, z + cos(uTime*0.6 + aSeed.x*30.0)*0.8, 1.0);
    float s = mix(0.055 + 0.075*aSeed.w*aSeed.w, 0.62, big);
    float fade = smoothstep(0.0, 0.08, life)*(1.0 - smoothstep(0.55, 1.0, life));
    float tw = 0.65 + 0.35*sin(uTime*(3.0 + 5.0*aSeed.z) + aSeed.x*60.0);
    vC = mix(uEmber*3.4*tw, uEmber*0.10, big)*fade*(0.75 + 0.5*uHeat)*(1.0 - 0.35*uDawn);
    gl_Position = projectionMatrix * v;
    gl_PointSize = clamp(s*uPixel/max(-v.z, 0.5), 1.0, 110.0);
  }`;

const EMBER_FRAG = `varying vec3 vC; void main(){ vec2 q = gl_PointCoord*2.0 - 1.0; float r = dot(q, q);
  gl_FragColor = vec4(vC*(1.0 - smoothstep(0.25, 1.0, r)), 1.0); }`;

const LINE_VERT = `attribute vec3 aLine; uniform vec3 uCam; uniform float uSeaY, uSwell; varying vec3 vL; varying float vD, vE;
  void main(){
    // aLine: row, half thickness, kind (0 price grid, 1 liquidation line).
    float y = mix((floor(uCam.y/4.0) + aLine.x)*4.0, uSeaY + 0.42 + 0.30*uSwell, aLine.z);
    vec3 w = vec3(uCam.x + 34.0 + position.x*90.0, y, mix(-7.0, 0.0, aLine.z));
    float d = distance(w, cameraPosition);
    w.y += position.y*(aLine.y + d*0.00045);
    vL = vec3(w.x, y, aLine.z); vD = d; vE = position.y;
    gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
  }`;

const LINE_FRAG = `uniform vec3 uGrid, uSeaHot; uniform float uTime, uHeat, uSeaY, uDead; varying vec3 vL; varying float vD, vE;
  void main(){
    float per = mix(1.1, 1.6, vL.z), duty = mix(0.45, 0.62, vL.z);
    float k = abs(fract(vL.x/per) - 0.5)*2.0, w = fwidth(vL.x/per)*2.0;
    float soft = w + 0.05*vL.z, dash = mix(1.0 - smoothstep(duty - soft, duty + soft, k), duty, clamp(w*1.2 - 0.3, 0.0, 1.0));
    float fade = exp(-max(vD - 12.0, 0.0)*0.032);
    vec3 grid = uGrid*0.13*smoothstep(uSeaY + 0.6, uSeaY + 3.0, vL.y);
    float e2 = vE*vE; float core = 1.0 - smoothstep(0.03, 0.10 + vD*0.002, abs(vE));
    vec3 liq = (vec3(1.0, 0.17, 0.055)*core*4.2*dash + vec3(1.0, 0.05, 0.03)*(0.16 + 0.10*dash)*pow(max(1.0 - e2, 1e-4), 3.0)) * (0.9 + 0.2*sin(uTime*3.0) + 0.5*uHeat);
    gl_FragColor = vec4(mix(grid*dash, liq, vL.z)*fade*(1.0 - uDead), 1.0);
  }`;

// Tileable craters. RG = slope, B = floor/rim brightness.
const CRATER_FRAG = `varying vec2 vUv; ${PERIODIC}
  vec2 pit(vec2 uv){
    float h = 0.0, b = 0.0, per = 5.0, amp = 1.0;
    for (int o = 0; o < 5; o++) {
      vec2 p = uv*per, i = floor(p), k = p - i; float depth = amp;
      for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
        vec2 g = vec2(x, y), c = mod(i + g, per), a = h2(c + float(o)*7.0), s = h2(c + float(o)*7.0 + 31.0);
        if (s.y > 0.62) continue;
        float r = 0.14 + 0.44*s.x*s.x, d = length(g + 0.2 + 0.6*a - k)/r;
        if (d > 2.2) continue;
        float bowl = d < 1.0 ? max(d*d*1.15 - 1.0, -0.72) : 0.15*exp(-(d - 1.0)*4.2);
        h += bowl*r*depth; b += (d < 1.0 ? -0.18 : 0.42*exp(-(d - 1.0)*3.0))*s.x*depth;
      }
      per *= 2.0; amp *= 0.56;
    }
    return vec2(h, b);
  }
  void main(){
    const float e = 1.0/512.0; vec2 h = pit(vUv);
    gl_FragColor = vec4((pit(vUv + vec2(e, 0)).x - h.x)/e, (pit(vUv + vec2(0, e)).x - h.x)/e, h.y, 1.0);
  }`;

// One screen-wide veil at 42 units: in front of the backdrop, behind the gameplay candles.
// Sunrise shafts, sheets of far rain, the gold air of the finale.
const VEIL_VERT = `varying vec2 vTan;
  void main(){
    vTan = position.xy / vec2(projectionMatrix[0][0], projectionMatrix[1][1]);
    gl_Position = vec4(position.xy, (projectionMatrix[2][2]*-42.0 + projectionMatrix[3][2])/42.0, 1.0);
  }`;

const VEIL_FRAG = `varying vec2 vTan; uniform sampler2D uNoise; uniform vec4 uSunTan, uMoonTan, uBolt;
  uniform float uTime, uStorm, uDawn, uFinale, uDark;
  float shafts(vec2 o, float r){
    float a = atan(o.y, o.x)/6.28318;
    float n = texture2D(uNoise, vec2(a*4.0 + uTime*0.0035, uTime*0.005)).r * texture2D(uNoise, vec2(a*9.0 - uTime*0.004, 0.4 + r*0.05)).g;
    return smoothstep(0.17, 0.42, n);
  }
  void main(){
    vec3 c = vec3(0.0);
    if (uDawn > 0.001) {
      vec2 o = vTan - uSunTan.xy; float r = length(o);
      c += vec3(1.0, 0.70, 0.38)*(shafts(o, r)*0.20*smoothstep(0.0, 0.14, r)*exp(-r*2.0))*uDawn*uSunTan.w;
    }
    if (uFinale > 0.001) {
      vec2 o = vTan - uMoonTan.xy; float r = length(o)/uMoonTan.z;
      c += vec3(1.0, 0.80, 0.48)*shafts(o, r)*0.13*smoothstep(0.86, 1.10, r)*exp(-max(r - 1.0, 0.0)*1.6)*uFinale*uMoonTan.w;
    }
    if (uStorm > 0.001) {
      vec2 s = vec2(vTan.x*0.90 - vTan.y*0.44, vTan.x*0.44 + vTan.y*0.90);
      float n = texture2D(uNoise, vec2(s.x*7.0, s.y*0.34 + uTime*1.15)).g * texture2D(uNoise, vec2(s.x*13.0 + 0.3, s.y*0.62 + uTime*1.75)).r;
      float gust = texture2D(uNoise, vec2(s.x*0.7 + uTime*0.05, s.y*0.12 + uTime*0.21)).b;
      c += vec3(0.40, 0.50, 0.49)*smoothstep(0.26, 0.62, n)*(0.05 + 0.20*smoothstep(0.4, 0.8, gust))*(1.0 + 3.0*uBolt.w)*uStorm;
    }
    c *= 1.0 - uDark*(0.94 - 0.8*uBolt.w);
    gl_FragColor = vec4(c, 1.0);
  }`;

// Near rain: fine slanted threads of wax. Constant velocity, so nothing jumps when the storm fades.
const RAIN_VERT = `attribute vec4 aSeed; uniform float uTime, uPixel, uStorm; varying vec2 vQ; varying float vA;
  void main(){
    const vec3 vel = vec3(-15.0, -31.0, 1.5); vec3 box = vec3(56.0, 26.0, 34.0), mid = cameraPosition + vec3(17.0, -4.0, -20.0);
    vec3 p = mid + mod(aSeed.xyz*box + vel*uTime*(0.8 + 0.4*aSeed.w) - mid, box) - box*0.5;
    vec4 v = viewMatrix * vec4(p, 1.0); vec3 dir = normalize(mat3(viewMatrix)*vel);
    float len = 0.35 + 0.75*aSeed.w, px = 0.75*max(-v.z, 0.1)/uPixel, wide = max(0.011, px);
    v.xyz += dir*position.y*len + vec3(normalize(vec2(-dir.y, dir.x)), 0.0)*position.x*wide;
    vQ = position.xy; vA = uStorm*smoothstep(3.0, 9.0, -v.z)*(0.35 + 0.65*aSeed.w)*min(0.011/px + 0.35, 1.0);
    gl_Position = projectionMatrix * v;
  }`;

const RAIN_FRAG = `varying vec2 vQ; varying float vA; uniform vec4 uBolt; uniform float uDark;
  void main(){ float a = (1.0 - vQ.x*vQ.x)*smoothstep(-1.0, 0.6, -vQ.y)*vA;
    gl_FragColor = vec4(vec3(0.95, 0.62, 0.55)*a*(0.42*(1.0 - 0.72*uDark) + 1.4*uBolt.w), 1.0); }`;

// Weightless wax in low orbit: slow wobbling globs and tumbling chips.
const GLOB_VERT = `attribute vec4 aSeed; uniform float uTime, uAnchor, uOrbit, uDead; uniform vec3 uArm; varying vec3 vW, vN; varying vec4 vS;
  void main(){
    float t = uTime*(0.25 + 0.3*aSeed.y) + aSeed.x*40.0, chip = step(0.62, aSeed.w);
    vec3 n = position, axis = normalize(aSeed.xyz - 0.5 + 1e-3);
    float a = t*mix(0.35, 1.3, chip), c = cos(a), s = sin(a);
    vec3 st = mix(vec3(1.0, 1.25 + 0.35*sin(t*1.3), 1.0), vec3(1.0, 0.42, 0.62), chip);
    vec3 q = n*(1.0 + 0.13*sin(n.y*3.1 + t*2.1) + 0.11*sin(n.x*3.7 - t*1.7) + chip*0.22*sin(n.x*7.0 + aSeed.x*30.0)*cos(n.z*6.0))*st, m = normalize(n/st);
    q = q*c + cross(axis, q)*s + axis*dot(axis, q)*(1.0 - c); m = m*c + cross(axis, m)*s + axis*dot(axis, m)*(1.0 - c);
    float D = mix(13.0, 46.0, aSeed.z), span = D*3.4 + 24.0, z = cameraPosition.z - 9.0 - D, mid = cameraPosition.x + D*0.95 + 10.0;
    float size = mix(0.22 + 0.75*aSeed.y*aSeed.y, 0.16 + 0.22*aSeed.y, chip)*(0.7 + D*0.030);
    vec3 at = vec3(mid + mod(aSeed.x*900.0 - uTime*(0.4 + aSeed.w) - mid + span*0.5, span) - span*0.5, uAnchor + mix(-7.0, 9.5, fract(aSeed.y*7.3)) + sin(t*0.6)*0.9, z);
    vW = at + q*size*uOrbit; vN = m; vS = aSeed;
    if (uDead > 0.001) {
      // After a death: slow bubbles swell out of the wax around the arm and sink back.
      float beat = uTime*(0.16 + 0.12*aSeed.y) + aSeed.x*9.0, age = fract(beat), turn = aSeed.x*6.28318 + floor(beat)*2.4, out1 = 0.75 + 2.6*aSeed.z;
      float big = (0.05 + 0.17*aSeed.w*aSeed.w)*smoothstep(0.0, 0.55, age)*(1.0 - smoothstep(0.93, 1.0, age))*uDead;
      vec3 b = position*vec3(1.0, 0.82, 1.0)*(1.0 + 0.05*sin(uTime*3.0 + position.y*3.0 + aSeed.x*20.0));
      vW = vec3(uArm.x + cos(turn)*out1*1.15, uArm.y - big*0.25, uArm.z + sin(turn)*out1*0.8 - 0.2) + b*big; vN = normalize(position/vec3(1.0, 0.82, 1.0)); vS = vec4(aSeed.x, 0.0, 0.0, 0.0);
    }
    gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
  }`;

const GLOB_FRAG = `${SKY} varying vec3 vW, vN; varying vec4 vS; uniform vec3 uKeyDir;
  void main(){
    vec3 N = normalize(vN), V = normalize(cameraPosition - vW); float k = fract(vS.y*13.7);
    vec3 base = k < 0.5 ? vec3(0.62, 0.030, 0.050) : k < 0.8 ? vec3(0.018, 0.42, 0.17) : vec3(0.50, 0.24, 0.045);
    float rimF = 1.0 - max(dot(N, V), 0.0), key = max(dot(N, uKeyDir), 0.0);
    vec3 M = normalize(vec3(uMoonDir.x, 0.35, uMoonDir.z)), R = reflect(-V, N);
    vec3 c = base*(0.10 + 0.95*key + 0.55*pow(max(dot(-V, normalize(M - N*0.6)), 1e-4), 2.0));
    c += uMoonCol*(pow(rimF, 2.6)*max(dot(N, M)*0.8 + 0.2, 0.0)*0.9 + pow(max(dot(R, M), 1e-4), 60.0)*0.8);
    c += vec3(1.0, 0.95, 0.86)*pow(max(dot(R, uKeyDir), 1e-4), 90.0)*1.1 + skyBase(R)*0.10;
    c *= 1.0 - 0.90*uDark;
    gl_FragColor = vec4(c, 1.0);
  }`;

// ---------------------------------------------------------------- the landing

// A curved piece of the real moon. The origin is where he lands; the ground is level there.
const MOON_R = 38;
const PITS = [ // x, z, radius, depth: the big ones make the hills on the horizon
  [1.5, -13.5, 6.2, 3.0], [-9.5, -10, 5.4, 2.6], [12.5, -8, 5.0, 2.8], [-15, -2, 5.5, 2.2], [18, 1, 5, 2.4], [5.6, -4.2, 2.1, 1.0], [-4.6, -3.3, 2.0, 0.9],
  [-1.0, -4.6, 1.1, 0.50], [4.1, 1.9, 1.35, 0.60], [-2.3, 3.0, 1.35, 0.62], [1.3, 3.5, 0.75, 0.34], [7.4, 0.6, 1.2, 0.55], [-6.6, 1.4, 1.6, 0.70], [3.0, -1.7, 0.60, 0.26],
];
const moonGround = () => {
  let s = 1969;
  const rnd = (a = 0, b = 1) => { s = (s * 16807) % 2147483647; return a + (s / 2147483647) * (b - a); };
  const spot = (inner, outer) => { const [a, d] = [rnd(0, TAU), lerp(inner, outer, rnd() ** 1.4)]; return [Math.cos(a) * d, Math.sin(a) * d]; };
  const pits = [...PITS];
  for (let i = 0; i < 34; i++) { const [size, [x, z]] = [0.16 + 0.55 * rnd() ** 3, spot(1.5, 11)]; pits.push([x, z, size, size * 0.42]); }
  const height = (x, z) => {
    const d = Math.hypot(x, z);
    let h = 0.10 * Math.sin(x * 0.7 + 1) * Math.sin(z * 0.9) + 0.03 * Math.sin(x * 2.3 + z * 1.7);
    for (const [px, pz, size, deep] of pits) {
      const k = Math.hypot(x - px, z - pz) / size;
      if (k < 2.6) h += deep * (k < 1 ? Math.max(k * k * 1.3 - 1, -0.66 + 0.06 * k) : 0.3 * Math.exp(-(k - 1) * 3.4));
    }
    return h * THREE.MathUtils.smoothstep(d, 0.8, 2.3) - (d * d) / (2 * MOON_R);
  };
  const position = [0, 0, 0];
  const index = [];
  const [rings, sectors] = [74, 150];
  for (let j = 1; j <= rings; j++) {
    const d = 0.9 * (Math.exp((j / rings) * 3.9) - 1);
    for (let i = 0; i < sectors; i++) {
      const a = (i / sectors) * TAU;
      const [x, z] = [Math.cos(a) * d, Math.sin(a) * d];
      position.push(x, height(x, z), z);
      const [b, n] = [1 + (j - 1) * sectors, (i + 1) % sectors];
      if (j === 1) index.push(0, 1 + n, 1 + i);
      else index.push(b - sectors + i, b + n, b + i, b - sectors + i, b - sectors + n, b + n);
    }
  }
  // Boulders: squashed, dented balls, half buried.
  for (let k = 0; k < 44; k++) {
    const [x, z] = spot(1.9, 10);
    if (x > 0.3 && x < 2.3 && Math.abs(z) < 0.9) continue;
    const size = 0.035 + 0.24 * rnd() ** 4;
    const [first, across, up, turn] = [position.length / 3, 9, 5, rnd(0, TAU)];
    const ph = [rnd(0, TAU), rnd(0, TAU)];
    for (let j = 0; j <= up; j++) for (let i = 0; i < across; i++) {
      const [a, b] = [(i / across) * TAU, (j / up) * 2.0];
      const dent = 1 + Math.min(b, 1) * (0.18 * Math.sin(a * 2 + ph[0]) + 0.10 * Math.sin(a * 3 + b * 2 + ph[1]));
      const [px, pz] = [Math.cos(a + turn) * Math.sin(b) * size * dent * 1.25, Math.sin(a + turn) * Math.sin(b) * size * dent];
      position.push(x + px, height(x, z) + Math.cos(b) * size * 0.85 + size * 0.25, z + pz);
      if (j === up) continue;
      const [q, n] = [first + j * across, (i + 1) % across];
      index.push(q + i, q + n, q + across + i, q + n, q + across + n, q + across + i);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
};
// Lit and shadowed like the hero; colour, craters, slipper prints and the ring of dust are drawn here.
const moonMaterial = (S) => {
  const material = new THREE.MeshLambertMaterial({ color: 0xffffff, fog: false });
  material.onBeforeCompile = (shader) => {
    for (const k of ['uCrater', 'uNoise', 'uTouch', 'uMoonCol']) shader.uniforms[k] = S[k];
    shader.vertexShader = shader.vertexShader.replace('void main() {', 'varying vec3 vMoon, vMoonN;\nvoid main() {\n  vMoon = position; vMoonN = normal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', `varying vec3 vMoon, vMoonN; uniform sampler2D uCrater, uNoise; uniform float uTouch; uniform vec3 uMoonCol;
      // One slipper print: how deep, and which way its edge leans.
      vec3 print(vec2 p, vec2 at, float turn){
        p -= at; p = vec2(p.x*cos(turn) + p.y*sin(turn), p.y*cos(turn) - p.x*sin(turn));
        vec2 q = p/vec2(0.235, 0.100 + 0.032*smoothstep(-0.10, 0.14, p.x)); float d = length(q);
        float sole = 0.75 + 0.25*sin(p.x*95.0);
        return vec3(q/max(d, 1e-3)*exp(-(d - 1.0)*(d - 1.0)*26.0), (1.0 - smoothstep(0.86, 1.06, d))*sole);
      }
      void main() {`)
      .replace('#include <color_fragment>', `
      vec2 at0 = vMoon.xz, mp = at0 + vMoon.y*vec2(0.16, 0.12); float away = length(vViewPosition);
      vec4 k1 = texture2D(uCrater, mp*0.062 + vec2(0.31, 0.12)), k2 = texture2D(uCrater, mp.yx*0.23 + 0.43), k3 = texture2D(uCrater, mp*0.95 + 0.17);
      float sea = smoothstep(0.36, 0.60, texture2D(uNoise, mp*0.021 + 0.23).r), grain = texture2D(uNoise, mp*0.61).g, dust = texture2D(uNoise, mp*3.3).b;
      float close = exp(-away*0.07);
      float calm = smoothstep(0.6, 3.6, length(mp - vec2(1.2, -0.5)));
      vec2 slope = k1.xy*0.030*calm + vec2(k2.y, k2.x)*0.046*(0.35 + 0.65*calm) + k3.xy*0.030*close + (vec2(texture2D(uNoise, mp*1.7).r, texture2D(uNoise, mp*1.7 + 0.5).g) - 0.5)*0.17*close;
      float tone = mix(0.40, 0.92, sea)*(0.72 + 0.62*grain)*(0.90 + 0.22*dust*close)*(1.0 + 0.30*k1.z + 0.26*k2.z + 0.16*k3.z*close);
      if (uTouch > 0.0) {
        vec3 mark = print(at0, vec2(-1.62, 0.13), 0.10) + print(at0, vec2(-1.40, -0.17), -0.06) + print(at0, vec2(-0.78, 0.15), 0.04) + print(at0, vec2(-0.60, -0.15), -0.10);
        slope += mark.xy*0.55; tone *= 1.0 - 0.42*clamp(mark.z, 0.0, 1.0);
      }
      diffuseColor.rgb = mix(vec3(0.84, 0.75, 0.68), vec3(1.0, 0.93, 0.80), sea)*max(tone, 0.02)*0.50;
      slope *= clamp(vMoonN.y*1.6 - 0.55, 0.12, 1.0);
      vec3 moonN = normalize(normalize(vMoonN) - vec3(slope.x, 0.0, slope.y));`)
      .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix*vec4(moonN, 0.0)).xyz);')
      .replace('#include <emissivemap_fragment>', `
      if (uTouch > 0.0 && uTouch < 4.0) {
        float d = length(at0), at = 0.35 + 3.4*(1.0 - exp(-uTouch*0.95)), w = (d - at)/(0.12 + 0.30*uTouch);
        totalEmissiveRadiance += vec3(1.0, 0.84, 0.60)*exp(-w*w)*exp(-uTouch*1.5)*(0.35 + 0.75*dust)*0.62;
      }`);
  };
  return material;
};
// Dust without air: every grain flies its own slow arc and nothing billows. The last fifth belongs to the flag.
const DUST_VERT = `attribute vec4 aSeed; uniform float uTouch, uPixel; uniform vec3 uLandAt; varying vec2 vD;
  void main(){
    float flag = step(0.8, aSeed.w), t = uTouch - flag*0.56 - aSeed.y*0.05;
    float a = aSeed.x*6.28318, out1 = mix(0.55 + 2.7*aSeed.y, 0.25 + 0.75*aSeed.y, flag), up = mix(0.35 + 1.55*aSeed.z*aSeed.z, 0.35 + 0.9*aSeed.z, flag);
    float life = 2.0*up/1.05, k = clamp(t/life, 0.0, 1.0); t = min(t, life);
    vec3 p = vec3(cos(a)*(0.22 + out1*t) + flag*0.9, 0.02 + up*t - 0.525*t*t, sin(a)*(0.16 + out1*t)*0.9 - flag*0.18);
    p.y -= dot(p.xz, p.xz)/${f(2 * MOON_R)};
    vec4 mv = viewMatrix*vec4(uLandAt + p, 1.0);
    float size = (0.016 + 0.055*aSeed.z*aSeed.y + 0.016*k)*step(0.0, t);
    gl_PointSize = size*uPixel/max(-mv.z, 0.1)*2.0; gl_Position = projectionMatrix*mv;
    if (t <= 0.0 || k >= 1.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    vD = vec2((1.0 - k)*smoothstep(0.0, 0.06, t)*mix(1.0, 0.45, smoothstep(0.02, 0.07, size)), aSeed.y);
  }`;
const DUST_FRAG = `varying vec2 vD; uniform vec3 uKeyDir;
  void main(){ vec2 q = gl_PointCoord*2.0 - 1.0; float r = dot(q, q); if (r > 1.0) discard;
    vec3 n = vec3(q.x, -q.y, sqrt(1.0 - r)); float lit = 0.35 + 0.65*clamp(dot(n, normalize(vec3(-0.8, 0.4, 0.5))), 0.0, 1.0);
    gl_FragColor = vec4(vec3(1.0, 0.86, 0.64)*lit*1.05, vD.x*(1.0 - r)*(1.0 - r)); }`;
// Our own flag. As on the real one a rod along the top keeps it open, and the creases never fall out.
const flagTexture = () => {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [512, 320];
  const c = canvas.getContext('2d');
  c.fillStyle = '#fff1d6'; c.fillRect(0, 0, 512, 320);
  c.fillStyle = '#c9ccc8'; c.fillRect(0, 0, 10, 10); // pole
  c.fillStyle = '#2f55d8'; c.fillRect(0, 86, 9, 44); c.fillStyle = '#1b2f86'; c.fillRect(0, 130, 9, 34); c.fillStyle = '#ffffff'; c.fillRect(0, 164, 9, 44); // slipper
  c.translate(256, 165); c.scale(1.22, 1.12); c.translate(-256, -160);
  c.lineCap = 'round';
  c.strokeStyle = '#1d2b26'; c.lineWidth = 9; c.beginPath(); c.moveTo(256, 268); c.lineTo(256, 288); c.moveTo(256, 118); c.quadraticCurveTo(256, 100, 262, 90); c.stroke();
  c.fillStyle = '#12b45c'; c.beginPath(); c.roundRect(198, 116, 116, 156, 14); c.fill();
  c.fillStyle = '#5fe08f'; c.beginPath(); c.roundRect(198, 112, 116, 30, 14); c.fill();
  for (const [x, w, h] of [[206, 20, 66], [236, 16, 40], [262, 20, 88], [292, 18, 50]]) { c.beginPath(); c.roundRect(x, 122, w, h, w / 2); c.fill(); }
  c.fillStyle = '#ff9a2e'; c.beginPath(); c.moveTo(264, 24); c.bezierCurveTo(300, 62, 288, 98, 262, 98); c.bezierCurveTo(234, 98, 230, 66, 264, 24); c.fill();
  c.fillStyle = '#ffe28a'; c.beginPath(); c.moveTo(264, 54); c.bezierCurveTo(282, 76, 276, 94, 263, 94); c.bezierCurveTo(248, 94, 248, 76, 264, 54); c.fill();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
};
// One slipper: a sole and a wide strap. The colours sit in the hidden left edge of the flag's picture.
const slipperGeometry = () => {
  const position = [];
  const uv = [];
  const index = [];
  const grid = (rows, cols, at, tone) => {
    const first = position.length / 3;
    for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) { position.push(...at(i / cols, j / rows)); uv.push(0.008, tone(i / cols, j / rows)); }
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) { const a = first + j * (cols + 1) + i; index.push(a, a + 1, a + cols + 1, a + 1, a + cols + 2, a + cols + 1); }
  };
  const [blue, white, deep] = [0.66, 0.42, 0.54];
  // Sole: a closed loft, narrower in the middle.
  grid(10, 20, (u, v) => {
    const a = u * TAU;
    const [ring, y] = [v < 0.5 ? Math.min(v * 4, 1) : Math.min((1 - v) * 4, 1), v < 0.5 ? 0.085 : -0.03];
    const blunt = (q, k) => Math.sign(q) * Math.abs(q) ** k;
    const x = blunt(Math.cos(a), 0.62) * 0.29;
    const wide = 0.128 + 0.055 * x + 0.10 * x * x;
    const round = ring ** 0.5;
    return [x * round, y - (1 - Math.abs(v - 0.5) * 2) * (y - 0.027) + 0.02 * Math.cos(a) ** 2 * round, blunt(Math.sin(a), 0.75) * wide * round];
  }, (u, v) => (v < 0.30 ? deep : v < 0.62 ? white : blue));
  // Strap: an arch over the front half, with two pale stripes.
  for (const inside of [0, 1]) grid(6, 10, (u, v) => {
    const a = Math.PI * u;
    const x = 0.02 + 0.17 * v;
    return [x + 0.03 * Math.sin(a), 0.05 + Math.sin(a) * (0.115 - inside * 0.012) - 0.03 * v * Math.sin(a), -Math.cos(a) * (0.150 - inside * 0.01)];
  }, (u, v) => (inside ? deep : (v > 0.24 && v < 0.42) || (v > 0.58 && v < 0.76) ? white : blue));
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
};
const flagGeometry = () => {
  const position = [];
  const uv = [];
  const index = [];
  const tube = (a, b, r) => {
    const first = position.length / 3;
    const dir = new THREE.Vector3().fromArray(b).sub(new THREE.Vector3().fromArray(a)).normalize();
    const side = Math.abs(dir.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
    const other = dir.clone().cross(side);
    for (const end of [a, b]) for (let i = 0; i < 8; i++) {
      const [c, s] = [Math.cos((i / 8) * TAU) * r, Math.sin((i / 8) * TAU) * r];
      position.push(end[0] + side.x * c + other.x * s, end[1] + side.y * c + other.y * s, end[2] + side.z * c + other.z * s);
      uv.push(0.01, 0.985);
    }
    for (let i = 0; i < 8; i++) { const n = (i + 1) % 8; index.push(first + i, first + n, first + 8 + i, first + n, first + 8 + n, first + 8 + i); }
  };
  tube([0, -0.3, 0], [0, 1.94, 0], 0.024);
  tube([0, 1.875, 0], [1.24, 1.89, 0], 0.013);
  const first = position.length / 3;
  for (let j = 0; j <= 12; j++) for (let i = 0; i <= 22; i++) {
    const [u, v] = [i / 22, j / 12];
    const loose = 0.25 + 0.75 * v;
    position.push(0.02 + u * 1.20 - 0.035 * v * u, 1.88 + 0.012 * u - v * 0.76 - 0.03 * v * Math.sin(u * 9 + 0.6),
      0.012 + loose * (0.040 * Math.sin(u * 12.5 + v * 1.6) + 0.022 * Math.sin(u * 23 - v * 3 + 1)) + 0.02 * Math.sin(v * 8 + u * 3));
    uv.push(0.02 + u * 0.96, 0.98 - v * 0.96);
    if (i < 22 && j < 12) { const a = first + j * 23 + i; index.push(a, a + 23, a + 1, a + 1, a + 23, a + 24); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
};

const plane = () => {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
};

// ---------------------------------------------------------------- zone tables as flat numbers

const COLOURS = ['top', 'mid', 'sage', 'low', 'hor', 'haze', 'warmFar', 'warmNear', 'moon', 'seaDeep', 'sea', 'seaHot', 'grid', 'sun',
  'key', 'hemiSky', 'hemiGround', 'rim', 'fog', 'ember', 'back', 'stump'];
const SCALARS = ['keyI', 'hemiI', 'rimI', 'envI', 'fogK', 'curve', 'wind', 'mood', 'storm', 'dawn', 'orbit', 'calm', 'swell', 'gloss',
  'vein', 'stars', 'aurora', 'sunk', 'streak', 'pale', 'relief', 'moonX', 'moonY', 'moonR', 'clear', 'city'];
const AT = Object.fromEntries([...COLOURS.map((k, i) => [k, i * 3]), ...SCALARS.map((k, i) => [k, COLOURS.length * 3 + i])]);
const rgb = (c) => (Array.isArray(c) ? c : new THREE.Color(c).toArray());
const flatten = (z) => new Float32Array([...COLOURS.flatMap((k) => rgb(z[k])), ...SCALARS.map((k) => z[k])]);
const TABLE = ZONES.map(flatten); // the first row is the night of this run
const NIGHT_TABLES = NIGHTS.map(flatten);
const NIGHT_KEYS = MOOD_KEYS.map((k) => rgb(NIGHT[k]));
const BULL_SHIFT = MOOD_KEYS.map((k, i) => rgb(BULL[k]).map((v, c) => v - NIGHT_KEYS[i][c]));
const BEAR_SHIFT = MOOD_KEYS.map((k, i) => rgb(BEAR[k]).map((v, c) => v - NIGHT_KEYS[i][c]));

const FADE = 2.5; // seconds for one zone to become the next
const smooth = (k) => k * k * (3 - 2 * k);
const lerp = THREE.MathUtils.lerp;

// Where the moon and the sun stand, in screen units of the running camera: x, y, radius (fractions of the
// half width / half height). `end` is the place at progress 1; the moon grows 2.2x on the way.
const SHOTS = {
  wide: { fwd: [7.1, -1.75, -11.8], fov: 40, moon: [0.57, 0.49, 0.285], end: [0.66, 0.66], sun: -0.70, finFwd: [6.3, 1.6, -7.8], fin: [0.16, 0.14, 0.98], earth: [0.56, 0.50, 0.135], landed: [5.9, -0.35, -8.8] },
  tall: { fwd: [13.8, -4.5, -9.6], fov: 58, moon: [0.40, 0.555, 0.215], end: [0.52, 0.62], sun: 0.62, finFwd: [4.4, 0.7, -10.4], fin: [0.10, 0.24, 0.55], earth: [-0.66, 0.66, 0.085], landed: [3.3, -1.95, -9.4] },
};

// ---------------------------------------------------------------- world

export const createWorld = (stage) => {
  const { scene, renderer } = stage;
  const u = (value) => ({ value });
  const v3 = (x = 0, y = 0, z = 0) => u(new THREE.Vector3(x, y, z));

  const volume = randomVolume();
  const ruins = sculptRuins();
  const jobs = {
    uWax: baked(WAX_FRAG, 512, 512, { type: THREE.HalfFloatType, anisotropy: 4 }),
    uNoise: baked(NOISE_FRAG, 256, 256),
    uCrater: baked(CRATER_FRAG, 512, 512, { type: THREE.HalfFloatType, anisotropy: 2 }),
    uCloud: baked(CLOUD_FRAG, 1024, 512, { uniforms: { uVol: u(volume), uPuff: u(cloudPuffs()) }, wrap: THREE.ClampToEdgeWrapping }),
  };

  const S = {
    uTime: u(0), uHeat: u(0), uMood: u(0), uSeaY: u(-8), uSeaLevel: u(-8), uAnchor: u(0), uWave: u(0), uDrift: u(0), uPixel: u(900), uDetail: u(1),
    uTop: v3(), uMid: v3(), uSage: v3(), uLow: v3(), uHor: v3(), uHaze: v3(), uWarmFar: v3(), uWarmNear: v3(), uMoonCol: v3(),
    uSeaDeep: v3(), uSea: v3(), uSeaHot: v3(), uGrid: v3(), uSunCol: v3(), uEmber: v3(), uBack: v3(1, 1, 1), uStump: v3(), uEnvSea: v3(), uEnvKey: v3(),
    uMoonDir: v3(0.8, 0.04, -0.6), uSunDir: v3(0.4, -0.08, -0.9), uKeyDir: u(KEY_DIR.clone()), uKeyCol: v3(1.0, 0.86, 0.68),
    uMoonTan: u(new THREE.Vector4()), uSunTan: u(new THREE.Vector4()), uMoonLit: u(new THREE.Vector4(-0.46, 0.50, 0.72, 0)), uMoonRot: u(new THREE.Vector2(1, 0)),
    uGlowAz: u(new THREE.Vector2(1, 0)), uMoonAz: v3(1, 0, 0), uBolt: u(new THREE.Vector4()),
    uFogK: u(0.0088), uCurve: u(1 / 6400), uDip: u(0.09), uDark: u(0), uOut: u(0), uClear: u(0), uCity: u(0), uDead: u(0), uArm: v3(), uEarth: u(new THREE.Vector4(0, 0, 0.1, 0)), uTouch: u(-1), uLandAt: v3(), uStorm: u(0), uDawn: u(0), uOrbit: u(0), uFinale: u(0),
    uCalm: u(1), uSwell: u(0), uGloss: u(1), uVein: u(1), uStars: u(1), uAurora: u(1), uSunk: u(0.8), uStreak: u(0.62), uPale: u(0),
    uBase: u([0, 0, 0, 0]), uOrigin: v3(), uYaw: u(new THREE.Vector2(1, 0)), uCam: v3(),
    uRing: u(Array.from({ length: RINGS }, () => new THREE.Vector4(0, 0, -99, 0))), uRings: u(0),
    uPrices: u(priceTable(ruins.pools)), uMoonMap: u(null),
    ...Object.fromEntries(Object.entries(jobs).map(([k, job]) => [k, u(job.texture)])),
  };
  const moonLoaded = new Promise((resolve) => {
    S.uMoonMap.value = new THREE.TextureLoader().load(new URL('../assets/moon.jpg', import.meta.url).href, resolve, undefined, resolve);
  });
  S.uMoonMap.value.colorSpace = THREE.SRGBColorSpace;
  S.uMoonMap.value.anisotropy = 4;

  const add = (name, geometry, vertexShader, fragmentShader, order, options = {}) => {
    const mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({ uniforms: S, vertexShader, fragmentShader, ...options }));
    mesh.name = name;
    mesh.frustumCulled = false;
    mesh.renderOrder = order;
    mesh.matrixAutoUpdate = false;
    scene.add(mesh);
    return mesh;
  };
  const glow = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending };
  const instanced = (geometry, name, rows, size) => {
    geometry.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(rows.flat()), size));
    geometry.instanceCount = rows.length;
    return geometry;
  };
  let seed = 4242;
  const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const seeds = (n) => Array.from({ length: n }, () => [random(), random(), random(), random()]);

  // Opaque passes run front to back: sea and sky are last, so hidden pixels cost nothing.
  const seaHigh = seaGeometry(130, 104);
  const seaLow = seaGeometry(76, 60);
  const sea = add('sea', seaHigh, SEA_VERT, SEA_FRAG, 50, { side: THREE.DoubleSide });
  add('sky', triangle(), SKY_VERT, SKY_FRAG, 60, { depthWrite: false });

  add('candles', backdropGeometry(ruins), CANDLE_VERT, CANDLE_FRAG, 40);
  // Order matters: the smoke is last, so quality 0 can leave it out.
  const flames = [...LAYERS.flatMap(({ n }, l) => (l < FAR ? [] : Array.from({ length: n }, (_, i) => [i, l, 0, 0, 0, 0]))), ...ruins.flames, ...ruins.smoke];
  const flameGeo = instanced(instanced(plane(), 'aInst', flames.map((k) => k.slice(0, 2)), 2), 'aPos', flames.map((k) => k.slice(2)), 4);
  add('flames', flameGeo, FLAME_VERT, FLAME_FRAG, 3, glow);

  // aA: x phase, z, lift, half height. aB: atlas cell, aspect, opacity (sign flips), drift.
  const clouds = [
    [0.08, -108, -9, 13, 0, 0.5, 0.8, 0.9], [0.50, -110, -9, 15, 2, 0.5, -0.8, 0.9], [0.30, -70, -9, 9, 3, 0.5, 0.7, 1.1],
    [0.80, -108, -9, 14, 1, 0.5, 0.8, 0.9], [0.72, -70, -9, 10, 4, 0.5, -0.7, 1.1], [0.02, -72, -9, 8, 5, 0.5, 0.65, 1.1],
    [0.45, -41, -9, 6, 6, 0.45, 0.4, 1.3], [0.95, -42, -9, 6.5, 7, 0.45, -0.4, 1.3],
  ];
  const cloudGeo = instanced(instanced(plane(), 'aA', clouds.map((c) => c.slice(0, 4)), 4), 'aB', clouds.map((c) => c.slice(4)), 4);
  const mist = add('mist', cloudGeo, CLOUD_VERT, CLOUD_FRAG_LIT, 1, { transparent: true, depthWrite: false });

  const emberGeo = new THREE.BufferGeometry();
  emberGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(170 * 3), 3));
  emberGeo.setAttribute('aSeed', new THREE.BufferAttribute(new Float32Array(seeds(170).flat()), 4));
  const embers = new THREE.Points(emberGeo, new THREE.ShaderMaterial({ uniforms: S, vertexShader: EMBER_VERT, fragmentShader: EMBER_FRAG, ...glow }));
  embers.name = 'embers';
  embers.frustumCulled = false;
  embers.renderOrder = 5;
  scene.add(embers);

  const lines = [[-3, 0.012, 0], [-2, 0.012, 0], [-1, 0.012, 0], [0, 0.012, 0], [1, 0.012, 0], [2, 0.012, 0], [0, 0.42, 1]];
  add('lines', instanced(plane(), 'aLine', lines, 3), LINE_VERT, LINE_FRAG, 4, glow);


  // Only drawn in the zones that need them.
  const veil = add('veil', triangle(), VEIL_VERT, VEIL_FRAG, 6, glow);
  const rainGeo = instanced(plane(), 'aSeed', seeds(420), 4);
  const rain = add('rain', rainGeo, RAIN_VERT, RAIN_FRAG, 7, { ...glow, side: THREE.DoubleSide });
  const ball = new THREE.IcosahedronGeometry(1, 4);
  const globGeo = new THREE.InstancedBufferGeometry();
  globGeo.setAttribute('position', ball.attributes.position);
  instanced(globGeo, 'aSeed', seeds(22), 4);
  const globs = add('globs', globGeo, GLOB_VERT, GLOB_FRAG, 41);

  // ---- the landing: hidden until the moon is reached
  const ground = new THREE.Mesh(moonGround(), moonMaterial(S));
  ground.name = 'moon ground';
  ground.receiveShadow = ground.castShadow = true;
  const flag = new THREE.Mesh(flagGeometry(), new THREE.MeshLambertMaterial({ map: flagTexture(), color: 0xd2ccc0, side: THREE.DoubleSide, fog: false }));
  flag.name = 'flag';
  flag.castShadow = flag.receiveShadow = true;
  // Parked far below: the first frames draw everything once, also after a lost context.
  const slipper = new THREE.Mesh(slipperGeometry(), flag.material);
  slipper.name = 'slipper';
  slipper.receiveShadow = slipper.castShadow = true;
  for (const o of [ground, flag, slipper]) { o.frustumCulled = false; o.position.y = -900; scene.add(o); }
  ground.renderOrder = 10;
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(420 * 3), 3));
  dustGeo.setAttribute('aSeed', new THREE.BufferAttribute(new Float32Array(seeds(420).flat()), 4));
  const dustRing = new THREE.Points(dustGeo, new THREE.ShaderMaterial({ uniforms: S, vertexShader: DUST_VERT, fragmentShader: DUST_FRAG, transparent: true, depthWrite: false }));
  dustRing.name = 'moon dust';
  dustRing.frustumCulled = false;
  dustRing.renderOrder = 8;
  scene.add(dustRing);
  const wax = ['sea', 'candles', 'flames', 'lines', 'embers'].map((name) => scene.getObjectByName(name));

  // ---- lights
  const sun = new THREE.DirectionalLight(0xffffff, 3.1);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 1024);
  const cam = sun.shadow.camera;
  cam.left = -13; cam.right = 13; cam.top = 6.5; cam.bottom = -6.5; cam.near = 5; cam.far = 60;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.03;
  sun.shadow.radius = 2;
  const rim = new THREE.DirectionalLight(0xffffff, 1.15);
  const hemi = new THREE.HemisphereLight(0xffffff, 0xffffff, 0.55);
  scene.add(sun, sun.target, rim, rim.target, hemi);
  const lightRight = new THREE.Vector3();
  const lightUp = new THREE.Vector3();
  const key = new THREE.Vector3(); // on the moon the sun stands low, so every pebble has a long shadow
  const aim = (low) => {
    key.lerpVectors(KEY_DIR, LOW_SUN, low).normalize();
    lightRight.set(0, 1, 0).cross(key).normalize();
    lightUp.copy(key).cross(lightRight);
    S.uKeyDir.value.copy(key);
  };
  aim(0);
  const fog = new THREE.FogExp2(0x000000, 0.0088);
  scene.fog = fog;
  scene.background = null;

  // ---- zone blending: weights over the table, plus the finale on top
  const mix = new Float32Array(TABLE[0].length);
  const weight = [1, 0, 0, 0];
  const from = [1, 0, 0, 0];
  const envs = [];
  const nightEnvs = [];
  let evening = 0;
  let zone = 0;
  let fade = 1;
  let fin = 0;
  let mood = 0;
  let heat = 0;
  let trip = 0;
  let landT = -1; // seconds since the ground began to rise; negative: not on the moon
  let touchT = -1;
  let near = 0; // 0..1: how far the moon has come up to him
  let night = 0; // 0..1: the gold drains out of the sky after the landing
  const landAt = new THREE.Vector3();
  let dark = 0; // power cut
  let darkAt = -99;
  let lamp = 1; // the moon as a lamp: flickers before it goes out and before it comes back

  const blend = () => {
    const gold = fin * (1 - night);
    const keep = 1 - gold;
    for (let i = 0; i < mix.length; i++) {
      let sum = TABLE[FINALE][i] * gold;
      for (let z = 0; z < 4; z++) if (weight[z] > 0) sum += TABLE[z][i] * weight[z] * keep;
      mix[i] = sum;
    }
    const k = Math.abs(mood) * mix[AT.mood];
    const shift = mood >= 0 ? BULL_SHIFT : BEAR_SHIFT;
    MOOD_KEYS.forEach((key, i) => { for (let c = 0; c < 3; c++) mix[AT[key] + c] = Math.max(mix[AT[key] + c] + shift[i][c] * k, 0); });
  };
  const vec = (uniform, key) => uniform.value.fromArray(mix, AT[key]);
  const DIMMED = ['uTop', 'uMid', 'uSage', 'uLow', 'uHor', 'uHaze', 'uSunCol', 'uGrid', 'uSeaDeep', 'uSea', 'uSeaHot', 'uBack', 'uStump'].map((k) => S[k].value);
  const curve = (points, x) => {
    let i = 1;
    while (i < points.length - 1 && points[i][0] < x) i++;
    const [[x0, y0], [x1, y1]] = [points[i - 1], points[i]];
    return lerp(y0, y1, clamp((x - x0) / (x1 - x0), 0, 1));
  };
  const LAMP_OFF = [[0, 1], [0.08, 0.12], [0.20, 0.75], [0.30, 0.05], [0.48, 0.42], [0.66, 0]]; // seconds, light
  const LAMP_ON = [[0.10, 1], [0.38, 0.12], [0.55, 0.7], [0.76, 0.05], [0.88, 0.45], [1, 0]]; // dark, light
  const powerCut = (next, dt, t) => {
    if (next > 0 && dark === 0) darkAt = t;
    const failing = next > 0 && next >= dark;
    lamp = next === 0 ? 1 : failing ? curve(LAMP_OFF, t - darkAt) : curve(LAMP_ON, next);
    S.uOut.value = clamp(S.uOut.value + (failing ? dt / 1.8 : -dt / 0.6), 0, 1);
    dark = S.uDark.value = next;
  };
  const tint = (colour, key) => colour.fromArray(mix, AT[key]);

  const applyLook = () => {
    vec(S.uTop, 'top'); vec(S.uMid, 'mid'); vec(S.uSage, 'sage'); vec(S.uLow, 'low'); vec(S.uHor, 'hor'); vec(S.uHaze, 'haze');
    vec(S.uWarmFar, 'warmFar'); vec(S.uWarmNear, 'warmNear'); vec(S.uMoonCol, 'moon'); vec(S.uSunCol, 'sun'); vec(S.uGrid, 'grid');
    vec(S.uSeaDeep, 'seaDeep'); vec(S.uSea, 'sea'); vec(S.uSeaHot, 'seaHot'); vec(S.uEmber, 'ember'); vec(S.uBack, 'back'); vec(S.uStump, 'stump');
    S.uFogK.value = fog.density = mix[AT.fogK]; S.uCurve.value = mix[AT.curve];
    S.uStorm.value = mix[AT.storm]; S.uDawn.value = mix[AT.dawn]; S.uOrbit.value = mix[AT.orbit]; S.uFinale.value = fin * (1 - night);
    S.uCalm.value = mix[AT.calm]; S.uSwell.value = mix[AT.swell]; S.uGloss.value = mix[AT.gloss]; S.uVein.value = mix[AT.vein];
    S.uStars.value = mix[AT.stars]; S.uAurora.value = mix[AT.aurora]; S.uSunk.value = mix[AT.sunk]; S.uStreak.value = mix[AT.streak]; S.uPale.value = mix[AT.pale];
    S.uClear.value = mix[AT.clear]; S.uCity.value = mix[AT.city];
    const flash = S.uBolt.value.w;
    const left = lerp(1, 0.03, dark) + dark * flash * 0.7; // what is left of the light; lightning brings it back for a moment
    if (dark > 0) {
      for (const colour of DIMMED) colour.multiplyScalar(left);
      S.uMoonCol.value.multiplyScalar(Math.max(lamp, 0.015) + dark * flash * 0.4);
      S.uVein.value *= 1 - 0.9 * dark; S.uAurora.value *= 1 - dark;
    }
    S.uKeyCol.value.set(1.0, 0.86, 0.68).multiplyScalar(left);
    tint(sun.color, 'key'); tint(rim.color, 'rim'); tint(hemi.color, 'hemiSky'); tint(hemi.groundColor, 'hemiGround'); tint(fog.color, 'fog').multiplyScalar(left);
    sun.intensity = (mix[AT.keyI] + 0.3 * mood) * left;
    rim.intensity = mix[AT.rimI] * lerp(1, 0.05 + 0.5 * lamp, dark) + 1.8 * flash;
    hemi.intensity = (mix[AT.hemiI] + 0.1 * mood) * lerp(1, 0.09, dark) + 0.45 * flash;
    if (near > 0) {
      sun.intensity = lerp(sun.intensity, 4.5, near);
      hemi.intensity *= 1 - 0.40 * night;
      rim.color.lerp(EARTH_BLUE, 0.75 * night);
      sun.color.lerp(SUN_WHITE, 0.7 * near);
      rim.intensity = lerp(rim.intensity, 2.6, night);
    }
  };

  // The reflection map is swapped while its strength dips in the middle of a fade, so nobody sees the cut.
  const applyEnvironment = () => {
    let best = 0;
    for (let z = 1; z < 4; z++) if (weight[z] > weight[best]) best = z;
    const lead = fin > 0.5 ? fin : weight[best] * (1 - fin);
    scene.environment = envs[fin > 0.5 ? FINALE : best] ?? null;
    scene.environmentIntensity = mix[AT.envI] * (lerp(1, 0.06, dark) + dark * S.uBolt.value.w * 0.4) * (0.45 + 0.55 * THREE.MathUtils.smoothstep(lead, 0.5, 0.95));
  };

  // ---- moon and sun placement
  const base = { fwd: new THREE.Vector3(), right: new THREE.Vector3(), up: new THREE.Vector3(), finDir: new THREE.Vector3(), earthDir: new THREE.Vector3(), tan: 0, shot: SHOTS.wide };
  const UP = new THREE.Vector3(0, 1, 0);
  const v = new THREE.Vector3();
  let aspect = 0;
  let sunYaw = 0;
  const onScreen = (out, nx, ny) => out.copy(base.fwd).addScaledVector(base.right, nx * base.tan * aspect).addScaledVector(base.up, ny * base.tan).normalize();
  const setBase = (fwd) => {
    base.fwd.fromArray(fwd).normalize();
    base.right.crossVectors(base.fwd, UP).normalize();
    base.up.crossVectors(base.right, base.fwd);
  };
  const frameShot = (camera) => {
    aspect = camera.aspect;
    const shot = aspect < 0.8 ? SHOTS.tall : SHOTS.wide;
    base.shot = shot;
    base.tan = Math.tan(THREE.MathUtils.degToRad((aspect >= 0.8 && aspect < 1.2 ? 48 : shot.fov) / 2));
    setBase(shot.finFwd);
    onScreen(base.finDir, shot.fin[0], shot.fin[1]);
    setBase(shot.landed);
    onScreen(base.earthDir, shot.earth[0], shot.earth[1]);
    setBase(shot.fwd);
    onScreen(v, shot.sun, 0);
    sunYaw = Math.atan2(v.x, -v.z);
  };
  const project = (out, dir, camera, size) => {
    v.copy(dir).transformDirection(camera.matrixWorldInverse);
    const front = v.z < -0.05;
    out.set(front ? v.x / -v.z : 99, front ? v.y / -v.z : 99, size, front ? 1 : 0);
  };
  const placeSky = (camera, anchor) => {
    const { moon, end, fin: last } = base.shot;
    const [mx, my] = [mix[AT.moonX], mix[AT.moonY]];
    const dir = onScreen(S.uMoonDir.value, lerp(moon[0], end[0], trip) + mx, lerp(moon[1], end[1], trip) + my);
    dir.y -= clamp((camera.position.y - 3.6 - anchor) * 0.0016, -0.02, 0.02);
    dir.lerp(base.finDir, smooth(fin)).normalize();
    const grown = moon[2] * mix[AT.moonR] * (1 + 1.2 * trip) * (1 + 0.06 * heat);
    project(S.uMoonTan.value, dir, camera, lerp(grown, last[2], smooth(fin)) * base.tan);
    S.uMoonAz.value.set(dir.x, dir.z, 0).normalize().setZ(0.10 * trip);
    v.set(0, 1, 0).transformDirection(camera.matrixWorldInverse);
    const len = Math.hypot(v.x, v.y) || 1;
    S.uMoonRot.value.set(v.y / len, -v.x / len);
    if (near > 0) {
      // The disc swells and sinks until its edge is the horizon he stands on.
      const [tan, k] = [S.uMoonTan.value, near * near];
      const size = lerp(tan.z, base.tan * 7, k);
      tan.set(tan.x, lerp(tan.y, base.tan * -0.45 - size, k), size, tan.w * (1 - smooth(clamp((near - 0.55) / 0.45, 0, 1))));
      project(S.uEarth.value, base.earthDir, camera, base.shot.earth[2] * base.tan);
      S.uEarth.value.w *= smooth(clamp(night * 1.4 - 0.4, 0, 1));
    }
    const relief = mix[AT.relief];
    S.uMoonLit.value.set(lerp(-0.46, -0.74, relief), lerp(0.50, 0.42, relief), lerp(0.72, 0.56, relief), relief);

    // The sun climbs to the horizon as the sunrise fades in.
    const dawn = S.uDawn.value;
    const lift = lerp(-0.24, -0.070, smooth(clamp(dawn, 0, 1)));
    S.uSunDir.value.set(Math.sin(sunYaw), lift, -Math.cos(sunYaw)).normalize();
    project(S.uSunTan.value, S.uSunDir.value, camera, 1);
    S.uGlowAz.value.set(lerp(dir.x, S.uSunDir.value.x, dawn * 0.75), lerp(dir.z, S.uSunDir.value.z, dawn * 0.75)).normalize();
  };

  // ---- lightning
  const calmFlash = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0.25 : 1;
  let strikeAt = Infinity;
  let strikeT = -99;
  let strikePower = 1;
  const strike = (power = 1) => {
    const half = Math.atan(base.tan * aspect);
    strikeT = S.uTime.value;
    strikePower = power;
    S.uBolt.value.x = Math.atan2(base.fwd.x, -base.fwd.z) + (Math.random() * 1.15 - 0.75) * half;
    S.uBolt.value.y = Math.random() * 50;
    api.onStrike?.({ power, delay: 0.25 + Math.random() * 0.9 });
  };
  const updateLightning = (t) => {
    if (S.uStorm.value < 0.5) strikeAt = Infinity;
    else if (strikeAt === Infinity || strikeAt - t > 20) strikeAt = t + 0.4;
    if (t >= strikeAt) { strike(0.65 + Math.random() * 0.45); strikeAt = t + 3.2 + Math.random() * 4.5; }
    // Two soft peaks per strike at most: visible drama without strobing.
    const age = t - strikeT;
    const live = age >= 0 && age < 1.6;
    const second = age > 0.17 ? 0.65 * Math.exp(-(age - 0.17) * 6.5) : 0;
    S.uBolt.value.w = live ? strikePower * calmFlash * (1 - Math.exp(-age * 55)) * (Math.exp(-age * 9) + second) : 0;
    S.uBolt.value.z = live && age < 0.55 ? strikePower * Math.max(Math.exp(-age * 5), second) : 0;
  };

  const centre = new THREE.Vector3();
  let anchor = null;
  let nextRing = 1;
  let nextBubble = 0;
  let frames = 0;
  let level = 2;

  const snapShadow = (x, y) => {
    // Move the shadow frustum in whole texels, otherwise edges crawl while he runs.
    const texel = 26 / sun.shadow.mapSize.x;
    if (landT >= 0) aim(smooth(clamp((landT - 0.2) / 1.2, 0, 1)));
    centre.set(x + 5 * (1 - near), y - 1 + near, 0);
    const r = centre.dot(lightRight);
    const t = centre.dot(lightUp);
    centre.addScaledVector(lightRight, Math.round(r / texel) * texel - r);
    centre.addScaledVector(lightUp, Math.round(t / texel) * texel - t);
    sun.target.position.copy(centre);
    sun.position.copy(centre).addScaledVector(key, 30);
    rim.target.position.copy(centre);
    const { value: moon } = S.uMoonDir;
    const { value: day } = S.uSunDir;
    const dawn = S.uDawn.value;
    v.set(lerp(moon.x, day.x, dawn), lerp(1.05, 0.85, dawn), lerp(moon.z, day.z, dawn)).normalize().lerp(EARTHSHINE, near).normalize();
    rim.position.copy(centre).addScaledVector(v, 30);
  };

  const enterZone = (next, dt) => {
    if (next < zone) { zone = next; fade = 1; for (let z = 0; z < 4; z++) weight[z] = z === next ? 1 : 0; return; }
    if (next > zone) { zone = next; fade = 0; for (let z = 0; z < 4; z++) from[z] = weight[z]; }
    if (fade >= 1) return;
    fade = Math.min(1, fade + dt / FADE);
    const k = smooth(fade);
    for (let z = 0; z < 4; z++) weight[z] = lerp(from[z], z === zone ? 1 : 0, k);
  };

  // ---- the landing
  const land = ({ x, y, z }) => {
    landAt.set(x, y, z);
    S.uLandAt.value.copy(landAt);
    landT = 0;
    touchT = S.uTouch.value = -1;
  };
  const touchdown = () => { if (landT >= 0) touchT = 0; };
  const leave = () => {
    if (landT < 0) return;
    landT = touchT = S.uTouch.value = -1;
    near = night = S.uEarth.value.w = 0;
    ground.position.y = flag.position.y = -900;
    aim(0);
  };
  const updateLanding = (dt, x) => {
    if (landT < 0) return;
    if (Math.abs(x - landAt.x) > 14) return leave();
    landT += dt;
    if (touchT >= 0) touchT += dt;
    S.uTouch.value = touchT;
    near = clamp(landT / 1.4, 0, 1);
    night = smooth(clamp((landT - 1.3) / 2.0, 0, 1));
    ground.position.copy(landAt);
    ground.position.y -= 20 * (1 - near) ** 2.4;
    // The flag drops in, sticks, and swings itself still.
    const [fall, after] = [clamp((touchT - 0.28) / 0.28, 0, 1), Math.max(touchT - 0.56, 0)];
    const swing = after > 0 ? Math.exp(-after * 2.1) : 0;
    flag.position.set(landAt.x + 0.92, landAt.y + 3.4 * (1 - fall * fall), landAt.z - 0.20);
    flag.rotation.set(0.10 * swing * Math.sin(after * 15), -0.30 + 0.16 * swing * Math.sin(after * 11), -0.065 - 0.24 * swing * Math.sin(after * 19));
  };

  // ---- after a death: rings, bubbles and one slipper around the arm that still holds the phone
  let sunkT = -1;
  const updateDeath = (dead, dt, t, x, seaY) => {
    if (!dead) { sunkT = -1; S.uDead.value = 0; slipper.visible = false; return; }
    sunkT = sunkT < 0 ? 0 : sunkT + dt;
    S.uArm.value.set(x, seaY, 0.35);
    S.uDead.value = smooth(clamp((sunkT - 0.2) / 0.9, 0, 1));
    const up = smooth(clamp((sunkT - 1.1) / 0.9, 0, 1)); // it pops up a moment later
    slipper.visible = sunkT > 1;
    slipper.position.set(x - 1.12 - 0.05 * sunkT ** 0.7 + 0.04 * Math.sin(t * 0.7), seaY - 0.32 + 0.37 * up + 0.025 * Math.sin(t * 1.5), 0.62 + 0.05 * Math.sin(t * 0.5));
    slipper.rotation.set(0.10 * Math.sin(t * 1.3) + 0.12, -0.35 + 0.10 * sunkT ** 0.6, 0.16 + 0.09 * Math.sin(t * 1.1 + 1) + (1 - up) * 0.9);
  };

  const update = (dt, t, { camera, x, y, seaY, heat: h = 0, mood: m = 0, zone: z = 0, progress = 0, dark: cut = 0, phase }) => {
    if (camera.aspect !== aspect) frameShot(camera);
    if (anchor === null) anchor = clamp(y, seaY + 4, seaY + 14);
    mood = damp(mood, clamp(m, -1, 1), 3, dt);
    heat = damp(heat, clamp(h, 0, 1), 3, dt);
    trip = progress < trip - 0.05 ? progress : damp(trip, clamp(progress, 0, 1), 1.5, dt);
    const goal = clamp(y, seaY + 4, seaY + 14);
    // Slow follow while running, instant after a restart.
    anchor = Math.abs(goal - anchor) > 30 ? goal : damp(anchor, goal, 0.35, dt);
    S.uTime.value = t;
    enterZone(clamp(z | 0, 0, 3), dt);
    updateLanding(dt, x);
    updateDeath(phase ? phase === 'dead' : y < seaY - 0.05, dt, t, x, seaY);
    updateLightning(t);
    powerCut(clamp(cut, 0, 1), dt, t);
    blend();
    applyLook();
    applyEnvironment();
    S.uWave.value += dt * (1 + heat * 0.8) * lerp(1, 0.6, S.uDawn.value);
    S.uDrift.value += dt * mix[AT.wind];
    S.uHeat.value = heat;
    S.uMood.value = mood;
    const sink = 70 * near * near; // the wax world falls away below him
    S.uSeaY.value = S.uSeaLevel.value = seaY - sink;
    S.uAnchor.value = anchor - sink;
    S.uCam.value.copy(camera.position);
    S.uDip.value = Math.sin(Math.atan(2 * Math.sqrt(S.uCurve.value * Math.max(camera.position.y - seaY + sink, 0.5))));
    for (let l = 0; l < 4; l++) S.uBase.value[l] = Math.floor(camera.position.x / LAYERS[l].gap);

    // Every pass is drawn in the first frames, so the driver has built it long before a zone needs it.
    const warm = frames++ < 3;
    rain.visible = warm || S.uStorm.value > 0.001;
    globs.visible = warm || S.uOrbit.value > 0.001 || S.uDead.value > 0;
    veil.visible = warm || S.uDawn.value + fin + (level > 0 ? S.uStorm.value : 0) > 0.001;
    mist.visible = warm || (level > 0 && S.uOrbit.value < 0.999);
    ground.visible = warm || landT >= 0;
    flag.visible = warm || touchT > 0.28;
    if (warm) slipper.visible = true;
    dustRing.visible = warm || (touchT >= 0 && touchT < 5);
    const afar = near < 1;
    for (const o of wax) o.visible = warm || afar;
    if (!afar) globs.visible = mist.visible = false;
    if (level === 0 && frames & 1) sun.shadow.needsUpdate = true;

    camera.updateMatrixWorld();
    placeSky(camera, anchor);

    // The sea fan starts behind the camera and turns with it in whole steps, so vertices do not swim.
    camera.getWorldDirection(v);
    const yaw = Math.round(Math.atan2(v.x, -v.z) / 0.0277) * 0.0277;
    S.uYaw.value.set(Math.cos(yaw), Math.sin(yaw));
    S.uOrigin.value.set(camera.position.x - Math.sin(yaw) * 10, 0, camera.position.z + Math.cos(yaw) * 10);
    S.uPixel.value = renderer.domElement.height / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));

    if (t > nextBubble || nextBubble - t > 9) {
      nextBubble = t + 2.2 - heat;
      S.uRing.value[0].set(camera.position.x + 8 + Math.random() * 34, -16 + Math.random() * 15, t, 0.45);
    }
    let live = 0;
    for (let i = 0; i < RINGS; i++) { const born = S.uRing.value[i].z; if (t >= born && t - born < 4) live = i + 1; }
    S.uRings.value = live;
    snapShadow(x, y);
  };

  const splash = (x, z, strength = 1) => {
    S.uRing.value[nextRing].set(x, z, S.uTime.value, strength);
    nextRing = 1 + (nextRing % (RINGS - 1));
  };

  const finale = (k) => {
    if (k === 0 && fin > 0) leave();
    fin = clamp(k, 0, 1);
  };

  const setQuality = (q) => {
    level = q;
    sea.geometry = q > 0 ? seaHigh : seaLow;
    S.uDetail.value = q > 0 ? 1 : 0;
    cloudGeo.instanceCount = q > 1 ? clouds.length : 5;
    flameGeo.instanceCount = flames.length - (q > 0 ? 0 : ruins.smoke.length);
    emberGeo.setDrawRange(0, [70, 120, 170][q]);
    rainGeo.instanceCount = [160, 300, 420][q];
    globGeo.instanceCount = [10, 16, 22][q];
    sun.shadow.mapSize.set(q > 1 ? 2048 : 1024, q > 1 ? 1024 : 512);
    sun.shadow.map?.dispose();
    sun.shadow.map = null;
    // The shadow pass draws every caster again; on slow processors it runs every second frame.
    sun.shadow.autoUpdate = q > 0;
    sun.shadow.needsUpdate = true;
  };

  // One reflection map per zone, drawn from that zone's own sky.
  const envShell = new THREE.Mesh(new THREE.SphereGeometry(10, 48, 32), new THREE.ShaderMaterial({
    uniforms: S, side: THREE.BackSide, depthWrite: false, fragmentShader: ENV_FRAG,
    vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  }));
  const envScene = new THREE.Scene();
  envScene.add(envShell);
  const bakeEnvironment = (pmrem, z) => {
    const [weights, k] = [[...weight], fin];
    for (let i = 0; i < 4; i++) weight[i] = i === z ? 1 : 0;
    fin = z === FINALE ? 1 : 0;
    blend();
    applyLook();
    placeSky(stage.camera, stage.camera.position.y - 3.6);
    S.uEnvSea.value.set(0.54, 0.045, 0.058).lerp(v.set(0.10, 0.030, 0.034), S.uOrbit.value * 0.75).multiplyScalar(1 + 0.5 * S.uDawn.value);
    S.uEnvKey.value.fromArray(mix, AT.key);
    envs[z] = pmrem.fromScene(envScene, 0.02).texture;
    for (let i = 0; i < 4; i++) weight[i] = weights[i];
    fin = k;
  };
  const refresh = () => { blend(); applyLook(); applyEnvironment(); };
  const bakeNight = (pmrem, n) => {
    TABLE[0].set(NIGHT_TABLES[n]);
    bakeEnvironment(pmrem, 0);
    nightEnvs[n] = envs[0];
    TABLE[0].set(NIGHT_TABLES[evening]);
    envs[0] = nightEnvs[evening] ?? envs[0];
  };
  // The look of the first zone for the coming run: 0 teal and peach, 1 violet dusk, 2 cold aurora, 3 golden smog.
  const setNight = (n) => {
    evening = ((Math.round(n) % NIGHTS.length) + NIGHTS.length) % NIGHTS.length || 0;
    TABLE[0].set(NIGHT_TABLES[evening]);
    envs[0] = nightEnvs[evening] ?? envs[0];
    refresh();
  };

  // All heavy start-up work, in small steps so the loading bar keeps moving.
  const prepare = async () => {
    const pause = () => new Promise((resolve) => { setTimeout(resolve, 0); });
    const list = Object.values(jobs);
    await Promise.all(list.map((job) => renderer.compileAsync(job.scene, POST)));
    for (const job of list) { job.draw(renderer); await pause(); }
    await renderer.compileAsync(envScene, stage.camera);
    const pmrem = new THREE.PMREMGenerator(renderer);
    for (let n = 0; n < NIGHTS.length; n++) { bakeNight(pmrem, n); await pause(); }
    for (let z = 1; z < TABLE.length; z++) { bakeEnvironment(pmrem, z); await pause(); }
    pmrem.dispose();
    refresh();
    await Promise.all([moonLoaded, renderer.compileAsync(scene, stage.camera)]);
  };

  // A lost context takes every texture that was drawn once with it, not only the reflections. Three has set
  // itself up again by the time this runs. All in one go: the game loop must not see half a zone table.
  const restore = () => {
    const [mood0, dark0] = [mood, dark];
    mood = dark = 0;
    for (const job of Object.values(jobs)) job.draw(renderer);
    const pmrem = new THREE.PMREMGenerator(renderer);
    for (let n = 0; n < NIGHTS.length; n++) bakeNight(pmrem, n);
    for (let z = 1; z < TABLE.length; z++) bakeEnvironment(pmrem, z);
    pmrem.dispose();
    mood = mood0;
    dark = dark0;
    frames = 0;
    sun.shadow.needsUpdate = true;
    refresh();
  };
  renderer.domElement.addEventListener('webglcontextrestored', restore);

  frameShot(stage.camera);
  blend();
  applyLook();
  placeSky(stage.camera, stage.camera.position.y - 3.6);
  const api = { update, setNight, splash, finale, land, touchdown, strike, onStrike: null, sun, setQuality, ready: prepare() };
  return api;
};

import * as THREE from 'three';
import { loadModel as fetchModel } from './models.js';
import { PAL } from './palette.js';

// The hero. No clips: every frame a mode writes target channels (hand and foot positions, spine
// angles, face), mode changes are inertialised per channel, then a small IK rig poses the bones.
// Rig space: +Z = heading, +X = his left, y = 0 at the soles. Negative yaw turns him to the camera.

const { sin, cos, abs, min, max, exp, sqrt, floor, PI } = Math;
const TAU = PI * 2;
const DEG = PI / 180;
const clamp = (v, a, b) => min(b, max(a, v));
const lerp = (a, b, k) => a + (b - a) * k;
const smooth = (a, b, v) => { const k = clamp((v - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); };
const pulse = (a, b, c, d, v) => smooth(a, b, v) * (1 - smooth(c, d, v));
const hash = (n) => { const s = sin(n * 127.1 + 11.7) * 43758.5453; return s - floor(s); };
const wob = (t, f, s = 0) => (sin(t * f + s) + 0.6 * sin(t * f * 1.73 + s * 2.1 + 1.3)) / 1.6;

const JOINTS = {
  hips: [null, 0, 0.7, 0], spine: ['hips', 0, 0.86, 0], chest: ['spine', 0, 1.02, 0],
  neck: ['chest', 0, 1.2, -0.01], head: ['neck', 0, 1.32, 0], hairTop: ['head', 0, 1.88, -0.03],
  eyeL: ['head', 0.125, 1.6, 0.235], eyeR: ['head', -0.125, 1.6, 0.235],
  lidL: ['head', 0.125, 1.6, 0.235], lidR: ['head', -0.125, 1.6, 0.235],
  browL: ['head', 0.125, 1.735, 0.3], browR: ['head', -0.125, 1.735, 0.3],
  upperArmL: ['chest', 0.19, 1.12, 0], foreArmL: ['upperArmL', 0.39, 0.92, 0], handL: ['foreArmL', 0.545, 0.745, 0.02],
  upperArmR: ['chest', -0.19, 1.12, 0], foreArmR: ['upperArmR', -0.39, 0.92, 0], handR: ['foreArmR', -0.545, 0.745, 0.02],
  thighL: ['hips', 0.1, 0.66, 0], shinL: ['thighL', 0.11, 0.39, 0.01], footL: ['shinL', 0.115, 0.11, 0],
  thighR: ['hips', -0.1, 0.66, 0], shinR: ['thighR', -0.11, 0.39, 0.01], footR: ['shinR', -0.115, 0.11, 0],
  pendant: ['chest', 0, 1.06, 0.21],
};

// Channel groups and how fast a mode change settles in them (1/s). Legs answer at once, the arms
// and the head trail behind: that difference is the overlapping action.
const GROUPS = [
  [10, 'cheat'], [26, 'ry', 'pitch', 'roll'],
  [26, 'hx', 'hy', 'hz', 'hrx', 'hry', 'hrz'], [21, 'srx', 'sry', 'srz'], [18, 'crx', 'cry', 'crz'],
  [15, 'nrx', 'nry', 'nrz'], [15, 'hdx', 'hdy', 'hdz'],
  [19, 'lhx', 'lhy', 'lhz', 'lpx', 'lpy', 'lpz', 'lwx', 'lwy', 'lwz', 'aim', 'reach'],
  [19, 'rhx', 'rhy', 'rhz', 'rpx', 'rpy', 'rpz', 'rwx', 'rwy', 'rwz'],
  [30, 'lfx', 'lfy', 'lfz', 'lfp', 'lfw', 'lkx', 'rfx', 'rfy', 'rfz', 'rfp', 'rfw', 'rkx'],
  [34, 'gazeX', 'gazeY', 'wonk', 'eyeL', 'eyeR', 'lidL', 'lidR', 'browY', 'browTilt', 'browSkew', 'mouthX', 'mouthY'],
];
const CHANNELS = GROUPS.flatMap(([rate, ...names]) => names.map((name) => ({ name, rate })));
const emptyPose = () => Object.fromEntries(CHANNELS.map(({ name }) => [name, 0]));

const L = { s: 1, hx: 'lhx', hy: 'lhy', hz: 'lhz', px: 'lpx', py: 'lpy', pz: 'lpz', wx: 'lwx', wy: 'lwy', wz: 'lwz',
  fx: 'lfx', fy: 'lfy', fz: 'lfz', fp: 'lfp', fw: 'lfw', kx: 'lkx' };
const R = { s: -1, hx: 'rhx', hy: 'rhy', hz: 'rhz', px: 'rpx', py: 'rpy', pz: 'rpz', wx: 'rwx', wy: 'rwy', wz: 'rwz',
  fx: 'rfx', fy: 'rfy', fz: 'rfz', fp: 'rfp', fw: 'rfw', kx: 'rkx' };

const FLIP_TIME = 0.42;
const MANTLE_TIME = 0.3;
const SOLE = 0.11; // ankle height when the foot is flat
const BALL = 0.12; // ankle to ball of the foot

// ---------------------------------------------------------------- materials

const RIM = {
  uRimTop: { value: PAL.moon.clone().multiplyScalar(0.6) },
  uRimLow: { value: PAL.seaHot.clone().multiplyScalar(0.4) },
  uGlowPos: { value: new THREE.Vector3(0, 0, -1e3) },
  uGlowCol: { value: new THREE.Color(0, 0, 0) },
};

const withRim = (mat, rim = 1) => {
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, RIM);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform vec3 uRimTop, uRimLow, uGlowPos, uGlowCol;`)
      .replace('#include <opaque_fragment>', `{
          vec3 rv = normalize(vViewPosition);
          float fr = pow(max(1.0 - abs(dot(normal, rv)), 1e-4), 3.2);
          float up = dot(normal, (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz) * 0.5 + 0.5;
          outgoingLight += mix(uRimLow, uRimTop, smoothstep(0.25, 0.75, up)) * (diffuseColor.rgb * 0.7 + 0.3) * fr * ${rim.toFixed(2)};
          vec3 toPhone = uGlowPos + vViewPosition;
          float d2 = dot(toPhone, toPhone);
          float lit = max(dot(normal, toPhone / sqrt(d2 + 1e-4)) * 0.8 + 0.2, 0.0);
          outgoingLight += diffuseColor.rgb * uGlowCol * lit / (0.05 + d2 * 3.0) * smoothstep(0.9, 0.2, d2);
          // One bad pixel would spread through the bloom and black out the frame.
          if (!(dot(outgoingLight, vec3(1.0)) < 60.0)) outgoingLight = min(diffuseColor.rgb, vec3(1.0));
        }
        #include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => `degen-rim-${rim}`;
  return mat;
};

const createMaterials = (screenMap) => {
  const std = (o, rim) => withRim(new THREE.MeshStandardMaterial(o), rim);
  const phys = (o, rim) => withRim(new THREE.MeshPhysicalMaterial(o), rim);
  const mats = {
    skin: phys({ roughness: 0.55, sheen: 0.5, sheenRoughness: 0.45, sheenColor: new THREE.Color('#ff9a78') }, 0.8),
    hair: std({ roughness: 0.6 }, 0.9),
    hoodie: phys({ roughness: 0.92, sheen: 0.45, sheenRoughness: 0.5, sheenColor: new THREE.Color('#ffd98a') }, 0.55),
    cloth: phys({ color: new THREE.Color(0.85, 0.85, 0.85), roughness: 0.95, sheen: 0.25, sheenRoughness: 0.6, sheenColor: new THREE.Color('#ffffff') }, 0.8),
    rubber: std({ roughness: 0.5 }, 0.7),
    eye: phys({ color: new THREE.Color(0.88, 0.88, 0.88), roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.04 }, 0.15),
    lid: std({ roughness: 0.6 }, 0.6),
    mouth: std({ roughness: 0.45, side: THREE.DoubleSide }, 0.1),
    gold: std({ roughness: 0.24, metalness: 1 }, 0.6),
    phone: phys({ roughness: 0.25, metalness: 0.2, clearcoat: 1, clearcoatRoughness: 0.08 }, 0.8),
    phoneScreen: new THREE.MeshBasicMaterial({ map: screenMap, color: new THREE.Color(1.55, 1.55, 1.55) }),
  };
  for (const [name, m] of Object.entries(mats)) { m.name = name; m.vertexColors = name !== 'phoneScreen'; }
  return mats;
};

// A tiny live chart: 12 candles that scroll, the last one twitches.
const createPhoneChart = () => {
  const canvas = document.createElement('canvas');
  canvas.width = 96; canvas.height = 192;
  const g = canvas.getContext('2d');
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const bars = Array.from({ length: 9 }, (_, i) => ({ o: 80 + i * 5 + hash(i) * 14, c: 84 + i * 5 + hash(i + 40) * 14 }));
  let next = 0; let seed = 3; let age = 0;
  const draw = (red) => {
    g.fillStyle = red ? '#2a0509' : '#03211a'; g.fillRect(0, 0, 96, 192);
    g.fillStyle = red ? '#5d1019' : '#0a4234';
    for (let y = 36; y < 192; y += 26) g.fillRect(0, y, 96, 1);
    const last = bars[bars.length - 1];
    g.fillStyle = last.c >= last.o ? '#3dff9a' : '#ff4a5c';
    g.fillRect(8, 9, 44, 11); g.fillRect(60, 9, 26, 11);
    let lo = 1e9; let hi = -1e9;
    for (const b of bars) { lo = min(lo, b.o, b.c); hi = max(hi, b.o, b.c); }
    const y = (v) => 180 - ((v - lo) / (hi - lo + 8)) * 140;
    bars.forEach((b, i) => {
      g.fillStyle = b.c >= b.o ? '#2cf58c' : '#ff3b50';
      const x = 5 + i * 10; const a = y(max(b.o, b.c)); const h = max(3, abs(y(b.o) - y(b.c)));
      g.fillRect(x + 3, a - 6, 2, h + 12); g.fillRect(x, a, 8, h);
    });
    map.needsUpdate = true;
  };
  draw(false);
  return {
    map,
    update: (dt, red) => {
      next -= dt;
      if (next > 0) return;
      next = 0.12; seed += 1; age += 1;
      const last = bars[bars.length - 1];
      last.c += (hash(seed) - (red ? 0.8 : 0.36)) * 9;
      if (age > 6) { age = 0; const b = bars.shift(); b.o = last.c; b.c = last.c + (red ? -3 : 3); bars.push(b); }
      draw(red);
    },
  };
};

// ---------------------------------------------------------------- stand-in when the GLB is missing

const buildStandIn = () => {
  const root = new THREE.Group();
  const bones = {};
  for (const [name, [parent, x, y, z]] of Object.entries(JOINTS)) {
    const b = new THREE.Bone(); b.name = name; bones[name] = b;
    const o = parent ? JOINTS[parent] : [null, 0, 0, 0];
    b.position.set(x - o[1], y - o[2], z - o[3]);
    (parent ? bones[parent] : root).add(b);
  }
  const put = (bone, geo, mat, color, x, y, z, sx = 1, sy = 1, sz = 1, name = '') => {
    const j = JOINTS[bone];
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ name: mat }));
    const n = geo.attributes.position.count; const col = new Float32Array(n * 3);
    const c = new THREE.Color(color); for (let i = 0; i < n; i++) c.toArray(col, i * 3);
    m.geometry = geo.clone().setAttribute('color', new THREE.BufferAttribute(col, 3));
    m.position.set(x - j[1], y - j[2], z - j[3]); m.scale.set(sx, sy, sz); m.name = name;
    bones[bone].add(m);
    return m;
  };
  const ball = new THREE.SphereGeometry(1, 24, 16); const box = new THREE.BoxGeometry(1, 1, 1);
  const limb = (a, b, r, mat, color) => {
    const p = JOINTS[a]; const q = JOINTS[b];
    const d = new THREE.Vector3(q[1] - p[1], q[2] - p[2], q[3] - p[3]);
    const m = put(a, new THREE.CapsuleGeometry(r, d.length(), 6, 14), mat, color, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2, (p[3] + q[3]) / 2);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  };
  const cap = new THREE.SphereGeometry(1, 20, 10, 0, TAU, 0, PI / 2);
  put('hips', ball, 'cloth', '#f4f1ea', 0, 0.68, 0, 0.2, 0.14, 0.17);
  put('spine', ball, 'hoodie', PAL.hoodie, 0, 0.88, 0, 0.23, 0.2, 0.2);
  put('chest', ball, 'hoodie', PAL.hoodie, 0, 1.04, 0, 0.22, 0.19, 0.19);
  put('head', ball, 'skin', PAL.skin, 0, 1.58, 0, 0.31, 0.29, 0.28);
  put('head', cap, 'hair', '#3a2418', 0, 1.62, -0.03, 0.33, 0.3, 0.3);
  put('hairTop', ball, 'hair', '#3a2418', 0, 1.93, -0.03, 0.06, 0.1, 0.06);
  put('pendant', ball, 'gold', PAL.gold, 0, 0.99, 0.22, 0.05, 0.05, 0.02);
  for (const [k, s] of [['L', 1], ['R', -1]]) {
    limb(`upperArm${k}`, `foreArm${k}`, 0.075, 'hoodie', PAL.hoodie);
    limb(`foreArm${k}`, `hand${k}`, 0.065, 'hoodie', PAL.hoodie);
    limb(`thigh${k}`, `shin${k}`, 0.085, 'skin', PAL.skin);
    limb(`shin${k}`, `foot${k}`, 0.06, 'skin', PAL.skin);
    put(`hand${k}`, ball, 'skin', PAL.skin, s * 0.575, 0.7, 0.02, 0.07, 0.08, 0.06);
    put(`foot${k}`, box, 'rubber', '#222222', s * 0.115, 0.045, 0.05, 0.13, 0.09, 0.3);
    put(`eye${k}`, ball, 'eye', '#ffffff', s * 0.125, 1.6, 0.235, 0.085, 0.085, 0.06);
    put(`eye${k}`, ball, 'eye', '#101010', s * 0.125, 1.6, 0.285, 0.032, 0.032, 0.016);
    const lid = put(`lid${k}`, cap, 'lid', '#c08c78', s * 0.125, 1.6, 0.235, 0.092, 0.092, 0.07);
    lid.rotation.x = -0.35;
    put(`brow${k}`, box, 'hair', '#3a2418', s * 0.125, 1.735, 0.29, 0.12, 0.03, 0.03);
  }
  put('handL', box, 'phone', '#111111', 0.6, 0.72, 0.09, 0.12, 0.24, 0.02);
  put('handL', new THREE.PlaneGeometry(0.11, 0.22), 'phoneScreen', '#ffffff', 0.6, 0.72, 0.078).rotation.y = PI;
  put('head', ball, 'mouth', '#5a1a1a', 0.03, 1.44, 0.24, 0.07, 0.015, 0.02, 'mouth_smirk');
  put('head', ball, 'mouth', '#3a0a0a', 0, 1.42, 0.235, 0.07, 0.085, 0.03, 'mouth_scream');
  put('head', ball, 'mouth', '#5a1a1a', 0, 1.44, 0.24, 0.05, 0.01, 0.02, 'mouth_flat');
  return root;
};

const loadModel = async () => {
  try {
    const gltf = await fetchModel('degen');
    if (!gltf.scene.getObjectByName('handL')) throw new Error('unexpected skeleton');
    return { root: gltf.scene, real: true };
  } catch (e) {
    console.info(`degen.glb not used (${e.message}); showing the stand-in`);
    return { root: buildStandIn(), real: false };
  }
};

// ---------------------------------------------------------------- pose writers

const J = JOINTS;
// Arm by joint angles (degrees). swing: 0 hangs, 90 straight ahead, 180 up. out: away from the body.
// tw turns the elbow hinge inwards. Writes a hand target and an elbow pole in chest space.
const arm = (p, k, swing, out, elbow, tw = 0, wx = 0, wy = 0, wz = 0) => {
  const a = swing * DEG; const e = elbow * DEG; const w = tw * DEG;
  const cs = cos(a); const ss = sin(a);
  const o = out * DEG * k.s * clamp(cs * 3, -1, 1); // a raised arm must also open away from the big head
  const co = cos(o); const so = sin(o);
  const ux = cs * so; const uy = -cs * co; const uz = ss;
  const bx = -ss * so * cos(w) - k.s * co * sin(w);
  const by = ss * co * cos(w) - k.s * so * sin(w);
  const bz = cs * cos(w);
  const l1 = 0.283; const l2 = 0.235; const ce = cos(e); const se = sin(e);
  p[k.hx] = k.s * J.upperArmL[1] + ux * l1 + (ux * ce + bx * se) * l2;
  p[k.hy] = J.upperArmL[2] + uy * l1 + (uy * ce + by * se) * l2;
  p[k.hz] = uz * l1 + (uz * ce + bz * se) * l2;
  p[k.px] = -bx; p[k.py] = -by; p[k.pz] = -bz;
  p[k.wx] = wx * DEG; p[k.wy] = wy * DEG; p[k.wz] = wz * DEG;
};
const hand = (p, k, x, y, z, px, py, pz) => {
  p[k.hx] = x; p[k.hy] = y; p[k.hz] = z; p[k.px] = px; p[k.py] = py; p[k.pz] = pz;
  p[k.wx] = 0; p[k.wy] = 0; p[k.wz] = 0;
};
const foot = (p, k, dx, y, z, pitch = 0, turn = 6) => {
  p[k.fx] = k.s * (0.115 + dx); p[k.fy] = y; p[k.fz] = z; p[k.fp] = pitch * DEG; p[k.fw] = k.s * turn * DEG;
};
const mix = (w, a, b, c, d) => w[0] * a + w[1] * b + w[2] * c + w[3] * d;

const rest = (p) => {
  for (const c of CHANNELS) p[c.name] = 0;
  p.eyeL = 1; p.eyeR = 1; p.mouthX = 1; p.mouthY = 1; p.reach = 1;
  p.lkx = 0.12; p.rkx = -0.12;
  foot(p, L, 0, SOLE, 0); foot(p, R, 0, SOLE, 0);
  arm(p, L, 5, 14, 25); arm(p, R, 5, 14, 25);
};

const track = (times, vals, v0, v1, q) => {
  let i = 0;
  while (i < times.length - 2 && q > times[i + 1]) i++;
  const h = times[i + 1] - times[i]; const u = clamp((q - times[i]) / h, 0, 1);
  const m0 = i === 0 ? v0 : (vals[i + 1] - vals[i - 1]) / (times[i + 1] - times[i - 1]);
  const m1 = i === times.length - 2 ? v1 : (vals[i + 2] - vals[i]) / (times[i + 2] - times[i]);
  const u2 = u * u; const u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * vals[i] + (u3 - 2 * u2 + u) * h * m0 + (3 * u2 - 2 * u3) * vals[i + 1] + (u3 - u2) * h * m1;
};

const SWING_T = [0, 0.18, 0.42, 0.66, 0.87, 1];
const swingZ = [0, 0, -0.03, 0.3, 0, 0];
const swingY = [0.185, 0.37, 0.43, 0.46, 0.27, SOLE + 0.01];
const swingP = [48, 88, 66, 14, -24, -14];
const FRONT = 0.27; const BACK = 0.31; // stance reach in front of and behind the hips

// One foot of the run. During stance the ankle moves back at exactly ground speed, so it never slides.
const runFoot = (p, k, phase, stance, lift) => {
  const ph = phase - floor(phase);
  if (ph < stance) {
    const q = ph / stance;
    const heel = smooth(0.45, 1, q) * 48 * DEG;
    const z = lerp(FRONT, -BACK, q) + (heel > 0 ? BALL + SOLE * sin(heel) - BALL * cos(heel) : 0);
    foot(p, k, -0.05, SOLE * cos(heel) + BALL * sin(heel), z, heel > 0 ? heel / DEG : -14 * (1 - smooth(0, 0.22, q)), 3);
    return;
  }
  const q = (ph - stance) / (1 - stance);
  const v = -((FRONT + BACK) / stance) * (1 - stance);
  const off = 48 * DEG;
  swingZ[0] = -BACK + BALL + SOLE * sin(off) - BALL * cos(off);
  swingZ[1] = swingZ[0] - 0.14; swingZ[4] = FRONT + 0.12; swingZ[5] = FRONT;
  const y = track(SWING_T, swingY, 1.6, -0.6, q);
  foot(p, k, -0.05 + 0.03 * sin(q * PI), y + lift * sin(q * PI), track(SWING_T, swingZ, v * 0.35, v * 0.5, q), track(SWING_T, swingP, 120, 40, q), 3);
};

const face = (p, eye, lid, browY, browTilt, skew = 0) => {
  p.eyeL = eye; p.eyeR = eye; p.lidL = lid; p.lidR = lid; p.browY = browY; p.browTilt = browTilt * DEG; p.browSkew = skew;
};

const poseRun = (p, s) => {
  const { phase: ph, stance, manic: m, red } = s;
  const mid = TAU * (ph - stance / 2); // 0 when the left foot is under him
  const bob = cos(mid * 2);
  const lift = 0.04 * m + 0.1 * red;
  runFoot(p, L, ph, stance, lift); runFoot(p, R, ph + 0.5, stance, lift);
  p.hy = -0.085 - (0.045 + 0.02 * red) * bob;
  p.hx = 0.028 * cos(mid);
  const twist = cos(TAU * ph);
  p.hrx = 12 * DEG; p.hry = (-14 - 15 * twist) * DEG; p.hrz = 6 * DEG * cos(mid);
  p.srx = (7 + 2 * bob) * DEG; p.sry = (-9 + 12 * twist) * DEG; p.srz = -5 * DEG * cos(mid);
  p.crx = (6 - 3 * bob) * DEG; p.cry = (-15 + 17 * twist) * DEG; p.crz = -4 * DEG * cos(mid);
  p.nrx = -4 * DEG; p.nry = -14 * DEG;

  // Right arm: a big piston, a touch behind the legs.
  const sw = cos(TAU * (ph - 0.04)); const lag = cos(TAU * (ph - 0.13));
  arm(p, R, lerp(1 + 58 * sw, -14 + 30 * sw, red), lerp(16 - 6 * sw, 88 + 24 * lag, red), lerp(94 + 16 * lag, 48 + 26 * sw, red), lerp(14 * sw, 0, red), -26 * lag, 0, 0);
  // Left arm: the phone never leaves his face, it only rides the bob late.
  hand(p, L, 0.15 + 0.07 * red, 1.43 - 0.02 * cos(2 * mid - 1.1) + 0.14 * red, 0.38, 0.9, -0.75, 0.1);
  p.aim = 1;

  // Eyes go first, the head follows: mostly the phone, quick checks of the path.
  const look = s.look; // 0 phone, 1 path
  p.hdy = lerp(-80, -62, s.lookHead) * DEG + 0.05 * wob(s.t, 9 + 16 * m) * (0.35 + m);
  p.hdx = (lerp(11, 1, s.lookHead) + 2.5 * bob + 10 * red) * DEG + 0.03 * wob(s.t, 11 + 18 * m, 2) * (0.35 + m);
  p.hdz = (4 * cos(mid - 0.5) + 4) * DEG + 0.04 * wob(s.t, 13 + 18 * m, 4) * m;
  p.gazeY = lerp(0.2, 0.36, look) * (1 - 0.8 * red); p.gazeX = lerp(0.24, -0.02, look) * (1 - red) + 0.14 * red;
  face(p, 1 + 0.05 * look + 0.14 * m + 0.12 * red, lerp(0.34, 0.08, look) * (1 - m) * (1 - red), 0.012 + 0.02 * m + 0.02 * look, lerp(6 - 14 * m, 20, red), 0.3);
  const loon = smooth(0.4, 1, m);
  p.eyeL += 0.16 * loon; p.eyeR -= 0.06 * loon; p.wonk = loon * (0.16 + 0.05 * wob(s.t, 7, 1)); p.hdz += 0.09 * loon;
  s.mouth = red > 0.5 ? 'scream' : m > 0.12 ? 'smirk' : 'flat';
  p.mouthX = 1 + 0.12 * m; p.mouthY = 1 + 0.12 * m + 0.12 * red * sin(s.t * 40);
};

const W = [0, 0, 0, 0];
// All of jump, double and fall: launch stretch, apex tuck, reach for the ground, panic flail.
const poseAir = (p, s) => {
  const u = clamp(s.air / 12, -1.6, 1.2);
  const panic = smooth(13, 19, -s.air) * 0.75 + smooth(0.55, 1.1, s.fallT) * 0.35;
  const f = clamp(panic, 0, 1); const m = s.manic;
  const up = smooth(0.3, 0.9, u); const down = smooth(0.1, 0.75, -u); const tuck = 1 - max(up, down);
  W[0] = up * (1 - f); W[1] = tuck * (1 - f); W[2] = down * (1 - f); W[3] = f;
  const A = s.lead > 0 ? L : R; const B = s.lead > 0 ? R : L;
  const c = s.t * TAU * 3.1;
  // legs: drive knee / trailing toe, then tucked, then reaching down, then pedalling air
  foot(p, A, 0.02, mix(W, 0.38, 0.45, 0.17, 0.26 + 0.13 * sin(c)), mix(W, 0.24, 0.2, 0.27, 0.02 + 0.26 * cos(c)), mix(W, 28, 34, -16, 25 + 30 * sin(c - 1)), 8);
  foot(p, B, 0.03, mix(W, 0.0, 0.4, 0.2, 0.26 - 0.13 * sin(c)), mix(W, -0.2, 0.05, -0.04, 0.02 - 0.26 * cos(c)), mix(W, 72, 48, 22, 25 - 30 * sin(c - 1)), 8);
  p.lkx = 0.3; p.rkx = -0.3;
  // The phone (far side) punches up and the near arm is thrown back, so the face stays clear.
  const fl = s.t * TAU * 2.7;
  arm(p, R, mix(W, -52, -38, -20, -8 + 58 * sin(fl)), mix(W, 24, 50, 92, 92 + 30 * cos(fl)), mix(W, 24, 78, 38, 34 + 22 * sin(fl + 1)), 0, -20 * W[2], 0, 0);
  arm(p, L, mix(W, 142, 92, 118, 125 + 58 * sin(fl + PI * 0.9)), mix(W, 14, 30, 34, 40 + 30 * cos(fl + PI * 0.9)), mix(W, 16, 70, 52, 34 + 22 * sin(fl + 4)), 0, -15 * W[2], 0, 0);
  p.aim = mix(W, 0.75, 0.9, 0.7, 0.15);
  p.hrx = mix(W, -4, 14, 4, 2 + 8 * sin(c * 0.5)) * DEG; p.srx = mix(W, -7, 13, 5, -6) * DEG; p.crx = mix(W, -9, 12, 2, -8) * DEG;
  p.hry = -16 * DEG; p.sry = -10 * DEG; p.cry = mix(W, -24, -14, -12, -10 + 12 * sin(fl)) * DEG;
  p.crz = mix(W, 6, 0, -3, 8 * sin(fl * 0.5)) * DEG; p.nrx = -4 * DEG; p.nry = -14 * DEG;
  p.hdy = mix(W, -70, -72, -62, -76) * DEG + 0.09 * f * wob(s.t, 21);
  p.hdx = mix(W, -14, 4, 20, 14) * DEG + 0.07 * f * wob(s.t, 24, 3); p.hdz = mix(W, -6, 4, 6, 9 * sin(fl * 0.7)) * DEG;
  p.gazeY = mix(W, 0.2, 0.2, 0.24, -0.02); p.gazeX = mix(W, -0.18, 0.05, 0.3, 0.12);
  face(p, mix(W, 1.08, 1.04, 1.12, 1.32) + 0.08 * m, 0.1 * W[1] * (1 - m), mix(W, 0.02, 0.012, 0.022, 0.03), mix(W, -4, -4, 14, 26));
  s.mouth = f > 0.2 ? 'scream' : m > 0.12 || up > 0.5 ? 'smirk' : 'flat';
  p.mouthY = 1 + f * (0.22 + 0.1 * sin(s.t * 43)); p.mouthX = 1 + 0.1 * f;

  const k = s.flipTuck;
  if (k <= 0) return;
  const pull = (n, v) => { p[n] = lerp(p[n], v, k); };
  pull(L.fy, 0.43); pull(L.fz, 0.17); pull(L.fp, 0.6); pull(R.fy, 0.41); pull(R.fz, 0.15); pull(R.fp, 0.7);
  pull('srx', 0.42); pull('crx', 0.38); pull('hrx', 0.2); pull('hdx', 0.62); pull('hdy', -0.35); pull('hdz', 0);
  pull(L.hx, 0.2); pull(L.hy, 0.86); pull(L.hz, 0.4); pull(L.px, 1); pull(L.py, -0.4); pull(L.pz, -0.4);
  pull(R.hx, -0.2); pull(R.hy, 0.86); pull(R.hz, 0.4); pull(R.px, -1); pull(R.py, -0.4); pull(R.pz, -0.4);
  pull('aim', 0.2); pull('lidL', 0.5); pull('lidR', 0.5); pull('browTilt', -0.3);
};

// He is snapped onto the ledge by the sim, so the body starts below it and hauls itself up.
const poseMantle = (p, s) => {
  const k = clamp(s.mt / MANTLE_TIME, 0, 1);
  const rise = smooth(0, 0.62, k); const stand = smooth(0.62, 1.15, k);
  p.ry = s.popY * (1 - rise);
  p.hz = -0.24 * (1 - rise);
  p.hy = -0.2 * pulse(0.2, 0.5, 0.7, 1, k);
  const floorY = -p.ry;
  const kick = sin(s.t * 34);
  foot(p, R, 0.05, lerp(0.3, SOLE, stand) + 0.2 * pulse(0.05, 0.35, 0.5, 0.8, k) + floorY * (1 - stand) * 0.35, lerp(-0.05, 0.16, smooth(0.1, 0.55, k)), lerp(50, 0, stand), 12);
  foot(p, L, 0.04, lerp(0.16 + 0.12 * kick, SOLE, stand), lerp(-0.2 - 0.12 * kick, -0.12, stand), lerp(70, 0, stand), 8);
  p.rkx = -0.55; p.lkx = 0.3;
  const hy = clamp(0.62 + floorY, 0.62, 1.5);
  hand(p, R, -0.27, hy, 0.36 - 0.1 * rise, -0.8, 0.5, -0.7);
  hand(p, L, 0.27, hy + 0.05, 0.36 - 0.1 * rise, 0.8, 0.5, -0.7);
  p.rwx = -60 * DEG; p.lwx = -40 * DEG;
  p.hrx = 24 * DEG * (1 - stand); p.srx = (26 * (1 - stand) + 6) * DEG; p.crx = (16 * (1 - stand) + 4) * DEG;
  p.hry = -12 * DEG; p.cry = -14 * DEG; p.hrz = 8 * DEG * kick * (1 - stand); p.crz = -7 * DEG * kick * (1 - stand);
  p.hdy = -68 * DEG; p.nry = -12 * DEG; p.hdx = (-16 * (1 - stand) + 6) * DEG; p.hdz = 8 * DEG * kick * (1 - k);
  p.gazeY = 0.24; p.gazeX = -0.15;
  face(p, 1.16, 0, 0.03, 18);
  s.mouth = 'scream'; p.mouthY = 0.8;
};

const IDLE_HAND = [['rhx', -0.27, -0.045], ['rhy', 0.8, 1.08], ['rhz', -0.13, 0.47], ['rpx', -0.85, -0.85], ['rpy', -0.1, -0.8], ['rpz', -0.6, -0.35]];
const poseIdle = (p, s) => {
  const { mt, t, manic: m } = s;
  const w = Math.tanh(3 * sin(mt * 1.05 + 0.6)); const breath = sin(t * 1.7);
  const yk = mt % 12.5; const yawn = pulse(6.2, 7.0, 8.2, 8.8, yk);
  const tw = mt % 4.3; const seed = floor(mt / 4.3);
  const jolt = yawn > 0.01 ? 0 : pulse(2.6, 2.66, 3.0, 3.35, tw); const side = hash(seed) > 0.4 ? -1 : 1;
  p.cheat = 46 * DEG;
  p.hx = 0.05 * w; p.hz = -0.015; p.hy = -0.018 - 0.012 * abs(w) + 0.004 * breath;
  p.hrz = 6 * DEG * w; p.hrx = -5 * DEG; p.hry = -5 * DEG * w;
  p.srx = (9 - 1.2 * breath - 16 * yawn) * DEG; p.srz = -4 * DEG * w; p.crx = (13 + 1.8 * breath - 26 * yawn - 8 * jolt) * DEG; p.crz = -5 * DEG * w;
  p.nrx = (12 - 12 * yawn) * DEG;
  foot(p, L, 0.02 + 0.02 * max(0, -w), SOLE + 0.012 * max(0, -w), 0.05 * max(0, -w) + 0.01, 0, 14);
  foot(p, R, 0.02 + 0.02 * max(0, w), SOLE + 0.012 * max(0, w), 0.05 * max(0, w) + 0.01, 0, 14);
  if (w < -0.2) p.lfw += 0.12 * max(0, sin(t * 11)) ; // bored toe wag
  hand(p, L, 0.14, 1.13 + 0.006 * breath + 0.012 * max(0, sin(mt * 8.5)) * (sin(mt * 1.3) > 0 ? 1 : 0), 0.42 - 0.05 * yawn, 0.75, -0.9, -0.2);
  p.aim = 1 - 0.5 * yawn;
  // The free arm hangs dead, sometimes pokes the screen, sometimes scratches his backside.
  const sc = mt % 9; const scratch = pulse(4.4, 4.8, 5.9, 6.2, sc) * (1 - yawn); const poke = pulse(1.1, 1.45, 2.7, 3.1, sc) * (1 - yawn);
  const flick = (sc * 1.9) % 1; const up = poke * smooth(0.15, 0.4, flick) * (1 - smooth(0.6, 0.95, flick));
  arm(p, R, 7 + 3 * sin(mt * 1.05), 13, 16);
  for (const [n, side, at] of IDLE_HAND) p[n] = lerp(lerp(p[n], side, scratch), at, poke);
  p.rhy += 0.085 * up + 0.022 * sin(t * 26) * scratch; p.rwx = (-30 * poke + 40 * up) * DEG;
  if (yawn > 0) {
    p.rhx = lerp(p.rhx, -0.2, yawn); p.rhy = lerp(p.rhy, 1.27 + 0.02 * sin(t * 14), yawn); p.rhz = lerp(p.rhz, 0.38, yawn);
  }
  p.hdx = (16 + 1.5 * breath - 36 * yawn - 14 * jolt) * DEG; p.hdy = (-6 + 34 * side * jolt) * DEG; p.hdz = (3 * w + 7 * yawn + 6 * jolt) * DEG;
  p.gazeX = 0.3 - 0.05 * up - 0.28 * jolt; p.gazeY = 0.12 * sin(floor(mt * 1.9) * 2.4) + 0.35 * side * jolt;
  face(p, 1 + 0.24 * jolt + 0.08 * m, lerp(0.42 - 0.38 * jolt, 1, yawn) * (1 - 0.6 * m), 0.004 + 0.04 * jolt + 0.03 * yawn, 8 + 8 * yawn, 0.25);
  s.mouth = yawn > 0.35 ? 'scream' : 'flat';
  p.mouthY = yawn > 0.35 ? 0.55 + 0.75 * yawn : 1; p.mouthX = yawn > 0.35 ? 0.8 : 1;
};

const DANCE_AT = 0.86; const BEAT = 0.3; // the game leaves this mode after about 1.4 s
const poseSold = (p, s) => {
  const { mt } = s;
  if (mt < DANCE_AT) {
    // Slide to a stop, coil, then YES exactly when his feet are down (0.42 s).
    const coil = pulse(0.02, 0.24, 0.34, 0.43, mt); const hit = smooth(0.38, 0.47, mt); const pump = hit * exp(-max(0, mt - 0.47) * 2.2);
    const shake = hit * sin((mt - 0.42) * 32) * exp(-max(0, mt - 0.42) * 4); const knee = pulse(0.34, 0.42, 0.47, 0.56, mt);
    p.cheat = lerp(20, 52, smooth(0.05, 0.4, mt)) * DEG;
    p.hy = -0.05 - 0.13 * coil - 0.05 * hit + 0.02 * shake; p.hz = -0.05 * coil; p.hx = -0.03 * hit;
    foot(p, L, 0.05, SOLE, 0.1 + 0.05 * hit, 0, 16);
    foot(p, R, 0.05, lerp(SOLE, 0.3, knee), lerp(-0.14, 0.08, knee), 10, 16);
    p.hrx = (10 * coil + 6 * hit) * DEG; p.srx = (14 * coil + 6 * pump) * DEG; p.crx = (18 * coil - 12 * hit) * DEG;
    p.cry = (-22 * coil + 16 * hit) * DEG; p.crz = 8 * hit * DEG;
    arm(p, R, lerp(20, 168, hit) - 24 * coil + 10 * shake, 16 + 20 * hit, lerp(80, 46, hit) + 30 * coil - 10 * shake, 0, -10 * hit);
    arm(p, L, lerp(60, 40, hit), 30, 105, 20);
    p.aim = 0.8;
    p.hdy = -16 * DEG; p.hdx = (18 * coil - 16 * hit + 5 * shake) * DEG; p.hdz = -8 * hit * DEG;
    p.gazeX = 0.1 * coil - 0.1 * hit; p.gazeY = -0.1;
    face(p, 1 + 0.16 * hit, lerp(0.25, pump * 0.9, hit), 0.02 + 0.03 * hit, -16 * coil - 6 * hit);
    s.mouth = hit > 0.5 ? 'scream' : 'smirk'; p.mouthY = 1 + 0.12 * shake; p.mouthX = 1.1;
    return;
  }
  // Two eights of floss, then one of raising the roof. Knees soft, face dead serious.
  const b = (mt - DANCE_AT) / BEAT; const roof = pulse(7.6, 8.2, 11.6, 12, b % 12);
  const q = b * PI; const sway = clamp(sin(q) * 1.35, -1, 1); const drop = abs(cos(q));
  const g = cos(b * TAU);
  p.cheat = 58 * DEG;
  p.hx = -0.085 * sway * (1 - roof); p.hy = -0.075 + 0.035 * drop * (1 - roof) + roof * 0.05 * g; p.hrz = -13 * DEG * sway * (1 - roof);
  p.hry = 10 * DEG * sway * (1 - roof); p.srz = 9 * DEG * sway * (1 - roof); p.crz = (9 * sway * (1 - roof) + 8 * roof * sin(q)) * DEG;
  p.srx = (4 + 7 * roof * g) * DEG; p.crx = (2 + 6 * roof * g) * DEG;
  foot(p, L, 0.07, SOLE, 0.02, 0, 18); foot(p, R, 0.07, SOLE, 0.02, 0, 18);
  if (roof > 0) { const l = max(0, sin(q)) * roof; const r = max(0, -sin(q)) * roof; p.lfy += 0.1 * l; p.rfy += 0.1 * r; p.lfp = 0.5 * l; p.rfp = 0.5 * r; }
  p.lkx = 0.45; p.rkx = -0.45;
  // Both straight arms swing the same way; one passes in front, the other behind, and they swap.
  const front = sin(q * 0.5 + PI / 4) > 0 ? 1 : -1; const depth = 0.3 * front * min(1, abs(sin(q * 0.5 + PI / 4)) * 2.5);
  const x = 0.4 * sway;
  hand(p, L, lerp(0.19 + x, 0.36, roof), lerp(0.72 + 0.05 * abs(sway), 1.5 + 0.1 * g, roof), lerp(0.03 + depth, 0.12, roof), 0.7, lerp(0.2, -0.6, roof), -0.8);
  hand(p, R, lerp(-0.19 + x, -0.36, roof), lerp(0.72 + 0.05 * abs(sway), 1.5 + 0.1 * g, roof), lerp(0.03 - depth, 0.12, roof), -0.7, lerp(0.2, -0.6, roof), -0.8);
  p.lwx = lerp(0, -70, roof) * DEG; p.rwx = lerp(0, -70, roof) * DEG;
  p.hdy = -8 * DEG; p.hdx = (4 + 9 * g * (0.4 + 0.6 * roof)) * DEG; p.hdz = -10 * sway * (1 - roof) * DEG;
  p.gazeY = -0.12; p.gazeX = 0;
  face(p, 1.03, 0.36, 0.015 + 0.02 * max(0, g), -10, 0.8);
  s.mouth = roof > 0.5 ? 'scream' : 'smirk'; p.mouthX = 1.12; p.mouthY = roof > 0.5 ? 0.8 + 0.15 * g : 1.1;
  if (roof > 0.5) face(p, 1.05, 0.95, 0.05, 6);
};

const poseGape = (p, s) => {
  const { mt, t } = s;
  const drop = smooth(0, 0.35, mt); const up = smooth(0.15, 2.1, mt); const step = smooth(1.0, 1.25, mt); const sag = smooth(0.2, 1.6, mt);
  p.cheat = 40 * DEG;
  p.hy = -0.02 - 0.03 * sag; p.hz = 0.02 * up - 0.09 * step; p.hrx = -7 * up * DEG;
  p.srx = (6 * (1 - up) - 9 * up) * DEG; p.crx = (10 * (1 - up) - 13 * up) * DEG; p.nrx = -12 * up * DEG;
  foot(p, L, 0.03, SOLE, 0.05, 0, 12);
  const lift = pulse(1.0, 1.1, 1.14, 1.26, mt);
  foot(p, R, 0.03, SOLE + 0.09 * lift, lerp(0.02, -0.2, step), 24 * lift, 16);
  const swing = sin(t * 3.1) * exp(-max(0, mt - 0.35) * 0.8) * 9;
  arm(p, L, 2 + swing - 10 * up, 12, lerp(60, 8, drop), 0, 14); arm(p, R, 2 - swing - 10 * up, 12, lerp(60, 8, drop), 0, 14);
  p.hdy = -26 * DEG; p.hdx = (6 - 40 * up) * DEG + 0.012 * wob(t, 17); p.hdz = 4 * sin(t * 0.8) * DEG;
  p.gazeX = -0.24 * smooth(0, 0.3, mt); p.gazeY = 0.14;
  face(p, 1 + 0.32 * drop, 0, 0.03 * drop, 20 * drop);
  s.mouth = mt > 0.12 ? 'scream' : 'flat'; p.mouthY = 0.7 + 0.55 * up; p.mouthX = 0.9;
};

const TOSS = 1.7;
const poseCelebrate = (p, s) => {
  const { mt, t } = s;
  const k = (mt / TOSS) % 1; const wind = pulse(0.02, 0.12, 0.13, 0.18, k); const flick = pulse(0.13, 0.19, 0.24, 0.4, k);
  const fly = clamp((k - 0.17) / 0.5, 0, 1); const h = 4 * fly * (1 - fly); const grab = pulse(0.62, 0.67, 0.7, 0.85, k);
  const w = sin(t * 1.8);
  p.cheat = 50 * DEG;
  p.hx = -0.05 + 0.008 * w; p.hy = -0.02 - 0.02 * wind + 0.015 * flick - 0.02 * grab; p.hrz = -7 * DEG; p.hry = 6 * DEG; p.hrx = -7 * DEG;
  p.srx = -4 * DEG; p.srz = 5 * DEG; p.crx = (-8 + 5 * wind) * DEG; p.crz = 6 * DEG; p.cry = -5 * DEG;
  foot(p, R, 0.02, SOLE, 0, 0, 14); foot(p, L, 0.09, SOLE, 0.13, 0, 24); p.lkx = 0.4;
  if (sin(t * 7) > 0) p.lfp = -0.16 * sin(t * 7);
  arm(p, R, 14 - 10 * wind + 20 * flick - 8 * grab, 38, 92 + 12 * wind - 14 * flick, -48, -36 + 46 * flick - 30 * wind);
  hand(p, L, 0.33, 0.86, 0.13, 1, 0.1, -0.6); p.lwx = -0.5; // phone fist on the hip
  p.hdx = (4 - 26 * h) * DEG; p.hdy = -12 * DEG; p.hdz = (-7 + 4 * w) * DEG;
  p.gazeX = 0.24 - 0.62 * h; p.gazeY = -0.24;
  face(p, 1, 0.34 - 0.2 * h, 0.018, -8, 1);
  s.mouth = 'smirk'; p.mouthX = 1.15; p.mouthY = 1.1;
};

// The sim sinks him about 0.6 at once and then 0.55 units/s; the phone arm is the last thing to go.
const poseDrown = (p, s) => {
  const { mt, t } = s;
  const flail = 1 - smooth(0.25, 0.6, mt); const up = smooth(0.2, 0.55, mt); const thumb = smooth(0.8, 0.95, mt);
  const pumpT = max(0, (mt - 0.95) % 1.5); const nod = thumb * sin(min(pumpT * 14, TAU * 2));
  const c = t * TAU * 2.6;
  p.cheat = 40 * DEG;
  p.roll = 20 * up * DEG + 0.05 * sin(t * 2.3) * up; p.pitch = -8 * up * DEG;
  p.hy = 0.02 * sin(t * 5) * flail;
  foot(p, L, 0.04, 0.2 + 0.1 * sin(c), 0.16 * cos(c), 40, 10); foot(p, R, 0.04, 0.2 - 0.1 * sin(c), -0.16 * cos(c), 40, 10);
  p.srx = -4 * DEG; p.crx = -6 * DEG; p.crz = lerp(10 * sin(c * 0.5), 9, up) * DEG; p.srz = 6 * up * DEG;
  const a = 150 + 40 * sin(c);
  arm(p, L, lerp(a, 172, up), lerp(38, 48, up), lerp(40, 3 + 14 * max(0, -nod), up), 0, -14 * nod, 0, 10 * nod);
  arm(p, R, lerp(150 - 40 * sin(c), 100 + 12 * sin(t * 5), up), lerp(40, 66, up), lerp(40, 30, up), 0, -20 * sin(c));
  p.aim = 0.55 * up; p.reach = 1 + 0.6 * smooth(0.25, 0.8, mt);
  p.hdy = (-18 + 10 * sin(c * 0.4) * flail) * DEG; p.hdx = lerp(-10, -26, up) * DEG; p.hdz = lerp(6 * sin(c * 0.5), 5, up) * DEG;
  p.gazeX = -0.3 * up - 0.1; p.gazeY = lerp(-0.1, 0.35, up);
  face(p, lerp(1.32, 1.12, thumb), 0.3 * thumb, 0.05, lerp(26, 12, thumb));
  s.mouth = mt < 0.85 ? 'scream' : 'flat'; p.mouthY = 1.1 + 0.15 * sin(t * 38) * flail;
};

const MODES = { idle: poseIdle, run: poseRun, jump: poseAir, double: poseAir, fall: poseAir, mantle: poseMantle,
  sold: poseSold, gape: poseGape, celebrate: poseCelebrate, drown: poseDrown };
const AIR = { jump: 1, double: 1, fall: 1 };
const GROUNDED = { run: 1, idle: 1, sold: 1, gape: 1, celebrate: 1 };

// ---------------------------------------------------------------- rig

const v3 = () => new THREE.Vector3();
const quat = () => new THREE.Quaternion();
const mA = new THREE.Matrix4(); const mB = new THREE.Matrix4();
const va = v3(); const vb = v3(); const vc = v3(); const vd = v3(); const vh = v3(); const vk = v3();
const qa = quat(); const qb = quat(); const qc = quat();
const euler = new THREE.Euler();
const X = new THREE.Vector3(1, 0, 0); const Y = new THREE.Vector3(0, 1, 0); const Z = new THREE.Vector3(0, 0, 1);
const setEuler = (q, x, y, z, order = 'YXZ') => q.setFromEuler(euler.set(x, y, z, order));
// Rotation whose first axis is `d` and second axis is the part of `h` square to it.
const frameOf = (m, d, h) => {
  vk.copy(h).addScaledVector(d, -h.dot(d)).normalize();
  vh.crossVectors(d, vk);
  return m.makeBasis(d, vk, vh);
};

const createLimb = (bones, bind, names, pole) => {
  const [a, b, c] = names.map((n) => bones[n]);
  const d1 = bind[names[1]].clone().sub(bind[names[0]]); const d2 = bind[names[2]].clone().sub(bind[names[1]]);
  const l1 = d1.length(); const l2 = d2.length(); d1.normalize(); d2.normalize();
  const inv = (d) => frameOf(new THREE.Matrix4(), d, v3().crossVectors(pole, d).normalize()).transpose();
  return { a, b, c, l1, l2, d1, d2, i1: inv(d1), i2: inv(d2), q1: quat(), q2: quat(), end: v3(), pos2: b.position.clone(), pos3: c.position.clone() };
};

// Two-bone IK. qp: parent rotation, S: shoulder or hip, T: target, pole: where the joint points.
// twist 0..1 = how much the upper bone rolls with the hinge (sleeves look better with less).
const solveLimb = (l, qp, S, T, pole, twist, k = 1) => {
  const l1 = l.l1 * k; const l2 = l.l2 * k;
  va.subVectors(T, S);
  const d = clamp(va.length(), abs(l1 - l2) + 0.03, (l1 + l2) * 0.9985);
  va.normalize();
  vb.copy(pole).addScaledVector(va, -pole.dot(va));
  if (vb.lengthSq() < 1e-6) vb.set(0.01, 0, 1).addScaledVector(va, -va.z);
  vb.normalize();
  const ca = clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1); const sa = sqrt(1 - ca * ca);
  vc.copy(va).multiplyScalar(ca).addScaledVector(vb, sa); // upper direction
  vd.copy(va).multiplyScalar(d).addScaledVector(vc, -l1).divideScalar(l2); // lower direction
  l.end.copy(S).addScaledVector(va, d);
  const hinge = vb.cross(va);
  l.q1.setFromRotationMatrix(frameOf(mA, vc, hinge).multiply(l.i1));
  l.q2.setFromRotationMatrix(frameOf(mB, vd, hinge).multiply(l.i2));
  if (twist < 1) {
    qa.copy(qp).invert(); vk.copy(vc).applyQuaternion(qa);
    qb.setFromUnitVectors(l.d1, vk).premultiply(qp);
    l.q1.slerp(qb, 1 - twist);
  }
  l.a.quaternion.copy(qa.copy(qp).invert().multiply(l.q1));
  l.b.quaternion.copy(qa.copy(l.q1).invert().multiply(l.q2));
};

// Wrist from a wanted hand rotation (rig space); half of the roll goes into the forearm.
const solveWrist = (l, qh) => {
  qa.copy(l.q2).invert().multiply(qh);
  const dot = qa.x * l.d2.x + qa.y * l.d2.y + qa.z * l.d2.z;
  qb.set(l.d2.x * dot, l.d2.y * dot, l.d2.z * dot, qa.w);
  if (qb.lengthSq() < 1e-6) qb.identity();
  qb.normalize(); if (qb.w < 0) qb.set(-qb.x, -qb.y, -qb.z, -qb.w);
  qc.identity().slerp(qb, 0.55);
  l.b.quaternion.multiply(qc);
  l.c.quaternion.copy(qc.invert()).multiply(qa);
};

const spring = (stiffness, damping) => ({ x: 0, v: 0, to: 0, stiffness, damping });
const stepSpring = (s, dt) => {
  const n = dt > 0.012 ? 3 : 1; const h = dt / n;
  for (let i = 0; i < n; i++) { s.v += ((s.to - s.x) * s.stiffness - s.v * s.damping) * h; s.x += s.v * h; }
  return s.x;
};

// Finds which way the phone's screen points and which way is up on it, whatever pose it was modelled in.
const readScreen = (mesh, toBind) => {
  const pos = mesh.geometry.attributes.position; const index = mesh.geometry.index;
  const n = v3(); const o = v3(); const cov = [0, 0, 0, 0, 0, 0];
  const pts = Array.from({ length: pos.count }, (_, i) => v3().fromBufferAttribute(pos, i).applyMatrix4(toBind));
  pts.forEach((p) => o.add(p)); o.divideScalar(pts.length);
  const count = index ? index.count : pos.count; const at = (i) => pts[index ? index.getX(i) : i];
  for (let i = 0; i < count; i += 3) n.add(va.subVectors(at(i + 1), at(i)).cross(vb.subVectors(at(i + 2), at(i))));
  n.normalize();
  const up = v3().copy(Y).addScaledVector(n, -n.y); if (up.lengthSq() < 0.05) up.copy(Z).addScaledVector(n, -n.z);
  up.normalize();
  const uv0 = mesh.geometry.attributes.uv;
  if (uv0) { // the model says where the top edge is: v = 0
    vc.set(0, 0, 0); pts.forEach((p, i) => vc.addScaledVector(va.subVectors(p, o), 0.5 - uv0.getY(i)));
    if (vc.addScaledVector(n, -vc.dot(n)).lengthSq() > 1e-9) up.copy(vc).normalize();
  }
  // principal axis in the screen plane = the long side
  const side = v3().crossVectors(up, n);
  for (const p of pts) { const a = va.subVectors(p, o).dot(side); const b = va.dot(up); cov[0] += a * a; cov[1] += a * b; cov[2] += b * b; }
  const ang = 0.5 * Math.atan2(2 * cov[1], cov[0] - cov[2]);
  const long = v3().copy(side).multiplyScalar(cos(ang)).addScaledVector(up, sin(ang));
  if (long.dot(up) < 0) long.negate();
  side.crossVectors(long, n);
  const ext = pts.reduce((e, p) => { va.subVectors(p, o); const a = abs(va.dot(side)); const b = abs(va.dot(long)); return [max(e[0], a), max(e[1], b)]; }, [1e-4, 1e-4]);
  const uv = new Float32Array(pts.length * 2);
  pts.forEach((p, i) => { va.subVectors(p, o); uv[i * 2] = 0.5 + 0.5 * va.dot(side) / ext[0]; uv[i * 2 + 1] = 0.5 + 0.5 * va.dot(long) / ext[1]; });
  mesh.geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return { n, up: long, centre: o };
};

// Flips triangles that disagree with their own normals (else they are culled and leave a hole).
const fixWinding = ({ index, attributes: { position, normal } }) => {
  if (!index || !normal) return;
  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i); const b = index.getX(i + 1); const c = index.getX(i + 2);
    va.fromBufferAttribute(position, a);
    vb.fromBufferAttribute(position, b).sub(va); vc.fromBufferAttribute(position, c).sub(va); vb.cross(vc);
    if (vb.dot(vd.fromBufferAttribute(normal, a)) < 0) { index.setX(i + 1, c); index.setX(i + 2, b); }
  }
};

// The occlusion was baked in the A-pose, with the arms close to the body: lift it on the hoodie, or
// a dark blotch shows on his side whenever an arm swings away.
const softenOcclusion = ({ attributes: { color } }) => {
  if (!color) return;
  for (let i = 0; i < color.count; i++) {
    const r = color.getX(i); const g = color.getY(i); const b = color.getZ(i);
    if (r < 1e-3 || b > r * 0.35) continue;
    const k = min(1, r / 0.92) ** -0.45;
    color.setXYZ(i, min(1, r * k), min(1, g * k), min(1, b * k));
  }
};

const EYE_R = 0.112;
const LID_OPEN = -24 * DEG; const LID_TRAVEL = 88 * DEG; // the lid is modelled half open

export const loadDegen = async (stage) => {
  const { root: model, real } = await loadModel();
  const chart = createPhoneChart();
  const mats = createMaterials(chart.map);

  const group = new THREE.Group(); group.name = 'degen';
  const yawNode = new THREE.Group(); const pivot = new THREE.Group(); const rig = new THREE.Group();
  const PIVOT_Y = 0.92;
  group.add(yawNode); yawNode.add(pivot); pivot.add(rig); rig.add(model);
  pivot.position.y = PIVOT_Y; rig.position.y = -PIVOT_Y;

  // ---- bones, bind pose, meshes
  model.updateMatrixWorld(true);
  const inverseModel = new THREE.Matrix4().copy(rig.matrixWorld).invert();
  const bones = {}; const bind = {};
  for (const name of Object.keys(JOINTS)) {
    const b = model.getObjectByName(name);
    if (!b) throw new Error(`degen: bone ${name} is missing`);
    bones[name] = b;
  }
  rig.updateWorldMatrix(true, true);
  inverseModel.copy(rig.matrixWorld).invert();
  for (const name of Object.keys(JOINTS)) bind[name] = v3().setFromMatrixPosition(bones[name].matrixWorld).applyMatrix4(inverseModel);

  const mouths = { smirk: [], scream: [], flat: [] };
  let screen = { n: new THREE.Vector3(0, 0, -1), up: Y.clone(), centre: bind.handL.clone() };
  model.traverse((o) => {
    if (!o.isMesh) return;
    const key = o.material.name.replace(/\.\d+$/, '');
    o.material = mats[key] || mats.cloth;
    if (!o.geometry.attributes.color && o.material.vertexColors) { o.material = o.material.clone(); o.material.vertexColors = false; }
    if (key === 'eye') fixWinding(o.geometry);
    if (key === 'hoodie') softenOcclusion(o.geometry);
    o.castShadow = !['eye', 'lid', 'mouth', 'phoneScreen'].includes(key); // those sit inside the head's shadow
    o.receiveShadow = !['eye', 'phoneScreen', 'mouth'].includes(key);
    o.frustumCulled = false;
    if (key === 'phoneScreen') screen = readScreen(o, mA.multiplyMatrices(inverseModel, o.matrixWorld));
    for (let q = o; q && q !== model; q = q.parent) {
      const hit = /mouth_(smirk|scream|flat)/.exec(q.name);
      if (hit) { mouths[hit[1]].push(o); break; }
    }
  });
  stage.scene.add(group);

  const poleArm = new THREE.Vector3(0, 0, -1); const poleLeg = new THREE.Vector3(0, 0, 1);
  const limbs = {
    armL: createLimb(bones, bind, ['upperArmL', 'foreArmL', 'handL'], poleArm), armR: createLimb(bones, bind, ['upperArmR', 'foreArmR', 'handR'], poleArm),
    legL: createLimb(bones, bind, ['thighL', 'shinL', 'footL'], poleLeg), legR: createLimb(bones, bind, ['thighR', 'shinR', 'footR'], poleLeg),
  };
  const screenInv = frameOf(new THREE.Matrix4(), screen.n, screen.up).transpose();
  const restPos = Object.fromEntries(['hips', 'browL', 'browR', 'eyeL', 'eyeR'].map((n) => [n, bones[n].position.clone()]));

  // ---- state
  const tgt = emptyPose(); const out = emptyPose(); const off = emptyPose(); const vel = emptyPose(); const prev = emptyPose();
  const s = { t: 0, mt: 0, phase: 0, stance: 0.28, manic: 0, red: 0, look: 0, lookHead: 0, vy: 0, air: 0, fallT: 0, lead: 1,
    flipTuck: 0, popY: 0, mouth: 'flat' };
  const squash = spring(620, 17); squash.x = squash.to = 1;
  const dip = spring(420, 24); const nod = spring(330, 13); const lagHands = spring(230, 13);
  let mode = ''; let mantle = 0; let flipT = -1; let flips = 0; let lastLand = 9; let lastX = 0; let lastY = 0; let lastVy = 0; let first = true;
  let yaw = 0; let yawTo = 0; let yawV = 0; let blinkAt = 1.4; let blink = -1; let lookAt = 0; let lookTo = 0; let shownMouth = '';

  const setYaw = (rad) => { yawTo = yaw + Math.atan2(sin(rad - yaw), cos(rad - yaw)); };

  const changeMode = (next) => {
    const was = mode; mode = next; s.mt = 0;
    if (next === 'jump') { s.lead = -s.lead; squash.v += 3.2; }
    if (next === 'double') { flipT = 0; flips++; squash.v += 2; }
    if (next === 'run' && !AIR[was]) s.phase = floor(s.phase) + 0.9;
    return was;
  };

  const readPose = (dt, pose) => {
    let next = MODES[pose.mode] ? pose.mode : 'idle';
    const down = pose.sinceLand < lastLand && !first;
    const power = clamp(pose.landPower ?? 0.5, 0, 1);
    // On the touchdown step the sim still says `fall`, but he is already standing.
    if (down && AIR[next] && !pose.vy) next = 'run';
    // `mantle` lasts one sim step, often between two frames. Its fixed landing power (0.3) plus an
    // upward snap gives it away. Once seen it plays out unless he jumps.
    const pop = group.position.y - (lastY + max(lastVy, 0) * dt);
    if (next === 'run' && down && abs(power - 0.3) < 1e-3 && pop > 0.05) next = 'mantle';
    if (next === 'mantle' && mode !== 'mantle') s.popY = clamp(-pop, -1, 0);
    if (next === 'mantle') mantle = MANTLE_TIME;
    else if (mantle > 0) { mantle -= dt; if (next === 'run' && mantle > 0) next = 'mantle'; else mantle = 0; }
    s.vy = AIR[next] ? pose.vy || 0 : 0;
    const landed = down && !AIR[next] && next !== 'drown';
    lastLand = pose.sinceLand ?? 9;
    if (landed) {
      squash.v -= (3 + 11 * power) * (next === 'mantle' ? 0.4 : 1); dip.v -= 1.2 + 4.4 * power;
      // Land on the leg that was reaching down.
      if (next === 'run' && mode !== 'run') s.phase = floor(s.phase) + (s.lead > 0 ? 0.02 : 0.52);
    }
    const dv = clamp((landed ? 0 : s.vy) - lastVy, -16, 16);
    if (abs(dv) > 2.5) { nod.v += dv * 0.36; lagHands.v -= dv * 0.21; }
    lastVy = s.vy;
    // Letting go of the button cuts vy at once; the pose follows a softened copy.
    s.air = AIR[next] && AIR[mode] && next !== 'double' && !(next === 'jump' && mode !== 'jump') ? lerp(s.air, s.vy, 1 - exp(-dt * 20)) : s.vy;

    const again = AIR[next] && next === mode && next !== 'fall' && dv > 6;
    const changed = next !== mode || again;
    if (changed) changeMode(next); else s.mt += dt;
    s.fallT = next === 'fall' ? s.fallT + dt : 0;
    const lev = clamp((pose.lev || 0) / 7, 0, 1);
    s.manic = lerp(s.manic, lev, 1 - exp(-dt * 3));
    s.red = lerp(s.red, pose.onRed && next === 'run' ? 1 : 0, 1 - exp(-dt * 16));
    if (first) s.manic = lev;

    const speed = max(pose.speed || 0, 0.5);
    const cadence = 1.75 + speed * 0.125 + 0.5 * s.red;
    s.stance = clamp(((FRONT + BACK) * cadence) / speed, 0.12, 0.46);
    s.phase += cadence * dt;

    if (s.t > lookAt) {
      lookTo = 1 - lookTo; const r = hash(floor(s.t * 97));
      lookAt = s.t + (lookTo ? 0.32 + 0.3 * r : 0.7 + 0.9 * r) * (1 - 0.35 * s.manic);
    }
    s.look = lerp(s.look, lookTo, 1 - exp(-dt * 34)); s.lookHead = lerp(s.lookHead, lookTo, 1 - exp(-dt * 9));

    if (flipT >= 0) { flipT += dt * (AIR[next] ? 1 : 2.6); if (flipT >= FLIP_TIME) flipT = -1; }
    s.flipTuck = flipT < 0 ? 0 : pulse(-0.05, 0.3, 0.6, 1, flipT / FLIP_TIME);
    return changed;
  };

  const blendChannels = (dt, changed) => {
    const h = max(dt, 1e-3);
    // The sim lifts the whole group onto the ledge, so the drop must be there from the first frame.
    if (changed && mode === 'mantle') { out.ry = tgt.ry; prev.ry = tgt.ry; }
    for (const { name, rate } of CHANNELS) {
      if (first) { out[name] = tgt[name]; off[name] = 0; vel[name] = 0; prev[name] = tgt[name]; continue; }
      if (changed) { off[name] = out[name] - tgt[name]; vel[name] = clamp((out[name] - prev[name]) / h, -12, 12) * 0.5; }
      // Critically damped decay of the difference between the old and the new motion.
      const o = off[name]; const v = vel[name]; const e = exp(-rate * dt); const c = v + rate * o;
      off[name] = (o + c * dt) * e; vel[name] = (v - rate * c * dt) * e;
      prev[name] = out[name]; out[name] = tgt[name] + off[name];
    }
  };

  const stepFace = (dt) => {
    if (s.t > blinkAt && blink < 0) { blink = 0; blinkAt = s.t + (hash(s.t * 3.1) < 0.22 ? 0.24 : 1.2 + 2.6 * hash(s.t * 7.7) * (1 - 0.4 * s.manic)); }
    if (blink >= 0) { blink += dt / 0.13; if (blink > 1) blink = -1; }
    const shut = blink < 0 ? 0 : pulse(0, 0.35, 0.5, 1, blink);
    if (s.mouth !== shownMouth) {
      shownMouth = s.mouth;
      for (const [name, list] of Object.entries(mouths)) for (const m of list) m.visible = name === s.mouth;
    }
    return shut;
  };

  // ---- solve
  const qHips = quat(); const qSpine = quat(); const qChest = quat(); const qNeck = quat(); const qHead = quat(); const qHand = quat(); const qAim = quat();
  const pHips = v3(); const pChest = v3(); const pNeck = v3(); const pHead = v3(); const tmp = v3(); const S = v3(); const T = v3(); const P = v3();
  const eyeMid = bind.eyeL.clone().add(bind.eyeR).multiplyScalar(0.5); const eyeAt = v3(); const camDir = v3();
  const joint = (o, name, parent, pParent, qParent) => o.subVectors(bind[name], bind[parent]).applyQuaternion(qParent).add(pParent);

  // Only iris and pupil hang on the eye bone. `wide` > 1 shrinks them (shock), and the shift along
  // the gaze keeps them lying on the eyeball.
  const lookEye = (bone, home, gx, gy, wide) => {
    const k = clamp(1 - (wide - 1) * 0.85, 0.74, 1.2);
    setEuler(bone.quaternion, gx, gy, 0); bone.scale.setScalar(k);
    bone.position.set(0, 0, 1).applyQuaternion(bone.quaternion).multiplyScalar(EYE_R * (1 - k)).add(home);
  };

  const solve = (dt, shut) => {
    const o = out;
    // whole body
    const sy = clamp(squash.x, 0.62, 1.3); const sxz = 1 / sqrt(sy);
    yawNode.scale.set(sxz, sy, sxz);
    const facing = max(0, cos(yaw)); // no cheating once he already faces the camera
    yawNode.rotation.y = PI / 2 + yaw - o.cheat * facing;
    const q = flipT < 0 ? 0 : 1 - (1 - flipT / FLIP_TIME) ** 1.55;
    setEuler(pivot.quaternion, o.pitch + q * TAU, flips % 3 === 0 ? q * TAU : 0, o.roll, 'XYZ');
    pivot.position.y = PIVOT_Y + o.ry;

    // spine chain
    const turn = lerp(0.25, 1, facing); // the upper-body half of the cheat
    bones.hips.position.set(restPos.hips.x + o.hx, restPos.hips.y + o.hy + dip.x, restPos.hips.z + o.hz);
    pHips.copy(bind.hips); pHips.x += o.hx; pHips.y += o.hy + dip.x; pHips.z += o.hz;
    setEuler(bones.hips.quaternion, o.hrx - dip.x * 0.9, o.hry * turn, o.hrz);
    setEuler(bones.spine.quaternion, o.srx - dip.x * 1.1, o.sry * turn, o.srz);
    setEuler(bones.chest.quaternion, o.crx - dip.x * 0.8, o.cry * turn, o.crz);
    setEuler(bones.neck.quaternion, o.nrx, o.nry * turn, o.nrz);
    qHips.copy(bones.hips.quaternion); qSpine.copy(qHips).multiply(bones.spine.quaternion);
    qChest.copy(qSpine).multiply(bones.chest.quaternion); qNeck.copy(qChest).multiply(bones.neck.quaternion);
    joint(tmp, 'spine', 'hips', pHips, qHips); joint(pChest, 'chest', 'spine', tmp, qSpine);
    joint(pNeck, 'neck', 'chest', pChest, qChest); joint(pHead, 'head', 'neck', pNeck, qNeck);

    // The head is aimed in rig space, so the body can bounce without shaking the face.
    setEuler(qHead, o.hdx + clamp(nod.x, -0.5, 0.5), o.hdy * turn, o.hdz);
    qHead.slerp(qNeck, 0.12);
    bones.head.quaternion.copy(qa.copy(qNeck).invert().multiply(qHead));

    // legs
    const ground = GROUNDED[mode] && mantle <= 0;
    for (const [k, limb, name] of [[L, limbs.legL, 'thighL'], [R, limbs.legR, 'thighR']]) {
      joint(S, name, 'hips', pHips, qHips);
      T.set(o[k.fx], o[k.fy], o[k.fz]);
      const fp = o[k.fp];
      if (ground) T.y = max(T.y, fp > 0 ? SOLE * cos(fp) + BALL * sin(fp) : SOLE - 0.05 * sin(fp));
      P.set(o[k.kx], 0.15, 1);
      solveLimb(limb, qHips, S, T, P, 0.85);
      setEuler(qHand, fp, o[k.fw], 0);
      limb.c.quaternion.copy(qa.copy(limb.q2).invert().multiply(qHand));
    }

    // arms
    for (const [k, limb, name] of [[L, limbs.armL, 'upperArmL'], [R, limbs.armR, 'upperArmR']]) {
      const left = k === L; const grow = left ? o.reach : 1;
      joint(S, name, 'chest', pChest, qChest);
      T.set(o[k.hx], o[k.hy], o[k.hz]).sub(bind.chest).applyQuaternion(qChest).add(pChest);
      T.y += clamp(lagHands.x, -0.3, 0.3) * (left ? 0.65 : 1);
      if (grow > 1) T.sub(S).multiplyScalar(grow).add(S);
      P.set(o[k.px], o[k.py], o[k.pz]).applyQuaternion(qChest);
      solveLimb(limb, qChest, S, T, P, 0.55, grow);
      limb.a.scale.setScalar(grow);
      setEuler(qHand, o[k.wx], o[k.wy], o[k.wz]).premultiply(limb.q2);
      if (left && o.aim > 0.001) {
        // Screen towards his eyes, cheated a little to the camera so the glow reads.
        eyeAt.subVectors(eyeMid, bind.head).applyQuaternion(qHead).add(pHead);
        va.subVectors(eyeAt, limb.end).normalize().addScaledVector(camDir, 0.85).normalize();
        vb.set(-0.12, 1, 0.1);
        qAim.setFromRotationMatrix(frameOf(mA, va, vb).multiply(screenInv));
        qHand.slerp(qAim, clamp(o.aim, 0, 1));
      }
      solveWrist(limb, qHand);
    }

    // face
    const lidL = max(o.lidL, shut); const lidR = max(o.lidR, shut);
    lookEye(bones.eyeL, restPos.eyeL, o.gazeX - o.wonk * 0.6, o.gazeY + o.wonk, o.eyeL);
    lookEye(bones.eyeR, restPos.eyeR, o.gazeX + o.wonk * 0.4, o.gazeY - o.wonk, o.eyeR);
    bones.lidL.quaternion.setFromAxisAngle(X, LID_OPEN + lidL * LID_TRAVEL - max(0, o.eyeL - 1) * (1 - lidL) * 0.5);
    bones.lidR.quaternion.setFromAxisAngle(X, LID_OPEN + lidR * LID_TRAVEL - max(0, o.eyeR - 1) * (1 - lidR) * 0.5);
    bones.browL.position.copy(restPos.browL); bones.browR.position.copy(restPos.browR);
    bones.browL.position.y += o.browY + 0.014 * o.browSkew - 0.02 * shut; bones.browR.position.y += o.browY - 0.008 * o.browSkew - 0.02 * shut;
    bones.browL.quaternion.setFromAxisAngle(Z, -o.browTilt); bones.browR.quaternion.setFromAxisAngle(Z, o.browTilt);
  };

  // ---- loose parts: a point mass on a spring, the bone aims at it
  const loose = (bone, len, dir, stiffness, damping, gravity, limit) => ({ bone, tip: v3(), v: v3(), dir, len, stiffness, damping, gravity, limit, live: false });
  const hairTip = loose(bones.hairTop, 0.2, Y, 620, 15, 0, 0.42);
  const pendantTip = loose(bones.pendant, 0.12, new THREE.Vector3(0, -1, 0), 90, 5, 26, 0.9);
  const stepLoose = (l, dt) => {
    const parent = l.bone.parent;
    va.copy(l.bone.position).applyMatrix4(parent.matrixWorld); va.x -= group.position.x;
    vb.copy(l.dir).multiplyScalar(l.len).add(l.bone.position).applyMatrix4(parent.matrixWorld); vb.x -= group.position.x;
    if (!l.live || l.tip.distanceToSquared(vb) > 1) { l.tip.copy(vb); l.v.set(0, 0, 0); l.live = true; }
    const n = 3; const h = dt / n;
    for (let i = 0; i < n; i++) {
      vc.subVectors(vb, l.tip).multiplyScalar(l.stiffness).addScaledVector(l.v, -l.damping); vc.y -= l.gravity;
      l.v.addScaledVector(vc, h); l.tip.addScaledVector(l.v, h);
    }
    // back to the parent's space, with a cone limit
    vc.copy(l.tip); vc.x += group.position.x; va.x += group.position.x;
    mA.copy(parent.matrixWorld).invert();
    vc.applyMatrix4(mA).sub(l.bone.position);
    const stretch = clamp(vc.length() / l.len, 0.86, 1.18);
    vc.normalize();
    if (l === pendantTip) { vc.z = max(vc.z, -0.03); vc.normalize(); }
    qa.setFromUnitVectors(l.dir, vc);
    const ang = 2 * Math.acos(clamp(abs(qa.w), 0, 1));
    if (ang > l.limit) qa.slerp(qb.identity(), 1 - l.limit / ang);
    l.bone.quaternion.copy(qa);
    if (l === hairTip) l.bone.scale.set(1 / sqrt(stretch), stretch, 1 / sqrt(stretch));
    l.bone.updateMatrixWorld(true);
  };

  const update = (dtRaw, t, pose) => {
    const dt = clamp(dtRaw, 0, 0.05);
    s.t = t;
    if (abs(group.position.y - lastY) > 6 || abs(group.position.x - lastX) > 4) first = true; // teleported by a restart
    const changed = readPose(dt, pose);
    rest(tgt); MODES[mode](tgt, s);
    blendChannels(dt, changed);
    const shut = stepFace(dt);

    const k = AIR[mode] ? s.vy / 13 : 0;
    squash.to = AIR[mode] ? 1 + 0.12 * smooth(0.2, 1, k) + 0.09 * smooth(0.5, 1.4, -k) - 0.05 * s.flipTuck : 1;
    stepSpring(squash, dt); stepSpring(dip, dt); stepSpring(nod, dt); stepSpring(lagHands, dt);
    dip.x = clamp(dip.x, -0.26, 0.06);

    // critically damped turn, with a little shuffle in the feet
    const a = (yawTo - yaw) * 90 - yawV * 19; yawV += a * dt; yaw += yawV * dt;
    if (GROUNDED[mode] && mode !== 'run') {
      const st = min(1, abs(yawV) * 0.35) * 0.09;
      out.lfy += st * max(0, sin(yaw * 9)); out.rfy += st * max(0, -sin(yaw * 9));
    }

    group.updateWorldMatrix(true, false);
    camDir.copy(stage.camera.position); yawNode.updateWorldMatrix(false, false);
    yawNode.worldToLocal(camDir); camDir.y -= 1.4; camDir.normalize();
    solve(dt, shut);
    group.updateMatrixWorld(true);
    if (dt > 0) { stepLoose(hairTip, dt); stepLoose(pendantTip, dt); }

    // the phone lights his face
    chart.update(dt, !!pose.onRed || mode === 'drown');
    RIM.uGlowPos.value.copy(screen.centre).sub(bind.handL).applyMatrix4(bones.handL.matrixWorld).applyMatrix4(stage.camera.matrixWorldInverse);
    const red = max(s.red, mode === 'drown' ? 1 : 0); const glow = 0.055 + 0.012 * sin(t * 19);
    RIM.uGlowCol.value.setRGB(lerp(0.35, 1.3, red) * glow, lerp(1.25, 0.25, red) * glow, lerp(0.8, 0.25, red) * glow);
    lastX = group.position.x; lastY = group.position.y; first = false;
  };

  return { group, head: bones.head, hand: bones.handL, handR: bones.handR, update, setYaw, real, bones, debug: { s, out, mode: () => mode, flip: () => flipT >= 0 } };
};

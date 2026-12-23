import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// One little person, 1.5 units tall, drawn up to `max` times. Heads, arms and faces move in the shader.
const PART = { body: 0, head: 1, armL: 2, armR: 3 };
const TINT = { cloth: 0, skin: 1, hair: 2, white: 3, black: 4, phone: 5, pants: 6, mouth: 7, silver: 8, gold: 9, red: 10, light: 11, lid: 12, mask: 13, cap: 14, felt: 15 };
// Costume pieces are part of everybody, but only the right crowd shows them.
export const KIND = { people: 0, hero: 0, dentists: 1, grandmas: 2, influencers: 3, gym: 4, sleepers: 5, detectives: 6, vip: 7 };

const piece = (geometry, part, tint, x, y, z, { rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1, only = 0 } = {}) => {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  g.deleteAttribute('uv');
  g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz)));
  const n = g.attributes.position.count;
  const kind = new Float32Array(n * 3);
  for (let i = 0; i < n; i += 1) kind.set([part, tint, only], i * 3);
  g.setAttribute('aKind', new THREE.BufferAttribute(kind, 3));
  return g;
};

const PIECES = () => [
  piece(new THREE.CapsuleGeometry(0.25, 0.3, 3, 10), PART.body, TINT.cloth, 0, 0.56, 0),
  piece(new THREE.CapsuleGeometry(0.1, 0.16, 2, 7), PART.body, TINT.pants, 0.12, 0.17, 0.02),
  piece(new THREE.CapsuleGeometry(0.1, 0.16, 2, 7), PART.body, TINT.pants, -0.12, 0.17, 0.02),
  piece(new THREE.SphereGeometry(0.36, 14, 11), PART.head, TINT.skin, 0, 1.2, 0.02),
  piece(new THREE.SphereGeometry(0.385, 14, 7, 0, Math.PI * 2, 0, Math.PI * 0.5), PART.head, TINT.hair, 0, 1.21, -0.02, { rx: -0.42 }),
  piece(new THREE.SphereGeometry(0.115, 9, 7), PART.head, TINT.white, 0.135, 1.24, 0.285, { sz: 0.7 }),
  piece(new THREE.SphereGeometry(0.115, 9, 7), PART.head, TINT.white, -0.135, 1.24, 0.285, { sz: 0.7 }),
  piece(new THREE.SphereGeometry(0.05, 7, 5), PART.head, TINT.black, 0.13, 1.245, 0.362, { sz: 0.5 }),
  piece(new THREE.SphereGeometry(0.05, 7, 5), PART.head, TINT.black, -0.13, 1.245, 0.362, { sz: 0.5 }),
  piece(new THREE.SphereGeometry(0.085, 8, 6), PART.head, TINT.mouth, 0, 1.05, 0.33, { sz: 0.4 }),
  piece(new THREE.CapsuleGeometry(0.075, 0.3, 2, 7), PART.armL, TINT.cloth, 0.27, 0.68, 0.17, { rx: 1.25, rz: 0.12 }),
  piece(new THREE.CapsuleGeometry(0.075, 0.3, 2, 7), PART.armR, TINT.cloth, -0.27, 0.68, 0.17, { rx: 1.25, rz: -0.12 }),
  piece(new THREE.SphereGeometry(0.085, 7, 5), PART.armL, TINT.skin, 0.25, 0.63, 0.38),
  piece(new THREE.SphereGeometry(0.085, 7, 5), PART.armR, TINT.skin, -0.25, 0.63, 0.38),
  piece(new THREE.BoxGeometry(0.17, 0.27, 0.03), PART.armR, TINT.phone, -0.22, 0.74, 0.43, { rx: -0.7 }),
  // dentists: mask and head mirror
  piece(new THREE.SphereGeometry(0.2, 9, 6), PART.head, TINT.mask, 0, 1.06, 0.24, { sz: 0.75, sy: 0.72, only: KIND.dentists }),
  piece(new THREE.CylinderGeometry(0.15, 0.15, 0.04, 12), PART.head, TINT.silver, 0, 1.52, 0.24, { rx: 0.75, only: KIND.dentists }),
  // grandmas: bun, glasses, handbag
  piece(new THREE.SphereGeometry(0.19, 9, 7), PART.head, TINT.hair, 0, 1.62, -0.06, { only: KIND.grandmas }),
  piece(new THREE.TorusGeometry(0.125, 0.022, 4, 12), PART.head, TINT.black, 0.14, 1.24, 0.37, { only: KIND.grandmas }),
  piece(new THREE.TorusGeometry(0.125, 0.022, 4, 12), PART.head, TINT.black, -0.14, 1.24, 0.37, { only: KIND.grandmas }),
  piece(new THREE.BoxGeometry(0.12, 0.24, 0.3), PART.armL, TINT.red, 0.36, 0.46, 0.38, { only: KIND.grandmas }),
  // influencers: ring light on a stick, sunglasses pushed up
  piece(new THREE.TorusGeometry(0.21, 0.045, 5, 16), PART.armR, TINT.light, -0.3, 1.12, 0.62, { rx: -0.5, only: KIND.influencers }),
  piece(new THREE.CylinderGeometry(0.02, 0.02, 0.5, 5), PART.armR, TINT.black, -0.27, 0.8, 0.5, { rx: 0.3, only: KIND.influencers }),
  piece(new THREE.BoxGeometry(0.5, 0.13, 0.05), PART.head, TINT.black, 0, 1.5, 0.26, { rx: -0.8, only: KIND.influencers }),
  // gym guys: headband and dumbbell
  piece(new THREE.CylinderGeometry(0.365, 0.385, 0.13, 14, 1, true), PART.head, TINT.red, 0, 1.36, 0.0, { rx: -0.15, only: KIND.gym }),
  piece(new THREE.CylinderGeometry(0.03, 0.03, 0.5, 6), PART.armL, TINT.silver, 0.25, 0.63, 0.44, { rz: Math.PI / 2, only: KIND.gym }),
  piece(new THREE.CylinderGeometry(0.13, 0.13, 0.11, 9), PART.armL, TINT.black, 0.48, 0.63, 0.44, { rz: Math.PI / 2, only: KIND.gym }),
  piece(new THREE.CylinderGeometry(0.13, 0.13, 0.11, 9), PART.armL, TINT.black, 0.02, 0.63, 0.44, { rz: Math.PI / 2, only: KIND.gym }),
  // sleepwalkers: nightcap with a pompom, closed eyes
  piece(new THREE.ConeGeometry(0.38, 0.62, 12), PART.head, TINT.cap, 0.02, 1.66, -0.1, { rx: -0.35, rz: -0.25, only: KIND.sleepers }),
  piece(new THREE.SphereGeometry(0.12, 8, 6), PART.head, TINT.white, 0.12, 1.95, -0.22, { only: KIND.sleepers }),
  piece(new THREE.SphereGeometry(0.13, 9, 6), PART.head, TINT.lid, 0.135, 1.245, 0.29, { only: KIND.sleepers }),
  piece(new THREE.SphereGeometry(0.13, 9, 6), PART.head, TINT.lid, -0.135, 1.245, 0.29, { only: KIND.sleepers }),
  // detectives: hat and magnifying glass
  piece(new THREE.CylinderGeometry(0.56, 0.58, 0.05, 16), PART.head, TINT.felt, 0, 1.42, 0, { rx: 0.1, only: KIND.detectives }),
  piece(new THREE.CylinderGeometry(0.28, 0.35, 0.28, 12), PART.head, TINT.felt, 0, 1.56, 0, { rx: 0.1, only: KIND.detectives }),
  piece(new THREE.CylinderGeometry(0.352, 0.362, 0.08, 12, 1, true), PART.head, TINT.black, 0, 1.47, 0, { rx: 0.1, only: KIND.detectives }),
  piece(new THREE.TorusGeometry(0.16, 0.03, 5, 14), PART.armL, TINT.gold, 0.26, 0.98, 0.5, { rx: -0.4, only: KIND.detectives }),
  piece(new THREE.CylinderGeometry(0.028, 0.028, 0.24, 5), PART.armL, TINT.gold, 0.26, 0.76, 0.42, { rx: -0.3, only: KIND.detectives }),
  // the very rich: top hat, gold band, monocle
  piece(new THREE.CylinderGeometry(0.5, 0.5, 0.05, 16), PART.head, TINT.black, 0, 1.45, 0, { only: KIND.vip }),
  piece(new THREE.CylinderGeometry(0.34, 0.3, 0.52, 14), PART.head, TINT.black, 0, 1.72, 0, { only: KIND.vip }),
  piece(new THREE.CylinderGeometry(0.32, 0.315, 0.12, 14, 1, true), PART.head, TINT.gold, 0, 1.53, 0, { sx: 1.03, sz: 1.03, only: KIND.vip }),
  piece(new THREE.TorusGeometry(0.14, 0.026, 5, 14), PART.head, TINT.gold, 0.14, 1.24, 0.37, { only: KIND.vip }),
];
// Everybody's body, the costume of one crowd, and the very rich (who can turn up anywhere).
const personGeometry = (kind) => mergeGeometries(PIECES().filter((g) => [0, kind, KIND.vip].includes(g.attributes.aKind.getZ(0))));

const PARS = `
  attribute vec3 aKind; attribute float iKind; attribute vec3 iCloth; attribute vec4 iPose; // look up, cheer, flail, seed
  uniform float uTime, uDark;
  varying vec3 vTint; varying float vGlow;
  mat3 turnX(float a){ float s = sin(a), c = cos(a); return mat3(1.,0.,0., 0.,c,s, 0.,-s,c); }
  mat3 turnZ(float a){ float s = sin(a), c = cos(a); return mat3(c,s,0., -s,c,0., 0.,0.,1.); }
  void limb(out mat3 m, out vec3 pivot){
    float seed = iPose.w * 6.283;
    m = mat3(1.0); pivot = vec3(0.0);
    if (aKind.x > 0.5 && aKind.x < 1.5) {
      pivot = vec3(0.0, 0.92, 0.0);
      m = turnZ(sin(uTime * 1.3 + seed) * 0.10 * (1.0 - iPose.x)) * turnX(mix(0.42 + 0.08 * sin(uTime * 2.1 + seed), -0.78, iPose.x));
    } else if (aKind.x > 1.5) {
      float side = aKind.x < 2.5 ? 1.0 : -1.0;
      pivot = vec3(side * 0.27, 0.80, 0.0);
      float wave = sin(uTime * 13.0 + seed * 3.0 + side) * 0.35;
      m = turnZ(side * iPose.z * (0.5 + wave)) * turnX(-(iPose.y * (1.75 + 0.35 * wave) + iPose.z * (2.2 + wave)));
    }
  }`;

const TINTS = `
  float pick = fract(iPose.w * 17.31);
  vec3 skin = mix(vec3(0.93, 0.60, 0.42), vec3(0.24, 0.11, 0.06), smoothstep(0.15, 1.0, fract(iPose.w * 7.77)));
  vec3 hair = pick < 0.3 ? vec3(0.030, 0.018, 0.012) : pick < 0.55 ? vec3(0.14, 0.055, 0.02) : pick < 0.75 ? vec3(0.62, 0.36, 0.10) : pick < 0.88 ? vec3(0.45, 0.10, 0.03) : vec3(0.5);
  vGlow = 0.0;
  vTint = iCloth;
  if (aKind.y > 0.5) vTint = skin;
  if (aKind.y > 1.5) vTint = hair;
  if (abs(iKind - 2.0) < 0.5 && aKind.y > 1.5) vTint = vec3(0.62, 0.62, 0.66);
  if (aKind.y > 2.5) { vTint = vec3(0.95); vGlow = uDark * 0.7; }
  if (aKind.y > 3.5) { vTint = vec3(0.01); vGlow = 0.0; }
  if (aKind.y > 4.5) { vTint = vec3(0.35, 1.0, 0.62); vGlow = 1.0 - iPose.x * 0.7; }
  if (aKind.y > 5.5) { vTint = iCloth * 0.18 + vec3(0.02, 0.03, 0.05); vGlow = 0.0; }
  if (aKind.y > 6.5) vTint = vec3(0.10, 0.012, 0.015);
  if (aKind.y > 7.5) vTint = vec3(0.72, 0.80, 0.86);
  if (aKind.y > 8.5) { vTint = vec3(1.0, 0.58, 0.10); vGlow = 0.35; }
  if (aKind.y > 9.5) { vTint = vec3(0.85, 0.03, 0.06); vGlow = 0.0; }
  if (aKind.y > 10.5) { vTint = vec3(1.0, 0.93, 0.86); vGlow = 0.34; }
  if (aKind.y > 11.5) { vTint = skin * 0.9; vGlow = 0.0; }
  if (aKind.y > 12.5) vTint = vec3(0.50, 0.80, 0.92);
  if (aKind.y > 13.5) vTint = mix(vec3(0.16, 0.30, 0.75), vec3(0.85, 0.88, 1.0), step(0.5, fract(position.y * 6.0)));
  if (aKind.y > 14.5) vTint = vec3(0.30, 0.17, 0.08);
  if (iKind > 6.5 && aKind.y < 0.5) { vTint = vec3(1.0, 0.62, 0.08); vGlow = 0.5; }`;

export const CLOTHS = ['#ff7a59', '#4fb0ff', '#ffd166', '#f7f3e8', '#ff5d8f', '#35c9a5', '#ff9f1c', '#8ad4ff', '#e94f37', '#c7f464'].map((c) => new THREE.Color(c));

const PALETTE = {
  dentists: ['#f4fbff', '#e4f6f4', '#ffffff'], grandmas: ['#b79ae0', '#f2a7c3', '#9ccfb8', '#e8c98a', '#8fb4e8'], influencers: ['#ff3fa0', '#23d5ff', '#fff04d', '#a45bff', '#ff7a2f'],
  gym: ['#ff4d2e', '#1f2a33', '#c7f464', '#2f7bff'], sleepers: ['#8fa8e8', '#b9c7f2', '#a6d0e8'], detectives: ['#b58a55', '#8c6a44', '#a39372'],
};
const TINTS_OF = Object.fromEntries(Object.entries(PALETTE).map(([k, list]) => [k, list.map((c) => new THREE.Color(c))]));
export const clothOf = (q) => { const list = TINTS_OF[q.kind] || CLOTHS; return list[q.id % list.length]; };

export const createCrowd = (scene, max) => {
  const uTime = { value: 0 }; const uDark = { value: 0 };
  const bodies = new Map();
  const cloth = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3);
  const pose = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4);
  pose.setUsage(THREE.DynamicDrawUsage); cloth.setUsage(THREE.DynamicDrawUsage);
  const kinds = new THREE.InstancedBufferAttribute(new Float32Array(max), 1); kinds.setUsage(THREE.DynamicDrawUsage);
  const bodyFor = (kind) => { if (!bodies.has(kind)) { const g = personGeometry(kind); g.setAttribute('iCloth', cloth); g.setAttribute('iPose', pose); g.setAttribute('iKind', kinds); bodies.set(kind, g); } return bodies.get(kind); };
  const patch = (shader) => {
    Object.assign(shader.uniforms, { uTime, uDark });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${PARS}`)
      .replace('#include <begin_vertex>', `mat3 lm; vec3 lp; limb(lm, lp); vec3 transformed = lm * (position - lp) + lp;
        if (aKind.z > 0.5 && abs(aKind.z - iKind) > 0.5) transformed = vec3(0.0, 0.9, 0.0);
        if (aKind.y > 11.5 && aKind.y < 12.5) transformed = mix(transformed, vec3(0.0, 1.2, 0.0), iPose.x); // sleepers open their eyes`);
  };
  const material = new THREE.MeshStandardMaterial({ roughness: 0.78 });
  material.onBeforeCompile = (shader) => {
    patch(shader);
    shader.vertexShader = shader.vertexShader
      .replace('#include <beginnormal_vertex>', `mat3 nm; vec3 np; limb(nm, np); vec3 objectNormal = nm * normal; ${TINTS}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vTint; varying float vGlow;')
      .replace('#include <color_fragment>', 'diffuseColor.rgb = vTint;')
      .replace('#include <emissivemap_fragment>', `totalEmissiveRadiance += vTint * vGlow * 1.5;
        totalEmissiveRadiance += vTint * 0.35 * pow(1.0 - max(dot(normalize(vViewPosition), normal), 0.0), 3.0);`);
  };
  const mesh = new THREE.InstancedMesh(bodyFor(0), material, max);
  mesh.customDepthMaterial = new THREE.MeshDepthMaterial();
  mesh.customDepthMaterial.onBeforeCompile = patch;
  mesh.castShadow = true; mesh.receiveShadow = true; mesh.frustumCulled = false; mesh.count = 0;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  scene.add(mesh);

  // Little parachutes for those who get away with their money.
  const dome = new THREE.SphereGeometry(1.15, 16, 5, 0, Math.PI * 2, 0, Math.PI * 0.42);
  dome.translate(0, 1.35, 0);
  const stripes = new Float32Array(dome.attributes.position.count * 3);
  for (let i = 0; i < stripes.length / 3; i += 1) {
    const a = Math.atan2(dome.attributes.position.getZ(i), dome.attributes.position.getX(i));
    const on = Math.floor((a / Math.PI + 1) * 4 + 0.001) % 2;
    stripes.set(on ? [1, 0.93, 0.8] : [0.95, 0.16, 0.12], i * 3);
  }
  dome.setAttribute('color', new THREE.BufferAttribute(stripes, 3));
  const chutes = new THREE.InstancedMesh(dome, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, side: THREE.DoubleSide, emissive: '#5a1a10', emissiveIntensity: 0.25 }), max);
  chutes.frustumCulled = false; chutes.count = 0; chutes.castShadow = true;
  scene.add(chutes);

  const dummy = new THREE.Object3D();
  let n = 0; let c = 0;
  return {
    mesh, chutes, uDark,
    dress: (kind) => { mesh.geometry = bodyFor(KIND[kind] ?? 0); },
    dressAll: () => { for (const k of new Set(Object.values(KIND))) if (k < KIND.vip) bodyFor(k); },
    begin: (t) => { uTime.value = t; n = 0; c = 0; },
    push: (x, y, z, yaw, scale, tint, look, cheer, flail, seed, tilt = 0, kind = 0) => {
      if (n >= max) return;
      dummy.position.set(x, y, z); dummy.rotation.set(tilt, yaw, 0, 'YXZ'); dummy.scale.setScalar(scale); dummy.updateMatrix();
      mesh.setMatrixAt(n, dummy.matrix); tint.toArray(cloth.array, n * 3);
      pose.setXYZW(n, look, cheer, flail, seed); kinds.array[n] = kind; n += 1;
    },
    chute: (x, y, z, open, spin) => {
      if (c >= max) return;
      dummy.position.set(x, y + 0.6, z); dummy.rotation.set(0.12 * Math.sin(spin * 3), spin, 0.12 * Math.cos(spin * 2.3)); dummy.scale.set(open, 0.4 + open * 0.6, open); dummy.updateMatrix();
      chutes.setMatrixAt(c, dummy.matrix); c += 1;
    },
    end: () => {
      mesh.count = n; chutes.count = c;
      mesh.instanceMatrix.needsUpdate = true; chutes.instanceMatrix.needsUpdate = true; pose.needsUpdate = true; cloth.needsUpdate = true; kinds.needsUpdate = true;
    },
  };
};

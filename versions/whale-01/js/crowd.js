import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// One little person, 1.5 units tall, drawn up to `max` times. Heads, arms and faces move in the shader.
const PART = { body: 0, head: 1, armL: 2, armR: 3 };
const TINT = { cloth: 0, skin: 1, hair: 2, white: 3, black: 4, phone: 5, pants: 6, mouth: 7 };

const piece = (geometry, part, tint, x, y, z, { rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1 } = {}) => {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  g.deleteAttribute('uv');
  g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz)));
  const n = g.attributes.position.count;
  const kind = new Float32Array(n * 2);
  for (let i = 0; i < n; i += 1) { kind[i * 2] = part; kind[i * 2 + 1] = tint; }
  g.setAttribute('aKind', new THREE.BufferAttribute(kind, 2));
  return g;
};

const personGeometry = () => mergeGeometries([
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
]);

const PARS = `
  attribute vec2 aKind; attribute vec3 iCloth; attribute vec4 iPose; // look up, cheer, flail, seed
  uniform float uTime;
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
  if (aKind.y > 2.5) vTint = vec3(0.95);
  if (aKind.y > 3.5) vTint = vec3(0.01);
  if (aKind.y > 4.5) { vTint = vec3(0.35, 1.0, 0.62); vGlow = 1.0 - iPose.x * 0.7; }
  if (aKind.y > 5.5) vTint = iCloth * 0.18 + vec3(0.02, 0.03, 0.05);
  if (aKind.y > 6.5) vTint = vec3(0.10, 0.012, 0.015);`;

export const CLOTHS = ['#ff7a59', '#4fb0ff', '#ffd166', '#f7f3e8', '#ff5d8f', '#35c9a5', '#ff9f1c', '#8ad4ff', '#e94f37', '#c7f464'].map((c) => new THREE.Color(c));

export const createCrowd = (scene, max) => {
  const uTime = { value: 0 };
  const geometry = personGeometry();
  const cloth = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3);
  const pose = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4);
  pose.setUsage(THREE.DynamicDrawUsage); cloth.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('iCloth', cloth); geometry.setAttribute('iPose', pose);
  const patch = (shader) => {
    shader.uniforms.uTime = uTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${PARS}`)
      .replace('#include <begin_vertex>', 'mat3 lm; vec3 lp; limb(lm, lp); vec3 transformed = lm * (position - lp) + lp;');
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
  const mesh = new THREE.InstancedMesh(geometry, material, max);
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
    mesh, chutes,
    begin: (t) => { uTime.value = t; n = 0; c = 0; },
    push: (x, y, z, yaw, scale, tint, look, cheer, flail, seed, tilt = 0) => {
      if (n >= max) return;
      dummy.position.set(x, y, z); dummy.rotation.set(tilt, yaw, 0, 'YXZ'); dummy.scale.setScalar(scale); dummy.updateMatrix();
      mesh.setMatrixAt(n, dummy.matrix); tint.toArray(cloth.array, n * 3);
      pose.setXYZW(n, look, cheer, flail, seed); n += 1;
    },
    chute: (x, y, z, open, spin) => {
      if (c >= max) return;
      dummy.position.set(x, y + 0.6, z); dummy.rotation.set(0.12 * Math.sin(spin * 3), spin, 0.12 * Math.cos(spin * 2.3)); dummy.scale.set(open, 0.4 + open * 0.6, open); dummy.updateMatrix();
      chutes.setMatrixAt(c, dummy.matrix); c += 1;
    },
    end: () => {
      mesh.count = n; chutes.count = c;
      mesh.instanceMatrix.needsUpdate = true; chutes.instanceMatrix.needsUpdate = true; pose.needsUpdate = true; cloth.needsUpdate = true;
    },
  };
};

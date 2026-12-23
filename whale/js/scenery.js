import * as THREE from 'three';
import { PAL } from './palette.js';
import { R, H, makeRng } from './sim.js';
import { PLACES } from './things.js';

const NOISE = `
  float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
    return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
  float fbm(vec2 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++) { s += a * noise(p); p = p * 2.03 + 17.0; a *= 0.5; } return s; }`;

// ---------------------------------------------------------------- the candle you pull

const candleGeometry = (seed) => {
  const rng = makeRng(seed);
  const SEG = 120;
  const drips = Array.from({ length: 26 }, () => ({ a: rng() * Math.PI * 2, w: 0.05 + rng() * 0.07, len: 1.4 + rng() ** 2 * 11, out: 0.16 + rng() * 0.2 }));
  // [radius, height, how much the drips count here]
  const rows = [[0.02, -0.42, 0], [1.2, -0.4, 0], [3, -0.3, 0], [4.6, -0.2, 0], [5.6, -0.08, 0], [6.15, 0.1, 0.2], [6.5, 0.2, 0.5], [6.8, 0.16, 0.8], [7, -0.06, 1], [7.06, -0.4, 1]];
  for (let d = 0.9; d < 60; d *= 1.17) rows.push([7.06 + d * 0.012, -d, 1]);
  const pos = []; const index = [];
  rows.forEach(([r, y, k]) => {
    for (let i = 0; i <= SEG; i += 1) {
      const a = (i / SEG) * Math.PI * 2;
      let bump = 0.05 * Math.sin(a * 5 + 1) + 0.04 * Math.sin(a * 11 + 2);
      for (const d of drips) {
        const off = Math.abs(Math.atan2(Math.sin(a - d.a), Math.cos(a - d.a))) / d.w;
        if (off > 1.6) continue;
        const tip = THREE.MathUtils.smoothstep(d.len + y, 0, 0.5) + 0.55 * Math.exp(-(((d.len + y - 0.55) / 0.5) ** 2));
        bump += d.out * Math.exp(-off * off * 2) * tip;
      }
      const rr = r + bump * k; const lift = k * 0.09 * Math.sin(a * 3 + 0.6) * (y > -0.5 ? 1 : 0);
      pos.push(Math.cos(a) * rr, y + lift, Math.sin(a) * rr);
    }
  });
  for (let j = 0; j < rows.length - 1; j += 1) for (let i = 0; i < SEG; i += 1) {
    const a = j * (SEG + 1) + i; const b = a + SEG + 1;
    index.push(a, a + 1, b, a + 1, b + 1, b);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(index); g.computeVertexNormals();
  return g;
};

const createCandle = (scene) => {
  const u = { uRed: { value: 0 }, uHeat: { value: 0 }, uTime: { value: 0 }, uFlash: { value: 0 }, uLit: { value: 1 } };
  const material = new THREE.MeshPhysicalMaterial({ roughness: 0.36, clearcoat: 0.6, clearcoatRoughness: 0.3 });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u, { uGreen: { value: PAL.green }, uGreenDeep: { value: PAL.greenDeep }, uRedC: { value: PAL.red }, uRedDeep: { value: PAL.redDeep } });
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vLocal;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLocal = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vLocal; uniform float uRed, uHeat, uTime, uFlash, uLit; uniform vec3 uGreen, uGreenDeep, uRedC, uRedDeep;\n${NOISE}`)
      .replace('#include <color_fragment>', `
        float deep = smoothstep(0.0, -26.0, vLocal.y); float mid = length(vLocal.xz);
        vec3 light = mix(uGreen, uRedC, uRed); vec3 dark = mix(uGreenDeep, uRedDeep, uRed);
        float rings = fbm(vLocal.xz * 0.55 + 3.0);
        float grain = 0.5 + 0.5 * sin(mid * 7.5 + rings * 7.0);
        float rays = fbm(vec2(atan(vLocal.z, vLocal.x) * 5.0, mid * 0.35));
        float onLid = smoothstep(-0.7, -0.3, vLocal.y);
        diffuseColor.rgb = mix(light, dark, deep * 0.85) * (0.7 + 0.5 * rings);
        diffuseColor.rgb = mix(diffuseColor.rgb, dark * 1.25, onLid * (0.30 + 0.34 * grain * rays + 0.25 * smoothstep(3.0, 6.0, mid)));`)
      .replace('#include <emissivemap_fragment>', `
        float onTop = smoothstep(-0.7, -0.3, vLocal.y);
        // The flame shines through the wax: bright at the wick, a glowing collar below the lip.
        float glow = onTop * (0.035 + 0.42 * exp(-mid * 0.85)) + (1.0 - onTop) * 0.34 * exp(vLocal.y * 0.20);
        totalEmissiveRadiance += mix(light, vec3(1.0, 0.86, 0.45), 0.35 * exp(-mid * 0.9) * onTop) * glow * uLit * (0.55 + 0.9 * uHeat + uFlash);
        float melt = onTop * smoothstep(2.4, 1.0, mid);
        totalEmissiveRadiance += vec3(1.0, 0.62, 0.22) * melt * uLit * (0.10 + 0.14 * uHeat);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.14, smoothstep(3.4, 1.4, length(vLocal.xz)) * smoothstep(-0.7, -0.3, vLocal.y));');
  };
  const mesh = new THREE.Mesh(candleGeometry(5), material);
  mesh.receiveShadow = true; mesh.castShadow = false; mesh.frustumCulled = false;
  const group = new THREE.Group(); group.add(mesh); scene.add(group);

  const wick = new THREE.Mesh(new THREE.CapsuleGeometry(0.13, 1.1, 3, 8), new THREE.MeshStandardMaterial({ color: '#1a0f0a', roughness: 0.9, emissive: '#ff5a1c', emissiveIntensity: 0.25 }));
  wick.position.y = 0.2; group.add(wick);
  const flameGeo = new THREE.SphereGeometry(0.5, 16, 14);
  const fp = flameGeo.attributes.position;
  for (let i = 0; i < fp.count; i += 1) { const y = fp.getY(i) + 0.5; const k = y < 0.45 ? 1 : 1 - ((y - 0.45) / 0.55) ** 1.4 * 0.94; fp.setXYZ(i, fp.getX(i) * k, y * 2.3, fp.getZ(i) * k); }
  const flame = new THREE.Mesh(flameGeo, new THREE.ShaderMaterial({
    uniforms: u, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `uniform float uTime, uHeat; varying float vY; varying vec3 vN, vV;
      void main(){ vec3 p = position; vY = p.y / 2.3; float k = vY * vY;
        p.x += k * (sin(uTime * 7.0) * 0.10 + sin(uTime * 17.0) * 0.05); p.z += k * cos(uTime * 8.3) * 0.09;
        vec4 mv = modelViewMatrix * vec4(p, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform float uHeat, uRed; varying float vY; varying vec3 vN, vV;
      void main(){ float f = pow(max(abs(dot(vN, vV)), 0.0), 1.3);
        vec3 c = mix(vec3(1.0, 0.75, 0.32), vec3(1.0, 0.36, 0.08), smoothstep(0.2, 1.0, vY));
        c = mix(c, vec3(0.25, 0.45, 1.0), smoothstep(0.16, 0.0, vY) * 0.8);
        gl_FragColor = vec4(c * f * (1.5 + 0.8 * uHeat), 1.0); }`,
  }));
  flame.position.y = 0.85; group.add(flame);
  const lamp = new THREE.PointLight('#ffb765', 30, 30, 1.5); lamp.position.y = 4.4; group.add(lamp);

  let lit = 1;
  return {
    group, u,
    update: (dt, t, { top, red, heat, out = false }) => {
      lit += ((out ? 0 : 1) - lit) * (1 - Math.exp(-dt * (out ? 9 : 4)));
      u.uTime.value = t; u.uLit.value = lit; u.uRed.value += (red - u.uRed.value) * (1 - Math.exp(-dt * 9)); u.uHeat.value = heat; u.uFlash.value *= Math.exp(-dt * 4);
      group.position.y = top + 0.36; // the wax pool is a little lower than the lip
      const s = 1 + 0.35 * heat + 0.07 * Math.sin(t * 19); flame.scale.set(s * lit, s * (1 + 0.1 * Math.sin(t * 27)) * lit, s * lit);
      lamp.intensity = lit * (26 + 20 * heat) * (1 + 0.08 * Math.sin(t * 23) + 0.05 * Math.sin(t * 41));
      lamp.color.setRGB(1, 0.62 - 0.25 * u.uRed.value, 0.32 - 0.12 * u.uRed.value);
    },
  };
};

// ---------------------------------------------------------------- far below: molten wax and all the other candles

const createSea = (scene) => {
  const u = { uTime: { value: 0 }, uHit: { value: 9 }, uGlow: { value: 0 }, uRed: { value: 0 } };
  const mesh = new THREE.Mesh(new THREE.CircleGeometry(230, 64), new THREE.ShaderMaterial({
    uniforms: u,
    vertexShader: 'varying vec2 vP; varying float vD; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vP = w.xz; vec4 mv = viewMatrix * w; vD = -mv.z; gl_Position = projectionMatrix * mv; }',
    fragmentShader: `uniform float uTime, uHit, uGlow, uRed; varying vec2 vP; varying float vD; ${NOISE}
      void main(){
        vec2 p = vP * 0.055; float t = uTime * 0.05;
        vec2 w = vec2(fbm(p + t), fbm(p * 1.1 - t + 9.0));
        float n = fbm(p * 1.6 + w * 2.4);
        float vein = pow(1.0 - abs(n - 0.5) * 2.0, 13.0);
        float fine = pow(1.0 - abs(fbm(p * 5.0 + w * 3.0) - 0.5) * 2.0, 12.0);
        vec3 c = mix(vec3(0.012, 0.002, 0.007), vec3(0.075, 0.005, 0.014), smoothstep(0.3, 0.75, n));
        c += vec3(1.5, 0.10, 0.04) * pow(vein, 1.7) * 0.55 + vec3(0.9, 0.08, 0.04) * fine * 0.07;
        float d = length(vP);
        c += mix(vec3(0.02, 0.42, 0.17), vec3(0.62, 0.03, 0.03), uRed) * exp(-max(d - ${R}.0, 0.0) * 0.26) * (0.22 + 0.6 * uGlow);
        float ring = exp(-pow((d - 7.0 - uHit * 34.0) / (0.7 + uHit * 1.4), 2.0)) * exp(-uHit * 1.7) * (0.6 + 0.8 * fine + 0.5 * n);
        c += vec3(2.4, 0.30, 0.08) * ring;
        c = mix(c, vec3(0.006, 0.030, 0.036), smoothstep(26.0, 110.0, d));
        gl_FragColor = vec4(c, 1.0);
      }`,
  }));
  mesh.rotation.x = -Math.PI / 2; mesh.renderOrder = -2;
  scene.add(mesh);
  return u;
};

const createOthers = (scene) => {
  const N = 90; const rng = makeRng(77);
  const geo = new THREE.CylinderGeometry(1, 1.03, 1, 20, 1); geo.translate(0, -0.5, 0);
  const wax = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ roughness: 0.5 }), N);
  const glow = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uTime: { value: 0 } },
    vertexShader: `uniform float uTime; varying vec2 vQ; varying float vS; varying vec3 vC;
      void main(){ vQ = uv * 2.0 - 1.0; vec4 c = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0); float s = length(instanceMatrix[0].xyz);
        vS = fract(instanceMatrix[3].x * 0.37); vC = instanceColor; c.xy += position.xy * s * (1.0 + 0.06 * sin(uTime * 9.0 + vS * 40.0)); gl_Position = projectionMatrix * c; }`,
    fragmentShader: `varying vec2 vQ; varying vec3 vC; void main(){ float d = length(vQ); if (d > 1.0) discard;
      float core = exp(-d * d * 60.0); gl_FragColor = vec4(vec3(1.0, 0.62, 0.25) * core * 3.4 + vC * pow(1.0 - d, 3.0) * 0.30, 1.0); }`,
  }), N);
  const m = new THREE.Matrix4(); const q = new THREE.Quaternion(); const c = new THREE.Color();
  for (let i = 0; i < N; i += 1) {
    let x; let z; let d;
    do { x = (rng() - 0.5) * 190; z = -95 + rng() * 135; d = Math.hypot(x, z); } while (d < 17 || Object.values(PLACES).some(([px, pz, r]) => Math.hypot(px - x, pz - z) < r + 3));
    const r = 1.6 + rng() * 2.6; const h = (2 + rng() ** 1.6 * 24) * (z > 4 ? 0.45 : 1); const red = rng() < 0.55;
    wax.setMatrixAt(i, m.compose(new THREE.Vector3(x, h, z), q, new THREE.Vector3(r, h + 1, r)));
    wax.setColorAt(i, c.copy(red ? PAL.red : PAL.green).multiplyScalar(0.24));
    glow.setMatrixAt(i, m.compose(new THREE.Vector3(x, h + 1, z), q, new THREE.Vector3(r * 3.6, r * 3.6, 1)));
    glow.setColorAt(i, c.copy(red ? PAL.seaHot : PAL.greenGlow).multiplyScalar(0.7));
  }
  wax.frustumCulled = false; glow.frustumCulled = false; glow.renderOrder = 2;
  scene.add(wax, glow);
  return glow.material.uniforms.uTime;
};

// Thin clouds between you and the ground. The candle punches through them, which is what makes it feel high.
const createClouds = (scene) => {
  const u = { uTime: { value: 0 } };
  const layers = [[9, 0.30, 1], [20, 0.26, 2], [31, 0.22, 3]].map(([y, a, k]) => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(260, 200), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { ...u, uA: { value: a }, uK: { value: k } },
      vertexShader: 'varying vec2 vP; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vP = w.xz; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: `uniform float uTime, uA, uK; varying vec2 vP; ${NOISE}
        void main(){ float d = length(vP);
          float n = fbm(vP * (0.035 + 0.006 * uK) + vec2(uTime * 0.03 * uK, uK * 7.0)); float a = smoothstep(0.42, 0.78, n) * uA * smoothstep(8.5, 19.0, d) * smoothstep(110.0, 60.0, d);
          gl_FragColor = vec4(mix(vec3(0.03, 0.09, 0.11), vec3(0.13, 0.24, 0.27), n), a); }`,
    }));
    mesh.rotation.x = -Math.PI / 2; mesh.position.y = y; mesh.renderOrder = 3 + k; scene.add(mesh);
    return mesh;
  });
  return { u, layers };
};

// ---------------------------------------------------------------- money that flies up to you

const createMoney = (scene) => {
  const N = 260;
  const bill = new THREE.InstancedMesh(new THREE.BoxGeometry(0.62, 0.02, 0.3), new THREE.MeshStandardMaterial({ roughness: 0.6, color: '#7fe0a0', emissive: '#1c8a4a', emissiveIntensity: 0.7 }), N);
  const coin = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.27, 0.27, 0.07, 16), new THREE.MeshStandardMaterial({ roughness: 0.25, metalness: 0.4, color: '#ffc53d', emissive: '#b86a00', emissiveIntensity: 0.8 }), N);
  for (const m of [bill, coin]) { m.frustumCulled = false; m.count = N; scene.add(m); }
  const list = Array.from({ length: N * 2 }, () => ({ life: -1, p: new THREE.Vector3(), v: new THREE.Vector3(), spin: 0 }));
  const o = new THREE.Object3D(); const to = new THREE.Vector3(); let next = 0;
  return {
    burst: (x, y, z, k) => {
      for (let i = 0; i < k; i += 1) {
        const c = list[next]; next = (next + 1) % list.length;
        const a = Math.random() * 7; const s = 3 + Math.random() * 6;
        c.life = 0; c.p.set(x, y + 0.4, z); c.v.set(Math.cos(a) * s, 9 + Math.random() * 10, Math.sin(a) * s); c.spin = Math.random() * 9;
      }
    },
    update: (dt, mouth) => {
      list.forEach((c, i) => {
        const mesh = i % 2 ? bill : coin;
        if (c.life < 0) o.scale.setScalar(0);
        else {
          c.life += dt;
          const pull = Math.min(1, Math.max(0, (c.life - 0.35) / 0.9));
          c.v.y -= 16 * dt * (1 - pull);
          to.copy(mouth).sub(c.p); const far = to.length();
          c.v.lerp(to.multiplyScalar((34 + 70 * pull) / Math.max(far, 0.1)), 1 - Math.exp(-dt * 7 * pull));
          c.p.addScaledVector(c.v, dt);
          if (far < 4 || c.life > 4) c.life = -1;
          o.position.copy(c.p); o.rotation.set(c.life * 7 + c.spin, c.spin, c.life * 5); o.scale.setScalar(Math.min(1, far / 9));
        }
        o.updateMatrix(); mesh.setMatrixAt(i >> 1, o.matrix);
      });
      bill.instanceMatrix.needsUpdate = true; coin.instanceMatrix.needsUpdate = true;
    },
  };
};

export const createScenery = (stage) => {
  const { scene } = stage;
  scene.background = new THREE.Color('#031417');
  const hemi = new THREE.HemisphereLight('#a9e6e6', '#7a1426', 0.75); scene.add(hemi); let dim = 1;
  const moon = new THREE.DirectionalLight('#dff3ff', 2.1);
  moon.castShadow = true; moon.shadow.mapSize.set(1536, 1536); moon.shadow.bias = -0.0006; moon.shadow.normalBias = 0.03;
  Object.assign(moon.shadow.camera, { left: -10, right: 10, top: 10, bottom: -10, near: 1, far: 60 });
  scene.add(moon, moon.target);
  const sea = createSea(scene); const others = createOthers(scene); const clouds = createClouds(scene);
  const candle = createCandle(scene); const money = createMoney(scene);
  return {
    candle, money, moon,
    hitSea: () => { sea.uHit.value = 0; },
    update: (dt, t, info) => {
      const day = info.out ? 0.16 : 1; dim += (day - dim) * (1 - Math.exp(-dt * 6)); hemi.intensity = 0.75 * dim; moon.intensity = 2.1 * dim;
      sea.uTime.value = t; sea.uHit.value += dt; sea.uRed.value += (info.red - sea.uRed.value) * Math.min(1, dt * 9); sea.uGlow.value = Math.max(0, 0.6 - info.top / H); others.value = t; clouds.u.uTime.value = t;
      candle.update(dt, t, info);
      moon.position.set(-9, info.top + 24, 9); moon.target.position.set(0, info.top, 0);
    },
  };
};

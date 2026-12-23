import * as THREE from 'three';
import { loadModel as fetchModel } from './models.js';
import { PAL } from './palette.js';

// The crypto whale. One skinless mesh bent by a travelling wave in the vertex shader.
// Attributes baked by tools/build_whale.py: aRig (wave anchor x, fin weight, part id, sway),
// aMat (roughness, metalness), aPaint (height over the belly line, height over the mouth line).

const DURATION = 5.2;
const TRAIL = 420;
const SCALE = 0.93; // 25 units from snout to flukes: the largest that keeps the hat in frame

const BEND = `
  attribute vec4 aRig;
  uniform float uPhase, uAmp, uFlap, uSway, uLid, uTime;
  uniform vec2 uHat;
  uniform vec3 uEye, uEyeSide, uFinRoot, uPendant, uHatAt, uHatUp;
  varying float vBend;
  mat2 turn(float a){ float c = cos(a), s = sin(a); return mat2(c, s, -s, c); }
  vec3 spin(vec3 v, vec3 k, float a){
    float c = cos(a), s = sin(a);
    return v * c + cross(k, v) * s + k * dot(k, v) * (1.0 - c);
  }
  void bendWhale(inout vec3 p, inout vec3 n){
    float part = aRig.z;
    if (part > 3.5 && part < 4.5) {
      vec3 m = vec3(1.0, 1.0, p.z < 0.0 ? -1.0 : 1.0);
      float a = uLid * m.z * (p.z > 0.0 ? 1.0 : 0.25);
      p = uEye * m + spin(p - uEye * m, uEyeSide * m, a);
      n = spin(n, uEyeSide * m, a);
    }
    if (part > 5.5) {
      p += uHatUp * uHat.x;
      p.xy = uHatAt.xy + turn(uHat.y) * (p.xy - uHatAt.xy);
      n.xy = turn(uHat.y) * n.xy;
    }
    if (aRig.w > 0.0) {
      p.xy = uPendant.xy + turn(uSway) * (p.xy - uPendant.xy);
      n.xy = turn(uSway) * n.xy;
    }
    float w = abs(aRig.y);
    if (w > 0.001) {
      float s = sign(aRig.y);
      float a = uFlap * w * sin(uTime * 1.9 - w * 1.5) - 0.12 * w;
      vec2 r = vec2(uFinRoot.y, uFinRoot.z * s);
      p.yz = r + turn(-a * s) * (p.yz - r);
      n.yz = turn(-a * s) * n.yz;
    }
    // Wave runs head to tail; its height grows with the square of the distance from the head.
    float ax = aRig.x, k = 0.2, g = max(8.0 - ax, 0.0) / 21.0;
    float env = uAmp * (0.07 + g * g), denv = uAmp * -2.0 * g / 21.0;
    float ph = uPhase + k * ax;
    vBend = atan(denv * sin(ph) + env * k * cos(ph));
    vec2 c = vec2(ax, 0.35);
    p.xy = c + vec2(0.0, env * sin(ph)) + turn(vBend) * (p.xy - c);
    n.xy = turn(vBend) * n.xy;
  }`;

const SKIN_PARS = `
  uniform float uMist, uGone;
  uniform vec3 uHaze, uEye, uGaze, uTeal, uTealLight, uCream, uIris, uRim, uBounce;
  uniform mat3 normalMatrix;
  varying float vBend; varying vec3 vRest, vWN; varying vec4 vCol; varying vec4 vInfo; varying vec2 vPaint;
  float hash3(vec3 p){ p = fract(p * 0.3183 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float noise3(vec3 x){
    vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash3(i), hash3(i + vec3(1,0,0)), f.x), mix(hash3(i + vec3(0,1,0)), hash3(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(hash3(i + vec3(0,0,1)), hash3(i + vec3(1,0,1)), f.x), mix(hash3(i + vec3(0,1,1)), hash3(i + vec3(1,1,1)), f.x), f.y), f.z);
  }
  float grooveH(float a){ return smoothstep(0.0, 0.42, abs(sin(a))); }
  float gAO, gGroove; vec3 gBump;`;

const SKIN_COLOR = `
  float part = vInfo.x;
  gAO = vCol.a; gGroove = 0.0; gBump = vec3(0.0);
  vec3 tint = vCol.rgb;
  if (part < 0.5) {
    float n = noise3(vRest * 0.9), n2 = noise3(vRest * 3.1);
    float edge = vPaint.x + (n - 0.5) * 0.5 * smoothstep(5.6, 3.6, vRest.x);
    float aa = max(fwidth(edge), 0.02) * 1.2;
    float back = smoothstep(-aa, aa, edge);
    vec3 top = mix(uTealLight, uTeal, smoothstep(-0.2, 2.6, vPaint.x + (n - 0.5) * 1.4));
    // Freckles, denser near the belly line, like a hand-sprayed toy.
    vec3 q = vRest * 1.55; vec3 ip = floor(q); float r = hash3(ip + 3.7);
    float dotR = 0.12 + 0.24 * hash3(ip + 9.1);
    float freckle = smoothstep(dotR, dotR - 0.12, length(fract(q) - 0.5)) * step(0.6, r) * smoothstep(3.4, 0.6, vPaint.x);
    top = mix(top, uTealLight * 1.9, freckle * 0.55);
    vec3 low = uCream * mix(vec3(1.0, 0.9, 0.8), vec3(1.0), smoothstep(-2.6, -0.2, vPaint.x));
    // Throat grooves: fine pleats that run from the chin to behind the fins.
    float b = -(vRest.y - 0.2), rr = max(vRest.z * vRest.z + b * b, 0.05);
    float phi = atan(vRest.z, b + 1e-5), a = phi * 21.0 + 1.5708;
    float mask = smoothstep(-0.25, -0.75, edge) * smoothstep(-4.6, -1.0, vRest.x) * smoothstep(12.3, 11.0, vRest.x)
      * (1.0 - smoothstep(0.02, 0.3, vInfo.w));
    mask *= 1.0 - smoothstep(0.5, 1.4, fwidth(a));
    gGroove = (1.0 - grooveH(a)) * mask;
    float slope = (grooveH(a + 0.06) - grooveH(a - 0.06)) / 0.12 * 21.0;
    gBump = -vec3(0.0, vRest.z, b) / rr * slope * 0.085 * mask;
    low = mix(low, vec3(0.62, 0.34, 0.27), gGroove * 0.75);
    tint = mix(low, top, back);
    // The smirk.
    float on = smoothstep(4.55, 5.0, vRest.x);
    float lip = smoothstep(0.19, 0.07, abs(vPaint.y)) * on;
    tint = mix(tint, vec3(0.012, 0.02, 0.028), lip * 0.93);
    // A faint blush under the eye.
    float blush = exp(-dot(vRest.xy - vec2(4.5, 0.95), vRest.xy - vec2(4.5, 0.95)) * 1.6);
    tint = mix(tint, vec3(0.55, 0.16, 0.13), blush * 0.0);
    tint *= 0.93 + 0.14 * n2;
  } else if (part > 2.5 && part < 3.5) {
    vec3 m = vec3(1.0, 1.0, vRest.z < 0.0 ? -1.0 : 1.0);
    vec3 d = vRest - uEye * m; d /= max(length(d), 1e-5);
    float ang = acos(clamp(dot(d, normalize(uGaze * m)), -1.0, 1.0));
    float w = max(fwidth(ang), 0.01);
    vec3 iris = uIris * mix(0.45, 1.25, smoothstep(0.2, 0.5, ang));
    iris *= 1.0 - 0.8 * smoothstep(0.47, 0.56, ang);
    tint = mix(iris, uCream, smoothstep(0.56 - w, 0.56 + w, ang));
    tint = mix(vec3(0.004), tint, smoothstep(0.27 - w, 0.27 + w, ang));
    gAO = mix(0.45, 1.0, smoothstep(0.35, -0.35, vRest.y - uEye.y));
  } else if (part > 3.5 && part < 4.5) {
    tint = mix(uTealLight, uTeal, 0.45);
  }
  diffuseColor.rgb = tint;`;

const buildSkin = (uniforms) => {
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.4, metalness: 0, envMapIntensity: 0.8 });
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>
        ${BEND}
        attribute vec4 aCol; attribute vec2 aMat, aPaint;
        varying vec3 vRest, vWN; varying vec4 vCol; varying vec4 vInfo; varying vec2 vPaint;`)
      .replace('#include <beginnormal_vertex>', `
        vec3 wp = position, objectNormal = normal;
        bendWhale(wp, objectNormal);
        vRest = position; vCol = aCol; vPaint = aPaint;
        vInfo = vec4(aRig.z, aMat, abs(aRig.y));
        vWN = mat3(modelMatrix) * objectNormal;`)
      .replace('#include <begin_vertex>', 'vec3 transformed = wp;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\n${SKIN_PARS}`)
      .replace('#include <clipping_planes_fragment>', `
        if (uGone > 0.0 && fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) < uGone) discard;`)
      .replace('#include <color_fragment>', SKIN_COLOR)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(vInfo.y, 0.28, 0.6 * vInfo.z) + gGroove * 0.25;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vInfo.z;')
      .replace('#include <normal_fragment_maps>', `
        { vec3 bp = gBump; float c = cos(vBend), si = sin(vBend);
          bp.xy = vec2(c * bp.x - si * bp.y, si * bp.x + c * bp.y);
          bp = normalMatrix * bp;
          normal = normalize(normal + bp - normal * dot(bp, normal)); }`)
      .replace('#include <aomap_fragment>', `
        reflectedLight.indirectDiffuse *= gAO;
        reflectedLight.directDiffuse *= mix(1.0, gAO, 0.55);
        // Vinyl, not chrome: skin and felt reflect less, tinted by their own colour.
        reflectedLight.indirectSpecular *= mix(gAO, 1.0, 0.25) * mix(0.35 + 0.8 * normalize(tint + 0.02), vec3(0.95), metalnessFactor);
        reflectedLight.directSpecular *= smoothstep(0.1, 0.6, gAO) * mix(0.5, 0.4, metalnessFactor);`)
      .replace('#include <opaque_fragment>', `
        { vec3 wn = vWN / max(length(vWN), 1e-5); float ndv = saturate(dot(normal, normalize(vViewPosition)));
          float f = pow(max(1.0 - ndv, 1e-4), 3.0);
          outgoingLight += uRim * f * smoothstep(-0.25, 0.8, wn.y) * gAO * (1.0 - 0.6 * metalnessFactor);
          // Gold keeps its own colour even where it mirrors the red sea.
          outgoingLight += diffuseColor.rgb * metalnessFactor * gAO * (0.05 + 0.16 * f + 0.1 * saturate(wn.y + 0.3));
          outgoingLight += diffuseColor.rgb * uBounce * pow(max(0.5 - 0.5 * wn.y, 1e-4), 2.0) * gAO; }
        #include <opaque_fragment>`)
      .replace('#include <fog_fragment>', `#include <fog_fragment>
        #ifdef USE_FOG
          gl_FragColor.rgb = mix(gl_FragColor.rgb, uHaze, uMist);
        #endif
        gl_FragColor.rgb = clamp(gl_FragColor.rgb, 0.0, 40.0);`);
  };
  mat.customProgramCacheKey = () => 'whale-skin';
  return mat;
};

const buildGlass = (uniforms) => new THREE.ShaderMaterial({
  uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  vertexShader: `${BEND}
    varying vec3 vN, vV, vL; uniform vec3 uEyeOut, uEyeUp;
    void main(){
      vec3 p = position, n = normal; vec3 d = position - uEye;
      vL = vec3(dot(d, uEyeSide), dot(d, uEyeUp), dot(d, uEyeOut));
      bendWhale(p, n);
      vec4 mv = modelViewMatrix * vec4(p, 1.0);
      vN = normalize(normalMatrix * n); vV = normalize(-mv.xyz);
      gl_Position = projectionMatrix * mv;
    }`,
  fragmentShader: `varying vec3 vN, vV, vL; uniform float uMist, uGone, uGlint;
    void main(){
      float f = pow(max(1.0 - abs(dot(normalize(vN), normalize(vV))), 1e-4), 3.0);
      float d = vL.x * 0.8 + vL.y * 0.6;
      float band = smoothstep(0.16, 0.1, abs(d - 0.45)) + 0.6 * smoothstep(0.07, 0.03, abs(d - 0.76));
      float sweep = smoothstep(0.5, 0.0, abs(d - uGlint));
      vec3 c = vec3(0.75, 0.95, 1.0) * (f * 0.5 + 0.05 + band * 0.2) + vec3(1.0, 0.85, 0.6) * sweep * 1.6;
      gl_FragColor = vec4(clamp(c * (1.0 - uMist) * (1.0 - uGone), 0.0, 40.0), 1.0);
    }`,
});

// Glitter, bubbles and the blowhole spout share one instanced quad pool. Motion is evaluated in the
// vertex shader from the birth state, so a particle costs nothing on the CPU after it is written.
const buildTrail = (uniforms) => {
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  const data = new Float32Array(TRAIL * 12).fill(-99);
  const buf = new THREE.InstancedInterleavedBuffer(data, 12);
  buf.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('iA', new THREE.InterleavedBufferAttribute(buf, 4, 0));
  geo.setAttribute('iB', new THREE.InterleavedBufferAttribute(buf, 4, 4));
  geo.setAttribute('iC', new THREE.InterleavedBufferAttribute(buf, 4, 8));
  geo.instanceCount = TRAIL;
  const mat = new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `
      attribute vec4 iA, iB, iC; // pos birth | vel life | size gravity kind seed
      uniform float uTime; varying vec2 vP; varying vec4 vI;
      void main(){
        float age = uTime - iA.w, k = age / iB.w;
        if (age < 0.0 || k >= 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
        float drag = 1.1, e = (1.0 - exp(-drag * age)) / drag;
        vec3 p = iA.xyz + iB.xyz * e + vec3(0.0, iC.y * (age - e) / drag, 0.0);
        p += 0.35 * vec3(sin(age * 1.7 + iC.w * 40.0), cos(age * 1.3 + iC.w * 31.0), 0.0) * k;
        vec4 mv = viewMatrix * vec4(p, 1.0);
        float grow = smoothstep(0.0, 0.08, k) * (1.0 - smoothstep(0.55, 1.0, k));
        mv.xy += position.xy * iC.x * grow;
        vP = position.xy; vI = vec4(k, iC.z, iC.w, age);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      varying vec2 vP; varying vec4 vI; uniform float uMist; uniform vec3 uGold, uFoam, uWax;
      void main(){
        float r = length(vP); if (r > 1.0) discard;
        vec3 c;
        if (vI.y < 0.5) {
          float tw = 0.45 + 0.55 * sin(vI.w * (7.0 + 9.0 * vI.z) + vI.z * 50.0);
          vec2 a = abs(vP);
          float star = max(0.0, 1.0 - a.x * 1.0 - a.y * 12.0) + max(0.0, 1.0 - a.y * 1.0 - a.x * 12.0);
          c = mix(uGold, vec3(1.0, 0.92, 0.75), 0.35) * (star * 2.2 + exp(-r * r * 26.0) * 3.0) * tw * tw;
        } else if (vI.y > 1.5) {
          // Molten wax: a red bead with a hot rim and one highlight.
          float hi = exp(-dot(vP - vec2(-0.3, 0.35), vP - vec2(-0.3, 0.35)) * 22.0);
          c = uWax * (0.5 + 0.5 * smoothstep(0.3, 0.85, r)) * smoothstep(1.0, 0.84, r) + vec3(1.0, 0.5, 0.2) * hi * 0.7;
        } else {
          float rim = smoothstep(0.72, 0.93, r) * smoothstep(1.0, 0.95, r);
          float hi = exp(-dot(vP - vec2(-0.38, 0.42), vP - vec2(-0.38, 0.42)) * 38.0);
          c = uFoam * (rim * 0.75 + hi * 1.6 + 0.045);
        }
        gl_FragColor = vec4(clamp(c * (1.0 - uMist), 0.0, 40.0), 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 12;
  let head = 0;
  return {
    mesh,
    emit: (t, x, y, z, vx, vy, vz, life, size, gravity, kind, seed) => {
      const o = head * 12;
      data[o] = x; data[o + 1] = y; data[o + 2] = z; data[o + 3] = t;
      data[o + 4] = vx; data[o + 5] = vy; data[o + 6] = vz; data[o + 7] = life;
      data[o + 8] = size; data[o + 9] = gravity; data[o + 10] = kind; data[o + 11] = seed;
      buf.addUpdateRange(o, 12);
      buf.needsUpdate = true;
      head = (head + 1) % TRAIL;
    },
  };
};

export const createWhale = async (stage) => {
  const gltf = await fetchModel('whale');
  const rig = gltf.scene.userData;
  const v3 = (a) => new THREE.Vector3(...a);

  const uTime = { value: 0 };
  const uMist = { value: 1 };
  const uniforms = {
    uTime, uMist,
    uGone: { value: 1 }, uPhase: { value: 0 }, uAmp: { value: 2.3 }, uFlap: { value: 0.42 },
    uSway: { value: 0 }, uLid: { value: 0 }, uHat: { value: new THREE.Vector2() },
    uEye: { value: v3(rig.eye) }, uEyeSide: { value: v3(rig.eyeSide) }, uEyeOut: { value: v3(rig.eyeOut) },
    uEyeUp: { value: v3(rig.eyeUp) }, uFinRoot: { value: v3(rig.fin) }, uPendant: { value: v3(rig.pendant) },
    uHatAt: { value: v3(rig.hat) }, uHatUp: { value: v3(rig.hatUp) },
    uHaze: { value: PAL.horizon.clone().multiplyScalar(0.62) },
    uGaze: { value: v3(rig.eyeOut) }, uGlint: { value: -3 },
    uTeal: { value: new THREE.Color('#014257') }, uTealLight: { value: new THREE.Color('#0a8794') },
    uCream: { value: PAL.cream.clone().multiplyScalar(0.72) }, uIris: { value: PAL.gold },
    uRim: { value: PAL.moon.clone().multiplyScalar(0.5) },
    uBounce: { value: PAL.seaHot.clone().multiplyScalar(0.32) },
  };

  const group = new THREE.Group();
  const flip = new THREE.Group();
  group.add(flip);
  const adopt = (name, material) => {
    const g = gltf.scene.getObjectByName(name).geometry;
    [['color', 'aCol'], ['_rig', 'aRig'], ['_mat', 'aMat'], ['_paint', 'aPaint']].forEach(([from, to]) => {
      g.setAttribute(to, g.getAttribute(from));
      g.deleteAttribute(from);
    });
    const m = new THREE.Mesh(g, material);
    m.frustumCulled = false;
    flip.add(m);
    return m;
  };
  adopt('whale', buildSkin(uniforms));
  adopt('monocle_glass', buildGlass(uniforms)).renderOrder = 11;
  const trail = buildTrail({ uTime, uMist: { value: 0 }, uGold: { value: PAL.gold }, uFoam: { value: new THREE.Color('#9fe6e4') }, uWax: { value: PAL.seaHot } });
  group.visible = false;
  trail.mesh.visible = false;
  stage.scene.add(group, trail.mesh);

  // Upload buffers and compile now, so the entrance does not hitch.
  group.visible = trail.mesh.visible = true;
  stage.renderer.compile?.(stage.scene, stage.camera);
  group.visible = trail.mesh.visible = false;

  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const span = (a, b) => a + (b - a) * rnd();
  const sm = (a, b, x) => { const k = Math.min(1, Math.max(0, (x - a) / (b - a))); return k * k * (3 - 2 * k); };

  const from = new THREE.Vector3();
  const look = new THREE.Vector3();
  const mid = new THREE.Vector3(); // the star pose, seen from the camera: right, up, depth
  const far = new THREE.Vector3();
  const camFrom = new THREE.Vector3();
  const p = new THREE.Vector3();
  const eyeW = new THREE.Vector3();
  const inv = new THREE.Matrix4();
  let active = false;
  let started = false;
  let dir = 1;
  let angle = 0.59;
  let age = 0;
  let owed = 0;
  let splashOwed = 0;
  let spouted = false;
  let quietAt = 0;
  let seaY = null;  // uniform of the real sea, if there is one
  let sink = 30;
  let tall = false;
  let wet = false;

  // Frames the pass for this lens. He keeps to the free side of the picture, right of the hero.
  const compose = (cam) => {
    cam.getWorldDirection(look);
    angle = Math.atan2(look.x, -look.z);
    camFrom.copy(cam.position);
    tall = cam.aspect < 0.8;
    const slope = look.y / Math.max(Math.hypot(look.x, look.z), 0.2);
    const tv = Math.tan(THREE.MathUtils.degToRad(cam.fov / 2));
    const th = tv * cam.aspect;
    // Hero as main.js hands him over: 12 behind and 4.5 below the point he asks for.
    const hx = from.x - 12 - cam.position.x;
    const hz = -cam.position.z;
    const ahead = hx * Math.sin(angle) - hz * Math.cos(angle);
    const hero = (hx * Math.cos(angle) + hz * Math.sin(angle)) / Math.max(ahead, 1);
    // A buyer has his face on the far side of the picture: a little further off, so it stays inside.
    const buys = dir > 0;
    const deep = tall ? (buys ? 63 : 56) : (buys ? 44 : 40) * Math.min(1.5, Math.max(1, 0.56 / th));
    mid.set(hero * deep + (tall ? (buys ? 15.3 : 16.2) : (buys ? 19 : 20)), deep * (slope + (tall ? 0.33 : 0.31) * tv), deep);
    const back = tall ? 92 : 57;
    far.set((tall ? 0.62 : 0.86) * th * back, back * (slope + (tall ? 0.5 : 0.6) * tv), back);
    if (!seaY) seaY = stage.scene.children.find((m) => m.material?.uniforms?.uSeaY)?.material.uniforms.uSeaY || null;
    sink = cam.position.y + mid.y - seaLevel() + 17;
  };
  const seaLevel = () => (seaY ? seaY.value : from.y - 16);

  const swim = ({ x, y, dir: d = 1 }) => {
    from.set(x, y, 0);
    dir = d < 0 ? -1 : 1;
    age = 0; owed = 0; spouted = false; started = false; wet = false; active = true;
    flip.scale.set(dir * SCALE, SCALE, SCALE);
  };

  // Model-space point (at rest) to world, with the same wave as the shader. Good enough for emitters.
  const toWorld = (x, y, z) => {
    const g = Math.max(8 - x, 0) / 21;
    p.set(x, y + uniforms.uAmp.value * (0.07 + g * g) * Math.sin(uniforms.uPhase.value + 0.2 * x), z);
    return flip.localToWorld(p);
  };

  const spout = () => {
    toWorld(...rig.blowhole);
    const { x, y, z } = p;
    for (let i = 0; i < 130; i++) {
      const a = rnd() * 6.283;
      const r = rnd() * 2.6;
      const up = span(9, 19);
      trail.emit(uTime.value + rnd() * 0.45, x, y, z, Math.cos(a) * r + dir * 5, up, Math.sin(a) * r,
        span(1.1, 2.1), span(0.16, 0.5), -15, rnd() < 0.88 ? 0 : 1, rnd());
    }
  };

  const spray = (n, x, y, z, up) => {
    for (let i = 0; i < n; i++) {
      const a = rnd() * 6.283;
      const r = span(1, 3.4);
      const v = span(2, 9);
      trail.emit(uTime.value + rnd() * 0.12, x + Math.cos(a) * r, y + 0.2, z + Math.sin(a) * r, Math.cos(a) * v, span(0.35, 1) * up, Math.sin(a) * v,
        span(1, 1.9), span(0.12, 0.46), -26, 2, rnd());
    }
  };

  // Wax sprays up wherever his body cuts the surface, most when the snout or the flukes hit it.
  const wade = (dt) => {
    const level = seaLevel();
    let hit = false;
    toWorld(12, 0, 0);
    let { x, y, z } = p;
    for (let k = 9; k > -14 && !hit; k -= 3) {
      toWorld(k, 0, 0);
      if ((y - level) * (p.y - level) < 0) {
        const m = (level - y) / (p.y - y);
        x += (p.x - x) * m; z += (p.z - z) * m;
        hit = true;
      } else { x = p.x; y = p.y; z = p.z; }
    }
    if (hit !== wet) spray(90, x, level, z, 32);
    wet = hit;
    if (!hit) return;
    splashOwed += dt * 80;
    while (splashOwed > 1) { splashOwed -= 1; spray(1, x, level, z, 18); }
  };

  const update = (dt, t, camera) => {
    uTime.value += dt;
    if (!active) {
      if (trail.mesh.visible && uTime.value > quietAt) trail.mesh.visible = false;
      return;
    }
    const cam = camera || stage.camera;
    if (!started) { started = true; compose(cam); }
    age += dt;
    const u = age / DURATION;
    if (u >= 1) {
      active = false;
      group.visible = false;
      quietAt = uTime.value + 3;
      return;
    }
    group.visible = trail.mesh.visible = true;

    // s runs from under the sea (-1) over the star pose (0) to the misty distance near the moon (+1),
    // slow in the middle. A buyer breaches and leaves for the moon, a seller comes from there and dives.
    // He rides along with the camera, so a pass takes the same time at any tempo.
    const v = u * 2 - 1;
    const s = dir * v * (0.62 + 0.38 * v * v);
    const near = 1 - v * v;
    const q = Math.max(-s, 0);
    const out = Math.max(s, 0) ** 1.6;
    const right = mid.x + (far.x - mid.x - 3) * out + 3 * s + (dir > 0 ? 3 * sm(0, 0.25, q) : 0); // room for the buyer's tail as he levels out
    const deep = mid.z + (far.z - mid.z) * out;
    const up = mid.y + (far.y - mid.y) * out + 1.4 * sm(0, 0.25, q) - sink * q * q + Math.sin(age * 1.4) * 0.3;
    const ca = Math.cos(angle); const sa = Math.sin(angle);
    group.position.set(
      cam.position.x + right * ca + deep * sa,
      camFrom.y + (cam.position.y - camFrom.y) * 0.8 + up,
      camFrom.z + right * sa - deep * ca,
    );
    // Yaw is relative to the line of sight: he shows us his face, and turns away only to leave.
    const face = tall ? 0.85 : 0.5;
    // While he stands upright in the sea a full turn would show us only his belly.
    const facing = dir > 0 ? face + 0.2 - (tall ? 1.6 : 1.0) * sm(0.2, 0.9, s) - (tall ? 0.85 : 0.6) * sm(0.22, 0.6, q) : face + 0.22 * out;
    const tip = 1.35 * sm(0.04, 0.6, q); // same sign both ways: the seller tips down, the buyer comes up
    group.rotation.set(0.12 * near, -angle - dir * facing, tip + dir * 0.03 * Math.sin(age * 2.4), 'YXZ');
    group.updateMatrixWorld(true);

    uMist.value = 0.6 * sm(0.3, 0.95, s);
    uniforms.uGone.value = sm(0.62, 0.98, s);

    uniforms.uPhase.value += dt * 2.7;
    uniforms.uSway.value = 0.16 * Math.sin(age * 2.7 + 0.8);
    const wink = sm(0.46, 0.5, u) * sm(0.62, 0.56, u);
    uniforms.uLid.value = -0.16 + 1.15 * wink + 0.04 * Math.sin(age * 1.7);
    uniforms.uGlint.value = -1.6 + 4.2 * sm(0.3, 0.46, u);

    // Pupils track the camera, clamped so they never roll out of the lids.
    eyeW.copy(cam.position);
    inv.copy(flip.matrixWorld).invert();
    eyeW.applyMatrix4(inv).sub(uniforms.uEye.value).normalize();
    uniforms.uGaze.value.copy(uniforms.uEyeOut.value).lerp(eyeW, 0.55);
    uniforms.uGaze.value.y -= 0.22;
    uniforms.uGaze.value.normalize();

    // The spout pops the hat.
    const hop = age - DURATION * 0.4;
    if (hop > 0 && !spouted) { spouted = true; spout(); }
    wade(dt);
    const h = hop > 0 && hop < 1.1 ? Math.max(0, Math.sin(Math.min(hop / 0.8, 1) * Math.PI)) : 0;
    uniforms.uHat.value.set(h * 1.1, h * 0.2);

    owed += dt * 95;
    while (owed > 1) {
      owed -= 1;
      const s = rnd();
      if (s < 0.5) toWorld(span(-13, -9), span(0.6, 1.8), span(-4.5, 4.5));
      else if (s < 0.75) toWorld(span(-4, -2), -5.2, span(6, 8.4) * (rnd() < 0.7 ? 1 : -1));
      else toWorld(span(-9, 6), span(2.0, 4.0), span(-1, 3));
      const bubble = rnd() < 0.3;
      trail.emit(uTime.value, p.x, p.y, p.z, -dir * span(0, 1.6), span(-0.3, 1.0), span(-0.5, 0.5),
        span(1.1, 2.6), bubble ? span(0.14, 0.42) : span(0.2, 0.7), bubble ? 1.2 : -0.5, bubble ? 1 : 0, rnd());
    }
  };

  return { swim, update, group, get active() { return active; } };
};

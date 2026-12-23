import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { PAL } from './palette.js';

// One broken pixel (NaN or infinity) would be smeared over the whole screen by the bloom blur, so both
// places that read the scene clean it first.
const SAFE = `
  vec3 safe(vec3 c){
    if (any(isnan(c)) || any(isinf(c))) return vec3(0.0);
    return clamp(c, vec3(0.0), vec3(48.0));
  }`;

const FinalShader = {
  uniforms: {
    tDiffuse: { value: null },
    uExposure: { value: 1.0 },
    uVignette: { value: 0.32 },
    uAberration: { value: 0.0 },
    uSaturation: { value: 1.08 },
    uTint: { value: new THREE.Vector4(1, 1, 1, 0) },
    uTime: { value: 0 },
    uLid: { value: 1 }, // 1 = eye wide open, 0 = shut
    uFish: { value: 0.2 }, // how strongly the eye bulges the middle of the picture
    uAlarm: { value: 0 }, // they are looking at you
    uAspect: { value: 1.6 },
    uBeam: { value: 0 }, // a searchlight shines into the eye, uBeamX is where (-1 left, 1 right)
    uBeamX: { value: 0 },
  },
  vertexShader: `varying vec2 vUv;
    void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  // Filmic curve that keeps saturated greens and reds from washing out to white.
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float uExposure, uVignette, uAberration, uSaturation, uTime, uLid, uFish, uAlarm, uAspect, uBeam, uBeamX;
    uniform vec4 uTint; varying vec2 vUv;
    vec3 curve(vec3 x){ return clamp((x*(2.51*x+0.03))/(x*(2.43*x+0.59)+0.14), 0.0, 1.0); }
    vec3 tone(vec3 c){
      c = max(c, 0.0) * 0.72;
      vec3 a = curve(c);
      float l = max(dot(c, vec3(0.2126,0.7152,0.0722)), 1e-4);
      vec3 b = c / l * curve(vec3(l));
      return mix(a, clamp(b, 0.0, 1.0), 0.25);
    }
    ${SAFE}
    float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
    // The eyelids: wet edge, wrinkles that follow the curve, and a shadow on the eyeball right below them.
    vec4 lids(vec2 q){
      float open = uLid * uLid * (3.0 - 2.0 * uLid);
      float bend = mix(0.10, 0.40, open);
      float up = mix(-0.02, 1.13, open) - bend * q.x * q.x * mix(0.5, 1.0, open);
      float lo = -mix(0.10, 1.22, open) + bend * q.x * q.x * mix(0.2, 1.0, open);
      float a = q.y - up; float b = lo - q.y;
      float e = max(a, b);
      float fold = sin(e * 34.0 + sin(q.x * 5.0) * 1.3) * 0.5 + 0.5;
      vec3 skin = mix(vec3(0.012, 0.030, 0.038), vec3(0.035, 0.075, 0.088), fold * exp(-max(e, 0.0) * 2.2));
      skin += vec3(0.02, 0.05, 0.055) * exp(-abs(e - 0.09) * 26.0);
      skin += mix(vec3(0.22, 0.10, 0.09), vec3(0.95, 0.10, 0.06), uAlarm) * exp(-abs(e - 0.016) * 90.0);
      // Short thick lashes would be cute, whales have none: a few pale scars and a barnacle instead.
      vec2 bn = (q - vec2(0.72, up + 0.13)) * vec2(uAspect, 1.0);
      float ring = length(bn);
      if (a > 0.0) skin = mix(skin, vec3(0.34, 0.33, 0.27) * (0.6 + 0.4 * sin(atan(bn.y, bn.x) * 9.0)), smoothstep(0.050, 0.042, ring) * smoothstep(0.012, 0.020, ring));
      float scar = abs(q.y - up - 0.10 - (q.x + 0.55) * 0.35);
      if (a > 0.0) skin += vec3(0.07, 0.09, 0.09) * smoothstep(0.010, 0.0, scar) * smoothstep(0.24, 0.10, abs(q.x + 0.55));
      // Candlelight shines through the thin skin when the eye is nearly shut.
      skin += vec3(0.16, 0.05, 0.03) * exp(-dot(q, q) * 1.4) * (1.0 - open);
      return vec4(skin, e);
    }
    void main(){
      vec2 d = vUv - 0.5;
      vec2 q = d * 2.0;
      float far = dot(q * vec2(uAspect, 1.0), q * vec2(uAspect, 1.0)) / (uAspect * uAspect + 1.0);
      vec2 uv = 0.5 + d * mix(1.0 - uFish, 1.0, clamp(far, 0.0, 1.0));
      vec3 c;
      if (uAberration > 0.0005) {
        vec2 o = d * dot(d, d) * uAberration;
        c = vec3(texture2D(tDiffuse, uv + o).r, texture2D(tDiffuse, uv).g, texture2D(tDiffuse, uv - o).b);
      } else c = texture2D(tDiffuse, uv).rgb;
      c = tone(safe(c) * uExposure);
      c = mix(c, uTint.rgb, uTint.a);
      float l = dot(c, vec3(0.2126,0.7152,0.0722));
      c = max(mix(vec3(l), c, uSaturation), 0.0);
      c *= 1.0 - uVignette * smoothstep(0.25, 0.85, length(d) * 1.15);
      vec4 lid = lids(q);
      vec2 toBeam = (q - vec2(uBeamX, 0.15)) * vec2(uAspect, 1.0);
      float shine = uBeam * exp(-dot(toBeam, toBeam) * 1.5);
      c += vec3(1.0, 0.94, 0.76) * (shine * 0.85 + uBeam * uBeam * 0.10);
      c *= 1.0 - 0.75 * exp(-max(-lid.a, 0.0) * 7.0);
      c = mix(c, c * vec3(1.15, 0.45, 0.40), uAlarm * smoothstep(0.35, 1.1, length(q)));
      lid.rgb += vec3(0.75, 0.20, 0.10) * shine * 0.55; // light through a shut lid
      c = mix(c, lid.rgb, smoothstep(-0.006, 0.006, lid.a));
      c = mix(c * 12.92, 1.055 * pow(max(c, vec3(1e-5)), vec3(1.0/2.4)) - 0.055, step(0.0031308, c));
      c += (hash(vUv + fract(uTime)) - 0.5) / 160.0;
      gl_FragColor = vec4(c, 1.0);
    }`,
};

export const createStage = (canvas) => {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.info.autoReset = false;
  // Asking every shader for its error log freezes the first frame for half a second; the test tools add ?check.
  renderer.debug.checkShaderErrors = new URLSearchParams(location.search).has('check');

  const scene = new THREE.Scene();
  scene.background = PAL.skyMid.clone();
  scene.fog = new THREE.FogExp2(new THREE.Color('#0b2f34'), 0.0065);

  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 900);
  const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 });
  const composer = new EffectComposer(renderer, target);
  const bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.55, 0.55, 1.0);
  const high = bloom.materialHighPassFilter;
  high.fragmentShader = high.fragmentShader
    .replace('void main()', `${SAFE}\nvoid main()`)
    .replace(/vec4 texel = ([^;]+);/, 'vec4 texel = $1; texel.rgb = safe(texel.rgb);');
  if (!high.fragmentShader.includes('texel.rgb = safe')) console.warn('bloom guard not installed');
  high.needsUpdate = true;
  const final = new ShaderPass(FinalShader);
  composer.addPass(new RenderPass(scene, camera));
  composer.addPass(bloom);
  composer.addPass(final);

  // `compile` only sees what is in the scene, so the picture passes get a scene of their own, compiled while files load.
  const passes = new THREE.Scene();
  const passMaterials = [high, ...bloom.separableBlurMaterials, bloom.compositeMaterial, bloom.blendMaterial, final.material];
  // Same attributes as the real full-screen triangle (no normals), otherwise three.js builds different shaders.
  const plain = new THREE.PlaneGeometry(); plain.deleteAttribute('normal');
  for (const m of passMaterials) if (m) passes.add(new THREE.Mesh(plain, m));
  const passesReady = renderer.compileAsync(passes, camera);

  let maxDpr = 1.5; let shadowEvery = 1; let frame = 0;
  const size = { w: 1, h: 1 }; // read this instead of clientWidth: asking the page every frame costs a full layout
  const resize = () => {
    const w = Math.max(1, canvas.clientWidth || innerWidth);
    const h = Math.max(1, canvas.clientHeight || innerHeight);
    Object.assign(size, { w, h });
    const dpr = Math.min(devicePixelRatio || 1, maxDpr);
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    composer.setPixelRatio(dpr);
    composer.setSize(w, h);
    camera.aspect = w / h;
    final.uniforms.uAspect.value = w / h;
    camera.fov = camera.aspect < 0.8 ? 68 : camera.aspect < 1.2 ? 58 : 50;
    camera.updateProjectionMatrix();
  };
  addEventListener('resize', resize);
  resize();

  // The default framing of the hero at (x, y); main.js adds follow lag, shake and cinematics.
  const frameHero = (x, y) => {
    const p = camera.aspect < 0.8;
    camera.position.set(x - (p ? 5.2 : 4.4), y + (p ? 4.6 : 3.7), p ? 14 : 12.5);
    camera.lookAt(x + (p ? 2.0 : 4.4), y + (p ? 0.2 : 0.5), -0.6);
  };

  return {
    renderer, scene, camera, composer, bloom, final, resize, frameHero, size,
    setMaxDpr: (v) => { maxDpr = v; resize(); },
    // Slow devices redraw the shadows every second frame only.
    setShadowRate: (every) => { shadowEvery = every; renderer.shadowMap.autoUpdate = every <= 1; },
    // Lets the driver compile all shaders in parallel, hidden things included, instead of freezing the first frames.
    warmUp: async () => {
      renderer.setRenderTarget(composer.renderTarget1);
      const done = renderer.compileAsync(scene, camera);
      renderer.setRenderTarget(null);
      await Promise.race([Promise.all([done, passesReady]), new Promise((r) => { setTimeout(r, 8000); })]);
    },
    // Dress rehearsal behind the loading screen: draw everything once, also what is hidden until later (rugs, whale, lasers),
    // so that no shader or picture has to be prepared in the middle of a run. Lights stay as they are: they change every shader.
    rehearse: () => {
      const hidden = []; let lit;
      const hasLight = (o) => { lit = false; o.traverse((k) => { lit ||= k.isLight; }); return lit; };
      scene.traverse((o) => { if (!o.visible && !hasLight(o)) hidden.push(o); });
      for (const o of hidden) o.visible = true;
      composer.render(0.016);
      for (const o of hidden) o.visible = false;
    },
    // One picture in any size, with its own camera, without the player seeing anything of it.
    shoot: (w, h, place) => {
      const out = Object.assign(document.createElement('canvas'), { width: w, height: h });
      const kept = { pos: camera.position.clone(), turn: camera.quaternion.clone() };
      renderer.setPixelRatio(1); renderer.setSize(w, h, false); composer.setPixelRatio(1); composer.setSize(w, h);
      camera.clearViewOffset(); camera.aspect = w / h; camera.fov = 34; place(camera); camera.updateProjectionMatrix();
      composer.render(0);
      out.getContext('2d').drawImage(renderer.domElement, 0, 0);
      camera.position.copy(kept.pos); camera.quaternion.copy(kept.turn);
      resize(); composer.render(0);
      return out;
    },
    render: (dt = 0.016) => {
      renderer.info.reset();
      if (shadowEvery > 1 && frame++ % shadowEvery === 0) renderer.shadowMap.needsUpdate = true;
      final.uniforms.uTime.value += dt;
      composer.render(dt);
    },
  };
};

import * as THREE from 'three';
import { part, build, ball, tube, pill, cone, ringOf, turned, slab, box, print, FONT } from './shapes.js';

// Everything the whale buys. It drops into the sea of wax and stays there for the rest of the night.
// x, z, room it needs, and how much further up you have to look to see all of it.
export const PLACES = { duck: [-13, -11, 6], yacht: [13.5, -14, 8], sign: [-13, -27, 11, 4], island: [-15.5, 4, 7], light: [17, -27, 6, 13], rocket: [15, 2, 6, 3] };

const duck = () => build([
  part(ball(1.3), '#ffcf1f', { s: [1.12, 0.86, 1.42], rough: 0.28 }),
  part(ball(0.62), '#ffcf1f', { p: [0, 0.62, -1.62], s: [0.85, 0.8, 1], r: [-0.7, 0, 0], rough: 0.28 }),
  part(ball(0.92), '#ffd633', { p: [0, 1.45, 0.95], rough: 0.25 }),
  part(ball(0.7), '#ffc414', { p: [1.28, 0.12, -0.15], s: [0.36, 0.66, 1.25], r: [0.25, 0, -0.25], rough: 0.3 }),
  part(ball(0.7), '#ffc414', { p: [-1.28, 0.12, -0.15], s: [0.36, 0.66, 1.25], r: [0.25, 0, 0.25], rough: 0.3 }),
  part(ball(0.44), '#ff7a14', { p: [0, 1.28, 1.86], s: [1.12, 0.36, 0.95], r: [-0.12, 0, 0], rough: 0.3 }),
  part(ball(0.4), '#e65f05', { p: [0, 1.12, 1.76], s: [0.95, 0.3, 0.85], rough: 0.3 }),
  // sunglasses, because it can afford them now
  part(box(0.66, 0.44, 0.14, 0.06), '#0a1216', { p: [0.4, 1.72, 1.74], r: [-0.3, 0.32, 0], rough: 0.08 }),
  part(box(0.66, 0.44, 0.14, 0.06), '#0a1216', { p: [-0.4, 1.72, 1.74], r: [-0.3, -0.32, 0], rough: 0.08 }),
  part(box(0.3, 0.09, 0.1, 0.03), '#0a1216', { p: [0, 1.82, 1.86], r: [-0.3, 0, 0], rough: 0.1 }),
  part(box(0.2, 0.05, 0.02, 0.01), '#bff3ff', { p: [0.3, 1.86, 1.86], r: [-0.3, 0.32, 0.4], glow: 0.6 }),
]);

const yacht = () => {
  const hull = (k, l) => [[0, 6.6 * l], [1.25 * k, 4.2 * l], [1.9 * k, 0.8], [1.85 * k, -3.2], [1.5 * k, -4.6], [-1.5 * k, -4.6], [-1.85 * k, -3.2], [-1.9 * k, 0.8], [-1.25 * k, 4.2 * l]];
  const deck = (w, a, b) => [[0, b], [w * 0.8, b - 0.7], [w, b - 2], [w, a], [-w, a], [-w, b - 2], [-w * 0.8, b - 0.7]];
  const chairs = [-1, 0, 1].map((i) => part(box(0.5, 0.16, 1, 0.05), '#ff8a5c', { p: [i * 0.75, 1.62, -3.6], r: [0.2, 0, 0] }));
  return build([
    part(slab(hull(1, 1), 1.0, 0.16), '#f8f6ee', { p: [0, 0.1, 0], rough: 0.25 }),
    part(slab(hull(1.03, 1.01), 0.14, 0.1), '#d3142c', { p: [0, 0.02, 0], rough: 0.3 }),
    part(slab(hull(0.86, 0.94), 0.06, 0.02), '#a8703c', { p: [0, 1.28, 0], rough: 0.6 }),
    part(slab(deck(1.35, -2.4, 3.2), 0.62, 0.08), '#ffffff', { p: [0, 1.4, 0], rough: 0.3 }),
    part(slab(deck(1.42, -2.2, 3.1), 0.2, 0.05), '#0c2a38', { p: [0, 1.66, 0], rough: 0.08, glow: 0.4 }),
    part(slab(deck(1.0, -1.8, 1.8), 0.56, 0.08), '#ffffff', { p: [0, 2.2, 0], rough: 0.3 }),
    part(slab(deck(1.07, -1.6, 1.7), 0.18, 0.05), '#0c2a38', { p: [0, 2.44, 0], rough: 0.08, glow: 0.4 }),
    part(tube(0.95, 0.95, 0.08, 32), '#1c5d6b', { p: [0, 2.98, -0.6], rough: 0.7 }),
    part(ringOf(0.7, 0.05, 32), '#ffe28a', { p: [0, 3.04, -0.6], r: [Math.PI / 2, 0, 0], glow: 0.7 }),
    part(box(0.12, 0.04, 0.7, 0.01), '#ffe28a', { p: [-0.22, 3.04, -0.6], glow: 0.7 }), part(box(0.12, 0.04, 0.7, 0.01), '#ffe28a', { p: [0.22, 3.04, -0.6], glow: 0.7 }), part(box(0.4, 0.04, 0.12, 0.01), '#ffe28a', { p: [0, 3.04, -0.6], glow: 0.7 }),
    part(box(1.5, 0.08, 1.2, 0.03), '#4fe6ff', { p: [0, 1.4, 4.1], glow: 0.9, rough: 0.05 }),
    part(tube(0.05, 0.07, 1.4, 8), '#ffffff', { p: [0, 3.4, 1.1] }), part(ball(0.13, 10, 8), '#ff3b3b', { p: [0, 4.15, 1.1], glow: 2.5 }),
    ...chairs,
  ]);
};

const billboard = () => {
  const group = new THREE.Group();
  const lamps = [-5, 0, 5].flatMap((x) => [part(tube(0.05, 0.05, 1.1, 6), '#1c2a30', { p: [x, 8.6, 1.0], r: [1.0, 0, 0] }), part(cone(0.34, 0.4, 14), '#ffdf9a', { p: [x, 8.72, 1.6], r: [-0.5, 0, 0], glow: 1.6 })]);
  group.add(build([
    part(box(0.5, 9, 0.5), '#27424a', { p: [-4.6, 1.4, -0.3] }), part(box(0.5, 9, 0.5), '#27424a', { p: [4.6, 1.4, -0.3] }),
    part(box(14.8, 6.4, 0.4, 0.14), '#0e2228', { p: [0, 5.2, 0] }), ...lamps,
  ]));
  const face = new THREE.Mesh(new THREE.PlaneGeometry(14.2, 5.8), print(1136, 464, (c, w, h) => {
    c.fillStyle = '#ffd22e'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#ffbf0a'; for (let i = -4; i < 24; i += 2) { c.save(); c.translate(i * 60, 0); c.transform(1, 0, -0.5, 1, 0, 0); c.fillRect(0, 0, 60, h); c.restore(); }
    c.fillStyle = '#07191b'; c.textAlign = 'center'; c.font = `150px ${FONT}`; c.fillText('Whales are', w / 2, 178); c.fillStyle = '#d3142c'; c.fillText('not real', w / 2, 326);
    c.fillStyle = '#07191b'; c.font = '700 40px Figtree, sans-serif'; c.fillText('Paid for by nobody in particular', w / 2, 414);
  }));
  face.position.set(0, 5.2, 0.23); group.add(face);
  return group;
};

const palm = (x, z, lean, turn, h) => {
  const out = []; let [px, py, pz] = [x, 0.9, z];
  for (let i = 0; i < 7; i += 1) {
    const a = lean * (i / 7); const len = h / 7; const [dx, dy] = [Math.sin(a) * len, Math.cos(a) * len];
    out.push(part(tube(0.17 - i * 0.012, 0.21 - i * 0.012, len * 1.15, 10), i % 2 ? '#a8713f' : '#8d5b30', { p: [px + Math.cos(turn) * dx / 2, py + dy / 2, pz + Math.sin(turn) * dx / 2], r: [Math.sin(turn) * a, 0, -Math.cos(turn) * a] }));
    px += Math.cos(turn) * dx; pz += Math.sin(turn) * dx; py += dy;
  }
  for (let i = 0; i < 8; i += 1) {
    const g = ball(1, 10, 8); const at = g.attributes.position;
    for (let k = 0; k < at.count; k += 1) { const u = at.getX(k) + 1; at.setXYZ(k, u * 1.15, at.getY(k) * 0.07 - u * u * 0.32 + u * 0.22, at.getZ(k) * 0.34 * (1 - 0.35 * u)); }
    g.computeVertexNormals();
    out.push(part(g, i % 2 ? '#2fbf5a' : '#1f9c48', { p: [px, py, pz], r: [0, (i / 8) * Math.PI * 2 + turn, 0], rough: 0.6 }));
  }
  out.push(part(ball(0.17, 10, 8), '#6b4022', { p: [px + 0.16, py - 0.16, pz + 0.12] }), part(ball(0.17, 10, 8), '#6b4022', { p: [px - 0.14, py - 0.18, pz + 0.14] }));
  return out;
};
const island = () => build([
  part(turned([[5.2, -0.3], [4.9, 0.02], [4.1, 0.35], [3, 0.8], [1.6, 1.1], [0.01, 1.15]], 44), (c, x, y) => c.set('#f4d99a').lerp(new THREE.Color('#fff3cf'), THREE.MathUtils.smoothstep(y, 0.5, 0.0)), { s: [1.05, 1, 0.88], rough: 0.95 }),
  part(ringOf(4.95, 0.16, 56), '#fff6e0', { p: [0, 0.02, 0], r: [Math.PI / 2, 0, 0], s: [1.05, 0.88, 1], glow: 0.4 }),
  ...palm(-1.5, -0.6, 0.85, 2.6, 5.2), ...palm(-0.7, -1.4, 0.55, 5.3, 4.2),
  part(box(1.7, 1.2, 1.5), '#fff4e0', { p: [1.9, 1.5, -0.8], r: [0, -0.35, 0] }), part(cone(1.55, 1.1, 4), '#e0523a', { p: [1.9, 2.65, -0.8], r: [0, Math.PI / 4 - 0.35, 0] }), part(box(0.5, 0.8, 0.1, 0.02), '#2f7f8d', { p: [1.65, 1.3, -0.02], r: [0, -0.35, 0], glow: 0.4 }),
  part(tube(0.05, 0.05, 1.7, 8), '#ffffff', { p: [0.6, 1.6, 1.9] }), part(cone(1.15, 0.5, 12), (c, x, y, z) => c.set(Math.floor(((Math.atan2(z - 1.9, x - 0.6) / Math.PI + 1) * 6) + 0.01) % 2 ? '#ff4d5e' : '#fff4e0'), { p: [0.6, 2.5, 1.9] }),
  part(box(0.7, 0.14, 1.7, 0.05), '#4fb0ff', { p: [1.5, 0.95, 2.2], r: [0.05, 0.5, 0] }),
]);

const lighthouse = () => {
  const group = new THREE.Group(); const stripes = [];
  for (let i = 0; i < 6; i += 1) stripes.push(part(tube(1.3 - (i + 1) * 0.09, 1.3 - i * 0.09, 1.5, 28), i % 2 ? '#fff4e0' : '#e0243a', { p: [0, 1.6 + i * 1.5, 0], rough: 0.4 }));
  const rocks = [[0, 0, 2.6], [1.9, 0.9, 1.4], [-1.7, 1.2, 1.5], [0.6, -1.9, 1.5], [-1.4, -1.3, 1.3]].map(([x, z, r]) => part(new THREE.DodecahedronGeometry(r, 1), '#3b4a52', { p: [x, 0, z], s: [1, 0.5, 1], r: [x, z, r], rough: 0.95 }));
  group.add(build([...rocks, ...stripes,
    part(tube(1.15, 1.0, 0.25, 28), '#1d3038', { p: [0, 10.0, 0] }), part(tube(0.62, 0.62, 1.1, 20), '#ffe7a0', { p: [0, 10.65, 0], glow: 2.6 }),
    part(turned([[0.95, 0], [0.8, 0.45], [0.3, 0.95], [0, 1.05]], 26), '#e0243a', { p: [0, 11.2, 0], rough: 0.35 }), part(ball(0.16, 10, 8), '#ffc53d', { p: [0, 12.35, 0], glow: 0.5 }),
  ]));
  const beam = new THREE.Group(); const light = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffdc8a').multiplyScalar(0.34), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, vertexColors: true, fog: false });
  for (const side of [1, -1]) {
    const g = tube(0.4, 3.6, 26, 24, true); g.translate(0, -13, 0); g.rotateZ(side * Math.PI / 2);
    const n = g.attributes.position.count; const col = new Float32Array(n * 3); for (let i = 0; i < n; i += 1) col.fill(Math.max(0, 1 - Math.abs(g.attributes.position.getX(i)) / 26) ** 2, i * 3, i * 3 + 3);
    g.setAttribute('color', new THREE.BufferAttribute(col, 3)); const m = new THREE.Mesh(g, light); m.frustumCulled = false; beam.add(m);
  }
  beam.position.y = 10.65; group.add(beam); group.userData.move = (t) => { beam.rotation.y = t * 0.9; };
  return group;
};

const rocket = () => {
  const fins = [0, 1, 2, 3].map((i) => part(slab([[0, 0], [1.5, -1.3], [1.6, -2.4], [0, -1.8]], 0.12, 0.05, false).rotateX(-Math.PI / 2), '#e0243a', { p: [Math.cos((i * Math.PI) / 2 + 0.785) * 0.85, 3.6, Math.sin((i * Math.PI) / 2 + 0.785) * 0.85], r: [0, -(i * Math.PI) / 2 - 0.785, 0], rough: 0.35 }));
  const smoke = Array.from({ length: 11 }, (_, i) => { const a = (i / 11) * Math.PI * 2; const r = 1.8 + (i % 3) * 0.6; return part(ball(0.9 + (i % 4) * 0.22, 14, 10), '#e9dfe0', { p: [Math.cos(a) * r, 0.2, Math.sin(a) * r], s: [1, 0.7, 1], rough: 1, glow: 0.12 }); });
  return build([
    part(tube(3.1, 3.4, 0.5, 36), '#33454d', { p: [0, 0, 0], rough: 0.8 }), ...smoke,
    part(turned([[0.55, 0.9], [0.85, 1.3], [1.12, 2.6], [1.2, 4.6], [1.08, 6.6], [0.85, 8.0]], 36), '#f7f7f2', { rough: 0.25 }),
    part(turned([[0.86, 7.98], [0.55, 9.2], [0.2, 10.1], [0, 10.4]], 36), '#e0243a', { rough: 0.25 }),
    part(turned([[1.2, 4.9], [1.215, 5.0], [1.19, 5.3], [1.17, 5.4]], 36), '#0f3b46', { rough: 0.3 }),
    part(ringOf(0.44, 0.1, 26), '#ffc53d', { p: [0, 6.2, 1.1], r: [-0.08, 0, 0], glow: 0.35 }), part(ball(0.42, 18, 12), '#7fe9ff', { p: [0, 6.2, 1.06], s: [1, 1, 0.3], glow: 0.8, rough: 0.08 }),
    part(tube(0.5, 0.8, 0.7, 20), '#1a2429', { p: [0, 0.75, 0] }), part(ball(0.5, 14, 10), '#ffb03a', { p: [0, 0.45, 0], glow: 3 }), ...fins,
  ]);
};

export const createThings = (stage) => {
  const { scene, camera } = stage; const list = {};
  const add = (id, object, { scale = 1, tilt = 0, turn = 0, bob = 0, sink = 0 } = {}) => {
    const holder = new THREE.Group(); object.scale.setScalar(scale); object.rotation.set(tilt, turn, 0, 'XYZ'); holder.add(object); holder.position.set(PLACES[id][0], 0, PLACES[id][1]); holder.visible = false; scene.add(holder);
    list[id] = { holder, object, tilt, turn, bob, sink, t: 9 };
  };
  add('duck', duck(), { scale: 3.1, tilt: -0.35, turn: 0.45, bob: 0.4, sink: 1.2 });
  add('yacht', yacht(), { scale: 1.25, tilt: -0.1, turn: -0.65, bob: 0.25 });
  add('sign', billboard(), { scale: 1.15, tilt: -0.6 });
  add('island', island(), { scale: 1.1, turn: 0.2 });
  add('light', lighthouse(), { scale: 1.35, tilt: -0.42 });
  add('rocket', rocket(), { scale: 1.15, tilt: -0.5, turn: 0.2 });

  // The moon gets no place in the sea. It comes to you.
  const moonMat = new THREE.MeshStandardMaterial({ color: '#fff1d6', roughness: 1, emissive: '#ffe9c4', emissiveIntensity: 0.8 });
  const moon = new THREE.Group(); const globe = new THREE.Mesh(new THREE.SphereGeometry(4.4, 64, 48), moonMat); moon.add(globe);
  const tag = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 1.5), print(544, 240, (c, w, h) => {
    c.fillStyle = '#d3142c'; c.beginPath(); c.roundRect(6, 6, w - 12, h - 12, 34); c.fill(); c.strokeStyle = '#fff4e0'; c.lineWidth = 12; c.beginPath(); c.roundRect(20, 20, w - 40, h - 40, 24); c.stroke();
    c.fillStyle = '#fff4e0'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = `150px ${FONT}`; c.fillText('Sold', w / 2, h / 2 + 8);
  }, { transparent: true })); tag.position.set(0.4, -0.5, 4.75); tag.rotation.z = 0.16; moon.add(tag);
  moon.visible = false; camera.add(moon); let moonT = 0; let asked = false;
  const loadMoon = () => { if (asked) return; asked = true; new THREE.TextureLoader().load(new URL('../assets/moon.jpg', import.meta.url).href, (map) => { map.colorSpace = THREE.SRGBColorSpace; Object.assign(moonMat, { map, emissiveMap: map }); moonMat.needsUpdate = true; }); };

  return {
    list, loadMoon,
    clear: () => { for (const o of Object.values(list)) o.holder.visible = false; moon.visible = false; },
    buy: (id) => {
      if (id === 'moon') { moon.visible = true; moonT = 0; loadMoon(); return true; }
      const o = list[id]; if (!o) return false;
      o.holder.visible = true; o.t = -0.05; o.wet = false;
      return true;
    },
    // Returns true in the moment something hits the sea.
    update: (dt, t) => {
      let splash = false;
      for (const o of Object.values(list)) {
        if (!o.holder.visible) continue;
        o.t += dt;
        const fall = Math.max(0, 1 - o.t / 0.62); const k = Math.max(0, o.t - 0.62);
        if (!o.wet && fall === 0) { o.wet = true; splash = true; }
        const wobble = Math.exp(-k * 4) * Math.cos(k * 17) * (fall ? 0 : 1);
        o.holder.position.y = 70 * fall * (2 - fall) * 0.7 - o.sink - 1.6 * wobble + o.bob * Math.sin(t * 1.1 + o.turn * 9);
        o.holder.scale.set(1 + 0.16 * wobble, 1 - 0.2 * wobble, 1 + 0.16 * wobble);
        o.object.rotation.z = o.bob * 0.16 * Math.sin(t * 0.9 + o.turn); o.object.userData.move?.(t);
      }
      if (moon.visible) {
        moonT += dt; const k = 1 - Math.exp(-moonT * 1.6); const tall = camera.aspect < 0.8;
        moon.position.set(0, 16 - (tall ? 11.6 : 14.2) * k, tall ? -20 : -17); globe.rotation.y = t * 0.12; moon.rotation.z = 0.04 * Math.sin(t);
      }
      return splash;
    },
  };
};

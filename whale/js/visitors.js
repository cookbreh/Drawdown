import * as THREE from 'three';
import { part, build, ball, tube, pill, cone, ringOf, turned, box } from './shapes.js';
import { heliX } from './sim.js';

// Whoever turns up in front of your eye: a seagull, a helicopter with a searchlight and a very big dog.
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const ease = (v) => { const k = clamp01(v); return k * k * (3 - 2 * k); };

const makeGull = () => {
  const bird = new THREE.Group(); const head = new THREE.Group();
  const white = '#f6f5ef';
  bird.add(build([
    part(turned([[0.01, -0.92], [0.42, -0.86], [0.76, -0.55], [0.88, -0.12], [0.8, 0.32], [0.6, 0.7], [0.47, 0.98], [0.42, 1.25]], 36), white, { r: [0.16, 0, 0], s: [1, 1, 1.12], rough: 0.8, glow: 0.12 }),
    part(cone(0.42, 1.0, 16), '#1c252b', { p: [0, -0.42, -1.2], r: [-1.95, 0, 0], s: [1.1, 1, 0.4] }),
    part(tube(0.055, 0.055, 0.75, 8), '#ff9a2e', { p: [0.27, -1.0, 0.1] }), part(tube(0.055, 0.055, 0.75, 8), '#ff9a2e', { p: [-0.27, -1.0, 0.1] }),
    ...[0.27, -0.27].flatMap((x) => [-0.45, 0, 0.45].map((a) => part(pill(0.055, 0.3, 8), '#ff9a2e', { p: [x + Math.sin(a) * 0.17, -1.36, 0.1 + Math.cos(a) * 0.2], r: [Math.PI / 2, 0, -a] }))),
  ]));
  head.add(build([
    part(ball(0.52, 28, 20), white, { s: [0.95, 0.92, 1.04], rough: 0.8, glow: 0.12 }),
    part(ball(0.17, 18, 14), '#ffe27a', { p: [0.3, 0.16, 0.34], rough: 0.1, glow: 0.3 }), part(ball(0.17, 18, 14), '#ffe27a', { p: [-0.3, 0.16, 0.34], rough: 0.1, glow: 0.3 }),
    part(ball(0.075, 12, 10), '#0a0d0f', { p: [0.33, 0.18, 0.49], rough: 0.05 }), part(ball(0.075, 12, 10), '#0a0d0f', { p: [-0.29, 0.13, 0.49], rough: 0.05 }),
    part(ringOf(0.155, 0.022, 22), '#e0602a', { p: [0.315, 0.16, 0.38], r: [0, 0.5, 0] }), part(ringOf(0.155, 0.022, 22), '#e0602a', { p: [-0.315, 0.16, 0.38], r: [0, -0.5, 0] }),
    part(cone(0.2, 0.95, 18), '#ffb52e', { p: [0, -0.07, 0.88], r: [Math.PI / 2 + 0.16, 0, 0], s: [0.8, 1, 1.1], rough: 0.3 }), part(cone(0.15, 0.74, 16), '#e88f12', { p: [0, -0.21, 0.76], r: [Math.PI / 2 + 0.34, 0, 0], s: [0.8, 1, 0.8], rough: 0.3 }),
    part(ball(0.115, 14, 10), '#ffa81c', { p: [0, -0.17, 1.27], s: [0.7, 1.15, 0.9], rough: 0.3 }), part(ball(0.05, 10, 8), '#e0301e', { p: [0, -0.33, 1.02] }),
  ]));
  head.position.set(0, 1.42, 0.24); bird.add(head);
  const folded = build([1, -1].flatMap((x) => [
    part(ball(1, 24, 18), '#93a4ae', { p: [x * 0.74, -0.02, -0.12], s: [0.24, 0.62, 0.95], r: [0.42, 0, x * 0.16], rough: 0.7 }),
    part(ball(1, 20, 14), '#7f929d', { p: [x * 0.8, -0.2, -0.3], s: [0.2, 0.42, 0.95], r: [0.5, 0, x * 0.12], rough: 0.7 }),
    part(cone(0.24, 1.15, 14), '#1c252b', { p: [x * 0.6, -0.62, -0.95], r: [-2.05, 0, x * 0.1], s: [0.5, 1, 1] }),
  ])); bird.add(folded);
  const wing = (side) => {
    const g = ball(1, 22, 12); const at = g.attributes.position;
    for (let i = 0; i < at.count; i += 1) { const u = at.getX(i) + 1; at.setXYZ(i, side * u * 0.82, at.getY(i) * 0.07 + 0.12 * Math.sin(u * 1.6), at.getZ(i) * 0.42 * (1 - 0.3 * u) - 0.13 * u * u); }
    g.computeVertexNormals(); if (side < 0) { const ix = g.index.array; for (let i = 0; i < ix.length; i += 3) [ix[i], ix[i + 1]] = [ix[i + 1], ix[i]]; g.computeVertexNormals(); }
    const m = build([part(g, (c, x) => c.set(Math.abs(x) > 1.25 ? '#20292f' : '#a9b6bd'), { rough: 0.7 })]); const pivot = new THREE.Group(); pivot.add(m); pivot.position.set(side * 0.58, 0.35, 0.05); bird.add(pivot); return pivot;
  };
  return { bird, head, folded, left: wing(-1), right: wing(1) };
};

const makeHeli = () => {
  const group = new THREE.Group();
  group.add(build([
    part(ball(1.1, 28, 20), '#e0243a', { s: [1.15, 0.95, 1.05], rough: 0.3 }), part(ball(1.0, 28, 20), '#0d2c38', { p: [0.32, 0.12, 0.28], s: [1.02, 0.78, 0.9], rough: 0.06, glow: 0.25 }),
    part(tube(0.12, 0.34, 2.9, 16), '#e0243a', { p: [-2.2, 0.25, 0], r: [0, 0, Math.PI / 2 + 0.08], rough: 0.3 }), part(box(0.6, 1.1, 0.12), '#fff4e0', { p: [-3.55, 0.75, 0], r: [0, 0, 0.35] }),
    part(tube(0.09, 0.09, 0.6, 10), '#1c262b', { p: [0, 1.2, 0] }), part(pill(0.07, 2.2, 8), '#1c262b', { p: [0.1, -1.35, 0.6], r: [0, 0, Math.PI / 2] }), part(pill(0.07, 2.2, 8), '#1c262b', { p: [0.1, -1.35, -0.6], r: [0, 0, Math.PI / 2] }),
    part(tube(0.05, 0.05, 0.6, 6), '#1c262b', { p: [-0.5, -1.05, 0.5] }), part(tube(0.05, 0.05, 0.6, 6), '#1c262b', { p: [0.7, -1.05, 0.5] }),
    part(ball(0.36, 18, 14), '#fff3c8', { p: [0.55, -0.72, 0.95], glow: 6 }), part(ringOf(0.38, 0.08, 22), '#1c262b', { p: [0.55, -0.72, 0.98] }),
    part(ball(0.12, 10, 8), '#46ff8a', { p: [-3.6, 1.35, 0], glow: 3 }),
  ]));
  const rotor = build([0, 1, 2, 3].map((i) => part(box(3.1, 0.05, 0.24, 0.02), '#cfd8dc', { p: [Math.cos((i * Math.PI) / 2) * 1.5, 0, -Math.sin((i * Math.PI) / 2) * 1.5], r: [0, (i * Math.PI) / 2, 0] })));
  rotor.position.y = 1.52; group.add(rotor); group.userData.rotor = rotor;
  return group;
};

const makeDog = () => {
  const fur = '#eea24a'; const cream = '#fff0d2'; const group = new THREE.Group();
  const ear = (x) => [part(cone(0.42, 0.9, 18), fur, { p: [x * 0.68, 1.55, 0.1], r: [-0.15, 0, -x * 0.32], s: [1, 1, 0.6], rough: 0.4 }), part(cone(0.25, 0.6, 16), '#ffb9a0', { p: [x * 0.68, 1.5, 0.26], r: [-0.15, 0, -x * 0.32], s: [1, 1, 0.5], rough: 0.4 })];
  const leg = (x, z) => [part(pill(0.36, 0.6, 16), fur, { p: [x, -1.35, z], r: [z > 0 ? -0.5 : 0.5, 0, x * 0.4], rough: 0.4 }), part(ball(0.4, 16, 12), cream, { p: [x * 1.18, -1.8, z * 1.35], s: [1, 0.75, 1.15], rough: 0.4 })];
  group.add(build([
    part(ball(1.45, 32, 24), fur, { p: [0, -0.55, -1.3], s: [1, 0.92, 1.3], rough: 0.38 }), part(ball(1.2, 28, 20), cream, { p: [0, -0.95, -0.95], s: [0.95, 0.75, 1.25], rough: 0.4 }),
    part(ball(1.2, 34, 26), fur, { p: [0, 0.55, 0.45], s: [1.08, 0.98, 0.98], rough: 0.36 }), part(ball(0.72, 26, 20), cream, { p: [0.5, 0.2, 1.05], s: [0.95, 0.85, 0.8], rough: 0.4 }), part(ball(0.72, 26, 20), cream, { p: [-0.5, 0.2, 1.05], s: [0.95, 0.85, 0.8], rough: 0.4 }),
    part(ball(0.55, 24, 18), cream, { p: [0, 0.16, 1.55], s: [1.05, 0.72, 0.8], rough: 0.4 }), part(ball(0.2, 18, 14), '#141012', { p: [0, 0.42, 1.98], s: [1.25, 0.85, 0.8], rough: 0.12 }),
    part(ball(0.2, 18, 14), '#17100c', { p: [0.46, 0.78, 1.42], rough: 0.08 }), part(ball(0.2, 18, 14), '#17100c', { p: [-0.46, 0.78, 1.42], rough: 0.08 }), part(ball(0.06, 8, 6), '#ffffff', { p: [0.52, 0.87, 1.58], glow: 1 }), part(ball(0.06, 8, 6), '#ffffff', { p: [-0.4, 0.87, 1.58], glow: 1 }),
    part(ball(0.14, 12, 8), cream, { p: [0.46, 1.17, 1.28], s: [1.2, 0.7, 0.6] }), part(ball(0.14, 12, 8), cream, { p: [-0.46, 1.17, 1.28], s: [1.2, 0.7, 0.6] }),
    part(pill(0.2, 0.36, 14), '#ff6b7f', { p: [0.1, -0.32, 1.72], r: [0.35, 0, 0.08], s: [1, 1, 0.45], rough: 0.25 }), part(ringOf(0.98, 0.13, 40), '#e0243a', { p: [0, -0.28, 0.1], r: [Math.PI / 2 - 0.35, 0, 0], rough: 0.4 }), part(tube(0.3, 0.3, 0.1, 24), '#ffc53d', { p: [0, -0.78, 1.02], r: [Math.PI / 2 - 0.2, 0, 0], glow: 0.5, rough: 0.2 }),
    ...ear(1), ...ear(-1), ...leg(0.95, 0.1), ...leg(-0.95, 0.1), ...leg(0.95, -2.0), ...leg(-0.95, -2.0),
    part(ringOf(0.42, 0.24, 26), fur, { p: [0, 0.55, -2.75], r: [0, Math.PI / 2, 0], rough: 0.4 }),
    part(tube(0.03, 0.03, 3.4, 5), '#fff4e0', { p: [0, -3.4, -0.6], r: [0.12, 0, 0.1] }),
  ]));
  return group;
};

const makeRival = () => {
  const group = new THREE.Group(); const skin = '#38505f'; const pale = '#cfd9d6';
  group.add(build([
    part(ball(4.6, 44, 32), (c, x, y) => c.set(skin).lerp(new THREE.Color(pale), THREE.MathUtils.smoothstep(-y, 0.9, 1.6)), { s: [1.28, 0.88, 0.9], rough: 0.4 }),
    ...[-4, -3, -2, -1, 0, 1, 2, 3, 4].map((i) => part(pill(0.07, 2.2, 8), '#8fa1a2', { p: [i * 0.72, -2.75 + Math.abs(i) * 0.1, 2.95 - Math.abs(i) * 0.24], r: [-0.55, 0, i * 0.05] })),
    part(new THREE.TorusGeometry(1.7, 0.12, 10, 40, Math.PI * 0.62), '#0d171c', { p: [0.25, 0.35, 3.92], r: [0.2, 0, Math.PI * 1.2] }),
    ...[[2.1, 1.75], [-3.3, 1.9], [-2.6, 2.6]].map(([x, y]) => part(ringOf(0.24, 0.13, 14), '#d8d2ba', { p: [x * 1.1, y, 2.6], r: [-0.5, x * 0.2, 0], rough: 0.9 })),
    // a top hat, because of course
    part(tube(2.7, 2.7, 0.22, 40), '#12181d', { p: [0.3, 3.75, 0.2], r: [0.16, 0, -0.12], rough: 0.35 }), part(tube(1.95, 1.75, 2.6, 40), '#12181d', { p: [0.48, 5.05, 0], r: [0.16, 0, -0.12], rough: 0.35 }), part(tube(1.82, 1.78, 0.5, 40, true), '#ffc53d', { p: [0.35, 4.15, 0.12], r: [0.16, 0, -0.12], glow: 0.4 }),
  ]));
  const eyes = [1, -1].map((x) => {
    const eye = new THREE.Group(); eye.position.set(x * 2.15, 0.95, 3.35); eye.rotation.y = x * 0.22; eye.scale.setScalar(1.5);
    eye.add(build([part(ball(0.86, 26, 20), '#fff8e6', { rough: 0.1, glow: 0.35 })]));
    const look = new THREE.Group(); look.add(build([part(ball(0.44, 26, 18), '#17c964', { p: [0, 0, 0.7], s: [1, 1, 0.5], glow: 0.7, rough: 0.05 }), part(ball(0.23, 18, 12), '#04100c', { p: [0, 0, 0.86], s: [1, 1, 0.42], rough: 0.05 }), part(ball(0.07, 10, 8), '#ffffff', { p: [0.12, 0.14, 0.94], glow: 1.2 })])); eye.add(look);
    const lid = build([part(new THREE.SphereGeometry(0.93, 28, 12, 0, Math.PI * 2, 0, Math.PI * 0.34), '#2c414e', { r: [0.1, 0, 0] })]); eye.add(lid);
    group.add(eye); return { look, lid };
  });
  group.add(build([part(ringOf(1.42, 0.12, 44), '#ffc53d', { p: [2.3, 0.95, 4.1], r: [0, 0.22, 0], glow: 0.5, rough: 0.2 }), part(pill(0.05, 2.8, 6), '#ffc53d', { p: [3.6, -1.0, 3.9], r: [0, 0, 0.2], glow: 0.4 })]));
  const arm = build([part(pill(0.85, 5.2, 20), skin, { p: [0, -2.6, 0], s: [1, 1, 0.42] }), part(ball(1, 20, 14), pale, { p: [0, -5.9, 0], s: [0.95, 0.7, 0.44] }), part(ringOf(0.98, 0.16, 30), '#ffc53d', { p: [0, -4.0, 0], r: [Math.PI / 2, 0, 0], s: [1, 0.5, 1], glow: 0.4, rough: 0.2 })]);
  const reach = new THREE.Group(); reach.add(arm); reach.position.set(-4.3, -1.2, 2.2); group.add(reach);
  return { group, eyes, reach };
};

export const createVisitors = (stage) => {
  const { camera, final } = stage; const u = final.uniforms;
  const gull = makeGull(); const heli = makeHeli(); const dog = makeDog(); const rival = makeRival(); let came = 0;
  for (const o of [gull.bird, heli, dog, rival.group]) { o.visible = false; camera.add(o); }
  const dogAt = new THREE.Vector3(); let away = 0; let hop = 0; let beam = 0;
  return {
    dogAt,
    blink: () => { hop = 1; },
    clear: () => { came = 0; },
    update: (dt, t, event, open, other = null) => {
      const tall = camera.aspect < 0.8; const half = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
      const on = (id) => event?.id === id && event.on;

      // Seagull: lands on your lower eyelid and looks right into your eye.
      hop = Math.max(0, hop - dt * 1.6); away = on('gull') ? 0 : away + dt;
      const here = on('gull') || (event?.id === 'gull' && event.done && away < 0.9);
      gull.bird.visible = here;
      if (here) {
        const come = on('gull') ? ease(event.t / 0.55) : 1; const go = on('gull') ? 0 : ease(away / 0.9);
        const flap = Math.max(1 - come, go, hop); const s = tall ? 0.98 : 1.2;
        gull.bird.position.set((tall ? -0.15 : -0.5) + (1 - come) * 7 - go * 9, (tall ? -1.0 : -0.95) + (1 - come) * 4 + go * 6 + Math.sin(hop * Math.PI) * 0.7, -7.4);
        gull.bird.scale.setScalar(s); gull.bird.rotation.set(0.05, (1 - come) * -1.2 - go * 1.4 + 0.12 * Math.sin(t * 0.8), 0);
        const beat = Math.sin(t * 26) * 0.9; const air = flap > 0.06; gull.folded.visible = !air; gull.left.visible = air; gull.right.visible = air; gull.left.rotation.z = beat * 0.8; gull.right.rotation.z = -beat * 0.8;
        // Birds turn their heads in little jerks.
        const jerk = Math.floor(t * 1.7); const turn = Math.sin(jerk * 12.9) * 0.45; gull.head.rotation.y += (turn - gull.head.rotation.y) * Math.min(1, dt * 22); gull.head.rotation.z += (Math.sin(jerk * 7.7) * 0.4 - gull.head.rotation.z) * Math.min(1, dt * 22);
      }

      // Helicopter: its light crosses your eye twice.
      heli.visible = on('heli'); let want = 0;
      if (heli.visible) {
        const x = heliX(event.t); const speed = heliX(event.t + 0.1) - x; const z = -17;
        heli.position.set(x * 0.8 * half * camera.aspect * 17, half * 17 * (tall ? 0.3 : 0.24) + 0.3 * Math.sin(t * 2.3), z); heli.scale.setScalar(tall ? 0.8 : 1.15);
        heli.rotation.set(0.35, speed < 0 ? Math.PI : 0, (speed < 0 ? 1 : -1) * 0.12 * Math.min(1, Math.abs(speed) * 8)); heli.userData.rotor.rotation.y = t * 34;
        u.uBeamX.value = x * 0.8; want = 1 - clamp01((Math.abs(x) - 0.42) / 1.1);
      }
      beam += (want - beam) * Math.min(1, dt * 14); u.uBeam.value = beam;

      // The dog: nobody looks at a whale while there is a dog.
      dog.visible = on('dog');
      if (dog.visible) {
        const k = event.t / 8; const w = half * camera.aspect * 25;
        dog.position.set((k * 2 - 1) * (w + 4), half * 25 * (tall ? 0.36 : 0.26) + Math.sin(t * 1.4) * 0.5, -25); dog.scale.setScalar(tall ? 1.5 : 1.7); dog.rotation.set(0.12 + 0.06 * Math.sin(t * 1.1), 0.55 - k * 0.9, 0.08 * Math.sin(t * 1.7));
        dog.getWorldPosition(dogAt);
      }
      if (!open) u.uBeam.value *= 0.9;

      // The other whale: leans in from the far side, looks at the candle, then at you, and reaches for the thread.
      came += ((other ? 1 : 0) - came) * (1 - Math.exp(-dt * (other ? 5 : 7)));
      rival.group.visible = came > 0.02;
      if (rival.group.visible) {
        const z = -25; const h = half * 25; const s = tall ? 0.84 : 0.98; const time = other ? other.t : 3; const won = other?.won;
        rival.group.position.set((tall ? 0.4 : 9.2) + 0.25 * Math.sin(t * 1.3), h * (tall ? 0.27 : 0.16) + (1 - came) * h * 1.3 + 0.2 * Math.sin(t * 1.9), z); rival.group.scale.setScalar(s); rival.group.rotation.set(0.12, 0.05 * Math.sin(t * 0.9), 0.05 * Math.sin(t * 1.2));
        const atYou = won || (time > 1.1 && time < 1.9);
        for (const { look, lid } of rival.eyes) { look.rotation.x += ((atYou ? 0 : 0.6) - look.rotation.x) * Math.min(1, dt * 14); lid.rotation.x += ((won ? 0.62 : atYou ? 0.34 : 0.05) - lid.rotation.x) * Math.min(1, dt * 12); }
        rival.reach.rotation.z = (tall ? 1.5 : 0.7) - Math.min(1, time / 3) * (tall ? 0.95 : 1.75) + 0.05 * Math.sin(t * 9);
      }
    },
  };
};

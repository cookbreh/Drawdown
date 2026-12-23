import * as THREE from 'three';
import { part, build, ringOf, tube, print, FONT } from './shapes.js';

// Your own two flippers, fixed to the camera, holding the glowing thread that runs down to the wick.
const flipperGeometry = () => {
  const ROWS = 72; const SEG = 40;
  const curve = new THREE.CubicBezierCurve3(new THREE.Vector3(10.5, -6.4, 4), new THREE.Vector3(7.4, -1.4, 1.2), new THREE.Vector3(3.9, 0.9, 0.2), new THREE.Vector3(0.55, 0.1, 0));
  const pos = []; const col = []; const index = [];
  const p = new THREE.Vector3(); const d = new THREE.Vector3(); const side = new THREE.Vector3(); const up = new THREE.Vector3(); const z = new THREE.Vector3(0, 0.35, 1).normalize();
  const top = new THREE.Color('#1d4453'); const low = new THREE.Color('#e9ecdf'); const spot = new THREE.Color('#0c222b'); const c = new THREE.Color();
  for (let j = 0; j <= ROWS; j += 1) {
    const t = j / ROWS;
    curve.getPoint(t, p); curve.getTangent(t, d);
    side.crossVectors(d, z).normalize(); up.crossVectors(side, d).normalize();
    const tip = Math.sqrt(Math.max(0, 1 - ((t - 0.72) / 0.28) ** 2));
    const wide = (t < 0.72 ? 1.85 - 0.62 * t : 1.4 * tip) + 0.001; const thick = (0.62 - 0.32 * t) * (t < 0.72 ? 1 : tip) + 0.001;
    for (let i = 0; i <= SEG; i += 1) {
      const a = (i / SEG) * Math.PI * 2; const cs = Math.cos(a); const sn = Math.sin(a);
      const knob = 1 + 0.10 * (0.5 + 0.5 * Math.sin(t * 46)) * Math.max(0, -cs) ** 3; // bumps along the leading edge, like a humpback
      pos.push(p.x + side.x * cs * wide * knob + up.x * sn * thick, p.y + side.y * cs * wide * knob + up.y * sn * thick, p.z + side.z * cs * wide * knob + up.z * sn * thick);
      const edge = Math.max(0, -cs) ** 5 + Math.max(0, (t - 0.93) / 0.07) * 0.8;
      c.copy(low).lerp(top, THREE.MathUtils.smoothstep(sn, -0.35, 0.2)).lerp(low, Math.min(0.9, edge));
      c.lerp(spot, 0.55 * THREE.MathUtils.smoothstep(Math.sin(t * 31 + cs * 7) * Math.sin(cs * 11 - t * 19), 0.45, 0.8));
      col.push(c.r, c.g, c.b);
    }
  }
  for (let j = 0; j < ROWS; j += 1) for (let i = 0; i < SEG; i += 1) { const a = j * (SEG + 1) + i; const b = a + SEG + 1; index.push(a, a + 1, b, a + 1, b + 1, b); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(index); g.computeVertexNormals();
  return { g, curve };
};

const watch = (curve, at = 0.62) => {
   const p = curve.getPoint(at); const d = curve.getTangent(at);
  const group = new THREE.Group();
  const gold = new THREE.MeshStandardMaterial({ color: '#ffc53d', metalness: 0.55, roughness: 0.25, emissive: '#8a4a00', emissiveIntensity: 0.55 });
  const band = new THREE.Mesh(new THREE.TorusGeometry(1.0, 0.17, 10, 48), gold); band.scale.set(1.62, 0.52, 1.7);
  const face = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.68, 0.2, 32), gold);
  const dial = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.21, 32), new THREE.MeshStandardMaterial({ color: '#0b2a2e', roughness: 0.3, emissive: '#0d4a4f', emissiveIntensity: 0.6 }));
  const mark = new THREE.MeshBasicMaterial({ color: new THREE.Color('#fff4e0').multiplyScalar(1.2) });
  const hand = (len, rot) => { const m = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.03, len), mark); m.position.set(Math.sin(rot) * len / 2, 0.12, Math.cos(rot) * len / 2); m.rotation.y = rot; return m; };
  const top = new THREE.Group(); top.add(face, dial, hand(0.36, 0.6), hand(0.26, 2.6)); top.position.set(0, 0.56, 0); top.scale.setScalar(1.15); top.rotation.x = 0;
  const all = new THREE.Group(); all.add(band, top);
  // The dial sits on the side you can see: local y points at your eye, local z runs along the arm.
  const z = d.clone().normalize(); const y = new THREE.Vector3(0, 0.55, 1); y.addScaledVector(z, -y.dot(z)).normalize();
  all.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(y, z), y, z));
  group.add(all); group.position.copy(p);
  return group;
};

export const createFlippers = (stage) => {
  const { camera, scene } = stage;
  scene.add(camera);
  const rig = new THREE.Group(); camera.add(rig);
  const { g, curve } = flipperGeometry();
  const skin = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.42, clearcoat: 0.7, clearcoatRoughness: 0.25, side: THREE.DoubleSide, emissive: '#0a2a33', emissiveIntensity: 0.5 });
  const right = new THREE.Group(); right.add(new THREE.Mesh(g, skin));
  const mirrored = g.clone().scale(-1, 1, 1); mirrored.computeVertexNormals();
  const left = new THREE.Group(); left.add(new THREE.Mesh(mirrored, skin));
  const w = watch(curve); right.add(w);
  rig.add(left, right);
  // What he buys and can wear: a second watch, a ring, a tattoo.
  const onArm = (at, object) => {
    const p = curve.getPoint(at); const z = curve.getTangent(at).normalize(); const y = new THREE.Vector3(0, 0.55, 1); y.addScaledVector(z, -y.dot(z)).normalize();
    const g = new THREE.Group(); g.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(y, z), y, z)); g.position.copy(p); g.add(object); return g;
  };
  const second = new THREE.Group(); second.scale.x = -1; second.add(watch(curve, 0.58));
  const gem = build([part(ringOf(0.8, 0.13, 40), '#ffc53d', { s: [1.42, 0.56, 1.6], glow: 0.35, rough: 0.2 }), part(new THREE.OctahedronGeometry(0.42, 0), '#ff4fa3', { p: [0, 0.72, 0], s: [1, 0.85, 1], glow: 1.1, rough: 0.05 }), part(tube(0.34, 0.2, 0.2, 14), '#ffc53d', { p: [0, 0.45, 0], glow: 0.35, rough: 0.2 })]);
  const ring = new THREE.Group(); ring.scale.x = -1; ring.add(onArm(0.83, gem));
  const ink = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 1.75), print(380, 350, (c) => {
    c.clearRect(0, 0, 380, 350); c.fillStyle = '#e8203a'; c.strokeStyle = '#07191b'; c.lineWidth = 10; c.lineJoin = 'round';
    c.beginPath(); c.moveTo(190, 325); c.bezierCurveTo(-60, 150, 60, -30, 190, 80); c.bezierCurveTo(320, -30, 440, 150, 190, 325); c.fill(); c.stroke();
    c.fillStyle = '#fff4e0'; c.beginPath(); c.moveTo(20, 150); c.quadraticCurveTo(190, 110, 360, 150); c.lineTo(345, 235); c.quadraticCurveTo(190, 195, 35, 235); c.closePath(); c.fill(); c.stroke();
    c.fillStyle = '#07191b'; c.textAlign = 'center'; c.font = `78px ${FONT}`; c.fillText('Mom', 190, 205);
  }, { transparent: true, emissiveIntensity: 0.25, polygonOffset: true, polygonOffsetFactor: -4 }));
  ink.rotation.set(-Math.PI / 2, 0, 0); const spread = new THREE.Group(); spread.add(ink); spread.position.y = 0.6; spread.rotation.y = Math.PI / 2 + 0.5;
  const tattoo = onArm(0.43, spread); right.add(tattoo); left.add(second, ring);
  second.userData.at = curve.getPoint(0.58).multiply(new THREE.Vector3(-1, 1, 1)); ring.userData.at = curve.getPoint(0.83).multiply(new THREE.Vector3(-1, 1, 1));
  const wear = { watch: second, ring, tattoo }; const popT = {};
  for (const o of Object.values(wear)) o.visible = false;
  // Straw, glow stick, fishing line: the thread that makes the pull visible.
  const threadMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffd27a').multiplyScalar(1.5), transparent: true });
  const thread = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 6, 1, true), threadMat);
  thread.frustumCulled = false; scene.add(thread);
  const a = new THREE.Vector3(); const b = new THREE.Vector3(); const dir = new THREE.Vector3(); const Y = new THREE.Vector3(0, 1, 0);
  let phase = 0; let lift = 0;
  return {
    rig,
    wear: (id) => { if (!wear[id]) return false; wear[id].visible = true; popT[id] = 0; return true; },
    strip: () => { for (const o of Object.values(wear)) o.visible = false; },
    update: (dt, t, { top, v, hold, slam, show = false }) => {
      for (const [id, o] of Object.entries(wear)) if (o.visible && popT[id] < 2) { popT[id] += dt; const k = popT[id]; const s = 1 + 1.4 * Math.exp(-k * 5) * Math.cos(k * 14); o.scale.set(id === 'tattoo' ? s : -s, s, s); if (o.userData.at) o.position.copy(o.userData.at).multiplyScalar(1 - s); }
      const half = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * 12; const tall = camera.aspect < 0.8;
      const s = tall ? 0.62 : 1;
      lift += ((show ? (tall ? 7.2 : 4.6) : hold ? 0 : -3.4) + (slam ? 1.6 : 0) - lift) * (1 - Math.exp(-dt * 10));
      rig.position.set(0, -half + (tall ? 1.9 : 1.25) + lift + 0.08 * Math.sin(t * 1.1), -12); rig.scale.setScalar(s);
      phase += v * dt * 26; // hand over hand
      const swing = Math.sin(phase) * Math.min(1, Math.abs(v) * 9);
      right.position.set(0, swing * 0.55, 0); left.position.set(0, -swing * 0.55, 0);
      const open = slam ? 0.5 : 0; right.rotation.z += (open * -1 + swing * 0.05 - right.rotation.z) * Math.min(1, dt * 14); left.rotation.z += (open + swing * 0.05 - left.rotation.z) * Math.min(1, dt * 14);
      camera.updateMatrixWorld();
      a.set(0, top + 1.5, 0); b.set(0, 0.2, 0.1); rig.localToWorld(b);
      dir.subVectors(b, a); const len = dir.length();
      thread.position.copy(a).addScaledVector(dir, 0.5); thread.quaternion.setFromUnitVectors(Y, dir.normalize()); thread.scale.set(0.035, len, 0.035);
      threadMat.opacity += ((slam || !hold ? 0 : 0.85) - threadMat.opacity) * Math.min(1, dt * 16); thread.visible = threadMat.opacity > 0.02;
    },
  };
};

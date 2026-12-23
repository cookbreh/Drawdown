import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Small kit for building things out of simple bodies: every finished thing is one mesh with painted corners.
const paint = new THREE.Color();
export const part = (geometry, color, { p = [0, 0, 0], r = [0, 0, 0], s = [1, 1, 1], glow = 0, rough = 0.5 } = {}) => {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
  const size = typeof s === 'number' ? [s, s, s] : s;
  g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...p), new THREE.Quaternion().setFromEuler(new THREE.Euler(...r)), new THREE.Vector3(...size)));
  const n = g.attributes.position.count; const col = new Float32Array(n * 3); const look = new Float32Array(n * 2);
  for (let i = 0; i < n; i += 1) {
    if (typeof color === 'function') color(paint, g.attributes.position.getX(i), g.attributes.position.getY(i), g.attributes.position.getZ(i)); else paint.set(color);
    paint.toArray(col, i * 3); look[i * 2] = glow; look[i * 2 + 1] = rough;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setAttribute('aLook', new THREE.BufferAttribute(look, 2));
  return g;
};

const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5 });
material.onBeforeCompile = (shader) => {
  shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aLook; varying vec2 vLook;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLook = aLook;');
  shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vLook;')
    .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vLook.y;')
    .replace('#include <emissivemap_fragment>', `totalEmissiveRadiance += vColor.rgb * vLook.x;
      totalEmissiveRadiance += vColor.rgb * 0.30 * pow(1.0 - max(dot(normalize(vViewPosition), normal), 0.0), 2.5);`);
};
export const build = (parts) => { const mesh = new THREE.Mesh(mergeGeometries(parts), material); mesh.frustumCulled = false; return mesh; };

export const ball = (r, w = 26, h = 18) => new THREE.SphereGeometry(r, w, h);
export const tube = (r1, r2, h, n = 24, open = false) => new THREE.CylinderGeometry(r1, r2, h, n, 1, open);
export const pill = (r, l, n = 14) => new THREE.CapsuleGeometry(r, l, 6, n);
export const cone = (r, h, n = 20) => new THREE.ConeGeometry(r, h, n);
export const ringOf = (r, t, n = 32) => new THREE.TorusGeometry(r, t, 10, n);
export const turned = (points, n = 40) => new THREE.LatheGeometry(points.map(([x, y]) => new THREE.Vector2(x, y)), n);
// A flat outline made thick, with rounded edges. Lies on the ground (x, z), grows upwards.
export const slab = (points, height, round = 0.1, smooth = true) => {
  const shape = new THREE.Shape(); const list = points.map(([x, z]) => new THREE.Vector2(x, z));
  shape.moveTo(list[0].x, list[0].y);
  if (smooth) shape.splineThru([...list.slice(1), list[0]]); else for (const q of list.slice(1)) shape.lineTo(q.x, q.y);
  const g = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: true, bevelSize: round, bevelThickness: round, bevelSegments: 3, curveSegments: 14 });
  g.rotateX(Math.PI / 2); g.translate(0, height, 0);
  return g;
};
export const box = (w, h, d, round = 0.08) => { const g = slab([[-w / 2 + round, -d / 2 + round], [w / 2 - round, -d / 2 + round], [w / 2 - round, d / 2 - round], [-w / 2 + round, d / 2 - round]], h - round * 2, round, false); g.translate(0, -h / 2 + round, 0); return g; };

// A printed sign.
export const print = (w, h, draw, options = {}) => {
  const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h });
  draw(canvas.getContext('2d'), w, h);
  const map = new THREE.CanvasTexture(canvas); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
  return new THREE.MeshStandardMaterial({ map, roughness: 0.7, emissive: '#ffffff', emissiveMap: map, emissiveIntensity: 0.35, ...options });
};
export const FONT = '"Bagel Fat One", "Arial Rounded MT Bold", "Trebuchet MS", sans-serif';

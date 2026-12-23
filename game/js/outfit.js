import * as THREE from 'three';
import { loadModel as fetchModel } from './models.js';
import { PAL } from './palette.js';

const LOOK = {
  cloth: { roughness: 0.92, metalness: 0 }, rubber: { roughness: 0.55, metalness: 0 }, gold: { roughness: 0.22, metalness: 1 },
  metal: { roughness: 0.28, metalness: 1 }, wax: { roughness: 0.35, metalness: 0 }, glow: {},
};

const SOLID_GOLD = '#ffc21a'; // the only hoodie made of metal

// Hats hang on the head bone; hoodie colours repaint only the yellow parts of the baked vertex colours.
// Started before the hero exists, so both files download at the same time.
export const loadHats = () => fetchModel('hats').catch((e) => {
  console.info('no hats available', e.message);
  return null;
});

export const createOutfit = (hero, file) => {
  const hats = new Map();
  let current = null; let worn = ''; let time = 0;
  const { hairTop } = hero.bones;
  const nodes = file ? file.scene.children.flatMap((n) => (n.name.startsWith('hat_') ? [n] : n.children)) : [];
  for (const hat of nodes.filter((n) => n.name.startsWith('hat_'))) {
    hat.traverse((n) => {
      if (!n.isMesh) return;
      const { name } = n.material;
      Object.assign(n.material, LOOK[name] || LOOK.cloth, { vertexColors: true });
      if (name === 'glow') n.material.color.setScalar(1.35); // unlit, so brightness comes from the colour itself
      n.castShadow = name !== 'glow'; n.frustumCulled = false;
    });
    hat.visible = false;
    hero.head.add(hat);
    hats.set(hat.name.slice(4), hat);
  }

  const cloth = [];
  hero.group.traverse((n) => {
    if (!n.isMesh || n.material?.name !== 'hoodie' || !n.geometry.attributes.color) return;
    const src = n.geometry.attributes.color;
    const base = new Float32Array(src.count * 3);
    for (let i = 0; i < src.count; i++) { base[i * 3] = src.getX(i); base[i * 3 + 1] = src.getY(i); base[i * 3 + 2] = src.getZ(i); }
    const attr = new THREE.BufferAttribute(new Float32Array(base), 3);
    n.geometry.setAttribute('color', attr);
    cloth.push({ base, attr, material: n.material, plain: { roughness: n.material.roughness, metalness: n.material.metalness } });
  });
  const yellow = PAL.hoodie;
  const len = Math.hypot(yellow.r, yellow.g, yellow.b);
  const paint = (hex) => {
    const to = new THREE.Color(hex);
    const shiny = hex === SOLID_GOLD;
    for (const { base, attr, material, plain } of cloth) {
      Object.assign(material, shiny ? { roughness: 0.24, metalness: 1 } : plain);
      const out = attr.array;
      for (let i = 0; i < base.length; i += 3) {
        const [r, g, b] = [base[i], base[i + 1], base[i + 2]];
        const l = Math.hypot(r, g, b) || 1e-5;
        const same = (r * yellow.r + g * yellow.g + b * yellow.b) / (l * len);
        const k = THREE.MathUtils.smoothstep(same, 0.95, 0.985); // prints and strings keep their colour
        const s = l / len;
        out[i] = r + (to.r * s - r) * k; out[i + 1] = g + (to.g * s - g) * k; out[i + 2] = b + (to.b * s - b) * k;
      }
      attr.needsUpdate = true;
    }
  };

  let painted = '#f6b62d';
  return {
    hats,
    wear: (hat, color) => {
      if (current) current.visible = false;
      current = hats.get(hat) || null; worn = current ? hat : '';
      if (current) current.visible = true;
      if (color && color !== painted) { painted = color; paint(color); }
    },
    update: (dt, speed) => {
      if (!current) return;
      // The hair springs up on landings: keep it under the hat.
      if (worn === 'beanie') hairTop.scale.set(0.8, 0.4, 0.8);
      else if (worn !== 'halo') hairTop.scale.y = Math.min(hairTop.scale.y, 1);
      time += dt;
      const prop = current.getObjectByName('propeller');
      if (prop) prop.rotation.y += dt * (5 + speed * 2.5);
      const flame = current.getObjectByName('flame');
      if (flame) { flame.scale.set(1, 1 + Math.sin(time * 23) * 0.12 + Math.sin(time * 37) * 0.08, 1); flame.rotation.z = Math.sin(time * 9) * 0.12; }
    },
  };
};

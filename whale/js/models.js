import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const decode = (text) => {
  if (Uint8Array.fromBase64) return Uint8Array.fromBase64(text);
  const raw = atob(text); const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
};

// The models travel as text (see tools/pack.mjs), because a shared page does not hand out .glb files.
export const loadModel = async (name) => {
  const res = await fetch(new URL(`../assets/${name}.json`, import.meta.url));
  if (!res.ok) throw new Error(`model ${name}: ${res.status}`);
  const { data } = await res.json();
  return new GLTFLoader().parseAsync(decode(data).buffer, '');
};

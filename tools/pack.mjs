// Packs the 3D models as JSON text: a published page hands .glb files to its owner only, but .json to everybody.
// node tools/pack.mjs   (run after every model build; tests/pack.test.mjs fails when the packed files are old)
import { readFile, writeFile } from 'node:fs/promises';

export const MODELS = ['degen', 'hats', 'whale', 'dog'];
export const packed = (glb) => JSON.stringify({ format: 'glb, base64', data: glb.toString('base64') });
const at = (file) => new URL(`../game/assets/${file}`, import.meta.url);
if (process.argv[1]?.endsWith('pack.mjs')) {
  for (const name of MODELS) {
    const glb = await readFile(at(`${name}.glb`));
    await writeFile(at(`${name}.json`), packed(glb));
    console.log(name, glb.length, 'bytes packed');
  }
}

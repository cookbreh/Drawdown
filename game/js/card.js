// "Beat this idiot": a picture of the result to send to a friend, and a short code for the same chart.
const ABC = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'; // no 0, 1, I, L, O: people read these codes to each other
export const SEEDS = 1e6;
// Where friends can play. Empty until the owner decides to share the page: then it appears on the picture and in the copied text.
export const HOME = '';

// Seed and twist fit into five characters.
export const codeOf = (seed, twist, twists) => {
  let n = (seed % SEEDS) * (twists.length + 1) + twists.indexOf(twist) + 1;
  let out = '';
  for (let i = 0; i < 5; i++) { out = ABC[n % ABC.length] + out; n = Math.floor(n / ABC.length); }
  return out;
};
export const readCode = (text, twists) => {
  const chars = String(text).toUpperCase().replace(/[^0-9A-Z]/g, '');
  if (chars.length !== 5 || [...chars].some((k) => !ABC.includes(k))) return null;
  const n = [...chars].reduce((sum, k) => sum * ABC.length + ABC.indexOf(k), 0);
  const seed = Math.floor(n / (twists.length + 1));
  return seed < SEEDS ? { seed, twist: twists[n % (twists.length + 1) - 1] || null } : null;
};

const W = 1080; const H = 1350; const SHOT = 830;
export const SHOT_SIZE = [W, SHOT];
const DISPLAY = '"Bagel Fat One", system-ui, sans-serif';
const TEXT = 'Figtree, system-ui, sans-serif';
const INK = '#07191b'; const CREAM = '#fff4e0';

const fans = (n) => (n < 1e4 ? n.toLocaleString('en-US') : n < 1e6 ? `${(n / 1e3).toFixed(1)}K` : `${(n / 1e6).toFixed(1)}M`);
const wrap = (g, text, width) => {
  const lines = [''];
  for (const word of text.split(' ')) {
    const next = lines.at(-1) ? `${lines.at(-1)} ${word}` : word;
    if (g.measureText(next).width > width && lines.at(-1)) lines.push(word); else lines[lines.length - 1] = next;
  }
  return lines;
};
const outlined = (g, text, x, y, fill, edge = 14) => {
  g.lineJoin = 'round'; g.lineWidth = edge; g.strokeStyle = INK; g.strokeText(text, x, y); g.fillStyle = fill; g.fillText(text, x, y);
};
const rounded = (g, x, y, w, h, r) => { g.beginPath(); g.roundRect(x, y, w, h, r); };
const picture = (src) => new Promise((resolve) => { const i = new Image(); i.onload = () => resolve(i); i.onerror = () => resolve(null); i.src = src; });

// `shot` is a fresh render of the scene, `d` what the end screen shows.
export const drawCard = async (shot, d) => {
  await Promise.all([document.fonts?.load(`80px ${DISPLAY}`), document.fonts?.load(`700 30px ${TEXT}`)]).catch(() => {});
  const face = await picture((getComputedStyle(document.documentElement).getPropertyValue('--face').match(/url\(["']?(.*?)["']?\)/) || [])[1] || '');
  const canvas = Object.assign(document.createElement('canvas'), { width: W, height: H });
  const g = canvas.getContext('2d');
  g.fillStyle = INK; g.fillRect(0, 0, W, H);
  g.drawImage(shot, 0, 0, W, SHOT);
  const x = 56; const w = W - 112;
  g.font = `600 37px ${TEXT}`; const said = wrap(g, d.post.text, w - 88);
  g.font = `44px ${DISPLAY}`; const truth = wrap(g, d.post.reality, w - 88);
  const top = 150 + said.length * 48; const low = 92 + truth.length * 52;
  const base = Math.min(SHOT, H - 170 - top - low); // a long post takes its room from the picture, not from the code
  const fade = g.createLinearGradient(0, base - 330, 0, base);
  fade.addColorStop(0, 'rgb(7 25 27 / 0)'); fade.addColorStop(1, INK);
  g.fillStyle = fade; g.fillRect(0, base - 330, W, SHOT - base + 331);

  g.textBaseline = 'alphabetic';
  g.font = `58px ${DISPLAY}`; outlined(g, 'One More Candle', 56, 100, CREAM);

  const money = { rekt: '#ff4d5e', sold: '#ffc53d', moon: '#ffc53d' }[d.kind];
  g.font = `64px ${DISPLAY}`; outlined(g, d.headline, 56, base - 128, CREAM);
  g.font = `112px ${DISPLAY}`; outlined(g, d.amount, 56, base - 12, d.loss ? '#b9c4c2' : money, 18);
  const wide = g.measureText(d.amount).width;
  g.font = `600 32px ${TEXT}`; g.fillStyle = CREAM; g.globalAlpha = 0.85; g.fillText(d.lasted, 56 + wide + 34, base - 16); g.globalAlpha = 1;

  // What he posted, what really happened.
  const y = base + 34;
  g.fillStyle = '#10383a'; rounded(g, x, y, w, top + low, 34); g.fill();
  g.fillStyle = '#fffaf0'; rounded(g, x, y, w, top, [34, 34, 0, 0]); g.fill();
  g.beginPath(); // wax dripping over the truth
  for (const [dx, r, len] of [[w - 70, 13, 40], [w - 118, 17, 66], [w - 172, 12, 30], [w - 224, 15, 48]]) g.roundRect(x + dx - r, y + top - r, r * 2, len + r, r);
  g.fill();
  if (face) { g.save(); g.beginPath(); g.arc(x + 82, y + 74, 38, 0, 7); g.clip(); g.fillStyle = '#0d4a4f'; g.fill(); g.drawImage(face, x + 44, y + 36, 76, 76); g.restore(); }
  g.fillStyle = INK; g.font = `800 32px ${TEXT}`; g.fillText(d.post.name, x + 140, y + 68);
  g.fillStyle = '#6d6350'; g.font = `500 28px ${TEXT}`; g.fillText(`@${d.post.handle}${d.fans > 99 ? `, ${fans(d.fans)} followers` : ''}`, x + 140, y + 104);
  g.fillStyle = INK; g.font = `600 37px ${TEXT}`; said.forEach((t, i) => g.fillText(t, x + 44, y + 172 + i * 48));
  g.fillStyle = '#9fc9bd'; g.font = `600 28px ${TEXT}`; g.fillText('What actually happened', x + 44, y + top + 52);
  g.fillStyle = CREAM; g.font = `44px ${DISPLAY}`; truth.forEach((t, i) => g.fillText(t, x + 44, y + top + 106 + i * 52));

  // The dare.
  const foot = H - 54;
  g.font = `52px ${DISPLAY}`; g.fillStyle = CREAM; g.fillText('Beat this idiot', x, foot);
  g.font = `800 50px ${TEXT}`; const cw = g.measureText(d.code).width;
  if (HOME) { g.font = `600 24px ${TEXT}`; g.globalAlpha = 0.8; g.fillText(HOME.replace('https://', ''), x, foot + 36); g.globalAlpha = 1; g.font = `800 50px ${TEXT}`; }
  g.fillStyle = '#17c964'; rounded(g, W - 56 - cw - 52, foot - 56, cw + 52, 78, 24); g.fill();
  g.fillStyle = INK; g.fillText(d.code, W - 56 - cw - 26, foot);
  g.font = `600 28px ${TEXT}`; g.fillStyle = CREAM; g.globalAlpha = 0.8; g.textAlign = 'right'; g.fillText('Same chart, code', W - 56 - cw - 76, foot - 8);
  return canvas;
};

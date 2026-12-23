import * as THREE from 'three';

const c = (hex) => new THREE.Color(hex);

// One light story: cold moonlit teal above, hot molten crimson below.
export const PAL = {
  skyTop: c('#04161a'),
  skyMid: c('#0d4a4f'),
  skyLow: c('#e88a6a'),
  horizon: c('#ffb58a'),
  fog: c('#7a4a45'),
  moon: c('#fff1d6'),
  seaDeep: c('#5c0612'),
  sea: c('#c3142a'),
  seaHot: c('#ff5a36'),
  green: c('#17c964'),
  greenDeep: c('#04713a'),
  greenGlow: c('#7dffb0'),
  red: c('#f0263c'),
  redDeep: c('#7d0a1c'),
  redGlow: c('#ff8a6b'),
  flame: c('#ffd27a'),
  gold: c('#ffc53d'),
  hoodie: c('#f6b62d'),
  skin: c('#e9b99b'),
  cream: c('#fff4e0'),
  ink: c('#07191b'),
};

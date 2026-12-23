import * as THREE from 'three';
import { PAL } from './palette.js';

// Event effects in wax, fire and gold.
// Every particle is stateless: a burst writes its birth state once into a ring buffer and the vertex
// shader evaluates drag, gravity and swirl from its age. The CPU does nothing for living particles.
// Instance layout (5 vec4): iA position, birth | iB velocity, life | iC colour, size
//                           iD gravity, drag, seed, kind | iE swirl, drift x, stretch, extra
const STRIDE = 20;
const TAU = Math.PI * 2;
// The candle from candles.previewGod: 72 units tall at k = 1, 7.8 wide, 8.4 deep.
const GOD = { height: 72, halfW: 3.9, halfD: 4.2 };

// powp: a base that lands a hair below zero (sin(pi), 1 - k at the end of a life, 1 - dot(n, v), or a
// varying extrapolated by MSAA) makes pow() return NaN, and bloom spreads one NaN over the whole screen.
const SAFE = `
  float powp(float x, float p){ return pow(max(x, 1e-4), p); }
  vec3 dirOf(vec3 v){ return v / max(length(v), 1e-5); }
  vec4 outc(vec3 c, float a){ return vec4(clamp(c, 0.0, 40.0), clamp(a, 0.0, 1.0)); }`;

const HEAD = `${SAFE}
  uniform float uTime, uFogD; uniform vec3 uFog, uSun, uSunCol, uSkyC, uHazeC, uSeaC;
  float fogAt(float d){ float f = uFogD * d; return 1.0 - exp(-f * f); }`;

const MOTION = `
  attribute vec4 iA, iB, iC, iD, iE;
  vec3 posAt(float t){
    float k = max(iD.y, 0.15), e = (1.0 - exp(-k * t)) / k;
    vec3 d = iB.xyz * e;
    d.y -= iD.x * (t - e) / k;
    float a = iE.x * t, c = cos(a), s = sin(a);
    d.xz = vec2(c * d.x - s * d.z, s * d.x + c * d.z);
    d.x += iE.y * t;
    return iA.xyz + d;
  }
  vec3 spin(vec3 v, vec3 k, float a){ float c = cos(a), s = sin(a); return v * c + cross(k, v) * s + k * dot(k, v) * (1.0 - c); }`;

// Small studio copy of the game sky, so wax and gold mirror the same world without an env map fetch.
const SHADE = `
  vec3 envAt(vec3 r){
    vec3 c = mix(uHazeC, uSkyC, smoothstep(0.02, 0.45, r.y));
    c = mix(uSeaC, c, smoothstep(-0.22, 0.06, r.y));
    return c + uSunCol * 0.9 * smoothstep(0.9, 0.965, dot(r, uSun));
  }
  vec3 wax(vec3 n, vec3 v, vec3 base, float glow){
    float ndv = max(dot(n, v), 0.0), wrap = max((dot(n, uSun) + 0.5) / 1.5, 0.0);
    vec3 amb = mix(uSeaC * 1.1 + 0.12, uSkyC + 0.42, n.y * 0.5 + 0.5);
    vec3 c = base * (uSunCol * wrap * wrap * 0.6 + amb * 0.55);
    // Light travels through thin wax, so edges get more saturated instead of darker.
    c += base * base * powp(1.0 - ndv, 1.6) * 1.1;
    c += envAt(reflect(-v, n)) * (0.045 + 0.5 * powp(1.0 - ndv, 4.0));
    c += uSunCol * powp(max(dot(n, dirOf(uSun + v)), 0.0), 110.0) * 0.9;
    return c + base * glow;
  }
  vec3 gold(vec3 n, vec3 v, vec3 base){
    vec3 r = reflect(-v, n);
    float f = powp(1.0 - max(dot(n, v), 0.0), 4.0);
    vec3 e = envAt(r) * 1.15 + uSunCol * 0.55 * smoothstep(0.35, 0.6, r.y) * smoothstep(0.95, 0.7, r.y);
    vec3 c = mix(base, vec3(1.0), f * 0.6) * e + base * 0.16;
    return c + mix(base, vec3(1.0), 0.4) * uSunCol * powp(max(dot(n, dirOf(uSun + v)), 0.0), 60.0) * 1.3;
  }`;

const DEAD = 'gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return;';

const DROP_VERT = `${HEAD}${MOTION}
  varying vec3 vN, vW, vC; varying float vGlow, vFog;
  void main(){
    float age = uTime - iA.w, k = age / iB.w;
    if (age < 0.0 || k >= 1.0) { ${DEAD} }
    vec3 c = posAt(age), vel = (c - posAt(age - 0.016)) / 0.016;
    float sp = length(vel);
    vec3 a = sp > 0.05 ? vel / sp : vec3(0.0, 1.0, 0.0);
    vec3 b = dirOf(cross(a, abs(a.y) > 0.9 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0))), d = cross(b, a);
    float s = 1.0 + min(sp * 0.075 * iE.z, 1.7), r = inversesqrt(s);
    // Slow globs wobble, fast ones pull into teardrops with the tail behind.
    float wob = 0.16 * sin(age * 21.0 + iD.z * 40.0) * exp(-sp * 0.12);
    float tail = smoothstep(0.35, -1.0, position.y) * min(s - 1.0, 1.0);
    float tr = r * (1.0 + wob) * mix(1.0, 0.16, tail);
    vec3 l = vec3(position.x * tr, position.y * s * (1.0 - wob), position.z * tr);
    vec3 n = dirOf(vec3(position.x, position.y * r / s - 0.35 * tail * length(position.xz), position.z));
    float size = iC.w * smoothstep(0.0, 0.05, age + 0.012) * (1.0 - smoothstep(0.72, 1.0, k));
    c += (b * l.x + a * l.y + d * l.z) * size;
    vN = b * n.x + a * n.y + d * n.z;
    vW = c; vC = iC.rgb; vGlow = iE.w;
    vec4 mv = viewMatrix * vec4(c, 1.0);
    vFog = fogAt(-mv.z);
    gl_Position = projectionMatrix * mv;
  }`;
const DROP_FRAG = `${HEAD}${SHADE}
  varying vec3 vN, vW, vC; varying float vGlow, vFog;
  void main(){
    vec3 v = dirOf(cameraPosition - vW);
    // Negative glow marks molten gold.
    vec3 c = vGlow < 0.0 ? gold(dirOf(vN), v, vC) : wax(dirOf(vN), v, vC, vGlow);
    gl_FragColor = outc(mix(c, uFog, vFog), 1.0);
  }`;

// Kinds: 0 spark (streak between two moments of its own path), 1 ember, 2 four-point glint, 3 ray burst,
// 4 ray fan (upper half only, for bursts that stand on a candle).
// Additive light stays off the hero: vH is the offset from his middle on screen, in units of his own
// outline, so his face and hoodie keep their contrast however much is going on around him.
const SPARK_VERT = `${HEAD}${MOTION}
  uniform vec3 uHero;
  varying vec2 vP, vH; varying vec3 vC; varying vec4 vI;
  void main(){
    float age = uTime - iA.w, k = age / iB.w;
    if (age < 0.0 || k >= 1.0) { ${DEAD} }
    vec4 mv = viewMatrix * vec4(posAt(age), 1.0);
    float fade = 1.0 - k, kind = iD.w, size = iC.w;
    vP = position.xy;
    if (kind < 0.5) {
      float back = min(0.045 * iE.z, age);
      // The tail ignores the inherited run speed: the camera shares it, so it should not smear.
      vec4 m0 = viewMatrix * vec4(posAt(age - back) + vec3(iE.y * back, 0.0, 0.0), 1.0);
      vec2 d = mv.xy - m0.xy; float len = length(d);
      vec2 a = len > 1e-4 ? d / len : vec2(0.0, 1.0);
      float w = size * (0.35 + 0.65 * fade);
      float y = position.y;
      mv = mix(m0, mv, y * 0.5 + 0.5);
      mv.xy += a * y * w + vec2(-a.y, a.x) * position.x * w;
    } else if (kind < 1.5) {
      vec3 sway = 0.12 * vec3(sin(age * 5.0 + iD.z * 60.0), 0.0, cos(age * 4.3 + iD.z * 44.0));
      mv.xyz += mat3(viewMatrix) * sway * k;
      mv.xy += position.xy * size;
    } else {
      float pop = kind < 2.5 ? max(sin(min(k * 1.25, 1.0) * 3.14159), 0.0) : 0.35 + 0.65 * (1.0 - powp(1.0 - k, 3.0));
      float a = kind < 2.5 ? (iD.z - 0.5) * 0.7 + k * 0.6 : kind < 3.5 ? iD.z * 6.0 : 0.0, c = cos(a), s = sin(a);
      mv.xy += mat2(c, s, -s, c) * position.xy * size * pop;
    }
    vC = iC.rgb * (1.0 - fogAt(-mv.z)); vI = vec4(k, kind, iD.z, age);
    vec3 hv = (viewMatrix * vec4(uHero, 1.0)).xyz;
    vH = (mv.xy * (hv.z / min(mv.z, -0.1)) - hv.xy) / vec2(0.95, 1.35);
    gl_Position = projectionMatrix * mv;
  }`;
const SPARK_FRAG = `${SAFE}
  varying vec2 vP, vH; varying vec3 vC; varying vec4 vI;
  void main(){
    float r = length(vP), k = vI.x; vec3 c;
    if (vI.y < 0.5) {
      float x = abs(vP.x), t = vP.y * 0.5 + 0.5;
      float body = smoothstep(1.0, 0.25, x / max(0.15 + 0.85 * t, 0.05)) * smoothstep(0.0, 0.85, t) * smoothstep(1.0, 0.86, t);
      float hot = body * smoothstep(0.55, 0.0, x) * smoothstep(0.45, 0.95, t);
      c = (vC * 1.15 * body + (vC * 1.0 + 0.1) * hot * 1.6) * (1.0 - k * k);
    } else if (vI.y < 1.5) {
      if (r > 1.0) discard;
      float tw = 0.7 + 0.3 * sin(vI.w * 19.0 + vI.z * 70.0);
      c = (vC * exp(-r * r * 5.0) + (vC + 0.4) * smoothstep(0.42, 0.2, r)) * tw * smoothstep(0.0, 0.12, k) * (1.0 - k);
    } else if (vI.y < 2.5) {
      vec2 a = abs(vP);
      float s = powp(max(0.0, 1.0 - a.x - a.y * 9.0), 1.3) + powp(max(0.0, 1.0 - a.y - a.x * 9.0), 1.3);
      vec2 d = abs(vec2(vP.x + vP.y, vP.x - vP.y)) * 1.25;
      s += 0.55 * (max(0.0, 1.0 - d.x - d.y * 11.0) + max(0.0, 1.0 - d.y - d.x * 11.0));
      c = vC * s * 2.0 + vec3(1.0, 0.95, 0.85) * exp(-r * r * 70.0) * 2.6;
    } else {
      if (r > 1.0) discard;
      float a = atan(vP.y, vP.x + 1e-5), n = sin(a * 13.0 + vI.z * 9.0) * 0.5 + sin(a * 29.0 - vI.z * 31.0) * 0.5;
      float ray = smoothstep(0.15, 0.8, n) * smoothstep(1.0, 0.45, r) * smoothstep(0.3 + k * 0.5, 0.5 + k * 0.6, r);
      if (vI.y > 3.5) ray *= smoothstep(0.08, 0.5, vP.y) * 0.75;
      c = vC * ray * (1.0 - k) * 1.3;
    }
    float clear = smoothstep(0.7, 1.55, length(vH));
    c *= mix(vI.y < 1.5 ? 0.06 : 0.16, 1.0, clear);
    gl_FragColor = outc(c, 1.0);
  }`;

const SMOKE_VERT = `${HEAD}${MOTION}
  varying vec2 vP; varying vec3 vC, vW, vR, vU; varying vec4 vI; varying float vFog;
  void main(){
    float age = uTime - iA.w, k = age / iB.w;
    if (age < 0.0 || k >= 1.0) { ${DEAD} }
    vec3 c = posAt(age);
    vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
    float size = iC.w * (0.45 + 0.55 * (1.0 - powp(1.0 - k, 3.0)));
    vW = c + (right * position.x + up * position.y) * size;
    vP = position.xy; vC = iC.rgb; vR = right; vU = up; vI = vec4(k, iD.z, iE.w, iE.z);
    vec4 mv = viewMatrix * vec4(vW, 1.0);
    vFog = fogAt(-mv.z);
    gl_Position = projectionMatrix * mv;
  }`;
const SMOKE_FRAG = `${HEAD}
  varying vec2 vP; varying vec3 vC, vW, vR, vU; varying vec4 vI; varying float vFog;
  float h2(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
  float n2(vec2 x){ vec2 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y); }
  void main(){
    float r2 = dot(vP, vP); if (r2 > 1.0) discard;
    float k = vI.x; vec2 q = vP * 1.7 + vI.y * 37.0 + vec2(0.0, -k * 0.7);
    float n = n2(q * 1.3) * 0.62 + n2(q * 3.1) * 0.38;
    // Billows are carved out of a ball and eaten from the rim, so puffs dissolve instead of just fading.
    float dens = 1.0 - r2 * 0.95 + (n - 0.5) * 1.15 - k * 0.72;
    float a = smoothstep(0.12, 0.42, dens);
    float z = sqrt(max(1.0 - r2, 0.0));
    vec2 b = vP + (vec2(n2(q * 1.3 + vec2(0.35, 0.0)), n2(q * 1.3 + vec2(0.0, 0.35))) - n) * -1.5;
    vec3 nn = dirOf(vR * b.x + vU * b.y + cross(vR, vU) * (z + 0.15));
    float lit = max(dot(nn, uSun) * 0.5 + 0.5, 0.0);
    vec3 c = vC * (uSunCol * lit * lit * 0.55 + mix(uSeaC * 1.2 + 0.1, uSkyC + 0.35, nn.y * 0.5 + 0.5) * 0.75);
    a *= vI.w * (1.0 - smoothstep(0.5, 1.0, k)) * smoothstep(0.0, 0.05, k);
    // Soft contact with the candle top (its height is stored per puff), no hard cut line.
    a *= smoothstep(0.0, 0.32, vW.y - vI.z);
    gl_FragColor = outc(mix(c, uFog, vFog), a);
  }`;

// Rings, crowns and hoops: a closed tube whose section grows into a wall with fingers.
// iB = (radius from, radius to, wall height, life)  iC = colour, thickness
// iD = (fingers, lean, seed, kind 0 wax / 1 gold)   iE = (tilt, drift x, vertical travel, squareness)
const RING_VERT = `${HEAD}
  attribute vec4 iA, iB, iC, iD, iE;
  varying vec3 vN, vW, vC; varying vec3 vI; varying float vFog, vH;
  float gK, gAge;
  vec3 surf(vec2 q){
    float th = q.x * 6.2831853, ph = q.y * 6.2831853, seed = iD.z * 50.0;
    float ease = 1.0 - powp(1.0 - gK, 2.6);
    float R = mix(iB.x, iB.y, ease);
    float rise = powp(max(sin(min(gK * 1.12, 1.0) * 3.14159), 0.0), 0.8);
    float n = iD.x, wob = sin(th * n + seed) * 0.5 + sin(th * (n * 0.6 + 1.0) - seed * 1.7) * 0.32 + sin(th * 2.0 + seed) * 0.18;
    float finger = powp(clamp(0.52 + 0.56 * wob, 0.0, 1.0), 3.2);
    float H = iB.z * rise * (0.34 + 1.1 * finger);
    float top = 0.5 - 0.5 * cos(ph), wall = clamp(iB.z * 1.6, 0.0, 1.0);
    float thick = iC.w * (1.0 - gK * gK) * smoothstep(0.0, 0.08, gK + 0.03) * (1.0 + 0.16 * wob * (1.0 - iD.w));
    // Thin sheet in the middle, a fat bead at each finger tip.
    thick *= mix(1.0, 0.34 + 0.66 * powp(abs(2.0 * top - 1.0), 1.5) + 0.75 * finger * smoothstep(0.7, 1.0, top), wall);
    float cs = cos(th), sn = sin(th);
    float sq = mix(1.0, powp(powp(abs(cs), 6.0) + powp(abs(sn), 6.0), -1.0 / 6.0), iE.w);
    float fold = 0.05 * sin(th * n * 2.0 + seed) + 0.03 * sin(th * n * 3.3 - seed);
    float r = R * sq * (1.0 + (0.035 * wob + fold * wall * top) * (1.0 - iD.w)) + iD.y * H * top * top + sin(ph) * thick;
    vec3 p = vec3(cs * r, H * top - cos(ph) * thick, sn * r);
    float c = cos(iE.x), s = sin(iE.x);
    p.xy = vec2(c * p.x - s * p.y, s * p.x + c * p.y);
    return p;
  }
  void main(){
    gAge = uTime - iA.w; gK = gAge / iB.w;
    if (gAge < 0.0 || gK >= 1.0) { ${DEAD} }
    vec3 p = surf(uv), du = surf(uv + vec2(0.004, 0.0)) - p, dv = surf(uv + vec2(0.0, 0.02)) - p;
    vN = dirOf(cross(dv, du) + 1e-9);
    p += iA.xyz; p.x += iE.y * gAge; p.y += iE.z * (1.0 - powp(1.0 - gK, 2.0));
    vH = (p.y - iA.y) / max(iB.z, 0.2);
    vW = p; vC = iC.rgb; vI = vec3(gK, iD.w, step(1.0, iB.z));
    vec4 mv = viewMatrix * vec4(p, 1.0);
    vFog = fogAt(-mv.z);
    gl_Position = projectionMatrix * mv;
  }`;
const RING_FRAG = `${HEAD}${SHADE}
  uniform vec3 uEmber;
  varying vec3 vN, vW, vC; varying vec3 vI; varying float vFog, vH;
  void main(){
    vec3 v = dirOf(cameraPosition - vW), n = dirOf(vN);
    float heat = powp(1.0 - vI.x, 3.0);
    vec3 c = vI.y > 0.5 ? gold(n, v, vC) + vC * heat * 0.6 : wax(n, v, vC, 0.05 + heat * 0.8);
    // Red wax comes out of the sea still burning: orange at the root, cooling towards the finger tips.
    if (vI.y < 0.5) c += uEmber * vC.r * smoothstep(0.75, 0.0, vH) * (0.1 + 0.6 * heat) * step(vC.g, 0.2) * vI.z;
    // The inside of a crown lies in its own shade.
    if (vI.y < 0.5) c *= mix(1.0, 0.5 + 0.5 * smoothstep(0.0, 0.9, vH), vI.z);
    gl_FragColor = outc(mix(c, uFog, vFog), 1.0);
  }`;

const COIN_VERT = `${HEAD}${MOTION}
  varying vec3 vN, vW, vC, vL; varying float vFog;
  void main(){
    float age = uTime - iA.w, k = age / iB.w;
    if (age < 0.0 || k >= 1.0) { ${DEAD} }
    float s1 = iD.z * 6.2831853, s2 = fract(iD.z * 17.3) * 2.0 - 1.0;
    vec3 ax = dirOf(vec3(cos(s1), s2 * 0.5, sin(s1)));
    float a = age * (7.0 + 9.0 * fract(iD.z * 7.7)) + s1 * 3.0;
    float size = iC.w * smoothstep(0.0, 0.05, age + 0.01) * (1.0 - smoothstep(0.86, 1.0, k));
    vec3 c = posAt(age) + spin(position, ax, a) * size;
    vN = spin(normal, ax, a); vW = c; vC = iC.rgb; vL = position;
    vec4 mv = viewMatrix * vec4(c, 1.0);
    vFog = fogAt(-mv.z);
    gl_Position = projectionMatrix * mv;
  }`;
const COIN_FRAG = `${HEAD}${SHADE}
  varying vec3 vN, vW, vC, vL; varying float vFog;
  void main(){
    vec3 v = dirOf(cameraPosition - vW);
    vec3 c = gold(dirOf(vN), v, vC);
    // Candlestick stamp on both faces.
    float face = step(length(vL.xz), 0.78);
    float w = max(fwidth(vL.x), 0.01);
    float body = smoothstep(0.2 + w, 0.2 - w, abs(vL.x)) * smoothstep(0.34 + w, 0.34 - w, abs(vL.z));
    float wick = smoothstep(0.055 + w, 0.055 - w, abs(vL.x)) * smoothstep(0.6 + w, 0.6 - w, abs(vL.z));
    c *= 1.0 - 0.62 * face * max(body, wick);
    gl_FragColor = outc(mix(c, uFog, vFog), 1.0);
  }`;

// Kinds: 0 banknote, 1 foil confetti, 2 thread.
const PAPER_VERT = `${HEAD}${MOTION}
  varying vec3 vN, vW, vC; varying vec3 vT; varying float vFog;
  void main(){
    float age = uTime - iA.w, k = age / iB.w, seed = iD.z, kind = iD.w;
    if (age < 0.0 || k >= 1.0) { ${DEAD} }
    float s1 = seed * 6.2831853, f = 3.0 + 4.0 * fract(seed * 13.1);
    vec3 l = vec3(position.x, 0.0, position.y), n = vec3(0.0, 1.0, 0.0);
    float amp = kind < 0.5 ? 0.17 : kind < 1.5 ? 0.06 : 0.22, w = kind > 1.5 ? 7.0 : 3.4;
    float ph = l.x * w + age * f * 2.2 + s1;
    l.y += amp * sin(ph);
    n = dirOf(vec3(-amp * w * cos(ph), 1.0, 0.0));
    if (kind < 0.5) l.z *= 0.46;
    else if (kind < 1.5) l.z *= 0.62;
    else l.z *= 0.05;
    vec3 ax = dirOf(vec3(cos(s1), 0.35 * sin(s1 * 5.0), sin(s1)));
    float flip = kind < 0.5 ? 2.2 : 7.0;
    float a = s1 * 4.0 + age * flip * (0.5 + fract(seed * 7.7)) + 0.6 * sin(age * f);
    float size = iC.w * smoothstep(0.0, 0.05, age + 0.01) * (1.0 - smoothstep(0.84, 1.0, k));
    vec3 c = posAt(age);
    // Paper planes from side to side while it falls.
    float glide = min(age, 1.2) * (kind < 0.5 ? 0.42 : 0.2);
    c.x += glide * sin(age * f * 0.8 + s1); c.z += glide * 0.6 * cos(age * f * 0.7 + s1);
    if (kind > 2.5) {
      // Moth: wings beat around the body, its back tilts to the viewer, and it never flies straight.
      float beat = 0.3 + 0.85 * sin(age * 58.0), sway = sin(age * 5.1 + s1), go = min(age, 1.0);
      l = vec3(position.x * cos(beat), abs(position.x) * sin(beat), -position.y);
      n = dirOf(vec3(-sign(position.x) * sin(beat), cos(beat), 0.0));
      c = posAt(age) + vec3(0.5 * sway + 0.16 * sin(age * 11.7), 0.2 * sin(age * 8.3 + s1), 0.3 * cos(age * 4.3)) * go;
      ax = vec3(1.0, 0.0, 0.0); a = 1.05;
      float b = -0.55 * cos(age * 5.1 + s1);
      l = spin(spin(l, ax, a), vec3(0.0, 0.0, 1.0), b); n = spin(spin(n, ax, a), vec3(0.0, 0.0, 1.0), b); a = 0.0;
    }
    c += spin(l, ax, a) * size;
    vN = spin(n, ax, a); vW = c; vC = iC.rgb; vT = vec3(uv, kind);
    vec4 mv = viewMatrix * vec4(c, 1.0);
    vFog = fogAt(-mv.z);
    gl_Position = projectionMatrix * mv;
  }`;
const PAPER_FRAG = `${HEAD}${SHADE}
  uniform sampler2D uNote;
  varying vec3 vN, vW, vC; varying vec3 vT; varying float vFog;
  void main(){
    vec3 v = dirOf(cameraPosition - vW), n = dirOf(vN);
    if (!gl_FrontFacing) n = -n;
    vec3 c;
    vec3 own = vC;
    if (vT.z > 2.5) {
      // Two wing pairs, a furry body, feelers, and a dull eye on each wing.
      vec2 q = vec2(abs(vT.x * 2.0 - 1.0), vT.y * 2.0 - 1.0);
      vec2 f = q - vec2(0.48, 0.3), h = q - vec2(0.36, -0.36);
      float fore = length(vec2(0.86 * f.x + 0.5 * f.y, 0.86 * f.y - 0.5 * f.x) / vec2(0.54, 0.3));
      float hind = length(vec2(0.8 * h.x - 0.6 * h.y, 0.8 * h.y + 0.6 * h.x) / vec2(0.42, 0.3));
      float body = length((q - vec2(0.0, -0.05)) / vec2(0.1, 0.48));
      float feeler = abs(q.x - 0.03 - 0.5 * (q.y - 0.4)) + step(q.y, 0.4) + step(0.9, q.y);
      if (min(fore, hind) > 1.0 && body > 1.0 && feeler > 0.035) discard;
      own *= 0.75 + 0.5 * smoothstep(0.55, 0.8, min(fore, hind)) - 0.45 * smoothstep(0.86, 0.95, min(fore, hind));
      own *= 1.0 - 0.75 * smoothstep(0.13, 0.09, length(f)) - 0.6 * smoothstep(0.1, 0.07, length(h));
      if (body < 1.0 || min(fore, hind) > 1.0) own = vC * 0.35;
    }
    if (vT.z > 0.5 && vT.z < 1.5) {
      c = gold(n, v, vC);
      c += vC * uSunCol * powp(max(dot(n, dirOf(uSun + v)), 0.0), 22.0) * 1.6;
    } else {
      vec3 base = vT.z < 0.5 ? texture2D(uNote, vT.xy).rgb : own;
      float d = dot(n, uSun), lit = max(d, 0.0) + 0.45 * max(-d, 0.0);
      c = base * (uSunCol * lit * 0.6 + mix(uSeaC + 0.15, uSkyC + 0.5, n.y * 0.5 + 0.5) * 0.8);
    }
    gl_FragColor = outc(mix(c, uFog, vFog), 1.0);
  }`;

const LASER_VERT = `${HEAD}
  attribute vec4 aL; // t along the beam, side, eye, layer (0 core, 1 sheath, 2 eye flare, 3 impact flare)
  uniform vec3 uEyeA, uEyeB, uAimA, uAimB; uniform float uPow, uHit;
  varying vec4 vL; varying float vLen;
  void main(){
    vec3 e = aL.z < 0.5 ? uEyeA : uEyeB, aim = aL.z < 0.5 ? uAimA : uAimB;
    vec3 d = aim - e; float len = length(d); d /= max(len, 1e-3);
    vec3 p;
    if (aL.w < 1.5) {
      p = e + d * (0.1 + (len - 0.1) * aL.x);
      vec3 side = dirOf(cross(d, cameraPosition - p) + 1e-5);
      float w = (aL.w < 0.5 ? 0.017 : 0.1) * (0.35 + 0.65 * smoothstep(0.0, 1.6, aL.x * len));
      float throb = 1.0 + 0.22 * sin(uTime * 47.0 + aL.x * 5.0 + aL.z * 2.0);
      p += side * aL.y * w * throb * (0.65 + 0.5 * uPow) * smoothstep(-0.01, 0.03, aL.x + 0.008);
    } else {
      vec3 c = aL.w < 2.5 ? e : aim;
      vec3 f = dirOf(cameraPosition - c), r = dirOf(cross(vec3(0.0, 1.0, 0.0), f) + vec3(1e-4, 0.0, 0.0)), u = cross(f, r);
      float s = (aL.w < 2.5 ? 0.17 : 1.15 * uHit) * (0.7 + 0.5 * uPow) * (0.86 + 0.2 * sin(uTime * 61.0 + aL.z * 3.0));
      p = c + f * 0.06 + (r * (aL.x * 2.0 - 1.0) + u * aL.y) * s;
    }
    vL = aL; vLen = len;
    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
  }`;
const LASER_FRAG = `${SAFE}
  uniform float uTime, uPow, uHit; uniform vec3 uRedC, uGoldC;
  varying vec4 vL; varying float vLen;
  void main(){
    vec3 c;
    if (vL.w < 1.5) {
      float x = abs(vL.y), m = vL.x * vLen;
      float end = mix(smoothstep(1.0, 0.45, vL.x), 1.0, uHit);
      if (vL.w < 0.5) c = mix(uGoldC, vec3(1.0, 0.8, 0.5), 0.3) * smoothstep(1.0, 0.35, x) * 1.25;
      else {
        float run = 0.62 + 0.38 * sin(m * 5.0 - uTime * 70.0) * sin(m * 1.7 - uTime * 31.0);
        float fil = smoothstep(0.13, 0.0, abs(vL.y - 0.55 * sin(m * 3.1 - uTime * 40.0 + vL.z * 3.0))) * 0.8;
        c = uRedC * (exp(-x * x * 9.0) * 1.5 * run + fil * exp(-x * 2.0)) * smoothstep(1.0, 0.6, x);
      }
      // Thin and dim next to his face, full strength a stride ahead.
      c *= end * (0.4 + 0.6 * smoothstep(0.2, 2.2, m));
    } else {
      vec2 p = vec2(vL.x * 2.0 - 1.0, vL.y); float r = length(p), a = atan(p.y, p.x + 1e-5);
      float f = floor(uTime * 30.0) * 2.4;
      float ray = powp(max(0.0, sin(a * 3.0 + f) * 0.5 + sin(a * 7.0 - f * 1.7) * 0.5), 1.5) * smoothstep(1.0, 0.05, r);
      vec2 q = abs(p);
      float cross4 = max(0.0, 1.0 - q.x - q.y * 14.0) + 0.6 * max(0.0, 1.0 - q.y - q.x * 14.0);
      c = uRedC * (exp(-r * r * 10.0) * 1.1 + ray * 1.4 * (vL.w < 2.5 ? 0.45 : 1.0)) + uGoldC * cross4 * 1.6 + vec3(1.0, 0.8, 0.55) * exp(-r * r * 90.0) * 2.4;
      c *= smoothstep(1.0, 0.7, r);
      c *= vL.w > 2.5 ? uHit : 0.45;
    }
    gl_FragColor = outc(c * uPow, 1.0);
  }`;

const WIND_VERT = `${HEAD}
  attribute vec4 iS; uniform float uSpeed, uRun; uniform vec3 uCam;
  varying vec2 vP, vS; varying float vA;
  void main(){
    float L = 58.0, near = iS.z;
    float x = mod(iS.x * L - uRun * (0.75 + 0.5 * iS.w) - uCam.x, L) - L * 0.36;
    vec3 c = vec3(uCam.x + x, uCam.y + 5.5 - iS.y * 15.0, mix(-13.0, 6.5, near));
    float len = (1.6 + 5.5 * iS.w) * (0.35 + uSpeed);
    c.x += position.x * len;
    c.y += 0.16 * sin(c.x * 0.32 + iS.w * 20.0);
    c.y += position.y * mix(0.012, 0.024, near);
    vP = position.xy;
    vA = smoothstep(0.0, 0.18, x / L + 0.36) * smoothstep(0.64, 0.42, x / L) * step(iS.w * 0.85, uSpeed + 0.12);
    vec4 mv = viewMatrix * vec4(c, 1.0);
    vA *= (1.0 - fogAt(-mv.z)) * smoothstep(3.0, 7.0, -mv.z);
    gl_Position = projectionMatrix * mv;
    vS = gl_Position.xy / max(gl_Position.w, 0.1);
  }`;
const WIND_FRAG = `${SAFE}
  uniform float uSpeed; uniform vec3 uWindC; varying vec2 vP, vS; varying float vA;
  void main(){
    float t = vP.x * 0.5 + 0.5;
    float a = smoothstep(0.0, 0.12, t) * powp(1.0 - t, 1.4) * smoothstep(1.0, 0.2, abs(vP.y));
    gl_FragColor = outc(uWindC * a * vA * uSpeed * smoothstep(0.35, 0.95, max(abs(vS.x), abs(vS.y))), 1.0);
  }`;

const ballGeometry = () => {
  const g = new THREE.SphereGeometry(1, 11, 9);
  g.deleteAttribute('uv');
  return g;
};

const quadGeometry = () => {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
};

const ringGeometry = (nu = 144, nv = 10) => {
  const pos = []; const uv = []; const idx = [];
  for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) { pos.push(0, 0, 0); uv.push(i / nu, j / nv); }
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
    const a = i * (nv + 1) + j; const b = a + nv + 1;
    idx.push(a, a + 1, b, b, a + 1, b + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
};

const coinGeometry = () => {
  const V = (x, y) => new THREE.Vector2(x, y);
  // Repeated points keep the rim edges crisp.
  const g = new THREE.LatheGeometry([V(0.001, -0.09), V(0.78, -0.09), V(0.8, -0.14), V(0.95, -0.14), V(1, -0.08),
    V(1, 0.08), V(0.95, 0.14), V(0.8, 0.14), V(0.78, 0.09), V(0.001, 0.09)], 20).toNonIndexed();
  g.computeVertexNormals();
  g.deleteAttribute('uv');
  return g;
};

const paperGeometry = () => {
  const g = new THREE.PlaneGeometry(1, 1, 7, 1);
  g.deleteAttribute('normal');
  return g;
};

const laserGeometry = (seg = 14) => {
  const a = []; const idx = [];
  const quad = (t0, t1, eye, layer) => {
    const b = a.length / 4;
    a.push(t0, -1, eye, layer, t0, 1, eye, layer, t1, 1, eye, layer, t1, -1, eye, layer);
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  };
  [0, 1].forEach((eye) => {
    [1, 0].forEach((layer) => { for (let i = 0; i < seg; i++) quad(i / seg, (i + 1) / seg, eye, layer); });
    quad(0, 1, eye, 2);
    quad(0, 1, eye, 3);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('aL', new THREE.Float32BufferAttribute(a, 4));
  g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(a.length / 4 * 3), 3));
  g.setIndex(idx);
  return g;
};

const noteTexture = () => {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 118;
  const g = c.getContext('2d');
  g.fillStyle = '#cfe8c6'; g.fillRect(0, 0, 256, 118);
  g.strokeStyle = '#1d7a48'; g.lineWidth = 7; g.strokeRect(9, 9, 238, 100);
  g.lineWidth = 2; g.strokeRect(18, 18, 220, 82);
  g.fillStyle = '#5fae7a'; g.beginPath(); g.ellipse(128, 59, 34, 38, 0, 0, TAU); g.fill();
  g.fillStyle = '#e9f7df'; g.fillRect(114, 40, 28, 38); g.fillRect(126, 28, 4, 62);
  g.fillStyle = '#14663a'; g.font = '700 38px Georgia, serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('$', 52, 61); g.fillText('$', 204, 61);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
};

const col = (c, k = 1) => [c.r * k, c.g * k, c.b * k];
const GREEN = col(PAL.green); const GREEN_HOT = [0.1, 1.7, 0.42]; const GREEN_DEEP = col(PAL.greenDeep);
const RED = col(PAL.sea); const RED_DEEP = col(PAL.redDeep); const RED_LAVA = col(PAL.seaHot, 0.7); const LAVA_RED = [0.5, 0.012, 0.022]; const MOLTEN = [0.6, 0.014, 0.02]; const RED_HOT = [2.1, 0.42, 0.09]; const BLAZE = [2.3, 0.75, 0.08];
const GOLD = col(PAL.gold); const GOLD_HOT = col(PAL.gold, 2.2); const FLAME = col(PAL.flame, 1.6);
const CREAM = col(PAL.cream, 0.85); const MIST = col(PAL.cream, 0.5); const SOOT = [0.13, 0.07, 0.065];
const DUST = [0.6, 0.42, 0.33]; const LINT = [0.4, 0.35, 0.31];

// Burst recipes. r spawn radius, y spawn height, v outward speed, up vertical speed, g gravity.
// `kind` depends on the pool; `extra` is glow for drops and the floor height for smoke.
const B = {
  jumpDrop: { r: 0.3, v: [1.4, 3], up: [2.2, 4.8], life: [0.4, 0.65], size: [0.045, 0.085], g: 17, stretch: 1 },
  jumpPuff: { r: 0.2, y: 0.12, v: [1.2, 2.3], up: [0.1, 0.5], life: [0.32, 0.5], size: [0.26, 0.42], g: -0.4, drag: 4, stretch: 0.62 },
  dblSpark: { r: 0.5, v: [2.2, 5], up: [-6, -1.5], life: [0.22, 0.42], size: [0.026, 0.042], g: 9, drag: 1.6, stretch: 1.2 },
  dblDrop: { r: 0.4, v: [1.5, 2.6], up: [-1, 1.4], life: [0.35, 0.5], size: [0.04, 0.075], g: 15, stretch: 1, extra: -1 },
  greenDrop: { r: 0.55, v: [1.5, 3.9], up: [4, 8.6], life: [0.6, 1.0], size: [0.065, 0.16], g: 21, stretch: 1, extra: 0.25 },
  greenSpark: { r: 0.5, v: [1, 4.6], up: [6, 13], life: [0.35, 0.75], size: [0.026, 0.048], g: 11, drag: 1.3, stretch: 1.15 },
  greenEmber: { r: 1.1, v: [0.3, 1.2], up: [1.5, 4], life: [0.8, 1.5], size: [0.05, 0.09], g: -1, drag: 1.2, kind: 1 },
  greenPuff: { r: 0.4, y: 0.15, v: [2, 3.4], up: [0.2, 0.7], life: [0.35, 0.55], size: [0.3, 0.5], g: -0.5, drag: 4, stretch: 0.5 },
  foil: { r: 0.4, v: [1.2, 4.6], up: [7, 13.5], life: [1.0, 1.9], size: [0.16, 0.29], g: 9, drag: 1.7, kind: 1 },
  redDrop: { r: 0.6, v: [1.8, 4.8], up: [1.8, 5.4], life: [0.55, 0.9], size: [0.09, 0.23], g: 25, stretch: 0.8, extra: 0.1 },
  redGlob: { r: 0.4, v: [0.6, 1.7], up: [2.4, 4.4], life: [0.5, 0.7], size: [0.2, 0.3], g: 22, stretch: 0.5, extra: 0.06 },
  redSmoke: { r: 0.8, y: 0.3, v: [0.8, 1.9], up: [0.7, 1.7], life: [0.8, 1.35], size: [0.5, 0.85], g: -0.9, drag: 2.6, stretch: 0.72, wait: 0.12 },
  popSpark: { r: 0, v: [2, 5.4], up: [-3.5, 4.5], life: [0.2, 0.38], size: [0.024, 0.04], g: 5, drag: 3, stretch: 1.2 },
  gemSpark: { r: 0, v: [3, 7.5], up: [-4.5, 6.5], life: [0.28, 0.5], size: [0.03, 0.05], g: 4, drag: 3, stretch: 1.3 },
  shard: { r: 0.1, v: [1.5, 3.6], up: [1.5, 6], life: [0.6, 1.0], size: [0.12, 0.2], g: 13, drag: 0.8, kind: 1 },
  splashMain: { r: 1.0, v: [1.6, 6.2], up: [5, 13.5], life: [1.2, 1.9], size: [0.08, 0.27], g: 22, stretch: 0.9, extra: 0.3, wait: 0.1 },
  splashLow: { r: 1.4, v: [4.5, 9], up: [3, 7], life: [0.7, 1.0], size: [0.09, 0.2], g: 20, stretch: 1, extra: 0.3 },
  jet: { r: 0.14, v: [0, 0.4], up: [5, 14], life: [1.2, 1.7], size: [0.2, 0.4], g: 21, stretch: 0.55, extra: 0.35, wait: 0.12, delay: 0.3 },
  hotSpark: { r: 0.9, v: [1.5, 6], up: [8, 19], life: [0.6, 1.2], size: [0.035, 0.06], g: 13, drag: 1, stretch: 1.1, wait: 0.15 },
  hotEmber: { r: 1.8, v: [0.4, 2], up: [3, 7], life: [1.2, 2.4], size: [0.06, 0.12], g: -1.4, drag: 1.4, kind: 1, wait: 0.4 },
  steam: { r: 1.6, y: 0.6, v: [0.8, 2.2], up: [2, 4.4], life: [1.1, 1.9], size: [0.9, 1.7], g: -0.8, drag: 1.8, stretch: 0.6, wait: 0.3, delay: 0.12 },
  flipSpark: { r: 1.9, v: [0.8, 2.6], up: [1, 5], life: [0.3, 0.6], size: [0.026, 0.045], g: 10, drag: 1, stretch: 1.1, even: true },
  flipDrop: { r: 1.75, v: [0.5, 1.6], up: [0.6, 3], life: [0.5, 0.8], size: [0.07, 0.13], g: 19, stretch: 1, extra: 0.3, even: true },
  rugDust: { r: 1.6, y: 0.22, v: [1.4, 3.2], up: [0.3, 1.5], life: [0.6, 1.15], size: [0.45, 0.85], g: -0.5, drag: 3, stretch: 0.7, wait: 0.12 },
  thread: { r: 1.5, v: [0.8, 3.4], up: [2.4, 7.5], life: [0.9, 1.6], size: [0.8, 1.5], g: 9, drag: 1.6, kind: 2 },
  lvDrop: { r: 0.5, v: [2, 4.4], up: [5, 9.5], life: [0.7, 1.0], size: [0.06, 0.12], g: 20, stretch: 1, extra: -1 },
  cash: { r: 0.3, v: [0.8, 4.2], up: [6.5, 14.5], life: [2.2, 3.5], size: [0.42, 0.56], g: 8, drag: 1.5, kind: 0, wait: 0.55 },
  sadCash: { r: 0.4, y: 0.9, v: [0.7, 1.2], up: [2.4, 3.6], life: [2.6, 3.2], size: [0.56, 0.64], g: 3, drag: 2.2, kind: 0, wait: 0.35, even: true },
  sadPuff: { r: 0.25, y: 0.55, v: [0.6, 1.3], up: [0.3, 0.9], life: [0.6, 0.95], size: [0.3, 0.5], g: -0.5, drag: 3, stretch: 0.8, wait: 0.1 },
  moth: { r: 0, v: [0.2, 0.4], up: [1.15, 1.3], life: [3.4, 3.6], size: [0.7, 0.7], g: -0.2, drag: 0.2, kind: 3, delay: 0.35 },
  coins: { r: 0.25, v: [0.7, 3.8], up: [6.5, 14], life: [1.3, 2.0], size: [0.14, 0.23], g: 18, wait: 0.8 },
  cashSpark: { r: 0.3, v: [0.8, 4.4], up: [9, 18], life: [0.5, 1.0], size: [0.03, 0.05], g: 12, drag: 1, stretch: 1.1, wait: 0.5 },
  laserSpark: { r: 0, v: [0.5, 2.6], up: [-1.6, 2.4], life: [0.18, 0.4], size: [0.012, 0.022], g: 7, drag: 2, stretch: 1.2 },
  hitSpark: { r: 0.05, v: [2, 6], up: [1, 7], life: [0.2, 0.5], size: [0.022, 0.04], g: 16, drag: 1, stretch: 1.2 },
};

const createPool = (geometry, material, count, order, parent) => {
  const geo = new THREE.InstancedBufferGeometry();
  Object.entries(geometry.attributes).forEach(([k, a]) => geo.setAttribute(k, a));
  geo.setIndex(geometry.index);
  const data = new Float32Array(count * STRIDE);
  const buffer = new THREE.InstancedInterleavedBuffer(data, STRIDE);
  buffer.setUsage(THREE.DynamicDrawUsage);
  ['iA', 'iB', 'iC', 'iD', 'iE'].forEach((n, i) => geo.setAttribute(n, new THREE.InterleavedBufferAttribute(buffer, 4, i * 4)));
  geo.instanceCount = 0;
  const mesh = new THREE.Mesh(geo, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = order;
  mesh.visible = false;
  parent.add(mesh);
  let head = 0; let high = 0; let until = 0; let lo = Infinity; let hi = 0;
  return {
    mesh,
    get alive() { return high; },
    // Order of values as in the instance layout at the top of this file.
    put: (x, y, z, birth, vx, vy, vz, life, r, g, b, size, grav, drag, seed, kind, swirl, drift, stretch, extra) => {
      const o = head * STRIDE;
      data[o] = x; data[o + 1] = y; data[o + 2] = z; data[o + 3] = birth;
      data[o + 4] = vx; data[o + 5] = vy; data[o + 6] = vz; data[o + 7] = life;
      data[o + 8] = r; data[o + 9] = g; data[o + 10] = b; data[o + 11] = size;
      data[o + 12] = grav; data[o + 13] = drag; data[o + 14] = seed; data[o + 15] = kind;
      data[o + 16] = swirl; data[o + 17] = drift; data[o + 18] = stretch; data[o + 19] = extra;
      lo = Math.min(lo, o); hi = Math.max(hi, o + STRIDE);
      until = Math.max(until, birth + life);
      head += 1;
      high = Math.max(high, head);
      if (head === count) head = 0;
    },
    flush: (now) => {
      if (now > until) {
        // Everything is dead: start again at slot 0, so quiet moments draw and upload nothing.
        head = 0; high = 0; mesh.visible = false; lo = Infinity; hi = 0;
        return;
      }
      mesh.visible = true;
      geo.instanceCount = high;
      if (hi === 0) return;
      buffer.addUpdateRange(lo, hi - lo);
      buffer.needsUpdate = true;
      lo = Infinity; hi = 0;
    },
    // Moves the time origin, which keeps float precision in long sessions.
    get until() { return until; },
    rebase: () => { until = 0; },
  };
};

export const createFx = (stage) => {
  const root = new THREE.Group();
  root.name = 'fx';
  stage.scene.add(root);

  const U = {
    uTime: { value: 0 }, uFogD: { value: 0.009 }, uFog: { value: PAL.fog.clone() },
    uSun: { value: new THREE.Vector3(-0.34, 0.85, 0.39).normalize() }, uSunCol: { value: new THREE.Color(2.3, 2.05, 1.75) },
    uSkyC: { value: PAL.skyMid.clone().multiplyScalar(1.4) }, uHazeC: { value: PAL.skyLow.clone().multiplyScalar(0.9) },
    uSeaC: { value: PAL.sea.clone().multiplyScalar(0.45) }, uNote: { value: noteTexture() }, uEmber: { value: PAL.seaHot.clone().multiplyScalar(2.4) },
    uEyeA: { value: new THREE.Vector3() }, uEyeB: { value: new THREE.Vector3() },
    uAimA: { value: new THREE.Vector3() }, uAimB: { value: new THREE.Vector3() },
    uPow: { value: 0 }, uHit: { value: 0 }, uRedC: { value: new THREE.Color(1.05, 0.022, 0.016) }, uGoldC: { value: PAL.gold },
    uHero: { value: new THREE.Vector3(0, -1e4, 0) }, uSpeed: { value: 0 }, uRun: { value: 0 }, uCam: { value: new THREE.Vector3() }, uWindC: { value: PAL.cream },
  };
  const solid = (vertexShader, fragmentShader, side = THREE.FrontSide) => new THREE.ShaderMaterial({ uniforms: U, vertexShader, fragmentShader, side });
  const light = (vertexShader, fragmentShader) => new THREE.ShaderMaterial({
    uniforms: U, vertexShader, fragmentShader, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
  const smokeMat = new THREE.ShaderMaterial({ uniforms: U, vertexShader: SMOKE_VERT, fragmentShader: SMOKE_FRAG, transparent: true, depthWrite: false });

  const drops = createPool(ballGeometry(), solid(DROP_VERT, DROP_FRAG), 320, 0, root);
  const rings = createPool(ringGeometry(), solid(RING_VERT, RING_FRAG, THREE.DoubleSide), 14, 0, root);
  const coins = createPool(coinGeometry(), solid(COIN_VERT, COIN_FRAG), 110, 0, root);
  const paper = createPool(paperGeometry(), solid(PAPER_VERT, PAPER_FRAG, THREE.DoubleSide), 240, 0, root);
  const smoke = createPool(quadGeometry(), smokeMat, 90, 20, root);
  const sparks = createPool(quadGeometry(), light(SPARK_VERT, SPARK_FRAG), 900, 21, root);
  const pools = [drops, rings, coins, paper, smoke, sparks];

  const laser = new THREE.Mesh(laserGeometry(), light(LASER_VERT, LASER_FRAG));
  laser.frustumCulled = false; laser.renderOrder = 22; laser.visible = false;
  root.add(laser);

  const WIND = 46;
  const windGeo = new THREE.InstancedBufferGeometry();
  const quad = quadGeometry();
  windGeo.setAttribute('position', quad.attributes.position);
  windGeo.setIndex(quad.index);
  let seed = 11;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  windGeo.setAttribute('iS', new THREE.InstancedBufferAttribute(new Float32Array(WIND * 4).map(() => rnd()), 4));
  windGeo.instanceCount = WIND;
  const wind = new THREE.Mesh(windGeo, light(WIND_VERT, WIND_FRAG));
  wind.frustumCulled = false; wind.renderOrder = 19; wind.visible = false;
  root.add(wind);

  // Compile everything now, so the first landing does not hitch.
  root.children.forEach((m) => { m.visible = true; });
  stage.renderer.compile?.(root, stage.camera, stage.scene);
  root.children.forEach((m) => { m.visible = false; });

  let now = 0;
  let lastDt = 1 / 60;
  let flow = 0; // how fast the camera (so the hero) runs; bursts inherit part of it
  let camX = null;
  let wax = GREEN; // colour of the candle he last stood on
  let godOwed = 0;
  let laserOwed = 0;
  let speed = 0;
  let laserOn = false; let laserHead = null; let laserLev = 7; let laserTarget = null; let laserAim = 0;
  const o = new THREE.Vector3();
  const q = new THREE.Vector3();
  const fwd = new THREE.Vector3();

  const mix = (r) => r[0] + (r[1] - r[0]) * rnd();
  const burst = (pool, n, p, c, colour, { k = 1, s = 1, drift = 0, hot = null, floor, dim = 1, l = 1 } = NONE) => {
    const from = rnd() * TAU;
    for (let i = 0; i < n; i++) {
      const a = from + ((i + rnd() * 0.8) / n) * TAU;
      const out = c.even ? c.r : c.r * Math.sqrt(rnd());
      const v = mix(c.v) * k; const ca = Math.cos(a); const sa = Math.sin(a);
      const tint = hot && rnd() < 0.35 ? hot : colour;
      const shade = (0.82 + 0.36 * rnd()) * dim;
      // Late births start further along, so a staggered burst keeps up with the runner.
      const wait = (c.delay || 0) + (c.wait || 0) * rnd();
      pool.put(
        p.x + ca * out + drift * wait, p.y + (c.y || 0), p.z + sa * out, now + wait,
        ca * v, mix(c.up) * k, sa * v, mix(c.life) * l, tint[0] * shade, tint[1] * shade, tint[2] * shade, mix(c.size) * s,
        c.g, c.drag || 0.2, rnd(), c.kind || 0, 0, drift, c.stretch ?? 1, floor ?? c.extra ?? 0,
      );
    }
  };
  const NONE = {};
  // Option objects reused by every event.
  const O = { k: 1, s: 1, drift: 0, hot: null, floor: undefined, dim: 1, l: 1 };
  const opt = (k = 1, s = 1, drift = 0, hot = null, floor = undefined, dim = 1, l = 1) => {
    O.k = k; O.s = s; O.drift = drift; O.hot = hot; O.floor = floor; O.dim = dim; O.l = l;
    return O;
  };
  const ring = (x, y, z, r0, r1, height, life, colour, thick, { fingers = 9, lean = 0.4, metal = 0, tilt = 0, drift = 0, travel = 0, square = 0, delay = 0 } = NONE) => {
    rings.put(x, y, z, now + delay, r0, r1, height, life, colour[0], colour[1], colour[2], thick, fingers, lean, rnd(), metal, tilt, drift, travel, square);
  };
  const glint = (x, y, z, size, life, colour, kind = 2, delay = 0, drift = 0) => {
    sparks.put(x + drift * delay, y, z, now + delay, 0, 0, 0, life, colour[0], colour[1], colour[2], size, 0, 1, rnd(), kind, 0, drift, 1, 0);
  };

  const R = {
    jump: { fingers: 6 }, gold: { metal: 1, fingers: 3 }, goldTilt: { metal: 1, fingers: 3, tilt: 0.12, delay: 0.05 },
    green: { fingers: 10, lean: 0.55 }, goldLate: { metal: 1, fingers: 3, delay: 0.04 },
    red: { fingers: 7, lean: 0.9 }, redLow: { fingers: 5, lean: 0.4, delay: 0.05 },
    crown: { fingers: 14, lean: 0.42 }, crownIn: { fingers: 8, lean: 0.3, delay: 0.07 }, wave: { fingers: 6, lean: 0.2, delay: 0.1 },
    hoop: { fingers: 4, travel: -2.6, square: 1 }, hoopTop: { fingers: 11, lean: 0.4, square: 1 },
    shock: { metal: 1, fingers: 3 }, shock2: { fingers: 9, lean: 0.5, delay: 0.09 }, shock3: { metal: 1, fingers: 3, delay: 0.17 },
  };

  const jump = (p) => {
    const d = flow * 0.35;
    burst(smoke, 5, p, B.jumpPuff, MIST, opt(1, 1, d, null, p.y));
    burst(drops, 7, p, B.jumpDrop, wax, opt(1, 1, d));
    ring(p.x, p.y + 0.03, p.z, 0.22, 0.72, 0.05, 0.26, wax, 0.05, R.jump);
  };

  const double = (p) => {
    const d = flow * 0.55;
    R.gold.drift = d; R.goldTilt.drift = d;
    ring(p.x, p.y, p.z, 0.3, 1.5, 0, 0.42, GOLD, 0.075, R.gold);
    ring(p.x, p.y - 0.28, p.z, 0.2, 0.95, 0, 0.36, GOLD, 0.05, R.goldTilt);
    burst(sparks, 22, p, B.dblSpark, GOLD_HOT, opt(1, 1, d, FLAME));
    burst(drops, 7, p, B.dblDrop, GOLD, opt(1, 1, d));
    glint(p.x, p.y, p.z + 0.2, 0.95, 0.24, GOLD_HOT, 2, 0, d);
  };

  const HONEY = [0.95, 0.52, 0.1]; const HONEY_HOT = [1.5, 0.9, 0.25];
  const landGreen = (p, power = 0.5, perfect = false, lev = 0, honey = false) => {
    const WAX = honey ? HONEY : GREEN; const HOT = honey ? HONEY_HOT : GREEN_HOT;
    const L = lev / 7; const d = flow * 0.45;
    // More sparks, each one dimmer: leverage shows in the amount and the spread, not in the glare.
    const dim = 1 / (1 + 1.1 * L);
    // The everyday landing comes twice a second: 40% smaller and shorter, so the big moments stand out.
    const m = perfect || lev >= 4 ? 1 : 0.6;
    const l = m < 1 ? 0.62 : 1;
    const k = (0.72 + 0.22 * power + 0.3 * L + (perfect ? 0.14 : 0)) * (m < 1 ? 0.78 : 1); // height grows with speed squared
    wax = WAX;
    ring(p.x, p.y + 0.02, p.z, 0.45 * (m < 1 ? 0.8 : 1), (1.35 + 0.75 * L + (perfect ? 0.4 : 0)) * (m < 1 ? 0.68 : 1), (0.22 + 0.28 * L + (perfect ? 0.2 : 0)) * m, (0.46 + 0.12 * L) * (m < 1 ? 0.7 : 1), WAX, (0.09 + 0.05 * L) * (m < 1 ? 0.8 : 1), R.green);
    burst(drops, Math.round((11 + 24 * L + (perfect ? 11 : 0)) * m), p, B.greenDrop, WAX, opt(k, 0.9 + 0.4 * L, d * 0.8, null, undefined, 1, l));
    if (lev > 4) burst(drops, 3 * (lev - 3), p, B.lvDrop, GOLD, opt(k, 1.1, d * 0.8));
    burst(sparks, Math.round((13 + 34 * L + (perfect ? 18 : 0)) * m), p, B.greenSpark, HOT, opt(k * (1 + 0.15 * L), 0.95 + 0.2 * L, d, perfect || lev > 4 ? GOLD_HOT : null, undefined, dim, l));
    burst(smoke, m < 1 ? 3 : 4, p, B.greenPuff, MIST, opt(m < 1 ? 0.75 : 1, 0.9 * (m < 1 ? 0.75 : 1), d * 0.5, null, p.y, 1, l));
    if (lev > 2) burst(sparks, Math.round(14 * L * m), p, B.greenEmber, HOT, opt(1.6, 0.8, d, null, undefined, dim, l));
    if (!perfect) return;
    R.goldLate.drift = 0;
    ring(p.x, p.y + 0.1, p.z, 0.4, 2.3 + 1.1 * L, 0, 0.5, GOLD, 0.07, R.goldLate);
    burst(paper, Math.round(24 + 40 * L), p, B.foil, GOLD, opt(0.85 + 0.3 * L, 1 + 0.15 * L, d * 0.8, lev > 3 ? GREEN : null));
    o.copy(p); o.y += 0.6; o.z -= 0.9;
    glint(o.x, o.y, o.z, 3.2 + 1.2 * L, 0.3, L > 0.5 ? GOLD : GOLD_HOT, 4, 0, d);
    for (let i = 0; i < 3 + lev / 2; i++) glint(p.x + (rnd() < 0.5 ? -1 : 1) * (1.2 + 1.3 * rnd()), p.y + 0.4 + rnd() * 3, p.z - rnd(), 0.3 + rnd() * 0.35, 0.3, GOLD_HOT, 2, 0.06 + rnd() * 0.35, d);
  };

  const landRed = (p) => {
    const d = flow * 0.3;
    wax = RED;
    ring(p.x, p.y + 0.02, p.z, 0.4, 1.65, 0.36, 0.55, RED, 0.17, R.red);
    ring(p.x, p.y, p.z, 0.3, 1.1, 0.12, 0.5, RED_DEEP, 0.15, R.redLow);
    burst(drops, 20, p, B.redDrop, RED, opt(1, 1, d, RED_DEEP));
    burst(drops, 5, p, B.redGlob, RED, opt(1, 1, d));
    burst(smoke, 8, p, B.redSmoke, SOOT, opt(1, 1, d, null, p.y));
  };

  const coin = (p) => {
    const d = flow * 0.8;
    glint(p.x - 0.5, p.y + 0.2, p.z - 0.9, 0.75, 0.24, GOLD_HOT, 2, 0, d);
    burst(sparks, 9, p, B.popSpark, GOLD_HOT, opt(1, 1, d, FLAME));
    burst(drops, 4, p, B.dblDrop, GOLD, opt(1, 0.8, d));
  };

  const ICE = [0.32, 1.0, 0.85]; const ICE_DIM = [0.16, 0.6, 0.5];
  const gem = (p) => {
    const d = flow * 0.8;
    glint(p.x, p.y, p.z + 0.15, 1.5, 0.42, ICE_DIM, 2, 0, d);
    glint(p.x, p.y, p.z - 0.2, 1.9, 0.3, ICE_DIM, 3, 0, d);
    burst(sparks, 18, p, B.gemSpark, ICE, opt(1, 1, d, GREEN_HOT));
    burst(paper, 9, p, B.shard, [0.55, 1, 0.92], opt(1, 1, d));
    R.gold.drift = d;
    ring(p.x, p.y, p.z, 0.2, 1.4, 0, 0.36, [0.6, 1, 0.9], 0.045, R.gold);
    for (let i = 0; i < 4; i++) glint(p.x + (rnd() - 0.5) * 2, p.y + (rnd() - 0.4) * 2, p.z, 0.4, 0.3, ICE, 2, 0.1 + rnd() * 0.35, d);
  };

  const splash = (p) => {
    ring(p.x, p.y - 0.1, p.z, 0.6, 2.2, 2.3, 1.15, LAVA_RED, 0.17, R.crown);
    ring(p.x, p.y - 0.1, p.z, 0.3, 1.1, 1.7, 0.95, LAVA_RED, 0.14, R.crownIn);
    ring(p.x, p.y - 0.18, p.z, 0.8, 3.7, 0.1, 1.3, LAVA_RED, 0.28, R.wave);
    burst(drops, 58, p, B.splashMain, MOLTEN, opt(1, 1, 0, RED_LAVA));
    burst(drops, 26, p, B.splashLow, MOLTEN, opt(1, 1, 0));
    burst(drops, 15, p, B.jet, MOLTEN, opt(1, 1, 0, RED_LAVA));
    burst(sparks, 54, p, B.hotSpark, RED_HOT, opt(1, 1, 0, FLAME));
    burst(sparks, 34, p, B.hotEmber, RED_HOT, opt(1, 1, 0, FLAME));
    burst(smoke, 11, p, B.steam, [0.34, 0.12, 0.1], opt(1, 1, 0, null, p.y));
  };

  const flip = (p, green = true) => {
    const c = green ? GREEN : RED; const hot = green ? GREEN_HOT : RED_HOT;
    // A hoop of fresh wax wipes down the candle in its new colour.
    ring(p.x, p.y + 0.15, 0, 1.62, 1.85, 0, 0.5, c, 0.13, R.hoop);
    ring(p.x, p.y, 0, 1.3, 1.7, 0.3, 0.42, c, 0.09, R.hoopTop);
    o.set(p.x, p.y, 0);
    burst(sparks, 18, o, B.flipSpark, hot, opt());
    burst(drops, 14, o, B.flipDrop, c, opt());
  };

  const THREADS = [RED, GOLD, CREAM, RED_DEEP];
  const rug = (p) => {
    o.set(p.x, p.y, 0);
    burst(smoke, 14, o, B.rugDust, DUST, opt(1, 1, 1.6, null, p.y));
    for (let i = 0; i < 4; i++) burst(paper, 6, o, B.thread, THREADS[i], opt(1, 1, 2.2));
  };

  const levelUp = (p, lev = 1) => {
    const L = lev / 7; const d = flow;
    const main = lev >= 6 ? BLAZE : lev >= 3 ? GOLD_HOT : GREEN_HOT;
    R.shock.drift = R.shock2.drift = R.shock3.drift = d * 0.6;
    ring(p.x, p.y + 0.12, p.z, 0.4, 2 + 2.6 * L, 0, 0.5 + 0.15 * L, GOLD, 0.075 + 0.05 * L, R.shock);
    if (lev > 1) ring(p.x, p.y + 0.05, p.z, 0.4, 1.4 + 1.5 * L, 0.25 + 0.6 * L, 0.55, lev >= 6 ? RED : GREEN, 0.1, R.shock2);
    if (lev > 4) ring(p.x, p.y + 0.5, p.z, 0.4, 3 + 2 * L, 0, 0.6, GOLD, 0.06, R.shock3);
    // Corkscrew: births run around the axis against the spin, so each arm winds up instead of lining up.
    const arms = lev > 4 ? 3 : 2; const n = Math.round(56 + 160 * L); const glow = 0.95 / (1 + 0.7 * L);
    for (let i = 0; i < n; i++) {
      const u = i / n; const a = ((i % arms) / arms) * TAU - u * (3.5 + 3 * L);
      // Wide enough to turn around him, never over him. Every fifth bead is solid gold wax, not light.
      const v = 8.8 + 4.6 * L + 0.8 * rnd(); const c = rnd() < 0.3 ? FLAME : main;
      const wait = u * (0.34 + 0.3 * L);
      if (i % 5 === 0) {
        drops.put(p.x + d * wait, p.y + 0.1, p.z, now + wait, Math.cos(a) * v, 15 + 7 * L, Math.sin(a) * v, 0.65 + 0.3 * L,
          GOLD[0], GOLD[1], GOLD[2], 0.07 + 0.045 * L, 0, 4.4, rnd(), 0, 7.5 + 1.5 * L, d, 0.35, -1);
        continue;
      }
      sparks.put(p.x + d * wait, p.y + 0.1, p.z, now + wait, Math.cos(a) * v, 15 + 7 * L + rnd() * 1.5, Math.sin(a) * v,
        0.6 + 0.3 * L + rnd() * 0.2, c[0] * glow, c[1] * glow, c[2] * glow, 0.036 + 0.012 * L, 0, 4.4, rnd(), 0, 7.5 + 1.5 * L, d, 0.42, 0);
    }
    if (lev > 3) burst(drops, Math.round(20 * L), p, B.lvDrop, GOLD, opt(0.8 + 0.3 * L, 1, d * 0.7));
    if (lev > 2) for (let i = 0; i < lev; i++) glint(p.x + (rnd() < 0.5 ? -1 : 1) * (1.4 + 1.4 * rnd()), p.y + rnd() * 4, p.z - rnd(), 0.35 + 0.4 * rnd(), 0.32, GOLD_HOT, 2, rnd() * 0.5, d);
    o.copy(p); o.z -= 1;
    if (lev > 4) glint(o.x, o.y + 1, o.z, 4 + 1.4 * L, 0.34, GOLD, 4, 0, d);
  };

  const sellBurst = (p) => {
    R.shock.drift = 0;
    ring(p.x, p.y + 0.05, p.z, 0.4, 3.1, 0, 0.6, GOLD, 0.1, R.shock);
    ring(p.x, p.y, p.z, 0.35, 1.5, 0.7, 0.6, GOLD, 0.12, R.crown);
    burst(coins, 70, p, B.coins, GOLD, opt());
    burst(paper, 46, p, B.cash, CREAM, opt());
    burst(paper, 26, p, B.foil, GOLD, opt(1.15, 1, 0));
    burst(sparks, 60, p, B.cashSpark, GOLD_HOT, opt(1, 1, 0, FLAME));
    o.copy(p); o.y += 1; o.z -= 1.1;
    glint(o.x, o.y, o.z, 4.6, 0.42, GOLD_HOT, 4);
    for (let i = 0; i < 12; i++) glint(p.x + (rnd() - 0.5) * 6, p.y + 0.5 + rnd() * 6, p.z + (rnd() - 0.5) * 3, 0.35 + 0.5 * rnd(), 0.36, GOLD_HOT, 2, 0.1 + rnd() * 1.1);
  };

  // Sold for less than he came with: three limp notes, a puff of pocket dust and the moth that lived there.
  const sellSad = (p) => {
    burst(smoke, 5, p, B.sadPuff, LINT, opt(1, 1, 0, null, p.y));
    burst(paper, 3, p, B.sadCash, CREAM, opt());
    // Off to the left, past his shoulder: his face stays free and the giant candle comes from the right.
    o.copy(p); o.x -= 0.45; o.y += 0.85; o.z += 0.4;
    burst(paper, 1, o, B.moth, LINT, opt(1, 1, -0.42));
  };

  // Wax and sparks thrown up where the giant breaks through; stays in frame after the tip has left it.
  const erupt = (x, y, z, sx, sz, c, hot, pick) => {
    const vx = sx * (1 + 5 * rnd()); const vz = sz * (1 + 5 * rnd()) + 1;
    if (pick < 0.7) {
      const tint = pick < 0.3 ? GOLD_HOT : hot;
      sparks.put(x, y, z, now, vx, 7 + 12 * rnd(), vz, 0.6 + 0.7 * rnd(), tint[0], tint[1], tint[2], 0.05 + 0.06 * rnd(), 17, 0.6, rnd(), 0, 0, 0, 1.3, 0);
      return;
    }
    drops.put(x, y, z, now, vx, 4 + 8 * rnd(), vz, 0.8 + 0.6 * rnd(), c[0], c[1], c[2], 0.12 + 0.2 * rnd(), 22, 0.2, rnd(), 0, 0, 0, 1, 0.3);
  };

  // p is the foot of the candle (the point given to candles.previewGod); the tip is worked out from k.
  const godTrail = (p, k = 1, red = false) => {
    if (k <= 0.002) return;
    const s = red ? -1 : 1; const y = p.y + s * GOD.height * k;
    const hot = red ? RED_HOT : GREEN_HOT; const c = red ? RED : GREEN;
    godOwed = Math.min(godOwed + lastDt * 330, 40);
    while (godOwed >= 1) {
      godOwed -= 1;
      const side = rnd() * 4; const t = rnd() * 2 - 1;
      const sx = side < 1 ? -1 : side < 2 ? 1 : t; const sz = side < 2 ? t : side < 3 ? 1 : -1;
      const x = p.x + sx * GOD.halfW * 1.02; const z = p.z + sz * GOD.halfD * 1.02;
      const pick = rnd();
      if (rnd() < 0.3) { erupt(x, p.y, z, sx, sz, c, hot, pick); continue; }
      if (pick < 0.66) {
        const tint = rnd() < 0.4 ? GOLD_HOT : hot;
        sparks.put(x, y, z, now, sx * (2 + 7 * rnd()), -s * (1 + 5 * rnd()) + 3 * rnd(), sz * (2 + 7 * rnd()), 0.7 + 0.8 * rnd(),
          tint[0], tint[1], tint[2], 0.09 + 0.09 * rnd(), 16, 0.6, rnd(), 0, 0, 0, 1.5, 0);
      } else if (pick < 0.84) {
        drops.put(x, y, z, now, sx * (1.5 + 5 * rnd()), 2 + 7 * rnd(), sz * (1.5 + 5 * rnd()), 0.9 + 0.8 * rnd(),
          c[0], c[1], c[2], 0.16 + 0.3 * rnd(), 22, 0.2, rnd(), 0, 0, 0, 0.9, 0.35);
      } else if (pick < 0.95) {
        sparks.put(x, y, z, now, sx * 2 * rnd(), 2 * rnd(), sz * 2 * rnd(), 1.4 + rnd(), hot[0], hot[1], hot[2], 0.14 + 0.12 * rnd(), 1, 0.9, rnd(), 1, 0, 0, 1, 0);
      } else glint(x + sx, y - s * rnd() * 3, z + sz, 1 + 1.3 * rnd(), 0.3, GOLD_HOT);
    }
  };

  // Call every frame while he is on full leverage. `target` (optional Vector3) adds the impact flare there.
  const lasers = (on, headObject3D, lev = 7, target = null) => {
    laserOn = !!on; laserLev = lev; laserTarget = target;
    if (headObject3D) laserHead = headObject3D;
  };

  const setSpeed = (v) => { speed = Math.min(1, Math.max(0, v || 0)); };

  const updateLasers = (dt) => {
    const want = laserOn && laserHead ? 0.78 + 0.22 * Math.max(0, laserLev - 5) / 2 : 0;
    U.uPow.value += (want - U.uPow.value) * (1 - Math.exp(-dt * (want ? 22 : 14)));
    laser.visible = U.uPow.value > 0.02 && !!laserHead;
    if (!laser.visible) return;
    U.uEyeA.value.set(0.125, 0.275, 0.33).applyMatrix4(laserHead.matrixWorld);
    U.uEyeB.value.set(-0.125, 0.275, 0.33).applyMatrix4(laserHead.matrixWorld);
    // Follow where he faces, but flatten the nod so the beams never drop into his phone.
    fwd.set(0, 0, 1).transformDirection(laserHead.matrixWorld);
    fwd.y = fwd.y * 0.25 - 0.02 + 0.025 * Math.sin(now * 2.3);
    fwd.normalize();
    laserAim += dt;
    const hit = laserTarget ? 1 : 0;
    U.uHit.value = hit;
    [U.uAimA.value, U.uAimB.value].forEach((aim, i) => {
      if (hit) { aim.copy(laserTarget); aim.x += (i - 0.5) * 0.22 + 0.05 * Math.sin(now * 31 + i); return; }
      aim.copy(i ? U.uEyeB.value : U.uEyeA.value).addScaledVector(fwd, 19);
      aim.y += (i - 0.5) * 0.5; aim.z += (0.5 - i) * 0.9;
    });
    laserOwed = Math.min(laserOwed + dt * (26 + hit * 60), 12);
    while (laserOwed >= 1) {
      laserOwed -= 1;
      const eye = rnd() < 0.5 ? U.uEyeA.value : U.uEyeB.value;
      if (hit && rnd() < 0.7) { burst(sparks, 1, laserTarget, B.hitSpark, RED_HOT, opt(1, 1, 0, FLAME)); continue; }
      q.copy(eye).addScaledVector(fwd, rnd() * rnd() * 3);
      burst(sparks, 1, q, B.laserSpark, RED_HOT, opt(1, 1, flow, FLAME));
    }
  };

  let sunFound = false;
  const sunDir = new THREE.Vector3();
  const findSun = () => {
    stage.scene.traverse((l) => {
      if (sunFound || !l.isDirectionalLight) return;
      sunDir.setFromMatrixPosition(l.matrixWorld).sub(q.setFromMatrixPosition(l.target.matrixWorld));
      if (sunDir.lengthSq() < 0.01) return;
      sunFound = true;
      U.uSun.value.copy(sunDir).normalize();
    });
  };

  const update = (dt) => {
    lastDt = dt;
    now += dt;
    const cam = stage.camera;
    if (camX !== null && dt > 0.008) {
      const v = (cam.position.x - camX) / dt;
      // A jump cut is not speed.
      if (Math.abs(v) < 40) flow += (Math.min(14, Math.max(0, v)) - flow) * (1 - Math.exp(-dt * 7));
    }
    camX = cam.position.x;
    if (!sunFound) findSun();
    const fog = stage.scene.fog;
    if (fog) { U.uFog.value.copy(fog.color); U.uFogD.value = fog.density ?? U.uFogD.value; }

    U.uSpeed.value += (speed - U.uSpeed.value) * (1 - Math.exp(-dt * 3));
    U.uRun.value = (U.uRun.value + dt * (14 + 34 * U.uSpeed.value)) % 46400;
    U.uCam.value.copy(cam.position);
    wind.visible = U.uSpeed.value > 0.04;

    if (laserHead) {
      laserHead.updateWorldMatrix(true, false);
      U.uHero.value.setFromMatrixPosition(laserHead.matrixWorld);
      U.uHero.value.y -= 0.32;
    }
    updateLasers(dt);
    let busy = false;
    for (let i = 0; i < pools.length; i++) { pools[i].flush(now); busy = busy || pools[i].alive > 0; }
    if (!busy && now > 600) { now = 0; for (let i = 0; i < pools.length; i++) pools[i].rebase(); }
    U.uTime.value = now;
  };

  const count = () => pools.reduce((n, p) => n + p.alive, 0);

  return {
    update, jump, double, landGreen, landRed, coin, gem, splash, flip, rug, levelUp, sellBurst, sellSad, godTrail, lasers, setSpeed,
    group: root, count,
  };
};

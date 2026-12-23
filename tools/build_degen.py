"""Sculpt the hero with signed distance functions and export game/assets/degen.glb.

  python tools/build_degen.py            full quality (about 25 s on 16 cores)
  python tools/build_degen.py --draft    coarse voxels, for iterating
  python tools/build_degen.py --only head,hair   rebuild some parts, reuse the cache for the rest

Every part is an SDF (or a small parametric mesh). SDF parts are meshed with marching cubes,
decimated, then every vertex is snapped back to the surface and gets its normal (SDF gradient),
colour, baked AO (global SDF sampled along the normal) and skin weights analytically.
"""
from __future__ import annotations

import argparse
import io
import os
import sys
import tempfile
import time
from concurrent.futures import ProcessPoolExecutor
from dataclasses import dataclass
from typing import Callable, Optional

import numpy as np

F = np.float32
Arr = np.ndarray
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "game", "assets", "degen.glb")
CACHE = os.path.join(tempfile.gettempdir(), "degen_cache")

# ------------------------------------------------------------------ skeleton (from CONTRACT.md)
JOINTS: dict[str, tuple[float, float, float]] = {
    "hips": (0, .70, 0), "spine": (0, .86, 0), "chest": (0, 1.02, 0), "neck": (0, 1.20, -.01),
    "head": (0, 1.32, 0), "hairTop": (0, 1.88, -.03),
    "eyeL": (.125, 1.60, .235), "eyeR": (-.125, 1.60, .235),
    "lidL": (.125, 1.60, .235), "lidR": (-.125, 1.60, .235),
    "browL": (.125, 1.735, .30), "browR": (-.125, 1.735, .30),
    "upperArmL": (.19, 1.12, 0), "foreArmL": (.39, .92, 0), "handL": (.545, .745, .02),
    "upperArmR": (-.19, 1.12, 0), "foreArmR": (-.39, .92, 0), "handR": (-.545, .745, .02),
    "thighL": (.10, .66, 0), "shinL": (.11, .39, .01), "footL": (.115, .11, 0),
    "thighR": (-.10, .66, 0), "shinR": (-.11, .39, .01), "footR": (-.115, .11, 0),
    "pendant": (0, 1.06, .21),
}
PARENT: dict[str, Optional[str]] = {
    "hips": None, "spine": "hips", "chest": "spine", "neck": "chest", "head": "neck",
    "hairTop": "head", "eyeL": "head", "eyeR": "head", "lidL": "head", "lidR": "head",
    "browL": "head", "browR": "head",
    "upperArmL": "chest", "foreArmL": "upperArmL", "handL": "foreArmL",
    "upperArmR": "chest", "foreArmR": "upperArmR", "handR": "foreArmR",
    "thighL": "hips", "shinL": "thighL", "footL": "shinL",
    "thighR": "hips", "shinR": "thighR", "footR": "shinR", "pendant": "chest",
}
BONES = list(JOINTS)
BI = {n: i for i, n in enumerate(BONES)}

MATERIALS: dict[str, dict] = {
    "skin": dict(rough=.52), "hair": dict(rough=.42), "hoodie": dict(rough=.82),
    "cloth": dict(rough=.9), "rubber": dict(rough=.5), "eye": dict(rough=.13),
    "lid": dict(rough=.5), "mouth": dict(rough=.35), "gold": dict(rough=.42, metal=1.0),
    "phone": dict(rough=.25, metal=.3), "phoneScreen": dict(rough=.15),
}


# ------------------------------------------------------------------ small maths
def V(*a: float) -> Arr:
    return np.array(a, dtype=F)


def unit(v: Arr) -> Arr:
    v = np.asarray(v, dtype=F)
    return v / np.sqrt((v * v).sum(-1, keepdims=True))


def length(v: Arr) -> Arr:
    return np.sqrt((v * v).sum(-1))


def sstep(a: float, b: float, x: Arr) -> Arr:
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def absx(p: Arr) -> Arr:
    q = p.copy()
    q[:, 0] = np.abs(q[:, 0])
    return q


def srgb(hexs: str) -> Arr:
    h = hexs.lstrip("#")
    c = np.array([int(h[i:i + 2], 16) for i in (0, 2, 4)], dtype=np.float64) / 255
    return np.where(c <= .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4).astype(F)


def mix(a: Arr, b: Arr, t: Arr) -> Arr:
    t = np.asarray(t, dtype=F)[:, None]
    return a * (1 - t) + b * t


def flat(c: Arr, n: int) -> Arr:
    return np.repeat(c[None, :], n, 0).astype(F)


# ------------------------------------------------------------------ SDF primitives
def sph(p: Arr, c, r: float) -> Arr:
    return length(p - V(*c)) - r


def ell(p: Arr, c, r) -> Arr:
    r = V(*r)
    q = (p - V(*c)) / r
    k0 = length(q)
    k1 = length(q / r)
    return k0 * (k0 - 1) / np.maximum(k1, 1e-9)


def cap(p: Arr, a, b, r0: float, r1: Optional[float] = None) -> Arr:
    a = np.asarray(a, dtype=F)
    b = np.asarray(b, dtype=F)
    ab = b - a
    t = np.clip(((p - a) @ ab) / float(ab @ ab), 0, 1)
    d = length(p - a - t[:, None] * ab)
    return d - (r0 if r1 is None else r0 + (r1 - r0) * t)


def box(p: Arr, c, h, r: float = 0.0) -> Arr:
    q = np.abs(p - V(*c)) - V(*h) + r
    return length(np.maximum(q, 0)) + np.minimum(q.max(-1), 0) - r


def obox(p: Arr, c: Arr, axes: Arr, h, r: float = 0.0) -> Arr:
    return box((p - c) @ axes.T, (0, 0, 0), h, r)


def oell(p: Arr, c: Arr, axes: Arr, r) -> Arr:
    return ell((p - c) @ axes.T, (0, 0, 0), r)


def torus(p: Arr, c, n, R: float, r: float) -> Arr:
    n = unit(V(*n))
    q = p - V(*c)
    h = q @ n
    rad = length(q - h[:, None] * n)
    return np.sqrt((rad - R) ** 2 + h * h) - r


def smin(a: Arr, b: Arr, k: float) -> Arr:
    h = np.clip(.5 + .5 * (b - a) / k, 0, 1)
    return b + (a - b) * h - k * h * (1 - h)


def smax(a: Arr, b: Arr, k: float) -> Arr:
    return -smin(-a, -b, k)


def rbox2(x: Arr, y: Arr, hx: float, hy: float, r: float) -> Arr:
    qx = np.abs(x) - hx + r
    qy = np.abs(y) - hy + r
    return np.hypot(np.maximum(qx, 0), np.maximum(qy, 0)) + np.minimum(np.maximum(qx, qy), 0) - r


def seg2(x: Arr, y: Arr, a, b, r: float) -> Arr:
    ax, ay = a
    bx, by = b
    dx, dy = bx - ax, by - ay
    t = np.clip(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy), 0, 1)
    return np.hypot(x - ax - t * dx, y - ay - t * dy) - r


def poly2(x: Arr, y: Arr, pts, r: float) -> Arr:
    d = seg2(x, y, pts[0], pts[1], r)
    for a, b in zip(pts[1:-1], pts[2:]):
        d = np.minimum(d, seg2(x, y, a, b, r))
    return d


def heart2(x: Arr, y: Arr) -> Arr:
    """Heart with its tip at (0,0) and its top at y=1 (after Inigo Quilez)."""
    x = np.abs(x)
    a = np.hypot(x - .25, y - .75) - np.sqrt(2.0) / 4
    m = .5 * np.maximum(x + y, 0)
    b = np.sqrt(np.minimum(x * x + (y - 1) ** 2, (x - m) ** 2 + (y - m) ** 2)) * np.sign(x - y)
    return np.where(x + y > 1, a, b).astype(F)


def grad(f: Callable[[Arr], Arr], p: Arr, e: float = 1e-3) -> Arr:
    g = np.empty_like(p)
    for i in range(3):
        o = np.zeros(3, F)
        o[i] = e
        g[:, i] = f(p + o) - f(p - o)
    return g / (2 * e)


def trace_z(f: Callable[[Arr], Arr], x: float, y: float, z0: float = .6) -> Arr:
    p = V(x, y, z0)[None]
    for _ in range(60):
        p[0, 2] -= float(f(p)[0]) * .8
    return p[0]


# ------------------------------------------------------------------ head
EYE = V(.125, 1.60, .235)
EYE_R = .112
NOSE = V(0, 1.490, .335)
MOUTH_Y = 1.375


def sd_head_core(p: Arr) -> Arr:
    q = absx(p)
    d = ell(p, (0, 1.625, -.01), (.325, .295, .315))
    d = smin(d, ell(p, (0, 1.455, .02), (.292, .205, .262)), .10)
    d = smin(d, ell(q, (.17, 1.43, .12), (.11, .09, .11)), .07)          # jowls
    d = smin(d, ell(p, (0, 1.728, .17), (.235, .06, .13)), .06)          # brow ridge
    d = smin(d, ell(p, (0, 1.375, .175), (.165, .09, .125)), .06)        # muzzle
    bag = torus(q, (.125, 1.60, .258), (0, .12, 1), .121, .022)
    bag = smax(bag, q[:, 1] - 1.555 - .25 * np.abs(q[:, 0] - .125), .03)
    d = smin(d, bag, .022)
    d = smin(d, ell(p, NOSE, (.066, .060, .068)), .028)
    d = smin(d, ell(q, (.045, 1.468, .325), (.03, .026, .03)), .02)      # nostril wings
    return d


def sd_neck(p: Arr) -> Arr:
    return cap(p, (0, 1.08, -.01), (0, 1.32, 0), .088)


def sd_head(p: Arr) -> Arr:
    return smin(sd_head_core(p), sd_neck(p), .04)


def sd_eyeballs(p: Arr) -> Arr:
    return sph(absx(p), EYE, EYE_R)


LID_IN, LID_OUT = .1175, .1275


def sd_lids(p: Arr, elev: float = 9.0, roll: float = 8.0, off: float = .05) -> Arr:
    """More than half a shell, cut by an offset plane: the edge is an arch that is lowest at the
    sides, sits at `elev` degrees in front, and shuts the eye after about 64 degrees about X."""
    q = absx(p)
    v = q - EYE
    r = length(v)
    mid = (LID_IN + LID_OUT) / 2
    shell = np.abs(r - mid) - (LID_OUT - LID_IN) / 2
    te, tr = np.radians(elev) + np.arcsin(off / mid), np.radians(roll)
    n = unit(V(np.sin(tr), np.cos(te), -np.sin(te)))
    return smax(shell, -(v @ n) - off, .006)


def brow2(q: Arr) -> Arr:
    """2D brow in the mirrored XY plane: a fat slug, thick at the nose end, arched."""
    a = np.radians(-10.0)
    x = q[:, 0] - .128
    y = q[:, 1] - 1.757
    u = x * np.cos(a) - y * np.sin(a)
    v = x * np.sin(a) + y * np.cos(a) + .014 * (u / .08) ** 2
    half = .030 - .011 * sstep(-.07, .08, u)
    return np.hypot(np.maximum(np.abs(u) - .058, 0), v) - half


def sd_brows(p: Arr) -> Arr:
    q = absx(p)
    d = np.abs(sd_head_core(p) - .012) - .014
    return smax(smax(d, brow2(q), .014), .1 - p[:, 2], .01)


# ------------------------------------------------------------------ hair
def _hair_clumps() -> list[tuple[Arr, Arr, Arr, Arr, float, float]]:
    """Chunky bedhead locks: (root, bend, bend, tip, root radius, tip radius)."""
    rng = np.random.default_rng(11)
    H = V(0, 1.625, -.01)
    R = V(.325, .295, .315)
    out = []
    n = 30
    for i in range(n):
        f = (i + .5) / n
        phi = np.arccos(1 - 1.30 * f)
        th = i * 2.39996 + .9
        d = V(np.sin(phi) * np.sin(th), np.cos(phi), np.sin(phi) * np.cos(th))
        if d[2] > .30 and d[1] < .66:
            continue
        if abs(d[0]) > .72 and d[1] < .42:
            continue
        root = H + d * R * .90
        swirl = unit(np.cross(V(0, 1, 0), d) + V(1e-4, 0, 0))
        dv = unit(d * .7 + swirl * .75 + V(0, .22, -.10) + rng.normal(0, .16, 3).astype(F))
        L = float(rng.uniform(.11, .19))
        m1 = root + dv * L * .40
        m2 = m1 + unit(dv + swirl * .7) * L * .34
        tip = m2 + unit(dv + swirl * 1.3 + V(0, -.45, 0)) * L * .26
        out.append((root, m1, m2, tip, float(rng.uniform(.092, .112)), .019))
    hero = [
        ((.02, 1.85, -.06), (.06, 1.94, -.08), (.12, 1.975, -.07), (.185, 1.955, -.03), .095, .02),
        ((-.06, 1.85, -.03), (-.10, 1.93, -.02), (-.16, 1.96, .0), (-.215, 1.92, .04), .09, .02),
        ((.00, 1.84, -.14), (-.03, 1.92, -.20), (-.08, 1.96, -.25), (-.14, 1.94, -.29), .09, .02),
        ((.09, 1.84, .12), (.115, 1.865, .225), (.135, 1.845, .285), (.15, 1.795, .315), .082,
         .019),
        ((-.05, 1.85, .13), (-.08, 1.88, .235), (-.13, 1.865, .29), (-.18, 1.815, .30), .082, .019),
        ((.02, 1.86, .14), (.03, 1.895, .25), (.01, 1.885, .31), (-.02, 1.85, .335), .07, .018),
        ((.20, 1.77, .07), (.265, 1.82, .14), (.31, 1.815, .19), (.335, 1.775, .225), .075, .018),
        ((-.21, 1.77, .05), (-.285, 1.83, .09), (-.34, 1.835, .13), (-.385, 1.80, .16), .075, .018),
        ((.16, 1.50, -.21), (.20, 1.42, -.255), (.24, 1.39, -.255), (.28, 1.395, -.23), .075, .018),
        ((-.12, 1.49, -.22), (-.15, 1.41, -.275), (-.15, 1.37, -.30), (-.125, 1.335, -.315), .075,
         .018),
        ((.0, 1.48, -.24), (.03, 1.405, -.295), (.06, 1.375, -.305), (.10, 1.365, -.29), .075,
         .018),
    ]
    out += [(V(*a), V(*b), V(*c), V(*e), r0, r1) for a, b, c, e, r0, r1 in hero]
    return out


HAIR = _hair_clumps()


def hairline(p: Arr) -> Arr:
    return np.maximum(1.60 + .78 * p[:, 2], 1.40) + .014 * np.sin(p[:, 0] * 34 + 1.0)


def sd_hair(p: Arr) -> Arr:
    up = p[:, 1] - hairline(p)
    # the cap thins out to nothing at the hairline, so there is no helmet ledge
    d = smax(sd_head_core(p) - (.004 + .024 * sstep(.0, .11, up)), -up, .012)
    d = smax(d, -sd_eyeballs(p) + .03, .02)
    for root, m1, m2, tip, r0, r1 in HAIR:
        ra, rb = r0 * .84, r0 * .56
        c = smin(cap(p, root, m1, r0, ra), cap(p, m1, m2, ra, rb), .025)
        c = smin(c, cap(p, m2, tip, rb, r1), .02)
        d = smin(d, c, .011)
    return smax(d, -(sd_headset_band(p) - .010), .02)


# ------------------------------------------------------------------ headset
HS_C = V(0, 1.585, -.015)
CUP = V(.352, 1.575, -.015)


def _cyl_x(q: Arr, c: Arr, rad: float, hx: float, rr: float) -> Arr:
    dr = np.hypot(q[:, 1] - c[1], q[:, 2] - c[2]) - rad + rr
    dx = np.abs(q[:, 0] - c[0]) - hx + rr
    return np.hypot(np.maximum(dr, 0), np.maximum(dx, 0)) + np.minimum(np.maximum(dr, dx), 0) - rr


def sd_headset_band(p: Arr) -> Arr:
    q = absx(p)
    rad = np.hypot(q[:, 0], q[:, 1] - HS_C[1])
    band = rbox2(rad - .374, p[:, 2] - HS_C[2], .013, .042, .011)
    band = smax(band, 1.60 - q[:, 1], .01)
    pad = rbox2(rad - .362, p[:, 2] - HS_C[2], .012, .036, .011)        # soft pad under the top
    pad = smax(pad, 1.85 - q[:, 1], .02)
    return np.minimum(band, pad)


def sd_headset_cups(p: Arr) -> Arr:
    q = absx(p)
    cup = _cyl_x(q, CUP, .112, .04, .022)
    yoke = cap(q, (.378, 1.70, -.015), (.385, 1.585, -.015), .017)
    return smin(cup, yoke, .012)


def sd_headset_cushion(p: Arr) -> Arr:
    return torus(absx(p), (.312, 1.575, -.015), (1, 0, 0), .083, .03)


def sd_headset_ring(p: Arr) -> Arr:
    q = absx(p)
    d = torus(q, (.39, 1.575, -.015), (1, 0, 0), .07, .008)
    return np.minimum(d, _cyl_x(q, V(.39, 1.575, -.015), .028, .008, .006))


MIC = [V(.375, 1.515, .045), V(.345, 1.385, .215), V(.235, 1.318, .322)]
MIC_TIP = V(.205, 1.312, .335)


def sd_headset_mic(p: Arr) -> Arr:
    d = smin(cap(p, MIC[0], MIC[1], .0105), cap(p, MIC[1], MIC[2], .0105), .03)
    return d


def sd_headset_foam(p: Arr) -> Arr:
    return ell(p, MIC_TIP, (.036, .028, .028))


def sd_headset(p: Arr) -> Arr:
    d = np.minimum(sd_headset_band(p), sd_headset_cups(p))
    d = np.minimum(d, sd_headset_cushion(p))
    return np.minimum(d, np.minimum(sd_headset_mic(p), sd_headset_foam(p)))


# ------------------------------------------------------------------ hoodie
SH = V(.19, 1.12, 0)
EL = V(.39, .92, 0)
WR = V(.515, .777, .017)
HANDJ = V(.545, .745, .02)
ARM_U = unit(HANDJ - EL)
ARM_F = unit(V(0, 0, 1) - ARM_U * ARM_U[2])
ARM_N = np.cross(ARM_U, ARM_F).astype(F)      # points in and down: palm normal of a relaxed hand


def sd_torso(p: Arr) -> Arr:
    d = ell(p, (0, 1.03, .01), (.218, .20, .182))
    d = smin(d, ell(p, (0, .835, .042), (.224, .255, .215)), .08)
    d = smin(d, cap(p, (-.15, 1.135, 0), (.15, 1.135, 0), .088), .07)
    return d


def sd_sleeve(q: Arr) -> Arr:
    d = cap(q, SH, EL, .097, .088)
    d = smin(d, cap(q, EL, WR, .088, .076), .03)
    # two soft folds at the elbow, so the sleeve reads as cloth
    for k, r in ((-.035, .086), (.03, .083)):
        c = EL + ARM_U * k
        d = smin(d, torus(q, c, ARM_U, r - .012, .02), .025)
    return d


def pocket2(x: Arr, y: Arr) -> Arr:
    hw = .155 - .30 * (y - .715)
    d = np.maximum(np.abs(x) - hw, np.abs(y - .79) - .075)
    return d + .012


def sd_hoodie(p: Arr) -> Arr:
    q = absx(p)
    t = sd_torso(p)
    d = smax(t, .668 - p[:, 1], .03)
    d = smin(d, sd_sleeve(q), .05)
    hood = ell(p, (0, 1.165, -.14), (.195, .095, .12))
    hood = smax(hood, -ell(p, (0, 1.26, -.13), (.13, .06, .09)), .03)      # the hood sags open
    d = smin(d, hood, .04)
    collar = torus(p, (0, 1.205, -.012), (0, 1, .28), .120, .043)
    d = smin(d, collar, .035)
    pk = np.maximum(np.maximum(t - .011, pocket2(p[:, 0], p[:, 1])), -p[:, 2])
    d = smin(d, pk - .007, .006)
    return d


def sd_hem(p: Arr) -> Arr:
    d = ell(p, (0, .688, .032), (.190, .040, .170))
    ang = np.arctan2(p[:, 0], p[:, 2] - .03)
    return d + .0028 * np.cos(38 * ang) * sstep(.04, .0, np.abs(d))


def _around(q: Arr, c: Arr) -> Arr:
    v = q - c
    return np.arctan2(v @ ARM_F, v @ ARM_N)


def sd_cuffs(p: Arr) -> Arr:
    q = absx(p)
    v = q - (WR + ARM_U * .009)
    h = v @ ARM_U
    dr = length(v - h[:, None] * ARM_U) - .0665 + .012
    dh = np.abs(h) - .022 + .012
    d = np.hypot(np.maximum(dr, 0), np.maximum(dh, 0)) + np.minimum(np.maximum(dr, dh), 0) - .012
    ribs = np.cos(16 * _around(q, WR)) * sstep(.02, .008, np.abs(h)) * sstep(.03, .0, np.abs(d))
    return d + .0026 * ribs


def sd_hoodie_all(p: Arr) -> Arr:
    return np.minimum(sd_hoodie(p), np.minimum(sd_hem(p), sd_cuffs(p)))


def _string_pts(sx: float) -> list[Arr]:
    pts = []
    for x, y in ((.052, 1.19), (.060, 1.13), (.066, 1.06), (.060, .995)):
        s = trace_z(sd_hoodie, sx * x, y)
        pts.append(s + V(0, 0, .006))
    return pts


STRINGS = [_string_pts(1.0), _string_pts(-1.0)]
STRINGS[1][-1] = STRINGS[1][-1] + V(-.012, .035, 0)      # one string hangs shorter


def sd_strings(p: Arr) -> Arr:
    d = np.full(len(p), 9.0, F)
    for pts in STRINGS:
        for a, b in zip(pts[:-1], pts[1:]):
            d = np.minimum(d, cap(p, a, b, .0075))
    return d


def sd_aglets(p: Arr) -> Arr:
    d = np.full(len(p), 9.0, F)
    for pts in STRINGS:
        e = pts[-1]
        d = np.minimum(d, cap(p, e + V(0, .004, 0), e + V(0, -.028, .002), .0095))
    return d


PRINT_C = (.108, 1.062)


def print2(x: Arr, y: Arr) -> Arr:
    x = x - PRINT_C[0]
    y = y - PRINT_C[1]
    d = np.full(len(x), 9.0, F)
    candles = ((-.030, -.018, .011, .012), (0, -.004, .016, .012), (.030, .014, .022, .013))
    for cx, cy, hh, wk in candles:
        d = np.minimum(d, rbox2(x - cx, y - cy, .0105, hh, .003))
        d = np.minimum(d, rbox2(x - cx, y - cy, .0026, hh + wk, .002))
    return d


def sd_print(p: Arr) -> Arr:
    d = np.abs(sd_hoodie(p) - .0015) - .0035
    return np.maximum(np.maximum(d, print2(p[:, 0], p[:, 1])), -p[:, 2])


# ------------------------------------------------------------------ hands and phone
def _hand_relaxed(q: Arr) -> Arr:
    ax = np.stack([ARM_U, ARM_F, ARM_N])
    P = HANDJ + ARM_U * .058
    d = oell(q, P, ax, (.062, .058, .036))
    d = smin(d, cap(q, HANDJ - ARM_U * .03, HANDJ + ARM_U * .02, .046), .03)    # wrist
    for fo, ln in ((-.040, .058), (-.002, .066), (.034, .060)):
        b = P + ARM_U * .042 + ARM_F * fo
        m = b + ARM_U * ln * .55 + ARM_N * .006
        t = m + ARM_U * ln * .45 + ARM_N * .022
        f = smin(cap(q, b, m, .0245, .0235), cap(q, m, t, .0235, .0215), .01)
        d = smin(d, f, .012)
    b = P + ARM_F * .042 - ARM_U * .012
    t = b + ARM_F * .04 + ARM_U * .042 + ARM_N * .012
    return smin(d, cap(q, b, t, .026, .0225), .014)


PH_A = ARM_U
PH_N = unit(V(-.50, -.34, .80) - ARM_U * float(V(-.50, -.34, .80) @ ARM_U))    # screen normal
PH_B = np.cross(PH_A, PH_N).astype(F)                                          # screen right
PH_AX = np.stack([PH_A, PH_B, PH_N])
PH_C = HANDJ + PH_A * .112 + PH_N * .026
PH_H = (.098, .052, .010)


def _sd_phone(p: Arr) -> Arr:
    d = obox(p, PH_C, PH_AX, PH_H, .009)
    cam = oell(p, PH_C + PH_A * .06 + PH_B * .022 - PH_N * .011, PH_AX, (.02, .016, .006))
    return np.minimum(d, cam)


def _hand_phone(p: Arr) -> Arr:
    P = HANDJ + PH_A * .06 - PH_N * .014
    d = oell(p, P, PH_AX, (.064, .056, .034))
    d = smin(d, cap(p, HANDJ - ARM_U * .03, HANDJ + ARM_U * .02, .046), .03)
    for s in (.045, .083, .121):
        b = HANDJ + PH_A * s - PH_N * .012 + PH_B * .030
        g = HANDJ + PH_A * s + PH_N * .024 + PH_B * (PH_H[1] + .024)
        t = HANDJ + PH_A * s + PH_N * (.026 + PH_H[2] + .017) + PH_B * (PH_H[1] - .014)
        f = smin(cap(p, b, g, .0235), cap(p, g, t, .0235, .0215), .012)
        d = smin(d, f, .012)
    b = HANDJ + PH_A * .035 - PH_N * .012 - PH_B * .030
    g = HANDJ + PH_A * .062 + PH_N * .022 - PH_B * (PH_H[1] + .024)
    t = HANDJ + PH_A * .098 + PH_N * (.026 + PH_H[2] + .018) - PH_B * (PH_H[1] - .020)
    f = smin(cap(p, b, g, .026), cap(p, g, t, .026, .023), .012)
    return smin(d, f, .012)


HAND_S = 1.32


def _hs(q: Arr) -> Arr:
    return ((q - HANDJ) / HAND_S + HANDJ).astype(F)


def sd_phone(p: Arr) -> Arr:
    return _sd_phone(_hs(p)) * HAND_S


def sd_hands(p: Arr) -> Arr:
    q = _hs(absx(p))
    return np.where(p[:, 0] >= 0, _hand_phone(q), _hand_relaxed(q)) * HAND_S


# ------------------------------------------------------------------ legs, boxers, socks, slides
def sd_boxers(p: Arr) -> Arr:
    q = absx(p)
    d = ell(p, (0, .65, .0), (.178, .11, .155))
    leg = cap(q, (.098, .64, 0), (.116, .455, .006), .087, .096)
    d = smin(d, leg, .04)
    d = smax(d, .468 - p[:, 1], .008)
    d = smax(d, -cap(q, (.112, .52, .005), (.116, .43, .006), .079), .008)
    return smax(d, p[:, 1] - .745, .01)


def sd_legs(p: Arr) -> Arr:
    q = absx(p)
    d = cap(q, (.10, .66, 0), (.11, .39, .01), .060, .049)
    d = smin(d, sph(q, (.11, .385, .024), .050), .02)
    d = smin(d, cap(q, (.11, .39, .01), (.115, .10, 0), .047, .037), .02)
    d = smin(d, ell(q, (.112, .30, -.008), (.043, .07, .041)), .03)
    return d


def _sock_foot(q: Arr) -> Arr:
    d = ell(q, (.115, .066, .052), (.057, .05, .118))
    return smin(d, sph(q, (.115, .07, -.035), .05), .03)


def sd_sock_up(p: Arr) -> Arr:
    """Left sock (+X), pulled up the shin."""
    d = cap(p, (.1125, .335, .004), (.115, .10, 0), .0565, .051)
    d = smin(d, _sock_foot(p), .03)
    top = cap(p, (.1125, .325, .004), (.1125, .347, .004), .061)
    ang = np.arctan2(p[:, 0] - .1125, p[:, 2] - .006)
    top = top + .0022 * np.cos(22 * ang) * sstep(.04, 0, np.abs(top))
    return smin(d, top, .006)


def sd_sock_slouch(p: Arr) -> Arr:
    """Right sock (-X), bunched around the ankle."""
    q = absx(p)
    d = _sock_foot(q)
    for y, R, r, tx, tz in ((.118, .040, .030, .10, .0), (.158, .043, .026, -.14, .10),
                            (.192, .041, .022, .12, -.12)):
        d = smin(d, torus(q, (.115, y, .002), (tx, 1, tz), R, r), .012)
    return d


def sd_socks(p: Arr) -> Arr:
    return np.where(p[:, 0] >= 0, sd_sock_up(p), sd_sock_slouch(p))


def sd_stripes(p: Arr, which: int) -> Arr:
    """Raised stripe bands on the socks. which: 0 = green, 1 = red."""
    d = np.abs(sd_socks(p) - .0012) - .003
    y = p[:, 1]
    if which == 0:
        band = np.where(p[:, 0] >= 0, np.abs(y - .297) - .0085, np.abs(y - .196) - .007)
    else:
        band = np.where(p[:, 0] >= 0, np.abs(y - .270) - .0085, np.abs(y - .9) - .007)
    return np.maximum(d, band)


def _strap_mid(q: Arr) -> Arr:
    v = (q[:, :2] - V(.115, .028)) / V(.071, .098)
    k0 = length(v)
    k1 = length(v / V(.071, .098))
    return k0 * (k0 - 1) / np.maximum(k1, 1e-9)


def sd_slides(p: Arr) -> Arr:
    q = absx(p)
    sole = box(q, (.115, .024, .05), (.072, .024, .15), .024)
    sole = smax(sole, -ell(q, (.115, .082, .05), (.058, .04, .13)), .012)
    strap = np.abs(_strap_mid(q)) - .0125
    strap = smax(strap, np.abs(q[:, 2] - .085) - .058, .012)
    strap = smax(strap, .02 - q[:, 1], .008)
    return smin(sole, strap, .01)


def sd_slide_stripes(p: Arr) -> Arr:
    q = absx(p)
    d = np.abs(sd_slides(p) - .0012) - .003
    band = np.minimum(np.abs(q[:, 2] - .066) - .009, np.abs(q[:, 2] - .104) - .009)
    return np.maximum(np.maximum(np.maximum(d, band), .062 - q[:, 1]), .004 - _strap_mid(q))


def _heart_frames() -> list[tuple[Arr, Arr, Arr, Arr]]:
    rng = np.random.default_rng(3)
    out = []
    for sx in (1.0, -1.0):
        for y, off, k in ((.508, .0, 7), (.565, .5, 7), (.625, .15, 7)):
            for j in range(k):
                ang = (j + off) / k * 2 * np.pi
                dirn = V(np.sin(ang), 0, np.cos(ang))
                p = (V(sx * .108, y, .004) + dirn * .16)[None]
                if sd_boxers(p)[0] < .03:
                    continue
                for _ in range(40):
                    p = p - dirn * sd_boxers(p)[0] * .8
                if abs(sd_boxers(p)[0]) > 1e-3 or abs(p[0, 0]) < .03:
                    continue
                n = unit(grad(sd_boxers, p)[0])
                up = unit(V(0, 1, 0) - n * n[1])
                right = np.cross(up, n).astype(F)
                a = float(rng.uniform(-.45, .45))
                up, right = up * np.cos(a) + right * np.sin(a), right * np.cos(a) - up * np.sin(a)
                out.append((p[0].copy(), right.astype(F), up.astype(F), n))
    return out


HEARTS = _heart_frames()
HEART_S = .040


def sd_hearts(p: Arr) -> Arr:
    d = np.abs(sd_boxers(p) - .0012) - .003
    m = d < .008
    if not m.any():
        return d
    pm = p[m]
    h = np.full(len(pm), 9.0, F)
    for c, right, up, n in HEARTS:
        v = pm - c
        near = (v * v).sum(-1) < (HEART_S * .9) ** 2
        if not near.any():
            continue
        vv = v[near]
        hd = heart2((vv @ right) / HEART_S, (vv @ up) / HEART_S + .5) * HEART_S
        h[near] = np.minimum(h[near], np.maximum(hd, np.abs(vv @ n) - .02))
    d[m] = np.maximum(d[m], h)
    return d


# ------------------------------------------------------------------ pendant
COIN_C = trace_z(sd_hoodie, 0, 1.006) + V(0, 0, .0085)
COIN_AX = unit(V(0, .12, 1))


def sd_coin(p: Arr) -> Arr:
    v = p - COIN_C
    h = v @ COIN_AX
    rad = length(v - h[:, None] * COIN_AX)
    dr, dh = rad - .044 + .003, np.abs(h) - .0062 + .003
    d = np.hypot(np.maximum(dr, 0), np.maximum(dh, 0)) + np.minimum(np.maximum(dr, dh), 0) - .003
    d = smin(d, torus(p, COIN_C, COIN_AX, .0395, .0048), .003)
    x, y = v[:, 0], v[:, 1]
    relief = np.minimum(rbox2(x, y, .0095, .015, .003), rbox2(x, y, .0028, .027, .002))
    d = np.minimum(d, np.maximum(relief, np.abs(h) - .0095))
    bail = torus(p, COIN_C + V(0, .051, -.004), (1, 0, 0), .0095, .0036)
    return np.minimum(d, bail)


# ------------------------------------------------------------------ mouths (shells on the head)
def sd_jaw_drop(p: Arr) -> Arr:
    return ell(p, (0, 1.335, .085), (.172, .118, .185))


def sd_scream_base(p: Arr) -> Arr:
    """Head with the jaw hanging open; only the scream mouth uses it."""
    return smin(sd_head_core(p), sd_jaw_drop(p), .05) - .0015


def _mouth_shell(p: Arr, off: float, th: float = .003, base=sd_head_core) -> Arr:
    return np.maximum(np.abs(base(p) - off) - th, .12 - p[:, 2])


SMIRK = [(-.082, MOUTH_Y - .004), (-.03, MOUTH_Y - .012), (.035, MOUTH_Y - .002),
         (.088, MOUTH_Y + .034)]


def _smirk_open(x: Arr, y: Arr, r: float) -> Arr:
    return seg2(x, y, (.012, MOUTH_Y - .001), (.074, MOUTH_Y + .022), r)


SCREAM_Y = 1.316


def _scream2(x: Arr, y: Arr) -> Arr:
    hw = .108 - .22 * (1.39 - y).clip(0, 1)
    return rbox2(x, y - SCREAM_Y, hw, .108, .06)


def mouth2(kind: str, layer: str, x: Arr, y: Arr) -> Arr:
    if kind == "flat":
        pts = [(-.085, MOUTH_Y), (-.035, MOUTH_Y + .008), (.02, MOUTH_Y - .005),
               (.085, MOUTH_Y + .004)]
        return poly2(x, y, pts, .0085)
    if kind == "smirk":
        if layer == "dark":
            d = np.minimum(poly2(x, y, SMIRK, .0085), _smirk_open(x, y, .024))
            return np.minimum(d, seg2(x, y, (.079, MOUTH_Y + .046), (.098, MOUTH_Y + .026), .0055))
        teeth = np.maximum(_smirk_open(x, y, .0155), (MOUTH_Y + .006 + .37 * (x - .04)) - y)
        gaps = np.abs(np.mod(x * 1 + y * .37 + .002, .021) - .0105) - .0012
        if layer == "teeth":
            return np.maximum(np.maximum(teeth, -gaps), -(np.abs(x - .058) - .0098))
        return np.maximum(teeth, np.abs(x - .058) - .0082)            # the gold tooth
    d = _scream2(x, y)
    if layer == "dark":
        return d
    inner = d + .010
    if layer == "throat":
        return np.maximum(np.hypot((x - .0) / 1.25, y - (SCREAM_Y + .012)) - .042, inner)
    if layer == "teeth":
        gaps = np.abs(np.mod(x + .0135, .027) - .0135) - .0012
        top = np.maximum(inner, (SCREAM_Y + .052 + 1.2 * x * x) - y)
        return np.maximum(top, -gaps)
    tongue = np.hypot((x - .006) / 1.35, y - (SCREAM_Y - .078)) - .05
    return np.maximum(tongue, inner + .003)


def sd_mouth(p: Arr, kind: str, layer: str) -> Arr:
    off = {"dark": .0025, "throat": .0045, "teeth": .0055, "tongue": .009, "gold": .0062}[layer]
    th = .006 if layer == "tongue" else .003
    base = sd_scream_base if kind == "scream" else sd_head_core
    return np.maximum(_mouth_shell(p, off, th, base), mouth2(kind, layer, p[:, 0], p[:, 1]))


def sd_scream_jaw(p: Arr) -> Arr:
    return sd_scream_base(p)


# ------------------------------------------------------------------ occluder for baked AO
def sd_occ(p: Arr) -> Arr:
    d = np.minimum(sd_head(p), sd_hair(p))
    d = np.minimum(d, sd_headset(p))
    d = np.minimum(d, sd_eyeballs(p))
    d = np.minimum(d, sd_lids(p))
    d = np.minimum(d, sd_hoodie_all(p))
    d = np.minimum(d, sd_hands(p))
    d = np.minimum(d, sd_phone(p))
    d = np.minimum(d, sd_boxers(p))
    d = np.minimum(d, sd_legs(p))
    d = np.minimum(d, sd_socks(p))
    return np.minimum(d, sd_slides(p))


AO_H = (.012, .03, .06, .11, .19)
AO_W = (.30, .25, .20, .15, .10)
AO_TINT = srgb("#4a2a2e")


def bake_ao(p: Arr, n: Arr, strength: float) -> Arr:
    occ = np.zeros(len(p), F)
    for h, w in zip(AO_H, AO_W):
        d = sd_occ(p + n * h)
        occ += w * np.clip((h - d) / h, 0, 1)
    return 1 - np.clip(occ * 1.35 * strength, 0, 1) ** .9


# ------------------------------------------------------------------ skin weights
def wz(n: int) -> Arr:
    return np.zeros((n, len(BONES)), F)


def w_one(bone: str) -> Callable[[Arr], Arr]:
    def f(p: Arr) -> Arr:
        w = wz(len(p))
        w[:, BI[bone]] = 1
        return w
    return f


def w_side(stem: str) -> Callable[[Arr], Arr]:
    def f(p: Arr) -> Arr:
        w = wz(len(p))
        left = p[:, 0] >= 0
        w[left, BI[stem + "L"]] = 1
        w[~left, BI[stem + "R"]] = 1
        return w
    return f


def w_head(p: Arr) -> Arr:
    w = wz(len(p))
    y = p[:, 1] + .25 * np.clip(p[:, 2], -1, .2)     # the jaw line stays with the head
    a = sstep(1.15, 1.23, y)
    b = sstep(1.25, 1.33, y)
    w[:, BI["chest"]] = 1 - a
    w[:, BI["neck"]] = a * (1 - b)
    w[:, BI["head"]] = a * b
    return w


def w_hair(p: Arr) -> Arr:
    w = wz(len(p))
    t = sstep(.035, .15, sd_head_core(p)) * sstep(1.74, 1.9, p[:, 1])
    w[:, BI["hairTop"]] = t
    w[:, BI["head"]] = 1 - t
    return w


def w_body(p: Arr) -> Arr:
    """Hoodie and everything lying on it: torso chain blended into the two arm chains."""
    w = wz(len(p))
    q = absx(p)
    y = p[:, 1]
    s1 = sstep(.775, .945, y)
    s2 = sstep(.95, 1.09, y)
    arm = sstep(-.04, .04, sd_torso(p) - cap(q, SH, WR + ARM_U * .1, .095, .075))
    arm = arm * sstep(.13, .24, q[:, 0] + .35 * (1.12 - y))
    nk = .35 * sstep(1.17, 1.25, y) * (1 - arm) * sstep(.2, .1, q[:, 0])
    tor = 1 - arm
    w[:, BI["hips"]] = tor * (1 - s1)
    w[:, BI["spine"]] = tor * s1 * (1 - s2)
    w[:, BI["chest"]] = tor * s1 * s2 * (1 - nk / np.maximum(tor, 1e-6))
    w[:, BI["neck"]] = nk * s1 * s2
    bis = unit(unit(EL - SH) + ARM_U)
    e = sstep(-.075, .075, (q - EL) @ bis)
    hd = sstep(-.015, .035, (q - HANDJ) @ ARM_U)
    left = p[:, 0] >= 0
    for side, m in (("L", left), ("R", ~left)):
        w[m, BI["upperArm" + side]] = (arm * (1 - e))[m]
        w[m, BI["foreArm" + side]] = (arm * e * (1 - hd))[m]
        w[m, BI["hand" + side]] = (arm * e * hd)[m]
    return w


def w_legs(p: Arr) -> Arr:
    w = wz(len(p))
    y = p[:, 1]
    k = sstep(.455, .325, y)
    f = sstep(.155, .085, y - .25 * np.clip(p[:, 2] - .03, 0, 1))
    left = p[:, 0] >= 0
    for side, m in (("L", left), ("R", ~left)):
        w[m, BI["thigh" + side]] = (1 - k)[m]
        w[m, BI["shin" + side]] = (k * (1 - f))[m]
        w[m, BI["foot" + side]] = (k * f)[m]
    return w


def w_boxers(p: Arr) -> Arr:
    w = wz(len(p))
    th = sstep(.70, .57, p[:, 1]) * sstep(.0, .06, np.abs(p[:, 0]))
    left = p[:, 0] >= 0
    w[:, BI["hips"]] = 1 - th
    w[left, BI["thighL"]] = th[left]
    w[~left, BI["thighR"]] = th[~left]
    return w


# ------------------------------------------------------------------ colours
C = {k: srgb(v) for k, v in dict(
    skin="#e9b99b", skin_warm="#e29f86", nose="#d2504c", bag="#7d5a96", stubble="#7d7470",
    lid="#dba88f", hair="#2e1b16", hair_tip="#6a3f26", hoodie="#f6b62d", hoodie_deep="#e39a14",
    cream="#d6ccb8", green="#17c964", red="#f0263c", white="#d6d2c8", grime="#a89f92",
    blue="#2a5bd7", blue_deep="#1c3f9e", char="#1d2b2e", char_soft="#3b4a4c", ink="#07191b",
    eye="#f8f1e4", eye_pink="#eda397", vein="#cf3640", iris="#35b887", limbal="#0c3b33",
    mouth="#3a0c14", throat="#16040a", tongue="#ea6a7c", gold="#e3a62c", phone="#141d20",
    stub_dot="#4a3b36",
).items()}


def c_head(p: Arr, n: Arr) -> Arr:
    q = absx(p)
    c = flat(C["skin"], len(p))
    cheek = sstep(.13, .03, length((q - V(.2, 1.455, .2)) * V(1, 1.2, .8)))
    c = mix(c, C["skin_warm"], cheek * .55)
    stub = sstep(1.50, 1.42, p[:, 1] - .10 * np.abs(p[:, 0])) * sstep(-.02, .10, p[:, 2])
    stub *= sstep(1.20, 1.27, p[:, 1])
    c = mix(c, C["stubble"], stub * .42)
    bag = torus(q, (.125, 1.60, .258), (0, .12, 1), .124, .0)
    bagm = sstep(.045, .012, bag) * sstep(1.59, 1.54, q[:, 1]) * sstep(.1, .2, p[:, 2])
    bagm *= sstep(.27, .20, q[:, 0])
    c = mix(c, C["bag"], bagm * .85)
    nose = sstep(.115, .035, length(p - NOSE))
    c = mix(c, C["nose"], nose * .75)
    ear = sstep(.08, .02, length(q - V(.31, 1.56, 0)))
    return mix(c, C["skin_warm"], ear * .5)


def c_hair(p: Arr, n: Arr) -> Arr:
    t = sstep(.02, .15, sd_head_core(p))
    return mix(flat(C["hair"], len(p)), C["hair_tip"], t * .8)


def c_hoodie(p: Arr, n: Arr) -> Arr:
    c = flat(C["hoodie"], len(p))
    t = sd_torso(p)
    edge = sstep(.004, .0, np.abs(pocket2(p[:, 0], p[:, 1]) - .004)) * (p[:, 2] > 0) * (t < .03)
    c = mix(c, C["hoodie_deep"], edge * .5)
    return mix(c, C["hoodie_deep"], sstep(1.16, 1.24, p[:, 1]) * sstep(.02, -.1, p[:, 2]) * .35)


def c_socks(p: Arr, n: Arr) -> Arr:
    grime = sstep(.06, .0, p[:, 1]) * .6 + sstep(.03, .14, p[:, 2]) * sstep(.09, .03, p[:, 1]) * .25
    return mix(flat(C["white"], len(p)), C["grime"], np.clip(grime, 0, 1))


def c_slides(p: Arr, n: Arr) -> Arr:
    return mix(flat(C["blue"], len(p)), C["blue_deep"], sstep(.035, .0, p[:, 1]) * .7)


def c_eyeball(p: Arr, n: Arr) -> Arr:
    ang = np.arccos(np.clip(n[:, 2], -1, 1))
    c = mix(flat(C["eye"], len(p)), C["eye_pink"], sstep(.55, 1.15, ang) * .8)
    return mix(c, C["eye_pink"], sstep(-.2, -.9, n[:, 1]) * .35)


def const(name: str) -> Callable[[Arr, Arr], Arr]:
    return lambda p, n: flat(C[name], len(p))


# ------------------------------------------------------------------ parametric bits
Mesh = tuple[Arr, Arr, Arr]      # verts, faces, normals


def tri_grid(nu: int, nv: int, wrap_u: bool) -> Arr:
    f = []
    cols = nu if wrap_u else nu - 1
    for j in range(nv - 1):
        for i in range(cols):
            a = j * nu + i
            b = j * nu + (i + 1) % nu
            f += [(a, b, a + nu), (b, b + nu, a + nu)]
    return np.array(f, dtype=np.int64)


def frame_of(axis: Arr) -> tuple[Arr, Arr, Arr]:
    a = unit(axis)
    t = unit(np.cross(V(0, 1, 0), a) if abs(a[1]) < .95 else np.cross(V(1, 0, 0), a))
    return a, t, np.cross(a, t).astype(F)


def sphere_cap(c: Arr, r: float, axis: Arr, a0: float, a1: float, nseg: int, nring: int) -> Mesh:
    """Part of a sphere between polar angles a0..a1 around axis (a0 = 0 gives a disc)."""
    a, t, b = frame_of(axis)
    th = np.linspace(max(a0, 1e-4), a1, nring)
    ph = np.linspace(0, 2 * np.pi, nseg, endpoint=False)
    T, P = np.meshgrid(th, ph, indexing="ij")
    n = (np.cos(T)[..., None] * a + np.sin(T)[..., None] * (np.cos(P)[..., None] * t
                                                           + np.sin(P)[..., None] * b))
    n = n.reshape(-1, 3).astype(F)
    f = tri_grid(nseg, nring, True)
    if a0 <= 0:
        n = np.vstack([n, a[None]])
        k = len(n) - 1
        f = np.vstack([f, [(k, (i + 1) % nseg, i) for i in range(nseg)]])
    return c + n * r, f, n


def torus_mesh(c: Arr, axis: Arr, R: float, r: float, nu: int = 9, nv: int = 5) -> Mesh:
    a, t, b = frame_of(axis)
    u = np.linspace(0, 2 * np.pi, nu, endpoint=False)
    v = np.linspace(0, 2 * np.pi, nv, endpoint=False)
    Vv, U = np.meshgrid(v, u, indexing="ij")
    ring = np.cos(U)[..., None] * t + np.sin(U)[..., None] * b
    n = np.cos(Vv)[..., None] * ring + np.sin(Vv)[..., None] * a
    pos = c + ring * R + n * r
    last = (nv - 1) * nu                      # close the tube: last ring back to the first
    seam = [(last + i, last + (i + 1) % nu, i) for i in range(nu)]
    seam += [(last + (i + 1) % nu, (i + 1) % nu, i) for i in range(nu)]
    f = np.vstack([tri_grid(nu, nv, True), seam])
    return pos.reshape(-1, 3).astype(F), f, n.reshape(-1, 3).astype(F)


def join(meshes: list[Mesh]) -> Mesh:
    vs, fs, ns, o = [], [], [], 0
    for v, f, n in meshes:
        vs.append(v)
        fs.append(f + o)
        ns.append(n)
        o += len(v)
    return np.vstack(vs).astype(F), np.vstack(fs), np.vstack(ns).astype(F)


def both_eyes(fn: Callable[[Arr, float], Mesh]) -> Mesh:
    return join([fn(EYE, 1.0), fn(EYE * V(-1, 1, 1), -1.0)])


def mk_eyeballs() -> Mesh:
    return both_eyes(lambda c, s: sphere_cap(c, EYE_R, V(0, 0, 1), 0, 1.6, 40, 18))


def gaze(s: float) -> Arr:
    return unit(V(-.05 * s, -.04, 1))        # a hair cross-eyed, looking a little down


def mk_iris(layer: str) -> Mesh:
    spec = {"limbal": (.0012, .295), "iris": (.0022, .25), "pupil": (.0032, .115)}[layer]
    return both_eyes(lambda c, s: sphere_cap(c, EYE_R + spec[0], gaze(s), 0, spec[1], 28, 5))


def mk_glint() -> Mesh:
    def one(c: Arr, s: float) -> Mesh:
        g = gaze(s)
        a = sphere_cap(c, EYE_R + .0042, unit(g + V(-.17, .19, 0)), 0, .085, 12, 3)
        b = sphere_cap(c, EYE_R + .0042, unit(g + V(.15, -.16, 0)), 0, .04, 10, 3)
        return join([a, b])
    return both_eyes(one)


def mk_veins() -> Mesh:
    rng = np.random.default_rng(5)
    meshes = []
    for s in (1.0, -1.0):
        c = EYE * V(s, 1, 1)
        starts = [(.0 + rng.uniform(-.25, .25)) for _ in range(3)]
        starts += [np.pi + rng.uniform(-.3, .3) for _ in range(3)]
        starts += [-np.pi / 2 + rng.uniform(-.6, .6) for _ in range(4)]
        starts += [np.pi * .25, np.pi * .75]
        for ph0 in starts:
            for branch in range(2):
                n = 12
                th = np.linspace(1.12, rng.uniform(.40, .62) + branch * .2, n)
                ph = ph0 + np.cumsum(rng.normal(0, .075, n)) + (branch * rng.choice([-1, 1]) * .3
                                                                 * np.linspace(0, 1, n) ** .6)
                d = np.stack([np.sin(th) * np.cos(ph), np.sin(th) * np.sin(ph), np.cos(th)], 1)
                wdt = np.linspace(.0036, .0010, n) * (1 - .35 * branch)
                tan = np.gradient(d, axis=0)
                side = unit(np.cross(d, tan))
                r = EYE_R + .0007
                off = side * wdt[:, None]
                v = np.vstack([c + d * r + off, c + d * r - off])
                f = [(i, i + 1, n + i) for i in range(n - 1)] + [(i + 1, n + i + 1, n + i)
                                                                 for i in range(n - 1)]
                meshes.append((v.astype(F), np.array(f), np.vstack([d, d]).astype(F)))
    v, f, n = join(meshes)
    flip = np.einsum("ij,ij->i", np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]]),
                     n[f[:, 0]]) < 0
    f[flip] = f[flip][:, ::-1]
    return v, f, n


def mk_stubble() -> Mesh:
    rng = np.random.default_rng(9)
    pts = []
    while len(pts) < 330:
        x, y = rng.uniform(-.23, .23), rng.uniform(1.265, 1.47)
        if y - .12 * abs(x) > 1.455 or (abs(x) < .075 and y > 1.425):
            continue
        pts.append((x, y))
    xy = np.array(pts, dtype=F)
    p = np.column_stack([xy, np.full(len(xy), .5, F)])
    for _ in range(60):
        p[:, 2] -= sd_head_core(p) * .8
    ok = (np.abs(sd_head_core(p)) < 1e-3) & (p[:, 2] > .09)
    p = p[ok]
    n = unit(grad(sd_head_core, p))
    meshes = []
    for c, nn in zip(p, n):
        a, t, b = frame_of(nn)
        ang = rng.uniform(0, np.pi)
        s = rng.uniform(.0028, .0042)
        ring = [c + nn * .0012 + (t * np.cos(ang + k * np.pi * 2 / 5) + b * np.sin(
            ang + k * np.pi * 2 / 5)) * s for k in range(5)]
        v = np.array(ring, dtype=F)
        meshes.append((v, np.array([(0, 1, 2), (0, 2, 3), (0, 3, 4)]), flat(nn, 5)))
    v, f, n = join(meshes)
    flip = np.einsum("ij,ij->i", np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]]),
                     n[f[:, 0]]) < 0
    f[flip] = f[flip][:, ::-1]
    return v, f, n


def mk_leg_hair() -> Mesh:
    rng = np.random.default_rng(21)
    ps, ns = [], []
    for _ in range(420):
        sx = rng.choice([-1.0, 1.0])
        y = rng.uniform(.375 if sx > 0 else .25, .46)
        ang = rng.uniform(0, 2 * np.pi)
        dirn = V(np.sin(ang), 0, np.cos(ang))
        p = (V(sx * .111, y, .008) + dirn * .12)[None]
        for _ in range(30):
            p = p - dirn * sd_legs(p)[0] * .8
        if abs(sd_legs(p)[0]) > 1e-3 or sd_socks(p)[0] < .004 or sd_boxers(p)[0] < .004:
            continue
        ps.append(p[0].copy())
        ns.append(unit(grad(sd_legs, p)[0]))
    meshes = []
    for c, nn in zip(ps, ns):
        a, t, b = frame_of(nn)
        down = unit(V(0, -1, 0) - nn * -nn[1] + t * rng.uniform(-.5, .5))
        side = np.cross(nn, down).astype(F)
        L, wd = rng.uniform(.010, .017), .0016
        v = np.array([c + nn * .001 + side * wd, c + nn * .001 - side * wd,
                      c + nn * .001 + down * L], dtype=F)
        meshes.append((v, np.array([(0, 1, 2)]), flat(nn, 3)))
    return join(meshes)


def mk_chain() -> Mesh:
    ts = np.linspace(-1, 1, 161)
    path = []
    for t in ts:
        x = .112 * t
        y = 1.066 + .135 * abs(t) ** 1.45
        path.append(trace_z(sd_hoodie, x, y) + V(0, 0, .0055))
    path = np.array(path, dtype=F)
    seg = length(np.diff(path, axis=0))
    s = np.concatenate([[0], np.cumsum(seg)])
    step = .0172
    n = int(s[-1] / step)
    meshes = []
    for i in range(n + 1):
        si = (s[-1] - n * step) / 2 + i * step
        c = np.array([np.interp(si, s, path[:, k]) for k in range(3)], dtype=F)
        c2 = np.array([np.interp(min(si + .004, s[-1]), s, path[:, k]) for k in range(3)], dtype=F)
        c1 = np.array([np.interp(max(si - .004, 0), s, path[:, k]) for k in range(3)], dtype=F)
        tan = unit(c2 - c1)
        nrm = unit(grad(sd_hoodie, c[None])[0])
        bi = unit(np.cross(nrm, tan))
        axis = nrm if i % 2 == 0 else unit(bi + nrm * .35)
        meshes.append(torus_mesh(c + nrm * (.0 if i % 2 == 0 else .003), axis, .0118, .0043))
    return join(meshes)


def mk_screen() -> tuple[Arr, Arr, Arr, Arr]:
    ha, hb, r, k = PH_H[0] - .008, PH_H[1] - .0065, .008, 5
    pts = []
    for cx, cy, a0 in ((1, 1, 0), (-1, 1, 90), (-1, -1, 180), (1, -1, 270)):
        for i in range(k + 1):
            a = np.radians(a0 + 90 * i / k)
            pts.append(((hb - r) * cx + r * np.cos(a), (ha - r) * cy + r * np.sin(a)))
    pts = np.array([(0, 0)] + pts, dtype=F)                      # (b, a) in screen space
    c = PH_C + PH_N * (PH_H[2] + .0012)
    v = c + pts[:, :1] * PH_B + pts[:, 1:] * PH_A
    m = len(pts) - 1
    f = np.array([(0, 1 + i, 1 + (i + 1) % m) for i in range(m)])
    uv = np.column_stack([.5 + pts[:, 0] / (2 * hb), .5 - pts[:, 1] / (2 * ha)]).astype(F)
    v = HANDJ + (v - HANDJ) * HAND_S
    return v.astype(F), f, flat(PH_N, len(v)), uv


# ------------------------------------------------------------------ part table
@dataclass
class Part:
    name: str
    node: str
    mat: str
    color: Callable[[Arr, Arr], Arr]
    weights: Callable[[Arr], Arr]
    sdf: Optional[Callable[[Arr], Arr]] = None
    lo: tuple = (0, 0, 0)
    hi: tuple = (0, 0, 0)
    h: float = .005
    tris: int = 4000
    build: Optional[Callable[[], tuple]] = None
    cull: Optional[Callable[[Arr], Arr]] = None      # True where a vertex is hidden for good
    ao: float = 1.0
    cost: float = 1.0


def _parts() -> dict[str, Part]:
    P: list[Part] = []
    body = "mesh_body"
    P.append(Part("head", body, "skin", c_head, w_head, sd_head, (-.37, 1.06, -.36),
                  (.37, 1.96, .43),
                  .0045, 14000, cost=9, ao=.85,
                  cull=lambda p: (sd_hair(p) < -.014) | (sd_hoodie(p) < -.045)
                  | (sd_headset_cups(p) < -.02)))
    P.append(Part("hair", body, "hair", c_hair, w_hair, sd_hair, (-.46, 1.28, -.46),
                  (.46, 2.10, .42),
                  .005, 12000, cost=10, cull=lambda p: sd_head_core(p) < -.012))
    P.append(Part("brows", body, "hair", const("hair"), w_side("brow"), sd_brows,
                  (-.24, 1.68, .12), (.24, 1.82, .36), .0025, 1400, ao=.5,
                  cull=lambda p: sd_head_core(p) < .0015))
    P.append(Part("hs_band", body, "rubber", const("char"), w_one("head"), sd_headset_band,
                  (-.42, 1.57, -.08), (.42, 2.0, .05), .004, 1800))
    P.append(Part("hs_cups", body, "rubber", const("char"), w_one("head"), sd_headset_cups,
                  (-.43, 1.44, -.15), (.43, 1.74, .12), .004, 2000,
                  cull=lambda p: sd_head_core(p) < -.02))
    P.append(Part("hs_cushion", body, "rubber", const("char_soft"), w_one("head"),
                  sd_headset_cushion,
                  (-.37, 1.44, -.15), (.37, 1.71, .12), .004, 1600,
                  cull=lambda p: sd_head_core(p) < -.02))
    P.append(Part("hs_ring", body, "rubber", const("green"), w_one("head"), sd_headset_ring,
                  (-.42, 1.48, -.11), (.42, 1.67, .08), .0025, 1000, ao=.4,
                  cull=lambda p: sd_headset_cups(p) < -.004))
    P.append(Part("hs_mic", body, "rubber", const("char"), w_one("head"), sd_headset_mic,
                  (.2, 1.29, .02), (.40, 1.54, .35), .003, 500))
    P.append(Part("hs_foam", body, "rubber", const("char_soft"), w_one("head"), sd_headset_foam,
                  (.15, 1.27, .29), (.26, 1.36, .38), .004, 400))
    P.append(Part("hoodie", body, "hoodie", c_hoodie, w_body, sd_hoodie, (-.64, .63, -.30),
                  (.64, 1.32, .33), .005, 12500, cost=8))
    P.append(Part("hem", body, "hoodie", const("hoodie_deep"), w_body, sd_hem, (-.21, .64, -.16),
                  (.21, .74, .22), .003, 2800))
    P.append(Part("cuffs", body, "hoodie", const("hoodie_deep"), w_body, sd_cuffs,
                  (-.62, .68, -.08),
                  (.62, .87, .11), .0025, 2200))
    P.append(Part("strings", body, "hoodie", const("cream"), w_body, sd_strings, (-.1, .97, .08),
                  (.1, 1.22, .26), .0025, 900, ao=.6))
    P.append(Part("aglets", body, "hoodie", const("hoodie_deep"), w_body, sd_aglets,
                  (-.1, .94, .12),
                  (.1, 1.06, .26), .0025, 300, ao=.6))
    P.append(Part("print", body, "hoodie", const("green"), w_body, sd_print, (.05, 1.0, .08),
                  (.17, 1.13, .24), .0016, 900, ao=.3, cull=lambda p: sd_hoodie(p) < .001))
    P.append(Part("hands", body, "skin", const("skin"), w_side("hand"), sd_hands, (-.78, .44, -.14),
                  (.82, .82, .30), .0035, 5200, cost=3, cull=lambda p: sd_cuffs(p) < -.022))
    P.append(Part("phone", body, "phone", const("phone"), w_one("handL"), sd_phone,
                  (.46, .42, -.10),
                  (.84, .82, .32), .003, 1200))
    P.append(Part("legs", body, "skin", const("skin"), w_legs, sd_legs, (-.19, .08, -.09),
                  (.19, .74, .11), .004, 3600,
                  cull=lambda p: (sd_boxers(p) < -.03) | (sd_socks(p) < -.008) | (p[:, 1] > .60)))
    P.append(Part("boxers", body, "cloth", const("white"), w_boxers, sd_boxers, (-.23, .44, -.18),
                  (.23, .77, .18), .004, 3600, cull=lambda p: sd_hoodie(p) < -.05))
    P.append(Part("hearts", body, "cloth", const("red"), w_boxers, sd_hearts, (-.23, .46, -.18),
                  (.23, .68, .18), .002, 3400, ao=.4, cost=3, cull=lambda p: sd_boxers(p) < .0008))
    P.append(Part("socks", body, "cloth", c_socks, w_legs, sd_socks, (-.20, .0, -.11),
                  (.20, .37, .20),
                  .0035, 4000, cull=lambda p: sd_slides(p) < -.012))
    P.append(Part("stripe_g", body, "cloth", const("green"), w_legs, lambda p: sd_stripes(p, 0),
                  (-.20, .17, -.09), (.20, .32, .09), .002, 700, ao=.4,
                  cull=lambda p: sd_socks(p) < .0008))
    P.append(Part("stripe_r", body, "cloth", const("red"), w_legs, lambda p: sd_stripes(p, 1),
                  (.04, .25, -.07), (.19, .29, .08), .002, 400, ao=.4,
                  cull=lambda p: sd_socks(p) < .0008))
    P.append(Part("slides", body, "rubber", c_slides, w_side("foot"), sd_slides, (-.21, -.01, -.13),
                  (.21, .15, .23), .0035, 3200))
    P.append(Part("slide_stripes", body, "rubber", const("cream"), w_side("foot"), sd_slide_stripes,
                  (-.21, .05, .04), (.21, .15, .16), .002, 1100, ao=.4,
                  cull=lambda p: sd_slides(p) < .0008))
    P.append(Part("coin", body, "gold", const("gold"), w_one("pendant"), sd_coin, (-.06, .94, .12),
                  (.06, 1.09, .26), .0016, 1500, ao=.6))
    P.append(Part("chain", body, "gold", const("gold"), w_body, build=mk_chain, ao=.6))
    P.append(Part("eyeballs", body, "eye", c_eyeball, w_one("head"), build=mk_eyeballs, ao=.85,
                  cull=lambda p: sd_head_core(p) < -.012))
    P.append(Part("veins", body, "eye", const("vein"), w_one("head"), build=mk_veins, ao=.6,
                  cull=lambda p: sd_head_core(p) < -.004))
    P.append(Part("stubble", body, "skin", const("stub_dot"), w_one("head"), build=mk_stubble,
                  ao=.3))
    P.append(Part("leg_hair", body, "skin", const("stub_dot"), w_legs, build=mk_leg_hair, ao=.3))
    P.append(Part("screen", body, "phoneScreen", const("cream"), w_one("handL"), build=mk_screen,
                  ao=0))
    for layer, cname in (("limbal", "limbal"), ("iris", "iris"), ("pupil", "ink")):
        P.append(Part("eye_" + layer, "mesh_pupils", "eye", const(cname), w_side("eye"),
                      build=lambda layer=layer: mk_iris(layer), ao=0))
    P.append(Part("eye_glint", "mesh_pupils", "eye", const("cream"), w_side("eye"), build=mk_glint,
                  ao=0))
    P.append(Part("lids", "mesh_lids", "lid", const("lid"), w_side("lid"), sd_lids,
                  (-.27, 1.45, .08), (.27, 1.75, .38), .003, 1800, ao=0))
    mb = ((-.14, 1.18, .10), (.14, 1.47, .34))
    budget = {"dark": 1300, "teeth": 700, "gold": 250, "tongue": 500, "throat": 300}
    tint = {"dark": "mouth", "teeth": "cream", "gold": "gold", "tongue": "tongue",
            "throat": "throat"}
    P.append(Part("mouth_scream_jaw", "mouth_scream", "mouth", c_head, w_one("head"), sd_scream_jaw,
                  (-.21, 1.18, -.13), (.21, 1.46, .30), .004, 1500, ao=.85,
                  cull=lambda p: sd_head_core(p) < .004))
    for kind, layers in (("smirk", ("dark", "teeth", "gold")),
                         ("scream", ("dark", "throat", "teeth", "tongue")), ("flat", ("dark",))):
        base = sd_scream_base if kind == "scream" else sd_head_core
        for layer in layers:
            P.append(Part(f"mouth_{kind}_{layer}", f"mouth_{kind}", "mouth", const(tint[layer]),
                          w_one("head"), lambda p, k=kind, la=layer: sd_mouth(p, k, la),
                          mb[0], mb[1], .0016, budget[layer], ao=.25,
                          cull=lambda p, b=base: b(p) < .0008))
    return {p.name: p for p in P}


PARTS = _parts()


# ------------------------------------------------------------------ meshing
def grid_sdf(f: Callable[[Arr], Arr], lo: Arr, hi: Arr, h: float, m: int = 4) -> tuple[Arr, Arr]:
    """Sample f on a grid, coarse first, and only refine the blocks near the surface."""
    n = (np.ceil((hi - lo) / h / m).astype(int)) * m + 1
    nc = (n - 1) // m + 1
    ax = [lo[i] + np.arange(nc[i], dtype=F) * (h * m) for i in range(3)]
    pc = np.stack(np.meshgrid(*ax, indexing="ij"), -1).reshape(-1, 3)
    dc = f(pc).reshape(nc)
    ix = [(np.arange(n[i]) + m // 2) // m for i in range(3)]
    vol = dc[np.ix_(*ix)].copy()
    near = (np.abs(dc) < h * m * 1.6)[np.ix_(*ix)]
    idx = np.argwhere(near)
    pts = (lo + idx * h).astype(F)
    vals = np.empty(len(pts), F)
    for s in range(0, len(pts), 300_000):
        vals[s:s + 300_000] = f(pts[s:s + 300_000])
    vol[near] = vals
    return vol, lo


def clean(v: Arr, f: Arr) -> tuple[Arr, Arr]:
    a, b, c = v[f[:, 0]], v[f[:, 1]], v[f[:, 2]]
    area = length(np.cross(b - a, c - a))
    f = f[area > 1e-10]
    used = np.unique(f)
    remap = np.full(len(v), -1, np.int64)
    remap[used] = np.arange(len(used))
    return v[used], remap[f]


def build_part(args: tuple[str, bool]) -> dict:
    import fast_simplification
    from skimage import measure

    name, draft = args
    part = PARTS[name]
    t0 = time.time()
    uv = None
    worst = 0.0
    if part.build is not None:
        res = part.build()
        v, f, n = res[0], res[1], res[2]
        uv = res[3] if len(res) > 3 else None
        f = np.array(f, dtype=np.int64)
        fn = np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]])
        bad = np.einsum("ij,ij->i", fn, n[f].sum(1)) < 0
        f[bad] = f[bad][:, ::-1]
    else:
        h = part.h * (1.7 if draft else 1.0)
        target = int(part.tris * (.6 if draft else 1.0))
        vol, lo = grid_sdf(part.sdf, V(*part.lo), V(*part.hi), h)
        v, f, _, _ = measure.marching_cubes(vol, 0.0, spacing=(h, h, h))
        v = (v + lo).astype(F)
        f = f.astype(np.int64)
        if len(f) > target:
            for agg in (5, 5, 5, 6, 6, 7, 8):
                v, f = fast_simplification.simplify(v, f, target_count=target, agg=agg)
                v, f = np.asarray(v, dtype=F), np.asarray(f, dtype=np.int64)
                if len(f) <= target * 1.15:
                    break
        e = min(h * .5, .0012)
        for _ in range(3):
            g = grad(part.sdf, v, e)
            d = part.sdf(v)
            step = np.clip(d, -.01, .01) / np.maximum((g * g).sum(-1), .25)
            v = (v - g * step[:, None]).astype(F)
        v, f = clean(v, f)
        worst = float(np.abs(part.sdf(v)).max())
        n = unit(grad(part.sdf, v, e) + 1e-9)
        fn = np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]])
        if (np.einsum("ij,ij->i", fn, n[f[:, 0]]) < 0).mean() > .5:
            f = f[:, ::-1].copy()
    if part.cull is not None:
        hidden = part.cull(v)
        keep = ~hidden[f].all(1)
        used = np.unique(f[keep])
        remap = np.full(len(v), -1, np.int64)
        remap[used] = np.arange(len(used))
        v, n, f = v[used], n[used], remap[f[keep]]
        uv = uv[used] if uv is not None else None
    col = part.color(v, n).astype(F)
    if part.ao > 0:
        ao = bake_ao(v, n, part.ao)
        col = col * (AO_TINT[None] * (1 - ao)[:, None] + ao[:, None])
    w = part.weights(v)
    order = np.argsort(-w, axis=1)[:, :4]
    wt = np.take_along_axis(w, order, 1)
    wt = wt / wt.sum(1, keepdims=True)
    return dict(name=name, v=v.astype(F), f=f.astype(np.uint32), n=n.astype(F), c=col,
                j=order.astype(np.uint8), w=wt.astype(F), uv=uv, dt=time.time() - t0,
                worst=worst)


# ------------------------------------------------------------------ phone screen texture
def screen_png() -> bytes:
    from PIL import Image, ImageDraw

    w, h = 128, 256
    img = Image.new("RGB", (w, h), (3, 22, 20))
    d = ImageDraw.Draw(img)
    for y in range(40, 236, 28):
        d.line([(8, y), (w - 8, y)], fill=(8, 44, 40), width=1)
    rng = np.random.default_rng(4)
    price, x = 214.0, 12
    for i in range(9):
        up = i not in (2, 5)
        body = float(rng.uniform(10, 22)) * (1.0 if up else .7) * (2.3 if i == 8 else 1)
        o, c = price, price - body if up else price + body
        col = (40, 255, 130) if up else (255, 60, 80)
        d.line([(x + 4, min(o, c) - rng.uniform(4, 10)), (x + 4, max(o, c) + rng.uniform(3, 8))],
               fill=col, width=2)
        d.rectangle([x, min(o, c), x + 8, max(o, c)], fill=col)
        price = c
        x += 12
    d.rectangle([10, 10, 74, 22], fill=(40, 255, 130))
    d.rectangle([10, 27, 46, 32], fill=(20, 110, 80))
    d.ellipse([w - 28, 8, w - 12, 24], fill=(255, 197, 61))
    d.rounded_rectangle([14, 240, w - 14, 250], 5, fill=(40, 255, 130))
    buf = io.BytesIO()
    img.save(buf, "PNG", optimize=True)
    return buf.getvalue()


# ------------------------------------------------------------------ GLB export
def export(results: dict[str, dict], path: str) -> dict:
    import pygltflib as g

    blob = bytearray()
    gltf = g.GLTF2(asset=g.Asset(version="2.0", generator="build_degen.py"))

    def view(data: bytes, target: Optional[int] = None) -> int:
        while len(blob) % 4:
            blob.append(0)
        gltf.bufferViews.append(g.BufferView(buffer=0, byteOffset=len(blob), byteLength=len(data),
                                             target=target))
        blob.extend(data)
        return len(gltf.bufferViews) - 1

    def acc(a: Arr, ctype: int, typ: str, target: Optional[int] = g.ARRAY_BUFFER,
            norm: bool = False, minmax: bool = False) -> int:
        bv = view(np.ascontiguousarray(a).tobytes(), target)
        kw = dict(min=a.min(0).tolist(), max=a.max(0).tolist()) if minmax else {}
        gltf.accessors.append(g.Accessor(bufferView=bv, componentType=ctype, count=len(a), type=typ,
                                         normalized=norm or None, **kw))
        return len(gltf.accessors) - 1

    # No image inside the file: degen.js draws the live phone chart, and a published page blocks blob: images.
    mat_index = {}
    for name, m in MATERIALS.items():
        pbr = g.PbrMetallicRoughness(baseColorFactor=[1, 1, 1, 1],
                                     metallicFactor=m.get("metal", 0.0),
                                     roughnessFactor=m["rough"])
        mat = g.Material(name=name, pbrMetallicRoughness=pbr)
        if name == "phoneScreen":
            pbr.baseColorFactor = [.02, .05, .04, 1]
            mat.emissiveFactor = [1, 1, 1]
            mat.extensions = {"KHR_materials_emissive_strength": {"emissiveStrength": 1.8}}
        mat_index[name] = len(gltf.materials)
        gltf.materials.append(mat)
    gltf.extensionsUsed = ["KHR_materials_emissive_strength"]

    # nodes: 0 = root, then bones, then meshes
    gltf.nodes.append(g.Node(name="degen", children=[]))
    for b in BONES:
        par = PARENT[b]
        t = np.array(JOINTS[b]) - (np.array(JOINTS[par]) if par else 0)
        gltf.nodes.append(g.Node(name=b, translation=[float(x) for x in t], children=[]))
    for b in BONES:
        par = PARENT[b]
        gltf.nodes[1 + BI[par] if par else 0].children.append(1 + BI[b])
    ibm = np.tile(np.eye(4, dtype=F), (len(BONES), 1, 1))
    for b in BONES:
        ibm[BI[b], 3, :3] = -np.array(JOINTS[b], dtype=F)      # column-major translation
    gltf.skins.append(g.Skin(name="degen", joints=[1 + i for i in range(len(BONES))], skeleton=1,
                             inverseBindMatrices=acc(ibm.reshape(-1, 16), g.FLOAT, "MAT4", None)))

    groups: dict[tuple[str, str], list[dict]] = {}
    for name in PARTS:
        part = PARTS[name]
        groups.setdefault((part.node, part.mat), []).append(results[name])
    stats: dict = dict(tris=0, verts=0, nodes={})
    meshes: dict[str, g.Mesh] = {}
    for (node, mat), rs in groups.items():
        off, vs, ns, cs, js, ws, fs, uvs = 0, [], [], [], [], [], [], []
        for r in rs:
            vs.append(r["v"])
            ns.append(r["n"])
            cs.append(r["c"])
            js.append(r["j"])
            ws.append(r["w"])
            fs.append(r["f"].astype(np.uint32) + off)
            uvs.append(r["uv"] if r["uv"] is not None else np.zeros((len(r["v"]), 2), F))
            off += len(r["v"])
        v, n, c = np.vstack(vs), np.vstack(ns), np.clip(np.vstack(cs), 0, 1)
        f = np.vstack(fs)
        w = np.vstack(ws)
        w8 = np.round(w * 255).astype(np.int32)
        w8[:, 0] += 255 - w8.sum(1)                              # sums stay exactly 255
        c16 = np.concatenate([np.round(c * 65535), np.full((len(c), 1), 65535)], 1)
        c16 = c16.astype(np.uint16)
        idx = f.reshape(-1, 1)
        big = len(v) > 65535
        attrs = g.Attributes(
            POSITION=acc(v.astype(F), g.FLOAT, "VEC3", minmax=True),
            NORMAL=acc(unit(n).astype(F), g.FLOAT, "VEC3"),
            COLOR_0=acc(c16, g.UNSIGNED_SHORT, "VEC4", norm=True),
            JOINTS_0=acc(np.vstack(js).astype(np.uint8), g.UNSIGNED_BYTE, "VEC4"),
            WEIGHTS_0=acc(w8.astype(np.uint8), g.UNSIGNED_BYTE, "VEC4", norm=True))
        if mat == "phoneScreen":
            attrs.TEXCOORD_0 = acc(np.vstack(uvs).astype(F), g.FLOAT, "VEC2")
        prim = g.Primitive(attributes=attrs, material=mat_index[mat], indices=acc(
            idx.astype(np.uint32 if big else np.uint16),
            g.UNSIGNED_INT if big else g.UNSIGNED_SHORT,
            "SCALAR", g.ELEMENT_ARRAY_BUFFER))
        meshes.setdefault(node, g.Mesh(name=node, primitives=[])).primitives.append(prim)
        stats["tris"] += len(f)
        stats["verts"] += len(v)
        stats["nodes"].setdefault(node, {})[mat] = len(f)
    for node, mesh in meshes.items():
        gltf.meshes.append(mesh)
        gltf.nodes.append(g.Node(name=node, mesh=len(gltf.meshes) - 1, skin=0))
        gltf.nodes[0].children.append(len(gltf.nodes) - 1)
    gltf.scenes.append(g.Scene(nodes=[0]))
    gltf.scene = 0
    while len(blob) % 4:
        blob.append(0)
    gltf.buffers.append(g.Buffer(byteLength=len(blob)))
    gltf.set_binary_blob(bytes(blob))
    os.makedirs(os.path.dirname(path), exist_ok=True)
    gltf.save_binary(path)
    stats["bytes"] = os.path.getsize(path)
    return stats


# ------------------------------------------------------------------ main
def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--draft", action="store_true", help="coarse voxels, fewer triangles")
    ap.add_argument("--only", default="", help="comma separated part names (prefix match)")
    ap.add_argument("--out", default=OUT)
    a = ap.parse_args()
    t0 = time.time()
    os.makedirs(CACHE, exist_ok=True)
    tag = "draft" if a.draft else "full"
    names = list(PARTS)
    todo = names
    if a.only:
        keys = a.only.split(",")
        todo = [n for n in names if any(n.startswith(k) for k in keys)]
    results: dict[str, dict] = {}
    for n in names:
        fpath = os.path.join(CACHE, f"{tag}_{n}.npz")
        if n not in todo and os.path.exists(fpath):
            z = np.load(fpath, allow_pickle=True)
            results[n] = {k: (None if z[k].dtype == object else z[k]) for k in z.files}
        elif n not in todo:
            todo.append(n)
    todo.sort(key=lambda n: -PARTS[n].cost)
    with ProcessPoolExecutor(max_workers=min(len(todo), os.cpu_count() or 4)) as ex:
        for r in ex.map(build_part, [(n, a.draft) for n in todo]):
            results[r["name"]] = r
            np.savez(os.path.join(CACHE, f"{tag}_{r['name']}.npz"),
                     **{k: (np.array(None, dtype=object) if v is None else v)
                        for k, v in r.items() if k not in ("name", "dt", "worst")})
            print(f"  {r['name']:<20} {len(r['f']):>6} tris  {r['dt']:.1f}s"
                  + (f"  OFF SURFACE {r['worst'] * 1000:.1f} mm" if r["worst"] > .004 else ""))
    stats = export(results, a.out)
    print(f"{a.out}: {stats['tris']} tris, {stats['verts']} verts, {stats['bytes'] / 1e6:.2f} MB, "
          f"{time.time() - t0:.1f}s")
    for node, mats in stats["nodes"].items():
        print("  ", node, mats)
    if stats["tris"] >= 90_000 or stats["bytes"] >= 5_000_000:
        print("OVER BUDGET", file=sys.stderr)


if __name__ == "__main__":
    main()

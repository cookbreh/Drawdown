"""Sculpts the crypto whale with signed distance functions and writes game/assets/whale.glb.

Usage: python tools/build_whale.py [--draft] [--out path]

Model space: faces +X, Y up, about 26 units long, body axis near y = 0. The monocle is on +Z.
Vertex attributes besides POSITION / NORMAL / COLOR_0 (rgb linear, a = baked AO):
  _RIG   (anchor x for the body wave, signed fin weight, part id, sway weight)
  _MAT   (roughness, metalness)
  _PAINT (signed height over the belly line, signed height over the mouth line)
Part ids: 0 skin, 1 cloth and card, 2 gold, 3 eye, 4 eyelid, 5 barnacle, 6 hat (cloth), 7 hat gold.
"""

from __future__ import annotations

import argparse
import json
import time
from concurrent.futures import ProcessPoolExecutor
from dataclasses import dataclass, field
from pathlib import Path

import fast_simplification
import numpy as np
from pygltflib import (
    ARRAY_BUFFER, ELEMENT_ARRAY_BUFFER, FLOAT, GLTF2, SCALAR, UNSIGNED_BYTE, UNSIGNED_SHORT,
    VEC2, VEC3, VEC4, Accessor, Asset, Attributes, Buffer, BufferView, Material, Mesh, Node,
    Primitive, Scene,
)
from scipy.interpolate import PchipInterpolator
from skimage.measure import marching_cubes

Array = np.ndarray
ROOT = Path(__file__).resolve().parent.parent

# ---------------------------------------------------------------- profile curves (x -> value)

X0, X1 = -12.4, 12.8  # peduncle end, snout tip
TABLE_X = np.linspace(-15, 14, 4000)


def curve(keys: list[tuple[float, float]]) -> Array:
    k = np.array(sorted(keys))
    x = np.clip(TABLE_X, k[0, 0], k[-1, 0])
    return PchipInterpolator(k[:, 0], k[:, 1])(x)


TOP = curve([(-12.4, 1.62), (-10.5, 1.45), (-8.5, 1.5), (-6, 2.05), (-3, 2.95), (0, 3.55),
             (3, 3.8), (6, 3.75), (8.5, 3.45), (12.8, 2.7)])
BOT = curve([(-12.4, 1.0), (-10.5, 0.55), (-8.5, -0.05), (-6, -1.05), (-3, -2.6), (0, -4.0),
             (3, -4.95), (6, -5.2), (8.5, -4.85), (12.8, -3.9)])
WID = curve([(-12.4, 0.34), (-10.5, 0.5), (-8.5, 0.86), (-6, 1.62), (-3, 2.8), (0, 3.85),
             (3, 4.45), (6, 4.55), (8.5, 4.3), (12.8, 3.7)])
MID = curve([(-12.4, 1.3), (-10.5, 1.0), (-6, 0.45), (0, -0.2), (6, -0.6), (12.8, -0.7)])
MOUTH = curve([(4.7, 0.55), (5.3, -0.2), (6.2, -0.95), (7.5, -1.45), (9.0, -1.5), (10.6, -1.15),
               (12.0, -0.65), (12.9, -0.4)])
BELLY = curve([(-13, 1.05), (-10.5, 0.75), (-8, 0.1), (-5, -1.0), (-2, -2.3), (0, -2.95),
               (1.6, -2.6), (3.4, -1.3), (4.9, -0.45), (6.2, -0.95), (7.5, -1.45), (9.0, -1.5),
               (10.6, -1.15), (12.0, -0.65), (12.9, -0.4)])

EYE_R = 1.0
EYE_X, EYE_Y = 6.55, 1.05
BROW = 0.32


def look(table: Array, x: Array) -> Array:
    return np.interp(x, TABLE_X, table)


def smin(a: Array, b: Array, k: float) -> Array:
    h = np.maximum(k - np.abs(a - b), 0) / k
    return np.minimum(a, b) - h * h * h * k / 6


def sstep(a: float, b: float, x: Array) -> Array:
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def unit(v: Array) -> Array:
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)


# ---------------------------------------------------------------- signed distance functions

def trunk_f(x: Array, y: Array, z: Array) -> Array:
    mid = look(MID, x)
    up, down = look(TOP, x) - mid, mid - look(BOT, x)
    dy = y - mid
    h = np.where(dy > 0, up, down)
    n = 2.25
    # In front of x = 7 the sections close into a superellipsoid snout.
    nose = np.maximum(x - 7.0, 0) / (X1 - 7.0)
    r = (np.abs(z) / look(WID, x)) ** n + (np.abs(dy) / h) ** n + nose ** n
    return (r + 1e-9) ** (1 / n) - 1


def trunk(p: Array) -> Array:
    x, y, z = p.T
    e = 0.02
    f = trunk_f(x, y, z)
    gx = (trunk_f(x + e, y, z) - trunk_f(x - e, y, z)) / (2 * e)
    gy = (trunk_f(x, y + e, z) - trunk_f(x, y - e, z)) / (2 * e)
    gz = (trunk_f(x, y, z + e) - trunk_f(x, y, z - e)) / (2 * e)
    d = f / np.maximum(np.sqrt(gx * gx + gy * gy + gz * gz), 0.06)
    # A plane closes the thin tail end where the profile tables stop.
    return np.clip(np.maximum(d, X0 - x), -3, 6)


def blade(a: Array, b: Array, c: Array, lead: Array, trail: Array, thick: Array,
          span: float) -> Array:
    """Fin with span coordinate a, chord coordinate b, thickness coordinate c."""
    mid, half = (lead + trail) / 2, np.maximum((lead - trail) / 2, 0.02)
    u, v = (b - mid) / half, c / thick
    k0 = np.sqrt(u * u + v * v + 1e-9)
    k1 = np.sqrt((u / half) ** 2 + (v / thick) ** 2 + 1e-9)
    return np.clip(np.maximum(k0 * (k0 - 1) / k1, a - span), -1, 6)


FIN_ROOT = np.array([0.4, -2.6, 3.1])
FIN_TIP = np.array([-4.3, -5.3, 8.3])
FIN_U = unit(FIN_TIP - FIN_ROOT)
FIN_V = unit(np.array([1.0, 0, 0]) - FIN_U * FIN_U[0])
FIN_N = np.cross(FIN_U, FIN_V)
FIN_LEN = float(np.linalg.norm(FIN_TIP - FIN_ROOT)) + 0.5


def fin_local(p: Array) -> tuple[Array, Array, Array]:
    q = p.copy()
    q[:, 2] = np.abs(q[:, 2])
    q -= FIN_ROOT
    a, b, c = q @ FIN_U, q @ FIN_V, q @ FIN_N
    s = np.clip(a / FIN_LEN, -0.2, 1.1)
    return a, b + 1.5 * s * s - 0.5 * s, c + 0.9 * s * s


def pectoral(p: Array) -> Array:
    a, b, c = fin_local(p)
    s = np.clip(a / FIN_LEN, 0, 1)
    tip = np.maximum(1 - s ** 3.2, 1e-4) ** 0.5
    knob = 0.09 * np.maximum(np.sin(a * 5.2), 0) * sstep(0.2, 0.4, s)
    lead = (1.25 + 0.25 * np.sin(s * 3.0) + knob) * tip
    trail = -(1.15 + 0.35 * np.sin(s * 3.3)) * tip
    thick = (0.55 - 0.33 * s) * tip + 0.03
    d = blade(a, b, c, lead, trail, thick, FIN_LEN)
    return np.maximum(d, np.maximum(-0.5 - a, 2.2 - np.abs(p[:, 2])))


FLUKE_L = curve([(0, -10.2), (0.7, -10.7), (2, -11.3), (3.5, -12.2), (4.8, -13.2), (5.5, -14.0)])
FLUKE_T = curve([(0, -12.35), (0.5, -12.75), (1.4, -13.2), (2.6, -13.35), (4, -13.5),
                 (5, -13.85), (5.5, -14.05)])


def flukes(p: Array) -> Array:
    x, y, z = p.T
    a = np.abs(z)
    lead, trail = look(FLUKE_L, a), look(FLUKE_T, a)
    s = np.clip(a / 5.5, 0, 1)
    thick = 0.46 * (1 - s) ** 0.7 + 0.07
    rise = 1.32 + 0.045 * a * a - 0.16 * (x + 12)
    return blade(a, x, y - rise, lead, trail, thick, 5.45)


DORSAL_L = curve([(-2, -1.6), (0, -3.6), (0.7, -4.5), (1.3, -5.4), (1.7, -6.2)])
DORSAL_T = curve([(-2, -7.0), (0, -6.1), (0.7, -5.9), (1.3, -6.05), (1.7, -6.35)])


def dorsal(p: Array) -> Array:
    x, y, z = p.T
    a = y - 2.35
    thick = np.clip(0.42 - 0.2 * a, 0.1, 0.6)
    d = blade(a, x, z, look(DORSAL_L, a), look(DORSAL_T, a), thick, 1.68)
    return np.maximum(d, -1.5 - a)


def eye_frame() -> tuple[Array, Array, Array, Array]:
    """Eye centre on the +Z side and its outward / up / side axes."""
    lo, hi = 0.0, 6.0
    for _ in range(40):
        m = (lo + hi) / 2
        lo, hi = (m, hi) if trunk(np.array([[EYE_X, EYE_Y, m]]))[0] < 0 else (lo, m)
    out = unit(np.array([0.34, 0.16, 1.0]))
    up = unit(np.array([0, 1.0, 0]) - out * out[1])
    return np.array([EYE_X, EYE_Y, lo - 0.42]), out, up, np.cross(up, out)


EYE_C, EYE_OUT, EYE_UP, EYE_SIDE = eye_frame()


def mirror(p: Array) -> Array:
    q = p.copy()
    q[:, 2] = np.abs(q[:, 2])
    return q


def body(p: Array) -> Array:
    x, y, _ = p.T
    d = trunk(p)
    # Mouth line: a carved crease with a soft pouting lower lip and a dimple at the smirk corner.
    m = y - look(MOUTH, x)
    on = sstep(4.75, 5.5, x)
    d = d + on * (0.34 * np.exp(-(m / 0.17) ** 2) - 0.24 * np.exp(-((m + 0.62) / 0.42) ** 2)
                  - 0.1 * np.exp(-((m - 0.6) / 0.4) ** 2))
    dim = (x - 4.75) ** 2 + (y - 0.45) ** 2
    d = d + 0.2 * np.exp(-dim / 0.12) - 0.16 * np.exp(-((x - 4.0) ** 2 + (y - 0.3) ** 2) / 0.6)
    # Splash ridge on the snout and a brow that frames the sleepy eye.
    d = d - 0.1 * np.exp(-(p[:, 2] / 0.7) ** 2) * sstep(7.5, 10.0, x) * sstep(0.2, 1.4, y)
    q = mirror(p) - EYE_C
    r = np.linalg.norm(q + EYE_OUT * 0.12, axis=1)
    d = smin(d, r - (EYE_R + 0.26), 0.9)
    e = q - EYE_UP * 0.95 - EYE_OUT * 0.3
    s = e @ EYE_SIDE
    brow = np.sqrt((e @ EYE_UP + 0.16 * s * s - 0.16 * s) ** 2 + (e @ EYE_OUT) ** 2
                   + (np.maximum(np.abs(s) - 0.85, 0)) ** 2) - BROW
    d = smin(d, brow, 0.45)
    # Opening for the eyeball.
    cut = np.linalg.norm(q - EYE_OUT * 0.25, axis=1) - (EYE_R + 0.06)
    d = -smin(-d, cut, 0.12)
    d = smin(d, dorsal(p), 0.7)
    d = smin(d, flukes(p), 0.9)
    d = smin(d, pectoral(p), 0.9)
    # Blowhole: two slits behind the hat.
    b = ((x - 3.1) / 0.5) ** 2 + ((np.abs(p[:, 2]) - 0.24) / 0.13) ** 2
    return d + 0.3 * np.exp(-b) * (y > 2)


def grad(f, p: Array, e: float = 0.02) -> Array:
    g = np.empty_like(p)
    for i in range(3):
        o = np.zeros(3)
        o[i] = e
        g[:, i] = f(p + o) - f(p - o)
    return g / (2 * e)


def slab(job: tuple[Array, Array, Array]) -> Array:
    xs, ys, zs = job
    g = np.stack(np.meshgrid(xs, ys, zs, indexing="ij"), -1).reshape(-1, 3)
    return body(g).reshape(len(xs), len(ys), len(zs)).astype(np.float32)


# ---------------------------------------------------------------- mesh container and primitives

@dataclass
class Part:
    pos: Array
    nrm: Array
    tri: Array
    col: Array  # (n, 3) linear
    rough: float = 0.4
    metal: float = 0.0
    part: int = 1
    anchor: float | None = None
    sway: float = 0.0
    fin: Array | None = None
    paint: Array | None = None
    ao: Array | None = field(default=None)


def lin(hex_: str) -> Array:
    c = np.array([int(hex_[i:i + 2], 16) for i in (1, 3, 5)]) / 255
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


GOLD, CREAM, INK = lin("#ffc53d"), lin("#fff4e0"), lin("#07191b")
TEAL, TEAL_LIGHT = lin("#0c4a5e"), lin("#1c7f8c")


def flat(c: Array, n: int) -> Array:
    return np.repeat(c[None], n, 0)


def grid_tris(nu: int, nv: int, wrap_u: bool = False, wrap_v: bool = False) -> Array:
    u, v = np.meshgrid(np.arange(nu if wrap_u else nu - 1), np.arange(nv if wrap_v else nv - 1),
                       indexing="ij")
    u, v = u.ravel(), v.ravel()
    a, b = u * nv + v, ((u + 1) % nu) * nv + v
    c, d = ((u + 1) % nu) * nv + (v + 1) % nv, u * nv + (v + 1) % nv
    return np.concatenate([np.stack([a, b, c], 1), np.stack([a, c, d], 1)])


def orient(pos: Array, nrm: Array, tri: Array) -> Array:
    """Drops empty triangles and makes the winding agree with the normals."""
    fn = np.cross(pos[tri[:, 1]] - pos[tri[:, 0]], pos[tri[:, 2]] - pos[tri[:, 0]])
    tri, fn = tri[np.linalg.norm(fn, axis=1) > 1e-9], fn[np.linalg.norm(fn, axis=1) > 1e-9]
    bad = (fn * nrm[tri].sum(1)).sum(1) < 0
    tri[bad] = tri[bad][:, ::-1]
    return tri


def lathe(groups: list[list[tuple[float, float]]], seg: int) -> tuple[Array, Array, Array]:
    """Revolves smooth profile groups (r, y) around Y; edges between groups stay crisp."""
    pos, nrm, tri, base = [], [], [], 0
    ang = np.linspace(0, 2 * np.pi, seg, endpoint=False)
    for g in groups:
        k = np.array(g, float)
        t = np.gradient(k, axis=0)
        n2 = unit(np.stack([t[:, 1], -t[:, 0]], 1))
        ca, sa = np.cos(ang)[:, None], np.sin(ang)[:, None]
        pos.append(np.stack([ca * k[:, 0], np.broadcast_to(k[:, 1], (seg, len(k))),
                             sa * k[:, 0]], -1).reshape(-1, 3))
        nrm.append(np.stack([ca * n2[:, 0], np.broadcast_to(n2[:, 1], (seg, len(k))),
                             sa * n2[:, 0]], -1).reshape(-1, 3))
        tri.append(grid_tris(seg, len(k), wrap_u=True) + base)
        base += seg * len(k)
    p, n, t = np.concatenate(pos), np.concatenate(nrm), np.concatenate(tri)
    return p, n, orient(p, n, t)


def ring(a: float, b: float, r: float, nu: int, nv: int) -> tuple[Array, Array, Array]:
    """Elliptic torus in the XY plane."""
    u = np.linspace(0, 2 * np.pi, nu, endpoint=False)[:, None]
    v = np.linspace(0, 2 * np.pi, nv, endpoint=False)[None]
    out = unit(np.concatenate([np.cos(u) * b, np.sin(u) * a], 1))
    n = np.stack([out[:, :1] * np.cos(v), out[:, 1:] * np.cos(v),
                  np.broadcast_to(np.sin(v), (nu, nv))], -1)
    c = np.stack([np.cos(u) * a, np.sin(u) * b, 0 * u], -1)
    p, n = (c + n * r).reshape(-1, 3), n.reshape(-1, 3)
    return p, n, orient(p, n, grid_tris(nu, nv, True, True))


def box(sx: float, sy: float, sz: float) -> tuple[Array, Array, Array]:
    p, n, t = [], [], []
    for i in range(3):
        for s in (-1, 1):
            j, k = (i + 1) % 3, (i + 2) % 3
            q = np.zeros((4, 3))
            q[:, i] = s
            q[:, j], q[:, k] = [-1, 1, 1, -1], [-1, -1, 1, 1]
            t += [[len(p), len(p) + 1, len(p) + 2], [len(p), len(p) + 2, len(p) + 3]]
            p += list(q * [sx, sy, sz])
            n += [np.eye(3)[i] * s] * 4
    pa, na = np.array(p), np.array(n, float)
    return pa, na, orient(pa, na, np.array(t))


def place(m: tuple[Array, Array, Array], axes: tuple[Array, Array, Array], at: Array):
    """axes = images of local X, Y, Z."""
    r = np.stack(axes)
    p, n = m[0] @ r + at, m[1] @ r
    return p, n, orient(p, n, m[2])


def surface(x: float, phi: float) -> tuple[Array, Array]:
    """Point and normal on the trunk at angle phi (0 = top, positive towards +Z)."""
    c = np.array([x, look(MID, np.array([x]))[0], 0])
    d = np.array([0, np.cos(phi), np.sin(phi)])
    r = np.linspace(0.3, 8, 1500)
    v = body(c + d * r[:, None])
    i = int(np.argmax(v > 0))
    p = c + d * r[i]
    return p, unit(grad(body, p[None]))[0]


# ---------------------------------------------------------------- accessories

HAT_UP = unit(np.array([-0.16, 1.0, 0.2]))
HAT_X = unit(np.array([1.0, 0, 0]) - HAT_UP * HAT_UP[0])
HAT_Z = np.cross(HAT_X, HAT_UP)
HAT_AT = np.array([7.2, 3.52, 0.55])
HAT_AXES = (HAT_X, HAT_UP, HAT_Z)
HAT_H = 3.7


def hat(seg: int) -> list[Part]:
    a = np.linspace(0, np.pi, 7)
    lip = [(2.95 + 0.11 * np.sin(t), 0.34 - 0.11 * np.cos(t)) for t in a]
    inside = [[(0.0, 1.2), (1.74, 1.2)], [(1.74, 1.2), (1.74, 0.02)]]
    brim_low = [(1.74, 0.02), (1.95, -0.06), (2.5, 0.06), (2.95, 0.23)]
    brim_top = [(2.95, 0.45), (2.55, 0.27), (2.15, 0.17), (1.98, 0.3), (1.9, 0.42)]
    crown = [(1.9, 0.42), (1.84, 1.1), (1.83, 1.8), (1.9, 2.6), (2.06, 3.3), (2.16, HAT_H - 0.12)]
    edge = [(2.16, HAT_H - 0.12), (2.15, HAT_H - 0.04), (2.08, HAT_H), (1.7, HAT_H - 0.03),
            (0.0, HAT_H - 0.08)]
    felt = place(lathe([*inside, brim_low + lip[1:-1] + brim_top, crown + edge[1:]], seg), HAT_AXES, HAT_AT)
    band = [(1.93, 0.34), (2.0, 0.4), (1.985, 0.75), (1.97, 1.1), (1.9, 1.16)]
    bm = place(lathe([band], seg), HAT_AXES, HAT_AT)
    felt_c = INK * 1.1
    parts = [
        Part(*felt, flat(felt_c, len(felt[0])), rough=0.42, part=6, anchor=7.0),
        Part(*bm, flat(GOLD, len(bm[0])), rough=0.22, metal=1.0, part=7, anchor=7.0),
    ]
    # A little price ticket tucked in the band: cream card with a green candle.
    turn = 0.95
    out = HAT_X * np.cos(turn) + HAT_Z * np.sin(turn)
    side = np.cross(HAT_UP, out)
    lean = unit(HAT_UP + side * 0.22 + out * 0.03)
    side = unit(side - lean * (side @ lean))
    ax = (side, lean, np.cross(side, lean))
    at = HAT_AT + out * 2.03 + HAT_UP * 1.45
    for size, dy, dz, c in (((0.52, 0.8, 0.035), 0, 0, CREAM),
                            ((0.2, 0.34, 0.03), 0.02, 0.05, lin("#17c964")),
                            ((0.035, 0.58, 0.02), 0.04, 0.045, lin("#04713a"))):
        s = 1 if ax[2] @ out > 0 else -1
        m = place(box(*size), ax, at + lean * dy + ax[2] * dz * s)
        parts.append(Part(*m, flat(c, len(m[0])), rough=0.5, part=6, anchor=7.0))
    return parts


MONO_R = 1.36
MONO_C = EYE_C + EYE_OUT * 0.98 - EYE_UP * 0.05


def monocle() -> tuple[list[Part], Part]:
    ax = (EYE_SIDE, EYE_UP, EYE_OUT)
    rim = place(ring(MONO_R, MONO_R, 0.15, 44, 9), ax, MONO_C)
    parts = [Part(*rim, flat(GOLD, len(rim[0])), rough=0.16, metal=1.0, part=2, anchor=EYE_X)]
    k = np.linspace(0, 1, 5)
    dome = [(MONO_R * (1 - t), 0.2 * (1 - (1 - t) ** 2)) for t in k]
    g = lathe([dome], 28)
    glass = place((g[0], g[1], g[2]), (EYE_SIDE, EYE_OUT, -EYE_UP), MONO_C)
    lens = Part(*glass, flat(CREAM, len(glass[0])), rough=0.05, part=2, anchor=EYE_X)
    # The chain swoops from the rim back to the big necklace.
    a = MONO_C - EYE_SIDE * 0.0 - EYE_UP * MONO_R * 0.8 + (-EYE_SIDE if EYE_SIDE[0] > 0
                                                          else EYE_SIDE) * MONO_R * 0.62
    b = surface(2.9, 1.2)[0] + np.array([0, 0, 0.35])
    n = 21
    t = np.linspace(0, 1, n)[:, None]
    path = a * (1 - t) + b * t + np.array([0, -1.55, 0.55]) * (4 * t * (1 - t))
    tan = unit(np.gradient(path, axis=0))
    for i in range(n):
        o = unit(np.cross(tan[i], [0.0, 1.0, 0.2]))
        w = np.cross(o, tan[i])
        if i % 2:
            o, w = w, -o
        m = place(ring(0.2, 0.125, 0.045, 8, 4), (tan[i], w, o), path[i])
        parts.append(Part(*m, flat(GOLD, len(m[0])), rough=0.2, metal=1.0, part=2,
                          anchor=float(path[i, 0])))
    return parts, lens


def necklace() -> tuple[list[Part], Array]:
    n = 34
    dense = np.linspace(0, 2 * np.pi, 160, endpoint=False)
    path = []
    for f in dense:
        x = 2.55 - 0.95 * np.cos(f)
        p, _ = surface(x, f)
        low = sstep(0.55, 1.0, np.array([(1 - np.cos(f)) / 2]))[0]
        path.append(p + np.array([0, np.cos(f), np.sin(f)]) * (0.2 + 0.75 * low))
    path = np.array(path)
    closed = np.vstack([path, path[:1]])
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(closed, axis=0), axis=1))])
    at = np.linspace(0, s[-1], n, endpoint=False)
    pts = np.stack([np.interp(at, s, closed[:, i]) for i in range(3)], 1)
    tan = unit(np.roll(pts, -1, 0) - np.roll(pts, 1, 0))
    step = s[-1] / n
    parts = []
    for i in range(n):
        out = unit(np.array([0, pts[i, 1] + 0.4, pts[i, 2]]))
        out = unit(out - tan[i] * (out @ tan[i]))
        side = np.cross(tan[i], out)
        c, sn = np.cos(0.55), np.sin(0.55)
        m = place(ring(step * 0.74, 0.46, 0.19, 12, 6),
                  (tan[i], side * c + out * sn, out * c - side * sn), pts[i])
        parts.append(Part(*m, flat(GOLD, len(m[0])), rough=0.2, metal=1.0, part=2,
                          anchor=float(pts[i, 0])))
    low = pts[np.argmin(pts[:, 1])].copy()
    low[2] = 0
    return parts, low


def pendant(at: Array) -> list[Part]:
    """Coin with an embossed candlestick on both faces, facing the camera (Z)."""
    r, h = 1.55, 0.2
    x, y, z = np.eye(3)
    c = at - y * (r + 0.55)
    prof = [[(0.0, h * 0.55), (r * 0.8, h * 0.55)], [(r * 0.8, h * 0.55), (r * 0.84, h * 1.1)],
            [(r * 0.84, h * 1.1), (r * 0.95, h * 1.1), (r, h * 0.7), (r, 0), (r, -h * 0.7),
             (r * 0.95, -h * 1.1), (r * 0.84, -h * 1.1)],
            [(r * 0.84, -h * 1.1), (r * 0.8, -h * 0.55)],
            [(r * 0.8, -h * 0.55), (0.0, -h * 0.55)]]
    mesh = [place(lathe([g[::-1] for g in prof], 36), (x, z, -y), c)]
    mesh.append(place(ring(0.42, 0.42, 0.12, 14, 6), (z, y, -x), at - y * 0.25))
    parts = [Part(*m, flat(GOLD, len(m[0])), rough=0.2, metal=1.0, part=2,
                  anchor=float(at[0]), sway=1.0) for m in mesh]
    # The candle is green enamel, so it still reads when the whale is far away.
    for s in (-1, 1):
        for sx, sy, dy in ((0.42, 0.52, -0.02), (0.1, 0.98, 0.04)):
            m = place(box(sx, sy, 0.1), (x, y, z), c + y * dy + z * s * h * 0.75)
            parts.append(Part(*m, flat(lin("#17c964"), len(m[0])), rough=0.2, part=1,
                              anchor=float(at[0]), sway=1.0))
    return parts


def eyes(nu: int, nv: int) -> list[Part]:
    parts = []
    for s in (1, -1):
        f = np.array([1, 1, s])
        c, out, up, side = EYE_C * f, EYE_OUT * f, EYE_UP * f, EYE_SIDE * f
        u = np.linspace(0, 2 * np.pi, nu, endpoint=False)
        v = np.linspace(0, np.pi * 0.62, nv)
        n = (np.sin(v)[None, :, None] * (np.cos(u)[:, None, None] * side
                                         + np.sin(u)[:, None, None] * up)
             + np.cos(v)[None, :, None] * out).reshape(-1, 3)
        p = c + n * EYE_R
        t = orient(p, n, grid_tris(nu, nv, wrap_u=True))
        parts.append(Part(p, n, t, flat(CREAM, len(p)), rough=0.12, part=3, anchor=EYE_X))
        # Heavy upper lid: a hemisphere shell whose rim cuts straight across the eye.
        a = np.linspace(-0.06, 0.5, 8) * np.pi
        lr = EYE_R + np.array([0.015, 0.1, 0.115, 0.11, 0.105, 0.1, 0.1, 0.1])
        b = np.linspace(-0.12, 1.12, 18) * np.pi
        axis = up * np.cos(0.1) + out * np.sin(0.1)
        fwd = unit(out - axis * (out @ axis))
        n = (np.sin(a)[None, :, None] * axis
             + np.cos(a)[None, :, None] * (np.cos(b)[:, None, None] * side
                                           + np.sin(b)[:, None, None] * fwd)).reshape(-1, 3)
        p = c + n * np.tile(lr, len(b))[:, None]
        nn = n.copy()
        nn[::len(a)] = -axis
        t = orient(p, nn, grid_tris(len(b), len(a)))
        parts.append(Part(p, nn, t, flat(TEAL, len(p)), rough=0.4, part=4, anchor=EYE_X))
    return parts


def barnacles(rng: np.random.Generator) -> list[Part]:
    spots = [(11.3, 2.35, .3), (11.0, 2.55, .22), (10.6, 2.3, .26), (11.5, 2.65, .17),
             (10.1, 0.72, .27), (9.7, 0.56, .2), (10.4, 0.5, .16), (-0.8, 0.75, .3),
             (-1.4, 0.95, .22), (-0.5, 1.0, .17), (-1.9, 0.72, .18), (1.2, 1.75, .24),
             (0.7, 1.9, .17), (10.8, -0.6, .26), (10.3, -0.45, .19), (11.0, -2.4, .28)]
    parts = []
    for x, phi, r in spots:
        r = r * 1.15
        p, n = surface(x, phi)
        a = unit(np.cross(n, rng.normal(size=3)))
        h = r * 0.95
        prof = [[(r * 1.15, -0.08), (r * 0.95, h * 0.45), (r * 0.62, h), (r * 0.5, h * 1.02),
                 (r * 0.36, h * 0.8), (0.0, h * 0.45)]]
        m = place(lathe(prof, 8), (a, n, np.cross(a, n)), p)
        d = np.linalg.norm(m[0] - p - n * h * 0.45, axis=1) / r
        col = CREAM * 0.62 * np.where(d < 0.4, 0.25, 1.0)[:, None]
        parts.append(Part(*m, col, rough=0.8, part=5, anchor=x))
    return parts


# ---------------------------------------------------------------- body mesh, AO, paint

def sculpt(h: float, target: int, workers: int) -> tuple[Array, Array]:
    xs = np.arange(-14.5, 13.4, h)
    ys = np.arange(-7.4, 5.4, h)
    zs = np.arange(-9.6, 9.6, h)
    jobs = [(c, ys, zs) for c in np.array_split(xs, workers * 2)]
    with ProcessPoolExecutor(workers) as ex:
        vol = np.concatenate(list(ex.map(slab, jobs)))
    v, f, _, _ = marching_cubes(vol, 0.0)
    v = v * h + [xs[0], ys[0], zs[0]]
    # Snap onto the surface before decimating, so voxel stair steps do not cost triangles.
    v = snap(v)
    v, f = fast_simplification.simplify(v.astype(np.float32), f.astype(np.int32),
                                        target_count=target, agg=4)
    v = snap(v.astype(float))
    return v, f


def snap(v: Array) -> Array:
    for _ in range(3):
        g = grad(body, v, 0.015)
        d = body(v)
        v = v - np.clip(d / np.maximum((g * g).sum(1), 0.2), -0.08, 0.08)[:, None] * g
    return v


def blockers(p: Array, neck_low: Array) -> Array:
    """Rough distance to the accessories, used only for contact shadows."""
    q = (p - HAT_AT) @ np.stack(HAT_AXES).T
    r = np.hypot(q[:, 0], q[:, 2])
    disc = np.hypot(np.maximum(r - 2.95, 0), np.maximum(np.abs(q[:, 1] - 0.25) - 0.12, 0))
    m = p - MONO_C
    mr = np.hypot(np.hypot(m @ EYE_SIDE, m @ EYE_UP) - MONO_R, m @ EYE_OUT) - 0.16
    x = 2.55 - 0.95 * np.cos(np.arctan2(p[:, 2], p[:, 1] + 0.4))
    lift = np.where(p[:, 1] < -2.5, 0.75, 0.2)
    ch = np.hypot(p[:, 0] - x, trunk(p) - lift) - 0.42
    return np.minimum(np.minimum(disc, mr), ch)


def bake_ao(p: Array, n: Array, neck_low: Array, lone: bool) -> Array:
    occ, w = np.zeros(len(p)), 0.0
    for s in (0.12, 0.3, 0.6, 1.1, 1.9):
        q = p + n * s
        d = body(q)
        if not lone:
            d = np.minimum(d, blockers(q, neck_low))
        k = 1 / (1 + s)
        occ += k * np.clip((s - np.maximum(d, 0)) / s, 0, 1)
        w += k
    return np.clip(1 - 1.15 * occ / w, 0.12, 1) ** 1.15


def paint_body(p: Array, n: Array) -> tuple[Array, Array, Array]:
    x, y, z = p.T
    a, _, _ = fin_local(p)
    on_fin = sstep(0.5, 1.5, a) * (np.abs(z) > 3.0)
    on_fluke = sstep(0.55, 1.3, np.abs(z)) * (x < -9.8)
    belly = y - look(BELLY, x)
    side = n[:, 1] * 1.2 + 0.35
    k = np.clip(on_fin + on_fluke, 0, 1)
    belly = belly * (1 - k) + side * k
    mouth = y - look(MOUTH, x)
    t = sstep(-0.12, 0.12, belly)[:, None]
    back = TEAL + (TEAL_LIGHT - TEAL) * sstep(2.2, 0.0, belly)[:, None] * 0.6
    fin = np.where(on_fin > 0, np.sign(z) * sstep(0.4, FIN_LEN * 0.9, a), 0)
    return CREAM * (1 - t) + back * t, fin, np.stack([belly, mouth], 1)


# ---------------------------------------------------------------- export

def merge(parts: list[Part]) -> dict[str, Array]:
    out: dict[str, list[Array]] = {k: [] for k in ("pos", "nrm", "col", "rig", "mat", "paint", "tri")}
    base = 0
    for q in parts:
        n = len(q.pos)
        one = np.ones(n)
        anchor = q.pos[:, 0] if q.anchor is None else one * q.anchor
        ao = one if q.ao is None else q.ao
        out["pos"].append(q.pos)
        out["nrm"].append(unit(q.nrm))
        out["col"].append(np.column_stack([q.col, ao]))
        out["rig"].append(np.column_stack([anchor, one * 0 if q.fin is None else q.fin,
                                           one * q.part, one * q.sway]))
        out["mat"].append(np.column_stack([one * q.rough, one * q.metal]))
        out["paint"].append(np.ones((n, 2)) * 9 if q.paint is None else q.paint)
        out["tri"].append(q.tri + base)
        base += n
    return {k: np.concatenate(v) for k, v in out.items()}


def write_glb(meshes: dict[str, dict[str, Array]], extras: dict, path: Path) -> None:
    g = GLTF2(asset=Asset(version="2.0", generator="build_whale.py"), scene=0)
    blob = bytearray()

    def put(a: Array, comp: int, kind: str, target: int, norm: bool = False,
            bounds: bool = False) -> int:
        while len(blob) % 4:
            blob.append(0)
        g.bufferViews.append(BufferView(buffer=0, byteOffset=len(blob), byteLength=a.nbytes,
                                        target=target))
        blob.extend(a.tobytes())
        g.accessors.append(Accessor(
            bufferView=len(g.bufferViews) - 1, componentType=comp, count=len(a), type=kind,
            normalized=norm, min=a.min(0).tolist() if bounds else None,
            max=a.max(0).tolist() if bounds else None))
        return len(g.accessors) - 1

    for name, m in meshes.items():
        f32 = {k: m[k].astype("<f4") for k in ("pos", "nrm", "rig", "mat", "paint")}
        # Square-root encoding would need a decode step, so 16 bit keeps dark teal free of bands.
        col = (np.clip(m["col"], 0, 1) * 65535 + 0.5).astype("<u2")
        at = Attributes(
            POSITION=put(f32["pos"], FLOAT, VEC3, ARRAY_BUFFER, bounds=True),
            NORMAL=put(f32["nrm"], FLOAT, VEC3, ARRAY_BUFFER),
            COLOR_0=put(col, UNSIGNED_SHORT, VEC4, ARRAY_BUFFER, norm=True))
        setattr(at, "_RIG", put(f32["rig"], FLOAT, VEC4, ARRAY_BUFFER))
        setattr(at, "_MAT", put(f32["mat"], FLOAT, VEC2, ARRAY_BUFFER))
        setattr(at, "_PAINT", put(f32["paint"], FLOAT, VEC2, ARRAY_BUFFER))
        idx = put(m["tri"].astype("<u2").reshape(-1, 1), UNSIGNED_SHORT, SCALAR,
                  ELEMENT_ARRAY_BUFFER)
        g.materials.append(Material(name=name))
        g.meshes.append(Mesh(name=name, primitives=[
            Primitive(attributes=at, indices=idx, material=len(g.materials) - 1)]))
        g.nodes.append(Node(name=name, mesh=len(g.meshes) - 1))
    g.scenes.append(Scene(nodes=list(range(len(g.nodes))), extras=extras))
    g.buffers.append(Buffer(byteLength=len(blob)))
    g.set_binary_blob(bytes(blob))
    path.parent.mkdir(parents=True, exist_ok=True)
    g.save_binary(str(path))


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--draft", action="store_true", help="coarse voxels, a few seconds")
    ap.add_argument("--out", type=Path, default=ROOT / "game" / "assets" / "whale.glb")
    ap.add_argument("--workers", type=int, default=8)
    args = ap.parse_args()
    t0 = time.time()

    v, f = sculpt(0.2 if args.draft else 0.105, 12200, args.workers)
    n = unit(grad(body, v, 0.03))
    # Marching cubes gives one consistent winding; only its overall direction needs a check.
    fn = np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]])
    if (fn * n[f].sum(1)).sum() < 0:
        f = f[:, ::-1]
    print(f"body {len(v)} verts {len(f)} tris  {time.time() - t0:.1f}s")

    links, low = necklace()
    mono, lens = monocle()
    col, fin, paint = paint_body(v, n)
    skin = Part(v, n, f, col, rough=0.38, part=0, fin=fin, paint=paint)
    skin.ao = bake_ao(v, n, low, lone=False)
    parts = [skin, *hat(40), *mono, *links, *pendant(low), *eyes(22, 9),
             *barnacles(np.random.default_rng(4))]
    for q in parts[1:]:
        if q.part == 3:
            q.ao = np.ones(len(q.pos))
            continue
        q.ao = np.clip(bake_ao(q.pos, unit(q.nrm), low, lone=True) + 0.1, 0, 1)

    pivots = {
        "eye": EYE_C.tolist(), "eyeOut": EYE_OUT.tolist(), "eyeUp": EYE_UP.tolist(),
        "eyeSide": EYE_SIDE.tolist(), "eyeR": EYE_R, "fin": FIN_ROOT.tolist(),
        "pendant": low.tolist(), "hat": HAT_AT.tolist(), "hatUp": HAT_UP.tolist(),
        "blowhole": surface(3.1, 0.0)[0].tolist(),
    }
    solid, glass = merge(parts), merge([lens])
    write_glb({"whale": solid, "monocle_glass": glass}, pivots, args.out)
    tris = len(solid["tri"]) + len(glass["tri"])
    lo, hi = solid["pos"].min(0), solid["pos"].max(0)
    print(json.dumps({k: np.round(x, 3).tolist() for k, x in pivots.items()}))
    print(f"total {len(solid['pos'])} verts {tris} tris  size {np.round(hi - lo, 1)}  "
          f"{args.out.stat().st_size / 1e6:.2f} MB  {time.time() - t0:.1f}s")


if __name__ == "__main__":
    main()

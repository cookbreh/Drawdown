"""Sculpt the "Dog season" face parts and export game/assets/dog.glb.

  python tools/build_dog.py [--draft]

The candle itself is the dog's body; this file only holds the parts that are stuck onto it.
Every node is modelled in its own space: origin = the point where it is attached, +Z = out of
the candle's front face (towards the camera), Y up, units = candle units (candle ~3.2 wide).
Nodes: snout, tongue, eye, ear, tail, collar, tag. Materials: wax, shiny, gold.
`eye` and `ear` are the ones on the +X side; mirror them (scale.x = -1) for the other side.
Same method as build_hats.py (SDF -> marching cubes -> decimate -> analytic normals, colour, AO).
"""
from __future__ import annotations

import argparse
import os
import sys
import time
from concurrent.futures import ProcessPoolExecutor
from dataclasses import dataclass
from typing import Callable

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_degen as bd  # noqa: E402
from build_degen import (  # noqa: E402
    F, Arr, V, absx, cap, ell, flat, mix, rbox2, smax, smin, sph, srgb, sstep, torus, unit)

OUT = os.path.join(bd.ROOT, "game", "assets", "dog.glb")
MATERIALS: dict[str, dict] = {
    "wax": dict(rough=.42), "shiny": dict(rough=.07), "gold": dict(rough=.38, metal=1.0),
}
C = {k: srgb(v) for k, v in dict(
    fur="#d9993f", fur_deep="#b87428", fur_lit="#e6b566", ear="#9a5a24", ear_deep="#6e3c16",
    muzzle="#f2dcae", muzzle_shade="#dcb983", nose="#17120f", mouth="#4a1218", tongue="#f0708a",
    tongue_deep="#d4506e", white="#d6d0c2", iris="#2a170b", iris_lit="#8a4f1c", pupil="#0c0908",
    glint="#c9c9c9", collar="#d22f3b", collar_deep="#9c1c28", gold="#d1962a", spot="#8a5a2c",
).items()}

# Where the candles agent should hang the tongue, in snout space.
MOUTH = V(0, -.235, .30)


# ------------------------------------------------------------------ snout (pivot: back centre)
def sd_muzzle(p: Arr) -> Arr:
    q = absx(p)
    d = ell(q, (.31, .0, .14), (.40, .36, .38))
    d = smin(d, ell(p, (0, .17, .12), (.36, .30, .36)), .12)
    d = smax(d, -cap(p, (0, -.02, .56), (0, -.30, .40), .028), .05)      # the split under the nose
    return smax(d, -p[:, 2] - .02, .02)


def sd_jaw(p: Arr) -> Arr:
    d = ell(p, (0, -.44, .10), (.37, .19, .31))
    return smax(smax(d, -ell(p, (0, -.34, .16), (.29, .12, .27)), .03), -p[:, 2] - .02, .02)


def sd_mouth(p: Arr) -> Arr:
    return smax(ell(p, (0, -.34, .10), (.31, .15, .25)), -p[:, 2] - .02, .02)


def sd_nose(p: Arr) -> Arr:
    q = absx(p)
    d = ell(p, (0, .225, .47), (.205, .15, .15))
    d = smin(d, ell(q, (.10, .19, .50), (.10, .09, .10)), .04)
    return smax(d, -ell(q, (.085, .135, .60), (.045, .03, .05)), .02)     # nostrils


def sd_whiskers(p: Arr) -> Arr:
    q = absx(p)
    d = np.full(len(p), 9.0, F)
    for x, y in ((.33, -.02), (.47, .03), (.42, -.14), (.56, -.09), (.30, -.17)):
        c = V(x, y, 1.0)[None].copy()
        for _ in range(40):
            c[0, 2] -= float(sd_muzzle(c)[0]) * .8
        d = np.minimum(d, ell(q, c[0], (.032, .032, .014)))
    return d


def c_muzzle(p: Arr, n: Arr) -> Arr:
    c = mix(flat(C["muzzle"], len(p)), C["muzzle_shade"], sstep(.1, -.7, n[:, 1]) * .6)
    return mix(c, C["fur"], sstep(.10, .0, p[:, 2]) * .85)               # melts into the candle


# ------------------------------------------------------------------ tongue (pivot: root)
TONGUE = [V(0, 0, -.08), V(0, -.04, .14), V(.02, -.34, .23), V(.04, -.62, .19)]
TW = 2.3                          # how much wider than thick


def sd_tongue(p: Arr) -> Arr:
    s = V(1 / TW, 1, 1)
    q = (p * s).astype(F)
    d = np.full(len(p), 9.0, F)
    for a, b, r0, r1 in zip(TONGUE[:-1], TONGUE[1:], (.062, .068, .076), (.068, .076, .092)):
        d = smin(d, cap(q, a * s, b * s, r0, r1), .04)
    return d * .6


def c_tongue(p: Arr, n: Arr) -> Arr:
    mid = np.abs(p[:, 0] - .02 * sstep(0, -.6, p[:, 1]))
    line = sstep(.028, .0, mid) * sstep(-.72, -.5, p[:, 1])
    c = mix(flat(C["tongue"], len(p)), C["tongue_deep"], line * .8 * sstep(0, .4, n[:, 2]))
    return mix(c, C["tongue_deep"], sstep(-.25, .05, p[:, 1]) * .6)


# ------------------------------------------------------------------ eye (pivot: back centre)
EYE_R, EYE_D = .31, .20
IRIS_R, PUPIL_R = .232, .165
LOOK = V(.05, -.03, 0)            # mirrored on the other side, so he looks a bit apart: dumb


def dome(xy: Arr, lift: float = 0.0) -> tuple[Arr, Arr]:
    """Points and normals of the eye's ellipsoid cap over the given xy."""
    r2 = np.clip((xy ** 2).sum(-1) / EYE_R ** 2, 0, 1)
    z = EYE_D * np.sqrt(1 - r2)
    v = np.column_stack([xy, z]).astype(F)
    n = unit(v / V(EYE_R, EYE_R, EYE_D) ** 2 + V(0, 0, 1e-4))
    return (v + n * lift).astype(F), n


def eye_ring(r0: float, r1: float, k0: float, k1: float, lift: float = 0.0, nt: int = 44,
             nr: int = 5) -> tuple[Arr, Arr, Arr]:
    """A band of the dome between two circles: radius r, centre LOOK * k."""
    th = np.linspace(0, 2 * np.pi, nt, endpoint=False)
    rows = []
    for t in np.linspace(0, 1, nr + 1):
        c = LOOK[:2] * (k0 + (k1 - k0) * t)
        r = r0 + (r1 - r0) * t
        rows.append(c[None] + r * np.column_stack([np.cos(th), np.sin(th)]))
    v, n = dome(np.vstack(rows).astype(F), lift)
    f = []
    for i in range(nr):
        for j in range(nt):
            a, b = i * nt + j, i * nt + (j + 1) % nt
            f += [(a, a + nt, b), (b, a + nt, b + nt)]
    return v, n, np.array(f, np.int64)


def eye_glints() -> tuple[Arr, Arr, Arr]:
    vs, ns, fs, off = [], [], [], 0
    for c, r in ((V(-.08, .09), .062), (V(.08, -.075), .026)):
        th = np.linspace(0, 2 * np.pi, 20, endpoint=False)
        xy = np.vstack([c[None], c[None] + r * np.column_stack([np.cos(th), np.sin(th)])])
        v, n = dome((xy + LOOK[:2]).astype(F), .006)
        vs.append(v)
        ns.append(n)
        fs.append(np.array([(0, 1 + j, 1 + (j + 1) % 20) for j in range(20)], np.int64) + off)
        off += len(v)
    return np.vstack(vs), np.vstack(ns), np.vstack(fs)


def c_iris(p: Arr, n: Arr) -> Arr:
    return mix(flat(C["iris"], len(p)), C["iris_lit"], sstep(.05, -.22, p[:, 1] - LOOK[1]) * .8)


def sd_white(p: Arr) -> Arr:
    return smax(ell(p, (0, 0, .0), (EYE_R, EYE_R, EYE_D)), -p[:, 2] - .02, .01)


def sd_lid(p: Arr) -> Arr:
    d = np.abs(sd_white(p) * .8 - .016) - .02
    edge = .175 - .16 * p[:, 0] - .5 * p[:, 0] ** 2          # droops towards the outside (+X)
    return smax(smax(d, edge - p[:, 1], .014), -p[:, 2] - .02, .01)


def sd_brow(p: Arr) -> Arr:
    return smax(ell(p, (-.05, .44, .0), (.15, .095, .07)), -p[:, 2] - .02, .01)


# ------------------------------------------------------------------ ear (pivot: top, it hangs)
def sd_ear(p: Arr) -> Arr:
    d = ell(p, (.08, -.68, .11), (.39, .47, .15))
    d = smin(d, cap(p, (0, .0, .06), (.05, -.36, .10), .19, .26), .12)
    d = smin(d, sph(p, (.0, .02, .03), .20), .08)                       # fat root knuckle
    d = d - .03 * sstep(-.75, -1.05, p[:, 1]) * sstep(.0, .2, p[:, 2])    # tip flicks forward
    return smax(d, -ell(p, (.08, -.64, .31), (.25, .36, .07)), .05) * .9   # shallow inner dish


def c_ear(p: Arr, n: Arr) -> Arr:
    c = mix(flat(C["ear"], len(p)), C["ear_deep"], sstep(-.5, -1.05, p[:, 1]) * .7)
    return mix(c, C["fur"], sstep(-.12, .08, p[:, 1]) * .9)


# ------------------------------------------------------------------ tail (pivot: root, along +X)
TAIL = [V(-.08, 0, 0), V(.26, .05, 0), V(.52, .22, .02), V(.66, .46, .05)]


def sd_tail(p: Arr) -> Arr:
    d = np.full(len(p), 9.0, F)
    for a, b, r0, r1 in zip(TAIL[:-1], TAIL[1:], (.20, .185, .16), (.185, .16, .115)):
        d = smin(d, cap(p, a, b, r0, r1), .06)
    return d


def c_tail(p: Arr, n: Arr) -> Arr:
    t = sstep(.42, .62, p[:, 0] * .6 + p[:, 1] * .8)
    return mix(mix(flat(C["fur"], len(p)), C["fur_deep"], sstep(.3, -.6, n[:, 1]) * .5),
               C["fur_lit"], t)


# ------------------------------------------------------------------ collar strip and coin tag
COLLAR_W, COLLAR_T, CORNER = 3.2, .055, .5


def collar_mesh() -> tuple[Arr, Arr, Arr]:
    """Front strip, both corners and .45 of each side of a 3.2 wide candle; scale X to fit.

    Pivot: the middle of the front face, z = 0 is the wax.
    """
    hx, side = COLLAR_W / 2 - CORNER, .45
    path = [(V(x, 0), V(0, 1)) for x in np.linspace(0, hx, 9)]
    for a in np.linspace(0, np.pi / 2, 9)[1:]:
        o = V(np.sin(a), np.cos(a))
        path.append((V(hx, -CORNER) + o * CORNER, o))
    path += [(V(hx + CORNER, -CORNER - z), V(1, 0)) for z in np.linspace(0, side, 5)[1:]]
    full = [(q * V(-1, 1), o * V(-1, 1)) for q, o in path[:0:-1]] + path
    prof = [(-.03, -.1), (.6, -.125), (1, -.085), (1, .085), (.6, .125), (-.03, .1)]
    rows, m = [], len(prof)
    for i, (q, o) in enumerate(full):
        e = min(i, len(full) - 1 - i) / 3
        t = COLLAR_T * float(np.clip(e, 0, 1)) ** .5
        rows += [(q[0] + o[0] * t * a, y, q[1] + o[1] * t * a) for a, y in prof]
    v = np.array(rows, F)
    f = []
    for i in range(len(full) - 1):
        for j in range(m - 1):
            a, b = i * m + j, (i + 1) * m + j
            f += [(a, a + 1, b), (b, a + 1, b + 1)]
    f = np.array(f, np.int64)
    fn = np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]])
    n = np.zeros_like(v)
    for k in range(3):
        np.add.at(n, f[:, k], fn)
    n = unit(n + 1e-9)
    if n[v[:, 2] > COLLAR_T * .9, 2].mean() < 0:           # the front must face +Z
        n, f = -n, f[:, ::-1].copy()
    return v, n, f


def sd_tag(p: Arr) -> Arr:
    """Pivot: the top of the ring, so it can swing."""
    ring = torus(p, (0, -.07, .03), (1, 0, .35), .07, .017)
    c = V(0, -.34, .045)
    v = p - c
    rad, h = np.hypot(v[:, 0], v[:, 1]), v[:, 2]
    disc = rbox2(rad, h, .21, .028, .014)
    disc = smin(disc, torus(p, c, (0, 0, 1), .185, .022), .012)
    relief = np.minimum(rbox2(v[:, 0], v[:, 1], .045, .075, .012), rbox2(v[:, 0], v[:, 1], .012,
                                                                      .125, .008))
    disc = np.minimum(disc, np.maximum(relief, np.abs(h) - .045))
    return np.minimum(ring, disc)


# ------------------------------------------------------------------ table
@dataclass
class Piece:
    mat: str
    color: Callable[[Arr, Arr], Arr]
    sdf: Callable[[Arr], Arr] | None = None
    lo: tuple = ()
    hi: tuple = ()
    h: float = .01
    tris: int = 0
    ao: float = 1.0
    cull: Callable[[Arr], Arr] | None = None
    mesh: Callable[[], tuple[Arr, Arr, Arr]] | None = None      # ready-made v, n, f instead


def const(name: str) -> Callable[[Arr, Arr], Arr]:
    return lambda p, n: flat(C[name], len(p))


sb = ((-.78, -.66, -.06), (.78, .52, .70))
NODES: dict[str, list[Piece]] = {
    "snout": [
        Piece("wax", c_muzzle, sd_muzzle, *sb, .012, 2300),
        Piece("wax", c_muzzle, sd_jaw, (-.42, -.68, -.06), (.42, -.2, .46), .01, 600),
        Piece("wax", const("mouth"), sd_mouth, (-.36, -.54, -.06), (.36, -.14, .4), .01, 300, ao=.6,
              cull=lambda p: (sd_muzzle(p) < -.01) | (sd_jaw(p) < -.01)),
        Piece("shiny", const("nose"), sd_nose, (-.25, .04, .28), (.25, .42, .68), .007, 700, ao=.5,
              cull=lambda p: sd_muzzle(p) < -.02),
        Piece("wax", const("spot"), sd_whiskers, *sb, .006, 400, ao=.3,
              cull=lambda p: sd_muzzle(p) < .001),
    ],
    "tongue": [Piece("wax", c_tongue, sd_tongue, (-.3, -.8, -.2), (.34, .12, .4), .008, 800)],
    "eye": [
        Piece("shiny", const("white"), ao=.5, mesh=lambda: eye_ring(IRIS_R, EYE_R, 1, 0, nr=3)),
        Piece("shiny", c_iris, ao=0, mesh=lambda: eye_ring(PUPIL_R, IRIS_R, 1, 1, nr=2)),
        Piece("shiny", const("pupil"), ao=0, mesh=lambda: eye_ring(.001, PUPIL_R, 1, 1, nr=3)),
        Piece("shiny", const("glint"), ao=0, mesh=eye_glints),
        Piece("wax", const("fur"), sd_lid, (-.38, -.1, -.05), (.38, .4, .3), .007, 380, ao=.3),
        Piece("wax", const("fur_lit"), sd_brow, (-.24, .34, -.05), (.14, .6, .1), .006, 120, ao=.4),
    ],
    "ear": [Piece("wax", c_ear, sd_ear, (-.4, -1.25, -.24), (.56, .3, .46), .012, 1300)],
    "tail": [Piece("wax", c_tail, sd_tail, (-.32, -.24, -.24), (.82, .62, .24), .012, 700)],
    "collar": [Piece("wax", lambda p, n: mix(flat(C["collar"], len(p)), C["collar_deep"],
                                             sstep(.3, -.7, n[:, 1]) * .6), ao=0,
                     mesh=collar_mesh)],
    "tag": [Piece("gold", const("gold"), sd_tag, (-.26, -.6, -.06), (.26, .04, .13), .006, 900,
                  ao=.6)],
}
# dev/dog_model.html shows where the parts go on a candle; `eye`, `ear` are the +X ones.


def build_node(args: tuple[str, bool]) -> dict:
    import fast_simplification
    from skimage import measure

    name, draft = args
    pieces = NODES[name]
    t0 = time.time()
    flat_back = name in ("snout", "eye")

    def occ(p: Arr) -> Arr:
        d = (p[:, 2] + .0).astype(F) if flat_back else np.full(len(p), 9.0, F)   # the candle face
        for pc in pieces:
            if pc.sdf is not None:
                d = np.minimum(d, pc.sdf(p))
        return d

    prims = []
    for pc in pieces:
        if pc.mesh is not None:
            v, n, f = pc.mesh()
            fn = np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]])
            bad = np.einsum("ij,ij->i", fn, n[f].sum(1)) < 0
            f[bad] = f[bad][:, ::-1]
        else:
            h = pc.h * (1.6 if draft else 1.0)
            for _ in range(3):
                vol, lo = bd.grid_sdf(pc.sdf, V(*pc.lo), V(*pc.hi), h)
                v, f, _, _ = measure.marching_cubes(vol, 0.0, spacing=(h, h, h))
                if len(f) <= pc.tris * 7:
                    break
                h *= float(np.sqrt(len(f) / (pc.tris * 5.5)))
            v, f = (v + lo).astype(F), f.astype(np.int64)
            if len(f) > pc.tris:
                v, f = fast_simplification.simplify(v, f, target_count=pc.tris, agg=5)
                v, f = np.asarray(v, dtype=F), np.asarray(f, dtype=np.int64)
            e = min(h * .5, .004)
            for _ in range(3):
                g = bd.grad(pc.sdf, v, e)
                step = np.clip(pc.sdf(v), -.03, .03) / np.maximum((g * g).sum(-1), .25)
                v = (v - g * step[:, None]).astype(F)
            v, f = bd.clean(v, f)
            n = unit(bd.grad(pc.sdf, v, e) + 1e-9)
            fn = np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]])
            if (np.einsum("ij,ij->i", fn, n[f[:, 0]]) < 0).mean() > .5:
                f = f[:, ::-1].copy()
            hidden = pc.cull(v) if pc.cull is not None else np.zeros(len(v), bool)
            if flat_back:
                hidden |= v[:, 2] < -.004                     # the back sits inside the candle
            v, f = bd.clean(v, f[~hidden[f].all(1)])
            n = unit(bd.grad(pc.sdf, v, e) + 1e-9)
        col = pc.color(v, n).astype(F)
        if pc.ao > 0:
            o = np.zeros(len(v), F)
            for hh, w in zip((.03, .08, .16, .3), (.35, .3, .2, .15)):
                o += w * np.clip((hh - occ(v + n * hh)) / hh, 0, 1)
            ao = 1 - np.clip(o * 1.3 * pc.ao, 0, 1) ** .9
            col = col * (bd.AO_TINT[None] * (1 - ao)[:, None] + ao[:, None])
        prims.append(dict(mat=pc.mat, v=v, n=n.astype(F), c=col, f=f.astype(np.uint32)))
    return dict(name=name, prims=prims, dt=time.time() - t0)


def export(results: dict[str, dict], path: str) -> dict[str, int]:
    import pygltflib as g

    blob = bytearray()
    gltf = g.GLTF2(asset=g.Asset(version="2.0", generator="build_dog.py"))

    def acc(a: Arr, ctype: int, typ: str, target: int, norm: bool = False,
            minmax: bool = False) -> int:
        while len(blob) % 4:
            blob.append(0)
        data = np.ascontiguousarray(a).tobytes()
        gltf.bufferViews.append(g.BufferView(buffer=0, byteOffset=len(blob), byteLength=len(data),
                                             target=target))
        blob.extend(data)
        kw = dict(min=a.min(0).tolist(), max=a.max(0).tolist()) if minmax else {}
        gltf.accessors.append(g.Accessor(bufferView=len(gltf.bufferViews) - 1, componentType=ctype,
                                         count=len(a), type=typ, normalized=norm or None, **kw))
        return len(gltf.accessors) - 1

    mats = {}
    for name, m in MATERIALS.items():
        pbr = g.PbrMetallicRoughness(baseColorFactor=[1, 1, 1, 1],
                                     metallicFactor=m.get("metal", 0.0), roughnessFactor=m["rough"])
        mats[name] = len(gltf.materials)
        gltf.materials.append(g.Material(name=name, pbrMetallicRoughness=pbr))
    stats: dict[str, int] = {}
    for name in NODES:
        by_mat: dict[str, list[dict]] = {}
        for pr in results[name]["prims"]:
            by_mat.setdefault(pr["mat"], []).append(pr)
        mesh = g.Mesh(name=name, primitives=[])
        for mat, rs in by_mat.items():
            off, vs, ns, cs, fs = 0, [], [], [], []
            for r in rs:
                vs.append(r["v"])
                ns.append(r["n"])
                cs.append(r["c"])
                fs.append(r["f"] + off)
                off += len(r["v"])
            v, n, c = np.vstack(vs), unit(np.vstack(ns)), np.clip(np.vstack(cs), 0, 1)
            c16 = np.concatenate([np.round(c * 65535), np.full((len(c), 1), 65535)], 1)
            idx = np.vstack(fs).reshape(-1, 1).astype(np.uint16)
            attrs = g.Attributes(
                POSITION=acc(v.astype(F), g.FLOAT, "VEC3", g.ARRAY_BUFFER, minmax=True),
                NORMAL=acc(n.astype(F), g.FLOAT, "VEC3", g.ARRAY_BUFFER),
                COLOR_0=acc(c16.astype(np.uint16), g.UNSIGNED_SHORT, "VEC4", g.ARRAY_BUFFER, True))
            mesh.primitives.append(g.Primitive(
                attributes=attrs, material=mats[mat],
                indices=acc(idx, g.UNSIGNED_SHORT, "SCALAR", g.ELEMENT_ARRAY_BUFFER)))
            stats[name] = stats.get(name, 0) + len(idx) // 3
            lo, hi = v.min(0), v.max(0)
            box_ = stats.setdefault(name + "_box", [lo, hi])           # type: ignore[arg-type]
            box_[0], box_[1] = np.minimum(box_[0], lo), np.maximum(box_[1], hi)
        gltf.meshes.append(mesh)
        gltf.nodes.append(g.Node(name=name, mesh=len(gltf.meshes) - 1))
    gltf.scenes.append(g.Scene(nodes=list(range(len(gltf.nodes)))))
    gltf.scene = 0
    while len(blob) % 4:
        blob.append(0)
    gltf.buffers.append(g.Buffer(byteLength=len(blob)))
    gltf.set_binary_blob(bytes(blob))
    gltf.save_binary(path)
    stats["bytes"] = os.path.getsize(path)
    return stats


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--draft", action="store_true")
    ap.add_argument("--out", default=OUT)
    a = ap.parse_args()
    t0 = time.time()
    with ProcessPoolExecutor(max_workers=len(NODES)) as ex:
        results = {r["name"]: r for r in ex.map(build_node, [(n, a.draft) for n in NODES])}
    stats = export(results, a.out)
    total = 0
    for n in NODES:
        lo, hi = stats[n + "_box"]                                     # type: ignore[misc]
        total += stats[n]
        print(f"  {n:<7} {stats[n]:>5} tris  x {lo[0]:+.2f}..{hi[0]:+.2f}"
              f"  y {lo[1]:+.2f}..{hi[1]:+.2f}  z {lo[2]:+.2f}..{hi[2]:+.2f}")
    print(f"{a.out}: {total} tris, {stats['bytes'] / 1e6:.2f} MB, {time.time() - t0:.1f}s")


if __name__ == "__main__":
    main()

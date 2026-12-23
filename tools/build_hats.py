"""Sculpt the wardrobe hats and export game/assets/hats.glb.

  python tools/build_hats.py [--draft] [--only cone,crown]

Same method as build_degen.py (SDF -> marching cubes -> decimate -> analytic normals, colour, AO).
Hats are unskinned and stored in HEAD-BONE-LOCAL space: origin = head joint (0, 1.32, 0) of the
bind pose, same axes, so the game parents `hat_*` straight to the `head` bone.
Child nodes with their own pivot: hat_propeller/propeller (spin about Y), hat_candle/flame.
"""
from __future__ import annotations

import argparse
import os
import sys
import time
from concurrent.futures import ProcessPoolExecutor
from dataclasses import dataclass, field
from typing import Callable, Optional

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_degen as bd  # noqa: E402
from build_degen import (  # noqa: E402
    F, Arr, V, absx, box, cap, ell, length, mix, flat, rbox2, smax, smin, sph, srgb, sstep, torus,
    unit)

OUT = os.path.join(bd.ROOT, "game", "assets", "hats.glb")
HEAD = V(0, 1.32, 0)
BRIM_Y = 1.835
CEN = V(0, 1.72, -.01)

MATERIALS: dict[str, dict] = {
    "cloth": dict(rough=.9), "rubber": dict(rough=.55), "gold": dict(rough=.4, metal=1.0),
    "metal": dict(rough=.42, metal=1.0), "wax": dict(rough=.3), "glow": dict(rough=1.0, unlit=True),
}
C = {k: srgb(v) for k, v in dict(
    orange="#ff6a1a", orange_deep="#c9420c", reflect="#b9c0c4", red="#e0323c", red_deep="#9c1a24",
    cream="#e6dcc8", blue="#2a5bd7", green="#17c964", green_deep="#0b8f45", green_lite="#5fe89a",
    yellow="#f6b62d", tan="#b27a43", tan_deep="#7a4d26", band="#3a2216", gold="#d1962a",
    foil="#8f989e", white="#d9d5cb", white_shade="#b9b4a8", velvet="#b3202e", gem_r="#ff3048",
    gem_g="#2dff8a", halo="#ffe59a", moon="#fff1d6", moon_shade="#d9c39a", wick="#1a1412",
    flame_in="#fff3b0", flame_out="#ff8a2a", steel="#9aa4aa",
).items()}


# ------------------------------------------------------------------ helpers
def rot_zx(az: float, ax: float) -> Arr:
    a, b = np.radians(az), np.radians(ax)
    rz = np.array([[np.cos(a), -np.sin(a), 0], [np.sin(a), np.cos(a), 0], [0, 0, 1]])
    rx = np.array([[1, 0, 0], [0, np.cos(b), -np.sin(b)], [0, np.sin(b), np.cos(b)]])
    return (rz @ rx).astype(F)


def tilt(p: Arr, pivot, az: float, ax: float) -> Arr:
    """Points expressed in the frame of an object tilted by az (about Z) then ax (about X)."""
    pv = V(*pivot)
    return ((p - pv) @ rot_zx(az, ax) + pv).astype(F)


def polar(q: Arr, cx: float = 0.0, cz: float = -.01) -> tuple[Arr, Arr]:
    x, z = q[:, 0] - cx, q[:, 2] - cz
    return np.hypot(x, z), np.arctan2(x, z)


def cut_below(d: Arr, q: Arr, y: float = BRIM_Y, k: float = .012) -> Arr:
    return smax(d, y - q[:, 1], k)


def shell_on(base: Callable[[Arr], Arr], p: Arr, off: float = .002, th: float = .004) -> Arr:
    return np.abs(base(p) - off) - th


def const(name: str) -> Callable[[Arr, Arr], Arr]:
    return lambda p, n: flat(C[name], len(p))


def sd_scalp(p: Arr) -> Arr:
    return bd.sd_head_core(p) - .02


# ------------------------------------------------------------------ 1 traffic cone
CONE_P = (0, BRIM_Y, 0)
CONE_K = .35 / .72


def cone_q(p: Arr) -> Arr:
    return tilt(p, CONE_P, 9, -5)


def sd_cone(p: Arr) -> Arr:
    q = cone_q(p)
    y = q[:, 1] - BRIM_Y
    r, _ = polar(q, 0, 0)
    body = (r - (.425 - CONE_K * y)) / np.sqrt(1 + CONE_K ** 2)
    body = smax(smax(body, y - .72, .035), -y - .01, .01)
    plate = box(q, (0, BRIM_Y + .02, 0), (.49, .034, .49), .03)
    return smin(body, plate, .03)


def sd_cone_stripes(p: Arr) -> Arr:
    """Raised solid bands (not thin shells), so they survive decimation."""
    y = cone_q(p)[:, 1] - BRIM_Y
    band = np.minimum(np.abs(y - .33) - .065, np.abs(y - .52) - .04)
    return smax(sd_cone(p) - .007, band, .006)


# ------------------------------------------------------------------ 2 tiny fisherman beanie
BEANIE_C = V(.0, 1.94, -.03)


def beanie_q(p: Arr) -> Arr:
    return tilt(p, BEANIE_C, -8, 7)


def sd_beanie(p: Arr) -> Arr:
    q = beanie_q(p)
    d = ell(q, BEANIE_C + V(0, .03, 0), (.275, .215, .275))
    r, th = polar(q, 0, -.03)
    d = d + .004 * np.cos(26 * th) * sstep(.06, 0, np.abs(d)) * sstep(2.16, 2.05, q[:, 1])
    return cut_below(d, q, 1.915, .012)


def sd_beanie_cuff(p: Arr) -> Arr:
    q = beanie_q(p)
    r, th = polar(q, 0, -.03)
    d = rbox2(r - .262, q[:, 1] - 1.965, .032, .06, .03)
    return d + .0045 * np.cos(26 * th) * sstep(.04, 0, np.abs(d))


def sd_beanie_tag(p: Arr) -> Arr:
    q = beanie_q(p)
    c = V(.125, 1.965, -.03 + .268)
    ax = np.stack([unit(V(.9, 0, -.44)), V(0, 1, 0), unit(V(.44, 0, .9))])
    return bd.obox(q, c, ax, (.042, .028, .009), .006)


# ------------------------------------------------------------------ 3 propeller cap
def sd_dome(p: Arr, g: float = 0.0) -> Arr:
    return cut_below(ell(p, CEN, (.435 + g, .375 + g, .435 + g)), p)


def sd_prop_wedge(p: Arr, odd: bool) -> Arr:
    r, th = polar(p)
    s = np.cos(3 * th) * (-1 if odd else 1)
    return np.maximum(sd_dome(p), -s * np.maximum(r, .02) * .33)


def sd_prop_visor(p: Arr) -> Arr:
    d = ell(p, (0, BRIM_Y + .012, .36), (.27, .024, .24))
    return smax(d, -(ell(p, CEN, (.42, .36, .42))), .01)


def sd_prop_button(p: Arr) -> Arr:
    top = CEN + V(0, .375, 0)
    return smin(sph(p, top, .04), cap(p, top, top + V(0, .085, 0), .013), .01)


PROP_PIVOT = CEN + V(0, .375 + .095, 0)


def _blade(p: Arr, sx: float) -> Arr:
    q = (p - PROP_PIVOT).astype(F)
    a = np.radians(22.0 * sx)
    y = q[:, 1] * np.cos(a) - q[:, 2] * np.sin(a)
    z = q[:, 1] * np.sin(a) + q[:, 2] * np.cos(a)
    return ell(np.column_stack([q[:, 0], y, z]).astype(F), (sx * .15, 0, 0), (.15, .012, .058))


def sd_prop_hub(p: Arr) -> Arr:
    return ell(p, PROP_PIVOT, (.036, .03, .036))


# ------------------------------------------------------------------ 4 oversized cowboy hat
def sd_cow_crown(p: Arr) -> Arr:
    d = ell(p, (0, 1.87, -.01), (.415, .40, .445))
    d = smax(d, -cap(p, (0, 2.325, -.30), (0, 2.30, .30), .10), .07)
    q = absx(p)
    d = smax(d, -sph(q, (.36, 2.13, .34), .19), .08)
    return cut_below(d, p)


def _brim_y(p: Arr) -> Arr:
    x, z = p[:, 0], p[:, 2] + .01
    return BRIM_Y + .012 + .33 * np.abs(x / .76) ** 2.6 - .05 * (z / .66) ** 2 * np.sign(z + .2)


def sd_cow_brim(p: Arr) -> Arr:
    e = (np.hypot(p[:, 0] / .76, (p[:, 2] + .01) / .66) - 1) * .66
    d = np.abs(p[:, 1] - _brim_y(p)) - .014
    out = np.hypot(np.maximum(d, 0), np.maximum(e, 0)) + np.minimum(np.maximum(d, e), 0)
    return out * .62 - .012


def sd_cow_band(p: Arr) -> Arr:
    d = np.abs(sd_cow_crown(p) - .004) - .008
    return smax(d, np.abs(p[:, 1] - 1.905) - .042, .006)


def sd_cow_buckle(p: Arr) -> Arr:
    c = bd.trace_z(sd_cow_crown, 0, 1.905, 1.0)
    out = box(p, c + V(0, 0, .008), (.055, .04, .012), .008)
    return smax(out, -box(p, c + V(0, 0, .012), (.03, .018, .03), .004), .004)


# ------------------------------------------------------------------ 5 tinfoil hat
def foil_q(p: Arr) -> Arr:
    return tilt(p, (0, BRIM_Y, 0), -7, 4)


def _crumple(q: Arr) -> Arr:
    n = np.zeros(len(q), F)
    for i, (f, a) in enumerate(((17, 1.0), (29, .6), (47, .35))):
        d1 = unit(V(np.sin(i * 2.1 + .3), np.cos(i * 1.3), np.sin(i * .7 + 1)))
        d2 = unit(V(np.cos(i * 1.7 + 1.1), np.sin(i * 2.9), np.cos(i * 1.9)))
        n += a * (np.abs(np.sin(q @ d1 * f + i)) + np.abs(np.sin(q @ d2 * f * 1.3 + 2 * i)) - 1.27)
    return n


def sd_foil(p: Arr) -> Arr:
    q = foil_q(p)
    y = q[:, 1] - 1.80
    bend = .22 * np.clip(y / .6, 0, 1.2) ** 2
    r, th = polar(q, bend, -.01)
    R = .085 + .375 * np.clip(1 - y / .50, 0, 1.2) ** .8
    d = (r - R) * .62
    d = smin(d, cap(q, (.045, 2.27, -.01), (.175, 2.47, -.03), .075, .022), .04)
    d = d + .0125 * _crumple(q)
    edge = .03 * np.sin(5 * th + 1) + .02 * np.sin(11 * th)
    return smax(smax(d, edge - y, .01), y - .70, .02)


# ------------------------------------------------------------------ 6 chef hat
def sd_chef_band(p: Arr) -> Arr:
    r, th = polar(p)
    y = p[:, 1]
    R = .415 + .10 * (y - BRIM_Y)
    d = r - R + .0045 * np.cos(30 * th)
    return smax(smax(d, y - 2.06, .02), BRIM_Y - y, .012) * .9


PUFFS = [(.0, 2.27, -.01, .31)] + [
    (.27 * np.sin(a) + .03, 2.17 + .03 * np.sin(3 * a), .27 * np.cos(a) - .01, .215)
    for a in np.arange(7) * 2 * np.pi / 7 + .3] + [(.14, 2.42, .05, .2), (-.12, 2.40, -.10, .21)]


def sd_chef_puff(p: Arr) -> Arr:
    d = np.full(len(p), 9.0, F)
    for x, y, z, r in PUFFS:
        d = smin(d, sph(p, (x, y, z), r), .045)
    return d


# ------------------------------------------------------------------ 7 crown
def crown_q(p: Arr) -> Arr:
    return tilt(p, (0, 1.86, 0), 10, -4)


CROWN_R, CROWN_N = .425, 8


def _crown_top(th: Arr) -> Arr:
    u = np.mod(th * CROWN_N / (2 * np.pi), 1.0)
    return 1.985 + .19 * (1 - 2 * np.abs(u - .5)) ** 1.25


def sd_crown(p: Arr) -> Arr:
    q = crown_q(p)
    r, th = polar(q)
    y = q[:, 1]
    dr = np.abs(r - CROWN_R) - .012
    dy = np.maximum(1.855 - y, (y - _crown_top(th)) * .5)
    d = np.hypot(np.maximum(dr, 0), np.maximum(dy, 0)) + np.minimum(np.maximum(dr, dy), 0) - .006
    rims = np.minimum(torus(q, (0, 1.868, -.01), (0, 1, 0), CROWN_R, .024),
                      torus(q, (0, 1.975, -.01), (0, 1, 0), CROWN_R, .016))
    d = smin(d, rims, .008)
    for i in range(CROWN_N):
        a = (i + .5) * 2 * np.pi / CROWN_N
        tip = V(CROWN_R * np.sin(a), 2.185, CROWN_R * np.cos(a) - .01)
        d = smin(d, sph(q, tip, .034), .01)
    return d


def sd_crown_gems(p: Arr, which: int) -> Arr:
    q = crown_q(p)
    d = np.full(len(p), 9.0, F)
    for i in range(CROWN_N):
        if i % 2 != which:
            continue
        a = (i + .5) * 2 * np.pi / CROWN_N
        c = V((CROWN_R + .012) * np.sin(a), 1.925, (CROWN_R + .012) * np.cos(a) - .01)
        d = np.minimum(d, ell(q, c, (.036, .036, .036)))
    return d


def sd_crown_velvet(p: Arr) -> Arr:
    q = crown_q(p)
    return cut_below(ell(q, (0, 1.76, -.01), (.415, .345, .415)), q, 1.87)


# ------------------------------------------------------------------ 8 halo
HALO_C = V(0, 2.27, -.03)
HALO_N = unit(V(.10, 1, .16))


def sd_halo(p: Arr) -> Arr:
    return torus(p, HALO_C, HALO_N, .275, .034)


def sd_halo_bracket(p: Arr) -> Arr:
    a, b, c = V(0, 1.86, -.375), V(0, 2.10, -.40), V(-.01, 2.235, -.31)
    d = smin(cap(p, a, b, .011), cap(p, b, c, .011), .03)
    clip = box(p, (0, 1.80, -.365), (.05, .075, .014), .012)
    return smin(smin(d, clip, .01), sph(p, c, .024), .008)


# ------------------------------------------------------------------ 9 melting candle
DRIPS = [(.0, .07), (.75, .20), (1.5, .11), (2.2, .27), (2.9, .14), (3.6, .30), (4.3, .12),
         (4.95, .23), (5.6, .16)]
WAX_R = (.42, .335, .425)
CANDLE_A, CANDLE_B = V(.02, 2.02, -.03), V(.055, 2.36, -.04)


def sd_wax(p: Arr) -> Arr:
    r, th = polar(p)
    edge = 1.875 + .028 * np.sin(3 * th + 1) + .018 * np.sin(7 * th)
    pool = smax(ell(p, (0, 1.745, -.01), WAX_R), edge - p[:, 1], .03)
    d = pool
    for a, ln in DRIPS:
        k = np.sqrt(max(1 - ((1.89 - 1.745) / WAX_R[1]) ** 2, 0))
        top = V(WAX_R[0] * k * np.sin(a), 1.89, WAX_R[2] * k * np.cos(a) - .01) * V(.97, 1, .97)
        inward = .84 if ln > .15 else .94
        end = V(top[0] * inward, 1.89 - ln, top[2] * inward)
        d = smin(d, smin(cap(p, top, end, .04, .03), sph(p, end, .047), .02), .03)
    body = cap(p, CANDLE_A, CANDLE_B, .12, .112)
    axis = unit(CANDLE_B - CANDLE_A)
    body = smax(body, (p - CANDLE_B) @ axis - .01, .02)
    body = smax(body, -sph(p, CANDLE_B + axis * .06, .085), .03)
    for a, ln in ((.4, .14), (2.4, .22), (4.4, .10)):
        side = V(np.sin(a), 0, np.cos(a)) * .118
        t0 = CANDLE_B + side - axis * .01
        body = smin(body, smin(cap(p, t0, t0 - axis * ln, .03, .024), sph(p, t0 - axis * ln, .034),
                               .015), .02)
    return smin(d, body, .06)


WICK_TOP = CANDLE_B + unit(CANDLE_B - CANDLE_A) * .055


def sd_wick(p: Arr) -> Arr:
    return cap(p, CANDLE_B - V(0, .03, 0), WICK_TOP + V(.008, 0, 0), .011)


def sd_flame(p: Arr) -> Arr:
    b = WICK_TOP
    return smin(sph(p, b + V(0, .065, 0), .062), cap(p, b + V(0, .075, 0), b + V(.012, .245, 0),
                                                    .058, .005), .03)


def c_flame(p: Arr, n: Arr) -> Arr:
    t = sstep(.02, .2, p[:, 1] - WICK_TOP[1])
    core = sstep(.05, .0, length((p - WICK_TOP - V(0, .07, 0)) * V(1, .6, 1)))
    return mix(mix(flat(C["flame_in"], len(p)), C["flame_out"], t), C["flame_in"], core * .5)


def c_wax(p: Arr, n: Arr) -> Arr:
    c = mix(flat(C["green"], len(p)), C["green_lite"], sstep(.3, 1, n[:, 1]) * .35)
    return mix(c, C["green_deep"], sstep(1.86, 1.66, p[:, 1]) * .5)


# ------------------------------------------------------------------ 10 crescent moon
MOON_C = V(-.03, 2.30, -.02)
CRATERS = [(-.20, 2.30, .055), (-.13, 2.12, .04), (-.10, 2.47, .045), (-.245, 2.18, .03),
           (-.21, 2.42, .028)]


def _moon2(x: Arr, y: Arr) -> Arr:
    outer = np.hypot(x - MOON_C[0], y - MOON_C[1]) - .31
    inner = np.hypot(x - MOON_C[0] - .135, y - MOON_C[1] - .06) - .255
    return smax(outer, -inner, .012)


def sd_moon(p: Arr) -> Arr:
    d2 = _moon2(p[:, 0], p[:, 1]) + .035
    dz = np.abs(p[:, 2] - MOON_C[2]) - .075 + .035
    d = np.hypot(np.maximum(d2, 0), np.maximum(dz, 0)) + np.minimum(np.maximum(d2, dz), 0) - .035
    for x, y, r in CRATERS:
        for s in (1, -1):
            d = smax(d, -sph(p, (x, y, MOON_C[2] + s * (.075 + r * .55)), r), .012)
    return d


def c_moon(p: Arr, n: Arr) -> Arr:
    c = flat(C["moon"], len(p))
    for x, y, r in CRATERS:
        near = sstep(r * 1.15, r * .6, np.hypot(p[:, 0] - x, p[:, 1] - y))
        c = mix(c, C["moon_shade"], near * .8)
    return mix(c, C["moon_shade"], sstep(.2, -.8, n[:, 1]) * .45)


def sd_moon_base(p: Arr) -> Arr:
    d = cut_below(ell(p, (0, 1.80, -.02), (.30, .24, .30)), p, 1.955, .015)
    d = smin(d, torus(p, (0, 1.962, -.02), (0, 1, 0), .215, .022), .01)
    return smin(d, cap(p, (-.10, 2.0, -.02), (-.13, 2.06, -.02), .05), .03)


STAR_C = V(.235, 2.30, -.02)


def sd_moon_star(p: Arr) -> Arr:
    x, y = np.abs(p[:, 0] - STAR_C[0]), np.abs(p[:, 1] - STAR_C[1])
    d2 = ((x ** .62 + y ** .62) ** (1 / .62) - .075) * .5
    dz = np.abs(p[:, 2] - STAR_C[2]) - .014
    star = np.maximum(d2, dz) - .006
    horn = V(.115, 2.555, -.02)
    return np.minimum(star, cap(p, STAR_C + V(0, .07, 0), horn, .0055))


# ------------------------------------------------------------------ hat table
@dataclass
class Piece:
    mat: str
    color: Callable[[Arr, Arr], Arr]
    sdf: Callable[[Arr], Arr]
    lo: tuple
    hi: tuple
    h: float
    tris: int
    node: str = ""                      # "" = the hat itself, else the child node name
    ao: float = 1.0
    faceted: bool = False
    cull: Optional[Callable[[Arr], Arr]] = None


@dataclass
class Hat:
    name: str
    pieces: list[Piece]
    pivots: dict[str, Arr] = field(default_factory=dict)


def _hats() -> dict[str, Hat]:
    H: list[Hat] = []
    H.append(Hat("hat_cone", [
        Piece("rubber", lambda p, n: mix(flat(C["orange"], len(p)), C["orange_deep"],
                                         sstep(1.9, 1.8, p[:, 1]) * .5),
              sd_cone, (-.62, 1.74, -.62), (.62, 2.66, .62), .007, 2600),
        Piece("metal", const("reflect"), sd_cone_stripes, (-.45, 2.0, -.45), (.45, 2.5, .45), .005,
              1300, ao=.3, cull=lambda p: sd_cone(p) < .0015)]))
    H.append(Hat("hat_beanie", [
        Piece("cloth", const("red"), sd_beanie, (-.31, 1.88, -.35), (.31, 2.22, .29), .004, 2200),
        Piece("cloth", const("red_deep"), sd_beanie_cuff, (-.33, 1.86, -.37), (.33, 2.07, .31),
              .0035, 2100),
        Piece("cloth", const("cream"), sd_beanie_tag, (.04, 1.9, .14), (.22, 2.04, .31), .003,
              200)]))
    dome_b = ((-.46, 1.80, -.47), (.46, 2.12, .45))
    H.append(Hat("hat_propeller", [
        Piece("cloth", const("red"), lambda p: sd_prop_wedge(p, False), *dome_b, .006, 1300),
        Piece("cloth", const("blue"), lambda p: sd_prop_wedge(p, True), *dome_b, .006, 1300),
        Piece("cloth", const("green"), sd_prop_visor, (-.3, 1.8, .1), (.3, 1.9, .62), .005, 500),
        Piece("gold", const("gold"), sd_prop_button, (-.06, 2.04, -.07), (.06, 2.2, .05), .004,
              300),
        Piece("rubber", const("yellow"), lambda p: _blade(p, 1.0), (-.02, 2.1, -.1),
              (.32, 2.28, .08),
              .004, 350, node="propeller"),
        Piece("rubber", const("red"), lambda p: _blade(p, -1.0), (-.32, 2.1, -.1), (.02, 2.28, .08),
              .004, 350, node="propeller"),
        Piece("gold", const("gold"), sd_prop_hub, (-.05, 2.14, -.06), (.05, 2.24, .04), .004, 200,
              node="propeller")], {"propeller": PROP_PIVOT}))
    H.append(Hat("hat_cowboy", [
        Piece("cloth", const("tan"), sd_cow_crown, (-.45, 1.80, -.48), (.45, 2.30, .46), .007,
              1500),
        Piece("cloth", lambda p, n: mix(flat(C["tan"], len(p)), C["tan_deep"],
                                        sstep(.2, -.6, n[:, 1]) * .6),
              sd_cow_brim, (-.80, 1.74, -.70), (.80, 2.24, .68), .006, 2600),
        Piece("rubber", const("band"), sd_cow_band, (-.45, 1.84, -.48), (.45, 1.97, .46), .004, 600,
              ao=.4, cull=lambda p: sd_cow_crown(p) < .0008),
        Piece("gold", const("gold"), sd_cow_buckle, (-.08, 1.84, .36), (.08, 1.97, .48), .003, 250,
              ao=.4)]))
    H.append(Hat("hat_tinfoil", [
        Piece("metal", const("foil"), sd_foil, (-.52, 1.74, -.52), (.56, 2.56, .52), .007, 1500,
              ao=.9, faceted=True)]))
    H.append(Hat("hat_chef", [
        Piece("cloth", const("white"), sd_chef_band, (-.46, 1.80, -.47), (.46, 2.10, .45), .006,
              1900),
        Piece("cloth", lambda p, n: mix(flat(C["white"], len(p)), C["white_shade"],
                                        sstep(.3, -.7, n[:, 1]) * .5),
              sd_chef_puff, (-.56, 1.92, -.56), (.56, 2.66, .56), .008, 2700)]))
    H.append(Hat("hat_crown", [
        Piece("gold", const("gold"), sd_crown, (-.50, 1.76, -.50), (.50, 2.30, .50), .005, 3200),
        Piece("glow", const("gem_r"), lambda p: sd_crown_gems(p, 0), (-.5, 1.8, -.5),
              (.5, 2.05, .5),
              .005, 320, ao=.35),
        Piece("glow", const("gem_g"), lambda p: sd_crown_gems(p, 1), (-.5, 1.8, -.5),
              (.5, 2.05, .5),
              .005, 320, ao=.35),
        Piece("cloth", const("velvet"), sd_crown_velvet, (-.46, 1.78, -.46), (.46, 2.16, .46), .007,
              900)]))
    H.append(Hat("hat_halo", [
        Piece("glow", lambda p, n: mix(flat(C["halo"], len(p)), C["yellow"],
                                       sstep(.3, -.8, n[:, 1]) * .5),
              sd_halo, (-.34, 2.17, -.37), (.34, 2.38, .31), .005, 1500, ao=0),
        Piece("metal", const("steel"), sd_halo_bracket, (-.08, 1.70, -.44), (.08, 2.28, -.27), .003,
              700)]))
    H.append(Hat("hat_candle", [
        Piece("wax", c_wax, sd_wax, (-.48, 1.54, -.49), (.48, 2.42, .47), .007, 4000),
        Piece("rubber", const("wick"), sd_wick, (.0, 2.3, -.08), (.12, 2.44, .0), .003, 120),
        Piece("glow", c_flame, sd_flame, (-.04, 2.38, -.13), (.16, 2.70, .05), .004, 500,
              node="flame", ao=0)], {"flame": WICK_TOP}))
    H.append(Hat("hat_moon", [
        Piece("glow", c_moon, sd_moon, (-.40, 1.94, -.14), (.32, 2.66, .10), .005, 2600, ao=.8),
        Piece("gold", const("gold"), sd_moon_base, (-.32, 1.93, -.33), (.32, 2.10, .29), .005, 900),
        Piece("gold", const("gold"), sd_moon_star, (.12, 2.2, -.05), (.33, 2.58, .01), .0025, 500,
              ao=.3)]))
    return {h.name: h for h in H}


HATS = _hats()


# ------------------------------------------------------------------ meshing
def build_hat(args: tuple[str, bool]) -> dict:
    import fast_simplification
    from skimage import measure

    name, draft = args
    hat = HATS[name]
    t0 = time.time()

    def occ(p: Arr) -> Arr:
        d = sd_scalp(p)
        for pc in hat.pieces:
            d = np.minimum(d, pc.sdf(p))
        return d

    prims = []
    worst = 0.0
    for pc in hat.pieces:
        h = pc.h * (1.6 if draft else 1.0)
        # The decimator stalls (and then wrecks the mesh on a second pass) above roughly 10x
        # reduction, so pick the voxel size that gives about 6x the triangle budget.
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
        e = min(h * .5, .0015)
        for _ in range(3):
            g = bd.grad(pc.sdf, v, e)
            step = np.clip(pc.sdf(v), -.01, .01) / np.maximum((g * g).sum(-1), .25)
            v = (v - g * step[:, None]).astype(F)
        v, f = bd.clean(v, f)
        worst = max(worst, float(np.abs(pc.sdf(v)).max()))
        n = unit(bd.grad(pc.sdf, v, e) + 1e-9)
        fn = np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]])
        if (np.einsum("ij,ij->i", fn, n[f[:, 0]]) < 0).mean() > .5:
            f = f[:, ::-1].copy()
        if pc.cull is not None:
            keep = ~pc.cull(v)[f].all(1)
            v, f = bd.clean(v, f[keep])
            n = unit(bd.grad(pc.sdf, v, e) + 1e-9)
        if pc.faceted:                                   # crumpled foil: one normal per face
            fn = unit(np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]]) + 1e-12)
            soft = n[f].reshape(-1, 3)
            v = v[f].reshape(-1, 3)
            n = unit(np.repeat(fn, 3, 0) * .8 + soft * .2)
            f = np.arange(len(v)).reshape(-1, 3)
        col = pc.color(v, n).astype(F)
        if pc.ao > 0:
            o = np.zeros(len(v), F)
            for hh, w in zip(bd.AO_H, bd.AO_W):
                o += w * np.clip((hh - occ(v + n * hh)) / hh, 0, 1)
            ao = 1 - np.clip(o * 1.35 * pc.ao, 0, 1) ** .9
            col = col * (bd.AO_TINT[None] * (1 - ao)[:, None] + ao[:, None])
        pivot = hat.pivots.get(pc.node, HEAD) if pc.node else HEAD
        prims.append(dict(node=pc.node, mat=pc.mat, v=(v - pivot).astype(F), n=n.astype(F), c=col,
                          f=f.astype(np.uint32)))
    return dict(name=name, prims=prims, dt=time.time() - t0, worst=worst)


# ------------------------------------------------------------------ export
def export(results: dict[str, dict], path: str) -> dict:
    import pygltflib as g

    blob = bytearray()
    gltf = g.GLTF2(asset=g.Asset(version="2.0", generator="build_hats.py"))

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

    mat_index = {}
    for name, m in MATERIALS.items():
        pbr = g.PbrMetallicRoughness(baseColorFactor=[1, 1, 1, 1],
                                     metallicFactor=m.get("metal", 0.0), roughnessFactor=m["rough"])
        mat = g.Material(name=name, pbrMetallicRoughness=pbr)
        if m.get("unlit"):
            mat.extensions = {"KHR_materials_unlit": {}}
        mat_index[name] = len(gltf.materials)
        gltf.materials.append(mat)
    gltf.extensionsUsed = ["KHR_materials_unlit"]

    def mesh_node(name: str, prims: list[dict], translation: Optional[Arr]) -> int:
        by_mat: dict[str, list[dict]] = {}
        for pr in prims:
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
            idx = np.vstack(fs).reshape(-1, 1)
            big = len(v) > 65535
            attrs = g.Attributes(
                POSITION=acc(v.astype(F), g.FLOAT, "VEC3", g.ARRAY_BUFFER, minmax=True),
                NORMAL=acc(n.astype(F), g.FLOAT, "VEC3", g.ARRAY_BUFFER),
                COLOR_0=acc(c16.astype(np.uint16), g.UNSIGNED_SHORT, "VEC4", g.ARRAY_BUFFER, True))
            indices = acc(idx.astype(np.uint32 if big else np.uint16),
                          g.UNSIGNED_INT if big else g.UNSIGNED_SHORT, "SCALAR",
                          g.ELEMENT_ARRAY_BUFFER)
            mesh.primitives.append(g.Primitive(attributes=attrs, material=mat_index[mat],
                                               indices=indices))
            stats[hat_name] = stats.get(hat_name, 0) + len(idx) // 3
        gltf.meshes.append(mesh)
        t = None if translation is None else [float(x) for x in translation]
        gltf.nodes.append(g.Node(name=name, mesh=len(gltf.meshes) - 1, translation=t, children=[]))
        return len(gltf.nodes) - 1

    stats: dict[str, int] = {}
    roots = []
    for hat_name, hat in HATS.items():
        prims = results[hat_name]["prims"]
        root = mesh_node(hat_name, [p for p in prims if not p["node"]], None)
        for child, pivot in hat.pivots.items():
            k = mesh_node(child, [p for p in prims if p["node"] == child], pivot - HEAD)
            gltf.nodes[root].children.append(k)
        roots.append(root)
    gltf.scenes.append(g.Scene(nodes=roots))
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
    ap.add_argument("--only", default="", help="comma separated hat names without the hat_ prefix")
    ap.add_argument("--out", default=OUT)
    a = ap.parse_args()
    t0 = time.time()
    os.makedirs(bd.CACHE, exist_ok=True)
    tag = "draft" if a.draft else "full"
    todo = [n for n in HATS if not a.only or n[4:] in a.only.split(",")]
    results: dict[str, dict] = {}
    for n in HATS:
        fpath = os.path.join(bd.CACHE, f"{tag}_{n}.npy")
        if n not in todo and os.path.exists(fpath):
            results[n] = np.load(fpath, allow_pickle=True).item()
        elif n not in todo:
            todo.append(n)
    with ProcessPoolExecutor(max_workers=min(len(todo), os.cpu_count() or 4)) as ex:
        for r in ex.map(build_hat, [(n, a.draft) for n in todo]):
            results[r["name"]] = r
            np.save(os.path.join(bd.CACHE, f"{tag}_{r['name']}.npy"), r, allow_pickle=True)
    stats = export(results, a.out)
    for n in HATS:
        print(f"  {n:<14} {stats[n]:>5} tris  {results[n]['dt']:.1f}s  off-surface "
              f"{results[n]['worst'] * 1000:.1f} mm"
              + ("  OVER 5k" if stats[n] >= 5000 else ""))
    print(f"{a.out}: {sum(v for k, v in stats.items() if k != 'bytes')} tris, "
          f"{stats['bytes'] / 1e6:.2f} MB, {time.time() - t0:.1f}s")


if __name__ == "__main__":
    main()

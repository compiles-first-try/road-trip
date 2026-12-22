#!/usr/bin/env python3
"""Compare the game's elevation model against published ground-truth points.

Usage: python3 check_elev.py [--game /home/user/game] [--truth ground_truth.json]

Samples three layers (bilinear):
  coarse : data/terrain.png      (step 20 m, height_dm = R*256+G-32768)
  fine   : data/dem/{rx}_{rz}.png (step 10 m, same encoding)
  fine2  : data/dem2/{rx}_{rz}.png (step 2 m, height_cm = R*256+G) -- optional
For summits also reports max(ours) within 30 m; for lakes the median within 50 m.
"""
import argparse
import json
import math
import os
import sys

import numpy as np
from PIL import Image

LON0, LAT0 = -72.50, 41.58
KX = math.cos(math.radians(LAT0)) * 111320.0
KZ = 110540.0


def project(lat, lon):
    return (lon - LON0) * KX, -(lat - LAT0) * KZ


def load_png(path, mode):
    a = np.asarray(Image.open(path).convert("RGB"), dtype=np.float64)
    v = a[..., 0] * 256 + a[..., 1]
    if mode == "dm":
        return (v - 32768) / 10.0
    return v / 100.0  # cm


class Grid:
    """A single raster with origin (x0,z0) and spacing step (metres)."""

    def __init__(self, arr, x0, z0, step):
        self.a, self.x0, self.z0, self.step = arr, x0, z0, step

    def sample(self, x, z):
        fc = (x - self.x0) / self.step
        fr = (z - self.z0) / self.step
        nr, nc = self.a.shape
        if not (0 <= fc <= nc - 1 and 0 <= fr <= nr - 1):
            return None
        c0, r0 = min(int(fc), nc - 2), min(int(fr), nr - 2)
        tc, tr = fc - c0, fr - r0
        a = self.a
        top = a[r0, c0] * (1 - tc) + a[r0, c0 + 1] * tc
        bot = a[r0 + 1, c0] * (1 - tc) + a[r0 + 1, c0 + 1] * tc
        return float(top * (1 - tr) + bot * tr)


class Tiled:
    """Region-tiled raster: region (rx,rz) pixel (r,c) at x0+rx*size+c*step."""

    def __init__(self, d, x0, z0, step, size, n, nrx, nrz, mode):
        self.d, self.x0, self.z0 = d, x0, z0
        self.step, self.size, self.n = step, size, n
        self.nrx, self.nrz, self.mode = nrx, nrz, mode
        self.cache = {}

    def tile(self, rx, rz):
        k = (rx, rz)
        if k not in self.cache:
            p = os.path.join(self.d, f"{rx}_{rz}.png")
            self.cache[k] = load_png(p, self.mode) if os.path.exists(p) else None
        return self.cache[k]

    def sample(self, x, z):
        rx = math.floor((x - self.x0) / self.size)
        rz = math.floor((z - self.z0) / self.size)
        if not (0 <= rx < self.nrx and 0 <= rz < self.nrz):
            return None
        t = self.tile(rx, rz)
        if t is None:
            return None
        g = Grid(t, self.x0 + rx * self.size, self.z0 + rz * self.size, self.step)
        return g.sample(x, z)

    def available(self):
        return os.path.isdir(self.d) and any(f.endswith(".png") for f in os.listdir(self.d))


def neighbourhood(layer, x, z, radius, step):
    vals = []
    k = int(radius // step)
    for i in range(-k, k + 1):
        for j in range(-k, k + 1):
            if (i * step) ** 2 + (j * step) ** 2 <= radius ** 2:
                v = layer.sample(x + i * step, z + j * step)
                if v is not None:
                    vals.append(v)
    return vals


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--game", default="/home/user/game")
    ap.add_argument("--truth", default=os.path.join(os.path.dirname(os.path.abspath(__file__)), "ground_truth.json"))
    ap.add_argument("--min-confidence", default="", help="only use points whose confidence starts with this (e.g. high)")
    args = ap.parse_args()

    data = os.path.join(args.game, "data")
    hdr = json.load(open(os.path.join(data, "terrain.bin.json")))
    x0, z0 = hdr["x0"], hdr["z0"]
    layers = {}
    layers["coarse"] = Grid(load_png(os.path.join(data, "terrain.png"), "dm"), x0, z0, hdr["step"])
    if "fine" in hdr:
        f = hdr["fine"]
        layers["fine"] = Tiled(os.path.join(data, "dem"), x0, z0, f["step"], f["size"], f["n"], f["rx"], f["rz"], "dm")
    f2 = hdr.get("fine2")
    if f2:
        t = Tiled(os.path.join(data, "dem2"), x0, z0, f2["step"], f2["size"], f2["n"], f2["rx"], f2["rz"], "cm")
        if t.available():
            layers["fine2"] = t
        else:
            print("note: fine2 declared but data/dem2/ missing or empty -- skipped")
    else:
        print("note: no fine2 layer in terrain.bin.json -- skipped")

    pts = json.load(open(args.truth))
    if args.min_confidence:
        pts = [p for p in pts if p["confidence"].startswith(args.min_confidence)]

    for name, layer in layers.items():
        step = layer.step
        print(f"\n=== layer: {name} (step {step} m) ===")
        print(f"{'name':42s} {'conf':6s} {'pub_m':>8s} {'ours':>8s} {'diff':>7s}  {'extra':s}")
        diffs, diffs_best = [], []
        for p in pts:
            x, z = project(p["lat"], p["lon"])
            v = layer.sample(x, z)
            kind = p.get("kind", "")
            extra = ""
            best = v
            if v is not None and kind == "summit":
                nb = neighbourhood(layer, x, z, 30.0, min(step, 5.0))
                if nb:
                    mx = max(nb)
                    extra = f"max30={mx:8.1f} d={mx - p['elev_m']:+6.1f}"
                    best = mx
            elif v is not None and kind == "lake":
                nb = neighbourhood(layer, x, z, 50.0, min(step, 5.0))
                if nb:
                    md = float(np.median(nb))
                    extra = f"med50={md:8.1f} d={md - p['elev_m']:+6.1f}"
                    best = md
            if v is None:
                print(f"{p['name'][:42]:42s} {p['confidence'][:6]:6s} {p['elev_m']:8.1f} {'n/a':>8s}")
                continue
            d = v - p["elev_m"]
            diffs.append(d)
            diffs_best.append(best - p["elev_m"])
            print(f"{p['name'][:42]:42s} {p['confidence'][:6]:6s} {p['elev_m']:8.1f} {v:8.1f} {d:+7.1f}  {extra}")
        if diffs:
            good = [d for d, p in zip(diffs, [q for q in pts if layer.sample(*project(q["lat"], q["lon"])) is not None])
                    if p["confidence"] != "low"]
            for lbl, arr in (("point", diffs), ("best(summit max/lake median)", diffs_best),
                             ("point, excluding confidence=low", good)):
                if not arr:
                    continue
                a = np.array(arr)
                print(f"  [{lbl}] n={len(a)} mean={a.mean():+.2f} m  RMS={math.sqrt((a ** 2).mean()):.2f} m  "
                      f"max|err|={np.abs(a).max():.2f} m  median|err|={np.median(np.abs(a)):.2f} m")


if __name__ == "__main__":
    sys.exit(main())

"""Better roof fitter for the game. Drop-in for fit() and facets() in tools/roof_fit.py, plus wings() for L and T shaped houses.
fit(poly, pts, gnd)    -> same dict as before, plus 'o' (how far the ridge sits off the middle, m). o = +-W/2 is a one-slope shed roof.
facets(poly, f)        -> same output as before (roof pieces, outline with crease points, rise at each corner)
wings(poly, pts, gnd)  -> list of dict(q=part of the footprint, f=its roof). One entry for a plain house."""
import math, numpy as np
from shapely import contains_xy
from shapely.geometry import Polygon, Point, LineString
from shapely.ops import split

def tilt(p, r=1.3, tries=60):
    "median slope (rise over run) of small flat patches of the roof; None when there are too few clean patches"
    if len(p) < 12: return None
    out = []
    for c in p[np.random.default_rng(2).choice(len(p), min(tries, len(p)), replace=False)]:
        k = p[np.hypot(p[:, 0] - c[0], p[:, 1] - c[1]) < r]
        if len(k) < 5: continue
        A = np.c_[k[:, :2] - c[:2], np.ones(len(k))]; s, *_ = np.linalg.lstsq(A, k[:, 2], rcond=None)
        if np.abs(A @ s - k[:, 2]).max() < .25: out.append(math.hypot(s[0], s[1]))
    return float(np.median(out)) if len(out) >= 6 else None

def shape(f, du, dv):
    "height above the lowest eave, before the slope is applied"
    W, L, o = f['W'], f['L'], f.get('o', 0.0)
    if f['t'] == 'hip': return np.clip(np.minimum(W / 2 - np.abs(dv), L / 2 - np.abs(du)), 0, None)
    return np.clip(W / 2 + abs(o) - np.abs(dv - o), 0, None)

def height(f, p):
    "roof height at points p"
    if f['t'] == 'flat': return np.full(len(p), f['ez'])
    ax = f['ax']; x, y = p[:, 0] - f['c'][0], p[:, 1] - f['c'][1]
    return f['ez'] + f['s'] * shape(f, x * ax[0] + y * ax[1], -x * ax[1] + y * ax[0])

def line(f, z):  # robust z = a + b f, closed form (much faster than lstsq)
    keep = np.ones(len(z), bool)
    for _ in range(3):
        x, y = f[keep], z[keep]; mx, my = x.mean(), y.mean(); v = ((x - mx) ** 2).sum()
        if v < 1e-6: return None
        b = ((x - mx) * (y - my)).sum() / v; a = my - b * mx; r = np.abs(z - a - b * f); keep = r < max(.5, np.percentile(r, 75) * 1.6)
        if keep.sum() < 6: break
    return a, b, r

def fit(poly, pts, gnd, sloped=.15, offs=(0, -.12, .12, -.25, .25, -.5, .5)):
    z = pts[:, 2]; m = z > gnd + 1.8
    if m.sum() < 8: return None
    p = pts[m]; z = p[:, 2]; lo, hi = np.percentile(z, [3, 97]); k0 = (z >= lo - .2) & (z <= hi + .2); p = p[k0]; z = z[k0]
    spread = np.percentile(z, 90) - np.percentile(z, 10); cx, cz = poly.centroid.x, poly.centroid.y
    c = list(poly.minimum_rotated_rectangle.exterior.coords)[:4]; e1 = np.subtract(c[1], c[0]); e2 = np.subtract(c[2], c[1])
    base = math.atan2(*(e1 if np.hypot(*e1) >= np.hypot(*e2) else e2)[::-1]); med = float(np.median(z))
    flat = dict(t='flat', ez=med, rise=0.0, s=0.0, o=0.0, ax=[math.cos(base), math.sin(base)], c=[cx, cz], W=1, L=1, err=float(np.median(np.abs(z - med))), n=int(len(z)))
    tl = tilt(p); best = None; score = 9e9
    if not ((tl is not None and tl < sloped) or (tl is None and spread < 1.0)):
        ring = np.array(poly.exterior.coords) - (cx, cz); q = p[:, :2] - (cx, cz)
        for dth in (0, 90, 10, -10, 80, 100, 20, -20, 70, 110, 45, 135):
            th = base + math.radians(dth); ax = np.array([math.cos(th), math.sin(th)]); ay = np.array([-ax[1], ax[0]])
            ru, rv = ring @ ax, ring @ ay; uc, vc = (ru.max() + ru.min()) / 2, (rv.max() + rv.min()) / 2; L, W = ru.max() - ru.min(), rv.max() - rv.min()
            du, dv = q @ ax - uc, q @ ay - vc; tilt_cost = 1.0 if dth in (0, 90) else 1.06   # roofs nearly always follow the walls
            for typ, o in [('gable', o * W) for o in offs] + ([('hip', 0.0)] if L >= W else []):
                g = dict(t=typ, W=W, L=L, o=o); r = line(shape(g, du, dv), z)
                if r is None or not .1 < r[1] < 1.6: continue
                e = float(np.median(r[2])); k = e * tilt_cost * (1.06 if typ == 'hip' or o else 1.0) * (1.06 if abs(o) > .4 * W else 1.0)
                if k < score: score = k; best = dict(g, ez=float(r[0]), s=float(r[1]), rise=float(r[1]) * (W / 2 + abs(o)), ax=ax.tolist(), c=[cx + ax[0] * uc + ay[0] * vc, cz + ax[1] * uc + ay[1] * vc], err=e, n=int(len(z)))
        if best is not None and best['err'] > flat['err'] * (1.0 if tl is not None else .85): best = None
    best = best or flat; best['hgt'] = best['ez'] + best['rise'] - gnd; best['eave'] = best['ez'] - gnd
    return best

def facets(poly, f):
    ax = np.array(f['ax']); ay = np.array([-ax[1], ax[0]]); cx, cz = f['c']; W, L, o = f['W'], f['L'], f.get('o', 0.0); s = f.get('s', f['rise'] / (W / 2)); R = max(L, W) * 2
    dh = lambda x, z: float(s * shape(f, np.float64((x - cx) * ax[0] + (z - cz) * ax[1]), np.float64((x - cx) * ay[0] + (z - cz) * ay[1])))
    pt = lambda u, v: (cx + ax[0] * u + ay[0] * v, cz + ax[1] * u + ay[1] * v)
    if f['t'] == 'gable': regions = [Polygon([pt(-R, o), pt(R, o), pt(R, o + R), pt(-R, o + R)]), Polygon([pt(-R, o), pt(R, o), pt(R, o - R), pt(-R, o - R)])]
    else:
        h = L / 2 - W / 2
        regions = [Polygon([pt(-h, 0), pt(h, 0), pt(h + R, R), pt(-h - R, R)]), Polygon([pt(-h, 0), pt(h, 0), pt(h + R, -R), pt(-h - R, -R)]), Polygon([pt(h, 0), pt(h + R, R), pt(h + R, -R)]), Polygon([pt(-h, 0), pt(-h - R, R), pt(-h - R, -R)])]
    out = []
    for rg in regions:
        q = poly.intersection(rg.buffer(0))
        for g in (getattr(q, 'geoms', None) or [q]):
            if g.geom_type != 'Polygon' or g.area < .3: continue
            out.append([[round(x, 2), round(z, 2), round(dh(x, z), 2)] for x, z in list(g.exterior.coords)[:-1]])
    ring = list(poly.exterior.coords)[:-1]; bd = poly.exterior; extra = [(bd.project(Point(x, z)), x, z) for fc in out for x, z, _ in fc if bd.distance(Point(x, z)) < .02]
    fp = []; last = None
    for d, x, z in sorted(set((round(d, 3), round(x, 2), round(z, 2)) for d, x, z in [(bd.project(Point(x, z)), x, z) for x, z in ring] + extra)):
        if last and abs(x - last[0]) < .05 and abs(z - last[1]) < .05: continue
        fp.append([x, z]); last = (x, z)
    if len(fp) > 2 and abs(fp[0][0] - fp[-1][0]) < .05 and abs(fp[0][1] - fp[-1][1]) < .05: fp.pop()
    return out, fp, [round(dh(x, z), 2) for x, z in fp]

def _one(q, p, gnd):
    w = p[contains_xy(q, p[:, 0], p[:, 1])]
    if len(w) < 12: return None
    f = fit(q, w, gnd)
    if f is None: return None
    h = w[w[:, 2] > gnd + 1.8]; return dict(q=q, f=f, cost=float(np.minimum(np.abs(h[:, 2] - height(f, h)), 1.5).sum()), n=len(h))

def wings(q, p, gnd, depth=2, gain=.8, minarea=14):
    me = _one(q, p, gnd)
    if me is None: return []
    if depth == 0 or me['cost'] / me['n'] < .15: return [me]
    c = list(q.exterior.coords)[:-1]; n = len(c); sg = 1 if q.exterior.is_ccw else -1; best = ([me], me['cost'] * gain); seen = set()
    for i in range(n):
        A, V, C = np.array(c[i - 1]), np.array(c[i]), np.array(c[(i + 1) % n]); d1, d2 = V - A, C - V; l1, l2 = np.hypot(*d1), np.hypot(*d2)
        if l1 < .3 or l2 < .3 or sg * (d1[0] * d2[1] - d1[1] * d2[0]) / (l1 * l2) > -.35: continue  # only inside corners
        for d in (d1 / l1, -d2 / l2):
            g = [x for x in split(q, LineString([V - d * .01, V + d * 500])).geoms if x.area > 1]
            if len(g) != 2 or min(x.area for x in g) < minarea: continue
            k = round(g[0].area, 1)
            if k in seen: continue
            seen.add(k); w = [_one(x.buffer(0), p, gnd) for x in g]
            if None in w: continue
            t = w[0]['cost'] + w[1]['cost'] + .05 * me['n']
            if t < best[1]: best = (w, t)
    if len(best[0]) == 1: return [me]
    return [y for x in best[0] for y in (wings(x['q'], p, gnd, depth - 1, gain, minarea) or [x])]

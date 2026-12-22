"""Finds the wings of a house and one simple roof for each, from laser points. Used by refit_wings.py.
House(poly, all points, ground) -> .parts() -> list of dict(q=part of the footprint, f=its roof, cost, n)
f = dict(t='gable'|'hip'|'flat'|'deck'|'none', ez=eave elevation, s=slope, o=ridge offset from the middle, rise, ax=ridge direction, c, W, L, err)
How it works: cut the footprint along the lines that run through its inside corners (and across long stretches), fit a gable, hip, flat or
one-slope roof to every piece, and keep the set of pieces with the smallest total error; every extra piece has to earn its place.
A piece without points overhead is no building at all: 'deck' when there is a flat surface close to the ground, else 'none'."""
import math, numpy as np
from shapely import contains_xy
from shapely.geometry import Polygon, LineString
from shapely.ops import split

OFFS = (0, -.1, .1, -.2, .2, -.3, .3, -.5, .5)   # ridge position across the width; +-.5 = a one-slope roof
CAP = 1.5                                        # metres: a single point can't cost more than this (chimneys, dormers, branches)
OVER = 1.9                                       # metres above the ground: from here on it is a roof

def main_angle(poly):
    "direction of the walls, 0 to 90 degrees: the angle that most wall length agrees with"
    c = np.array(poly.exterior.coords); d = np.diff(c, axis=0); l = np.hypot(d[:, 0], d[:, 1]); a = np.arctan2(d[:, 1], d[:, 0]) % (math.pi / 2); k = l > .4
    if not k.any(): return 0.0
    l, a = l[k], a[k]; diff = np.abs((a[:, None] - a[None] + math.pi / 4) % (math.pi / 2) - math.pi / 4); w = (np.where(diff < .06, 1, 0) * l[None]).sum(1); i = int(w.argmax()); m = diff[i] < .06
    r = (a[m] - a[i] + math.pi / 4) % (math.pi / 2) - math.pi / 4; return float(a[i] + (r * l[m]).sum() / l[m].sum())

def frame(q, th):
    ax = np.array([math.cos(th), math.sin(th)]); ay = np.array([-ax[1], ax[0]]); r = np.array(q.exterior.coords); u, v = r @ ax, r @ ay
    return ax, ay, (u.max() + u.min()) / 2, (v.max() + v.min()) / 2, u.max() - u.min(), v.max() - v.min()

def rise(t, W, L, o, du, dv):
    if t == 'hip': return np.clip(np.minimum(W / 2 - np.abs(dv), L / 2 - np.abs(du)), 0, None)
    return np.clip(W / 2 + abs(o) - np.abs(dv - o), 0, None)

def height(f, xy):
    "elevation of this roof at the points xy"
    if f['s'] == 0: return np.full(len(xy), f['ez'])
    A = np.array(f['ax']); B = np.array([-A[1], A[0]]); d = xy - np.array(f['c']); return f['ez'] + f['s'] * rise(f['t'], f['W'], f['L'], f['o'], d @ A, d @ B)

def lines(F, z, it=4):
    "robust z = a + b F for many shapes F (k x n) at once"
    keep = np.ones(F.shape, bool); a = b = None; q = min(F.shape[1] - 1, int(F.shape[1] * .7))
    for _ in range(it):
        n = keep.sum(1); mx = (F * keep).sum(1) / n; my = (z * keep).sum(1) / n; dx = (F - mx[:, None]) * keep; v = (dx * dx).sum(1); b = np.where(v > 1e-6, (dx * (z - my[:, None])).sum(1) / np.maximum(v, 1e-6), 0); a = my - b * mx
        r = np.abs(z - a[:, None] - b[:, None] * F); keep = r < np.maximum(.35, np.partition(r, q, axis=1)[:, q] * 1.6)[:, None]   # q: seven of ten points lie closer
        if (keep.sum(1) < 6).any(): break
    return a, b, r

def roof(q, p, base, look=False, hipcost=1.10):
    "best simple roof for one piece -> (f, total error)"
    n = len(p); z = p[:, 2]; med = float(np.median(z)); r = np.abs(z - med); cx, cz = q.centroid.x, q.centroid.y
    best = dict(t='flat', ez=med, rise=0.0, s=0.0, o=0.0, ax=[math.cos(base), math.sin(base)], c=[cx, cz], W=1.0, L=1.0, err=float(np.median(r)), n=n); bc = np.minimum(r, CAP).sum() * 1.02; bd = None
    for dth in (0, math.pi / 2):
        ax, ay, uc, vc, L, W = frame(q, base + dth)
        if W < 1.5 or L < 1.5: continue
        du, dv = p[:, :2] @ ax - uc, p[:, :2] @ ay - vc; T = [('gable', o * W) for o in OFFS] + ([('hip', 0.0)] if L >= W * .98 else [])
        F = np.stack([rise(t, W, L, o, du, dv) for t, o in T]); a, b, R = lines(F, z); C = np.minimum(R, CAP).sum(1)
        for i, (t, o) in enumerate(T):
            if not .12 < b[i] < 1.3: continue
            k = C[i] * (hipcost if t == 'hip' else 1.03 if o else 1.0) * (1.05 if abs(o) > .4 * W else 1.0)
            if k < bc: bc = k; best = dict(t=t, W=W, L=L, o=o, ez=float(a[i]), s=float(b[i]), rise=float(b[i]) * (W / 2 + abs(o)), ax=ax.tolist(), c=(ax * uc + ay * vc).tolist(), err=float(np.median(R[i])), n=n); bd = (du, dv)
    for st in (.05, .025) if best['t'] == 'gable' and abs(best['o']) < .45 * best['W'] else ():   # finer ridge position
        W, L = best['W'], best['L']; O = [best['o'] - st * W, best['o'] + st * W]; F = np.stack([rise('gable', W, L, o, *bd) for o in O]); a, b, R = lines(F, z); C = np.minimum(R, CAP).sum(1) * 1.03; i = int(C.argmin())
        if C[i] < bc and .12 < b[i] < 1.3: bc = C[i]; o = O[i]; best.update(o=o, ez=float(a[i]), s=float(b[i]), rise=float(b[i]) * (W / 2 + abs(o)), err=float(np.median(R[i])))
    if best['t'] == 'flat' and look and n > 40 and (tilted(p) or 0) > .2: bc *= 1.15   # small flat patches of this roof are tilted
    return best, float(bc)

def cuts(q, base, long=True, minarea=10):
    c = list(q.exterior.coords)[:-1]; n = len(c); sg = 1 if q.exterior.is_ccw else -1; out = []; seen = []
    def add(V, d):
        try: g = [x for x in split(q, LineString([V - d * 500, V + d * 500])).geoms if x.area > .5]
        except Exception: return
        if len(g) < 2: return
        if len(g) > 2:   # the long line cut several pieces: cut from the corner outwards only
            try: g = [x for x in split(q, LineString([V - d * .01, V + d * 500])).geoms if x.area > .5]
            except Exception: return
            if len(g) != 2: return
        if min(x.area for x in g) < minarea or min(x.buffer(-.9).area for x in g) <= 0: return
        k = tuple(sorted(round(x.area, 0) for x in g)) + (round(g[0].centroid.x, 0),)
        if k in seen: return
        seen.append(k); out.append([x.buffer(0) for x in g])
    for i in range(n):
        A, V, C = np.array(c[i - 1]), np.array(c[i]), np.array(c[(i + 1) % n]); d1, d2 = V - A, C - V; l1, l2 = np.hypot(*d1), np.hypot(*d2)
        if l1 < .25 or l2 < .25 or sg * (d1[0] * d2[1] - d1[1] * d2[0]) / (l1 * l2) > -.35: continue
        add(V, d1 / l1); add(V, d2 / l2)
    if long:
        ax, ay, uc, vc, L, W = frame(q, base)
        for (A, B, l, w, c0) in ((ax, ay, L, W, uc), (ay, ax, W, L, vc)):
            if l < 9 or l < w * .75: continue
            m = (vc if A is ax else uc); s = np.arange(-l / 2 + 2.6, l / 2 - 2.59, 1.0)
            for t in s[:: max(1, math.ceil(len(s) / 12))]: add(A * (c0 + t) + B * m, B)
    return out

def tilted(p, r=1.3, tries=50):
    if len(p) < 20: return None
    o = []
    for c in p[np.random.default_rng(2).choice(len(p), min(tries, len(p)), replace=False)]:
        k = p[np.hypot(p[:, 0] - c[0], p[:, 1] - c[1]) < r]
        if len(k) < 5: continue
        A = np.c_[k[:, :2] - c[:2], np.ones(len(k))]; s = np.linalg.lstsq(A, k[:, 2], rcond=None)[0]
        if np.abs(A @ s - k[:, 2]).max() < .25: o.append(math.hypot(s[0], s[1]))
    return float(np.median(o)) if len(o) >= 6 else None

class House:
    # pts: x, z, height of the returns to fit; every: all returns (to tell an open spot from one that hides under a tree); gnd(xy) -> ground elevation
    def __init__(s, poly, pts, every, gnd, top=11.0, wall=6.8, extra=.035, good=.10, depth=3, cap=420):
        s.poly, s.gnd, s.top, s.wall, s.extra, s.good, s.depth, s.cap = poly, gnd, top, wall, extra, good, depth, cap
        hag = pts[:, 2] - gnd(pts[:, :2]); s.p = p = pts[hag > OVER]; s.lowp = pts[(hag > .2) & (hag <= OVER)]; ha = every[:, 2] - gnd(every[:, :2]); s.over = every[ha > OVER][:, :2]
        s.memo = {}; s.fits = 0; s.base = main_angle(poly); s.core = poly.buffer(-.4)
        if len(p) >= 10: lo, hi = np.percentile(p[:, 2], [1, 99]); s.p = p[(p[:, 2] >= lo - .3) & (p[:, 2] <= hi + .3)]
        s.all = s.p
        if len(s.p) > 800: s.p = s.p[np.random.default_rng(1).choice(len(s.p), 800, replace=False)]   # plenty to find the shape, and three times faster
        s.N = len(s.p); s.dens = s.N / max(1, s.core.area)
    def ok(s, f, g0, g1): return f['ez'] - g1 >= 1.7 and f['ez'] + f['rise'] - g1 <= s.top and f['ez'] + f['rise'] - g0 <= s.top + 2.5 and f['ez'] - g1 <= s.wall and f['s'] <= 1.25
    def one(s, q):
        k = (round(q.area, 1), round(q.centroid.x, 1), round(q.centroid.y, 1))
        if k in s.memo: return s.memo[k]
        r = None; p = s.p; w = p[contains_xy(q, p[:, 0], p[:, 1])]; want = q.intersection(s.core).area * s.dens; g = s.gnd(np.array(q.exterior.coords)); g0, g1 = float(g.min()), float(g.max())
        if len(w) >= max(10, .3 * want):
            s.fits += 1; f, c = roof(q, w, s.base, q is s.poly or len(w) > 60); n = len(w)
            odd = max(0, .85 - q.area / q.minimum_rotated_rectangle.area) * .5 + max(0, 1.9 - (f['ez'] - g1)) * .06   # one roof over an L shape, or eaves close to the ground, are possible but rare
            good = s.ok(f, g0, g1); r = dict(q=q, f=f, cost=c + (odd + (0 if good else .5)) * n, n=n, raw=c, g0=g0, g1=g1, ok=good)
        elif want >= 18 and contains_xy(q, s.over[:, 0], s.over[:, 1]).sum() < .4 * want:   # open to the sky
            d = s.lowp[contains_xy(q, s.lowp[:, 0], s.lowp[:, 1])]; f = dict(t='none', ez=g1, s=0.0, o=0.0, rise=0.0, ax=[1, 0], c=[0, 0], W=1.0, L=1.0, err=0.0)
            if len(d) >= .4 * want: m = float(np.median(d[:, 2])); e = float(np.median(np.abs(d[:, 2] - m))); f.update(t='deck', ez=m, err=e) if e < .2 else None
            c = len(w) * CAP * .5 + .04 * want; r = dict(q=q, f=f, cost=c, n=len(w), raw=c, g0=g0, g1=g1, ok=True)
        s.memo[k] = r; return r
    def best(s, q, d):   # -> (total, [pieces])
        me = s.one(q)
        if me is None: return None
        top = (me['cost'], [me])
        if d == 0 or me['f']['t'] in ('none', 'deck') or me['cost'] < max(s.good * me['n'], s.extra * s.N) or s.fits > s.cap: return top
        C = []
        for g in cuts(q, s.base, long=me['cost'] > .2 * me['n']):
            w = [s.one(x) for x in g]
            if None in w: continue
            C.append((sum(x['raw'] for x in w), g))
        C.sort(key=lambda t: t[0])
        for t, g in C[:(8 if d == s.depth else 4) if me['cost'] > .3 * me['n'] else (5 if d == s.depth else 3)]:   # look further only where a first cut is promising
            r = [s.best(x, d - 1) for x in g]
            if None in r: continue
            tot = sum(x[0] for x in r) + s.extra * s.N * (len(g) - 1)
            if tot < top[0]: top = (tot, [y for x in r for y in x[1]])
        return top
    def parts(s):
        if s.N < 10: return []
        r = s.best(s.poly, s.depth); W = r[1] if r else []
        if sum(x['f']['t'] not in ('none', 'deck') for x in W) == 0: return []
        return s.tidy(W)
    def err(s, x, f): w = s.p[contains_xy(x['q'], s.p[:, 0], s.p[:, 1])]; return float(np.minimum(np.abs(w[:, 2] - height(f, w[:, :2])), CAP).sum())
    def tidy(s, W):
        "real houses are regular: ridge in the middle, equal eaves and slopes on neighbouring wings, wherever the laser points allow it"
        R = [x for x in W if x['f']['t'] in ('gable', 'hip')]
        for x in R:
            f = x['f']
            if f['t'] == 'gable' and 0 < abs(f['o']) < .12 * f['W']:
                w = s.p[contains_xy(x['q'], s.p[:, 0], s.p[:, 1])]; A = np.array(f['ax']); B = np.array([-A[1], A[0]]); d = w[:, :2] - np.array(f['c']); a, b, r = lines(rise('gable', f['W'], f['L'], 0, d @ A, d @ B)[None], w[:, 2])
                if .12 < b[0] < 1.3 and np.minimum(r[0], CAP).mean() < s.err(x, f) / len(w) + .025: f.update(o=0.0, ez=float(a[0]), s=float(b[0]), rise=float(b[0]) * f['W'] / 2)
        for i, x in enumerate(R):
            for y in R[:i]:
                f, g = x['f'], y['f']
                if abs(f['ez'] - g['ez']) < .3 and x['q'].distance(y['q']) < .1:
                    e = (f['ez'] * x['n'] + g['ez'] * y['n']) / (x['n'] + y['n']); F, G = dict(f, ez=e), dict(g, ez=e)
                    if s.err(x, F) + s.err(y, G) < s.err(x, f) + s.err(y, g) + .03 * (x['n'] + y['n']): f['ez'] = g['ez'] = e
        return W

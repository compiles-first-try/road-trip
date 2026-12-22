"""Joins neighbouring roof pieces that are really one roof, and brings the two halves of a roof to the same ridge height. Works on the finished tiles, needs no laser points.
Two pieces become one when a single gable (or flat roof) follows both within 10 cm on average and 30 cm at 19 of 20 places.
usage: tidy_wings.py TILES    (changes TILES in place; run after join_wings.py)"""
import json, sys, os, glob, math, collections, numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import shapely
from shapely.geometry import Polygon
from roof_split import frame, height, rise
st = collections.Counter()

def surf(w):
    q = Polygon(w[5]); ax, ay, uc, vc, L, W = frame(q, w[1]); return q, dict(t=w[0], ez=w[4], s=0.0 if w[0] == 'flat' else w[3], o=w[2], W=W, L=L, ax=ax.tolist(), c=(ax * uc + ay * vc).tolist())
def grid(q, d=.6):
    x0, y0, x1, y1 = q.bounds; X, Y = np.meshgrid(np.arange(x0 + d / 2, x1, d), np.arange(y0 + d / 2, y1, d)); p = np.c_[X.ravel(), Y.ravel()]; return p[shapely.contains_xy(q, p[:, 0], p[:, 1])]
def turn(a, b): return (a - b + math.pi / 2) % math.pi - math.pi / 2   # difference of two ridge directions
def clean(r):   # drop points on straight lines
    o = []; n = len(r)
    for i in range(n):
        a, b, c = np.array(o[-1] if o else r[i - 1]), np.array(r[i]), np.array(r[(i + 1) % n]); u, v = b - a, c - b
        if np.hypot(*u) < .02 or abs(u[0] * v[1] - u[1] * v[0]) < .02 * (np.hypot(*u) + np.hypot(*v)) and u @ v > 0: continue
        o.append([round(float(b[0]), 2), round(float(b[1]), 2)])
    return o
def touch(p, q): return p.buffer(.03).intersection(q.buffer(.03)).length / 2
def join(a, b):
    if a[0] != b[0] or a[0] not in ('gable', 'flat') or (a[0] == 'gable' and abs(turn(a[1], b[1])) > math.radians(3.5)): return None
    p, q = Polygon(a[5]), Polygon(b[5])
    if touch(p, q) < 2: return None
    U = p.buffer(.03, join_style='mitre').union(q.buffer(.03, join_style='mitre')).buffer(-.03, join_style='mitre')   # closes hairline gaps between the two
    if U.geom_type != 'Polygon' or len(U.interiors): return None
    ring = clean([list(c) for c in U.simplify(.04).exterior.coords[:-1]])
    if len(ring) < 3 or abs(Polygon(ring).area - p.area - q.area) > .5: return None
    A, B = p.area, q.area
    if a[0] == 'flat': return ['flat', a[1] if A > B else b[1], 0, 0, round((a[4] * A + b[4] * B) / (A + B), 2), ring] if abs(a[4] - b[4]) < .25 else None
    if U.area < .84 * U.minimum_rotated_rectangle.area: return None
    th = b[1] + turn(a[1], b[1]) * A / (A + B); fa, fb = surf(a)[1], surf(b)[1]; P = np.r_[grid(p), grid(q)]; z = np.r_[height(fa, grid(p)), height(fb, grid(q))]
    if len(P) < 12: return None
    ax, ay, uc, vc, L, W = frame(Polygon(ring), th); du, dv = P @ ax - uc, P @ ay - vc
    mid = lambda f, sg: float(np.array(f['c']) @ ay - vc) + f['o'] * sg; o0 = (mid(fa, 1 if math.cos(a[1] - th) > 0 else -1) * A + mid(fb, 1 if math.cos(b[1] - th) > 0 else -1) * B) / (A + B); best = None
    for o in {round(max(-W / 2, min(W / 2, o0 + d)), 2) for d in (-.4, -.2, 0, .2, .4)} | {0.0}:
        F = rise('gable', W, L, o, du, dv); s, e = np.polyfit(F, z, 1) if F.std() > .05 else (0, 0); r = np.abs(s * F + e - z)
        if .1 < s < 1.3 and (best is None or r.mean() < best[0] - (.01 if o else -.02)): best = (r.mean(), np.percentile(r, 95), o, s, e)
    if best is None or best[0] > .10 or best[1] > .30: return None
    return ['gable', round(th, 4), round(best[2], 2), round(float(best[3]), 3), round(float(best[4]), 2), ring]
def ridge(a, b):   # two halves that meet along the ridge: same height there
    if a[0] != 'gable' or b[0] != 'gable' or abs(turn(a[1], b[1])) > math.radians(6): return False
    p, q = Polygon(a[5]), Polygon(b[5]); g = p.buffer(.03).intersection(q.buffer(.03))
    if g.length / 2 < 2: return False
    c = np.array(g.minimum_rotated_rectangle.exterior.coords) if g.geom_type == 'Polygon' else None
    if c is None: return False
    e = np.diff(c, axis=0); k = int(np.hypot(e[:, 0], e[:, 1]).argmax()); d = math.atan2(e[k][1], e[k][0])
    if abs(turn(d, a[1])) > math.radians(8): return False
    m = np.array([(c[0] + c[2]) / 2]); fa, fb = surf(a)[1], surf(b)[1]; ha, hb = float(height(fa, m)[0]), float(height(fb, m)[0]); ra, rb = fa['W'] / 2 + abs(fa['o']), fb['W'] / 2 + abs(fb['o'])
    if ha < a[4] + a[3] * ra - .2 or hb < b[4] + b[3] * rb - .2 or not .015 < abs(ha - hb) < .45: return False
    t = (ha * p.area + hb * q.area) / (p.area + q.area); sa, sb = (a[3] * ra + t - ha) / ra, (b[3] * rb + t - hb) / rb
    if min(sa, sb) < .08 or max(sa, sb) > 1.35: return False
    a[3], b[3] = round(sa, 3), round(sb, 3); return True
for f in sorted(glob.glob(sys.argv[1] + '/*.json')):
    d = json.load(open(f))
    for t in d.values():
        for b in t.get('b', []):
            W = b.get('w')
            if not W or len(W) < 2 or any(len(w) < 6 for w in W): continue
            n0 = len(W); go = True
            while go:
                go = False
                for i in range(len(W)):
                    for j in range(i):
                        m = join(W[i], W[j])
                        if m: W[j] = m; W.pop(i); st['joined ' + m[0]] += 1; go = True; break
                    if go: break
            for i in range(len(W)):
                for j in range(i): st['ridge made level'] += ridge(W[i], W[j])
            if len(W) == 1 and W[0][0] not in ('deck', 'none'): b['w'] = [W[0][:5]] if abs(Polygon(W[0][5]).area - Polygon(b['p']).area) < 1 else W
            st['houses changed'] += len(W) != n0; st['parts before'] += n0; st['parts after'] += len(W)
    json.dump(d, open(f, 'w'), separators=(',', ':'))
for k, v in sorted(st.items()): print(k, v)

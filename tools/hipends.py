"""A part that slopes away from the end of a gable is often the hipped end of that roof: its slope is cut off by the two long slopes of the gable, so no wedge of wall stands up at the sides. Marks those parts, where the laser points agree, with the number of the gable they belong to (7th value of the wing entry).
usage: hipends.py TILES LASERFOLDER [try]    (changes TILES in place, run after tidy_wings.py; try = only print)"""
import json, sys, os, glob, math, collections, numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from shapely import contains_xy
from shapely.geometry import Polygon
from roof_split import frame, CAP
T, S = sys.argv[1:3]; dry = len(sys.argv) > 3; st = collections.Counter(); P = np.concatenate([np.load(f)['p'][:, 1:4] for f in sorted(glob.glob(S + '/pts_*.npz'))]).astype(float); P = P[np.argsort(P[:, 0], kind='stable')]; log = []
def pts(q):
    x0, y0, x1, y1 = q.bounds; i, j = np.searchsorted(P[:, 0], [x0, x1]); p = P[i:j]; p = p[(p[:, 1] >= y0) & (p[:, 1] <= y1)]; return p[contains_xy(q, p[:, 0], p[:, 1])]
def span(r, a): u, v = r @ [math.cos(a), math.sin(a)], r @ [-math.sin(a), math.cos(a)]; return u.min(), u.max(), v.min(), v.max()
def plane(w, r, xy):   # elevation of a gable's slopes, also past its own outline
    _, _, v0, v1 = span(r, w[1]); o = w[2]; return w[4] + w[3] * ((v1 - v0) / 2 + abs(o) - np.abs(xy @ [-math.sin(w[1]), math.cos(w[1])] - (v0 + v1) / 2 - o))
for f in sorted(glob.glob(T + '/*.json')):
    d = json.load(open(f)); ch = False
    for t in d.values():
        for b in t.get('b', []):
            W = b.get('w')
            if not W or not b['c'].startswith('house') or len(W) < 2 or any(len(w) < 6 for w in W): continue
            for k, e in enumerate(W):
                if e[0] != 'gable': continue
                del e[6:]; r = np.array(e[5]); best = None
                for j, m in enumerate(W):
                    if j == k or m[0] != 'gable' or abs(math.cos(e[1] - m[1])) > .2: continue
                    q = np.array(m[5]); u0, u1, v0, v1 = span(q, m[1]); a0, a1, b0, b1 = span(r, m[1]); w = v1 - v0; side = -1 if abs(a1 - u0) < .6 else 1 if abs(a0 - u1) < .6 else 0
                    if not side or w < 4 or Polygon(q).area < 15 or min(v1, b1) - max(v0, b0) < .7 * min(w, b1 - b0): continue
                    lo, hi = span(r, e[1])[2:]; mid = (lo + hi) / 2 + e[2]; c = r.mean(0) @ [math.cos(e[1]), math.sin(e[1])]; top = np.array([c * math.cos(e[1]) - mid * math.sin(e[1]), c * math.sin(e[1]) + mid * math.cos(e[1])]) @ [math.cos(m[1]), math.sin(m[1])]
                    if (top - (a0 + a1) / 2) * -side < .3 * (a1 - a0): continue   # not falling away from the gable
                    p = pts(Polygon(r))
                    if len(p) < 12: continue
                    own, cut = plane(e, r, p[:, :2]), np.minimum(plane(e, r, p[:, :2]), np.maximum(plane(m, q, p[:, :2]), e[4])); act = float((cut < own - .15).mean())
                    A, B = (float(np.minimum(np.abs(p[:, 2] - z), CAP).mean()) for z in (own, cut)); st['ends that slope away'] += 1
                    if act < .04: st['cut would change nothing'] += 1; continue
                    log.append((A - B, A, B, act, Polygon(r).area, [round(float(x)) for x in np.mean(b['p'], axis=0)]))
                    if best is None or B < best[0]: best = (B, A, j)
                if best and best[0] < best[1] + .01: st['marked'] += 1; ch = True; e.append(best[2])
                elif best: st['stays'] += 1
            for e in W:
                if len(e) > 6 and len(W[e[6]]) > 6: e.pop(); st['unmarked, its gable is an end too'] += 1
    if ch and not dry: json.dump(d, open(f, 'w'), separators=(',', ':'))
print(dict(st)); G = np.array([l[:5] for l in log]); print('error of those ends: plain %.3f m, cut %.3f m; cut better on %d of %d' % (G[:, 1].mean(), G[:, 2].mean(), (G[:, 0] > 0).sum(), len(G)))
if dry: log.sort(key=lambda l: -l[0]); print(*[tuple(round(x, 2) if isinstance(x, float) else x for x in l) for l in log[:6] + log[len(log) // 2:len(log) // 2 + 6] + log[-6:]], sep='\n')

"""Second, better fit of the East Hampton roofs: every wing its own roof, walk-out sides and open decks handled. Reads the same laser points as refit23.py.
usage: refit_wings.py K N OUT.json LASERFOLDER [IDS.json]    (LASERFOLDER: newb.json, g2_23.npy, pts_*.npz, fits/fit_*.json = the roofs in use now)
OUT[id] = {w: wings for the tiles, h: height, old: mean error now, new: mean error after (metres, laser points against roof), use: 1 = clearly better}"""
import json, sys, math, os, glob, time, numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from shapely.geometry import Polygon
from shapely import contains_xy
from roof_split import House, height, frame, CAP
K, N, OUT, S = int(sys.argv[1]), int(sys.argv[2]), sys.argv[3], sys.argv[4]; only = set(json.load(open(sys.argv[5]))) if len(sys.argv) > 5 else None
nb = json.load(open(S + '/newb.json')); G2 = np.load(S + '/g2_23.npy', mmap_mode='r'); OLD = {}
for f in sorted(glob.glob(S + '/fits/fit_[0-3].json')) + [S + '/fits/fit_smooth.json']: OLD.update({int(k): v for k, v in json.load(open(f)).items()})
def ground(xy):
    i = np.clip((xy[:, 0] + 8100) / 2, 0, 7198.99); j = np.clip((xy[:, 1] + 6300) / 2, 0, 7198.99); a, b = i.astype(int), j.astype(int); u, v = i - a, j - b
    return (G2[b, a] * (1 - u) + G2[b, a + 1] * u) * (1 - v) + (G2[b + 1, a] * (1 - u) + G2[b + 1, a + 1] * u) * v
P = []
for f in sorted(glob.glob(S + '/pts_*.npz')): a = np.load(f)['p']; P.append(a[a[:, 0].astype(int) % N == K])
P = np.concatenate(P); P = P[np.argsort(P[:, 0], kind='stable')]; ids, st = np.unique(P[:, 0].astype(int), return_index=True); en = np.r_[st[1:], len(P)]; out = {}; t0 = time.time()
def asf(w, poly):   # a tile entry -> f of roof_split
    q = Polygon(w[5]) if len(w) > 5 else poly; ax, ay, uc, vc, L, W = frame(q, w[1]); return q, dict(t=w[0], ez=w[4], s=w[3] if w[0] != 'flat' else 0.0, o=w[2], W=W, L=L, ax=ax.tolist(), c=(ax * uc + ay * vc).tolist())
def score(ws, poly, p):   # mean error of the finished tile entries over the points that are roof
    z = np.full(len(p), np.nan)
    for w in ws:
        if w[0] in ('deck', 'none'): continue
        q, f = asf(w, poly); m = contains_xy(q.buffer(.02), p[:, 0], p[:, 1]) & np.isnan(z); z[m] = height(f, p[m][:, :2])
    e = np.abs(p[:, 2] - z); return float(np.minimum(np.where(np.isnan(e), CAP, e), CAP).mean())
for i, a, b in zip(ids, st, en):
    i = int(i)
    if only and i not in only: continue
    poly = Polygon(nb[i]); poly = poly if poly.is_valid else poly.buffer(0)
    if poly.geom_type != 'Polygon' or not 45 <= poly.area < 1500: continue
    q = P[a:b]; al = q[:, 1:4].astype(float); one = al[q[:, 4] == 1]; gmax = float(ground(np.array(nb[i])).max()); A = poly.area; best = None
    for src, p in (('one', one), ('all', al), ('low', al[al[:, 2] < gmax + 11.5])):
        if len(p) < 12: continue
        H = House(poly, p, al, ground, *((11.0, 6.8) if A < 450 else (20, 14))); w = H.parts()
        if w and all(x['ok'] for x in w): best = (src, H, w); break
        if w and best is None and sum(x['q'].area for x in w if x['ok']) > .75 * A: best = (src, H, w)   # one wing hides under a tree: keep the others and give it a likely roof
    if best is None: out[i] = dict(bad=1); continue
    src, H, w = best; good = [x for x in w if x['ok'] and x['f']['t'] not in ('deck', 'none')]
    if not good: out[i] = dict(bad=1); continue
    big = max(good, key=lambda x: x['q'].area); W = []; n = len(w)
    for x in w:
        f = x['f']; ring = [[round(u, 2), round(v, 2)] for u, v in list(x['q'].exterior.coords)[:-1]]
        if not x['ok']: f = dict(f, t='gable', ez=x['g1'] + 2.6, s=big['f']['s'] or .5, o=0.0, ax=(lambda r: [math.cos(r), math.sin(r)])(H.base if frame(x['q'], H.base)[4] >= frame(x['q'], H.base)[5] else H.base + math.pi / 2)); f['rise'] = f['s'] * min(frame(x['q'], H.base)[4:]) / 2; x['f'] = f
        ez = f['ez'] if f['t'] in ('deck', 'none') else max(f['ez'], x['g1'] + 2.0)
        W.append([f['t'], round(math.atan2(f['ax'][1], f['ax'][0]), 4), round(f['o'], 2), round(f['s'], 3), round(ez, 2)] + ([ring] if n > 1 else []))
    g0 = float(ground(np.array(nb[i])).min()); r = dict(w=W, h=round(max(x['f']['ez'] + x['f']['rise'] for x in good) - g0, 1), src=src, new=round(score(W, poly, H.all), 3), hid=sum(not x['ok'] for x in w)); o = OLD.get(i)
    if o and 'w' in o: r['old'] = round(score(o['w'], poly, H.all), 3); r['no'] = len(o['w'])
    r['use'] = int('old' not in r or r['new'] + .035 * sum(x[0] not in ('none', 'deck') for x in W) < r['old'] + .035 * r['no'] - .005); out[i] = r
    if len(out) % 100 == 0: json.dump(out, open(OUT, 'w')); print(K, len(out), i, len(ids), round(time.time() - t0), 's', flush=True)
json.dump(out, open(OUT, 'w')); print(K, 'done', len(out), round(time.time() - t0), 's')

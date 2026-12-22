"""Puts the results of refit_wings.py into the tiles. usage: join_wings.py TILES_IN TILES_OUT LASERFOLDER RESULT.json...
A flat piece less than 2.25 m above the highest ground of its house is a deck, not a roof."""
import json, sys, os, glob, collections, numpy as np
from shapely.geometry import Polygon
IN, OUT, S = sys.argv[1:4]; nb = json.load(open(S + '/newb.json')); G2 = np.load(S + '/g2_23.npy', mmap_mode='r'); R = {}; st = collections.Counter()
for f in sys.argv[4:]: R.update({int(k): v for k, v in json.load(open(f)).items()})
def ground(p):
    p = np.array(p); i = np.clip((p[:, 0] + 8100) / 2, 0, 7198.99); j = np.clip((p[:, 1] + 6300) / 2, 0, 7198.99); a, b = i.astype(int), j.astype(int); u, v = i - a, j - b
    return (G2[b, a] * (1 - u) + G2[b, a + 1] * u) * (1 - v) + (G2[b + 1, a] * (1 - u) + G2[b + 1, a + 1] * u) * v
key = lambda p: (len(p), round(p[0][0], 1), round(p[0][1], 1), round(p[len(p) // 2][0], 1)); I = {key(p): i for i, p in enumerate(nb)}
os.makedirs(OUT, exist_ok=True)
for f in sorted(glob.glob(IN + '/*.json')):
    d = json.load(open(f))
    for t in d.values():
        for b in t.get('b', []):
            i = I.get(key(b['p'])); r = R.get(i)
            if i is None: st['outline not found'] += 1; continue
            if r is None: continue
            if 'bad' in r: st['no fit, unchanged'] += 1; continue
            if not r['use']: st['old roof kept'] += 1; continue
            G = float(ground(b['p']).max()); W = []
            for w in r['w']:
                w = list(w)
                if w[0] == 'flat' and len(w) > 5 and Polygon(w[5]).area < 70 and w[4] - G < 2.25: w[0] = 'deck'; w[1:4] = [0, 0, 0]
                W.append(w)
            n = sum(w[0] not in ('deck', 'none') for w in W)
            if n == 0: st['only a deck?'] += 1; continue
            st['new roof'] += 1; st[f"wings {len([w for w in b.get('w', []) if w])} -> {n}"] += 1; st['decks'] += sum(w[0] == 'deck' for w in W); st['open spots'] += sum(w[0] == 'none' for w in W); b['w'] = W; b['h'] = r['h']
    json.dump(d, open(os.path.join(OUT, os.path.basename(f)), 'w'), separators=(',', ':'))
for k, v in sorted(st.items()): print(k, v)

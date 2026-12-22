"""Houses the laser could not see: hidden under trees, or built after the flight (spring 2016). The town's public building record says how much living area they have;
living area / footprint tells one storey from two. Writes only the wall height wh (2.7 or 5.3 m) into the tiles and lets the game draw a likely roof.
usage: storeys.py TILES M.JSON    (m.json: outline, year built, living area of each matched house; changes TILES in place)"""
import json, sys, glob, collections
T, M = sys.argv[1], json.load(open(sys.argv[2])); st = collections.Counter(); key = lambda p: (len(p), round(p[0][0], 1), round(p[0][1], 1), round(p[len(p) // 2][0], 1)); R = {key(m['p']): m for m in M}
for f in glob.glob(T + '/*.json'):
    d = json.load(open(f))
    for t in d.values():
        for b in t.get('b', []):
            m = R.get(key(b['p']))
            if not m or not m['liv'] or not b['c'].startswith('house'): continue
            y = m['ayb'] or 0; new = y >= 2016; w = b.get('w'); flat = bool(w) and all(x[0] in ('flat', 'deck', 'none') for x in w) and m['A'] > 70
            if w and not new and not flat: continue
            r = m['liv'] / m['A']; two = r > 1.25 or (r > 1.02 and y >= 1980)
            if flat and not new and w[0][4] > -1e9 and not two: continue   # one storey under a flat roof: leave it
            b.pop('w', None); b['wh'] = 5.3 if two else 2.7; b['h'] = 8.4 if two else 5.6; st[('built after the flight' if new else 'flat' if flat else 'not measured') + (': two storeys' if two else ': one storey')] += 1
    json.dump(d, open(f, 'w'), separators=(',', ':'))
for k, v in sorted(st.items()): print(k, v)

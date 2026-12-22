import json,glob
from shapely.geometry import Polygon,LineString
from shapely import STRtree
for G in ['/home/user/game/data/']:
    m=json.load(open(G+'meta.json')); B=[Polygon(b['p']).buffer(0) for f in glob.glob(G+'tiles/*.json') for t in json.load(open(f)).values() for b in t['b']]; t=STRtree(B); n=0
    for e in m['edges']:
        l=LineString(e['p']); d=[l.distance(B[i]) for i in t.query(l,predicate='dwithin',distance=e['w']/2+.2)]; d=[x for x in d if x>.6]
        if d:
            w=max(3.2 if e['c'] in('service','track','unknown') else 5, round(2*(min(d)-.2),1))
            if w<e['w']: e['w']=w; n+=1
    json.dump(m,open(G+'meta.json','w'),separators=(',',':')); print('narrowed',n)

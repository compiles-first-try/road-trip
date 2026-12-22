"""Building footprints from the 2023 state lidar/imagery layers, plus paved ground. usage: bld23.py OUT.json"""
import sys,json,collections,numpy as np,shapely,glob
sys.path.insert(0,'/home/user/scripts')
from acc import polys,S
from shapely import STRtree
from shapely.geometry import Polygon
B=(-7650,-5950,5990,7430)
def ok(p): c=p.centroid; return B[0]<c.x<B[2] and B[1]<c.y<B[3]
def big(p): return max(shapely.get_parts(p),key=lambda g:g.area) if p.geom_type!='Polygon' else p
def tidy(p):
    p=Polygon(big(p).exterior); q=p.simplify(.35); q=big(q) if q.is_valid else p; return q
by=collections.defaultdict(list)
for f in json.load(open(S+'imperv.json')): by[f['attributes']['CateTitle']].append(f)
lid=[tidy(p) for p in polys(json.load(open(S+'bld.json'))) if ok(p) and p.area>8]
eco=[tidy(p) for p in polys(by['building']) if ok(p) and p.area>8]
print('vertices per building: lidar',np.median([len(p.exterior.coords) for p in lid]),'imagery',np.median([len(p.exterior.coords) for p in eco]))
def rect(p): return p.area/p.minimum_rotated_rectangle.area
print('rectangularity',np.median([rect(p) for p in lid]),np.median([rect(p) for p in eco]))
t=STRtree(lid); add=[p for p in eco if p.area>9 and not any(p.intersection(lid[i]).area>.15*p.area for i in t.query(p))]
al=lid+add; print('lidar',len(lid),'imagery only',len(add)); json.dump([[[round(x,2),round(z,2)] for x,z in p.exterior.coords[:-1]] for p in al],open(sys.argv[1],'w'))

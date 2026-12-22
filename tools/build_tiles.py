# Build Road Rage map data: projected local meters, global routing graph, streamable tiles.
import json, math, random, os, sys, collections
import pyarrow.parquet as pq
from shapely import wkb
from shapely.geometry import Polygon, MultiPolygon, LineString, Point
from shapely.strtree import STRtree

D = sys.argv[1]; OUT = sys.argv[2]
LON0, LAT0 = -72.50, 41.58
KX = math.cos(math.radians(LAT0)) * 111320.0; KZ = 110540.0
def P(lon, lat): return (round((lon-LON0)*KX, 1), round(-(lat-LAT0)*KZ, 1))
TILE = 300
os.makedirs(OUT+'/tiles', exist_ok=True)

DRIVE = {'motorway':12,'trunk':11,'primary':10,'secondary':9,'tertiary':8,'residential':7,'unclassified':6.5,'unknown':6,'service':4.5,'track':4}
# ---------- roads & graph ----------
seg = pq.read_table(D+'/segments.parquet').to_pandas()
nodes = {}; node_xy = []
def nid(key, xy):
    if key not in nodes:
        nodes[key] = len(node_xy); node_xy.append(xy)
    return nodes[key]
edges = []
def cut(coords, a, b):
    # sub-polyline between fractions a..b of length
    L = [0.0]
    for i in range(1, len(coords)):
        L.append(L[-1] + math.dist(coords[i-1], coords[i]))
    T = L[-1] or 1.0
    A, B = a*T, b*T; out = []
    def at(d):
        for i in range(1, len(coords)):
            if L[i] >= d:
                s = L[i]-L[i-1] or 1; t = (d-L[i-1])/s
                return (round(coords[i-1][0]+(coords[i][0]-coords[i-1][0])*t,1), round(coords[i-1][1]+(coords[i][1]-coords[i-1][1])*t,1))
        return coords[-1]
    out.append(at(A))
    for i in range(len(coords)):
        if A < L[i] < B: out.append(coords[i])
    out.append(at(B))
    return out
for _, r in seg.iterrows():
    cls = r['class']
    if r['subtype'] != 'road' or cls not in DRIVE: continue
    g = wkb.loads(r['geometry'])
    if g.geom_type != 'LineString': continue
    coords = [P(x, y) for x, y in g.coords]
    name = r['names']['primary'] if r['names'] is not None else None
    ref = None
    if r['routes'] is not None and len(r['routes']):
        refs = sorted(set(str(x['ref']) for x in r['routes'] if x['ref']))
        if refs: ref = 'Rt ' + '/'.join(refs)
    sl = None
    if r['speed_limits'] is not None and len(r['speed_limits']):
        ms = r['speed_limits'][0].get('max_speed')
        if ms: sl = ms['value']
    oneway = False
    if r['access_restrictions'] is not None:
        for ar in r['access_restrictions']:
            w = ar.get('when') or {}
            if ar.get('access_type') == 'denied' and w.get('heading') == 'backward': oneway = True
    cons = sorted([(c['at'], c['connector_id']) for c in (r['connectors'] if r['connectors'] is not None else [])])
    if not cons or cons[0][0] > 0: cons = [(0.0, 'S'+r['id'])] + cons
    if cons[-1][0] < 1: cons = cons + [(1.0, 'E'+r['id'])]
    for (a, ca), (b, cb) in zip(cons, cons[1:]):
        if b - a <= 1e-6: continue
        pts = cut(coords, a, b)
        n1 = nid(ca, pts[0]); n2 = nid(cb, pts[-1])
        if n1 == n2 and len(pts) < 3: continue
        ln = sum(math.dist(pts[i-1], pts[i]) for i in range(1, len(pts)))
        edges.append(dict(a=n1, b=n2, c=cls, w=DRIVE[cls], n=name, r=ref, s=sl, o=oneway, l=round(ln,1), p=pts))
# snap node positions to edge endpoints (already) ; done
print('nodes', len(node_xy), 'edges', len(edges))

# ---------- places / specials ----------
pl = pq.read_table(D+'/place.parquet').to_pandas()
PARODY = {"CVS":"CSV","Shell":"Shelf","Citgo":"Citgoo","Valero":"Valer-O","Food Bag":"Food Bag-O-Gas","Xtramart":"Xtra-Fart Mart",
 "Gulf":"Gulp","McDonald's":"McDoodle's","Dunkin'":"Dunkin' Donuts... Not","Subway":"Subwhey","Walgreens":"Wallgreenz",
 "Rite Aid":"Wrong Aid","Stop & Shop":"Stop & Plop","Shaw's":"Shaw-Nuff","Atlantis Fresh Market":"Atlantis Flush Market","Osco":"Osco-Go"}
def kind_of(bc, name):
    n = (name or '').lower()
    if 'cvs' in n: return 'csv'
    if bc in ('gas_station','fueling_station') or 'gulf' in n or 'xtramart' in n: return 'gas'
    if bc in ('pharmacy_and_drug_store','convenience_store'): return 'store'
    if bc in ('fast_food_restaurant','coffee_shop','cafe','restaurant','casual_eatery'): return 'food'
    if bc == 'food_and_beverage_store' and any(k in n for k in ['shop','shaw','market']): return 'store'
    return None
GENERIC = {'gas':'Gas Station','store':'Corner Store','food':'Diner','csv':'CSV'}
def parody(name, kind):
    for k, v in PARODY.items():
        if k.lower() in (name or '').lower(): return v
    if kind == 'food':
        n = (name or '').lower()
        if 'pizza' in n: return 'Pizza Joint'
        if 'coffee' in n or 'cafe' in n: return 'Coffee Spot'
        if 'bakery' in n or 'donut' in n: return 'Bakery'
        if 'taco' in n: return 'Taco Shack'
        return 'Diner'
    return GENERIC[kind]
specials = []
for _, r in pl.iterrows():
    bc = r['basic_category'] if isinstance(r['basic_category'], str) else ''
    name = r['names']['primary'] if r['names'] is not None else None
    k = kind_of(bc, name)
    if not k or r['confidence'] < 0.5: continue
    g = wkb.loads(r['geometry']); x, z = P(g.x, g.y)
    if any(math.dist((x,z),(s['x'],s['z'])) < 15 and s['k']==k for s in specials): continue
    specials.append(dict(k=k, x=x, z=z, name=parody(name, k)))
print('specials', collections.Counter(s['k'] for s in specials))

# ---------- buildings ----------
bl = pq.read_table(D+'/building.parquet').to_pandas()
bpolys = []; binfo = []
for _, r in bl.iterrows():
    g = wkb.loads(r['geometry'])
    if g.geom_type == 'MultiPolygon': g = max(g.geoms, key=lambda q: q.area)
    if g.geom_type != 'Polygon': continue
    pts = [P(x, y) for x, y in g.exterior.coords]
    poly = Polygon(pts)
    if not poly.is_valid: poly = poly.buffer(0)
    if poly.geom_type != 'Polygon' or poly.area < 8: continue
    poly = poly.simplify(0.6, preserve_topology=True)
    if poly.geom_type != 'Polygon': continue
    area = poly.area
    h = r['height'] if r['height'] == r['height'] and r['height'] else None
    if h is None and r['num_floors'] == r['num_floors'] and r['num_floors']: h = r['num_floors']*3.2
    sub = r['subtype'] if isinstance(r['subtype'], str) else None
    cl = r['class'] if isinstance(r['class'], str) else None
    if h is None:
        h = 3.0 if sub == 'outbuilding' or cl in ('shed','garage') else (6.5 if (sub=='residential' or area<400) else 8.0)
    house = (sub in ('residential', None) and cl not in ('apartments','commercial','retail','industrial','school') and area < 450) or sub == 'outbuilding'
    if sub == 'outbuilding' or cl in ('shed','garage','greenhouse','roof') or area < 45: cat = 'shed'
    elif house: cat = 'house_s' if area < 130 else ('house_m' if area < 230 else 'house_l')
    else: cat = 'bld_s' if h < 8 else ('bld_m' if h < 14 else ('bld_t' if h < 24 else 'bld_vt'))
    bpolys.append(poly); binfo.append(dict(cat=cat, h=round(float(h),1)))
print('buildings', len(bpolys), collections.Counter(b['cat'] for b in binfo))
tree = STRtree(bpolys)
# attach specials to nearest building (within 45m)
for s in specials:
    pt = Point(s['x'], s['z'])
    i = tree.nearest(pt)
    if i is not None and bpolys[i].distance(pt) < 45:
        s['b'] = int(i); binfo[i]['sp'] = len(specials)  # placeholder
        c = bpolys[i].centroid; s['bx'], s['bz'] = round(c.x,1), round(c.y,1)
seenb=set(); keep=[]
for s in specials:
    if 'b' in s:
        if s['b'] in seenb: continue
        seenb.add(s['b'])
    keep.append(s)
specials[:] = keep
for idx, s in enumerate(specials):
    if 'b' in s: binfo[s['b']]['sp'] = idx
# CSV is the drive-thru: make sure specials attach a "service point" = nearest road point (where to stop)
road_lines = [LineString(e['p']) for e in edges if e['c'] not in ('track',)]
rtree = STRtree(road_lines)
for s in specials:
    ref = Point(s.get('bx', s['x']), s.get('bz', s['z']))
    j = rtree.nearest(ref); ln = road_lines[j]
    q = ln.interpolate(ln.project(ref))
    # service point: between road and building, closer to building edge
    sx = q.x + (ref.x-q.x)*0.45; sz = q.y + (ref.y-q.y)*0.45
    s['sx'], s['sz'] = round(sx,1), round(sz,1)
    s.pop('b', None)

# ---------- water ----------
wt = pq.read_table(D+'/water.parquet').to_pandas()
water = []
for _, r in wt.iterrows():
    g = wkb.loads(r['geometry'])
    polys = [g] if g.geom_type == 'Polygon' else (list(g.geoms) if g.geom_type == 'MultiPolygon' else [])
    for q in polys:
        pts = [P(x, y) for x, y in q.exterior.coords]
        pq_ = Polygon(pts).simplify(3)
        if pq_.is_empty or pq_.area < 300 or pq_.geom_type != 'Polygon': continue
        holes = [[list(c) for c in Polygon([P(x,y) for x,y in h.coords]).simplify(3).exterior.coords] for h in q.interiors if Polygon([P(x,y) for x,y in h.coords]).area > 300]
        water.append(dict(n=r['names']['primary'] if r['names'] is not None else None, p=[list(c) for c in pq_.exterior.coords], h=holes))
print('water', len(water))
wpolys = [Polygon(w['p'], w['h']) for w in water]

# ---------- tiles ----------
tiles = collections.defaultdict(lambda: dict(r=[], b=[], t=[]))
def tkey(x, z): return (math.floor(x/TILE), math.floor(z/TILE))
for ei, e in enumerate(edges):
    ks = set(tkey(x, z) for x, z in e['p'])
    # also midpoints of long segments
    for i in range(1, len(e['p'])):
        (x1,z1),(x2,z2) = e['p'][i-1], e['p'][i]
        n = int(math.dist((x1,z1),(x2,z2))//(TILE/3))
        for k in range(1, n+1): ks.add(tkey(x1+(x2-x1)*k/(n+1), z1+(z2-z1)*k/(n+1)))
    # assign edge to the tile of its first point only for rendering (avoid dupes) but list in all for collision
    owner = tkey(*e['p'][0])
    for k in ks:
        tiles[k]['r'].append(dict(i=ei, own=1 if k == owner else 0))
for bi, (poly, info) in enumerate(zip(bpolys, binfo)):
    c = poly.centroid
    d = dict(p=[list(xy) for xy in list(poly.exterior.coords)[:-1]], c=info['cat'], h=info['h'])
    if 'sp' in info: d['s'] = info['sp']
    tiles[tkey(c.x, c.y)]['b'].append(d)
# trees
rnd = random.Random(7)
allb = STRtree(bpolys)
xs = [x for x,_ in node_xy]; zs = [z for _,z in node_xy]
for k in list(tiles.keys()):
    tx, tz = k
    for _ in range(70):
        x = (tx + rnd.random())*TILE; z = (tz + rnd.random())*TILE
        pt = Point(x, z)
        j = rtree.nearest(pt)
        if road_lines[j].distance(pt) < 11: continue
        bj = allb.nearest(pt)
        if bj is not None and bpolys[bj].distance(pt) < 4: continue
        if any(w.contains(pt) for w in wpolys if w.bounds[0] <= x <= w.bounds[2] and w.bounds[1] <= z <= w.bounds[3]): continue
        tiles[k]['t'].append([round(x,1), round(z,1), round(5+rnd.random()*7,1)])
index = []; packs = collections.defaultdict(dict); PACK = 3  # 3x3 tiles per file (900 m regions)
for (tx, tz), t in tiles.items():
    packs[(tx//PACK, tz//PACK)][f"{tx},{tz}"] = dict(own=[r['i'] for r in t['r'] if r['own']], b=t['b'], t=t['t'])
    index.append([tx, tz])
for (px, pz), d in packs.items():
    with open(f"{OUT}/tiles/{px}_{pz}.json", 'w') as f: json.dump(d, f, separators=(',',':'))
print('pack files', len(packs))
# ---------- destinations (real places / streets) ----------
def nearest_node(x, z):
    return min(range(len(node_xy)), key=lambda i: (node_xy[i][0]-x)**2 + (node_xy[i][1]-z)**2)
def street_point(name):
    es = [e for e in edges if e['n'] == name]
    if not es: return None
    e = es[len(es)//2]; p = e['p'][len(e['p'])//2]; return p
D_ = []
for label, kind, ref in [
    ("Home on Lake Drive (Lake Pocotopaug)", 'street', 'Lake Drive'),
    ("Home on Tartia Road", 'street', 'Tartia Road'),
    ("Home on Clark Hill Road", 'street', 'Clark Hill Road'),
    ("Home on Hog Hill Road", 'street', 'Hog Hill Road'),
    ("Grandma's in Cobalt (Rt 66 West)", 'll', (-72.5545, 41.5625)),
    ("Hurd State Park", 'll', (-72.5347, 41.5368)),
    ("Sears Park beach", 'll', (-72.5076, 41.5907)),
    ("Village Center (Main St)", 'll', (-72.5021, 41.5753)),
    ("Middle Haddam Road", 'street', 'Middle Haddam Road'),
    ("Pumpkin farm on Rt 66", 'll', (-72.4933, 41.5880)),
    ("Salmon River State Forest", 'll', (-72.4425, 41.5536)),
    ("Marlborough line (Rt 66 East)", 'll', (-72.452, 41.616)),
]:
    if kind == 'street': p = street_point(ref)
    else: p = P(*ref)
    if p is None: continue
    n = nearest_node(*p)
    D_.append(dict(name=label, node=n, x=node_xy[n][0], z=node_xy[n][1]))
meta = dict(origin=[LON0, LAT0], tile=TILE, pack=PACK, nodes=node_xy, edges=edges, specials=specials, water=water, tiles=index, dest=D_,
            bounds=[min(xs), min(zs), max(xs), max(zs)])
with open(OUT+'/meta.json', 'w') as f: json.dump(meta, f, separators=(',',':'))
print('tiles', len(index), 'meta KB', os.path.getsize(OUT+'/meta.json')//1024)
# ---------- road structures (bridges / tunnels / levels -> edge br/tu/lv) ----------
import subprocess
subprocess.run([sys.executable, os.path.join(os.path.dirname(os.path.abspath(__file__)), 'road_flags.py'), D, OUT], check=True)

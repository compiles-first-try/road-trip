# Road structure flags: bridges / tunnels / levels on the game's road edges.
#
# Usage: python3 road_flags.py <overture data dir> <game data dir>
#   e.g. python3 road_flags.py /home/user/data /home/user/game/data
#
# Re-creates the edge list exactly as build_tiles.py does (same segment order, same
# connector splitting) so every edge knows which Overture segment and which fraction
# range [a, b] of it it came from, checks that the regenerated polylines match
# meta.json edge-for-edge, then patches meta.json edges in place with:
#   "br": [[t0, t1], ...]  bridge spans, fractions 0..1 of the edge's polyline length
#   "tu": [[t0, t1], ...]  tunnel spans, same format
#   "lv": int              level (1 = overpass, -1 = underpass) if non-zero over most of the edge
# Keys are omitted when empty / zero. Edge order, indices and all other keys are untouched.
# Tile files only store edge indices ("own"), so they need no change.
#
# Sources:
#   1. Overture road_flags is_bridge / is_tunnel and level_rules (whole segment or `between` ranges).
#   2. Auto-detected untagged crossings of water (Overture water lines: streams/rivers;
#      water polygons: rivers/ponds, sliver/shoreline grazes rejected) -> "br", padded PAD m each side.
#   3. Auto-detected grade-separated crossings: a drivable edge crossing another road/rail/path
#      segment with no shared connector where this edge is at the higher level -> "br".
# A sidecar report road_flags_report.json lists each flagged edge and why.
import json, math, sys, collections
import pyarrow.parquet as pq
from shapely import wkb
from shapely.geometry import LineString, Polygon, Point, MultiLineString
from shapely.ops import split
from shapely.strtree import STRtree

D = sys.argv[1] if len(sys.argv) > 1 else '/home/user/data'
OUT = sys.argv[2] if len(sys.argv) > 2 else '/home/user/game/data'
REPORT = sys.argv[3] if len(sys.argv) > 3 else '/home/user/scripts/road_flags_report.json'
PAD = 8.0          # metres of padding each side of an auto-detected crossing
MAX_POLY_SPAN = 150.0  # longer pieces inside a water polygon are treated as shoreline / causeway noise
LON0, LAT0 = -72.50, 41.58
KX = math.cos(math.radians(LAT0)) * 111320.0; KZ = 110540.0
def P(lon, lat): return (round((lon-LON0)*KX, 1), round(-(lat-LAT0)*KZ, 1))
def Pf(lon, lat): return ((lon-LON0)*KX, -(lat-LAT0)*KZ)
DRIVE = {'motorway':12,'trunk':11,'primary':10,'secondary':9,'tertiary':8,'residential':7,'unclassified':6.5,'unknown':6,'service':4.5,'track':4}

# ---------- replicate build_tiles.py edge generation (keep in sync!) ----------
def cut(coords, a, b):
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

seg = pq.read_table(D+'/segments.parquet').to_pandas()
nodes = {}; node_n = [0]
def nid(key):
    if key not in nodes:
        nodes[key] = node_n[0]; node_n[0] += 1
    return nodes[key]
gen = []          # per edge: dict(seg=row index, a, b, p, n1, n2)
seginfo = {}      # row index -> dict(line, L, bridges, tunnels, levels, name, ref, cls, cons)
def ranges(rules, pred):
    out = []
    if rules is None: return out
    for f in rules:
        if pred(f):
            bt = f['between']
            out.append((0.0, 1.0) if bt is None else (float(bt[0]), float(bt[1])))
    return out
all_lines = []    # every road/rail segment (for grade-separation checks)
for ri, r in seg.iterrows():
    g = wkb.loads(r['geometry'])
    if g.geom_type != 'LineString': continue
    fcoords = [Pf(x, y) for x, y in g.coords]
    rf = r['road_flags'] if r['road_flags'] is not None else (r['rail_flags'] if r['rail_flags'] is not None else None)
    lv = []
    if r['level_rules'] is not None:
        for f in r['level_rules']:
            bt = f['between']
            lv.append((0.0, 1.0, int(f['value'])) if bt is None else (float(bt[0]), float(bt[1]), int(f['value'])))
    info = dict(line=LineString(fcoords),
                br=ranges(rf, lambda f: 'is_bridge' in f['values']),
                tu=ranges(rf, lambda f: 'is_tunnel' in f['values']),
                lv=lv, cls=r['class'], sub=r['subtype'], id=r['id'],
                name=r['names']['primary'] if r['names'] is not None else None,
                cons={c['connector_id'] for c in (r['connectors'] if r['connectors'] is not None else [])})
    info['L'] = info['line'].length
    seginfo[ri] = info
    all_lines.append(ri)
    cls = r['class']
    if r['subtype'] != 'road' or cls not in DRIVE: continue
    coords = [P(x, y) for x, y in g.coords]
    ref = None
    if r['routes'] is not None and len(r['routes']):
        refs = sorted(set(str(x['ref']) for x in r['routes'] if x['ref']))
        if refs: ref = 'Rt ' + '/'.join(refs)
    info['ref'] = ref
    cons = sorted([(c['at'], c['connector_id']) for c in (r['connectors'] if r['connectors'] is not None else [])])
    if not cons or cons[0][0] > 0: cons = [(0.0, 'S'+r['id'])] + cons
    if cons[-1][0] < 1: cons = cons + [(1.0, 'E'+r['id'])]
    info['edges'] = []
    for (a, ca), (b, cb) in zip(cons, cons[1:]):
        if b - a <= 1e-6: continue
        pts = cut(coords, a, b)
        n1 = nid(ca); n2 = nid(cb)
        if n1 == n2 and len(pts) < 3: continue
        info['edges'].append(len(gen))
        gen.append(dict(seg=ri, a=a, b=b, p=pts, n1=n1, n2=n2))

meta_path = OUT + '/meta.json'
meta = json.load(open(meta_path))
E = meta['edges']
assert len(E) == len(gen), ('edge count mismatch', len(E), len(gen))
bad = sum(1 for e, q in zip(E, gen) if [list(x) for x in q['p']] != e['p'] or e['a'] != q['n1'] or e['b'] != q['n2'])
assert bad == 0, f'{bad} regenerated edges differ from meta.json; build_tiles.py and road_flags.py are out of sync'
print('edges verified:', len(E))

# ---------- helpers ----------
def merge(rs):
    rs = sorted(rs); out = []
    for a, b in rs:
        if out and a <= out[-1][1] + 1e-9: out[-1][1] = max(out[-1][1], b)
        else: out.append([a, b])
    return out
def overlaps(rs, a, b): return any(x < b and a < y for x, y in rs)
def level_at(info, f):
    v = 0
    for a, b, l in info['lv']:
        if a - 1e-6 <= f <= b + 1e-6: v = l
    if v == 0 and any(a - 1e-6 <= f <= b + 1e-6 for a, b in info['br']): v = 1
    if v == 0 and any(a - 1e-6 <= f <= b + 1e-6 for a, b in info['tu']): v = -1
    return v

# segment-fraction spans per segment, by kind
span = collections.defaultdict(lambda: collections.defaultdict(list))  # ri -> kind -> [(f0,f1,why)]
for ri, info in seginfo.items():
    if 'edges' not in info: continue
    for a, b in info['br']: span[ri]['br_tag'].append((a, b, 'tag'))
    for a, b in info['tu']: span[ri]['tu_tag'].append((a, b, 'tag'))

# ---------- water ----------
wt = pq.read_table(D+'/water.parquet').to_pandas()
wlines = []; wpolys = []
for _, r in wt.iterrows():
    if r['class'] in ('swimming_pool', 'waterfall', 'bay'): continue
    g = wkb.loads(r['geometry'])
    nm = r['names']['primary'] if r['names'] is not None else None
    lab = nm or r['class']
    if g.geom_type == 'LineString':
        wlines.append((LineString([Pf(x, y) for x, y in g.coords]), lab, r['class'], bool(r['is_intermittent']) if r['is_intermittent'] == r['is_intermittent'] and r['is_intermittent'] is not None else False))
    elif g.geom_type in ('Polygon', 'MultiPolygon'):
        for q in ([g] if g.geom_type == 'Polygon' else list(g.geoms)):
            pg = Polygon([Pf(x, y) for x, y in q.exterior.coords], [[Pf(x, y) for x, y in h.coords] for h in q.interiors])
            if not pg.is_valid: pg = pg.buffer(0)
            if pg.area < 20: continue
            wpolys.append((pg, lab, r['class']))
wl_tree = STRtree([w[0] for w in wlines]); wp_tree = STRtree([w[0] for w in wpolys])

def pieces(geom):
    if geom.is_empty: return []
    if geom.geom_type == 'LineString': return [geom]
    if hasattr(geom, 'geoms'):
        out = []
        for g in geom.geoms: out += pieces(g)
        return out
    return []
def points(geom):
    if geom.is_empty: return []
    if geom.geom_type == 'Point': return [geom]
    if geom.geom_type == 'LineString': return [Point(geom.coords[0]), Point(geom.coords[-1])]  # collinear overlap: ends
    out = []
    for g in getattr(geom, 'geoms', []): out += points(g)
    return out

def real_crossing(pg, piece):
    # reject shoreline grazes: the road piece must split the polygon into two parts that are both
    # substantial (mean depth > 3 m on each side of the piece)
    (x0, y0), (x1, y1) = piece.coords[0], piece.coords[-1]
    L = math.hypot(x1-x0, y1-y0) or 1
    ux, uy = (x1-x0)/L, (y1-y0)/L
    ext = LineString([(x0-ux*2, y0-uy*2)] + list(piece.coords) + [(x1+ux*2, y1+uy*2)])
    try: parts = list(split(pg, ext).geoms)
    except Exception: return True
    adj = [q for q in parts if q.distance(piece) < 0.5]
    if len(adj) < 2: return False
    adj.sort(key=lambda q: q.area)
    depth = lambda q: q.area / max(piece.length, 1)
    return depth(adj[0]) > 3 and depth(adj[1]) > 3

water_hits = []
for ri, info in seginfo.items():
    if 'edges' not in info: continue
    ln, L = info['line'], info['L']
    if L <= 0: continue
    for j in wl_tree.query(ln):
        wl, lab, cls, inter = wlines[j]
        x = ln.intersection(wl)
        for pt in points(x):
            f = ln.project(pt) / L
            span[ri]['br_water'].append((f - PAD/L, f + PAD/L, lab + ' (line)')); water_hits.append((ri, lab))
    for j in wp_tree.query(ln):
        pg, lab, cls = wpolys[j]
        for pc in pieces(ln.intersection(pg)):
            if pc.length < 1 or pc.length > MAX_POLY_SPAN: continue
            if not real_crossing(pg, pc): continue
            f0 = ln.project(Point(pc.coords[0])) / L; f1 = ln.project(Point(pc.coords[-1])) / L
            f0, f1 = min(f0, f1), max(f0, f1)
            span[ri]['br_water'].append((f0 - PAD/L, f1 + PAD/L, lab + ' (area)')); water_hits.append((ri, lab))

# gap crossings: Overture often has the culvert/bridge piece of a stream missing, so the stream
# stops just short of the road on one side and resumes on the other. Endpoint within GAP_NEAR m
# of the road + another water-line endpoint within GAP_FAR m on the opposite side -> crossing.
GAP_NEAR, GAP_FAR = 8.0, 35.0
wends = []
for k, (g, lab, cls, _) in enumerate(wlines):
    for c in (g.coords[0], g.coords[-1]): wends.append((Point(c), k, lab))
we_tree = STRtree([w[0] for w in wends])
def side(ln, pt):
    f = ln.project(pt); a = ln.interpolate(max(0, f - 1)); b = ln.interpolate(min(ln.length, f + 1))
    return math.copysign(1, (b.x-a.x)*(pt.y-a.y) - (b.y-a.y)*(pt.x-a.x))
gap_hits = 0
for ri, info in seginfo.items():
    if 'edges' not in info: continue
    ln, L = info['line'], info['L']
    if L <= 0: continue
    have = [((a+b)/2*L) for a, b, _ in span[ri]['br_water']] + [x*L for a, b in info['br'] for x in (a, b)]
    for i in we_tree.query(ln.buffer(GAP_NEAR)):
        p, k, lab = wends[i]
        if ln.distance(p) > GAP_NEAR: continue
        d = ln.project(p)
        if d < 1 or d > L - 1 or any(abs(d - h) < 20 for h in have): continue
        s = side(ln, p)
        for j in we_tree.query(p.buffer(GAP_FAR)):
            q, k2, lab2 = wends[j]
            if k2 == k or q.distance(p) > GAP_FAR or q.distance(p) < 0.5: continue
            if side(ln, q) == s or ln.distance(q) > GAP_FAR: continue
            if not LineString([p, q]).intersects(ln): continue
            dm = ln.project(LineString([p, q]).intersection(ln) if LineString([p, q]).intersection(ln).geom_type == 'Point' else p)
            span[ri]['br_water'].append(((dm - PAD)/L, (dm + PAD)/L, lab + ' (gap)')); have.append(dm); gap_hits += 1
            break
print('stream gap crossings', gap_hits)

# ---------- grade-separated crossings with other road / rail / path segments ----------
ri_list = list(seginfo.keys())
all_tree = STRtree([seginfo[ri]['line'] for ri in ri_list])
grade = []; same_level_nonode = []
for ri, info in seginfo.items():
    if 'edges' not in info: continue
    ln, L = info['line'], info['L']
    if L <= 0: continue
    for j in all_tree.query(ln):
        rj = ri_list[j]
        if rj == ri: continue
        o = seginfo[rj]
        if info['cons'] & o['cons']: continue          # connected at a junction
        x = ln.intersection(o['line'])
        for pt in points(x):
            f = ln.project(pt) / L; g = o['line'].project(pt) / max(o['L'], 1e-9)
            # ignore touches at segment ends (unconnected endpoints, dead-ends near another road)
            if min(f, 1-f) * L < 0.5 or min(g, 1-g) * o['L'] < 0.5: continue
            la, lb = level_at(info, f), level_at(o, g)
            other = o['name'] or (o['sub'] + ' ' + str(o['cls']))
            if la > lb:
                span[ri]['br_grade'].append((f - PAD/L, f + PAD/L, other)); grade.append((ri, rj, la, lb))
            elif la < lb and la < 0:
                pass  # already a tagged tunnel / underpass
            elif la == lb:
                same_level_nonode.append((info['name'], other, o['cls']))

# ---------- map segment spans to edges ----------
def to_edges(ri, f0, f1):
    """Yield (edge index, t0, t1) for a segment-fraction span; spill-over beyond the
    segment ends is carried onto the single continuing drivable edge at that node."""
    info = seginfo[ri]; L = info['L']
    for ei in info['edges']:
        q = gen[ei]; a, b = q['a'], q['b']
        lo, hi = max(f0, a), min(f1, b)
        if hi - lo > 1e-9:
            yield ei, (lo-a)/(b-a), (hi-a)/(b-a)
    # spill-over
    for over, at_end in ((-f0 * L, False), ((f1 - 1) * L, True)):
        if over <= 0.5: continue
        ends = [ei for ei in info['edges'] if (gen[ei]['b'] >= 1-1e-9 if at_end else gen[ei]['a'] <= 1e-9)]
        if not ends: continue
        q = gen[ends[0]]; node = q['n2'] if at_end else q['n1']
        nb = [k for k in node_edges[node] if k != ends[0]]
        if len(nb) != 1: continue
        k = nb[0]; e = E[k]; el = e['l'] or 1
        d = min(over / el, 1.0)
        if gen[k]['n1'] == node: yield k, 0.0, d
        else: yield k, 1.0 - d, 1.0
node_edges = collections.defaultdict(list)
for ei, q in enumerate(gen):
    node_edges[q['n1']].append(ei)
    if q['n2'] != q['n1']: node_edges[q['n2']].append(ei)

out = collections.defaultdict(lambda: collections.defaultdict(list))   # ei -> kind -> [[t0,t1]]
why = collections.defaultdict(lambda: collections.defaultdict(set))
for ri, kinds in span.items():
    for kind, lst in kinds.items():
        for f0, f1, lab in lst:
            for ei, t0, t1 in to_edges(ri, f0, f1):
                out[ei][kind].append([max(0.0, t0), min(1.0, t1)])
                why[ei][kind].add(lab)

# levels: dominant non-zero level by coverage of the edge
lv_edge = {}
for ri, info in seginfo.items():
    if 'edges' not in info or not info['lv']: continue
    for ei in info['edges']:
        a, b = gen[ei]['a'], gen[ei]['b']
        cov = collections.Counter()
        for x, y, l in info['lv']:
            if l: cov[l] += max(0.0, min(y, b) - max(x, a)) / (b - a)
        if cov:
            l, c = cov.most_common(1)[0]
            if c >= 0.5: lv_edge[ei] = l

# ---------- write ----------
for e in E:
    for k in ('br', 'tu', 'lv'): e.pop(k, None)
stats = collections.Counter(); rep = []
for ei in range(len(E)):
    d = out.get(ei, {})
    tag_br = [r for r in merge(d.get('br_tag', [])) if r[1]-r[0] > 1e-4]; tag_tu = [r for r in merge(d.get('tu_tag', [])) if r[1]-r[0] > 1e-4]
    auto_w = [r for r in merge(d.get('br_water', [])) if r[1]-r[0] > 1e-4 and not overlaps(tag_br + tag_tu, *r)]
    auto_g = [r for r in merge(d.get('br_grade', [])) if r[1]-r[0] > 1e-4 and not overlaps(tag_br + tag_tu, *r)]
    br = merge(tag_br + auto_w + auto_g)
    br = [[round(a, 4), round(b, 4)] for a, b in br if b - a > 1e-4]
    tu = [[round(a, 4), round(b, 4)] for a, b in tag_tu if b - a > 1e-4]
    e = E[ei]
    if br: e['br'] = br
    if tu: e['tu'] = tu
    if ei in lv_edge: e['lv'] = lv_edge[ei]
    if tag_br: stats['tag_bridge'] += 1
    if tag_tu: stats['tag_tunnel'] += 1
    if ei in lv_edge: stats['tag_level'] += 1
    if auto_w: stats['auto_water'] += 1
    if auto_g: stats['auto_grade'] += 1
    if tag_br or tag_tu or auto_w or auto_g or ei in lv_edge:
        rep.append(dict(edge=ei, name=e['n'], ref=e['r'], cls=e['c'], len=e['l'],
                        tag_br=[[round(a,3),round(b,3)] for a,b in tag_br], tag_tu=[[round(a,3),round(b,3)] for a,b in tag_tu],
                        lv=lv_edge.get(ei), auto_water=[[round(a,3),round(b,3)] for a,b in auto_w],
                        water=sorted(why[ei]['br_water']) if auto_w else [],
                        auto_grade=[[round(a,3),round(b,3)] for a,b in auto_g],
                        over=sorted(why[ei]['br_grade']) if auto_g else [],
                        mid=e['p'][len(e['p'])//2]))
with open(meta_path, 'w') as f: json.dump(meta, f, separators=(',', ':'))
json.dump(dict(stats=stats, same_level_unconnected_crossings=same_level_nonode, edges=rep), open(REPORT, 'w'), indent=1)
print(dict(stats)); print('edges with br', sum('br' in e for e in E), 'tu', sum('tu' in e for e in E), 'lv', sum('lv' in e for e in E))
print('same-level unconnected crossings (ignored):', len(same_level_nonode))
print('report ->', REPORT)

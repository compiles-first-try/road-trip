"""Put every store/gas/toilet service point on the road edge in front of its building,
so it can always be driven to (Overture store points often sit inside or between buildings)."""
import json, math, sys
exec(open('/tmp/audit_sp.py').read().split("print('buildings'")[0])  # reuse loaders (B, near, pip, E)
ROAD_SCALE = 1.15
DRIVE = {'motorway','trunk','primary','secondary','tertiary','residential','unclassified','living_street','service'}
def best_road(x, z):
    best = (1e9, None)
    for e in E:
        if e.get('c') not in DRIVE: continue
        pts = e['p']
        for i in range(1, len(pts)):
            (x1, z1), (x2, z2) = pts[i-1], pts[i]; dx, dz = x2-x1, z2-z1; L2 = dx*dx+dz*dz or 1
            t = max(0, min(1, ((x-x1)*dx+(z-z1)*dz)/L2)); px, pz = x1+t*dx, z1+t*dz; d = math.hypot(px-x, pz-z)
            if d < best[0]: best = (d, (px, pz, e['w']))
    return best
for s in m['specials']:
    bx, bz = s.get('bx', s['x']), s.get('bz', s['z'])
    d, (px, pz, w) = best_road(bx, bz)
    ux, uz = (bx-px)/(d or 1), (bz-pz)/(d or 1)
    off = max(0.0, min(w*ROAD_SCALE/2 - 1.2, d - 2))
    sx, sz = px + ux*off, pz + uz*off
    if any(pip(B[j], sx, sz) for j in near(sx, sz)): sx, sz = px, pz  # fall back to the centreline
    s['sx'], s['sz'] = round(sx, 1), round(sz, 1)
json.dump(m, open('meta.json', 'w'), separators=(',', ':'))
print('moved', len(m['specials']))

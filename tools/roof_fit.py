# Step 2: fit a roof to each building's lidar points (flat / gable / hip), measure true eave + ridge heights,
# and write them into the game's building tiles (roof facets + per-corner wall heights).
import json,glob,math,sys,numpy as np,pyarrow.parquet as pq,collections
from PIL import Image
from shapely import wkb, STRtree
from shapely.geometry import Polygon, LineString, Point
from shapely.ops import split
G='/home/user/game/data/'
T=json.load(open(G+'terrain.bin.json')); F2=T['fine2']; x0,z0=T['x0'],T['z0']
_dem={}
def ground(x,z):
    rx=int((x-x0)//F2['size']); rz=int((z-z0)//F2['size']); k=(rx,rz)
    if k not in _dem:
        try: a=np.asarray(Image.open(f"{G}dem2/{rx}_{rz}.png").convert('RGB')).astype(np.int32); _dem[k]=(a[:,:,0]*256+a[:,:,1])/100.0
        except Exception: _dem[k]=None
    a=_dem[k]
    if a is None: return None
    i=(x-x0-rx*F2['size'])/F2['step']; j=(z-z0-rz*F2['size'])/F2['step']; i0=min(int(i),F2['n']-2); j0=min(int(j),F2['n']-2); u=i-i0; v=j-j0
    return (a[j0,i0]*(1-u)+a[j0,i0+1]*u)*(1-v)+(a[j0+1,i0]*(1-u)+a[j0+1,i0+1]*u)*v
LON0,LAT0=-72.50,41.58; KX=math.cos(math.radians(LAT0))*111320.0; KZ=110540.0
def P(lon,lat): return ((lon-LON0)*KX, -(lat-LAT0)*KZ)
rows=pq.read_table('/home/user/data/building.parquet',columns=['id','geometry']).to_pylist()
opolys=[];oids=[]
for r in rows:
    g=wkb.loads(r['geometry'])
    if g.geom_type=='MultiPolygon': g=max(g.geoms,key=lambda q:q.area)
    if g.geom_type!='Polygon': continue
    p=Polygon([P(x,y) for x,y in g.exterior.coords])
    if not p.is_valid: p=p.buffer(0)
    if p.geom_type=='Polygon': opolys.append(p); oids.append(r['id'])
otree=STRtree(opolys)
PTS=np.load('/home/user/lidar/bldpts.npz')

def fit(poly,pts,gnd):
    z=pts[:,2]; m=z>gnd+1.8
    if m.sum()<8: return None
    p=pts[m]; z=p[:,2]
    # drop tree tops / chimneys: keep points within the main height band
    lo,hi=np.percentile(z,[3,97]); k0=(z>=lo-0.2)&(z<=hi+0.2); p=p[k0]; z=z[k0]
    spread=np.percentile(z,90)-np.percentile(z,10)
    cx,cz=poly.centroid.x,poly.centroid.y
    rect=poly.minimum_rotated_rectangle; c=list(rect.exterior.coords)[:4]
    e1=np.subtract(c[1],c[0]); e2=np.subtract(c[2],c[1]); base=math.atan2(*(e1 if np.hypot(*e1)>=np.hypot(*e2) else e2)[::-1])
    flat=dict(t='flat',ez=float(np.median(z)),rise=0.0,ax=[math.cos(base),math.sin(base)],c=[cx,cz],W=1,L=1,err=float(np.median(np.abs(z-np.median(z)))),n=int(len(z)))
    if spread<1.0: best=flat
    else:
        best=None
        for dth in range(0,180,10):
            th=base+math.radians(dth); ax=np.array([math.cos(th),math.sin(th)]); ay=np.array([-ax[1],ax[0]])
            ring=np.array(poly.exterior.coords); ru=(ring[:,0]-cx)*ax[0]+(ring[:,1]-cz)*ax[1]; rv=(ring[:,0]-cx)*ay[0]+(ring[:,1]-cz)*ay[1]
            uc=(ru.max()+ru.min())/2; vc=(rv.max()+rv.min())/2; L=ru.max()-ru.min(); W=rv.max()-rv.min()
            ccx=cx+ax[0]*uc+ay[0]*vc; ccz=cz+ax[1]*uc+ay[1]*vc
            du=(p[:,0]-ccx)*ax[0]+(p[:,1]-ccz)*ax[1]; dv=(p[:,0]-ccx)*ay[0]+(p[:,1]-ccz)*ay[1]
            for typ in ('gable','hip'):
                if typ=='hip' and L<W: continue
                f=np.clip(W/2-np.abs(dv),0,None) if typ=='gable' else np.clip(np.minimum(W/2-np.abs(dv),L/2-np.abs(du)),0,None)
                keep=np.ones(len(z),bool)
                for it in range(3):
                    A=np.stack([np.ones(keep.sum()),f[keep]],1); sol,*_=np.linalg.lstsq(A,z[keep],rcond=None)
                    r=np.abs(z-sol[0]-sol[1]*f); keep=r<max(0.5,np.percentile(r,75)*1.6)
                    if keep.sum()<6: break
                e=float(np.median(r)); b=float(sol[1])
                if not(0.17<b<1.5): continue
                e*= 1.06 if typ=='hip' else 1.0
                if best is None or e<best['err']:
                    best=dict(t=typ,ez=float(sol[0]),rise=b*W/2,ax=ax.tolist(),c=[ccx,ccz],W=W,L=L,err=e,n=int(len(z)))
        if best is None or best['err']>flat['err']*0.85: best=flat
    best['hgt']=best['ez']+best['rise']-gnd; best['eave']=best['ez']-gnd
    return best

def facets(poly,f):
    """roof facets (planar pieces) + footprint ring with crease points inserted; dh = height above eave"""
    ax=np.array(f['ax']); ay=np.array([-ax[1],ax[0]]); cx,cz=f['c']; W,L=f['W'],f['L']; s=f['rise']/(W/2 if f['t'] in('gable','hip') else L/2)
    def dh(x,z):
        du=(x-cx)*ax[0]+(z-cz)*ax[1]; dv=(x-cx)*ay[0]+(z-cz)*ay[1]
        if f['t']=='gable': return s*max(0,W/2-abs(dv))
        if f['t']=='gableX': return s*max(0,L/2-abs(du))
        return s*max(0,min(W/2-abs(dv),L/2-abs(du)))
    R=max(L,W)*2
    def pt(u,v): return (cx+ax[0]*u+ay[0]*v, cz+ax[1]*u+ay[1]*v)
    if f['t']=='gable': regions=[Polygon([pt(-R,0),pt(R,0),pt(R,R),pt(-R,R)]),Polygon([pt(-R,0),pt(R,0),pt(R,-R),pt(-R,-R)])]
    elif f['t']=='gableX': regions=[Polygon([pt(0,-R),pt(0,R),pt(R,R),pt(R,-R)]),Polygon([pt(0,-R),pt(0,R),pt(-R,R),pt(-R,-R)])]
    else:
        h=L/2-W/2  # hip: two trapezoids along the long sides, two triangles at the ends (extended outward)
        regions=[Polygon([pt(-h,0),pt(h,0),pt(h+R,R),pt(-h-R,R)]),Polygon([pt(-h,0),pt(h,0),pt(h+R,-R),pt(-h-R,-R)]),
                 Polygon([pt(h,0),pt(h+R,R),pt(h+R,-R)]),Polygon([pt(-h,0),pt(-h-R,R),pt(-h-R,-R)])]
    out=[]
    for rg in regions:
        q=poly.intersection(rg)
        for g in (getattr(q,'geoms',None) or [q]):
            if g.geom_type!='Polygon' or g.area<0.3: continue
            ring=list(g.exterior.coords)[:-1]
            out.append([[round(x,2),round(z,2),round(dh(x,z),2)] for x,z in ring])
    # footprint with crease points: union of all facet vertices that lie on the footprint boundary, in ring order
    ring=list(poly.exterior.coords)[:-1]; bd=poly.exterior; extra=[]
    for fc in out:
        for x,z,_ in fc:
            if bd.distance(Point(x,z))<0.02: extra.append((bd.project(Point(x,z)),x,z))
    base=[(bd.project(Point(x,z)),x,z) for x,z in ring]
    allp=sorted(set((round(d,3),round(x,2),round(z,2)) for d,x,z in base+extra))
    fp=[];last=None
    for d,x,z in allp:
        if last and abs(x-last[0])<0.05 and abs(z-last[1])<0.05: continue
        fp.append([x,z]); last=(x,z)
    if len(fp)>2 and abs(fp[0][0]-fp[-1][0])<0.05 and abs(fp[0][1]-fp[-1][1])<0.05: fp.pop()
    return out,fp,[round(dh(x,z),2) for x,z in fp]

stats=collections.Counter(); errs=[]; hs=[]; nmatch=0; nb=0
for fn in sorted(glob.glob(G+'tiles/*.json')):
    pack=json.load(open(fn)); changed=False
    for key,t in pack.items():
        for b in t.get('b',[]):
            nb+=1
            for k in ('ez','rf','rv','rt'): b.pop(k,None)
            poly=Polygon(b['p'])
            if not poly.is_valid or poly.area<8: stats['bad']+=1; continue
            cands=otree.query(poly); best=None;bi=0
            for i in cands:
                inter=opolys[i].intersection(poly).area/max(poly.area,opolys[i].area)
                if inter>bi: bi=inter;best=i
            if best is None or bi<0.6 or oids[best] not in PTS: stats['nolidar']+=1; continue
            nmatch+=1
            gs=[ground(x,z) for x,z in b['p']]; gs=[g for g in gs if g is not None]
            if not gs: stats['nodem']+=1; continue
            gnd=max(gs)
            f=fit(poly,PTS[oids[best]],min(gs))
            if f is None: stats['fewpts']+=1; continue
            if f['eave']<1.8 or f['hgt']>60 or f['err']>2.5: stats['reject']+=1; continue
            # roof must sit on walls of at least 2.2 m above the highest ground corner
            ez=max(f['ez'],gnd+2.2)
            rf,fp,rv=facets(poly,f) if f['t']!='flat' else (None,b['p'],None)
            if f['t']!='flat' and not rf: stats['nofacet']+=1; continue
            b['ez']=round(ez,2); b['rt']=f['t']
            if rf: b['rf']=rf; b['p']=fp; b['rv']=rv
            b['h']=round(f['hgt'],1)
            stats[f['t']]+=1; errs.append(f['err']); hs.append(f['hgt']); changed=True
    if changed: json.dump(pack,open(fn,'w'),separators=(',',':'))
print('tile buildings',nb,'matched',nmatch,dict(stats))
print('fit error median',round(float(np.median(errs)),2),'p90',round(float(np.percentile(errs,90)),2),'height median',round(float(np.median(hs)),1),'p95',round(float(np.percentile(hs,95)),1))

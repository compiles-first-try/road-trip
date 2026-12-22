# Step 1: pull the USGS 3DEP lidar point cloud (CT 2016, EPT on AWS) over every building footprint,
# and keep the points that fall inside each footprint (shrunk 0.4 m), in game coordinates.
import json,urllib.request,math,io,sys,time,numpy as np,laspy,pyarrow.parquet as pq,shapely
from shapely import wkb
from shapely.geometry import Polygon
from concurrent.futures import ThreadPoolExecutor
LON0,LAT0=-72.50,41.58; KX=math.cos(math.radians(LAT0))*111320.0; KZ=110540.0
def P(lon,lat): return ((lon-LON0)*KX, -(lat-LAT0)*KZ)
rows=pq.read_table('/home/user/data/building.parquet',columns=['id','geometry']).to_pylist()
polys=[];ids=[]
for r in rows:
    g=wkb.loads(r['geometry'])
    if g.geom_type=='MultiPolygon': g=max(g.geoms,key=lambda q:q.area)
    if g.geom_type!='Polygon': continue
    p=Polygon([P(x,y) for x,y in g.exterior.coords])
    if not p.is_valid: p=p.buffer(0)
    if p.geom_type!='Polygon' or p.area<8: continue
    polys.append(p.buffer(-0.4) if p.buffer(-0.4).area>4 else p); ids.append(r['id'])
print('buildings',len(polys),file=sys.stderr)
C=10.0; xs=np.array([p.bounds for p in polys]); X0=xs[:,0].min()-20; Z0=xs[:,1].min()-20
NX=int((xs[:,2].max()-X0)/C)+3; NZ=int((xs[:,3].max()-Z0)/C)+3
cell={}; occ=np.zeros((NZ,NX),bool)
for i,b in enumerate(xs):
    for gx in range(int((b[0]-X0)//C),int((b[2]-X0)//C)+1):
        for gz in range(int((b[1]-Z0)//C),int((b[3]-Z0)//C)+1):
            occ[gz,gx]=True; cell.setdefault(gz*NX+gx,[]).append(i)
for p in polys: shapely.prepare(p)
pts=[[] for _ in polys]
nodes=json.load(open('/home/user/lidar/nodes.json'))
def fetch(n):
    name,k,cnt,s=n
    for a in range(4):
        try: return urllib.request.urlopen(f"https://s3-us-west-2.amazonaws.com/usgs-lidar-public/{name}/ept-data/{k}.laz",timeout=60).read()
        except Exception as e: time.sleep(2)
    print('FAIL',k,file=sys.stderr); return None
t0=time.time(); done=0; kept=0
with ThreadPoolExecutor(16) as ex:
    for b in ex.map(fetch,nodes):
        done+=1
        if b is None: continue
        las=laspy.read(io.BytesIO(b)); cls=np.asarray(las.classification)
        m=(cls!=2)&(cls!=7)&(cls!=18)
        x=np.asarray(las.x)[m]; y=np.asarray(las.y)[m]; z=np.asarray(las.z)[m]
        lon=x/20037508.34*180; lat=np.degrees(2*np.arctan(np.exp(y/6378137))-math.pi/2)
        gx=(lon-LON0)*KX; gz=-(lat-LAT0)*KZ
        ci=((gx-X0)//C).astype(int); cj=((gz-Z0)//C).astype(int)
        ok=(ci>=0)&(ci<NX)&(cj>=0)&(cj<NZ); ci=ci[ok];cj=cj[ok];gx=gx[ok];gz=gz[ok];z=z[ok]
        hit=occ[cj,ci]; ci=ci[hit];cj=cj[hit];gx=gx[hit];gz=gz[hit];z=z[hit]
        if not len(gx): continue
        key=cj*NX+ci; order=np.argsort(key); key=key[order];gx=gx[order];gz=gz[order];z=z[order]
        uk,st=np.unique(key,return_index=True); en=np.append(st[1:],len(key))
        cand={}
        for k2,a,e in zip(uk,st,en):
            for bi in cell[int(k2)]: cand.setdefault(bi,[]).append((a,e))
        for bi,rs in cand.items():
            idx=np.concatenate([np.arange(a,e) for a,e in rs])
            ins=shapely.contains_xy(polys[bi],gx[idx],gz[idx])
            if ins.any():
                sel=idx[ins]; pts[bi].append(np.stack([gx[sel],gz[sel],z[sel]],1).astype(np.float32)); kept+=len(sel)
        if done%250==0: print(done,'/',len(nodes),'nodes',kept,'pts',round(time.time()-t0),'s',file=sys.stderr)
arr={}
for i,l in enumerate(pts):
    if l: arr[ids[i]]=np.concatenate(l)
np.savez_compressed('/home/user/lidar/bldpts.npz',**arr)
print('buildings with points',len(arr),'of',len(polys),'points',kept)

"""List + read USGS EPT lidar (CT 2016): points on every building outline, and a 3 m canopy height grid (real trees).
usage: ept23.py list BLD.json NODES.json | ept23.py read BLD.json NODES.json SHARD NSHARD OUT.npz"""
import json,urllib.request,math,io,sys,time,numpy as np
from concurrent.futures import ThreadPoolExecutor
KX=math.cos(math.radians(41.58))*111320.0; KZ=110540.0; R=20037508.34
B=(-7700,-6000,6100,7500); CD=8
def merc(x,z): lon=x/KX-72.5; lat=41.58-z/KZ; return lon*R/180, math.log(math.tan((90+lat)*math.pi/360))*6378137
U="https://s3-us-west-2.amazonaws.com/usgs-lidar-public/"
def get(u):
    for a in range(4):
        try: return urllib.request.urlopen(u,timeout=60).read()
        except Exception as e: time.sleep(1+a)
    print('FAIL',u,file=sys.stderr)
bl=json.load(open(sys.argv[2]))
if sys.argv[1]=='list':
    bb=[]; 
    for p in bl:
        a=np.array(p); x0,y0=merc(a[:,0].min(),a[:,1].max()); x1,y1=merc(a[:,0].max(),a[:,1].min()); bb.append((x0,y0,x1,y1))
    C=100; occ=set()
    for x0,y0,x1,y1 in bb:
        for i in range(int(x0//C),int(x1//C)+1):
            for j in range(int(y0//C),int(y1//C)+1): occ.add((i,j))
    gx0,gy0=merc(B[0],B[3]); gx1,gy1=merc(B[2],B[1])
    def hit(x,y,s,d):
        if x>gx1 or x+s<gx0 or y>gy1 or y+s<gy0: return False
        if d<=CD: return True
        return any((i,j) in occ for i in range(int(x//C),int((x+s)//C)+1) for j in range(int(y//C),int((y+s)//C)+1))
    out=[]
    for name in ['CT_Statewide_B2_2016','CT_Statewide_B4_2016']:
        ept=json.loads(get(U+name+"/ept.json")); bx=ept['bounds']; S=bx[3]-bx[0]; front={'0-0-0-0':None}; pg=json.loads(get(U+name+"/ept-hierarchy/0-0-0-0.json")); stack=[('0-0-0-0',pg)]
        with ThreadPoolExecutor(16) as ex:
            while stack:
                need=[]; nxt=[]
                for k,p in stack:
                    c=p[k]; d,X,Y,Z=map(int,k.split('-')); s=S/2**d
                    if not hit(bx[0]+X*s,bx[1]+Y*s,s,d): continue
                    z0=bx[2]+Z*s
                    if z0>450 or z0+s<-60: continue
                    if c==-1: need.append(k); continue
                    if c>0: out.append((name,k,c))
                    for a in(0,1):
                        for b in(0,1):
                            for e in(0,1):
                                q=f"{d+1}-{2*X+a}-{2*Y+b}-{2*Z+e}"
                                if q in p: nxt.append((q,p))
                for k,r in zip(need,ex.map(lambda k:get(U+f"{name}/ept-hierarchy/{k}.json"),need)): nxt.append((k,json.loads(r)))
                stack=nxt
    json.dump(out,open(sys.argv[3],'w')); print(len(out),'nodes',sum(o[2] for o in out)/1e6,'M points'); sys.exit()
import laspy,shapely
from shapely.geometry import Polygon
G2=np.load('/home/user/lidar23/g2_23.npy',mmap_mode='r'); G2=np.array(G2)
sh,ns=int(sys.argv[4]),int(sys.argv[5]); nodes=json.load(open(sys.argv[3]))[sh::ns]
P=[]
for p in bl:
    q=Polygon(p); q=q if q.is_valid else q.buffer(0); e=q.buffer(-.4); P.append(e if e.area>4 else q)
P=np.array(P,object); shapely.prepare(P)
# building label raster at 1 m: quick candidate lookup
X0,Z0=-8100,-6300; N=14400; lab=np.zeros((N,N),np.uint16)
from rasterio.features import rasterize
from affine import Affine
rasterize(((g,i+1) for i,g in enumerate(P)),out=lab,transform=Affine(1,0,X0,0,1,Z0),all_touched=True)
CH=np.zeros((4800,4800),np.float32); acc=[]
def rd(n):
    b=get(U+f"{n[0]}/ept-data/{n[1]}.laz")
    if b is None: return None
    l=laspy.read(io.BytesIO(b)); c=np.asarray(l.classification); m=(c!=2)&(c!=7)&(c!=18)&(c!=9); rn=np.asarray(l.number_of_returns)[m]
    x=np.asarray(l.x)[m]; y=np.asarray(l.y)[m]; z=np.asarray(l.z)[m].astype(np.float32)
    gx=(x/R*180+72.5)*KX; gz=-(np.degrees(2*np.arctan(np.exp(y/6378137))-math.pi/2)-41.58)*KZ
    i=(gx-X0).astype(int); j=(gz-Z0).astype(int); k=(i>=0)&(j>=0)&(i<N)&(j<N)&(gx>X0)&(gz>Z0); return gx[k],gz[k],z[k],i[k],j[k],int(n[1].split('-')[0])<=CD,rn[k],c[m][k]
t0=time.time()
with ThreadPoolExecutor(6) as ex:
    for r in ex.map(rd,nodes):
        if r is None: continue
        gx,gz,z,i,j,co,rn,cl=r; L=lab[j,i]; m=L>0
        if m.any():
            q=L[m].astype(int)-1; a=np.stack([gx[m],gz[m]],1); ins=shapely.contains_xy(P[q],a[:,0],a[:,1]); acc.append(np.stack([q[ins],a[ins,0],a[ins,1],z[m][ins],rn[m][ins],cl[m][ins]],1).astype(np.float32))
        if 0:
            m=~m; h=z[m]-G2[j[m]//2,i[m]//2]; ok=(h>3)&(h<42); np.maximum.at(CH,(j[m][ok]//3,i[m][ok]//3),h[ok])
np.savez(sys.argv[6],p=np.concatenate(acc),ch=CH); print('shard',sh,len(nodes),round(time.time()-t0),'s')

# list EPT nodes of the CT 2016 lidar that overlap the town bbox and at least one building footprint
import json,urllib.request,math,sys,pyarrow.parquet as pq
from shapely import wkb
from concurrent.futures import ThreadPoolExecutor
def m(lon,lat): return lon*20037508.34/180, math.log(math.tan((90+lat)*math.pi/360))*6378137
t=pq.read_table('/home/user/data/building.parquet',columns=['id','geometry']).to_pylist()
bb=[]
for r in t:
    g=wkb.loads(r['geometry']); a,b,c,d=g.bounds; x0,y0=m(a,b); x1,y1=m(c,d); bb.append((x0,y0,x1,y1))
G={}; C=500
for i,(x0,y0,x1,y1) in enumerate(bb):
    for gx in range(int(x0//C),int(x1//C)+1):
        for gy in range(int(y0//C),int(y1//C)+1): G.setdefault((gx,gy),[]).append(i)
def hit(x0,y0,x1,y1):
    for gx in range(int(x0//C),int(x1//C)+1):
        for gy in range(int(y0//C),int(y1//C)+1):
            for i in G.get((gx,gy),[]):
                a=bb[i]
                if not(a[2]<x0 or a[0]>x1 or a[3]<y0 or a[1]>y1): return True
    return False
out=[]
for name in ['CT_Statewide_B2_2016','CT_Statewide_B4_2016']:
    B=f"https://s3-us-west-2.amazonaws.com/usgs-lidar-public/{name}/"
    ept=json.load(urllib.request.urlopen(B+"ept.json")); bx=ept['bounds']; S=bx[3]-bx[0]
    pages={}
    def page(k):
        if k not in pages: pages[k]=json.load(urllib.request.urlopen(B+f"ept-hierarchy/{k}.json"))
        return pages[k]
    stack=[('0-0-0-0',page('0-0-0-0'))]
    while stack:
        k,pg=stack.pop(); cnt=pg[k]
        if cnt==-1: pg=page(k); cnt=pg[k]
        d,X,Y,Z=map(int,k.split('-')); s=S/2**d; x0=bx[0]+X*s; y0=bx[1]+Y*s; z0=bx[2]+Z*s
        if z0>1500 or z0+s< -100: continue
        if not hit(x0,y0,x0+s,y0+s): continue
        if cnt>0: out.append((name,k,cnt,s))
        for dx in (0,1):
            for dy in (0,1):
                for dz in (0,1):
                    ck=f"{d+1}-{2*X+dx}-{2*Y+dy}-{2*Z+dz}"
                    if ck in pg: stack.append((ck,pg))
    print(name,len(pages),'pages',file=sys.stderr)
json.dump(out,open('/home/user/lidar/nodes.json','w'))
import collections
print(len(out),'nodes',sum(o[2] for o in out),'points', sorted(collections.Counter(o[1].split('-')[0] for o in out).items()))

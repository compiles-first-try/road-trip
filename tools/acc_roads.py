import json,math,sys,glob,numpy as np,collections
from shapely.geometry import Polygon,LineString,Point
from shapely.ops import unary_union
from shapely import STRtree,make_valid
import shapely
KX=math.cos(math.radians(41.58))*111320; KZ=110540
S='/home/user/lidar23/'
def polys(fs):
    out=[]
    for f in fs:
        rs=f['geometry'].get('rings') if f.get('geometry') else None
        if not rs: continue
        rr=[[((x+72.5)*KX,-(y-41.58)*KZ) for x,y in r] for r in rs]
        def ar(r): return sum(r[i][0]*r[i+1][1]-r[i+1][0]*r[i][1] for i in range(len(r)-1))/2
        # esri: outer clockwise in lon/lat -> positive area here because z is flipped
        outs=[Polygon(r) for r in rr if len(r)>3 and ar(r)>0]; holes=[r for r in rr if len(r)>3 and ar(r)<0]
        if holes and outs:
            hp=shapely.polygons([shapely.linearrings(h) for h in holes]); t=STRtree(outs); own=collections.defaultdict(list)
            for h,p in zip(holes,hp):
                q=p.representative_point(); c=[i for i in t.query(q) if outs[i].contains(q)]
                if c: own[min(c,key=lambda i:outs[i].area)].append(h)
            outs=[Polygon(o.exterior.coords,own[i]) for i,o in enumerate(outs)]
        for o in outs: out.append(o if o.is_valid else make_valid(o))
    return out
if __name__=='__main__':
    part=sys.argv[2] if len(sys.argv)>2 else 'all'
    im=json.load(open(S+'imperv.json')); by=collections.defaultdict(list)
    for f in im: by[f['attributes']['CateTitle']].append(f)
    road=polys(by['road']+by['bridge']); print('road polys',len(road),'area km2',sum(p.area for p in road)/1e6)
    U=unary_union(road); m=json.load(open(sys.argv[1] if len(sys.argv)>1 else '/home/user/game/data/meta.json'))
    parts=list(shapely.get_parts(U)); t=STRtree(parts); shapely.prepare(parts)
    off=[];wid=collections.defaultdict(list);miss=collections.Counter();tot=collections.Counter();vec=[]
    for e in m['edges']:
        if e['c'] in('service','track','unknown'): continue
        L=LineString(e['p']); 
        for s in np.arange(15,L.length-15,20):
            a,b=L.interpolate(s-1),L.interpolate(s+1); ux,uz=(b.x-a.x)/2,(b.y-a.y)/2; q=L.interpolate(s); tot[e['c']]+=1
            nx,nz=-uz,ux; ln=LineString([(q.x-nx*16,q.y-nz*16),(q.x+nx*16,q.y+nz*16)])
            iv=[]
            for i in t.query(ln,predicate='intersects'):
                for g in shapely.get_parts(ln.intersection(parts[i])):
                    if g.geom_type=='LineString':
                        k=sorted(ln.project(Point(c))-16 for c in (g.coords[0],g.coords[-1])); iv.append(k)
            iv=[k for k in iv if k[1]-k[0]>2.5]
            if not iv: miss[e['c']]+=1; continue
            k=min(iv,key=lambda k:abs((k[0]+k[1])/2)); w=k[1]-k[0]; o=(k[0]+k[1])/2
            if w>20: continue
            off.append(o); vec.append((o*nx,o*nz)); wid[e['c']].append((w,e['w']))
    o=np.abs(off); v=np.array(vec); print('road centre offset m: n',len(o),'p50',np.median(o).round(2),'p95',np.percentile(o,95).round(2),'>3m %',(o>3).mean().round(3)*100,'mean shift',v.mean(0).round(2))
    print('no pavement found',{k:f'{miss[k]}/{tot[k]}' for k in tot})
    for k,l in wid.items(): l=np.array(l); print(k,len(l),'true width p50 %.1f (p10 %.1f p90 %.1f)'%tuple(np.percentile(l[:,0],[50,10,90])),'ours',np.median(l[:,1])*(1 if m.get('wt') else 1.15))

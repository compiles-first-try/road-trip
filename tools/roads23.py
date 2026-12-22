"""Snap the game's road graph to the surveyed 2023 pavement (CT Impervious Surface 2023): recentre every edge
between its real curbs, store its real width, and keep junction nodes shared. usage: roads23.py META_IN META_OUT"""
import sys,json,math,collections,numpy as np,shapely
sys.path.insert(0,'/home/user/scripts')
from acc import polys,S
from shapely.geometry import LineString,Point
from shapely import STRtree
m=json.load(open(sys.argv[1])); E=m['edges']; N=m['nodes']
by=collections.defaultdict(list)
for f in json.load(open(S+'imperv.json')): by[f['attributes']['CateTitle']].append(f)
def merged(*k):  # cut into 60 m squares so each cross-section only touches small polygons
    out=[]
    for p in polys(sum((by[c] for c in k),[])):
        x0,z0,x1,z1=p.bounds
        for i in range(int(x0//60),int(x1//60)+1):
            strip=shapely.clip_by_rect(p,i*60,z0-1,i*60+60,z1+1)
            if strip.is_empty: continue
            a,b=strip.bounds[1],strip.bounds[3]
            for j in range(int(a//60),int(b//60)+1):
                out+=[g for g in shapely.get_parts(shapely.clip_by_rect(strip,i*60,j*60,i*60+60,j*60+60)) if g.geom_type=='Polygon']
    print(k,len(out),flush=True); return out,STRtree(out)
road=merged('road','bridge'); lot=merged('driveway','pavement','parking','road')
MINW={'motorway':10,'trunk':8.5,'primary':8,'secondary':7.5,'tertiary':6.8,'residential':6.2,'unclassified':5.8,'unknown':5,'service':4,'track':4}
def samples(e):
    """[(s, offset, width)] every 8 m: signed distance along the left normal to the middle of the pavement"""
    L=LineString(e['p']); drv=e['c'] in('service','unknown','track'); P,t=lot if drv else road; R=9 if drv else 16; out=[]
    for s in np.arange(4,max(L.length-2,4.1),8):
        a,b=L.interpolate(max(0,s-1.5)),L.interpolate(min(L.length,s+1.5)); d=math.hypot(b.x-a.x,b.y-a.y)
        if d<.1: continue
        nx,nz=-(b.y-a.y)/d,(b.x-a.x)/d; q=L.interpolate(s); ln=LineString([(q.x-nx*R,q.y-nz*R),(q.x+nx*R,q.y+nz*R)]); iv=[]
        for i in t.query(ln,predicate='intersects'):
            for g in shapely.get_parts(ln.intersection(P[i])):
                if g.geom_type=='LineString':
                    k=sorted(ln.project(Point(c))-R for c in(g.coords[0],g.coords[-1]))
                    iv.append(k)
        iv.sort(); mg=[]
        for k in iv:
            if mg and k[0]<=mg[-1][1]+.15: mg[-1][1]=max(mg[-1][1],k[1])
            else: mg.append(list(k))
        iv=[k for k in mg if k[1]-k[0]>2.2]
        if not iv: continue
        k=min(iv,key=lambda k:0 if k[0]<0<k[1] else min(abs(k[0]),abs(k[1]))); w=k[1]-k[0]; o=(k[0]+k[1])/2
        if w>(8 if drv else 19) or abs(o)>(3 if drv else 7): continue
        out.append((s,o,w))
    return out
smp=[samples(e) for e in E]
for e,s in zip(E,smp):  # reject outliers near junctions, where the pavement flares
    w=[x[2] for x in s if len(s)<4 or 14<x[0]<e['l']-14] or [x[2] for x in s]; e['_w']=float(np.median(w)) if w else None
    if w: s[:]=[x for x in s if x[2]<e['_w']*1.45+.5]
# node shift: least squares of the incident edges' sideways offsets
inc=collections.defaultdict(list)
def nrm(p,q): d=math.dist(p,q) or 1; return (-(q[1]-p[1])/d,(q[0]-p[0])/d)
for i,e in enumerate(E):
    s=smp[i]
    if not s or e['c'] in('service','track','unknown'): continue
    n=len(s); inc[e['a']].append((nrm(e['p'][0],e['p'][1]),np.median([x[1] for x in s[:4]]))); inc[e['b']].append((nrm(e['p'][-2],e['p'][-1]),np.median([x[1] for x in s[-4:]])))
sh={}
for n,l in inc.items():
    A=np.array([x[0] for x in l]+[(.25,0),(0,.25)]); b=np.array([x[1] for x in l]+[0,0]); v=np.linalg.lstsq(A,b,rcond=None)[0]; k=math.hypot(*v); sh[n]=v*min(1,5/k) if k else v
moved=0
for i,e in enumerate(E):
    s=smp[i]; L=LineString(e['p']); T=L.length; za=np.array(sh.get(e['a'],(0,0))); zb=np.array(sh.get(e['b'],(0,0)))
    if T<.5: S_=[0,T]
    else: S_=sorted(set([0.,T]+[L.project(Point(q)) for q in e['p'][1:-1]]+list(np.arange(10,T-5,10))))
    if s:
        xs=np.array([x[0] for x in s]); os_=np.array([x[1] for x in s]); med=np.array([np.median(os_[max(0,j-1):j+2]) for j in range(len(os_))]); sm=np.convolve(np.pad(med,2,'edge'),[.1,.2,.4,.2,.1],'valid')
    out=[]
    for u in S_:
        q=L.interpolate(u); a,b=L.interpolate(max(0,u-2)),L.interpolate(min(T,u+2)); d=math.hypot(b.x-a.x,b.y-a.y) or 1; n=np.array((-(b.y-a.y)/d,(b.x-a.x)/d))
        v=n*np.interp(u,xs,sm) if s else None
        R=min(18,T/2) or 1; wa=max(0,1-u/R); wb=max(0,1-(T-u)/R)
        if v is None: v=za*(1-u/(T or 1))+zb*(u/(T or 1))
        else: v=v*(1-wa-wb)+za*wa+zb*wb
        out.append((q.x+v[0],q.y+v[1]))
    g=LineString(out) if len(out)>1 else L; g=g.simplify(.12) if g.length>3 else g
    e['p']=[[round(x,1),round(z,1)] for x,z in g.coords]
for n,v in sh.items(): N[n]=[round(N[n][0]+v[0],1),round(N[n][1]+v[1],1)]
for e in E: e['p'][0]=list(N[e['a']][:2]); e['p'][-1]=list(N[e['b']][:2]); e['l']=round(LineString(e['p']).length,1)
# widths: measured median, evened out along the same street
cls=collections.defaultdict(list)
for e in E:
    if e['_w']: cls[e['c']].append(e['_w'])
cm={k:float(np.median(v)) for k,v in cls.items()}; print('median widths',{k:round(v,1) for k,v in cm.items()},'measured',sum(1 for e in E if e['_w']),'of',len(E))
W=[e['_w'] or cm.get(e['c'],e['w']) for e in E]; adj=collections.defaultdict(list)
for i,e in enumerate(E): adj[e['a']].append(i); adj[e['b']].append(i)
for _ in range(3):
    W2=[]
    for i,e in enumerate(E):
        nb=[j for n in(e['a'],e['b']) for j in adj[n] if j!=i and E[j]['n']==e['n'] and E[j]['c']==e['c']]; wt=min(e['l'],60)+1; W2.append((W[i]*wt+sum(W[j]*min(E[j]['l'],60)*.4 for j in nb))/(wt+sum(min(E[j]['l'],60)*.4 for j in nb)))
    W=W2
for e,w in zip(E,W): e['w']=round(max(w,MINW.get(e['c'],5)),1); e.pop('_w')
m['wt']=1  # widths are real: no extra widening in the game
for d in m['dest']: d['x'],d['z']=N[d['node']][:2]
json.dump(m,open(sys.argv[2],'w'),separators=(',',':')); print('ok edges',len(E),'nodes moved',len(sh))

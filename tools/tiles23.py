"""Rebuild the game's streamed tiles from the 2023 state layers.
usage: tiles23.py part K N TMP | tiles23.py join N TMP OUTDIR   (roof fitting is split over K of N processes)"""
import sys,json,math,collections,re,glob,numpy as np,shapely
sys.path.insert(0,'/home/user/scripts')
from shapely.geometry import Polygon,LineString,Point
from shapely import STRtree
L='/home/user/lidar23/'; OLD='/home/user/backup_tiles/pre_r8/data/'
nb=json.load(open(L+'newb.json')); mode=sys.argv[1]
G2=np.load(L+'g2_23.npy',mmap_mode='r')
def ground(x,z):
    i=min(max((x+8100)/2,0),7199.99); j=min(max((z+6300)/2,0),7199.99); a,b=int(i),int(j); u,v=i-a,j-b; q=G2[b:b+2,a:a+2]
    return float((q[0,0]*(1-u)+q[0,1]*u)*(1-v)+(q[1,0]*(1-u)+q[1,1]*u)*v)
if mode=='part':
    K,N,T=int(sys.argv[2]),int(sys.argv[3]),sys.argv[4]
    src=open('/home/user/scripts/roof_fit.py').read(); fit_src=src[src.index('def fit('):src.index('stats=collections')]; exec(fit_src)
    pts=np.concatenate([np.load(L+f'ept_{s}.npz')['p'] for s in range(4)]); o=np.argsort(pts[:,0],kind='stable'); pts=pts[o]; ids=pts[:,0].astype(int); st=np.searchsorted(ids,np.arange(len(nb)+1))
    out={}; rng=np.random.default_rng(1)
    for i in range(K,len(nb),N):
        p=pts[st[i]:st[i+1],1:]; poly=Polygon(nb[i])
        if len(p)<8 or not poly.is_valid: continue
        if len(p)>1500: p=p[rng.choice(len(p),1500,replace=False)]
        gs=[ground(x,z) for x,z in nb[i]]; f=fit(poly,p,min(gs))
        if f is None or f['eave']<1.6 or f['hgt']>60 or f['err']>2.5: continue
        ez=max(f['ez'],max(gs)+2.0); rf,fp,rv=facets(poly,f) if f['t']!='flat' else (None,None,None)
        if f['t']!='flat' and not rf: continue
        r=dict(ez=round(ez,2),rt=f['t'],h=round(f['hgt'],1),e=round(f['err'],2))
        if rf: r.update(rf=rf,p=fp,rv=rv,ax=[round(v,3) for v in f['ax']])
        out[i]=r
    json.dump(out,open(f'{T}/roof_{K}.json','w')); print(K,len(out)); sys.exit()
from acc import polys,S
N,T,OUT=int(sys.argv[2]),sys.argv[3],sys.argv[4]
roof={}
for k in range(N): roof.update({int(a):b for a,b in json.load(open(f'{T}/roof_{k}.json')).items()})
m=json.load(open(L+'meta23.json')); E=m['edges']
P=np.array([Polygon(p) if Polygon(p).is_valid else Polygon(p).buffer(0) for p in nb],object); t=STRtree(P)
old=[b for f in glob.glob(OLD+'tiles/*.json') for v in json.load(open(f)).values() for b in v['b']]
info=[None]*len(nb); best=[0]*len(nb); spb={}
for b in old:  # carry the building type over from the old map
    q=Polygon(b['p']); q=q if q.is_valid else q.buffer(0); q=shapely.affinity.translate(q,.36,.95); c=[(P[i].intersection(q).area,i) for i in t.query(q)]
    for a,i in c:
        if a>best[i] and a>.2*min(P[i].area,q.area): best[i]=a; info[i]=b
    if 's' in b: spb[b['s']]=max(c)[1] if c and max(c)[0]>5 else int(t.nearest(q.centroid)) 
print('stops with a building',len(spb),'of',len(m['specials'])); inv={}
for s,i in spb.items():
    if i in inv: print('two stops share a building',s,inv[i])
    inv.setdefault(i,s)
road=[LineString(e['p']) if len(e['p'])>1 else Point(e['p'][0]) for e in E]; rt=STRtree(road)
tiles={tuple(k):dict(own=[],b=[],t=[],g=[]) for k in m['tiles']}; key=lambda x,z:(math.floor(x/300),math.floor(z/300)); st=collections.Counter()
for ei,e in enumerate(E):
    k=key(*e['p'][0])
    if k not in tiles: tiles[k]=dict(own=[],b=[],t=[],g=[])
    tiles[k]['own'].append(ei)
kept=[]
for i,p in enumerate(P):
    c=p.centroid; k=key(c.x,c.y)
    if k not in tiles: st['outside']+=1; continue
    r=roof.get(i); o=info[i]; A=p.area; h=r['h'] if r else (o['h'] if o else (3.2 if A<45 else 6.5))
    # a polygon lying right across a real road is a canopy or a data slip
    if i not in inv and any(road[j].intersection(p).length>.35*math.sqrt(A) and E[j]['c'] not in('service','track') for j in rt.query(p,predicate='intersects')): st['on road']+=1; continue
    cat=o['c'] if o else None
    if A<45: cat='shed'
    elif cat in(None,'shed'): cat='shed' if A<75 and h<5 else 'house_s' if A<130 else 'house_m' if A<230 else 'house_l' if A<450 else 'bld_s'
    elif cat.startswith('house'): cat='house_s' if A<130 else 'house_m' if A<230 else 'house_l' if A<520 else 'bld_s'
    elif cat.startswith('bld'): cat='bld_s' if h<8 else 'bld_m' if h<14 else 'bld_t' if h<24 else 'bld_vt'
    b=dict(p=r['p'] if r and 'p' in r else nb[i],c=cat,h=h); st[cat]+=1
    if r:
        b.update(ez=r['ez'],rt=r['rt']); st['roof '+r['rt']]+=1
        if 'rf' in r: b.update(rf=r['rf'],rv=r['rv'],ax=r['ax'])
    if i in inv: b['s']=inv[i]
    tiles[k]['b'].append(b); kept.append(i)
# paved ground: 0 driveway 1 parking 2 pavement/patio 3 sidewalk 4 pool 5 paved court 6 dirt field
by=collections.defaultdict(list)
for f in json.load(open(S+'imperv.json')): by[f['attributes']['CateTitle']].append(f)
K={'driveway':0,'parking':1,'pavement':2,'sidewalk':3,'swimming_pool':4,'paved_sport_ground':5,'unpaved_sportsground':6}; paved=[]
for n,c in K.items():
    for p in polys(by[n]):
        q=p.simplify(.25)
        for g in shapely.get_parts(q if q.is_valid else p.buffer(0).simplify(.2)):
            if g.geom_type!='Polygon' or g.area<3: continue
            if c in(0,1,2,5): paved.append(g)
            x0,z0,x1,z1=g.bounds
            for i in range(math.floor((x0-1)/300),math.floor((x1+1)/300)+1):
                for j in range(math.floor((z0-1)/300),math.floor((z1+1)/300)+1):
                    if (i,j) not in tiles: continue
                    w=g if x0>i*300-2 and x1<i*300+302 and z0>j*300-2 and z1<j*300+302 else shapely.clip_by_rect(g,i*300-2,j*300-2,i*300+302,j*300+302)
                    for h in shapely.get_parts(w):
                        if h.geom_type!='Polygon' or h.area<1: continue
                        enc=lambda r:[int(round(v)) for x,z in list(r.coords)[:-1] for v in((x-i*300)*10,(z-j*300)*10)]
                        tiles[i,j]['g'].append([c,enc(h.exterior)]+[enc(r) for r in h.interiors if Polygon(r).area>4]); st['paved '+n]+=1
# real trees: tallest canopy cell in every ~7 m block of the lidar canopy grid
ch=np.max([np.load(L+f'ept_{s}.npz')['ch'] for s in range(4)],0); np.save(L+'canopy.npy',ch)
print('canopy share of the map',(ch[300:4300,400:4400]>5).mean().round(3))
blk=np.array([P[i] for i in kept],object); bt=STRtree(blk); pt=STRtree(paved); wat=[Polygon(w['p'],w['h']).buffer(0) for w in m['water']]; wt=STRtree(wat)
rng=np.random.default_rng(7); cap=int(__import__('os').environ.get('TREES',420))
for (i,j),d in tiles.items():
    c0=(i*300+8100)//3; r0=(j*300+6300)//3; a=ch[max(0,r0):r0+100,max(0,c0):c0+100]
    if a.shape!=(100,100): continue
    b=a.reshape(50,2,50,2).max((1,3)); jj,ii=np.nonzero(b>4.5); xs=[];
    if not len(ii): continue
    off=a.reshape(50,2,50,2).transpose(0,2,1,3).reshape(50,50,4).argmax(2)[jj,ii]
    x=i*300+ii*6+(off%2)*3+1.5+rng.uniform(-1,1,len(ii)); z=j*300+jj*6+(off//2)*3+1.5+rng.uniform(-1,1,len(ii)); h=b[jj,ii]
    q=shapely.points(x,z); bad=np.zeros(len(x),bool)
    a1,_=rt.query(q,predicate='dwithin',distance=5.5); 
    bad[a1]=1; a1,_=bt.query(q,predicate='dwithin',distance=2.2); bad[a1]=1; a1,_=pt.query(q,predicate='intersects'); bad[a1]=1; a1,_=wt.query(q,predicate='intersects'); bad[a1]=1
    x,z,h,q=x[~bad],z[~bad],h[~bad],q[~bad]; st['trees seen']+=len(x)
    if not len(x): continue
    # nearest the road first (what a driver sees), with some randomness so woods thin out evenly
    dist=shapely.distance(q,np.array(road,object)[rt.nearest(q)]); pr=np.argsort(dist*.6+rng.uniform(0,60,len(x)))[:cap]
    d['t']=[int(v) for n in pr for v in(round((x[n]-i*300)*10),round((z[n]-j*300)*10),round(h[n]*10))]; st['trees kept']+=len(pr)
# stops: point on the road edge in front of the building
for s,sp in enumerate(m['specials']):
    if s in spb: c=P[spb[s]].centroid; sp['bx'],sp['bz']=round(c.x,1),round(c.y,1)
    b=Point(sp.get('bx',sp['x']),sp.get('bz',sp['z'])); c=[(road[j].distance(b),j) for j in rt.query(b.buffer(120)) if E[j]['c'] not in('track','unknown')]; dd,j=min(c); q=road[j].interpolate(road[j].project(b)); u=((b.x-q.x)/(dd or 1),(b.y-q.y)/(dd or 1)); o=max(0,min(E[j]['w']/2-1.2,dd-2)); x,z=q.x+u[0]*o,q.y+u[1]*o
    if any(P[k].contains(Point(x,z)) for k in t.query(Point(x,z))): x,z=q.x,q.y
    sp['sx'],sp['sz']=round(x,1),round(z,1)
m['tiles']=[list(k) for k in tiles]; json.dump(m,open(OUT+'/meta.json','w'),separators=(',',':'))
pk=collections.defaultdict(dict)
for (i,j),d in tiles.items(): pk[i//3,j//3][f'{i},{j}']=d
for (a,b),d in pk.items(): json.dump(d,open(f'{OUT}/tiles/{a}_{b}.json','w'),separators=(',',':'))
print('files',len(pk)); print(dict(st)); e=[r['e'] for r in roof.values()]; print('roof fit error median',np.median(e),'p90',np.percentile(e,90))

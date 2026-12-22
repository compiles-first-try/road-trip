"""Second look at buildings that refit23.py rejected as 'tree': a roof is smooth (about 0.05 m in 4 m cells), leaves are rough (1 m or more).
Buildings with a smooth top are fitted on their smooth cells only, without the size limits. Writes OUT.json for refit23.py join (give it last)."""
# for each rejected building: roughness of the laser points in 4 m cells (roof about 0.05 m, leaves 1 m or more)
import json,glob,math,sys,os,numpy as np
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from roof_fit_new import wings,fit
from shapely.geometry import Polygon
nb=json.load(open('/home/user/lidar23/newb.json'));G2=np.load('/home/user/lidar23/g2_23.npy',mmap_mode='r')
R={}
for f in glob.glob('/home/user/houses/fit_[0-3].json'): R.update({int(k):v for k,v in json.load(open(f)).items()})
bad={i for i,v in R.items() if 'bad' in v}
P=[]
for f in sorted(glob.glob('/home/user/houses/pts_*.npz')):
    a=np.load(f)['p'];P.append(a[np.isin(a[:,0].astype(int),list(bad))])
P=np.concatenate(P);out=[]
def g(x,z): return float(G2[int(np.clip((z+6300)/2,0,7199)),int(np.clip((x+8100)/2,0,7199))])
def smooth(q):   # share of smooth cells, and the points in them
    c=(np.floor(q[:,1]/4)*100000+np.floor(q[:,2]/4)).astype(np.int64);n=0;keep=[]
    for k in np.unique(c):
        s=q[c==k]
        if len(s)<6: continue
        n+=1;M=np.c_[s[:,1]-s[:,1].mean(),s[:,2]-s[:,2].mean(),np.ones(len(s))];w=np.ones(len(s),bool)
        for _ in range(3):
            co=np.linalg.lstsq(M[w],s[w,3],rcond=None)[0];r=np.abs(s[:,3]-M@co);w=r<=max(np.median(r)*2.5,.05)
            if w.sum()<4: break
        if np.median(r)<.12: keep.append(s[w])
    return (len(keep)/n if n else 0),(np.concatenate(keep) if keep else q[:0])
new={};why={}
for i in bad:
    p=Polygon(nb[i]);p=p if p.is_valid else p.buffer(0);A=p.area
    if A<45 or p.geom_type!='Polygon': continue
    q=P[P[:,0].astype(int)==i].astype(float);gs=[g(x,z) for x,z in nb[i]]
    if len(q)<20: continue
    share,k=smooth(q)
    if share<(.5 if A>=450 else .7) or len(k)<12 or np.median(k[:,3])-max(gs)<2.2: continue
    k=k[k[:,3]>max(gs)+1.8][:,1:4]
    if len(k)<12: continue
    ok=lambda f:f and 1.6<=f['eave'] and f['ez']-max(gs)<=25 and f['hgt']<=30 and f['s']<=1.25 and f['err']<=1
    w=[x for x in (wings(p,k,min(gs)) if A<1500 else [])if x]
    if not w or not all(ok(x['f']) for x in w): w=[dict(q=p,f=fit(p,k,min(gs)))]
    if not ok(w[0]['f']):
        why[i]=round(A);z=float(np.median(k[:,2]))
        if A>=450 and z-max(gs)>=2.5: new[i]=dict(w=[['flat',0,0,0,round(z,2)]],h=round(z-min(gs),1),src='levels')   # roofs at several heights: one flat roof at the middle height
        continue
    W=[]
    for x in w:
        f=x['f'];ring=[[round(u,2),round(v,2)] for u,v in list(x['q'].exterior.coords)[:-1]]
        W.append([f['t'],round(math.atan2(f['ax'][1],f['ax'][0]),4),round(f.get('o',0),2),round(f['s'],3),round(max(f['ez'],max(gs)+2.0),2)]+([ring] if len(w)>1 else []))
    new[i]=dict(w=W,h=round(max(x['f']['hgt'] for x in w),1),src='smooth')
json.dump(new,open(sys.argv[1],'w'))
print('rejected',len(bad),'real roof after all',len(new),'fit failed',why)
for i in sorted(new,key=lambda i:-Polygon(nb[i]).area)[:14]: print(i,round(Polygon(nb[i]).area),new[i]['h'],[x[0] for x in new[i]['w']],[round(v) for v in Polygon(nb[i]).centroid.coords[0]])
print('height, houses 45-450:',np.histogram([v['h'] for i,v in new.items() if Polygon(nb[i]).area<450],[0,4,6,8,10,12,15,30]))

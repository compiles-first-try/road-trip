"""Refit the roofs of the shipped East Hampton tiles from single-return laser points (USGS lidar, CT 2016), one entry per wing.
usage: refit23.py fit K N OUT.json PTS.npz... | refit23.py join TILES_IN TILES_OUT PART.json..."""
import json,sys,math,glob,os,collections,numpy as np
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from shapely.geometry import Polygon
from shapely.strtree import STRtree
S='/home/user/lidar23/'; nb=json.load(open(S+'newb.json'))
if sys.argv[1]=='fit':
    from roof_fit_new import wings,fit
    G2=np.load(S+'g2_23.npy',mmap_mode='r')
    def ground(x,z):
        i=min(max((x+8100)/2,0),7199.99); j=min(max((z+6300)/2,0),7199.99); a,b=int(i),int(j); u,v=i-a,j-b; q=G2[b:b+2,a:a+2]
        return float((q[0,0]*(1-u)+q[0,1]*u)*(1-v)+(q[1,0]*(1-u)+q[1,1]*u)*v)
    K,N=int(sys.argv[2]),int(sys.argv[3]); P=[]
    for f in sys.argv[5:]: a=np.load(f)['p']; P.append(a[a[:,0].astype(int)%N==K])
    P=np.concatenate(P); P=P[np.argsort(P[:,0],kind='stable')]; ids,st=np.unique(P[:,0].astype(int),return_index=True); en=np.r_[st[1:],len(P)]; out={}
    for i,a,b in zip(ids,st,en):
        poly=Polygon(nb[i]); poly=poly if poly.is_valid else poly.buffer(0)
        if poly.geom_type!='Polygon': continue
        q=P[a:b]; one=q[q[:,4]==1][:,1:4].astype(float); al=q[:,1:4].astype(float); gs=[ground(x,z) for x,z in nb[i]]; g=min(gs); src='one'
        A=poly.area; top,wall=(5.5,3.7) if A<45 else (11.5,6.8) if A<450 else (20,14)   # anything taller at this size is a tree over the roof: this town has no towers
        def good(w): return [x for x in w if x and x['f'] and x['f']['eave']>=1.6 and x['f']['hgt']<=top and x['f']['ez']-max(gs)<=wall and x['f']['s']<=1.25 and x['f']['err']<=2.5]
        def run(p):
            if len(p)<8: return []
            w=wings(poly,p,g) if poly.area<1500 else [dict(q=poly,f=fit(poly,p,g))]
            k=good(w); return w if len(k)==len(w) else good([dict(q=poly,f=fit(poly,p,g))])
        w=run(one)
        if not w: w=run(al); src='all'
        if not w: w=run(al[al[:,2]<max(gs)+top]); src='low'   # only what lies below the branches
        if not w: out[int(i)]=dict(bad=1,src='bad'); continue
        W=[]
        for x in w:
            f=x['f']; ring=[[round(u,2),round(v,2)] for u,v in list(x['q'].exterior.coords)[:-1]]
            W.append([f['t'],round(math.atan2(f['ax'][1],f['ax'][0]),4),round(f.get('o',0),2),round(f['s'],3),round(max(f['ez'],max(gs)+2.0),2)]+([ring] if len(w)>1 else []))
        out[int(i)]=dict(w=W,h=round(max(x['f']['hgt'] for x in w),1),e=round(float(np.median([x['f']['err'] for x in w])),2),src=src)
    json.dump(out,open(sys.argv[4],'w')); print(K,len(ids),'read',len(out),'fitted',collections.Counter(o['src'] for o in out.values())); sys.exit()
R={}
for f in sys.argv[4:]: R.update({int(k):v for k,v in json.load(open(f)).items()})
polys=[Polygon(p) if Polygon(p).is_valid else Polygon(p).buffer(0) for p in nb]; T=STRtree(polys); st=collections.Counter(); os.makedirs(sys.argv[3],exist_ok=True)
for f in sorted(glob.glob(sys.argv[2]+'/*.json')):
    d=json.load(open(f))
    for t in d.values():
        for b in t.get('b',[]):
            p=Polygon(b['p']); p=p if p.is_valid else p.buffer(0); c=[(polys[i].intersection(p).area/polys[i].union(p).area,int(i)) for i in T.query(p)]; best=max(c,default=(0,-1)); kind='house' if b['c'].startswith('house') else b['c'][:4]; old=b.get('rt','none')
            r=R.get(best[1]) if best[0]>.9 else None
            if best[0]>.9: b['p']=[[round(x,2),round(z,2)] for x,z in nb[best[1]]]
            else: st['no match']+=1
            if r is None and 'ez' in b and b['h']<(5.5 if p.area<45 else 11.5):   # keep the old measurement, in the new form
                W=1; s=0; ax=b.get('ax',[1,0])
                if b.get('rf'):
                    v=[-x*ax[1]+z*ax[0] for x,z in b['p']]; u=[x*ax[0]+z*ax[1] for x,z in b['p']]; W=max(v)-min(v); s=max(q[2] for fc in b['rf'] for q in fc)/(W/2)
                r=dict(w=[[b.get('rt','flat'),round(math.atan2(ax[1],ax[0]),4),0,round(s,3),b['ez']]],h=b['h']); st['kept old '+kind]+=1
            if r and 'bad' in r: r=None; b['h']=3.4 if p.area<45 else 6 if p.area<450 else 7; st['tree, not measured '+kind]+=1
            elif r is None and p.area<45: b['h']=min(b['h'],4.5)
            for k in('ez','rt','rf','rv','ax'): b.pop(k,None)
            if r: b['w']=r['w']; b['h']=r['h']; st[f"{kind} {old}->{'+'.join(sorted(set(x[0] for x in r['w'])))}"]+=1; st[f"{kind} wings {len(r['w'])}"]+=1
            else: st[f'{kind} {old}->guess']+=1
    json.dump(d,open(os.path.join(sys.argv[3],os.path.basename(f)),'w'),separators=(',',':'))
for k,v in sorted(st.items()): print(k,v)

"""Real colours for East Hampton from NAIP aerial photos. usage: bake_aerial.py GAME_DIR PHOTO_DIR WORK_DIR
1 naip_fetch.py downloads photos, 2 this runs bake_aerial.mjs (the game's own js/aerial.js) and writes the colours into the map."""
import sys,json,glob,os,subprocess,numpy as np
from concurrent.futures import ThreadPoolExecutor
from PIL import Image
G,P,W=sys.argv[1:4];RAW=W+'/raw';os.makedirs(RAW,exist_ok=True);D=G+'/data/'
Z=lambda f:os.path.basename(f)[2:-4]; ks=[Z(f) for f in glob.glob(P+'/c_*.jpg')]
def raw(k):
    if not os.path.exists(f'{RAW}/{k}.rgb'): open(f'{RAW}/{k}.rgb','wb').write(Image.open(f'{P}/c_{k}.jpg').convert('RGB').tobytes())
with ThreadPoolExecutor(4) as e: list(e.map(raw,ks))
C=['node',os.path.dirname(os.path.abspath(__file__))+'/bake_aerial.mjs',G+'/js',D+'tiles',D+'meta.json',RAW,W]
if os.path.exists(W+'/cal.json'): os.remove(W+'/cal.json')
subprocess.run(C+['cal','1'],check=True); ps=[subprocess.Popen(C+[str(k),'4'],stdout=subprocess.DEVNULL) for k in range(4)]; assert not any(p.wait() for p in ps)
m=json.load(open(D+'meta.json')); ac={}; n=[0]*6
for k in ks:
    r=json.load(open(f'{W}/{k}.json')); f=D+f'tiles/{k}.json'; t=json.load(open(f))
    for tk,v in r['tiles'].items():
        q=t[tk]
        for b,c in zip(q['b'],v['rc']):
            b.pop('rc',None); n[1]+=1
            if c>=0: b['rc']=c; n[0]+=1
        if v['gc']: q['gc']=v['gc']; n[3]+=len(v['gc']); n[2]+=sum(c>=0 for c in v['gc'])
        q['tc']=v['tc']; n[5]+=len(v['tc']); n[4]+=len(v['tc'])-v['tc'].count('.')
    json.dump(t,open(f,'w'),separators=(',',':'))
    for e,c in r['roads']:
        if c>=0: ac.setdefault(e,[]).append(c)
for i,e in enumerate(m['edges']):
    e.pop('ac',None)
    if i in ac: a=np.array([[c>>16,c>>8&255,c&255] for c in ac[i]]).mean(0).round().astype(int); e['ac']=int(a[0]<<16|a[1]<<8|a[2])
# ground sheets: 1.8 km squares, 1.5 m per pixel
os.makedirs(D+'aer',exist_ok=True); Q={}
for k in ks:
    i,j=map(int,k.split('_')); a,b=i+9,j+7; Q.setdefault((a//2,b//2),[]).append((a%2,b%2,k))
for (a,b),l in Q.items():
    im=Image.new('RGB',(1200,1200),(92,88,54))
    for u,v,k in l: im.paste(Image.frombytes('RGB',(600,600),open(f'{W}/{k}.g','rb').read()),(u*600,v*600))
    im.save(D+f'aer/{a}_{b}.jpg',quality=80)
# the whole map in one picture for the far hills (treetops included)
cal=json.load(open(W+'/cal.json')); over=Image.new('RGB',(2048,2048),(58,72,38)); lut=[]
for e in cal['e']: lut+=[int(255*max(0,(v-cal['bl'])/(255-cal['bl']))**e) for v in range(256)]
for k in ks: i,j=map(int,k.split('_')); over.paste(Image.open(f'{P}/c_{k}.jpg').convert('RGB').resize((128,128),Image.BOX).point(lut),((i+9)*128,(j+7)*128))
over.save(D+'aer/over.jpg',quality=82)
m['aer']=dict(dir='data/aer',x0=-8100,z0=-6300,size=1800,px=1200,over='data/aer/over.jpg',osize=14400)
json.dump(m,open(D+'meta.json','w'),separators=(',',':'))
print(f'roofs {n[0]}/{n[1]}  pavement {n[2]}/{n[3]}  trees {n[4]}/{n[5]}  roads {len(ac)}/{len(m["edges"])}  sheets {len(Q)}')

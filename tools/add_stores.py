import json,math,glob,collections,re
import pyarrow.parquet as pq
from shapely import wkb
from shapely.geometry import Polygon,Point,LineString
from shapely.strtree import STRtree
R='/home/user/game/data/'; m=json.load(open('/home/user/road-trip/data/meta.json')); lon0,lat0=m['origin']; KX=math.cos(math.radians(lat0))*111320
P=lambda lon,lat:((lon-lon0)*KX,-(lat-lat0)*110540)
def kind(b,n):
    l=n.lower()
    if re.search('intoxalock|marine|motorsports|suspension|custom garage|enterprise|crossfit|karate|peapod|animal control|construction|landscap|asphalt|appliance|carport|multi-phase|c z equip|town of|locksmith',l): return None
    if 'car wash' in l: return 'wash'
    if 'cycles' in l or 'bicycle' in l: return 'bike'
    if 'hardware' in l or 'lumber' in l: return 'hard'
    if b in('automotive_service','vehicle_parts_store','vehicle_service') : return 'auto'
    if 'lanes' in l or 'bowl' in l: return 'fun'
    if b=='library': return 'public'
    if b in('discount_store','second_hand_store') : return 'bargain'
    if b in('farm','farmers_market') and re.search('farm|sugar|market',l) and 'horse' not in l: return 'farm'
    if 'butcher' in l: return 'store'
    if b in('casual_eatery','restaurant','brewery') : return None
NAME={'wash':'Super Shine-ish Wash','bike':'Wheelie Good Bikes','hard':'Hardware Store','auto':'Auto Repair','fun':'Gutterball Lanes','public':'Public Library','bargain':'Bargain Barn','farm':'Farm Stand','store':'Butcher Shop'}
def nm(k,n):
    for a,b in {'Ace Hardware':'Spade Hardware','NAPA':'Nap-A Auto Parts','Dollar General':'Dollar Corporal','Lyon':'Lumber Jack-of-All-Trades','Flea':'Flea Circus Market','Tire':'Tire-d Out Service','Sugar Shack':'Sugar Shack','Christmas Tree':'Christmas Tree Farm','Xchange':'Swap-n-Save'}.items():
        if a in n: return b
    return NAME[k]
tiles={};B=[]
for f in glob.glob('/home/user/road-trip/data/tiles/*.json'):
    d=json.load(open(f));tiles[f.split('/')[-1]]=d
    for k,t in d.items():
        for i,b in enumerate(t['b']): B.append((f.split('/')[-1],k,i,b,Polygon(b['p']).buffer(0)))
T=STRtree([b[4] for b in B]); RD=[(e,LineString(e['p'])) for e in m['edges'] if e['c']!='track'];RT=STRtree([r[1] for r in RD])
used={(b[0],b[1],b[2]) for b in B if 's' in b[3]}; S=m['specials']; n0=len(S); touched=set(); log=[]
for p in pq.read_table('/home/user/data/place.parquet').to_pylist():
    n=p['names']['primary'] if p['names'] else None
    if not n or (p['confidence'] or 0)<.45: continue
    k=kind(p['basic_category'] or '',n)
    if not k: continue
    g=wkb.loads(p['geometry']); x,z=P(g.x,g.y); pt=Point(x,z)
    if any(s['k']==k and math.dist((s['x'],s['z']),(x,z))<60 for s in S[n0:]): continue
    open_ok=re.search('Ace Hardware|Lucky Goat|Super Shine|Lyon|Total Auto|Cobalt Flea|Lakeside Automotive|DMR',n)
    c=sorted((B[i][4].distance(pt)+(0 if B[i][3]['c'].startswith('bld') else 1 if open_ok else 1e3),i) for i in T.query(pt.buffer(55)) if (B[i][0],B[i][1],B[i][2]) not in used)
    if k=='farm': # roadside stand on the verge near the farm, no building used
        i=RT.nearest(pt); e,ln=RD[i]; s0=ln.project(pt); q=ln.interpolate(s0); a=ln.interpolate(max(0,s0-2)); b2=ln.interpolate(min(ln.length,s0+2)); l=math.hypot(b2.x-a.x,b2.y-a.y) or 1; nx,nz=-(b2.y-a.y)/l,(b2.x-a.x)/l
        if (x-q.x)*nx+(z-q.y)*nz<0: nx,nz=-nx,-nz
        o=e['w']/2; bx,bz=q.x+nx*(o+4.5),q.y+nz*(o+4.5)
        if q.distance(pt)>250 or any(math.dist((s['sx'],s['sz']),(q.x,q.y))<60 for s in S) or RD[RT.nearest(Point(bx,bz))][1].distance(Point(bx,bz))<o+3 or len(T.query(Point(bx,bz).buffer(5))): log.append((n,'no room')); continue
        S.append(dict(k=k,x=round(bx,1),z=round(bz,1),name=nm(k,n),sx=round(q.x+nx*(o-1.2),1),sz=round(q.y+nz*(o-1.2),1),st=round(math.atan2(-nx,-nz),3))); continue
    if not c or c[0][0]>45: log.append((n,'no shop building')); continue
    f,tk,i,b,poly=B[c[0][1]]; ctr=poly.centroid; e,ln=RD[RT.nearest(ctr)]; q=ln.interpolate(ln.project(ctr)); d=max(q.distance(ctr),.1)
    if d>140: log.append((n,'far from road')); continue
    off=max(0,min(e['w']/2-1.2,d-2)); sx=q.x+(ctr.x-q.x)/d*off; sz=q.y+(ctr.y-q.y)/d*off
    if any(math.dist((s['sx'],s['sz']),(sx,sz))<14 for s in S): 
        for step in (18,-18,30,-30,45,-45):
            q2=ln.interpolate(ln.project(ctr)+step); 
            if all(math.dist((s['sx'],s['sz']),(q2.x,q2.y))>=14 for s in S): sx,sz=q2.x,q2.y; break
        else: log.append((n,'too close')); continue
    used.add((f,tk,i)); b['s']=len(S); touched.add(f); S.append(dict(k=k,x=round(x,1),z=round(z,1),name=nm(k,n),bx=round(ctr.x,1),bz=round(ctr.y,1),sx=round(sx,1),sz=round(sz,1)))
print(len(S)-n0,collections.Counter(s['k'] for s in S[n0:]),[s['name'] for s in S[n0:]]); print(log)
json.dump(m,open(R+'meta.json','w'),separators=(',',':'))
for f in touched: json.dump(tiles[f],open(R+'tiles/'+f,'w'),separators=(',',':'))
print(len(touched),'tile files')

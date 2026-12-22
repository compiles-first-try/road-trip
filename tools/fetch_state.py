# Connecticut official 2023 data for the game bbox (NAD83 lon/lat): Ecopia impervious polygons + lidar building footprints
import json,sys,urllib.request,urllib.parse,time
S={'imperv':('https://services3.arcgis.com/3FL1kr7L4LvwA2Kb/arcgis/rest/services/Impervious_Surface_Land_Connecticut_2023/FeatureServer/1','CateTitle'),
   'bld':('https://services3.arcgis.com/3FL1kr7L4LvwA2Kb/arcgis/rest/services/2D_Building_Footprints/FeatureServer/0','OBJECTID')}
BB=[-72.592,41.513,-72.428,41.634]
def q(u,p):
    for k in range(5):
        try: return json.load(urllib.request.urlopen(u+'/query',data=urllib.parse.urlencode(p).encode(),timeout=120))
        except Exception as e: print('retry',e); time.sleep(2+3*k)
    raise SystemExit('failed')
out=sys.argv[1]
from concurrent.futures import ThreadPoolExecutor
import collections
def cell(a):
    u,f,i,j,NX=a; w=(BB[2]-BB[0])/NX; h=(BB[3]-BB[1])/NX; x=BB[0]+w*i; y=BB[1]+h*j; off=0; r=[]
    while True:
        d=q(u,dict(where='1=1',geometry=f"{x},{y},{x+w},{y+h}",geometryType='esriGeometryEnvelope',inSR=4269,outSR=4269,spatialRel='esriSpatialRelIntersects',outFields='OBJECTID,'+f,resultOffset=off,resultRecordCount=1000,geometryPrecision=7,f='json'))
        if 'error' in d: raise SystemExit(d['error'])
        fs=d.get('features',[]); r+=fs; off+=len(fs)
        if not d.get('exceededTransferLimit') or not fs: return r
for n,(u,f) in S.items():
    feats={}
    with ThreadPoolExecutor(6) as ex:
        for r in ex.map(cell,[(u,f,i,j,10) for i in range(10) for j in range(10)]):
            for x in r: feats[x['attributes']['OBJECTID']]=x
    json.dump(list(feats.values()),open(f'{out}/{n}.json','w'))
    print(n,len(feats),collections.Counter(x['attributes'].get('CateTitle') for x in feats.values()))

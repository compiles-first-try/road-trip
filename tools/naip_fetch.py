"""Download USGS NAIP aerial photos (public domain) for every 900 m map square: colour (c_) and near infrared (n_).
usage: naip_fetch.py OUTDIR TILES_DIR [PX]"""
import sys,glob,os,math,subprocess,time
from concurrent.futures import ThreadPoolExecutor
OUT,TD=sys.argv[1:3]; PX=int(sys.argv[3]) if len(sys.argv)>3 else 1500
LON0,LAT0=-72.50,41.58; KX=math.cos(math.radians(41.58))*111320; KZ=110540; S=900
B='https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPImagery/ImageServer/exportImage'
packs=[tuple(map(int,os.path.basename(f)[:-5].split('_'))) for f in glob.glob(TD+'/*.json')]
packs.sort(key=lambda p:p[0]**2+p[1]**2)
def get(a):
    (i,j),k=a; f=f'{OUT}/{k}_{i}_{j}.jpg'
    if os.path.exists(f) and os.path.getsize(f)>2000: return 0
    x0,z0=i*S,j*S; w,e=LON0+x0/KX,LON0+(x0+S)/KX; n,s=LAT0-z0/KZ,LAT0-(z0+S)/KZ
    band='&bandIds=3' if k=='n' else '&bandIds=0,1,2'
    u=f'{B}?bbox={w:.8f},{s:.8f},{e:.8f},{n:.8f}&bboxSR=4326&imageSR=4326&size={PX},{PX}&format=jpg&compressionQuality=92{band}&adjustAspectRatio=false&f=image'
    for t in range(4):
        subprocess.run(['curl','-s','-m','120',u,'-o',f+'.t'])
        if os.path.exists(f+'.t') and open(f+'.t','rb').read(2)==b'\xff\xd8': os.rename(f+'.t',f); print(f,flush=True); return 1
        time.sleep(3*(t+1))
    print('FAIL',f,flush=True); return -1
with ThreadPoolExecutor(6) as ex: r=list(ex.map(get,[(p,k) for p in packs for k in 'c']))
print('done',r.count(1),'fail',r.count(-1))

"""2023 Connecticut lidar DEM (0.5 m, NAD83(2011) CT state plane metres, NAVD88 GEOID18) -> game 2 m grid (float32 m).
usage: dem23.py TILE_DIR OUT.npy   (grid: x,z from terrain.bin.json, 7201 x 7201, row = z)"""
import sys,glob,json,math,numpy as np,rasterio
from pyproj import Transformer
from scipy.ndimage import map_coordinates
from concurrent.futures import ThreadPoolExecutor
D,OUT=sys.argv[1:3]; H=json.load(open('/home/user/game/data/terrain.bin.json')); N=7201
KX=math.cos(math.radians(41.58))*111320; KZ=110540
fs=sorted(glob.glob(D+'/*.tif')); d0=rasterio.open(fs[0]); crs=d0.crs
B=[rasterio.open(f).bounds for f in fs]; L=min(b.left for b in B); T=max(b.top for b in B); W=round(max(b.right for b in B)-L); Hh=round(T-min(b.bottom for b in B))
M=np.full((Hh,W),np.nan,np.float32)
def rd(q):
    f,b=q
    with rasterio.open(f) as d: a=d.read(1); a[(a==d.nodata)|(a<-100)|(a>2000)]=np.nan
    a=a[:a.shape[0]//2*2,:a.shape[1]//2*2]; a=(a[::2,::2]+a[1::2,::2]+a[::2,1::2]+a[1::2,1::2])/4
    r=round(T-b.top); c=round(b.left-L); r2=min(Hh,r+a.shape[0]); c2=min(W,c+a.shape[1]); s=M[r:r2,c:c2]; a=a[:r2-r,:c2-c]; m=np.isfinite(a); s[m]=a[m]
with ThreadPoolExecutor(4) as ex: list(ex.map(rd,zip(fs,B)))
print('mosaic',M.shape,'valid',np.isfinite(M).mean())
M=(M[:-1,:-1]+M[1:,:-1]+M[:-1,1:]+M[1:,1:])/4   # value at 1 m pixel corners = 2 m box mean
t=Transformer.from_crs(6318,crs.to_wkt() if crs.to_epsg() is None else crs,always_xy=True)
x=H['x0']+np.arange(N)*2.0; out=np.empty((N,N),np.float32)
for j0 in range(0,N,400):
    z=H['z0']+np.arange(j0,min(N,j0+400))*2.0; X,Z=np.meshgrid(x,z); e,n=t.transform(-72.5+X/KX,41.58-Z/KZ)
    out[j0:j0+len(z)]=map_coordinates(M,[(T-n)-1,(e-L)-1],order=1,mode='constant',cval=np.nan)
np.save(OUT,out); print('nan',np.isnan(out).mean(),np.nanmin(out),np.nanmax(out))

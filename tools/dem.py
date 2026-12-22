# Elevation for Road Rage from AWS Terrain Tiles (Terrarium PNG, zoom 14; US source = USGS 3DEP ~10 m).
# Writes: data/terrain.bin (20 m global grid, int16 decimeters) + data/dem/{rx}_{rz}.bin (10 m regions of 1800 m).
import math, sys, os, json, urllib.request
import numpy as np
from PIL import Image
OUTDIR, META = sys.argv[1], sys.argv[2]
LON0, LAT0 = -72.50, 41.58
KX = math.cos(math.radians(LAT0)) * 111320.0; KZ = 110540.0
m = json.load(open(META)); bx0, bz0, bx1, bz1 = m['bounds']
REG = 1800
x0 = math.floor((bx0 - 300) / 300) * 300; z0 = math.floor((bz0 - 300) / 300) * 300
x1 = x0 + math.ceil((bx1 + 300 - x0) / REG) * REG; z1 = z0 + math.ceil((bz1 + 300 - z0) / REG) * REG
Z = 14; N = 2 ** Z
cache = {}
def tile(tx, ty):
    if (tx, ty) not in cache:
        p = f"/home/user/data/dem/{tx}_{ty}.png"
        if not os.path.exists(p): urllib.request.urlretrieve(f"https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{Z}/{tx}/{ty}.png", p)
        a = np.asarray(Image.open(p).convert('RGB')).astype(np.float64)
        cache[(tx, ty)] = a[:, :, 0] * 256 + a[:, :, 1] + a[:, :, 2] / 256 - 32768
    return cache[(tx, ty)]
def sample(xs, zs):  # xs, zs: 2D arrays of local meters -> heights
    lon = LON0 + xs / KX; lat = LAT0 - zs / KZ
    fx = (lon + 180) / 360 * N * 256; fy = (1 - np.arcsinh(np.tan(np.radians(lat))) / math.pi) / 2 * N * 256
    ix = np.floor(fx - 0.5).astype(int); iy = np.floor(fy - 0.5).astype(int); u = fx - 0.5 - ix; v = fy - 0.5 - iy
    def px(gx, gy):
        out = np.empty(gx.shape)
        tx, ty = gx // 256, gy // 256
        for key in set(zip(tx.ravel().tolist(), ty.ravel().tolist())):
            msk = (tx == key[0]) & (ty == key[1]); a = tile(*key)
            out[msk] = a[gy[msk] - key[1] * 256, gx[msk] - key[0] * 256]
        return out
    return px(ix, iy) * (1 - u) * (1 - v) + px(ix + 1, iy) * u * (1 - v) + px(ix, iy + 1) * (1 - u) * v + px(ix + 1, iy + 1) * u * v
os.makedirs(OUTDIR + '/dem', exist_ok=True)
# global 20 m grid
nx = int((x1 - x0) / 20) + 1; nz = int((z1 - z0) / 20) + 1
X, Zg = np.meshgrid(x0 + np.arange(nx) * 20.0, z0 + np.arange(nz) * 20.0)
G = sample(X, Zg); np.round(G * 10).astype('<i2').tofile(OUTDIR + '/terrain.bin')
# 10 m regions
n = REG // 10 + 1; count = 0
for rx in range(int((x1 - x0) / REG)):
    for rz in range(int((z1 - z0) / REG)):
        X, Zg = np.meshgrid(x0 + rx * REG + np.arange(n) * 10.0, z0 + rz * REG + np.arange(n) * 10.0)
        np.round(sample(X, Zg) * 10).astype('<i2').tofile(f"{OUTDIR}/dem/{rx}_{rz}.bin"); count += 1
hdr = dict(x0=x0, z0=z0, step=20, nx=nx, nz=nz, fine=dict(step=10, size=REG, n=n, rx=int((x1 - x0) / REG), rz=int((z1 - z0) / REG)))
json.dump(hdr, open(OUTDIR + '/terrain.bin.json', 'w'))
print(hdr, 'regions', count, 'min', G.min(), 'max', G.max())

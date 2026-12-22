#!/usr/bin/env python3
"""
Build Road Rage elevation from USGS 3DEP 1 m lidar bare-earth DEM.

Source : USGS 3DEP 1 m DEM, project CT_Statewide_C16 (Connecticut Statewide Lidar 2016,
         QL2, flown Mar-Apr 2016), NAD83 / UTM 18N (EPSG:26918), heights NAVD88 (GEOID12B), metres.
         https://prd-tnm.s3.amazonaws.com/StagedProducts/Elevation/1m/Projects/CT_Statewide_C16/
Run    : python3 -I lidar_dem.py [GAME_DATA_DIR] [RAW_TIF_DIR] [BACKUP_DIR]
         (defaults /home/user/game/data /home/user/lidar/raw /home/user/backup_dem)
         Download tiles first (see download() / need list below), e.g.
           python3 -I lidar_dem.py --download

Outputs (all in the game's local equirectangular frame, see dem.py):
  dem2/{rx}_{rz}.png  2 m grid, 900 m regions, 451x451, shared edges, 16x16 regions.
                      u16 = round(h_m*100) (centimetres, no offset); R = u16>>8, G = u16&255, B = 0.
  dem/{rx}_{rz}.png   10 m grid, 1800 m regions, 181x181 (old encoding: dm + 32768 = R*256+G).
  terrain.png         20 m grid 721x721 (old encoding).
  terrain.bin.json    adds "fine2" and "source"; other keys untouched.

Method:
  1. Mosaic the 1 m UTM tiles (cropped to the game extent + margin), keep a validity mask.
  2. Anti-alias: 2x2 box sum of the 1 m cells (value + count) -> surface sampled at 1 m pixel
     corners, each value being the mean of the 4 surrounding 1 m cells (= a 2 m box filter).
  3. For every game grid node (x,z) -> lon/lat (game projection) -> UTM 18N, bilinear-sample the
     box-filtered sum and count; height = sum/count. Nodes with no valid lidar fall back to the
     old terrarium (AWS terrain tiles z14) value, so there are no holes.
     This gives a global 2 m grid (with a 10 m margin each side).
  4. 10 m and 20 m grids are area averages of the 2 m grid (5x5 box = 10 m footprint;
     11x11 trapezoid with half-weight edges = 20 m footprint), so they match the 2 m data.
Datum note: game lon/lat are treated as NAD83 (null transform, same convention USGS and the
  terrarium tiles use; OSM in the US is mostly traced on NAD83 imagery). Set ITRF_SHIFT=True to
  instead treat game lon/lat as ITRF2014 (~WGS84) -> sampling shifts ~1.1 m (0.4 m E, 1.1 m S).
"""
import math, sys, os, json, glob, urllib.request
import numpy as np
from PIL import Image

LON0, LAT0 = -72.50, 41.58
KX = math.cos(math.radians(LAT0)) * 111320.0
KZ = 110540.0
ITRF_SHIFT = False
SOURCE = "USGS 3DEP 1m DEM, CT_Statewide_C16 (CT Statewide Lidar 2016, QL2), NAVD88"
PROJ_URL = "https://prd-tnm.s3.amazonaws.com/StagedProducts/Elevation/1m/Projects/CT_Statewide_C16/"
TILES = [f"x{x}y{y}" for x in (70, 71) for y in (460, 461, 462)]  # 10 km UTM tiles covering the game grid

args = [a for a in sys.argv[1:] if not a.startswith('--')]
DATA = args[0] if len(args) > 0 else '/home/user/game/data'
RAW = args[1] if len(args) > 1 else '/home/user/lidar/raw'
BACKUP = args[2] if len(args) > 2 else '/home/user/backup_dem'


def download():
    os.makedirs(RAW, exist_ok=True)
    for t in TILES:
        fn = f"USGS_1M_18_{t}_CT_Statewide_C16.tif"
        if not os.path.exists(os.path.join(RAW, fn)):
            print('download', fn)
            urllib.request.urlretrieve(PROJ_URL + 'TIFF/' + fn, os.path.join(RAW, fn))


if '--download' in sys.argv:
    download()

import rasterio
from pyproj import Transformer
from scipy.ndimage import map_coordinates

hdr = json.load(open(os.path.join(BACKUP, 'terrain.bin.json')))  # original header
X0, Z0 = hdr['x0'], hdr['z0']
F = hdr['fine']
EXT = F['size'] * F['rx']                     # 14400 m
assert EXT == F['size'] * F['rz'] and (hdr['nx'] - 1) * hdr['step'] == EXT
S2, R2 = 2, 900
N2 = R2 // S2 + 1                              # 451
NR2 = EXT // R2                                # 16
M = 5                                          # margin in 2 m cells (10 m) for area averaging at edges
NG = EXT // S2 + 1 + 2 * M                     # global 2 m grid incl. margin

# ---------- game grid -> UTM 18N ----------
to_utm = Transformer.from_crs('EPSG:4269', 'EPSG:26918', always_xy=True)  # NAD83 geographic -> UTM 18N
if ITRF_SHIFT:  # game lon/lat = ITRF2014 (~WGS84) -> NAD83(2011), epoch 2016.3, then UTM
    _h = Transformer.from_crs('EPSG:9000', 'EPSG:6318', always_xy=True)
    _u = to_utm

    class _T:
        @staticmethod
        def transform(lo, la):
            a, b, _, _ = _h.transform(lo, la, np.zeros_like(lo), np.full_like(lo, 2016.3))
            return _u.transform(a, b)
    to_utm = _T

gx = X0 + (np.arange(NG) - M) * S2            # local x of global 2 m nodes
gz = Z0 + (np.arange(NG) - M) * S2
lon = LON0 + gx / KX
lat = LAT0 - gz / KZ
LON, LAT = np.meshgrid(lon, lat)              # row = z, col = x
E, N = to_utm.transform(LON, LAT)
del LON, LAT

# ---------- mosaic 1 m tiles over the needed UTM window ----------
tifs = sorted(glob.glob(os.path.join(RAW, '*.tif')))
assert tifs, 'no tiles in ' + RAW
pad = 4
e0 = math.floor(E.min()) - pad; e1 = math.ceil(E.max()) + pad
n0 = math.floor(N.min()) - pad; n1 = math.ceil(N.max()) + pad
ref = rasterio.open(tifs[0]).transform
# align mosaic to the tiles' pixel grid (pixel edges at ref.c + k, ref.f - k)
offx = ref.c - math.floor(ref.c); offy = ref.f - math.floor(ref.f)
left = math.floor(e0) + offx; top = math.ceil(n1) + offy
W = int(math.ceil(e1 - left)) + 1; H = int(math.ceil(top - n0)) + 1
print('mosaic', W, 'x', H, 'left', left, 'top', top)
mos = np.zeros((H, W), np.float32)
val = np.zeros((H, W), np.bool_)
for p in tifs:
    with rasterio.open(p) as f:
        t = f.transform
        c0 = int(round(t.c - left)); r0 = int(round(top - t.f))
        # overlapping window in tile coordinates
        tc0 = max(0, -c0); tr0 = max(0, -r0)
        tc1 = min(f.width, W - c0); tr1 = min(f.height, H - r0)
        if tc1 <= tc0 or tr1 <= tr0:
            continue
        a = f.read(1, window=((tr0, tr1), (tc0, tc1)))
        ok = (a != f.nodata) & np.isfinite(a) & (a > -100) & (a < 2000)
        sl = (slice(r0 + tr0, r0 + tr1), slice(c0 + tc0, c0 + tc1))
        # tiles overlap by 12 px; overlapping values are identical, just write valid ones
        mos[sl][ok] = a[ok]; val[sl] |= ok
        print(os.path.basename(p), 'valid %.4f' % ok.mean())
print('mosaic valid fraction %.5f' % val.mean())

# ---------- 2x2 box (sum and count) located at 1 m pixel corners ----------
v = np.where(val, mos, 0).astype(np.float64)
del mos
Ssum = v[:-1, :-1] + v[1:, :-1] + v[:-1, 1:] + v[1:, 1:]
del v
c = val.astype(np.float32)
Cnt = c[:-1, :-1] + c[1:, :-1] + c[:-1, 1:] + c[1:, 1:]
del c, val
# corner array index (i, j) sits at UTM (left + j + 1, top - i - 1)
fc = (E - left) - 1.0
fr = (top - N) - 1.0
del E, N
coords = np.array([fr.ravel(), fc.ravel()])
s = map_coordinates(Ssum, coords, order=1, mode='nearest')
n = map_coordinates(Cnt, coords, order=1, mode='nearest')
del Ssum, Cnt, coords
G2 = np.full(s.shape, np.nan)
ok = n > 0.5   # need at least half a cell's worth of valid lidar support
G2[ok] = s[ok] / n[ok]
G2 = G2.reshape(NG, NG)
print('2 m nodes without lidar:', int((~np.isfinite(G2)).sum()))


# ---------- terrarium fallback (same as dem.py sample) ----------
def terrarium(xs, zs):
    Z = 14; NT = 2 ** Z; cache = {}

    def tile(tx, ty):
        if (tx, ty) not in cache:
            p = f"/home/user/data/dem/{tx}_{ty}.png"
            if not os.path.exists(p):
                urllib.request.urlretrieve(f"https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{Z}/{tx}/{ty}.png", p)
            a = np.asarray(Image.open(p).convert('RGB')).astype(np.float64)
            cache[(tx, ty)] = a[:, :, 0] * 256 + a[:, :, 1] + a[:, :, 2] / 256 - 32768
        return cache[(tx, ty)]
    lo = LON0 + xs / KX; la = LAT0 - zs / KZ
    fx = (lo + 180) / 360 * NT * 256; fy = (1 - np.arcsinh(np.tan(np.radians(la))) / math.pi) / 2 * NT * 256
    ix = np.floor(fx - 0.5).astype(int); iy = np.floor(fy - 0.5).astype(int); u = fx - 0.5 - ix; w = fy - 0.5 - iy

    def px(qx, qy):
        out = np.empty(qx.shape)
        tx, ty = qx // 256, qy // 256
        for key in set(zip(tx.ravel().tolist(), ty.ravel().tolist())):
            msk = (tx == key[0]) & (ty == key[1]); a = tile(*key)
            out[msk] = a[qy[msk] - key[1] * 256, qx[msk] - key[0] * 256]
        return out
    return px(ix, iy) * (1 - u) * (1 - w) + px(ix + 1, iy) * u * (1 - w) + px(ix, iy + 1) * (1 - u) * w + px(ix + 1, iy + 1) * u * w


bad = ~np.isfinite(G2)
if bad.any():
    rr, cc = np.nonzero(bad)
    G2[rr, cc] = terrarium(gx[cc], gz[rr])
    print('filled', len(rr), 'nodes from terrarium')
assert np.isfinite(G2).all()

# ---------- write dem2 (cm, no offset) ----------
def rgb16(u):
    u = u.astype(np.uint16)
    return np.dstack([(u >> 8).astype(np.uint8), (u & 255).astype(np.uint8), np.zeros(u.shape, np.uint8)])


os.makedirs(os.path.join(DATA, 'dem2'), exist_ok=True)
core = G2[M:M + EXT // S2 + 1, M:M + EXT // S2 + 1]
# cm encoding has no offset: the tidal Connecticut River surface is hydro-flattened at ~0 m NAVD88
# and dips slightly below 0 (min ~-0.12 m); clamp those few nodes to 0 for dem2 only.
print('2 m range %.3f..%.3f m, nodes < 0: %d' % (core.min(), core.max(), int((core < 0).sum())))
assert core.max() * 100 < 65535
for rx in range(NR2):
    for rz in range(NR2):
        blk = core[rz * (N2 - 1): rz * (N2 - 1) + N2, rx * (N2 - 1): rx * (N2 - 1) + N2]
        assert blk.shape == (N2, N2)
        Image.fromarray(rgb16(np.clip(np.round(blk * 100), 0, 65535))).save(os.path.join(DATA, 'dem2', f'{rx}_{rz}.png'), optimize=True)


# ---------- area-averaged 10 m and 20 m grids from the 2 m grid ----------
def box_avg(step):
    k = step // S2                      # 5 (10 m) or 10 (20 m)
    if k % 2 == 1:                       # odd: k samples x 2 m = step footprint
        w = np.ones(k)
    else:                                # even: k+1 samples, half weights at the ends
        w = np.ones(k + 1); w[0] = w[-1] = 0.5
    w /= w.sum(); h = len(w) // 2
    idx = M + np.arange(0, EXT // S2 + 1, k)   # global-grid indices of the coarse nodes
    # separable filter: rows then cols
    A = sum(w[i] * G2[idx + i - h, :] for i in range(len(w)))     # (nc, NG)
    B = sum(w[i] * A[:, idx + i - h] for i in range(len(w)))               # (nc, nc)
    return B


def rgb_dm(h):
    return rgb16(np.round(h * 10) + 32768)


G10 = box_avg(10)                       # 1441 x 1441
G20 = box_avg(20)                       # 721 x 721
assert G20.shape == (hdr['nz'], hdr['nx'])
Image.fromarray(rgb_dm(G20)).save(os.path.join(DATA, 'terrain.png'), optimize=True)
n10 = F['n']
for rx in range(F['rx']):
    for rz in range(F['rz']):
        blk = G10[rz * (n10 - 1): rz * (n10 - 1) + n10, rx * (n10 - 1): rx * (n10 - 1) + n10]
        Image.fromarray(rgb_dm(blk)).save(os.path.join(DATA, 'dem', f'{rx}_{rz}.png'), optimize=True)

out = dict(hdr)
out['fine2'] = {"step": S2, "size": R2, "n": N2, "rx": NR2, "rz": NR2, "enc": "cm"}
out['source'] = SOURCE
json.dump(out, open(os.path.join(DATA, 'terrain.bin.json'), 'w'))
np.save('/home/user/lidar/g2.npy', core.astype(np.float32))   # for QA
np.save('/home/user/lidar/g10.npy', G10.astype(np.float32))
print('done; 2 m range %.2f..%.2f m' % (core.min(), core.max()))

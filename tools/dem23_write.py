"""Write the game's elevation PNGs (2 m, 10 m, 20 m) from the 2023 grid made by dem23.py. usage: dem23_write.py g2.npy GAME_DATA"""
import sys,json,numpy as np
from PIL import Image
from scipy.ndimage import uniform_filter
from concurrent.futures import ThreadPoolExecutor
G=np.load(sys.argv[1]).astype(np.float64); D=sys.argv[2]; H=json.load(open(D+'/terrain.bin.json'))
def rgb(u): u=u.astype(np.int64); return np.stack([u>>8,u&255,np.zeros_like(u)],-1).astype(np.uint8)
def w2(k): rx,rz=k; Image.fromarray(rgb(np.round(G[rz*450:rz*450+451,rx*450:rx*450+451]*100))).save(f'{D}/dem2/{rx}_{rz}.png')
with ThreadPoolExecutor(4) as ex: list(ex.map(w2,[(a,b) for a in range(16) for b in range(16)]))
def avg(m):  # trapezoid box of m cells (m even), centred on each node
    return ((uniform_filter(G,m+1,mode='nearest')*(m+1)**2*1.0))/(m+1)**2
G10=avg(4)[::5,::5]; G20=avg(10)[::10,::10]; dm=lambda h: rgb(np.round(h*10)+32768)
Image.fromarray(dm(G20)).save(D+'/terrain.png')
for rx in range(8):
    for rz in range(8): Image.fromarray(dm(G10[rz*180:rz*180+181,rx*180:rx*180+181])).save(f'{D}/dem/{rx}_{rz}.png')
H['source']='Connecticut 2023 statewide QL1 lidar DEM (CT GIS Office / NOAA 10316), NAVD88'; json.dump(H,open(D+'/terrain.bin.json','w')); print('dem written')

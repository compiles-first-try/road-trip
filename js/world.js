// World: real East Hampton, CT map data (Overture Maps / OpenStreetMap).
// Holds the road graph (for GPS + traffic), spatial lookups, and the tile streamer
// that builds 3D roads/buildings/trees near the player and throws away far tiles.
import * as THREE from 'three';
import * as GFX from './gfx.js';
import { Trails } from './trails.js';
import { MeshBuf, addBuilding } from './buildings.js';
import { guessRoof, joinParts, openPorches } from './roofs.js';
import { wallStyle, roofColour, chimneys, stuccoState, CODE } from './walls.js';

// asphalt as it looks in the aerial photo (fresh black, worn grey), kept dark enough for the lane paint to read
const roadTone = e => { if (!(e.ac >= 0)) return 0; const f = v => Math.round(Math.min(120, Math.max(76, 52 + v * 0.42))); return f(e.ac >> 16) << 16 | f(e.ac >> 8 & 255) << 8 | f(e.ac & 255); };
const ROAD_COLOR = { motorway: 0x34373c, trunk: 0x35383d, primary: 0x3a3d42, secondary: 0x3d4045, tertiary: 0x42454a,
  residential: 0x4a4d52, unclassified: 0x4a4d52, unknown: 0x4e5156, service: 0x5b5d61, track: 0x8a7756 };
const ROAD_Y = { track: 0.03, service: 0.05, unknown: 0.06, unclassified: 0.07, residential: 0.08, tertiary: 0.10,
  secondary: 0.12, primary: 0.13, trunk: 0.14, motorway: 0.15 };
const ROUTE_COST = { motorway: .55, trunk: .6, primary: .65, secondary: .7, tertiary: .8, residential: 1,
  unclassified: 1.05, unknown: 1.2, service: 1.8, track: 3 };
export const CLASS_SPEED = { motorway: 27, trunk: 20, primary: 19, secondary: 17, tertiary: 15, residential: 11,
  unclassified: 11, unknown: 9, service: 6, track: 5 };

const WALLS = {
  shed: [0x8b7d6b, 0x7d8a7a, 0x9a8a72],
  house_s: [0xe3d9c3, 0xc9d6df, 0xeee6d6, 0xbccab2, 0xdcbfae, 0xf1efe8],
  house_m: [0xe8dfca, 0xcad3dd, 0xd9c9a9, 0xb7c4cf, 0xe6d2c0, 0xf4f1ea, 0xa9b9a0],
  house_l: [0xefe8d8, 0xd5dbe2, 0xcbb89c, 0xbfc9b5, 0xf6f3ee],
  bld_s: [0xb8ad9c, 0x9ea8b1, 0xc4b59d, 0xa69a8a],
  bld_m: [0x9aa4ad, 0xb4a48c, 0x8f9aa4],
  bld_t: [0x7f8c99, 0x9a9184],
  bld_vt: [0x6c7a88],
};
export const SPECIAL = {
  gas: { color: 0xd9452b, label: 'GAS + WC', toilet: true, mm: 'FIX' },
  csv: { color: 0xc8102e, label: 'CSV DRIVE-THRU', toilet: false, mm: 'C' },
  food: { color: 0xf2a922, label: 'FOOD + WC', toilet: true },
  store: { color: 0x2e7bd6, label: 'STORE + WC', toilet: true },
  auto: { color: 0x5b6472, label: 'REPAIRS + GARAGE', mm: 'FIX' },
  hard: { color: 0xb5451f, label: 'HARDWARE', mm: 'H' },
  bike: { color: 0x1f9e8f, label: 'BIKES + KARTS', mm: 'BK' },
  wash: { color: 0x2aa7e0, label: 'CAR WASH', mm: 'W' },
  fun: { color: 0x8e3fc0, label: 'BOWLING + WC', toilet: true },
  public: { color: 0x3c5a8a, label: 'FREE WC', toilet: true },
  bargain: { color: 0xd6a312, label: 'BARGAINS', mm: '$' },
  farm: { color: 0x3f9142, label: 'FARM STAND', mm: 'F' },
};

const CELL = 40; // road segment hash cell (m)
const ckey = (cx, cz) => (cx + 2000) * 8192 + (cz + 2000);

function hash(n) { n = (n ^ 61) ^ (n >>> 16); n = n + (n << 3); n = n ^ (n >>> 4); n = Math.imul(n, 0x27d4eb2d); n = n ^ (n >>> 15); return (n >>> 0) / 4294967296; }

// ---------- terrain / road grading constants ----------
const IS_TOUCH = typeof matchMedia !== 'undefined' && (matchMedia('(pointer:coarse)').matches || 'ontouchstart' in window || /[?&]touch/.test(location.search));
const FARST = +((typeof location !== "undefined" && location.search.match(/[?&]far=(\d+)/)) || [])[1] || 0;
const PDS = 4;          // road profile sample spacing (m)
const SHOULDER = 3;     // terrain is flattened to road height this far past the road edge (m)
const BLEND = 6;        // ...then blends back to the natural ground over this distance (m)
const CAMBER = 0.012;   // road crown: drop per metre from the centreline
const RANK = { track: 0, service: 1, unknown: 1, unclassified: 2, residential: 2, tertiary: 3, secondary: 4, primary: 5, trunk: 6, motorway: 7 };
const crown = d => CAMBER * (Math.sqrt(d * d + 0.8) - 0.894); // rounded road crown, no ridge down the middle
const cr = (P, s) => { // P: {n, ds, y, g0, g1}
  let f = s / P.ds; f = f < 0 ? 0 : f > P.n ? P.n : f; const Y = P.y, i = Math.min(P.n - 1, f | 0), u = f - i, b = Y[i], c = Y[i + 1], a = i > 0 ? Y[i - 1] : P.g0, d = i + 2 <= P.n ? Y[i + 2] : P.g1;
  return b + 0.5 * u * (c - a + u * (2 * a - 5 * b + 4 * c - d + u * (3 * (b - c) + d - a)));
};
const JOIN = 5.5;          // overlapping road surfaces melt together over this many metres
const MAXG = 0.15;      // max road grade
const F2MAX = 12;       // max 2 m DEM regions kept in memory
const SKIRT = 1.5;      // terrain patch skirt depth (hides LOD cracks)
const ss3 = t => t * t * (3 - 2 * t);
const wgt = (m, core, b) => m <= core ? 1 : m >= core + b ? 0 : 1 - ss3((m - core) / b);
function bil(a, n, fx, fz) {
  if (fx < 0) fx = 0; else if (fx > n - 1.0001) fx = n - 1.0001;
  if (fz < 0) fz = 0; else if (fz > n - 1.0001) fz = n - 1.0001;
  const i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, o = j * n + i, a0 = a[o], a1 = a[o + 1], a2 = a[o + n], a3 = a[o + n + 1];
  return a0 + (a1 - a0) * u + (a2 - a0) * v + (a0 - a1 - a2 + a3) * u * v;
}

// Elevation tiles are lossless PNGs. Old 20/10 m grids: height in decimeters + 32768 = R*256 + G.
// New 2 m grid ("enc":"cm"): height in centimetres = R*256 + G.
const blobs = new Map(); // last few downloaded sheets (one sheet holds 2 x 2 regions)
function getBlob(url) {
  let p = blobs.get(url); if (!p) { p = fetch(url, { cache: 'no-cache' }).then(r => { if (!r.ok) throw new Error(url); return r.blob(); }); p.catch(() => blobs.delete(url)); blobs.set(url, p); if (blobs.size > 8) blobs.delete(blobs.keys().next().value); } return p;
}
async function loadPx(url, Arr, off, crop) {
  const bm = await createImageBitmap(await getBlob(url), ...(crop || []), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const w = bm.width, h = bm.height, c = document.createElement('canvas'); c.width = w; c.height = h;
  const cx = c.getContext('2d', { willReadFrequently: true }); cx.drawImage(bm, 0, 0); bm.close && bm.close();
  const d = cx.getImageData(0, 0, w, h).data, out = new Arr(w * h);
  for (let i = 0; i < out.length; i++) out[i] = d[i * 4] * 256 + d[i * 4 + 1] - off;
  return out;
}
const loadI16 = url => loadPx(url, Int16Array, 32768);
const loadCm = (url, crop) => loadPx(url, Uint16Array, 0, crop);
function bil2(a, nx, nz, fx, fz) {
  fx = fx < 0 ? 0 : fx > nx - 1.0001 ? nx - 1.0001 : fx; fz = fz < 0 ? 0 : fz > nz - 1.0001 ? nz - 1.0001 : fz;
  const i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, o = j * nx + i, a0 = a[o], a1 = a[o + 1], a2 = a[o + nx], a3 = a[o + nx + 1];
  return a0 + (a1 - a0) * u + (a2 - a0) * v + (a0 - a1 - a2 + a3) * u * v;
}
const TC64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
export class World {
  constructor(scene) {
    this.scene = scene;
    this.tiles = new Map();      // key -> {group, buildings, key}
    this.loading = new Set();
    this.stats = { loaded: 0, buildings: 0, loadsTotal: 0, unloadsTotal: 0 };
    this.perf = { patches: 0, patchMs: 0, patchMax: 0, tiles: 0, tileMs: 0, tileMax: 0, rebuilds: 0, f2: 0 };
    this.touch = IS_TOUCH; this.demVer = 0; this.jobs = new Map();
    this.root = new THREE.Group(); scene.add(this.root);
    this.shadows = false;
    this.roadMat = GFX.roadMaterial(World.asphalt()); this.bldMat = GFX.buildingMaterial(); this.treeMat = GFX.treeMaterial(); this.treeG = GFX.treeGeos();
    this.wireMat = new THREE.LineBasicMaterial({ color: 0x22262a, transparent: true, opacity: 0.75 });
    this.signCache = new Map();
    this.idxCache = new Map();
    this._pumpFn = () => this._pump();
  }
  setTouch(b) { this.touch = !!b; }
  // grey speckled asphalt, near white so the vertex colours (lane paint, kerbs) still show
  static asphalt() {
    const cv = document.createElement('canvas'); cv.width = cv.height = 256; const g = cv.getContext('2d');
    g.fillStyle = '#e6e6e6'; g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 9000; i++) { const v = 170 + Math.random() * 85 | 0; g.fillStyle = `rgba(${v},${v},${v},.55)`; g.fillRect(Math.random() * 256, Math.random() * 256, 1 + Math.random() * 2, 1 + Math.random() * 2); }
    for (let i = 0; i < 14; i++) { g.strokeStyle = 'rgba(90,90,90,.25)'; g.lineWidth = 1; g.beginPath(); let x = Math.random() * 256, y = Math.random() * 256; g.moveTo(x, y); for (let k = 0; k < 6; k++) { x += (Math.random() - .5) * 40; y += (Math.random() - .5) * 40; g.lineTo(x, y); } g.stroke(); }
    const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
  }

  // src (optional): a map built in the browser by live.js ({meta, packs, dem}) instead of the shipped data/ files
  async load(onProgress, src) {
    let m;
    if (src) { m = src.meta; this.livePacks = src.packs; }
    else {
      const res = await fetch('data/meta.json', { cache: 'no-cache' });
      const reader = res.body.getReader(); const chunks = []; let got = 0;
      for (;;) { const { done, value } = await reader.read(); if (done) break; chunks.push(value); got += value.length; onProgress && onProgress(got); }
      const buf = new Uint8Array(got); let o = 0; for (const c of chunks) { buf.set(c, o); o += c.length; }
      m = JSON.parse(new TextDecoder().decode(buf));
    }
    this.trails = new Trails(src ? src.trails : await fetch('data/trails.json', { cache: 'no-cache' }).then(r => r.ok ? r.json() : []).catch(() => []));
    this.slope = m.slope || 0.57; this.meta = m; this.nodes = m.nodes; this.edges = m.edges; this.specials = m.specials; this.dest = m.dest;
    this.tileSize = m.tile; this.pack = m.pack || 3; this.packs = new Map(); this.tileExists = new Set(m.tiles.map(([x, z]) => x + ',' + z));
    if (!m.wt) for (const e of this.edges) e.w = +(e.w * 1.15).toFixed(2); // guessed widths: a little wider for drivability. Surveyed widths (meta.wt) are used as they are
    // edges: cumulative lengths, bbox, bridge/tunnel ranges (metres along the edge)
    for (const e of this.edges) {
      const c = [0]; for (let i = 1; i < e.p.length; i++) c.push(c[i - 1] + Math.hypot(e.p[i][0] - e.p[i - 1][0], e.p[i][1] - e.p[i - 1][1])); e.cum = c; e.L = c[c.length - 1] || 0.1;
      this.setStructs(e);
    }
    // a long road is drawn in stretches, each by the tile it lies in, so it never vanishes far from where it starts
    this.cuts = new Map(); this.isCut = new Set();
    this.edges.forEach((e, ei) => {
      if (e.L < 350) return; this.isCut.add(ei); const n = Math.ceil(e.L / 200);
      for (let i = 0; i < n; i++) { const q = this.ptAt(e, e.L * (i + 0.5) / n), k = Math.floor(q.x / this.tileSize) + ',' + Math.floor(q.z / this.tileSize); let l = this.cuts.get(k); if (!l) this.cuts.set(k, l = []); l.push([ei, i ? e.L * i / n : 0, i < n - 1 ? e.L * (i + 1) / n : e.L]); this.tileExists.add(k); }
    });
    // adjacency
    this.adj = this.nodes.map(() => []);
    this.edges.forEach((e, i) => { this.adj[e.a].push({ e: i, dir: 1, to: e.b }); this.adj[e.b].push({ e: i, dir: -1, to: e.a, against: e.o }); });
    this.findThru(); this.edges.forEach((e, i) => { e.id = i; e.sa = this.adj[e.a].length > 2 && !this.partner(e, e.a); e.sb = this.adj[e.b].length > 2 && !this.partner(e, e.b); }); // side-road ends
    // where 3+ roads meet, side roads lie on the main road's surface out to the widest road's edge
    this.nodeJ = new Float32Array(this.nodes.length); this.nH = new Float32Array(this.nodes.length); this.nHv = new Int32Array(this.nodes.length).fill(-1);
    this.adj.forEach((l, n) => { if (l.length >= 3) this.nodeJ[n] = Math.max(...l.map(a => this.edges[a.e].w / 2)) + 1; });
    // narrow forks: two roads leaving a node at a small angle overlap for a while; keep both level with the node until they separate
    const dirFrom = (e, atA) => { const L = Math.min(10, e.L), c = e.cum, p = e.p; let i = 1; const s = atA ? L : e.L - L; while (i < c.length - 1 && c[i] < s) i++; const t = Math.min(1, Math.max(0, (s - c[i - 1]) / ((c[i] - c[i - 1]) || 1e-6))), x = p[i - 1][0] + (p[i][0] - p[i - 1][0]) * t, z = p[i - 1][1] + (p[i][1] - p[i - 1][1]) * t, o = atA ? p[0] : p[p.length - 1], l = Math.hypot(x - o[0], z - o[1]) || 1; return [(x - o[0]) / l, (z - o[1]) / l]; };
    for (const e of this.edges) { e.Ja = this.nodeJ[e.a]; e.Jb = this.nodeJ[e.b]; }
    this.adj.forEach(l => {
      if (l.length < 2) return; const ends = l.map(a => { const e = this.edges[a.e], atA = a.dir > 0; return { e, atA, d: dirFrom(e, atA) }; });
      for (const u of ends) for (const v of ends) {
        if (u === v || (u.e === v.e && u.atA === v.atA)) continue; const cos = u.d[0] * v.d[0] + u.d[1] * v.d[1]; if (cos <= 0.05) continue;
        const sin = Math.sqrt(Math.max(1e-4, 1 - cos * cos)), J = Math.min(40, Math.min(u.e.L * 0.45, (u.e.w + v.e.w) / 2 / sin));
        if (u.atA) u.e.Ja = Math.max(u.e.Ja, J); else u.e.Jb = Math.max(u.e.Jb, J);
      }
    });
    // main connected component
    const comp = new Int32Array(this.nodes.length).fill(-1); let best = 0, bestSize = 0, c = 0;
    for (let s = 0; s < this.nodes.length; s++) {
      if (comp[s] >= 0) continue; const st = [s]; comp[s] = c; let size = 0;
      while (st.length) { const u = st.pop(); size++; for (const a of this.adj[u]) if (comp[a.to] < 0) { comp[a.to] = c; st.push(a.to); } }
      if (size > bestSize) { bestSize = size; best = c; } c++;
    }
    this.main = comp.map(x => x === best ? 1 : 0);
    // segment hash
    this.segHash = new Map(); this.wide = 0; // wide: half the width of the widest road
    this.edges.forEach((e, ei) => {
      const pad = e.w / 2 + 2; this.wide = Math.max(this.wide, e.w / 2);
      for (let si = 1; si < e.p.length; si++) {
        const [x1, z1] = e.p[si - 1], [x2, z2] = e.p[si];
        const cx0 = Math.floor((Math.min(x1, x2) - pad) / CELL), cx1 = Math.floor((Math.max(x1, x2) + pad) / CELL);
        const cz0 = Math.floor((Math.min(z1, z2) - pad) / CELL), cz1 = Math.floor((Math.max(z1, z2) + pad) / CELL);
        for (let cx = cx0; cx <= cx1; cx++) for (let cz = cz0; cz <= cz1; cz++) {
          const k = ckey(cx, cz); let l = this.segHash.get(k); if (!l) this.segHash.set(k, l = []); l.push(ei, si);
        }
      }
    });
    // node hash
    this.nodeHash = new Map();
    this.nodes.forEach(([x, z], i) => { if (!this.main[i]) return; const k = ckey(Math.floor(x / 100), Math.floor(z / 100)); let l = this.nodeHash.get(k); if (!l) this.nodeHash.set(k, l = []); l.push(i); });
    if (src) { const { regions, f2, ...D } = src.dem; this.dem = D; }
    else try {
      const [hdr, bin] = await Promise.all([fetch('data/terrain.bin.json', { cache: 'no-cache' }).then(r => r.json()), loadI16('data/terrain.png')]);
      this.dem = { ...hdr, a: bin };
    } catch (e) { console.warn('no terrain', e); this.dem = null; }
    this.terr = new Map(); this.fine = new Map(); this.fineP = new Map(); this.fine2 = new Map(); this.f2 = null;
    if (this.dem) {
      const F = this.dem.fine; this.f1arr = F ? new Array(F.rx * F.rz) : [];
      if (src && F) for (const [k, b] of src.dem.regions) { const [rx, rz] = k.split('_').map(Number); this.fine.set(k, b); this.f1arr[rz * F.rx + rx] = b; this.fineP.set(k, Promise.resolve()); }
      // 2 m lidar grid: data/dem2 when the header has "fine2"; ?dem2=<dir> loads data/<dir>/fine2.json instead; ?dem2=off disables it
      const q = new URLSearchParams(location.search).get('dem2');
      try {
        if (q && q !== 'off' && q !== '0') { const dir = 'data/' + q.replace(/[^\w-]/g, ''); const h2 = await fetch(dir + '/fine2.json').then(r => r.ok ? r.json() : null); if (h2) this.f2 = { ...h2, dir }; }
        else if (!q && !src && this.dem.fine2) this.f2 = { dir: 'data/dem2', ...this.dem.fine2 };
      } catch (e) { console.warn('no fine2', e); }
      if (src && src.dem.f2 && q !== 'off') this.f2 = src.dem.f2;
      if (this.f2) { this.f2arr = new Array(this.f2.rx * this.f2.rz); this.f2st = new Map(); }
    }
    this.aer = (src ? src.aer : m.aer) || null; this.aerP = new Map();
    this.buildWater(); this.buildGround(); const A = this.aer;
    if (A && A.live) A.attach(this); else if (A && A.over) fetch(A.over, { cache: 'no-cache' }).then(r => r.blob()).then(b => createImageBitmap(b)).then(img => this.setOverview(img, A.x0, A.z0, A.osize)).catch(() => { });
  }
  // ---------- aerial photo colours (aerial.js) ----------
  // the piece of the shipped photo sheet under one tile, or null
  photoOf(x, z) {
    const A = this.aer, T = this.tileSize; if (!A || A.live) return Promise.resolve(null);
    const i = Math.floor((x * T - A.x0) / A.size), j = Math.floor((z * T - A.z0) / A.size), k = i + '_' + j;
    let p = this.aerP.get(k); if (!p) { if (this.aerP.size > 5) this.aerP.delete(this.aerP.keys().next().value); p = fetch(`${A.dir}/${k}.jpg`, { cache: 'no-cache' }).then(r => { if (!r.ok) throw new Error('no photo ' + k); return r.blob(); }).then(b => createImageBitmap(b)).catch(() => null); this.aerP.set(k, p); }
    const s = A.px / A.size; return p.then(img => img && { img, sx: (x * T - A.x0 - i * A.size) * s, sy: (z * T - A.z0 - j * A.size) * s, sw: T * s });
  }
  // new colours or trees arrived for a loaded tile (live towns): repaint its ground and rebuild its meshes when there is time
  refreshTile(k) {
    const t = this.tiles.get(k); if (!t) return; const p = Math.hypot((t.x + .5) * this.tileSize - this.car[0], (t.z + .5) * this.tileSize - this.car[1]);
    t.sig = null; this.jobs.set('B' + k, { p: 40 + p, run: () => this.rebuildTile(k) }); // no sig: update() queues it again if it clears the job list first
    this.jobs.set('G' + k, { p: 60 + p, run: () => { const c = this.terr.get(k), g0 = t.gm, x0 = t.gtex; t.gm = null; const m = this.cellMat(t.x, t.z); if (c && m) c.traverse(o => { if (o.isMesh) o.material = m; }); if (g0) { g0.dispose(); x0.dispose(); } } });
  }
  // the whole map in one small photo colours the land beyond the loaded tiles
  setOverview(img, x0, z0, size) { const t = new THREE.Texture(img); t.flipY = false; t.anisotropy = 4; t.needsUpdate = true; for (const m of [this.groundMat, this.farMat]) if (m) { const u = m.userData.u; u.uSpl.value = t; u.uO.value.set(x0, z0, size); } }
  setStructs(e) {
    const r = [];
    for (const [k, list] of [[1, e.br], [2, e.tu]]) if (Array.isArray(list)) for (const it of list) {
      if (!Array.isArray(it) || it.length < 2) continue; const s0 = Math.max(0, Math.min(it[0], it[1])) * e.L, s1 = Math.min(1, Math.max(it[0], it[1])) * e.L;
      if (s1 - s0 > 0.5) r.push({ s0, s1, k });
    }
    e.rng = r.length ? r.sort((a, b) => a.s0 - b.s0) : null; e.pv = -1;
  }
  kindAt(e, s) { const r = e.rng; if (!r) return 0; for (let i = 0; i < r.length; i++) if (s >= r[i].s0 && s <= r[i].s1) return r[i].k; return 0; }

  // ---------- elevation (meters) from the real terrain grids, bilinear ----------
  // best available: 2 m lidar regions (900 m, streamed near the car) > 10 m regions (1.8 km) > the always-there 20 m grid
  demRegion(x, z) { const D = this.dem, F = D.fine; return [Math.floor((x - D.x0) / F.size), Math.floor((z - D.z0) / F.size)]; }
  ensureDem(x, z) {
    if (!this.dem || !this.dem.fine) return Promise.resolve();
    const p2 = this.ensureDem2(x, z);
    const [rx, rz] = this.demRegion(x, z), F = this.dem.fine; if (!isFinite(rx) || !isFinite(rz) || rx < 0 || rz < 0 || rx >= F.rx || rz >= F.rz) return p2;
    const k = rx + '_' + rz; let p = this.fineP.get(k);
    if (!p) { p = loadI16(`data/dem/${k}.png`).then(b => { this.fine.set(k, b); this.f1arr[rz * F.rx + rx] = b; this.demVer++; }).catch(() => { }); this.fineP.set(k, p); }
    return Promise.all([p, p2]);
  }
  ensureDem2(x, z) {
    const F = this.f2; if (!F) return Promise.resolve();
    const D = this.dem, rx = Math.floor((x - D.x0) / F.size), rz = Math.floor((z - D.z0) / F.size);
    return this.ensureDem2R(rx, rz);
  }
  ensureDem2R(rx, rz) {
    const F = this.f2; if (!F || !(rx >= 0 && rz >= 0 && rx < F.rx && rz < F.rz)) return Promise.resolve();
    const i = rz * F.rx + rx; let s = this.f2st.get(i);
    if (!s) {
      s = { st: 'p', rx, rz }; this.f2st.set(i, s);
      s.p = (F.load ? F.load(rx, rz) : (F.quad ? loadCm(`${F.dir}/${rx >> 1}_${rz >> 1}.png`, [(rx & 1) * F.n, (rz & 1) * F.n, F.n, F.n]) : loadCm(`${F.dir}/${rx}_${rz}.png`))).then(b => {
        if (this.f2st.get(i) !== s) return; if (b.length !== F.n * F.n) throw new Error('bad dem2 size');
        this.f2arr[i] = b; this.fine2.set(rx + '_' + rz, b); s.st = 'ok'; this.demVer++; this.perf.f2++;
      }).catch(() => { s.st = 'x'; });
    }
    return s.p;
  }
  // fetch 2 m regions around the car and the look-ahead point; keep at most F2MAX
  prefetch2(px, pz, ax, az, R) {
    const F = this.f2, D = this.dem, want = new Set();
    const add = (cx, cz, r) => {
      for (let rx = Math.floor((cx - r - D.x0) / F.size); rx <= Math.floor((cx + r - D.x0) / F.size); rx++)
        for (let rz = Math.floor((cz - r - D.z0) / F.size); rz <= Math.floor((cz + r - D.z0) / F.size); rz++) {
          if (rx < 0 || rz < 0 || rx >= F.rx || rz >= F.rz) continue;
          const x0 = D.x0 + rx * F.size, z0 = D.z0 + rz * F.size, dx = Math.max(x0 - cx, 0, cx - x0 - F.size), dz = Math.max(z0 - cz, 0, cz - z0 - F.size);
          if (dx * dx + dz * dz <= r * r) want.add(rz * F.rx + rx);
        }
    };
    add(px, pz, R); add(ax, az, 300);
    const dist = i => { const s = i % F.rx, t = Math.floor(i / F.rx); return Math.hypot(D.x0 + (s + .5) * F.size - px, D.z0 + (t + .5) * F.size - pz); };
    [...want].sort((a, b) => dist(a) - dist(b)).forEach(i => this.ensureDem2R(i % F.rx, Math.floor(i / F.rx)));
    if (this.f2st.size > F2MAX) {
      const drop = [...this.f2st.keys()].filter(i => !want.has(i) && this.f2st.get(i).st !== 'p').sort((a, b) => dist(b) - dist(a));
      for (const i of drop.slice(0, this.f2st.size - F2MAX)) { const s = this.f2st.get(i); this.f2st.delete(i); if (this.f2arr[i]) { this.f2arr[i] = null; this.fine2.delete(s.rx + '_' + s.rz); this.demVer++; } }
    }
  }
  // which data level covers a point: 2 = 2 m, 1 = 10 m, 0 = 20 m
  qAt(x, z) {
    const D = this.dem; if (!D) return 0; const F2 = this.f2;
    if (F2) { const rx = Math.floor((x - D.x0) / F2.size), rz = Math.floor((z - D.z0) / F2.size); if (rx >= 0 && rz >= 0 && rx < F2.rx && rz < F2.rz && this.f2arr[rz * F2.rx + rx]) return 2; }
    const F = D.fine; if (F) { const rx = Math.floor((x - D.x0) / F.size), rz = Math.floor((z - D.z0) / F.size); if (rx >= 0 && rz >= 0 && rx < F.rx && rz < F.rz && this.f1arr[rz * F.rx + rx]) return 1; }
    return 0;
  }
  // signature of the data covering a box: meshes rebuild when it changes
  sigBox(x0, z0, x1, z1) {
    let s = ''; const nx = Math.ceil((x1 - x0) / 400), nz = Math.ceil((z1 - z0) / 400);
    for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) s += this.qAt(x0 + (x1 - x0) * i / nx, z0 + (z1 - z0) * j / nz);
    return s;
  }
  // raw bare-earth height
  hRaw(x, z) {
    const D = this.dem; if (!D) return 0;
    const F2 = this.f2;
    if (F2) {
      const rx = Math.floor((x - D.x0) / F2.size), rz = Math.floor((z - D.z0) / F2.size);
      if (rx >= 0 && rz >= 0 && rx < F2.rx && rz < F2.rz) { const a = this.f2arr[rz * F2.rx + rx]; if (a) return bil(a, F2.n, (x - D.x0 - rx * F2.size) / F2.step, (z - D.z0 - rz * F2.size) / F2.step) * 0.01; }
    }
    const F = D.fine;
    if (F) {
      const rx = Math.floor((x - D.x0) / F.size), rz = Math.floor((z - D.z0) / F.size);
      if (rx >= 0 && rz >= 0 && rx < F.rx && rz < F.rz) { const a = this.f1arr[rz * F.rx + rx]; if (a) return bil(a, F.n, (x - D.x0 - rx * F.size) / F.step, (z - D.z0 - rz * F.size) / F.step) * 0.1; }
    }
    if (D.nx !== D.nz) return bil2(D.a, D.nx, D.nz, (x - D.x0) / D.step, (z - D.z0) / D.step) * 0.1;
    return bil(D.a, D.nx, (x - D.x0) / D.step, (z - D.z0) / D.step) * 0.1;
  }
  // graded road profile along an edge: centreline samples every ~4 m, smoothed, grade-limited, straight decks over bridges / through tunnels.
  // At a join the main road keeps its own slope and runs straight through; the other roads bend to meet its surface.
  // thru[node] = the two arms that carry on into each other (best class, then straightest), or null
  findThru() {
    this.thru = this.adj.map((L, n) => {
      if (L.length < 2) return null; const A = L.map(a => { const e = this.edges[a.e], p = this.pointOnEdge(e, Math.min(8, e.L), a.dir), o = this.nodes[n], dx = p.x - o[0], dz = p.z - o[1], l = Math.hypot(dx, dz) || 1; return { e, dir: a.dir, dx: dx / l, dz: dz / l, r: RANK[e.c] ?? 2 }; });
      let best = null, bs = -Infinity;
      for (let i = 0; i < A.length; i++) for (let k = i + 1; k < A.length; k++) {
        const a = A[i], b = A[k]; if (a.e === b.e) continue; const cos = a.dx * b.dx + a.dz * b.dz, sc = Math.min(a.r, b.r) * 2 - cos * 3 + (a.e.n && a.e.n === b.e.n ? 1.5 : 0) + (a.e.w + b.e.w) * 0.02;
        if ((cos < -0.3 || L.length === 2) && sc > bs) { bs = sc; best = [a, b]; }
      }
      return best;
    });
  }
  // the arm that carries on from edge e at node n, or null
  partner(e, n) { const t = this.thru[n]; return !t ? null : t[0].e === e ? t[1] : t[1].e === e ? t[0] : null; }
  rawAt(e, dir, s) { const p = this.pointOnEdge(e, Math.min(e.L, s), dir); return this.hRaw(p.x, p.z); }
  // smoothed ground height of a node, taken along its main road
  nodeH(n) {
    if (this.nHv[n] === this.demVer) return this.nH[n];
    const T = this.thru[n] || (this.adj[n].length === 1 ? [{ e: this.edges[this.adj[n][0].e], dir: this.adj[n][0].dir }] : null), o = this.nodes[n]; let y;
    if (!T) y = this.hRaw(o[0], o[1]);
    else { const w = [5, 4, 3, 2, 1], c = this.hRaw(o[0], o[1]); y = c * 5; for (let k = 1; k < 5; k++) { const a = this.rawAt(T[0].e, T[0].dir, k * PDS); y += w[k] * (a + (T[1] ? this.rawAt(T[1].e, T[1].dir, k * PDS) : a)); } y /= 25; }
    this.nHv[n] = this.demVer; return (this.nH[n] = y);
  }
  // first pass: every edge on its own ground, continuous through the nodes it passes straight across
  prof0(e) {
    if (e.pv0 === this.demVer) return e.pr0;
    const L = e.L, n = Math.max(1, Math.ceil(L / PDS)), ds = L / n, p = e.p, c = e.cum, X = 4, N = n + 1 + 2 * X;
    let a = new Float32Array(N), b = new Float32Array(N);
    for (let i = 0, seg = 1; i <= n; i++) {
      const s = i * ds; while (seg < c.length - 1 && c[seg] < s) seg++;
      const l = c[seg] - c[seg - 1] || 1e-6, t = Math.min(1, Math.max(0, (s - c[seg - 1]) / l));
      a[i + X] = this.hRaw(p[seg - 1][0] + (p[seg][0] - p[seg - 1][0]) * t, p[seg - 1][1] + (p[seg][1] - p[seg - 1][1]) * t);
    }
    const straight = (y, o) => { if (e.rng) for (const r of e.rng) { const i0 = Math.max(0, Math.floor(r.s0 / ds)), i1 = Math.min(n, Math.ceil(r.s1 / ds)); for (let i = i0 + 1; i < i1; i++) y[o + i] = y[o + i0] + (y[o + i1] - y[o + i0]) * (i - i0) / (i1 - i0); } };
    straight(a, X); const qa = this.partner(e, e.a), qb = this.partner(e, e.b);
    for (let k = 1; k <= X; k++) { a[X - k] = qa ? this.rawAt(qa.e, qa.dir, k * ds) : a[X + Math.min(n, k)]; a[X + n + k] = qb ? this.rawAt(qb.e, qb.dir, k * ds) : a[X + n - Math.min(n, k)]; }
    for (let pass = 0; pass < 2; pass++) { // two box passes, radius 2 samples (~±8 m)
      for (let i = 0; i < N; i++) { let sum = 0; for (let j = i - 2; j <= i + 2; j++) sum += a[j < 0 ? 0 : j >= N ? N - 1 : j]; b[i] = sum / 5; }
      const t = a; a = b; b = t;
    }
    const y = a.slice(X, X + n + 1), da = this.nodeH(e.a) - y[0], db = this.nodeH(e.b) - y[n], R = Math.min(18, L), lock = new Uint8Array(n + 1); lock[0] = lock[n] = 1;
    for (let i = 0; i <= n; i++) { const s = i * ds; y[i] += (s < R ? da * ss3(1 - s / R) : 0) + (L - s < R ? db * ss3(1 - (L - s) / R) : 0); }
    this.limit(y, lock, n, ds); straight(y, 0);
    e.pr0 = { n, ds, y }; e.pv0 = this.demVer; return e.pr0;
  }
  limit(y, lock, n, ds) {
    const g = MAXG * ds;
    for (let it = 0; it < 8; it++) {
      let ch = false;
      for (let i = 1; i <= n; i++) {
        const dy = y[i] - y[i - 1], ad = Math.abs(dy); if (ad <= g + 1e-4) continue;
        const ex = (ad - g) * Math.sign(dy); ch = true;
        if (!lock[i - 1] && !lock[i]) { y[i - 1] += ex / 2; y[i] -= ex / 2; } else if (!lock[i]) y[i] -= ex; else if (!lock[i - 1]) y[i - 1] += ex;
      }
      if (!ch) break;
    }
  }
  // where a small road runs over a bigger one without a mapped join (parking lanes beside a street), it takes the bigger one's height
  overlaps(e, B) {
    if (e.ov) return e.ov; const o = [], r = RANK[e.c] ?? 2, id = e.id;
    for (let i = 1; i < B.n; i++) {
      if (e.rng && this.kindAt(e, i * B.ds)) continue; const q = this.pointOnEdge(e, i * B.ds, 1), l = this.segHash.get(ckey(Math.floor(q.x / CELL), Math.floor(q.z / CELL))) || []; let b = null;
      for (let k = 0; k < l.length; k += 2) {
        const f = this.edges[l[k]], fr = RANK[f.c] ?? 2; if (f === e || fr < r || (fr === r && l[k] > id) || f.a === e.a || f.a === e.b || f.b === e.a || f.b === e.b) continue;
        const [x1, z1] = f.p[l[k + 1] - 1], [x2, z2] = f.p[l[k + 1]], dx = x2 - x1, dz = z2 - z1, t = Math.max(0, Math.min(1, ((q.x - x1) * dx + (q.z - z1) * dz) / (dx * dx + dz * dz || 1e-6))), d = Math.hypot(q.x - x1 - dx * t, q.z - z1 - dz * t), m = d - f.w / 2; if (m > JOIN || (b && m >= b.m)) continue;
        const s = f.cum[l[k + 1] - 1] + (f.cum[l[k + 1]] - f.cum[l[k + 1] - 1]) * t; if (f.rng && this.kindAt(f, s)) continue; b = { i, e: f, s, m, d: Math.min(d, f.w / 2), w: ss3(1 - Math.max(0, m) / JOIN) };
      }
      if (b) o.push(b);
    }
    return (e.ov = o);
  }
  // height of the main road's surface near node n, at a point beside or on it
  thruY(n, x, z) {
    const T = this.thru[n], o = this.nodes[n]; if (!T) return this.nodeH(n);
    const px = x - o[0], pz = z - o[1], u = px * T[0].dx + pz * T[0].dz, v = px * T[1].dx + pz * T[1].dz, t = u >= v ? T[0] : T[1], s = Math.max(0, Math.min(t.e.L, u >= v ? u : v)), q = this.pointOnEdge(t.e, s, t.dir), d = Math.hypot(x - q.x, z - q.z);
    const P = t.e.pv === this.demVer || !t.e.busy ? this.prof(t.e) : this.prof0(t.e); if (P.g0 === undefined) this.ghosts(t.e, P);
    return cr(P, t.dir > 0 ? s : t.e.L - s) - crown(Math.min(d, t.e.w / 2));
  }
  prof(e) {
    if (e.pv === this.demVer) return e.pr; const B = this.prof0(e), { n, ds } = B;
    const ja = e.sa, jb = e.sb;
    const ov = this.overlaps(e, B); if (!ja && !jb && !ov.length) { e.pr = B; e.pv = this.demVer; return B; }
    e.busy = true; const y = B.y.slice(), L = e.L, R = 30, lock = new Uint8Array(n + 1); lock[0] = lock[n] = 1;
    for (let i = 0; i <= n; i++) {
      const s = i * ds; let fa = !ja ? 0 : s <= e.Ja ? 1 : s >= e.Ja + R ? 0 : ss3(1 - (s - e.Ja) / R), fb = !jb ? 0 : L - s <= e.Jb ? 1 : L - s >= e.Jb + R ? 0 : ss3(1 - (L - s - e.Jb) / R); 
      { const h = Math.max(1, L * 0.5); fa *= ss3(Math.min(1, (L - s) / h)); fb *= ss3(Math.min(1, s / h)); } if (!fa && !fb) continue; // never lift the far end off its own node
      if (e.rng && this.kindAt(e, s)) continue; const q = this.pointOnEdge(e, s, 1);
      if (fa + fb > 1) { const k = 1 / (fa + fb); fa *= k; fb *= k; }
      if (fa === 1 || fb === 1) lock[i] = 1; const o = B.y[i]; y[i] = o + (fa ? fa * (this.thruY(e.a, q.x, q.z) - o) : 0) + (fb ? fb * (this.thruY(e.b, q.x, q.z) - o) : 0);
    }
    for (const o of ov) if (!lock[o.i] && !o.e.busy) y[o.i] += (this.profY(o.e, o.s) - crown(o.d) - y[o.i]) * o.w;
    for (let k = 0; k < 2; k++) { let q = y[0]; for (let i = 1; i < n; i++) { const o = y[i]; if (!lock[i] && !(e.rng && this.kindAt(e, i * ds))) y[i] = (q + 2 * o + y[i + 1]) / 4; q = o; } }
    this.limit(y, lock, n, ds); e.busy = false; e.pr = { n, ds, y }; e.pv = this.demVer; return e.pr;
  }
  // smooth curve (Catmull-Rom) through the profile samples; ghosts carry it across the node into the next piece of the same road
  profY(e, s) {
    const P = this.prof(e); if (P.g0 === undefined) this.ghosts(e, P); return cr(P, s);
  }
  profX(e, s) {
    if (s >= 0 && s <= e.L) return this.profY(e, s); const a = s < 0 ? 0 : e.L, o = Math.max(-JOIN * 2, Math.min(JOIN * 2, s - a)), k = Math.min(1, e.L / 2), y = this.profY(e, a);
    return y + (s < 0 ? this.profY(e, k) - y : y - this.profY(e, e.L - k)) / k * o;
  }
  ghosts(e, P) {
    const { y, n, ds } = P, g = (nd, i0, i1) => { const q = this.partner(e, nd); if (!q || q.e.busy) return 2 * y[i0] - y[i1]; const Q = this.prof(q.e), t = Math.min(Q.n * Q.ds, ds) / Q.ds, f = q.dir > 0 ? t : Q.n - t, i = Math.min(Q.n - 1, f | 0); return Q.y[i] + (Q.y[i + 1] - Q.y[i]) * (f - i); };
    P.g0 = 2 * y[0] - y[1]; P.g1 = 2 * y[n] - y[n - 1]; // straight on, in case a neighbour asks for this road while we ask for it
    const a = g(e.a, 0, 1), b = g(e.b, n, n - 1); P.g0 = a; P.g1 = b;
  }
  // road influence at a point: every graded road near it (nb) and the bridge/tunnel deck (se). m = distance past the road's edge, negative on the road
  _scan(x, z) {
    const r = this._r || (this._r = { E: [], M: [], S: [], D: [], L: [], Q: [], P: [] }), lim = SHOULDER + BLEND, cx = Math.floor(x / CELL), cz = Math.floor(z / CELL), E = this.edges;
    r.be = null; r.bm = lim; r.se = null; r.sm = 0.3; let nb = 0;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const l = this.segHash.get(ckey(cx + i, cz + j)); if (!l) continue;
      for (let k = 0; k < l.length; k += 2) {
        const e = E[l[k]], si = l[k + 1], hw = e.w * 0.5, P1 = e.p[si - 1], P2 = e.p[si];
        const dx = P2[0] - P1[0], dz = P2[1] - P1[1], len2 = dx * dx + dz * dz || 1e-6;
        const t0 = ((x - P1[0]) * dx + (z - P1[1]) * dz) / len2, t = t0 < 0 ? 0 : t0 > 1 ? 1 : t0;
        const ex = x - P1[0] - dx * t, ez = z - P1[1] - dz * t, d2 = ex * ex + ez * ez, R = hw + lim; if (d2 >= R * R) continue;
        const d = Math.sqrt(d2), m = d - hw; if (m >= r.bm + JOIN && (m >= r.sm || !e.rng)) continue;
        const sl = e.cum[si] - e.cum[si - 1], s = e.cum[si - 1] + sl * t, kind = e.rng ? this.kindAt(e, s) : 0;
        if (!kind) { let dup = false; for (let q = 0; q < nb; q++) if (r.P[q] === P1) { dup = true; break; } if (dup) continue; r.P[nb] = P1; // (a piece can sit in several hash cells)
          // one entry per straight piece: s runs on past its ends, so neighbouring pieces agree on the slope
          r.E[nb] = e; r.M[nb] = m; r.S[nb] = e.cum[si - 1] + sl * t0; r.D[nb] = Math.abs(dx * (z - P1[1]) - dz * (x - P1[0])) / Math.sqrt(len2); r.L[nb] = Math.min(8, sl) + 0.01; r.Q[nb] = s; nb++;
          if (m < r.bm) { r.bm = m; r.be = e; r.bs = s; r.bd = d; }
        } else if (m < r.sm) { r.sm = m; r.se = e; r.ss = s; r.sd = d; }
      }
    }
    r.nb = nb; return r;
  }
  // height of the road surface after a _scan. Where roads overlap they melt into each other, so there is never a step between two of them
  _roadY(r) {
    if (r.nb === 1) return this.profX(r.E[0], r.S[0]) - crown(Math.min(r.D[0], r.E[0].w * 0.5));
    let y = 0, W = 0; for (let q = 0; q < r.nb; q++) {
      const e = r.E[q], s = r.Q[q]; let m = r.M[q] - r.bm; if (m >= JOIN) continue;
      if (e !== r.be) { if (e.sa && s < e.Ja) m += JOIN * ss3(1 - s / e.Ja); if (e.sb && e.L - s < e.Jb) m += JOIN * ss3(1 - (e.L - s) / e.Jb); if (m >= JOIN) continue; } // the end of a side road lies under the main road
      const u = 1 - m / JOIN, w = u * u * (3 - 2 * u) * r.L[q]; W += w; y += w * (this.profX(e, r.S[q]) - crown(Math.min(r.D[q], e.w * 0.5)));
    }
    return W ? y / W : this.profY(r.be, r.bs) - crown(Math.min(r.bd, r.be.w * 0.5));
  }
  // terrain surface as rendered: natural ground, flattened/blended into graded roads (bridges excluded)
  hGround(x, z) {
    const raw = this.hRaw(x, z); if (!this.dem || !this.segHash) return raw;
    const r = this._scan(x, z); if (!r.be) return raw;
    return raw + (this._roadY(r) - raw) * wgt(r.bm, SHOULDER, BLEND);
  }
  // drivable surface height: terrain, graded roads, bridge decks. Optional yHint picks deck vs ground under a bridge.
  h(x, z, yHint) {
    const D = this.dem; if (!D) return 0;
    const raw = this.hRaw(x, z); if (!this.segHash) return raw;
    const r = this._scan(x, z); let y = raw;
    if (r.be) y = raw + (this._roadY(r) - raw) * wgt(r.bm, SHOULDER, BLEND);
    if (r.se) { const sy = this.profY(r.se, r.ss) - crown(Math.min(r.sd, r.se.w * 0.5)); if (yHint === undefined || Math.abs(sy - yHint) < Math.abs(y - yHint) + 0.5) y = sy; }
    return y;
  }
  // graded road surface height at a point on a road (or bridge), null if not on a road
  roadH(x, z) {
    if (!this.dem || !this.segHash) return null; const r = this._scan(x, z);
    if (r.se) return this.profY(r.se, r.ss) - crown(Math.min(r.sd, r.se.w * 0.5));
    if (r.be && r.bm <= 0) return this._roadY(r);
    return null;
  }
  // ---------- queries ----------
  roadQuery(x, z, maxD = 25) {
    let best = null, bd = maxD * maxD;
    const r = Math.ceil(maxD / CELL), cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
    for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) {
      const l = this.segHash.get(ckey(cx + i, cz + j)); if (!l) continue;
      for (let k = 0; k < l.length; k += 2) {
        const e = this.edges[l[k]], si = l[k + 1];
        const [x1, z1] = e.p[si - 1], [x2, z2] = e.p[si];
        const dx = x2 - x1, dz = z2 - z1, len2 = dx * dx + dz * dz || 1e-6;
        let t = ((x - x1) * dx + (z - z1) * dz) / len2; t = t < 0 ? 0 : t > 1 ? 1 : t;
        const px = x1 + dx * t, pz = z1 + dz * t, d2 = (x - px) ** 2 + (z - pz) ** 2;
        if (d2 < bd) { bd = d2; best = { ei: l[k], si, t, px, pz, e, d: 0 }; }
      }
    }
    if (best) { best.d = Math.sqrt(bd); best.s = best.e.cum[best.si - 1] + (best.e.cum[best.si] - best.e.cum[best.si - 1]) * best.t; }
    return best;
  }
  edgesNear(x, z, rad) {
    const out = new Set(), r = Math.ceil(rad / CELL), cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
    for (let i = -r; i <= r; i += 2) for (let j = -r; j <= r; j += 2) { const l = this.segHash.get(ckey(cx + i, cz + j)); if (l) for (let k = 0; k < l.length; k += 2) out.add(l[k]); }
    return [...out];
  }
  nearestNode(x, z) {
    const cx = Math.floor(x / 100), cz = Math.floor(z / 100);
    for (let r = 0; r < 60; r++) {
      let best = -1, bd = Infinity;
      for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) {
        if (Math.max(Math.abs(i), Math.abs(j)) !== r) continue;
        const l = this.nodeHash.get(ckey(cx + i, cz + j)); if (!l) continue;
        for (const n of l) { const d = (this.nodes[n][0] - x) ** 2 + (this.nodes[n][1] - z) ** 2; if (d < bd) { bd = d; best = n; } }
      }
      if (best >= 0) return best;
    }
    return 0;
  }
  pointOnEdge(e, s, dir) {
    // s measured along travel direction
    const d = dir > 0 ? s : e.L - s; const c = e.cum; let i = 1;
    while (i < c.length - 1 && c[i] < d) i++;
    const seg = c[i] - c[i - 1] || 1e-6, t = Math.min(1, Math.max(0, (d - c[i - 1]) / seg));
    const [x1, z1] = e.p[i - 1], [x2, z2] = e.p[i];
    let dx = (x2 - x1) * dir, dz = (z2 - z1) * dir; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
    return { x: x1 + (x2 - x1) * t, z: z1 + (z2 - z1) * t, dx, dz };
  }

  // A* route between graph nodes. Returns {steps:[{e,dir}], pts, len}
  route(from, to) {
    const N = this.nodes, g = new Float64Array(N.length).fill(Infinity), prev = new Int32Array(N.length).fill(-1), pdir = new Int8Array(N.length);
    const h = n => Math.hypot(N[n][0] - N[to][0], N[n][1] - N[to][1]) * 0.55;
    const heap = [[h(from), from]]; g[from] = 0;
    const push = it => { heap.push(it); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
    const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
    const closed = new Uint8Array(N.length);
    while (heap.length) {
      const [, u] = pop(); if (closed[u]) continue; closed[u] = 1; if (u === to) break;
      for (const a of this.adj[u]) {
        if (a.against) continue; const e = this.edges[a.e];
        const ng = g[u] + e.L * (ROUTE_COST[e.c] || 1);
        if (ng < g[a.to]) { g[a.to] = ng; prev[a.to] = a.e; pdir[a.to] = a.dir; push([ng + h(a.to), a.to]); }
      }
    }
    if (from !== to && prev[to] < 0) return null;
    const steps = []; let n = to;
    while (n !== from) { const ei = prev[n], dir = pdir[n]; steps.push({ e: ei, dir }); n = dir > 0 ? this.edges[ei].a : this.edges[ei].b; }
    steps.reverse();
    const pts = [[N[from][0], N[from][1]]]; let len = 0;
    for (const s of steps) {
      const p = this.edges[s.e].p, seq = s.dir > 0 ? p : [...p].reverse();
      for (let i = 1; i < seq.length; i++) { pts.push(seq[i]); }
      len += this.edges[s.e].L;
    }
    return { steps, pts, len };
  }

  inWater(x, z) {
    for (const w of this.water) {
      if (x < w.bb[0] || x > w.bb[2] || z < w.bb[1] || z > w.bb[3]) continue;
      if (pip(w.p, x, z) && !w.h.some(h => pip(h, x, z))) return w;
    }
    return null;
  }

  // circle vs loaded building footprints. returns push vector or null
  collideBuildings(x, z, r) {
    const T = this.tileSize, tx = Math.floor(x / T), tz = Math.floor(z / T); let hit = null;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const t = this.tiles.get((tx + i) + ',' + (tz + j)); if (!t) continue;
      for (const b of t.buildings) {
        if (x < b.bb[0] - r || x > b.bb[2] + r || z < b.bb[1] - r || z > b.bb[3] + r) continue;
        const res = circlePoly(b.p, x, z, r);
        if (res) { x += res[0]; z += res[1]; hit = hit || { b, nx: 0, nz: 0 }; hit.nx += res[0]; hit.nz += res[1]; }
      }
    }
    if (hit) { hit.x = x; hit.z = z; }
    return hit;
  }

  // ---------- static meshes ----------
  buildGround() {
    const cv = document.createElement('canvas'); cv.width = cv.height = 512; const g = cv.getContext('2d');
    g.fillStyle = '#5d8a47'; g.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 60; i++) { const x = Math.random() * 512, y = Math.random() * 512, r = 30 + Math.random() * 70, gr = g.createRadialGradient(x, y, 0, x, y, r); const c = Math.random() < .5 ? '80,115,55' : '125,150,80'; gr.addColorStop(0, `rgba(${c},.35)`); gr.addColorStop(1, `rgba(${c},0)`); g.fillStyle = gr; g.fillRect(x - r, y - r, 2 * r, 2 * r); }
    for (let i = 0; i < 16000; i++) { const v = Math.random(); g.fillStyle = v < .4 ? 'rgba(60,95,45,.45)' : v < .8 ? 'rgba(115,155,80,.4)' : 'rgba(150,140,95,.35)'; g.fillRect(Math.random() * 512, Math.random() * 512, 1 + Math.random() * 2, 2 + Math.random() * 3); }
    const tex = new THREE.CanvasTexture(cv); tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    this.groundMat = GFX.groundMaterial(tex); this.groundTex = tex;
    const D = this.dem;
    if (!D) { const ground = new THREE.Mesh(new THREE.PlaneGeometry(30000, 30000), this.groundMat); ground.rotation.x = -Math.PI / 2; this.scene.add(ground); return; }
    // far terrain: coarse grid at TRUE lidar height (old version took the lowest ground within 45 m, which shaved hilltops by ~9 m on average).
    // Near the car it sinks out of sight in the vertex shader, so the detailed streamed patches always win there.
    const st = this.touch ? 80 : (FARST || 40), W = (D.nx - 1) * D.step, Hh = (D.nz - 1) * D.step, nx = Math.round(W / st) + 1, nz = Math.round(Hh / st) + 1;
    const pos = new Float32Array(nx * nz * 3), uv = new Float32Array(nx * nz * 2);
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const x = D.x0 + i * st, z = D.z0 + j * st, k = j * nx + i; let y = Infinity;
      y = (this.hRaw(x, z) * 4 + this.hRaw(x + 4, z) + this.hRaw(x - 4, z) + this.hRaw(x, z + 4) + this.hRaw(x, z - 4)) / 8;
      pos[k * 3] = x; pos[k * 3 + 1] = y - 0.8; pos[k * 3 + 2] = z; uv[k * 2] = x / 7; uv[k * 2 + 1] = z / 7;
    }
    const g2 = new THREE.BufferGeometry(); g2.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g2.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g2.setIndex(this.gridIndex(nx, nz, false)); g2.computeVertexNormals();
    const fm = GFX.groundMaterial(tex), gfxCompile = fm.onBeforeCompile; this.farMat = fm; fm.polygonOffset = true; fm.polygonOffsetFactor = 2; fm.polygonOffsetUnits = 4;
    this.farU = { uCar: { value: new THREE.Vector3(0, 0, 0) }, uR: { value: this.touch ? 380 : 560 } };
    const farKey = fm.customProgramCacheKey; fm.customProgramCacheKey = () => farKey() + '-far';
    fm.onBeforeCompile = sh => {
      gfxCompile(sh); Object.assign(sh.uniforms, this.farU);
      sh.vertexShader = 'uniform vec3 uCar; uniform float uR;\n' + sh.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\nfloat fd = distance(position.xz, uCar.xz); transformed.y -= 40.0 * (1.0 - smoothstep(uR, uR + 90.0, fd));');
    };
    const far = new THREE.Mesh(g2, fm); far.frustumCulled = false; far.renderOrder = 4; far.receiveShadow = this.shadows; this.scene.add(far);
    const base = new THREE.Mesh(new THREE.PlaneGeometry(40000, 40000), new THREE.MeshLambertMaterial({ color: 0x5a8848 })); base.rotation.x = -Math.PI / 2; base.position.y = -4; base.renderOrder = 5; this.scene.add(base); this.baseMesh = base;
  }
  // shared index buffers: an n x n grid (+ skirt ring) — one per resolution
  gridIndex(nx, nz, skirt) {
    const key = nx + 'x' + nz + (skirt ? 's' : ''); let I = this.idxCache.get(key); if (I) return I;
    const nv = nx * nz + (skirt ? 2 * (nx + nz) - 4 : 0), idx = [];
    for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) { const k = j * nx + i; idx.push(k, k + nx, k + 1, k + 1, k + nx, k + nx + 1); }
    if (skirt) {
      const ring = this.ringOrder(nx, nz), base = nx * nz, L = ring.length;
      for (let q = 0; q < L; q++) { const a = ring[q], b = ring[(q + 1) % L], A = base + q, B = base + (q + 1) % L; idx.push(a, b, A, b, B, A); } // outward-facing skirt wall
    }
    I = new THREE.BufferAttribute(nv < 65536 ? new Uint16Array(idx) : new Uint32Array(idx), 1);
    this.idxCache.set(key, I); return I;
  }
  ringOrder(nx, nz) {
    const r = [];
    for (let i = 0; i < nx - 1; i++) r.push(i);
    for (let j = 0; j < nz - 1; j++) r.push(j * nx + nx - 1);
    for (let i = nx - 1; i > 0; i--) r.push((nz - 1) * nx + i);
    for (let j = nz - 1; j > 0; j--) r.push(j * nx);
    return r;
  }
  // terrain LOD: grid spacing by distance (m) from the car to the 300 m cell
  // ?terrain=low|high overrides the device default
  stepFor(d) {
    const q = this.tq ?? (this.tq = (typeof location !== 'undefined' && (location.search.match(/[?&]terrain=(low|high)/) || [])[1]) || '');
    if (q === 'low' || (this.touch && q !== 'high')) return d <= 0 ? 4 : d < 100 ? 6 : d < 350 ? 12 : 20;
    if (q === 'high') return d <= 0 ? (this.f2 ? 2 : 4) : d < 300 ? 4 : d < 500 ? 10 : 20;
    return d <= 0 ? (this.f2 ? 2 : 4) : d < 150 ? 5 : d < 400 ? 10 : 20;
  }
  // heights for a grid (with a 1-sample border for normals): ground, lakes pushed under the water, roads graded in
  gridHeights(gx0, gz0, N, st) {
    const Y = new Float32Array(N * N);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) Y[j * N + i] = this.hRaw(gx0 + i * st, gz0 + j * st);
    // lakes: ground inside the shoreline sits well under the water plane (no z-fighting)
    const gx1 = gx0 + (N - 1) * st, gz1 = gz0 + (N - 1) * st;
    for (const w of this.water) {
      if (w.bb[2] < gx0 || w.bb[0] > gx1 || w.bb[3] < gz0 || w.bb[1] > gz1) continue;
      const lvl = w.y - 0.7, zb = this.waterBins(w);
      for (let j = 0; j < N; j++) {
        const Z = gz0 + j * st; if (Z < w.bb[1] || Z > w.bb[3]) continue; const xs = [], bin = zb.get(Math.floor(Z / 20)); if (!bin) continue;
        for (let q = 0; q < bin.length; q += 4) { const za = bin[q + 1], zc = bin[q + 3]; if ((za > Z) !== (zc > Z)) xs.push(bin[q] + (Z - za) * (bin[q + 2] - bin[q]) / (zc - za)); }
        xs.sort((p, q) => p - q);
        for (let q = 0; q + 1 < xs.length; q += 2) { const i0 = Math.max(0, Math.ceil((xs[q] - gx0) / st)), i1 = Math.min(N - 1, Math.floor((xs[q + 1] - gx0) / st)); for (let i = i0; i <= i1; i++) { const k = j * N + i; if (Y[k] > lvl) Y[k] = lvl; } }
      }
    }
    // roads: rasterise every nearby road segment; each vertex takes the road whose edge is closest
    if (!this.segHash) return Y;
    const core = SHOULDER + (st > 4 ? st * 0.5 : 0), B = Math.max(BLEND, st), lim = core + B, lowR = 0.5 + Math.min(st, 4) * 0.75, E = this.edges, NN = N * N;
    const segs = [], seen = new Set();
    for (let cx = Math.floor((gx0 - 40) / CELL); cx <= Math.floor((gx1 + 40) / CELL); cx++) for (let cz = Math.floor((gz0 - 40) / CELL); cz <= Math.floor((gz1 + 40) / CELL); cz++) {
      const l = this.segHash.get(ckey(cx, cz)); if (!l) continue;
      for (let k = 0; k < l.length; k += 2) { const key = l[k] * 4096 + l[k + 1]; if (!seen.has(key)) { seen.add(key); segs.push(l[k], l[k + 1]); } }
    }
    if (!segs.length) return Y;
    const M = new Float32Array(NN).fill(lim), RY = new Float32Array(NN), BE = new Int32Array(NN).fill(-1), M2 = new Float32Array(NN).fill(lowR), RY2 = new Float32Array(NN).fill(1e9);
    const raster = second => {
      for (let n = 0; n < segs.length; n += 2) {
        const ei = segs[n], e = E[ei], si = segs[n + 1], hw = e.w * 0.5, P1 = e.p[si - 1], P2 = e.p[si], R = hw + (second ? lowR : lim);
        const dx = P2[0] - P1[0], dz = P2[1] - P1[1], len2 = dx * dx + dz * dz || 1e-6, c0 = e.cum[si - 1], sl = e.cum[si] - c0;
        const i0 = Math.max(0, Math.ceil((Math.min(P1[0], P2[0]) - R - gx0) / st)), i1 = Math.min(N - 1, Math.floor((Math.max(P1[0], P2[0]) + R - gx0) / st));
        const j0 = Math.max(0, Math.ceil((Math.min(P1[1], P2[1]) - R - gz0) / st)), j1 = Math.min(N - 1, Math.floor((Math.max(P1[1], P2[1]) + R - gz0) / st));
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
          const X = gx0 + i * st, Z = gz0 + j * st; let t = ((X - P1[0]) * dx + (Z - P1[1]) * dz) / len2; t = t < 0 ? 0 : t > 1 ? 1 : t;
          const ex = X - P1[0] - dx * t, ez = Z - P1[1] - dz * t, d2 = ex * ex + ez * ez; if (d2 >= R * R) continue;
          const d = Math.sqrt(d2), m = d - hw, q = j * N + i;
          if (second ? (BE[q] === ei || m >= M2[q]) : m >= M[q]) continue;
          const s = c0 + sl * t; if (e.rng && this.kindAt(e, s)) continue;
          const ry = this.profY(e, s) - CAMBER * Math.min(d, hw);
          if (second) { M2[q] = m; RY2[q] = ry; } else { M[q] = m; RY[q] = ry; BE[q] = ei; }
        }
      }
    };
    raster(false); raster(true);
    for (let q = 0; q < NN; q++) {
      if (M[q] < lim) Y[q] += (RY[q] - Y[q]) * wgt(M[q], core, B);
      if (RY2[q] < Y[q]) Y[q] = RY2[q]; // where two roads overlap (narrow forks, parallel roads) keep the ground under the lower one
    }
    return Y;
  }
  // shoreline edges bucketed by 20 m rows (fast scanline fill of big lakes)
  waterBins(w) {
    if (w.zb) return w.zb; const zb = new Map();
    for (const r of [w.p, ...w.h]) for (let a = 0, b = r.length - 1; a < r.length; b = a++) {
      const [xa, za] = r[a], [xc, zc] = r[b];
      for (let k = Math.floor(Math.min(za, zc) / 20); k <= Math.floor(Math.max(za, zc) / 20); k++) { let l = zb.get(k); if (!l) zb.set(k, l = []); l.push(xa, za, xc, zc); }
    }
    return (w.zb = zb);
  }
  // trees of a tile as flat [x, z, height, ...]: shipped tiles store decimetres from the tile corner, live maps store [x,z,h] rows
  treesOf(d, x, z) {
    if (d.tf) return d.tf; const o = [];
    if (Array.isArray(d.t[0])) for (const t of d.t) o.push(t[0], t[1], t[2]);
    else for (let i = 0; i < d.t.length; i += 3) o.push(x * this.tileSize + d.t[i] / 10, z * this.tileSize + d.t[i + 1] / 10, d.t[i + 2] / 10);
    return (d.tf = o);
  }
  // painted ground (lawns, woods floor, driveways, parking lots, pools) of a loaded tile
  cellMat(x, z) {
    const t = this.tiles.get(x + ',' + z); if (!t || !this.dem) return null; if (t.gm) return t.gm;
    t.gtex = GFX.paintGround(this, x, z, t.d, this.touch ? 512 : 1024); t.gm = GFX.groundMaterial(this.groundTex, t.gtex, x * this.tileSize, z * this.tileSize, this.tileSize); return t.gm;
  }
  // true on a real driveway, parking lot or other pavement
  paved(x, z, d0) { // d0: a tile that is still being built
    const T = this.tileSize, i = Math.floor(x / T), j = Math.floor(z / T), d = d0 && d0.x === i && d0.z === j ? d0 : this.tiles.get(i + ',' + j)?.d; if (!d) return false;
    if (d.pg) { const G = d.pg, u = Math.floor((x - G.x0) * G.n / G.S), v = Math.floor((z - G.z0) * G.n / G.S); return !!G.a[v * G.n + u]; } // live towns: grey in the aerial photo
    if (!d.g) return false;
    if (!d.pv) d.pv = d.g.filter(q => q[0] < 3 || q[0] === 5).map(q => { const r = q.slice(1).map(a => { const o = []; for (let k = 0; k < a.length; k += 2) o.push([a[k] / 10, a[k + 1] / 10]); return o; }), xs = r[0].map(p => p[0]), zs = r[0].map(p => p[1]); return { r, b: [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)] }; });
    const u = x - i * T, v = z - j * T; return d.pv.some(p => u > p.b[0] && u < p.b[2] && v > p.b[1] && v < p.b[3] && pip(p.r[0], u, v) && !p.r.slice(1).some(h => pip(h, u, v)));
  }
  // one streamed terrain cell (T x T m) at spacing st, indexed, with a skirt that hides LOD cracks
  // fine cells are split into 100-150 m sub-patches so the camera frustum culls what's behind the car
  buildCell(x, z, st) {
    const t0 = performance.now(), T = this.tileSize, S = st > 6 ? T : [100, 150].find(v => v % st === 0) || T;
    let o;
    if (S === T) o = this.buildPatch(x * T, z * T, T, st);
    else { o = new THREE.Group(); for (let a = 0; a < T; a += S) for (let b = 0; b < T; b += S) o.add(this.buildPatch(x * T + a, z * T + b, S, st)); }
    o.userData = { tx: x, tz: z, st }; const gm = this.cellMat(x, z); if (gm) o.traverse(m => { if (m.isMesh) m.material = gm; });
    const dt = performance.now() - t0, P = this.perf; P.patches++; P.patchMs = P.patchMs * 0.9 + dt * 0.1; P.patchMax = Math.max(P.patchMax, dt); (P.byStep || (P.byStep = {}))[st] = +dt.toFixed(1);
    return o;
  }
  buildPatch(x0, z0, T, st) {
    const n = Math.round(T / st) + 1, N = n + 2;
    const Y = this.gridHeights(x0 - st, z0 - st, N, st), ring = this.ringOrder(n, n), nv = n * n + ring.length;
    const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), uv = new Float32Array(nv * 2), i2 = 1 / (2 * st);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const k = j * n + i, q = (j + 1) * N + i + 1, X = x0 + i * st, Z = z0 + j * st;
      pos[k * 3] = X; pos[k * 3 + 1] = Y[q]; pos[k * 3 + 2] = Z; uv[k * 2] = X / 7; uv[k * 2 + 1] = Z / 7;
      const gx = (Y[q + 1] - Y[q - 1]) * i2, gz = (Y[q + N] - Y[q - N]) * i2, l = Math.sqrt(gx * gx + 1 + gz * gz);
      nor[k * 3] = -gx / l; nor[k * 3 + 1] = 1 / l; nor[k * 3 + 2] = -gz / l;
    }
    const drop = SKIRT + st * 0.1;
    ring.forEach((a, r) => { const k = n * n + r; pos[k * 3] = pos[a * 3]; pos[k * 3 + 1] = pos[a * 3 + 1] - drop; pos[k * 3 + 2] = pos[a * 3 + 2]; nor.copyWithin(k * 3, a * 3, a * 3 + 3); uv[k * 2] = uv[a * 2]; uv[k * 2 + 1] = uv[a * 2 + 1]; });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(this.gridIndex(n, n, true)); g.computeBoundingSphere();
    const m = new THREE.Mesh(g, this.groundMat); m.receiveShadow = this.shadows; m.renderOrder = 3; return m;
  }
  disposeMesh(o) { o.traverse(m => { if (m.geometry) { m.geometry.index = null; m.geometry.dispose(); } }); } // index buffers are shared: never free them
  buildWater() {
    this.water = this.meta.water.map(w => { const xs = w.p.map(p => p[0]), zs = w.p.map(p => p[1]); return { ...w, bb: [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)] }; });
    const mat = GFX.waterMaterial();
    const geos = [];
    for (const w of this.water) {
      const shape = new THREE.Shape(w.p.map(([x, z]) => new THREE.Vector2(x, -z)));
      for (const h of w.h) shape.holes.push(new THREE.Path(h.map(([x, z]) => new THREE.Vector2(x, -z))));
      geos.push(new THREE.ShapeGeometry(shape));
    }
    geos.forEach((geo, i) => {
      const hs = this.water[i].p.map(([x, z]) => this.hRaw(x, z)).sort((a, b) => a - b); const lvl = hs[Math.floor(hs.length * 0.2)] + 0.3;
      this.water[i].y = lvl; const m = new THREE.Mesh(geo, mat); m.rotation.x = -Math.PI / 2; m.position.y = lvl; m.renderOrder = 3; this.scene.add(m);
    });
  }

  // ---------- streaming ----------
  // Load tiles near the car AND near where it is heading; drop tiles that are far from both.
  update(px, pz, ax, az, loadR = 650, dropR = 950) {
    if (this.farU) this.farU.uCar.value.set(px, 0, pz);
    const T = this.tileSize, want = [];
    this.car = [px, pz];
    const consider = (cx, cz) => {
      const r = Math.ceil(loadR / T), tx = Math.floor(cx / T), tz = Math.floor(cz / T);
      for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) {
        const x = tx + i, z = tz + j, k = x + ',' + z;
        if (!(this.tileExists.has(k) || this.wild(x, z)) || this.tiles.has(k) || this.loading.has(k)) continue;
        const d = Math.hypot((x + .5) * T - cx, (z + .5) * T - cz); if (d < loadR) want.push([d, x, z, k]);
      }
    };
    consider(px, pz); consider(ax, az);
    want.sort((a, b) => a[0] - b[0]);
    for (const [, x, z, k] of want.slice(0, 6)) { if (this.loading.size >= 6) break; this.loadTile(x, z, k); }
    for (const [k, j] of this.jobs) if (k[0] !== 'G') this.jobs.delete(k); // ground paint jobs are queued once per tile, so keep them
    for (const t of this.tiles.values()) this.treeLod(t);
    if (this.dem) {
      if (this.f2) this.prefetch2(px, pz, ax, az, loadR);
      // detailed terrain patches: every grid cell near the car, roads or not; finer near the car
      // terrain reaches further than buildings (cheap 20 m grid out there) so the far mesh can sink away under it
      const tR = loadR + (this.touch ? 150 : 250), r = Math.ceil(tR / T), tx = Math.floor(px / T), tz = Math.floor(pz / T), D = this.dem, F2 = this.f2;
      for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) {
        const x = tx + i, z = tz + j, k = x + ',' + z, cx = (x + .5) * T, cz = (z + .5) * T;
        if (Math.hypot(cx - px, cz - pz) > tR) continue;
        const [rx, rz] = this.demRegion(cx, cz); if (!this.fine.has(rx + '_' + rz)) { this.ensureDem(cx, cz); continue; }
        if (F2) { const s = this.f2st.get(Math.floor((cz - D.z0) / F2.size) * F2.rx + Math.floor((cx - D.x0) / F2.size)); if (s && s.st === 'p') continue; } // 2 m data on its way: wait for it
        const d = Math.hypot(Math.max(x * T - px, 0, px - (x + 1) * T), Math.max(z * T - pz, 0, pz - (z + 1) * T));
        const st = this.stepFor(d), m = this.terr.get(k), sig = this.sigBox(x * T - 30, z * T - 30, (x + 1) * T + 30, (z + 1) * T + 30);
        let need = !m || m.userData.sig !== sig || st < m.userData.st;
        if (!need && st > m.userData.st && this.stepFor(d - 60) > m.userData.st) need = true; // coarsen with 60 m hysteresis
        if (need) this.jobs.set('T' + k, { p: d + (m ? 150 : 0), run: () => this.setCell(x, z, k, st, sig) });
      }
      for (const [k, m] of this.terr) if (Math.hypot((m.userData.tx + .5) * T - px, (m.userData.tz + .5) * T - pz) > dropR) { this.root.remove(m); this.disposeMesh(m); this.terr.delete(k); }
      // roads/buildings rebuilt when the elevation data under them changed
      for (const [k, t] of this.tiles) {
        if (this.tileSig(t) === t.sig) continue;
        this.jobs.set('B' + k, { p: Math.hypot((t.x + .5) * T - px, (t.z + .5) * T - pz) + 40, run: () => this.rebuildTile(k) });
      }
    }
    for (const [k, t] of this.tiles) {
      const cx = (t.x + .5) * T, cz = (t.z + .5) * T;
      if (Math.hypot(cx - px, cz - pz) > dropR && Math.hypot(cx - ax, cz - az) > dropR) this.unloadTile(k);
    }
    this.pumpStart();
  }
  // whose wall materials and colours the houses here get: the state at the nearer end of the trip. Typed coordinates
  // come without a state, so they get the US average inside the lower 48; other countries ('') keep the plain colours
  wallState(x, z) {
    const n = this.dest.reduce((a, d) => Math.hypot(d.x - x, d.z - z) < Math.hypot(a.x - x, a.z - z) ? d : a); if (n.st) return CODE[n.st] ? n.st : '';
    if (!this.meta.live) return 'Connecticut';
    const [lon, lat] = this.meta.origin; return lon > -125 && lon < -66.9 && lat > 24.5 && lat < 49.4 ? 'US' : '';
  }
  // is the land right around this spot built, with its roads and paint?
  ready(px, pz) {
    if (!this.dem) return true; const T = this.tileSize;
    for (const [a, b] of [[0, 0], [150, 0], [-150, 0], [0, 150], [0, -150]]) { const x = Math.floor((px + a) / T), z = Math.floor((pz + b) / T), k = x + ',' + z, t = this.tiles.get(k); if (!this.terr.has(k) || (t ? !t.gm : this.tileExists.has(k))) return false; }
    return true;
  }
  setCell(x, z, k, st, sig) {
    const old = this.terr.get(k), m = this.buildCell(x, z, st); m.userData.sig = sig;
    if (old) { this.root.remove(old); this.disposeMesh(old); }
    this.terr.set(k, m); this.root.add(m);
  }
  // build work runs a little each frame (time budget), nearest first, so phones don't stutter
  pumpStart() { if (!this._pumping && this.jobs.size) { this._pumping = true; requestAnimationFrame(this._pumpFn); } }
  _pump() {
    this._pumping = false; const t0 = performance.now(), budget = this.touch ? 4 : 7; let n = 0;
    while (this.jobs.size && (n === 0 || performance.now() - t0 < budget)) {
      let bk = null, bp = Infinity; for (const [k, j] of this.jobs) if (j.p < bp) { bp = j.p; bk = k; }
      const j = this.jobs.get(bk); this.jobs.delete(bk); j.run(); n++;
    }
    this.pumpStart();
  }
  tileSig(t) { const b = t.bb; return this.sigBox(b[0] - 30, b[1] - 30, b[2] + 30, b[3] + 30); }
  // the roads this tile draws: [edge, from, to]
  pieces(x, z, d) { return [...d.own.filter(ei => !this.isCut.has(ei)).map(ei => [ei, 0, this.edges[ei].L]), ...(this.cuts.get(x + ',' + z) || [])]; }
  tileBox(x, z, d) {
    const T = this.tileSize, b = [x * T, z * T, (x + 1) * T, (z + 1) * T];
    for (const [ei, u, v] of this.pieces(x, z, d)) for (const { x: px, z: pz } of this.slicePts(this.edges[ei], u, v)) { if (px < b[0]) b[0] = px; if (pz < b[1]) b[1] = pz; if (px > b[2]) b[2] = px; if (pz > b[3]) b[3] = pz; }
    return b;
  }
  // squares with no road or house in them (deep woods, ridges) are not in the shipped map: they are made here, inside the mapped area only
  wild(x, z) { const b = this.meta.bounds, T = this.tileSize; return !!this.dem && (x + 1) * T > b[0] && x * T < b[2] && (z + 1) * T > b[1] && z * T < b[3]; }
  wildTile(x, z, ph) { // woods wherever the aerial photo is dark enough to be tree crowns; without a photo, woods everywhere
    const T = this.tileSize, N = 20, t = []; let px = null;
    if (ph) { const cv = document.createElement('canvas'); cv.width = cv.height = N; const g = cv.getContext('2d', { willReadFrequently: true }); g.drawImage(ph.img, ph.sx, ph.sy, ph.sw, ph.sw, 0, 0, N, N); px = g.getImageData(0, 0, N, N).data; }
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const q = (j * N + i) * 4, r = k => hash(x * 9176 + z * 5323 + i * 71 + j * 1319 + k * 37); if (px && 0.3 * px[q] + 0.6 * px[q + 1] + 0.1 * px[q + 2] > 104) continue;
      const u = x * T + (i + r(1)) * T / N, v = z * T + (j + r(2)) * T / N; if (this.inWater(u, v) || this.roadQuery(u, v, 14)) continue; t.push([u, v, 13 + r(3) * 10]);
    }
    for (let i = t.length - 1; i > 0; i--) { const j = Math.floor(hash(i * 13 + x + z * 3) * (i + 1)); [t[i], t[j]] = [t[j], t[i]]; } // shuffled: phones draw only the first ones
    return { own: [], b: [], t, wild: true };
  }
  async loadTile(x, z, k) {
    this.loading.add(k);
    try {
      // tiles are shipped in 3x3 region files; fetch the region once, build only this tile
      const pk = Math.floor(x / this.pack) + '_' + Math.floor(z / this.pack);
      if (!this.packs.has(pk)) this.packs.set(pk, this.livePacks ? Promise.resolve(this.livePacks.get(pk) || {}) : fetch(`data/tiles/${pk}.json`, { cache: 'no-cache' }).then(r => r.ok ? r.json() : {}).catch(() => ({})));
      let d = (await this.packs.get(pk))[k]; const [ph] = await Promise.all([this.photoOf(x, z), this.ensureDem((x + .5) * this.tileSize, (z + .5) * this.tileSize)]); if (!d) d = this.wildTile(x, z, ph); d.x = x; d.z = z; if (ph) d.ph = ph; if (this.aer && this.aer.live) this.aer.want(x, z);
      if (!this.loading.has(k) || !d) { this.loading.delete(k); return; }
      const bb = this.tileBox(x, z, d), sig = this.sigBox(bb[0] - 30, bb[1] - 30, bb[2] + 30, bb[3] + 30);
      const t = this.timedBuild(d); t.x = x; t.z = z; t.d = d; t.bb = bb; t.sig = sig; this.tiles.set(k, t); this.root.add(t.group); this.treeLod(t);
      this.jobs.set('G' + k, { p: 60 + Math.hypot((x + .5) * this.tileSize - this.car[0], (z + .5) * this.tileSize - this.car[1]), run: () => { const c = this.terr.get(k), m = c && this.cellMat(x, z); if (m) c.traverse(o => { if (o.isMesh) o.material = m; }); } });
      this.stats.loadsTotal++;
    } catch (e) { console.warn('tile', k, e); }
    this.loading.delete(k); this.recount();
  }
  // nearer tiles get rounder, fuller trees
  treeLod(t) {
    const T = this.tileSize, [px, pz] = this.car || [0, 0], d = Math.hypot(Math.max(t.x * T - px, 0, px - (t.x + 1) * T), Math.max(t.z * T - pz, 0, pz - (t.z + 1) * T));
    const l = GFX.isSimple() ? (d < 20 ? 1 : 2) : this.touch ? (d < 90 ? 1 : 2) : d < 20 ? 0 : d < 220 ? 1 : 2; for (const m of t.trees || []) { const g = this.treeG[m.userData.kind][l]; if (m.geometry !== g) m.geometry = g; }
  }
  timedBuild(d) { const t0 = performance.now(), t = this.buildTile(d), dt = performance.now() - t0, P = this.perf; P.tiles++; P.tileMs = P.tileMs * 0.9 + dt * 0.1; P.tileMax = Math.max(P.tileMax, dt); return t; }
  rebuildTile(k) {
    const t = this.tiles.get(k); if (!t) return;
    const sig = this.tileSig(t), n = this.timedBuild(t.d);
    this.root.remove(t.group); this.disposeGroup(t.group);
    t.group = n.group; t.buildings = n.buildings; t.trees = n.trees; this.treeLod(t); t.sig = sig; this.root.add(t.group); this.perf.rebuilds++; this.recount();
  }
  disposeGroup(g) { g.traverse(o => { if (o.isInstancedMesh) o.dispose(); else if (o.geometry && !o.userData.shared) o.geometry.dispose(); }); }
  unloadTile(k) {
    const t = this.tiles.get(k); if (!t) return;
    this.root.remove(t.group);
    this.disposeGroup(t.group);
    if (t.gm) { const c = this.terr.get(k); if (c) c.traverse(o => { if (o.isMesh) o.material = this.groundMat; }); t.gm.dispose(); t.gtex.dispose(); }
    this.tiles.delete(k); this.stats.unloadsTotal++; this.recount();
    // forget region files no loaded tile still needs
    const pk = Math.floor(t.x / this.pack) + '_' + Math.floor(t.z / this.pack);
    if (![...this.tiles.values()].some(o => Math.floor(o.x / this.pack) + '_' + Math.floor(o.z / this.pack) === pk)) this.packs.delete(pk);
  }
  recount() { this.stats.loaded = this.tiles.size; let b = 0; for (const t of this.tiles.values()) b += t.buildings.length; this.stats.buildings = b; }

  // densified centreline with arc length + unit normals (cached per edge)
  edgePts(e) {
    if (e.dp) return e.dp; const o = [], p = e.p;
    for (let i = 0; i < p.length; i++) {
      if (i === 0) { o.push({ x: p[0][0], z: p[0][1], s: 0 }); continue; }
      const [x1, z1] = p[i - 1], [x2, z2] = p[i], n = Math.max(1, Math.ceil(Math.hypot(x2 - x1, z2 - z1) / PDS)), c0 = e.cum[i - 1], sl = e.cum[i] - c0;
      for (let k = 1; k <= n; k++) o.push({ x: x1 + (x2 - x1) * k / n, z: z1 + (z2 - z1) * k / n, s: c0 + sl * k / n });
    }
    for (let i = 0; i < o.length; i++) {
      const a = o[Math.max(0, i - 1)], b = o[Math.min(o.length - 1, i + 1)];
      let nx = -(b.z - a.z), nz = b.x - a.x; const l = Math.hypot(nx, nz) || 1; nx /= l; nz /= l; let k = 1;
      if (i > 0 && i < o.length - 1) { const d1x = o[i].x - o[i - 1].x, d1z = o[i].z - o[i - 1].z, l1 = Math.hypot(d1x, d1z) || 1; k = 1 / Math.max(0.5, (-d1z / l1) * nx + (d1x / l1) * nz); }
      o[i].nx = nx; o[i].nz = nz; o[i].k = k;
    }
    return (e.dp = o);
  }
  // drawn half-width at s: eases into the next stretch of the same road so the edges never step in or out
  hwAt(e, s) {
    if (e.wa === undefined) for (const [n, f] of [[e.a, 'wa'], [e.b, 'wb']]) { const o = this.adj[n].map(a => this.edges[a.e]).filter(x => x !== e && x.c === e.c && x.n === e.n); e[f] = o.length ? (e.w + o.reduce((m, x) => Math.max(m, x.w), 0)) / 4 : e.w / 2; }
    const h = e.w / 2, R = Math.min(14, e.L / 2); let y = h; if (s < R) y += (e.wa - h) * ss3(1 - s / R); if (e.L - s < R) y += (e.wb - h) * ss3(1 - (e.L - s) / R); return y;
  }
  ptAt(e, s) {
    const d = this.edgePts(e); let i = 1; while (i < d.length - 1 && d[i].s < s) i++;
    const a = d[i - 1], b = d[i], u = Math.min(1, Math.max(0, (s - a.s) / ((b.s - a.s) || 1e-6)));
    let nx = -(b.z - a.z), nz = b.x - a.x; const l = Math.hypot(nx, nz) || 1;
    return { x: a.x + (b.x - a.x) * u, z: a.z + (b.z - a.z) * u, s, nx: nx / l, nz: nz / l, k: 1 };
  }
  slicePts(e, a, b) {
    const d = this.edgePts(e); if (a <= 0 && b >= e.L) return d;
    const o = [this.ptAt(e, a)]; for (const p of d) if (p.s > a + 0.05 && p.s < b - 0.05) o.push(p); o.push(this.ptAt(e, b)); return o;
  }
  openRanges(e) { if (!e.rng) return [[0, e.L]]; const o = []; let s = 0; for (const r of e.rng) { if (r.s0 > s + 0.5) o.push([s, r.s0]); s = Math.max(s, r.s1); } if (e.L > s + 0.5) o.push([s, e.L]); return o; }

  // ---------- joins: one paved patch with rounded corners where 3+ roads meet ----------
  // arms in turning order, each with t = where its own strip of road starts, and which painted lines run on through
  joinOf(n) {
    if (!this.joins) this.joins = new Map(); let J = this.joins.get(n); if (J !== undefined) return J; J = null; const L = this.adj[n];
    if (L.length >= 3 && !L.some(a => this.edges[a.e].a === this.edges[a.e].b)) {
      const o = this.nodes[n], T = this.thru[n], isNear = (a, e) => e.L < 26 && !!T && (T[0].e === e || T[1].e === e) && this.adj[a.dir > 0 ? e.b : e.a].length >= 3, A = L.map(a => { const e = this.edges[a.e], p = this.pointOnEdge(e, Math.min(7, e.L * 0.6), a.dir), dx = p.x - o[0], dz = p.z - o[1], l = Math.hypot(dx, dz) || 1; return { e, dir: a.dir, dx: dx / l, dz: dz / l, an: Math.atan2(dz, dx), hw: this.hwAt(e, a.dir > 0 ? 0 : e.L), r: RANK[e.c] ?? 2, near: isNear(a, e), max: Math.min(30, e.L * (isNear(a, e) ? 0.95 : 0.45)), t: 0.6, thru: !!T && (T[0].e === e || T[1].e === e) }; }).sort((a, b) => a.an - b.an);
      const K = A.length; for (let i = 0; i < K; i++) {
        const a = A[i], b = A[(i + 1) % K]; let th = b.an - a.an; if (th <= 0) th += 6.28319; a.th = th;
        if (th > 2.75) { a.s1 = Math.min(a.max, 2.5); b.s0 = Math.min(b.max, 2.5); a.str = true; }
        else {
          const sn = Math.sin(th), c = Math.cos(th), lo = Math.min(a.r, b.r), R = lo <= 1 ? 3.2 : lo === 2 ? 5.5 : 8, tan = Math.tan(th / 2), ia = Math.max(0, (b.hw + a.hw * c) / sn), ib = Math.max(0, (a.hw + b.hw * c) / sn), k = Math.max(0.2, Math.min(R / tan, a.max - ia, b.max - ib, 14));
          a.s1 = Math.min(a.max, ia + k); b.s0 = Math.min(b.max, ib + k); a.str = false;
        }
      }
      const top = Math.max(...A.filter(a => !a.thru).map(a => a.r)), main = A.find(a => a.thru);
      for (const a of A) { a.t = Math.max(0.6, a.s0, a.s1); if (a.near && a.e.L < 2 * a.t + 8) { a.t = a.e.L * 0.95; a.join = true; } } // two joins close together share one paved area
      // paint: the main road's centre line runs on past driveways and smaller roads, its edge line on any side nobody joins from
      for (let i = 0; i < K; i++) { const a = A[i], nx = A[(i + 1) % K], pv = A[(i + K - 1) % K]; a.mid = a.thru && top < main.r; a.line1 = a.thru && nx.thru; a.line0 = a.thru && pv.thru; a.stop = !a.thru && a.r >= 2 && (!main || main.r >= 2); }
      if (T) A.main = main; J = A;
    }
    this.joins.set(n, J); return J;
  }
  // pavement colour: each piece has its own from the photo, easing into its neighbours' over the last 30 m
  toneOf(e) { const c = this._tc || (this._tc = new THREE.Color()); c.setHex(roadTone(e) || ROAD_COLOR[e.c] || 0x4a4d52); return [c.r, c.g, c.b]; }
  nodeTone(n) { const T = this.thru[n] ? this.thru[n].map(a => a.e) : this.adj[n].map(a => this.edges[a.e]), o = [0, 0, 0]; for (const e of T) { const c = this.toneOf(e); for (let i = 0; i < 3; i++) o[i] += c[i] / T.length; } return o; }
  toneAt(e, s) {
    const c = this.toneOf(e), R = Math.min(30, e.L / 2); const mix = (n, d) => { if (d >= R) return; const t = this.nodeTone(n), f = ss3(1 - d / R); for (let i = 0; i < 3; i++) c[i] += (t[i] - c[i]) * f; };
    mix(e.a, s); mix(e.b, e.L - s); return c;
  }
  armAt(e, atA) { const J = this.joinOf(atA ? e.a : e.b); return J && J.find(a => a.e === e && (a.dir > 0) === atA) || null; }

  buildTile(d) {
    const group = new THREE.Group();
    // roads: heights come from each edge's graded profile (level across, tiny camber), not from the raw ground
    const P = [], C = [], A = [], col = new THREE.Color(), LIFT = 0.25, mine = this.pieces(d.x || 0, d.z || 0, d); let W0 = 0, W1 = Infinity; // the stretch being drawn
    const H = (x, z) => this.h(x, z) + LIFT;
    const tri = (a, b, c, y, color) => { P.push(a[0], H(a[0], a[1]) + y, a[1], b[0], H(b[0], b[1]) + y, b[1], c[0], H(c[0], c[1]) + y, c[1]); col.setHex(color); for (let i = 0; i < 3; i++) { C.push(col.r, col.g, col.b); A.push(0, 0, 1); } };
    const tri3 = (a, b, c, color, la = 0, lb = 0, lc = 0, hw = 0) => { P.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]); if (a.col) C.push(...a.col, ...b.col, ...c.col); else { col.setHex(color); for (let i = 0; i < 3; i++) C.push(col.r, col.g, col.b); } A.push(la, hw, a.f ?? 1, lb, hw, b.f ?? 1, lc, hw, c.f ?? 1); };
    const dens = pts => { const o = [pts[0]]; for (let i = 1; i < pts.length; i++) { const [x1, z1] = pts[i - 1], [x2, z2] = pts[i], n = Math.ceil(Math.hypot(x2 - x1, z2 - z1) / 6); for (let k = 1; k <= n; k++) o.push([x1 + (x2 - x1) * k / n, z1 + (z2 - z1) * k / n]); } return o; };
    const ribbon = (pts0, off, width, y, color) => { // free polyline draped on the surface (driveways)
      const pts = dens(pts0), L = [], R = [];
      for (let i = 0; i < pts.length; i++) {
        const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
        let nx = -(b[1] - a[1]), nz = b[0] - a[0]; const l = Math.hypot(nx, nz) || 1; nx /= l; nz /= l;
        const cx = pts[i][0] + nx * off, cz = pts[i][1] + nz * off, hw = width / 2;
        L.push([cx - nx * hw, cz - nz * hw]); R.push([cx + nx * hw, cz + nz * hw]);
      }
      for (let i = 1; i < pts.length; i++) { tri(L[i - 1], R[i - 1], R[i], y, color); tri(L[i - 1], R[i], L[i], y, color); }
    };
    const ribbonE = (e, off, width, y, color, sA = 0, sB = e.L) => { // strip along a road edge on its graded profile
      const cA = Math.max(sA, W0), cB = Math.min(sB, W1); if (cB - cA < 0.02) return; const pts = this.slicePts(e, cA, cB), hw = e.w / 2; if (pts.length < 2) return;
      const lo0 = off - width / 2, hi0 = off + width / 2, lo = lo0, hi = hi0, sf = width === e.w ? hw : 0, cl = Math.min(Math.abs(lo), hw), ch = Math.min(Math.abs(hi), hw);
      const L = [], R = [];
      for (const p of pts) {
        const own = e.rng && this.kindAt(e, p.s) ? this.profY(e, p.s) + LIFT + y : null, dw = this.hwAt(e, p.s) - hw, side = Math.abs(off) > 0.3 * hw ? Math.sign(off) : 0, lo = lo0 + (sf ? -dw : dw * side), hi = hi0 + (sf ? dw : dw * side);
        const lx = p.x + p.nx * lo * p.k, lz = p.z + p.nz * lo * p.k, rx = p.x + p.nx * hi * p.k, rz = p.z + p.nz * hi * p.k;
        L.push([lx, own === null ? H(lx, lz) + y : own - crown(cl), lz]); R.push([rx, own === null ? H(rx, rz) + y : own - crown(ch), rz]); if (sf) { const l = L[L.length - 1], q = R[R.length - 1]; l.col = q.col = this.toneAt(e, p.s); l.f = q.f = Math.min(e.fa ? Math.min(1, (p.s - sA) / 9) : 1, e.fb ? Math.min(1, (sB - p.s) / 9) : 1); }
      }
      for (let i = 1; i < pts.length; i++) { tri3(L[i - 1], R[i - 1], R[i], color, lo, hi, hi, sf); tri3(L[i - 1], R[i], L[i], color, lo, hi, lo, sf); }
    };
    const cap = (e, s, y, color) => { // round end at a node, on the node's (shared) height
      const n = 18, p = this.ptAt(e, s), r = this.hwAt(e, s), o = this.ptAt(e, s < 1 ? Math.min(3, e.L) : Math.max(0, e.L - 3)), l = Math.hypot(p.x - o.x, p.z - o.z) || 1, q = this.roadQuery(p.x + (p.x - o.x) / l * 1.5, p.z + (p.z - o.z) / l * 1.5, 14);
      if (q && q.e !== e && q.d < q.e.w / 2) return; // it runs into another road: no round end on top of that road
      const tc = this.toneAt(e, s), yc = this.profY(e, s) + LIFT + y, c = [p.x, yc, p.z]; c.col = tc;
      for (let i = 0; i < n; i++) { const pt = k => { const t = k / n * Math.PI * 2, v = [p.x + Math.cos(t) * r, yc - CAMBER * r, p.z + Math.sin(t) * r]; v.col = tc; return v; }; tri3(c, pt(i + 1), pt(i), color, r * .25, r * .8, r * .8, r); }
    };
    const patch = (n, J) => { // fan from the node through one inner ring to the kerb line
      const o = this.nodes[n], K = J.length, rim = [], at = (a, s) => this.ptAt(a.e, a.dir > 0 ? s : a.e.L - s), cy = Math.max(...J.map(a => ROAD_Y[a.e.c] || 0.06)), cc = this.nodeTone(n);
      const side = (a, s, sd) => { const p = at(a, s), w = this.hwAt(a.e, p.s) * sd * a.dir; return [p.x + p.nx * w, p.z + p.nz * w]; }; // sd 1 = towards the next arm
      const put = (p, a, k) => rim.push({ x: p[0], z: p[1], y: a.y, c: a.col, k });
      for (const a of J) { a.y = ROAD_Y[a.e.c] || 0.06; a.col = this.toneAt(a.e, a.dir > 0 ? a.t : a.e.L - a.t); }
      for (let i = 0; i < K; i++) {
        const a = J[i], b = J[(i + 1) % K], m0 = side(a, a.t, -1), m1 = side(a, a.t, 1);
        for (const u of [0, 0.12, 0.5, 0.88]) put([m0[0] + (m1[0] - m0[0]) * u, m0[1] + (m1[1] - m0[1]) * u], a, u || a.join ? 0 : 1); put(m1, a, a.join ? 0 : 1);
        for (let s = a.t - 2; s > a.s1 + 0.5; s -= 2) put(side(a, s, 1), a, 1);
        const p = side(a, a.s1, 1), q = side(b, b.s0, -1); let c = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
        if (!a.str) { const p2 = side(a, Math.max(0, a.s1 - 1), 1), q2 = side(b, Math.max(0, b.s0 - 1), -1), ux = p2[0] - p[0], uz = p2[1] - p[1], vx = q2[0] - q[0], vz = q2[1] - q[1], D = ux * vz - uz * vx; if (Math.abs(D) > 0.05) { const t = ((q[0] - p[0]) * vz - (q[1] - p[1]) * vx) / D, r = ((q[0] - p[0]) * uz - (q[1] - p[1]) * ux) / D; if (t > 0 && r > 0 && t < 40 && r < 40) c = [p[0] + ux * t, p[1] + uz * t]; } }
        const N = a.str ? 3 : 7; for (let k = 0; k <= N; k++) { const t = k / N, u = 1 - t; put([u * u * p[0] + 2 * u * t * c[0] + t * t * q[0], u * u * p[1] + 2 * u * t * c[1] + t * t * q[1]], t < 0.5 ? a : b, 1); }
        for (let s = b.s0 + 2; s < b.t - 0.5; s += 2) put(side(b, s, -1), b, 1);
      }
      const V = (r, f) => { const x = o[0] + (r.x - o[0]) * f, z = o[1] + (r.z - o[1]) * f; return { p: [x, H(x, z) + cy + (r.y - cy) * f, z], c: [0, 1, 2].map(i => cc[i] + (r.c[i] - cc[i]) * f), k: f < 1 ? 0 : r.k }; };
      for (const v of rim) if (v.k) { const q = this.roadQuery(v.x, v.z, 14); if (q && q.d < q.e.w / 2 - 0.35) v.k = 0; } // no kerb dirt where another road carries on
      const M = V(rim[0], 0), I = rim.map(r => V(r, 0.62)), O = rim.map(r => V(r, 1)), add = (...t) => { const [a, b, c] = t, cr = (b.p[2] - a.p[2]) * (c.p[0] - a.p[0]) - (b.p[0] - a.p[0]) * (c.p[2] - a.p[2]); if (Math.abs(cr) < 1e-4) return; for (const v of cr > 0 ? [a, b, c] : [a, c, b]) { P.push(...v.p); C.push(...v.c); A.push(v.k, -1, 0); } };
      for (let i = 0; i < rim.length; i++) { const j = (i + 1) % rim.length; add(M, I[i], I[j]); add(I[i], O[i], O[j]); add(I[i], O[j], I[j]); }
      for (const a of J) { const u = [0, 0.12, 0.5, 0.88, 1], row = (s, lo) => { const l = side(a, s, -1), q = side(a, s, 1); return u.map((t, i) => { const v = V({ x: l[0] + (q[0] - l[0]) * t, z: l[1] + (q[1] - l[1]) * t, y: a.y, c: a.col, k: i % 4 || a.join ? 0 : 1 }, 1); v.p[1] -= lo; return v; }); }, r0 = row(a.t, 0), r1 = row(Math.min(a.t + 0.7, a.e.L * 0.55), 0.015); for (let i = 0; i < 4; i++) { add(r0[i], r1[i], r1[i + 1]); add(r0[i], r1[i + 1], r0[i + 1]); } } // a lip that runs under the road's end, so no light shows through the seam
      for (const a of J) if (a.stop && a.t + 1.4 < a.e.L * 0.5) { const s0 = a.t + 0.5, m = d => a.dir > 0 ? d : a.e.L - d, w = this.hwAt(a.e, m(s0)) - 0.5; ribbonE(a.e, -a.dir * w / 2, w - 0.3, a.y + 0.045, 0xdedede, Math.min(m(s0), m(s0 + 0.45)), Math.max(m(s0), m(s0 + 0.45))); }
    };
    for (const [ei, wa, wb] of mine) {
      W0 = wa; W1 = wb; const e = this.edges[ei], y = ROAD_Y[e.c] || 0.06, color = roadTone(e) || ROAD_COLOR[e.c] || 0x4a4d52;
      const ja = this.armAt(e, true), jb = this.armAt(e, false), ta = ja ? ja.t : 0, tb = jb ? e.L - jb.t : e.L, HY = 0.045;
      if (tb > ta + 0.3) {
      e.fa = !!ja; e.fb = !!jb; // wheel tracks fade out towards a join
      ribbonE(e, 0, e.w, y, color, ta, tb); }
      if (!ja && !wa) cap(e, 0, y - 0.004, color); if (!jb && wb >= e.L) cap(e, e.L, y - 0.004, color);
      const c0 = !ja || ja.mid ? 0 : ta + 0.7, c1 = !jb || jb.mid ? e.L : tb - 0.7;
      if (['trunk', 'primary', 'secondary', 'tertiary', 'motorway'].includes(e.c) && e.L > 12) {
        if (c1 > c0 + 1) for (const o of [0.18, -0.18]) ribbonE(e, o, 0.14, y + HY, 0xf2c230, c0, c1); // double yellow center line
        // white edge lines, open where a side road joins. The +normal side is side 1 looking along the arm at the a end, side 0 at the b end
        for (const sd of [1, -1]) { const p0 = !ja || (sd > 0 ? ja.line1 : ja.line0) ? 0 : ta, p1 = !jb || (sd > 0 ? jb.line0 : jb.line1) ? e.L : tb; if (p1 > p0 + 1) ribbonE(e, sd * (e.w / 2 - 0.45), 0.15, y + HY, 0xdedede, p0, p1); }
        if (!d.g) for (const [a, b] of this.openRanges(e)) { const u = Math.max(a, ta), v = Math.min(b, tb); if (v > u + 1) for (const sd of [1, -1]) ribbonE(e, sd * (e.w / 2 + 1.1), 1.8, 0.025, 0xb9b5ab, u, v); } // sidewalks (not on bridges)
      } else if (e.c !== 'service' && e.c !== 'track' && e.L > 12) {
        for (let q = c0 + 3; q + 3 < c1 - 1; q += 12) ribbonE(e, 0, 0.12, y + HY, 0xe0b830, q, q + 3); // dashed yellow centre line (US: 3 m dash, 9 m gap) gives a sense of speed
      }
      for (const [nd, atA] of [[e.a, true], [e.b, false]]) { if (atA ? wa : wb < e.L) continue; const J = this.joinOf(nd); if (J && this.adj[nd].reduce((m, a) => Math.min(m, a.e), Infinity) === ei) patch(nd, J); }
    }
    W0 = 0; W1 = Infinity;
    // buildings
    const B = new MeshBuf(), buildings = [], bushes = [], btri = (a, b, c, color) => B.tri(a, b, c, color), box = (x, z, w, dd, y0, y1, color, ang) => B.box(x, z, w, dd, y0, y1, color, ang);
    const wc = new THREE.Color(), rc = new THREE.Color(), hasPaint = !!d.g;
    const C_POST = new THREE.Color(0x3a3a3a), C_POLE = new THREE.Color(0x6b5038), C_LAMP = new THREE.Color(0x9aa0a6), C_BULB = new THREE.Color(0xfff2b0), C_SIGN = new THREE.Color(0x0f5c34);
    const st = this.wallState((d.x + .5) * this.tileSize, (d.z + .5) * this.tileSize), plaster = stuccoState(st), chim = chimneys(st, this.slope), pv = d.g || d.pg ? (x, z) => this.paved(x, z, d) : null; // pv: where the driveways are, once somebody knows
    const mid = d.b.map(({ p }) => { let x = 0, z = 0, a = 0; p.forEach((q, i) => { const r = p[(i + 1) % p.length]; x += q[0]; z += q[1]; a += q[0] * r[1] - r[0] * q[1]; }); return [x / p.length, z / p.length, Math.abs(a / 2)]; });
    for (const b of d.b) {
      const pts = b.p, n = pts.length; if (n < 3) continue;
      let cx = 0, cz = 0; for (const p of pts) { cx += p[0]; cz += p[1]; } cx /= n; cz /= n;
      const rand = k => hash(Math.round(cx * 7 + cz * 13 + k * 101)), sp = b.s !== undefined ? this.specials[b.s] : null, pal = WALLS[b.c] || WALLS.bld_s;
      wc.setHex(sp ? SPECIAL[sp.k].color : pal[Math.floor(rand(0) * pal.length)]);
      const isHouse = (b.c.startsWith('house') || b.c === 'shed') && !sp, h = sp ? Math.max(b.h, 5) : b.h;
      const q = this.roadQuery(cx, cz, isHouse || !sp ? 60 : 90), far = Math.max(0, (q ? q.d : 60) - this.wide - SHOULDER - BLEND) ** 2, gy = (x, z) => (x - cx) ** 2 + (z - cz) ** 2 < far ? this.hRaw(x, z) : this.h(x, z); // ground height; no road bends the ground this close to the middle of the building
      const gh = pts.map(p => gy(p[0], p[1])), gmin = Math.min(...gh) - 1.5, G = Math.max(...gh) + 0.2; // sink into the slope, sit on its high side
      // laser-measured buildings: b.w = one entry per wing [roof type, ridge direction, ridge offset, slope, eave elevation (m, same datum as the ground), outline when there is more than one wing]
      // (four-sided roofs: 10 to 24% of sloped roofs in 8 laser-measured places, so 15%)
      // others: b.wh = wall height (m) when known, and a likely roof
      // a part of the outline that holds no building: 'deck' (eave elevation = height of the boards) or 'none'
      // a 7th value: this part is the hipped end of the gable with that number
      const W = b.w && b.w.filter(w => w[0] !== 'deck' && w[0] !== 'none'), low = isHouse && b.c !== 'shed' ? 2.1 : 1.9;
      let parts = W && W.length && Math.max(...W.map(w => w[4])) > G + 1.5 ? W.map(([t, a, o, s, y, p]) => ({ p: p || pts, t, a, o, s, y: Math.max(y, (p ? Math.max(...p.map(c => gy(c[0], c[1]))) + 0.2 : G) + low) })) : null;
      if (parts) W.forEach((w, i) => { if (w[6] >= 0) parts[i].hip = parts[W.indexOf(b.w[w[6]])]; });
      const decks = parts && b.w.length > W.length ? b.w.filter(w => w[0] === 'deck').map(w => ({ p: w[5], y: w[4] })) : [];
      if (!parts) { let t = b.wh || (isHouse ? Math.max(b.c === 'shed' ? 2.1 : 2.6, h * 0.62) : h); if (isHouse && b.c !== 'shed') t = t < 4.2 ? Math.min(3.2, Math.max(2.6, t)) : Math.max(5, t); const y = G + t; // guessed heights are off by a metre or so, but real eaves stand 2.6 to 3.2 m up for one storey and 5 m or more for two
        parts = isHouse ? guessRoof(pts, this.slope, b.c !== 'shed' && rand(303) < 0.15) : [{ p: pts, t: 'flat' }]; for (const q of parts) q.y = y; }
      if (isHouse && b.c !== 'shed') openPorches(parts, gy, rand); joinParts(parts); const top = Math.max(...parts.map(q => q.y)), pitched = parts.some(q => q.t !== 'flat');
      rc.setHex(isHouse || pitched ? roofColour(st, this.slope, hash(Math.round(cx * 3 - cz))) : sp ? 0xd8d8d6 : 0x6f7073);
      if (b.rc >= 0) rc.setHex(GFX.paveTone(b.rc, 62)); // real roof colour from the aerial photo
      let style = isHouse && b.c !== 'shed' && st ? wallStyle(st, rand(301), rand(302), cx, cz) : null; // walls people build with in this state
      if (b.wc >= 0) style = { m: b.m ?? style?.m ?? 0, c: b.wc }; // the house's own measured colour, once we have it
      const o = { b, G, gmin, gh, drawn: !!this.livePacks, parts, decks, style, warm: this.slope < 0.36, plaster, chim, paved: pv, detached: isHouse && mid.some(([x, z, a]) => a > 32 && a < 95 && Math.abs(Math.hypot(x - cx, z - cz) - 14) < 10), h: gy, wc, rc, sp, isHouse, q, rand }, ridge = addBuilding(B, o);
      if (isHouse && b.c !== 'shed') {
        if (q && q.d > 6 && q.d < 55) {
          const nx = (cx - q.px) / q.d, nz = (cz - q.pz) / q.d, edgeOff = q.e.w / 2;
          let side = 2.2; // the mailbox stands beside the driveway: metres along the road
          if (o.drive) {
            const [x, z, w, ex, ez] = o.drive, Q = this.roadQuery(ex, ez, 60) || q, r = Q.e.w / 2, start = [Q.px + (ex - Q.px) / (Q.d || 1) * r, Q.pz + (ez - Q.pz) / (Q.d || 1) * r], t = (start[1] - q.pz) * nx - (start[0] - q.px) * nz; side = t + (t > 0 ? -1 : 1) * (w / 2 + 0.8);
            ribbon(Q.d > r + 2.5 ? [start, [ex, ez], [x, z]] : [start, [x, z]], 0, w, 0.035, this.slope >= 0.45 ? 0x6e6e6e : 0x9b978e); // no surveyed driveways in live maps: draw a simple one to the garage, or beside the house. Asphalt in the north, concrete elsewhere
          }
          else if (pv) side = [2.2, -2.2, 4.8, -4.8, 7.5].find(t => !pv(q.px + nx * (edgeOff + 0.9) - nz * t, q.pz + nz * (edgeOff + 0.9) + nx * t)) ?? 2.2;
          const mx = q.px + nx * (edgeOff + 0.9) - nz * side, mz = q.pz + nz * (edgeOff + 0.9) + nx * side, mh = this.h(mx, mz);
          B.tube(mx, mz, 0.06, 0.06, mh - 0.3, mh + 1.0, C_POST, 5); box(mx, mz, 0.3, 0.5, mh + 1.0, mh + 1.32, wc.clone().multiplyScalar(0.6), Math.atan2(nx, nz)); // mailbox
        }
        for (let k = 0; k < 5; k++) { const i = Math.floor(rand(50 + k) * n), a = pts[i], c = pts[(i + 1) % n], t = 0.1 + rand(60 + k) * 0.25, x = a[0] + (c[0] - a[0]) * t, z = a[1] + (c[1] - a[1]) * t, l = Math.hypot(x - cx, z - cz) || 1; bushes.push([x + (x - cx) / l * 1.1, z + (z - cz) / l * 1.1, 0.45 + rand(70 + k) * 0.5]); }
      }
      if (sp) { const sign = this.makeSign(sp); sign.position.set(cx, Math.max(top, ridge) + 4, cz); group.add(sign); }
      const xs = pts.map(p => p[0]), zs = pts.map(p => p[1]);
      buildings.push({ p: pts, bb: [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)], sp: b.s, h, top: Math.max(top, ridge) });
    }
    // bridges: deck slab + low concrete rails + piers; tunnels: portal frames at both ends
    const C_CONC = new THREE.Color(0xb3afa6), C_PIER = new THREE.Color(0x8f8b83), C_DARK = new THREE.Color(0x09090b);
    for (const [ei, wa, wb] of mine) {
      const e = this.edges[ei]; if (!e.rng) continue; const hw = e.w / 2;
      for (const r of e.rng) {
        if (r.k === 1) {
          const u0 = Math.max(r.s0, wa), u1 = Math.min(r.s1, wb); if (u1 - u0 < 0.05) continue; const pts = this.slicePts(e, u0, u1), W = hw + 0.5, Wi = hw + 0.15, top = 1.05, bot = -1.0;
          for (let i = 1; i < pts.length; i++) {
            const a = pts[i - 1], b = pts[i], ya = this.profY(e, a.s) + LIFT, yb = this.profY(e, b.s) + LIFT;
            const o = (p, w, y) => [p.x + p.nx * w, y, p.z + p.nz * w];
            for (const sd of [-1, 1]) {
              btri(o(a, W * sd, ya + bot), o(b, W * sd, yb + bot), o(b, W * sd, yb + top), C_CONC); btri(o(a, W * sd, ya + bot), o(b, W * sd, yb + top), o(a, W * sd, ya + top), C_CONC); // outer face
              btri(o(a, Wi * sd, ya - 0.05), o(b, Wi * sd, yb - 0.05), o(b, Wi * sd, yb + top), C_PIER); btri(o(a, Wi * sd, ya - 0.05), o(b, Wi * sd, yb + top), o(a, Wi * sd, ya + top), C_PIER); // rail inner face
              btri(o(a, Wi * sd, ya + top), o(b, Wi * sd, yb + top), o(b, W * sd, yb + top), C_CONC); btri(o(a, Wi * sd, ya + top), o(b, W * sd, yb + top), o(a, W * sd, ya + top), C_CONC); // rail top
            }
            btri(o(a, -W, ya + bot), o(b, -W, yb + bot), o(b, W, yb + bot), C_PIER); btri(o(a, -W, ya + bot), o(b, W, yb + bot), o(a, W, ya + bot), C_PIER); // underside
          }
          for (let s = r.s0 + 10; s < r.s1 - 6; s += 24) { if (s < wa || s >= wb) continue;
            const p = this.ptAt(e, s), yd = this.profY(e, s) + LIFT + bot, g = this.hRaw(p.x, p.z);
            if (yd - g > 1.5) box(p.x, p.z, e.w * 0.75, 1.2, g - 1, yd, C_PIER, Math.atan2(-p.nz, p.nx));
          }
        } else if (r.k === 2) {
          const mid = this.ptAt(e, (r.s0 + r.s1) / 2); if (this.hRaw(mid.x, mid.z) - this.profY(e, mid.s) < 3) continue; // no hill above: a covered passage, not a bored tunnel
          for (const [s, dir] of [[r.s0, 1], [r.s1, -1]]) { if (s < wa || s > wb || (s === wb && wb < e.L)) continue;
            const p = this.ptAt(e, s), y0 = this.profY(e, s) + LIFT, ang = Math.atan2(-p.nz, p.nx), tx = p.nz * dir, tz = -p.nx * dir;
            for (const sd of [-1, 1]) box(p.x + p.nx * (hw + 0.9) * sd, p.z + p.nz * (hw + 0.9) * sd, 1.2, 1.6, y0 - 1, y0 + 6.2, C_CONC, ang);
            box(p.x, p.z, e.w + 3, 1.6, y0 + 4.8, y0 + 6.2, C_CONC, ang);
            box(p.x + tx * 0.9, p.z + tz * 0.9, e.w + 0.6, 0.1, y0 - 0.1, y0 + 4.8, C_DARK, ang);
          }
        }
      }
    }
    // utility poles with sagging wires, and street lights, along the roads this tile owns
    const WR = [];
    for (const [ei, wa, wb] of mine) {
      const e = this.edges[ei]; if (['service', 'track', 'unknown', 'motorway'].includes(e.c)) continue;
      const major = ['trunk', 'primary', 'secondary', 'tertiary'].includes(e.c); let last = null;
      for (let s = 15, st = major ? 36 : 48; s < Math.min(e.L - 5, wb); s += st) { if (s < wa - st) continue; const far = s < wa; // the pole before this stretch stands in the next tile: only its wires are ours
        if (e.rng && this.kindAt(e, s)) { last = null; continue; }
        const p = this.pointOnEdge(e, s, 1), off = e.w / 2 + (major ? 2.4 : 1.6), px = p.x - p.dz * off, pz = p.z + p.dx * off, g0 = this.h(px, pz);
        if (this.roadQuery(px, pz, 12)?.d < 2.6) { last = null; continue; } // never in another road's lane
        const H = major ? 9.6 : 8.6, ang = Math.atan2(p.dx, p.dz); if (!far) { B.tube(px, pz, 0.17, 0.12, g0 - 0.5, g0 + H, C_POLE, 7); box(px, pz, 2.4, 0.12, g0 + H - 0.75, g0 + H - 0.6, C_POLE, ang);
        for (const t of [-1.05, 0.4, 1.05]) B.tube(px - p.dz * t, pz + p.dx * t, 0.05, 0.04, g0 + H - 0.6, g0 + H - 0.4, C_LAMP, 5);
        if (hash(ei * 31 + Math.round(s)) < 0.3) B.tube(px + p.dx * 0.35, pz + p.dz * 0.35, 0.26, 0.26, g0 + H - 2.5, g0 + H - 1.4, C_LAMP, 8); // transformer
        if (major) { const ax = px + p.dz * 2.1, az = pz - p.dx * 2.1; box((px + ax) / 2, (pz + az) / 2, 0.09, 2.1, g0 + 7.0, g0 + 7.1, C_LAMP, Math.atan2(p.dz, -p.dx)); box(ax, az, 0.3, 0.6, g0 + 6.88, g0 + 7.0, C_BULB, Math.atan2(p.dz, -p.dx)); }
        }
        const tips = [-1.05, 0.4, 1.05].map(t => [px - p.dz * t, g0 + H - 0.4, pz + p.dx * t]);
        if (last) tips.forEach((b2, i) => { const a = last[i]; for (let k = 0; k < 6; k++) for (const u of [k / 6, (k + 1) / 6]) WR.push(a[0] + (b2[0] - a[0]) * u, a[1] + (b2[1] - a[1]) * u - 0.9 * 4 * u * (1 - u), a[2] + (b2[2] - a[2]) * u); });
        last = tips;
      }
    }
    if (WR.length) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(WR, 3)); group.add(new THREE.LineSegments(g, this.wireMat)); }
    // green street name signs at corners where differently named streets meet
    const seen = new Set();
    for (const [ei, wa, wb] of mine) for (const nd of [wa ? -1 : this.edges[ei].a, wb < this.edges[ei].L ? -1 : this.edges[ei].b]) { if (nd < 0) continue;
      if (seen.has(nd)) continue; seen.add(nd); const L = this.adj[nd]; if (L.length < 3) continue;
      const arms = []; for (const a of L) { const e = this.edges[a.e]; if (e.n && !['service', 'track'].includes(e.c) && !arms.some(o => o.e.n === e.n)) { const p = this.pointOnEdge(e, Math.min(6, e.L), a.dir); arms.push({ e, dx: p.dx, dz: p.dz }); } }
      if (arms.length < 2) continue; const [A1, B1] = arms; let sx = A1.dx + B1.dx, sz = A1.dz + B1.dz; const l = Math.hypot(sx, sz); if (l < 0.5) { sx = -A1.dz; sz = A1.dx; } else { sx /= l; sz /= l; }
      const [nx, nz] = this.nodes[nd]; let x, z, ok = false; for (let r = 5; r < 16 && !ok; r += 1) { x = nx + sx * r; z = nz + sz * r; const q = this.roadQuery(x, z, 14); ok = !q || q.d > q.e.w / 2 + 0.8; } if (!ok) continue;
      const g0 = this.h(x, z); B.tube(x, z, 0.045, 0.045, g0 - 0.3, g0 + 3.15, C_LAMP, 6);
      arms.slice(0, 2).forEach((a, i) => { const m = this.streetSign(a.e.n); m.position.set(x, g0 + 2.95 - i * 0.36, z); m.rotation.y = Math.atan2(-a.dz, a.dx); group.add(m); });
    }
    const TX = (d.x || 0) * this.tileSize, TZ = (d.z || 0) * this.tileSize, inT = (x, z) => x >= TX && z >= TZ && x < TX + this.tileSize && z < TZ + this.tileSize;
    for (const sp of this.specials) if (sp.st !== undefined && inT(sp.x, sp.z)) { // roadside farm stand: counter, crates, striped roof, sign
      const a = sp.st, fx = Math.sin(a), fz = Math.cos(a), rx = fz, rz = -fx, g0 = Math.min(this.h(sp.x, sp.z), this.h(sp.x + fx * 1.5, sp.z + fz * 1.5)), W = new THREE.Color(0x9a7348), pt = (r, f) => [sp.x + rx * r + fx * f, sp.z + rz * r + fz * f];
      box(sp.x, sp.z, 4, 2, g0 - 0.6, g0 + 0.12, W, a); { const c = pt(0, 0.7); box(c[0], c[1], 3.6, 0.6, g0, g0 + 0.95, W, a); }
      for (const r of [-1.85, 1.85]) for (const f of [-0.85, 0.9]) { const c = pt(r, f); B.tube(c[0], c[1], 0.06, 0.06, g0, g0 + 2.4, C_POLE, 6); }
      for (let i = 0; i < 8; i++) { const c = pt(-1.93 + i * 0.55, 0.1); box(c[0], c[1], 0.55, 2.9, g0 + 2.4, g0 + 2.5, new THREE.Color(i % 2 ? 0xf4f1e6 : 0x3f9142), a); }
      [0xd9542b, 0xc22f2f, 0x7fae3a, 0xe0b040, 0xd9542b].forEach((h, i) => { const c = pt(-1.4 + i * 0.7, 0.7); box(c[0], c[1], 0.55, 0.45, g0 + 0.95, g0 + 1.14, new THREE.Color(h), a); });
      const sign = this.makeSign(sp); sign.position.set(sp.x, g0 + 5, sp.z); sign.scale.set(8, 3, 1); group.add(sign);
    }
    // trails: brown signposts where a named one meets a road; steel rails and ties where the track is still there
    for (const h of this.trails.heads(this)) if (inT(h.x, h.z)) {
      const g0 = this.h(h.x, h.z), m = this.streetSign(h.n, '#5b3a1e', '#ffe9a8'); B.tube(h.x, h.z, 0.07, 0.07, g0 - 0.3, g0 + 1.75, C_POLE, 6);
      m.position.set(h.x + Math.sin(h.ang) * 0.1, g0 + 1.5, h.z + Math.cos(h.ang) * 0.1); m.rotation.y = h.ang; group.add(m);
    }
    const RAIL = new THREE.Color(0x8a6f5c), TIE = new THREE.Color(0x4a3b2e);
    for (const t of this.trails.inBox(TX, TZ, TX + this.tileSize, TZ + this.tileSize)) if (t.k === 'track') for (let i = 1; i < t.p.length; i++) {
      const [x1, z1] = t.p[i - 1], [x2, z2] = t.p[i], L = Math.hypot(x2 - x1, z2 - z1), a = Math.atan2(x2 - x1, z2 - z1), nx = Math.cos(a), nz = -Math.sin(a), n = Math.max(1, Math.round(L / 4));
      for (let j = 0; j < n; j++) {
        const at = u => [x1 + (x2 - x1) * u, z1 + (z2 - z1) * u], A0 = at(j / n), B0 = at((j + 1) / n), mx = (A0[0] + B0[0]) / 2, mz = (A0[1] + B0[1]) / 2; if (!inT(mx, mz)) continue; const q = this.roadQuery(mx, mz, 12); if (q && q.d < q.e.w / 2 + 1.5) continue;
        const y = this.h(mx, mz); for (const s of [-0.72, 0.72]) box(mx + nx * s, mz + nz * s, 0.08, L / n, y, y + 0.17, RAIL, a);
        const m = Math.max(1, Math.round(L / n / (this.touch ? 1.6 : 0.8))); for (let k = 0; k < m; k++) { const u = (j + (k + 0.5) / m) / n, [x, z] = at(u); box(x, z, 2.4, 0.22, this.h(x, z) - 0.05, this.h(x, z) + 0.06, TIE, a); }
      }
    }
    if (P.length) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.setAttribute('aL', new THREE.Float32BufferAttribute(A, 3));
      const U = new Float32Array(P.length / 3 * 2); for (let i = 0, j = 0; i < P.length; i += 3, j += 2) { U[j] = P[i] * 0.22; U[j + 1] = P[i + 2] * 0.22; }
      g.setAttribute('uv', new THREE.BufferAttribute(U, 2)); g.computeVertexNormals();
      const rm = new THREE.Mesh(g, this.roadMat); rm.receiveShadow = this.shadows; rm.renderOrder = 2; group.add(rm);
    }
    const m4 = new THREE.Matrix4(), q4 = new THREE.Quaternion(), v3 = new THREE.Vector3(), s3 = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), tint = new THREE.Color(), trees = [];
    const inst = (geo, N, fill, kind) => { const im = new THREE.InstancedMesh(geo, this.treeMat, N); im.userData.shared = true; for (let i = 0; i < N; i++) { fill(i); m4.compose(v3, q4, s3); im.setMatrixAt(i, m4); im.setColorAt(i, tint); } im.castShadow = this.shadows; im.receiveShadow = false; if (this.shadows) GFX.lightShadow(im); if (kind) { im.userData.kind = kind; trees.push(im); } group.add(im); };
    if (bushes.length) inst(this.treeG.bush, bushes.length, i => { const [x, z, r] = bushes[i]; v3.set(x, this.h(x, z) - 0.05, z); s3.set(r, r, r); q4.setFromAxisAngle(up, x); tint.setHSL(0.27 + 0.05 * hash(i + Math.round(x)), 0.42, 0.17); });
    if (B.n) { const bm = B.mesh(this.bldMat); bm.castShadow = bm.receiveShadow = this.shadows; group.add(bm); }
    // trees: real positions and heights from the lidar canopy; some groves are mostly evergreen
    const tr = this.treesOf(d, d.x || 0, d.z || 0), sets = { oak: [], pine: [] }, nTree = Math.min(tr.length / 3, this.touch ? 170 : 420);
    for (let i = 0; i < nTree; i++) { const x = tr[i * 3], z = tr[i * 3 + 1]; { const q = this.trails.at(x, z); if (q && q.d < (q.t.k === 'hike' ? 0.4 : 1)) continue; } const grove = hash(Math.floor(x / 55) * 71 + Math.floor(z / 55) * 137); sets[hash(Math.round(x * 5 + z * 9)) < (this.warm ? 0 : grove < 0.22 ? 0.75 : 0.08) ? 'pine' : 'oak'].push(i); }
    for (const kind of ['oak', 'pine']) if (sets[kind].length) inst(this.treeG[kind][2], sets[kind].length, k => {
      const i = sets[kind][k] * 3, x = tr[i], z = tr[i + 1], h = tr[i + 2], r = hash(Math.round(x * 3 + z * 7)), w = Math.min(h * (1.05 + r * 0.5), 9 + h * 0.55); let wd = w; if (kind === 'pine') { const q = this.roadQuery(x, z, 6); if (q) wd = Math.min(w, Math.max(h * 0.45, (q.d - q.e.w / 2 + 0.6) / 0.21)); } // evergreens keep their low branches off the road
      v3.set(x, this.h(x, z) - 0.25, z); s3.set(wd, h, wd); q4.setFromAxisAngle(up, r * 6.28);
      if (kind === 'pine') tint.setHSL(0.36 + 0.04 * r, 0.34, 0.13 + 0.05 * r); else { const r2 = hash(Math.round(x * 11 - z * 5)); tint.setHSL(0.215 + 0.085 * r2, 0.45 + 0.12 * r, 0.155 + 0.075 * r); }
      const v = d.tc ? TC64.indexOf(d.tc[sets[kind][k]]) : -1; if (v >= 0) { const G = (0.165 + 0.05 * (v >> 4)) * (0.88 + 0.24 * r) * (kind === 'pine' ? 0.72 : 1); tint.setRGB(G * (0.52 + 0.1 * (v >> 2 & 3)), G, G * (kind === 'pine' ? 0.42 : 0.2 + 0.08 * (v & 3))); } // this crown's own green
    }, kind);
    return { group, buildings, trees };
  }

  streetSign(name, bg = null, fg = '#fff') {
    const key = 'st|' + (bg || '') + name; let m = this.signCache.get(key);
    if (!m) {
      const cv = document.createElement('canvas'), g = cv.getContext('2d'); g.font = '700 40px Arial'; const w = Math.min(500, Math.ceil(g.measureText(name).width) + 36); cv.width = w; cv.height = 60;
      g.fillStyle = bg || '#0b5a34'; g.fillRect(0, 0, w, 60); g.strokeStyle = fg; g.lineWidth = 3; g.strokeRect(4, 4, w - 8, 52); g.fillStyle = fg; g.font = '700 40px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(name, w / 2, 32, w - 24);
      const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; m = { mat: new THREE.MeshLambertMaterial({ map: t }), w: w / 60 * 0.32 }; this.signCache.set(key, m);
    }
    const G = this.blade || (this.blade = new THREE.PlaneGeometry(1, 1)), o = new THREE.Group();
    for (const r of [0, Math.PI]) { const f = new THREE.Mesh(G, m.mat); f.scale.set(m.w, 0.32, 1); f.rotation.y = r; f.position.z = r ? -0.02 : 0.02; f.userData.shared = true; o.add(f); }
    return o;
  }
  makeSign(sp) {
    const key = sp.k + '|' + sp.name;
    let tex = this.signCache.get(key);
    if (!tex) {
      const cv = document.createElement('canvas'); cv.width = 512; cv.height = 192; const g = cv.getContext('2d');
      const c = '#' + SPECIAL[sp.k].color.toString(16).padStart(6, '0');
      g.fillStyle = '#fff'; roundRect(g, 4, 4, 504, 184, 26); g.fill();
      g.fillStyle = c; roundRect(g, 14, 14, 484, 164, 20); g.fill();
      g.fillStyle = '#fff'; g.textAlign = 'center'; g.font = '900 64px Nunito, Arial'; fitText(g, sp.name, 256, 92, 460, 64);
      g.font = '800 36px Nunito, Arial'; g.fillText(SPECIAL[sp.k].label, 256, 152);
      tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; this.signCache.set(key, tex);
    }
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthWrite: false }));
    s.scale.set(12, 4.5, 1); s.userData.shared = true; return s;
  }
}

export function roundRect(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
export function fitText(g, text, x, y, maxW, size) { let s = size; const f = g.font; while (s > 18) { g.font = f.replace(/\d+px/, s + 'px'); if (g.measureText(text).width <= maxW) break; s -= 4; } g.fillText(text, x, y); }
function polyArea(p) { let a = 0; for (let i = 0; i < p.length; i++) { const [x1, z1] = p[i], [x2, z2] = p[(i + 1) % p.length]; a += x1 * z2 - x2 * z1; } return a / 2; }
function pip(poly, x, z) { let inside = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, zi] = poly[i], [xj, zj] = poly[j]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) inside = !inside; } return inside; }
function circlePoly(p, x, z, r) {
  const inside = pip(p, x, z); let bd = Infinity, bx = 0, bz = 0;
  for (let i = 0; i < p.length; i++) {
    const [x1, z1] = p[i], [x2, z2] = p[(i + 1) % p.length]; const dx = x2 - x1, dz = z2 - z1, l2 = dx * dx + dz * dz || 1e-6;
    let t = ((x - x1) * dx + (z - z1) * dz) / l2; t = t < 0 ? 0 : t > 1 ? 1 : t; const px = x1 + dx * t, pz = z1 + dz * t, d = Math.hypot(x - px, z - pz);
    if (d < bd) { bd = d; bx = px; bz = pz; }
  }
  if (!inside && bd >= r) return null;
  let nx = x - bx, nz = z - bz; const l = Math.hypot(nx, nz) || 1; nx /= l; nz /= l;
  if (inside) { nx = -nx; nz = -nz; return [nx * (bd + r), nz * (bd + r)]; }
  return [nx * (r - bd), nz * (r - bd)];
}
export { pip };

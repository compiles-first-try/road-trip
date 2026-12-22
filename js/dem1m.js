// USGS 3DEP seamless 1 m lidar DEM (S1M) read straight from the public USGS bucket, no server needed.
// Tiles: 10 km Cloud-Optimized GeoTIFFs in NAD83(2011) Conus Albers (EPSG:5070), float32 metres NAVD88,
// 512 px internal tiles + overviews (2 m, 4 m …). We read only the internal tiles a region needs (HTTP range requests).
// Not every place in the US has 1 m lidar yet; callers fall back to the coarser terrain when a tile is missing.

const BASE = 'https://prd-tnm.s3.amazonaws.com/', PRE = 'StagedProducts/Elevation/S1M/';

// ---------- EPSG:5070 Albers equal-area conic on GRS80 (Snyder 1987, eq. 14-1 … 14-12) ----------
const A = 6378137, E2 = 0.006694380022900787, E = Math.sqrt(E2), R = Math.PI / 180;
const q = p => { const s = Math.sin(p); return (1 - E2) * (s / (1 - E2 * s * s) - Math.log((1 - E * s) / (1 + E * s)) / (2 * E)); };
const m = p => Math.cos(p) / Math.sqrt(1 - E2 * Math.sin(p) ** 2);
const P1 = 29.5 * R, P2 = 45.5 * R, P0 = 23 * R, L0 = -96 * R;
const N = (m(P1) ** 2 - m(P2) ** 2) / (q(P2) - q(P1)), C = m(P1) ** 2 + N * q(P1), RHO0 = A * Math.sqrt(C - N * q(P0)) / N;
export function albers(lon, lat) { const rho = A * Math.sqrt(C - N * q(lat * R)) / N, th = N * (lon * R - L0); return [rho * Math.sin(th), RHO0 - rho * Math.cos(th)]; }

// ---------- byte ranges with a small cache ----------
const BLK = 65536;
class Ranged {
  constructor(url) { this.url = url; this.blocks = new Map(); }
  async bytes(off, len) {
    const b0 = Math.floor(off / BLK), b1 = Math.floor((off + len - 1) / BLK), need = [];
    for (let b = b0; b <= b1; b++) if (!this.blocks.has(b)) need.push(b);
    if (need.length) {
      const s = need[0] * BLK, e = (need[need.length - 1] + 1) * BLK - 1;
      const p = fetch(this.url, { headers: { Range: `bytes=${s}-${e}` } }).then(r => { if (!r.ok) throw new Error('S1M ' + r.status); return r.arrayBuffer(); });
      for (const b of need) this.blocks.set(b, p.then(ab => new Uint8Array(ab, (b - need[0]) * BLK, Math.min(BLK, ab.byteLength - (b - need[0]) * BLK))));
    }
    const out = new Uint8Array(len); let o = 0;
    for (let b = b0; b <= b1; b++) {
      const blk = await this.blocks.get(b), st = b === b0 ? off - b * BLK : 0, n = Math.min(blk.length - st, len - o);
      out.set(blk.subarray(st, st + n), o); o += n;
    }
    return out;
  }
  async raw(off, len) { const r = await fetch(this.url, { headers: { Range: `bytes=${off}-${off + len - 1}` } }); if (!r.ok) throw new Error('S1M ' + r.status); return new Uint8Array(await r.arrayBuffer()); }
}

// ---------- minimal GeoTIFF (classic + BigTIFF, tiled, LZW/deflate, predictor 1/2/3, float32) ----------
async function openTiff(url) {
  const rg = new Ranged(url), h = await rg.bytes(0, 16), dv = new DataView(h.buffer);
  const le = h[0] === 0x49, big = dv.getUint16(2, le) === 43;
  const u16 = (d, o) => d.getUint16(o, le), u32 = (d, o) => d.getUint32(o, le), u64 = (d, o) => Number(d.getBigUint64(o, le));
  let ifdOff = big ? u64(dv, 8) : u32(dv, 4); const ifds = [];
  const TS = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8, 16: 8 };
  while (ifdOff && ifds.length < 12) {
    const cntB = await rg.bytes(ifdOff, big ? 8 : 2), cdv = new DataView(cntB.buffer), n = big ? u64(cdv, 0) : u16(cdv, 0);
    const es = big ? 20 : 12, body = await rg.bytes(ifdOff + (big ? 8 : 2), n * es + (big ? 8 : 4)), bd = new DataView(body.buffer), tags = {};
    for (let i = 0; i < n; i++) {
      const o = i * es, tag = u16(bd, o), type = u16(bd, o + 2), cnt = big ? u64(bd, o + 4) : u32(bd, o + 4), sz = (TS[type] || 1) * cnt, inl = sz <= (big ? 8 : 4);
      tags[tag] = { type, cnt, inl, off: inl ? null : (big ? u64(bd, o + 12) : u32(bd, o + 8)), data: inl ? body.slice(o + (big ? 12 : 8), o + (big ? 12 : 8) + sz) : null };
    }
    ifds.push(tags); ifdOff = big ? u64(bd, n * es) : u32(bd, n * es);
  }
  const val = async (t, k) => {
    const x = t[k]; if (!x) return null; const sz = (TS[x.type] || 1) * x.cnt, b = x.inl ? x.data : await rg.bytes(x.off, sz), d = new DataView(b.buffer, b.byteOffset, b.byteLength), out = [];
    for (let i = 0; i < x.cnt; i++) out.push(x.type === 3 ? u16(d, i * 2) : x.type === 4 ? u32(d, i * 4) : x.type === 16 ? u64(d, i * 8) : x.type === 12 ? d.getFloat64(i * 8, le) : x.type === 2 ? b[i] : u32(d, i * 4));
    return out;
  };
  const imgs = [];
  for (const t of ifds) {
    const [w] = await val(t, 256), [hh] = await val(t, 257), tw = t[322] ? (await val(t, 322))[0] : 0, th = t[323] ? (await val(t, 323))[0] : 0;
    if (!tw) continue; // only tiled images
    imgs.push({ t, w, h: hh, tw, th, comp: (await val(t, 259))?.[0] || 1, pred: (await val(t, 317))?.[0] || 1, offs: null, cnts: null });
  }
  const base = imgs[0], sc = await val(base.t, 33550), tp = await val(base.t, 33922), nd = await val(base.t, 42113);
  const geo = { x0: tp[3] - tp[0] * sc[0], y0: tp[4] + tp[1] * sc[1], res: sc[0], nodata: nd ? parseFloat(String.fromCharCode(...nd.filter(c => c))) : null };
  for (const im of imgs) im.res = geo.res * base.w / im.w;
  return { rg, imgs, geo, le, val };
}
function lzw(src, outLen) {
  const out = new Uint8Array(outLen); let op = 0, bp = 0, cw = 9; const dict = new Array(4096); let next = 258, prev = null;
  const read = () => { let v = 0; for (let i = 0; i < cw; i++) { const by = src[(bp >> 3)]; v = (v << 1) | ((by >> (7 - (bp & 7))) & 1); bp++; } return v; };
  for (let i = 0; i < 256; i++) dict[i] = [i];
  while ((bp + cw) <= src.length * 8) {
    const c = read(); if (c === 257) break;
    if (c === 256) { cw = 9; next = 258; prev = null; continue; }
    let ent = c < next && dict[c] ? dict[c] : (prev ? prev.concat(prev[0]) : null); if (!ent) break;
    for (let i = 0; i < ent.length && op < outLen; i++) out[op++] = ent[i];
    if (prev && next < 4096) dict[next++] = prev.concat(ent[0]);
    prev = ent; if (next + 1 >= (1 << cw) && cw < 12) cw++;
  }
  return out;
}
async function inflate(src) { const ds = new DecompressionStream('deflate'), w = ds.writable.getWriter(); w.write(src); w.close(); return new Uint8Array(await new Response(ds.readable).arrayBuffer()); }
async function readTile(T, im, tx, ty) {
  if (!im.offs) { im.offs = await T.val(im.t, 324); im.cnts = await T.val(im.t, 325); }
  const i = ty * Math.ceil(im.w / im.tw) + tx, off = im.offs[i], cnt = im.cnts[i], n = im.tw * im.th;
  if (!cnt) return null;
  let b = await T.rg.raw(off, cnt);
  b = im.comp === 5 ? lzw(b, n * 4) : im.comp === 8 || im.comp === 32946 ? await inflate(b) : b;
  if (im.pred === 3) { // floating point predictor: undo byte-wise differencing per row, then un-shuffle bytes
    const rowB = im.tw * 4, o = new Uint8Array(n * 4);
    for (let r = 0; r < im.th; r++) {
      const s = r * rowB; for (let k = 1; k < rowB; k++) b[s + k] = (b[s + k] + b[s + k - 1]) & 255;
      for (let c = 0; c < im.tw; c++) for (let k = 0; k < 4; k++) o[s + c * 4 + (T.le ? 3 - k : k)] = b[s + k * im.tw + c];
    }
    b = o;
  }
  const f = new Float32Array(n), dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  for (let k = 0; k < n; k++) f[k] = dv.getFloat32(k * 4, T.le);
  if (im.pred === 2) for (let r = 0; r < im.th; r++) for (let c = 1; c < im.tw; c++) f[r * im.tw + c] += f[r * im.tw + c - 1];
  return f;
}

// ---------- which 10 km tile, and the folder listing that gives its file name ----------
const lists = new Map(), tiffs = new Map();
const pad = (v, n) => String(Math.abs(v)).padStart(n, '0');
async function listFolder(f) {
  if (!lists.has(f)) lists.set(f, (async () => {
    const keys = []; let tok = '';
    for (let g = 0; g < 5; g++) {
      const r = await fetch(`${BASE}?list-type=2&prefix=${PRE}${f}/&max-keys=1000${tok ? '&continuation-token=' + encodeURIComponent(tok) : ''}`); if (!r.ok) break;
      const x = await r.text(); for (const m2 of x.matchAll(/<Key>([^<]+\.tif)<\/Key>/g)) keys.push(m2[1]);
      const t = x.match(/<NextContinuationToken>([^<]+)</); if (!t) break; tok = t[1];
    }
    return keys;
  })());
  return lists.get(f);
}
async function tileFor(x, y) { // Albers metres -> opened tiff covering it, or null
  const nk = Math.ceil(y / 10000) * 10, ek = Math.floor(x / 10000) * 10;
  const name = `n${pad(nk, 4)}${ek < 0 ? 'w' : 'e'}${pad(ek, 4)}`, folder = `n${pad(Math.floor(nk / 100), 2)}${ek < 0 ? 'w' : 'e'}${pad(Math.floor(Math.abs(ek) / 100), 2)}`;
  if (tiffs.has(name)) return tiffs.get(name);
  const p = (async () => {
    const keys = await listFolder(folder), key = keys.filter(k => k.includes('/' + name + '/')).sort().pop(); if (!key) return null;
    const T = await openTiff(BASE + key), g = T.geo;
    if (!(x >= g.x0 && x <= g.x0 + g.res * T.imgs[0].w && y <= g.y0 && y >= g.y0 - g.res * T.imgs[0].h)) return null; // naming convention mismatch: don't guess
    return T;
  })().catch(e => { console.warn('S1M', name, e); return null; });
  tiffs.set(name, p); return p;
}

// ---------- public: fill an n×n grid (game coords) with heights in centimetres, or null if no 1 m data ----------
// inv(x,z) -> [lon,lat]; x0,z0 = grid origin (game m), step (m). Uses the overview closest to `step`.
export async function sampleGrid(inv, x0, z0, step, n) {
  const pts = new Float64Array(n * n * 2);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const [lon, lat] = inv(x0 + i * step, z0 + j * step), [ax, ay] = albers(lon, lat); pts[(j * n + i) * 2] = ax; pts[(j * n + i) * 2 + 1] = ay; }
  const out = new Float32Array(n * n).fill(NaN); let got = 0;
  const tcache = new Map();
  // tiles involved: corners + middle are enough for a 900 m region (≤ 4 tiles)
  const corners = [0, n - 1, n * (n - 1), n * n - 1, (n >> 1) * n + (n >> 1)];
  const Ts = new Set(); for (const c of corners) { const T = await tileFor(pts[c * 2], pts[c * 2 + 1]); if (T) Ts.add(T); }
  for (const T of Ts) {
    const g = T.geo; let im = T.imgs[0]; for (const c of T.imgs) if (c.res <= step * 1.01 && c.res > im.res) im = c; // coarsest level that still has ≤ step pixels
    // load every internal tile the grid touches, then sample synchronously
    const need = new Set(), ntx = Math.ceil(im.w / im.tw);
    for (let k = 0; k < n * n; k++) {
      const fx = (pts[k * 2] - g.x0) / im.res - 0.5, fy = (g.y0 - pts[k * 2 + 1]) / im.res - 0.5; if (fx < 0 || fy < 0 || fx >= im.w - 1 || fy >= im.h - 1) continue;
      const ix = Math.floor(fx), iy = Math.floor(fy); for (const [px, py] of [[ix, iy], [ix + 1, iy + 1], [ix + 1, iy], [ix, iy + 1]]) need.add(Math.floor(py / im.th) * ntx + Math.floor(px / im.tw));
    }
    const tl = new Map(); await Promise.all([...need].map(async i => tl.set(i, await readTile(T, im, i % ntx, Math.floor(i / ntx)).catch(() => null))));
    for (let k = 0; k < n * n; k++) {
      if (!isNaN(out[k])) continue;
      const fx = (pts[k * 2] - g.x0) / im.res - 0.5, fy = (g.y0 - pts[k * 2 + 1]) / im.res - 0.5; if (fx < 0 || fy < 0 || fx >= im.w - 1 || fy >= im.h - 1) continue;
      const ix = Math.floor(fx), iy = Math.floor(fy), u = fx - ix, v = fy - iy; let s = 0, ws = 0;
      for (let q = 0; q < 4; q++) {
        const px = ix + (q & 1), py = iy + (q >> 1), w = ((q & 1) ? u : 1 - u) * ((q >> 1) ? v : 1 - v), t = tl.get(Math.floor(py / im.th) * ntx + Math.floor(px / im.tw)); if (!t) continue;
        const val = t[(py % im.th) * im.tw + (px % im.tw)]; if (!(val > -1000) || val === g.nodata) continue; s += val * w; ws += w;
      }
      if (ws > 0.5) { out[k] = s / ws * 100; got++; }
    }
  }
  return got > n * n * 0.6 ? out : null;
}

// Real building heights and the houses OpenStreetMap is missing, for play-anywhere maps.
// Source: Overture Maps buildings (ODbL, © OpenStreetMap contributors, Microsoft, Esri, USGS), one big PMTiles file that the browser reads in small pieces.
import { area, boxOf } from './roofs.js';
import { CODE } from './walls.js';
const S3 = 'https://overturemaps-extras-us-west-2.s3.us-west-2.amazonaws.com/', Z = 14;

// ---------- PMTiles v3: find one tile inside the big file ----------
async function part(url, off, len, sig) { const r = await fetch(url, { headers: { Range: `bytes=${off}-${off + len - 1}` }, signal: sig }); if (r.status !== 206) throw new Error('building file ' + r.status); return new Uint8Array(await r.arrayBuffer()); }
async function gunzip(u8) { return new Uint8Array(await new Response(new Blob([u8]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()); }
const unzip = (u8, kind) => kind === 2 ? gunzip(u8) : u8;
function reader(b) { let p = 0; return { get end() { return p >= b.length; }, get p() { return p; }, set p(v) { p = v; }, v() { let r = 0, m = 1, c; do { c = b[p++]; r += (c & 127) * m; m *= 128; } while (c > 127); return r; } }; }
function directory(b) {
  const r = reader(b), n = r.v(), e = []; let id = 0;
  for (let i = 0; i < n; i++) e.push({ id: id += r.v(), run: 0, len: 0, off: 0 });
  for (const x of e) x.run = r.v(); for (const x of e) x.len = r.v();
  e.forEach((x, i) => { const o = r.v(); x.off = o === 0 && i ? e[i - 1].off + e[i - 1].len : o - 1; });
  return e;
}
function find(e, id) { let a = 0, b = e.length - 1; while (a <= b) { const m = (a + b) >> 1; if (e[m].id > id) b = m - 1; else a = m + 1; } const x = e[b]; return x && (x.run === 0 || id < x.id + x.run) ? x : null; }
export function tileId(z, x, y) { // place of a tile along the Hilbert curve
  let id = (4 ** z - 1) / 3;
  for (let s = 2 ** z / 2; s >= 1; s /= 2) { const rx = x & s ? 1 : 0, ry = y & s ? 1 : 0; id += s * s * ((3 * rx) ^ ry); if (!ry) { if (rx) { x = s - 1 - (x & (s - 1)); y = s - 1 - (y & (s - 1)); } [x, y] = [y, x]; } x &= s - 1; y &= s - 1; }
  return id;
}
async function openFile(sig) {
  const xml = await (await fetch(S3 + '?list-type=2&prefix=tiles/&delimiter=/', { signal: sig })).text(); // only the newest two releases stay online
  const rel = [...xml.matchAll(/<Prefix>tiles\/([\d.-]+)\/<\/Prefix>/g)].map(m => m[1]).sort().reverse(); if (!rel.length) throw new Error('no building release');
  for (const r of rel) {
    try {
      const url = `${S3}tiles/${r}/buildings.pmtiles`, h = await part(url, 0, 16384, sig), d = new DataView(h.buffer), n = o => Number(d.getBigUint64(o, true));
      if (h[7] !== 3 || h[101] !== Z) throw new Error('unknown building file');
      const F = { url, leaf: n(40), data: n(56), ci: h[97], ct: h[98], leaves: new Map(), sig };
      F.root = directory(await unzip(n(8) + n(16) <= h.length ? h.slice(n(8), n(8) + n(16)) : await part(url, n(8), n(16), sig), F.ci)); return F;
    } catch (e) { if (r === rel.at(-1) || sig?.aborted) throw e; }
  }
}
async function readTile(F, x, y) {
  const id = tileId(Z, x, y); let dir = F.root;
  for (let k = 0; k < 4; k++) {
    const e = find(dir, id); if (!e) return null;
    if (e.run) return unzip(await part(F.url, F.data + e.off, e.len, F.sig), F.ct);
    let l = F.leaves.get(e.off); if (!l) F.leaves.set(e.off, l = part(F.url, F.leaf + e.off, e.len, F.sig).then(b => unzip(b, F.ci)).then(directory)); dir = await l;
  }
  return null;
}
// ---------- vector tile: outline, height and maker of every building ----------
const TD = new TextDecoder(), WANT = ['height', '@height_source', '@geometry_source', 'sources', 'id', 'class', 'is_underground'];
function decode(buf, tx, ty, out) {
  const fields = (b, f) => { const r = reader(b); while (!r.end) { const t = r.v(), n = Math.floor(t / 8), w = t & 7; if (w === 0) f(n, r.v()); else if (w === 2) { const l = r.v(); f(n, b.subarray(r.p, r.p + l)); r.p += l; } else { const l = w === 1 ? 8 : 4; f(n, b.subarray(r.p, r.p + l), w); r.p += l; } } };
  fields(buf, (n, layer) => {
    if (n !== 3) return; let name = '', ext = 4096; const keys = [], vals = [], feats = [];
    fields(layer, (k, v) => { if (k === 1) name = TD.decode(v); else if (k === 2) feats.push(v); else if (k === 3) keys.push(TD.decode(v)); else if (k === 4) vals.push(v); else if (k === 5) ext = v; });
    if (name !== 'building') return;
    const value = b => { let o; fields(b, (k, v) => { if (k === 1) o = TD.decode(v); else if (k === 2) o = new DataView(v.buffer, v.byteOffset).getFloat32(0, true); else if (k === 3) o = new DataView(v.buffer, v.byteOffset).getFloat64(0, true); else if (k === 6) o = v % 2 ? -(v + 1) / 2 : v / 2; else o = v; }); return o; }, memo = [];
    const list = b => { const r = reader(b), a = []; while (!r.end) a.push(r.v()); return a; };
    for (const f of feats) {
      let tags = [], geo = [], type = 0; fields(f, (k, v) => { if (k === 2) tags = list(v); else if (k === 3) type = v; else if (k === 4) geo = list(v); }); if (type !== 3) continue;
      const P = {}; for (let i = 0; i < tags.length; i += 2) { const k = keys[tags[i]]; if (WANT.includes(k)) P[k] = memo[tags[i + 1]] ??= value(vals[tags[i + 1]]); }
      if (P.is_underground) continue;
      let x = 0, y = 0, best = null, ring = null, ba = 0; const zz = v => v % 2 ? -(v + 1) / 2 : v / 2, close = () => { if (ring && ring.length > 2) { const a = area(ring); if (a > ba) { ba = a; best = ring; } } };
      for (let i = 0; i < geo.length;) { const c = geo[i++], cmd = c & 7, m = c >> 3; if (cmd === 7) continue; for (let k = 0; k < m; k++) { x += zz(geo[i++]); y += zz(geo[i++]); if (cmd === 1) { close(); ring = []; } ring.push([x, y]); } } close();
      if (!best) continue;
      const cut = best.some(q => q[0] < 0 || q[1] < 0 || q[0] > ext || q[1] > ext), old = out.get(P.id); if (old && old.size >= ba) continue; // a building on a tile border comes twice: keep the fuller one
      const N = 2 ** Z, ll = best.map(([u, v]) => [(tx + u / ext) / N * 360 - 180, Math.atan(Math.sinh(Math.PI * (1 - 2 * (ty + v / ext) / N))) * 180 / Math.PI]);
      const s0 = String(P.sources || ''), way = P['@geometry_source'] === 'OpenStreetMap' ? (s0.match(/"record_id":"w(\d+)@/) || [])[1] : null;
      out.set(P.id, { ll, size: ba, cut, h: P.height > 0 ? P.height : null, src: P['@height_source'] || P['@geometry_source'] || '', osm: P['@geometry_source'] === 'OpenStreetMap', way: way ? +way : null, cls: P.class || '' });
    }
  });
}
export async function buildingsIn({ w, s, e, n }, say = () => { }, sig) {
  const X = lon => Math.floor((lon + 180) / 360 * 2 ** Z), Y = lat => { const r = lat * Math.PI / 180; return Math.floor((1 - Math.asinh(Math.tan(r)) / Math.PI) / 2 * 2 ** Z); };
  const F = await openFile(sig), jobs = [], out = new Map(); for (let y = Y(n); y <= Y(s); y++) for (let x = X(w); x <= X(e); x++) jobs.push([x, y]);
  let done = 0; const one = async () => { for (let j; j = jobs.pop();) { const b = await readTile(F, ...j); if (b) decode(b, ...j, out); say(++done); } }; const total = jobs.length; await Promise.all(Array.from({ length: Math.min(6, total) }, one));
  return [...out.values()];
}

// ---------- what a height means ----------
const STEEP = { VT: .64, NH: .62, ME: .62, CT: .57, MA: .57, RI: .57, NY: .5, NJ: .45, PA: .45, AK: .45, AZ: .22, NM: .22, NV: .25, CA: .27, FL: .25, TX: .34, HI: .3 }; // measured in CT, VT, IL, NC, AZ, FL and TX; the others are estimates between them
export const slopeOf = state => STEEP[CODE[state] || state] ?? .36;
// list: [{ p (outline, m), h or null, src, sure (typed in by a person) }]: fill gaps and remove trees, by looking at neighbours of a similar size
export function cleanHeights(list) {
  const C = 150, grid = new Map(), key = (i, j) => i + ',' + j;
  for (const b of list) { const q = boxOf(b.p); b.A = area(b.p); b.W = q.w; b.x = q.x; b.z = q.z; b.h0 = b.h; if (!b.h) continue; const k = key(Math.floor(q.x / C), Math.floor(q.z / C)); let l = grid.get(k); if (!l) grid.set(k, l = []); l.push(b); }
  for (const b of list) {
    if (b.sure && b.h0) continue; const near = [], i0 = Math.floor(b.x / C), j0 = Math.floor(b.z / C);
    for (let i = i0 - 1; i <= i0 + 1; i++) for (let j = j0 - 1; j <= j0 + 1; j++) for (const o of grid.get(key(i, j)) || []) if (o !== b && o.A > .4 * b.A && o.A < 2.5 * b.A && Math.hypot(o.x - b.x, o.z - b.z) < C) near.push(o);
    near.sort((a, c) => a.h0 - c.h0); const mid = near.length >= 4 ? near[near.length >> 1] : null; if (!mid) continue;
    if (!b.h0) { b.h = mid.h0; b.src = mid.src; } else if (b.A < 600 && b.h0 > 1.45 * mid.h0 && b.h0 - mid.h0 > 2.5) b.h = mid.h0; // taller than every neighbour its size: a tree over the roof
  }
}
// [eave, roof top] of a house. Microsoft's heights are nearer to the middle of the roof, the others are the roof top.
export function wallOf(b, slope) {
  const rise = Math.min(slope * b.W / 2, 3.6); if (!b.h) return [3, 3 + rise];
  const ml = /Microsoft/.test(b.src), wall = Math.max(2.4, ml ? .68 * b.h + .54 : b.h - rise); return [wall, ml ? wall + rise : Math.max(b.h, wall + rise * .6)];
}

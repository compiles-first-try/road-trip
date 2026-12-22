// Trails: old railroad beds, bike paths, hiking paths and the remaining railroad tracks. They lie on the bare ground (painted into it), apart from the road network.
// One trail = { k: 'rail' | 'bike' | 'hike' | 'track', n: name or null, w: width in metres, p: [[x, z], ...] }
const CELL = 40, key = (i, j) => i * 100003 + j;
export const TRAIL_KIND = { rail: 'old railroad trail', bike: 'bike path', hike: 'hiking trail', track: 'railroad track' };
const PAINT = { rail: ['rgba(98,88,66,.55)', '#a3957a', '#8f8268'], bike: ['rgba(110,104,84,.5)', '#77736a', '#6d695f'], hike: ['rgba(84,70,46,.4)', '#7b6646', '#6b583b'], track: ['rgba(95,92,86,.6)', '#75716a', '#6a665f'] };

// map data (OpenStreetMap ways + route relations) -> trails. P(lon, lat) gives metres. Sidewalks and crossings are left out.
export function trailsFromOSM(els, P) {
  const rel = new Map(); // way id -> { n, rank, bike } from the best-known route that uses it
  for (const r of els) {
    if (r.type !== 'relation' || !r.tags?.route) continue; const t = r.tags, rank = (t.name ? 2 : 0) + (t.route === 'horse' ? 0 : 1);
    for (const m of r.members || []) if (m.type === 'way') { const o = rel.get(m.ref); if (!o || rank > o.rank) rel.set(m.ref, { n: t.name || o?.n || null, rank, bike: t.route === 'bicycle' || o?.bike }); else if (t.route === 'bicycle') o.bike = true; }
  }
  const out = [];
  for (const e of els) {
    if (e.type !== 'way' || !e.geometry) continue; const t = e.tags || {}, h = t.highway, r = rel.get(e.id), rw = t.railway;
    const n = t.name || r?.n || null, oldRail = /^(abandoned|disused|razed|dismantled)$/.test(rw || '') || /rail[ -]?trail|air ?line|railroad (trail|grade|bed)|rail bed/i.test(n || '') || t['abandoned:railway'] || t['disused:railway'];
    let k = null;
    if (h === 'path' || h === 'cycleway' || h === 'bridleway' || (h === 'footway' && (r || t.name) && !/sidewalk|crossing/.test(t.footway || ''))) { if (/sidewalk|crossing/.test((t.footway || '') + (t.cycleway || '') + (t.path || ''))) continue; k = oldRail ? 'rail' : h === 'cycleway' || r?.bike ? 'bike' : 'hike'; }
    else if (!h && /^(rail|preserved|light_rail|narrow_gauge|disused)$/.test(rw || '') && t.tunnel !== 'yes' && !/yard|siding/.test(t.service || '')) k = 'track';
    if (!k) continue;
    const g = e.geometry.filter(Boolean).map(q => P(q.lon, q.lat)), p = [g[0]]; for (let i = 1; i < g.length; i++) if (i === g.length - 1 || Math.hypot(g[i][0] - p[p.length - 1][0], g[i][1] - p[p.length - 1][1]) > 1.5) p.push(g[i]);
    if (p.length > 1) out.push({ k, n: k === 'track' ? null : n, w: { rail: 3.2, bike: 2.6, hike: 1.5, track: 3 }[k], p });
  }
  return out;
}

export class Trails {
  constructor(list) {
    this.list = list || []; this.grid = new Map(); this.names = [...new Set(this.list.map(t => t.n).filter(Boolean))].sort();
    this.list.forEach((t, ti) => { for (let i = 1; i < t.p.length; i++) { const [x1, z1] = t.p[i - 1], [x2, z2] = t.p[i]; for (let a = Math.floor((Math.min(x1, x2) - 4) / CELL); a <= Math.floor((Math.max(x1, x2) + 4) / CELL); a++) for (let b = Math.floor((Math.min(z1, z2) - 4) / CELL); b <= Math.floor((Math.max(z1, z2) + 4) / CELL); b++) { const q = key(a, b); let l = this.grid.get(q); if (!l) this.grid.set(q, l = []); l.push(ti, i); } } });
  }
  // nearest trail within about 4 m: { t, d } or null
  at(x, z) {
    const l = this.grid.get(key(Math.floor(x / CELL), Math.floor(z / CELL))); if (!l) return null; let bd = 1e9, bt = null;
    for (let i = 0; i < l.length; i += 2) { const t = this.list[l[i]], a = t.p[l[i + 1] - 1], b = t.p[l[i + 1]], dx = b[0] - a[0], dz = b[1] - a[1], u = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1))), d = Math.hypot(a[0] + dx * u - x, a[1] + dz * u - z) - t.w / 2; if (d < bd) { bd = d; bt = t; } }
    return bt && bd < 4 ? { t: bt, d: bd } : null; // d = metres beyond the trail's edge (negative = on it)
  }
  // trails with a point near the box, for painting and the map
  inBox(x0, z0, x1, z1) {
    const s = new Set(); if ((x1 - x0) * (z1 - z0) > 4e6) return this.list;
    for (let a = Math.floor(x0 / CELL); a <= Math.floor(x1 / CELL); a++) for (let b = Math.floor(z0 / CELL); b <= Math.floor(z1 / CELL); b++) { const l = this.grid.get(key(a, b)); if (l) for (let i = 0; i < l.length; i += 2) s.add(l[i]); } return [...s].map(i => this.list[i]);
  }
  paint(g, X, Z, T, k) { // worn ground, then the tread, then two wheel lines on the wide ones
    const L = this.inBox(X - 5, Z - 5, X + T + 5, Z + T + 5); if (!L.length) return; g.lineJoin = g.lineCap = 'round';
    const line = (t, w, c) => { g.strokeStyle = c; g.lineWidth = Math.max(1, w * k); g.beginPath(); t.p.forEach((p, i) => i ? g.lineTo((p[0] - X) * k, (p[1] - Z) * k) : g.moveTo((p[0] - X) * k, (p[1] - Z) * k)); g.stroke(); };
    for (const t of L) line(t, t.w + 1.6, PAINT[t.k][0]); for (const t of L) line(t, t.w, PAINT[t.k][1]); for (const t of L) if (t.k === 'rail' || t.k === 'hike') line(t, t.w * 0.4, PAINT[t.k][2]);
  }
  // signposts where a named trail meets a road: walk each trail and look for road edges
  heads(world) {
    if (this._h) return this._h; const H = [];
    for (const t of this.list) {
      if (!t.n) continue; let was = null;
      for (let i = 1; i < t.p.length; i++) { const a = t.p[i - 1], b = t.p[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, n = Math.ceil(L / 3), dx = (b[0] - a[0]) / L, dz = (b[1] - a[1]) / L;
        for (let j = 0; j <= n; j++) { const x = a[0] + (b[0] - a[0]) * j / n, z = a[1] + (b[1] - a[1]) * j / n, q = world.roadQuery(x, z, 14), near = q && q.e.c !== 'track' && q.d < q.e.w / 2 + 6 && q.d > q.e.w / 2 + 2; if (near && !was) { const sx = x - dz * (t.w / 2 + 0.9), sz = z + dx * (t.w / 2 + 0.9), r = world.roadQuery(sx, sz, 14); if ((!r || r.d > r.e.w / 2 + 1) && !H.some(h => h.n === t.n && Math.hypot(h.x - sx, h.z - sz) < 40)) H.push({ x: sx, z: sz, n: t.n, k: t.k, ang: Math.atan2(q.px - sx, q.pz - sz) }); } was = near; } }
    }
    return this._h = H;
  }
}

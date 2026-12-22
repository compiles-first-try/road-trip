// Aerial photo colours for towns built live in the browser (js/live.js). Photos take 10-25 s each to arrive from the government server,
// so nothing waits for them: the town starts with guessed colours and the real ones fade in square by square, nearest first.
import { photoUrl, covered, tintChar } from './aerial.js';
const S = 900, W = 1024, GN = 600, MAX = 3; // metres per square, photo pixels, ground cells, downloads at once

export class LiveAerial {
  static make(o) { const [lon, lat] = o.meta.origin; if (!covered(lon, lat) || /photos=off/.test(location.search)) return null; const a = new LiveAerial(o); a.want(Math.floor(o.start[0] / o.meta.tile), Math.floor(o.start[1] / o.meta.tile)); return a; }
  constructor({ meta, packs, proj }) { Object.assign(this, { live: true, meta, packs, proj, sq: new Map(), q: [], busy: 0, cal: null, world: null, stats: { asked: 0, done: 0, failed: 0, ms: 0 } }); }
  attach(world) {
    this.world = world; for (const s of this.sq.values()) if (s.res) this.apply(s);
    // one small photo of the whole area for the far hills
    const b = this.meta.bounds, x0 = b[0] - 1500, z0 = b[1] - 1500, size = Math.max(b[2] - b[0], b[3] - b[1]) + 3000; this.over = { x0, z0, size }; this.q.push({ over: true }); this.pump();
  }
  url(x0, z0, size, px) { const [w, n] = this.proj.inv(x0, z0), [e, s] = this.proj.inv(x0 + size, z0 + size); return photoUrl(w, s, e, n, px); }
  want(tx, tz) { const i = Math.floor(tx * this.meta.tile / S), j = Math.floor(tz * this.meta.tile / S), k = i + '_' + j; if (this.sq.has(k)) return; const s = { k, i, j }; this.sq.set(k, s); this.q.push(s); this.pump(); }
  async photo(url) { for (let t = 0; ; t++) { try { const ac = new AbortController(), to = setTimeout(() => ac.abort(), 75000), r = await fetch(url, { signal: ac.signal }).finally(() => clearTimeout(to)), b = await r.blob(); if (!r.ok || !/^image/.test(b.type)) throw new Error('photo ' + r.status); return await createImageBitmap(b); } catch (e) { if (t >= 2) throw e; await new Promise(r => setTimeout(r, 4000 * (t + 1))); } } }
  pump() {
    const c = this.world && this.world.car; while (this.busy < MAX && this.q.length) {
      const d = s => s.over ? (this.stats.done ? 1 : 1e8) : c ? Math.hypot((s.i + .5) * S - c[0], (s.j + .5) * S - c[1]) : 0; this.q.sort((a, b) => d(a) - d(b));
      if (!this.cal && this.busy && !this.q[0].over) return; // the first square sets the colour balance for the whole town
      const s = this.q.shift(); this.busy++; this.stats.asked++; const t0 = performance.now();
      (s.over ? this.overview() : this.square(s)).then(() => { this.stats.done++; this.stats.ms = Math.round(performance.now() - t0); }, e => { this.stats.failed++; console.info('aerial photo', s.k || 'overview', e.message || e); }).finally(() => { this.busy--; this.pump(); });
    }
  }
  async overview() {
    const { x0, z0, size } = this.over, b = await this.photo(this.url(x0, z0, size, W)); const cv = document.createElement('canvas'); cv.width = cv.height = W; const g = cv.getContext('2d'); g.drawImage(b, 0, 0);
    const { toner, calibrate } = await import('./aerial.js'), d = g.getImageData(0, 0, W, W), tone = toner(this.cal || calibrate([{ px: d.data, ch: 4, n: W * W, road: new Uint8Array(W * W) }])); for (let i = 0; i < d.data.length; i += 4) tone(d.data[i], d.data[i + 1], d.data[i + 2], d.data, i); g.putImageData(d, 0, 0); this.world.setOverview(cv, x0, z0, size);
  }
  tilesOf(s) { const n = S / this.meta.tile, o = []; for (let z = 0; z < n; z++) for (let x = 0; x < n; x++) { const tx = s.i * n + x, tz = s.j * n + z, p = this.packs.get(Math.floor(tx / this.meta.pack) + '_' + Math.floor(tz / this.meta.pack)), t = p && p[tx + ',' + tz]; if (t) o.push([tx, tz, t]); } return o; }
  async square(s) {
    const x0 = s.i * S, z0 = s.j * S, L = p => [p[0] - x0, p[1] - z0], bmp = await this.photo(this.url(x0, z0, S, W)), M = this.meta, near = p => p[0] > x0 - 20 && p[0] < x0 + S + 20 && p[1] > z0 - 20 && p[1] < z0 + S + 20;
    const ts = this.tilesOf(s); s.ei = []; M.edges.forEach((e, k) => { if (e.p.some(near)) s.ei.push(k); });
    const o = { id: s.k, w: W, S, gn: GN, cal: this.cal, bmp, blds: ts.flatMap(([, , t]) => t.b.map(b => b.p.map(L))), roads: s.ei.map(k => ({ p: M.edges[k].p.map(L), w: M.edges[k].w, c: !['service', 'track'].includes(M.edges[k].c) })), water: M.water.map(w => (w.p || w).map(L)).filter(r => r.some(p => p[0] > -S && p[0] < 2 * S && p[1] > -S && p[1] < 2 * S)) };
    const r = await this.run(o); if (r.error) throw new Error(r.error); if (!this.cal) this.cal = r.cal; s.res = r; if (this.world) this.apply(s);
  }
  async run(o) { // in a worker where possible
    if (this.wk === undefined) { try { this.wk = new Worker(new URL('./aerial-worker.js', import.meta.url), { type: 'module' }); this.cb = new Map(); this.wk.onmessage = e => { const f = this.cb.get(e.data.id); this.cb.delete(e.data.id); f && f(e.data); }; this.wk.onerror = () => { this.wk = null; for (const f of this.cb.values()) f({ error: 'worker' }); this.cb.clear(); }; } catch (e) { this.wk = null; } }
    if (this.wk) return new Promise(res => { this.cb.set(o.id, res); this.wk.postMessage(o, [o.bmp]); });
    const { work } = await import('./aerial-worker.js'), cv = document.createElement('canvas'); cv.width = cv.height = o.w; const g = cv.getContext('2d', { willReadFrequently: true }); g.drawImage(o.bmp, 0, 0); return work(o, g.getImageData(0, 0, o.w, o.w).data);
  }
  apply(s) {
    if (s.applied) return; s.applied = true; const r = s.res, T = this.meta.tile, x0 = s.i * S, z0 = s.j * S; let bi = 0;
    const cv = document.createElement('canvas'); cv.width = cv.height = r.gn; cv.getContext('2d').putImageData(new ImageData(r.ground, r.gn, r.gn), 0, 0);
    s.ei.forEach((k, q) => { const e = this.meta.edges[k]; if (r.roads[q] >= 0 && !(e.ac >= 0)) e.ac = r.roads[q]; });
    const ts = this.tilesOf(s), by = new Map();
    for (const [tx, tz, t] of ts) { for (const b of t.b) { const c = r.roofs[bi++]; if (c >= 0) b.rc = c; } t.t = []; t.tf = null; t.tc = ''; t.pools = []; const k = T * r.gn / S; t.ph = { img: cv, sx: (tx * T - x0) * r.gn / S, sy: (tz * T - z0) * r.gn / S, sw: k }; t.pg = { a: r.paved, n: r.pn, x0, z0, S }; by.set(tx + ',' + tz, t); }
    // the photo's trees and pools replace the random ones. Shuffled, because phones draw only the first few hundred per tile
    const n = r.trees.length / 3, ord = Uint32Array.from({ length: n }, (_, i) => i); let seed = 17; for (let i = n - 1; i > 0; i--) { seed = (seed * 16807) % 2147483647; const j = seed % (i + 1), q = ord[i]; ord[i] = ord[j]; ord[j] = q; }
    for (const i of ord) { const x = x0 + r.trees[i * 3], z = z0 + r.trees[i * 3 + 1], t = by.get(Math.floor(x / T) + ',' + Math.floor(z / T)); if (t) { t.t.push([x, z, r.trees[i * 3 + 2]]); t.tc += tintChar(r.tint[i]); } }
    for (const p of r.pools) { const x = x0 + p.x, z = z0 + p.z, t = by.get(Math.floor(x / T) + ',' + Math.floor(z / T)); if (t) t.pools.push({ ...p, x, z }); }
    s.res = null; for (const k of by.keys()) this.world.refreshTile(k);
  }
}

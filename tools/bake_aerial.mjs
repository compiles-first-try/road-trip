// Bake East Hampton's real colours with the game's own js/aerial.js.
// usage: node bake_aerial.mjs GAME_JS_DIR TILES_DIR META RAW_DIR OUT_DIR K N [only "i_j,i_j"]   (RAW_DIR has i_j.rgb, 1500x1500 RGB from bake_aerial.py)
import fs from 'fs'; import path from 'path';
const [, , JS, TD, META, RAW, OUT, K, N, only] = process.argv, A = await import(path.resolve(JS, 'aerial.js')), W = 1500, S = 900;
const meta = JSON.parse(fs.readFileSync(META)), all = fs.readdirSync(RAW).filter(f => f.endsWith('.rgb')).map(f => f.slice(0, -4)).sort();
const near = (i, j, pad = 20) => meta.edges.map((e, k) => k).filter(k => meta.edges[k].p.some(p => p[0] > i * S - pad && p[0] < (i + 1) * S + pad && p[1] > j * S - pad && p[1] < (j + 1) * S + pad));
const loc = (i, j) => p => [p[0] - i * S, p[1] - j * S], raw = k => fs.readFileSync(`${RAW}/${k}.rgb`);
let cal; const cf = OUT + '/cal.json';
if (fs.existsSync(cf)) cal = JSON.parse(fs.readFileSync(cf)); else {
  const pick = all.slice().sort((a, b) => { const f = k => { const [i, j] = k.split('_').map(Number); return i * i + j * j; }; return f(a) - f(b); }).slice(0, 14);
  cal = A.calibrate(pick.map(k => { const [i, j] = k.split('_').map(Number), road = new Uint8Array(W * W); for (const e of near(i, j)) { const E = meta.edges[e]; if (E.c !== 'service' && E.c !== 'track') A.strokeLine(road, W, W, E.p.map(loc(i, j)).map(p => [p[0] * W / S, p[1] * W / S]), E.w / 2 * 0.6 * W / S, 1); } return { px: raw(k), ch: 3, n: W * W, road }; }));
  fs.writeFileSync(cf, JSON.stringify(cal)); console.log('cal', JSON.stringify(cal)); if (K === 'cal') process.exit();
}
const CH = fs.readFileSync(OUT + '/canopy.u8'); // 4800x4800 lidar tree heights, 3 m, from (-8100, -6300)
const list = only ? only.split(',') : all.filter((_, q) => q % +N === +K);
for (const k of list) {
  const [i, j] = k.split('_').map(Number), tiles = JSON.parse(fs.readFileSync(`${TD}/${k}.json`)), L = loc(i, j), blds = [], lots = [], trees = [], ei = near(i, j);
  for (const [tk, t] of Object.entries(tiles)) { const [tx, tz] = tk.split(',').map(Number), ox = tx * 300 - i * S, oz = tz * 300 - j * S; for (const b of t.b) blds.push(b.p.map(L)); for (const g of t.g || []) { const r = []; for (let q = 0; q < g[1].length; q += 2) r.push([ox + g[1][q] / 10, oz + g[1][q + 1] / 10]); lots.push(r); } for (let q = 0; q < t.t.length; q += 3) trees.push(ox + t.t[q] / 10, oz + t.t[q + 1] / 10); }
  const water = meta.water.map(q => (q.p || q).map(L)).filter(r => { const x = r.map(p => p[0]), z = r.map(p => p[1]); return Math.min(...x) < S && Math.max(...x) > 0 && Math.min(...z) < S && Math.max(...z) > 0; });
  const prior = { n: 300, cut: 4, a: new Uint8Array(90000) }; for (let v = 0; v < 300; v++) for (let u = 0; u < 300; u++) prior.a[v * 300 + u] = CH[((j * S + 6300) / 3 + v) * 4800 + (i * S + 8100) / 3 + u] || 0;
  const r = A.analyse({ px: raw(k), ch: 3, w: W, S, cal, blds, lots, roads: ei.map(e => ({ p: meta.edges[e].p.map(L), w: meta.edges[e].w })), water, trees, prior, gn: 600 });
  const o = {}; let a = 0, b = 0, c = 0;
  for (const [tk, t] of Object.entries(tiles)) {
    const q = o[tk] = { rc: r.roofs.slice(a, a += t.b.length), gc: r.lots.slice(b, b += (t.g || []).length) }; let s = '';
    for (let u = 0; u < t.t.length; u += 3) { s += A.tintChar(r.trees[c++]); }
    q.tc = s;
  }
  fs.writeFileSync(`${OUT}/${k}.json`, JSON.stringify({ tiles: o, roads: ei.map((e, q) => [e, r.roads[q]]) })); const g = Buffer.alloc(600 * 600 * 3); for (let q = 0; q < 360000; q++) { g[q * 3] = r.ground[q * 4]; g[q * 3 + 1] = r.ground[q * 4 + 1]; g[q * 3 + 2] = r.ground[q * 4 + 2]; } fs.writeFileSync(`${OUT}/${k}.g`, g);
  console.log(k, 'roofs', r.roofs.filter(v => v >= 0).length + '/' + blds.length, 'lots', r.lots.filter(v => v >= 0).length + '/' + lots.length, 'canopy', (r.canopy.reduce((p, v) => p + v, 0) / W / W).toFixed(2));
}

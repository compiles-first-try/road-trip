// Reads one aerial photo off the main thread so driving never stutters.
import { analyse, calibrate, strokeLine, treesFromCanopy, findPools, crownTints } from './aerial.js';
export function work(o, px) { // o: see LiveAerial.job; px: RGBA pixels
  const w = o.w, s = w / o.S; let cal = o.cal;
  if (!cal) { const road = new Uint8Array(w * w); for (const r of o.roads) if (r.c) strokeLine(road, w, w, r.p.map(p => [p[0] * s, p[1] * s]), r.w * 0.3 * s, 1); cal = calibrate([{ px, ch: 4, n: w * w, road }]); }
  const r = analyse({ ...o, px, ch: 4, cal, trees: null }), trees = treesFromCanopy(r.canopy, r.cover, w, o.S, r.canopy.reduce((a, v) => a + v, 0) > w * w * 0.35 ? 9 : 6.5), xz = []; for (let i = 0; i < trees.length; i += 3) xz.push(trees[i], trees[i + 1]);
  const pools = findPools(px, 4, w, o.S, r.cover), m = o.S / w, tint = crownTints(px, 4, w, m, xz, cal);
  // is a metre of ground paved? grey, not green, not in the trees: used for driveways and lots nobody mapped
  const n = Math.round(o.S / 2), paved = new Uint8Array(n * n); for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const a = Math.floor((x + .5) * w / n), b = Math.floor((y + .5) * w / n), i = b * w + a, R = px[i * 4], G = px[i * 4 + 1], B = px[i * 4 + 2], t = R + G + B + 1; paved[y * n + x] = !r.canopy[i] && r.cover[i] !== 1 && r.cover[i] !== 3 && Math.abs(2 * G - R - B) / t < 0.05 && Math.abs(R - B) / t < 0.06 && t > (cal.bl + 45) * 3 ? 1 : 0; }
  return { id: o.id, cal, ground: r.ground, gn: r.gn, roofs: r.roofs, roads: r.roads, trees, tint, pools, paved, pn: n };
}
if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) self.onmessage = async e => {
  const o = e.data;
  try {
    const g = new OffscreenCanvas(o.w, o.w).getContext('2d', { willReadFrequently: true }); g.drawImage(o.bmp, 0, 0, o.w, o.w); o.bmp.close(); const px = g.getImageData(0, 0, o.w, o.w).data; delete o.bmp;
    const r = work(o, px); self.postMessage(r, [r.ground.buffer, r.paved.buffer]);
  } catch (err) { self.postMessage({ id: o.id, error: String(err) }); }
};

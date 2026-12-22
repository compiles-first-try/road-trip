// Real colours from US government aerial photos (USDA NAIP, public domain, served by the USGS National Map).
// The same functions bake East Hampton (tools/bake_aerial.mjs) and read any other US town live in the browser (aerial-worker.js).
// Nothing here touches the DOM or three.js: photos come in as RGBA/RGB pixels, plain numbers and arrays go out.

const SERVICE = 'https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPImagery/ImageServer/exportImage';
export const CREDIT = 'Aerial photos: USDA NAIP via USGS The National Map';
// adjustAspectRatio=false matters: without it the server widens the box to keep its pixels square and everything shifts
export const photoUrl = (w, s, e, n, px) => `${SERVICE}?bbox=${w.toFixed(8)},${s.toFixed(8)},${e.toFixed(8)},${n.toFixed(8)}&bboxSR=4326&imageSR=4326&size=${px},${px}&format=jpg&compressionQuality=88&bandIds=0,1,2&adjustAspectRatio=false&f=image`;
// lower 48 only
export const covered = (lon, lat) => lon > -124.9 && lon < -66.8 && lat > 24.4 && lat < 49.5;

const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const med = a => { if (!a.length) return 0; a.sort((x, y) => x - y); return a[a.length >> 1]; };

// ---- masks ----
// scanline fill of a polygon ring (pixel coordinates), even-odd
export function fillPoly(mask, w, h, pts, val) {
  let y0 = 1e9, y1 = -1e9; for (const p of pts) { if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; }
  y0 = Math.max(0, Math.ceil(y0 - 0.5)); y1 = Math.min(h - 1, Math.floor(y1 - 0.5)); const xs = [];
  for (let y = y0; y <= y1; y++) {
    const c = y + 0.5; xs.length = 0;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const a = pts[j], b = pts[i]; if ((a[1] <= c) !== (b[1] <= c)) xs.push(a[0] + (c - a[1]) / (b[1] - a[1]) * (b[0] - a[0])); }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) for (let x = Math.max(0, Math.ceil(xs[k] - 0.5)), e = Math.min(w - 1, Math.floor(xs[k + 1] - 0.5)); x <= e; x++) mask[y * w + x] = val;
  }
}
// thick polyline
export function strokeLine(mask, w, h, pts, half, val) {
  for (let i = 1; i < pts.length; i++) {
    const [x1, y1] = pts[i - 1], [x2, y2] = pts[i], l = Math.hypot(x2 - x1, y2 - y1) || 1, ux = (x2 - x1) / l * half, uy = (y2 - y1) / l * half;
    fillPoly(mask, w, h, [[x1 - ux - uy, y1 - uy + ux], [x2 + ux - uy, y2 + uy + ux], [x2 + ux + uy, y2 + uy - ux], [x1 - ux + uy, y1 - uy - ux]], val);
  }
}
function boxMean(src, w, h, r) { // running-sum box blur, edges clamped
  const t = new Float32Array(w * h), o = new Float32Array(w * h), n = 2 * r + 1;
  for (let y = 0; y < h; y++) { let s = 0; const q = y * w; for (let k = -r; k <= r; k++) s += src[q + clamp(k, 0, w - 1)]; for (let x = 0; x < w; x++) { t[q + x] = s / n; s += src[q + Math.min(w - 1, x + r + 1)] - src[q + Math.max(0, x - r)]; } }
  for (let x = 0; x < w; x++) { let s = 0; for (let k = -r; k <= r; k++) s += t[clamp(k, 0, h - 1) * w + x]; for (let y = 0; y < h; y++) { o[y * w + x] = s / n; s += t[Math.min(h - 1, y + r + 1) * w + x] - t[Math.max(0, y - r) * w + x]; } }
  return o;
}

// ---- colour calibration ----
// Every state's photos have their own haze, tint and brightness. Roads are grey everywhere, so they are the colour card:
// find the black point, then bend each channel until the median road comes out as the game's neutral asphalt.
const ROAD_TARGET = 0.41;
export function calibrate(samples) { // [{px, ch, n, road: Uint8Array}]
  const hist = new Uint32Array(256), R = [[], [], []]; let N = 0;
  for (const { px, ch, n, road } of samples) for (let i = 0; i < n; i += 3) {
    const r = px[i * ch], g = px[i * ch + 1], b = px[i * ch + 2]; hist[(r + g + b) / 3 | 0]++; N++;
    if (road[i] && Math.abs(2 * g - r - b) < 0.07 * (r + g + b) && r + g + b > 150) { R[0].push(r); R[1].push(g); R[2].push(b); }
  }
  let bl = 0, s = 0; while (bl < 90 && (s += hist[bl]) < N * 0.01) bl++;
  const mid = R[0].length > 400 ? R.map(med) : [165, 163, 156];
  const e = mid.map(m => clamp(Math.log(ROAD_TARGET) / Math.log(clamp((m - bl) / (255 - bl), 0.05, 0.95)), 0.7, 2.8));
  const a = (e[0] + e[1] + e[2]) / 3, k = clamp(a / 1.6, 0.4, 1); // clear photos need little colour correction, and too much turns pavement teal
  return { bl, e: e.map(v => a + (v - a) * k), mid };
}
export function toner(cal, sat = 1.28) {
  const L = cal.e.map(e => Float32Array.from({ length: 256 }, (_, v) => 255 * Math.pow(clamp((v - cal.bl) / (255 - cal.bl), 0, 1), e)));
  return (r, g, b, o, i) => { r = L[0][r]; g = L[1][g]; b = L[2][b]; const y = r * 0.3 + g * 0.59 + b * 0.11; o[i] = clamp(y + (r - y) * sat, 0, 255); o[i + 1] = clamp(y + (g - y) * sat, 0, 255); o[i + 2] = clamp(y + (b - y) * sat, 0, 255); };
}

// ---- what is on the ground? ----
// How tree-like is every metre of ground? Log-odds from brightness, texture and redness around it, fitted on 8 squares of East Hampton
// against lidar tree heights (84% right on 4 squares it had not seen; lawns under a leaning crown make up much of the rest).
const TREE = {mn: [32.3908, 33.0551, 0.3443, 0.4379, 0.2367, 0.2339, 0.4779, 0.4793], sg: [24.3923, 22.45, 0.156, 0.1471, 0.0957, 0.0838, 0.2151, 0.1892], w: [-0.2203, -0.6908, 0.0918, -0.1216, -0.3073, 0.5552, 0.2602, -1.0263, 0.1156, 0.2014, -0.2033, -0.1667, -0.0204, -0.3348, -0.5064, 0.3741, 2.3797]};
export function canopyLogit(px, ch, w, S, cal) { // -> {q: Float32Array, n} on a 1 m grid
  const n = Math.round(S), N = n * n, T = cal.e.map(e => Float32Array.from({ length: 256 }, (_, v) => 255 * Math.pow(clamp((v - cal.bl) / (255 - cal.bl), 0, 1), e)));
  const L = new Float32Array(N), L2 = new Float32Array(N), E = new Float32Array(N), Q = new Float32Array(N), k = w / n;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const x0 = Math.floor(x * k), x1 = Math.max(x0 + 1, Math.floor((x + 1) * k)), y0 = Math.floor(y * k), y1 = Math.max(y0 + 1, Math.floor((y + 1) * k)); let r = 0, g = 0, b = 0, c = 0;
    for (let v = y0; v < y1; v++) for (let u = x0; u < x1; u++) { const i = (v * w + u) * ch; r += px[i]; g += px[i + 1]; b += px[i + 2]; c++; }
    r = T[0][r / c | 0]; g = T[1][g / c | 0]; b = T[2][b / c | 0]; const i = y * n + x, l = (r + g + b) / 3; L[i] = l; L2[i] = l * l; E[i] = (2 * g - r - b) / (r + g + b + 20); Q[i] = r / (g + 8);
  }
  const F = [[L, 2], [L, 6], [L2, 2], [L2, 6], [E, 2], [E, 6], [Q, 2], [Q, 6]].map(([a, r]) => boxMean(a, n, n, r)), q = new Float32Array(N), W = TREE.w;
  for (let i = 0; i < N; i++) {
    let s = W[16]; for (let j = 0; j < 8; j++) { let v = F[j][i]; if (j === 2 || j === 3) v = Math.sqrt(Math.max(0, v - F[j - 2][i] ** 2)) / (F[j - 2][i] + 8); v = clamp((v - TREE.mn[j]) / TREE.sg[j], -4, 4); s += W[j] * v + W[j + 8] * v * v; }
    q[i] = F[4][i] < 0.04 ? -9 : s; // no green at all: never a tree
  }
  return { q, n };
}
// Crisp, contrasty photos (dry country, cities) do not look like the hazy ones the model learned from. There a tree is simply
// greener than the road, darker than the road, rough (lawns are smooth) and not bluish (building shadows are).
export const crisp = cal => (cal.e[0] + cal.e[1] + cal.e[2]) / 3 < 1.35;
export function crownLogit(px, ch, w, S, cal) {
  const n = Math.round(S), N = n * n, k = w / n, A = [0, 1, 2, 3].map(() => new Float32Array(N)), M = cal.mid, ms = M[0] + M[1] + M[2], e0 = (2 * M[1] - M[0] - M[2]) / ms;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const j = (Math.min(w - 1, Math.floor((y + .5) * k)) * w + Math.min(w - 1, Math.floor((x + .5) * k))) * ch, i = y * n + x, r = px[j], g = px[j + 1], b = px[j + 2], t = r + g + b; A[0][i] = r; A[1][i] = g; A[2][i] = b; A[3][i] = t * t; }
  const [r, g, b, t2] = A.map(a => boxMean(a, n, n, 2)), q = new Float32Array(N);
  for (let i = 0; i < N; i++) { const t = r[i] + g[i] + b[i] + 1, tex = Math.sqrt(Math.max(0, t2[i] - (t - 1) ** 2)) / t; q[i] = (2 * g[i] - r[i] - b[i]) / t - e0 > 0.085 && t < ms * 0.9 && (b[i] - r[i]) / t < -0.025 && (tex > 0.1 || t < ms * 0.6) ? 3 : -9; }
  return { q, n };
}
// prior (optional): {a: heights on a grid, n, cut}: real tree heights where a laser survey exists
export function canopyMask(px, ch, w, S, cal, prior) {
  const c = prior ? null : crownLogit(px, ch, w, S, cal), { q, n } = crisp(cal) && c ? c : canopyLogit(px, ch, w, S, cal), o = new Uint8Array(w * w);
  if (c && c.q !== q) for (let i = 0; i < q.length; i++) if (c.q[i] > q[i]) q[i] = c.q[i]; // hazy photo: either finder may see the tree
  if (prior) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) q[y * n + x] += prior.a[Math.floor(y * prior.n / n) * prior.n + Math.floor(x * prior.n / n)] > prior.cut ? 1.6 : -1.4;
  for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) o[y * w + x] = q[Math.floor(y * n / w) * n + Math.floor(x * n / w)] > 0.9 ? 1 : 0;
  return o;
}

// median colour of the pixels under a mask list; plants and deep shadow are skipped. Returns 0xRRGGBB after toning, or -1 if too little is visible
function pick(px, ch, idx, tone, bl, { keepGreen = false, hi = 0.5 } = {}) {
  const v = []; for (const i of idx) { const r = px[i * ch], g = px[i * ch + 1], b = px[i * ch + 2], s = r + g + b + 1; if (s < (bl + 14) * 3) continue; if (!keepGreen && (2 * g - r - b) / s > 0.075) continue; v.push([s, r, g, b]); }
  if (v.length < 4 || v.length < idx.length * 0.22) return -1;
  v.sort((a, b) => a[0] - b[0]); const a = v.slice(Math.floor(v.length * (hi - 0.2)), Math.ceil(v.length * (hi + 0.2))), t = [0, 0, 0]; for (const q of a) { t[0] += q[1]; t[1] += q[2]; t[2] += q[3]; }
  const o = [0, 0, 0]; tone(Math.round(t[0] / a.length), Math.round(t[1] / a.length), Math.round(t[2] / a.length), o, 0); return (Math.round(o[0]) << 16) | (Math.round(o[1]) << 8) | Math.round(o[2]);
}
function under(ring, w, h, m, inset) { // pixel indices inside a ring given in metres; inset keeps clear of eaves, walls and lean
  let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (const [x, y] of ring) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const a = Math.floor(x0 / m) - 1, b = Math.floor(y0 / m) - 1, bw = Math.ceil(x1 / m) + 1 - a, bh = Math.ceil(y1 / m) + 1 - b; if (bw > 1500 || bh > 1500) return [];
  let k = new Uint8Array(bw * bh); fillPoly(k, bw, bh, ring.map(p => [p[0] / m - a, p[1] / m - b]), 1);
  const get = () => { const o = []; for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) if (k[y * bw + x] && x + a >= 0 && y + b >= 0 && x + a < w && y + b < h) o.push((y + b) * w + x + a); return o; };
  let cur = get(); for (let s = 0; s < Math.round(inset / m); s++) { const q = new Uint8Array(bw * bh); let c = 0; for (let y = 1; y < bh - 1; y++) for (let x = 1; x < bw - 1; x++) { const i = y * bw + x; if (k[i] && k[i - 1] && k[i + 1] && k[i - bw] && k[i + bw]) { q[i] = 1; c++; } } if (c < 6) break; k = q; cur = get(); }
  return cur;
}

// One square of map. All geometry is in metres from the square's north-west corner.
// o: {px, ch, w (pixels per side), S (metres per side), cal, blds:[ring], lots:[ring], roads:[{p, w}], water:[ring], trees:[x,z,...]|null, gn (ground cells per side)}
export function analyse(o) {
  const { px, ch, w, S, cal } = o, m = S / w, n = w * w, tone = toner(cal), roofT = toner(cal, 1.15), greyT = toner(cal, 0.8), P = r => r.map(p => [p[0] / m, p[1] / m]);
  const cover = new Uint8Array(n); // 1 building, 2 road, 3 water, 4 mapped pavement
  for (const r of o.water || []) fillPoly(cover, w, w, P(r), 3);
  for (const r of o.lots || []) fillPoly(cover, w, w, P(r), 4);
  for (const r of o.roads || []) strokeLine(cover, w, w, P(r.p), (r.w / 2 + 0.6) / m, 2);
  for (const r of o.blds || []) { const q = P(r); fillPoly(cover, w, w, q, 1); strokeLine(cover, w, w, [...q, q[0]], 1.1 / m, 1); }
  const can = canopyMask(px, ch, w, S, cal, o.prior);
  const roofs = (o.blds || []).map(r => pick(px, ch, under(r, w, w, m, 1.2), roofT, cal.bl, { hi: 0.6 }));
  const lots = (o.lots || []).map(r => pick(px, ch, under(r, w, w, m, 0.6), greyT, cal.bl));
  const roads = (o.roads || []).map(r => { const idx = []; for (let i = 1; i < r.p.length; i++) { const [a, b] = r.p[i - 1], [c, d] = r.p[i], l = Math.hypot(c - a, d - b), k = Math.max(1, Math.ceil(l / 2)); for (let q = 0; q < k; q++) for (const f of [-0.25, 0.25]) { const u = q / k, x = Math.floor((a + (c - a) * u - (d - b) / l * r.w * f) / m), z = Math.floor((b + (d - b) * u + (c - a) / l * r.w * f) / m); if (x >= 0 && z >= 0 && x < w && z < w && !can[z * w + x]) idx.push(z * w + x); } } return idx.length > 5 ? pick(px, ch, idx, greyT, cal.bl) : -1; });
  // trees: tint each crown with its own colour, brighter half (sunlit leaves)
  const trees = o.trees ? crownTints(px, ch, w, m, o.trees, cal) : null;
  // bare ground: average what can be seen, then fill in under crowns, roofs and roads from around them
  const G = o.gn || 600, sum = new Float32Array(G * G * 4), cf = new Float32Array(G * G), cn = new Float32Array(G * G), t = [0, 0, 0], f = G / w;
  for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, g = Math.floor(y * f) * G + Math.floor(x * f), k = i * ch; cn[g]++; if (can[i]) { cf[g]++; continue; } if (cover[i]) continue;
    const s = px[k] + px[k + 1] + px[k + 2]; if (s < (cal.bl + 18) * 3) continue; tone(px[k], px[k + 1], px[k + 2], t, 0); const l = t[0] * 0.3 + t[1] * 0.59 + t[2] * 0.11; if (l < 58) continue; const q = Math.min(1, (l - 50) / 45); // sunlit ground only: shade is the game's job
    sum[g * 4] += t[0] * q; sum[g * 4 + 1] += t[1] * q; sum[g * 4 + 2] += t[2] * q; sum[g * 4 + 3] += q;
  }
  for (let i = 0; i < G * G; i++) cf[i] /= cn[i] || 1;
  const fill = pushPull(sum, G), wood = boxMean(cf, G, G, Math.max(1, Math.round(7 / (S / G)))), ground = new Uint8ClampedArray(G * G * 4);
  for (let i = 0; i < G * G; i++) { const k = clamp((wood[i] - 0.5) / 0.4, 0, 1) * 0.8, j = i * 4, FL = [70, 72, 42]; for (let c = 0; c < 3; c++) ground[j + c] = fill[j + c] * (1 - k) + FL[c] * k; const u = Math.min(ground[j + 1], ground[j + 2]); if (u > ground[j]) { const y = (ground[j] + ground[j + 1] + ground[j + 2]) / 3; if (ground[j + 2] > ground[j + 1] * 0.92) { ground[j] += (y - ground[j]) * 0.8; ground[j + 1] += (y - ground[j + 1]) * 0.8; ground[j + 2] += (y * 0.96 - ground[j + 2]) * 0.8; } } // open shade is lit by blue sky; ground itself is never blue
    ground[j + 3] = 255; }
  return { ground, gn: G, roofs, lots, roads, trees, canopy: can, cover };
}
// one colour per tree [x, z, ...], brighter half of its crown (sunlit leaves); -1 where the photo shows no leaves
export function crownTints(px, ch, w, m, xz, cal) {
  const tone = toner(cal), out = new Int32Array(xz.length / 2).fill(-1), t = [0, 0, 0], R = Math.max(1, Math.round(1.8 / m));
  for (let i = 0; i < out.length; i++) {
    const x = Math.floor(xz[i * 2] / m), z = Math.floor(xz[i * 2 + 1] / m), v = [];
    for (let a = -R; a <= R; a++) for (let b = -R; b <= R; b++) { const u = x + a, q = z + b; if (u < 0 || q < 0 || u >= w || q >= w) continue; const k = (q * w + u) * ch; v.push([px[k] + px[k + 1] + px[k + 2], px[k], px[k + 1], px[k + 2]]); }
    if (v.length < 3) continue; v.sort((a, b) => a[0] - b[0]); const c = v[Math.floor(v.length * 0.6)]; if ((2 * c[2] - c[1] - c[3]) / (c[0] + 1) < 0.02) continue;
    tone(c[1], c[2], c[3], t, 0); out[i] = (Math.round(t[0]) << 16) | (Math.round(t[1]) << 8) | Math.round(t[2]);
  }
  return out;
}
const C64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/', lvl = (v, a, d) => clamp(Math.floor((v - a) / d), 0, 3);
// a crown colour as one character: 4 levels of light x 4 of red/green x 4 of blue/green ('.' = unknown)
export const tintChar = v => { if (v < 0) return '.'; const R = v >> 16, G = v >> 8 & 255, B = v & 255; return C64[lvl(G, 32, 13) * 16 + lvl(R / (G + 1), 0.48, 0.11) * 4 + lvl(B / (G + 1), 0.35, 0.13)]; };
function pushPull(a, n) { // weighted pyramid fill: holes take the colour of the nearest seen ground
  const out = new Float32Array(n * n * 4); if (n < 3) { for (let i = 0; i < n * n; i++) { const w = a[i * 4 + 3]; if (w > 0) { for (let c = 0; c < 3; c++) out[i * 4 + c] = a[i * 4 + c] / w; out[i * 4 + 3] = 1; } else { out.set([110, 118, 72, 0], i * 4); } } return out; }
  const h = Math.ceil(n / 2), b = new Float32Array(h * h * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const i = (y * n + x) * 4, w = a[i + 3]; if (!w) continue; const j = ((y >> 1) * h + (x >> 1)) * 4, k = Math.min(1, w) / w; b[j] += a[i] * k; b[j + 1] += a[i + 1] * k; b[j + 2] += a[i + 2] * k; b[j + 3] += Math.min(1, w); }
  const lo = pushPull(b, h);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = (y * n + x) * 4, w = Math.min(1, a[i + 3]); let u = (x + 0.5) / 2 - 0.5, v = (y + 0.5) / 2 - 0.5; const x0 = clamp(Math.floor(u), 0, h - 1), y0 = clamp(Math.floor(v), 0, h - 1), x1 = Math.min(h - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1); u = clamp(u - x0, 0, 1); v = clamp(v - y0, 0, 1);
    for (let c = 0; c < 3; c++) { const l = (lo[(y0 * h + x0) * 4 + c] * (1 - u) + lo[(y0 * h + x1) * 4 + c] * u) * (1 - v) + (lo[(y1 * h + x0) * 4 + c] * (1 - u) + lo[(y1 * h + x1) * 4 + c] * u) * v; out[i + c] = w ? a[i + c] / a[i + 3] * w + l * (1 - w) : l; }
  }
  return out;
}

// ---- extras for towns with no survey data ----
// one tree per crown-sized cell of canopy, jittered but repeatable: [x, z, height, ...] in metres from the corner
export function treesFromCanopy(can, cover, w, S, step = 9) {
  const m = S / w, o = [], N = Math.floor(S / step); let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = (i + 0.15 + rnd() * 0.7) * step, z = (j + 0.15 + rnd() * 0.7) * step, r3 = rnd(), a = Math.floor(x / m), b = Math.floor(z / m), q3 = Math.ceil(2.5 / m); let hit = false; for (let v = -q3; v <= q3 && !hit; v += q3) for (let u = -q3; u <= q3; u += q3) { const c = cover[clamp(b + v, 0, w - 1) * w + clamp(a + u, 0, w - 1)]; if (c && c !== 4) hit = true; } if (hit) continue; // trunks stay clear of roads, walls and water
    let c = 0, n = 0, wide = 0, wn = 0; for (let v = -2; v <= 2; v++) for (let u = -2; u <= 2; u++) { const p = a + u, q = b + v; if (p >= 0 && q >= 0 && p < w && q < w) { n++; c += can[q * w + p] && !cover[q * w + p]; } const P = a + u * 6, Q = b + v * 6; if (P >= 0 && Q >= 0 && P < w && Q < w) { wn++; wide += can[Q * w + P]; } }
    if (c / n < 0.72) continue; o.push(x, z, 7 + 8 * (wide / wn) + 5 * r3); // deep woods are taller than yard trees
  }
  return o;
}
// swimming pools: small, bright, blue-green blobs that are not roofs or lakes. Returns [{x, z, a, b, r}] (centre, half axes, angle)
export function findPools(px, ch, w, S, cover) {
  const m = S / w, n = w * w, k = new Uint8Array(n), out = []; for (let i = 0; i < n; i++) { const r = px[i * ch], g = px[i * ch + 1], b = px[i * ch + 2]; if (!cover[i] && b > r * 1.22 && g > r * 1.12 && b > 105) k[i] = 1; }
  for (let i = 0; i < n; i++) { if (!k[i]) continue; const st = [i]; k[i] = 0; let c = 0, sx = 0, sy = 0, xx = 0, yy = 0, xy = 0; while (st.length) { const q = st.pop(), x = q % w, y = q / w | 0; c++; sx += x; sy += y; xx += x * x; yy += y * y; xy += x * y; for (const [u, v] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const X = x + u, Y = y + v; if (X >= 0 && Y >= 0 && X < w && Y < w && k[Y * w + X]) { k[Y * w + X] = 0; st.push(Y * w + X); } } }
    const A = c * m * m; if (A < 14 || A > 160) continue; const cx = sx / c, cy = sy / c, a = xx / c - cx * cx, d = yy / c - cy * cy, b = xy / c - cx * cy, tr = (a + d) / 2, dt = Math.sqrt(((a - d) / 2) ** 2 + b * b), l1 = tr + dt, l2 = Math.max(0.2, tr - dt); if (l1 / l2 > 9) continue;
    out.push({ x: (cx + .5) * m, z: (cy + .5) * m, a: 2 * Math.sqrt(l1) * m, b: 2 * Math.sqrt(l2) * m, r: 0.5 * Math.atan2(2 * b, a - d) }); }
  return out;
}

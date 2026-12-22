// Turns one footprint + its lidar roof into a detailed building: siding, trim, roof overhang, windows, doors, garage, chimney, porch.
import * as THREE from 'three';
export const K = { PLAIN: 0, SIDING: 1, SHINGLE: 2, WIN: 3, BRICK: 4, FLAT: 5, DOOR: 6, GARAGE: 7, SHOP: 8 };

export class MeshBuf {
  constructor() { this.P = []; this.C = []; this.K = []; }
  // a, b, c: [x,y,z]; col: THREE.Color; k: kind; uv: [[u,v],[u,v],[u,v]] or null
  tri(a, b, c, col, k = 0, ua = 0, va = 0, ub = 0, vb = 0, uc = 0, vc = 0) {
    this.P.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    for (let i = 0; i < 3; i++) this.C.push(col.r, col.g, col.b);
    this.K.push(k, ua, va, k, ub, vb, k, uc, vc);
  }
  quad(a, b, c, d, col, k = 0) { this.tri(a, b, c, col, k); this.tri(a, c, d, col, k); }
  quadUV(a, b, c, d, col, k) { this.tri(a, b, c, col, k, 0, 0, 1, 0, 1, 1); this.tri(a, c, d, col, k, 0, 0, 1, 1, 0, 1); }
  box(x, z, w, dd, y0, y1, color, ang = 0, k = 0) { // box rotated around y
    const c = Math.cos(ang), s = Math.sin(ang), pt = (u, v, y) => [x + u * c + v * s, y, z - u * s + v * c], W = w / 2, D = dd / 2;
    const q = [[-W, -D], [W, -D], [W, D], [-W, D]];
    for (let i = 0; i < 4; i++) { const a = q[i], b = q[(i + 1) % 4]; this.quad(pt(...a, y0), pt(...b, y0), pt(...b, y1), pt(...a, y1), color, k); }
    this.quad(pt(...q[0], y1), pt(...q[1], y1), pt(...q[2], y1), pt(...q[3], y1), color, 0);
  }
  tube(x, z, r0, r1, y0, y1, color, n = 6) { // round pole
    for (let i = 0; i < n; i++) { const a = i / n * 6.2832, b = (i + 1) / n * 6.2832; this.quad([x + Math.cos(a) * r0, y0, z + Math.sin(a) * r0], [x + Math.cos(b) * r0, y0, z + Math.sin(b) * r0], [x + Math.cos(b) * r1, y1, z + Math.sin(b) * r1], [x + Math.cos(a) * r1, y1, z + Math.sin(a) * r1], color); }
  }
  mesh(mat) {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.P, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.C, 3)); g.setAttribute('aK', new THREE.Float32BufferAttribute(this.K, 3));
    g.computeVertexNormals(); return new THREE.Mesh(g, mat);
  }
}
const col = h => new THREE.Color(h);
const TRIM = col(0xf1eee6), BRICK = col(0x8a4a3a), CONC = col(0x9b978e), GLASS = col(0x26384a), PORCH = col(0x9c968a), METAL = col(0x7d8288), GUTTER = col(0xe6e4de);
const DOORS = [0x6b1f1f, 0x24405e, 0x2c4a35, 0x4a3222, 0x1f1f22, 0x7a5a2c].map(col), SHUT = [0x23303d, 0x2c4a35, 0x5b1f22, 0x1e1e20, 0x43556b].map(col), AWN = [0x8c1c24, 0x1f5135, 0x24406b, 0x7a4a1c].map(col);
const area2 = p => { let a = 0; for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; a += p[i][0] * q[1] - q[0] * p[i][1]; } return a / 2; };

// o: { b, G (floor height), gmin, wallH, top, rv, wc, rc, sp, isHouse, q (nearest road query), rand(n) -> 0..1 }
export function addBuilding(B, o) {
  const { b, G, gmin, top, wallH, rv, wc, rc, sp, isHouse, q, rand } = o, pts = b.p, n = pts.length, sg = Math.sign(area2(pts)) || 1, A = Math.abs(area2(pts)), shed = b.c === 'shed';
  let cx = 0, cz = 0; for (const p of pts) { cx += p[0]; cz += p[1]; } cx /= n; cz /= n;
  const brick = isHouse ? !shed && rand(1) < 0.12 : rand(1) < 0.55, wk = brick ? K.BRICK : K.SIDING, wallC = sp ? col([0xb9a88c, 0xcdc6b8, 0x9c6f58, 0xd9d2c2, 0xa89f92][Math.floor(rand(2) * 5)]) : brick ? col([0x8a4a3a, 0x9c5b45, 0x7a4238, 0xa78a6d][Math.floor(rand(2) * 4)]) : wc;
  const yTop = i => top + (rv ? rv[i] : 0);
  // --- walls; v = height above the floor so the shader can draw a foundation and soft contact shading
  for (let i = 0; i < n; i++) {
    const a = pts[i], j = (i + 1) % n, c = pts[j], ta = yTop(i), tb = yTop(j);
    B.tri([a[0], gmin, a[1]], [c[0], gmin, c[1]], [c[0], tb, c[1]], wallC, wk, gmin - G, 0, gmin - G, 0, tb - G, 0);
    B.tri([a[0], gmin, a[1]], [c[0], tb, c[1]], [a[0], ta, a[1]], wallC, wk, gmin - G, 0, tb - G, 0, ta - G, 0);
  }
  // --- roof surface
  const pitched = !!(b.rf && rv) || (isHouse && b.ez === undefined); let ridge = top, peak = null, slope = 0.5;
  if (b.rf && rv) {
    for (const f of b.rf) {
      if (f.length < 3) continue;
      const tr = THREE.ShapeUtils.triangulateShape(f.map(p => new THREE.Vector2(p[0], p[1])), []);
      for (const [i, j, k] of tr) { const X = f[i], Y = f[j], Z = f[k]; B.tri([X[0], top + X[2], X[1]], [Y[0], top + Y[2], Y[1]], [Z[0], top + Z[2], Z[1]], rc, K.SHINGLE); }
      for (const p of f) if (top + p[2] > ridge) { ridge = top + p[2]; peak = p; }
      if (f.length > 2) { const [X, Y, Z] = f, ux = Y[0] - X[0], uz = Y[1] - X[1], uy = Y[2] - X[2], vx = Z[0] - X[0], vz = Z[1] - X[1], vy = Z[2] - X[2], ny = uz * vx - ux * vz; if (Math.abs(ny) > 0.5) slope = Math.min(1.2, Math.max(0.2, Math.hypot(uy * vz - uz * vy, ux * vy - uy * vx) / Math.abs(ny))); }
    }
  } else if (pitched) {
    const rh = Math.min(4.5, 1.2 + Math.sqrt(A) * 0.22); ridge = top + rh; peak = [cx, cz, rh]; slope = 0.55;
    for (let i = 0; i < n; i++) { const a = pts[i], c = pts[(i + 1) % n]; B.tri([a[0], top, a[1]], [c[0], top, c[1]], [cx, ridge, cz], rc, K.SHINGLE); }
  } else {
    const tr = THREE.ShapeUtils.triangulateShape(pts.map(p => new THREE.Vector2(p[0], p[1])), []);
    for (const [i, j, k] of tr) B.tri([pts[i][0], top, pts[i][1]], [pts[j][0], top, pts[j][1]], [pts[k][0], top, pts[k][1]], rc, K.FLAT);
  }
  // --- eaves: the roof hangs past the wall with a white fascia board; flat roofs get a raised edge
  const ov = pitched ? (shed ? 0.2 : 0.42) : 0.14, off = [];
  for (let i = 0; i < n; i++) {
    const p = pts[(i + n - 1) % n], a = pts[i], c = pts[(i + 1) % n]; let n1x = (a[1] - p[1]) * sg, n1z = -(a[0] - p[0]) * sg, n2x = (c[1] - a[1]) * sg, n2z = -(c[0] - a[0]) * sg;
    const l1 = Math.hypot(n1x, n1z) || 1, l2 = Math.hypot(n2x, n2z) || 1; n1x /= l1; n1z /= l1; n2x /= l2; n2z /= l2; const d = Math.max(0.35, 1 + n1x * n2x + n1z * n2z), mx = (n1x + n2x) / d, mz = (n1z + n2z) / d;
    const y = pitched ? yTop(i) - (!rv || rv[i] < 0.05 ? ov * slope : 0) : top + 0.32; off.push([a[0] + mx * ov, y, a[1] + mz * ov]);
  }
  const fh = pitched ? 0.2 : 0.55;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, a = off[i], c = off[j], wa = [pts[i][0], pitched ? yTop(i) : top + 0.32, pts[i][1]], wb = [pts[j][0], pitched ? yTop(j) : top + 0.32, pts[j][1]], a0 = [a[0], a[1] - fh, a[2]], c0 = [c[0], c[1] - fh, c[2]];
    B.quad(wa, wb, c, a, pitched ? rc : METAL, pitched ? K.SHINGLE : 0); B.quad(a0, c0, c, a, sp ? wc : pitched ? TRIM : METAL);
    if (!shed) B.quad([wa[0], wa[1] - fh, wa[2]], [wb[0], wb[1] - fh, wb[2]], c0, a0, pitched ? GUTTER : METAL);
  }
  // --- walls with openings
  const walls = []; for (let i = 0; i < n; i++) { const a = pts[i], c = pts[(i + 1) % n], dx = c[0] - a[0], dz = c[1] - a[1], l = Math.hypot(dx, dz); if (l < 1.6) continue; walls.push({ a, l, ux: dx / l, uz: dz / l, nx: dz / l * sg, nz: -dx / l * sg, i, r: (rv ? Math.max(rv[i], rv[(i + 1) % n]) : 0), r0: rv ? Math.min(rv[i], rv[(i + 1) % n]) : 0 }); }
  if (!walls.length) return ridge;
  const face = w => q ? ((q.px - (w.a[0] + w.ux * w.l / 2)) * w.nx + (q.pz - (w.a[1] + w.uz * w.l / 2)) * w.nz) / (q.d || 1) : 0;
  let front = walls[0], fs = -9; for (const w of walls) { const s = face(w) + Math.min(w.l, 12) * 0.06; if (s > fs) { fs = s; front = w; } }
  const at = (w, m, y, out) => [w.a[0] + w.ux * m + w.nx * out, y, w.a[1] + w.uz * m + w.nz * out];
  const panel = (w, m, hw, y0, y1, c, k, out = 0.05) => B.quadUV(at(w, m - hw, y0, out), at(w, m + hw, y0, out), at(w, m + hw, y1, out), at(w, m - hw, y1, out), c, k);
  const gl = w => Math.min(G, Math.max(o.gh[w.i], o.gh[(w.i + 1) % n]) + 0.05); // ground in front of a wall: vehicle and shed doors sit on it, not on the uphill floor level
  if (shed) {
    const G = gl(front), wallH = top - G;
    if (A > 22) panel(front, front.l / 2, Math.min(1.35, front.l * 0.4), G, G + Math.min(2.2, wallH - 0.15), TRIM, K.GARAGE); else panel(front, front.l / 2, Math.min(0.7, front.l * 0.35), G, G + Math.min(1.95, wallH - 0.15), DOORS[Math.floor(rand(4) * 6)], K.DOOR);
    return ridge;
  }
  if (isHouse) {
    const floors = wallH > 4.5 ? 2 : 1, door = DOORS[Math.floor(rand(4) * 6)], shut = rand(5) < 0.45 ? SHUT[Math.floor(rand(6) * 5)] : null;
    const garage = A > 130 && rand(7) < 0.6 ? walls.filter(w => w !== front && w.l > 5.5 && face(w) > -0.3).sort((x, y) => face(y) - face(x))[0] || (front.l > 13 ? front : null) : null;
    for (const w of walls) {
      if (w.l < 2.2) continue;
      const isF = w === front; let s0 = 0, s1 = w.l;
      if (w === garage) { const two = w.l > 9 || w.l > 6.4 && w !== front, gw = two ? 2.45 : 1.3; const m = gw + 0.6; if (m + gw < w.l) { const g = gl(w); panel(w, m, gw, g, g + Math.min(2.25, top - g - 0.2), TRIM, K.GARAGE); s0 = m + gw + 0.2; } }
      const L = s1 - s0, nw = Math.max(1, Math.floor(L / 3.1)), dk = isF ? Math.floor(nw / 2) : -1;
      for (let f = 0; f < floors; f++) {
        const fy = G + f * 2.75, y0 = fy + 0.95, y1 = Math.min(fy + 2.3, top - 0.28 + (w.r0 || 0)); if (y1 - y0 < 0.6) continue;
        for (let k = 0; k < nw; k++) {
          const m = s0 + (k + 0.5) / nw * L; if (m < 0.7 || m > w.l - 0.7) continue;
          if (f === 0 && k === dk) { // front door with steps and a small roof
            panel(w, m, 0.58, G + 0.02, G + 2.15, door, K.DOOR, 0.06); const e = at(w, m, 0, 0.7), ang = Math.atan2(-w.uz, w.ux);
            B.box(e[0], e[2], 1.9, 1.35, gmin, G + 0.02, PORCH, ang); const e2 = at(w, m, 0, 1.55); B.box(e2[0], e2[2], 1.5, 0.45, gmin, G - 0.16, PORCH, ang);
            if (rand(8) < 0.7) { const e3 = at(w, m, 0, 0.65); B.box(e3[0], e3[2], 2.3, 1.35, G + 2.38, G + 2.52, rc, ang); for (const sd of [-0.95, 0.95]) { const pp = at(w, m + sd, 0, 1.2); B.box(pp[0], pp[2], 0.12, 0.12, G, G + 2.4, TRIM, ang); } }
            continue;
          }
          panel(w, m, 0.55, y0, y1, GLASS, K.WIN);
          if (shut && isF) for (const sd of [-1, 1]) panel(w, m + sd * 0.79, 0.19, y0, y1, shut, 0, 0.045);
        }
      }
      if (w.r > 1.9 && w.r0 < 0.3 && w.l > 3) panel(w, w.l / 2, 0.4, top + 0.15, top + 1.05, GLASS, K.WIN); // attic window in the gable
    }
    for (const w of walls) for (const m of [0.07, w.l - 0.07]) panel(w, m, 0.07, G + 0.3, top - 0.1, TRIM, 0, 0.03); // corner boards
    if (peak && rand(9) < 0.62) { const t = 0.3 + rand(10) * 0.3, x = peak[0] + (cx - peak[0]) * t, z = peak[1] + (cz - peak[1]) * t, ang = b.ax ? Math.atan2(-b.ax[1], b.ax[0]) : 0; B.box(x, z, 0.85, 0.65, top, ridge + 0.75, BRICK, ang, K.BRICK); B.box(x, z, 0.98, 0.78, ridge + 0.75, ridge + 0.87, CONC, ang); }
    if (rv && ridge - top > 1.4 && rand(11) < 0.35 && peak) { const x = cx + (peak[0] - cx) * 0.2, z = cz + (peak[1] - cz) * 0.2; B.tube(x, z, 0.06, 0.06, top, ridge + 0.45, METAL, 5); }
    return ridge;
  }
  // --- shops, schools, offices
  const aw = AWN[Math.floor(rand(12) * 4)];
  for (const w of walls) {
    if (w.l < 3) continue; const isF = face(w) > 0.25 || w === front;
    if (isF && wallH > 3 && (sp || b.c === 'bld_s' || rand(13) < 0.5)) {
      const nb = Math.max(1, Math.round(w.l / 2.6)), hw = w.l / nb / 2, dk = w === front ? Math.floor(nb / 2) : -1;
      for (let k = 0; k < nb; k++) { const m = (k + 0.5) * w.l / nb; if (k === dk) { panel(w, m - 0.5, 0.5, G, G + 2.4, GLASS, K.SHOP); panel(w, m + 0.5, 0.5, G, G + 2.4, GLASS, K.SHOP); } else panel(w, m, hw - 0.18, G + 0.45, G + 2.6, GLASS, K.SHOP); }
      if (w === front) { const y1 = G + Math.min(3.15, wallH - 0.1), c = sp ? wc : aw, p0 = at(w, 0.2, y1, 0.03), p1 = at(w, w.l - 0.2, y1, 0.03), p2 = at(w, w.l - 0.2, y1 - 0.45, 1.3), p3 = at(w, 0.2, y1 - 0.45, 1.3); B.quad(p0, p1, p2, p3, c); B.quad(p3, p2, [p2[0], p2[1] - 0.2, p2[2]], [p3[0], p3[1] - 0.2, p3[2]], TRIM); }
      for (let y = G + 4.1; y + 1.5 < top; y += 3.2) for (let k = 0; k < nb; k++) panel(w, (k + 0.5) * w.l / nb, Math.min(0.8, hw - 0.2), y, y + 1.5, GLASS, K.WIN);
    } else { const nb = Math.max(1, Math.floor(w.l / 3.4)); for (let y = G + 1; y + 1.4 < top; y += 3.2) for (let k = 0; k < nb; k++) panel(w, (k + 0.5) * w.l / nb, 0.8, y, y + 1.4, GLASS, K.WIN); }
  }
  if (!pitched && A > 120) for (let k = 0; k < Math.min(5, A / 250); k++) { const p = pts[Math.floor(rand(20 + k) * n)], t = 0.35 + rand(30 + k) * 0.4, x = p[0] + (cx - p[0]) * t, z = p[1] + (cz - p[1]) * t; B.box(x, z, 2.2, 1.6, top, top + 1.2, METAL, rand(40 + k) * 3); } // rooftop air units
  return ridge;
}

// Turns one footprint + its lidar roof into a detailed building: siding, trim, roof overhang, windows, doors, garage, chimney, porch.
import * as THREE from 'three';
import { area, roofOf, creased, pieces } from './roofs.js';
export const K = { PLAIN: 0, SIDING: 1, SHINGLE: 2, WIN: 3, BRICK: 4, FLAT: 5, DOOR: 6, GARAGE: 7, SHOP: 8, STUCCO: 9, BLOCK: 10, WSHAKE: 11, CLAP: 12, STONE: 13 };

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
const TRIM = col(0xf1eee6), BRICK = col(0x96705a), CONC = col(0x9b978e), GLASS = col(0x26384a), PORCH = col(0x9c968a), METAL = col(0x7d8288), GUTTER = col(0xe6e4de);
const DOORS = [0x6b1f1f, 0x24405e, 0x2c4a35, 0x4a3222, 0x1f1f22, 0x7a5a2c].map(col), SHUT = [0x23303d, 0x2c4a35, 0x5b1f22, 0x1e1e20, 0x43556b].map(col), AWN = [0x8c1c24, 0x1f5135, 0x24406b, 0x7a4a1c].map(col);
const area2 = p => { let a = 0; for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; a += p[i][0] * q[1] - q[0] * p[i][1]; } return a / 2; };

const inside = (p, x, z) => { let r = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > z) !== (p[j][1] > z) && x < (p[j][0] - p[i][0]) * (z - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) r = !r; return r; };

// o: { b, G (floor height), gmin, parts (see roofs.js; each also has y = eave elevation), h(x, z) -> ground, wc, rc, sp, isHouse, q (nearest road query), rand(n) -> 0..1 }
// warm: few chimneys here. plaster: a state with many stucco walls. style: { m: wall material, c: colour } from walls.js, or null
export function addBuilding(B, o) {
  const { b, G, gmin, parts, wc, rc, sp, isHouse, q, rand } = o, pts = b.p, n = pts.length, A = Math.abs(area2(pts)), shed = b.c === 'shed';
  let cx = 0, cz = 0; for (const p of pts) { cx += p[0]; cz += p[1]; } cx /= n; cz /= n;
  const st = isHouse && !shed ? o.style : null, brick = st ? st.m === 3 : isHouse ? !shed && rand(1) < 0.12 : rand(1) < (o.plaster ? 0.12 : 0.55), masonry = !!st && st.m > 2;
  const wk = st ? [K.SIDING, K.CLAP, K.WSHAKE, K.BRICK, K.STUCCO, K.BLOCK, K.STONE][st.m] : brick ? K.BRICK : o.plaster && !shed ? K.STUCCO : K.SIDING, wallC = st ? col(st.c) : sp ? col([0xb9a88c, 0xcdc6b8, 0x9c6f58, 0xd9d2c2, 0xa89f92][Math.floor(rand(2) * 5)]) : brick ? col([0xa17861, 0xad8469, 0x8d6552, 0xb3977b][Math.floor(rand(2) * 4)]) : wc;
  const real = pts.filter((p, i) => { const a = pts[(i + n - 1) % n], c = pts[(i + 1) % n], ux = p[0] - a[0], uz = p[1] - a[1], vx = c[0] - p[0], vz = c[1] - p[1]; return Math.abs(ux * vz - uz * vx) > 0.3 * Math.hypot(ux, uz) * Math.hypot(vx, vz); }); // true corners of the building
  const at = (w, m, y, out) => [w.a[0] + w.ux * m + w.nx * out, y, w.a[1] + w.uz * m + w.nz * out];
  const panel = (w, m, hw, y0, y1, c, k, out = 0.05) => B.quadUV(at(w, m - hw, y0, out), at(w, m + hw, y0, out), at(w, m + hw, y1, out), at(w, m - hw, y1, out), c, k);
  // brick houses: some have siding in the gable, and some two-storey ones have siding above a brick ground floor
  const sideC = st && st.m === 3 ? col([0xf3f2ee, 0xeceae2, 0xe5e3da, 0xe6dcc4][Math.floor(rand(306) * 4)]) : null;
  const strip = (a, c, a0, c0, a1, c1, color, k) => { if (c1 - c0 > 0.01) B.tri([a[0], a0, a[1]], [c[0], c0, c[1]], [c[0], c1, c[1]], color, k, a0 - G, 0, c0 - G, 0, c1 - G, 0); if (a1 - a0 > 0.01) B.tri([a[0], a0, a[1]], [c[0], c1, c[1]], [a[0], a1, a[1]], color, k, a0 - G, 0, c1 - G, 0, a1 - G, 0); };
  const walls = []; let ridge = -1e9, main = null, mA = 0;
  for (const part of parts) {
    const pp = part.p, m = pp.length, top = part.y, pitched = part.t !== 'flat', R = pitched ? roofOf(pp, part) : null, sg = Math.sign(area2(pp)) || 1, ring = pitched ? creased(pp, R) : pp.map((p, i) => [p[0], p[1], 0, i]), k = ring.length, cut = part.cut || [], pA = area(part.base || pp);
    // --- walls; v = height above the floor so the shader can draw a foundation and soft contact shading
    const split = !sideC ? Infinity : top - G > 4.5 && rand(307) < 0.35 ? G + 2.6 : rand(305) < 0.2 ? top : Infinity;
    for (let i = 0; i < k; i++) {
      const a = ring[i], c = ring[(i + 1) % k], ta = top + a[2], tb = top + c[2];
      const la = Math.min(ta, split), lb = Math.min(tb, split); strip(a, c, gmin, gmin, la, lb, wallC, wk); if (ta > la || tb > lb) strip(a, c, la, lb, ta, tb, sideC, K.SIDING);
    }
    // --- roof surface
    const tris = THREE.ShapeUtils.triangulateShape(pp.map(p => new THREE.Vector2(p[0], p[1])), []).map(t => t.map(i => pp[i]));
    for (const f of pitched ? pieces(tris, R.lines) : tris) { const v = f.map(([x, z]) => [x, top + (R ? R.y(x, z) : 0), z]); for (let i = 2; i < v.length; i++) B.tri(v[0], v[i - 1], v[i], rc, pitched ? K.SHINGLE : K.FLAT); }
    let high = top; for (const p of ring) high = Math.max(high, top + p[2]); ridge = Math.max(ridge, high); if (pA > mA) { mA = pA; main = { part, R, top, pitched, high }; }
    // --- eaves: the roof hangs past the wall with a white fascia board; flat roofs get a raised edge
    const ov = pitched ? (shed ? 0.2 : 0.42) : 0.14, lift = pitched ? 0 : 0.32, fh = pitched ? 0.2 : 0.55, off = [];
    for (let i = 0; i < k; i++) {
      const p = ring[(i + k - 1) % k], a = ring[i], c = ring[(i + 1) % k]; let n1x = (a[1] - p[1]) * sg, n1z = -(a[0] - p[0]) * sg, n2x = (c[1] - a[1]) * sg, n2z = -(c[0] - a[0]) * sg;
      const l1 = Math.hypot(n1x, n1z) || 1, l2 = Math.hypot(n2x, n2z) || 1; n1x /= l1; n1z /= l1; n2x /= l2; n2z /= l2; if (cut.includes(p[3])) { n1x = n2x; n1z = n2z; } if (cut.includes(a[3])) { n2x = n1x; n2z = n1z; } // beside another wing: straight out
      const d = Math.max(0.35, 1 + n1x * n2x + n1z * n2z), x = a[0] + (n1x + n2x) / d * ov, z = a[1] + (n1z + n2z) / d * ov; off.push([x, top + lift + (R ? Math.max(R.out(x, z), a[2] - ov * 1.2) : 0), z]);
    }
    for (let i = 0; i < k; i++) {
      if (cut.includes(ring[i][3])) continue;
      const j = (i + 1) % k, a = off[i], c = off[j], wa = [ring[i][0], top + lift + ring[i][2], ring[i][1]], wb = [ring[j][0], top + lift + ring[j][2], ring[j][1]], a0 = [a[0], a[1] - fh, a[2]], c0 = [c[0], c[1] - fh, c[2]];
      B.quad(wa, wb, c, a, pitched ? rc : METAL, pitched ? K.SHINGLE : 0); B.quad(a0, c0, c, a, sp ? wc : pitched ? TRIM : METAL);
      if (!shed) B.quad([wa[0], wa[1] - fh, wa[2]], [wb[0], wb[1] - fh, wb[2]], c0, a0, pitched ? GUTTER : METAL);
    }
    // --- stretches of outside wall that can hold doors and windows
    const others = parts.filter(x => x !== part).map(x => x.base || x.p);
    for (let i = 0; i < m; i++) {
      if (cut.includes(i)) continue; const a = pp[i], c = pp[(i + 1) % m], dx = c[0] - a[0], dz = c[1] - a[1], l = Math.hypot(dx, dz); if (l < 0.9) continue; const ux = dx / l, uz = dz / l, nx = uz * sg, nz = -ux * sg, runs = [];
      if (!others.length) runs.push([0, l]); else { const N = Math.ceil(l / 0.5); let s = -1; for (let j = 0; j <= N; j++) { const t = Math.min(l, (j + 0.5) / N * l), hid = j === N || others.some(p => inside(p, a[0] + ux * t + nx * 0.3, a[1] + uz * t + nz * 0.3)); if (!hid && s < 0) s = j; if (hid && s >= 0) { runs.push([s / N * l, j / N * l]); s = -1; } } }
      for (const [s0, s1] of runs) {
        const L = s1 - s0, A0 = [a[0] + ux * s0, a[1] + uz * s0], rise = R ? t => R.y(A0[0] + ux * t, A0[1] + uz * t) : () => 0, corner = t => real.some(p => Math.hypot(p[0] - A0[0] - ux * t, p[1] - A0[1] - uz * t) < 0.12);
        let r = 0, rm = L / 2; for (const p of ring) if (p[3] === i && p[2] > r + 0.05) { const t = Math.hypot(p[0] - a[0], p[1] - a[1]) - s0; if (t > 0.3 && t < L - 0.3) { r = p[2]; rm = t; } }
        const w = { a: A0, l: L, ux, uz, nx, nz, top, r, rm, rise, big: pA }; walls.push(w);
        if (isHouse && !shed && !masonry) for (const t of [0, L]) if (corner(t)) { const e = t ? L - 0.07 : 0.07; panel(w, e, 0.07, G + 0.3, top + rise(e) - 0.1, TRIM, 0, 0.03); } // corner boards
      }
    }
  }
  const pitched = main.pitched;
  if (!walls.length) return ridge;
  const face = w => q ? ((q.px - (w.a[0] + w.ux * w.l / 2)) * w.nx + (q.pz - (w.a[1] + w.uz * w.l / 2)) * w.nz) / (q.d || 1) : 0;
  let front = null, fs = -99; for (const w of walls) { const s = face(w) + Math.min(w.l, 12) * 0.06 + (w.big === mA ? 0.15 : 0) - (w.l < 1.6 ? 3 : 0); if (s > fs) { fs = s; front = w; } }
  const gl = w => Math.min(G, Math.max(o.h(w.a[0], w.a[1]), o.h(w.a[0] + w.ux * w.l, w.a[1] + w.uz * w.l)) + 0.05); // ground in front of a wall: vehicle and shed doors sit on it, not on the uphill floor level
  if (shed) {
    const G = gl(front), wallH = front.top - G;
    if (A > 22) panel(front, front.l / 2, Math.min(1.35, front.l * 0.4), G, G + Math.min(2.2, wallH - 0.15), TRIM, K.GARAGE); else panel(front, front.l / 2, Math.min(0.7, front.l * 0.35), G, G + Math.min(1.95, wallH - 0.15), DOORS[Math.floor(rand(4) * 6)], K.DOOR);
    return ridge;
  }
  if (isHouse) {
    const door = DOORS[Math.floor(rand(4) * 6)], shut = !(st && st.m > 3) && rand(5) < 0.45 ? SHUT[Math.floor(rand(6) * 5)] : null;
    const garage = A > 130 && rand(7) < 0.6 ? walls.filter(w => w !== front && w.l > 5.5 && face(w) > -0.3).sort((x, y) => face(y) - face(x))[0] || (front.l > 13 ? front : null) : null;
    for (const w of walls) {
      if (w.l < 2.2) continue;
      const top = w.top, floors = top - G > 7.3 ? 3 : top - G > 4.5 ? 2 : 1, isF = w === front; let s0 = 0, s1 = w.l;
      if (w === garage) { const two = w.l > 9 || w.l > 6.4 && w !== front, gw = two ? 2.45 : 1.3; const m = gw + 0.6; if (m + gw < w.l) { const g = gl(w); panel(w, m, gw, g, g + Math.min(2.25, top - g - 0.2), TRIM, K.GARAGE); s0 = m + gw + 0.2; } }
      const L = s1 - s0, nw = Math.max(1, Math.floor(L / 3.1)), dk = isF ? Math.floor(nw / 2) : -1;
      for (let f = 0; f < floors; f++) {
        const fy = G + f * 2.75, y0 = fy + 0.95, fy2 = fy + 2.3;
        for (let k = 0; k < nw; k++) {
          const m = s0 + (k + 0.5) / nw * L; if (m < 0.7 || m > w.l - 0.7) continue; const y1 = Math.min(fy2, top - 0.28 + Math.min(w.rise(m - 0.55), w.rise(m + 0.55)));
          if (f === 0 && k === dk) { // front door with steps and a small roof
            panel(w, m, 0.58, G + 0.02, G + 2.15, door, K.DOOR, 0.06); const e = at(w, m, 0, 0.7), ang = Math.atan2(-w.uz, w.ux);
            B.box(e[0], e[2], 1.9, 1.35, gmin, G + 0.02, PORCH, ang); const e2 = at(w, m, 0, 1.55); B.box(e2[0], e2[2], 1.5, 0.45, gmin, G - 0.16, PORCH, ang);
            if (rand(8) < 0.7) { const e3 = at(w, m, 0, 0.65); B.box(e3[0], e3[2], 2.3, 1.35, G + 2.38, G + 2.52, rc, ang); for (const sd of [-0.95, 0.95]) { const pp = at(w, m + sd, 0, 1.2); B.box(pp[0], pp[2], 0.12, 0.12, G, G + 2.4, TRIM, ang); } }
            continue;
          }
          if (y1 - y0 < 0.6) continue; panel(w, m, 0.55, y0, y1, GLASS, K.WIN);
          if (shut && isF) for (const sd of [-1, 1]) panel(w, m + sd * 0.79, 0.19, y0, y1, shut, 0, 0.045);
        }
      }
      if (w.r > 1.9 && w.l > 3) panel(w, w.rm, 0.4, top + 0.15, top + 1.05, GLASS, K.WIN); // attic window in the gable
    }
    if (main.R && main.R.rise > 0.5) {
      const [e0, e1] = main.R.ridge, on = t => [e0[0] + (e1[0] - e0[0]) * t, e0[1] + (e1[1] - e0[1]) * t], pp = main.part.base || main.part.p, spot = (k, y) => { for (const t of [k, 0.5, 0.35, 0.65, 0.2, 0.8]) { const p = on(t); if (inside(pp, ...p)) return p; } return null; };
      const c = rand(9) < (o.warm ? 0.15 : 0.62) ? spot(0.12 + rand(10) * 0.76) : null; if (c) { const ang = -main.part.a, y = main.top + main.R.y(...c), clad = st && st.m < 3 && rand(308) < 0.5; /* brick, or boxed in siding */ B.box(c[0], c[1], 0.85, 0.65, main.top, y + 0.75, clad ? wallC : BRICK, ang, clad ? K.SIDING : K.BRICK); B.box(c[0], c[1], 0.98, 0.78, y + 0.75, y + 0.87, CONC, ang); }
      const v = rand(11) < 0.35 && main.R.rise > 1.4 ? spot(0.3 + rand(10) * 0.4) : null; if (v) B.tube(v[0] + 0.5, v[1] + 0.5, 0.06, 0.06, main.top, main.top + main.R.rise + 0.45, METAL, 5);
    }
    return ridge;
  }
  // --- shops, schools, offices
  const aw = AWN[Math.floor(rand(12) * 4)];
  for (const w of walls) {
    if (w.l < 3) continue; const top = w.top, wallH = top - G, isF = face(w) > 0.25 || w === front;
    if (isF && wallH > 3 && (sp || b.c === 'bld_s' || rand(13) < 0.5)) {
      const nb = Math.max(1, Math.round(w.l / 2.6)), hw = w.l / nb / 2, dk = w === front ? Math.floor(nb / 2) : -1;
      for (let k = 0; k < nb; k++) { const m = (k + 0.5) * w.l / nb; if (k === dk) { panel(w, m - 0.5, 0.5, G, G + 2.4, GLASS, K.SHOP); panel(w, m + 0.5, 0.5, G, G + 2.4, GLASS, K.SHOP); } else panel(w, m, hw - 0.18, G + 0.45, G + 2.6, GLASS, K.SHOP); }
      if (w === front) { const y1 = G + Math.min(3.15, wallH - 0.1), c = sp ? wc : aw, p0 = at(w, 0.2, y1, 0.03), p1 = at(w, w.l - 0.2, y1, 0.03), p2 = at(w, w.l - 0.2, y1 - 0.45, 1.3), p3 = at(w, 0.2, y1 - 0.45, 1.3); B.quad(p0, p1, p2, p3, c); B.quad(p3, p2, [p2[0], p2[1] - 0.2, p2[2]], [p3[0], p3[1] - 0.2, p3[2]], TRIM); }
      for (let y = G + 4.1; y + 1.5 < top; y += 3.2) for (let k = 0; k < nb; k++) panel(w, (k + 0.5) * w.l / nb, Math.min(0.8, hw - 0.2), y, y + 1.5, GLASS, K.WIN);
    } else { const nb = Math.max(1, Math.floor(w.l / 3.4)); for (let y = G + 1; y + 1.4 < top; y += 3.2) for (let k = 0; k < nb; k++) panel(w, (k + 0.5) * w.l / nb, 0.8, y, y + 1.4, GLASS, K.WIN); }
  }
  if (!pitched && A > 120) for (let k = 0; k < Math.min(5, A / 250); k++) { const p = pts[Math.floor(rand(20 + k) * n)], t = 0.35 + rand(30 + k) * 0.4, x = p[0] + (cx - p[0]) * t, z = p[1] + (cz - p[1]) * t; B.box(x, z, 2.2, 1.6, main.top, main.top + 1.2, METAL, rand(40 + k) * 3); } // rooftop air units
  return ridge;
}

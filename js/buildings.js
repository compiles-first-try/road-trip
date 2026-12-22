// Turns one footprint + its lidar roof into a detailed building: siding, trim, roof overhang, windows, doors, garage, chimney, porch.
import * as THREE from 'three';
import { area, roofOf, creased, pieces } from './roofs.js';
export const K = { PLAIN: 0, SIDING: 1, SHINGLE: 2, WIN: 3, BRICK: 4, FLAT: 5, DOOR: 6, GARAGE: 7, SHOP: 8, STUCCO: 9, BLOCK: 10, WSHAKE: 11, CLAP: 12, STONE: 13 };

export class MeshBuf { // growing arrays of plain numbers, three corners per triangle: P place, C colour, K kind and u, v for the wall shader, N flat normal
  constructor() { this.n = 0; for (const k of 'PCKN') this[k] = new Float32Array(18000); }
  // a, b, c: [x,y,z]; col: THREE.Color; k: kind; then u and v at each corner
  tri(a, b, c, col, k = 0, ua = 0, va = 0, ub = 0, vb = 0, uc = 0, vc = 0) {
    let i = this.n; if (i + 9 > this.P.length) for (const k of 'PCKN') { const a = new Float32Array(this[k].length * 2); a.set(this[k]); this[k] = a; }
    const { P, C, K, N } = this, ax = a[0], ay = a[1], az = a[2], bx = b[0], by = b[1], bz = b[2], cx = c[0], cy = c[1], cz = c[2], ux = cx - bx, uy = cy - by, uz = cz - bz, vx = ax - bx, vy = ay - by, vz = az - bz;
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.sqrt(nx * nx + ny * ny + nz * nz); if (l < 1e-5) return; nx /= l; ny /= l; nz /= l; // (l: twice its area; two corners in one place make no triangle)
    P[i] = ax; P[i + 1] = ay; P[i + 2] = az; P[i + 3] = bx; P[i + 4] = by; P[i + 5] = bz; P[i + 6] = cx; P[i + 7] = cy; P[i + 8] = cz;
    K[i] = K[i + 3] = K[i + 6] = k; K[i + 1] = ua; K[i + 2] = va; K[i + 4] = ub; K[i + 5] = vb; K[i + 7] = uc; K[i + 8] = vc;
    for (const e = i + 9, { r, g, b } = col; i < e; i += 3) { C[i] = r; C[i + 1] = g; C[i + 2] = b; N[i] = nx; N[i + 1] = ny; N[i + 2] = nz; }
    this.n = i;
  }
  quad(a, b, c, d, col, k = 0, v = 0) { this.tri(a, b, c, col, k, v, 0, v, 0, v, 0); this.tri(a, c, d, col, k, v, 0, v, 0, v, 0); }
  quadUV(a, b, c, d, col, k) { this.tri(a, b, c, col, k, 0, 0, 1, 0, 1, 1); this.tri(a, c, d, col, k, 0, 0, 1, 1, 0, 1); }
  box(x, z, w, dd, y0, y1, color, ang = 0, k = 0, v = 0) { // box rotated around y; v: height above the ground for the wall shader (under 0.36 siding turns into bare foundation)
    const c = Math.cos(ang), s = Math.sin(ang), pt = (u, v, y) => [x + u * c + v * s, y, z - u * s + v * c], W = w / 2, D = dd / 2;
    const q = [[-W, -D], [W, -D], [W, D], [-W, D]];
    for (let i = 0; i < 4; i++) { const a = q[i], b = q[(i + 1) % 4]; this.quad(pt(...a, y0), pt(...b, y0), pt(...b, y1), pt(...a, y1), color, k, v); }
    this.quad(pt(...q[0], y1), pt(...q[1], y1), pt(...q[2], y1), pt(...q[3], y1), color, 0);
  }
  tube(x, z, r0, r1, y0, y1, color, n = 6) { // round pole
    for (let i = 0; i < n; i++) { const a = i / n * 6.2832, b = (i + 1) / n * 6.2832; this.quad([x + Math.cos(a) * r0, y0, z + Math.sin(a) * r0], [x + Math.cos(b) * r0, y0, z + Math.sin(b) * r0], [x + Math.cos(b) * r1, y1, z + Math.sin(b) * r1], [x + Math.cos(a) * r1, y1, z + Math.sin(a) * r1], color); }
  }
  mesh(mat) {
    const g = new THREE.BufferGeometry(); for (const [name, a] of [['position', this.P], ['color', this.C], ['aK', this.K], ['normal', this.N]]) g.setAttribute(name, new THREE.BufferAttribute(a.slice(0, this.n), 3));
    return new THREE.Mesh(g, mat);
  }
}
const col = h => new THREE.Color(h);
const TRIM = col(0xf1eee6), BRICK = col(0x96705a), CONC = col(0x9b978e), GLASS = col(0x26384a), PORCH = col(0x9c968a), STEP = col(0x857f74), METAL = col(0x7d8288), GUTTER = col(0xe6e4de), IRON = col(0x26272a);
const DOORS = [0x6b1f1f, 0x24405e, 0x2c4a35, 0x4a3222, 0x1f1f22, 0x7a5a2c].map(col), SHUT = [0x1e1e20, 0x1e1e20, 0x232427, 0x1b1b1d, 0x26282b, 0x1e1e20, 0x2b3c55, 0x2c4a35, 0x5b1f22].map(col), WOOD = [0x8a7355, 0x9b9487, 0x7f6a52, 0x8d8478, 0x6d4a37].map(col), FIELD = col(0x8d877c), AWN = [0x8c1c24, 0x1f5135, 0x24406b, 0x7a4a1c].map(col);
const area2 = p => { let a = 0; for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; a += p[i][0] * q[1] - q[0] * p[i][1]; } return a / 2; };

const inside = (p, x, z) => { let r = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > z) !== (p[j][1] > z) && x < (p[j][0] - p[i][0]) * (z - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) r = !r; return r; };

// o: { b, G (floor height), gmin, gh (ground at each corner of b.p), parts (see roofs.js; each also has y = eave elevation), h(x, z) -> ground, wc, rc, sp, isHouse, q (nearest road query), rand(n) -> 0..1 }
// warm: tall one-storey rooms, no raised ranches. plaster: a state with many stucco walls. style: { m: wall material, c: colour } from walls.js, or null
// chim: [share of houses with a chimney, share of those on an outside wall, share boxed in siding]. paved(x, z): is there driveway here? null while nobody knows. decks: [{ p: outline, y: height of the boards }]
// detached: a building the size of a garage stands next to the house
// drawn: this map has no surveyed driveways, so set o.drive = [x, z, width, x2, z2]: the place where one should end, and a point 4.5 m before it, so that it arrives straight
export function addBuilding(B, o) {
  const { b, gmin, parts, wc, rc, sp, isHouse, q, rand } = o, pts = b.p, n = pts.length, A = Math.abs(area2(pts)), shed = b.c === 'shed'; let G = o.G;
  let cx = 0, cz = 0; for (const p of pts) { cx += p[0]; cz += p[1]; } cx /= n; cz /= n;
  const st = isHouse && !shed ? o.style : null, brick = st ? st.m === 3 : isHouse ? !shed && rand(1) < 0.12 : rand(1) < (o.plaster ? 0.12 : 0.55), masonry = !!st && st.m > 2;
  const wk = st ? [K.SIDING, K.CLAP, K.WSHAKE, K.BRICK, K.STUCCO, K.BLOCK, K.STONE][st.m] : brick ? K.BRICK : o.plaster && !shed ? K.STUCCO : K.SIDING, wallC = st ? col(st.c) : sp ? col([0xb9a88c, 0xcdc6b8, 0x9c6f58, 0xd9d2c2, 0xa89f92][Math.floor(rand(2) * 5)]) : brick ? col([0xa17861, 0xad8469, 0x8d6552, 0xb3977b][Math.floor(rand(2) * 4)]) : wc;
  const real = pts.filter((p, i) => { const a = pts[(i + n - 1) % n], c = pts[(i + 1) % n], ux = p[0] - a[0], uz = p[1] - a[1], vx = c[0] - p[0], vz = c[1] - p[1]; return Math.abs(ux * vz - uz * vx) > 0.3 * Math.hypot(ux, uz) * Math.hypot(vx, vz); }); // true corners of the building
  const at = (w, m, y, out) => [w.a[0] + w.ux * m + w.nx * out, y, w.a[1] + w.uz * m + w.nz * out];
  const panel = (w, m, hw, y0, y1, c, k, out = 0.05) => B.quadUV(at(w, m - hw, y0, out), at(w, m + hw, y0, out), at(w, m + hw, y1, out), at(w, m - hw, y1, out), c, k);
  const seen = new Map(), foot = (x, z) => { const k = Math.round(x * 50) * 1e7 + Math.round(z * 50); let y = seen.get(k); if (y === undefined) seen.set(k, y = o.h(x, z) + 0.1); return y; }; pts.forEach((p, i) => seen.set(Math.round(p[0] * 50) * 1e7 + Math.round(p[1] * 50), o.gh[i] + 0.1)); // walls count their height from the ground beside them, so the bare foundation stays a low strip on a slope too
  // brick houses: some have siding in the gable, and some two-storey ones have siding above a brick ground floor
  const sideC = st && st.m === 3 ? col([0xf3f2ee, 0xeceae2, 0xe5e3da, 0xe6dcc4][Math.floor(rand(306) * 4)]) : null;
  const strip = (a, c, fa, fc, a0, c0, a1, c1, color, k) => { if (c1 - c0 > 0.01) B.tri([a[0], a0, a[1]], [c[0], c0, c[1]], [c[0], c1, c[1]], color, k, a0 - fa, 0, c0 - fc, 0, c1 - fc, 0); if (a1 - a0 > 0.01) B.tri([a[0], a0, a[1]], [c[0], c1, c[1]], [a[0], a1, a[1]], color, k, a0 - fa, 0, c1 - fc, 0, a1 - fa, 0); };
  const rail = (a, c, y, cl) => { const dx = c[0] - a[0], dz = c[1] - a[1], l = Math.hypot(dx, dz); if (l < 0.3) return; const e = 0.02 / l, k = Math.max(2, Math.round(l / 0.34)), bar = (t0, t1, y0, y1) => B.quad([a[0] + dx * t0, y0, a[1] + dz * t0], [a[0] + dx * t1, y0, a[1] + dz * t1], [a[0] + dx * t1, y1, a[1] + dz * t1], [a[0] + dx * t0, y1, a[1] + dz * t0], cl); bar(0, 1, y + 0.82, y + 0.9); bar(0, 1, y + 0.08, y + 0.13); for (let i = 1; i < k; i++) bar(i / k - e, i / k + e, y + 0.13, y + 0.82); };
  // boards at height y on an outline: posts and a railing along the sides that don't touch the house. roof(x, z): underside of the roof the posts carry, or null for a deck. gap: where the steps leave
  const platform = (p, y, cl, trim, roof, rails, gap) => {
    const m = p.length, sg = Math.sign(area2(p)) || 1, E = p.map((a, i) => { const c = p[(i + 1) % m], dx = c[0] - a[0], dz = c[1] - a[1], l = Math.hypot(dx, dz) || 1, nx = dz / l * sg, nz = -dx / l * sg, x = (a[0] + c[0]) / 2 + nx * 0.3, z = (a[1] + c[1]) / 2 + nz * 0.3; return { a, c, l, dx, dz, nx, nz, out: l > 0.5 && !parts.some(q => !q.open && inside(q.base || q.p, x, z)) }; });
    for (const t of THREE.ShapeUtils.triangulateShape(p.map(q => new THREE.Vector2(q[0], q[1])), [])) B.tri(...t.map(i => [p[i][0], y, p[i][1]]), cl);
    E.forEach((e, i) => {
      if (!e.out) return; const k = Math.max(1, Math.round(e.l / 2.5)), at = t => [e.a[0] + e.dx * t - e.nx * 0.07, e.a[1] + e.dz * t - e.nz * 0.07], y0 = roof ? gmin : y - 0.24; B.quad([e.a[0], y0, e.a[1]], [e.c[0], y0, e.c[1]], [e.c[0], y, e.c[1]], [e.a[0], y, e.a[1]], cl);
      const tg = gap ? ((gap[0] - e.a[0]) * e.dx + (gap[1] - e.a[1]) * e.dz) / (e.l * e.l) : -9, hit = gap && Math.abs((gap[0] - e.a[0]) * e.nx + (gap[1] - e.a[1]) * e.nz) < 0.4, g = 0.72 / e.l;
      for (let j = 0; j <= k; j++) {
        if (j === k && E[(i + 1) % m].out) break; const t = Math.min(1 - 0.07 / e.l, Math.max(0.07 / e.l, j / k)), [x, z] = at(t); if (hit && Math.abs(t - tg) < g * 0.8) continue;
        if (roof) B.box(x, z, 0.13, 0.13, y, roof(x, z), trim, Math.atan2(-e.dz, e.dx)); else { const f = o.h(x, z) - 0.2; if (y - f > 0.5) B.box(x, z, 0.12, 0.12, f, y - 0.2, trim, Math.atan2(-e.dz, e.dx)); }
      }
      if (rails) for (let j = 0; j < k; j++) { const t0 = j / k, t1 = (j + 1) / k; if (hit && tg > t0 - g && tg < t1 + g) { if (tg - g > t0) rail(at(t0), at(tg - g), y, trim); if (tg + g < t1) rail(at(tg + g), at(t1), y, trim); } else rail(at(t0), at(t1), y, trim); }
    });
  };
  // --- measure the wings first: the floor height depends on the front wall
  const P = [], walls = [], porches = parts.filter(q => q.open); let ridge = -1e9, main = null, mA = 0;
  for (const part of parts) {
    const pp = part.p, m = pp.length, top = part.y, pitched = part.t !== 'flat', R = pitched ? roofOf(pp, part) : null, sg = Math.sign(area2(pp)) || 1, ring = pitched ? creased(pp, R) : pp.map((p, i) => [p[0], p[1], 0, i]), cut = part.cut || [], pA = area(part.base || pp);
    let high = top; for (const p of ring) high = Math.max(high, top + p[2]); ridge = Math.max(ridge, high); if (pA > mA) { mA = pA; main = { part, R, top, pitched, high }; }
    P.push({ pp, top, pitched, R, sg, ring, cut, open: part.open }); if (part.open) continue;
    // stretches of outside wall that can hold doors and windows
    const others = parts.filter(x => x !== part && !x.open).map(x => x.base || x.p);
    for (let i = 0; i < m; i++) {
      if (cut.includes(i)) continue; const a = pp[i], c = pp[(i + 1) % m], dx = c[0] - a[0], dz = c[1] - a[1], l = Math.hypot(dx, dz); if (l < 0.9) continue; const ux = dx / l, uz = dz / l, nx = uz * sg, nz = -ux * sg, runs = [];
      if (!others.length) runs.push([0, l]); else { const N = Math.ceil(l / 0.5); let s = -1; for (let j = 0; j <= N; j++) { const t = Math.min(l, (j + 0.5) / N * l), hid = j === N || others.some(p => inside(p, a[0] + ux * t + nx * 0.3, a[1] + uz * t + nz * 0.3)); if (!hid && s < 0) s = j; if (hid && s >= 0) { runs.push([s / N * l, j / N * l]); s = -1; } } }
      for (const [s0, s1] of runs) {
        const L = s1 - s0, A0 = [a[0] + ux * s0, a[1] + uz * s0], rise = R ? t => R.y(A0[0] + ux * t, A0[1] + uz * t) : () => 0, corner = t => real.some(p => Math.hypot(p[0] - A0[0] - ux * t, p[1] - A0[1] - uz * t) < 0.12);
        let r = 0, rm = L / 2; for (const p of ring) if (p[3] === i && p[2] > r + 0.05) { const t = Math.hypot(p[0] - a[0], p[1] - a[1]) - s0; if (t > 0.3 && t < L - 0.3) { r = p[2]; rm = t; } }
        const w = { a: A0, l: L, ux, uz, nx, nz, top, r, rm, rise, R, lift: R ? 2 * Math.abs(part.o || 0) * part.s : 0, big: pA, f0: foot(A0[0], A0[1]), f1: foot(A0[0] + ux * L, A0[1] + uz * L) }; walls.push(w);
        if (isHouse && !shed && !masonry) for (const t of [0, L]) if (corner(t)) { const e = t ? L - 0.07 : 0.07; panel(w, e, 0.07, (t ? w.f1 : w.f0) + 0.34, top + rise(e) - 0.1, TRIM, 0, 0.03); } // corner boards
      }
    }
  }
  const face = w => q ? ((q.px - (w.a[0] + w.ux * w.l / 2)) * w.nx + (q.pz - (w.a[1] + w.uz * w.l / 2)) * w.nz) / (q.d || 1) : 0;
  let front = null, fs = -99; for (const w of walls) { const s = face(w) + Math.min(w.l, 12) * 0.06 + (w.big === mA ? 0.15 : 0) - (w.l < 1.6 ? 3 : 0); if (s > fs) { fs = s; front = w; } }
  // the floor of a house: near the highest ground beside it, but low enough under measured eaves for a door (2.45 m) or a full second storey (4.9 m), and never below the ground at the front door
  const low = w => w.top + Math.min(w.lift, w.rise(0.3), w.rise(w.l / 2), w.rise(w.l - 0.3)); // height of the eaves above a wall; lift: the taller side of a saltbox. A wall set back under the slope is taller, but has no extra storey
  if (isHouse && !shed && front) {
    const e = at(front, front.l / 2, 0, 1), y = low(front), r0 = y - G, r1 = Math.max(r0, y - o.h(e[0], e[2]) - 0.15); let r = r1 < 2.45 ? r1 : r0;
    for (const [lo, hi] of [[2.45, 3.4], [4.9, 6], [7.6, 8.8]]) if (r0 <= hi && r1 >= lo) { r = Math.max(r0, lo); break; }
    G = y - r;
  }
  // --- upstairs walls that rise above a lower wing or porch. base(t) = height of that roof against the wall
  const uppers = []; if (isHouse && !shed && parts.length > 1) { const under = P.map((o, i) => { const p = parts[i].base || o.pp, xs = p.map(c => c[0]), zs = p.map(c => c[1]); return { o, i, p, x0: Math.min(...xs) - 0.3, x1: Math.max(...xs) + 0.3, z0: Math.min(...zs) - 0.3, z1: Math.max(...zs) + 0.3 }; }).filter(u => !u.o.open); P.forEach((q, qi) => {
    if (q.open) return; const m = q.pp.length, own = (x, z) => q.top + (q.R ? q.R.y(x, z) : 0);
    for (let i = 0; i < m; i++) {
      const a = q.pp[i], c = q.pp[(i + 1) % m], dx = c[0] - a[0], dz = c[1] - a[1], l = Math.hypot(dx, dz); if (l < 1.7) continue; const ux = dx / l, uz = dz / l, nx = uz * q.sg, nz = -ux * q.sg, N = Math.ceil(l / 0.4);
      const U = under.filter(u => u.i !== qi && Math.min(a[0], c[0]) < u.x1 && Math.max(a[0], c[0]) > u.x0 && Math.min(a[1], c[1]) < u.z1 && Math.max(a[1], c[1]) > u.z0); if (!U.length) continue;
      const low = t => { const x = a[0] + ux * t, z = a[1] + uz * t; let y = -1e9; for (const { o, p } of U) if (inside(p, x + nx * 0.3, z + nz * 0.3)) y = Math.max(y, o.top + (o.R ? o.R.y(x, z) : 0)); return y; };
      let s = -1; for (let j = 0; j <= N; j++) {
        const t = Math.min(l, (j + 0.5) / N * l), y = j < N ? low(t) : -1e9, on = y > -1e8 && own(a[0] + ux * t, a[1] + uz * t) - y > 1.5; if (on && s < 0) s = j; if (on || s < 0) continue;
        const s0 = s / N * l, L = j / N * l - s0; s = -1; if (L < 1.7) continue; const A0 = [a[0] + ux * s0, a[1] + uz * s0], rise = t => own(A0[0] + ux * t, A0[1] + uz * t) - q.top; let r = 0, rm = L / 2;
        for (const p of q.ring) if (p[3] === i && p[2] > r + 0.05) { const t = Math.hypot(p[0] - a[0], p[1] - a[1]) - s0; if (t > 0.3 && t < L - 0.3) { r = p[2]; rm = t; } }
        const w = { a: A0, l: L, ux, uz, nx, nz, top: q.top, r, rm, rise, lift: q.R ? 2 * Math.abs(parts[qi].o || 0) * parts[qi].s : 0, big: 0, f0: foot(A0[0], A0[1]), f1: foot(A0[0] + ux * L, A0[1] + uz * L), base: t => low(s0 + t) }; uppers.push(w);
        if (!masonry) for (const t of [0, L]) { const x = A0[0] + ux * (t ? L + 0.3 : -0.3), z = A0[1] + uz * (t ? L + 0.3 : -0.3), e = t ? L - 0.07 : 0.07; if (!parts.some(o => inside(o.base || o.p, x - nx * 0.15, z - nz * 0.15))) panel(w, e, 0.07, w.base(e) + 0.05, q.top + rise(e) - 0.1, TRIM, 0, 0.03); }
      }
    }
  }); }
  for (const { pp, top, pitched, R, sg, ring, cut, open } of P) {
    const k = ring.length, F = ring.map(p => foot(p[0], p[1]));
    // --- walls; v = height above the ground so the shader can draw a foundation and soft contact shading
    const split = !sideC ? Infinity : top - G > 4.5 && rand(307) < 0.35 ? G + 2.6 : rand(305) < 0.2 ? top : Infinity;
    for (let i = 0; i < k && !open; i++) {
      const j = (i + 1) % k, a = ring[i], c = ring[j], ta = top + a[2] - 0.04, tb = top + c[2] - 0.04; // a hair under the roof, or bright dots of wall show through the seam
      const la = Math.min(ta, split), lb = Math.min(tb, split); strip(a, c, F[i], F[j], gmin, gmin, la, lb, wallC, wk); if (ta > la || tb > lb) strip(a, c, F[i], F[j], la, lb, ta, tb, sideC, K.SIDING);
    }
    // --- roof surface
    const tris = THREE.ShapeUtils.triangulateShape(pp.map(p => new THREE.Vector2(p[0], p[1])), []).map(t => t.map(i => pp[i]));
    for (const f of pitched ? pieces(tris, R.lines) : tris) { const v = f.map(([x, z]) => [x, top + (R ? R.y(x, z) : 0), z]); for (let i = 2; i < v.length; i++) B.tri(v[0], v[i - 1], v[i], rc, pitched ? K.SHINGLE : K.FLAT); }
    // --- eaves: the roof hangs past the wall with a white fascia board; flat roofs get a raised edge
    const small = !pitched && isHouse, edge = pitched || small ? TRIM : METAL, ov = pitched ? (shed ? 0.2 : 0.42) : small ? 0.22 : 0.14, lift = pitched ? 0 : small ? 0.1 : 0.32, fh = pitched ? 0.2 : small ? 0.3 : 0.55, off = [];
    for (let i = 0; i < k; i++) {
      const p = ring[(i + k - 1) % k], a = ring[i], c = ring[(i + 1) % k]; let n1x = (a[1] - p[1]) * sg, n1z = -(a[0] - p[0]) * sg, n2x = (c[1] - a[1]) * sg, n2z = -(c[0] - a[0]) * sg;
      const l1 = Math.hypot(n1x, n1z) || 1, l2 = Math.hypot(n2x, n2z) || 1; n1x /= l1; n1z /= l1; n2x /= l2; n2z /= l2; if (cut.includes(p[3])) { n1x = n2x; n1z = n2z; } if (cut.includes(a[3])) { n2x = n1x; n2z = n1z; } // beside another wing: straight out
      const d = Math.max(0.35, 1 + n1x * n2x + n1z * n2z), x = a[0] + (n1x + n2x) / d * ov, z = a[1] + (n1z + n2z) / d * ov; off.push([x, top + lift + (R ? Math.max(R.out(x, z), a[2] - ov * 1.2) : 0), z]);
    }
    for (let i = 0; i < k; i++) {
      if (cut.includes(ring[i][3])) continue;
      const j = (i + 1) % k, a = off[i], c = off[j], wa = [ring[i][0], top + lift + ring[i][2], ring[i][1]], wb = [ring[j][0], top + lift + ring[j][2], ring[j][1]], a0 = [a[0], a[1] - fh, a[2]], c0 = [c[0], c[1] - fh, c[2]];
      B.quad(wa, wb, c, a, pitched ? rc : METAL, pitched ? K.SHINGLE : 0); B.quad(a0, c0, c, a, sp ? wc : edge);
      if (!shed) B.quad([wa[0], wa[1] - fh, wa[2]], [wb[0], wb[1] - fh, wb[2]], c0, a0, pitched ? GUTTER : METAL);
    }
  }
  const pitched = main.pitched;
  if (!walls.length) return ridge;
  const gl = w => Math.min(G, Math.max(w.f0, w.f1) - 0.05); // ground in front of a wall: vehicle and shed doors sit on it, not on the uphill floor level
  if (shed) {
    const G = gl(front), wallH = front.top - G;
    if (A > 22) panel(front, front.l / 2, Math.min(1.35, front.l * 0.4), G, G + Math.min(2.2, wallH - 0.15), TRIM, K.GARAGE); else panel(front, front.l / 2, Math.min(0.7, front.l * 0.35), G, G + Math.min(1.95, wallH - 0.15), DOORS[Math.floor(rand(4) * 6)], K.DOOR);
    return ridge;
  }
  if (isHouse) {
    const deckY = q => { const h = (q.base || q.p).map(c => foot(c[0], c[1])); return Math.max(Math.min(G - 0.03, q.y - 2.15), Math.max(...h) - 0.05); }; // floor of an open porch
    const door = DOORS[Math.floor(rand(4) * 6)], shut = !(st && st.m > 3) && rand(5) < 0.37 ? wallC.r + wallC.g + wallC.b < 0.75 && rand(325) < 0.4 ? TRIM : SHUT[Math.floor(rand(6) * 9)] : null, twin = rand(326) < 0.64; // twin: two single garage doors, 18 of 28 two-car garages in East Hampton CT
    // raised ranch: the lower floor stands halfway in the ground, so the eaves are 3.9 to 5.2 m above the ground in front (14 of 14 in East Hampton CT; ordinary ranches 2.2 to 3.3 m)
    const fr = low(front) - G, raised = !o.warm && fr >= 3.25 && fr < 4.75 && low(front) - (front.f0 + front.f1) / 2 >= 3.75;
    // --- garage: where the driveway ends. gm = middle of its door along the wall, gw = half its width
    let garage = null, gm = 0, gw = 1.3;
    const drv = (w, m, d) => o.paved(w.a[0] + w.ux * m + w.nx * d, w.a[1] + w.uz * m + w.nz * d), run = w => { // longest stretch of a wall with 5 m of driveway in front: [length, middle]
      const N = Math.floor(w.l / 1.2); let best = [0, 0], s = -1;
      for (let i = 0; i <= N; i++) { const t = (i + 0.5) / N * w.l, on = i < N && drv(w, t, 5) && (drv(w, t, 1.6) || drv(w, t, 3.9)); if (on && s < 0) s = i; if (!on && s >= 0) { const l = (i - s) / N * w.l; if (l > best[0]) best = [l, (i + s) / 2 / N * w.l]; s = -1; } }
      return best;
    };
    if (A > 95 && rand(7) < (o.paved ? 0.97 : 0.6)) { // 70 of 116 houses in East Hampton CT have a garage in the house (51 beside it, 19 in the basement); with a garage-sized building 4 to 24 m away only 6 of 25 do
      let bs = 0, wing = false;
      for (const w of walls) {
        if (w.l < (w === front ? 6 : 3.1) || w.top - Math.max(w.f0, w.f1) < 2) continue; const f = face(w), [l, m] = o.paved ? f > -0.7 ? run(w) : [0, 0] : f > 0.5 && (w !== front || w.l > 9) ? [5, (rand(316) < 0.5 ? 0.24 : 0.76) * w.l] : [0, 0]; // the back wall never faces the drive
        const side = w.big > 26 && w.big < 80 && w.big < mA * 0.8 && w.top - G < 4; // a low side wing at the drive is most likely the garage
        const s = l < 2.3 ? 0 : Math.min(l, 6) + f * 2 + (w === front ? 0 : 1) + (side ? 2 : 0); if (s > bs) { bs = s; garage = w; wing = side; gw = l > 4.4 && w.l > (w === front ? 8.6 : 6) ? 2.45 : 1.25; gm = Math.max(gw + 0.3, Math.min(w.l - gw - 0.3, m)); }
      }
      if (o.detached && !wing && !raised && rand(332) > 0.25) garage = null;
    }
    if (o.drawn) { // where a drawn driveway should end: at the garage, else beside the house, on the side where the photo shows more pavement
      const m = [-1.9, front.l + 1.9], n = m.map(x => o.paved ? [3.5, 1, -1.5].filter(d => drv(front, x, d)).length : 0), k = n[0] === n[1] ? +(rand(315) < 0.5) : +(n[1] > n[0]), p = garage ? at(garage, gm, 0, 0.1) : at(front, m[k], 0, -3), e = garage ? at(garage, gm, 0, 4.5) : at(front, m[k], 0, 3);
      o.drive = [p[0], p[2], garage && gw > 2 ? 5.2 : 3, e[0], e[2]];
    }
    // --- chimney: near the ridge, or up an outside wall (a gable end where there is one)
    const chim = rand(9) < o.chim[0] && main.R && main.R.rise > 0.5, clad = st && st.m < 3 && rand(308) < o.chim[2], fieldstone = !brick && rand(319) < 0.07, chK = fieldstone ? K.STONE : K.BRICK, chC = fieldstone ? FIELD : brick ? wallC : BRICK; /* boxed in siding, brick, or stone */ let cw = null, cm = 0;
    if (chim && rand(312) < o.chim[1]) {
      const s = w => (w.r > 0.5 ? 2 : 0) - face(w) + rand(313) * (w.ux > 0 ? 0.6 : -0.6); for (const w of walls) if (w !== front && w !== garage && w.big === mA && w.l > 4.5 && (!cw || s(w) > s(cw))) cw = w;
      if (cw) cm = cw.r > 0.5 ? cw.rm + (rand(314) < 0.5 ? 0 : (rand(10) - 0.5) * 2.6) : cw.l * (0.3 + 0.4 * rand(10));
    }
    let gap = null; // where the front steps leave a porch
    // which wall stands behind each open porch: [wall, from, to]. The front door goes there if it can, every other porch gets a door of its own
    const behind = porches.map(q => { const o = q.base || q.p; let r = null; for (const w of walls) { let a = -1, b = -1; for (let t = 0.3; t < w.l; t += 0.3) { const c = at(w, t, 0, 0.4); if (inside(o, c[0], c[2])) { if (a < 0) a = t; b = t; } } const l = a < 0 ? 0 : b - a + (w === front ? 2 : 0); if (l > 1.2 && (!r || l > r[3])) r = [w, a, b, l]; } return r; });
    const mine = behind.filter(r => r && r[0] === front).sort((a, b) => b[3] - a[3])[0];
    for (const w of [...walls, ...uppers]) {
      if (w.l < (w.base ? 1.7 : 2.2) && w !== front) continue;
      const isF = w === front, street = isF || (w.base && face(w) > 0.6), room = low(w) - G, gd = m => w.f0 + (w.f1 - w.f0) * m / w.l - 0.1, roof = (m, e = 0.55) => w.top + Math.min(w.rise(m - e), w.rise(m + e)); // gd: ground at a point along the wall
      let g0 = 0, g1 = 0, gTop = -1e9; if (w === garage) { const g = Math.max(gd(gm - gw), gd(gm + gw)) + 0.05; g0 = gm - gw; g1 = gm + gw; gTop = g + Math.min(2.25, roof(gm, gw) - g - 0.2); if (gw > 2 && twin) for (const m of [gm - 1.28, gm + 1.28]) panel(w, m, 1.17, g, gTop, TRIM, K.GARAGE); else panel(w, gm, gw, g, gTop, TRIM, K.GARAGE); }
      // window rows: [sill, head] above the floor
      const hd = room - 0.45, rows = room > 7.3 && !raised ? [[0.95, 2.3], [3.7, 5.05], [Math.min(7.8, hd) - 1.3, Math.min(7.8, hd)]] : room >= (raised ? 4.75 : 4.6) ? [[0.95, 2.3], [Math.min(5.1, hd) - 1.3, Math.min(5.1, hd)]]
        : raised && room >= 3.2 ? [[hd - 3.15, hd - 2.35], [hd - 1.2, hd]] /* low windows downstairs */ : (h => [[Math.min(0.95, h - 1.1), h]])(Math.min(room > 3.4 ? 2.6 : 2.3, room - 0.32));
      const pair = street && w.l > 7.5 && rand(321) < 0.42, strict = street && !raised && (room > 4.6 || main.part.s > 0.6), spread = (s, e) => { // the front: a window every 2.4 m, or pairs of windows every 3.4 m, in an odd number so that the door sits in the middle. Ranches are less strict, and other sides have fewer
        const L = e - s; let k = L < 1.7 ? 0 : Math.max(1, street ? Math.round(L / (pair ? 3.4 : strict ? 2.4 : 3)) : Math.floor(L / 3.1)); if (strict && k > 1 && k % 2 === 0) k += L / (k + 1) > (pair ? 2.9 : 2.05) ? 1 : -1;
        return Array.from({ length: k }, (_, i) => s + (i + 0.5) / k * L);
      };
      const up = spread(0, w.l), dn = g1 ? [...spread(0, g0 - 0.25), ...spread(g1 + 0.25, w.l)] : up; let dm = -1; // columns of windows upstairs and downstairs; dm = the front door's
      let s0 = 0, s1 = w.l; if (isF) { if (g1) [s0, s1] = g0 > w.l - g1 ? [0, g0 - 0.25] : [g1 + 0.25, w.l]; const s = s0, e = s1, c = (s + e) / 2, D = dn.filter(m => m > s && m < e), free = D.every(m => Math.abs(m - c) > (pair ? 1.85 : raised ? 1.65 : 1.45)); dm = free && (D.length < 4 || strict || rand(331) < 0.5) ? c : D.reduce((p, m) => p < 0 || Math.abs(m - c + 0.01) < Math.abs(p - c + 0.01) ? m : p, -1); if (dm < 0) dm = c; if (mine && mine[2] > s + 0.8 && mine[1] < e - 0.8) dm = Math.max(s + 0.8, Math.min(e - 0.8, (mine[1] + mine[2]) / 2)); }
      let sd = -9, sTop = 0; if (!isF) behind.forEach((r, i) => { if (!r || r[0] !== w) return; sd = (r[1] + r[2]) / 2; const y = deckY(porches[i]); sTop = y + 2.03; panel(w, sd, 0.46, y + 0.02, sTop, door, K.DOOR, 0.06); });
      const win = (m, y0, y1, hw = 0.5, sh = true, two = false) => { // one window, kept clear of ground, roof, garage door and chimney
        y0 = Math.max(y0, gd(m) + 0.45, w.base ? Math.max(w.base(m - hw), w.base(m), w.base(m + hw)) + 0.3 : -1e9); y1 = Math.min(y1, roof(m, hw) - 0.22); if (y1 - y0 < (w.base ? 0.7 : 0.42) || m < hw + 0.15 || m > w.l - hw - 0.15 || (w === cw && Math.abs(m - cm) < hw + 0.95) || (m > g0 - hw && m < g1 + hw && y0 < gTop + 0.2) || (Math.abs(m - sd) < hw + 0.6 && y0 < sTop + 0.15)) return false;
        if (two) for (const e of [-hw / 2, hw / 2]) panel(w, m + e, hw / 2 - 0.02, y0, y1, GLASS, K.WIN); else panel(w, m, hw, y0, y1, GLASS, K.WIN); if (shut && street && sh && y1 - y0 > 0.95) for (const sd of [-1, 1]) panel(w, m + sd * (hw + 0.24), 0.19, y0, y1, shut, 0, 0.045); return true;
      };
      let dTop = -1e9; if (isF) { // front door with steps and a small roof
        // a porch in front of the door: measured by the laser (pd = its depth), or a wide one that 20 of 100 street photos in East Hampton CT show
        let pd = 0; for (; pd < 5; pd += 0.2) { const c = at(w, dm, 0, pd + 0.1); if (!porches.some(q => inside(q.base || q.p, c[0], c[2]))) break; }
        const L = s1 - s0, D = 1.9 + 0.5 * rand(328), yi = Math.min(G + 3.2, roof(s0 + 0.3, 0.25) - 0.12, roof(s1 - 0.3, 0.25) - 0.12), free = d => [0.1, 0.5, 0.9].every(t => { const c = at(w, s0 + L * t, 0, d); return !parts.some(q => inside(q.base || q.p, c[0], c[2])); });
        const wide = pd < 0.3 && L > 5 && yi > G + 2.35 && rand(322) < (w.r > 0.5 ? 0.5 : raised ? 0 : room >= 4.6 ? 0.25 : main.part.s > 0.62 ? 0.29 : 0.1) && free(0.9) && free(D);
        const d0 = pd > 0.3 ? pd : wide ? D : 1.25, e = at(w, dm, 0, d0 + 0.2), g = o.h(e[0], e[2]), ang = Math.atan2(-w.uz, w.ux), s = Math.max(g + 0.04, G - g > 1.75 ? g + 0.08 : G), drop = s - g, k = Math.max(1, Math.round(drop / 0.18)); // more than ten steps up: the door is downstairs
        dTop = Math.min(s + 2.13, roof(dm, 0.6) - 0.06); panel(w, dm, 0.58, s + 0.02, dTop, door, K.DOOR, 0.06);
        const box = (y0, y1, a, c, hw, cl, side = 0) => { const p = at(w, dm + side, 0, (a + c) / 2); B.box(p[0], p[2], hw * 2, c - a, y0, y1, cl, ang); };
        if (d0 === 1.25) box(gmin, s, 0, 1.25, 0.95, PORCH); for (let i = 1; i < k; i++) box(gmin, s - drop * i / k, d0 + 0.28 * (i - 1), d0 + 0.28 * i, 0.75, i % 2 ? STEP : PORCH);
        if (k > 3) { const b = d0 - 0.03, x = b + 0.28 * (k - 1), y = s - drop * (k - 1) / k, rail = rand(317) < 0.5 ? IRON : TRIM; for (const sd of [-0.72, 0.72]) { const r = (a, ya, c, yc) => B.quad(at(w, dm + sd, ya, a), at(w, dm + sd, yc, c), at(w, dm + sd, yc + 0.07, c), at(w, dm + sd, ya + 0.07, a), rail); box(s, s + 0.9, b - 0.05, b, 0.025, rail, sd); box(y - 0.2, y + 0.9, x - 0.05, x, 0.025, rail, sd); if (d0 === 1.25) r(0, s + 0.86, b, s + 0.86); r(b, s + 0.86, x, y + 0.86); } } // hand rails
        gap = at(w, dm, 0, d0); gap = [gap[0], gap[2]];
        if (wide) {
          const a = s0 + 0.05, c = s1 - 0.05, q = (m, d, y) => at(w, m, y, d), lo = [a - 0.2, c + 0.2], X = D + 0.28, xz = (m, d) => { const v = at(w, m, 0, d); return [v[0], v[2]]; };
          const up = w.r < 0.5 && w.R && yi < G + 3 ? 0.8 : 0, yT = up ? w.top + Math.max(...[0.1, 0.5, 0.9].map(t => w.R.y(...xz(s0 + L * t, -up)))) + 0.04 : yi, yo = Math.max(G + 2.12, yT - (D + up) * 0.28), y = d => yT + (yo - yT) * (d + up) / (X + up); // under low eaves the porch roof starts a little way up the main roof
          platform([xz(a, 0), xz(c, 0), xz(c, D), xz(a, D)], G - 0.03, PORCH, TRIM, (x, z) => y((x - w.a[0]) * w.nx + (z - w.a[1]) * w.nz) - 0.14, G - g > 0.35 || rand(329) < 0.5, gap);
          B.quad(q(lo[0], -up, yT), q(lo[1], -up, yT), q(lo[1], X, yo), q(lo[0], X, yo), rc, K.SHINGLE); B.quad(q(lo[0], X, yo - 0.2), q(lo[1], X, yo - 0.2), q(lo[1], X, yo), q(lo[0], X, yo), TRIM); B.quad(q(lo[0], 0, y(0) - 0.2), q(lo[1], 0, y(0) - 0.2), q(lo[1], X, yo - 0.2), q(lo[0], X, yo - 0.2), GUTTER);
          for (const m of lo) B.quad(q(m, -up, yT - 0.2), q(m, X, yo - 0.2), q(m, X, yo), q(m, -up, yT), TRIM);
        } else if (d0 === 1.25 && rand(8) < 0.7 && roof(dm, 1.2) - s > (w.r > 0.5 ? 2.75 : 2.95)) { box(s + 2.38, s + 2.52, 0, 1.35, 1.15, rc); for (const sd of [-0.95, 0.95]) box(s, s + 2.4, 1.13, 1.25, 0.06, TRIM, sd); }
      }
      const hw = pair ? 0.88 : 0.48, big = isF && (room < 3.7 || raised) && rand(327) < 0.5 ? dn.filter(m => Math.abs(m - dm) > 1.7).sort((x, y) => Math.abs(x - dm) - Math.abs(y - dm))[0] : null; // big: the living room window of a one-storey house
      rows.forEach(([a, c], f) => { for (const m of f ? up : dn) if (!(isF && Math.abs(m - dm) < 0.7 + hw && G + a < dTop + 0.3)) { if (m === big && f === rows.length - 1 && win(m, G + c - 1.45, G + c, 1.15, false)) continue; win(m, G + a, G + c, hw, true, pair); } });
      // walls that go down a storey below the floor on a slope: windows there too
      for (const [i, m] of dn.entries()) { const gap = G - gd(m); if (gap > 1.15 && !(isF && Math.abs(m - dm) < 1.6)) { if (gap > 1.8) win(m, G - 1.55, G - 0.4, 0.55, false); else if (i % 2 === 0) win(m, G - 0.75, G - 0.32, 0.4, false); } }
      // upstairs and attic windows in the gable: as many as fit under the rafters
      if (w.r > 0.9 && w.l > 3) {
        let y = G + rows[rows.length - 1][1] + 1, any = false;
        for (let t = 0; t < 2; t++, y += 2.6) {
          const fits = m => m > 0.8 && m < w.l - 0.8 && roof(m) - 0.22 >= y + 1.2; let a = w.rm, b = w.rm; if (!fits(a)) { if (roof(w.rm, 0.35) - 0.22 >= y + 0.7) any = win(w.rm, y, y + 0.9, 0.36, false) || any; break; }
          while (fits(a - 0.2)) a -= 0.2; while (fits(b + 0.2)) b += 0.2; const c = Math.abs(a + b - 2 * w.rm) < 1 ? w.rm : (a + b) / 2, d = Math.min((b - a) / 2, 4.8); // from a to b a window fits under the rafters
          for (const e of d > 4.2 ? [-d, -d / 3, d / 3, d] : d > 2.7 ? [-Math.min(d, 3.3), 0, Math.min(d, 3.3)] : d > 0.85 ? [-Math.min(d, 1.6), Math.min(d, 1.6)] : [0]) any = win(c + e, y, y + 1.3, 0.5, false) || any;
        }
        if (!any && w.r > 1.1 && w !== cw && !(w.base && w.base(w.rm) > w.top + w.r - 1.3)) panel(w, w.rm, 0.24, w.top + w.r - 1.05, w.top + w.r - 0.6, TRIM, 0, 0.04); // attic vent
      } else if (w.l > 2.2 && Math.max(w.rise(0.6), w.rise(w.l - 0.6)) > 2) { // a wall under a single slope: windows where it is tall enough
        let y = G + rows[rows.length - 1][1] + 1; for (let t = 0; t < 2; t++, y += 2.6) for (const m of up) if (roof(m) - 0.22 >= y + 1) win(m, y, y + 1.3);
      }
    }
    porches.forEach((q, i) => { const p = q.base || q.p, R = P[parts.indexOf(q)].R, y = deckY(q), r = behind[i]; let g = gap; if (r && r !== mine) { // steps down from a side porch: opposite its door
      const w = r[0]; let d = 0.4; for (; d < 6; d += 0.1) { const c = at(w, (r[1] + r[2]) / 2, 0, d + 0.1); if (!inside(p, c[0], c[2])) break; } const c = at(w, (r[1] + r[2]) / 2, 0, d + 0.05), e = at(w, (r[1] + r[2]) / 2, 0, d + 0.5), drop = y - o.h(e[0], e[2]), k = Math.round(drop / 0.18); g = k < 12 ? [c[0], c[2]] : null;
      if (g) for (let i = 1; i < k; i++) { const c = at(w, (r[1] + r[2]) / 2, 0, d + 0.28 * (i - 0.5)); B.box(c[0], c[2], 1.3, 0.28, gmin, y - drop * i / k, i % 2 ? STEP : PORCH, Math.atan2(-w.uz, w.ux)); }
    } platform(p, y, PORCH, TRIM, (x, z) => q.y + (R ? R.y(x, z) : 0) - 0.08, y - Math.min(...p.map(c => foot(c[0], c[1]))) > 0.35 || rand(329) < 0.5, g); });
    for (const [i, d] of (o.decks || []).entries()) { const c = WOOD[Math.floor(rand(340 + i) * 5)]; platform(d.p, d.y, c, c, null, d.y - Math.min(...d.p.map(q => o.h(q[0], q[1]))) > 0.6, null); }
    // --- dormers: small windows that stick out of a steep roof (4 of 14 Capes in East Hampton CT)
    if (front.big === mA && main.R && main.part.t === 'gable' && main.part.s > 0.62 && main.R.rise > 2.4 && front.l > 7 && !raised && fr < 3.7 && Math.abs(Math.cos(main.part.a) * front.ux + Math.sin(main.part.a) * front.uz) > 0.95 && rand(323) < 0.34) {
      const s = main.part.s, d1 = 0.6 / s, hw = 0.66, dq = (m, y, d) => at(front, m, y, -d), yR = (m, d) => { const c = dq(m, 0, d); return main.top + main.R.y(c[0], c[2]); };
      for (const t of front.l > 9.5 && rand(324) < 0.45 ? [0.18, 0.5, 0.82] : [0.25, 0.75]) {
        const m = front.l * t, y0 = yR(m, d1), y1 = y0 + 1.25, yp = y1 + 0.5, d2 = d1 + 1.25 / s, d3 = d1 + 1.75 / s; if (yR(m, d3) < yp - 0.1 || (cw === front && Math.abs(cm - m) < 1.5)) continue;
        B.quad(dq(m - hw, y0, d1), dq(m + hw, y0, d1), dq(m + hw, y1, d1), dq(m - hw, y1, d1), wallC, wk, 3); B.tri(dq(m - hw, y1, d1), dq(m + hw, y1, d1), dq(m, yp, d1), wallC, wk, 3, 0, 3, 0, 3, 0); panel(front, m, 0.46, y0 + 0.14, y1 + 0.02, GLASS, K.WIN, 0.03 - d1);
        for (const e of [-1, 1]) { B.tri(dq(m + e * hw, y0, d1), dq(m + e * hw, y1, d1), dq(m + e * hw, y1, d2), wallC, wk, 3, 0, 3, 0, 3, 0); B.quad(dq(m + e * (hw + 0.14), y1 - 0.1, d1 - 0.16), dq(m, yp + 0.01, d1 - 0.16), dq(m, yp + 0.01, d3), dq(m + e * (hw + 0.14), y1 - 0.1, d2 - 0.1 / s), rc, K.SHINGLE); B.quad(dq(m + e * (hw + 0.14), y1 - 0.24, d1 - 0.16), dq(m, yp - 0.13, d1 - 0.16), dq(m, yp + 0.01, d1 - 0.16), dq(m + e * (hw + 0.14), y1 - 0.1, d1 - 0.16), TRIM); }
      }
    }
    if (cw) {
      const ang = Math.atan2(-cw.uz, cw.ux), i = at(cw, cm, 0, -3), y = cw.r > 0.5 ? cw.top + cw.r + 0.7 : main.top + main.R.y(i[0], i[2]) + 0.7, bx = (hw, d, y0, y1, c, k) => { const p = at(cw, cm, 0, d / 2 - 0.02); B.box(p[0], p[2], hw * 2, d, y0, y1, c, ang, k, 3); }, p = at(cw, cm, 0, 0.3);
      if (clad) { bx(0.72, 0.62, gmin, y, wallC, wk); bx(0.77, 0.67, y, y + 0.07, METAL, 0); B.tube(p[0], p[2], 0.13, 0.13, y, y + 0.4, METAL, 6); }
      else { const yS = Math.min(G + 2.3, cw.top - 0.3); bx(0.65, 0.6, gmin, yS, chC, chK); bx(0.42, 0.5, yS, y, chC, chK); bx(0.48, 0.56, y, y + 0.12, CONC, 0); }
    }
    if (main.R && main.R.rise > 0.5) {
      const [e0, e1] = main.R.ridge, on = t => [e0[0] + (e1[0] - e0[0]) * t, e0[1] + (e1[1] - e0[1]) * t], pp = main.part.base || main.part.p, spot = (k, y) => { for (const t of [k, 0.5, 0.35, 0.65, 0.2, 0.8]) { const p = on(t); if (inside(pp, ...p)) return p; } return null; };
      const c = chim && !cw ? spot(0.22 + rand(10) * 0.56) : null; if (c) { const ang = -main.part.a, s = (rand(318) - 0.5) * 2, x = c[0] - Math.sin(main.part.a) * s, z = c[1] + Math.cos(main.part.a) * s, y = main.top + main.R.rise; B.box(x, z, 0.85, 0.65, main.top, y + 0.7, clad ? wallC : chC, ang, clad ? wk : chK, 3); B.box(x, z, 0.98, 0.78, y + 0.7, y + 0.82, CONC, ang); }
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

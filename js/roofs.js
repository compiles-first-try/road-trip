// Roof shapes from a short recipe. One part of a building = { p: outline [[x,z]..], t: 'gable'|'hip'|'flat', a: ridge direction (rad), o: how far the ridge sits off the middle (m), s: slope (rise over run), cut: [edge numbers inside the house] }
export function area(p) { let s = 0; for (let i = 0, j = p.length - 1; i < p.length; j = i++) s += (p[j][0] + p[i][0]) * (p[j][1] - p[i][1]); return Math.abs(s / 2); }
const signed = p => { let s = 0; for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; s += p[i][0] * q[1] - q[0] * p[i][1]; } return s / 2; };
// smallest rectangle around an outline: centre, long side l and its direction a, short side w
export function boxOf(p) {
  let best = null;
  for (let i = 0; i < p.length; i++) {
    const q = p[(i + 1) % p.length], a = Math.atan2(q[1] - p[i][1], q[0] - p[i][0]), c = Math.cos(a), s = Math.sin(a); if (Math.hypot(q[0] - p[i][0], q[1] - p[i][1]) < .3) continue;
    let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9; for (const [x, z] of p) { const u = x * c + z * s, v = -x * s + z * c; if (u < u0) u0 = u; if (u > u1) u1 = u; if (v < v0) v0 = v; if (v > v1) v1 = v; }
    const l = u1 - u0, w = v1 - v0; if (!best || l * w < best.k) { const u = (u0 + u1) / 2, v = (v0 + v1) / 2; best = { k: l * w, x: u * c - v * s, z: u * s + v * c, l: Math.max(l, w), w: Math.min(l, w), a: l >= w ? a : a + Math.PI / 2 }; }
  }
  return best || { k: 0, x: p[0][0], z: p[0][1], l: 1, w: 1, a: 0 };
}
// rise(x,z) above the lowest eave, out(x,z) the same but going on below it past the walls, the crease lines [nx, nz, d] where the roof bends, and its highest line
export function roofOf(p, r) {
  const c = Math.cos(r.a), s = Math.sin(r.a); let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
  for (const [x, z] of r.base || p) { const u = x * c + z * s, v = -x * s + z * c; if (u < u0) u0 = u; if (u > u1) u1 = u; if (v < v0) v0 = v; if (v > v1) v1 = v; }
  const L = u1 - u0, W = v1 - v0, uc = (u0 + u1) / 2, vc = (v0 + v1) / 2, o = r.o || 0, at = (u, v) => [(uc + u) * c - (vc + v) * s, (uc + u) * s + (vc + v) * c];
  if (r.t === 'hip') { const h = (L - W) / 2, D = []; for (const e of [1, -1]) for (const f of [1, -1]) D.push([c * e - -s * f, s * e - c * f, uc * e - vc * f + h]); return { W, L, rise: r.s * W / 2, y: (x, z) => r.s * Math.max(0, Math.min(W / 2 - Math.abs(-x * s + z * c - vc), L / 2 - Math.abs(x * c + z * s - uc))), out: (x, z) => r.s * Math.min(W / 2 - Math.abs(-x * s + z * c - vc), L / 2 - Math.abs(x * c + z * s - uc)), lines: [[-s, c, vc], ...D], ridge: [at(-Math.max(0, h), 0), at(Math.max(0, h), 0)] }; }
  const R = { W, L, rise: r.s * (W / 2 + Math.abs(o)), y: (x, z) => r.s * Math.max(0, W / 2 + Math.abs(o) - Math.abs(-x * s + z * c - vc - o)), out: (x, z) => r.s * (W / 2 + Math.abs(o) - Math.abs(-x * s + z * c - vc - o)), lines: [[-s, c, vc + o]], ridge: [at(-L / 2, o), at(L / 2, o)] };
  if (r.hip) { // the hipped end of the gable r.hip: the two long slopes of that gable cut this one off at the sides
    const g = r.hip, M = roofOf(g.p, g), dy = g.y - r.y, own = R.y, out = R.out, e = r.s * (o > 0 ? -1 : 1), [mx, mz, md] = M.lines[0];
    R.y = (x, z) => Math.max(0, Math.min(own(x, z), M.out(x, z) + dy)); R.out = (x, z) => Math.min(out(x, z), M.out(x, z) + dy);
    for (const m of [g.s, -g.s]) { const nx = e * s + m * mx, nz = -e * c + m * mz, l = Math.hypot(nx, nz); R.lines.push([nx / l, nz / l, (M.rise + dy + m * md - R.rise - e * (vc + o)) / l]); }
  }
  return R;
}
// outline with a point added wherever an edge crosses a crease; each point: [x, z, rise, number of the edge it starts]
export function creased(p, R) {
  const out = [];
  for (let i = 0; i < p.length; i++) {
    const a = p[i], b = p[(i + 1) % p.length], ya = R.y(...a), yb = R.y(...b), T = []; out.push([a[0], a[1], ya, i]);
    for (const [nx, nz, d] of R.lines) { const da = a[0] * nx + a[1] * nz - d, db = b[0] * nx + b[1] * nz - d; if (da * db < -1e-6) { const t = da / (da - db), x = a[0] + (b[0] - a[0]) * t, z = a[1] + (b[1] - a[1]) * t; if (t > .004 && t < .996 && Math.abs(R.y(x, z) - ya - (yb - ya) * t) > .02) T.push([t, x, z]); } }
    T.sort((m, n) => m[0] - n[0]); for (const [, x, z] of T) out.push([x, z, R.y(x, z), i]);
  }
  return out;
}
// cut flat triangles along the creases so that every piece is one plane
export function pieces(tris, lines) {
  let P = tris;
  for (const [nx, nz, d] of lines) { const N = []; for (const q of P) for (const sg of [1, -1]) { const o = []; for (let i = 0; i < q.length; i++) { const a = q[i], b = q[(i + 1) % q.length], da = (a[0] * nx + a[1] * nz - d) * sg, db = (b[0] * nx + b[1] * nz - d) * sg; if (da >= 0) o.push(a); if ((da > 0 && db < 0) || (da < 0 && db > 0)) { const t = da / (da - db); o.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); } } if (o.length > 2 && area(o) > .002) N.push(o); } P = N; }
  return P;
}
// cut an outline in two along the line of one of its edges, at an inside corner
function splitAt(p, i, d) {
  const n = p.length, V = p[i]; let best = null;
  for (let k = 0; k < n; k++) { const j = (k + 1) % n; if (k === i || j === i) continue; const A = p[k], B = p[j], ex = B[0] - A[0], ez = B[1] - A[1], den = d[0] * ez - d[1] * ex; if (Math.abs(den) < 1e-9) continue; const t = ((A[0] - V[0]) * ez - (A[1] - V[1]) * ex) / den, u = ((A[0] - V[0]) * d[1] - (A[1] - V[1]) * d[0]) / den; if (t > .5 && u >= -1e-6 && u <= 1 + 1e-6 && (!best || t < best.t)) best = { t, k, j }; }
  if (!best) return null; const X = [V[0] + d[0] * best.t, V[1] + d[1] * best.t], walk = (a, b) => { const o = []; for (let k = a; ; k = (k + 1) % n) { o.push(p[k]); if (k === b) return o; } }, tidy = (q, back) => q.filter((v, k) => { const w = q[(k + 1) % q.length]; return Math.hypot(v[0] - w[0], v[1] - w[1]) > .05; });
  return [tidy([...walk(i, best.k), X]), tidy([...walk(best.j, i), X])];
}
// a likely roof when nobody measured one: a gable along the long side, one per wing of an L or T shaped house
export function guessRoof(p, slope, hip = false, depth = 2) {
  const cut = (q, d) => {
    const b = boxOf(q), A = area(q); if (!d || q.length < 5 || A / b.k > .86) return [q];
    const sg = Math.sign(signed(q)), n = q.length; let best = null;
    for (let i = 0; i < n; i++) {
      const a = q[(i + n - 1) % n], v = q[i], c = q[(i + 1) % n], d1 = [v[0] - a[0], v[1] - a[1]], d2 = [c[0] - v[0], c[1] - v[1]], l1 = Math.hypot(...d1), l2 = Math.hypot(...d2); if (l1 < .8 || l2 < .8 || sg * (d1[0] * d2[1] - d1[1] * d2[0]) / (l1 * l2) > -.35) continue;
      for (const e of [[d1[0] / l1, d1[1] / l1], [-d2[0] / l2, -d2[1] / l2]]) { const g = splitAt(q, i, e); if (!g || g.some(x => x.length < 3 || area(x) < 14 || boxOf(x).w < 2.6)) continue; const k = (g[0].length && area(g[0]) / boxOf(g[0]).k * area(g[0]) + area(g[1]) / boxOf(g[1]).k * area(g[1])) / A + Math.max(area(g[0]), area(g[1])) / A * .12; if (!best || k > best.k) best = { k, g }; }
    }
    return best && best.k > A / b.k + .1 ? best.g.flatMap(x => cut(x, d - 1)) : [q];
  };
  const roof = (q, one) => { const b = boxOf(q); return { p: q, t: hip && one && b.l > b.w * 1.08 ? 'hip' : 'gable', a: b.a, o: 0, s: Math.min(slope, 3.6 / (b.w / 2)), b }; }, out = cut(p, depth).map((q, i, all) => roof(q, all.length === 1)).sort((x, y) => area(y.p) - area(x.p));
  // two ridges side by side make an M with a valley where the wings meet, which hardly any house has: turn the smaller wing's gable to the front, or put one roof over both when they are too wide for that
  for (let i = 1; i < out.length; i++) for (let j = 0; j < i; j++) {
    const s = seam(out[i].p, out[j].p), along = r => Math.abs(Math.cos(r.a) * s[0] + Math.sin(r.a) * s[1]) > .8; if (!s || !along(out[i]) || !along(out[j])) continue;
    const w = out[i], span = w.b.l; if (span > 11 && out.length === 2) return [roof(p, true)];
    w.a += Math.PI / 2; w.s = Math.min(slope, out[j].s * out[j].b.w / span, 7.2 / span); break;
  }
  return out;
}
// direction of the line where two wings touch, or null
function seam(p, o) {
  for (let k = 0; k < p.length; k++) {
    const a = p[k], b = p[(k + 1) % p.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l < 1) continue; const ux = (b[0] - a[0]) / l, uz = (b[1] - a[1]) / l;
    for (let m = 0; m < o.length; m++) { const t = [o[m], o[(m + 1) % o.length]].map(c => [(c[0] - a[0]) * ux + (c[1] - a[1]) * uz, Math.abs((c[0] - a[0]) * uz - (c[1] - a[1]) * ux)]); if (t[0][1] < .15 && t[1][1] < .15 && Math.min(l, Math.max(t[0][0], t[1][0])) - Math.max(0, Math.min(t[0][0], t[1][0])) > .5 * Math.min(l, Math.abs(t[0][0] - t[1][0]))) return [ux, uz]; }
  }
  return null;
}
// a low, shallow wing against one side of a house is a porch more often than a room: 62 of 116 houses in East Hampton CT have an open one, 32 one with windows. q.open = posts and a railing instead of walls
export function openPorches(parts, h, rand) {
  if (parts.length < 2) return; const A = parts.map(q => area(q.p)), big = A.indexOf(Math.max(...A));
  parts.forEach((q, i) => {
    if (i === big || A[i] > 42 || A[i] > A[big] * .45 || q.t === 'hip' || boxOf(q.p).w > 3.6 || rand(330 + i) > .62) return;
    const g = Math.max(...q.p.map(p => h(p[0], p[1]))), t = parts.map((o, j) => j !== i ? touch(q.p, o.p) : 0), k = t.indexOf(Math.max(...t)); q.open = t[k] > 1.2 && t[k] > boxOf(q.p).l * .6 - (t.filter(x => x > .5).length < 2) * 9 && q.y - g < 3.7 && q.y < parts[k].y + .6; // beside one wing, or all along the longest of several
  });
}
// metres of shared edge between two wings
function touch(p, o) {
  let hit = 0;
  for (let k = 0; k < p.length; k++) {
    const a = p[k], b = p[(k + 1) % p.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l < .3) continue; const ux = (b[0] - a[0]) / l, uz = (b[1] - a[1]) / l;
    for (let m = 0; m < o.length; m++) { const [s, t] = [o[m], o[(m + 1) % o.length]].map(c => [(c[0] - a[0]) * ux + (c[1] - a[1]) * uz, Math.abs((c[0] - a[0]) * uz - (c[1] - a[1]) * ux)]); if (s[1] < .15 && t[1] < .15) hit += Math.max(0, Math.min(l, Math.max(s[0], t[0])) - Math.max(0, Math.min(s[0], t[0]))); }
  }
  return hit;
}
// is a point inside an outline, or less than 20 cm outside it?
function covers(p, x, z) {
  let r = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [ax, az] = p[j], dx = p[i][0] - ax, dz = p[i][1] - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1e-9))); if ((x - ax - dx * t) ** 2 + (z - az - dz * t) ** 2 < .04) return true;
    if ((p[i][1] > z) !== (az > z) && x < dx * (z - az) / dz + ax) r = !r;
  }
  return r;
}
// wings share inner edges: mark them (no windows, eaves or corner boards there) and push a smaller wing's ridge into the bigger one
export function joinParts(parts) {
  if (parts.length < 2) return parts; const A = parts.map(q => area(q.p));
  parts.forEach((q, i) => {
    q.cut = []; const n = q.p.length, base = q.p, push = new Map();
    for (let k = 0; k < n; k++) {
      const a = base[k], b = base[(k + 1) % n], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l < .3) continue; const ux = (b[0] - a[0]) / l, uz = (b[1] - a[1]) / l;
      for (let j = 0; j < parts.length; j++) {
        if (j === i || parts[j].open) continue; const o = parts[j].base || parts[j].p; let hit = 0; // the wall behind an open porch is a normal outside wall
        for (let m = 0; m < o.length; m++) { const c = o[m], d = o[(m + 1) % o.length], oc = Math.abs((c[0] - a[0]) * uz - (c[1] - a[1]) * ux), od = Math.abs((d[0] - a[0]) * uz - (d[1] - a[1]) * ux); if (oc > .15 || od > .15) continue; const t0 = (c[0] - a[0]) * ux + (c[1] - a[1]) * uz, t1 = (d[0] - a[0]) * ux + (d[1] - a[1]) * uz; hit += Math.max(0, Math.min(l, Math.max(t0, t1)) - Math.max(0, Math.min(t0, t1))); }
        if (hit < .5 * l) continue; q.cut.push(k);
        if (A[i] < A[j] && q.t === 'gable' && (q.y || 0) + roofOf(base, q).rise < (parts[j].y || 0) + roofOf(o, parts[j]).rise + 0.3 && Math.abs(Math.cos(q.a) * ux + Math.sin(q.a) * uz) < .35 && parts[j].t !== 'flat' && parts[j].hip !== q && !(parts[j].t === 'gable' && Math.abs(Math.cos(q.a - parts[j].a)) > .9)) { // (two gables end to end just meet)
          const sg = Math.sign(signed(base)), e = Math.max(.1, roofOf(o, parts[j]).W / 2 - .3), nx = uz * sg, nz = -ux * sg, D = [0, .5, 1].map(f => { let t = 0; while (t < e && covers(o, a[0] + ux * l * f + nx * (t + .4), a[1] + uz * l * f + nz * (t + .4))) t += .4; return Math.min(t, e); }); // how far it can go in without coming out of the neighbour's walls
          if (Math.max(...D) > .3) push.set(k, (Math.max(...D) - Math.min(...D) < .1 ? [0, 1] : [0, .5, 1]).map(f => [a[0] + ux * l * f + nx * D[f * 2], a[1] + uz * l * f + nz * D[f * 2]]));
        }
      }
    }
    if (push.size) { q.base = base; const np = []; for (let k = 0; k < n; k++) { const m = push.get(k); np.push(base[k]); if (m) np.push(...m); } const cut = []; let z = 0; for (let k = 0; k < n; k++) { if (push.has(k)) for (let c = push.get(k).length + 1; c--;) cut.push(z++); else { if (q.cut.includes(k)) cut.push(z); z++; } } q.p = np; q.cut = cut; }
  });
  return parts;
}

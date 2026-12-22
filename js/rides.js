// Vehicles that are built from simple shapes instead of a model file: shifter kart, e-bike, motorhome, school bus.
// Every maker returns a Group whose origin is on the road surface, nose towards +z. userData.front = wheels that turn with the steering, userData.lean = part that leans into corners.
import * as THREE from 'three';

const V = (x, y, z) => new THREE.Vector3(x, y, z), UP = V(0, 1, 0);
export class Parts { // collects coloured pieces and merges them into one mesh
  constructor() { this.P = []; this.N = []; this.C = []; }
  add(g0, color, m) {
    const g = g0.index ? g0.toNonIndexed() : g0; if (m) g.applyMatrix4(m); const c = new THREE.Color(color), p = g.attributes.position.array, n = g.attributes.normal.array;
    for (let i = 0; i < p.length; i += 3) { this.P.push(p[i], p[i + 1], p[i + 2]); this.N.push(n[i], n[i + 1], n[i + 2]); this.C.push(c.r, c.g, c.b); } return this;
  }
  box(w, h, d, x, y, z, color, rx = 0, ry = 0, rz = 0) { return this.add(new THREE.BoxGeometry(w, h, d), color, new THREE.Matrix4().compose(V(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), V(1, 1, 1))); }
  ball(r, x, y, z, color, sx = 1, sy = 1, sz = 1) { return this.add(new THREE.SphereGeometry(r, 14, 10), color, new THREE.Matrix4().compose(V(x, y, z), new THREE.Quaternion(), V(sx, sy, sz))); }
  tube(a, b, r, color, r2 = r, seg = 8) { const d = V(b[0] - a[0], b[1] - a[1], b[2] - a[2]), l = d.length(); return this.add(new THREE.CylinderGeometry(r2, r, l, seg), color, new THREE.Matrix4().compose(V((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), new THREE.Quaternion().setFromUnitVectors(UP, d.normalize()), V(1, 1, 1))); }
  wheel(r, w, x, y, z, rim = 0xb9bdc2, tyre = 0x242629) { this.tube([x - w / 2, y, z], [x + w / 2, y, z], r, tyre, r, 20); return this.tube([x - w / 2 - 0.01, y, z], [x + w / 2 + 0.01, y, z], r * 0.55, rim, r * 0.55, 14); }
  prism(pts, w, color, x = 0) { // side profile [z, y] (counter-clockwise seen from +x) pushed out to width w
    const s = new THREE.Shape(pts.map(p => new THREE.Vector2(-p[0], p[1]))), g = new THREE.ExtrudeGeometry(s, { depth: w, bevelEnabled: false }); g.translate(0, 0, -w / 2); g.rotateY(Math.PI / 2); g.translate(x, 0, 0); return this.add(g, color);
  }
  mesh(mat) {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.N, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.C, 3));
    const m = new THREE.Mesh(g, mat || new THREE.MeshLambertMaterial({ vertexColors: true })); m.castShadow = true; return m;
  }
}
function decal(text, w, h, { fg = '#fff', bg = null, font = 'italic 900', size = 0.72 } = {}) {
  const cv = document.createElement('canvas'); cv.height = 128; cv.width = Math.round(128 * w / h); const g = cv.getContext('2d');
  if (bg) { g.fillStyle = bg; g.fillRect(0, 0, cv.width, cv.height); }
  let s = 128 * size; g.font = `${font} ${s}px Nunito, Arial, sans-serif`; while (g.measureText(text).width > cv.width * 0.94 && s > 12) { s -= 3; g.font = `${font} ${s}px Nunito, Arial, sans-serif`; }
  g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, cv.width / 2, 68);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshLambertMaterial({ map: t, transparent: !bg, polygonOffset: true, polygonOffsetFactor: -2 }));
}
const at = (o, x, y, z, ry = 0, rx = 0) => { o.position.set(x, y, z); o.rotation.order = 'YXZ'; o.rotation.y = ry; o.rotation.x = rx; return o; };
function person(p, { hip, chest, head, hands, feet, knees, suit, trim, helmet, visor = 0x1a2230, shoe = 0x222222, skin }) {
  p.tube(hip, chest, 0.17, suit, 0.21, 12); p.ball(0.2, ...chest, suit, 1.15, 0.8, 0.85); p.ball(0.18, ...hip, suit);
  for (const s of [-1, 1]) {
    const sh = [chest[0] + s * 0.23, chest[1] + 0.03, chest[2]], h = [s * hands[0], hands[1], hands[2]], el = [s * (Math.abs(h[0]) + 0.12), (sh[1] + h[1]) / 2 - 0.08, (sh[2] + h[2]) / 2 - 0.03];
    p.tube(sh, el, 0.065, trim, 0.055); p.tube(el, h, 0.055, suit, 0.045); p.ball(0.055, ...h, shoe);
    const hp = [s * 0.1, hip[1], hip[2]], k = [s * knees[0], knees[1], knees[2]], f = [s * feet[0], feet[1], feet[2]];
    p.tube(hp, k, 0.095, suit, 0.075); p.tube(k, f, 0.07, trim, 0.05); p.box(0.1, 0.08, 0.24, f[0], f[1], f[2] + 0.05, shoe);
  }
  p.ball(0.165, ...head, helmet, 1, 1.05, 1.12); if (skin) p.ball(0.13, head[0], head[1] - 0.05, head[2] + 0.07, skin); else p.box(0.24, 0.09, 0.06, head[0], head[1] + 0.02, head[2] + 0.155, visor);
}

// ---------- Phony Kart 125: green and white, floor-level, driver sitting out in the wind ----------
export function makeKart() {
  const g = new THREE.Group(), p = new Parts(), GR = 0x119447, WH = 0xf2f3f0, BK = 0x16181a, SV = 0xb4b9be, GOLD = 0xc9a24a;
  // chassis rails and floor
  for (const s of [-1, 1]) { p.tube([s * 0.3, 0.1, -0.78], [s * 0.32, 0.1, 0.55], 0.018, GR); p.tube([s * 0.32, 0.1, 0.55], [s * 0.16, 0.1, 0.86], 0.018, GR); }
  for (const z of [-0.72, -0.2, 0.3, 0.84]) p.tube([-0.32, 0.1, z], [0.32, 0.1, z], 0.016, GR);
  p.box(0.6, 0.015, 0.95, 0, 0.085, 0.4, 0x8c9196); p.tube([-0.62, 0.14, -0.55], [0.62, 0.14, -0.55], 0.022, SV); // floor tray, rear axle
  // side pods, nose, front panel, rear bumper
  for (const s of [-1, 1]) {
    p.prism([[-0.38, 0.07], [0.42, 0.07], [0.5, 0.13], [0.42, 0.24], [-0.34, 0.3], [-0.4, 0.2]], 0.2, WH, s * 0.53);
    p.box(0.206, 0.03, 0.8, s * 0.53, 0.095, 0.03, GR);
  }
  p.prism([[0.82, 0.06], [1.12, 0.06], [1.2, 0.11], [1.14, 0.17], [0.84, 0.25]], 1.0, WH); p.box(1.01, 0.035, 0.34, 0, 0.075, 1.0, GR); p.box(0.3, 0.02, 0.34, 0, 0.215, 0.98, GR, 0.26);
  p.box(0.3, 0.34, 0.025, 0, 0.42, 0.66, WH, -0.5); p.box(1.2, 0.13, 0.09, 0, 0.17, -0.93, BK); p.box(1.0, 0.03, 0.095, 0, 0.17, -0.93, GR);
  // seat, column, steering wheel, tank
  p.prism([[-0.42, 0.1], [0.02, 0.09], [0.08, 0.16], [-0.24, 0.2], [-0.5, 0.62], [-0.56, 0.6]], 0.36, 0xaeb4b9); for (const s of [-1, 1]) p.prism([[-0.44, 0.12], [-0.02, 0.12], [-0.12, 0.26], [-0.46, 0.42]], 0.03, 0x3a3e43, s * 0.19);
  p.tube([0, 0.14, 0.62], [0, 0.45, 0.33], 0.014, SV); p.add(new THREE.TorusGeometry(0.15, 0.017, 8, 22), BK, new THREE.Matrix4().compose(V(0, 0.46, 0.32), new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.8, 0, 0)), V(1, 1, 1))); p.box(0.2, 0.16, 0.2, 0, 0.18, 0.42, 0xdfe3e6);
  // 125 cc single with radiator, airbox and expansion pipe
  p.box(0.2, 0.17, 0.3, 0.42, 0.24, -0.34, SV); p.tube([0.42, 0.3, -0.34], [0.42, 0.52, -0.38], 0.075, 0x9da2a7); for (let i = 0; i < 5; i++) p.tube([0.42, 0.34 + i * 0.035, -0.345 - i * 0.006], [0.42, 0.35 + i * 0.035, -0.347 - i * 0.006], 0.095, 0x83888d, 0.095, 14);
  p.box(0.05, 0.3, 0.24, -0.33, 0.36, -0.3, 0x30343a); p.box(0.055, 0.03, 0.25, -0.33, 0.52, -0.3, GR); p.tube([0.42, 0.45, -0.25], [0.56, 0.36, -0.1], 0.03, GOLD, 0.05); p.tube([0.56, 0.36, -0.1], [0.58, 0.34, -0.6], 0.05, GOLD, 0.075); p.tube([0.58, 0.34, -0.6], [0.56, 0.32, -0.88], 0.07, GOLD, 0.03); p.box(0.16, 0.14, 0.26, 0.32, 0.5, -0.62, BK);
  p.wheel(0.14, 0.2, -0.6, 0.14, -0.55, GOLD); p.wheel(0.14, 0.2, 0.6, 0.14, -0.55, GOLD);
  person(p, { hip: [0, 0.27, -0.2], chest: [0, 0.68, -0.36], head: [0, 0.98, -0.3], hands: [0.14, 0.47, 0.3], knees: [0.2, 0.42, 0.24], feet: [0.17, 0.17, 0.66], suit: GR, trim: WH, helmet: WH, visor: 0x14202c });
  p.ball(0.167, 0, 0.98, -0.3, GR, 0.22, 1.07, 1.14); // helmet stripe
  const m = p.mesh(); g.add(m);
  g.userData.front = []; for (const s of [-1, 1]) { const w = new Parts().wheel(0.128, 0.13, 0, 0, 0, GOLD).mesh(); w.position.set(s * 0.54, 0.128, 0.58); g.add(w); g.userData.front.push(w); }
  for (const s of [-1, 1]) g.add(at(decal('PHONY KART', 0.7, 0.13, { fg: '#0b7a3b' }), s * 0.632, 0.175, 0.03, s * Math.PI / 2));
  g.add(at(decal('125', 0.24, 0.2, { fg: '#0b7a3b', bg: '#ffd83a', font: '900' }), 0, 0.44, 0.678, 0, -0.5)); g.add(at(decal('PHONY KART', 0.8, 0.09, { fg: '#ffffff', bg: '#0b7a3b' }), 0, 0.17, -0.98, Math.PI)); g.add(at(decal('PHONY', 0.42, 0.1, { fg: '#ffffff' }), 0, 0.235, 0.985, 0, -1.31));
  g.scale.setScalar(1.12); return g;
}

// ---------- e-bike with a rack, a crate and a rider ----------
export function makeEbike() {
  const g = new THREE.Group(), L = new THREE.Group(), p = new Parts(), FR = 0x2b7f8c, BK = 0x1a1c1e; g.add(L);
  const ring = (z, into) => { const m = new THREE.Matrix4().compose(V(0, 0.35, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.PI / 2, 0)), V(1, 1, 1)); into.add(new THREE.TorusGeometry(0.32, 0.034, 8, 28), BK, m).add(new THREE.TorusGeometry(0.285, 0.012, 6, 28), 0xb9bdc2, m); for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI; into.tube([0, 0.35 - Math.sin(a) * 0.285, z - Math.cos(a) * 0.285], [0, 0.35 + Math.sin(a) * 0.285, z + Math.cos(a) * 0.285], 0.0035, 0xcfd3d6, 0.0035, 4); } };
  ring(-0.52, p); p.tube([-0.05, 0.35, -0.52], [0.05, 0.35, -0.52], 0.06, 0x33373c);
  const bb = [0, 0.31, -0.08], st = [0, 0.8, -0.24], hd = [0, 0.84, 0.36], hb = [0, 0.66, 0.42];
  p.tube(bb, [0, 0.92, -0.28], 0.02, FR); p.tube(st, hd, 0.022, FR); p.tube(bb, hb, 0.045, FR); p.tube([0, 0.4, 0.03], [0, 0.6, 0.32], 0.05, 0x2a2e33); // battery in the down tube
  for (const s of [-1, 1]) { p.tube([s * 0.03, 0.31, -0.08], [s * 0.06, 0.35, -0.52], 0.013, FR); p.tube([s * 0.03, 0.78, -0.24], [s * 0.06, 0.35, -0.52], 0.011, FR); }
  p.box(0.15, 0.05, 0.25, 0, 0.95, -0.29, BK); p.ball(0.075, ...bb, 0x33373c, 0.9, 1, 1); p.tube([-0.12, 0.31, -0.08], [0.12, 0.31, -0.08], 0.012, 0xaaaaaa);
  p.box(0.14, 0.015, 0.4, 0, 0.74, -0.6, BK); p.box(0.3, 0.2, 0.32, 0, 0.85, -0.62, 0xc8452e); p.box(0.25, 0.02, 0.27, 0, 0.955, -0.62, 0x3b2a20); p.box(0.08, 0.04, 0.02, 0, 0.72, -0.82, 0xff2a20); // crate, tail light
  person(p, { hip: [0, 1.02, -0.27], chest: [0, 1.42, -0.06], head: [0, 1.7, 0.04], hands: [0.27, 1.06, 0.34], knees: [0.13, 0.72, 0.08], feet: [0.13, 0.27, -0.04], suit: 0x3d5a80, trim: 0xe0a13a, helmet: 0xf4f4f0, skin: 0xd9a57b, shoe: 0x2b2b2b });
  L.add(p.mesh());
  const f = new Parts(); ring(0, f); const fork = f; fork.tube([0, 0.62, -0.08], [0, 1.0, -0.17], 0.02, FR); for (const s of [-1, 1]) { fork.tube([s * 0.05, 0.35, 0], [s * 0.05, 0.68, -0.09], 0.016, BK); fork.tube([0, 1.02, -0.17], [s * 0.28, 1.06, -0.23], 0.013, BK); } fork.box(0.06, 0.06, 0.05, 0, 0.92, -0.08, 0xfff4c0);
  const fm = f.mesh(); fm.position.z = 0.57; L.add(fm); g.userData.front = [fm]; g.userData.lean = L; return g;
}

// ---------- big boxes: motorhome and school bus ----------
function coach(p, { L, W, H, y0 = 0.55, body, low, roof, win = 0x1f2f3b }) {
  p.box(W, H, L, 0, y0 + H / 2, 0, body); p.box(W + 0.02, H * 0.16, L + 0.02, 0, y0 + H * 0.1, 0, low); p.box(W * 0.96, 0.08, L * 0.98, 0, y0 + H + 0.03, 0, roof);
  for (const s of [-1, 1]) { p.box(0.22, 0.12, 0.05, s * W * 0.36, y0 + 0.28, L / 2 + 0.03, 0xfff6d0); p.box(0.16, 0.2, 0.05, s * W * 0.4, y0 + 0.35, -L / 2 - 0.03, 0xd21f1a); }
}
export function makeRV() {
  const g = new THREE.Group(), p = new Parts(), CR = 0xeee8d8, BR = 0x7a4a22, OR = 0xd9822b;
  coach(p, { L: 5.4, W: 2.3, H: 2.25, y0: 0.55, body: CR, low: 0xb8b0a0, roof: 0xf7f5ee });
  p.prism([[2.7, 0.55], [3.75, 0.55], [3.8, 1.15], [2.98, 1.35], [2.7, 1.9]], 2.05, CR); p.prism([[2.72, 1.36], [2.99, 1.36], [2.72, 1.88]], 2.07, 0x1f2f3b); p.box(2.3, 0.75, 1.0, 0, 2.42, 3.1, CR); p.box(1.6, 0.35, 0.03, 0, 2.45, 3.61, 0x1f2f3b); // cab + over-cab bunk
  p.box(2.06, 0.16, 0.08, 0, 0.62, 3.8, 0x44484d); for (const s of [-1, 1]) p.box(0.26, 0.16, 0.05, s * 0.75, 0.93, 3.8, 0xfff6d0);
  for (const s of [-1, 1]) { p.box(0.02, 0.2, 5.4, s * 1.155, 1.25, 0, BR); p.box(0.02, 0.09, 5.4, s * 1.157, 1.44, 0, OR); for (const z of [-1.7, 0.2, 1.7]) p.box(0.03, 0.6, 1.0, s * 1.155, 2.05, z, 0x1f2f3b); }
  p.box(0.04, 1.75, 0.7, 1.16, 1.55, -0.75, 0xd8d0be); p.box(0.8, 0.28, 0.9, 0, 2.95, -0.6, 0xe6e6e2); p.box(1.4, 0.7, 0.03, 0, 2.05, -2.72, 0x1f2f3b); p.tube([-0.75, 0.8, -2.8], [-0.75, 2.75, -2.8], 0.02, 0x9aa0a6); p.tube([-1.05, 0.8, -2.8], [-1.05, 2.75, -2.8], 0.02, 0x9aa0a6); for (let i = 0; i < 6; i++) p.tube([-1.05, 0.95 + i * 0.33, -2.8], [-0.75, 0.95 + i * 0.33, -2.8], 0.016, 0x9aa0a6);
  for (const s of [-1, 1]) { p.wheel(0.4, 0.26, s * 1.0, 0.4, -1.75); }
  g.add(p.mesh()); g.userData.front = []; for (const s of [-1, 1]) { const w = new Parts().wheel(0.4, 0.24, 0, 0, 0).mesh(); w.position.set(s * 0.92, 0.4, 2.75); g.add(w); g.userData.front.push(w); }
  g.add(at(decal('ROLLING THRONE', 1.5, 0.22, { fg: '#7a4a22' }), 0, 1.45, -2.735, Math.PI)); return g;
}
export function makeBus() {
  const g = new THREE.Group(), p = new Parts(), Y = 0xf2a516, BK = 0x1c1d1f;
  coach(p, { L: 7.2, W: 2.4, H: 2.15, y0: 0.6, body: Y, low: Y, roof: 0xf4f0e4 });
  p.prism([[3.6, 0.6], [4.75, 0.6], [4.8, 1.25], [4.6, 1.5], [3.6, 1.65]], 2.0, Y); p.box(1.2, 0.5, 0.04, 0, 1.05, 4.8, BK); p.box(2.1, 0.2, 0.1, 0, 0.62, 4.82, BK); p.box(2.1, 0.75, 0.03, 0, 2.15, 3.61, 0x1f2f3b); for (const s of [-1, 1]) p.box(0.2, 0.2, 0.05, s * 0.82, 1.1, 4.8, 0xfff6d0);
  for (const s of [-1, 1]) { for (const y of [1.0, 1.4, 1.72]) p.box(0.03, 0.06, 7.2, s * 1.205, y, 0, BK); for (let i = 0; i < 9; i++) p.box(0.03, 0.55, 0.62, s * 1.205, 2.15, -3.1 + i * 0.75, 0x1f2f3b); for (const z of [3.6, -3.6]) p.box(0.2, 0.16, 0.08, s * 0.75, 2.72, z, 0xd21f1a); p.wheel(0.45, 0.3, s * 0.98, 0.45, -2.1, 0xd8d8d4); }
  p.box(1.0, 1.6, 0.03, 0, 1.6, -3.61, 0xd9930f); p.box(0.75, 0.55, 0.05, 0, 2.05, -3.61, 0x1f2f3b); p.box(2.3, 0.22, 0.12, 0, 0.65, -3.65, BK); p.box(0.04, 0.45, 0.45, 1.24, 1.25, 2.6, 0xc31b16);
  g.add(p.mesh()); g.userData.front = []; for (const s of [-1, 1]) { const w = new Parts().wheel(0.45, 0.28, 0, 0, 0, 0xd8d8d4).mesh(); w.position.set(s * 0.95, 0.45, 3.55); g.add(w); g.userData.front.push(w); }
  g.add(at(decal('SCHOOL BUS (RETIRED)', 1.25, 0.17, { fg: '#1c1d1f', font: '900' }), 0, 2.72, 3.62)); g.add(at(decal('SCHOOL BUS (RETIRED)', 1.25, 0.17, { fg: '#1c1d1f', font: '900' }), 0, 2.72, -3.62, Math.PI)); return g;
}
export const MAKERS = { kart: makeKart, ebike: makeEbike, rv: makeRV, bus: makeBus };

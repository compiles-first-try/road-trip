// Paint, patterns and bolt-on parts for the player's own vehicles. One look per vehicle, saved in profile.mods[vehicle].
import * as THREE from 'three';
import { paintSkin } from './gfx.js';
import { Parts } from './rides.js';
import { paintOf } from './traffic.js';

export const COLORS = [['Bright white', 0xf4f5f2], ['Midnight', 0x15171b], ['Silver', 0xa9b0b7], ['Fire red', 0xc4161c], ['Safety orange', 0xf0660f], ['Taxi yellow', 0xf5c211], ['Lime', 0x7fc41c], ['Forest', 0x1e5a34], ['Teal', 0x12938f], ['Sky', 0x4aa8e8], ['Royal blue', 0x1c46b8], ['Purple', 0x6a2fb5], ['Bubblegum', 0xf06aa8], ['Diaper brown', 0x6b4423]];
export const FINISH = { gloss: ['Glossy', 0], matte: ['Matte', 15], metal: ['Metal flake', 20], pearl: ['Color shift', 35], chrome: ['Chrome', 60] };
export const PATTERN = { none: ['Plain', 0], stripes: ['Racing stripes', 20], side: ['Side stripe', 15], two: ['Two-tone', 20], flames: ['Flames', 35], checker: ['Checkers', 25], cow: ['Cow spots', 25], camo: ['Camo', 25], wood: ['Wood panels', 30] };
const CAR = ['minivan', 'wagon', 'pickup', 'hatch', 'luxe', 'coupe'], BIG = [...CAR, 'bus', 'rv'], ALL = [...BIG, 'kart', 'ebike'];
export const PARTS = {
  snow: { icon: '❄️', name: 'Snow tires', price: 90, desc: 'Much better grip in snow and rain, a touch less on dry road', on: BIG },
  spoiler: { icon: '🏁', name: 'Big spoiler', price: 60, desc: 'More grip in corners', on: CAR },
  bar: { icon: '🐂', name: 'Bull bar', price: 70, desc: '-12% crash damage, slightly slower to speed up', on: BIG },
  rack: { icon: '🧳', name: 'Loaded roof rack', price: 40, desc: 'Snack box: free Clench Mints on every trip', on: CAR },
  rims: { icon: '✨', name: 'Gold rims', price: 35, desc: 'Just for looks', on: CAR },
  glow: { icon: '💡', name: 'Underglow', price: 45, desc: 'Just for looks, lights up in your pattern color', on: ALL },
  duck: { icon: '🦆', name: 'Giant roof duck', price: 25, desc: 'Just for looks. The kids named him Gerald.', on: BIG, top: true },
  plunger: { icon: '🪠', name: 'Golden plunger', price: 50, desc: 'Just for looks. A trophy for dry pants.', on: BIG, top: true },
};
const hex = v => Number.isInteger(v) && v >= 0 && v <= 0xffffff;
// whatever a save holds, hand back a look that is safe to build
export function lookOf(profile, key) {
  const m = profile.mods && profile.mods[key] || {}, own = Array.isArray(m.own) ? m.own.filter(k => PARTS[k] && PARTS[k].on.includes(key)) : [];
  return { color: hex(m.color) ? m.color : null, finish: FINISH[m.finish] ? m.finish : 'gloss', pattern: PATTERN[m.pattern] ? m.pattern : 'none', color2: hex(m.color2) ? m.color2 : 0xf4f5f2, own, on: Array.isArray(m.on) ? m.on.filter(k => own.includes(k)) : [] };
}
export const plain = l => l.color === null && l.finish === 'gloss' && l.pattern === 'none' && !l.on.length;
// what the shop charges to go from look a to look b
export function bill(a, b) {
  const o = []; if (b.color !== a.color && b.color !== null) o.push(['Paint', 15]); if (b.finish !== a.finish && FINISH[b.finish][1]) o.push([FINISH[b.finish][0], FINISH[b.finish][1]]);
  if (b.pattern !== a.pattern && PATTERN[b.pattern][1]) o.push([PATTERN[b.pattern][0], PATTERN[b.pattern][1]]); else if (b.color2 !== a.color2 && (b.pattern !== 'none' || b.on.includes('glow'))) o.push(['Second color', 10]);
  for (const k of b.on) if (!a.own.includes(k)) o.push([PARTS[k].name, PARTS[k].price]); return { list: o, sum: o.reduce((s, x) => s + x[1], 0) };
}
export function partStats(l) { const h = k => l.on.includes(k); return { snow: h('snow'), grip: (h('spoiler') ? 1.08 : 1) * (h('snow') ? 0.97 : 1), armor: h('bar') ? 0.88 : 1, accel: h('bar') ? 0.97 : 1, mints: h('rack'), tall: h('rack') || h('duck') }; }

const MAIN = { kart: 0xf2f3f0, ebike: 0x2b7f8c, rv: 0xeee8d8, bus: 0xf2a516 }; // the paint colour of the hand-built vehicles
const FIN = { gloss: 0, matte: 1, metal: 2, pearl: 3, chrome: 4 }, PAT = { none: 0, stripes: 1, side: 2, two: 3, flames: 4, checker: 5, cow: 6, camo: 7, wood: 8 };
let glowTex = null;
const glowMap = () => { if (glowTex) return glowTex; const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'), r = g.createRadialGradient(32, 32, 6, 32, 32, 32); r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.55, 'rgba(255,255,255,.55)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); return glowTex = new THREE.CanvasTexture(c); };

// put a look on a freshly built car mesh (standing at the origin, nose towards +z)
export function dress(mesh, key, car, l) {
  if (plain(l)) return mesh;
  mesh.updateMatrixWorld(true); const W = car.body[0], L = car.len, H = car.h, made = !!MAIN[key], inv = new THREE.Matrix4().copy(mesh.matrixWorld).invert();
  if (l.color !== null || l.finish !== 'gloss' || l.pattern !== 'none') {
    const base = made ? MAIN[key] : paintOf(car.model); let todo = [];
    mesh.traverse(o => { if (o.isMesh && !o.name.includes('wheel') && (made ? o.material.vertexColors : o.material.map)) todo.push(o); });
    if (base !== null) for (const o of todo) o.material = paintSkin(o.material, { base, color: l.color ?? car.color ?? base, color2: l.color2, finish: FIN[l.finish], pattern: PAT[l.pattern], size: [W, H, L], to: new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld), made });
  }
  if (!l.on.length) return mesh;
  const solid = []; mesh.traverse(o => { if (o.isMesh && !o.material.transparent) solid.push(o); });
  const ray = new THREE.Raycaster(), hit = (x, y, z, dx, dy, dz) => { ray.set(new THREE.Vector3(x, y, z), new THREE.Vector3(dx, dy, dz)); const h = ray.intersectObjects(solid, false)[0]; return h ? h.point : null; };
  const top = (x, z) => hit(x, 9, z, 0, -1, 0)?.y ?? 0, p = new Parts(), has = k => l.on.includes(k), SV = 0xb9bec4, BK = 0x1b1d20;
  // the flat part of the roof
  let hi = 0; const zs = []; for (let z = -L / 2 + 0.1; z < L / 2; z += 0.1) { const y = top(0, z); zs.push([z, y]); hi = Math.max(hi, y); }
  const roof = zs.filter(a => a[1] > hi - 0.09), r0 = roof[0][0], r1 = roof[roof.length - 1][0], rm = (r0 + r1) / 2; let rw = W * 0.42; while (rw > 0.3 && top(rw, rm) < hi - 0.14) rw -= 0.04;
  const wheels = []; mesh.traverse(o => { if (o.isMesh && o.name.includes('wheel')) { const b = new THREE.Box3().setFromObject(o), c = b.getCenter(new THREE.Vector3()), s = b.getSize(new THREE.Vector3()); if (Math.abs(c.x) > 0.3) wheels.push({ x: c.x, y: c.y, z: c.z, r: s.y / 2, w: s.x }); } });
  if (made) for (const s of [-1, 1]) for (const [z, r, x, w] of key === 'bus' ? [[3.55, 0.45, 0.95, 0.28], [-2.1, 0.45, 0.98, 0.3]] : key === 'rv' ? [[2.75, 0.4, 0.92, 0.24], [-1.75, 0.4, 1.0, 0.26]] : []) wheels.push({ x: s * x, y: r, z, r, w });
  if (has('snow')) for (const w of wheels) { const n = 18, R = w.r * 1.05; p.tube([w.x - w.w * 0.42, w.y, w.z], [w.x + w.w * 0.42, w.y, w.z], R, 0x141517, R, n); for (let i = 0; i < n; i++) { const a = i / n * 6.2832; p.box(w.w * 0.95, 0.045, 0.07, w.x, w.y + Math.cos(a) * R, w.z + Math.sin(a) * R, i % 2 ? 0x26282c : 0x17181b, a); } }
  if (has('rims')) for (const w of wheels) { const s = Math.sign(w.x), x = w.x + s * w.w * 0.5; p.tube([x, w.y, w.z], [x + s * 0.03, w.y, w.z], w.r * 0.66, 0x2a2416, w.r * 0.66, 20); p.add(new THREE.TorusGeometry(w.r * 0.62, 0.028, 6, 22), 0xe6b93c, new THREE.Matrix4().makeRotationY(Math.PI / 2).setPosition(x + s * 0.035, w.y, w.z)); for (let i = 0; i < 5; i++) { const a = i * 1.2566; p.tube([x + s * 0.045, w.y, w.z], [x + s * 0.035, w.y + Math.cos(a) * w.r * 0.6, w.z + Math.sin(a) * w.r * 0.6], 0.035, 0xe6b93c, 0.026, 6); } p.ball(0.05, x + s * 0.05, w.y, w.z, 0xffe08a); }
  if (has('spoiler')) { const z = -L / 2 + 0.3, y = Math.max(top(0, z), top(0.35, z)), up = Math.max(y + 0.26, 0), c = l.pattern === 'none' ? BK : l.color2; for (const s of [-1, 1]) { p.box(0.05, up - y + 0.12, 0.16, s * W * 0.27, (up + y) / 2 - 0.04, z, BK, -0.2); p.box(0.04, 0.2, 0.4, s * W * 0.46, up + 0.05, z - 0.06, BK); } p.box(W * 0.92, 0.045, 0.36, 0, up + 0.03, z - 0.06, c, -0.12); }
  if (has('bar')) { let z = L / 2; const f = hit(0, H * 0.32, 20, 0, 0, -1); if (f) z = f.z; z += 0.14; const y0 = 0.32, y1 = Math.min(H * 0.55, 1.05); for (const y of [y0, (y0 + y1) / 2, y1]) p.tube([-W * 0.36, y, z], [W * 0.36, y, z], 0.04, SV, 0.04, 10); for (const s of [-1, 1]) { p.tube([s * W * 0.36, y0, z], [s * W * 0.36, y1, z], 0.045, SV, 0.045, 10); p.tube([s * W * 0.16, y0, z], [s * W * 0.16, y1, z], 0.035, SV, 0.035, 10); p.tube([s * W * 0.36, y0, z], [s * W * 0.34, y0 + 0.05, z - 0.4], 0.04, BK, 0.04, 8); for (const y of [y0, y1]) p.ball(0.05, s * W * 0.36, y, z, SV); } p.ball(0.09, -W * 0.09, y1 + 0.1, z, 0xffe9a0); p.ball(0.09, W * 0.09, y1 + 0.1, z, 0xffe9a0); }
  let seat = hi, tz = Math.min(rm, r1 - 0.35);
  if (has('rack')) {
    const len = Math.min(1.7, Math.max(0.9, r1 - r0 - 0.15)), y = hi + 0.12; for (const s of [-1, 1]) { p.tube([s * rw, y, rm - len / 2], [s * rw, y, rm + len / 2], 0.025, BK); for (const e of [-1, 1]) p.tube([s * rw, hi - 0.05, rm + e * len * 0.4], [s * rw, y, rm + e * len * 0.4], 0.022, BK); }
    for (const e of [-0.4, 0, 0.4]) p.tube([-rw, y, rm + e * len], [rw, y, rm + e * len], 0.02, BK);
    const b = y + 0.03, k = len / 1.7; p.box(rw * 0.95, 0.26, 0.5 * k, -rw * 0.45, b + 0.13, rm - 0.45 * k, 0x8a4b2a); p.box(rw * 0.97, 0.03, 0.06, -rw * 0.45, b + 0.14, rm - 0.45 * k + 0.24 * k, 0xd9b36a); p.box(rw * 0.8, 0.3, 0.46 * k, rw * 0.5, b + 0.15, rm - 0.42 * k, 0x2f6fb3); p.box(rw * 0.82, 0.06, 0.48 * k, rw * 0.5, b + 0.31, rm - 0.42 * k, 0xf2f2f2);
    p.tube([-rw * 0.85, b + 0.11, rm + 0.12 * k], [rw * 0.85, b + 0.11, rm + 0.12 * k], 0.11, 0x3f8f4f, 0.11, 12); for (const s of [-0.5, 0.5]) p.box(0.05, 0.235, 0.235, s * rw, b + 0.11, rm + 0.12 * k, 0x1d2a20); seat = b; tz = rm + 0.52 * k;
  }
  if (has('duck')) { const y = seat, z = tz, x = has('plunger') ? -0.3 : 0, YE = 0xffd21f, D = 0.74; p.ball(0.3 * D, x, y + 0.2 * D, z - 0.05 * D, YE, 0.95, 0.72, 1.25); p.ball(0.2 * D, x, y + 0.52 * D, z + 0.17 * D, YE); p.ball(0.11 * D, x, y + 0.49 * D, z + 0.37 * D, 0xff7a1a, 1.1, 0.45, 1.0); p.ball(0.13 * D, x, y + 0.32 * D, z - 0.4 * D, YE, 0.8, 0.8, 1.1); for (const s of [-1, 1]) { p.ball(0.17 * D, x + s * 0.24 * D, y + 0.24 * D, z - 0.1 * D, 0xf5bf0c, 0.4, 0.7, 1.2); p.ball(0.035 * D, x + s * 0.11 * D, y + 0.58 * D, z + 0.32 * D, 0x111111); } }
  if (has('plunger')) { const x = has('duck') ? 0.35 : 0, y = seat, z = tz, G = 0xe8b830; p.tube([x, y, z], [x, y + 0.2, z], 0.22, 0xb3431f, 0.13, 16); p.ball(0.135, x, y + 0.2, z, 0xb3431f, 1, 0.6, 1); p.tube([x, y + 0.22, z], [x, y + 0.85, z], 0.035, G, 0.035, 10); p.ball(0.06, x, y + 0.87, z, 0xffdf7a); }
  if (p.P.length) { const m = p.mesh(); m.name = 'parts'; mesh.add(m); }
  if (has('glow')) { const m = new THREE.Mesh(new THREE.PlaneGeometry(W * 1.9, L * 1.35), new THREE.MeshBasicMaterial({ map: glowMap(), color: l.pattern === 'none' && l.color2 === 0xf4f5f2 ? 0x35e0ff : l.color2, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -8, polygonOffsetUnits: -8 })); m.rotation.x = -Math.PI / 2; m.position.y = 0.08; m.renderOrder = 3; mesh.add(m); }
  return mesh;
}

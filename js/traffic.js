// Traffic: AI cars that follow the real road graph, get angry, and go full road rage.
// Also owns random traffic jams and construction zones.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { CLASS_SPEED, roundRect } from './world.js';
import { glossy } from './gfx.js';

// ---------- real 3D car models (Kenney Car Kit, CC0) ----------
// Each model is stretched to the real size of that kind of vehicle; its body paint is swapped per car.
const MODELS = {}, PAINT = new Map();
export async function loadCarModels(names) {
  const loader = new GLTFLoader();
  await Promise.all(names.map(n => loader.loadAsync(`models/cars/${n}.glb`).then(g => {
    const root = g.scene, box = new THREE.Box3().setFromObject(root), size = box.getSize(new THREE.Vector3());
    let body = null, tex = null; root.traverse(o => { if (o.isMesh) { o.castShadow = true; if (o.name.includes('body') || !body) body = o; tex = tex || o.material.map; } });
    // every colour of these models is a column of a 16-column picture, light at the top, dark below. The paint = the column that covers most of the body, in the upper half (grey undersides and glass sit elsewhere)
    let paint = null;
    if (tex && tex.image && body.geometry.attributes.uv) {
      const img = tex.image, cv = document.createElement('canvas'); cv.width = img.width; cv.height = img.height;
      const g2 = cv.getContext('2d', { willReadFrequently: true }); g2.drawImage(img, 0, 0); const px = g2.getImageData(0, 0, cv.width, cv.height).data;
      const ge = body.geometry.index ? body.geometry.toNonIndexed() : body.geometry, uv = ge.attributes.uv, p = ge.attributes.position, A = new Float64Array(16), Lu = new Float64Array(16), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
      for (let i = 0; i < uv.count; i += 3) {
        const x = (uv.getX(i) + uv.getX(i + 1) + uv.getX(i + 2)) / 3, y = (uv.getY(i) + uv.getY(i + 1) + uv.getY(i + 2)) / 3, col = Math.floor(x * 16); if (y >= 0.5 || y < 0 || col < 2 || col > 15) continue;
        a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1).sub(a); c.fromBufferAttribute(p, i + 2).sub(a); const ar = b.cross(c).length(), k = (Math.floor(y * cv.height) * cv.width + Math.floor(x * cv.width)) * 4; A[col] += ar; Lu[col] += ar * (0.3 * px[k] + 0.6 * px[k + 1] + 0.1 * px[k + 2]);
      }
      let col = -1; for (let k = 0; k < 16; k++) if (A[k] > 0 && (col < 0 || A[k] > A[col])) col = k;
      if (col >= 0) paint = { col, ref: Lu[col] / A[col], cv, tex };
    }
    MODELS[n] = { root, size, paint };
  }).catch(e => console.warn('car model', n, e))));
  return Object.keys(MODELS).length;
}
function paintedTexture(name, color) {
  const M = MODELS[name], key = name + ':' + color; if (!M.paint) return null;
  let t = PAINT.get(key); if (t) return t;
  const { cv, col, ref, tex } = M.paint, c2 = document.createElement('canvas'); c2.width = cv.width; c2.height = cv.height;
  const g = c2.getContext('2d'); g.drawImage(cv, 0, 0); const cw = cv.width / 16, d = g.getImageData(col * cw, 0, cw, cv.height / 2), p = d.data;
  const r1 = color >> 16 & 255, g1 = color >> 8 & 255, b1 = color & 255;
  for (let i = 0; i < p.length; i += 4) { const f = (0.3 * p[i] + 0.6 * p[i + 1] + 0.1 * p[i + 2]) / ref; p[i] = Math.min(255, r1 * f); p[i + 1] = Math.min(255, g1 * f); p[i + 2] = Math.min(255, b1 * f); } // keeps the model's own light and dark
  g.putImageData(d, col * cw, 0);
  t = new THREE.CanvasTexture(c2); t.flipY = tex.flipY; t.colorSpace = tex.colorSpace; t.magFilter = tex.magFilter; t.minFilter = tex.minFilter; t.generateMipmaps = tex.generateMipmaps;
  PAINT.set(key, t); return t;
}
export function paintOf(n) { const p = MODELS[n]?.paint; return p ? { col: p.col, ref: p.ref } : null; } // where the paint sits in a model's colour picture
export function hasModel(n) { return !!MODELS[n]; }
// a model scaled to len x width x height metres, nose toward +z, wheels on y = 0
function modelMesh(name, color, len, width, height) {
  const M = MODELS[name], g = new THREE.Group(), m = M.root.clone(true);
  const map = color != null ? paintedTexture(name, color) : null; let bodyMat = null;
  m.traverse(o => { if (!o.isMesh) return; o.material = o.material.clone(); o.material.userData = {}; glossy(o.material); if (map) o.material.map = map; o.material.roughness = 0.55; o.material.metalness = 0.1; if (o.name.includes('body')) bodyMat = o.material; o.castShadow = true; });
  m.scale.set(width / M.size.x, height / M.size.y, len / M.size.z);
  g.add(m); g.userData.bodyMat = bodyMat || m.children[0]?.material; g.userData.model = name;
  if (!g.userData.bodyMat.emissive) g.userData.bodyMat.emissive = new THREE.Color(0);
  return g;
}

const CAR_COLORS = [0x2f6fb3, 0xe0e0e0, 0x222428, 0x8c9399, 0x7a1f2b, 0x3c6e47, 0xd8c79a, 0x4b3f8a, 0xb35a1f];
const CAR_NAMES = ['blue sedan', 'white SUV', 'black truck', 'silver hatchback', 'maroon wagon', 'green Subaru', 'beige minivan', 'purple coupe', 'orange Jeep'];
// traffic: real vehicle kinds at real sizes (m), painted in common US car colours
const KINDS = [
  { m: 'sedan', n: 'sedan', len: 4.85, w: 1.85, h: 1.45, wt: 5 }, { m: 'suv', n: 'SUV', len: 4.7, w: 1.9, h: 1.75, wt: 5 },
  { m: 'van', n: 'minivan', len: 5.1, w: 1.99, h: 1.75, wt: 2 }, { m: 'truck', n: 'pickup', len: 5.6, w: 2.03, h: 1.9, wt: 3 },
  { m: 'hatchback-sports', n: 'hatchback', len: 4.3, w: 1.8, h: 1.45, wt: 2 }, { m: 'sedan-sports', n: 'coupe', len: 4.6, w: 1.85, h: 1.35, wt: 1 },
  { m: 'suv-luxury', n: 'Jeep', len: 4.8, w: 1.9, h: 1.8, wt: 2 }, { m: 'taxi', n: 'taxi', len: 4.9, w: 1.9, h: 1.6, wt: 0.3, keep: true },
];
const PAINTS = [[0xf2f2f2, 'white'], [0x1c1d20, 'black'], [0x9aa0a6, 'silver'], [0x5b6066, 'grey'], [0x1f4f8f, 'blue'], [0x8f1d22, 'red'], [0x2f5a3a, 'green'], [0xcbbd9a, 'beige'], [0x5b2333, 'maroon'], [0xc76a1c, 'orange']];
export const CAR_MODELS = [...new Set(KINDS.map(k => k.m)), 'police', 'cone'];
const SHOUTS = ['LEARN TO DRIVE!', 'YOU CUT ME OFF!', "I'M CALLING YOUR MOTHER!", 'NICE BLINKER, GENIUS!', 'GET OFF MY ROAD!', 'I HAVE A DASHCAM!', 'SLOW DOWN, NASCAR!', 'MY COFFEE SPILLED!'];
const JAM_REASONS = ['Ducks crossing the road', 'Tractor doing 9 mph', 'Fender bender', 'Someone stopped to read a yard-sale sign', 'Driver waving everyone through', 'Mail truck', 'School bus stop', 'Turkey standoff'];

const bodyGeo = new THREE.BoxGeometry(1.95, 0.8, 4.6); bodyGeo.translate(0, 0.75, 0);
const cabGeo = new THREE.BoxGeometry(1.8, 0.65, 2.3); cabGeo.translate(0, 1.45, -0.2);
const wheelGeo = new THREE.CylinderGeometry(0.38, 0.38, 0.3, 10); wheelGeo.rotateZ(Math.PI / 2);
const glassMat = new THREE.MeshLambertMaterial({ color: 0x9fc3dc });
const wheelMat = new THREE.MeshLambertMaterial({ color: 0x1a1a1a });
const headMat = new THREE.MeshBasicMaterial({ color: 0xfff6d0 }), tailMat = new THREE.MeshBasicMaterial({ color: 0xff2a2a }), trimMat = new THREE.MeshLambertMaterial({ color: 0x2a2a2a });
const lampGeo = new THREE.BoxGeometry(0.45, 0.2, 0.08), bumperGeo = new THREE.BoxGeometry(1, 0.25, 0.25);
const coneGeo = new THREE.ConeGeometry(0.3, 0.8, 8); coneGeo.translate(0, 0.4, 0);
const coneMat = new THREE.MeshLambertMaterial({ color: 0xff7a00 });
const shakeGeo = new THREE.SphereGeometry(0.35, 8, 6);
const shakeMat = new THREE.MeshLambertMaterial({ color: 0xf6c6d8 });

export function makeCarMesh(color, opts = {}) {
  if (opts.model && MODELS[opts.model]) return modelMesh(opts.model, opts.keepPaint ? null : color, opts.len || 4.6, opts.width || 1.9, opts.height || 1.5);
  const g = new THREE.Group();
  const bodyMat = new THREE.MeshLambertMaterial({ color });
  const body = new THREE.Mesh(opts.bodyGeo || bodyGeo, bodyMat); g.add(body);
  const cab = new THREE.Mesh(opts.cabGeo || cabGeo, glassMat); g.add(cab);
  const L = opts.len || 4.6, Wd = opts.width || 1.95, half = Wd / 2;
  for (const [x, z] of [[-half, L * 0.3], [half, L * 0.3], [-half, -L * 0.3], [half, -L * 0.3]]) { const w = new THREE.Mesh(wheelGeo, wheelMat); w.position.set(x, 0.38, z); g.add(w); }
  for (const sx of [-1, 1]) { // head + tail lights
    const h = new THREE.Mesh(lampGeo, headMat); h.position.set(sx * (half - 0.35), 0.85, L / 2 + 0.02); g.add(h);
    const t = new THREE.Mesh(lampGeo, tailMat); t.position.set(sx * (half - 0.35), 0.85, -L / 2 - 0.02); g.add(t);
  }
  for (const sz of [-1, 1]) { const b = new THREE.Mesh(bumperGeo, trimMat); b.scale.x = Wd; b.position.set(0, 0.45, sz * (L / 2 + 0.05)); g.add(b); }
  g.userData.bodyMat = bodyMat; body.castShadow = cab.castShadow = true;
  return g;
}

function textSprite(text, bg = '#d11', fg = '#fff', w = 512) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = 128; const g = cv.getContext('2d');
  g.fillStyle = bg; roundRect(g, 4, 4, w - 8, 120, 30); g.fill();
  g.fillStyle = fg; g.font = '900 52px Nunito, Arial'; g.textAlign = 'center'; g.textBaseline = 'middle';
  let s = 52; while (g.measureText(text).width > w - 40 && s > 20) { s -= 4; g.font = `900 ${s}px Nunito, Arial`; }
  g.fillText(text, w / 2, 66);
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false }));
  sp.scale.set(w / 100, 1.3, 1); sp.renderOrder = 10; return sp;
}

const FLOATS = ['Is this normal?', 'My tires!', 'Hot! Hot! Hot!', 'I just waxed it!', 'Not again.'];
export class Traffic {
  constructor(scene, world, game) {
    this.scene = scene; this.world = world; this.game = game;
    this.cars = []; this.jams = []; this.works = []; this.cones = []; this.shakes = [];
    this.pace = 1; this.lava = -1e9; this.quiet = false; // lava height and calm streets, set by the lava game
    this.target = 28; this.jamTimer = 18; this.workTimer = 6;
  }
  clear() {
    for (const c of this.cars) this.scene.remove(c.mesh); for (const c of this.cones) this.scene.remove(c.mesh);
    for (const s of this.shakes) this.scene.remove(s.mesh); for (const w of this.works) this.scene.remove(w.sign);
    this.cars = []; this.jams = []; this.works = []; this.cones = []; this.shakes = []; this.jamTimer = 18; this.workTimer = 6;
  }

  spawnOn(ei, s, dir, speed) {
    const e = this.world.edges[ei]; if (e.c === 'track') return null;
    if (dir < 0 && e.o) dir = 1;
    let ci = Math.floor(Math.random() * CAR_COLORS.length), name = CAR_NAMES[ci], color = CAR_COLORS[ci], mesh;
    if (MODELS.sedan) {
      let r = Math.random() * KINDS.reduce((a, k) => a + k.wt, 0), k = KINDS[0]; for (const q of KINDS) { r -= q.wt; if (r <= 0) { k = q; break; } }
      if (!MODELS[k.m]) k = KINDS[0]; const [pc, pn] = PAINTS[Math.floor(Math.random() * PAINTS.length)];
      color = pc; name = k.keep ? 'taxi' : `${pn} ${k.n}`;
      mesh = makeCarMesh(pc, { model: k.m, keepPaint: k.keep, len: k.len, width: k.w, height: k.h });
    } else mesh = makeCarMesh(color);
    this.scene.add(mesh);
    const car = { mesh, ei, dir, s, speed: speed ?? 8, anger: 0, state: 'drive', name, color,
      x: 0, z: 0, hx: 0, hz: 1, missCool: 0, blocked: 0, yieldT: 0, rageT: 0, throwT: 4, shoutT: 0, lane: Math.min(3.2, e.w / 4 + 0.1) };
    this.place(car); this.cars.push(car); return car;
  }
  place(car) {
    const e = this.world.edges[car.ei], p = this.world.pointOnEdge(e, car.s, car.dir);
    const lane = car.lane + (car.yieldT > 0 ? 1.4 : 0);
    car.x = p.x - p.dz * lane; car.z = p.z + p.dx * lane; car.hx = p.dx; car.hz = p.dz;
  }
  nextEdge(car) {
    const e = this.world.edges[car.ei], node = car.dir > 0 ? e.b : e.a;
    let opts = this.world.adj[node].filter(a => a.e !== car.ei && !a.against && this.world.edges[a.e].c !== 'track');
    if (!opts.length) opts = this.world.adj[node].filter(a => !a.against);
    if (!opts.length) return false;
    const wsum = opts.map(a => ({ a, w: ({ trunk: 5, primary: 4, secondary: 4, tertiary: 3, residential: 1.5, service: 0.3 })[this.world.edges[a.e].c] || 1 }));
    let r = Math.random() * wsum.reduce((s, o) => s + o.w, 0); let pick = wsum[0].a;
    for (const o of wsum) { r -= o.w; if (r <= 0) { pick = o.a; break; } }
    car.ei = pick.e; car.dir = pick.dir; car.s = 0; car.lane = Math.min(3.2, this.world.edges[pick.e].w / 4 + 0.1);
    return true;
  }

  // ----- events -----
  maybeJam(dt, player, route) {
    if (this.quiet) return; // no jams, road work or new angry drivers while the floor is lava
    this.jamTimer -= dt; if (this.jamTimer > 0 || !route) return;
    this.jamTimer = 22 + Math.random() * 18;
    const pt = pointAhead(route, player, 260 + Math.random() * 260); if (!pt) return;
    const q = this.world.roadQuery(pt[0], pt[1], 20); if (!q || q.e.c === 'service') return;
    const dur = 5 + Math.random() * 4; // never blocks for long
    const reason = JAM_REASONS[Math.floor(Math.random() * JAM_REASONS.length)];
    this.jams.push({ x: pt[0], z: pt[1], r: 45, t: dur, reason });
    for (let i = 0; i < 6; i++) { const s = Math.max(0, Math.min(q.e.L - 1, q.s + (Math.random() - .5) * 60)); this.spawnOn(q.ei, s, Math.random() < .5 ? 1 : -1, 0); }
    this.game.toast(`Traffic ahead: ${reason}`, 'warn');
  }
  maybeWork(dt, player, route) {
    if (!this.quiet) this.workTimer -= dt;
    for (const w of [...this.works]) if (Math.hypot(w.x - player.x, w.z - player.z) > 1600) this.removeWork(w);
    if (this.quiet || this.workTimer > 0 || !route || this.works.length >= 3) return;
    this.workTimer = 30 + Math.random() * 25;
    const pt = pointAhead(route, player, 350 + Math.random() * 700); if (!pt) return;
    const q = this.world.roadQuery(pt[0], pt[1], 20); if (!q || q.e.L < 50 || ['service', 'track'].includes(q.e.c)) return;
    if (this.works.some(w => w.ei === q.ei)) return;
    const e = q.e, s0 = Math.max(5, q.s - 30), s1 = Math.min(e.L - 5, q.s + 30), side = Math.random() < .5 ? 1 : -1;
    const w = { ei: q.ei, s0, s1, x: q.px, z: q.pz, cones: [] };
    for (let s = s0; s <= s1; s += 5) {
      const p = this.world.pointOnEdge(e, s, 1); const off = side * e.w / 4;
      const mesh = new THREE.Mesh(coneGeo, coneMat); const cxp = p.x - p.dz * off, czp = p.z + p.dx * off; mesh.position.set(cxp, this.world.h(cxp, czp) + 0.25, czp); this.scene.add(mesh);
      const c = { mesh, vx: 0, vy: 0, vz: 0, hit: false }; this.cones.push(c); w.cones.push(c);
    }
    w.sign = textSprite('ROAD WORK - sponsored by CSV Fiber', '#ff8a00', '#111', 768); w.sign.scale.set(10, 1.7, 1);
    const p = this.world.pointOnEdge(e, s0, 1); w.sign.position.set(p.x, this.world.h(p.x, p.z) + 3.4, p.z); this.scene.add(w.sign);
    this.works.push(w);
  }
  removeWork(w) {
    this.scene.remove(w.sign); for (const c of w.cones) { this.scene.remove(c.mesh); this.cones.splice(this.cones.indexOf(c), 1); }
    this.works.splice(this.works.indexOf(w), 1);
  }

  honk(player) {
    let n = 0;
    for (const c of this.cars) {
      const dx = c.x - player.x, dz = c.z - player.z, d = Math.hypot(dx, dz); if (d > 30 || c.state !== 'drive') continue;
      if (dx * player.fx + dz * player.fz < 0) continue;
      if (Math.random() < 0.55) { c.yieldT = 4; } else { this.addAnger(c, 30, 'honked at'); } n++;
    }
    return n;
  }
  addAnger(c, amt, why) {
    if (c.state !== 'drive' || this.quiet) return;
    c.anger += amt * (this.game.shiny?.() ? 0.5 : 1);
    if (c.anger >= 100 && this.cars.filter(k => k.state === 'rage').length < 3) this.startRage(c, why);
    else if (c.anger >= 40 && !c.bubble) this.bubble(c, ['Hey!!', 'Seriously?', 'HONK HONK', 'Unbelievable.'][Math.floor(Math.random() * 4)], '#f5a623', 2);
  }
  calm(c) { this.remove(c); }
  startRage(c, why) {
    c.state = 'rage'; c.rageT = 32; c.speed = Math.max(c.speed, 10);
    c.mesh.userData.bodyMat.color.setHex(0xd01818); c.mesh.userData.bodyMat.emissive = new THREE.Color(0x400000);
    this.bubble(c, SHOUTS[Math.floor(Math.random() * SHOUTS.length)], '#d11', 3);
    this.game.toast(`ROAD RAGE! The ${c.name} you ${why} is coming for you!`, 'bad');
    this.game.sfx('rage'); this.game.kidSay('rage');
  }
  // the lava starts: cars still far off that would come head-on down the way out are gone, the ones in sight stay
  clearAhead(route, player) {
    const at = [100, 200, 300, 400, 500, 600, 700].map(d => [pointAhead(route, player, d), pointAhead(route, player, d + 15)]).filter(a => a[0] && a[1]);
    for (const c of [...this.cars]) { if (Math.hypot(c.x - player.x, c.z - player.z) < 110) continue; const n = at.find(([a]) => Math.hypot(a[0] - c.x, a[1] - c.z) < 60); if (n && (n[1][0] - n[0][0]) * c.hx + (n[1][1] - n[0][1]) * c.hz < 0) this.remove(c); }
  }
  bubble(c, text, bg, t) {
    if (c.bubble) c.mesh.remove(c.bubble);
    c.bubble = textSprite(text, bg); c.bubble.position.set(0, 3.6, 0); c.mesh.add(c.bubble); c.bubbleT = t;
  }

  update(dt, player, route) {
    const W = this.world;
    // jams & works
    for (const j of this.jams) j.t -= dt; this.jams = this.jams.filter(j => j.t > 0);
    this.maybeJam(dt, player, route); this.maybeWork(dt, player, route);
    // spawn
    let tries = 4;
    while (this.cars.length < (this.quiet ? this.target * 0.6 : this.target) && tries-- > 0) {
      let ei, s, along = null;
      if (route && Math.random() < 0.5) {
        const pt = pointAhead(route, player, 120 + Math.random() * 380); if (!pt) continue;
        const q = W.roadQuery(pt[0], pt[1], 15); if (!q) continue; ei = q.ei; s = q.s; if (this.quiet) along = pointAhead(route, { x: pt[0], z: pt[1] }, 15);
      } else {
        const near = W.edgesNear(player.x, player.z, 360); if (!near.length) break;
        ei = near[Math.floor(Math.random() * near.length)]; s = Math.random() * W.edges[ei].L;
      }
      const e = W.edges[ei]; if (['service', 'track'].includes(e.c) && Math.random() < 0.85) continue;
      const p = W.pointOnEdge(e, s, 1); const d = Math.hypot(p.x - player.x, p.z - player.z);
      if (d < 110 || d > 480) continue;
      const dir = along ? ((along[0] - p.x) * p.dx + (along[1] - p.z) * p.dz >= 0 ? 1 : -1) : Math.random() < .5 ? 1 : -1; this.spawnOn(ei, dir > 0 ? s : e.L - s, dir, CLASS_SPEED[e.c] * 0.8);
    }
    const inJam = (x, z) => this.jams.some(j => (x - j.x) ** 2 + (z - j.z) ** 2 < j.r * j.r);
    for (const c of [...this.cars]) {
      const dP = Math.hypot(c.x - player.x, c.z - player.z);
      if (c.wreck) { c.wreck.t -= dt; if (c.wreck.t <= 0) this.remove(c); continue; } // physics owns wrecked cars
      if (c.state === 'drive' && dP > 520) { this.remove(c); continue; }
      if (c.bubbleT !== undefined) { c.bubbleT -= dt; if (c.bubbleT <= 0 && c.bubble) { c.mesh.remove(c.bubble); c.bubble = null; } }
      c.missCool -= dt; c.yieldT -= dt;
      if (c.state === 'drive') {
        const e = W.edges[c.ei];
        let target = (e.s ? e.s * 0.447 : CLASS_SPEED[e.c]) * (0.85 + (c.color % 7) * 0.03) * this.pace; // careful in bad weather
        if (inJam(c.x, c.z)) target = 0;
        const wk = this.works.find(w => w.ei === c.ei && c.s > (c.dir > 0 ? w.s0 : e.L - w.s1) - 15 && c.s < (c.dir > 0 ? w.s1 : e.L - w.s0)); if (wk) target = Math.min(target, 4);
        if (c.yieldT > 0) target = Math.min(target, 4);
        // look ahead for cars and the player
        let blockedByPlayer = false, tie = false; // tie: held up by a car from another direction, which may be waiting for this one
        const check = (ox, oz, isPlayer, o) => {
          const dx = ox - c.x, dz = oz - c.z, ahead = dx * c.hx + dz * c.hz; if (ahead <= 0 || ahead > 18) return;
          const lat = Math.abs(-dx * c.hz + dz * c.hx); if (lat > 2.0) return;
          target = Math.min(target, Math.max(0, (ahead - 6.5) * 1.1)); if (isPlayer && ahead < 10) blockedByPlayer = true;
          if (o && ahead < 9 && !o.wreck && o.hx * c.hx + o.hz * c.hz < 0.7 && !inJam(o.x, o.z)) tie = true;
        };
        let turn = true; // one car at a time breaks a tie
        for (const o of this.cars) if (o !== c && Math.abs(o.x - c.x) < 20 && Math.abs(o.z - c.z) < 20) { if (!(c.passT > 0)) check(o.x, o.z, false, o); if (o.passT > 0) turn = false; }
        check(player.x, player.z, true);
        c.passT = Math.max(0, (c.passT || 0) - dt); c.backT = Math.max(0, (c.backT || 0) - dt);
        const nose = blockedByPlayer && player.fx * c.hx + player.fz * c.hz < 0.3; // face to face with the player
        c.still = c.speed < 0.6 && (tie || nose) ? (c.still || 0) + dt : 0;
        if (c.still > 2) { if (nose) { c.backT = 2.2; c.still = 0; } else if (turn) { c.passT = 3.5; c.still = 0; } }
        if (c.backT > 0 && !this.cars.some(o => { if (o === c) return false; const dx = o.x - c.x, dz = o.z - c.z, b = -dx * c.hx - dz * c.hz; return b > 0 && b < 8 && Math.abs(-dx * c.hz + dz * c.hx) < 2; })) target = c.s > 6 ? -3 : 0;
        if (blockedByPlayer && player.speed < 2) { c.blocked += dt; if (c.blocked > 3) { c.blocked = 0; this.addAnger(c, 25, 'blocked'); this.game.sfx('honkNPC', dP); } }
        const a = target - c.speed; c.speed += Math.max(-9 * dt, Math.min(3 * dt, a));
        c.s += c.speed * dt;
        let guard = 0; while (c.s > W.edges[c.ei].L && guard++ < 4) { const over = c.s - W.edges[c.ei].L; if (!this.nextEdge(c)) { c.dir *= -1; c.s = 0; } c.s += over; }
        this.place(c);
        // near-miss detection (player whooshing past)
        const gap = carGap(player, c); if (gap > 0.15 && gap < 1.4 && player.speed > 13 && c.missCool <= 0) { c.missCool = 3; this.game.nearMiss(c); this.addAnger(c, 34, 'nearly hit'); }
      } else if (c.state === 'rage') {
        c.rageT -= dt; c.throwT -= dt; c.shoutT -= dt;
        const tx = player.x + player.vx * 0.6, tz = player.z + player.vz * 0.6;
        let dx = tx - c.x, dz = tz - c.z; const d = Math.hypot(dx, dz) || 1; dx /= d; dz /= d;
        const cross = c.hx * dz - c.hz * dx, turn = Math.max(-1.8, Math.min(1.8, cross * 4)) * dt;
        const ang = Math.atan2(c.hx, c.hz) - turn; c.hx = Math.sin(ang); c.hz = Math.cos(ang);
        const maxS = Math.max(18, player.maxSpeed * 0.86);
        c.speed += Math.min(7 * dt, maxS - c.speed);
        let nx = c.x + c.hx * c.speed * dt, nz = c.z + c.hz * c.speed * dt;
        const q = W.roadQuery(nx, nz, 12); if (!q || q.d > q.e.w / 2 + 1) c.speed *= (1 - 0.6 * dt);
        const hit = W.collideBuildings(nx, nz, 1.8); if (hit) { nx = hit.x; nz = hit.z; c.speed *= 0.5; }
        c.x = nx; c.z = nz;
        // brawl: when he's right next to you and you're (nearly) stopped, he gets out
        if (dP < 9 && player.speed < 5) { c.closeT = (c.closeT || 0) + dt; if (c.closeT > 1.0) { this.game.brawl(c); continue; } } else c.closeT = 0;
        if (c.throwT <= 0 && d < 40) { c.throwT = 5 + Math.random() * 3; this.throwShake(c, player); }
        if (c.shoutT <= 0) { c.shoutT = 5; this.bubble(c, SHOUTS[Math.floor(Math.random() * SHOUTS.length)], '#d11', 2.5); this.game.sfx('honkNPC', dP); }
        if (dP > 230 || c.rageT <= 0) { this.game.toast(dP > 230 ? `You lost the ${c.name}! +$15 escape bonus` : `The ${c.name} gave up and went home.`, 'good'); if (dP > 230) this.game.addMoney(15); this.remove(c); continue; }
      }
      const gy = W.h(c.x, c.z); c.mesh.position.set(c.x, gy + 0.25, c.z); c.mesh.rotation.order = 'YXZ'; c.mesh.rotation.y = Math.atan2(c.hx, c.hz);
      c.mesh.rotation.x = -Math.atan((W.h(c.x + c.hx * 2, c.z + c.hz * 2) - W.h(c.x - c.hx * 2, c.z - c.hz * 2)) / 4);
      if (this.lava > gy + 0.3) { // caught by the lava: the car floats like a toy boat until it drains
        if (!c.float) { c.float = 1; if (dP < 90) this.bubble(c, FLOATS[Math.floor(Math.random() * FLOATS.length)], '#ff7a1a', 4); }
        c.speed = 0; const t = performance.now() / 1000 + c.color; c.mesh.position.y = Math.max(gy + 0.25, this.lava - 0.35 + Math.sin(t * 1.7) * 0.12); c.mesh.rotation.x = Math.sin(t * 1.3) * 0.07; c.mesh.rotation.z = Math.cos(t * 1.1) * 0.08;
      } else if (c.float) { c.float = 0; c.mesh.rotation.z = 0; }
      if (c.state === 'rage') c.mesh.userData.bodyMat.emissive.setHex(Math.sin(performance.now() / 90) > 0 ? 0x600000 : 0x100000);
    }
    // cones
    for (const k of this.game.phys ? [] : this.cones) {
      if (!k.hit) { if (Math.hypot(k.mesh.position.x - player.x, k.mesh.position.z - player.z) < 2.2 && player.speed > 3) { k.hit = true; k.vx = player.vx * 0.8 + (Math.random() - .5) * 4; k.vz = player.vz * 0.8 + (Math.random() - .5) * 4; k.vy = 6 + Math.random() * 4; this.game.coneHit(); } continue; }
      k.vy -= 20 * dt; k.mesh.position.x += k.vx * dt; k.mesh.position.z += k.vz * dt; const g = W.h(k.mesh.position.x, k.mesh.position.z) + 0.25;
      k.mesh.position.y = Math.max(g, k.mesh.position.y + k.vy * dt);
      k.mesh.rotation.x += dt * 8; if (k.mesh.position.y <= g) { k.vx *= 0.9; k.vz *= 0.9; k.vy = 0; }
    }
    // milkshakes
    for (const s of [...this.shakes]) {
      s.t += dt; s.vy -= 14 * dt; s.mesh.position.x += s.vx * dt; s.mesh.position.y += s.vy * dt; s.mesh.position.z += s.vz * dt;
      if (Math.hypot(s.mesh.position.x - player.x, s.mesh.position.z - player.z) < 2.6 && s.mesh.position.y - (player.y || 0) < 3) { this.game.splat(); this.scene.remove(s.mesh); this.shakes.splice(this.shakes.indexOf(s), 1); continue; }
      if (s.mesh.position.y < W.h(s.mesh.position.x, s.mesh.position.z) || s.t > 4) { this.scene.remove(s.mesh); this.shakes.splice(this.shakes.indexOf(s), 1); }
    }
  }
  throwShake(c, player) {
    const mesh = new THREE.Mesh(shakeGeo, shakeMat); mesh.position.set(c.x, this.world.h(c.x, c.z) + 2, c.z); this.scene.add(mesh);
    const T = 1.1, tx = player.x + player.vx * T, tz = player.z + player.vz * T;
    this.shakes.push({ mesh, t: 0, vx: (tx - c.x) / T, vz: (tz - c.z) / T, vy: 7 });
    this.bubble(c, 'EAT MY MILKSHAKE!', '#d11', 2);
  }
  remove(c) { this.scene.remove(c.mesh); this.cars.splice(this.cars.indexOf(c), 1); }
}

// point on route polyline ~dist meters ahead of the player
export function pointAhead(route, player, dist) {
  const pts = route.pts; let bi = 0, bd = Infinity;
  for (let i = 0; i < pts.length; i++) { const d = (pts[i][0] - player.x) ** 2 + (pts[i][1] - player.z) ** 2; if (d < bd) { bd = d; bi = i; } }
  let acc = 0;
  for (let i = bi + 1; i < pts.length; i++) { acc += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); if (acc >= dist) return pts[i]; }
  return null;
}

// distance between two cars' outlines (approximated by 3 circles each along the body)
export function carCircles(x, z, fx, fz, len = 4.6, r = 1.08) {
  const o = len / 2 - r; return [[x + fx * o, z + fz * o], [x, z], [x - fx * o, z - fz * o]];
}
export function carGap(p, c) {
  const A = carCircles(p.x, p.z, p.fx, p.fz, p.len || 4.6), B = carCircles(c.x, c.z, c.hx, c.hz);
  let best = Infinity; for (const a of A) for (const b of B) best = Math.min(best, Math.hypot(a[0] - b[0], a[1] - b[1]));
  return best - 2.16;
}

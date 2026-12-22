// Grass: a patch of real blades that travels with the car. Only on lawns and verges: never on roads, drives, roofs, trails or water.
import * as THREE from 'three';
import { uT, uN, uLv, uLm, uW, uG, NOISE, RIVER } from './gfx.js';

const CELL = 8, MASK = 300;
const lin = v => Math.pow(v / 255, 2.2);

// one 300 m square as 300 x 300 pixels: colour = the lawn's own colour, alpha 0 = something hard is there
function maskOf(world, t) {
  const T = world.tileSize, X = t.x * T, Z = t.z * T, k = MASK / T, cv = document.createElement('canvas'), d = t.d; cv.width = cv.height = MASK;
  const g = cv.getContext('2d', { willReadFrequently: true }); g.fillStyle = 'rgb(86,104,50)'; g.fillRect(0, 0, MASK, MASK);
  if (d.ph) { g.globalAlpha = d.wild ? 0.4 : 0.8; g.drawImage(d.ph.img, d.ph.sx, d.ph.sy, d.ph.sw, d.ph.sw, 0, 0, MASK, MASK); g.globalAlpha = 1; }
  g.globalCompositeOperation = 'destination-out'; g.fillStyle = g.strokeStyle = '#000'; g.lineJoin = g.lineCap = 'round';
  for (const ei of world.edgesNear(X + T / 2, Z + T / 2, T * 0.72)) { const e = world.edges[ei]; g.lineWidth = (e.w + 2.4) * k; g.beginPath(); e.p.forEach((p, i) => i ? g.lineTo((p[0] - X) * k, (p[1] - Z) * k) : g.moveTo((p[0] - X) * k, (p[1] - Z) * k)); g.stroke(); }
  g.lineWidth = 1.1 * k;
  for (const q of d.g || []) { g.beginPath(); for (let r = 1; r < q.length; r++) { const a = q[r]; g.moveTo(a[0] / 10 * k, a[1] / 10 * k); for (let i = 2; i < a.length; i += 2) g.lineTo(a[i] / 10 * k, a[i + 1] / 10 * k); g.closePath(); } g.fill('evenodd'); g.stroke(); }
  for (const b of d.b || []) { g.beginPath(); b.p.forEach((p, i) => i ? g.lineTo((p[0] - X) * k, (p[1] - Z) * k) : g.moveTo((p[0] - X) * k, (p[1] - Z) * k)); g.closePath(); g.fill(); g.stroke(); }
  for (const p of d.pools || []) { g.beginPath(); g.ellipse((p.x - X) * k, (p.z - Z) * k, (p.a + 2) * k, (p.b + 2) * k, p.r, 0, 7); g.fill(); }
  world.trails?.paint(g, X, Z, T, k);
  return g.getImageData(0, 0, MASK, MASK).data;
}

function tuft() { // three crossed cards, 1 m wide and 1 m tall before scaling
  const P = [], U = []; for (let i = 0; i < 3; i++) { const a = i * Math.PI / 3 + 0.2, c = Math.cos(a) / 2, s = Math.sin(a) / 2; for (const [u, v] of [[-1, 0], [1, 0], [1, 1], [-1, 0], [1, 1], [-1, 1]]) { P.push(c * u, v, s * u); U.push(u / 2 + 0.5, v); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(P.map((_, i) => i % 3 === 1 ? 1 : 0), 3)); return g;
}
function blades() {
  const W = 128, H = 64, cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d'); let s = 9; const R = () => (s = s * 16807 % 2147483647) / 2147483647;
  for (let i = 0; i < 46; i++) { const x = 8 + R() * (W - 16), h = H * (0.45 + 0.5 * R()), l = (R() - 0.5) * 26, w = 1.6 + R() * 1.6, v = 175 + R() * 80 | 0; g.fillStyle = `rgb(${v},${v},${v * 0.9 | 0})`; g.beginPath(); g.moveTo(x - w, 0); g.quadraticCurveTo(x - w * 0.6 + l * 0.2, h * 0.6, x + l, h); g.quadraticCurveTo(x + w * 0.6 + l * 0.3, h * 0.6, x + w, 0); g.fill(); }
  const im = g.getImageData(0, 0, W, H), d = im.data; for (let i = 0; i < d.length; i += 4) if (d[i + 3] < 8) { d[i] = d[i + 1] = d[i + 2] = 210; d[i + 3] = 1; } g.putImageData(im, 0, 0);
  const t = new THREE.CanvasTexture(cv); t.flipY = false; t.anisotropy = 4; return t;
}

export class Grass {
  constructor(scene, world, { touch = false, shadows = false } = {}) {
    this.world = world; this.R = touch ? 3 : 5; this.per = touch ? 130 : 260; this.on = true; this.cells = new Map(); this.free = []; this.masks = new WeakMap(); this.q = [];
    const reach = this.reach = (this.R - 0.4) * CELL, n = this.max = (2 * this.R + 1) ** 2, mat = new THREE.MeshLambertMaterial({ map: blades(), alphaTest: 0.4, side: THREE.DoubleSide }), uCar = this.uCar = { value: new THREE.Vector3() };
    mat.onBeforeCompile = sh => { sh.uniforms.uT = uT; sh.uniforms.uCar = uCar; Object.assign(sh.uniforms, { uN, uLv, uLm, uW, uG });
      sh.vertexShader = 'uniform float uT; uniform vec3 uCar; varying float vH; varying float vSn;\n' + NOISE + RIVER + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        { vec3 o = instanceMatrix[3].xyz; float d = distance(o.xz, uCar.xz), k = 1.0 - smoothstep(${(reach * 0.55).toFixed(1)}, ${reach.toFixed(1)}, d); transformed.y *= k * (1.0 - 0.75 * smoothstep(0.1, 0.6, uW.x)); vH = position.y; vSn = snowAt(o.xz, uW.x * 1.32);
          float w = sin(uT * 1.7 + o.x * 0.35 + o.z * 0.21) * 0.10 + sin(uT * 3.9 + o.x * 1.7) * 0.04; transformed.x += w * position.y; if (k <= 0.0 || (uLv.x > 0.0 && river(o.xz) > -0.03)) transformed = vec3(0.0); }`);
      sh.fragmentShader = 'varying float vH; varying float vSn; uniform vec4 uW;\n' + sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb *= 0.86 + 0.32 * vH; diffuseColor.rgb = mix(diffuseColor.rgb, dot(diffuseColor.rgb, vec3(0.3,0.6,0.1)) * vec3(1.42,1.05,0.60), uW.z); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.74,0.79,0.87), vSn * 0.85);').replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal);'); };
    this.mesh = new THREE.InstancedMesh(tuft(), mat, n * this.per); this.mesh.setColorAt(0, new THREE.Color()); this.mesh.frustumCulled = false; this.mesh.receiveShadow = shadows; this.mesh.castShadow = false;
    this.mesh.instanceMatrix.array.fill(0); for (let i = 0; i < n; i++) this.free.push(i); scene.add(this.mesh);
  }
  setOn(v) { this.on = v; this.mesh.visible = v; }
  mask(t) { let m = this.masks.get(t.d); if (!m || m.ph !== t.d.ph) this.masks.set(t.d, m = { ph: t.d.ph, px: maskOf(this.world, t) }); return m.px; }
  fill(slot, cx, cz) {
    const w = this.world, T = w.tileSize, M = this.mesh.instanceMatrix.array, C = this.mesh.instanceColor.array, t = w.tiles.get(Math.floor((cx + .5) * CELL / T) + ',' + Math.floor((cz + .5) * CELL / T)); if (!t || !t.d) return false;
    const px = this.mask(t); let s = ((cx * 73856093) ^ (cz * 19349663)) & 0x7fffffff | 1; const R = () => (s = (s * 48271) % 2147483647) / 2147483647, X = t.x * T, Z = t.z * T;
    for (let i = 0; i < this.per; i++) {
      const o = (slot * this.per + i) * 16, x = (cx + R()) * CELL, z = (cz + R()) * CELL, a = R() * 6.283, r = R(), u = Math.floor((x - X) / T * MASK), v = Math.floor((z - Z) / T * MASK), p = (v * MASK + u) * 4;
      if (u < 0 || v < 0 || u >= MASK || v >= MASK || px[p + 3] < 250 || w.inWater(x, z)) { M.fill(0, o, o + 16); continue; }
      const wild = Math.sin(x * 0.031 + 1.3) * Math.sin(z * 0.027) * 0.5 + 0.5, h = (0.08 + 0.18 * wild * wild) * (0.45 + 1.1 * r * r), b = 0.4 + 0.3 * R(), c = Math.cos(a) * b, n = Math.sin(a) * b;
      M[o] = c; M[o + 1] = 0; M[o + 2] = -n; M[o + 3] = 0; M[o + 4] = 0; M[o + 5] = h; M[o + 6] = 0; M[o + 7] = 0; M[o + 8] = n; M[o + 9] = 0; M[o + 10] = c; M[o + 11] = 0; M[o + 12] = x; M[o + 13] = w.h(x, z) - 0.03; M[o + 14] = z; M[o + 15] = 1;
      const q = (slot * this.per + i) * 3, l = 2.0 * (0.82 + 0.36 * R()); C[q] = lin(px[p]) * l * 0.98; C[q + 1] = lin(px[p + 1]) * l * 1.08; C[q + 2] = lin(px[p + 2]) * l * 0.8;
    }
    this.mesh.instanceMatrix.addUpdateRange(slot * this.per * 16, this.per * 16); this.mesh.instanceColor.addUpdateRange(slot * this.per * 3, this.per * 3); return true;
  }
  update(x, z) {
    if (!this.on) return; this.uCar.value.set(x, 0, z); const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL), R = this.R;
    const im = this.mesh.instanceMatrix, ic = this.mesh.instanceColor; let n = 0;
    for (const [k, c] of this.cells) if (Math.abs(c.x - cx) > R || Math.abs(c.z - cz) > R || (c.d && this.world.tiles.get(c.t)?.d.ph !== c.d.ph)) { this.cells.delete(k); this.free.push(c.slot); im.array.fill(0, c.slot * this.per * 16, (c.slot + 1) * this.per * 16); im.addUpdateRange(c.slot * this.per * 16, this.per * 16); n++; }
    const want = []; for (let i = -R; i <= R; i++) for (let j = -R; j <= R; j++) if (i * i + j * j <= R * R + 1 && !this.cells.has((cx + i) + ',' + (cz + j))) want.push([i * i + j * j, cx + i, cz + j]);
    want.sort((a, b) => a[0] - b[0]); const t0 = performance.now();
    for (const [, i, j] of want) { if (performance.now() - t0 > 1.5 || !this.free.length) break; const slot = this.free.pop(); if (this.fill(slot, i, j)) { const T = this.world.tileSize, t = Math.floor((i + .5) * CELL / T) + ',' + Math.floor((j + .5) * CELL / T); this.cells.set(i + ',' + j, { x: i, z: j, slot, t, d: { ph: this.world.tiles.get(t).d.ph } }); n++; } else { this.free.push(slot); } }
    if (n) { im.needsUpdate = true; ic.needsUpdate = true; }
  }
}

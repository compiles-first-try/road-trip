// "The floor is lava!" A kid yells it, lava rises over the low ground, and the family drives to real high ground.
// It chases the car: the surface stays a few metres under the lowest road that is still ahead, so it is always close behind but never cuts off the suggested way.
import * as THREE from 'three';
import { uT, uN, uLv, uLm, riverAt, NOISE, LAVA } from './gfx.js';

const HEAD = 12, AHEAD = 6, UTURN = 9, CHASE = 5, DRAIN = 5; // seconds: head start, until a driver reacts, for turning around; metres under a fast driver; seconds to drain
const HILLY = { climb: 8, under: 9, last: 3, dip: 9, T: 90 }, FLAT = { climb: 3, under: 4, last: 1.2, dip: 4, T: 70 }; // flat towns get a smaller, shorter flood
const NO = new Set(['service', 'track', 'path']);

export class Lava {
  constructor(scene, world) {
    this.world = world; this.on = false; this.level = -1e9;
    const mat = new THREE.ShaderMaterial({
      fog: true, uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uT, uN },
      vertexShader: '#include <fog_pars_vertex>\nvarying vec2 vP; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vP = w.xz; vec4 mvPosition = viewMatrix * w; gl_Position = projectionMatrix * mvPosition;\n#include <fog_vertex>\n}',
      fragmentShader: '#include <fog_pars_fragment>\nuniform float uT; varying vec2 vP;\n' + NOISE + LAVA + `
        void main(){ gl_FragColor = vec4(lavaCol(vP, vFogDepth), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(new THREE.CircleGeometry(5200, 48).rotateX(-Math.PI / 2), mat); this.mesh.visible = false; this.mesh.frustumCulled = false; scene.add(this.mesh);
    const cv = this.map = document.createElement('canvas'); cv.width = cv.height = 256; this.g = cv.getContext('2d'); this.tex = new THREE.CanvasTexture(cv); this.tex.flipY = false; this.tex.generateMipmaps = false; this.tex.minFilter = THREE.LinearFilter;
  }

  // rivers of lava break out of the yards and fields beside the roads, so the road is a bridge between them. Roads and the top of the refuge hill stay dry
  rivers(P) {
    const S = 760, n = 256, k = n / S, ox = Math.round(P.x / 8) * 8 - S / 2, oz = Math.round(P.z / 8) * 8 - S / 2, g = this.g, W = this.world, [rx, rz] = W.nodes[this.p.node];
    if (this.mx !== undefined && Math.hypot(P.x - this.mx, P.z - this.mz) < 90) return; this.mx = P.x; this.mz = P.z;
    g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#000'; g.fillRect(0, 0, n, n); g.setTransform(k, 0, 0, k, -ox * k, -oz * k); g.lineCap = g.lineJoin = 'round';
    const es = W.edgesNear(P.x, P.z, S * 0.72).map(i => W.edges[i]);
    for (const [extra, c] of [[10, 80], [7, 170], [4.5, 255]]) { g.strokeStyle = g.fillStyle = `rgb(${c},${c},${c})`; for (const e of es) { g.lineWidth = e.w + extra; g.beginPath(); e.p.forEach((q, i) => i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1])); g.stroke(); } for (const [x, z] of [[rx, rz], ...(this.ownAt ? [this.ownAt] : [])]) { g.beginPath(); g.arc(x, z, 28 + extra, 0, 7); g.fill(); } }
    this.tex.needsUpdate = true; uLm.value = this.tex; uLv.value.set(uLv.value.x, ox, oz, S);
  }
  // is the car standing in one of the rivers? Never within 3 m of a road
  inRiver(P) {
    if (this.ownAt && Math.hypot(P.x - this.ownAt[0], P.z - this.ownAt[1]) < 32) return false; // the lava cools around a car on its own hill
    if (uLv.value.x <= 0 || riverAt(P.x, P.z) < 0.03) return false; const q = this.world.roadQuery(P.x, P.z, 30), [rx, rz] = this.world.nodes[this.p.node];
    return (!q || q.d > q.e.w / 2 + 6.5) && Math.hypot(P.x - rx, P.z - rz) > 38;
  }

  // Roads that can be reached from the car, shortest first: Map node -> { d, prev, ei, dir, lo }. Both ends of the car's own road are starts; turning around costs extra.
  reach(P, max) {
    const W = this.world, q = W.roadQuery(P.x, P.z, 30); if (!q || q.e.c === 'track') return null;
    const [x1, z1] = q.e.p[q.si - 1], [x2, z2] = q.e.p[q.si], fwd = (x2 - x1) * P.fx + (z2 - z1) * P.fz >= 0, seen = new Map(), heap = [];
    const push = o => { let i = heap.length; heap.push(o); while (i) { const p = (i - 1) >> 1; if (heap[p].d <= o.d) break; heap[i] = heap[p]; i = p; } heap[i] = o; };
    const pop = () => { const top = heap[0], o = heap.pop(); if (heap.length) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1].d < heap[c].d) c++; if (heap[c].d >= o.d) break; heap[i] = heap[c]; i = c; } heap[i] = o; } return top; };
    push({ n: q.e.b, d: q.e.L - q.s + (fwd ? 0 : 70), prev: null, ei: q.ei, dir: 1, s0: q.s, turn: !fwd }); if (!q.e.o) push({ n: q.e.a, d: q.s + (fwd ? 70 : 0), prev: null, ei: q.ei, dir: -1, s0: q.e.L - q.s, turn: fwd });
    while (heap.length) {
      const o = pop(); if (seen.has(o.n)) continue; seen.set(o.n, o);
      for (const a of W.adj[o.n]) { const e = W.edges[a.e]; if (a.against || a.e === o.ei || NO.has(e.c) || seen.has(a.to) || o.d + e.L > max) continue; push({ n: a.to, d: o.d + e.L, prev: o, ei: a.e, dir: a.dir }); }
    }
    return { seen, start: q };
  }
  // the way to a node as a GPS route, plus its height every few metres. fine = exact road heights, otherwise the coarse ground
  way(o, fine, start) {
    const W = this.world, chain = []; for (let k = o; k; k = k.prev) chain.unshift(k);
    const steps = chain.map(k => ({ e: k.ei, dir: k.dir })), pts = [], prof = []; let s = 0;
    for (const k of chain) {
      const e = W.edges[k.ei], seq = k.dir > 0 ? e.p : [...e.p].reverse(); for (let i = pts.length ? 1 : 0; i < seq.length; i++) pts.push(seq[i]);
      const from = k.s0 || 0, step = fine ? 6 : 20; for (let t = from; ; t += step) { const u = Math.min(t, e.L), p = W.pointOnEdge(e, u, k.dir); prof.push([s + u - from, fine ? W.profY(e, k.dir > 0 ? u : e.L - u) : W.hRaw(p.x, p.z), p.x, p.z]); if (t >= e.L) break; }
      s += e.L - from;
    }
    return { route: { steps, pts, len: pts.reduce((a, p, i) => i ? a + Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) : 0, 0) }, prof: Object.assign(prof, { x0: start.px, z0: start.pz }), len: s, turn: !!chain[0].turn };
  }
  // best refuge from here. v = calm average speed (m/s)
  async find(P, v, home) {
    const W = this.world;
    for (const K of [HILLY, FLAT]) {
      const R = this.reach(P, v * K.T * 0.75); if (!R) return null; const y0 = W.hRaw(R.start.px, R.start.pz), D0 = home ? Math.hypot(home.x - P.x, home.z - P.z) : 0, c = [];
      for (const o of R.seen.values()) {
        if (o.d < v * K.T * 0.25) continue; const [x, z] = W.nodes[o.n], up = W.hRaw(x, z) - y0; if (up < K.climb) continue;
        let a = o; while (a.prev) a = a.prev; // starting with a U-turn is confusing: only for a much better hill
        c.push({ o, up, score: Math.min(up, 30) - (a.turn ? 14 : 0) - Math.abs(o.d / (v * K.T) - 0.5) * 12 - (home ? (Math.hypot(home.x - x, home.z - z) - D0) * 0.006 : 0) });
      }
      c.sort((a, b) => b.score - a.score); for (const k of c.slice(0, 40)) k.score -= Math.max(0, y0 - Math.min(...this.way(k.o, false, R.start).prof.map(p => p[1])) - 2) * 1.5;
      c.sort((a, b) => b.score - a.score);
      for (const k of c.slice(0, 4)) {
        if (k.score < K.climb - 12) break; const rough = this.way(k.o, false, R.start); await Promise.all(rough.route.pts.filter((p, i) => i % 3 === 0).map(p => W.ensureDem(p[0], p[1])));
        const w = this.way(k.o, true, R.start), base = w.prof[0][1], top = w.prof[w.prof.length - 1][1]; if (top - base < K.climb * 0.85) continue;
        const plan = this.plan(w, base, top, v, K); if (plan) return plan;
      }
    }
    return null;
  }
  // low = lowest road still ahead at each point of the way; lv = level for a calm driver, second by second
  plan(w, base, top, v, K) {
    const pr = w.prof, low = new Float64Array(pr.length); let m = Infinity; for (let i = pr.length - 1; i >= 0; i--) low[i] = m = Math.min(m, pr[i][1]);
    if (base - low[0] > K.dip) return null; // the way first goes far down: the lava would have to start too deep
    const lv = []; let i = 0, L = low[0] - K.under;
    for (let t = 0; t <= K.T; t++) {
      const s = Math.max(0, t - AHEAD - (w.turn ? UTURN : 0)) * v; while (i < pr.length - 1 && pr[i + 1][0] <= s) i++;
      if (t > HEAD) L = Math.max(L, Math.min(L + 1.5, low[i] - K.under + (K.under - K.last) * Math.min(1, t / (K.T * 0.7)))); lv.push(L);
    }
    return { ...w, K, base, top, end: top - K.last, low, lv, v, node: this.endNode(w.route) };
  }
  endNode(r) { const s = r.steps[r.steps.length - 1], e = this.world.edges[s.e]; return s.dir > 0 ? e.b : e.a; }
  refugeName(p) {
    const W = this.world, last = W.edges[p.route.steps[p.route.steps.length - 1].e], n = last.n || W.adj[p.node].map(a => W.edges[a.e].n).find(Boolean); return n || last.r || 'the hill';
  }

  start(plan) { this.p = plan; this.on = true; this.t = 0; this.cook = 0; this.safeT = 0; this.at = 0; this.out = null; this.level = plan.lv[0] - 14; this.mesh.visible = true; this.mx = undefined; this.own = Infinity; this.ownAt = null; }
  stop() { this.on = false; this.out = null; this.level = -1e9; this.mesh.visible = false; uLv.value.x = 0; }
  get left() { return Math.max(0, this.p.K.T - this.t); }
  // gy = road height under the car. Returns 'wet' while the car stands in lava, 'win' or 'toast' once, when the round is decided
  update(dt, P, gy) {
    this.mesh.position.set(P.x, this.level, P.z); if (!this.on) return '';
    if (this.out) { uLv.value.x = Math.max(0, uLv.value.x - dt / DRAIN); this.level -= dt * this.fall; if ((this.outT -= dt) <= 0) this.stop(); return ''; }
    this.rivers(P); uLv.value.x = Math.min(1, this.t / HEAD * 0.8 + 0.15);
    this.t += dt; const lv = this.p.lv, i = Math.min(lv.length - 1, Math.floor(this.t)), K = this.p.K, pr = this.p.prof; let want = lv[i] + ((lv[i + 1] ?? lv[i]) - lv[i]) * (this.t % 1);
    let bd = 900, at = -1; for (let k = Math.max(0, this.at - 8); k < Math.min(pr.length, this.at + 30); k++) { const d = (pr[k][2] - P.x) ** 2 + (pr[k][3] - P.z) ** 2; if (d < bd) { bd = d; at = k; } }
    if (at >= 0) { this.at = Math.max(this.at, at); if (this.t > HEAD) want = Math.max(want, Math.min(this.p.end, this.p.low[at] - (at >= pr.length - 4 ? K.last : Math.min(CHASE, K.under)))); } // a quick driver is chased too
    // another hill is fine: when the car is off the suggested way but high enough, the lava stops short of where it is
    if (bd >= 900 && gy - this.p.base >= K.climb) { this.own = Math.min(this.own, gy - K.last); if (!this.ownAt || Math.hypot(P.x - this.ownAt[0], P.z - this.ownAt[1]) > 25) { this.ownAt = [P.x, P.z]; this.mx = undefined; } } else if (bd < 900) this.own = Infinity; want = Math.min(want, this.own);
    this.level += this.t < HEAD ? Math.max(0, Math.min(6, (want - this.level) / 2)) * dt : Math.max(0, Math.min(2.2, (want - this.level) / 1.5)) * dt; // swells up during the head start, then follows
    const wet = this.t > HEAD && (this.level > gy + 0.1 || this.inRiver(P)); this.cook = Math.max(0, this.cook + (wet ? dt : -dt * 0.5));
    this.safeT = !wet && gy > Math.min(this.own, this.p.end) + this.p.K.last * 0.5 && this.t > HEAD ? this.safeT + dt : 0;
    if (this.cook > 3) return this.finish('toast'); if (this.safeT > 5 || this.t >= this.p.K.T) return this.finish(wet ? 'toast' : 'win');
    return wet ? 'wet' : '';
  }
  // nearest dry spot of the suggested way, to put a toasted family down on: [x, z, dx, dz]
  dry() {
    const pr = this.p.prof; let k = this.at; while (k < pr.length - 1 && pr[k][1] < this.level + 0.4) k++; k = Math.min(k, pr.length - 2); let n = k + 1; while (n < pr.length - 1 && pr[n][0] - pr[k][0] < 4) n++; while (k > 0 && pr[n][0] - pr[k][0] < 4) k--; const a = pr[k], b = pr[n], l = Math.hypot(b[2] - a[2], b[3] - a[3]) || 1; return [a[2], a[3], (b[2] - a[2]) / l, (b[3] - a[3]) / l];
  }
  finish(r) { this.out = r; this.outT = DRAIN; this.fall = (this.level - this.p.lv[0] + 25) / DRAIN; return r; }
}
export { HEAD as LAVA_HEAD };

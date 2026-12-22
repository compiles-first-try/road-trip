// Graphics: small shaders added to three.js materials, detailed buildings, trees, ground paint, water and sky.
import * as THREE from 'three';

export const SUN_DIR = new THREE.Vector3(-0.55, 0.62, 0.56).normalize(); // afternoon sun from the south-west, ~38 degrees up
export const HORIZON = 0xc4d8e6;
export const uT = { value: 0 };                     // seconds, drives wind, ripples and clouds
const uSun = { value: SUN_DIR };

// phones get the same look with fewer noise layers
const LITE = typeof matchMedia !== 'undefined' && (matchMedia('(pointer:coarse)').matches || 'ontouchstart' in window || /[?&]touch/.test(location.search));
const uN = { value: (() => { const n = 256, d = new Uint8Array(n * n * 4); let s = 1234567; for (let i = 0; i < d.length; i++) { s = Math.imul(s ^ (s >>> 15), 2246822519) + 0x9e3779b9 | 0; d[i] = (s >>> 11) & 255; }
  const t = new THREE.DataTexture(d, n, n); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapNearestFilter; t.generateMipmaps = true; t.needsUpdate = true; return t; })() };
const NOISE = (LITE ? '#define LITE\n' : '') + `
float h21(vec2 p){ p = mod(p, 1024.0); vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
uniform sampler2D uN; // 256 x 256 random lattice: one texture read instead of four hashes, and mipmaps stop far shimmer
float vnoise(vec2 p){ vec2 i = floor(p), f = p - i; f = f*f*(3.0-2.0*f); return texture2D(uN, (i + f + 0.5) / 256.0).r; }
#ifdef LITE
float fbm(vec2 p){ return vnoise(p)*0.62 + vnoise(p*2.7+7.1)*0.32 + 0.03; }
#else
float fbm(vec2 p){ return vnoise(p)*0.5 + vnoise(p*2.03+7.1)*0.25 + vnoise(p*4.1+3.7)*0.125 + 0.0625; }
#endif
vec3 skyCol(vec3 r){ return mix(vec3(0.62,0.74,0.84), vec3(0.10,0.24,0.55), pow(clamp(r.y,0.0,1.0),0.55)); }
`;
// adds world position (vW) + world normal (vNw) to a built-in material and lets us edit its colour
let simple = false; // slow machines: autoQuality in main.js switches the costly surface detail off
export function setSimple() { simple = true; }
function patch(mat, key, { vHead = '', vMain = '', fHead = '', color = '', out = '', easy, uniforms = {} }) {
  mat.onBeforeCompile = sh => {
    if (simple && easy !== undefined) { color = easy; out = ''; }
    Object.assign(sh.uniforms, { uT, uSun, uN }, uniforms, mat.userData.u || {});
    sh.vertexShader = 'varying vec3 vW; varying vec3 vNw; uniform float uT; uniform vec3 uSun;\n' + vHead + '\n' + sh.vertexShader
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + vMain)
      .replace('#include <project_vertex>', `#include <project_vertex>
        vec4 wPos4 = vec4(transformed, 1.0); vec3 wNrm = objectNormal;
        #ifdef USE_INSTANCING
          wPos4 = instanceMatrix * wPos4; wNrm = mat3(instanceMatrix) * wNrm;
        #endif
        vW = (modelMatrix * wPos4).xyz; vNw = normalize(mat3(modelMatrix) * wNrm);`)
      // two-sided walls and roofs have no reliable outside: push the shadow lookup towards the sun, never into the building (it shadowed itself)
      .replace('#include <shadowmap_vertex>', 'if (dot(vNw, uSun) < 0.0) transformedNormal = -transformedNormal;\n#include <shadowmap_vertex>');
    sh.fragmentShader = 'varying vec3 vW; varying vec3 vNw; uniform float uT; uniform vec3 uSun;\n' + NOISE + fHead + '\n' + sh.fragmentShader
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + color)
      .replace('#include <opaque_fragment>', out + '\n#include <opaque_fragment>');
  };
  mat.customProgramCacheKey = () => key + (simple ? '-s' : '');
  return mat;
}

// ---------- buildings: siding, shingles, brick, glass, doors ----------
// aK = (kind, u, v). kinds: 0 plain, 1 siding, 2 shingles, 3 window, 4 brick, 5 flat roof, 6 door, 7 garage door, 8 shop glass
export function buildingMaterial() {
  return patch(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), 'rt-bld', {
    vHead: 'attribute vec3 aK; varying vec3 vK;', vMain: 'vK = aK;',
    fHead: `varying vec3 vK; float gGlass = 0.0;
      float band(float x, float w){ float f = fract(x), d = fwidth(x); return (1.0 - smoothstep(w, w + d + 0.02, f)) * (1.0 - smoothstep(0.25, 0.7, d)); }`,
    color: `
      { int k = int(vK.x + 0.5); vec3 n = normalize(vNw); float hz = max(0.001, length(n.xz)); vec2 tv = vec2(-n.z, n.x) / hz; float along = dot(vW.xz, tv);
        diffuseColor.rgb *= 0.94 + 0.12 * vnoise(vW.xz * 0.7 + vW.y * 0.9);
        if (k == 1) { diffuseColor.rgb *= 1.0 - 0.26 * band(vW.y / 0.22, 0.14);
          float fd = 1.0 - smoothstep(0.32, 0.36, vK.y); vec3 conc = vec3(0.36,0.35,0.33) * (0.85 + 0.3 * vnoise(vec2(along, vW.y) * 3.0)); diffuseColor.rgb = mix(diffuseColor.rgb, conc, fd);
          diffuseColor.rgb *= mix(0.74, 1.0, smoothstep(-0.4, 1.6, vK.y)); }
        else if (k == 2) { float v = vW.y / hz; float row = floor(v / 0.28); float off = h21(vec2(row, 3.0)); 
          float fade = 1.0 - smoothstep(0.25, 0.8, fwidth(v / 0.28));
          float tab = h21(vec2(floor(along / 0.33 + off * 3.0), row)); diffuseColor.rgb *= mix(1.0, 0.78 + 0.44 * tab, 0.75 * fade); diffuseColor.rgb *= 1.0 - 0.38 * band(v / 0.28, 0.16);
          diffuseColor.rgb *= 0.88 + 0.24 * fbm(vW.xz * 0.35); }
        else if (k == 3 || k == 8) { vec2 uv = vK.yz; float shop = k == 8 ? 1.0 : 0.0;
          float fr = k == 8 ? 0.045 : 0.13; float e = min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y) * (k == 8 ? 0.8 : 1.35));
          float mull = k == 8 ? 0.0 : max(1.0 - smoothstep(0.018, 0.03, abs(uv.x - 0.5)), 1.0 - smoothstep(0.022, 0.036, abs(uv.y - 0.5)));
          float glass = smoothstep(fr - 0.012, fr + 0.012, e) * (1.0 - mull);
          float cur = (1.0 - shop) * step(0.45, h21(floor(vW.xz * 0.31))) * smoothstep(0.32, 0.22, abs(uv.x - 0.5) * -1.0 + 0.5);
          vec3 inside = mix(vec3(0.035,0.05,0.07), vec3(0.55,0.52,0.46), cur * 0.7); inside = mix(inside, vec3(0.32,0.25,0.15), shop * 0.35 * vnoise(uv * vec2(9.0, 4.0)));
          diffuseColor.rgb = mix(vec3(0.86,0.85,0.82), inside, glass); gGlass = glass; }
        else if (k == 4) { vec2 b = vec2(along / 0.42, vW.y / 0.14); float r = floor(b.y); b.x += mod(r, 2.0) * 0.5; float fade = 1.0 - smoothstep(0.3, 0.9, max(fwidth(b.x), fwidth(b.y)));
          float t = h21(vec2(floor(b.x), r)); vec2 f = fract(b); float m = max(1.0 - step(0.06, f.x), 1.0 - step(0.14, f.y));
          diffuseColor.rgb = mix(diffuseColor.rgb * mix(1.0, 0.75 + 0.5 * t, fade), vec3(0.55,0.52,0.48), m * 0.55 * fade); diffuseColor.rgb *= mix(0.78, 1.0, smoothstep(-0.4, 1.8, vK.y)); }
        else if (k == 5) { diffuseColor.rgb *= 0.78 + 0.4 * fbm(vW.xz * 0.6) + 0.1 * vnoise(vW.xz * 7.0); }
        else if (k == 6) { vec2 uv = vK.yz; float e = min(uv.x, 1.0 - uv.x); if (e < 0.12 || uv.y > 0.94) diffuseColor.rgb = vec3(0.86,0.85,0.82);
          else { vec2 p = vec2((uv.x - 0.12) / 0.76 * 2.0, uv.y * 2.6); vec2 f = fract(p); float q = min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y)); diffuseColor.rgb *= 0.78 + 0.3 * smoothstep(0.12, 0.2, q);
            if (uv.y > 0.78) { diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.05,0.07,0.1), smoothstep(0.14, 0.18, q)); } if (length((uv - vec2(0.8, 0.45)) * vec2(1.0, 2.1)) < 0.04) diffuseColor.rgb = vec3(0.7,0.55,0.2); } }
        else if (k == 7) { vec2 uv = vK.yz; float e = min(uv.x, 1.0 - uv.x); if (e < 0.05 || uv.y > 0.95) diffuseColor.rgb = vec3(0.86,0.85,0.82); else { vec2 f = fract(vec2(uv.x * 4.0, uv.y * 4.2)); float q = min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y)); diffuseColor.rgb *= 0.8 + 0.22 * smoothstep(0.05, 0.14, q);
            if (uv.y > 0.715) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.05,0.07,0.1), smoothstep(0.16, 0.2, q)); } }
      }`,
    out: `if (gGlass > 0.0) { vec3 V = normalize(vW - cameraPosition), N = normalize(vNw); if (dot(N, V) > 0.0) N = -N; vec3 R = reflect(V, N); float fr = 0.16 + 0.84 * pow(1.0 - max(0.0, dot(-V, N)), 4.0);
      outgoingLight = mix(outgoingLight, skyCol(R) * (0.75 + 0.35 * vnoise(R.xz * 5.0 + vW.xz * 0.05)), gGlass * fr); outgoingLight += gGlass * vec3(1.0,0.9,0.7) * pow(max(0.0, dot(R, uSun)), 220.0) * 2.5; }`,
  });
}

// ---------- roads: patched, tyre-worn asphalt ----------
// aL = (metres left of the centreline, half width); half width 0 = paint / sidewalks (left alone)
export function roadMaterial(map) {
  return patch(new THREE.MeshLambertMaterial({ vertexColors: true, map, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 }), 'rt-road', { easy: '',
    vHead: 'attribute vec2 aL; varying vec2 vL;', vMain: 'vL = aL;', fHead: 'varying vec2 vL;',
    color: `if (vL.y > 0.0) { float x = abs(vL.x), hw = vL.y;
        float lane = hw > 2.6 ? hw * 0.5 : 0.0, tr = abs(abs(x - lane) - 0.78);
        float n = fbm(vW.xz * 0.23), n2 = fbm(vW.xz * vec2(1.7, 1.7) + 11.0);
        diffuseColor.rgb *= 0.86 + 0.32 * n; diffuseColor.rgb *= 1.0 - 0.16 * (1.0 - smoothstep(0.1, 0.42, tr)) * (0.6 + 0.8 * n2);
        diffuseColor.rgb *= 1.0 + 0.10 * (1.0 - smoothstep(0.0, 0.5, abs(x - lane) - 0.05));
        float patchy = smoothstep(0.66, 0.70, vnoise(floor(vW.xz * 0.16) * 3.7 + 0.5) ); diffuseColor.rgb *= 1.0 - 0.13 * patchy;
        float edge = smoothstep(hw - 0.55 + 0.5 * (n2 - 0.5), hw, x); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.20,0.185,0.15), edge * 0.6);
      } else diffuseColor.rgb *= 0.86 + 0.22 * vnoise(vW.xz * 3.0);`,
    out: `if (vL.y > 0.0) { vec3 V = normalize(vW - cameraPosition), R = reflect(V, vec3(0.0,1.0,0.0)); float g = pow(max(0.0, dot(R, uSun)), 14.0); outgoingLight += vec3(1.0,0.92,0.78) * g * 0.10 * (0.6 + 0.8 * vnoise(vW.xz * 9.0)); }`,
  });
}

// ---------- ground: grass with colour variation, steep dirt, and a painted layer (woods floor, driveways, lots, pools) ----------
const BLANK = (() => { const t = new THREE.DataTexture(new Uint8Array(4), 1, 1); t.needsUpdate = true; return t; })();
export function groundMaterial(map, splat, ox = 0, oz = 0, size = 1) {
  const m = new THREE.MeshLambertMaterial({ map }); m.userData = { u: { uSpl: { value: splat || BLANK }, uO: { value: new THREE.Vector3(ox, oz, size) } } };
  return patch(m, 'rt-ground', { easy: 'vec4 s = texture2D(uSpl, (vW.xz - uO.xy) / uO.z); diffuseColor.rgb = mix(diffuseColor.rgb, pow(s.rgb / max(s.a, 0.004), vec3(2.2)), s.a);',
    fHead: 'uniform sampler2D uSpl; uniform vec3 uO;',
    color: `{ vec3 far2 = texture2D(map, vMapUv * 0.171).rgb; diffuseColor.rgb = mix(diffuseColor.rgb, far2, 0.45);
        float a = fbm(vW.xz * 0.013), b = fbm(vW.xz * 0.09 + 5.0); diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(0.3,0.6,0.1))), diffuseColor.rgb, 0.74); diffuseColor.rgb *= mix(vec3(0.70,0.80,0.60), vec3(1.22,1.05,0.86), smoothstep(0.3, 0.7, a)); diffuseColor.rgb *= 0.80 + 0.62 * b;
        float gd = length(vW - cameraPosition), gn = 1.0 - smoothstep(18.0, 70.0, gd); // blades and clumps close to the car
        if (gn > 0.0) diffuseColor.rgb *= mix(1.0, 0.62 + 0.42 * vnoise(vW.xz * 2.3) + 0.36 * vnoise(vW.xz * 12.0 + 3.0 * vnoise(vW.zx * 1.9)), gn); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.30,0.26,0.12), 0.35 * smoothstep(0.62, 0.8, fbm(vW.xz * 0.21 + 9.0)));
        float st = smoothstep(0.86, 0.70, vNw.y); if (st > 0.0) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.17,0.135,0.095) * (0.6 + 0.9 * vnoise(vW.xz * 1.3 + vW.y)), st * 0.75);
        vec4 s = texture2D(uSpl, (vW.xz - uO.xy) / uO.z); float g = 0.86 + 0.28 * vnoise(vW.xz * 6.0) * 1.0 + 0.1 * (b - 0.5);
        g = mix(clamp(dot(diffuseColor.rgb, vec3(0.3,0.6,0.1)) / 0.12, 0.55, 1.6), g, smoothstep(0.87, 0.98, s.a)); // see-through paint (photo lawns, woods floor) keeps the grass detail, pavement does not
        vec3 sc = pow(s.rgb / max(s.a, 0.004), vec3(2.2)) * mix(1.35, 1.0, smoothstep(0.87, 0.98, s.a)); diffuseColor.rgb = mix(diffuseColor.rgb, sc * g, s.a); }`,
  });
}

// ---------- water: moving ripples, sky reflection, sun glitter ----------
export function waterMaterial() {
  return patch(new THREE.MeshLambertMaterial({ color: 0x2c5a72, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }), 'rt-water', {
    fHead: 'float wv(vec2 p){ return vnoise(p + vec2(uT*0.55, uT*0.31)) + 0.6*vnoise(p*2.1 - vec2(uT*0.7, -uT*0.42)) + 0.3*vnoise(p*4.7 + vec2(-uT*0.9, uT*0.8)); }',
    out: `{ vec3 V = normalize(vW - cameraPosition); float dist = length(vW - cameraPosition); vec2 p = vW.xz * 0.55; float e = 0.12, k = 0.30 / (1.0 + dist * 0.012);
        float w0 = wv(p); vec3 N = normalize(vec3((w0 - wv(p + vec2(e, 0.0))) * k / e * 0.5, 1.0, (w0 - wv(p + vec2(0.0, e))) * k / e * 0.5));
        vec3 R = reflect(V, N); R.y = abs(R.y); float fr = 0.04 + 0.96 * pow(1.0 - max(0.0, dot(-V, N)), 5.0);
        float cl = smoothstep(0.52, 0.72, fbm(R.xz / (R.y + 0.18) * 1.1 + uT * 0.004)); vec3 sk = mix(skyCol(R), vec3(0.86,0.88,0.9), cl * 0.55);
        outgoingLight = mix(outgoingLight * (0.8 + 0.3 * fbm(vW.xz * 0.02)), sk, clamp(fr + 0.06, 0.0, 1.0)); outgoingLight += vec3(1.0,0.9,0.7) * pow(max(0.0, dot(R, uSun)), 260.0) * 4.0; }`,
  });
}

// ---------- sky dome with drifting clouds and a sun ----------
export function skyMaterial() {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { uT, uSun, uN, top: { value: new THREE.Color(0x3f78c4) }, hor: { value: new THREE.Color(HORIZON) } },
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: 'uniform vec3 top; uniform vec3 hor; uniform vec3 uSun; uniform float uT; varying vec3 vP;\n' + NOISE + `
      void main(){ vec3 d = normalize(vP); float y = clamp(d.y, 0.0, 1.0); vec3 c = mix(hor, top, pow(y, 0.55));
        float s = max(0.0, dot(d, uSun)); c += vec3(1.0,0.8,0.5) * (pow(s, 12.0) * 0.16 + pow(s, 900.0) * 3.0);
        if (d.y > 0.02) { vec2 p = d.xz / (d.y + 0.16) * 1.25 + vec2(uT * 0.004, uT * 0.002); float n = fbm(p) + 0.35 * fbm(p * 3.1 + 4.0); float a = smoothstep(0.62, 0.92, n) * smoothstep(0.02, 0.2, d.y);
          #ifdef LITE
          float lit = clamp(1.6 - n, 0.0, 1.0);
          #else
          float lit = clamp(0.5 + (n - fbm(p + uSun.xz * 0.12) - 0.35 * fbm((p + uSun.xz * 0.12) * 3.1 + 4.0)) * 2.4, 0.0, 1.0);
          #endif
          c = mix(c, mix(vec3(0.70,0.75,0.82), vec3(1.0,0.99,0.96), lit), a * 0.85); }
        gl_FragColor = vec4(c, 1.0); }`,
  });
}

// ---------- cars: clear-coat style sky reflection ----------
export function glossy(mat) {
  if (mat.userData.gloss) return mat; mat.userData.gloss = true;
  return patch(mat, 'rt-gloss' + mat.type, { easy: '',
    out: `{ vec3 V = normalize(vW - cameraPosition), N = normalize(vNw); if (dot(N, V) > 0.0) N = -N; vec3 R = reflect(V, N); float fr = 0.05 + 0.6 * pow(1.0 - max(0.0, dot(-V, N)), 4.0);
      vec3 env = R.y > 0.0 ? skyCol(R) : mix(vec3(0.45,0.52,0.5), vec3(0.09,0.10,0.08), clamp(-R.y * 3.0, 0.0, 1.0)); outgoingLight = mix(outgoingLight, env, fr); outgoingLight += vec3(1.0,0.93,0.8) * pow(max(0.0, dot(R, uSun)), 90.0) * 0.9; }`,
  });
}

// ---------- trees ----------
function merge(list) { // [{geo, color(fn)}] -> one indexed-free geometry with vertex colours
  const P = [], N = [], C = [];
  for (const { g: g0, c } of list) {
    const g = g0.index ? g0.toNonIndexed() : g0, p = g.attributes.position, n = g.attributes.normal;
    for (let i = 0; i < p.count; i++) { P.push(p.getX(i), p.getY(i), p.getZ(i)); N.push(n.getX(i), n.getY(i), n.getZ(i)); const k = c(p.getX(i), p.getY(i), p.getZ(i)); C.push(k[0], k[1], k[2]); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); return g;
}
const rnd = (() => { let s = 5; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();
function blob(x, y, z, r, ry, det) { // lumpy leaf ball, normals point out of the crown so the light rolls over it
  const g = new THREE.IcosahedronGeometry(1, det), p = g.attributes.position, seed = rnd() * 9;
  for (let i = 0; i < p.count; i++) { const a = p.getX(i), b = p.getY(i), c = p.getZ(i), k = 1 + 0.16 * Math.sin(a * 5 + seed) * Math.sin(b * 6 + seed * 2) + 0.12 * Math.sin(c * 7 - seed); p.setXYZ(i, x + a * r * k, y + b * ry * k, z + c * r * k); }
  const n = g.attributes.normal; for (let i = 0; i < p.count; i++) { let a = p.getX(i) * 1.0, b = (p.getY(i) - 0.5) * 0.9 + 0.12, c = p.getZ(i); const u = (p.getX(i) - x) / r, v = (p.getY(i) - y) / ry, w = (p.getZ(i) - z) / r; a = a * 1.2 + u; b = b + v; c = c * 1.2 + w; const l = Math.hypot(a, b, c) || 1; n.setXYZ(i, a / l, b / l, c / l); }
  return g;
}
const leafC = (x, y, z) => { const k = 0.52 + 0.62 * Math.min(1, Math.max(0, (y - 0.3) / 0.65)) + 0.10 * Math.sin(x * 31 + z * 27 + y * 19); return [k, k, k]; };
const barkC = () => [-1, -1, -1]; // marker: bark ignores the per-tree tint (see shader)
// unit trees: 1 m tall, crown radius about 0.24; scaled per tree by its lidar height
export function treeGeos() {
  const trunk = (r0, r1, h, n) => { const g = new THREE.CylinderGeometry(r1, r0, h, n, 1, true); g.translate(0, h / 2 - 0.02, 0); return g; };
  const oak = det => merge([{ g: trunk(0.013, 0.007, 0.5, det ? 7 : 4), c: barkC },
    ...(det === 2 ? [[0, .70, 0, .19, .24], [.13, .56, .04, .13, .15], [-.10, .55, .11, .13, .15], [-.03, .52, -.14, .13, .14], [.05, .86, -.03, .11, .12], [.12, .74, -.09, .10, .12], [-.13, .73, .02, .10, .12], [.03, .62, .15, .10, .11], [-.06, .82, .08, .09, .10]] : [[0, .72, 0, .2, .24], [.08, .55, .06, .16, .16], [-.08, .56, -.06, .16, .16]]).map(([x, y, z, r, ry]) => ({ g: blob(x, y, z, r, ry, det === 2 ? 2 : 1), c: leafC }))]);
  const oakLo = merge([{ g: trunk(0.013, 0.009, 0.4, 3), c: barkC }, { g: blob(0, .66, 0, .23, .31, 0), c: leafC }]);
  const cone = (y0, y1, r, n) => { const g = new THREE.ConeGeometry(r, y1 - y0, n, 1, true); g.translate(0, (y0 + y1) / 2, 0); const p = g.attributes.position; for (let i = 0; i < p.count; i++) if (p.getY(i) < y0 + 0.01) { const a = Math.atan2(p.getZ(i), p.getX(i)), k = 1 + 0.16 * Math.cos(a * 5 + y0 * 20); p.setXYZ(i, p.getX(i) * k, p.getY(i) - 0.02 * Math.cos(a * 5), p.getZ(i) * k); } g.computeVertexNormals(); return g; };
  const pineC = (x, y, z) => { const r = Math.hypot(x, z), k = 0.42 + 0.3 * y + 1.6 * r; return [k, k, k]; };
  const pine = (tiers, n) => merge([{ g: trunk(0.012, 0.008, 0.3, n > 7 ? 6 : 3), c: barkC }, ...Array.from({ length: tiers }, (_, i) => { const t = i / tiers; return { g: cone(0.12 + t * 0.76, 0.12 + t * 0.76 + 0.26 * (1 - t * 0.35), 0.165 * (1 - t * 0.82), n), c: pineC }; })]);
  return { oak: [oak(2), oak(1), oakLo], pine: [pine(10, 13), pine(6, 9), pine(3, 6)], bush: merge([{ g: blob(0, 0.25, 0, 1, .8, 1), c: (x, y) => { const k = .7 + .3 * y; return [k, k, k]; } }]) };
}
export function treeMaterial() {
  return patch(new THREE.MeshLambertMaterial({ vertexColors: true }), 'rt-tree', { easy: 'if (vColor.r < 0.0) diffuseColor.rgb = vec3(0.115,0.085,0.06);',
    vMain: `#ifdef USE_INSTANCING
        { float hh = length(instanceMatrix[1].xyz), ph = instanceMatrix[3].x * 0.37 + instanceMatrix[3].z * 0.23, k = position.y * position.y; transformed.x += k * (sin(uT * 1.1 + ph) * 0.010 + sin(uT * 2.7 + ph * 2.0 + position.z * 9.0) * 0.004); transformed.z += k * sin(uT * 0.9 + ph * 1.3) * 0.008; }
      #endif`,
    color: `if (vColor.r < 0.0) diffuseColor.rgb = vec3(0.115,0.085,0.06) * (0.7 + 0.6 * vnoise(vec2(vW.x * 6.0 + vW.z * 6.0, vW.y * 1.4))); else {
        vec3 q = vW + vNw * 0.3; float d = length(vW - cameraPosition), nr = 1.0 - smoothstep(35.0, 120.0, d);
        vec3 aw = abs(vNw); aw /= aw.x + aw.y + aw.z; // leaf clumps projected from three sides so they never streak
        #ifdef LITE
        #define LEAF(f) vnoise((aw.y > 0.6 ? q.xz : aw.x > aw.z ? q.zy : q.xy) * f)
        #else
        #define LEAF(f) (vnoise(q.zy * f) * aw.x + vnoise(q.xz * f) * aw.y + vnoise(q.xy * f) * aw.z)
        #endif
        float mid = LEAF(3.4);
        #ifdef LITE
        float big = 0.5, fine = mid;
        #else
        float big = LEAF(1.1), fine = LEAF(9.0);
        #endif
        diffuseColor.rgb *= 0.62 + 0.34 * big + 0.42 * mid + 0.34 * mix(0.5, fine, nr);
        #ifndef LITE
        float rim = abs(dot(normalize(vNw), normalize(vW - cameraPosition))); // ragged leafy outline
        if (d < 160.0 && mid * 0.55 + fine * 0.6 < 0.62 * (1.0 - smoothstep(0.0, 0.42, rim))) discard;
        #endif
        }`,
    out: `if (vColor.r > 0.0) { vec3 V = normalize(vW - cameraPosition); outgoingLight += diffuseColor.rgb * vec3(1.0,0.95,0.45) * pow(max(0.0, dot(V, uSun)), 3.0) * 0.55; }`,
  });
}

// ---------- ground paint for one 300 m tile, drawn once into a texture ----------
const G_COL = ['#54565a', '#45474b', '#77746d', '#a9a59b', '#2f9fc9', '#3c6f55', '#9a7f58'];
const hex6 = v => '#' + v.toString(16).padStart(6, '0');
export function paintGround(world, x, z, d, px) {
  const T = world.tileSize, X = x * T, Z = z * T, k = px / T, cv = document.createElement('canvas'); cv.width = cv.height = px; const g = cv.getContext('2d');
  const tr = world.treesOf(d, x, z), ph = d.ph, ta = ph ? 0.3 : 0.62;
  if (ph) { g.globalAlpha = 0.82; g.imageSmoothingQuality = 'high'; g.drawImage(ph.img, ph.sx, ph.sy, ph.sw, ph.sw, 0, 0, px, px); g.globalAlpha = 1; } // real ground colours from the aerial photo
  for (let i = 0; i < tr.length; i += 3) { const r = Math.max(2.5, tr[i + 2] * 0.27) * k, a = (tr[i] - X) * k, b = (tr[i + 1] - Z) * k; const gr = g.createRadialGradient(a, b, r * 0.2, a, b, r); const c = (i % 9) < 3 ? '92,74,48' : '66,70,38'; gr.addColorStop(0, `rgba(${c},${ta})`); gr.addColorStop(1, `rgba(${c},0)`); g.fillStyle = gr; g.fillRect(a - r, b - r, 2 * r, 2 * r); }
  if (!ph) for (const b of d.b) { let cx = 0, cz = 0; for (const p of b.p) { cx += p[0]; cz += p[1]; } cx = (cx / b.p.length - X) * k; cz = (cz / b.p.length - Z) * k; const r = (b.c === 'shed' ? 7 : 24) * k, gr = g.createRadialGradient(cx, cz, 0, cx, cz, r); gr.addColorStop(0, 'rgba(104,148,66,.55)'); gr.addColorStop(1, 'rgba(104,148,66,0)'); g.fillStyle = gr; g.fillRect(cx - r, cz - r, 2 * r, 2 * r); }
  // gravelly road shoulders
  g.lineJoin = g.lineCap = 'round';
  for (const ei of world.edgesNear(X + T / 2, Z + T / 2, T * 0.72)) { const e = world.edges[ei]; g.strokeStyle = e.c === 'track' ? 'rgba(120,98,66,.7)' : ph ? 'rgba(122,114,96,.4)' : 'rgba(122,114,96,.62)'; g.lineWidth = (e.w + (e.c === 'track' ? 0.6 : 1.5)) * k; g.beginPath(); e.p.forEach((p, i) => i ? g.lineTo((p[0] - X) * k, (p[1] - Z) * k) : g.moveTo((p[0] - X) * k, (p[1] - Z) * k)); g.stroke(); }
  for (const pass of [6, 5, 2, 1, 0, 3, 4]) for (const [qi, q] of (d.g || []).entries()) {
    if (q[0] !== pass) continue; g.beginPath();
    for (let r = 1; r < q.length; r++) { const a = q[r]; g.moveTo(a[0] / 10 * k, a[1] / 10 * k); for (let i = 2; i < a.length; i += 2) g.lineTo(a[i] / 10 * k, a[i + 1] / 10 * k); g.closePath(); }
    let c = G_COL[pass]; if (pass === 0) { const h = (q[1][0] * 7 + q[1][1] * 13) % 10; c = h < 6 ? c : h < 8 ? '#8d897f' : '#7a6f5c'; }
    if (d.gc && d.gc[qi] >= 0 && pass !== 4 && pass !== 5) c = hex6(d.gc[qi]); // its real colour from the photo // asphalt, concrete or gravel drive
    if (pass === 4) { g.strokeStyle = '#d8d4c8'; g.lineWidth = 1.6 * k; g.stroke(); } else if (pass === 5) { g.strokeStyle = '#e6e6e6'; g.lineWidth = .3 * k; }
    g.fillStyle = c; g.fill('evenodd');
  }
  for (const p of d.pools || []) { g.beginPath(); g.ellipse((p.x - X) * k, (p.z - Z) * k, p.a * k, p.b * k, p.r, 0, 7); g.strokeStyle = '#d8d4c8'; g.lineWidth = 1.6 * k; g.stroke(); g.fillStyle = G_COL[4]; g.fill(); }
  const t = new THREE.CanvasTexture(cv); t.flipY = false; t.premultiplyAlpha = true; t.anisotropy = 4; return t; // colours are decoded in the shader
}

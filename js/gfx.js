// Graphics: small shaders added to three.js materials, detailed buildings, trees, ground paint, water and sky.
import * as THREE from 'three';

export const SUN_DIR = new THREE.Vector3(-0.55, 0.62, 0.56).normalize(); // afternoon sun from the south-west, ~38 degrees up
export const HORIZON = 0xc4d8e6;
// the weather, the same for everything on the map (set by weather.js). uW = snow cover, wetness, dormant grass, autumn; uG = gloom, leaves on the trees, rain, falling snow
export const uW = { value: new THREE.Vector4(0, 0, 0, 0) }, uG = { value: new THREE.Vector4(0, 1, 0, 0) };
export const uT = { value: 0 };                     // seconds, drives wind, ripples and clouds
const uSun = { value: SUN_DIR };

// phones get the same look with fewer noise layers
const LITE = typeof matchMedia !== 'undefined' && (matchMedia('(pointer:coarse)').matches || 'ontouchstart' in window || /[?&]touch/.test(location.search));
export const uN = { value: (() => { const n = 256, d = new Uint8Array(n * n * 4); let s = 1234567; for (let i = 0; i < d.length; i++) { s = Math.imul(s ^ (s >>> 15), 2246822519) + 0x9e3779b9 | 0; d[i] = (s >>> 11) & 255; }
  const t = new THREE.DataTexture(d, n, n); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapNearestFilter; t.generateMipmaps = true; t.needsUpdate = true; return t; })() };
export const NOISE = (LITE ? '#define LITE\n' : '') + `
float h21(vec2 p){ p = mod(p, 1024.0); vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
uniform sampler2D uN; // 256 x 256 random lattice: one texture read instead of four hashes, and mipmaps stop far shimmer
float vnoise(vec2 p){ vec2 i = floor(p), f = p - i; f = f*f*(3.0-2.0*f); return texture2D(uN, (i + f + 0.5) / 256.0).r; }
#ifdef LITE
float fbm(vec2 p){ return vnoise(p)*0.62 + vnoise(p*2.7+7.1)*0.32 + 0.03; }
#else
float fbm(vec2 p){ return vnoise(p)*0.5 + vnoise(p*2.03+7.1)*0.25 + vnoise(p*4.1+3.7)*0.125 + 0.0625; }
#endif
uniform vec4 uW; uniform vec4 uG;
vec3 skyCol(vec3 r){ return mix(mix(vec3(0.62,0.74,0.84), vec3(0.10,0.24,0.55), pow(clamp(r.y,0.0,1.0),0.55)), vec3(0.42,0.46,0.50), uG.x); }
const vec3 SNOW = vec3(0.74,0.79,0.87);
// 0..1: is this spot white? s = how much has fallen; patches first, then everything
float snowAt(vec2 P, float s){ return s < 0.01 ? 0.0 : smoothstep(0.0, 0.22, s * 1.32 - vnoise(P * 0.13) * 0.55 - vnoise(P * 0.9 + 4.0) * 0.4); }
`;
// ---------- lava: one look for the rising pool (lava.js) and for the rivers that break out of the ground beside the roads ----------
// uLv = (how far the rivers have grown 0..1, map corner x, map corner z, map size); uLm = where roads and the refuge are, which stay dry
const DRY = (() => { const t = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); t.needsUpdate = true; return t; })();
export const uLv = { value: new THREE.Vector4(0, 0, 0, 1) }, uLm = { value: DRY };
export const LAVA = `
vec3 lavaCol(vec2 P, float dist){ float far = smoothstep(40.0, 420.0, dist); vec2 d = vec2(uT * 0.05, -uT * 0.035), p = P * 0.13 + d; // dark crust plates drifting over bright melt
  vec2 q = p + 1.3 * vec2(vnoise(p * 0.7 + 3.1), vnoise(p * 0.7 + 17.7 - d)); float a = vnoise(q), b = vnoise(q * 2.6 - d * 1.5), n = a * 0.68 + b * 0.32;
  float crack = 1.0 - smoothstep(0.0, 0.11, abs(n - 0.5)), pool = smoothstep(0.60, 0.80, vnoise(P * 0.035 - d * 0.6)), pulse = 0.85 + 0.15 * sin(uT * 1.6 + a * 6.0);
  float heat = clamp(max(crack, pool * (0.55 + 0.45 * b)), 0.0, 1.0); heat = mix(heat, 0.5 + 0.25 * (pool - 0.3), far * 0.7); // far away the cracks melt into one glow, no shimmer
  vec3 c = mix(vec3(0.055, 0.012, 0.010) + 0.05 * b, vec3(0.85, 0.11, 0.012), smoothstep(0.0, 0.55, heat)); return mix(c, vec3(2.1, 0.80, 0.10) * pulse, smoothstep(0.55, 1.0, heat)); }`;
// > 0 = lava, just below 0 = scorched ground. The same sum in JavaScript is riverAt(), so what looks like lava also is lava
export const RIVER = `uniform vec4 uLv; uniform sampler2D uLm;
float river(vec2 P){ vec2 m = (P - uLv.yz) / uLv.w; float road = m.x > 0.0 && m.x < 1.0 && m.y > 0.0 && m.y < 1.0 ? texture2D(uLm, m).r : 0.0;
  return vnoise(P * 0.024) * 0.62 + vnoise(P * 0.083 + 5.0) * 0.38 - 1.2 * road - mix(1.0, 0.33, uLv.x); }
`;
const jsNoise = (x, z) => { const D = uN.value.image.data, X = Math.floor(x), Z = Math.floor(z), s = t => t * t * (3 - 2 * t), u = s(x - X), v = s(z - Z), h = (i, j) => D[(((Z + j) & 255) * 256 + ((X + i) & 255)) * 4] / 255; return (h(0, 0) * (1 - u) + h(1, 0) * u) * (1 - v) + (h(0, 1) * (1 - u) + h(1, 1) * u) * v; };
export const riverAt = (x, z) => jsNoise(x * 0.024, z * 0.024) * 0.62 + jsNoise(x * 0.083 + 5, z * 0.083 + 5) * 0.38 - (1 + (0.33 - 1) * uLv.value.x);
// adds world position (vW) + world normal (vNw) to a built-in material and lets us edit its colour
let simple = false; // slow machines: autoQuality in main.js switches the costly surface detail off
export function setSimple() { simple = true; }
export const isSimple = () => simple;
function patch(mat, key, { vHead = '', vMain = '', fHead = '', color = '', out = '', post = '', easy, uniforms = {} }) {
  mat.onBeforeCompile = sh => {
    if (simple && easy !== undefined) { color = easy; out = ''; }
    Object.assign(sh.uniforms, { uT, uSun, uN, uW, uG }, uniforms, mat.userData.u || {});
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
      .replace('#include <opaque_fragment>', out + post + '\n#include <opaque_fragment>');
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
        if (k == 1) { diffuseColor.rgb *= 1.0 - 0.26 * band(vW.y / 0.12, 0.15);
          float fd = 1.0 - smoothstep(0.32, 0.36, vK.y); vec3 conc = vec3(0.36,0.35,0.33) * (0.85 + 0.3 * vnoise(vec2(along, vW.y) * 3.0)); diffuseColor.rgb = mix(diffuseColor.rgb, conc, fd);
          diffuseColor.rgb *= mix(0.74, 1.0, smoothstep(-0.4, 1.6, vK.y)); }
        else if (k == 2) { float v = vW.y / hz; float row = floor(v / 0.145); float off = h21(vec2(row, 3.0)); 
          float fade = 1.0 - smoothstep(0.25, 0.8, fwidth(v / 0.145));
          float tab = h21(vec2(floor(along / 0.33 + off * 3.0), row)); diffuseColor.rgb *= mix(1.0, 0.78 + 0.44 * tab, 0.75 * fade); diffuseColor.rgb *= 1.0 - 0.38 * band(v / 0.145, 0.16);
          diffuseColor.rgb *= (0.88 + 0.24 * fbm(vW.xz * 0.35)) * (0.94 + 0.12 * vnoise(vec2(along * 1.4, v * 3.6))); }
        else if (k == 3 || k == 8) { vec2 uv = vK.yz; float shop = k == 8 ? 1.0 : 0.0;
          float fr = k == 8 ? 0.045 : 0.13; float e = min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y) * (k == 8 ? 0.8 : 1.35));
          float mull = k == 8 ? 0.0 : max(1.0 - smoothstep(0.018, 0.03, abs(uv.x - 0.5)), 1.0 - smoothstep(0.022, 0.036, abs(uv.y - 0.5)));
          float glass = smoothstep(fr - 0.012, fr + 0.012, e) * (1.0 - mull);
          float cur = (1.0 - shop) * step(0.45, h21(floor(vW.xz * 0.31))) * smoothstep(0.32, 0.22, abs(uv.x - 0.5) * -1.0 + 0.5);
          vec3 inside = mix(vec3(0.035,0.05,0.07), vec3(0.55,0.52,0.46), cur * 0.7); inside = mix(inside, vec3(0.32,0.25,0.15), shop * 0.35 * vnoise(uv * vec2(9.0, 4.0)));
          diffuseColor.rgb = mix(vec3(0.86,0.85,0.82), inside, glass); gGlass = glass; }
        else if (k == 4) { vec2 b = vec2(along / 0.203, vW.y / 0.0677); float r = floor(b.y); b.x += mod(r, 2.0) * 0.5; float fade = 1.0 - smoothstep(0.24, 0.56, max(fwidth(b.x), fwidth(b.y)));
          float t = h21(vec2(floor(b.x), r)); vec2 f = fract(b); float m = max(1.0 - step(0.06, f.x), 1.0 - step(0.14, f.y));
          diffuseColor.rgb = mix(diffuseColor.rgb * mix(1.0, 0.75 + 0.5 * t, fade), vec3(0.55,0.52,0.48), mix(0.105, m * 0.55, fade)); diffuseColor.rgb *= 0.86 + 0.18 * vnoise(vec2(along * 2.3, vW.y * 6.5)) + 0.12 * vnoise(vec2(along, vW.y) * 0.9); diffuseColor.rgb *= mix(0.78, 1.0, smoothstep(-0.4, 1.8, vK.y)); }
        else if (k == 9) { vec2 q = vec2(along, vW.y); diffuseColor.rgb *= 0.95 + 0.07 * vnoise(q * 17.0) + 0.05 * vnoise(q * 1.1); diffuseColor.rgb *= mix(0.80, 1.0, smoothstep(-0.3, 1.1, vK.y)); }
        else if (k == 10 || k == 13) { vec2 sz = k == 10 ? vec2(0.41, 0.205) : vec2(0.52, 0.27); vec2 b = vec2(along, vW.y) / sz; float r = floor(b.y); b.x += mod(r, 2.0) * 0.5 + (k == 13 ? h21(vec2(r, 1.7)) : 0.0); float fade = 1.0 - smoothstep(0.3, 0.9, max(fwidth(b.x), fwidth(b.y))), t = h21(vec2(floor(b.x), r)); vec2 f = fract(b); float m = max(1.0 - step(0.035, f.x), 1.0 - step(0.06, f.y));
          diffuseColor.rgb *= mix(1.0, k == 10 ? 0.97 + 0.05 * t : 0.72 + 0.5 * t, fade); diffuseColor.rgb *= 1.0 - (k == 10 ? 0.16 : 0.35) * m * fade; diffuseColor.rgb *= mix(0.80, 1.0, smoothstep(-0.3, 1.2, vK.y)); }
        else if (k == 11 || k == 12) { float ex = k == 11 ? 0.15 : 0.11; if (k == 11) { float row = floor(vW.y / ex), fade = 1.0 - smoothstep(0.25, 0.8, fwidth(vW.y / ex)); diffuseColor.rgb *= mix(1.0, 0.82 + 0.34 * h21(vec2(floor(along / 0.16 + h21(vec2(row, 2.0)) * 3.0), row)), fade); }
          diffuseColor.rgb *= 1.0 - 0.28 * band(vW.y / ex, 0.16); float fd = 1.0 - smoothstep(0.32, 0.36, vK.y); vec3 conc = vec3(0.36,0.35,0.33) * (0.85 + 0.3 * vnoise(vec2(along, vW.y) * 3.0)); diffuseColor.rgb = mix(diffuseColor.rgb, conc, fd); diffuseColor.rgb *= mix(0.74, 1.0, smoothstep(-0.4, 1.6, vK.y)); }
        else if (k == 5) { diffuseColor.rgb *= 0.78 + 0.4 * fbm(vW.xz * 0.6) + 0.1 * vnoise(vW.xz * 7.0); }
        else if (k == 6) { vec2 uv = vK.yz; float e = min(uv.x, 1.0 - uv.x); if (e < 0.12 || uv.y > 0.94) diffuseColor.rgb = vec3(0.86,0.85,0.82);
          else { vec2 p = vec2((uv.x - 0.12) / 0.76 * 2.0, uv.y * 2.6); vec2 f = fract(p); float q = min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y)); diffuseColor.rgb *= 0.78 + 0.3 * smoothstep(0.12, 0.2, q);
            if (uv.y > 0.78) { diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.05,0.07,0.1), smoothstep(0.14, 0.18, q)); } if (length((uv - vec2(0.8, 0.45)) * vec2(1.0, 2.1)) < 0.04) diffuseColor.rgb = vec3(0.7,0.55,0.2); } }
        else if (k == 7) { vec2 uv = vK.yz; float e = min(uv.x, 1.0 - uv.x); if (e < 0.05 || uv.y > 0.95) diffuseColor.rgb = vec3(0.86,0.85,0.82); else { vec2 f = fract(vec2(uv.x * 4.0, uv.y * 4.2)); float q = min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y)); diffuseColor.rgb *= 0.8 + 0.22 * smoothstep(0.05, 0.14, q);
            if (uv.y > 0.715) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.05,0.07,0.1), smoothstep(0.16, 0.2, q)); } }
        if (uW.x > 0.0 && abs(n.y) > 0.25 && k != 3 && k != 8) diffuseColor.rgb = mix(diffuseColor.rgb, SNOW, snowAt(vW.xz * 1.7 + vW.y, uW.x * 1.15) * smoothstep(0.25, 0.55, abs(n.y))); diffuseColor.rgb *= 1.0 - 0.18 * uW.y;
      }`,
    out: `if (gGlass > 0.0) { vec3 V = normalize(vW - cameraPosition), N = normalize(vNw); if (dot(N, V) > 0.0) N = -N; vec3 R = reflect(V, N); float fr = 0.16 + 0.84 * pow(1.0 - max(0.0, dot(-V, N)), 4.0);
      outgoingLight = mix(outgoingLight, skyCol(R) * (0.75 + 0.35 * vnoise(R.xz * 5.0 + vW.xz * 0.05)), gGlass * fr); outgoingLight += gGlass * vec3(1.0,0.9,0.7) * pow(max(0.0, dot(R, uSun)), 220.0) * 2.5; }`,
  });
}

// ---------- roads: patched, tyre-worn asphalt ----------
// aL = (metres left of the centreline, half width); half width 0 = paint / sidewalks (left alone)
const ROADWX = `float gSnow = 0.0; if (uW.x > 0.0) { float x = abs(vL.x), hw = abs(vL.y), lane = hw > 2.6 ? hw * 0.5 : 0.0, tr = vL.y > 0.0 ? 1.0 - smoothstep(0.24, 0.52, abs(abs(x - lane) - 0.78)) : 0.45; // traffic keeps the wheel tracks open, the plow leaves a bank at the edge
        float side = vL.y > 0.0 ? smoothstep(hw - 0.8, hw - 0.35, x) : 0.0, fresh = snowAt(vW.xz * 1.3, uW.x * mix(0.92, 1.45, side) - 0.05), gr = vnoise(vW.xz * vec2(2.1, 2.1)); gSnow = fresh * mix(1.0, 0.25 + 0.25 * gr, tr * (1.0 - side)); if (vL.y == 0.0 && vColor.r > 1.8 * vColor.b) gSnow *= 0.35; // tyres keep the yellow line readable
        vec3 packed = SNOW * mix(0.36, 0.50, gr) * vec3(0.97, 0.98, 1.0); // driven snow is grey and dirty, so the road stays a darker band between white banks
        diffuseColor.rgb = mix(diffuseColor.rgb, mix(packed, SNOW * 1.04, side), gSnow); }
      diffuseColor.rgb *= 1.0 - 0.52 * uW.y * (1.0 - gSnow);`;
export function roadMaterial(map) {
  return patch(new THREE.MeshLambertMaterial({ vertexColors: true, map, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 }), 'rt-road', { easy: ROADWX,
    vHead: 'attribute vec3 aL; varying vec3 vL;', vMain: 'vL = aL;', fHead: 'varying vec3 vL;',
    color: `if (vL.y > 0.0) { float x = abs(vL.x), hw = vL.y;
        float lane = hw > 2.6 ? hw * 0.5 : 0.0, tr = abs(abs(x - lane) - 0.78);
        float n = fbm(vW.xz * 0.23), n2 = fbm(vW.xz * vec2(1.7, 1.7) + 11.0);
        diffuseColor.rgb *= 0.86 + 0.32 * n; diffuseColor.rgb *= 1.0 - 0.16 * vL.z * (1.0 - smoothstep(0.1, 0.42, tr)) * (0.6 + 0.8 * n2);
        diffuseColor.rgb *= 1.0 + 0.10 * vL.z * (1.0 - smoothstep(0.0, 0.5, abs(x - lane) - 0.05));
        float patchy = smoothstep(0.66, 0.70, vnoise(floor(vW.xz * 0.16) * 3.7 + 0.5) ); diffuseColor.rgb *= 1.0 - 0.13 * patchy * vL.z;
        float edge = smoothstep(hw - 0.55 + 0.5 * (n2 - 0.5), hw, x); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.20,0.185,0.15), edge * 0.6);
      } else if (vL.y < 0.0) { float n = fbm(vW.xz * 0.23), n2 = fbm(vW.xz * vec2(1.7, 1.7) + 11.0); diffuseColor.rgb *= (0.86 + 0.32 * n) * (0.94 + 0.06 * n2); // a join: worn, dirty only along the kerb
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.20,0.185,0.15), smoothstep(0.80 + 0.2 * (n2 - 0.5), 1.0, vL.x) * 0.6);
      } else diffuseColor.rgb *= 0.86 + 0.22 * vnoise(vW.xz * 3.0);
      ` + ROADWX,
    post: `if (uW.y > 0.02) { vec3 V = normalize(vW - cameraPosition); float x = abs(vL.x), hw = abs(vL.y), rut = vL.y > 0.0 ? max(1.0 - smoothstep(0.1, 0.5, abs(abs(x - (hw > 2.6 ? hw * 0.5 : 0.0)) - 0.78)), smoothstep(hw - 1.1, hw - 0.2, x)) : 0.4; /* water lies in the wheel ruts and along the kerb */ float pud = rut * smoothstep(0.30, 0.80, vnoise(vW.xz * 0.21) * 0.6 + vnoise(vW.zx * 0.83 + 7.0) * 0.4), fr = pow(1.0 - max(0.0, -V.y), 4.0); vec3 rip = normalize(vec3((vnoise(vW.xz * 7.0 + uT * 3.0) - 0.5) * 0.05 * uG.z, 1.0, (vnoise(vW.zx * 7.0 - uT * 3.0) - 0.5) * 0.05 * uG.z)); outgoingLight = mix(outgoingLight, skyCol(reflect(V, rip)) * 0.8, uW.y * (1.0 - gSnow) * (fr * 0.42 + pud * (0.10 + 0.26 * fr))); }`,
    out: `if (vL.y > 0.0) { vec3 V = normalize(vW - cameraPosition), R = reflect(V, vec3(0.0,1.0,0.0)); float g = pow(max(0.0, dot(R, uSun)), 14.0); outgoingLight += vec3(1.0,0.92,0.78) * g * 0.10 * (0.6 + 0.8 * vnoise(vW.xz * 9.0)); }`,
  });
}

// pavement the photo shows in deep shade is not black pavement: lift the darkest tones towards worn asphalt
export const paveTone = (v, lo = 58) => { const r = v >> 16, g = v >> 8 & 255, b = v & 255, m = 0.3 * r + 0.6 * g + 0.1 * b; if (m >= 84) { if (m <= 176) return v; const k = (176 + (m - 176) * 0.3) / m; return Math.round(r * k) << 16 | Math.round(g * k) << 8 | Math.round(b * k); } const t = lo + m * (84 - lo) / 84, k = Math.min(1, m / 60), f = c => Math.round(Math.max(0, Math.min(255, t + (c - m) * k * 0.7))); return f(r) << 16 | f(g) << 8 | f(b); };
// ---------- ground: grass with colour variation, steep dirt, and a painted layer (woods floor, driveways, lots, pools) ----------
const BLANK = (() => { const t = new THREE.DataTexture(new Uint8Array(4), 1, 1); t.needsUpdate = true; return t; })();
const GROUNDWX = `{ float lu = dot(diffuseColor.rgb, vec3(0.3,0.6,0.1)), gr = smoothstep(0.0, 0.25, (diffuseColor.g - max(diffuseColor.r * 0.92, diffuseColor.b)) / (lu + 0.01)) * (1.0 - pave); // only what is green goes brown
        float dn = 0.5 + 0.5 * vnoise(vW.xz * 0.05 + 3.0); diffuseColor.rgb = mix(diffuseColor.rgb, lu * vec3(1.42,1.02,0.56), gr * uW.z * dn); if (uW.w > 0.0) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.36,0.17,0.05) * (0.5 + lu * 3.0), uW.w * 0.6 * (1.0 - pave) * smoothstep(0.52, 0.72, vnoise(vW.xz * 0.21) * 0.6 + vnoise(vW.xz * 3.7) * 0.4)); // fallen leaves
        diffuseColor.rgb *= 1.0 - uW.y * mix(0.18, 0.38, pave); if (uW.x > 0.0) diffuseColor.rgb = mix(diffuseColor.rgb, SNOW, snowAt(vW.xz, uW.x * 1.32 - 0.12 * pave - 0.22 * smoothstep(0.82, 0.55, vNw.y)) * mix(1.0, 0.9, pave)); }`;
export function groundMaterial(map, splat, ox = 0, oz = 0, size = 1) {
  const m = new THREE.MeshLambertMaterial({ map }); m.userData = { u: { uSpl: { value: splat || BLANK }, uO: { value: new THREE.Vector3(ox, oz, size) } } };
  return patch(m, 'rt-ground', { uniforms: { uLv, uLm }, post: 'if (uLv.x > 0.0) { float r = river(vW.xz); if (r > 0.0) outgoingLight = lavaCol(vW.xz, length(vW - cameraPosition)); else outgoingLight = mix(outgoingLight, vec3(0.05, 0.02, 0.012), smoothstep(-0.05, 0.0, r) * 0.9); }', easy: 'vec4 s = texture2D(uSpl, (vW.xz - uO.xy) / uO.z); diffuseColor.rgb = mix(diffuseColor.rgb, pow(s.rgb / max(s.a, 0.004), vec3(2.2)), s.a); float pave = smoothstep(0.87, 0.98, s.a);' + GROUNDWX,
    fHead: 'uniform sampler2D uSpl; uniform vec3 uO;' + LAVA + RIVER,
    color: `float pave = 0.0; { vec3 far2 = texture2D(map, vMapUv * 0.171).rgb; diffuseColor.rgb = mix(diffuseColor.rgb, far2, 0.45);
        float a = fbm(vW.xz * 0.013), b = fbm(vW.xz * 0.09 + 5.0); diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(0.3,0.6,0.1))), diffuseColor.rgb, 0.74); diffuseColor.rgb *= mix(vec3(0.70,0.80,0.60), vec3(1.22,1.05,0.86), smoothstep(0.3, 0.7, a)); diffuseColor.rgb *= 0.80 + 0.62 * b;
        float gd = length(vW - cameraPosition), gn = 1.0 - smoothstep(18.0, 70.0, gd); // blades and clumps close to the car
        if (gn > 0.0) diffuseColor.rgb *= mix(1.0, 0.62 + 0.42 * vnoise(vW.xz * 2.3) + 0.36 * vnoise(vW.xz * 12.0 + 3.0 * vnoise(vW.zx * 1.9)), gn); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.30,0.26,0.12), 0.35 * smoothstep(0.62, 0.8, fbm(vW.xz * 0.21 + 9.0)));
        float st = smoothstep(0.86, 0.70, vNw.y); if (st > 0.0) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.17,0.135,0.095) * (0.6 + 0.9 * vnoise(vW.xz * 1.3 + vW.y)), st * 0.75);
        vec4 s = texture2D(uSpl, (vW.xz - uO.xy) / uO.z); float g = 0.86 + 0.28 * vnoise(vW.xz * 6.0) * 1.0 + 0.1 * (b - 0.5);
        g = mix(clamp(dot(diffuseColor.rgb, vec3(0.3,0.6,0.1)) / 0.12, 0.55, 1.6), g, smoothstep(0.87, 0.98, s.a)); // see-through paint (photo lawns, woods floor) keeps the grass detail, pavement does not
        vec3 sc = pow(s.rgb / max(s.a, 0.004), vec3(2.2)) * mix(1.35, 1.0, smoothstep(0.87, 0.98, s.a)); sc /= 1.0 + 1.6 * max(0.0, dot(sc, vec3(0.3,0.6,0.1)) - 0.22); if (uO.z > 1000.0) sc = sc * 0.8 + vec3(0.030,0.040,0.018); diffuseColor.rgb = mix(diffuseColor.rgb, sc * g, s.a); pave = smoothstep(0.87, 0.98, s.a); }
      ` + GROUNDWX,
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
    side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { uT, uSun, uN, uW, uG, mist: { value: 0 }, top: { value: new THREE.Color(0x3f78c4) }, hor: { value: new THREE.Color(HORIZON) } },
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: 'uniform float mist; uniform vec3 top; uniform vec3 hor; uniform vec3 uSun; uniform float uT; varying vec3 vP;\n' + NOISE + `
      void main(){ vec3 d = normalize(vP); float y = clamp(d.y, 0.0, 1.0); vec3 c = mix(hor, top, pow(y, 0.55));
        float s = max(0.0, dot(d, uSun)), clr = 1.0 - uG.x; c += vec3(1.0,0.8,0.5) * (pow(s, 12.0) * 0.16 + pow(s, 900.0) * 3.0 * clr * clr) * clr;
        if (d.y > 0.02) { vec2 p = d.xz / (d.y + 0.16) * 1.25 + vec2(uT * 0.004, uT * 0.002); float n = fbm(p) + 0.35 * fbm(p * 3.1 + 4.0); float a = smoothstep(0.62 - 0.55 * uG.x, 0.92 - 0.35 * uG.x, n) * smoothstep(0.02, 0.2, d.y);
          #ifdef LITE
          float lit = clamp(1.6 - n, 0.0, 1.0);
          #else
          float lit = clamp(0.5 + (n - fbm(p + uSun.xz * 0.12) - 0.35 * fbm((p + uSun.xz * 0.12) * 3.1 + 4.0)) * 2.4, 0.0, 1.0);
          #endif
          c = mix(c, mix(vec3(0.70,0.75,0.82), vec3(1.0,0.99,0.96), lit) * mix(vec3(1.0), vec3(0.62,0.65,0.70), uG.x), a * 0.85); }
        gl_FragColor = vec4(mix(c, hor, mist * (1.0 - 0.45 * smoothstep(0.1, 0.8, y))), 1.0); }`,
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

// a player's own paint: every spot that shows the factory colour gets the new colour, pattern and finish; glass, lamps and trim stay
export function paintSkin(old, o) {
  const mat = new THREE.MeshStandardMaterial({ map: old.map || null, vertexColors: !!old.vertexColors, roughness: 0.55, metalness: 0.1 });
  mat.userData.u = { uBase: { value: o.made ? new THREE.Color(o.base) : new THREE.Vector3(o.base.col / 16, 0.0625, (o.base.ref / 255) ** 2.2) }, uA: { value: new THREE.Color(o.color) }, uB: { value: new THREE.Color(o.color2) }, uKind: { value: new THREE.Vector2(o.finish, o.pattern) }, uDim: { value: new THREE.Vector3(...o.size) }, uTo: { value: o.to } };
  return patch(mat, 'rt-skin' + (o.made ? 'm' : ''), {
    vHead: 'uniform mat4 uTo; varying vec3 vCp; varying vec3 vCn;', vMain: 'vCp = (uTo * vec4(position, 1.0)).xyz; vCn = normalize(mat3(uTo) * normal);',
    fHead: 'uniform vec3 uBase; uniform vec3 uA; uniform vec3 uB; uniform vec2 uKind; uniform vec3 uDim; varying vec3 vCp; varying vec3 vCn; float gPaint = 0.0; vec3 gCol = vec3(0.0);',
    color: `{ float tone = 1.0; ${o.made ? 'gPaint = 1.0 - smoothstep(0.015, 0.05, distance(diffuseColor.rgb, uBase));' : 'gPaint = step(uBase.x, vMapUv.x) * step(vMapUv.x, uBase.x + uBase.y) * step(vMapUv.y, 0.5); tone = clamp(dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1)) / uBase.z, 0.55, 1.35); float up = step(0.4375, vMapUv.x) * step(vMapUv.x, 0.5) * step(0.5, vMapUv.y) * step(vMapUv.y, 0.8) * step(0.50, vCp.y / uDim.y); tone = mix(tone, 0.92 + 0.1 * vCn.y, up * (1.0 - gPaint)); gPaint = max(gPaint, up);'} vec3 q = vCp; float k = uKind.y, m = 0.0, sd = smoothstep(0.35, 0.6, abs(vCn.x)), w = 0.012, h = q.y / uDim.y, z = q.z / uDim.z + 0.5, bk = step(vCn.z, -0.5), sy = uDim.y * (uDim.y < 1.5 ? 0.53 : 0.43), wt = uDim.y < 1.5 ? 0.64 : 0.56; vec3 b = uB;
      if (k > 0.5 && k < 1.5) m = (1.0 - smoothstep(0.10, 0.10 + w, abs(abs(q.x) - 0.17))) * (1.0 - sd);
      else if (k > 1.5 && k < 2.5) m = max(sd, bk) * max(1.0 - smoothstep(0.055, 0.055 + w, abs(q.y - sy)), 1.0 - smoothstep(0.015, 0.015 + w, abs(q.y - sy + 0.11)));
      else if (k > 2.5 && k < 3.5) m = 1.0 - smoothstep(0.0, w, q.y - uDim.y * 0.46);
      else if (k > 3.5 && k < 4.5) { float a = mix(q.x, q.y, sd) * 7.0, t = abs(fract(a + 0.22 * sin(mix(z, h, bk) * 17.0)) - 0.5) * 2.0, e = 0.80 - 0.26 * t * t - 0.10 * vnoise(vec2(floor(a) * 3.1, 2.0)); z = mix(z, 1.02 - h * 0.62, bk); m = smoothstep(e, e + 0.02, z); b = mix(uB, mix(uB, vec3(1.0, 0.80, 0.25), 0.6), smoothstep(0.82, 1.0, z)); }
      else if (k > 4.5 && k < 5.5) { vec2 c = (sd > 0.5 ? q.zy : abs(vCn.z) > 0.8 ? q.xy : q.xz) + 0.037; float ck = mod(floor(c.x * 5.0) + floor(c.y * 5.0), 2.0); m = ck; }
      else if (k > 5.5 && k < 6.5) { float n = vnoise(q.zy * 2.1 + 7.0) * abs(vCn.x) + vnoise(q.xz * 2.1 + 3.0) * abs(vCn.y) + vnoise(q.xy * 2.1 + 5.0) * abs(vCn.z); n /= abs(vCn.x) + abs(vCn.y) + abs(vCn.z); m = smoothstep(0.56, 0.58, n); }
      else if (k > 6.5 && k < 7.5) { vec3 p3 = q * 2.6; float n = (vnoise(p3.zy + 7.0) + vnoise(p3.xz + 3.0) + vnoise(p3.xy + 5.0)) / 3.0; m = smoothstep(0.49, 0.50, n); b = mix(uB, uA * 0.35, smoothstep(0.58, 0.59, n)); }
      else if (k > 7.5) { z = mix(z, q.x / uDim.x + 0.5, bk); float in1 = step(0.24, h) * step(h, wt) * step(0.07, z) * step(z, 0.93); m = max(sd, bk) * in1; float pl = fract(q.y * 7.0), gr = vnoise(vec2(mix(q.z, q.x, bk) * 1.6, q.y * 46.0)); b = vec3(0.23, 0.105, 0.035) * (0.7 + 0.7 * gr) * (1.0 - 0.45 * step(0.92, pl)); float fr = max(step(wt - 0.03, h), max(step(h, 0.265), max(step(z, 0.085), step(0.915, z)))); b = mix(b, vec3(0.52, 0.33, 0.14), fr); }
      gCol = mix(uA, b, m); if (uKind.x > 1.5 && uKind.x < 2.5) { vec3 an = abs(vCn); vec2 fp = an.x > max(an.y, an.z) ? vCp.zy : an.y > an.z ? vCp.xz : vCp.xy; float fl = vnoise(fp * 34.0); gCol = gCol * (0.66 + 0.42 * fl) + (gCol * 0.8 + 0.10) * smoothstep(0.66, 0.84, fl); } if (uKind.x > 0.5 && uKind.x < 1.5) gCol = mix(gCol, vec3(dot(gCol, vec3(0.33))), 0.18) * 0.82 + 0.035;
      gCol *= tone; diffuseColor.rgb = mix(diffuseColor.rgb, gCol, gPaint); }`,
    out: `{ vec3 V = normalize(vW - cameraPosition), N = normalize(vNw); if (dot(N, V) > 0.0) N = -N; vec3 R = reflect(V, N); R.y += (vCp.y / uDim.y - 0.52) * 1.5 * (1.0 - abs(vCn.y)) + 0.30 * sin(vCp.z * 2.3 + vCp.x) * abs(vCn.y); R = normalize(R); float ct = max(0.0, dot(-V, N)), f = uKind.x * gPaint, matte = step(0.5, f) * step(f, 1.5), metal = step(1.5, f) * step(f, 2.5), pearl = step(2.5, f) * step(f, 3.5), chrome = step(3.5, f);
      vec3 env = R.y > 0.0 ? skyCol(R) : mix(vec3(0.45,0.52,0.5), vec3(0.09,0.10,0.08), clamp(-R.y * 3.0, 0.0, 1.0));
      if (chrome > 0.5) env = mix(vec3(0.05, 0.055, 0.06) + 0.35 * smoothstep(-0.15, -0.9, R.y), mix(vec3(0.95), env * 1.25, smoothstep(0.05, 0.55, R.y)), smoothstep(-0.05, 0.03, R.y + 0.05 * sin(R.x * 6.0)));
      if (pearl > 0.5) { vec3 hue = 0.5 + 0.5 * cos(6.2832 * (ct * 0.9 + vec3(0.0, 0.33, 0.67)) + 1.0); outgoingLight = mix(outgoingLight, outgoingLight * 0.35 + dot(outgoingLight, vec3(0.45)) * hue * 1.5, 0.75); }
      float fr = (0.10 + 0.6 * pow(1.0 - ct, 4.0)) * (1.0 - matte) + 0.22 * metal + 0.10 * pearl + 0.85 * chrome; outgoingLight = mix(outgoingLight, env * mix(vec3(1.0), mix(vec3(0.75), gCol * 1.5, 0.6), max(chrome, metal * 0.6)), min(fr, 0.95));
      outgoingLight += vec3(1.0,0.93,0.8) * pow(max(0.0, dot(R, uSun)), mix(90.0, 30.0, metal)) * (0.9 + 0.7 * chrome) * (1.0 - matte); }`,
  });
}

// ---------- trees ----------
function merge(list) { // [{geo, color(fn)}] -> one indexed-free geometry with vertex colours
  const P = [], N = [], C = [];
  const K = []; for (const { g: g0, c, core } of list) {
    const g = g0.index ? g0.toNonIndexed() : g0, p = g.attributes.position, n = g.attributes.normal;
    for (let i = 0; i < p.count; i++) { P.push(p.getX(i), p.getY(i), p.getZ(i)); N.push(n.getX(i), n.getY(i), n.getZ(i)); const k = c(p.getX(i), p.getY(i), p.getZ(i)); C.push(k[0], k[1], k[2]); K.push(...(core ? CORE : SOLID)); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.userData.uv = K; return g;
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
// drawn once: a spray of leaves (left), an evergreen branch (right) and a strip of solid white (top) for everything that is not cut out
let atlas = null;
// leaves on the trees, 0..1. Repaints the picture that all leaf cards share: bare twigs, with fewer or more leaves on top (so shadows match too)
export function setLeaves(v) { if (atlas && Math.abs(atlas.userData.leaf - v) > 0.02) { atlas.userData.leaf = v; paintLeaves(atlas.image.getContext('2d', { willReadFrequently: true }), v); atlas.needsUpdate = true; } }
function paintLeaves(g, amount) {
  const S = 256; let s = 77; const R = () => (s = s * 16807 % 2147483647) / 2147483647; g.clearRect(0, 0, S, S);
  if (amount < 0.98) { g.save(); g.beginPath(); g.rect(0, 11, S, S - 11); g.clip(); g.lineCap = 'round'; let q = 4242; const Q = () => (q = q * 16807 % 2147483647) / 2147483647; // twigs are painted pure red: the shader turns red into bark
    const twig = (x, y, a, l, w, n) => { const x2 = x + Math.cos(a) * l, y2 = y + Math.sin(a) * l, v = 150 + Q() * 90 | 0; g.strokeStyle = `rgb(${v},0,0)`; g.lineWidth = w; g.beginPath(); g.moveTo(x, y); g.lineTo(x2, y2); g.stroke(); if (n) for (let i = 0; i < 3; i++) twig(x + (x2 - x) * (0.4 + 0.3 * i), y + (y2 - y) * (0.4 + 0.3 * i), a + (Q() - 0.5) * 1.9, l * (0.5 + Q() * 0.25), w * 0.68, n - 1); };
    for (let i = 0; i < 4; i++) twig(S / 2 + (Q() - 0.5) * 20, S / 2 + 6 + (Q() - 0.5) * 20, i * 1.571 + Q() * 0.9, 62 + Q() * 22, 3.6, 2); g.restore(); }
  const leaf = (x, y, a, l, w, v) => { g.save(); g.translate(x, y); g.rotate(a); g.fillStyle = `rgb(${v},${v},${v * 0.94 | 0})`; g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(l * 0.45, -w, l, 0); g.quadraticCurveTo(l * 0.45, w, 0, 0); g.fill(); g.restore(); };
  for (let i = 0; i < 230; i++) { const a = R() * 6.283, q = Math.sqrt(R()) * 98, deep = i / 230, b = a + (R() - 0.5) * 2.4, l = 22 + R() * 12, w = 7 + R() * 4, v = 120 + deep * 100 + R() * 35 | 0; if ((i * 0.618) % 1 < amount) leaf(S / 2 + Math.cos(a) * q, S / 2 + 6 + Math.sin(a) * q, b, l, w, v); }
  if (amount > 0.45) { g.fillStyle = '#fff'; g.fillRect(0, 0, S, 10); }
  const im = g.getImageData(0, 0, S, S), d = im.data; for (let i = 0; i < d.length; i += 4) if (d[i + 3] < 8) { d[i] = 170; d[i + 1] = d[i + 2] = amount < 0.3 ? 0 : 170; d[i + 3] = 1; } g.putImageData(im, 0, 0); // see-through pixels get the colour around them, so shrunken copies get no fringe
}
function leafAtlas() {
  const S = 256, cv = document.createElement('canvas'); cv.width = S * 2; cv.height = S; const g = cv.getContext('2d', { willReadFrequently: true }); let s = 990; const R = () => (s = s * 16807 % 2147483647) / 2147483647;
  // evergreen branch: stem from the left edge to the right, side twigs, needles
  g.save(); g.beginPath(); g.rect(S, 0, S, S); g.clip(); g.lineCap = 'round';
  const twig = (x, y, a, l, n) => { for (let i = 0; i < n; i++) { const t = i / n, px = x + Math.cos(a) * l * t, py = y + Math.sin(a) * l * t, nl = 17 * (1 - t * 0.45); for (const sd of [-1, 1]) { const b = a + sd * (0.75 + R() * 0.35), v = 110 + 120 * t + R() * 25 | 0; g.strokeStyle = `rgb(${v},${v},${v * 0.96 | 0})`; g.lineWidth = 3.2; g.beginPath(); g.moveTo(px, py); g.lineTo(px + Math.cos(b) * nl, py + Math.sin(b) * nl); g.stroke(); } } };
  for (let i = 0; i < 13; i++) { const t = i / 13, L = 108 * (1 - t * 0.72); for (const sd of [-1, 1]) twig(S + 6 + t * 205, S / 2 + 4, sd * (1.0 - t * 0.3), L, 6 + L / 7 | 0); }
  twig(S + 4, S / 2 + 4, 0, 236, 34); g.restore();
  g.fillStyle = '#fff'; g.fillRect(0, 0, S * 2, 10);
  // give the see-through pixels a leaf colour, so shrunken copies get no dark fringe
  const im = g.getImageData(0, 0, S * 2, S), d = im.data; for (let i = 0; i < d.length; i += 4) if (d[i + 3] < 8) { d[i] = d[i + 1] = d[i + 2] = 170; d[i + 3] = 1; } g.putImageData(im, 0, 0);
  const t = atlas = new THREE.CanvasTexture(cv); t.flipY = false; t.anisotropy = 4; t.userData = { leaf: -1 }; setLeaves(uG.value.y); return t;
}
const SOLID = [0.75, 0.012], CORE = [0.25, 0.012]; // solid paint: trunks and evergreens on the right; the leafy heart of a tree on the left, which goes when the leaves fall
// a leaf card: centre c, facing n, rolled by a; normals lean out of the crown so the light rolls over the whole tree
function card(c, n, a, size, shade) {
  const N = new THREE.Vector3(...n).normalize(), U = new THREE.Vector3(Math.cos(a), Math.sin(a), 0.3).cross(N).normalize(), V = new THREE.Vector3().crossVectors(N, U), P = [], M = [], T = [], C = [];
  for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) { const p = [c[0] + (U.x * u + V.x * v) * size, c[1] + (U.y * u + V.y * v) * size, c[2] + (U.z * u + V.z * v) * size]; P.push(...p);
    const m = new THREE.Vector3(p[0] * 1.5, (p[1] - 0.58) * 1.1 + 0.06, p[2] * 1.5).normalize(); M.push(m.x, m.y, m.z); T.push(0.25 + u * 0.24, 0.52 + v * 0.46); C.push(shade, shade, shade); }
  return { P, M, T, C };
}
function assemble(solids, cards) { // solids: [{g, c}] as in merge(), plus cards
  const g = merge(solids), n = g.attributes.position.count, P = [...g.attributes.position.array], N = [...g.attributes.normal.array], C = [...g.attributes.color.array], T = [...g.userData.uv];
  cards = cards.map((c, i) => [i % 3, c]).sort((a, b) => a[0] - b[0]).map(q => q[1]); const third = Math.ceil(cards.length / 3);
  for (const k of cards) { P.push(...k.P); N.push(...k.M); T.push(...k.T); C.push(...k.C); }
  const o = new THREE.BufferGeometry(); for (const [nm, a, w] of [['position', P, 3], ['normal', N, 3], ['color', C, 3], ['uv', T, 2]]) o.setAttribute(nm, new THREE.Float32BufferAttribute(a, w)); o.userData.shadowN = n + third * 6; return o; // shadows only need every third card
}
export function lightShadow(mesh) { mesh.onBeforeShadow = (r, o, c, sc, g) => g.setDrawRange(0, g.userData.shadowN); mesh.onAfterShadow = (r, o, c, sc, g) => g.setDrawRange(0, Infinity); }
// unit trees: 1 m tall, crown radius about 0.24; scaled per tree by its lidar height
export function treeGeos() {
  const trunk = (r0, r1, h, n) => { const g = new THREE.CylinderGeometry(r1, r0, h, n, 1, true); g.translate(0, h / 2 - 0.02, 0); return g; };
  const limb = (x, y, z, x2, y2, z2, r) => { const d = new THREE.Vector3(x2 - x, y2 - y, z2 - z), l = d.length(), g = new THREE.CylinderGeometry(r * 0.5, r, l, 4, 1, true); g.translate(0, l / 2, 0); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())); g.translate(x, y, z); return g; };
  const L0 = [[0, .70, 0, .17, .21], [.13, .57, .04, .12, .13], [-.11, .55, .10, .12, .13], [-.04, .53, -.14, .12, .13], [.05, .86, -.03, .10, .10], [.12, .74, -.09, .09, .11], [-.13, .73, .02, .09, .11], [.03, .63, .15, .09, .10], [-.06, .82, .08, .08, .09]], L1 = [[0, .72, 0, .2, .22], [.09, .56, .06, .15, .14], [-.09, .56, -.05, .15, .14]];
  const dark = (x, y, z) => { const k = leafC(x, y, z)[0] * 0.72; return [k, k, k]; };
  const oak = (lobes, per, size, det) => { const cards = [];
    for (const [x, y, z, r, ry] of lobes) for (let i = 0; i < per; i++) { const v = 1 - 2 * (i + 0.5) / per, a = i * 2.39996 + x * 40, q = Math.sqrt(1 - v * v), n = [Math.cos(a) * q, v, Math.sin(a) * q]; if (n[1] < -0.55 && y > 0.7) continue;
      const c = [x + n[0] * r * 0.86, y + n[1] * ry * 0.86, z + n[2] * r * 0.86], j = () => (rnd() - 0.5) * 1.5; cards.push(card(c, [n[0] + j(), n[1] + j(), n[2] + j()], rnd() * 6.28, size * (0.8 + 0.45 * rnd()), leafC(...c)[0] * (0.9 + 0.2 * rnd())));
      if (i % 2) { const q = [x + n[0] * r * 0.55, y + n[1] * ry * 0.55, z + n[2] * r * 0.55]; cards.push(card(q, [n[0] + j(), n[1] + j(), n[2] + j()], rnd() * 6.28, size * 1.15, leafC(...q)[0] * 0.72)); } }
    return assemble([{ g: trunk(0.013, 0.007, 0.6, det ? 7 : 4), c: barkC }, ...(det ? [[.13, .57, .04], [-.11, .55, .10], [-.04, .53, -.14]].map(p => ({ g: limb(0, 0.33, 0, ...p, 0.006), c: barkC })) : []), ...lobes.map(([x, y, z, r, ry]) => ({ g: blob(x, y, z, r * 0.58, ry * 0.58, 1), c: dark, core: 1 }))], cards); };
  const oakLo = assemble([{ g: trunk(0.013, 0.009, 0.4, 3), c: barkC }, { g: blob(0, .66, 0, .19, .26, 0), c: leafC, core: 1 }], Array.from({ length: 18 }, (_, i) => { const v = 1 - 2 * (i + 0.5) / 18, a = i * 2.4, q = Math.sqrt(1 - v * v), n = [Math.cos(a) * q, v, Math.sin(a) * q], c = [n[0] * .19, .66 + n[1] * .26, n[2] * .19]; return card(c, [n[0] + rnd() - .5, n[1] + rnd() - .5, n[2] + rnd() - .5], rnd() * 6, 0.11, leafC(...c)[0]); }));
  const cone = (y0, y1, r, n) => { const g = new THREE.ConeGeometry(r, y1 - y0, n, 1, true); g.translate(0, (y0 + y1) / 2, 0); const p = g.attributes.position; for (let i = 0; i < p.count; i++) if (p.getY(i) < y0 + 0.01) { const a = Math.atan2(p.getZ(i), p.getX(i)), k = 1 + 0.16 * Math.cos(a * 5 + y0 * 20); p.setXYZ(i, p.getX(i) * k, p.getY(i) - 0.02 * Math.cos(a * 5), p.getZ(i) * k); } g.computeVertexNormals(); return g; };
  const pineC = (x, y, z) => { const r = Math.hypot(x, z), k = 0.42 + 0.3 * y + 1.6 * r; return [k, k, k]; };
  const pineLo = assemble([{ g: trunk(0.012, 0.008, 0.3, 3), c: barkC }, ...Array.from({ length: 4 }, (_, i) => { const t = i / 4; return { g: cone(0.12 + t * 0.76, 0.12 + t * 0.76 + 0.30 * (1 - t * 0.35), 0.165 * (1 - t * 0.82), 7), c: pineC }; })], []);
  const pine = (tiers, n, core) => { const cards = [];
    for (let i = 0; i < tiers; i++) { const t = i / (tiers - 1), y = 0.17 + t * 0.77, len = 0.185 * Math.pow(1 - t, 0.85) * (0.86 + 0.28 * rnd()) + 0.035, m = Math.max(4, Math.round(n * (1 - t * 0.45)));
      for (let j = 0; j < m; j++) { const a = (j + (i % 2) * 0.5 + rnd() * 0.35) / m * 6.283, l = len * (0.82 + 0.36 * rnd()), dr = 0.16 + 0.24 * (1 - t) + 0.38 * rnd(), ca = Math.cos(a), sa = Math.sin(a), w = l * 0.34, P = [], M = [], T = [], C = [], roll = (rnd() - 0.5) * 1.3;
        for (const [u, v] of [[0, -1], [1, -1], [1, 1], [0, -1], [1, 1], [0, 1]]) { const q = u * l; P.push(ca * q - sa * v * w, y + 0.03 - q * dr + v * w * roll, sa * q + ca * v * w); const nl = Math.hypot(1, 0.75); M.push((ca * 1 - sa * v * 0.45) / nl, 0.75 / nl, (sa * 1 + ca * v * 0.45) / nl); T.push(0.505 + u * 0.49, 0.52 + v * 0.46); const k = 0.24 + 0.52 * u + 0.2 * t; C.push(k, k, k); }
        cards.push({ P, M, T, C }); } }
    return assemble([{ g: trunk(0.012, 0.003, 0.95, n > 6 ? 6 : 4), c: barkC }, { g: cone(0.16, 0.97, 0.085, core), c: () => [0.36, 0.36, 0.36] }], cards); };
  const bush = () => { const cards = []; for (let i = 0; i < 26; i++) { const v = 1 - i / 26, a = i * 2.4, q = Math.sqrt(1 - v * v), n = [Math.cos(a) * q, v, Math.sin(a) * q], k = 0.7 + 0.3 * v; const c = card([n[0] * .85, .25 + n[1] * .62, n[2] * .85], [n[0] + rnd() - .5, n[1] + rnd() - .5, n[2] + rnd() - .5], rnd() * 6, .42, k); for (let m = 0; m < 6; m++) { c.M[m * 3] = n[0]; c.M[m * 3 + 1] = n[1] * 0.8 + 0.3; c.M[m * 3 + 2] = n[2]; } cards.push(c); } return assemble([{ g: blob(0, 0.25, 0, .82, .66, 1), c: () => [0.42, 0.42, 0.42], core: 1 }], cards); };
  return { oak: [oak(L0, 15, 0.062, 1), oak(L1, 15, 0.085, 0), oakLo], pine: [pine(26, 13, 9), pine(14, 8, 6), pineLo], bush: bush() };
}
// leafy = a card or heart of a tree that loses its leaves (evergreens use the right half of the picture)
const TREETONE = `bool leafy = vMapUv.x < 0.5 && vColor.r > 0.0; vec3 px0 = texture2D(map, vMapUv).rgb; bool twig = leafy && px0.r > 1.7 * px0.g + 0.02;
      if (leafy && !twig && uW.w > 0.0) { float lu = dot(diffuseColor.rgb, vec3(0.3,0.6,0.1)) * 1.25; vec3 fallC = vTr < 0.30 ? vec3(2.5,0.62,0.10) : vTr < 0.62 ? vec3(2.5,1.12,0.12) : vTr < 0.82 ? vec3(2.0,1.45,0.16) : vec3(1.35,0.72,0.28); diffuseColor.rgb = mix(diffuseColor.rgb, lu * fallC, clamp(uW.w * 1.5 - 0.5 * vTr, 0.0, 1.0)); }
      `;
const TREESNOW = `if (uW.x > 0.05 && vColor.r > 0.0) diffuseColor.rgb = mix(diffuseColor.rgb, SNOW, (twig ? 0.5 : 1.0) * smoothstep(0.35, 0.95, uW.x * 0.85 + 0.45 * vNw.y - 0.22 + (vMapUv.y > 0.05 ? 0.75 * (px0.r - 0.62) : 0.0) + 0.22 * (vnoise(vW.xz * 0.9 + vW.y * 0.9) - 0.5)));
      `;
export function treeMaterial() {
  const m = patch(new THREE.MeshLambertMaterial({ vertexColors: true, map: leafAtlas(), alphaTest: 0.42, side: THREE.DoubleSide, shadowSide: THREE.DoubleSide }), 'rt-tree', { easy: 'if (vMapUv.y > 0.05 && uG.y < 0.6) diffuseColor.a = min(1.0, diffuseColor.a * 2.6);' + TREETONE + 'if (vColor.r < 0.0 || twig) diffuseColor.rgb = vec3(0.115,0.085,0.06);' + TREESNOW,
    vHead: 'varying float vTr; uniform vec4 uG;', fHead: 'varying float vTr;',
    vMain: `vTr = 0.5;
      #ifdef USE_INSTANCING
        vTr = fract(instanceMatrix[3].x * 0.317 + instanceMatrix[3].z * 0.731); if (uv.x < 0.5 && uv.y > 0.05 && fract(color.r * 91.7) < 0.62 * (1.0 - uG.y)) transformed = vec3(0.0, 0.3, 0.0); /* a bare crown needs fewer sprays */ { float hh = length(instanceMatrix[1].xyz), ph = instanceMatrix[3].x * 0.37 + instanceMatrix[3].z * 0.23, k = position.y * position.y; transformed.x += k * (sin(uT * 1.1 + ph) * 0.010 + sin(uT * 2.7 + ph * 2.0 + position.z * 9.0) * 0.004); transformed.z += k * sin(uT * 0.9 + ph * 1.3) * 0.008; }
      #endif`,
    color: `{ vec2 px = vMapUv * vec2(512.0, 256.0); float mip = max(0.0, log2(max(length(dFdx(px)), length(dFdy(px))))); if (vMapUv.y > 0.05) diffuseColor.a = min(1.0, diffuseColor.a * (1.0 + mip * mix(0.75, 0.28, uG.y))); if (vMapUv.y > 0.05) { vec3 gn = normalize(cross(dFdx(vW), dFdy(vW))); diffuseColor.a *= smoothstep(0.04, 0.26, abs(dot(gn, normalize(vW - cameraPosition)))); } } // far leaves must not thin out
      ` + TREETONE + `
      if (twig) diffuseColor.rgb = vec3(0.150,0.130,0.115); else if (vColor.r < 0.0) diffuseColor.rgb = mix(vec3(0.115,0.085,0.06), vec3(0.150,0.130,0.115), 1.0 - uG.y) * (0.7 + 0.6 * vnoise(vec2(vW.x * 6.0 + vW.z * 6.0, vW.y * 1.4))); else if (vMapUv.y > 0.05) { diffuseColor.rgb *= 1.32 * (0.80 + 0.40 * vnoise(vec2(vW.x + vW.y * 0.7, vW.z - vW.y * 0.6) * 0.9)); } else {
        vec3 q = vW + vNw * 0.3; float d = length(vW - cameraPosition), nr = 1.0 - smoothstep(35.0, 120.0, d);
        vec3 aw = abs(vNw); aw /= aw.x + aw.y + aw.z; // leaf clumps projected from three sides so they never streak
        #ifdef LITE
        #define LEAF(f) vnoise((aw.y > 0.6 ? q.xz : aw.x > aw.z ? q.zy : q.xy) * f)
        #else
        #define LEAF(f) (vnoise(q.zy * f) * aw.x + vnoise(q.xz * f) * aw.y + vnoise(q.xy * f) * aw.z)
        #endif
        float mid = LEAF(1.7);
        #ifdef LITE
        float fine = mid;
        #else
        float fine = LEAF(5.0);
        #endif
        diffuseColor.rgb *= 0.42 + 0.60 * mid + 0.55 * fine;
        float rim = abs(dot(normalize(vNw), normalize(vW - cameraPosition))); // ragged leafy outline
        if (mid * 0.5 + fine * 0.6 < 0.72 * (1.0 - smoothstep(0.0, 0.7, rim))) discard;
        }
      ` + TREESNOW,
    out: `if (vColor.r > 0.0 && !twig) { vec3 V = normalize(vW - cameraPosition); outgoingLight += diffuseColor.rgb * (vec3(1.0,0.95,0.45) * pow(max(0.0, dot(V, uSun)), 3.0) * 0.55 + vec3(0.62,0.68,0.42) * 0.30); }`, // light through the leaves
  });
  const f = m.onBeforeCompile; m.onBeforeCompile = sh => { f(sh); sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal);'); }; // cards are lit by the crown's shape, not by which side faces us
  return m;
}

// ---------- ground paint for one 300 m tile, drawn once into a texture ----------
const G_COL = ['#54565a', '#45474b', '#77746d', '#a9a59b', '#2f9fc9', '#3c6f55', '#9a7f58'];
const hex6 = v => '#' + v.toString(16).padStart(6, '0');
export function paintGround(world, x, z, d, px) {
  const T = world.tileSize, X = x * T, Z = z * T, k = px / T, cv = document.createElement('canvas'); cv.width = cv.height = px; const g = cv.getContext('2d');
  const tr = world.treesOf(d, x, z), ph = d.ph, ta = ph ? 0.3 : 0.62;
  if (ph) { g.globalAlpha = d.wild ? 0.4 : 0.82; g.imageSmoothingQuality = 'high'; g.drawImage(ph.img, ph.sx, ph.sy, ph.sw, ph.sw, 0, 0, px, px); g.globalAlpha = 1; } // real ground colours from the aerial photo
  for (let i = 0; i < tr.length; i += 3) { const r = Math.max(2.5, tr[i + 2] * 0.27) * k, a = (tr[i] - X) * k, b = (tr[i + 1] - Z) * k; const gr = g.createRadialGradient(a, b, r * 0.2, a, b, r); const c = (i % 9) < 3 ? '92,74,48' : '66,70,38'; gr.addColorStop(0, `rgba(${c},${ta})`); gr.addColorStop(1, `rgba(${c},0)`); g.fillStyle = gr; g.fillRect(a - r, b - r, 2 * r, 2 * r); }
  if (!ph) for (const b of d.b) { let cx = 0, cz = 0; for (const p of b.p) { cx += p[0]; cz += p[1]; } cx = (cx / b.p.length - X) * k; cz = (cz / b.p.length - Z) * k; const r = (b.c === 'shed' ? 7 : 24) * k, gr = g.createRadialGradient(cx, cz, 0, cx, cz, r); gr.addColorStop(0, 'rgba(104,148,66,.55)'); gr.addColorStop(1, 'rgba(104,148,66,0)'); g.fillStyle = gr; g.fillRect(cx - r, cz - r, 2 * r, 2 * r); }
  // gravelly road shoulders
  g.lineJoin = g.lineCap = 'round';
  for (const ei of world.edgesNear(X + T / 2, Z + T / 2, T * 0.72)) { const e = world.edges[ei]; g.strokeStyle = e.c === 'track' ? 'rgba(120,98,66,.7)' : ph ? 'rgba(122,114,96,.4)' : 'rgba(122,114,96,.62)'; g.lineWidth = (e.w + (e.c === 'track' ? 0.6 : 1.5)) * k; g.beginPath(); e.p.forEach((p, i) => i ? g.lineTo((p[0] - X) * k, (p[1] - Z) * k) : g.moveTo((p[0] - X) * k, (p[1] - Z) * k)); g.stroke(); }
  for (const pass of [6, 5, 2, 1, 0, 3, 4]) for (const [qi, q] of (d.g || []).entries()) {
    if (q[0] !== pass) continue; g.beginPath();
    for (let r = 1; r < q.length; r++) { const a = q[r]; g.moveTo(a[0] / 10 * k, a[1] / 10 * k); for (let i = 2; i < a.length; i += 2) g.lineTo(a[i] / 10 * k, a[i + 1] / 10 * k); g.closePath(); }
    let c = G_COL[pass]; if (pass === 0) { const h = (q[1][0] * 7 + q[1][1] * 13) % 10; c = h < 6 ? c : h < 8 ? '#8d897f' : '#7a6f5c'; }
    if (d.gc && d.gc[qi] >= 0 && pass !== 4 && pass !== 5) c = hex6(paveTone(d.gc[qi])); // its real colour from the photo // asphalt, concrete or gravel drive
    if (pass === 4) { g.strokeStyle = '#d8d4c8'; g.lineWidth = 1.6 * k; g.stroke(); } else if (pass === 5) { g.strokeStyle = '#e6e6e6'; g.lineWidth = .3 * k; }
    g.fillStyle = c; g.fill('evenodd');
  }
  world.trails?.paint(g, X, Z, T, k);
  for (const p of d.pools || []) { g.beginPath(); g.ellipse((p.x - X) * k, (p.z - Z) * k, p.a * k, p.b * k, p.r, 0, 7); g.strokeStyle = '#d8d4c8'; g.lineWidth = 1.6 * k; g.stroke(); g.fillStyle = G_COL[4]; g.fill(); }
  const t = new THREE.CanvasTexture(cv); t.flipY = false; t.premultiplyAlpha = true; t.anisotropy = 4; return t; // colours are decoded in the shader
}

// Falling rain and snow: a box of drops that travels with the camera. All movement happens on the graphics card.
import * as THREE from 'three';
import { uT, uG } from './gfx.js';
const BOX = [44, 26, 44], wrap = 'vec3 B = vec3(44.0, 26.0, 44.0); vec3 p = mod(seed.xyz * B + V * uT - cameraPosition, B) - B * 0.5 + cameraPosition;';
export class Precip {
  constructor(scene, touch) {
    this.uCar = { value: new THREE.Vector3() }; const U = { uT, uG, uCar: this.uCar };
    const make = (n, per, vs, fs, Kind) => { const S = new Float32Array(n * per * 4), E = new Float32Array(n * per); for (let i = 0; i < n; i++) { const s = [Math.random(), Math.random(), Math.random(), (i + 0.5) / n]; for (let k = 0; k < per; k++) { S.set(s, (i * per + k) * 4); E[i * per + k] = k; } }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * per * 3), 3)); g.setAttribute('seed', new THREE.BufferAttribute(S, 4)); g.setAttribute('end', new THREE.BufferAttribute(E, 1));
      const m = new Kind(g, new THREE.ShaderMaterial({ uniforms: U, transparent: true, depthWrite: false, vertexShader: 'attribute vec4 seed; attribute float end; uniform float uT; uniform vec4 uG; uniform vec3 uCar; varying float vA;\n' + vs, fragmentShader: 'varying float vA;\n' + fs })); m.frustumCulled = false; m.renderOrder = 20; m.visible = false; scene.add(m); return m; };
    this.rain = make(touch ? 700 : 1600, 2, `void main(){ vec3 V = vec3(2.0, -17.0, 1.2); ${wrap} p += end * (V - uCar) * 0.045; vec4 m = viewMatrix * vec4(p, 1.0); vA = (seed.w < uG.z ? 0.55 : 0.0) * (1.0 - end * 0.7) * smoothstep(0.6, 2.5, -m.z); gl_Position = projectionMatrix * m; }`, 'void main(){ if (vA < 0.01) discard; gl_FragColor = vec4(0.80, 0.86, 0.93, vA); }', THREE.LineSegments);
    this.snow = make(touch ? 1100 : 2600, 1, `void main(){ vec3 V = vec3(1.1, -1.9 - seed.w, 0.7); ${wrap} p.x += sin(uT * 1.3 + seed.w * 60.0) * 0.4; p.z += cos(uT * 1.1 + seed.x * 50.0) * 0.4; vec4 m = viewMatrix * vec4(p, 1.0); vA = (seed.w < uG.w ? 0.9 : 0.0) * smoothstep(0.8, 3.0, -m.z) * (1.0 - smoothstep(16.0, 22.0, -m.z)); gl_Position = projectionMatrix * m; gl_PointSize = clamp(${touch ? '52.0' : '66.0'} * (0.7 + 0.6 * seed.y) / max(1.0, -m.z), 1.5, 14.0); }`, 'void main(){ float d = length(gl_PointCoord - 0.5); float a = vA * (1.0 - smoothstep(0.25, 0.5, d)); if (a < 0.02) discard; gl_FragColor = vec4(0.95, 0.97, 1.0, a); }', THREE.Points);
  }
  update(vx, vz) { this.uCar.value.set(vx, 0, vz); this.rain.visible = uG.value.z > 0.02; this.snow.visible = uG.value.w > 0.02; }
}

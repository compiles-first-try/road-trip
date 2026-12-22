// Rear-view mirror: a second camera looks backwards from the car into a small picture, which is then drawn flipped into the #mirror frame on the screen.
import * as THREE from 'three';

export class Mirror {
  constructor(renderer, scene, el, touch) {
    Object.assign(this, { r: renderer, scene, el, every: touch ? 3 : 2, n: 0, on: true, dirty: true }); // redrawn every 2nd frame (3rd on phones), shown on every frame
    this.cam = new THREE.PerspectiveCamera(24, 3, 0.3, 9000);
    this.rt = new THREE.WebGLRenderTarget(touch ? 300 : 512, touch ? 100 : 170, { type: THREE.HalfFloatType, samples: touch ? 0 : 2 });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.MeshBasicMaterial({ map: this.rt.texture, depthTest: false, depthWrite: false, side: THREE.DoubleSide, fog: false }));
    this.quad.scale.x = -1; this.quad.frustumCulled = false; this.s2 = new THREE.Scene(); this.s2.add(this.quad); this.oc = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.v = new THREE.Vector4(); this.look = new THREE.Vector3();
  }
  // P = player, y = road height, h = eye height, hide = things not to show (own car, GPS arrow, route line), sky = dome to re-centre
  draw(P, y, h, len, hide, sky) {
    const r = this.r;
    if (this.dirty || this.n++ % this.every === 0) {
      this.dirty = false; const back = len / 2 - 0.3; this.cam.position.set(P.x - P.fx * back, y + h, P.z - P.fz * back);
      this.cam.lookAt(this.look.set(P.x - P.fx * (back + 30), y + h - 1.6 - (P.slope || 0) * 30, P.z - P.fz * (back + 30)));
      const was = hide.map(o => o && o.visible), au = r.shadowMap.autoUpdate, sp = sky.position.clone(); hide.forEach(o => { if (o) o.visible = false; }); r.shadowMap.autoUpdate = false; sky.position.copy(this.cam.position);
      r.setRenderTarget(this.rt); r.render(this.scene, this.cam); r.setRenderTarget(null);
      hide.forEach((o, i) => { if (o) o.visible = was[i]; }); r.shadowMap.autoUpdate = au; sky.position.copy(sp);
    }
    const b = this.el.getBoundingClientRect(); if (!b.width) return; const H = innerHeight;
    r.getViewport(this.v); const ac = r.autoClear; r.autoClear = false; r.setViewport(b.left + 3, H - b.bottom + 3, b.width - 6, b.height - 6); r.render(this.s2, this.oc); r.setViewport(this.v); r.autoClear = ac;
  }
}

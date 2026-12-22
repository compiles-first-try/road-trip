// Real rigid-body physics with Rapier (WASM). The player car is a dynamic body on a
// ray-cast vehicle (4 wheels with real suspension) driving on a heightfield built from the
// lidar ground + graded roads. An "arcade layer" sets forward speed and yaw rate while the
// wheels touch the ground, so steering stays as snappy as before; in the air the car is
// pure physics (jumps, rolls, tumbles). Traffic cars are kinematic bodies that become
// dynamic wrecks in big crashes. Buildings are static convex hulls; road-work cones are
// light dynamic bodies.
let R = null;

export async function loadRapier() {
  try {
    const m = await import('@dimforge/rapier3d-compat');
    R = m.default || m; await R.init(); return true;
  } catch (e) { console.warn('Rapier failed to load, using built-in physics', e); return false; }
}

const STEP = 1 / 60, GN = 96, GS = 2; // ground heightfield: 96 x 2 m = 192 m square around the car
const ROAD_TOP = 0.25; // road surface sits this far above world.h()

export class Physics {
  constructor(world) {
    this.W = world;
    this.w = new R.World({ x: 0, y: -9.81, z: 0 }); this.w.timestep = STEP;
    this.eq = new R.EventQueue(true);
    this.acc = 0; this.ground = null; this.gc = [1e9, 1e9]; this.gVer = -1; this.gT = 0;
    this.bld = new Map(); this.bldT = 0; this.npc = new Map(); this.cones = new Map();
    this.info = new Map(); // collider handle -> {type, ref}
    this.hits = []; this.contacts = 0; this.car = null;
  }

  // ---------- ground ----------
  updateGround(x, z, force) {
    const moved = Math.abs(x - this.gc[0]) > 36 || Math.abs(z - this.gc[1]) > 36;
    const dataChanged = this.gVer !== this.W.demVer && performance.now() - this.gT > 700;
    if (!force && !moved && !dataChanged) return;
    const half = GN * GS / 2, cx = Math.round(x / GS) * GS, cz = Math.round(z / GS) * GS;
    const H = new Float32Array((GN + 1) * (GN + 1));
    // column-major: index = row(z) + col(x) * (rows+1)
    for (let j = 0; j <= GN; j++) { const px = cx - half + j * GS; for (let i = 0; i <= GN; i++) H[i + j * (GN + 1)] = this.W.h(px, cz - half + i * GS) + ROAD_TOP; }
    const old = this.ground;
    this.ground = this.w.createCollider(R.ColliderDesc.heightfield(GN, GN, H, { x: GN * GS, y: 1, z: GN * GS }).setTranslation(cx, 0, cz).setFriction(1.0));
    this.info.set(this.ground.handle, { type: 'ground' });
    if (old) { this.info.delete(old.handle); this.w.removeCollider(old, false); }
    this.gc = [cx, cz]; this.gVer = this.W.demVer; this.gT = performance.now();
  }

  // ---------- buildings: static convex hulls near the car ----------
  updateBuildings(x, z) {
    const now = performance.now(); if (now - this.bldT < 500) return; this.bldT = now;
    const W = this.W, T = W.tileSize, tx = Math.floor(x / T), tz = Math.floor(z / T), keep = new Set();
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const t = W.tiles.get((tx + i) + ',' + (tz + j)); if (!t || !t.buildings) continue;
      for (const b of t.buildings) {
        const bx = (b.bb[0] + b.bb[2]) / 2, bz = (b.bb[1] + b.bb[3]) / 2;
        if (Math.abs(bx - x) > 140 || Math.abs(bz - z) > 140) continue;
        keep.add(b); if (this.bld.has(b)) continue;
        { const q = W.roadQuery(bx, bz, 20); if (q && q.d < q.e.w / 2) { this.bld.set(b, []); continue; } } // canopy / carport over a road: drive under it
        let gmin = Infinity; for (const [px, pz] of b.p) gmin = Math.min(gmin, W.hRaw ? W.hRaw(px, pz) : W.h(px, pz));
        const top = b.top ?? gmin + (b.h || 6), bot = Math.min(gmin, top - 3) - 3, hy = (top - bot) / 2, cols = [];
        // one thin wall per footprint edge: follows L- and U-shaped buildings exactly (a convex hull would wall off courtyards and service lanes)
        const pts = b.p, n = pts.length - (pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1] ? 1 : 0);
        for (let k = 0; k < n; k++) {
          const [x1, z1] = pts[k], [x2, z2] = pts[(k + 1) % n], L = Math.hypot(x2 - x1, z2 - z1); if (L < 0.2) continue;
          // a wall that a road runs through (passage under a building, gate, map mismatch) is left open so the road stays drivable
          { let cross = false; const ns = Math.min(40, Math.ceil(L / 0.6)); for (let f = 0; f <= ns && !cross; f++) { const q = W.roadQuery(x1 + (x2 - x1) * f / ns, z1 + (z2 - z1) * f / ns, 6); cross = !!(q && q.e.c !== 'track' && q.d < 0.5); } if (cross) continue; } // road centreline crosses this wall
          const a = Math.atan2(x2 - x1, z2 - z1);
          const c = this.w.createCollider(R.ColliderDesc.cuboid(0.25, hy, L / 2 + 0.25).setTranslation((x1 + x2) / 2, bot + hy, (z1 + z2) / 2)
            .setRotation({ x: 0, y: Math.sin(a / 2), z: 0, w: Math.cos(a / 2) }).setFriction(0.6).setRestitution(0.1));
          this.info.set(c.handle, { type: 'bld', ref: b }); cols.push(c);
        }
        this.bld.set(b, cols);
      }
    }
    for (const [b, cols] of this.bld) if (!keep.has(b)) { for (const c of cols) { this.info.delete(c.handle); this.w.removeCollider(c, false); } this.bld.delete(b); }
  }

  // ---------- player car ----------
  makeCar(spec, x, y, z, ang) {
    if (this.car) { for (let i = 0; i < this.car.numColliders(); i++) this.info.delete(this.car.collider(i).handle); this.w.removeRigidBody(this.car); this.car = null; }
    const [bw, bh, bl] = spec.body, ch = spec.cab[1], hh = (bh + ch) / 2;
    const body = this.w.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(x, y, z).setRotation(yawQ(ang))
      .setLinearDamping(0.02).setAngularDamping(0.8).setCcdEnabled(true).setCanSleep(false));
    const vol = bw * (bh + ch) * bl;
    const hull = this.w.createCollider(R.ColliderDesc.cuboid(bw / 2, hh, bl / 2).setTranslation(0, 0.35 + hh, 0)
      .setDensity(900 / vol).setFriction(0.4).setRestitution(0.15)
      .setActiveEvents(R.ActiveEvents.COLLISION_EVENTS | R.ActiveEvents.CONTACT_FORCE_EVENTS).setContactForceEventThreshold(2000), body);
    // ballast low in the floor: heavy and low = hard to roll, like a real car's engine + battery
    this.w.createCollider(R.ColliderDesc.cuboid(bw / 2 - 0.3, 0.08, bl / 2 - 0.6).setTranslation(0, 0.25, 0).setDensity(700 / ((bw - 0.6) * 0.16 * (bl - 1.2))).setSensor(true), body);
    this.info.set(hull.handle, { type: 'player' });
    const v = this.w.createVehicleController(body), wx = bw / 2 - 0.15, wz = bl * 0.3;
    for (const [px, pz] of [[-wx, wz], [wx, wz], [-wx, -wz], [wx, -wz]]) v.addWheel({ x: px, y: 0.7, z: pz }, { x: 0, y: -1, z: 0 }, { x: -1, y: 0, z: 0 }, 0.32, 0.38);
    for (let i = 0; i < 4; i++) {
      v.setWheelSuspensionStiffness(i, 34); v.setWheelSuspensionCompression(i, 2.6); v.setWheelSuspensionRelaxation(i, 3.4);
      v.setWheelMaxSuspensionTravel(i, 0.3); v.setWheelMaxSuspensionForce(i, 60000); v.setWheelFrictionSlip(i, 2.5); v.setWheelSideFrictionStiffness(i, 1.2);
    }
    this.car = body; this.veh = v; this.mass = body.mass();
  }
  teleport(x, y, z, ang, speed = 0) {
    if (!this.car) return; this.updateGround(x, z, true);
    this.dv = 0; this.car.setTranslation({ x, y, z }, true); this.car.setRotation(yawQ(ang), true);
    this.car.setLinvel({ x: Math.sin(ang) * speed, y: 0, z: Math.cos(ang) * speed }, true); this.car.setAngvel({ x: 0, y: 0, z: 0 }, true);
  }

  // ---------- traffic ----------
  syncTraffic(traffic, px, pz) {
    const alive = new Set();
    for (const c of traffic.cars) {
      alive.add(c);
      let b = this.npc.get(c);
      if (!b) {
        if (Math.hypot(c.x - px, c.z - pz) > 160) continue;
        b = this.w.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(c.x, this.W.h(c.x, c.z) + ROAD_TOP, c.z).setRotation(yawQ(Math.atan2(c.hx, c.hz))));
        const col = this.w.createCollider(R.ColliderDesc.cuboid(0.97, 0.75, 2.3).setTranslation(0, 1.1, 0).setDensity(1400 / (2.16 * 1.5 * 4.5)).setFriction(0.5), b);
        this.info.set(col.handle, { type: 'npc', ref: c }); b.userData = col.handle; this.npc.set(c, b);
      }
      if (c.wreck) {
        const t = b.translation(), q = b.rotation(); c.x = t.x; c.z = t.z; c.mesh.position.set(t.x, t.y, t.z); c.mesh.quaternion.set(q.x, q.y, q.z, q.w);
        if (t.y < this.W.h(t.x, t.z) - 6 || Math.hypot(t.x - px, t.z - pz) > 170) c.wreck.t = 0;
      } else if (Math.hypot(c.x - px, c.z - pz) > 170) { this.dropNpc(c, b); }
      else { const m = c.mesh; b.setNextKinematicTranslation({ x: m.position.x, y: m.position.y, z: m.position.z }); m.quaternion.setFromEuler(m.rotation); const q = m.quaternion; b.setNextKinematicRotation({ x: q.x, y: q.y, z: q.z, w: q.w }); }
    }
    for (const [c, b] of this.npc) if (!alive.has(c)) this.dropNpc(c, b);
  }
  dropNpc(c, b) { this.info.delete(b.userData); this.w.removeRigidBody(b); this.npc.delete(c); }
  wreck(c, vx, vz, power) {
    const b = this.npc.get(c); if (!b || c.wreck) return;
    c.wreck = { t: 7 }; b.setBodyType(R.RigidBodyType.Dynamic, true);
    b.setLinvel({ x: c.hx * c.speed + vx, y: 2 + power * 0.25, z: c.hz * c.speed + vz }, true);
    b.setAngvel({ x: (Math.random() - .5) * power * 0.25, y: (Math.random() - .5) * power * 0.3, z: (Math.random() - .5) * power * 0.4 }, true);
  }

  // ---------- cones ----------
  syncCones(traffic, px, pz) {
    const alive = new Set();
    for (const k of traffic.cones) {
      alive.add(k); let b = this.cones.get(k); const m = k.mesh;
      const near = Math.hypot(m.position.x - px, m.position.z - pz) < 90;
      if (!b && near) {
        b = this.w.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(m.position.x, m.position.y, m.position.z).setLinearDamping(0.3).setAngularDamping(0.4));
        const col = this.w.createCollider(R.ColliderDesc.cone(0.4, 0.3).setTranslation(0, 0.4, 0).setDensity(40).setFriction(0.7).setActiveEvents(R.ActiveEvents.COLLISION_EVENTS), b);
        this.info.set(col.handle, { type: 'cone', ref: k }); b.userData = col.handle; this.cones.set(k, b);
      } else if (b && !near) { this.info.delete(b.userData); this.w.removeRigidBody(b); this.cones.delete(k); b = null; }
      if (b) { const t = b.translation(), q = b.rotation(); m.position.set(t.x, t.y, t.z); m.quaternion.set(q.x, q.y, q.z, q.w); }
    }
    for (const [k, b] of this.cones) if (!alive.has(k)) { this.info.delete(b.userData); this.w.removeRigidBody(b); this.cones.delete(k); }
  }

  // ---------- stepping ----------
  // ctl: {speed: wanted forward speed (m/s), yaw: yaw rate (rad/s), grip: lateral grip (1/s)}
  step(dt, ctl) {
    const b = this.car; if (!b) return;
    this.acc = Math.min(this.acc + dt, STEP * 7); this.hits.length = 0; this.dv = (this.dv || 0) + (ctl.dv || 0);
    let first = true;
    while (this.acc >= STEP) {
      this.acc -= STEP;
      let n = 0; for (let i = 0; i < 4; i++) if (this.veh.wheelIsInContact(i)) n++;
      this.contacts = n;
      const q = b.rotation(), f = rot(q, 0, 0, 1), up = rot(q, 0, 1, 0);
      if (n >= 2 && up.y > 0.5) {
        const fl = Math.hypot(f.x, f.z) || 1, fx = f.x / fl, fz = f.z / fl, v = b.linvel();
        const vf = v.x * fx + v.z * fz, lx = v.x - fx * vf, lz = v.z - fz * vf, k = Math.exp(-ctl.grip * STEP);
        // forward speed is set directly (arcade-punchy); sideways slip fades by grip; vertical stays physical
        let dv = 0; if (ctl.hold) dv = -vf; else if (first) { dv = this.dv; this.dv = 0; } // pedal change applied once (carried over if a frame had no substep); gravity stays physical
        b.setLinvel({ x: fx * (vf + dv) + lx * k, y: v.y + f.y / fl * dv, z: fz * (vf + dv) + lz * k }, true);
        const av = b.angvel(); b.setAngvel({ x: av.x * 0.85, y: ctl.yaw * up.y, z: av.z * 0.85 }, true);
      }
      else if (first) this.dv = 0; // airborne: pedals do nothing
      first = false;
      this.veh.updateVehicle(STEP);
      this.w.step(this.eq);
      this.eq.drainContactForceEvents(e => {
        const a = this.info.get(e.collider1()), c = this.info.get(e.collider2()); const other = a && a.type === 'player' ? c : a; if (!other) return;
        this.hits.push({ type: other.type, ref: other.ref, impact: e.totalForceMagnitude() * STEP / this.mass });
      });
      this.eq.drainCollisionEvents((h1, h2, started) => {
        if (!started) return; const a = this.info.get(h1), c = this.info.get(h2); if (!a || !c) return;
        if (a.type === 'cone' && (c.type === 'player' || c.type === 'npc')) this.hits.push({ type: 'cone', ref: a.ref, impact: 0 });
        if (c.type === 'cone' && (a.type === 'player' || a.type === 'npc')) this.hits.push({ type: 'cone', ref: c.ref, impact: 0 });
      });
    }
  }
  // write the car's pose into the game's player object
  readCar(P) {
    const b = this.car, t = b.translation(), q = b.rotation(), v = b.linvel(), f = rot(q, 0, 0, 1), up = rot(q, 0, 1, 0);
    const fl = Math.hypot(f.x, f.z) || 1;
    P.x = t.x; P.z = t.z; P.y = t.y - ROAD_TOP; P.bodyY = t.y; P.quat = q; P.up = up.y;
    if (fl > 0.2) { P.ang = Math.atan2(f.x, f.z); P.fx = f.x / fl; P.fz = f.z / fl; }
    P.vx = v.x; P.vz = v.z; P.vy = v.y; P.speed = v.x * P.fx + v.z * P.fz; P.slope = f.y / fl;
    P.grounded = this.contacts >= 2;
  }
}

function yawQ(a) { return { x: 0, y: Math.sin(a / 2), z: 0, w: Math.cos(a / 2) }; }
function rot(q, x, y, z) { // rotate vector by quaternion
  const ix = q.w * x + q.y * z - q.z * y, iy = q.w * y + q.z * x - q.x * z, iz = q.w * z + q.x * y - q.y * x, iw = -q.x * x - q.y * y - q.z * z;
  return { x: ix * q.w + iw * -q.x + iy * -q.z - iz * -q.y, y: iy * q.w + iw * -q.y + iz * -q.x - ix * -q.z, z: iz * q.w + iw * -q.z + ix * -q.y - iy * -q.x };
}

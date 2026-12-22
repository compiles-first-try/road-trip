// Road Trip: East Hampton — game loop, player car, poop meter, shops, HUD.
import * as THREE from 'three';
import { skyMaterial, uT, SUN_DIR, HORIZON, setSimple, setLeaves } from './gfx.js';
import { lookOf, dress, partStats, plain } from './mods.js';
import { PaintShop } from './paintshop.js';
import { Weather } from './weather.js';
import { Precip } from './precip.js';
import { World, SPECIAL } from './world.js';
import { Traffic, makeCarMesh, pointAhead, carCircles, loadCarModels, hasModel, CAR_MODELS } from './traffic.js';
import { TRAIL_KIND } from './trails.js';
import { Grass } from './grass.js';
import { Lava, LAVA_HEAD } from './lava.js';
import { Tally } from './receipt.js';
import { Mirror } from './mirror.js';
import { MAKERS } from './rides.js';
import { Encounter } from './encounter.js';
import { loadRapier, Physics } from './physics.js';
let PHYS = null; // Rapier physics (null = built-in arcade physics fallback)

const $ = id => document.getElementById(id);
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const MPH = 2.237;

// ---------------- data ----------------
const CARS = {
  minivan: { name: 'Family Minivan', price: 0, max: 33, accel: 7, turn: 1.0, armor: 1.0, color: 0x3d6fa8, model: 'van', h: 1.75, len: 5.1, body: [2.0, 1.0, 5.1], cab: [1.9, 0.85, 3.5, -0.2] },
  wagon: { name: 'Station Wagon', price: 200, max: 37, accel: 8.5, turn: 1.12, armor: 1.0, color: 0x6b8f5e, model: 'suv', h: 1.6, len: 4.9, body: [1.9, 0.8, 4.9], cab: [1.8, 0.65, 3.0, -0.4] },
  pickup: { name: 'Big Pickup Truck', price: 350, max: 35, accel: 8, turn: 0.95, armor: 0.55, color: 0x8a2b2b, model: 'truck', h: 1.9, len: 5.6, body: [2.05, 1.0, 5.6], cab: [1.95, 0.8, 1.9, 0.9] },
  hatch: { name: 'Hot Hatch', price: 420, max: 43, accel: 10.5, turn: 1.28, armor: 1.2, color: 0xd8432b, model: 'hatchback-sports', h: 1.45, len: 4.2, body: [1.85, 0.7, 4.2], cab: [1.7, 0.6, 2.2, -0.3] },
  luxe: { name: 'Fancy SUV', price: 520, max: 42, accel: 10, turn: 1.05, armor: 0.75, color: 0x23303d, model: 'suv-luxury', h: 1.75, len: 5.0, body: [2.0, 0.95, 5.0], cab: [1.9, 0.75, 3.2, -0.3] },
  ebike: { name: 'E-Bike', note: '28 mph · silent · rides trails at full speed', price: 120, max: 12.6, accel: 4.6, turn: 1.45, armor: 1.5, make: 'ebike', trail: true, solo: true, snd: 'ebike', lean: 0.42, cam: [4.4, 2.35], h: 1.8, len: 1.9, body: [1.2, 0.6, 2.1], cab: [0.6, 0.8, 0.8, 0] },
  kart: { name: 'Phony Kart 125', note: '125cc shifter, shifts by itself · fragile', price: 450, max: 40, accel: 15, turn: 1.5, armor: 1.7, make: 'kart', solo: true, snd: 'kart', cam: [4.3, 1.75], h: 1.1, len: 2.4, body: [1.5, 0.35, 2.4], cab: [0.7, 0.6, 0.8, -0.2] },
  bus: { name: 'Retired School Bus', price: 700, max: 29, accel: 5, turn: 0.72, armor: 0.3, make: 'bus', snd: 'big', cam: [11.5, 5.2], h: 2.8, len: 8.4, body: [2.4, 1.3, 8.4], cab: [2.3, 1.2, 7, 0] },
  rv: { name: 'Rolling Throne RV', note: 'tiny toilet on board: urge rises 40% slower', price: 900, max: 30, accel: 5, turn: 0.78, armor: 0.7, make: 'rv', urge: 0.6, snd: 'big', cam: [9.8, 4.7], h: 2.9, len: 6.5, body: [2.3, 1.3, 6.5], cab: [2.2, 1.2, 5, 0] },
  coupe: { name: 'Sports Coupe', price: 600, max: 47, accel: 12, turn: 1.25, armor: 1.5, color: 0xf2c230, model: 'sedan-sports', h: 1.3, len: 4.4, body: [1.9, 0.6, 4.4], cab: [1.65, 0.45, 1.9, -0.3] },
};
const UPGRADES = {
  engine: { name: 'Engine tune', desc: '+8% top speed, +12% acceleration', cost: [80, 140, 220] },
  tires: { name: 'Grippy tires', desc: 'Better grip, less off-road slowdown, fewer flats', cost: [60, 110, 170] },
  armor: { name: 'Bumper armor', desc: '-18% crash damage', cost: [70, 120, 190] },
  seat: { name: 'Clench-o-Matic seat', desc: 'Urge rises 12% slower', cost: [90, 150, 240] },
};
const ITEMS = {
  mints: { name: 'Clench Mints', price: 10, desc: 'Urge -15 right away', key: '1' },
  fiber: { name: 'Fiber Freeze Bar', price: 20, desc: 'Urge rises half as fast for 60 s', key: '2' },
  stopit: { name: 'Stop-It Max', price: 35, desc: 'Urge frozen for 45 s', key: '3' },
  sushi: { name: 'Gas Station Sushi', price: 3, desc: 'So cheap! (Terrible idea: urge +25)' },
  coffee: { name: 'Large Coffee', price: 4, desc: '+15% top speed for 30 s, but urge +10' },
};
Object.assign(ITEMS, {
  tape: { name: 'Mega Tape', price: 15, desc: 'Patches the car to 70% right away, even while moving', key: '4' },
  pie: { name: 'Peace Pie', price: 12, desc: 'Toss it to the angriest driver nearby: he forgives you', key: '5' },
  wash: { name: 'Shiny wash', price: 8, desc: 'Clean car, nicer people: drivers get mad half as fast for 3 minutes' },
  bowl: { name: 'Bowl one frame', price: 6, desc: 'The kids cheer: close calls pay double for 90 s' },
  bag: { name: 'Mystery bag', price: 5, desc: 'Could be anything. Could be sushi.' },
  cider: { name: 'Cider & donuts', price: 6, desc: '+15% top speed for 45 s, urge +6' },
});
const SHOP = { csv: ['mints', 'fiber', 'stopit'], gas: ['mints', 'sushi', 'coffee'], store: ['mints', 'fiber', 'coffee', 'pie'], food: ['coffee', 'sushi', 'pie'],
  auto: ['tape'], hard: ['tape', 'mints'], bike: ['tape'], wash: ['wash'], fun: ['bowl', 'coffee'], public: [], bargain: ['bag', 'tape', 'mints'], farm: ['cider', 'pie'] };
const KIDS = {
  idle: ['Are we there yet?', 'Leo is touching me!', 'Dad, what is that smell?', 'Can we get McDoodles?', 'I spy... a tree.', 'Mom said you drive like grandpa.'],
  crash: ['AGAIN! AGAIN!', 'Whoa! We are fine!', 'Do a flip next time!', 'That was awesome!'],
  fight: ['GET HIM DAD!', 'Block! BLOCK!', 'I am telling Mom!', 'Use the juice box!'],
  fightwin: ['DAD IS A LEGEND!', 'Flawless victory!', 'Can we do that again?'],
  poopwin: ['Dad won with POOP!', 'He ran away from the smell!', 'Best. Trip. EVER.', 'Can we open a window now?'],
  rage: ['That man is SO mad!', 'Why is he yelling at us?', 'Go faster, Dad!', 'He has a milkshake!'],
  brown: ['Dad is making the face...', 'Ewww, hurry!', 'Do NOT do it in the car!', 'Pull over! PULL OVER!'],
  toilet: ['Phew. That was close.', 'I have to go too now.', 'That took forever!', 'We are telling Mom.'],
  water: ['Is this a boat now?', 'Cool, a lake!', 'My shoes are wet!'],
  lava: ['THE FLOOR IS LAVA!'],
  lavago: ['Higher! HIGHER!', 'It is coming!', 'Do not touch the lava!', 'Go UP, Dad!'],
  lavawin: ['WE LIVED!', 'Again! Again!', 'Dad is a lava champion!'],
  lavalose: ['We are toast!', 'You touched it! You are out!', 'I am telling Mom you melted us.'],
  lavano: ['Aww. You are no fun.', 'Fine. But we are bored.'],
  miss: ['Woooah!', 'So close!', 'Do it again!'],
};
const DEFAULT_PROFILE = { money: 50, owned: ['minivan'], car: 'minivan', upg: { engine: 0, tires: 0, armor: 0, seat: 0 }, inv: { mints: 1, fiber: 0, stopit: 0 }, best: {} };

let profile = loadProfile();
function mendProfile(p) { p.owned = p.owned.filter(k => CARS[k]); if (!p.owned.includes('minivan')) p.owned.unshift('minivan'); if (!p.owned.includes(p.car)) p.car = 'minivan'; if (!Number.isFinite(p.money)) p.money = 50; for (const k of ['upg', 'inv']) for (const [n, v] of Object.entries(DEFAULT_PROFILE[k])) if (!Number.isFinite(p[k][n])) p[k][n] = v; return p; } // a car this version doesn't know must not stop the game
function loadProfile() { try { const p = JSON.parse(localStorage.getItem('roadrage.profile')); if (p && Array.isArray(p.owned)) { for (const k of ['best', 'upg', 'inv']) if (!p[k] || typeof p[k] !== 'object') delete p[k]; return mendProfile({ ...structuredClone(DEFAULT_PROFILE), ...p }); } } catch (e) { } return structuredClone(DEFAULT_PROFILE); }
function saveProfile() { try { localStorage.setItem('roadrage.profile', JSON.stringify(profile)); } catch (e) { } }
window.claude?.hot?.snapshot?.(() => ({ profile }));
if (window.claude?.hot?.ready) window.claude.hot.ready(d => { if (d?.profile?.owned) { profile = mendProfile(d.profile); refreshMenu?.(); } });

// ---------------- three ----------------
const TOUCH = matchMedia('(pointer:coarse)').matches || ('ontouchstart' in window && !matchMedia('(any-pointer:fine)').matches) || /[?&]touch/.test(location.search);
const renderer = new THREE.WebGLRenderer({ canvas: $('c'), antialias: !TOUCH, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(TOUCH ? 1.5 : 2, devicePixelRatio));
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
const SHADOWS = !TOUCH && !/[?&]shadows=off/.test(location.search);
if (SHADOWS) { renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; }
// sky: gradient dome that follows the camera; fog fades distant hills into the horizon colour
const scene = new THREE.Scene(); scene.background = new THREE.Color(HORIZON);
scene.fog = new THREE.Fog(HORIZON, TOUCH ? 300 : 450, TOUCH ? 2600 : 4800);
const camera = new THREE.PerspectiveCamera(62, 1, 0.5, 9000);
const sky = new THREE.Mesh(new THREE.SphereGeometry(8000, 32, 16), skyMaterial()); sky.renderOrder = 9; /* drawn last, only where nothing covers it */ sky.frustumCulled = false; scene.add(sky);
// lighting: low hemisphere fill + strong low-angle sun so slopes read as light and shade
const hemi = new THREE.HemisphereLight(0xdbe9ff, 0x5c6644, 1.35); scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff0d8, 2.7); sun.position.copy(SUN_DIR).multiplyScalar(400); scene.add(sun); scene.add(sun.target);
if (SHADOWS) { sun.castShadow = true; const sc = sun.shadow.camera; sun.shadow.mapSize.set(2048, 2048); sc.left = sc.bottom = -90; sc.right = sc.top = 90; sc.near = 10; sc.far = 900; sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.6; }
function resize() {
  renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  document.body.classList.toggle('touch', TOUCH);
  document.body.classList.toggle('compact', TOUCH && (innerHeight < 600 || innerWidth < 760));
  document.body.classList.toggle('portrait', TOUCH && innerHeight > innerWidth);
}
addEventListener('resize', resize); resize();

const mirror = new Mirror(renderer, scene, $('mirror'), TOUCH);
const world = new World(scene); world.setTouch(TOUCH); world.shadows = SHADOWS;
const game = { toast, sfx, kidSay, nearMiss, coneHit, splat, addMoney, brawl, shiny: () => S && S.shinyT > 0, get phys() { return PHYS; } };
const grass = new Grass(scene, world, { touch: TOUCH, shadows: SHADOWS });
const traffic = new Traffic(scene, world, game);
const precip = new Precip(scene, TOUCH);
let weather = null; // made once the map (and so the place) is known
const encounter = new Encounter(game);
const lava = new Lava(scene, world);
const tally = new Tally(() => profile); // what goes on the trip receipt
function brawl(c) {
  if (S.mode !== 'drive') return;
  S.mode = 'fight'; P.speed = 0; P.vx = P.vz = 0; kidSay('rage');
  encounter.start('fight', c.name, res => {
    S.mode = 'drive';
    if (res === 'understood' || res === 'win') tally.add('wins'); else if (res !== 'escape') tally.add('losses');
    if (res === 'understood') { traffic.remove(c); addMoney(20); toast(`The ${c.name} backs off. "Been there, buddy." He even tossed you napkins. +$20`, 'good'); kidSay('poopwin'); return; }
    if (res === 'escape') { c.closeT = -4; toast('You floored it! He is still coming…', 'warn'); P.speed = 8; return; }
    traffic.remove(c);
    if (res === 'win') { addMoney(40); toast(`K.O.! The ${c.name} limps back to his car. +$40`, 'good'); kidSay('fightwin'); }
    else { profile.money = Math.max(0, profile.money - 25); saveProfile(); P.body = Math.max(5, P.body - 20); S.t += 10; toast('You lost the fight. -$25, +10 s, and a dent.', 'bad'); }
  }, { poop: S.accident });
}

// ---------------- state ----------------
const S = { steer: 0, free: false, urgeOn: true, mapZoom: 0, mode: 'loading', t: 0, urge: 15, urgeRate: 0.3, rateMult: 1, phase: 'trip', fiberT: 0, stopT: 0, coffeeT: 0, checkT: 0, smokeT: 0,
  breakT: 50, waterT: 0, flatHold: 0, earned: 0, miss: 0, combo: 0, comboT: 0, cam: 0, mute: false, A: 0, B: 1, route: null, goal: null, toiletTarget: null, warned40: false, kidT: 8, accident: false };
const P = { x: 0, z: 0, ang: 0, speed: 0, vx: 0, vz: 0, fx: 0, fz: 1, maxSpeed: 33, engine: 100, tires: 100, body: 100, mesh: null, offroad: false };
const keys = {};
const ride = () => CARS[S.ride] || CARS[profile.car]; // S.ride = vehicle borrowed for free roam

const rideKey = () => CARS[S.ride] ? S.ride : profile.car, look = () => lookOf(profile, S.ride && !profile.owned.includes(S.ride) ? '' : rideKey()); // paint and parts of the vehicle being driven

// ---------------- player car ----------------
// a vehicle standing at the origin, dressed in a given look: for the paint shop
function modelOf(key, l) { const c = CARS[key], m = c.make ? MAKERS[c.make]() : makeCarMesh(c.color, { model: c.model, len: c.len, width: c.body[0], height: c.h }); return c.make || hasModel(c.model) ? dress(m, key, c, l) : m; }
function buildPlayer() {
  if (P.mesh) scene.remove(P.mesh);
  const c = ride();
  const bg = new THREE.BoxGeometry(...c.body); bg.translate(0, 0.35 + c.body[1] / 2, 0);
  const cg = new THREE.BoxGeometry(c.cab[0], c.cab[1], c.cab[2]); cg.translate(0, 0.35 + c.body[1] + c.cab[1] / 2, c.cab[3]);
  const real = c.make || c.model && hasModel(c.model);
  P.mesh = c.make ? MAKERS[c.make]() : real ? makeCarMesh(c.color, { model: c.model, len: c.len, width: c.body[0], height: c.h }) : makeCarMesh(c.color, { bodyGeo: bg, cabGeo: cg, len: c.len, width: c.body[0] });
  if (real) dress(P.mesh, rideKey(), c, look()); P.mods = partStats(look());
  if (PHYS) { PHYS.makeCar(c, P.x, world.h(P.x, P.z) + 0.6, P.z, P.ang); P.teleport = true; }
  if (!real) { const glass = P.mesh.children[1]; glass.material = new THREE.MeshLambertMaterial({ color: 0x9fc3dc, transparent: true, opacity: 0.45 }); }
  // the kids: two little heads in the back, always fine
  const headG = new THREE.SphereGeometry(0.26, 10, 8);
  if (!real) for (const [x, col] of [[-0.42, 0xf1c27d], [0.42, 0xc68642]]) { const h = new THREE.Mesh(headG, new THREE.MeshLambertMaterial({ color: col })); h.position.set(x, 0.35 + c.body[1] + 0.25, c.cab[3] - c.cab[2] * 0.25); P.mesh.add(h); }
  // GPS arrow
  const cs = new THREE.Shape(); cs.moveTo(0, 1.6); cs.lineTo(1.5, -0.6); cs.lineTo(0.55, -0.6); cs.lineTo(0, 0.3); cs.lineTo(-0.55, -0.6); cs.lineTo(-1.5, -0.6); cs.closePath();
  const arrow = new THREE.Mesh(new THREE.ShapeGeometry(cs), new THREE.MeshBasicMaterial({ color: 0x35e0ff, transparent: true, opacity: 0.75, depthWrite: false, side: THREE.DoubleSide }));
  arrow.rotation.x = -Math.PI / 2; const ag = new THREE.Group(); ag.add(arrow); scene.add(ag); P.arrow?.parent?.remove(P.arrow); P.arrow = ag;
  scene.add(P.mesh);
}
function carStat() {
  const c = ride(), u = profile.upg, m = P.mods || partStats(look());
  return { max: c.max * (1 + 0.08 * u.engine), accel: c.accel * (1 + 0.12 * u.engine) * m.accel, turn: c.turn, grip: (11 + u.tires * 2) * m.grip, armor: c.armor * (1 - 0.18 * u.armor) * m.armor, seat: (1 - 0.12 * u.seat) * (c.urge || 1) };
}

// ---------------- markers ----------------
const ringGeo = new THREE.TorusGeometry(6, 0.35, 8, 32); ringGeo.rotateX(Math.PI / 2);
const beamGeo = new THREE.CylinderGeometry(1.2, 1.2, 60, 12, 1, true); beamGeo.translate(0, 30, 0);
const markers = [];
function buildMarkers() {
  for (const sp of world.specials) {
    const col = SPECIAL[sp.k].color;
    const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: SPECIAL[sp.k].toilet ? 0xffe08a : 0xff4d6d }));
    ring.position.set(sp.sx, 0.4, sp.sz);
    const beam = new THREE.Mesh(beamGeo, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.25, depthWrite: false }));
    beam.position.set(sp.sx, 0, sp.sz); beam.visible = false;
    scene.add(ring, beam); markers.push({ sp, ring, beam });
  }
}
const destBeam = new THREE.Mesh(new THREE.CylinderGeometry(3, 3, 120, 16, 1, true).translate(0, 60, 0), new THREE.MeshBasicMaterial({ color: 0x39d07a, transparent: true, opacity: 0.35, depthWrite: false }));
scene.add(destBeam);
let routeMesh = null;
function drawRoute() {
  if (routeMesh) { scene.remove(routeMesh); routeMesh.geometry.dispose(); routeMesh = null; }
  if (!S.route) return;
  const raw = S.route.pts, mid = [raw[0]], pos = [], W = []; let si = 0, left = 0; // W = how far right of the centre line each point lies: the middle of the lane, like traffic
  const st = S.route.steps || [], laneOf = k => { const e = st[k] && world.edges[st[k].e]; return e ? Math.min(3.2, e.w / 4 + 0.1) : 0; }; left = st.length ? world.edges[st[0].e].p.length - 1 : 1e9; W.push(laneOf(0));
  for (let i = 1; i < raw.length; i++) { while (i > left && si < st.length - 1) left += world.edges[st[++si].e].p.length - 1; const [x1, z1] = raw[i - 1], [x2, z2] = raw[i], n = Math.ceil(Math.hypot(x2 - x1, z2 - z1) / 6); for (let k = 1; k <= n; k++) { mid.push([x1 + (x2 - x1) * k / n, z1 + (z2 - z1) * k / n]); W.push(laneOf(si)); } }
  const pts = mid.map((p, i) => { const a = mid[Math.max(0, i - 1)], b = mid[Math.min(mid.length - 1, i + 1)], dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1, w = (W[Math.max(0, i - 1)] + W[i] + W[Math.min(W.length - 1, i + 1)]) / 3; return [p[0] - dz / l * w, p[1] + dx / l * w]; });
  S.route.lane = pts;
  drawRoute.ver = world.demVer; const Y = (x, z) => world.h(x, z) + 0.42;
  for (let i = 1; i < pts.length; i++) {
    const [x1, z1] = pts[i - 1], [x2, z2] = pts[i]; let dx = x2 - x1, dz = z2 - z1; const l = Math.hypot(dx, dz) || 1; const nx = -dz / l * 0.7, nz = dx / l * 0.7;
    const y1 = Y(x1, z1), y2 = Y(x2, z2);
    pos.push(x1 - nx, y1, z1 - nz, x1 + nx, y1, z1 + nz, x2 + nx, y2, z2 + nz, x1 - nx, y1, z1 - nz, x2 + nx, y2, z2 + nz, x2 - nx, y2, z2 - nz);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  routeMesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: S.phase === 'brown' ? 0xffb020 : S.phase === 'lava' ? 0x00d5ff : 0x35e0ff, transparent: true, opacity: S.phase === 'lava' ? 0.9 : 0.45, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 }));
  scene.add(routeMesh);
}

// ---------------- cash pickups ----------------
const cashTex = (() => { const cv = document.createElement('canvas'); cv.width = cv.height = 128; const g = cv.getContext('2d'); g.fillStyle = '#2fae5b'; g.beginPath(); g.arc(64, 64, 60, 0, 7); g.fill(); g.fillStyle = '#fff'; g.font = '900 84px Nunito, Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('$', 64, 70); const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t; })();
const cashMat = new THREE.SpriteMaterial({ map: cashTex });
let cash = [], cashT = 2;
function updateCash(dt) {
  cashT -= dt;
  if (cashT <= 0 && cash.length < 10) {
    cashT = 2.5; let pt = S.route ? pointAhead(S.route, P, 150 + Math.random() * 350) : null;
    if (!S.route) { const q = world.roadQuery(P.x + P.fx * 220 + (Math.random() - .5) * 200, P.z + P.fz * 220 + (Math.random() - .5) * 200, 60); if (q) pt = [q.px, q.pz]; }
    if (pt && !cash.some(c => Math.hypot(c.position.x - pt[0], c.position.z - pt[1]) < 40)) { const s = new THREE.Sprite(cashMat); s.scale.set(2.4, 2.4, 1); s.position.set(pt[0] + (Math.random() - .5) * 3, 0, pt[1] + (Math.random() - .5) * 3); s.userData.g = world.h(s.position.x, s.position.z); scene.add(s); cash.push(s); }
  }
  for (const c of [...cash]) {
    c.position.y = world.h(c.position.x, c.position.z) + 1.6 + Math.sin(S.t * 4 + c.id) * 0.3;
    const d = Math.hypot(c.position.x - P.x, c.position.z - P.z);
    if (d < 3.6) { addMoney(5); sfx('coin'); scene.remove(c); cash.splice(cash.indexOf(c), 1); }
    else if (d > 700) { scene.remove(c); cash.splice(cash.indexOf(c), 1); }
  }
}

// ---------------- audio ----------------
let AC = null, eng = null;
function initAudio() {
  if (AC) return; try { AC = new AudioContext(); } catch (e) { return; }
  // engine = low triangle "thrum" + soft sub sine + filtered saw for bite, all through one lowpass, with a slow wobble
  const master = AC.createGain(); master.gain.value = 0; master.connect(AC.destination);
  const lp = AC.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 400; lp.Q.value = 0.7; lp.connect(master);
  const mk = (type, vol) => { const o = AC.createOscillator(), g = AC.createGain(); o.type = type; g.gain.value = vol; o.connect(g).connect(lp); o.start(); return o; };
  const o1 = mk('triangle', 0.55), o2 = mk('sine', 0.5), o3 = mk('sawtooth', 0.08);
  const lfo = AC.createOscillator(), lfoG = AC.createGain(); lfo.frequency.value = 9; lfoG.gain.value = 0.12; lfo.connect(lfoG).connect(master.gain); lfo.start();
  // tire/wind hiss that grows with speed
  const nb = AC.createBuffer(1, AC.sampleRate * 2, AC.sampleRate), nd = nb.getChannelData(0); for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
  const ns = AC.createBufferSource(); ns.buffer = nb; ns.loop = true; const nf = AC.createBiquadFilter(); nf.type = 'bandpass'; nf.frequency.value = 700; nf.Q.value = 0.6;
  const ng = AC.createGain(); ng.gain.value = 0; ns.connect(nf).connect(ng).connect(AC.destination); ns.start();
  eng = { o1, o2, o3, lp, master, ng, lfo };
}
function engineSound(spd, thr) {
  if (!eng || !isFinite(spd)) return; const t = AC.currentTime;
  const snd = ride().snd, gears = snd === 'kart' ? [0, 8, 14, 20, 26, 32, 99] : snd === 'ebike' ? [0, 14, 99] : [0, 9, 17, 25, 34, 99], pitch = { kart: 2.7, ebike: 3.4, big: 0.72 }[snd] || 1, loud = snd === 'ebike' ? 0.22 : snd === 'kart' ? 0.8 : 1; let gi = 0; while (spd > gears[gi + 1]) gi++;
  const frac = (spd - gears[gi]) / (gears[gi + 1] - gears[gi]), rpm = 0.25 + 0.75 * Math.min(1, frac) + (thr ? 0.08 : 0);
  const f = (32 + rpm * 70) * pitch;
  eng.o1.frequency.setTargetAtTime(f, t, 0.06); eng.o2.frequency.setTargetAtTime(f / 2, t, 0.06); eng.o3.frequency.setTargetAtTime(f, t, 0.06);
  eng.lfo.frequency.setTargetAtTime(6 + rpm * 14, t, 0.1);
  eng.lp.frequency.setTargetAtTime((220 + rpm * (thr ? 900 : 450)) * (snd === 'kart' ? 2 : 1), t, 0.08);
  eng.master.gain.setTargetAtTime(S.mute || S.mode !== 'drive' ? 0 : (0.11 + (thr ? 0.07 : 0)) * loud, t, 0.1);
  eng.ng.gain.setTargetAtTime(S.mute || S.mode !== 'drive' ? 0 : Math.min(0.05, spd * 0.0014), t, 0.2);
}
function tone(freq, dur, type = 'square', vol = 0.08, when = 0, slide) {
  if (!AC || S.mute) return; const o = AC.createOscillator(), g = AC.createGain(); o.type = type; o.frequency.setValueAtTime(freq, AC.currentTime + when);
  if (slide) o.frequency.linearRampToValueAtTime(slide, AC.currentTime + when + dur);
  g.gain.setValueAtTime(vol, AC.currentTime + when); g.gain.exponentialRampToValueAtTime(0.001, AC.currentTime + when + dur);
  o.connect(g).connect(AC.destination); o.start(AC.currentTime + when); o.stop(AC.currentTime + when + dur + 0.05);
}
function noise(dur, vol = 0.2, lp = 1200, lpEnd) {
  if (!AC || S.mute) return; const b = AC.createBuffer(1, AC.sampleRate * dur, AC.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const s = AC.createBufferSource(), f = AC.createBiquadFilter(), g = AC.createGain(); s.buffer = b; f.type = 'lowpass'; f.frequency.setValueAtTime(lp, AC.currentTime); if (lpEnd) f.frequency.linearRampToValueAtTime(lpEnd, AC.currentTime + dur);
  g.gain.setValueAtTime(vol, AC.currentTime); g.gain.exponentialRampToValueAtTime(0.001, AC.currentTime + dur); s.connect(f).connect(g).connect(AC.destination); s.start();
}
function sfx(n, dist = 0) {
  const v = clamp(1 - dist / 120, 0.1, 1);
  if (n === 'honk') { tone(415, 0.35, 'square', 0.07); tone(523, 0.35, 'square', 0.05); }
  else if (n === 'honkNPC') { tone(330, 0.3, 'square', 0.05 * v); tone(392, 0.3, 'square', 0.04 * v); }
  else if (n === 'crash') noise(0.4, 0.35, 900);
  else if (n === 'coin') { tone(988, 0.08, 'sine', 0.08); tone(1319, 0.15, 'sine', 0.08, 0.07); }
  else if (n === 'rage') { tone(600, 0.25, 'sawtooth', 0.05, 0, 900); tone(900, 0.25, 'sawtooth', 0.05, 0.25, 600); }
  else if (n === 'flush') noise(1.6, 0.25, 3000, 200);
  else if (n === 'splat') noise(0.3, 0.3, 400);
  else if (n === 'cone') tone(220, 0.1, 'triangle', 0.08);
  else if (n === 'rumble') tone(70, 0.8, 'sawtooth', 0.08, 0, 45);
  else if (n === 'punch') noise(0.12, 0.4, 600);
  else if (n === 'block') tone(180, 0.12, 'square', 0.08);
  else if (n === 'shot') noise(0.18, 0.45, 2500);
  else if (n === 'alarm') { for (let i = 0; i < 3; i++) { tone(300, 0.18, 'square', 0.07, i * 0.3); tone(220, 0.18, 'square', 0.07, i * 0.3 + 0.15); } }
  else if (n === 'ding') { tone(784, 0.1, 'sine', 0.08); tone(1047, 0.2, 'sine', 0.08, 0.1); }
}

// ---------------- HUD helpers ----------------
// One message slot under the direction card: a banner (bigAlert) or one toast at a time. The rest wait their turn; stale ones are dropped.
const MSG = { now: null, wait: [], ask: '' };
function bigAlert(title, sub, small, ask) { // ask = the phone button that answers it (it lights up while the banner shows)
  const el = $('bigalert'); el.querySelector('b').textContent = title; el.querySelector('span').textContent = sub; el.className = small ? 'small' : '';
  $('toasts').replaceChildren(); el.style.display = 'block'; MSG.ask = ask || ''; MSG.now = { alert: true, t: performance.now(), min: small ? 1800 : 2800, max: small ? 3200 : 4500 };
}
function toast(text, kind = '') {
  if (MSG.now?.text === text) { MSG.now.t = performance.now(); return; }
  if (MSG.wait.some(m => m.text === text)) return;
  MSG.wait.push({ text, kind, born: performance.now() }); if (MSG.wait.length > 3) MSG.wait.splice(Math.max(0, MSG.wait.findIndex(m => m.kind !== 'bad')), 1);
  messages();
}
function messages() {
  const t = performance.now(), n = MSG.now;
  MSG.wait = MSG.wait.filter(m => t - m.born < (m.kind === 'bad' ? 9000 : 5000));
  if (n && t - n.t < (MSG.wait.length ? n.min : n.max)) return;
  if (n) { $('bigalert').style.display = 'none'; $('toasts').replaceChildren(); MSG.now = null; MSG.ask = ''; }
  const m = MSG.wait.shift(); if (!m) return;
  const el = document.createElement('div'); el.className = 'toast ' + m.kind; el.textContent = m.text; $('toasts').replaceChildren(el);
  MSG.now = { text: m.text, t, min: 1300, max: 3800 };
}
setInterval(messages, 150);
let kidTimer = 0;
function kidSay(kind) { const l = KIDS[kind]; const el = $('kidsay'); el.textContent = (Math.random() < .5 ? 'Mia: ' : 'Leo: ') + l[Math.floor(Math.random() * l.length)]; el.style.display = 'block'; kidTimer = 4; }
function addMoney(n) { profile.money += n; S.earned += n; saveProfile(); }
function nearMiss(c) {
  S.combo = S.comboT > 0 ? S.combo + 1 : 1; S.comboT = 4; S.miss++; tally.add('close');
  const pay = 8 * S.combo * (S.cheerT > 0 ? 2 : 1); addMoney(pay); toast(`Close call! +$${pay}${S.combo > 1 ? ' (x' + S.combo + ' combo)' : ''}`, 'good'); if (Math.random() < .3) kidSay('miss');
}
function coneHit() { sfx('cone'); if (Math.random() < .3) toast('Cone bowling! Strike!', 'warn'); }
function splat() { $('splat').style.opacity = 1; setTimeout(() => $('splat').style.opacity = 0, 2500); sfx('splat'); toast('Milkshake to the windshield!', 'bad'); S.urge += 2; }
const fmtT = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
const fmtD = m => m > 950 ? (m / 1609).toFixed(1) + ' mi' : Math.round(m * 3.28 / 10) * 10 + ' ft';

// ---------------- route / goals ----------------
function setRoute(fromNode, toNode) { S.route = world.route(fromNode, toNode); drawRoute(); }
function routeToGoal() { const from = world.nearestNode(P.x + P.fx * 15, P.z + P.fz * 15); setRoute(from, S.goal.node); }
function nearestToilet() {
  const cands = world.specials.filter(s => SPECIAL[s.k].toilet).map(s => ({ s, d: Math.hypot(s.sx - P.x, s.sz - P.z) })).sort((a, b) => a.d - b.d).slice(0, 4);
  const from = world.nearestNode(P.x, P.z); let best = null;
  for (const c of cands) { const n = world.nearestNode(c.s.sx, c.s.sz); const r = world.route(from, n); if (r && (!best || r.len < best.len)) best = { s: c.s, node: n, len: r.len }; }
  return best;
}
function routeRepair() {
  if (S.phase === 'brown' || S.phase === 'lava') { toast(S.phase === 'lava' ? 'Lava first!' : 'Toilet first!', 'warn'); return; }
  if (S.phase === 'repair') { backToTrip(); toast(S.free ? 'Repair GPS off' : `GPS: back to ${S.goal.name}`, 'good'); return; }
  const cands = world.specials.filter(s => s.k === 'gas' || s.k === 'auto').map(s => ({ s, d: Math.hypot(s.sx - P.x, s.sz - P.z) })).sort((a, b) => a.d - b.d).slice(0, 4);
  const from = world.nearestNode(P.x, P.z); let best = null;
  for (const c of cands) { const n = world.nearestNode(c.s.sx, c.s.sz), r = world.route(from, n); if (r && (!best || r.len < best.len)) best = { s: c.s, node: n, len: r.len }; }
  if (!best) return;
  S.phase = 'repair'; S.goal = { name: `${best.s.name} (repairs)`, node: best.node, x: best.s.sx, z: best.s.sz }; routeToGoal();
  toast(`GPS: nearest repair shop is ${fmtD(best.len)} away`, 'good');
}
function codeBrown() {
  S.phase = 'brown'; const t = nearestToilet(); if (!t) return;
  S.toiletTarget = t.s; S.goal = { name: `${t.s.name} (toilet!)`, node: t.node, x: t.s.sx, z: t.s.sz, toilet: true };
  routeToGoal(); kidSay('brown'); sfx('rumble'); sfx('alarm');
  S.holdIt = false;
  bigAlert('CODE BROWN!', S.free ? 'Follow the orange line to a toilet.' : `Orange line = toilet. ${TOUCH ? 'Hold it' : 'B'} = race to the finish.`, false, 'hold');
}
// during Code Brown the player may gamble: skip the toilet and race to the destination (urge keeps rising; 100% = accident)
function toggleHoldIt() {
  if (S.phase !== 'brown' || S.free) { toast('Hold it: only during Code Brown', 'warn'); return; }
  S.holdIt = !S.holdIt;
  if (S.holdIt) { const B = world.dest[S.B]; S.goal = { name: `${B.name} (holding it!)`, node: B.node, x: B.x, z: B.z }; routeToGoal(); toast(`Holding it! Racing to ${B.name}. Don't let it hit 100%.`, 'warn'); kidSay('brown'); }
  else { const t = nearestToilet(); if (!t) return; S.toiletTarget = t.s; S.goal = { name: `${t.s.name} (toilet!)`, node: t.node, x: t.s.sx, z: t.s.sz, toilet: true }; routeToGoal(); toast(`OK, OK. Toilet it is: ${t.s.name}.`, 'good'); }
}
function backToTrip() { if (S.free) { S.phase = 'trip'; S.goal = null; S.route = null; S.toiletTarget = null; drawRoute(); return; } S.phase = 'trip'; const B = world.dest[S.B]; S.goal = { name: B.name, node: B.node, x: B.x, z: B.z }; S.toiletTarget = null; routeToGoal(); }

// nearest place on the GPS line: { i = end point of that piece, x, z, d2 = squared distance, dot = how well the car faces along it }
function routeAt() {
  const p = S.route?.pts; if (!p || p.length < 2) return null; let o = null;
  for (let i = 1; i < p.length; i++) {
    const dx = p[i][0] - p[i - 1][0], dz = p[i][1] - p[i - 1][1], t = clamp(((P.x - p[i - 1][0]) * dx + (P.z - p[i - 1][1]) * dz) / (dx * dx + dz * dz || 1), 0, 1), x = p[i - 1][0] + dx * t, z = p[i - 1][1] + dz * t, d2 = (x - P.x) ** 2 + (z - P.z) ** 2;
    if (!o || d2 < o.d2) o = { i, x, z, d2, dot: (dx * P.fx + dz * P.fz) / (Math.hypot(dx, dz) || 1) };
  }
  return o;
}
// next turn on the route: { dir: left | right | up, d: metres to it, road }; last = no more turns before the goal
function nextTurn() {
  const r = S.route; if (!r) return null;
  const pts = r.pts, at = routeAt(); if (!at) return null; const pi = at.i;
  // walk steps to find which step pi is in
  let idx = 0, si = 0; for (; si < r.steps.length; si++) { idx += world.edges[r.steps[si].e].p.length - 1; if (idx >= pi) break; }
  const cur = world.edges[r.steps[si]?.e]; if (!cur) return null;
  const label = e => e.n || e.r || 'unnamed road';
  let dist = Math.hypot(pts[pi][0] - at.x, pts[pi][1] - at.z); { // remaining on current step
    for (let i = pi + 1; i <= Math.min(idx, pts.length - 1); i++) dist += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  }
  for (let k = si + 1; k < r.steps.length; k++) {
    const prev = r.steps[k - 1], st = r.steps[k], e = world.edges[st.e], pe = world.edges[prev.e];
    const rename = label(e) !== label(pe) || (e.r && e.r !== pe.r), node = st.dir > 0 ? e.a : e.b; // a sharp bend at a junction is a turn even if the name stays
    if (rename || world.adj[node].length > 2) {
      const a = prev.dir > 0 ? pe.p.slice(-2) : [pe.p[1], pe.p[0]], b = st.dir > 0 ? e.p.slice(0, 2) : [e.p[e.p.length - 1], e.p[e.p.length - 2]];
      const d1 = [a[1][0] - a[0][0], a[1][1] - a[0][1]], d2 = [b[1][0] - b[0][0], b[1][1] - b[0][1]];
      const cross = d1[0] * d2[1] - d1[1] * d2[0], dot = d1[0] * d2[0] + d1[1] * d2[1];
      const ang = Math.atan2(cross, dot) * 180 / Math.PI; // + = right (x east, z south)
      if (!rename && Math.abs(ang) < 50) { dist += e.L; continue; }
      return { dir: Math.abs(ang) < 25 ? 'up' : ang > 0 ? 'right' : 'left', d: dist, road: label(e) };
    }
    dist += e.L;
  }
  return { dir: 'up', road: label(cur), last: true };
}

// ---------------- menu ----------------
let refreshMenu = null;
function setupMenu() {
  const opts = world.dest.map((d, i) => `<option value="${i}">${esc(d.name)}</option>`).join('');
  $('selA').innerHTML = opts; $('selB').innerHTML = opts; $('selA').value = 0; $('selB').value = Math.min(4, world.dest.length - 1);
  if (LIVE) { $('townName').textContent = 'your own map'; $('homeGo').hidden = false; $('fromIn').value = LIVE.from; $('toIn').value = LIVE.to; }
  const goLive = () => { const f = $('fromIn').value.trim(), t = $('toIn').value.trim(); if (!f || !t) { $('trip').textContent = 'Type both addresses first.'; return; } location.search = '?' + new URLSearchParams({ from: f, to: t }); };
  $('buildGo').onclick = goLive; for (const id of ['fromIn', 'toIn']) $(id).onkeydown = e => { if (e.key === 'Enter') goLive(); };
  $('howGo').onclick = () => { const d = $('how'); d.open = true; d.scrollIntoView({ block: 'start' }); };
  $('homeGo').onclick = () => { location.search = ''; };
  let pick = profile.car; // the vehicle that is selected in the menu; it can be one the player doesn't own yet
  const topMax = Math.max(...Object.values(CARS).map(c => c.max)), keysOf = Object.keys(CARS);
  const drawCars = free => {
    const at = $('cars').scrollLeft;
    $('cars').innerHTML = keysOf.map((k, i) => { const c = CARS[k], own = profile.owned.includes(k), lock = !own && !free;
      return `<button type="button" role="radio" aria-checked="${k === pick}" data-car="${k}" class="${lock ? 'locked' : ''}" aria-label="${esc(c.name)}, top speed ${Math.round(c.max * MPH)} miles per hour${lock ? ', costs $' + c.price : ''}"><i class="pic" style="background-position:${i % 5 * 25}% ${i < 5 ? 0 : 100}%"></i><span class="nm">${esc(c.name)}</span>${lock ? `<span class="tag">🔒 $${c.price}</span>` : own ? '<span class="tag">Yours</span>' : '<span class="tag">Borrow</span>'}<span class="st"><u>Speed</u><i><b style="width:${c.max / topMax * 100}%"></b></i></span><span class="st t"><u>Tough</u><i><b style="width:${clamp((1.9 - c.armor) / 1.6, 0.05, 1) * 100}%"></b></i></span></button>`; }).join('');
    $('cars').scrollLeft = at;
  };
  $('cars').onclick = e => { const k = e.target.closest('button')?.dataset.car; if (!k) return; pick = k; if (profile.owned.includes(k)) { profile.car = k; saveProfile(); } refreshMenu(); $('cars').querySelector('[aria-checked=true]').focus(); };
  $('paintGo').onclick = () => { $('menu').style.display = 'none'; openPaint(() => { $('modal').style.display = 'none'; S.lock = false; S.mode = 'menu'; $('menu').style.display = 'flex'; refreshMenu(); $('paintGo').focus({ preventScroll: true }); }); };
  refreshMenu = () => {
    const free = $('selMode').value === 'free'; if (S.mode !== 'menu') pick = profile.car; drawCars(free);
    if (free) { $('go').disabled = false; $('trip').textContent = 'Drive anywhere, in any vehicle. No timer.'; return; }
    if (!profile.owned.includes(pick)) { const c = CARS[pick]; $('go').disabled = true; $('trip').textContent = `${c.name} costs $${c.price}. You have $${profile.money}. ${profile.money >= c.price ? 'Buy it at a repair shop (FIX on the map).' : 'Trips and close calls earn cash.'}`; return; }
    const a = +$('selA').value, b = +$('selB').value;
    if (a === b) { $('trip').textContent = 'Pick two different places.'; $('go').disabled = true; return; }
    const r = world.route(world.dest[a].node, world.dest[b].node); $('go').disabled = !r;
    $('trip').textContent = r ? `${fmtD(r.len)} · ★★★ under ${fmtT(tripPar(a, b) * 0.8)} · you have $${profile.money}` : 'No route found.';
  };
  for (const id of ['selA', 'selB']) $(id).onchange = refreshMenu;
  const names = [...new Set(world.edges.filter(e => e.n && world.main[e.a]).map(e => e.n))].sort();
  names.unshift(...world.trails.names); // trails can be picked as a start too
  $('streets').innerHTML = names.map(n => `<option value="${esc(n)}">`).join('');
  $('selMode').onchange = () => { const free = $('selMode').value === 'free'; for (const e of document.querySelectorAll('.row3 .trip')) e.hidden = free; document.querySelector('.row3 .free').hidden = !free; $('go').textContent = free ? 'Start exploring' : 'Start the trip'; refreshMenu(); };
  $('go').onclick = () => { weather.roll($('selWhen').value); initAudio(); goFullscreen(); if ($('selMode').value === 'free') startFree($('streetIn').value, $('urgeOn').checked, pick); else startTrip(+$('selA').value, +$('selB').value); };
  refreshMenu(); $('menu').style.display = 'flex'; S.mode = 'menu';
}
function esc(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]); }

// time to beat for the trip A to B: 2 stars at par, 3 stars at 80 % of it
const tripPar = (a, b) => (world.route(world.dest[a].node, world.dest[b].node)?.len || 3000) / 15; // on dry roads
function startWeather() { weather.begin(); weather.news(); }
// the look of the weather: light, sky, haze, leaves. The surfaces read the same numbers by themselves
const WX = { hz: new THREE.Color(), fair: new THREE.Color(HORIZON), dull: new THREE.Color(0x98a2aa), white: new THREE.Color(0xc3cbd2), g0: new THREE.Color(0x5c6644), g1: new THREE.Color(0x9aa5b4), b0: new THREE.Color(0x5a8848), b1: new THREE.Color(0x8a7a50), b2: new THREE.Color(0xd4dbe6) };
function paintWeather() {
  if (!weather) return; const w = weather, g = w.gloom, s = Math.min(w.sight, TOUCH ? 2600 : 4800), u = sky.material.uniforms;
  WX.hz.copy(WX.fair).lerp(WX.dull, g).lerp(WX.white, Math.max(w.flakes, w.fog) * 0.8); scene.fog.color.copy(WX.hz); scene.background.copy(WX.hz); u.hor.value.copy(WX.hz); u.mist.value = Math.max(w.fog, w.flakes * 0.7); u.top.value.setHex(0x3f78c4).lerp(WX.hz, g * 0.8);
  scene.fog.far = s; scene.fog.near = Math.min(TOUCH ? 300 : 450, s * 0.06); sun.intensity = 2.7 * (1 - 0.95 * g); hemi.intensity = 1.35 * (1 + 0.32 * g); hemi.groundColor.copy(WX.g0).lerp(WX.g1, w.snow);
  if (world.baseMesh) world.baseMesh.material.color.copy(WX.b0).lerp(WX.b1, w.dorm).lerp(WX.b2, Math.min(1, w.snow * 1.4)); setLeaves(w.leaf); precip.update(P.vx, P.vz);
}
const freshBoosts = () => { Object.assign(S, { shinyT: 0, cheerT: 0, comboT: 0, flatHold: 0, flipT: 0, hitCool: 0, lowWarned: false, flatWarned: false, lavaPaid: undefined, lavaWet: false }); releaseAll(); };
// keep the cover on until the land around the car is built (6 s at most), so nobody starts on a bare, black field
async function settle() {
  const run = S.run, t0 = performance.now(), L = $('loading'); $('menu').style.display = 'none'; S.mode = 'settle'; L.firstElementChild.textContent = 'Laying the road…'; $('loadbytes').textContent = `${weather.icon} ${Math.round(weather.temp)}°F`; L.style.display = 'flex';
  while (!world.ready(P.x, P.z) && performance.now() - t0 < 6000 && run === S.run) { world.update(P.x, P.z, P.x, P.z); await new Promise(r => setTimeout(r, 120)); }
  L.style.display = 'none'; releaseAll(); S.mode = 'drive';
}
async function startTrip(a, b) {
  await world.ensureDem(world.dest[a].x, world.dest[a].z);
  S.ride = null; S.A = a; S.B = b; startWeather(); S.par = tripPar(a, b) / weather.pace; S.stars = 3; const A = world.dest[a];
  stopLava(); Object.assign(S, { run: (S.run || 0) + 1, off: 0, lavaT: 60 + Math.random() * 60, free: false, urgeOn: true, t: 0, urge: 15, rateMult: 1, phase: 'trip', fiberT: 0, stopT: 0, coffeeT: 0, checkT: 0, smokeT: 0, breakT: 100 + Math.random() * 40, waterT: 0, earned: 0, miss: 0, combo: 0, warned40: false, accident: false });
  Object.assign(P, { engine: 100, tires: 100, body: 100, speed: 0, vx: 0, vz: 0 });
  traffic.clear(); for (const c of cash) scene.remove(c); cash = []; resetClocks();
  freshBoosts(); tally.reset(); tally.add('trips'); tally.state(world.dest[a].st || (LIVE ? '' : 'Connecticut')); profile.inv.mints = (profile.inv.mints || 0) + (partStats(look()).mints ? 1 : 0); saveProfile();
  buildPlayer();
  // place car at A facing along the first route edge. The heading comes first: the GPS avoids U-turns, so an old heading could give another route
  P.x = A.x; P.z = A.z; { const p0 = world.route(A.node, world.dest[b].node)?.pts, q0 = p0?.[Math.min(3, p0.length - 1)]; P.ang = q0 ? Math.atan2(q0[0] - P.x, q0[1] - P.z) : 0; P.fx = Math.sin(P.ang); P.fz = Math.cos(P.ang); }
  backToTrip();
  const first = S.route?.pts[Math.min(3, S.route.pts.length - 1)];
  if (first) P.ang = Math.atan2(first[0] - P.x, first[1] - P.z);
  // urge tuned so Code Brown hits around 45-55% of the trip
  const expected = (S.route?.len || 3000) / 17; S.urgeRate = clamp((60 - 15) / (0.5 * expected), 0.12, 0.5);
  world.update(P.x, P.z, P.x, P.z);
  await settle();
  toast(`Go! ${fmtT(S.par * 0.8)} for 3 stars`, 'good'); kidSay('idle');
}

async function startFree(street, urgeOn, car) {
  S.ride = car && !profile.owned.includes(car) ? car : null;
  const want = String(street || '').trim().toLowerCase();
  let es = world.edges.filter(e => e.n && e.n.toLowerCase() === want && world.main[e.a]);
  if (!es.length && want) es = world.edges.filter(e => e.n && e.n.toLowerCase().includes(want) && world.main[e.a]);
  const tw = !es.length && want && world.trails.list.filter(t => t.n && t.n.toLowerCase().includes(want)).sort((a, b) => b.p.length - a.p.length)[0]; // start on a trail
  if (!es.length) es = world.edges.filter(e => e.n === 'Main Street');
  if (!es.length) es = world.edges.filter(e => e.n && world.main[e.a]);
  const e = es.sort((a, b) => b.L - a.L)[0], p = world.pointOnEdge(e, e.L / 2, 1); if (tw) { const i = Math.max(1, Math.floor(tw.p.length / 2)), [a, b] = [tw.p[i - 1], tw.p[i]], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; Object.assign(p, { x: a[0], z: a[1], dx: (b[0] - a[0]) / l, dz: (b[1] - a[1]) / l }); } const off = tw ? 0 : e.w / 4; await world.ensureDem(p.x, p.z);
  startWeather(); stopLava(); Object.assign(S, { run: (S.run || 0) + 1, off: 0, t: 0, urge: 10, urgeRate: urgeOn ? 0.16 : 0, urgeOn, rateMult: 1, phase: 'trip', free: true, fiberT: 0, stopT: 0, coffeeT: 0, checkT: 0, smokeT: 0, breakT: 60 + Math.random() * 40, waterT: 0, earned: 0, miss: 0, combo: 0, warned40: false, accident: false, route: null, goal: null, toiletTarget: null });
  Object.assign(P, { engine: 100, tires: 100, body: 100, speed: 0, vx: 0, vz: 0, x: p.x - p.dz * off, z: p.z + p.dx * off, ang: Math.atan2(p.dx, p.dz) });
  traffic.clear(); for (const c of cash) scene.remove(c); cash = []; resetClocks(); drawRoute();
  freshBoosts(); tally.reset(); tally.state(world.dest[0].st || (LIVE ? '' : 'Connecticut'));
  buildPlayer(); world.update(P.x, P.z, P.x, P.z);
  await settle();
  toast(`${tw ? tw.n : e.n}. ${TOUCH ? 'Tap the map' : 'Press M'} to zoom it out.`, 'good');
}

// ---------------- modal (shops / garage / end) ----------------
function openModal(html, onBind, lock, calm) { // calm: nothing is focused, so a stray key press does nothing
  // lock: Escape does nothing, a button must be pressed
  S.lock = !!lock; S.paused = false; $('modalcard').innerHTML = html; $('modal').style.display = 'flex'; S.mode = 'modal'; onBind && onBind(); $('modalcard').scrollTop = 0; if (!calm) $('modalcard').querySelector('button')?.focus(); }
function closeModal() { $('modal').style.display = 'none'; if (S.mode === 'modal') S.mode = 'drive'; if (S.phase === 'repair' && Math.min(P.engine, P.tires, P.body) > 90) backToTrip(); }
function shopHTML(sp) {
  const kind = sp.k, toilet = SPECIAL[kind].toilet;
  let h = `<h2>${esc(sp.name)}</h2><p>You have <b>$${profile.money}</b>. Urge: <b>${Math.round(S.urge)}%</b></p><div class="shop">`;
  if (toilet) h += `<div class="item"><div><b>Use the toilet</b><small>Takes 4 seconds. Urge back to 0.</small></div><button data-a="toilet">Go!</button></div>`;
  for (const k of SHOP[kind]) { const it = ITEMS[k]; h += `<div class="item"><div><b>${esc(it.name)}</b> · $${it.price}<small>${esc(it.desc)}${it.key ? ` (${TOUCH ? '' : `key ${it.key}, `}you have ${profile.inv[k] || 0})` : ''}</small></div><button data-buy="${k}" ${profile.money < it.price ? 'disabled' : ''}>Buy</button></div>`; }
  if (kind === 'gas' || kind === 'auto') {
    const dmg = 300 - P.engine - P.tires - P.body, cost = Math.ceil(dmg / 10);
    h += `<div class="item"><div><b>Repair everything</b> · $${cost}<small>Engine, tires and body back to 100%</small></div><button data-a="repair" ${profile.money < cost || cost <= 0 ? 'disabled' : ''}>Fix</button></div>`;
    h += `<div class="item"><div><b>Garage</b><small>Upgrades and new vehicles</small></div><button data-a="garage" class="alt">Open</button></div>`;
  }
  if (kind === 'bike') for (const c of ['ebike', 'kart']) h += `<div class="item"><div><b>${esc(CARS[c].name)}</b><small>Top ${Math.round(CARS[c].max * MPH)} mph · ${esc(CARS[c].note)}</small></div>${profile.car === c && !S.ride ? '<span>Driving</span>' : profile.owned.includes(c) ? `<button class="alt" data-use="${c}">Switch</button>` : `<button data-car="${c}" ${profile.money < CARS[c].price ? 'disabled' : ''}>$${CARS[c].price}</button>`}</div>`;
  return h + `</div><button class="alt" data-a="close">Back to driving</button>`;
}
const visit = sp => { tally.stop(sp); saveProfile(); openShop(sp); };
function openShop(sp) {
  openModal(shopHTML(sp), () => {
    $('modalcard').onclick = e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.a === 'close') return closeModal();
      if (b.dataset.a === 'toilet') return useToilet(sp);
      if (b.dataset.a === 'garage') return openGarage(sp);
      if (b.dataset.a === 'repair') { const cost = Math.ceil((300 - P.engine - P.tires - P.body) / 10); profile.money -= cost; P.engine = P.tires = P.body = 100; S.smokeT = 0; S.checkT = 0; tally.add('repairs'); saveProfile(); sfx('ding'); toast('Good as new!', 'good'); return openShop(sp); }
      if (b.dataset.car || b.dataset.use) { const k = b.dataset.car || b.dataset.use; if (b.dataset.car) { if (profile.money < CARS[k].price) return; profile.money -= CARS[k].price; profile.owned.push(k); toast(`New ride: ${CARS[k].name}!`, 'good'); } profile.car = k; S.ride = null; buildPlayer();  saveProfile(); return openShop(sp); }
      if (b.dataset.buy) {
        const k = b.dataset.buy, it = ITEMS[k]; if (profile.money < it.price) return; profile.money -= it.price; sfx('ding');
        if (k === 'sushi') { S.urge += 25; toast('Why would you do that?!', 'bad'); kidSay('brown'); }
        else if (k === 'cider') { S.coffeeT = 45; S.urge += 6; toast('Warm donuts! +15% speed', 'good'); }
        else if (k === 'wash') { S.shinyT = 180; toast('So shiny! People smile at you now.', 'good'); }
        else if (k === 'bowl') { S.cheerT = 90; const pins = Math.floor(Math.random() * 11); toast(pins === 10 ? 'STRIKE! The kids go wild!' : `${pins} pins. The kids cheer anyway!`, 'good'); }
        else if (k === 'bag') { const w = ['mints', 'fiber', 'stopit', 'tape', 'pie', 'cash', 'sushi'][Math.floor(Math.random() * 7)]; if (w === 'cash') { addMoney(15); toast('Mystery bag: $15 in quarters!', 'good'); } else if (w === 'sushi') { S.urge += 15; toast('Mystery bag: old sushi. The kids dared you.', 'bad'); } else { profile.inv[w] = (profile.inv[w] || 0) + 1; toast(`Mystery bag: ${ITEMS[w].name}!`, 'good'); } }
        else if (k === 'coffee') { S.coffeeT = 30; S.urge += 10; toast('Caffeine! +15% speed', 'good'); }
        else { profile.inv[k] = (profile.inv[k] || 0) + 1; toast(`Got ${it.name}. ${TOUCH ? 'Tap its button' : `Press ${it.key}`} to use.`, 'good'); }
        saveProfile(); openShop(sp);
      }
    };
  });
}
// ---------------- paint shop ----------------
let paintBack = null;
const paint = new PaintShop({ renderer, build: modelOf, esc, sfx: n => sfx(n), money: () => profile.money, open: (h, bind) => openModal(h, bind, true, true), pay: n => { profile.money -= n; },
  save: (k, l) => { profile.mods = { ...(profile.mods || {}) }; if (l) profile.mods[k] = l; else delete profile.mods[k]; saveProfile(); if (rideKey() === k) { const a = P.ang; buildPlayer(); P.ang = a; } },
  done: () => { $('modalcard').classList.remove('wide'); document.body.classList.remove('atpaint'); paintBack(); } });
function openPaint(back) { paintBack = back; document.body.classList.add('atpaint'); paint.start(profile, profile.car, CARS[profile.car].name); }
function openGarage(sp) {
  let h = `<h2>Garage</h2><p>You have <b>$${profile.money}</b></p><div class="shop"><div class="item"><div><b>🎨 Paint and parts</b><small>Colors, patterns, wheels, spoiler, a very large duck</small></div><button data-a="paint">Open</button></div>`;
  for (const [k, u] of Object.entries(UPGRADES)) { const lv = profile.upg[k], cost = u.cost[lv]; h += `<div class="item"><div><b>${esc(u.name)}</b> · level ${lv}/3<small>${esc(u.desc)}</small></div>${lv < 3 ? `<button data-up="${k}" ${profile.money < cost ? 'disabled' : ''}>$${cost}</button>` : '<span>MAX</span>'}</div>`; }
  for (const [k, c] of Object.entries(CARS)) {
    const own = profile.owned.includes(k);
    h += `<div class="item"><div><b>${esc(c.name)}</b><small>Top ${Math.round(c.max * MPH)} mph · ${c.armor < 1 ? 'tough' : c.armor > 1 ? 'fragile' : 'normal'} body${c.note ? '<br>' + esc(c.note) : ''}</small></div>${profile.car === k && !S.ride ? '<span>Driving</span>' : own ? `<button class="alt" data-use="${k}">Switch</button>` : `<button data-car="${k}" ${profile.money < c.price ? 'disabled' : ''}>$${c.price}</button>`}</div>`;
  }
  openModal(h + `</div><button class="alt" data-a="back">Back</button>`, () => {
    $('modalcard').onclick = e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.a === 'back') return openShop(sp);
      if (b.dataset.a === 'paint') return openPaint(() => openGarage(sp));
      if (b.dataset.up) { const k = b.dataset.up, cost = UPGRADES[k].cost[profile.upg[k]]; profile.money -= cost; profile.upg[k]++; sfx('ding'); }
      if (b.dataset.car) { const k = b.dataset.car; profile.money -= CARS[k].price; profile.owned.push(k); profile.car = k; S.ride = null; buildPlayer(); toast(`New ride: ${CARS[k].name}!`, 'good'); }
      if (b.dataset.use) { profile.car = b.dataset.use; S.ride = null; buildPlayer(); }
       saveProfile(); openGarage(sp);
    };
  });
}
function useToilet(sp) {
  sfx('flush');
  openModal(`<h2>Occupied…</h2><p>${esc(sp.name)} bathroom. The kids are banging on the door.</p><div class="bar"><i style="height:20px"><b id="tbar" style="width:0%"></b></i></div>`);
  let t = 0; const iv = setInterval(() => {
    t += 0.1; S.t += 0.1; const el = $('tbar'); if (el) el.style.width = (t / 4 * 100) + '%';
    if (t >= 4) {
      clearInterval(iv); tally.add('toilets'); saveProfile(); S.urge = 0; S.rateMult *= 0.55; closeModal(); toast('Ahhh. Back on the road!', 'good'); kidSay('toilet');
      if (S.phase === 'brown') backToTrip();
    }
  }, 100);
}
const receipt = () => tally.html({ from: S.free ? '' : world.dest[S.A].name, to: S.free ? '' : world.dest[S.B].name, earned: S.earned, free: S.free });
// a small arrow while part of the receipt is still hidden below
function moreBelow() { const c = $('modalcard'), r = c.querySelector('.endrow'), f = () => r.classList.toggle('more', c.scrollHeight - c.clientHeight - c.scrollTop > 12); c.onscroll = f; f(); }
function showReceipt() { saveProfile(); openModal(`${receipt()}<div class="endrow"><button data-a="b">Back</button></div>`, () => { $('modalcard').onclick = e => { if (e.target.closest('button')) pause(); }; moreBelow(); }); S.paused = true; }
function endTrip(win) {
  const beat = win && lava.on && !lava.out; stopLava(); S.mode = 'end'; if (win) { tally.add('finished'); tally.state(world.dest[S.B].st); } saveProfile();
  const par = S.par;
  let h;
  if (win) {
    const T = tripTime(), stars = T <= par * 0.8 ? 3 : T <= par ? 2 : 1, bonus = 60 * stars;
    addMoney(bonus);
    const key = (LIVE ? `${LIVE.from}>${LIVE.to} ` : '') + S.A + '-' + S.B, best = profile.best[key]; if (!best || T < best) profile.best[key] = T; saveProfile();
    h = `<h2>${S.accident ? 'Made it… eventually' : 'You made it!'}</h2><p>${esc(world.dest[S.B].name)}. ${S.accident ? 'Nobody will ever talk about this.' : beat ? 'Home before the lava. Happy kids.' : 'Clean pants. Happy kids.'}</p>
      <div class="stars">${'★'.repeat(stars)}${'☆'.repeat(3 - stars)}</div>
      <div class="keys"><b>Time</b><span class="big">${fmtT(T)}</span><b>Goal</b><span>${stars === 3 ? 'Top score!' : `${fmtT(stars === 2 ? par * 0.8 : par)} for ${stars + 1} stars`}</span><b>Best</b><span>${fmtT(profile.best[key])}</span><b>Bonus</b><span>$${bonus} for finishing</span></div>`;
  } else {
    h = `<h2>Code Brown</h2><p>Too late! The kids are fine. The seat is not.</p><p><b>Good news:</b> angry drivers hate the smell. In a fight, ${TOUCH ? 'tap' : 'press <b>L</b> or click'} 💩.</p>`;
  }
  openModal(`<div class="endcols"><div>${h}</div>${receipt()}</div><div class="endrow"><button data-a="rerun">Drive it again</button>${win ? '' : '<button data-a="keep" class="alt">Keep driving in shame</button>'}<button data-a="again" class="alt">New trip</button></div>`, () => {
    // the player may still be steering or honking when this opens: ignore presses for a moment
    const row = $('modalcard').querySelector('.endrow'), t0 = performance.now(); row.classList.add('wait'); setTimeout(() => row.classList.remove('wait'), 1200); moreBelow();
    $('modalcard').onclick = e => {
      const b = e.target.closest('button'); if (!b || performance.now() - t0 < 1200) return;
      if (b.dataset.a === 'keep') { S.accident = true; S.urge = 0; S.rateMult = 0.4; $('modal').style.display = 'none'; S.mode = 'drive'; if (S.phase === 'brown' || S.phase === 'lava') backToTrip(); }
      if (b.dataset.a === 'rerun') { b.disabled = true; $('modal').style.display = 'none'; startTrip(S.A, S.B); return; }
      if (b.dataset.a === 'again') { $('modal').style.display = 'none'; refreshMenu(); $('menu').style.display = 'flex'; S.mode = 'menu'; }
    };
  }, true, true);
}
const toggleMirror = () => { profile.mirror = profile.mirror === false; mirror.dirty = true; saveProfile(); }, mirrorLabel = () => 'Mirror: ' + (profile.mirror === false ? 'off' : 'on');
function pause() { openModal(`<h2>Paused</h2><p>Urge is paused too. Lucky.</p><button data-a="r">Resume</button> <button class="alt" data-a="m">🪞 ${mirrorLabel()}</button> ${S.free && !lava.on ? '<button class="alt" data-a="l">🌋 Floor is lava</button> ' : ''}<button class="alt" data-a="t">🧾 Receipt</button> <button class="alt" data-a="q">Quit trip</button>`, () => { $('modalcard').onclick = e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.a === 'm') { toggleMirror(); b.textContent = '🪞 ' + mirrorLabel(); return; } if (b.dataset.a === 't') return showReceipt(); if (b.dataset.a === 'l') { closeModal(); callLava(true); return; } if (b.dataset.a === 'r') closeModal(); else { stopLava(); saveProfile(); $('modal').style.display = 'none'; refreshMenu(); $('menu').style.display = 'flex'; S.mode = 'menu'; } }; }); S.paused = true; }

// ---------------- input ----------------
addEventListener('keydown', e => {
  if (['SELECT', 'INPUT'].includes(e.target.tagName)) return;
  const k = e.key.toLowerCase(); keys[k] = true;
  if (e.repeat) { if ([' ', 'arrowup', 'arrowdown'].includes(k)) e.preventDefault(); return; } // holding a key is one press
  if (S.mode === 'drive') {
    if (k === 'h') { sfx('honk'); const n = traffic.honk(P); if (n) toast('HONK!'); }
    if (k === 'c') S.cam = (S.cam + 1) % 2;
    if (k === 'v') { toggleMirror(); toast(profile.mirror ? 'Mirror on' : 'Mirror off'); }
    if (k === 'm') S.mapZoom = (S.mapZoom + 1) % 3;
    if (k === 'g') routeRepair();
    if (k === 'b') toggleHoldIt();
    if (k === 'x') refuseLava();
    if (k === 'l' && S.free) callLava(true);
    if (k === 'n') { S.mute = !S.mute; toast(S.mute ? 'Sound off' : 'Sound on'); }
    if (k === 'e' && nearSpecial) { P.speed = 0; P.vx = P.vz = 0; visit(nearSpecial); }
    if (k === 'r') resetToRoad(0);
    if (k === 'p' || k === 'escape') pause();
    if (['1', '2', '3', '4', '5'].includes(k)) useItem(['mints', 'fiber', 'stopit', 'tape', 'pie'][+k - 1]);
    if ([' ', 'arrowup', 'arrowdown'].includes(k)) e.preventDefault();
  } else if (S.mode === 'modal' && !e.repeat && (k === 'escape' || k === 'p' && S.paused) && !S.lock && !$('tbar')) closeModal();
});
addEventListener('keyup', e => { keys[e.key.toLowerCase()] = false; });
// if the game loses focus while a key is held (alt-tab, clicking outside the game), the key-up never arrives: let go of everything
const releaseAll = () => { for (const k in keys) keys[k] = false; };
addEventListener('blur', releaseAll); document.addEventListener('visibilitychange', () => { if (document.hidden) { releaseAll(); saveProfile(); } }); addEventListener('pagehide', saveProfile);
// ---------------- touch controls (phones/tablets) ----------------
const HOLD = { left: 'arrowleft', right: 'arrowright', gas: 'arrowup', brake: 'arrowdown', fix: 'f', drift: ' ' };
const TAP = { honk: 'h', repair: 'g', hold: 'b', i1: '1', i2: '2', i3: '3', i4: '4', i5: '5', reset: 'r', pause: 'p' };
const tapKey = key => { dispatchEvent(new KeyboardEvent('keydown', { key })); dispatchEvent(new KeyboardEvent('keyup', { key })); };
for (const b of document.querySelectorAll('#touch button')) {
  const k = b.dataset.k;
  b.addEventListener('contextmenu', e => e.preventDefault());
  b.addEventListener('pointerdown', e => {
    e.preventDefault(); initAudio(); b.classList.add('on');
    try { b.setPointerCapture(e.pointerId); } catch (_) { }
    if (HOLD[k]) keys[HOLD[k]] = true; else if (TAP[k]) { tapKey(TAP[k]); if (navigator.vibrate) navigator.vibrate(15); }
  });
  for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(ev, () => { b.classList.remove('on'); if (HOLD[k]) keys[HOLD[k]] = false; });
}
// show the touch controls only while driving
setInterval(() => { $('touch').style.display = TOUCH && S.mode === 'drive' ? 'flex' : 'none'; }, 200);
function goFullscreen() {
  if (!TOUCH) return;
  const el = document.documentElement, rq = el.requestFullscreen || el.webkitRequestFullscreen;
  try { const p = rq && rq.call(el, { navigationUI: 'hide' }); if (p && p.then) p.then(() => screen.orientation && screen.orientation.lock && screen.orientation.lock('landscape').catch(() => { })).catch(() => { }); } catch (_) { }
}
$('mini').addEventListener('pointerdown', e => { if (TOUCH && S.mode === 'drive') { e.preventDefault(); tapKey('m'); } });
$('prompt').onclick = () => { if (S.phase === 'lava') { refuseLava(); return; } if (nearSpecial && S.mode === 'drive') { P.speed = 0; visit(nearSpecial); } };
function useItem(k) {
  if (!profile.inv[k]) { toast(`No ${ITEMS[k].name}. Buy some at CSV!`, 'warn'); return; }
  if (k === 'tape' && Math.min(P.engine, P.tires, P.body) >= 70) { toast('Nothing to tape: the car is fine', 'warn'); return; }
  const mad = k === 'pie' && traffic.cars.filter(c => c.state === 'rage' && Math.hypot(c.x - P.x, c.z - P.z) < 80).sort((a, b) => Math.hypot(a.x - P.x, a.z - P.z) - Math.hypot(b.x - P.x, b.z - P.z))[0];
  if (k === 'pie' && !mad) { toast('Nobody is angry nearby. Save the pie!', 'warn'); return; }
  profile.inv[k]--; saveProfile(); sfx('ding');
  if (k === 'tape') { for (const p of ['engine', 'tires', 'body']) P[p] = Math.max(P[p], 70); S.smokeT = 0; tally.add('repairs'); saveProfile(); toast('Mega Tape! Good enough (70%)', 'good'); }
  if (k === 'pie') { traffic.calm(mad); toast(`The ${mad.name} caught the pie. "Aww. Drive safe!"`, 'good'); kidSay('fightwin'); }
  if (k === 'mints') { S.urge = Math.max(0, S.urge - 15); toast('Clench Mints: urge -15', 'good'); }
  if (k === 'fiber') { S.fiberT = 60; toast('Fiber Freeze: half urge for 60 s', 'good'); }
  if (k === 'stopit') { S.stopT = 45; toast('Stop-It Max: urge frozen 45 s', 'good'); }
}
function resetToRoad(fine) {
  const q = world.roadQuery(P.x, P.z, 400); if (!q) return;
  P.x = q.px; P.z = q.pz; P.speed = 0; P.vx = P.vz = 0; P.teleport = true;
  const [x1, z1] = q.e.p[q.si - 1], [x2, z2] = q.e.p[q.si]; P.ang = Math.atan2(x2 - x1, z2 - z1);
  if (fine) { tally.add('tows'); profile.money = Math.max(0, profile.money - fine); saveProfile(); }
}

// ---------------- main update ----------------
let nearSpecial = null, lastStream = 0, lastMini = 0, lastRouteCheck = 0;
// S.t restarts at 0 each new game, so timers keyed to it must restart too (otherwise nothing streams in until the clock passes the last game's time)
function resetClocks() { lastStream = -1; lastRouteCheck = 0; }
function update(dt) {
  S.t += dt; const st = carStat(); weather.step(dt); traffic.pace = weather.pace; const news = S.phase !== 'lava' && weather.news(); if (news) toast(...news);
  const gr0 = weather.grip(profile.upg.tires), gr = P.mods?.snow ? 1 - (1 - gr0) * 0.55 : gr0; // 1 on a dry road, about half in deep snow
  // --- input
  const thr = keys['w'] || keys['arrowup'] ? 1 : 0, brk = keys['s'] || keys['arrowdown'] ? 1 : 0;
  const steerIn = (keys['a'] || keys['arrowleft'] ? 1 : 0) - (keys['d'] || keys['arrowright'] ? 1 : 0), hand = keys[' '];
  // steering reaches full lock in ~0.06 s and snaps back to center even faster: instant but not twitchy
  S.steer += clamp(steerIn - S.steer, -dt * (steerIn ? 16 : 22), dt * (steerIn ? 16 : 22)); const steer = S.steer;
  // --- road / surface
  const q = world.roadQuery(P.x, P.z, 30);
  const onT = world.trails.at(P.x, P.z), trail = S.trail = onT && onT.d < 0.7 ? onT.t : null, wide = trail && (trail.k === 'rail' || trail.k === 'bike'); // rail beds and bike paths are firm ground for any car
  P.offroad = !ride().trail && !wide && (!q || q.d > q.e.w / 2 + 1.2 || q.e.c === 'track') && !world.paved(P.x, P.z);
  if (trail && trail.n) rideTrail(trail, Math.abs(P.speed) * dt);
  const water = world.inWater(P.x, P.z);
  let eff = st.max * (0.45 + 0.55 * P.engine / 100) * (0.72 + 0.28 * Math.min(1, P.tires / 40)) * (S.checkT > 0 ? 0.7 : 1) * (S.coffeeT > 0 ? 1.15 : 1);
  if (P.offroad) eff *= 0.55 + 0.05 * profile.upg.tires;
  if (water) eff *= 0.15;
  if (lava.on && !lava.out && lava.cook > 0 && lava.level > (P.y || 0)) eff *= 0.5; // melting tires
  if (ride().trail && !trail && !world.paved(P.x, P.z) && (!q || q.d > q.e.w / 2 + 1.2)) eff *= 0.7; // cross-country is slower than a trail
  P.maxSpeed = eff;
  // --- engine force (punchy launch, strong brakes, quick reverse)
  const v0 = P.speed;
  if (thr) P.speed += (P.speed < 0 ? 30 * gr : st.accel * 0.95 * (0.4 + 0.6 * gr) * (1 - 0.85 * P.speed / eff)) * dt;
  if (brk) P.speed -= (P.speed > 0.5 ? 9.5 * gr : 6) * dt;
  if (!thr && !brk) P.speed -= P.speed * 0.35 * dt + Math.sign(P.speed) * 0.8 * dt;
  if (P.speed > eff) P.speed -= (P.speed - eff) * 2.5 * dt;
  P.speed = clamp(P.speed, -12, 60);
  if (hand) P.speed *= 1 - 0.8 * dt;
  // --- steering: sharp at low speed, stable at high speed
  const spd = Math.abs(P.speed);
  let yaw = steer * st.turn * 2.6 * clamp(spd / 2.5, 0, 1) / (1 + spd / 34);
  if (P.tires < 20) yaw += 0.12 * clamp(spd / 10, 0, 1);
  yaw *= 0.55 + 0.45 * gr; if (hand) yaw *= 1.7;
  if (PHYS) {
    // Rapier: real body + suspension; arcade layer sets forward speed + yaw rate while the wheels grip
    if (P.teleport) { P.teleport = false; PHYS.teleport(P.x, world.h(P.x, P.z) + 0.6, P.z, P.ang, P.speed); }
    PHYS.updateGround(P.x, P.z); PHYS.updateBuildings(P.x, P.z);
    PHYS.syncTraffic(traffic, P.x, P.z); PHYS.syncCones(traffic, P.x, P.z);
    const grip = (hand ? 2.2 : P.offroad ? st.grip * 0.8 : st.grip) * gr * gr;
    // dv = this frame's engine/brake/drag change; physics adds it on top of its own speed even when a frame runs no physics step (high-fps screens).
    // hold = car stopped with no pedal: brakes hold it so it doesn't creep down hills by itself
    PHYS.step(dt, { dv: P.speed - v0, hold: !thr && !brk && Math.abs(v0) < 1.0, yaw: yaw * Math.sign(P.speed || 1), grip });
    PHYS.readCar(P); P.len = ride().len;
    // crashes reported by the physics engine
    let bImp = 0, nHit = null, nImp = 0;
    for (const h of PHYS.hits) {
      if (h.type === 'bld' || h.type === 'ground') bImp = Math.max(bImp, h.impact * (h.type === 'ground' ? 0.5 : 1));
      else if (h.type === 'npc' && h.impact > nImp) { nImp = h.impact; nHit = h.ref; }
      else if (h.type === 'cone' && h.ref && !h.ref.hit) { h.ref.hit = true; coneHit(); }
    }
    S.hitCool = (S.hitCool || 0) - dt;
    if (bImp > 3 && S.hitCool <= 0) { S.hitCool = 0.6; crash(bImp, 'You hit a building!'); }
    if (nHit && nImp > 2.5 && S.hitCool <= 0) {
      S.hitCool = 0.6; const c = nHit;
      crash(nImp * (c.state === 'rage' ? 1.4 : 1), c.state === 'rage' ? `The ${c.name} rammed you!` : `You hit the ${c.name}!`);
      if (nImp > 9 && !c.wreck) { PHYS.wreck(c, P.vx * 0.5, P.vz * 0.5, nImp); toast(`WRECKED the ${c.name}!`, 'bad'); }
      else { c.speed *= 0.3; if (c.state === 'drive') traffic.addAnger(c, 80, 'crashed into'); }
    }
    // flipped over? after a moment, the family rocks it back onto its wheels
    if (P.up < 0.35 && Math.abs(P.speed) < 4) { S.flipT = (S.flipT || 0) + dt; if (S.flipT > 2.2) { S.flipT = 0; P.teleport = true; P.speed = 0; toast('Flipped! Everyone pushed it back over.', 'warn'); kidSay('crash'); } } else S.flipT = 0;
  } else {
  P.ang += yaw * dt * Math.sign(P.speed || 1);
  P.fx = Math.sin(P.ang); P.fz = Math.cos(P.ang);
  const grip = (hand ? 2.2 : P.offroad ? st.grip * 0.8 : st.grip) * gr * gr;
  const k = 1 - Math.exp(-grip * dt);
  P.vx += (P.fx * P.speed - P.vx) * k; P.vz += (P.fz * P.speed - P.vz) * k;
  let nx = P.x + P.vx * dt, nz = P.z + P.vz * dt;
  // --- buildings: front and back circles (the car is long and thin, not a big ball)
  const half = (ride().len / 2) - 1.1;
  let hitAny = null;
  for (const sgn of [1, -1]) {
    const cx = nx + P.fx * half * sgn, cz = nz + P.fz * half * sgn, hit = world.collideBuildings(cx, cz, 1.1);
    if (hit) { nx += hit.x - cx; nz += hit.z - cz; hitAny = hitAny || hit; }
  }
  if (hitAny) {
    const l = Math.hypot(hitAny.nx, hitAny.nz) || 1, impact = Math.abs((P.vx * hitAny.nx + P.vz * hitAny.nz) / l);
    if (impact > 3) { crash(impact, 'You hit a building!'); }
    P.speed *= 0.4; P.vx *= 0.35; P.vz *= 0.35;
  }
  P.x = nx; P.z = nz; P.len = ride().len;
  // hills: gravity along the slope slows you uphill and speeds you downhill
  const hf = world.h(P.x + P.fx * 2, P.z + P.fz * 2), hb = world.h(P.x - P.fx * 2, P.z - P.fz * 2); P.slope = (hf - hb) / 4;
  if (spd > 0.5 || thr) P.speed -= 9.8 * P.slope * 0.75 * dt;
  // --- traffic collisions: 3 circles per car along its body
  for (const c of traffic.cars) {
    if (Math.abs(P.x - c.x) > 8 || Math.abs(P.z - c.z) > 8) continue;
    const A = carCircles(P.x, P.z, P.fx, P.fz, P.len), B = carCircles(c.x, c.z, c.hx, c.hz);
    let bd = Infinity, ba = null, bb = null; for (const a of A) for (const b of B) { const d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (d < bd) { bd = d; ba = a; bb = b; } }
    if (bd >= 2.16) continue;
    const ux = (ba[0] - bb[0]) / (bd || 1), uz = (ba[1] - bb[1]) / (bd || 1), push = 2.16 - bd;
    P.x += ux * push * 0.7; P.z += uz * push * 0.7; c.x -= ux * push * 0.3; c.z -= uz * push * 0.3;
    const rel = Math.abs((P.vx - c.hx * c.speed) * ux + (P.vz - c.hz * c.speed) * uz);
    if (rel > 2.5) {
      crash(rel * (c.state === 'rage' ? 1.4 : 1), c.state === 'rage' ? `The ${c.name} rammed you!` : `You hit the ${c.name}!`);
      P.vx += ux * rel * 0.5; P.vz += uz * rel * 0.5; P.speed *= 0.5; c.speed *= 0.3;
      if (c.state === 'drive') traffic.addAnger(c, 80, 'crashed into');
    }
  }
  }
  // --- water
  if (water) {
    S.waterT += dt; if (S.waterT < dt * 1.5) { toast(`You drove into ${water.n || 'the water'}!`, 'bad'); kidSay('water'); }
    if (S.waterT > 2.5) { resetToRoad(20); S.waterT = 0; toast('Towed out of the water. -$20', 'warn'); }
  } else S.waterT = 0;
  // --- damage states
  if (P.body <= 0) { resetToRoad(40); P.body = 45; P.engine = Math.max(P.engine, 45); S.t += 20; if (S.phase === 'lava') S.off += 20; toast('TOTALED! Tow truck: -$40 and +20 s', 'bad'); }
  // --- wear & breakdowns: semi-realistic, caused by how you drive (no random tire failures)
  const dist = spd * dt;
  tally.drive(dt, P.x, P.z, Math.hypot(P.vx, P.vz), S.phase === 'brown' || traffic.cars.some(c => c.state === 'rage' && Math.hypot(c.x - P.x, c.z - P.z) < 120));
  P.tires = Math.max(0, P.tires - dist * (P.offroad ? (spd > 12 ? 0.004 : 0.0015) : 0.00012) / (1 + 0.3 * profile.upg.tires));
  P.engine = Math.max(5, P.engine - dist * 0.00008 * (spd > st.max * 0.9 ? 6 : 1)); // redlining wears the engine
  if (P.tires < 20 && !S.flatWarned) { S.flatWarned = true; toast(TOUCH ? 'Tires are shredded! Stop and hold Tape, or get to a repair shop' : 'Tires are shredded! Hold F to patch, or get to a repair shop', 'bad'); }
  if (P.tires > 30) S.flatWarned = false;
  S.breakT -= dt;
  if (S.breakT <= 0 && spd > 8) {
    S.breakT = 90 + Math.random() * 60;
    if (P.engine < 45 && Math.random() < 0.6) { P.engine = Math.max(10, P.engine - 10); S.smokeT = 10; toast('Engine overheating! It needs a mechanic.', 'bad'); }
    else if (P.engine < 65 && Math.random() < 0.5) { S.checkT = 20; toast('Check-engine light! Top speed limited for 20 s', 'warn'); }
  }
  const worst = Math.min(P.engine, P.tires, P.body);
  if (keys['f'] && spd < 1 && worst < 70) { S.flatHold += dt; if (S.flatHold > 3) { P.engine = Math.max(P.engine, 70); P.tires = Math.max(P.tires, 70); P.body = Math.max(P.body, 70); S.smokeT = 0; S.flatHold = 0; tally.add('repairs'); toast('Duct tape fixed it! (70%) Full repairs at gas stations.', 'good'); sfx('ding'); } } else S.flatHold = 0;
  if (worst < 40 && !S.lowWarned) { S.lowWarned = true; bigAlert('Car is hurting!', TOUCH ? 'Stop, then hold the Tape button.' : 'Stop, then hold F to tape it. G finds a shop.', true, 'fix'); }
  if (worst > 60) S.lowWarned = false;
  $('fixhint').textContent = worst < 69 ? (S.flatHold > 0 ? `Taping… ${Math.ceil(3 - S.flatHold)}` : (TOUCH ? '' : 'Stop + hold F: duct tape · G: repair shop')) : '';
  S.smokeT -= dt; S.checkT -= dt; S.coffeeT -= dt; S.shinyT = (S.shinyT || 0) - dt; S.cheerT = (S.cheerT || 0) - dt; S.fiberT -= dt; S.stopT -= dt; S.comboT -= dt;
  // --- urge (poop meter)
  let rate = S.urgeRate * S.rateMult * st.seat * (S.fiberT > 0 ? 0.5 : 1);
  if (P.offroad && spd > 4) rate += 0.5;
  if (S.stopT > 0 || S.phase === 'lava') rate = 0;
  S.urge = S.urgeOn ? clamp(S.urge + rate * dt, 0, 100) : 10; // meter off: jolts don't count either
  if (S.urge >= 40 && !S.warned40) { S.warned40 = true; bigAlert('Uh oh…', 'The burrito is waking up. Watch the urge meter.', true); sfx('rumble'); }
  if (S.urge >= 60 && (S.phase === 'trip' || S.phase === 'repair')) codeBrown();
  if (S.phase === 'brown') { S.growlT = (S.growlT || 0) - dt; if (S.growlT <= 0) { S.growlT = 9; sfx('rumble'); } }
  if (S.urge >= 100 && !S.accident) { tally.add('oops'); if (S.free) { S.accident = true; S.urge = 0; bigAlert('Oops.', 'Code Brown happened. The kids will never forget this.'); backToTrip(); } else { endTrip(false); return; } }
  // --- specials (toilets, CSV, gas)
  nearSpecial = null;
  for (const m of markers) {
    const d = Math.hypot(m.sp.sx - P.x, m.sp.sz - P.z);
    m.ring.visible = d < 700; if (m.ring.visible) { const gy = world.h(m.sp.sx, m.sp.sz); m.ring.position.y = gy + 0.6; m.beam.position.y = gy; } m.beam.visible = d > 80 && d < 900 && (S.phase === 'brown' ? SPECIAL[m.sp.k].toilet : m.sp.k === 'csv');
    if (d < 9 && spd < 4) nearSpecial = m.sp;
    m.ring.rotation.y += dt;
  }
  const canRefuse = S.phase === 'lava' && lava.t < LAVA_HEAD && !lava.out; if (S.phase === 'lava') nearSpecial = null; $('prompt').style.display = nearSpecial || canRefuse ? 'block' : 'none'; document.body.classList.toggle('asking', !!nearSpecial || canRefuse);
  if (canRefuse) $('prompt').innerHTML = `${TOUCH ? 'Skip lava' : 'X: Skip lava'}<small>"Don't make me turn this car around!"</small>`;
  if (nearSpecial) $('prompt').textContent = `${TOUCH ? 'TAP HERE' : 'Press E'}: ${nearSpecial.k === 'public' ? 'free toilet' : SPECIAL[nearSpecial.k].toilet ? 'toilet & shop' : nearSpecial.k === 'csv' ? 'drive-thru' : 'shop'} at ${nearSpecial.name}`;
  // --- goal reached?
  if (!S.free) {
    if (Math.hypot(world.dest[S.B].x - P.x, world.dest[S.B].z - P.z) < 22) { endTrip(true); return; }
  }
  // --- reroute when off the GPS line
  if (S.t - lastRouteCheck > 1) {
    lastRouteCheck = S.t;
    const at = routeAt(), bd = at ? at.d2 : Infinity;
    if (S.goal && bd > 45 * 45 && spd > 3) { if (S.phase === 'lava') toast('Your own way? Any big hill is safe.'); routeToGoal(); lastRouteCheck = S.t + 2; toast('Recalculating…'); }
  }
  // --- streaming: around the car and 5 s ahead of where it's going
  if (S.t - lastStream > 0.4) { lastStream = S.t; world.update(P.x, P.z, P.x + P.vx * 5, P.z + P.vz * 5, TOUCH ? 520 : 650, TOUCH ? 800 : 950); }
  traffic.update(dt, P, S.route);
  updateLava(dt);
  updateCash(dt);
  // kids chatter
  kidTimer -= dt; if (kidTimer <= 0) $('kidsay').style.display = 'none';
  S.kidT -= dt; if (S.kidT <= 0) { S.kidT = 14 + Math.random() * 12; kidSay(S.phase === 'brown' ? 'brown' : S.phase === 'lava' ? 'lavago' : 'idle'); }
  engineSound(spd, thr);
}
// ---------------- the floor is lava (js/lava.js) ----------------
// Mid-trip a bored kid calls it: the trip, the urge and the clock wait while the family races to high ground
const tripTime = () => S.t - S.off; // lava time doesn't count
let lavaBusy = false;
async function callLava(asked) { // asked = the player started it (free roam)
  if (asked && S.mode === 'drive' && !lava.on && (S.phase !== 'trip' || P.offroad)) { toast(S.phase === 'brown' ? 'Toilet first!' : S.phase === 'repair' ? 'Repairs first!' : 'Get on a road first.', 'warn'); return; }
  if (lava.on || lavaBusy || S.phase !== 'trip' || S.mode !== 'drive') return;
  lavaBusy = true; const run = S.run, st = carStat(), v = clamp(st.max * 0.5, 6, 11), plan = P.offroad ? null : await lava.find(P, v, S.free ? null : S.goal); lavaBusy = false;
  if (run !== S.run || S.phase !== 'trip' || S.mode !== 'drive') return;
  if (!plan || Math.hypot(plan.prof.x0 - P.x, plan.prof.z0 - P.z) > 60) { S.lavaT = 8; if (asked) toast('No high ground in reach here. Try another street.', 'warn'); return; }
  S.lavaT = Infinity; S.lavaLeft = S.route ? routeRemaining() : 0; S.phase = 'lava'; lava.start(plan); traffic.quiet = true; traffic.clearAhead(plan.route, P);
  for (const c of [...traffic.cars]) if (c.state === 'rage') traffic.remove(c);
  const [x, z] = world.nodes[plan.node]; S.goal = { name: lava.refugeName(plan), node: plan.node, x, z }; S.route = plan.route; drawRoute(); lastRouteCheck = S.t + 3;
  sfx('rumble'); sfx('alarm'); kidSay('lava'); bigAlert('THE FLOOR IS LAVA!', 'Follow the blue line to high ground! Stay on the road.', false);
}
function refuseLava() { if (S.phase !== 'lava' || lava.t > LAVA_HEAD || lava.out) return; lava.finish('no'); endLava(); kidSay('lavano'); toast('"Don\'t make me turn this car around!"', 'good'); }
function endLava() { // back to exactly what the family was doing
  traffic.quiet = false; if (S.phase !== 'lava') return; backToTrip(); $('goal').classList.remove('lava');
  if (!S.free && S.route) S.off += Math.max(0, routeRemaining() - S.lavaLeft) / 15; // the way back from the hill is free
}
function stopLava() { lava.stop(); traffic.quiet = false; traffic.lava = -1e9; }
function updateLava(dt) {
  if (S.phase === 'trip' && !S.free && (S.lavaT -= dt) <= 0) { S.lavaT = 8; callLava(); }
  if (!lava.on) { traffic.lava = -1e9; return; }
  const gy = world.h(P.x, P.z, P.y), r = lava.update(dt, P, gy); traffic.lava = lava.level; if (lava.out && !r) return;
  if (S.phase === 'lava') { S.off += dt; S.breakT = Math.max(S.breakT, 8); }
  const head = LAVA_HEAD - lava.t; if (head > 0 && head < 3.05 && Math.ceil(head) !== S.lavaTick) { S.lavaTick = Math.ceil(head); tone(330, 0.12, 'square', 0.06); }
  if (r === 'wet') { P.tires = Math.max(5, P.tires - dt * 3); S.smokeT = Math.max(S.smokeT, 0.4); if (!S.lavaWet) { S.lavaWet = true; sfx('splat'); toast('Lava! Get out of it!', 'bad'); kidSay('lavago'); } } else if (lava.cook <= 0) S.lavaWet = false; if (r === 'wet') tally.add('lavaSec', dt);
  if (r === 'win') { tally.add('lavaWon'); const again = S.free && S.t - (S.lavaPaid ?? -999) < 180, pay = again ? 10 : 50; S.lavaPaid = S.t; addMoney(pay); S.fiberT = Math.max(S.fiberT, 45); sfx('coin'); kidSay('lavawin'); bigAlert('YOU BEAT THE LAVA!', `${lava.left > 0 ? 'Safe! High enough. ' : ''}+$${pay}. Happy kids: slower urge for 45 s.`, true); profile.lava = (profile.lava || 0) + 1; saveProfile(); endLava(); }
  if (r === 'toast') { tally.add('lavaLost'); saveProfile(); sfx('flush'); kidSay('lavalose'); bigAlert('YOU\'RE TOAST!', `You lasted ${Math.round(lava.t)} seconds. Back on dry road.`, true); const [x, z, dx, dz] = lava.dry(); Object.assign(P, { x, z, ang: Math.atan2(dx, dz), speed: 0, vx: 0, vz: 0, teleport: true }); for (const c of [...traffic.cars]) if (Math.hypot(c.x - x, c.z - z) < 22) traffic.remove(c); /* never put down on top of a car */ endLava(); }
}
// first 400 m on a named trail puts it in the family's trail log and pays a little
function rideTrail(t, d) {
  if (S.trailN !== t.n) { S.trailN = t.n; S.trailD = 0; } S.trailD += d; const log = profile.trails || (profile.trails = {}); if (log[t.n] || S.trailD < 400) return;
  log[t.n] = 1; const n = Object.keys(log).length; addMoney(40); sfx('coin'); toast(`🥾 Trail logged: ${t.n}! +$40 (${n} so far)`, 'good');
}
function crash(impact, msg) {
  tally.crash();
  const st = carStat(), dmg = impact * 0.55 * st.armor;
  P.body = Math.max(0, P.body - dmg); P.engine = Math.max(5, P.engine - dmg * 0.2); if (impact > 8) P.tires = Math.max(0, P.tires - (impact - 8) * 1.2); // hard hits bend rims and cut tires
  if (impact > 6 && S.phase === 'lava') { toast(msg, 'bad'); kidSay('crash'); } else if (impact > 6) { S.urge += Math.min(8, impact * 0.35); toast(`${msg} Jolt! Urge +${Math.round(Math.min(8, impact * 0.35))}`, 'bad'); kidSay('crash'); }
  sfx('crash'); shake = Math.min(1, impact / 15);
}

// ---------------- render ----------------
let shake = 0; const camPos = new THREE.Vector3(), camLook = new THREE.Vector3();
function render(dt) {
  if (P.mesh) {
    if (!PHYS) P.y = world.h(P.x, P.z, P.y);
    if (PHYS && P.quat) { P.mesh.position.set(P.x, P.bodyY, P.z); P.mesh.quaternion.set(P.quat.x, P.quat.y, P.quat.z, P.quat.w); } else {
    P.mesh.position.set(P.x, P.y + 0.25, P.z); P.mesh.rotation.order = 'YXZ'; P.mesh.rotation.y = P.ang;
    const lx = Math.cos(P.ang), lz = -Math.sin(P.ang); // car's local +x side
    P.mesh.rotation.x = -Math.atan(P.slope || 0);
    P.mesh.rotation.z = Math.atan((world.h(P.x + lx, P.z + lz) - world.h(P.x - lx, P.z - lz)) / 2) + (P.offroad ? Math.sin(S.t * 30) * 0.02 : 0);
    }
    const ud = P.mesh.userData; if (ud.front) for (const w of ud.front) w.rotation.y = S.steer * 0.38; if (ud.lean) ud.lean.rotation.z += (-S.steer * (ride().lean || 0) * Math.min(1, Math.abs(P.speed) / 7) - ud.lean.rotation.z) * Math.min(1, dt * 9);
    // arrow points at route ~25 m ahead
    const pt = S.route && pointAhead(S.route.lane ? { pts: S.route.lane } : S.route, P, 25); P.arrow.visible = !!pt;
    if (pt) { const ax = P.x + (pt[0] - P.x) * 0.55, az = P.z + (pt[1] - P.z) * 0.55; P.arrow.position.set(ax, world.h(ax, az) + 0.7, az); P.arrow.rotation.y = Math.atan2(pt[0] - P.x, pt[1] - P.z); P.arrow.children[0].material.color.setHex(S.phase === 'brown' ? 0xffb020 : 0x35e0ff); }
    if (S.smokeT > 0 && Math.random() < 0.5) puff();
  }
  if (S.route && drawRoute.ver !== world.demVer) drawRoute();
  destBeam.visible = !!S.goal && Math.hypot(S.goal.x - P.x, S.goal.z - P.z) > 80;
  if (S.goal) { destBeam.position.set(S.goal.x, world.h(S.goal.x, S.goal.z), S.goal.z); destBeam.material.color.setHex(S.phase === 'brown' ? 0xffb020 : 0x39d07a); }
  for (const s of [...smoke]) { s.t += dt; s.mesh.position.y += dt * 2; s.mesh.scale.setScalar(1 + s.t * 1.6); s.mesh.material.opacity = 0.3 * (1 - s.t / 1.5); if (s.t > 1.5) { scene.remove(s.mesh); smoke.splice(smoke.indexOf(s), 1); } }
  // camera
  const spd = Math.abs(P.speed);
  const py = P.y || 0;
  let [cd, ch] = ride().cam || [7, 3.4]; const load = P.mods?.tall, upright = TOUCH && innerHeight > innerWidth; if (load && upright) cd += 1.6; // a loaded roof must not hide the road
  if (S.cam === 0) { camPos.set(P.x - P.fx * (cd + spd * 0.045), 0, P.z - P.fz * (cd + spd * 0.045)); const tall = load ? upright ? 1.5 : 0.4 : 0; camPos.y = Math.max(py + ch + tall + spd * 0.02, world.h(camPos.x, camPos.z) + 2, lava.level + 1.6); }
  else camPos.set(P.x - P.fx * 4, py + 70, P.z - P.fz * 4);
  const k = 1 - Math.exp(-14 * dt); camera.position.lerp(camPos, S.mode === 'menu' ? 1 : k);
  camLook.set(P.x + P.fx * 14, world.h(P.x + P.fx * 14, P.z + P.fz * 14) + 1.2, P.z + P.fz * 14);
  if (shake > 0) { camera.position.x += (Math.random() - .5) * shake; camera.position.y += (Math.random() - .5) * shake; shake = Math.max(0, shake - dt * 2); }
  if (S.urge > 90 && S.mode === 'drive') { camera.position.x += (Math.random() - .5) * 0.15; }
  camera.lookAt(camLook);
  camera.fov = 60 + spd * 0.3; camera.updateProjectionMatrix();
  sky.position.copy(camera.position);
  // sun + its shadow box follow the car (snapped to 4 m so shadows don't shimmer)
  const sx = Math.round(P.x / 4) * 4, sz = Math.round(P.z / 4) * 4, sy = py;
  sun.target.position.set(sx, sy, sz); sun.position.set(sx + SUN_DIR.x * 400, sy + SUN_DIR.y * 400, sz + SUN_DIR.z * 400);
  uT.value = performance.now() / 1000; paintWeather();
  grass.update(P.x, P.z);
  // nothing may block the view: cars (with their speech bubbles) between the camera and the player are left out of this picture, the mirror still shows them
  // an angry driver is never hidden, only the bubble: you must see who is ramming you
  const inWay = S.cam ? [] : traffic.cars.filter(c => c.mesh.visible && inView(c)).map(c => c.state === 'rage' || c.anger >= 40 ? c.bubble : c.mesh).filter(Boolean); for (const m of inWay) m.visible = false;
  renderer.render(scene, camera); for (const m of inWay) m.visible = true;
  const show = mirror.on && profile.mirror !== false && S.mode === 'drive' && S.cam === 0; if (mirror.shown !== show) { mirror.shown = show; $('mirror').style.display = show ? 'block' : 'none'; if (show) layout(); }
  if (show) mirror.draw(P, P.y || 0, Math.max(1.35, (ride().h || 1.6) - 0.1), ride().len, [P.mesh, P.arrow, routeMesh, destBeam], sky);
}
// is this car behind the player's nose and close to the line from the camera to the player?
function inView(c) { const dx = P.x - camera.position.x, dz = P.z - camera.position.z, l = Math.hypot(dx, dz) || 1, ax = c.x - camera.position.x, az = c.z - camera.position.z, f = (ax * dx + az * dz) / l, s = Math.abs(ax * dz - az * dx) / l; return f > -4 && f < l - 1.5 && s < 3.2; }
const smoke = []; const smokeMat = new THREE.SpriteMaterial({ color: 0x8a8580, transparent: true, opacity: 0.3, depthWrite: false, map: (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'), r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.5, 'rgba(255,255,255,.45)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); })() });
function puff() { const m = new THREE.Sprite(smokeMat.clone()); m.position.set(P.x + P.fx * 2.2, P.y + 1.4, P.z + P.fz * 2.2); scene.add(m); smoke.push({ mesh: m, t: 0 }); }

function layout() { // messages and mirror sit just under the cards above them, however tall those are
  const cl = document.body.classList, b = Math.max(S.goal ? $('goal').getBoundingClientRect().bottom : 0, 6) + 6, m = $('mirror').style; let msg = b + 2;
  if (!cl.contains('compact')) { m.left = ''; m.top = (S.urgeOn ? $('urge').getBoundingClientRect().bottom + 8 : 12) + 'px'; }
  else {
    const up = cl.contains('portrait'), mt = up ? Math.max(b, $('stats').getBoundingClientRect().bottom + 6) : $('mini').getBoundingClientRect().bottom + 6; m.top = mt + 'px';
    if (up) msg = mt + (mirror.shown ? 54 : 0); else $('kids').style.top = mt + (mirror.shown ? 54 : 0) + 'px';
  }
  $('toasts').style.top = $('bigalert').style.top = msg + 'px';
  // red frame while somebody angry is right behind you
  let mad = false; for (const c of traffic.cars) if (c.state === 'rage') { const dx = c.x - P.x, dz = c.z - P.z; if (dx * P.fx + dz * P.fz < 0 && dx * dx + dz * dz < 4900) mad = true; } $('mirror').classList.toggle('mad', mad);
}
function hud() {
  document.body.classList.toggle('inmenu', S.mode === 'menu'); if (S.mode === 'menu') return;
  timeToBeat(); $('money').textContent = '$' + profile.money;
  $('spd').firstChild.nodeValue = Math.round(Math.abs(P.speed) * MPH); const wx = `${weather.icon} ${Math.round(weather.temp)}°F`; if ($('wx').textContent !== wx) { $('wx').textContent = wx; $('wx').title = weather.kind(); }
  for (const [id, v] of [['hEngine', P.engine], ['hTires', P.tires], ['hBody', P.body]]) { const el = $(id); el.style.width = v + '%'; el.style.background = v > 60 ? '#39d07a' : v > 30 ? '#ffb020' : '#ff3b2f'; el.closest('.bar').hidden = v > 70; }
  $('urge').classList.toggle('brown', S.phase === 'brown'); $('urge').style.display = S.urgeOn ? '' : 'none';
  $('urgefill').style.width = S.urge + '%'; $('urgepct').textContent = Math.round(S.urge) + '%';
  const fx = []; if (S.stopT > 0) fx.push(`Stop-It ${Math.ceil(S.stopT)}s`); if (S.fiberT > 0) fx.push(`Fiber ${Math.ceil(S.fiberT)}s`); if (S.shinyT > 0) fx.push('Shiny'); if (S.cheerT > 0) fx.push('Close calls x2'); if (S.coffeeT > 0) fx.push(`Coffee ${Math.ceil(S.coffeeT)}s`); if (P.offroad) fx.push('Bumpy! Off-road');
  $('urgefx').textContent = fx.join(' · ');
  if (TOUCH) touchButtons();
  else $('inv').textContent = [['[1] Mints', 'mints'], ['[2] Fiber', 'fiber'], ['[3] Stop\u2011It', 'stopit'], ['[4] Tape', 'tape'], ['[5] Pie', 'pie']].filter(([, k]) => profile.inv[k]).map(([n, k]) => `${n}\u00a0×${profile.inv[k]}`.replace(' ', '\u00a0')).join('  ');
  navCard(); layout();
  const q = world.roadQuery(P.x, P.z, 30);
  const onRd = q && q.d < q.e.w / 2 + 3, T = S.trail, nm = T && !(onRd && q.d < q.e.w / 2) ? T.n || (T.k === 'track' ? 'Railroad tracks' : 'Woods trail') : onRd ? q.e.n || (q.e.c === 'service' ? 'Private drive / lot' : 'Unnamed road') : world.paved(P.x, P.z) ? 'Driveway / parking lot' : 'Off-road!', sub = T && !(onRd && q.d < q.e.w / 2) ? TRAIL_KIND[T.k] : onRd ? [q.e.r, q.e.s && `limit ${q.e.s} mph`].filter(Boolean).join(' · ') : '', el = $('street');
  if (el.dataset.k !== nm + sub) { if (el.dataset.n !== nm) { el.classList.remove('new'); void el.offsetWidth; el.classList.add('new'); } el.dataset.k = nm + sub; el.dataset.n = nm; el.textContent = nm; if (sub) { const s = document.createElement('small'); s.textContent = sub; el.append(s); } el.classList.toggle('off', nm === 'Off-road!'); }
  $('vignette').style.boxShadow = S.urge > 75 ? `inset 0 0 ${60 + 80 * Math.sin(S.t * 6) ** 2}px ${20 + (S.urge - 75)}px rgba(110,60,15,.75)` : 'none';
}
// one direction card: arrow, distance to the next turn, its road, then where the trip is heading
const ARROW = { left: 'M40 44V24a8 8 0 0 0-8-8H14M22 6 11 16l11 10', right: 'M8 44V24a8 8 0 0 1 8-8h18M26 6l11 10-11 10', up: 'M24 44V8M12 19 24 7l12 12', back: 'M36 44V18a11 11 0 0 0-22 0v18M4 27l10 10 10-10' };
const wrongWay = () => { const a = routeAt(); return !!a && a.d2 < 225 && a.dot < -0.6; }; // on the line but facing against it
function navCard() {
  const brown = S.phase === 'brown', g = S.goal, el = $('goal'); el.hidden = !g; el.classList.toggle('brown', brown); el.classList.toggle('lava', S.phase === 'lava'); if (!g) return;
  const n = nextTurn(), left = S.route ? fmtD(routeRemaining()) : '', name = g.name.replace(/ \((holding it!|toilet!|repairs)\)$/, '');
  $('navarrow').setAttribute('d', ARROW[n?.dir || 'up']);
  $('navdist').textContent = !n || n.last ? left : fmtD(n.d); $('navroad').textContent = n ? n.road : name;
  if (wrongWay()) { $('navarrow').setAttribute('d', ARROW.back); $('navdist').textContent = 'Turn around'; }
  $('navto').textContent = (brown ? (S.holdIt ? 'Holding it! ' : 'Toilet: ') : S.phase === 'repair' ? 'Repairs: ' : S.phase === 'lava' ? 'High ground: ' : 'To ') + name; $('navleft').textContent = n && !n.last ? '\u00a0· ' + left : '';
}
// countdown for the star level you can still get; the end screen uses the same two limits
function timeToBeat() {
  const hot = S.phase === 'lava' && lava.on; $('beat').hidden = S.free && !hot; $('lavagap').hidden = !hot; $('beat').classList.toggle('lava', hot);
  if (hot) {
    const head = LAVA_HEAD - lava.t, gap = Math.round((world.h(P.x, P.z, P.y) - lava.level) * 3.28); $('beatstars').textContent = '🌋';
    $('time').textContent = head > 0 ? Math.ceil(head) : fmtT(Math.ceil(lava.left)); $('beatlbl').textContent = head > 0 ? 'to lava' : 'left'; $('beat').classList.toggle('hurry', head > 0 || gap < 15);
    $('lavagap').textContent = gap > 0 ? `Lava ${gap} ft below you` : 'IN THE LAVA!'; $('lavagap').className = gap < 15 ? 'near' : ''; return;
  }
  if (S.free) return;
  const T = tripTime(), lim = T <= S.par * 0.8 ? S.par * 0.8 : T <= S.par ? S.par : 0, stars = lim ? (lim < S.par ? 3 : 2) : 1, left = Math.ceil(lim - T);
  if (S.mode === 'drive' && stars < S.stars) { S.stars = stars; toast(stars === 2 ? `3-star time is gone. ${fmtT(left)} left for 2 stars` : '2-star time is gone. Just get there!', 'warn'); }
  $('beatstars').textContent = '★'.repeat(stars) + '☆'.repeat(3 - stars); $('time').textContent = fmtT(lim ? left : T); $('beatlbl').textContent = lim ? 'left' : 'so far';
  $('beat').classList.toggle('hurry', !!lim && left < 15);
}
// phone buttons: Honk and Pause always; the others only while they do something. They linger a moment so they don't blink in and out.
const ACT = {}; let still = 0;
function touchButtons() {
  const t = performance.now(), inv = profile.inv, worst = Math.min(P.engine, P.tires, P.body), snack = S.urgeOn && S.urge > 30, mad = traffic.cars.some(c => c.state === 'rage' && Math.hypot(c.x - P.x, c.z - P.z) < 80);
  if (Math.abs(P.speed) > 1 || S.mode !== 'drive') still = t;
  const stuck = t - still > 2000;
  // most useful first: at most 8 fit in one row
  const on = { honk: true, pause: true, hold: S.phase === 'brown' && !S.free, fix: worst < 69, reset: P.offroad || stuck, i5: inv.pie && mad, i4: inv.tape && worst < 69, i3: inv.stopit && snack && S.stopT <= 0, i1: inv.mints && snack, i2: inv.fiber && snack && S.fiberT <= 0, repair: S.phase === 'repair' || worst < 69 && S.phase === 'trip' };
  const need = $('prompt').style.display === 'block' ? '' : MSG.ask || (worst < 40 && on.fix ? 'fix' : stuck && keys.arrowup ? 'reset' : on.i5 ? 'i5' : ''); let n = 0;
  for (const k in on) { if (on[k]) ACT[k] = t; const b = $('touch').querySelector(`[data-k=${k}]`), show = t - (ACT[k] ?? -1e9) < (k === 'hold' || k[0] === 'i' ? 1 : 1500) && n < 8; if (show) n++; b.hidden = !show; b.classList.toggle('glow', k === need); }
  for (const [i, k] of [[1, 'mints'], [2, 'fiber'], [3, 'stopit'], [4, 'tape'], [5, 'pie']]) $('tc' + i).textContent = `${{ mints: 'Mints', fiber: 'Fiber', stopit: 'Stop', tape: 'Mega', pie: 'Pie' }[k]} ${inv[k] || 0}`;
  $('touch').classList.toggle('many', n > 5);
  $('fixlbl').textContent = S.flatHold > 0 ? `Tape ${Math.ceil(3 - S.flatHold)}` : 'Tape'; $('shoplbl').textContent = S.phase === 'repair' ? 'GPS off' : 'Shop';
}
function routeRemaining() {
  const pts = S.route.pts, a = routeAt(); if (!a) return 0;
  let r = Math.sqrt(a.d2) + Math.hypot(pts[a.i][0] - a.x, pts[a.i][1] - a.z); for (let i = a.i + 1; i < pts.length; i++) r += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); return r;
}

// ---------------- minimap (heading-up, shows streamed map chunks) ----------------
const mm = $('minimap').getContext('2d');
function minimap() {
  const W = 460, sc = [0.32, 0.12, 0.05][S.mapZoom], R = W / 2 / sc; // meters radius ~720
  mm.setTransform(1, 0, 0, 1, 0, 0); mm.fillStyle = '#2d4a2a'; mm.fillRect(0, 0, W, W);
  const c = Math.cos(P.ang), s = Math.sin(P.ang);
  // world (dx,dz) -> screen: right = (-fz,fx) maps to +x, forward (fx,fz) maps to -y
  const tf = (x, z) => { const dx = x - P.x, dz = z - P.z; return [W / 2 + (dx * -c + dz * s) * sc, W / 2 + 70 - (dx * s + dz * c) * sc]; };
  // tiles
  const T = world.tileSize;
  for (const t of world.tiles.values()) { const pts = [[t.x * T, t.z * T], [(t.x + 1) * T, t.z * T], [(t.x + 1) * T, (t.z + 1) * T], [t.x * T, (t.z + 1) * T]].map(p => tf(...p)); mm.fillStyle = 'rgba(70,140,255,.10)'; mm.strokeStyle = 'rgba(120,180,255,.35)'; mm.lineWidth = 1; mm.beginPath(); pts.forEach((p, i) => i ? mm.lineTo(...p) : mm.moveTo(...p)); mm.closePath(); mm.fill(); mm.stroke(); }
  // water
  mm.fillStyle = '#3f7fb5';
  for (const w of world.water) { if (w.bb[2] < P.x - R || w.bb[0] > P.x + R || w.bb[3] < P.z - R || w.bb[1] > P.z + R) continue; mm.beginPath(); w.p.forEach((p, i) => i ? mm.lineTo(...tf(...p)) : mm.moveTo(...tf(...p))); mm.fill(); }
  // roads
  mm.lineCap = 'round';
  for (const ei of world.edgesNear(P.x, P.z, R)) {
    const e = world.edges[ei]; mm.strokeStyle = ['trunk', 'secondary', 'primary'].includes(e.c) ? '#f2d16b' : e.c === 'service' ? '#8a8f96' : '#e6e6e6';
    mm.lineWidth = Math.max(1.5, e.w * sc * 0.6); mm.beginPath(); e.p.forEach((p, i) => i ? mm.lineTo(...tf(...p)) : mm.moveTo(...tf(...p))); mm.stroke();
  }
  // trails: dashed
  mm.setLineDash([7, 6]); for (const t of world.trails.inBox(P.x - R, P.z - R, P.x + R, P.z + R)) { if (t.k === 'hike' && !t.n && S.mapZoom) continue; mm.strokeStyle = t.k === 'track' ? '#1b1b1b' : t.k === 'hike' ? '#e0a25a' : '#ffcf6b'; mm.lineWidth = t.k === 'hike' ? 1.6 : 2.6; mm.beginPath(); t.p.forEach((p, i) => i ? mm.lineTo(...tf(...p)) : mm.moveTo(...tf(...p))); mm.stroke(); } mm.setLineDash([]);
  // lava: everything on the map that is lower than its surface
  if (lava.on) { const n = 46, k = W / n; mm.fillStyle = 'rgba(255,84,10,.72)'; for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const a = ((i + .5) * k - W / 2) / sc, b = -((j + .5) * k - W / 2 - 70) / sc; if (world.hRaw(P.x - a * c + b * s, P.z + a * s + b * c) < lava.level) mm.fillRect(i * k, j * k, k + .6, k + .6); } }
  // route
  if (S.route) { mm.strokeStyle = S.phase === 'brown' ? '#ffb020' : S.phase === 'lava' ? '#00e5ff' : '#35e0ff'; mm.lineWidth = 5; mm.beginPath(); S.route.pts.forEach((p, i) => i ? mm.lineTo(...tf(...p)) : mm.moveTo(...tf(...p))); mm.stroke(); }
  // specials
  for (const m of markers) { const [x, y] = tf(m.sp.sx, m.sp.sz); if (x < -10 || y < -10 || x > W + 10 || y > W + 10) continue; mm.fillStyle = '#' + SPECIAL[m.sp.k].color.toString(16).padStart(6, '0'); mm.beginPath(); mm.arc(x, y, 7, 0, 7); mm.fill(); mm.fillStyle = '#fff'; mm.font = '900 10px Nunito'; mm.textAlign = 'center'; mm.fillText(SPECIAL[m.sp.k].mm || 'WC', x, y + 3.5); }
  // cars
  for (const k of traffic.cars) { const [x, y] = tf(k.x, k.z); mm.fillStyle = k.state === 'rage' ? '#ff2020' : '#cfd6dd'; mm.fillRect(x - 3, y - 3, 6, 6); }
  // goal
  if (S.goal) { let [x, y] = tf(S.goal.x, S.goal.z); const dx = x - W / 2, dy = y - W / 2, m = Math.max(Math.abs(dx), Math.abs(dy)) / (W / 2 - 14); if (m > 1) { x = W / 2 + dx / m; y = W / 2 + dy / m; } mm.fillStyle = S.phase === 'brown' ? '#ffb020' : '#39d07a'; mm.beginPath(); mm.arc(x, y, 11, 0, 7); mm.fill(); mm.fillStyle = '#000'; mm.font = '900 14px Nunito'; mm.textAlign = 'center'; mm.fillText(S.phase === 'brown' ? 'WC' : 'B', x, y + 5); }
  // player
  mm.fillStyle = '#35e0ff'; mm.beginPath(); mm.moveTo(W / 2, W / 2 + 70 - 12); mm.lineTo(W / 2 - 8, W / 2 + 70 + 9); mm.lineTo(W / 2 + 8, W / 2 + 70 + 9); mm.fill();
}

// ---------------- auto quality: while a slow machine stays under ~28 fps, take one step down every 4 s: sharpness, shadows, simple surfaces, softer still ----------------
const AQ = { t: 0, sum: 0, n: 0, lvl: 0 };
const recompile = () => scene.traverse(o => { if (o.material) [].concat(o.material).forEach(m => m.needsUpdate = true); });
const LOOK_FULL = /[?&]look=full/.test(location.search); // testing: keep every effect on, however slow
const AQ_STEPS = [
  () => { mirror.every *= 2; return true; },
  () => renderer.getPixelRatio() > 1 && (renderer.setPixelRatio(1), resize(), true),
  () => renderer.shadowMap.enabled && (renderer.shadowMap.enabled = false, sun.castShadow = false, recompile(), true),
  () => { mirror.every *= 2; grass.setOn(false); setSimple(); recompile(); return true; },
  () => { renderer.setPixelRatio(renderer.getPixelRatio() * 0.75); resize(); return true; },
];
function autoQuality(raw) {
  if (raw > 0.5 || LOOK_FULL || AQ.lvl >= AQ_STEPS.length) return; AQ.sum += raw; AQ.n++; AQ.t += raw; if (AQ.t < 4) return;
  const avg = AQ.sum / AQ.n; AQ.t = AQ.sum = AQ.n = 0; if (avg < 0.036) return;
  while (AQ.lvl < AQ_STEPS.length && !AQ_STEPS[AQ.lvl++]());
}
if (/[?&]look=simple/.test(location.search)) { setSimple(); grass.setOn(false); }

// ---------------- loop ----------------
let last = performance.now();
function frame(now) {
  const raw = (now - last) / 1000, dt = Math.min(0.1, raw); last = now;
  if (S.mode === 'drive') { update(dt); autoQuality(raw); }
  if (S.mode === 'fight') { encounter.update(dt); S.urge = clamp(S.urge + (S.urgeOn ? 0.15 : 0) * dt, 0, 99); }
  if (S.mode === 'menu') { P.ang += dt * 0.1; P.fx = Math.sin(P.ang); P.fz = Math.cos(P.ang); if (now - lastMini > 400) world.update(P.x, P.z, P.x, P.z); }
  if (S.mode !== 'loading' && S.mode !== 'settle') { // covered: all the time goes to building
    if (paint.on) paint.render(dt);
    render(dt);
    if (now - lastMini > 100) { lastMini = now; hud(); minimap(); }
  }
  requestAnimationFrame(frame);
}

// ?from=<address>&to=<address> builds the map for those two places in the browser (see live.js)
const QS = new URLSearchParams(location.search), LIVE = QS.get('from') && QS.get('to') ? { from: QS.get('from'), to: QS.get('to') } : null;
(async () => {
  try {
    if (LIVE) {
      $('loading').firstElementChild.textContent = 'Building your map: ' + LIVE.from + ' → ' + LIVE.to;
      const { buildLive } = await import('./live.js');
      const src = await buildLive(LIVE.from, LIVE.to, t => $('loadbytes').textContent = t);
      await world.load(null, src);
    } else await world.load(b => $('loadbytes').textContent = `${Math.round(b / 1024)} KB of road map`);
  } catch (e) {
    $('loadbytes').innerHTML = esc(/^(The address|Could not find|Type an)/.test(e.message) ? e.message : 'Could not load the map: ' + e.message) + '<br><br><button onclick="location.reload()">Try again</button>' + (LIVE ? '<br><br>' + (/claude/.test(location.hostname) ? 'Play-anywhere needs the Road Trip website (it downloads live map data). ' : '') + '<a href="?" style="color:#ffd54a">Back to East Hampton</a>' : ''); console.error(e); return;
  }
  { const [lon, lat] = world.meta.origin; await world.ensureDem(world.dest[0].x, world.dest[0].z); weather = new Weather(lat, lon, world.hRaw(world.dest[0].x, world.dest[0].z)); world.warm = weather.cl.jan[1] > 48; $('selWhen').options[0].textContent = `Today (${new Date().toLocaleString('en-US', { month: 'long' })})`; }
  $('loadbytes').textContent = 'Loading 3D car models…';
  await loadCarModels(CAR_MODELS);
  $('loadbytes').textContent = 'Loading physics engine…';
  if (await loadRapier()) PHYS = new Physics(world);
  buildMarkers();
  window.__rr = { paint, openPaint, modelOf, get weather() { return weather; }, tally, encounter, pause, brawl, crash, visit, lava, callLava, step: update, render, cam: () => camera.position.toArray(), grass, buildPlayer, openShop, addMoney, startFree, startTrip, endTrip, codeBrown, routeRepair, toggleHoldIt, mirror, CARS, borrow: k => { S.ride = k; buildPlayer(); }, renderer, S, P, world, traffic, profile: () => profile, get phys() { return PHYS; } };
  const A = world.dest[0]; P.x = A.x; P.z = A.z; S.goal = { name: '', x: A.x, z: A.z };
  buildPlayer(); world.update(P.x, P.z, P.x, P.z);
  $('loading').style.display = 'none';
  setupMenu();
  requestAnimationFrame(frame);
})();

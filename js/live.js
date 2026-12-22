// Road Trip "play anywhere": build the whole map in the browser from two addresses.
// Roads, buildings, water and stores: OpenStreetMap (Overpass API). Addresses: Nominatim (Photon fallback).
// Elevation: AWS Terrain Tiles (terrarium; USGS 3DEP in the US). Output matches the shipped East Hampton data
// (meta.json + tile packs + DEM grids), so world.js runs it unchanged.

// Colours, woods, lawns and pools: USDA NAIP aerial photos (USGS National Map), read by aerial.js while you drive.

import { stateOf } from './receipt.js';
import { trailsFromOSM } from './trails.js';
import { sampleGrid } from './dem1m.js';
import { buildingsIn, cleanHeights, wallOf, slopeOf } from './homes.js';
import { LiveAerial } from './aerial-live.js';
const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter'];
const TILE = 300, PACK = 3, MAX_SPAN = 9000; // metres
const DRIVE = { motorway: 12, trunk: 11, primary: 10, secondary: 9, tertiary: 8, residential: 7, unclassified: 6.5, unknown: 6, service: 4.5, track: 4 };
const HW = { motorway: 'motorway', motorway_link: 'motorway', trunk: 'trunk', trunk_link: 'trunk', primary: 'primary', primary_link: 'primary',
  secondary: 'secondary', secondary_link: 'secondary', tertiary: 'tertiary', tertiary_link: 'tertiary', residential: 'residential',
  living_street: 'residential', unclassified: 'unclassified', road: 'unknown', service: 'service', track: 'track' };
const PARODY = { 'CVS': 'CSV', 'Shell': 'Shelf', 'Citgo': 'Citgoo', 'Valero': 'Valer-O', 'Xtramart': 'Xtra-Fart Mart', 'Gulf': 'Gulp', "McDonald's": "McDoodle's",
  "Dunkin": "Dunkin' Donuts... Not", 'Subway': 'Subwhey', 'Walgreens': 'Wallgreenz', 'Rite Aid': 'Wrong Aid', 'Stop & Shop': 'Stop & Plop', "Shaw's": 'Shaw-Nuff',
  'Starbucks': 'Starbux', 'Wawa': 'Wawa-Wee', 'Sunoco': 'Sunocold', 'Mobil': 'Mo-Bile', 'Exxon': 'Ex-Ex-On', 'Chevron': 'Chev-Wrong', 'Speedway': 'Speedy-Wee',
  '7-Eleven': '7-Uh-Oh', 'Circle K': 'Circle Kaboom', 'Burger King': 'Burger Thing', "Wendy's": "Windy's", 'Taco Bell': 'Taco Smell', 'Sheetz': 'Sheetzz', 'Target': 'Targé' };
const GENERIC = { gas: 'Gas Station', store: 'Corner Store', food: 'Diner', csv: 'CSV', auto: 'Auto Repair', hard: 'Hardware Store', bike: 'Wheelie Good Bikes', wash: 'Super Shine-ish Wash', fun: 'Gutterball Lanes', public: 'Public Library', bargain: 'Bargain Barn', farm: 'Farm Shop' };
const SHOPS = { car_repair: 'auto', car_parts: 'auto', tyres: 'auto', hardware: 'hard', doityourself: 'hard', bicycle: 'bike', charity: 'bargain', second_hand: 'bargain', variety_store: 'bargain', farm: 'farm', library: 'public', car_wash: 'wash' };

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function twice(url, opt) { try { return await getJSON(url, opt); } catch (e) { await sleep(2500); return getJSON(url, opt); } } // the free address services sometimes refuse one request and take the next
async function getJSON(url, opt) { const r = await fetch(url, opt); if (!r.ok) throw new Error(`${r.status} from ${new URL(url).host}`); return r.json(); }

// ---------- addresses ----------
export async function geocode(q, near) {
  q = (q || '').trim(); if (!q) throw new Error('Type an address');
  const ll = q.match(/^\s*(-?\d+(\.\d+)?)\s*,\s*(-?\d+(\.\d+)?)\s*$/); // "lat, lon" works too
  if (ll) return { lat: +ll[1], lon: +ll[3], label: q };
  try {
    // the destination prefers matches near the start (same town), but anything still matches
    const vb = near ? `&viewbox=${near.lon - 0.15},${near.lat + 0.12},${near.lon + 0.15},${near.lat - 0.12}` : '';
    const j = await twice('https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&addressdetails=0' + vb + '&q=' + encodeURIComponent(q), { headers: { 'Accept-Language': 'en' } });
    if (j.length) return { lat: +j[0].lat, lon: +j[0].lon, label: j[0].display_name.split(',').slice(0, 3).join(','), st: stateOf(j[0].display_name) };
  } catch (e) { console.warn('nominatim', e); }
  let p; try { p = await twice('https://photon.komoot.io/api/?limit=1&q=' + encodeURIComponent(q)); } catch (e) { console.warn('photon', e); throw new Error(`The address lookup is busy right now, so "${q}" could not be found yet. Wait a minute, then try again.`); }
  const f = p.features && p.features[0]; if (!f) throw new Error(`Could not find "${q}"`);
  const pr = f.properties; return { lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0], label: [pr.name, pr.street, pr.city, pr.state].filter(Boolean).join(', '), st: stateOf(pr.state) };
}

// ---------- projection (same local equirectangular frame as the shipped map) ----------
function makeProj(lon0, lat0) {
  const KX = Math.cos(lat0 * Math.PI / 180) * 111320, KZ = 110540;
  return { lon0, lat0, P: (lon, lat) => [+((lon - lon0) * KX).toFixed(1), +(-(lat - lat0) * KZ).toFixed(1)], inv: (x, z) => [lon0 + x / KX, lat0 - z / KZ] };
}

// ---------- OSM ----------
async function overpass(b, say) {
  const bb = `${b.s},${b.w},${b.n},${b.e}`;
  const hw = Object.keys(HW).join('|');
  const q = `[out:json][timeout:120][maxsize:536870912];(
way["highway"~"^(${hw})$"](${bb});
way["building"](${bb});
way["natural"="water"](${bb});relation["natural"="water"](${bb});way["waterway"="riverbank"](${bb});way["landuse"="reservoir"](${bb});
nwr["amenity"~"^(fuel|fast_food|restaurant|cafe|pharmacy|library|car_wash)$"](${bb});
nwr["shop"~"^(convenience|supermarket|chemist|gas|car_repair|car_parts|tyres|hardware|doityourself|bicycle|charity|second_hand|variety_store|farm)$"](${bb});
nwr["leisure"="bowling_alley"](${bb});
);out body geom qt;
way["highway"~"^(path|cycleway|bridleway|footway)$"]["footway"!~"sidewalk|crossing"](${bb});out body geom qt;
way["railway"~"^(rail|preserved|light_rail|narrow_gauge|disused|abandoned)$"](${bb});out body geom qt;
relation["route"~"^(hiking|foot|bicycle|mtb|horse)$"](${bb});out body qt;`;
  let err;
  for (let round = 0; round < 4; round++) for (const url of OVERPASS) {
    try {
      say(`Downloading roads and buildings (${new URL(url).host})…`);
      const ac = new AbortController(), to = setTimeout(() => ac.abort(), 150000);
      const r = await fetch(url, { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, signal: ac.signal }).finally(() => clearTimeout(to));
      if (!r.ok) throw new Error('map server busy (' + r.status + ')');
      const reader = r.body.getReader(), chunks = []; let got = 0;
      for (;;) { const { done, value } = await reader.read(); if (done) break; chunks.push(value); got += value.length; say(`Downloading roads and buildings… ${(got / 1048576).toFixed(1)} MB`); }
      const buf = new Uint8Array(got); let o = 0; for (const c of chunks) { buf.set(c, o); o += c.length; }
      const txt = new TextDecoder().decode(buf); if (txt[0] !== '{') throw new Error('map server error'); const j = JSON.parse(txt); if (j.remark && /runtime error|timed out|out of memory/i.test(j.remark)) throw new Error(j.remark);
      return j;
    } catch (e) { err = e; console.warn('overpass', url, e.message || e); }
    if (url === OVERPASS.at(-1) && round < 3) say('The free map servers are busy. Trying again…');
    await sleep(url === OVERPASS.at(-1) ? 4000 * (round + 1) : 1500);
  }
  throw new Error('The map servers did not answer: ' + (err && err.message));
}

// ---------- geometry helpers ----------
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
function area(p) { let s = 0; for (let i = 0, j = p.length - 1; i < p.length; j = i++) s += (p[j][0] + p[i][0]) * (p[j][1] - p[i][1]); return Math.abs(s / 2); }
function centroid(p) { let x = 0, z = 0; for (const q of p) { x += q[0]; z += q[1]; } return [x / p.length, z / p.length]; }
function pip(p, x, z) { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) { const a = p[i], b = p[j]; if ((a[1] > z) !== (b[1] > z) && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; }
function simplify(pts, tol) { // Douglas-Peucker on an open polyline
  if (pts.length < 3) return pts; const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1; const st = [[0, pts.length - 1]];
  while (st.length) {
    const [a, b] = st.pop(); let md = 0, mi = -1; const [x1, z1] = pts[a], [x2, z2] = pts[b], dx = x2 - x1, dz = z2 - z1, L = Math.hypot(dx, dz) || 1e-9;
    for (let i = a + 1; i < b; i++) { const d = Math.abs((pts[i][0] - x1) * dz - (pts[i][1] - z1) * dx) / L; if (d > md) { md = d; mi = i; } }
    if (md > tol) { keep[mi] = 1; st.push([a, mi], [mi, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}
function simpRing(p, tol) { if (p.length > 1 && dist(p[0], p[p.length - 1]) < 0.01) p = p.slice(0, -1); if (p.length < 4) return p; const s = simplify([...p, p[0]], tol); s.pop(); return s.length >= 3 ? s : p; }
function segDist(x, z, a, b) { const dx = b[0] - a[0], dz = b[1] - a[1], L2 = dx * dx + dz * dz || 1; const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / L2)); const px = a[0] + t * dx, pz = a[1] + t * dz; return [Math.hypot(x - px, z - pz), px, pz]; }
function stitch(ways) { // join open member ways into closed rings
  const rings = [], open = ways.map(w => w.slice());
  while (open.length) {
    let r = open.shift();
    for (let guard = 0; guard < 500 && dist(r[0], r[r.length - 1]) > 0.5; guard++) {
      const end = r[r.length - 1]; let k = open.findIndex(w => dist(w[0], end) < 0.5), rev = false;
      if (k < 0) { k = open.findIndex(w => dist(w[w.length - 1], end) < 0.5); rev = true; } if (k < 0) break;
      const w = open.splice(k, 1)[0]; r = r.concat((rev ? w.reverse() : w).slice(1));
    }
    if (r.length >= 4) rings.push(r);
  }
  return rings;
}
function mph(v) { if (!v) return null; const m = String(v).match(/(\d+(\.\d+)?)\s*(mph)?/i); if (!m) return null; return m[3] ? +m[1] : Math.round(+m[1] / 1.609); }

// ---------- elevation (AWS terrarium tiles) ----------
async function terrarium(b, proj, say) {
  const span = Math.max((b.e - b.w) * 111320 * Math.cos(b.s * Math.PI / 180), (b.n - b.s) * 110540), z = span < 6500 ? 15 : 14;
  const tx = lon => (lon + 180) / 360 * 2 ** z, ty = lat => { const r = lat * Math.PI / 180; return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * 2 ** z; };
  const x0 = Math.floor(tx(b.w)), x1 = Math.floor(tx(b.e)), y0 = Math.floor(ty(b.n)), y1 = Math.floor(ty(b.s));
  const W = (x1 - x0 + 1) * 256, H = (y1 - y0 + 1) * 256, hm = new Float32Array(W * H); let done = 0; const total = (x1 - x0 + 1) * (y1 - y0 + 1);
  const cv = document.createElement('canvas'); cv.width = cv.height = 256; const g = cv.getContext('2d', { willReadFrequently: true });
  const jobs = []; for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) jobs.push([x, y]);
  const one = async ([x, y]) => {
    const r = await fetch(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`); if (!r.ok) throw new Error('elevation tile ' + r.status);
    const bm = await createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }); g.drawImage(bm, 0, 0); bm.close && bm.close();
    const d = g.getImageData(0, 0, 256, 256).data, ox = (x - x0) * 256, oy = (y - y0) * 256;
    for (let j = 0; j < 256; j++) for (let i = 0; i < 256; i++) { const k = (j * 256 + i) * 4; hm[(oy + j) * W + ox + i] = d[k] * 256 + d[k + 1] + d[k + 2] / 256 - 32768; }
    say(`Downloading elevation… ${++done}/${total}`);
  };
  for (let i = 0; i < jobs.length; i += 6) await Promise.all(jobs.slice(i, i + 6).map(one));
  // sample (bilinear) at a game point; value in metres
  return (x, zz) => {
    const [lon, lat] = proj.inv(x, zz); let fx = (tx(lon) - x0) * 256 - 0.5, fy = (ty(lat) - y0) * 256 - 0.5;
    fx = Math.max(0, Math.min(W - 1.001, fx)); fy = Math.max(0, Math.min(H - 1.001, fy));
    const i = fx | 0, j = fy | 0, u = fx - i, v = fy - j, o = j * W + i;
    return hm[o] * (1 - u) * (1 - v) + hm[o + 1] * u * (1 - v) + hm[o + W] * (1 - u) * v + hm[o + W + 1] * u * v;
  };
}

// ---------- main ----------
export async function buildLive(fromQ, toQ, say = () => { }) {
  say('Finding your addresses…');
  const A = await geocode(fromQ); await sleep(1100); const B = await geocode(toQ, A); // Nominatim asks for ≤1 request/s
  const lat0 = (A.lat + B.lat) / 2, lon0 = (A.lon + B.lon) / 2, proj = makeProj(lon0, lat0), P = proj.P;
  const pa = P(A.lon, A.lat), pb = P(B.lon, B.lat), gap = dist(pa, pb);
  if (gap > MAX_SPAN) throw new Error(`Those places are ${(gap / 1609).toFixed(1)} miles apart. For now, pick two places within ${(MAX_SPAN / 1609).toFixed(1)} miles of each other.`);
  const M = 900; // margin around both points
  const xs0 = Math.min(pa[0], pb[0]) - M, xs1 = Math.max(pa[0], pb[0]) + M, zs0 = Math.min(pa[1], pb[1]) - M, zs1 = Math.max(pa[1], pb[1]) + M;
  const [w, n] = proj.inv(xs0, zs0), [e, s] = proj.inv(xs1, zs1), bbox = { w, s, e, n };
  const stop = new AbortController(), late = setTimeout(() => stop.abort(), 35000); // real heights are a bonus: without them the town still builds
  const homes = buildingsIn(bbox, undefined, stop.signal).catch(e => { console.warn('no measured heights: ' + e.message); return []; }).finally(() => clearTimeout(late));
  const osm = await overpass(bbox, say);
  say('Building the road network…');
  const els = osm.elements || [];
  const roadWays = [], bldWays = [], waterWays = [], waterRels = [], pois = [];
  for (const el of els) {
    const t = el.tags || {};
    if (el.type === 'way' && t.highway && HW[t.highway] && t.area !== 'yes' && el.geometry) roadWays.push(el);
    else if (el.type === 'way' && t.building && el.geometry) bldWays.push(el);
    if (el.type === 'way' && (t.natural === 'water' || t.waterway === 'riverbank' || t.landuse === 'reservoir') && el.geometry) waterWays.push(el);
    if (el.type === 'relation' && t.natural === 'water') waterRels.push(el);
    if (t.amenity || t.shop || t.leisure === 'bowling_alley') pois.push(el);
  }
  // ---- graph: split ways at shared OSM nodes ----
  const use = new Map(); for (const w of roadWays) w.nodes.forEach((id, i) => use.set(id, (use.get(id) || 0) + (i === 0 || i === w.nodes.length - 1 ? 2 : 1)));
  const nodeIdx = new Map(), nodes = [], edges = [];
  const nid = (id, xy) => { let i = nodeIdx.get(id); if (i === undefined) { i = nodes.length; nodeIdx.set(id, i); nodes.push(xy); } return i; };
  for (const w of roadWays) {
    const t = w.tags, c = HW[t.highway]; let ids = w.nodes.slice(), pts = w.geometry.map(g => P(g.lon, g.lat));
    if (ids.length !== pts.length || ids.length < 2) continue;
    let o = t.oneway === 'yes' || t.oneway === 'true' || t.oneway === '1' || t.junction === 'roundabout' || (c === 'motorway' && t.oneway !== 'no');
    if (t.oneway === '-1') { ids.reverse(); pts.reverse(); o = true; }
    const name = t.name || null, ref = t.ref ? 'Rt ' + t.ref.split(';').map(s => s.replace(/^[A-Z]{2,4}\s*/, '')).join('/') : null, sl = mph(t.maxspeed);
    const br = t.bridge && t.bridge !== 'no', tu = t.tunnel && t.tunnel !== 'no' && t.tunnel !== 'building_passage';
    let s0 = 0;
    for (let i = 1; i < ids.length; i++) {
      if (i < ids.length - 1 && (use.get(ids[i]) || 0) < 2) continue;
      const p = pts.slice(s0, i + 1); const a = nid(ids[s0], p[0]), b = nid(ids[i], p[p.length - 1]); s0 = i;
      if (a === b && p.length < 3) continue;
      let l = 0; for (let k = 1; k < p.length; k++) l += dist(p[k - 1], p[k]);
      const ed = { a, b, c, w: DRIVE[c], n: name, r: ref, s: sl, o, l: +l.toFixed(1), p };
      if (br) ed.br = [[0, 1]]; if (tu) ed.tu = [[0, 1]];
      edges.push(ed);
    }
  }
  if (edges.length < 5) throw new Error('No roads found there. Try a more specific address.');
  // largest connected piece of the network (routing only works there)
  const adj = nodes.map(() => []); edges.forEach(e => { adj[e.a].push(e.b); adj[e.b].push(e.a); });
  const comp = new Int32Array(nodes.length).fill(-1); let best = 0, bestN = 0;
  for (let s0 = 0, c = 0; s0 < nodes.length; s0++) { if (comp[s0] >= 0) continue; const st = [s0]; comp[s0] = c; let k = 0; while (st.length) { const u = st.pop(); k++; for (const v of adj[u]) if (comp[v] < 0) { comp[v] = c; st.push(v); } } if (k > bestN) { bestN = k; best = c; } c++; }
  // segment grid for "nearest road" queries
  const G = 60, segG = new Map(); const gk = (i, j) => i + ',' + j;
  edges.forEach((e, ei) => { if (e.c === 'track') return; for (let k = 1; k < e.p.length; k++) { const [x1, z1] = e.p[k - 1], [x2, z2] = e.p[k]; for (let i = Math.floor(Math.min(x1, x2) / G); i <= Math.floor(Math.max(x1, x2) / G); i++) for (let j = Math.floor(Math.min(z1, z2) / G); j <= Math.floor(Math.max(z1, z2) / G); j++) { const q = gk(i, j); let l = segG.get(q); if (!l) segG.set(q, l = []); l.push(ei, k); } } });
  const nearRoad = (x, z, R = 300) => {
    let bd = 1e9, bp = null; const i0 = Math.floor(x / G), j0 = Math.floor(z / G);
    for (let r = 0; r * G <= R; r++) {
      for (let i = i0 - r; i <= i0 + r; i++) for (let j = j0 - r; j <= j0 + r; j++) {
        if (Math.max(Math.abs(i - i0), Math.abs(j - j0)) !== r) continue; const l = segG.get(gk(i, j)); if (!l) continue;
        for (let q = 0; q < l.length; q += 2) { const e = edges[l[q]], [d, px, pz] = segDist(x, z, e.p[l[q + 1] - 1], e.p[l[q + 1]]); if (d < bd) { bd = d; bp = [px, pz, e]; } }
      }
      if (bp && bd < (r - 1) * G) break;
    }
    return bp ? [bd, ...bp] : null;
  };
  // ---- buildings ----
  say('Placing buildings…');
  const blds = [], bG = new Map(), slope = slopeOf(A.st || B.st), extra = await homes;
  const add = b => { blds.push(b); const q = gk(Math.floor(b.cx / G), Math.floor(b.cz / G)); let l = bG.get(q); if (!l) bG.set(q, l = []); l.push(blds.length - 1); };
  // measured heights: by OpenStreetMap number when the file has it, else the outline under the middle of the building
  const eG = new Map(), byWay = new Map(); for (const e of extra) { e.p = simpRing(e.ll.map(q => P(...q)), 0.6); if (e.p.length < 3) continue; [e.cx, e.cz] = centroid(e.p); e.A = area(e.p); if (e.way) byWay.set(e.way, e); const q = gk(Math.floor(e.cx / G), Math.floor(e.cz / G)); let l = eG.get(q); if (!l) eG.set(q, l = []); l.push(e); }
  const measured = (id, p, c, ar) => { let e = byWay.get(id); if (!e) for (let i = Math.floor(c[0] / G) - 1; i <= Math.floor(c[0] / G) + 1; i++) for (let j = Math.floor(c[1] / G) - 1; j <= Math.floor(c[1] / G) + 1; j++) for (const o of eG.get(gk(i, j)) || []) if (!e && o.A > ar * 0.5 && o.A < ar * 2 && dist([o.cx, o.cz], c) < 6) e = o; if (e) e.used = true; return e; };
  const raw = [];
  for (const wy of bldWays) {
    const t = wy.tags; let p = wy.geometry.map(g => P(g.lon, g.lat)); p = simpRing(p, 0.6); if (p.length < 3) continue;
    const ar = area(p); if (ar < 8) continue; const c = centroid(p), e = measured(wy.id, p, c, ar);
    let h = parseFloat(t.height); if (!(h > 0)) { const lv = parseFloat(t['building:levels']); h = lv > 0 ? lv * 3.2 + (t['roof:shape'] && t['roof:shape'] !== 'flat' ? 1.5 : 0) : NaN; }
    const tag = h > 0, sure = tag && parseFloat(t['building:levels']) > 0; // a height alone is often a bulk import from an aerial scan, trees included; counted floors come from a person
    raw.push({ p, c, t: t.building, h: tag ? h : e?.h || null, src: tag ? 'OpenStreetMap' : e?.src || '', sure });
  }
  // buildings with a courtyard, which OpenStreetMap keeps in another list, and houses it does not have yet (found on satellite photos by Microsoft, Google or Esri)
  const rG = new Map(); for (const b of raw) { const q = gk(Math.floor(b.c[0] / G), Math.floor(b.c[1] / G)); let l = rG.get(q); if (!l) rG.set(q, l = []); l.push(b); }
  for (const e of extra) {
    if (!e.A || e.used || e.osm && e.way || e.A < 20 || e.cx < xs0 || e.cx > xs1 || e.cz < zs0 || e.cz > zs1) continue; let hit = false; const i0 = Math.floor(e.cx / G), j0 = Math.floor(e.cz / G);
    for (let i = i0 - 1; i <= i0 + 1; i++) for (let j = j0 - 1; j <= j0 + 1; j++) for (const b of rG.get(gk(i, j)) || []) hit ||= pip(b.p, e.cx, e.cz) || pip(e.p, ...b.c) || e.p.some(q => pip(b.p, ...q)) || b.p.some(q => pip(e.p, ...q));
    if (hit || e.p.some((q, i) => { const o = e.p[(i + 1) % e.p.length]; return [q, [(q[0] + o[0]) / 2, (q[1] + o[1]) / 2]].some(v => { const m = nearRoad(...v, 30); return m && m[0] < m[3].w / 2 + 0.5; }); })) continue;
    const mid = nearRoad(e.cx, e.cz, 60); if (mid && pip(e.p, mid[1], mid[2])) continue; // never on a road
    raw.push({ p: e.p, c: [e.cx, e.cz], t: 'yes', h: e.h, src: e.src, sure: false });
  }
  cleanHeights(raw);
  const attached = b => { const i0 = Math.floor(b.c[0] / G), j0 = Math.floor(b.c[1] / G); for (let i = i0 - 1; i <= i0 + 1; i++) for (let j = j0 - 1; j <= j0 + 1; j++) for (const o of rG.get(gk(i, j)) || []) if (o !== b && o.A > 45 && dist(o.c, b.c) < 45 && o.p.some(q => b.p.some((v, k) => segDist(q[0], q[1], v, b.p[(k + 1) % b.p.length])[0] < 0.7))) return true; return false; };
  for (const b of raw) {
    const ar = b.A, bt = b.t, small = ['shed', 'garage', 'garages', 'carport', 'greenhouse', 'roof', 'hut', 'cabin', 'barn'].includes(bt), home = ['house', 'detached', 'residential', 'semidetached_house', 'bungalow', 'terrace', 'farm'].includes(bt);
    let resid = home;
    if (bt === 'yes' && ar < 450) { // a plain outline: a house, unless it stands on a main road or is too tall for one
      const m = nearRoad(...b.c, 120), side = !m || ['residential', 'unclassified', 'track'].includes(m[3].c), minor = side || (ar < 300 && ['tertiary', 'secondary', 'service'].includes(m[3].c)), tall = b.h || 0;
      resid = ar < 300 ? tall < 9.5 || (tall < 13.5 && !(m && ['primary', 'trunk'].includes(m[3].c))) : side && tall < 13.5;
      if (!resid && !b.sure && minor && !attached(b)) { resid = true; b.h = Math.min(b.h, 10); } // free-standing, house-sized, on a side street: that height is trees
    }
    const h = b.h || (small || ar < 45 ? 3 : home || (bt === 'yes' && ar < 400) ? 6.5 : 8); let c, d = { h: +Math.min(h, 400).toFixed(1) };
    if (small || ar < 45) c = 'shed'; else if (resid && ar < 450) c = ar < 130 ? 'house_s' : ar < 230 ? 'house_m' : 'house_l'; else c = h < 8 ? 'bld_s' : h < 14 ? 'bld_m' : h < 24 ? 'bld_t' : 'bld_vt';
    if (c === 'shed' || c.startsWith('house')) { const [w, top] = wallOf(b, slope), lim = c === 'shed' ? 3.4 : ar < 130 && !b.sure ? 6.2 : 9; d = { wh: +Math.min(w, lim).toFixed(2), h: +Math.min(top, lim + 4).toFixed(1) }; }
    add({ p: b.p, c, cx: b.c[0], cz: b.c[1], ...d });
  }
  const nearBld = (x, z, R) => { const out = []; for (let i = Math.floor((x - R) / G); i <= Math.floor((x + R) / G); i++) for (let j = Math.floor((z - R) / G); j <= Math.floor((z + R) / G); j++) { const l = bG.get(gk(i, j)); if (l) out.push(...l); } return out; };
  // ---- stores / gas / food (toilets) ----
  const kindOf = t => {
    const nm = (t.name || t.brand || '').toLowerCase();
    if (nm.includes('cvs')) return 'csv';
    if (t.amenity === 'fuel' || t.shop === 'gas') return 'gas';
    if (['convenience', 'supermarket', 'chemist'].includes(t.shop) || t.amenity === 'pharmacy') return 'store';
    const more = SHOPS[t.shop] || SHOPS[t.amenity] || (t.leisure === 'bowling_alley' ? 'fun' : null); if (more) return more;
    if (['fast_food', 'restaurant', 'cafe'].includes(t.amenity)) return 'food';
    return null;
  };
  const parody = (name, k) => {
    for (const [a, b] of Object.entries(PARODY)) if ((name || '').toLowerCase().includes(a.toLowerCase())) return b;
    if (k === 'food') { const n = (name || '').toLowerCase(); if (n.includes('pizza')) return 'Pizza Joint'; if (n.includes('coffee') || n.includes('cafe')) return 'Coffee Spot'; if (n.includes('donut') || n.includes('bakery')) return 'Bakery'; if (n.includes('taco')) return 'Taco Shack'; if (n.includes('burger')) return 'Burger Barn'; return 'Diner'; }
    return GENERIC[k];
  };
  const specials = [], usedB = new Set();
  for (const el of pois) {
    const t = el.tags, k = kindOf(t); if (!k) continue;
    let xy; if (el.type === 'node') xy = P(el.lon, el.lat); else if (el.geometry) xy = centroid(el.geometry.map(g => P(g.lon, g.lat))); else if (el.bounds) xy = P((el.bounds.minlon + el.bounds.maxlon) / 2, (el.bounds.minlat + el.bounds.maxlat) / 2); else continue;
    if (specials.some(s => s.k === k && dist([s.x, s.z], xy) < 15)) continue;
    const s = { k, x: xy[0], z: xy[1], name: parody(t.brand || t.name, k) };
    let bi = -1, bd = 45; for (const i of nearBld(xy[0], xy[1], 60)) { const b = blds[i]; const d = pip(b.p, xy[0], xy[1]) ? 0 : dist([b.cx, b.cz], xy) * 0.7; if (d < bd) { bd = d; bi = i; } }
    if (bi >= 0) { if (usedB.has(bi)) continue; usedB.add(bi); s.bx = +blds[bi].cx.toFixed(1); s.bz = +blds[bi].cz.toFixed(1); }
    // service point: on the road edge in front of the building, so it can always be driven to
    const bx = s.bx ?? s.x, bz = s.bz ?? s.z, nr = nearRoad(bx, bz, 400); if (!nr) continue;
    const [d, px, pz, e] = nr, ux = (bx - px) / (d || 1), uz = (bz - pz) / (d || 1), off = Math.max(0, Math.min(e.w * 1.15 / 2 - 1.2, d - 2));
    let sx = px + ux * off, sz = pz + uz * off; if (nearBld(sx, sz, 40).some(i => pip(blds[i].p, sx, sz))) { sx = px; sz = pz; }
    s.sx = +sx.toFixed(1); s.sz = +sz.toFixed(1); if (bi >= 0) blds[bi].s = specials.length; specials.push(s);
  }
  if (!specials.length) { // nowhere to go? put a roadside porta-potty near the middle
    const mid = [(pa[0] + pb[0]) / 2, (pa[1] + pb[1]) / 2], nr = nearRoad(mid[0], mid[1], 3000);
    if (nr) specials.push({ k: 'food', x: nr[1], z: nr[2], name: 'Porta-Potty', sx: +nr[1].toFixed(1), sz: +nr[2].toFixed(1) });
  }
  // ---- water ----
  const water = [];
  const addWater = (ring, holes, name) => { let p = simpRing(ring.map(g => P(g.lon, g.lat)), 3); if (p.length < 3 || area(p) < 300) return; p = p.map(q => [q[0], q[1]]); p.push(p[0].slice()); water.push({ n: name || null, p, h: holes }); };
  for (const wy of waterWays) addWater(wy.geometry, [], wy.tags.name);
  for (const r of waterRels) {
    const outer = (r.members || []).filter(m => m.role !== 'inner' && m.geometry).map(m => m.geometry.map(g => P(g.lon, g.lat)));
    const inner = (r.members || []).filter(m => m.role === 'inner' && m.geometry).map(m => m.geometry.map(g => P(g.lon, g.lat)));
    const holes = stitch(inner).filter(h => area(h) > 300).map(h => simpRing(h, 3).concat([h[0]]));
    for (const ring of stitch(outer)) { let p = simpRing(ring, 3); if (p.length < 3 || area(p) < 300) continue; p.push(p[0].slice()); water.push({ n: r.tags.name || null, p, h: holes }); }
  }
  // ---- tiles ----
  say('Cutting the map into tiles…');
  const tiles = new Map(), tk = (x, z) => Math.floor(x / TILE) + ',' + Math.floor(z / TILE), T = k => { let t = tiles.get(k); if (!t) tiles.set(k, t = { own: [], b: [], t: [] }); return t; };
  edges.forEach((e, ei) => { T(tk(...e.p[0])).own.push(ei); for (const q of e.p) T(tk(...q)); });
  for (const b of blds) { const d = { p: b.p, c: b.c, h: b.h }; if (b.wh) d.wh = b.wh; if (b.s !== undefined) d.s = b.s; T(tk(b.cx, b.cz)).b.push(d); }
  // trees: random but repeatable, never on roads, buildings or water
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (const [k, t] of tiles) {
    const [tx, tz] = k.split(',').map(Number);
    for (let i = 0; i < 70; i++) {
      const x = (tx + rnd()) * TILE, z = (tz + rnd()) * TILE, nr = nearRoad(x, z, 60); if (nr && nr[0] < 11) continue;
      if (nearBld(x, z, 40).some(j => { const b = blds[j]; return pip(b.p, x, z) || dist([b.cx, b.cz], [x, z]) < 6; })) continue;
      if (water.some(wt => pip(wt.p, x, z))) continue;
      t.t.push([+x.toFixed(1), +z.toFixed(1), +(5 + rnd() * 7).toFixed(1)]);
    }
  }
  const packs = new Map(), index = [];
  for (const [k, t] of tiles) { const [tx, tz] = k.split(',').map(Number); const pk = Math.floor(tx / PACK) + '_' + Math.floor(tz / PACK); let pp = packs.get(pk); if (!pp) packs.set(pk, pp = {}); pp[k] = t; index.push([tx, tz]); }
  // ---- start / destination on the main road network ----
  // start/finish on a real street (not an alley, driveway or parking aisle) when one is within 400 m
  const street = new Uint8Array(nodes.length); edges.forEach(e => { if (e.c !== 'service' && e.c !== 'track') street[e.a] = street[e.b] = 1; });
  const nearestNode = ([x, z]) => { let bi = -1, bd = 1e18; nodes.forEach(([nx, nz], i) => { if (comp[i] !== best) return; const d = (nx - x) ** 2 + (nz - z) ** 2 + (street[i] ? 0 : 160000); if (d < bd) { bd = d; bi = i; } }); return bi; };
  const na = nearestNode(pa), nb = nearestNode(pb);
  const short = s => s.length > 48 ? s.slice(0, 46) + '…' : s;
  const dest = [{ name: short(A.label), node: na, x: nodes[na][0], z: nodes[na][1], st: A.st }, { name: short(B.label), node: nb, x: nodes[nb][0], z: nodes[nb][1], st: B.st }];
  const xsN = nodes.map(q => q[0]), zsN = nodes.map(q => q[1]);
  const meta = { slope, origin: [lon0, lat0], tile: TILE, pack: PACK, nodes, edges, specials, water, tiles: index, dest, live: true,
    bounds: [Math.min(...xsN), Math.min(...zsN), Math.max(...xsN), Math.max(...zsN)] };
  // ---- elevation grids: 20 m everywhere + 5 m regions (same layout the shipped 10 m layer uses) ----
  const em = 1500, ex0 = Math.floor((xs0 - em) / 20) * 20, ez0 = Math.floor((zs0 - em) / 20) * 20;
  const ex1 = xs1 + em, ez1 = zs1 + em, FS = 900, FST = 5, FN = FS / FST + 1;
  const rx = Math.ceil((ex1 - ex0) / FS), rz = Math.ceil((ez1 - ez0) / FS), nx = rx * FS / 20 + 1, nz = rz * FS / 20 + 1;
  const [dw, dn] = proj.inv(ex0, ez0), [de, ds] = proj.inv(ex0 + rx * FS, ez0 + rz * FS);
  const H = await terrarium({ w: dw, n: dn, e: de, s: ds }, proj, say);
  say('Shaping the hills…');
  const a = new Float32Array(nx * nz); for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) a[j * nx + i] = H(ex0 + i * 20, ez0 + j * 20) * 10; // decimetres
  const fine = new Map();
  for (let j = 0; j < rz; j++) for (let i = 0; i < rx; i++) {
    const f = new Float32Array(FN * FN), ox = ex0 + i * FS, oz = ez0 + j * FS;
    for (let v = 0; v < FN; v++) for (let u = 0; u < FN; u++) f[v * FN + u] = H(ox + u * FST, oz + v * FST) * 10;
    fine.set(i + '_' + j, f);
  }
  // 2 m regions from USGS 1 m lidar (S1M), streamed near the car like the shipped East Hampton map; gaps fall back to the terrain tiles
  const memo = new Map();
  const f2 = { size: FS, step: 2, n: FS / 2 + 1, rx, rz, enc: 'cm', live: true, load: (i, j) => { const k = i + '_' + j, p = memo.get(k); if (p) { memo.delete(k); return p; } const q = load2(i, j); memo.set(k, q); q.catch(() => { }); return q; } };
  const load2 = async (i, j) => {
    const ox = ex0 + i * FS, oz = ez0 + j * FS, a2 = await sampleGrid(proj.inv, ox, oz, 2, FS / 2 + 1); if (!a2) throw new Error('no 1 m lidar here');
    for (let v = 0, k = 0; v <= FS / 2; v++) for (let u = 0; u <= FS / 2; u++, k++) if (isNaN(a2[k])) a2[k] = H(ox + u * 2, oz + v * 2) * 100;
    return a2;
  };
  say('Checking for 1 m lidar…');
  let lidar = false; try { const [i, j] = [Math.floor((pa[0] - ex0) / FS), Math.floor((pa[1] - ez0) / FS)]; lidar = !!(await f2.load(i, j)); } catch (e) { console.warn(e); }
  const dem = { x0: ex0, z0: ez0, step: 20, nx, nz, a, fine: { step: FST, size: FS, n: FN, rx, rz }, f2: lidar ? f2 : null,
    source: lidar ? 'USGS 3DEP 1 m lidar (S1M) + AWS Terrain Tiles' : 'AWS Terrain Tiles (terrarium) / USGS 3DEP', regions: fine };
  say('Ready!');
  return { trails: trailsFromOSM(els, P), meta, packs, dem, aer: LiveAerial.make({ meta, packs, proj, start: nodes[na] }), from: A, to: B, lidar };
}

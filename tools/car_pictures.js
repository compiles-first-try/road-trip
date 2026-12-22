// Makes models/cars.webp, the vehicle pictures of the start menu (5 x 2 cells, in the order of CARS in js/main.js).
// Run again after adding or restyling a vehicle: node tools/car_pictures.js [game url] (needs puppeteer-core, Chrome and three from the CDN).
const fs = require('fs'), path = require('path'), p = require('puppeteer-core');
const url = process.argv[2] || 'http://localhost:8123/', local = process.env.CDN_LOCAL; // CDN_LOCAL = json map of url part -> local file, for machines without the CDN
(async () => {
  const b = await p.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'], headless: 'new', protocolTimeout: 300000 });
  const pg = await b.newPage(); await pg.setViewport({ width: 800, height: 450 });
  if (local) {
    const map = JSON.parse(local); await pg.setRequestInterception(true);
    pg.on('request', r => { const u = r.url(), k = Object.keys(map).find(k => u.includes(k)); if (!k) return r.continue(); const f = map[k].endsWith('/') ? map[k] + u.split(k)[1] : map[k]; r.respond({ status: 200, contentType: 'application/javascript', headers: { 'Access-Control-Allow-Origin': '*' }, body: fs.readFileSync(f) }); });
  }
  await pg.goto(url + '?look=simple&shadows=off', { waitUntil: 'domcontentloaded' });
  await pg.waitForFunction(() => window.__rr, { polling: 500, timeout: 120000 });
  const data = await pg.evaluate(async () => {
    const T = await import('three'), W = 400, H = 225, out = document.createElement('canvas'); out.width = W * 5; out.height = H * 2; const g = out.getContext('2d');
    const r = new T.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true }); r.setSize(W * 2, H * 2, false);
    const cam = new T.PerspectiveCamera(24, W / H, 0.1, 200), dir = new T.Vector3(0.95, 0.42, 1).normalize();
    Object.keys(__rr.CARS).forEach((k, i) => {
      __rr.borrow(k); const s = new T.Scene(), m = __rr.P.mesh.clone(); m.position.set(0, 0, 0); m.rotation.set(0, 0, 0); s.add(m);
      s.add(new T.HemisphereLight(0xffffff, 0x8a93a0, 2.2)); const sun = new T.DirectionalLight(0xffffff, 2.6); sun.position.set(3, 6, 5); s.add(sun);
      const box = new T.Box3().setFromObject(m), c = box.getCenter(new T.Vector3()); let d = 4; cam.position.copy(c).addScaledVector(dir, d); cam.lookAt(c);
      const fits = () => { cam.updateMatrixWorld(); for (let n = 0; n < 8; n++) { const v = new T.Vector3(n & 1 ? box.max.x : box.min.x, n & 2 ? box.max.y : box.min.y, n & 4 ? box.max.z : box.min.z).project(cam); if (Math.abs(v.x) > 0.96 || Math.abs(v.y) > 0.94) return false; } return true; };
      while (!fits() && d < 80) { d *= 1.04; cam.position.copy(c).addScaledVector(dir, d); }
      r.render(s, cam); g.drawImage(r.domElement, i % 5 * W, Math.floor(i / 5) * H, W, H);
    });
    return out.toDataURL('image/webp', 0.85);
  });
  fs.writeFileSync(path.join(__dirname, '../models/cars.webp'), Buffer.from(data.split(',')[1], 'base64')); await b.close();
})();

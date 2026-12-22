// The paint shop: try colours, patterns and parts on a turning car, pay once for everything you kept.
import * as THREE from 'three';
import { COLORS, FINISH, PATTERN, PARTS, lookOf, bill, plain } from './mods.js';

const css = v => '#' + v.toString(16).padStart(6, '0');
export class PaintShop {
  // api: { renderer, build(look) -> car mesh, open(html, bind), money(), pay(sum), save(look), done(), sfx(name), esc }
  constructor(api) {
    this.api = api; this.on = false; this.scene = new THREE.Scene(); this.cam = new THREE.PerspectiveCamera(26, 1.7, 0.1, 60); this.scene.background = new THREE.Color(0x3a4757);
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x77808c, 2.0)); const s = new THREE.DirectionalLight(0xffffff, 2.6); s.position.set(4, 7, 5); this.scene.add(s);
    const f = new THREE.Mesh(new THREE.CircleGeometry(9, 48), new THREE.MeshLambertMaterial({ color: 0x55616e })); f.rotation.x = -Math.PI / 2; this.scene.add(f);
  }
  start(profile, key, name) { this.saved = lookOf(profile, key); this.look = structuredClone(this.saved); this.key = key; this.name = name; this.tab = 'paint'; this.a = 0.7; this.held = false; this.on = true; this.refresh(); this.draw(); }
  stop() { this.on = false; if (this.mesh) { this.scene.remove(this.mesh); this.mesh = null; } this.api.done(); }
  refresh() { if (this.mesh) this.scene.remove(this.mesh); this.mesh = this.api.build(this.key, this.look); this.scene.add(this.mesh); const b = new THREE.Box3().setFromObject(this.mesh); this.mid = (b.max.y + b.min.y) / 2; this.r = Math.max(2.2, Math.hypot(b.max.z - b.min.z, b.max.x - b.min.x, b.max.y - b.min.y) / 2); }
  html() {
    const l = this.look, e = this.api.esc, B = bill(this.saved, l), same = JSON.stringify(l) === JSON.stringify(this.saved), money = this.api.money(), sw = (at, cur) => `<div class="sw" role="group">${COLORS.map(([n, c]) => `<button data-${at}="${c}" aria-label="${e(n)}" title="${e(n)}" aria-pressed="${cur === c}" style="background:${css(c)}"></button>`).join('')}</div>`;
    const chips = (at, set, cur) => `<div class="chips" role="group">${Object.entries(set).map(([k, [n, c]]) => `<button data-${at}="${k}" aria-pressed="${cur === k}">${e(n)}${c && this.saved[at] !== k ? ` <small>$${c}</small>` : ''}</button>`).join('')}</div>`;
    let h = '';
    if (this.tab === 'paint') h = `<b class="lab">Color <small>$15</small></b>${sw('color', l.color)}<b class="lab">Finish</b>${chips('finish', FINISH, l.finish)}`;
    else if (this.tab === 'pattern') h = `${chips('pattern', PATTERN, l.pattern)}<b class="lab">Second color</b>${sw('color2', l.color2)}`;
    else h = `<div class="shop">${Object.entries(PARTS).filter(([, p]) => p.on.includes(this.key)).map(([k, p]) => { const on = l.on.includes(k), own = this.saved.own.includes(k); return `<button class="part" data-part="${k}" aria-pressed="${on}"><i>${p.icon}</i><span><b>${e(p.name)}</b><small>${e(p.desc)}</small></span><em>${on ? own ? '✓ On' : 'Trying · $' + p.price : own ? 'Yours' : '$' + p.price}</em></button>`; }).join('')}</div>`;
    return `<div class="ps"><div class="view"><canvas id="pscv"></canvas><div class="pn">${e(this.name)}</div></div><div class="opts"><div class="tabs" role="tablist">${[['paint', '🎨 Paint'], ['pattern', '🏁 Pattern'], ['parts', '🔧 Parts']].filter(([k]) => k !== 'pattern' || this.key !== 'ebike').map(([k, n]) => `<button role="tab" data-tab="${k}" aria-selected="${this.tab === k}">${n}</button>`).join('')}</div><div class="body">${h}</div>
      <div class="pay"><button data-a="buy" ${same || B.sum > money ? 'disabled' : ''}>${same ? 'Tap to try things on' : B.sum > money ? `Costs $${B.sum}, you have $${money}` : B.sum ? `Buy it · $${B.sum}` : 'Keep this look'}</button>${same ? '' : '<button class="alt" data-a="undo">Undo all</button>'}<button class="alt" data-a="back">${same ? 'Done' : 'Leave'}</button><small>You have $${money}${B.list.length > 1 ? ' · ' + B.list.map(x => `${e(x[0])} $${x[1]}`).join(' + ') : ''}</small></div></div></div>`;
  }
  draw() {
    const card = document.getElementById('modalcard'), y = card.querySelector('.body')?.scrollTop || 0, was = document.activeElement?.dataset ? Object.entries(document.activeElement.dataset)[0] : null;
    this.api.open(this.html(), () => {
      card.classList.add('wide'); card.onclick = e => this.click(e); const v = card.querySelector('.view');
      v.onpointerdown = e => { this.held = true; this.x = e.clientX; v.setPointerCapture(e.pointerId); }; v.onpointermove = e => { if (this.held) { this.a += (e.clientX - this.x) * 0.012; this.x = e.clientX; } }; v.onpointerup = v.onpointercancel = () => { this.held = false; };
    });
    const b = card.querySelector('.body'); if (b) b.scrollTop = y; if (was) card.querySelector(`[data-${was[0]}="${was[1]}"]`)?.focus({ preventScroll: true });
  }
  click(e) {
    const b = e.target.closest('button'); if (!b) return; const d = b.dataset, l = this.look, had = JSON.stringify(l);
    if (d.tab) { this.tab = d.tab; this.draw(); const y = document.querySelector('#modalcard .body'); if (y) y.scrollTop = 0; return; }
    if (d.color) l.color = +d.color; if (d.finish) l.finish = d.finish; if (d.pattern) l.pattern = d.pattern; if (d.color2) { l.color2 = +d.color2; if (l.pattern === 'none' && !l.on.includes('glow')) l.pattern = 'stripes'; }
    if (d.part) { const k = d.part; if (l.on.includes(k)) l.on = l.on.filter(x => x !== k); else l.on.push(k); this.a = { spoiler: 3.6, bar: 0.4, rack: 1.2 }[k] ?? this.a; }
    if (d.a === 'undo') this.look = structuredClone(this.saved);
    if (d.a === 'buy') { const B = bill(this.saved, l); if (B.sum > this.api.money()) return; l.own = [...new Set([...l.own, ...l.on])]; this.api.pay(B.sum); this.api.save(this.key, plain(l) && !l.own.length ? null : structuredClone(l)); this.saved = structuredClone(l); this.api.sfx('ding'); }
    if (d.a === 'back') return this.stop();
    if (JSON.stringify(this.look) !== had) this.refresh(); this.draw();
  }
  // drawn with the game's own renderer into a corner of its picture, then copied to the panel
  render(dt) {
    const cv = document.getElementById('pscv'); if (!cv || !this.mesh) return; const R = this.api.renderer, pr = R.getPixelRatio(), box = cv.parentElement.getBoundingClientRect(), W = Math.min(box.width, innerWidth), H = Math.min(box.height, innerHeight); if (W < 20 || H < 20) return;
    if (!this.held) this.a += dt * 0.35; const as = W / H; this.cam.aspect = as; const f = Math.tan(13 * Math.PI / 180), d = this.r * 0.66 / Math.min(f, f * as * 0.62) + this.r * 0.25; this.cam.position.set(Math.sin(this.a) * d, this.mid + d * 0.27, Math.cos(this.a) * d); this.cam.lookAt(0, this.mid, 0); this.cam.updateProjectionMatrix();
    const px = Math.floor(W * pr), py = Math.floor(H * pr); if (cv.width !== px || cv.height !== py) { cv.width = px; cv.height = py; }
    R.setScissorTest(true); R.setViewport(0, 0, W, H); R.setScissor(0, 0, W, H); R.render(this.scene, this.cam); const el = R.domElement; cv.getContext('2d').drawImage(el, 0, el.height - py, px, py, 0, 0, px, py);
    R.setScissorTest(false); R.setViewport(0, 0, el.width / pr, el.height / pr);
  }
}

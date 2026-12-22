// Encounters: road-rage fistfights and (rare) shootouts. A 2D comic overlay mini-game.
// Fight:    J = punch, K (hold) = block. Block when he winds up (big "!"), then punish.
// Shootout: J = shoot (only hits while he's peeking), K (hold) = duck behind the minivan.
const $ = id => document.getElementById(id);

export class Encounter {
  constructor(game) {
    this.game = game; this.active = false;
    this.cv = $('fightcv'); this.g = this.cv.getContext('2d');
    this.keys = {};
    addEventListener('keydown', e => { if (!this.active) return; const k = e.key.toLowerCase(); if (this.keys[k]) return; this.keys[k] = true; this.press(k); });
    addEventListener('keyup', e => { this.keys[e.key.toLowerCase()] = false; });
    for (const b of document.querySelectorAll('#fight [data-f]')) {
      const k = b.dataset.f;
      b.addEventListener('pointerdown', e => { e.preventDefault(); this.keys[k] = true; this.press(k); });
      for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) b.addEventListener(ev, () => { this.keys[k] = false; });
    }
  }
  // opts.poop: Dad already had his Code Brown. He can gross the other driver out (L), and once the guy is scared enough
  // he works out why you were driving like a maniac and backs off ("understood").
  start(type, enemy, onEnd, opts = {}) {
    Object.assign(this, { active: true, type, enemy, onEnd, t: 0, poop: !!opts.poop && type === 'fight', fear: 0, stinkT: 0, stinkCool: 0, gagT: 0, phase: 'intro', introT: 2.2, me: 100, him: type === 'gun' ? 100 : 80 + Math.random() * 40,
      eState: 'idle', eT: 1.2, myCool: 0, myAnim: 0, hisAnim: 0, flash: 0, hitText: [], combo: 0, comboT: 0, ammo: 6, reloadT: 0, laser: 0, msg: '' });
    this.him0 = this.him;
    $('fight').style.display = 'flex';
    $('fighttitle').textContent = type === 'gun' ? 'SHOOTOUT!' : 'ROAD RAGE BRAWL!';
    $('fighthelp').innerHTML = type === 'gun'
      ? '<kbd>J</kbd> Shoot when he pops up · <kbd>K</kbd> Hold to duck when you see the red laser'
      : this.poop ? '<kbd>J</kbd> Punch · <kbd>K</kbd> Block · <kbd>L</kbd> 💩 Stink bomb: scare him until he backs off'
      : '<kbd>J</kbd> Punch · <kbd>K</kbd> Hold to block when he winds up (big !)';
    $('stinkBtn').hidden = !this.poop;
    $('fightescape').style.display = 'block';
  }
  press(k) {
    if (!this.active) return;
    if (this.phase === 'intro' && (k === 'w' || k === 'arrowup')) return this.end('escape');
    if (this.phase === 'intro' && (k === 'j' || k === 'k' || (k === 'l' && this.poop))) { this.phase = 'fight'; $('fightescape').style.display = 'none'; }
    if (this.phase !== 'fight') return;
    if (k === 'j') this.attack();
    if (k === 'l' && this.poop) this.stink();
  }
  stink() {
    if (this.stinkCool > 0) return;
    this.stinkCool = 1.1; this.stinkT = 1.0; this.myAnim = 0.2; this.game.sfx('splat');
    this.fear += 30 + Math.random() * 12; this.him -= 4; this.eState = 'gag'; this.eT = 1.3; this.gagT = 1.3;
    this.pop(['STINK BOMB!', 'SMELL THAT?!', 'EAU DE DAD!', 'CODE BROWN!'][Math.floor(Math.random() * 4)], '#c98a3c', 300);
    this.pop(['*gag*', 'UGH!', 'MY EYES!', 'NOPE NOPE'][Math.floor(Math.random() * 4)], '#9dff6a', 560);
    if (this.fear >= 100) { this.fear = 100; this.phase = 'over'; this.overT = 4.2; this.result = 'understood'; this.game.sfx('ding'); }
  }
  attack() {
    if (this.myCool > 0 || this.keys['k']) return;
    if (this.type === 'gun') {
      if (this.ammo <= 0) { this.pop('Reload! Duck (K)', '#ffd34d', 200); return; }
      this.ammo--; this.myCool = 0.28; this.myAnim = 0.15; this.game.sfx('shot');
      if (this.eState === 'peek' || this.eState === 'aim') { const d = 18 + Math.random() * 10; this.him -= d; this.hisAnim = 0.3; this.eState = 'hide'; this.eT = 1 + Math.random(); this.pop('HIT!', '#fff', 600); }
      else this.pop('miss', '#aaa', 600);
      return;
    }
    this.myCool = 0.38; this.myAnim = 0.18; this.game.sfx('punch');
    this.combo = this.comboT > 0 ? this.combo + 1 : 1; this.comboT = 0.8;
    let dmg = 8 + Math.random() * 6;
    if (this.eState === 'stunned') dmg *= 2;
    if (this.combo >= 3) { dmg *= 1.4; this.combo = 0; this.pop('UPPERCUT!', '#ffd34d', 560); }
    if (this.eState === 'guard') { dmg *= 0.2; this.pop('blocked', '#aaa', 560); }
    else this.pop(['POW!', 'BAM!', 'WHAP!', 'OOF!'][Math.floor(Math.random() * 4)], '#fff', 560);
    if (this.poop) this.fear += 4;
    this.him -= dmg; this.hisAnim = 0.25; if (this.eState === 'windup' && Math.random() < 0.3) { this.eState = 'idle'; this.eT = 0.6; }
  }
  pop(text, color, x) { this.hitText.push({ text, color, x, y: 150, t: 0 }); }
  update(dt) {
    if (!this.active) return;
    this.t += dt; this.myCool -= dt; this.stinkCool -= dt; this.stinkT -= dt; this.gagT -= dt; this.myAnim -= dt; this.hisAnim -= dt; this.comboT -= dt; this.flash -= dt;
    for (const h of this.hitText) { h.t += dt; h.y -= 40 * dt; } this.hitText = this.hitText.filter(h => h.t < 0.9);
    if (this.phase === 'intro') { this.introT -= dt; if (this.introT <= 0) { this.phase = 'fight'; $('fightescape').style.display = 'none'; } this.draw(); return; }
    if (this.phase === 'over') { this.overT -= dt; if (this.overT <= 0) this.end(this.result); this.draw(); return; }
    const blocking = !!this.keys['k'];
    this.eT -= dt;
    if (this.type === 'fight') {
      if (this.eT <= 0) {
        if (this.eState === 'gag') { this.eState = 'idle'; this.eT = 0.5; }
        else if (this.eState === 'idle' || this.eState === 'guard' || this.eState === 'stunned') { this.eState = Math.random() < 0.25 ? 'guard' : 'windup'; this.eT = this.eState === 'guard' ? 0.8 : 0.55 + Math.random() * 0.25; }
        else if (this.eState === 'windup') {
          this.hisAnim = 0; this.eState = 'strike'; this.eT = 0.25;
          if (blocking) { this.eState = 'stunned'; this.eT = 0.9; this.pop('BLOCKED! Hit him now!', '#7dff9b', 200); this.game.sfx('block'); }
          else { const d = (10 + Math.random() * 8) * (this.poop ? 0.5 : 1); this.me -= d; if (this.poop) this.pop('(he barely touches you)', '#ddd', 400); this.flash = 0.25; this.myAnim = -0.3; this.pop('OUCH!', '#ff5a3c', 200); this.game.sfx('punch'); if (Math.random() < .25) this.game.kidSay('fight'); }
        } else { this.eState = 'idle'; this.eT = 0.7 + Math.random() * 0.9; }
      }
    } else {
      if (blocking && this.ammo < 6) { this.reloadT += dt; if (this.reloadT > 1.1) { this.ammo = 6; this.reloadT = 0; this.pop('Reloaded', '#7dff9b', 200); } } else this.reloadT = 0;
      if (this.eT <= 0) {
        if (this.eState === 'idle' || this.eState === 'hide') { this.eState = 'peek'; this.eT = 0.35; }
        else if (this.eState === 'peek') { this.eState = 'aim'; this.eT = 0.6 + Math.random() * 0.4; }
        else if (this.eState === 'aim') {
          this.game.sfx('shot');
          if (blocking) this.pop('ducked!', '#7dff9b', 200);
          else { const d = 16 + Math.random() * 8; this.me -= d; this.flash = 0.25; this.pop('HIT!', '#ff5a3c', 200); }
          this.eState = 'hide'; this.eT = 0.8 + Math.random() * 1.4;
        }
      }
    }
    if (this.him <= 0 || this.me <= 0) { this.phase = 'over'; this.overT = 1.6; this.result = this.him <= 0 ? 'win' : 'lose'; this.game.sfx(this.result === 'win' ? 'ding' : 'crash'); }
    this.draw();
  }
  end(result) {
    this.active = false; $('fight').style.display = 'none'; this.keys = {};
    this.onEnd && this.onEnd(result);
  }
  // ---------- drawing ----------
  draw() {
    const g = this.g, W = 800, H = 420, blocking = !!this.keys['k'];
    g.clearRect(0, 0, W, H);
    // backdrop: sky, trees, road
    const sky = g.createLinearGradient(0, 0, 0, 260); sky.addColorStop(0, '#8ec5ea'); sky.addColorStop(1, '#d9eef8'); g.fillStyle = sky; g.fillRect(0, 0, W, 260);
    g.fillStyle = '#4f7f42'; for (let i = 0; i < 9; i++) { g.beginPath(); g.moveTo(i * 100 - 10, 260); g.lineTo(i * 100 + 40, 150 + (i % 3) * 20); g.lineTo(i * 100 + 90, 260); g.fill(); }
    g.fillStyle = '#44474d'; g.fillRect(0, 260, W, 160); g.fillStyle = '#f2c230'; for (let x = 0; x < W; x += 80) g.fillRect(x, 335, 44, 6);
    if (this.type === 'gun') { this.drawCar(g, 60, 250, '#3d6fa8'); this.drawCar(g, 520, 250, '#d01818'); }
    else { this.drawCar(g, -120, 225, '#3d6fa8', 0.7); this.drawCar(g, 650, 225, '#d01818', 0.7); }
    // fighters
    const meX = this.type === 'gun' ? 230 : 300, himX = (this.type === 'gun' ? 600 : 500) + (this.poop ? this.fear * 0.9 + (this.gagT > 0 ? 18 : 0) : 0); // a grossed-out guy keeps backing away
    const meDuck = this.type === 'gun' && blocking, himDuck = this.type === 'gun' && (this.eState === 'hide' || this.eState === 'idle');
    this.drawGuy(g, meX, meDuck ? 330 : 300, 1, '#2e7bd6', '#f1c27d', { punch: this.myAnim > 0, block: blocking && this.type === 'fight', hurt: this.flash > 0, gun: this.type === 'gun', hide: meDuck });
    if (this.poop) { // Dad is covered in it
      g.fillStyle = '#6b4220';
      for (const [dx, dy, r] of [[-14, 52, 9], [12, 60, 11], [-18, 75, 7], [16, 84, 8], [-4, 38, 8], [20, 30, 6], [-22, 20, 5], [6, 95, 7]]) { g.beginPath(); g.ellipse(meX + dx, 300 + dy, r * 1.2, r, 0.4, 0, 7); g.fill(); }
      g.fillStyle = '#8a5a2b'; for (const [dx, dy] of [[-10, 345], [14, 352], [2, 362]]) { g.beginPath(); g.arc(meX + dx, dy + ((this.t * 30 + dx * 3) % 40), 3, 0, 7); g.fill(); } // drips
    }
    const wind = this.eState === 'windup', aim = this.eState === 'aim';
    this.drawGuy(g, himX, himDuck ? 340 : 300, -1, '#c0392b', '#e0ac69', { punch: this.eState === 'strike', block: this.eState === 'guard', hurt: this.hisAnim > 0, angry: true, wind, gun: this.type === 'gun', hide: himDuck });
    if (this.type === 'gun') { // cover: car hoods in front
      g.fillStyle = '#3d6fa8'; g.fillRect(150, 300, 170, 70); g.fillStyle = '#d01818'; g.fillRect(520, 300, 170, 70);
      if (aim) { g.strokeStyle = `rgba(255,0,0,${0.5 + 0.5 * Math.sin(this.t * 30)})`; g.lineWidth = 3; g.beginPath(); g.moveTo(himX - 40, 250); g.lineTo(meX + 10, 245); g.stroke(); }
    }
    if (wind || aim) { g.fillStyle = '#ffd34d'; g.font = '400 64px Bungee, Arial'; g.textAlign = 'center'; g.fillText('!', himX, 150); }
    // HP bars
    const bar = (x, v, max, label, col) => { g.fillStyle = 'rgba(0,0,0,.6)'; g.fillRect(x, 16, 330, 34); g.fillStyle = col; g.fillRect(x + 4, 20, 322 * Math.max(0, v) / max, 26); g.fillStyle = '#fff'; g.font = '900 18px Nunito, Arial'; g.textAlign = 'left'; g.fillText(label, x + 10, 40); };
    bar(20, this.me, 100, 'YOU (Dad)', '#39d07a'); bar(450, this.him, this.him0, 'The ' + this.enemy, '#ff5a3c');
    if (this.poop) {
      g.fillStyle = 'rgba(0,0,0,.6)'; g.fillRect(450, 54, 330, 26); g.fillStyle = '#9a5b22'; g.fillRect(454, 58, 322 * this.fear / 100, 18);
      g.fillStyle = '#fff'; g.font = '900 15px Nunito, Arial'; g.textAlign = 'left'; g.fillText('Grossed out 💩 ' + Math.round(this.fear) + '%', 462, 73);
      // stink lines rising off Dad (bigger after a stink bomb), drifting toward him
      const big = Math.max(0, this.stinkT); g.strokeStyle = `rgba(120,190,60,${0.45 + big * 0.4})`; g.lineWidth = 4 + big * 4;
      for (let i = 0; i < 5 + big * 6; i++) {
        const ox = meX - 30 + i * 14, ph = this.t * 3 + i; g.beginPath();
        for (let k = 0; k <= 12; k++) { const yy = 240 - k * 9 - ((this.t * 40 + i * 13) % 30), xx = ox + Math.sin(ph + k * 0.7) * 7 + big * k * 12; k ? g.lineTo(xx, yy) : g.moveTo(xx, yy); }
        g.stroke();
      }
      if (this.gagT > 0) { g.fillStyle = '#9dff6a'; g.font = '400 26px Bungee, Arial'; g.textAlign = 'center'; g.fillText('🤢', himX + 30, 205); }
    }
    if (this.type === 'gun') { g.fillStyle = '#fff'; g.font = '900 18px Nunito'; g.textAlign = 'left'; g.fillText('Ammo: ' + '●'.repeat(this.ammo) + '○'.repeat(6 - this.ammo), 24, 76); }
    for (const h of this.hitText) { g.globalAlpha = 1 - h.t / 0.9; g.fillStyle = h.color; g.font = '400 34px Bungee, Arial'; g.textAlign = 'center'; g.fillText(h.text, h.x, h.y); g.globalAlpha = 1; }
    if (this.phase === 'intro') { g.fillStyle = 'rgba(0,0,0,.55)'; g.fillRect(0, 150, W, 110); g.fillStyle = '#fff'; g.font = '400 30px Bungee, Arial'; g.textAlign = 'center'; g.fillText(this.type === 'gun' ? 'HE HAS A GUN!' : this.poop ? 'HE GETS OUT… THEN SNIFFS. UH OH.' : "HE'S GETTING OUT OF HIS CAR!", W / 2, 200); g.font = '900 20px Nunito'; g.fillText(this.poop ? (document.body.classList.contains('touch') ? 'Tap 💩 STINK BOMB to gross him out · or PUNCH' : 'Press L to stink-bomb him · J to punch · W to escape') : document.body.classList.contains('touch') ? 'Tap PUNCH to fight · or Floor it! to escape' : 'Press J to fight · W to floor it and escape', W / 2, 236); }
    if (this.phase === 'over' && this.result === 'understood') {
      g.fillStyle = 'rgba(0,0,0,.7)'; g.fillRect(0, 120, W, 170); g.fillStyle = '#ffd34d'; g.font = '400 30px Bungee, Arial'; g.textAlign = 'center';
      g.fillText('HE BACKS OFF…', W / 2, 165); g.fillStyle = '#fff'; g.font = '900 21px Nunito, Arial';
      g.fillText('"Wait… you were driving like that because you had to POOP?"', W / 2, 205);
      g.fillText('"Oh man. Been there, buddy. Go home and shower. Sorry I yelled."', W / 2, 240);
    } else if (this.phase === 'over') { g.fillStyle = 'rgba(0,0,0,.6)'; g.fillRect(0, 150, W, 100); g.fillStyle = this.result === 'win' ? '#7dff9b' : '#ff5a3c'; g.font = '400 44px Bungee, Arial'; g.textAlign = 'center'; g.fillText(this.result === 'win' ? 'K.O.!' : 'YOU GOT WRECKED', W / 2, 215); }
    if (this.flash > 0) { g.fillStyle = 'rgba(255,0,0,.25)'; g.fillRect(0, 0, W, H); }
  }
  drawCar(g, x, y, col, s = 1) {
    g.save(); g.translate(x, y); g.scale(s, s);
    g.fillStyle = col; g.fillRect(0, 20, 240, 60); g.fillRect(40, -10, 150, 40); g.fillStyle = '#9fc3dc'; g.fillRect(55, -2, 55, 26); g.fillRect(120, -2, 55, 26);
    g.fillStyle = '#111'; for (const wx of [45, 190]) { g.beginPath(); g.arc(wx, 82, 22, 0, 7); g.fill(); }
    g.restore();
  }
  drawGuy(g, x, y, dir, shirt, skin, o) {
    g.save(); g.translate(x, y); g.scale(dir, 1);
    const bob = Math.sin(this.t * 8) * 3;
    if (o.hurt) g.translate(-8, 0);
    if (!o.hide) { g.strokeStyle = '#2b2b2b'; g.lineWidth = 14; g.lineCap = 'round'; g.beginPath(); g.moveTo(-12, 40); g.lineTo(-16, 95); g.moveTo(12, 40); g.lineTo(16, 95); g.stroke(); }
    g.fillStyle = shirt; roundRect(g, -30, -40 + bob, 60, 84, 16); g.fill();
    // arms
    g.strokeStyle = skin; g.lineWidth = 13; g.lineCap = 'round'; g.beginPath();
    if (o.gun) { g.moveTo(10, -20 + bob); g.lineTo(55, -30 + bob); g.stroke(); g.fillStyle = '#222'; g.fillRect(50, -38 + bob, 30, 12); }
    else if (o.block) { g.moveTo(12, -25 + bob); g.lineTo(26, -60 + bob); g.moveTo(-12, -25 + bob); g.lineTo(18, -64 + bob); g.stroke(); }
    else if (o.punch) { g.moveTo(14, -22 + bob); g.lineTo(95, -38 + bob); g.moveTo(-12, -22 + bob); g.lineTo(14, -5 + bob); g.stroke(); g.fillStyle = skin; g.beginPath(); g.arc(98, -38 + bob, 13, 0, 7); g.fill(); }
    else if (o.wind) { g.moveTo(-10, -22 + bob); g.lineTo(-45, -55 + bob); g.moveTo(12, -22 + bob); g.lineTo(36, -2 + bob); g.stroke(); }
    else { g.moveTo(14, -22 + bob); g.lineTo(40, -18 + bob); g.moveTo(-12, -22 + bob); g.lineTo(22, -8 + bob); g.stroke(); g.fillStyle = skin; g.beginPath(); g.arc(42, -18 + bob, 11, 0, 7); g.fill(); }
    // head
    g.fillStyle = skin; g.beginPath(); g.arc(0, -66 + bob, 26, 0, 7); g.fill();
    g.fillStyle = '#111'; g.beginPath(); g.arc(10, -70 + bob, 3.5, 0, 7); g.fill();
    g.strokeStyle = '#111'; g.lineWidth = 3; g.beginPath();
    if (o.angry) { g.moveTo(2, -82 + bob); g.lineTo(20, -76 + bob); } else { g.moveTo(3, -80 + bob); g.lineTo(18, -80 + bob); }
    g.moveTo(6, -54 + bob); g.lineTo(20, o.angry ? -56 + bob : -52 + bob); g.stroke();
    if (o.hurt) { g.fillStyle = '#ffd34d'; for (let i = 0; i < 3; i++) { const a = this.t * 6 + i * 2.1; g.beginPath(); g.arc(Math.cos(a) * 30, -100 + Math.sin(a) * 8, 5, 0, 7); g.fill(); } }
    g.restore();
  }
}
function roundRect(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }

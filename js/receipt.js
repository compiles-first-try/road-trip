// The trip receipt: counts what happened, once each, for this trip and for life, and prints it as a paper receipt.
const MILE = 1609.344;
const KEYS = ['meters', 'pressM', 'stops', 'toilets', 'repairs', 'crashes', 'tows', 'wins', 'losses', 'lavaWon', 'lavaLost', 'lavaSec', 'close', 'oops', 'trips', 'finished'];
const STATES = 'Alabama,Alaska,Arizona,Arkansas,California,Colorado,Connecticut,Delaware,Florida,Georgia,Hawaii,Idaho,Illinois,Indiana,Iowa,Kansas,Kentucky,Louisiana,Maine,Maryland,Massachusetts,Michigan,Minnesota,Mississippi,Missouri,Montana,Nebraska,Nevada,New Hampshire,New Jersey,New Mexico,New York,North Carolina,North Dakota,Ohio,Oklahoma,Oregon,Pennsylvania,Rhode Island,South Carolina,South Dakota,Tennessee,Texas,Utah,Vermont,Virginia,Washington,West Virginia,Wisconsin,Wyoming,District of Columbia'.split(',');
// "19th Street, Lubbock, Lubbock County, Texas, 79401, United States" -> "Texas" (read from the end: New York, New York is fine too)
export const stateOf = address => String(address || '').split(',').map(s => s.trim()).reverse().find(s => STATES.includes(s)) || '';
const zero = () => Object.fromEntries(KEYS.map(k => [k, 0]));
const num = v => Number.isFinite(v) && v > 0 ? v : 0;
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const miles = m => m / MILE < 99.95 ? (m / MILE).toFixed(1) : Math.round(m / MILE).toLocaleString('en-US');
const place = s => String(s).replace(/\s*\(.*?\)/g, ''); // "Grandma's in Cobalt (Rt 66 West)" -> "Grandma's in Cobalt"

export class Tally {
  constructor(profile) { this.profile = profile; this.reset(); } // profile: a function, because the saved profile can be swapped while the game runs
  reset() { this.n = zero(); this.states = []; this.cool = 0; this.shop = null; this.x = null; }
  // lifetime totals; saves from before this version have none, or only some of them
  get life() { const p = this.profile(), l = p.life && typeof p.life === 'object' ? p.life : (p.life = {}); for (const k of KEYS) l[k] = num(l[k]); if (!Array.isArray(l.states)) l.states = []; return l; }
  add(k, v = 1) { this.n[k] += v; this.life[k] += v; }
  state(s) { if (!s) return; if (!this.states.includes(s)) this.states.push(s); const l = this.life; if (!l.states.includes(s)) l.states.push(s); }
  // called every frame with where the car is and how fast it moves: a jump bigger than the speed allows is a tow, a reset or a new trip, not driving
  drive(dt, x, z, speed, pressure) {
    this.cool -= dt; const px = this.x, pz = this.z; this.x = x; this.z = z; if (px === null || speed < 0.4) return;
    const d = Math.hypot(x - px, z - pz); if (d > speed * dt * 2 + 0.6) return;
    this.add('meters', d); if (pressure) this.add('pressM', d);
  }
  // one crash counts once: scraping along a wall keeps the same crash going
  crash() { if (this.cool <= 0) this.add('crashes'); this.cool = 2; }
  // one visit counts once, also when the shop is opened again on the same spot
  stop(sp) { if (this.shop && this.shop.sp === sp && this.n.meters - this.shop.at < 100) return; this.shop = { sp, at: this.n.meters }; this.add('stops'); }

  html(info) { // info: { from, to, earned, free }
    const n = this.n, l = this.life, joke = [], row = (a, b) => `<div><span>${esc(a)}</span><i></i><b>${esc(b)}</b></div>`;
    if (n.pressM > 80) joke.push(['Miles spent clenching', miles(n.pressM)]);
    if (n.oops) joke.push(['Pants thrown away', n.oops]);
    if (n.lavaSec >= 1) joke.push(['Seconds parked in lava', Math.round(n.lavaSec)]);
    if (n.lavaWon) joke.push(['Lava survived', n.lavaWon]);
    if (n.lavaLost) joke.push(['Turned to toast', n.lavaLost]);
    if (n.wins) joke.push(['Fights won by Dad', n.wins]);
    if (n.losses) joke.push(['Fights Dad says he won', n.losses]);
    if (n.crashes) joke.push(['"I meant to do that"', n.crashes]);
    if (n.tows) joke.push(['Rides in a tow truck', n.tows]);
    if (!joke.length) joke.push(['Drama', 'none. Boring!']);
    const small = [['Miles', miles(n.meters)]];
    if (n.crashes) small.push(['Crashes', n.crashes]);
    if (n.stops) small.push(['Stops', n.stops]);
    if (n.toilets) small.push(['Toilet breaks', n.toilets]);
    if (n.repairs) small.push(['Repairs', n.repairs]);
    if (n.close) small.push(['Close calls', n.close]);
    if (info.earned > 0) small.push(['Cash earned', '$' + info.earned]);
    if (this.states.length) small.push([this.states.length > 1 ? 'States' : 'State', this.states.join(', ')]);
    return `<div class="rcpt"><h3>Road Trip</h3><p>${esc(info.free ? 'Just driving around' : `${place(info.from)} → ${place(info.to)}`)}</p><div class="jokes">${joke.slice(0, 6).map(j => row(...j)).join('')}</div><div class="small">${small.map(s => row(...s)).join('')}</div>
      <p class="life">All time: ${miles(l.meters)} mi, ${l.finished} ${l.finished === 1 ? 'trip' : 'trips'}</p><p>No refunds. Seat belts on.</p></div>`;
  }
}

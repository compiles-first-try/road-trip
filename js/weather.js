// Weather: one season and one weather for the whole map. The place and the day of the year give the normal temperature (NOAA 1991-2020 averages);
// from there clouds, rain, snow and fog come and go slowly. Every surface reads the same few numbers (uW, uG in gfx.js), so nothing can disagree.
import { uW, uG } from './gfx.js';

// city: lat, lon, height (m), January high/low, July high/low (F), share of wet days in January / July.
// The first 56 temperatures are NOAA's; the last 12 cities (from Burlington on) and all wet days are close approximations
const C = `Atlanta 33.7 -84.4 315 54 36 90 72 .35 .36|Austin 30.3 -97.7 150 63 42 97 75 .25 .15|Baltimore 39.2 -76.7 45 43 25 89 68 .33 .32|Birmingham 33.5 -86.8 190 55 35 91 72 .36 .4|Boston 42.4 -71 6 37 23 82 66 .37 .3|Buffalo 42.9 -78.7 220 32 19 80 63 .6 .33|Charlotte 35.2 -80.9 225 52 32 90 70 .33 .36|Chicago 41.9 -87.8 200 33 20 85 68 .35 .32|Cincinnati 39 -84.7 265 40 23 86 66 .4 .34|Cleveland 41.4 -81.9 240 36 22 84 65 .53 .33|Columbus 40 -82.9 248 37 22 85 65 .44 .35|Dallas 32.9 -97 170 58 38 97 78 .23 .15|Denver 39.8 -104.7 1650 47 18 90 59 .14 .28|Detroit 42.2 -83.4 200 32 19 84 64 .42 .32|Fresno 36.8 -119.7 100 55 41 98 69 .27 .01|GrandRapids 42.9 -85.5 240 31 19 83 63 .52 .3|Hartford 41.9 -72.7 53 35 19 85 63 .35 .33|Honolulu 21.3 -157.9 2 81 67 88 75 .28 .22|Houston 30 -95.4 29 64 46 93 77 .33 .3|Indianapolis 39.7 -86.3 240 36 21 85 66 .39 .32|Jacksonville 30.5 -81.7 8 66 47 92 76 .26 .45|KansasCity 39.3 -94.7 310 38 20 88 68 .22 .3|LasVegas 36.1 -115.2 660 59 41 105 82 .1 .08|LosAngeles 33.9 -118.4 30 68 49 82 65 .2 .01|Louisville 38.2 -85.7 150 44 28 89 71 .37 .34|Memphis 35 -90 80 51 33 92 74 .32 .29|Miami 25.8 -80.3 3 76 61 91 78 .22 .54|Milwaukee 42.9 -87.9 205 31 17 82 65 .35 .32|Minneapolis 44.9 -93.2 255 24 9 83 65 .28 .33|Nashville 36.1 -86.7 180 49 30 91 71 .36 .33|NewOrleans 30 -90.3 2 63 46 91 77 .32 .45|NewYork 40.8 -74 10 40 28 85 70 .35 .33|OklahomaCity 35.4 -97.6 390 49 27 93 70 .17 .22|Orlando 28.4 -81.3 29 71 52 92 75 .21 .55|Philadelphia 39.9 -75.2 5 41 26 88 70 .34 .31|Phoenix 33.4 -112 340 68 46 107 85 .12 .12|Pittsburgh 40.5 -80.2 365 36 21 83 63 .52 .35|Portland 45.6 -122.6 10 46 37 82 57 .6 .1|Providence 41.7 -71.4 17 38 22 84 65 .36 .29|Raleigh 35.9 -78.8 130 52 32 91 70 .33 .37|Richmond 37.5 -77.3 50 48 29 90 69 .32 .36|Riverside 34 -117.4 250 68 44 93 64 .19 .01|Rochester 43.1 -77.7 165 33 19 83 62 .58 .33|Sacramento 38.5 -121.5 8 57 41 94 61 .32 .01|SaltLake 40.8 -112 1288 39 24 94 68 .31 .14|SanAntonio 29.5 -98.5 240 63 41 95 75 .25 .15|SanDiego 32.7 -117.2 5 66 50 75 66 .2 .01|SanFrancisco 37.6 -122.4 4 58 47 66 54 .34 .01|SanJose 37.4 -121.9 18 60 42 81 58 .32 .01|Seattle 47.4 -122.3 120 48 38 77 57 .6 .16|StLouis 38.8 -90.4 160 40 24 90 71 .28 .29|Tampa 28 -82.5 6 71 53 91 77 .21 .53|Tucson 32.1 -110.9 780 67 41 100 76 .13 .34|Tulsa 36.2 -95.9 200 49 28 94 73 .19 .21|VirginiaBeach 36.9 -76.2 8 51 34 89 73 .33 .36|Washington 38.9 -77 5 45 30 90 72 .32 .32|Burlington 44.5 -73.2 100 28 12 82 62 .46 .4|Caribou 46.9 -68 190 20 2 76 56 .45 .43|Bismarck 46.8 -100.8 510 23 3 85 58 .25 .28|Billings 45.8 -108.5 1090 36 17 88 59 .23 .24|Boise 43.6 -116.2 870 39 25 93 61 .35 .07|Albuquerque 35 -106.6 1620 48 27 92 67 .12 .28|ElPaso 31.8 -106.4 1190 59 34 95 73 .12 .26|Omaha 41.3 -95.9 300 34 15 87 67 .21 .31|Lubbock 33.7 -101.8 990 55 28 93 70 .12 .22|Duluth 46.8 -92.2 435 19 2 76 56 .36 .35|Spokane 47.6 -117.5 720 35 25 85 58 .48 .13|Anchorage 61.2 -150 40 23 11 66 53 .28 .4`.split('|').map(r => r.split(' ').map((v, i) => i ? +v : v));

const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), ss = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }, mix = (a, b, t) => a + (b - a) * t;
const hash = n => { let x = Math.imul((n | 0) ^ 0x9e3779b9, 0x85ebca6b); x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35); return ((x ^ (x >>> 16)) >>> 0) / 4294967296; };
const COLDEST = 17, LAPSE = 0.0115; // coldest day of the year; degrees F lost per metre climbed

// normal weather of a place: { jan: [hi, lo], jul: [hi, lo], wet: [jan, jul] }, from the nearest cities, corrected for height
export function climateAt(lat, lon, up = null, skip = '') {
  const near = C.filter(c => c[0] !== skip).map(c => ({ c, d: Math.hypot((c[1] - lat) * 69, (c[2] - lon) * 69 * Math.cos(lat * Math.PI / 180)) + 8 })).sort((a, b) => a.d - b.d).slice(0, 5), W = near.map(n => n.d ** -2), sum = W.reduce((a, b) => a + b);
  const h = up ?? near.reduce((a, n, i) => a + n.c[3] * W[i], 0) / sum, at = k => near.reduce((a, n, i) => a + (n.c[k] + n.c[3] * LAPSE - (lat - n.c[1]) * (k < 6 ? 1.3 : 0.4)) * W[i], 0) / sum - h * LAPSE, wet = k => near.reduce((a, n, i) => a + n.c[k] * W[i], 0) / sum;
  return { jan: [at(4), at(5)], jul: [at(6), at(7)], wet: [wet(8), wet(9)], lat };
}
// normal [high, low, chance of a wet day] on a day of the year (1..365)
export function normalOn(cl, day) { const w = (1 - Math.cos((day - COLDEST) / 365 * 2 * Math.PI)) / 2, f = i => mix(cl.jan[i], cl.jul[i], w); return [f(0), f(1), mix(cl.wet[0], cl.wet[1], w)]; }

export const SEASONS = { today: null, spring: 122, summer: 196, fall: 291, winter: 20 };
export const dayOfYear = (d = new Date()) => Math.round((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(d.getFullYear(), 0, 1)) / 864e5) + 1;

export class Weather {
  constructor(lat, lon, up) { this.cl = climateAt(lat, lon, up); this.seed = Math.round(lat * 97 + lon * 131); this.begin('today'); }
  // a new trip: the season decides what is normal, the date decides what kind of day it is
  roll(season) { this.season = season; this.r = Math.random(); } // from the menu: new luck. 'Drive it again' keeps the same weather, so times compare fairly
  begin(season = this.season || 'today', force = null) {
    const q = typeof location === 'undefined' ? new URLSearchParams() : new URLSearchParams(location.search); this.force = force || q.get('wx');
    this.season = season; this.day = +(q.get('day') || 0) || SEASONS[season] || dayOfYear(); const [hi, lo, wet] = normalOn(this.cl, this.day), s = this.s = this.seed * 7 + this.day * 1013 + (season === 'today' ? 0 : Math.floor((this.r ?? 0.5) * 1e6)), M = this.M = (hi + lo) / 2;
    const swing = clamp((62 - M) * 0.28 + 4, 3, 13), z = hash(s) + hash(s + 1) + hash(s + 2) - 1.5; // warm or cold for the time of year
    this.base = mix(lo, hi, 0.72) + z * swing; this.pWet = wet; this.t = (hash(s + 3) + (this.r ?? 0)) * 900; // afternoon
    const warming = this.day > COLDEST && this.day < COLDEST + 182;
    this.leaf = warming ? ss(46, 58, M) : ss(41, 49, M); this.autumn = warming ? 0 : ss(60, 51, M) * (hi - lo > 0 ? 1 : 0); this.dorm = 0.85 * (1 - ss(37, 50, M)); // trees and lawns follow the climate, not today's weather
    const seasonal = clamp((37 - M) / 16, 0, 1) * clamp(wet * 2.6, 0.35, 1); this.snow = this.base > 48 ? 0 : clamp(seasonal * (1.75 * hash(s + 4) - 0.2), 0, 1); // what earlier storms left
    this.wet = 0; this.rain = 0; this.flakes = 0; this.fog = 0; this.cloud = this.want().cloud; this.gloom = 0; this.last = '';
    const f = this.force; if (f) { this.t = 0; if (f === 'snow') this.base = Math.min(this.base, 26); if (f === 'rain') this.base = Math.max(this.base, 42); }
    this.step(0, true); this.last = this.kind(); return this;
  }
  // slow, smooth ups and downs: a new front every 4 minutes or so
  wave(k, T) { const x = this.t / T, i = Math.floor(x), f = x - i, a = hash(this.s + k * 77 + i), b = hash(this.s + k * 77 + i + 1); return mix(a, b, f * f * (3 - 2 * f)); }
  want() {
    const f = this.force; if (f) return { cloud: f === 'clear' ? 0.1 : f === 'cloudy' ? 0.85 : 1, fall: f === 'rain' || f === 'snow' ? 0.9 : 0, fog: f === 'fog' ? 1 : 0 };
    const a = clamp((this.wave(1, 240) - 0.5) * 1.25 + 0.5, 0, 1), p = clamp(this.pWet * 0.75, 0.01, 0.5), fall = ss(1 - p, 1 - p + 0.55, a); // a is roughly even between 0 and 1, so it falls a share p of the time
    return { cloud: clamp(0.15 + ss(0.25, 1 - p, a) * 0.85, 0, 1), fall, fog: !fall && hash(this.s + 9) < this.pWet * 0.3 && this.base > 28 && this.base < 68 ? ss(0.35, 0.6, a) * 0.8 : 0 };
  }
  step(dt, now) {
    this.t += dt; const w = this.want(), k = now ? 1 : 1 - Math.exp(-dt / 25), go = (n, v) => this[n] += (v - this[n]) * k; // about a minute to change
    const T = this.temp = this.base - w.cloud * 3 - (this.rain + this.flakes) * 3, cold = 1 - ss(31, 36, T); // near freezing it is a mix
    go('cloud', w.cloud); go('fog', w.fog); go('rain', w.fall * (1 - cold)); go('flakes', w.fall * cold); this.gloom = clamp(ss(0.45, 1, this.cloud) * 0.85 + (this.rain + this.flakes) * 0.15 + this.fog * 0.3, 0, 1);
    if (now) { if (w.fall > 0.3) { this.snow = Math.max(this.snow, this.flakes * 0.78); this.wet = this.rain; } }
    else {
      this.snow = clamp(this.snow + dt * (this.flakes / 150 - Math.max(0, T - 33) / 9000 - this.rain / 500), 0, 1); // storms build it up, warm air and rain take it away: everywhere at once
      this.wet = clamp(this.wet + dt * (this.rain / 40 - (1 - this.rain) * (0.4 + Math.max(0, T - 30) / 30) / 170), 0, 1); if (this.snow > 0.02 && T > 34) this.wet = Math.max(this.wet, 0.35);
    }
    uW.value.set(this.snow, this.wet, this.dorm, this.autumn); uG.value.set(this.gloom, this.leaf, this.rain, this.flakes);
  }
  kind() { const r = this.rain, s = this.flakes; return s > 0.12 && r > 0.12 ? 'sleet' : s > 0.6 ? 'heavy snow' : s > 0.12 ? 'snow' : r > 0.6 ? 'heavy rain' : r > 0.12 ? 'rain' : this.fog > 0.4 ? 'fog' : this.cloud > 0.7 ? 'cloudy' : this.cloud > 0.4 ? 'some clouds' : 'sunny'; }
  get icon() { return { sleet: '🌨️', 'heavy snow': '🌨️', snow: '🌨️', 'heavy rain': '🌧️', rain: '🌧️', fog: '🌁', cloudy: '☁️', 'some clouds': '⛅', sunny: '☀️' }[this.kind()]; }
  // how much of a dry road's grip is left (1 = all). Better tires give part of it back
  grip(tires = 0) { const road = ss(0.25, 0.9, this.snow) * 0.8 + 0.2 * this.flakes, loss = Math.max(0.27 * clamp(this.wet, 0, 1), 0.52 * clamp(road, 0, 1)); return 1 - loss * (1 - 0.14 * tires); }
  // how fast careful people drive (1 = as usual), also used for the time to beat
  get pace() { return clamp(1 - 0.12 * this.wet - 0.3 * ss(0.25, 0.9, this.snow) - 0.12 * this.flakes - 0.18 * this.fog, 0.55, 1); }
  // how far you can see, in metres
  get sight() { return 4800 * (1 - 0.55 * this.gloom) * mix(1, 0.32, this.rain) * mix(1, 0.13, this.flakes) * mix(1, 0.09, this.fog); }
  // news worth a message, once per change: [text, tone] or null
  news() { const k = this.kind(), was = this.last; if (k === was) return null; this.last = k; const bad = /rain|snow|sleet|fog/, w = was.replace('heavy ', ''), n = k.replace('heavy ', ''); if (n === w && !k.startsWith('heavy')) return null;
    return { sleet: ['Sleet! The road is getting slick.', 'warn'], 'heavy snow': ['Heavy snow! Slow down and brake early.', 'warn'], snow: ['It\'s snowing. Brake early.', 'warn'], 'heavy rain': ['Pouring rain! Wet roads are slick.', 'warn'], rain: ['Rain. The road is getting slick.', 'warn'], fog: ['Fog. You can\'t see far.', 'warn'] }[k] || (bad.test(was) ? ['The weather is clearing up.', 'good'] : null); }
}

// What are houses made of here? Works for any US address, needs only the two-letter state.
// Shares: US government home survey (EIA RECS 2020, 18,496 homes, single-family homes only, weighted).
// Siding, wood and shingle colours: counted by eye on street photos of 99 random houses in East Hampton CT (24 white, 10 cream, 10 light grey, 18 tan, 14 grey, 12 blue, 6 brown, 3 red).
// The numbers are lighter than paint-shop colours: the game's light makes dark walls much darker than a camera does, so they are set to look like the photos on the screen.
// Air photos can't do this job: the sun bleaches cream, tan and light grey, so 74% of the same town looks white from above. Outside the Northeast nobody has counted at street level; there white gets 1.8 times the weight, our own estimate.
// Brick colours come from air photos of Ohio, Indiana and Kentucky. Stucco, block and stone colours are our own estimate.
// order: siding, wood, shingle, brick, stucco, concrete block, stone  |  asphalt, metal, clay tile, concrete tile, wood shake, slate
export const MIX = {AK:[[31,66,2,0,0,1,0],[62,29,0,0,8,0]],AL:[[31,17,2,49,1,0,1],[75,21,0,0,4,1]],AR:[[34,18,0,44,0,2,2],[80,14,1,1,5,0]],AZ:[[4,11,0,12,61,11,1],[46,2,33,13,5,1]],CA:[[5,21,1,2,69,2,1],[64,2,18,9,5,1]],CO:[[40,24,2,19,12,2,1],[85,5,3,2,5,0]],CT:[[60,28,7,4,0,1,1],[86,3,2,0,8,1]],DC:[[11,4,2,83,0,0,1],[73,6,0,0,6,15]],DE:[[74,5,4,13,5,0,0],[95,2,2,0,2,0]],FL:[[9,7,0,13,27,43,0],[70,8,13,4,4,1]],GA:[[44,15,2,33,5,1,0],[83,10,2,0,5,0]],HI:[[20,63,1,2,8,6,0],[65,18,2,3,12,1]],IA:[[70,16,1,10,2,1,1],[86,9,0,0,4,0]],ID:[[52,29,1,9,8,1,1],[81,14,1,0,3,0]],IL:[[61,9,1,26,1,1,1],[92,3,1,0,3,0]],IN:[[64,9,1,23,0,1,2],[90,6,2,0,1,0]],KS:[[50,26,3,12,7,1,2],[87,5,2,0,4,1]],KY:[[39,7,1,50,0,1,1],[78,17,1,0,3,1]],LA:[[26,16,2,54,2,1,1],[77,14,1,1,5,1]],MA:[[53,37,7,1,1,0,0],[88,2,5,0,2,2]],MD:[[58,5,1,33,1,1,1],[86,3,2,0,5,4]],ME:[[56,38,4,1,0,0,0],[81,14,0,0,4,1]],MI:[[60,10,1,27,0,1,1],[90,5,1,0,4,0]],MN:[[64,20,3,2,11,0,0],[91,6,0,0,2,0]],MO:[[57,15,1,20,4,2,2],[87,6,0,1,4,2]],MS:[[15,18,2,62,3,0,1],[72,18,2,0,7,1]],MT:[[57,35,1,4,2,1,1],[81,14,0,0,4,1]],NC:[[49,13,1,36,0,0,1],[88,7,1,0,3,1]],ND:[[76,15,1,2,5,0,1],[88,10,0,0,1,1]],NE:[[65,19,0,11,3,2,0],[92,4,1,1,2,0]],NH:[[61,35,2,0,1,0,0],[87,12,1,0,1,0]],NJ:[[67,15,5,7,3,1,1],[84,4,3,1,7,1]],NM:[[9,6,0,11,73,1,1],[77,15,4,2,1,1]],NV:[[9,20,1,2,65,2,1],[43,3,39,13,1,2]],NY:[[64,17,3,11,3,1,1],[80,8,2,0,7,3]],OH:[[66,7,1,24,2,1,0],[88,6,1,0,2,2]],OK:[[24,9,0,60,0,1,6],[87,9,0,0,3,1]],OR:[[39,54,2,0,3,1,0],[85,7,0,2,4,1]],PA:[[53,6,1,29,5,3,3],[81,8,3,1,5,3]],RI:[[50,34,9,2,3,0,1],[85,1,4,0,9,1]],SC:[[52,12,2,32,2,0,0],[90,4,2,0,4,0]],SD:[[66,27,1,3,2,1,0],[89,7,0,0,3,1]],TN:[[39,13,1,43,1,1,2],[80,15,1,0,3,0]],TX:[[18,13,1,57,6,1,4],[82,8,2,2,6,1]],UT:[[34,7,1,25,31,0,2],[85,5,6,0,3,1]],VA:[[56,11,1,30,1,0,1],[87,9,0,0,2,1]],VT:[[49,47,3,1,0,0,0],[62,34,0,0,1,3]],WA:[[43,50,2,2,3,0,0],[83,7,2,1,7,0]],WI:[[70,16,1,9,1,1,2],[91,7,1,0,1,0]],WV:[[59,13,0,19,2,4,3],[79,20,0,0,1,0]],WY:[[54,21,3,14,6,1,1],[82,10,2,0,4,1]],US:[[41,16,2,23,14,4,1],[80,7,5,2,4,1]]};
export const M = { SIDING: 0, WOOD: 1, SHINGLE: 2, BRICK: 3, STUCCO: 4, BLOCK: 5, STONE: 6 };
const P = [ // [weight, sRGB colour]
  /* siding  */ [[14, 0xf3f2ee], [10, 0xeceae2], [6, 0xe5e3da], [5, 0xe7dbc1], [4, 0xe9debd], [3, 0xede5d0], [6, 0xd2c8b1], [6, 0xc8bca7], [4, 0xbdb3a2], [4, 0xada395], [5, 0xcfd1cf], [5, 0xc0c4c6], [4, 0xc8cac1], [3, 0x9fa2a5], [2, 0x9a9b98], [2, 0x8a8f93], [4, 0xb3c2ce], [2, 0x858e99], [3, 0x996363], [2, 0x8f7d6d], [2, 0xacb19e], [2, 0xe2cd9c]],
  /* wood    */ [[6, 0xf3f1ea], [5, 0xebe8de], [7, 0xe5dbc3], [9, 0x9c9f9f], [8, 0xa6a5a1], [5, 0x898d8e], [4, 0x7e8383], [6, 0xccbfa9], [6, 0xb6aa99], [5, 0xa79c8d], [5, 0x8e7764], [4, 0x9d765d], [5, 0x817165], [6, 0x89939d], [6, 0x69778d], [5, 0xa5b1bc], [6, 0x96615d], [2, 0x798477]],
  /* shingle */ [[14, 0xa59f97], [10, 0x978a7b], [8, 0x85796d], [8, 0xb8b2a7], [12, 0xece9e0], [8, 0xe3d8c0], [10, 0x949c9f], [7, 0x797f81], [8, 0x89939d], [6, 0x6a7a8e], [6, 0x966561]],
  /* brick   */ [[34, 0xa17861], [28, 0xad8469], [22, 0x8d6552], [6, 0xb3977b], [5, 0xc2ab8f], [5, 0xe3ded4]],
  /* stucco  */ [[26, 0xd6c8ae], [20, 0xe4dac7], [16, 0xc6b195], [12, 0xefe9dc], [9, 0xd0b69d], [7, 0xb5a089], [6, 0xc8c2b6], [4, 0xc2a08a]],
  /* block   */ [[24, 0xf0ede4], [18, 0xe6ddc9], [14, 0xd7cab1], [10, 0xc4c6c0], [10, 0xe6dab4], [8, 0xbccace], [8, 0xe0c6b2], [8, 0xb3aca0]],
  /* stone   */ [[40, 0x9b958a], [35, 0xa59a88], [25, 0x827d76]],
];
const NAMES = 'Alaska AK,Alabama AL,Arkansas AR,Arizona AZ,California CA,Colorado CO,Connecticut CT,District of Columbia DC,Delaware DE,Florida FL,Georgia GA,Hawaii HI,Iowa IA,Idaho ID,Illinois IL,Indiana IN,Kansas KS,Kentucky KY,Louisiana LA,Massachusetts MA,Maryland MD,Maine ME,Michigan MI,Minnesota MN,Missouri MO,Mississippi MS,Montana MT,North Carolina NC,North Dakota ND,Nebraska NE,New Hampshire NH,New Jersey NJ,New Mexico NM,Nevada NV,New York NY,Ohio OH,Oklahoma OK,Oregon OR,Pennsylvania PA,Rhode Island RI,South Carolina SC,South Dakota SD,Tennessee TN,Texas TX,Utah UT,Virginia VA,Vermont VT,Washington WA,Wisconsin WI,West Virginia WV,Wyoming WY';
export const CODE = Object.fromEntries(NAMES.split(',').map(x => [x.slice(0, -3), x.slice(-2)])); // the game's `st` is the full name
const NORTHEAST = 'CT MA RI NH VT ME NY NJ PA'.split(' ');
const pick = (w, r) => { let s = 0; for (const x of w) s += x; r *= s; for (let i = 0; i < w.length; i++) if ((r -= w[i]) < 0) return i; return 0; };
// r1, r2: two random numbers 0..1 that stay the same for the same house. x, z: where the house stands, in metres (leave out for no neighbourhoods).
// Brick, stucco and block come in whole streets, so where one of them is common (10% or more of the state) near neighbours tend to share it.
// Siding, wood and the rest are mixed house by house. Either way the state's shares stay the same.
const hz = (i, j, k) => { const s = Math.sin(i * 127.1 + j * 311.7 + k * 74.7) * 43758.5453; return s - Math.floor(s); };
const bell = u => { u = Math.min(.9995, Math.max(.0005, u)); return 4.91 * (Math.pow(u, .14) - Math.pow(1 - u, .14)); }; // 0..1 to a bell curve
const flat = z => { const t = 1 / (1 + .2316419 * Math.abs(z)), q = .3989423 * Math.exp(-z * z / 2) * t * (.3193815 + t * (-.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return z > 0 ? 1 - q : q; }; // and back
function streetLuck(x, z, r, size = 300) { // half the house's own number, half one number for its patch of about 300 m
  const i = Math.floor(x / size), j = Math.floor(z / size); let best = 1e12, g = 0;
  for (let a = i - 1; a <= i + 1; a++) for (let b = j - 1; b <= j + 1; b++) { const dx = (a + hz(a, b, 1)) * size - x, dz = (b + hz(a, b, 2)) * size - z, d = dx * dx + dz * dz; if (d < best) { best = d; g = hz(a, b, 3); } }
  return flat(Math.SQRT1_2 * (bell(g) + bell(r)));
}
export function wallStyle(state, r1, r2, x, z) {
  const w = (MIX[CODE[state] || state] || MIX.US)[0]; let m = -1;
  if (x !== undefined) { const T = w.reduce((a, b) => a + b), g = w.map((v, i) => i >= 3 && i <= 5 && v >= .1 * T ? v : 0), rest = T - g[3] - g[4] - g[5]; if (rest < T) { const k = pick([rest, g[3], g[5], g[4]], streetLuck(x, z, r1 * 9973.37 % 1)); m = k ? [0, 3, 5, 4][k] : pick(w.map((v, i) => g[i] ? 0 : v), r1); } }
  if (m < 0) m = pick(w, r1);
  const p = P[m], k = m < 2 && !NORTHEAST.includes(CODE[state] || state) ? 1.8 : 1; return { m, c: p[pick(p.map((x, i) => i < 3 - m ? x[0] * k : x[0]), r2)][1] };
}
// Roof colours the way the game draws them, counted on the government air photos of three towns. A house wears one of these until its own roof colour arrives with the photo.
const ROOFS = [
  /* north: East Hampton CT, 6,516 roofs */ [[21, 0x646a6c], [16, 0x525657], [15, 0x777b7d], [15, 0x4d4c4a], [12, 0x635e58], [8, 0x787067], [7, 0x8c9396], [2, 0xaab4b7]],
  /* middle: Owensboro KY, 656 roofs     */ [[30, 0x464a53], [21, 0x584d4d], [18, 0x4b535b], [11, 0x424347], [8, 0x5c6265], [3, 0x767f83], [3, 0x79573e], [1, 0x9ea6a7]],
  /* stucco country: Mesa AZ, 253 roofs  */ [[25, 0xa3acb6], [23, 0xb9bcbd], [14, 0x9d988e], [12, 0x96806a], [9, 0x727a75], [6, 0x6a634e], [4, 0x8e785c], [3, 0x93674b]],
];
export const stuccoState = state => (MIX[CODE[state] || state]?.[0][4] || 0) >= 25;
export const roofColour = (state, slope, r) => { const p = ROOFS[stuccoState(state) ? 2 : slope >= 0.45 ? 0 : 1]; return p[pick(p.map(x => x[0]), r)][1]; };
// [share of houses with a chimney, share of those that stand on an outside wall, share boxed in siding instead of brick or stone].
// Northeast: 144 houses in East Hampton CT (100 street photos, 44 air photos): 83 have one, 40 of them at an outside wall; 6 of the 59 on the street photos are boxed in. South: 8 of 57 in Owensboro KY, all outside. Warm places, boxed shares elsewhere and the world outside the US are our own estimate.
export const chimneys = (state, slope) => NORTHEAST.includes(CODE[state] || state) ? [0.6, 0.48, 0.11] : !state ? [0.5, 0.35, 0.2] : slope < 0.36 ? [0.08, 0.95, 0.6] : [0.15, 0.95, 0.6];

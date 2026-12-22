// What are houses made of here? Works for any US address, needs only the two-letter state.
// Shares: US government home survey (EIA RECS 2020, 18,496 homes, single-family homes only, weighted).
// Siding, wood and brick colours follow counts by eye on public air photos: 103 houses in East Hampton CT (74% white) and about 200 in Portsmouth OH, Jeffersonville IN, Lexington and Owensboro KY (87% of the siding white).
// Stucco, block, shingle and stone colours are our own estimate.
// order: siding, wood, shingle, brick, stucco, concrete block, stone  |  asphalt, metal, clay tile, concrete tile, wood shake, slate
export const MIX = {AK:[[31,66,2,0,0,1,0],[62,29,0,0,8,0]],AL:[[31,17,2,49,1,0,1],[75,21,0,0,4,1]],AR:[[34,18,0,44,0,2,2],[80,14,1,1,5,0]],AZ:[[4,11,0,12,61,11,1],[46,2,33,13,5,1]],CA:[[5,21,1,2,69,2,1],[64,2,18,9,5,1]],CO:[[40,24,2,19,12,2,1],[85,5,3,2,5,0]],CT:[[60,28,7,4,0,1,1],[86,3,2,0,8,1]],DC:[[11,4,2,83,0,0,1],[73,6,0,0,6,15]],DE:[[74,5,4,13,5,0,0],[95,2,2,0,2,0]],FL:[[9,7,0,13,27,43,0],[70,8,13,4,4,1]],GA:[[44,15,2,33,5,1,0],[83,10,2,0,5,0]],HI:[[20,63,1,2,8,6,0],[65,18,2,3,12,1]],IA:[[70,16,1,10,2,1,1],[86,9,0,0,4,0]],ID:[[52,29,1,9,8,1,1],[81,14,1,0,3,0]],IL:[[61,9,1,26,1,1,1],[92,3,1,0,3,0]],IN:[[64,9,1,23,0,1,2],[90,6,2,0,1,0]],KS:[[50,26,3,12,7,1,2],[87,5,2,0,4,1]],KY:[[39,7,1,50,0,1,1],[78,17,1,0,3,1]],LA:[[26,16,2,54,2,1,1],[77,14,1,1,5,1]],MA:[[53,37,7,1,1,0,0],[88,2,5,0,2,2]],MD:[[58,5,1,33,1,1,1],[86,3,2,0,5,4]],ME:[[56,38,4,1,0,0,0],[81,14,0,0,4,1]],MI:[[60,10,1,27,0,1,1],[90,5,1,0,4,0]],MN:[[64,20,3,2,11,0,0],[91,6,0,0,2,0]],MO:[[57,15,1,20,4,2,2],[87,6,0,1,4,2]],MS:[[15,18,2,62,3,0,1],[72,18,2,0,7,1]],MT:[[57,35,1,4,2,1,1],[81,14,0,0,4,1]],NC:[[49,13,1,36,0,0,1],[88,7,1,0,3,1]],ND:[[76,15,1,2,5,0,1],[88,10,0,0,1,1]],NE:[[65,19,0,11,3,2,0],[92,4,1,1,2,0]],NH:[[61,35,2,0,1,0,0],[87,12,1,0,1,0]],NJ:[[67,15,5,7,3,1,1],[84,4,3,1,7,1]],NM:[[9,6,0,11,73,1,1],[77,15,4,2,1,1]],NV:[[9,20,1,2,65,2,1],[43,3,39,13,1,2]],NY:[[64,17,3,11,3,1,1],[80,8,2,0,7,3]],OH:[[66,7,1,24,2,1,0],[88,6,1,0,2,2]],OK:[[24,9,0,60,0,1,6],[87,9,0,0,3,1]],OR:[[39,54,2,0,3,1,0],[85,7,0,2,4,1]],PA:[[53,6,1,29,5,3,3],[81,8,3,1,5,3]],RI:[[50,34,9,2,3,0,1],[85,1,4,0,9,1]],SC:[[52,12,2,32,2,0,0],[90,4,2,0,4,0]],SD:[[66,27,1,3,2,1,0],[89,7,0,0,3,1]],TN:[[39,13,1,43,1,1,2],[80,15,1,0,3,0]],TX:[[18,13,1,57,6,1,4],[82,8,2,2,6,1]],UT:[[34,7,1,25,31,0,2],[85,5,6,0,3,1]],VA:[[56,11,1,30,1,0,1],[87,9,0,0,2,1]],VT:[[49,47,3,1,0,0,0],[62,34,0,0,1,3]],WA:[[43,50,2,2,3,0,0],[83,7,2,1,7,0]],WI:[[70,16,1,9,1,1,2],[91,7,1,0,1,0]],WV:[[59,13,0,19,2,4,3],[79,20,0,0,1,0]],WY:[[54,21,3,14,6,1,1],[82,10,2,0,4,1]],US:[[41,16,2,23,14,4,1],[80,7,5,2,4,1]]};
export const M = { SIDING: 0, WOOD: 1, SHINGLE: 2, BRICK: 3, STUCCO: 4, BLOCK: 5, STONE: 6 };
const P = [ // [weight, sRGB colour]
  /* siding  */ [[29, 0xf3f2ee], [25, 0xeceae2], [20, 0xe5e3da], [8, 0xe6dcc4], [5, 0xd3c6aa], [4, 0xcfd1cf], [2, 0xa7b3bd], [2, 0x92969a], [1, 0x66717b], [1, 0xe4dcbd], [1, 0xa9ae9b], [1, 0xc0a98a], [1, 0x76524a]],
  /* wood    */ [[30, 0xf3f1ea], [22, 0xebe8de], [12, 0xe4e0d4], [8, 0xe4dabf], [5, 0xcfc1a4], [3, 0xc9cccb], [3, 0x958f86], [4, 0x7d6a56], [3, 0x967c60], [5, 0x74443c], [2, 0x7b8b97], [2, 0xdfd3a9], [1, 0x667262]],
  /* shingle */ [[22, 0x9a9287], [16, 0x877561], [12, 0xb3ab9c], [34, 0xe9e6dd], [6, 0xd6cbb2], [5, 0x6f6152], [5, 0x838d92]],
  /* brick   */ [[34, 0xa17861], [28, 0xad8469], [22, 0x8d6552], [6, 0xb3977b], [5, 0xc2ab8f], [5, 0xe3ded4]],
  /* stucco  */ [[26, 0xd6c8ae], [20, 0xe4dac7], [16, 0xc6b195], [12, 0xefe9dc], [9, 0xd0b69d], [7, 0xb5a089], [6, 0xc8c2b6], [4, 0xc2a08a]],
  /* block   */ [[24, 0xf0ede4], [18, 0xe6ddc9], [14, 0xd7cab1], [10, 0xc4c6c0], [10, 0xe6dab4], [8, 0xbccace], [8, 0xe0c6b2], [8, 0xb3aca0]],
  /* stone   */ [[40, 0x9b958a], [35, 0xa59a88], [25, 0x827d76]],
];
const NAMES = 'Alaska AK,Alabama AL,Arkansas AR,Arizona AZ,California CA,Colorado CO,Connecticut CT,District of Columbia DC,Delaware DE,Florida FL,Georgia GA,Hawaii HI,Iowa IA,Idaho ID,Illinois IL,Indiana IN,Kansas KS,Kentucky KY,Louisiana LA,Massachusetts MA,Maryland MD,Maine ME,Michigan MI,Minnesota MN,Missouri MO,Mississippi MS,Montana MT,North Carolina NC,North Dakota ND,Nebraska NE,New Hampshire NH,New Jersey NJ,New Mexico NM,Nevada NV,New York NY,Ohio OH,Oklahoma OK,Oregon OR,Pennsylvania PA,Rhode Island RI,South Carolina SC,South Dakota SD,Tennessee TN,Texas TX,Utah UT,Virginia VA,Vermont VT,Washington WA,Wisconsin WI,West Virginia WV,Wyoming WY';
export const CODE = Object.fromEntries(NAMES.split(',').map(x => [x.slice(0, -3), x.slice(-2)])); // the game's `st` is the full name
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
  const p = P[m]; return { m, c: p[pick(p.map(x => x[0]), r2)][1] };
}

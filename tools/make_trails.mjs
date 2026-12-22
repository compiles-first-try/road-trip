import fs from 'fs'; import { trailsFromOSM } from '/tmp/npm/trails_copy.mjs';
const m=JSON.parse(fs.readFileSync('/home/user/game/data/meta.json')),[lon0,lat0]=m.origin,KX=Math.cos(lat0*Math.PI/180)*111320;
const L=trailsFromOSM(JSON.parse(fs.readFileSync('/home/user/data/trails_osm.json')).elements,(lon,lat)=>[+((lon-lon0)*KX).toFixed(1),+(-(lat-lat0)*110540).toFixed(1)]);
fs.writeFileSync('/home/user/game/data/trails.json',JSON.stringify(L)); const s={};for(const t of L){let l=0;for(let i=1;i<t.p.length;i++)l+=Math.hypot(t.p[i][0]-t.p[i-1][0],t.p[i][1]-t.p[i-1][1]);s[t.k]=(s[t.k]||0)+l/1609;s['~'+t.n]=(s['~'+t.n]||0)+l/1609;}
console.log(L.length,fs.statSync('/home/user/game/data/trails.json').size,Object.entries(s).filter(([k,v])=>k[0]!='~'||v>1).map(([k,v])=>k+' '+v.toFixed(1)).join(', '));

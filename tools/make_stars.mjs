// Packs the naked-eye stars into src/world/star-data.js: node tools/make_stars.mjs <stars.6.json of d3-celestial>
// Six bytes each: right ascension, declination (16 bits), magnitude, colour index (8 bits); brightest first.
import fs from 'node:fs';
const { features } = JSON.parse(fs.readFileSync(process.argv[2], 'utf8')), licence = fs.readFileSync(new URL('../third_party/d3-celestial/LICENSE', import.meta.url), 'utf8').trim();
const list = features.map((f) => ({ ra: (f.geometry.coordinates[0] + 360) % 360, dec: f.geometry.coordinates[1], m: +f.properties.mag, bv: +f.properties.bv || 0 })).sort((a, b) => a.m - b.m), b = Buffer.alloc(list.length * 6);
list.forEach((s, i) => { b.writeUInt16LE(Math.round(s.ra / 360 * 65535), i * 6); b.writeInt16LE(Math.round(s.dec / 90 * 32767), i * 6 + 2); b[i * 6 + 4] = Math.round((s.m + 2) * 30); b[i * 6 + 5] = Math.round((Math.min(2.1, Math.max(-0.4, s.bv)) + 0.4) * 100); });
fs.writeFileSync(new URL('../src/world/star-data.js', import.meta.url), `/*! Star positions: d3-celestial\n${licence}\n*/\nexport default '${b.toString('base64')}';\n`); console.log(list.length, 'stars,', b.length, 'bytes');

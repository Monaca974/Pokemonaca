#!/usr/bin/env node
// Construit l'index du scanner : une empreinte par carte (voir src/lib/recog/desc.js).
// Lancement : NODE_PATH=<dossier avec sharp> node scripts/build_scan_index.mjs <dossier images> <cartes.json> <exclus.txt>
// Images : scripts/scan_fetch_images.py. Sortie : public/scan/index-<date>.bin (empreintes) et public/scan/meta.json (cartes).
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { canonFromFlat, features, pack, REC, NB, BL } from '../src/lib/recog/desc.js';

const require = createRequire(import.meta.url);
const sharp = require(require.resolve('sharp', { paths: [process.env.NODE_PATH || '.'] }));
const [imgDir, cardsFile, hiddenFile] = process.argv.slice(2);
const hidden = new Set(hiddenFile ? fs.readFileSync(hiddenFile, 'utf8').split(/\s+/).filter(Boolean) : []);
const names = JSON.parse(fs.readFileSync(cardsFile, 'utf8')); // { id: nom }
const setOf = (id) => id.slice(0, id.lastIndexOf('-'));

const files = fs.readdirSync(imgDir).filter((f) => f.endsWith('.webp')).map((f) => f.slice(0, -5))
  .filter((id) => !hidden.has(setOf(id))).sort();
const buf = new Uint8Array(files.length * REC);
const meta = [];
let n = 0;
for (const id of files) {
  try {
    const { data, info } = await sharp(path.join(imgDir, id + '.webp')).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    pack(features(canonFromFlat(data, info.width, info.height)), buf, n * REC);
    meta.push([id, names[id] || '']);
    n++;
  } catch (e) { console.error('illisible', id, e.message); }
  if (n % 2000 === 0) console.log(n);
}
const day = new Date().toISOString().slice(0, 10);
// nom tiré du contenu : un index refait le même jour n'est pas confondu avec l'ancien resté en cache
const hash = (await import('node:crypto')).createHash('sha1').update(buf.subarray(0, n * REC)).digest('hex').slice(0, 8);
const file = `index-${day.replace(/-/g, '')}-${hash}.bin`;
fs.mkdirSync('public/scan', { recursive: true });
for (const f of fs.readdirSync('public/scan')) if (/^index-.*\.bin$/.test(f)) fs.unlinkSync(path.join('public/scan', f));
fs.writeFileSync(path.join('public/scan', file), buf.subarray(0, n * REC));
fs.writeFileSync('public/scan/meta.json', JSON.stringify({ v: 1, d: day, file, rec: REC, nb: NB, bl: BL, cards: meta }));
console.log('index', n, 'cartes,', (n * REC / 1e6).toFixed(1), 'Mo');

// Lecture de l'étiquette d'un boîtier gradé (société, note, n° de certificat), chargée seulement si besoin.
import { GRADE_SCALES } from '../value.js';
import { homography, canonFromQuad } from './desc.js';

let wp = null;
function getOcr() {
  wp ||= import('tesseract.js').then(({ createWorker }) => createWorker('eng', 1, {
    workerPath: '/scan/ocr/worker.min.js', corePath: '/scan/ocr', langPath: '/scan/ocr', gzip: true, logger: () => {}, errorHandler: () => {},
  })).then(async (w) => { await w.setParameters({ tessedit_pageseg_mode: '6' }); return w; });
  return wp;
}

const COMPANIES = [
  [/\bPSA\b/, 'PSA'], [/\bCGC\b|CERTIFIED\s*GUARANTY/, 'CGC'], [/BECKETT|\bBGS\b/, 'BGS'], [/\bPCA\b/, 'PCA'], [/\bCCC\b/, 'CCC'],
  [/\bSGC\b/, 'SGC'], [/COLLECT\s*AURA|\bAURA\b/, 'Collect Aura'], [/\bC[GC]G\b/, 'CGG'], [/\b[AN][O0]G\b/, 'AOG'],
];
// Mentions de note (anglais et français) ; la valeur dépend de la société, voir GRADE_SCALES
const WORDS = ['PRISTINE', 'PERFECT', 'COLLECTOR', 'GEM MINT', 'GEM MT', 'MINT+', 'MINT', 'NM/MINT+', 'NM/MINT', 'NM-MT+', 'NM-MT', 'NEAR MINT+', 'NEAR MINT',
  'EX/NM+', 'EX/NM', 'EX-MT+', 'EX-MT', 'EXCELLENT', 'VG-EX', 'VG/EX', 'VERY GOOD', 'GOOD', 'FAIR', 'POOR', 'PROCHE DU NEUF', 'NEUF', 'AUTHENTIC'];
const FR_WORDS = { 'PROCHE DU NEUF': 'NEAR MINT', NEUF: 'MINT' };
const canonWord = (w) => w.replace(/\s*([/+-])\s*/g, '$1').replace(/GEM MT/, 'GEM MINT').replace(/NM-MT/, 'NM/MINT');

/** Société, note et certificat lus dans un texte d'étiquette. */
export function parseLabel(text, redish = 0) {
  let t = ` ${text.toUpperCase().replace(/[|~—_«»"“”]/g, ' ').replace(/[ \t]+/g, ' ')} `;
  t = t.replace(/\b([A-Z]) (?=[A-Z]\b)/g, '$1'); // lettres espacées : « C G G » → « CGG »
  t = t.replace(/GEM[- ]?(MINT|MT)/g, 'GEM $1');
  let gc = COMPANIES.find(([rx]) => rx.test(t))?.[1] || null;
  if (!gc && redish > 0.06) gc = 'PSA'; // cadre rouge des étiquettes PSA
  if (!gc && /PROCHE DU NEUF|\bNEUF\b/.test(t)) gc = 'PCA'; // mentions en français : société française PCA
  // certificat : la plus longue suite de 7 à 10 chiffres
  const gcn = ([...t.matchAll(/\b(\d{7,10})\b/g)].map((x) => x[1]).sort((a, b) => b.length - a.length)[0]) || '';
  // nombres candidats à la note : on retire n° de carte, années, n° de certificat et sous-notes Beckett
  const clean = t.replace(/\b\d{1,3}\s*\/\s*\d{1,3}\b/g, ' ').replace(/#\s*\w+/g, ' ').replace(/\b(19|20)\d{2}\b/g, ' ').replace(/\d{4,}/g, ' ')
    .replace(/(CENTERING|CORNERS|EDGES|SURFACE)\s*:?\s*\d+(?:[.,]5)?/g, ' ');
  const nums = [...clean.matchAll(/(?:^|[^\d.,])(10\+?|[1-9](?:[.,]5)?)(?![\d])/g)].map((m) => ({ v: m[1].replace(',', '.'), at: m.index + m[0].indexOf(m[1]) }));
  const words = [];
  for (const w of [...WORDS].sort((a, b) => b.length - a.length)) { let i = -1; while ((i = clean.indexOf(w, i + 1)) >= 0) if (!words.some((x) => i >= x.at && i < x.at + x.w.length)) words.push({ w, at: i }); }
  let n = null, word = words.sort((a, b) => b.w.length - a.w.length)[0]?.w || null;
  if (words.length && nums.length) {
    let best = null;
    for (const x of nums) for (const y of words) { const d = Math.abs(x.at - y.at); if (d < 40 && (!best || d < best.d)) best = { d, x, y }; }
    if (best) { n = best.x.v; word = best.y.w; }
  }
  // sans mention à côté : seulement un nombre seul sur sa ligne (la note en grands chiffres)
  if (n == null) {
    const alone = clean.split('\n').map((l) => l.trim().replace(',', '.')).filter((l) => /^(10\+?|[1-9](\.5)?)$/.test(l));
    if (alone.length) n = alone.find((x) => x === '10' || x.endsWith('.5')) || alone[0];
  }
  if (!gc && !word) return null; // sans société ni mention de note, ce n'est pas une étiquette
  let gk = null, gn = n;
  const sc = gc && GRADE_SCALES[gc];
  if (sc) {
    const cw = word ? canonWord(FR_WORDS[word] || word) : null;
    const byWord = cw ? sc.filter((g) => g.w && canonWord(g.w.toUpperCase()) === cw) : [];
    const num = n === '10+' ? 10.2 : n != null ? parseFloat(n) : null;
    let g = null;
    if (num != null) g = byWord.find((x) => x.n === num) || (/PRISTINE|PERFECT/.test(word || '') ? sc.find((x) => x.n === num && /pristine|perfect/i.test(x.w)) : null)
      || sc.find((x) => x.k === n) || sc.find((x) => x.n === num && !x.l) || sc.find((x) => x.n === num);
    // note illisible ou incohérente avec la mention : la mention l'emporte
    if ((!g || (byWord.length && !byWord.includes(g))) && byWord.length === 1) g = byWord[0];
    if (g) { gk = g.k; gn = g.k === '10+' ? '10+' : String(g.n); }
  }
  return { gc: gc || '', gk, gn, gcn, word, text: text.trim() };
}

/** Zone au-dessus de la carte (non redressée), pour juger vite s'il y a une étiquette. null si hors image. */
export function labelBox(quad, W, H) {
  const xs = quad.map((p) => p[0]), ys = quad.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), top = Math.min(ys[0], ys[1]), h = Math.max(...ys) - top;
  const L = Math.max(0, x0 - 0.05 * (x1 - x0)), R = Math.min(W, x1 + 0.05 * (x1 - x0));
  const T = Math.max(0, top - 0.42 * h), B = top - 0.02 * h;
  if (B - T < 0.12 * h || R - L < 40) return null;
  return { L: Math.round(L), T: Math.round(T), w: Math.round(R - L), h: Math.round(B - T) };
}

/** Ressemble-t-elle à une étiquette ? (texte contrasté sur fond uni, clair ou foncé). */
export function labelStats(d, w, h) {
  let bright = 0, dark = 0, red = 0, edges = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4, r = d[i], g = d[i + 1], b = d[i + 2], l = 0.299 * r + 0.587 * g + 0.114 * b;
      if (l > 165) bright++; else if (l < 70) dark++;
      if (r > 140 && r > g * 1.6 && r > b * 1.6) red++;
      if (x > 0) { const j = i - 4; if (Math.abs(l - (0.299 * d[j] + 0.587 * d[j + 1] + 0.114 * d[j + 2])) > 55) edges++; }
    }
  }
  const n = w * h;
  const st = { bright: bright / n, dark: dark / n, red: red / n, edges: edges / n };
  st.ok = st.edges > 0.003 && st.edges < 0.35 && (st.bright > 0.2 || st.dark > 0.2 || st.red > 0.04);
  return st;
}

export const LW = 720, LH = 360; // étiquette redressée

/** Coins de la zone d'étiquette (au-dessus de la carte, dans le même plan que la carte, donc redressée avec elle). */
export function labelQuad(quad) {
  const M = homography(1, 1, quad);
  const P = (x, y) => { const d = M[6] * x + M[7] * y + 1; return [(M[0] * x + M[1] * y + M[2]) / d, (M[3] * x + M[4] * y + M[5]) / d]; };
  return [P(-0.06, -0.44), P(1.06, -0.44), P(1.06, -0.015), P(-0.06, -0.015)];
}

/** Étiquette redressée en niveaux de gris contrastés (RGBA LW×LH), ou null si elle sort de l'image. */
export function labelImage(rgba, w, h, quad, invert = false) {
  const lq = labelQuad(quad);
  // l'étiquette peut déborder de l'image (bord répété) ; hors champ, rien à lire
  if (Math.max(lq[2][1], lq[3][1]) < 0.04 * h) return null;
  const [r, g, b] = canonFromQuad(rgba, w, h, lq, LW, LH);
  const n = LW * LH, gray = new Float32Array(n);
  for (let i = 0; i < n; i++) gray[i] = 0.299 * r[i] + 0.587 * g[i] + 0.114 * b[i];
  const sorted = Float32Array.from(gray).sort(), lo = sorted[Math.floor(n * 0.02)], hi = sorted[Math.floor(n * 0.98)];
  const out = new Uint8ClampedArray(n * 4);
  let red = 0, sum = 0;
  for (let i = 0; i < n; i++) {
    let v = (gray[i] - lo) / Math.max(1, hi - lo) * 255;
    sum += v;
    if (invert) v = 255 - v;
    out[i * 4] = out[i * 4 + 1] = out[i * 4 + 2] = v; out[i * 4 + 3] = 255;
    if (r[i] > 140 && r[i] > g[i] * 1.6 && r[i] > b[i] * 1.6) red++;
  }
  return { data: out, red: red / n, mean: sum / n };
}

/**
 * Cherche une étiquette de boîtier juste au-dessus de la carte et la lit (plusieurs lectures si besoin).
 * canvas : image analysée ; quad : coins de la carte dans cette image.
 */
export async function readSlabLabel(canvas, quad) {
  const cx = canvas.getContext('2d', { willReadFrequently: true });
  // zone au-dessus de la carte : ressemble-t-elle à une étiquette ? (évite de charger la lecture pour une carte nue)
  const box = labelBox(quad, canvas.width, canvas.height);
  if (box) {
    const raw = cx.getImageData(box.L, box.T, box.w, box.h);
    if (!labelStats(raw.data, box.w, box.h).ok) return null;
  }
  const frame = cx.getImageData(0, 0, canvas.width, canvas.height);
  const first = labelImage(frame.data, canvas.width, canvas.height, quad, false);
  if (!first) return null;
  const toCanvas = (img) => { const c = document.createElement('canvas'); c.width = LW; c.height = LH; c.getContext('2d').putImageData(new ImageData(img.data, LW, LH), 0, 0); return c; };
  // étiquette foncée (AOG, CGG, Black Label) : on lit d'abord en négatif
  const dark = first.mean < 110;
  const imgs = dark ? [labelImage(frame.data, canvas.width, canvas.height, quad, true), first] : [first, labelImage(frame.data, canvas.width, canvas.height, quad, true)];
  const ocr = await getOcr();
  let text = '', best = null;
  for (const img of imgs) {
    for (const psm of ['11', '6']) {
      await ocr.setParameters({ tessedit_pageseg_mode: psm });
      const { data } = await ocr.recognize(toCanvas(img));
      text += `\n${data.text || ''}`;
      const r = parseLabel(text, first.red);
      if (r && (!best || score(r) > score(best))) best = r;
      if (best && best.gc && best.gn && best.gcn) return best;
    }
  }
  // une étiquette est visible mais illisible : on le signale pour proposer « Gradée ? »
  return best || { maybe: true };
}
const score = (r) => (r.gc ? 2 : 0) + (r.gn ? 2 : 0) + (r.gcn ? 1 : 0);

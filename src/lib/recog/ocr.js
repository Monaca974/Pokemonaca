// Lecture de l'étiquette d'un boîtier gradé (société, note, n° de certificat), chargée seulement si besoin.
import { GRADE_SCALES } from '../value.js';

let wp = null;
function getOcr() {
  wp ||= import('tesseract.js').then(({ createWorker }) => createWorker('eng', 1, {
    workerPath: '/scan/ocr/worker.min.js', corePath: '/scan/ocr', langPath: '/scan/ocr', gzip: true, logger: () => {}, errorHandler: () => {},
  })).then(async (w) => { await w.setParameters({ tessedit_pageseg_mode: '6' }); return w; });
  return wp;
}

const COMPANIES = [
  [/\bPSA\b/, 'PSA'], [/\bCGC\b/, 'CGC'], [/BECKETT|\bBGS\b/, 'BGS'], [/\bPCA\b/, 'PCA'], [/\bCCC\b/, 'CCC'], [/\bSGC\b/, 'SGC'], [/COLLECT\s*AURA|\bAURA\b/, 'Collect Aura'],
];
const WORDS = /(GEM\s*-?\s*M(?:IN)?T|PRISTINE|PERFECT|MINT|NM\s*-?\s*MT\+?|NM|EX\s*-?\s*MT|EX|VG\s*-?\s*EX|VG|GOOD|FAIR|POOR)\s*\+?\s*(10|[1-9](?:[.,]5)?)\b/;

/** Société, note et certificat lus dans un texte d'étiquette. */
export function parseLabel(text, redish = 0) {
  const t = text.toUpperCase().replace(/[|]/g, ' ');
  let gc = COMPANIES.find(([rx]) => rx.test(t))?.[1] || null;
  if (!gc && redish > 0.06) gc = 'PSA'; // cadre rouge des étiquettes PSA
  let n = null;
  const m = t.match(WORDS);
  if (m) n = parseFloat(m[2].replace(',', '.'));
  else {
    const lone = [...t.matchAll(/(?:^|\s)(10|[1-9][.,]5|[1-9])\s*$/gm)].map((x) => parseFloat(x[1].replace(',', '.')));
    if (lone.length) n = lone[0];
  }
  const certs = [...t.matchAll(/\b(\d{7,10})\b/g)].map((x) => x[1]).filter((x) => !/^(19|20)\d{2}$/.test(x));
  const gcn = certs.sort((a, b) => b.length - a.length)[0] || '';
  if (!gc && n == null && !gcn) return null;
  let gk = null, gn = n != null ? String(n) : null;
  const sc = gc && GRADE_SCALES[gc];
  if (sc && n != null) {
    const special = /PRISTINE/.test(t) ? sc.find((g) => g.n === n && /pristine/i.test(g.w)) : /PERFECT/.test(t) ? sc.find((g) => g.n === n && /perfect/i.test(g.w)) : null;
    const g = special || sc.find((x) => x.k === String(n)) || sc.find((x) => x.n === n);
    if (g) { gk = g.k; gn = g.k === '10+' ? '10+' : String(g.n); }
  }
  return { gc: gc || '', gk, gn, gcn, text: text.trim() };
}

/**
 * Cherche une étiquette de boîtier juste au-dessus de la carte et la lit.
 * canvas : image analysée ; quad : coins de la carte dans cette image.
 */
export async function readSlabLabel(canvas, quad) {
  const xs = quad.map((p) => p[0]), ys = quad.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), top = Math.min(ys[0], ys[1]), h = Math.max(...ys) - top;
  const L = Math.max(0, x0 - 0.04 * (x1 - x0)), R = Math.min(canvas.width, x1 + 0.04 * (x1 - x0));
  const T = Math.max(0, top - 0.4 * h), B = top - 0.03 * h;
  if (B - T < 0.18 * h || R - L < 40) return null; // pas assez de place au-dessus de la carte
  const w = Math.round(R - L), hh = Math.round(B - T);
  const src = canvas.getContext('2d', { willReadFrequently: true }).getImageData(Math.round(L), Math.round(T), w, hh);
  // une étiquette : zone claire et unie avec du texte (beaucoup de petits contrastes), souvent bordée de rouge (PSA)
  const d = src.data; let bright = 0, red = 0, edges = 0;
  for (let y = 0; y < hh; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4, r = d[i], g = d[i + 1], b = d[i + 2], l = 0.299 * r + 0.587 * g + 0.114 * b;
      if (l > 170) bright++;
      if (r > 140 && r > g * 1.6 && r > b * 1.6) red++;
      if (x > 0) { const j = i - 4; if (Math.abs(l - (0.299 * d[j] + 0.587 * d[j + 1] + 0.114 * d[j + 2])) > 60) edges++; }
    }
  }
  const n = w * hh;
  if (edges / n < 0.02 || edges / n > 0.3 || (bright / n < 0.35 && red / n < 0.04)) return null;
  // agrandit la zone pour la lecture
  const c = document.createElement('canvas'); const k = Math.min(3, 1400 / w);
  c.width = Math.round(w * k); c.height = Math.round(hh * k);
  const cx = c.getContext('2d'); cx.imageSmoothingQuality = 'high'; cx.filter = 'grayscale(1) contrast(1.35)';
  cx.drawImage(canvas, L, T, w, hh, 0, 0, c.width, c.height);
  const ocr = await getOcr();
  const { data } = await ocr.recognize(c);
  return parseLabel(data.text || '', red / n);
}

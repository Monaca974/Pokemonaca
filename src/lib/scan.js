// « Scan » d'une photo de boîtier gradé, entièrement dans le navigateur :
// repérage des 4 coins, redressement en perspective, lumière neutre et netteté, aux proportions des boîtiers dessinés.

import { houghQuad } from './quad.js';

export const SLAB_RATIO = 3.15 / 5.25; // largeur / hauteur, comme le boîtier dessiné
export const OUT_H = 1400;
export const OUT_W = Math.round(OUT_H * SLAB_RATIO);

/** Charge un fichier image (orientation de l'appareil respectée) dans un canvas d'au plus `max` px. */
export async function loadImage(file, max = 1800) {
  const bmp = await createImageBitmap(file);
  const s = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
  const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); // fond blanc sous les images transparentes (PNG)
  g.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close?.();
  return c;
}

/**
 * Coins du boîtier [haut-gauche, haut-droit, bas-droit, bas-gauche], en pixels du canvas.
 * Méthode : couleur du fond estimée sur les bords, seuil automatique, plus grande zone qui s'en distingue,
 * puis ses points extrêmes dans les quatre directions diagonales. Renvoie null si rien de net n'est trouvé.
 */
function componentQuad(canvas) {
  const S = 320;
  const k = Math.min(1, S / Math.max(canvas.width, canvas.height));
  const w = Math.max(8, Math.round(canvas.width * k)), h = Math.max(8, Math.round(canvas.height * k));
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(canvas, 0, 0, w, h);
  const px = g.getImageData(0, 0, w, h).data;

  // Couleur du fond : médiane des pixels de la bordure
  const band = Math.max(2, Math.round(Math.min(w, h) * 0.04));
  const rs = [], gs = [], bs = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (x >= band && x < w - band && y >= band && y < h - band) continue;
    const i = (y * w + x) * 4; rs.push(px[i]); gs.push(px[i + 1]); bs.push(px[i + 2]);
  }
  const med = (a) => { a.sort((p, q) => p - q); return a[a.length >> 1]; };
  const br = med(rs), bg = med(gs), bb = med(bs);

  // Écart au fond, puis seuil d'Otsu
  const d = new Uint16Array(w * h);
  const hist = new Uint32Array(256);
  for (let i = 0, j = 0; i < px.length; i += 4, j++) {
    const v = Math.abs(px[i] - br) + Math.abs(px[i + 1] - bg) + Math.abs(px[i + 2] - bb);
    d[j] = v; hist[Math.min(255, v >> 1)]++;
  }
  let sum = 0; for (let t = 0; t < 256; t++) sum += t * hist[t];
  let sumB = 0, wB = 0, best = 0, thr = 20;
  const total = w * h;
  for (let t = 0; t < 256; t++) {
    wB += hist[t]; if (!wB) continue;
    const wF = total - wB; if (!wF) break;
    sumB += t * hist[t];
    const mB = sumB / wB, mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) ** 2;
    if (between > best) { best = between; thr = t; }
  }
  const T = Math.max(12, thr) * 2;
  const mask = new Uint8Array(w * h);
  for (let j = 0; j < d.length; j++) mask[j] = d[j] > T ? 1 : 0;

  // Plus grande zone connexe
  const lab = new Int32Array(w * h).fill(-1);
  const stack = new Int32Array(w * h);
  let bestId = -1, bestSize = 0, id = 0;
  for (let s0 = 0; s0 < mask.length; s0++) {
    if (!mask[s0] || lab[s0] !== -1) continue;
    let top = 0, size = 0; stack[top++] = s0; lab[s0] = id;
    while (top) {
      const p = stack[--top]; size++;
      const x = p % w, y = (p - x) / w;
      if (x > 0 && mask[p - 1] && lab[p - 1] === -1) { lab[p - 1] = id; stack[top++] = p - 1; }
      if (x < w - 1 && mask[p + 1] && lab[p + 1] === -1) { lab[p + 1] = id; stack[top++] = p + 1; }
      if (y > 0 && mask[p - w] && lab[p - w] === -1) { lab[p - w] = id; stack[top++] = p - w; }
      if (y < h - 1 && mask[p + w] && lab[p + w] === -1) { lab[p + w] = id; stack[top++] = p + w; }
    }
    if (size > bestSize) { bestSize = size; bestId = id; }
    id++;
  }
  if (bestSize < total * 0.06 || bestSize > total * 0.97) return null;

  // Points extrêmes dans les quatre diagonales
  let tl = null, tr = null, brp = null, bl = null;
  let vTL = Infinity, vTR = -Infinity, vBR = -Infinity, vBL = -Infinity;
  for (let p = 0; p < lab.length; p++) {
    if (lab[p] !== bestId) continue;
    const x = p % w, y = (p - x) / w;
    if (x + y < vTL) { vTL = x + y; tl = [x, y]; }
    if (x - y > vTR) { vTR = x - y; tr = [x, y]; }
    if (x + y > vBR) { vBR = x + y; brp = [x, y]; }
    if (y - x > vBL) { vBL = y - x; bl = [x, y]; }
  }
  const up = ([x, y]) => [(x + 0.5) / k, (y + 0.5) / k];
  return [up(tl), up(tr), up(brp), up(bl)];
}

// Un cadre est plausible s'il a des proportions de boîtier et ne colle pas aux bords de la photo
function plausible(q, W, H) {
  if (!q) return false;
  const d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const s1 = (d(q[0], q[1]) + d(q[2], q[3])) / 2, s2 = (d(q[1], q[2]) + d(q[3], q[0])) / 2;
  const r = Math.min(s1, s2) / Math.max(s1, s2);
  const m = Math.min(W, H) * 0.01;
  const hug = q.filter(([x, y]) => x < m || y < m || x > W - m || y > H - m).length;
  return r > 0.48 && r < 0.72 && hug < 2;
}

/**
 * Coins du boîtier. Deux méthodes : la zone qui se détache du fond (photo sur fond uni),
 * puis les bords droits de l'image (fond chargé). Renvoie null si aucune ne donne un cadre plausible.
 */
export function detectQuad(canvas) {
  const W = canvas.width, H = canvas.height;
  const a = componentQuad(canvas);
  if (plausible(a, W, H)) return a;
  const S = 320, k = Math.min(1, S / Math.max(W, H));
  const w = Math.round(W * k), h = Math.round(H * k);
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(canvas, 0, 0, w, h);
  const q = houghQuad(g.getImageData(0, 0, w, h).data, w, h);
  const b = q && q.map(([x, y]) => [Math.max(0, Math.min(W, x / k)), Math.max(0, Math.min(H, y / k))]);
  if (b) return b;
  return a;
}

/** Cadre par défaut quand la détection échoue : un rectangle aux proportions du boîtier, centré. */
export function defaultQuad(canvas) {
  const W = canvas.width, H = canvas.height;
  let h = H * 0.84, w = h * SLAB_RATIO;
  if (w > W * 0.84) { w = W * 0.84; h = w / SLAB_RATIO; }
  const x = (W - w) / 2, y = (H - h) / 2;
  return [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
}

// Homographie qui envoie le rectangle de sortie (0,0)-(W,H) sur le quadrilatère source
function homography(W, H, q) {
  const dst = [[0, 0], [W, 0], [W, H], [0, H]];
  const A = [], b = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = dst[i], [u, v] = q[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
  }
  // Élimination de Gauss avec pivot partiel
  for (let c = 0; c < 8; c++) {
    let m = c;
    for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[m][c])) m = r;
    [A[c], A[m]] = [A[m], A[c]]; [b[c], b[m]] = [b[m], b[c]];
    for (let r = c + 1; r < 8; r++) {
      const f = A[r][c] / A[c][c];
      for (let j = c; j < 8; j++) A[r][j] -= f * A[c][j];
      b[r] -= f * b[c];
    }
  }
  const hv = new Array(8);
  for (let r = 7; r >= 0; r--) {
    let s = b[r];
    for (let j = r + 1; j < 8; j++) s -= A[r][j] * hv[j];
    hv[r] = s / A[r][r];
  }
  return [...hv, 1];
}

/** Redresse le quadrilatère en un rectangle OUT_W × OUT_H (échantillonnage bilinéaire). */
export function warp(canvas, quad, W = OUT_W, H = OUT_H) {
  const sw = canvas.width, sh = canvas.height;
  const src = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, sw, sh).data;
  const out = new ImageData(W, H);
  const o = out.data;
  const [a, b, c, d, e, f, g, hh] = homography(W, H, quad);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const den = g * x + hh * y + 1;
      const u = (a * x + b * y + c) / den, v = (d * x + e * y + f) / den;
      const x0 = Math.floor(u), y0 = Math.floor(v);
      const i = (y * W + x) * 4;
      if (x0 < 0 || y0 < 0 || x0 >= sw - 1 || y0 >= sh - 1) { o[i] = o[i + 1] = o[i + 2] = 236; o[i + 3] = 255; continue; }
      const fx = u - x0, fy = v - y0;
      const p00 = (y0 * sw + x0) * 4, p10 = p00 + 4, p01 = p00 + sw * 4, p11 = p01 + 4;
      for (let ch = 0; ch < 3; ch++) {
        const top = src[p00 + ch] + (src[p10 + ch] - src[p00 + ch]) * fx;
        const bot = src[p01 + ch] + (src[p11 + ch] - src[p01 + ch]) * fx;
        o[i + ch] = top + (bot - top) * fy;
      }
      o[i + 3] = 255;
    }
  }
  return out;
}

/** Lumière de scan : blancs neutres (d'après les zones claires : plastique, étiquette), contraste, puis un peu de netteté. */
export function enhance(img) {
  const { width: W, height: H, data } = img;
  const n = W * H;
  const lum = (i) => (data[i] * 2 + data[i + 1] * 5 + data[i + 2]) >> 3;
  // 1. Balance des blancs : couleur moyenne des zones claires et peu colorées (70e à 99e centile)
  const hist = new Uint32Array(256);
  for (let i = 0; i < data.length; i += 4) hist[lum(i)]++;
  const pct = (q) => { let acc = 0; for (let t = 0; t < 256; t++) { acc += hist[t]; if (acc >= n * q) return t; } return 255; };
  const l85 = pct(0.7), l98 = pct(0.99);
  let R = 0, G = 0, B = 0, cnt = 0;
  for (let i = 0; i < data.length; i += 4) {
    const L = lum(i);
    if (L < l85 || L > l98) continue;
    const r = data[i], g = data[i + 1], b = data[i + 2];
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    // surfaces presque neutres (plastique, étiquette), sans les zones brûlées sur les trois canaux
    if (mn >= 250 || (mx - mn) > mx * 0.3) continue;
    R += r; G += g; B += b; cnt++;
  }
  if (cnt > n * 0.01) {
    const m = (R + G + B) / 3;
    const clamp = (v) => Math.max(0.75, Math.min(1.35, v));
    const gr = clamp(m / R), gg = clamp(m / G), gb = clamp(m / B);
    for (let i = 0; i < data.length; i += 4) { data[i] *= gr; data[i + 1] *= gg; data[i + 2] *= gb; }
  }
  // 2. Contraste : même étirement pour les trois canaux (les blancs restent neutres)
  hist.fill(0);
  for (let i = 0; i < data.length; i += 4) hist[lum(i)]++;
  const lo = pct(0.005), hi = Math.max(lo + 60, pct(0.995));
  const lut = new Uint8ClampedArray(256);
  for (let t = 0; t < 256; t++) lut[t] = ((t - lo) / (hi - lo)) * 255;
  for (let i = 0; i < data.length; i += 4) { data[i] = lut[data[i]]; data[i + 1] = lut[data[i + 1]]; data[i + 2] = lut[data[i + 2]]; }
  // Netteté légère (masque flou 3×3)
  const src = new Uint8ClampedArray(data);
  const amt = 0.35, row = W * 4;
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      const i = y * row + x * 4;
      for (let ch = 0; ch < 3; ch++) {
        const p = i + ch;
        const blur = (src[p - 4] + src[p + 4] + src[p - row] + src[p + row]) / 4;
        data[p] = src[p] + (src[p] - blur) * amt;
      }
    }
  }
  return img;
}

/** Chaîne complète : redressement + lumière, rendue en JPEG prêt à envoyer. */
export async function scanToBlob(canvas, quad) {
  const img = enhance(warp(canvas, quad));
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
  c.getContext('2d').putImageData(img, 0, 0);
  return new Promise((r) => c.toBlob(r, 'image/jpeg', 0.88));
}

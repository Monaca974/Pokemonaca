// Repérage d'un boîtier par ses bords droits (transformée de Hough), sans dépendre du fond.
// Entrée : pixels RGBA réduits (≈320 px). Sortie : 4 coins [hg, hd, bd, bg] ou null.

const DEG = Math.PI / 180;

function edges(px, w, h) {
  const g = new Float32Array(w * h);
  for (let i = 0, j = 0; j < g.length; i += 4, j++) g[j] = px[i] * 0.3 + px[i + 1] * 0.59 + px[i + 2] * 0.11;
  // flou 3×3
  const b = new Float32Array(w * h);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const p = y * w + x;
    b[p] = (g[p - w - 1] + 2 * g[p - w] + g[p - w + 1] + 2 * g[p - 1] + 4 * g[p] + 2 * g[p + 1] + g[p + w - 1] + 2 * g[p + w] + g[p + w + 1]) / 16;
  }
  const mag = new Float32Array(w * h), dir = new Float32Array(w * h);
  for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) {
    const p = y * w + x;
    const gx = b[p - w + 1] + 2 * b[p + 1] + b[p + w + 1] - b[p - w - 1] - 2 * b[p - 1] - b[p + w - 1];
    const gy = b[p + w - 1] + 2 * b[p + w] + b[p + w + 1] - b[p - w - 1] - 2 * b[p - w] - b[p - w + 1];
    mag[p] = Math.hypot(gx, gy); dir[p] = Math.atan2(gy, gx);
  }
  // seuil : 12 % des pixels les plus contrastés, avec suppression des non-maxima le long du gradient
  const sorted = Float32Array.from(mag).sort();
  const thr = Math.max(20, sorted[Math.floor(sorted.length * 0.88)]);
  const e = new Uint8Array(w * h);
  for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) {
    const p = y * w + x, m = mag[p];
    if (m < thr) continue;
    const dx = Math.round(Math.cos(dir[p])), dy = Math.round(Math.sin(dir[p]));
    if (m >= mag[p + dy * w + dx] && m >= mag[p - dy * w - dx]) e[p] = 1;
  }
  return e;
}

function houghLines(e, w, h) {
  const diag = Math.ceil(Math.hypot(w, h));
  const NT = 180, NR = 2 * diag + 1;
  const acc = new Uint32Array(NT * NR);
  const cs = new Float32Array(NT), sn = new Float32Array(NT);
  for (let t = 0; t < NT; t++) { cs[t] = Math.cos(t * DEG); sn[t] = Math.sin(t * DEG); }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!e[y * w + x]) continue;
    for (let t = 0; t < NT; t++) acc[t * NR + Math.round(x * cs[t] + y * sn[t]) + diag]++;
  }
  const lines = [];
  const minVotes = Math.min(w, h) * 0.18;
  for (let k = 0; k < 40; k++) {
    let best = 0, bi = -1;
    for (let i = 0; i < acc.length; i++) if (acc[i] > best) { best = acc[i]; bi = i; }
    if (best < minVotes) break;
    const t = Math.floor(bi / NR), r = (bi % NR) - diag;
    lines.push({ t, r, v: best });
    // suppression du voisinage (θ ±5°, ρ ±7 px), θ circulaire
    for (let dt = -5; dt <= 5; dt++) {
      let tt = t + dt, rs = 1;
      if (tt < 0) { tt += NT; rs = -1; } else if (tt >= NT) { tt -= NT; rs = -1; }
      for (let dr = -7; dr <= 7; dr++) {
        const rr = rs * r + dr + diag;
        if (rr >= 0 && rr < NR) acc[tt * NR + rr] = 0;
      }
    }
  }
  return lines;
}

const inter = (a, b) => {
  const t1 = a.t * DEG, t2 = b.t * DEG;
  const d = Math.cos(t1) * Math.sin(t2) - Math.sin(t1) * Math.cos(t2);
  if (Math.abs(d) < 1e-6) return null;
  return [(a.r * Math.sin(t2) - b.r * Math.sin(t1)) / d, (b.r * Math.cos(t1) - a.r * Math.cos(t2)) / d];
};
const angDiff = (a, b) => { const d = Math.abs(a - b) % 180; return Math.min(d, 180 - d); };

// Part des points d'un segment qui tombent sur un bord (tolérance 1 px)
function support(e, w, h, p, q) {
  const n = Math.max(8, Math.round(Math.hypot(q[0] - p[0], q[1] - p[1])));
  let hit = 0;
  for (let i = 0; i <= n; i++) {
    const x = Math.round(p[0] + ((q[0] - p[0]) * i) / n), y = Math.round(p[1] + ((q[1] - p[1]) * i) / n);
    let ok = 0;
    for (let dy = -1; dy <= 1 && !ok; dy++) for (let dx = -1; dx <= 1 && !ok; dx++) {
      const xx = x + dx, yy = y + dy;
      if (xx >= 0 && yy >= 0 && xx < w && yy < h && e[yy * w + xx]) ok = 1;
    }
    hit += ok;
  }
  return hit / (n + 1);
}

const area = (q) => Math.abs(q.reduce((s, p, i) => { const r = q[(i + 1) % 4]; return s + p[0] * r[1] - r[0] * p[1]; }, 0)) / 2;
const convex = (q) => {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i], b = q[(i + 1) % 4], c = q[(i + 2) % 4];
    const z = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    if (!sign) sign = Math.sign(z); else if (Math.sign(z) !== sign) return false;
  }
  return true;
};

/** Ordonne 4 points en [haut-gauche, haut-droit, bas-droit, bas-gauche], côtés courts en haut et en bas. */
export function orderQuad(pts) {
  const cx = pts.reduce((s, p) => s + p[0], 0) / 4, cy = pts.reduce((s, p) => s + p[1], 0) / 4;
  const q = [...pts].sort((a, b) => Math.atan2(a[1] - cy, a[0] - cx) - Math.atan2(b[1] - cy, b[0] - cx)); // sens horaire (y vers le bas)
  const len = (i) => Math.hypot(q[(i + 1) % 4][0] - q[i][0], q[(i + 1) % 4][1] - q[i][1]);
  // le premier côté doit être un côté court ; parmi les deux côtés courts, le plus haut
  let start = len(0) + len(2) < len(1) + len(3) ? 0 : 1;
  const midY = (i) => (q[i][1] + q[(i + 1) % 4][1]) / 2;
  if (midY(start + 2) < midY(start)) start += 2;
  return [0, 1, 2, 3].map((k) => q[(start + k) % 4]);
}

// Homographie : rectangle (0,0)-(W,H) vers un quadrilatère [hg, hd, bd, bg]
function homog(W, H, q) {
  const dst = [[0, 0], [W, 0], [W, H], [0, H]];
  const A = [], b = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = dst[i], [u, v] = q[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
  }
  for (let c = 0; c < 8; c++) {
    let m = c;
    for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[m][c])) m = r;
    [A[c], A[m]] = [A[m], A[c]]; [b[c], b[m]] = [b[m], b[c]];
    for (let r = c + 1; r < 8; r++) { const f = A[r][c] / A[c][c]; for (let j = c; j < 8; j++) A[r][j] -= f * A[c][j]; b[r] -= f * b[c]; }
  }
  const hv = new Array(8);
  for (let r = 7; r >= 0; r--) { let t = b[r]; for (let j = r + 1; j < 8; j++) t -= A[r][j] * hv[j]; hv[r] = t / A[r][r]; }
  const [a1, b1, c1, d1, e1, f1, g1, h1] = hv;
  return ([x, y]) => { const den = g1 * x + h1 * y + 1; return [(a1 * x + b1 * y + c1) / den, (d1 * x + e1 * y + f1) / den]; };
}

// Boîtier standard, en millimètres, autour d'une carte de 63 × 88 : marges de côté, du bas, et zone d'étiquette en haut
const CARD_W = 63, CARD_H = 88, SIDE = 9, BOTTOM = 8, TOP = 39;
const inside = (q, p) => {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i], b = q[(i + 1) % 4];
    const z = Math.sign((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]));
    if (!z) continue;
    if (!sign) sign = z; else if (z !== sign) return false;
  }
  return true;
};

/**
 * Coins du boîtier. Les bords du plastique transparent sont souvent peu visibles :
 * on cherche aussi la carte (ses bords sont nets), puis on en déduit le boîtier avec ses proportions habituelles.
 */
export function houghQuad(px, w, h) {
  const e = edges(px, w, h);
  const lines = houghLines(e, w, h);
  if (lines.length < 4) return null;
  const imgA = w * h, m = Math.min(w, h) * 0.04;
  let slab = null, slabS = 0, card = null, cardS = 0;
  for (let i = 0; i < lines.length; i++) for (let j = i + 1; j < lines.length; j++) {
    const a = lines[i], b = lines[j];
    if (angDiff(a.t, b.t) > 20) continue; // côtés opposés à peu près parallèles (perspective comprise)
    for (let k = 0; k < lines.length; k++) {
      if (k === i || k === j) continue;
      for (let l = k + 1; l < lines.length; l++) {
        if (l === i || l === j) continue;
        const c = lines[k], d = lines[l];
        if (angDiff(c.t, d.t) > 20) continue;
        if (angDiff((a.t + b.t) / 2, (c.t + d.t) / 2) < 55) continue; // les deux paires se croisent franchement
        const p = [inter(a, c), inter(c, b), inter(b, d), inter(d, a)];
        if (p.some((x) => !x || x[0] < -m || x[1] < -m || x[0] > w + m || x[1] > h + m)) continue;
        if (!convex(p)) continue;
        const A = area(p);
        if (A < imgA * 0.06 || A > imgA * 0.92) continue;
        const s1 = (Math.hypot(p[1][0] - p[0][0], p[1][1] - p[0][1]) + Math.hypot(p[3][0] - p[2][0], p[3][1] - p[2][1])) / 2;
        const s2 = (Math.hypot(p[2][0] - p[1][0], p[2][1] - p[1][1]) + Math.hypot(p[0][0] - p[3][0], p[0][1] - p[3][1])) / 2;
        const ratio = Math.min(s1, s2) / Math.max(s1, s2);
        if (ratio < 0.48 || ratio > 0.8) continue;
        const sup = [0, 1, 2, 3].map((n) => support(e, w, h, p[n], p[(n + 1) % 4]));
        if (Math.min(...sup) < 0.3) continue;
        const mean = sup.reduce((s, v) => s + v, 0) / 4;
        if (ratio >= 0.66) { // proportions d'une carte (0,72)
          const sc = mean * mean * A * (1 - Math.abs(ratio - 0.716) * 2);
          if (sc > cardS) { cardS = sc; card = p; }
        } else if (A > imgA * 0.12) { // proportions d'un boîtier (0,6)
          const sc = mean * mean * A * (1 - Math.abs(ratio - 0.6) * 2);
          if (sc > slabS) { slabS = sc; slab = p; }
        }
      }
    }
  }
  const S = slab && orderQuad(slab), C = card && orderQuad(card);
  if (S) return S;
  if (C) {
    const f = homog(CARD_W, CARD_H, C);
    const q = [[-SIDE, -TOP], [CARD_W + SIDE, -TOP], [CARD_W + SIDE, CARD_H + BOTTOM], [-SIDE, CARD_H + BOTTOM]].map(f);
    if (q.every(([x, y]) => x > -w * 0.25 && y > -h * 0.25 && x < w * 1.25 && y < h * 1.25)) return q;
  }
  return S;
}

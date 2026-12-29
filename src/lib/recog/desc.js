// Empreinte visuelle d'une carte, identique côté index (Node) et côté téléphone (navigateur).
// Carte redressée 128×176 → gris 24×36 découpé en 6×9 blocs de 4×4 (contraste normalisé par bloc)
// + couleur moyenne par bloc. La comparaison ignore les blocs les moins ressemblants (reflets, doigts, pochette).

export const CW = 128, CH = 176;          // carte redressée
export const GW = 24, GH = 36, B = 4;     // grille de gris
export const BX = GW / B, BY = GH / B, NB = BX * BY, BL = B * B; // 6 × 9 blocs de 16 px
export const KEEP = Math.round(NB * 0.7); // blocs gardés après élimination des pires

/** Réduction par moyenne de zone (équivalent INTER_AREA) d'un plan Float32 w×h vers ow×oh. */
export function areaResize(src, w, h, ow, oh) {
  const out = new Float32Array(ow * oh);
  const sx = w / ow, sy = h / oh;
  for (let oy = 0; oy < oh; oy++) {
    const y0 = oy * sy, y1 = y0 + sy;
    for (let ox = 0; ox < ow; ox++) {
      const x0 = ox * sx, x1 = x0 + sx;
      let acc = 0, wsum = 0;
      for (let y = Math.floor(y0); y < Math.ceil(y1) && y < h; y++) {
        const wy = Math.min(y + 1, y1) - Math.max(y, y0);
        if (wy <= 0) continue;
        const row = y * w;
        for (let x = Math.floor(x0); x < Math.ceil(x1) && x < w; x++) {
          const wx = Math.min(x + 1, x1) - Math.max(x, x0);
          if (wx <= 0) continue;
          acc += src[row + x] * wx * wy; wsum += wx * wy;
        }
      }
      out[oy * ow + ox] = wsum ? acc / wsum : 0;
    }
  }
  return out;
}

/** Plans R, G, B (Float32) d'une image RGBA, avec un fond blanc sous la transparence. */
export function planes(rgba, n) {
  const r = new Float32Array(n), g = new Float32Array(n), b = new Float32Array(n);
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    const a = rgba[j + 3] / 255, k = 255 * (1 - a);
    r[i] = rgba[j] * a + k; g[i] = rgba[j + 1] * a + k; b[i] = rgba[j + 2] * a + k;
  }
  return [r, g, b];
}

/** Carte à plat (scan de référence) → carte redressée 128×176 (plans R, G, B). */
export function canonFromFlat(rgba, w, h) {
  return planes(rgba, w * h).map((p) => areaResize(p, w, h, CW, CH));
}

/** Homographie qui envoie le rectangle W×H sur le quadrilatère q (4 coins dans l'ordre haut-gauche, haut-droit, bas-droit, bas-gauche). */
export function homography(W, H, q) {
  const src = [[0, 0], [W, 0], [W, H], [0, H]];
  const A = [], bb = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = src[i], [u, v] = q[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); bb.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); bb.push(v);
  }
  // élimination de Gauss
  for (let c = 0; c < 8; c++) {
    let p = c;
    for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]]; [bb[c], bb[p]] = [bb[p], bb[c]];
    for (let r = 0; r < 8; r++) {
      if (r === c) continue;
      const f = A[r][c] / A[c][c];
      for (let k = c; k < 8; k++) A[r][k] -= f * A[c][k];
      bb[r] -= f * bb[c];
    }
  }
  const h = bb.map((v, i) => v / A[i][i]);
  return [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], 1];
}

/** Photo RGBA (w×h) + 4 coins → carte redressée 128×176, échantillonnée 2×2 par pixel (anti-crénelage). */
export function canonFromQuad(rgba, w, h, q, OW = CW, OH = CH) {
  const S = 2, M = homography(OW * S, OH * S, q);
  const r = new Float32Array(OW * OH), g = new Float32Array(OW * OH), b = new Float32Array(OW * OH);
  for (let oy = 0; oy < OH; oy++) {
    for (let ox = 0; ox < OW; ox++) {
      let ar = 0, ag = 0, ab = 0;
      for (let sy = 0; sy < S; sy++) {
        for (let sx = 0; sx < S; sx++) {
          const X = ox * S + sx + 0.5, Y = oy * S + sy + 0.5;
          const d = M[6] * X + M[7] * Y + 1;
          let u = (M[0] * X + M[1] * Y + M[2]) / d - 0.5, v = (M[3] * X + M[4] * Y + M[5]) / d - 0.5;
          u = Math.max(0, Math.min(w - 1.001, u)); v = Math.max(0, Math.min(h - 1.001, v));
          const x0 = u | 0, y0 = v | 0, fx = u - x0, fy = v - y0;
          const i00 = (y0 * w + x0) * 4, i10 = i00 + 4, i01 = i00 + w * 4, i11 = i01 + 4;
          const w00 = (1 - fx) * (1 - fy), w10 = fx * (1 - fy), w01 = (1 - fx) * fy, w11 = fx * fy;
          ar += rgba[i00] * w00 + rgba[i10] * w10 + rgba[i01] * w01 + rgba[i11] * w11;
          ag += rgba[i00 + 1] * w00 + rgba[i10 + 1] * w10 + rgba[i01 + 1] * w01 + rgba[i11 + 1] * w11;
          ab += rgba[i00 + 2] * w00 + rgba[i10 + 2] * w10 + rgba[i01 + 2] * w01 + rgba[i11 + 2] * w11;
        }
      }
      const i = oy * OW + ox, n = S * S;
      r[i] = ar / n; g[i] = ag / n; b[i] = ab / n;
    }
  }
  return [r, g, b];
}

/** Décale / agrandit légèrement la carte redressée (recherche d'alignement), bord répété. */
export function shiftCanon([r, g, b], s, dx, dy) {
  const out = [new Float32Array(CW * CH), new Float32Array(CW * CH), new Float32Array(CW * CH)];
  const cx = (1 - s) * CW / 2 + dx * CW, cy = (1 - s) * CH / 2 + dy * CH;
  for (let y = 0; y < CH; y++) {
    for (let x = 0; x < CW; x++) {
      // pixel de sortie (x,y) = entrée ((x - cx)/s, (y - cy)/s)
      let u = (x - cx) / s, v = (y - cy) / s;
      u = Math.max(0, Math.min(CW - 1.001, u)); v = Math.max(0, Math.min(CH - 1.001, v));
      const x0 = u | 0, y0 = v | 0, fx = u - x0, fy = v - y0, i = y0 * CW + x0;
      const o = y * CW + x;
      for (let c = 0; c < 3; c++) {
        const p = [r, g, b][c];
        out[c][o] = p[i] * (1 - fx) * (1 - fy) + p[i + 1] * fx * (1 - fy) + p[i + CW] * (1 - fx) * fy + p[i + CW + 1] * fx * fy;
      }
    }
  }
  return out;
}

/** Empreinte d'une carte redressée : blocs de gris normalisés, poids de contraste, couleur par bloc. */
export function features([r, g, b]) {
  const n = CW * CH, gray = new Float32Array(n), ca = new Float32Array(n), cb = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    gray[i] = 0.299 * r[i] + 0.587 * g[i] + 0.114 * b[i];
    ca[i] = r[i] - g[i]; cb[i] = (r[i] + g[i]) / 2 - b[i];
  }
  const gs = areaResize(gray, CW, CH, GW, GH);
  const blk = new Float32Array(NB * BL), w = new Float32Array(NB);
  for (let by = 0; by < BY; by++) {
    for (let bx = 0; bx < BX; bx++) {
      const k = by * BX + bx;
      let m = 0;
      for (let y = 0; y < B; y++) for (let x = 0; x < B; x++) m += gs[(by * B + y) * GW + bx * B + x];
      m /= BL;
      let nn = 0;
      for (let y = 0; y < B; y++) {
        for (let x = 0; x < B; x++) {
          const v = gs[(by * B + y) * GW + bx * B + x] - m;
          blk[k * BL + y * B + x] = v; nn += v * v;
        }
      }
      nn = Math.sqrt(nn);
      w[k] = Math.min(1, nn / 40);
      const inv = 1 / Math.max(nn, 1e-3);
      for (let i = 0; i < BL; i++) blk[k * BL + i] *= inv;
    }
  }
  const A = areaResize(ca, CW, CH, BX, BY), Bc = areaResize(cb, CW, CH, BX, BY);
  let ma = 0, mb = 0;
  for (let k = 0; k < NB; k++) { ma += A[k]; mb += Bc[k]; }
  ma /= NB; mb /= NB;
  const col = new Float32Array(NB * 2);
  for (let k = 0; k < NB; k++) { col[k * 2] = A[k] - ma; col[k * 2 + 1] = Bc[k] - mb; }
  return { blk, w, col };
}

// ---------- Index compact : 4 bits par valeur ----------
export const REC = NB * BL / 2 + NB / 2 + NB; // gris (4 bits) + poids (4 bits) + couleur (2 × 4 bits) = 432 + 27 + 54 = 513 octets
const q4 = (v) => Math.max(-8, Math.min(7, Math.round(v))) & 15;
const s4 = (n) => (n & 8 ? n - 16 : n);

/** Empreinte → octets de l'index. */
export function pack({ blk, w, col }, out, off) {
  let p = off;
  for (let k = 0; k < NB; k++) {
    let mx = 1e-6;
    for (let i = 0; i < BL; i++) mx = Math.max(mx, Math.abs(blk[k * BL + i]));
    for (let i = 0; i < BL; i += 2) {
      out[p++] = q4(blk[k * BL + i] * 7 / mx) | (q4(blk[k * BL + i + 1] * 7 / mx) << 4);
    }
  }
  for (let k = 0; k < NB; k += 2) out[p++] = Math.round(w[k] * 15) | (Math.round((w[k + 1] ?? 0) * 15) << 4);
  for (let k = 0; k < NB; k++) out[p++] = q4(col[k * 2] / 8) | (q4(col[k * 2 + 1] / 8) << 4);
  return p;
}

/** Octets de l'index → tableaux prêts à comparer (gris Int8 normalisé à 127, poids et couleur en Float32). */
export function unpack(bytes, count) {
  const G = new Int8Array(count * NB * BL), W = new Float32Array(count * NB), C = new Float32Array(count * NB * 2);
  const tmp = new Float32Array(BL);
  for (let c = 0; c < count; c++) {
    let p = c * REC;
    for (let k = 0; k < NB; k++) {
      let nn = 0;
      for (let i = 0; i < BL; i += 2) {
        const v = bytes[p++]; tmp[i] = s4(v & 15); tmp[i + 1] = s4(v >> 4);
        nn += tmp[i] * tmp[i] + tmp[i + 1] * tmp[i + 1];
      }
      const f = nn ? 127 / Math.sqrt(nn) : 0, o = (c * NB + k) * BL;
      for (let i = 0; i < BL; i++) G[o + i] = Math.round(tmp[i] * f);
    }
    for (let k = 0; k < NB; k += 2) {
      const v = bytes[p++];
      W[c * NB + k] = (v & 15) / 15; if (k + 1 < NB) W[c * NB + k + 1] = (v >> 4) / 15;
    }
    for (let k = 0; k < NB; k++) {
      const v = bytes[p++];
      C[(c * NB + k) * 2] = s4(v & 15) * 8; C[(c * NB + k) * 2 + 1] = s4(v >> 4) * 8;
    }
  }
  return { G, W, C, count };
}

// ---------- Comparaison ----------
const sims = new Float32Array(NB);

/** Ressemblance (≈ 0 à 1,35) entre l'empreinte f et la carte c de l'index ; trim = élimine les pires blocs. */
export function scoreOne(f, ix, c, trim = true) {
  const { G, W, C } = ix;
  const gb = c * NB * BL, wb = c * NB, cb = c * NB * 2;
  let total = 0;
  for (let k = 0; k < NB; k++) {
    let dot = 0;
    const o = gb + k * BL, qo = k * BL;
    for (let i = 0; i < BL; i++) dot += G[o + i] * f.blk[qo + i];
    const ww = Math.min(W[wb + k], f.w[k]);
    const da = C[cb + k * 2] - f.col[k * 2], db = C[cb + k * 2 + 1] - f.col[k * 2 + 1];
    const col = 1 - Math.min(1, Math.sqrt(da * da + db * db) / 60);
    const s = ww * dot / 127 + 0.35 * col;
    sims[k] = s; total += s;
  }
  if (!trim) return total / NB;
  // retire les NB − KEEP blocs les moins ressemblants
  sims.sort();
  for (let k = 0; k < NB - KEEP; k++) total -= sims[k];
  return total / KEEP;
}

/** Les meilleures cartes de l'index pour l'empreinte f : préfiltre rapide puis score complet. */
export function search(f, ix, { pre = 300, top = 40, among = null } = {}) {
  const n = among ? among.length : ix.count;
  const coarse = new Float32Array(n);
  for (let i = 0; i < n; i++) coarse[i] = scoreOne(f, ix, among ? among[i] : i, false);
  const order = topK(coarse, pre);
  const fine = order.map((i) => {
    const c = among ? among[i] : i;
    return { c, s: scoreOne(f, ix, c, true) };
  });
  fine.sort((a, b) => b.s - a.s);
  return fine.slice(0, top);
}

/** Indices des k plus grandes valeurs. */
export function topK(arr, k) {
  k = Math.min(k, arr.length);
  const idx = [];
  let min = -Infinity, minPos = -1;
  for (let i = 0; i < arr.length; i++) {
    const v = arr[i];
    if (idx.length < k) {
      idx.push(i);
      if (idx.length === k) { minPos = 0; for (let j = 1; j < k; j++) if (arr[idx[j]] < arr[idx[minPos]]) minPos = j; min = arr[idx[minPos]]; }
    } else if (v > min) {
      idx[minPos] = i;
      minPos = 0; for (let j = 1; j < k; j++) if (arr[idx[j]] < arr[idx[minPos]]) minPos = j; min = arr[idx[minPos]];
    }
  }
  return idx.sort((a, b) => arr[b] - arr[a]);
}

// Recherche d'alignement : la détection des bords n'est jamais parfaite
export const JITTER = [];
for (const s of [0.965, 1, 1.035]) for (const dx of [-0.025, 0, 0.025]) for (const dy of [-0.025, 0, 0.025]) JITTER.push([s, dx, dy]);

/** Reconnaissance complète d'une carte redressée : candidats, puis meilleur alignement pour chacun. */
export function recognize(canon, ix, opts = {}) {
  const f0 = features(canon);
  const cands = search(f0, ix, { pre: opts.pre || 300, top: opts.top || 40, among: opts.among });
  const best = new Map(cands.map((x) => [x.c, x.s]));
  for (const [s, dx, dy] of JITTER) {
    if (s === 1 && dx === 0 && dy === 0) continue;
    const f = features(shiftCanon(canon, s, dx, dy));
    for (const x of cands) {
      const v = scoreOne(f, ix, x.c, true);
      if (v > best.get(x.c)) best.set(x.c, v);
    }
  }
  return [...best.entries()].map(([c, s]) => ({ c, s })).sort((a, b) => b.s - a.s);
}

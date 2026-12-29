// Repère les 4 bords de la carte autour du cadre de visée (image en niveaux de gris réduite).
// Chaque bord est cherché dans une bande autour du bord du cadre : droite d'inclinaison limitée
// qui longe le plus fort contraste. Rapide (quelques ms) et peu sensible au fond.

const DEG = Math.PI / 180;

/** Gradients de Sobel (après un léger flou) d'une image w×h. */
export function gradients(gray, w, h) {
  const b = new Float32Array(w * h);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      b[i] = (gray[i - w - 1] + 2 * gray[i - w] + gray[i - w + 1] + 2 * gray[i - 1] + 4 * gray[i] + 2 * gray[i + 1]
        + gray[i + w - 1] + 2 * gray[i + w] + gray[i + w + 1]) / 16;
    }
  }
  const gx = new Float32Array(w * h), gy = new Float32Array(w * h);
  for (let y = 2; y < h - 2; y++) {
    for (let x = 2; x < w - 2; x++) {
      const i = y * w + x;
      gx[i] = (b[i - w + 1] + 2 * b[i + 1] + b[i + w + 1]) - (b[i - w - 1] + 2 * b[i - 1] + b[i + w - 1]);
      gy[i] = (b[i + w - 1] + 2 * b[i + w] + b[i + w + 1]) - (b[i - w - 1] + 2 * b[i - w] + b[i - w + 1]);
    }
  }
  return { gx, gy, w, h };
}

/** Meilleures droites d'un côté. horiz : bord haut/bas (y = c + t·(x − mid)), sinon gauche/droite (x = c + t·(y − mid)). */
function sideLines(G, horiz, c0, c1, s0, s1, maxAng, thr = 60) {
  const { gx, gy, w, h } = G;
  const N = 56, out = [];
  const mid = (s0 + s1) / 2;
  for (let a = -maxAng; a <= maxAng + 1e-9; a += 1) {
    const t = Math.tan(a * DEG), cs = Math.cos(a * DEG), sn = Math.sin(a * DEG);
    for (let c = Math.max(2, Math.floor(c0)); c <= Math.min((horiz ? h : w) - 3, Math.ceil(c1)); c++) {
      let sum = 0, hit = 0;
      for (let k = 0; k < N; k++) {
        const s = s0 + (s1 - s0) * (k + 0.5) / N;
        const o = c + t * (s - mid);
        const x = Math.round(horiz ? s : o), y = Math.round(horiz ? o : s);
        if (x < 2 || y < 2 || x >= w - 2 || y >= h - 2) continue;
        const i = y * w + x;
        // composante du gradient perpendiculaire à la droite
        const g = horiz ? Math.abs(-sn * gx[i] + cs * gy[i]) : Math.abs(cs * gx[i] - sn * gy[i]);
        sum += Math.min(g, 400);
        if (g > thr) hit++;
      }
      out.push({ c, t, a, score: sum / N, cover: hit / N });
    }
  }
  return out;
}

/** Garde la droite la plus extérieure parmi les plus contrastées (le bord de la carte, pas son cadre intérieur). */
function pick(lines, outerIsLow, inner) {
  if (!lines.length) return null;
  let best = lines[0];
  for (const l of lines) if (l.score * (0.5 + l.cover) > best.score * (0.5 + best.cover)) best = l;
  const strong = lines.filter((l) => l.score * (0.5 + l.cover) >= 0.72 * best.score * (0.5 + best.cover) && l.cover >= 0.45);
  if (!strong.length) return best;
  strong.sort((p, q) => (outerIsLow ? p.c - q.c : q.c - p.c));
  return inner ? strong[strong.length - 1] : strong[0];
}

const cross = (h, v, hMid, vMid) => {
  // h : y = h.c + h.t (x − hMid) ; v : x = v.c + v.t (y − vMid)
  // x = v.c + v.t (h.c + h.t (x − hMid) − vMid)
  const x = (v.c + v.t * (h.c - h.t * hMid - vMid)) / (1 - v.t * h.t);
  return [x, h.c + h.t * (x - hMid)];
};

/**
 * Coins de la carte (haut-gauche, haut-droit, bas-droit, bas-gauche) dans l'image réduite,
 * ou null. guide = { x, y, w, h } : cadre de visée dans la même image.
 */
export function detectCard(G, guide, { band = 0.2, maxAng = 9, inner = false, thr = 60 } = {}) {
  const { x, y, w: gw, h: gh } = guide;
  const bw = band * gw, bh = band * gh;
  const top = pick(sideLines(G, true, y - bh, y + bh, x + 0.12 * gw, x + 0.88 * gw, maxAng, thr), true, inner);
  const bot = pick(sideLines(G, true, y + gh - bh, y + gh + bh, x + 0.12 * gw, x + 0.88 * gw, maxAng, thr), false, inner);
  const lef = pick(sideLines(G, false, x - bw, x + bw, y + 0.12 * gh, y + 0.88 * gh, maxAng, thr), true, inner);
  const rig = pick(sideLines(G, false, x + gw - bw, x + gw + bw, y + 0.12 * gh, y + 0.88 * gh, maxAng, thr), false, inner);
  if (!top || !bot || !lef || !rig) return null;
  const hMid = x + gw / 2, vMid = y + gh / 2;
  const q = [cross(top, lef, hMid, vMid), cross(top, rig, hMid, vMid), cross(bot, rig, hMid, vMid), cross(bot, lef, hMid, vMid)];
  const d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const wq = (d(q[0], q[1]) + d(q[3], q[2])) / 2, hq = (d(q[0], q[3]) + d(q[1], q[2])) / 2;
  const ratio = wq / hq, area = wq * hq / (gw * gh);
  const cover = Math.min(top.cover, bot.cover, lef.cover, rig.cover);
  const ok = cover >= 0.5 && ratio > 0.62 && ratio < 0.82 && area > 0.55 && area < 1.6;
  return { quad: q, ok, cover, ratio, area };
}

/** Niveaux de gris réduits d'une image RGBA (facteur entier f). */
export function grayDown(rgba, w, h, f) {
  const ow = Math.floor(w / f), oh = Math.floor(h / f), out = new Float32Array(ow * oh), n = f * f;
  for (let oy = 0; oy < oh; oy++) {
    for (let ox = 0; ox < ow; ox++) {
      let s = 0;
      for (let yy = 0; yy < f; yy++) {
        let i = ((oy * f + yy) * w + ox * f) * 4;
        for (let xx = 0; xx < f; xx++, i += 4) s += 0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2];
      }
      out[oy * ow + ox] = s / n;
    }
  }
  return { gray: out, w: ow, h: oh };
}

/** Part de reflet (pixels presque blancs et peu colorés) dans la carte redressée. */
export function glareRatio([r, g, b], x0 = 0.08, y0 = 0.1, x1 = 0.92, y1 = 0.55, W = 128, H = 176) {
  let n = 0, k = 0;
  for (let y = Math.round(y0 * H); y < Math.round(y1 * H); y++) {
    for (let x = Math.round(x0 * W); x < Math.round(x1 * W); x++) {
      const i = y * W + x, mx = Math.max(r[i], g[i], b[i]), mn = Math.min(r[i], g[i], b[i]);
      n++; if (mx > 238 && mx - mn < 22) k++;
    }
  }
  return n ? k / n : 0;
}

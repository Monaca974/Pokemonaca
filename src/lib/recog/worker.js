// Travail du scanner hors du fil principal : chargement de l'index, détection des bords, reconnaissance.
import { unpack, canonFromQuad, recognize, scoreOne, NB, BL, JITTER } from './desc.js';
import { gradients, detectCard, grayDown, glareRatio } from './detect.js';

let IX = null, META = null;
let last = null; // derniers bords trouvés (la carte bouge peu d'une image à l'autre)
const CACHE = 'pm-scan';

async function cachedFetch(url, kind) {
  let cache = null;
  try { cache = await caches.open(CACHE); } catch { /* pas de cache (navigation privée) */ }
  if (cache) {
    const hit = await cache.match(url);
    if (hit) return kind === 'json' ? hit.json() : hit.arrayBuffer();
  }
  const r = await fetch(url);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const total = +r.headers.get('content-length') || 0;
  // progression du téléchargement (premier lancement)
  const reader = r.body.getReader(); const parts = []; let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value); got += value.length;
    if (kind !== 'json') postMessage({ type: 'progress', got, total });
  }
  const blob = new Blob(parts);
  if (cache) { try { await cache.put(url, new Response(blob)); } catch { /* quota */ } }
  return kind === 'json' ? JSON.parse(await blob.text()) : blob.arrayBuffer();
}

async function init() {
  const t = performance.now();
  // la liste des cartes est relue à chaque ouverture (petite), l'index n'est téléchargé que s'il a changé
  let meta;
  try { const r = await fetch('/scan/meta.json', { cache: 'no-cache' }); meta = await r.json(); } catch { meta = null; }
  if (!meta) meta = await cachedFetch('/scan/meta.json', 'json');
  const buf = await cachedFetch(`/scan/${meta.file}`, 'bin');
  // nettoie les anciens index
  try {
    const cache = await caches.open(CACHE);
    for (const req of await cache.keys()) if (/\/scan\/index-/.test(req.url) && !req.url.endsWith(meta.file)) await cache.delete(req);
    await cache.put('/scan/meta.json', new Response(JSON.stringify(meta)));
  } catch { /* rien */ }
  META = meta;
  IX = unpack(new Uint8Array(buf), meta.cards.length);
  postMessage({ type: 'ready', n: meta.cards.length, ms: Math.round(performance.now() - t) });
}

// empreinte d'une carte de l'index (pour savoir si deux cartes ont la même illustration)
function refFeat(c) {
  const blk = new Float32Array(NB * BL), w = new Float32Array(NB), col = new Float32Array(NB * 2);
  for (let i = 0; i < NB * BL; i++) blk[i] = IX.G[c * NB * BL + i] / 127;
  for (let k = 0; k < NB; k++) { w[k] = IX.W[c * NB + k]; col[k * 2] = IX.C[(c * NB + k) * 2]; col[k * 2 + 1] = IX.C[(c * NB + k) * 2 + 1]; }
  return { blk, w, col };
}

function frame({ id, rgba, w, h: hgt, guide, mode, among }) {
  const t = performance.now();
  const px = new Uint8ClampedArray(rgba);
  const f = Math.max(1, Math.round(Math.max(w, hgt) / 480));
  const D = grayDown(px, w, hgt, f);
  const g = { x: guide.x / f, y: guide.y / f, w: guide.w / f, h: guide.h / f };
  const G = gradients(D.gray, D.w, D.h);
  const binder = mode === 'binder';
  const opts = binder ? { band: 0.13, maxAng: 7 } : {};
  const guideQuad = [[guide.x, guide.y], [guide.x + guide.w, guide.y], [guide.x + guide.w, guide.y + guide.h], [guide.x, guide.y + guide.h]];
  const up = (d) => d.quad.map(([x, y]) => [x * f, y * f]);
  // hypothèses de bords : bord le plus extérieur, bord le plus intérieur (pochette, carte voisine), cadre de visée
  const det = detectCard(G, g, opts);
  const hyps = [];
  if (det?.ok) hyps.push({ quad: up(det), det });
  const differs = (d) => !det?.ok || d.quad.some((p, i) => Math.hypot(p[0] - det.quad[i][0], p[1] - det.quad[i][1]) > 2);
  const tryMore = () => {
    const inner = detectCard(G, g, { ...opts, inner: true });
    if (inner?.ok && differs(inner)) hyps.push({ quad: up(inner), det: inner });
    // image floue (bougé, mise au point) : bords moins contrastés
    if (!det?.ok) {
      const soft = detectCard(G, g, { ...opts, thr: 28, band: (opts.band || 0.2) * 1.3 });
      if (soft?.ok) hyps.push({ quad: up(soft), det: soft });
    }
    if (last && id - last.id <= 6) hyps.push({ quad: last.quad, det: null });
    hyps.push({ quad: guideQuad, det: null });
  };
  let best = null;
  const evalHyp = (h) => {
    const canon = canonFromQuad(px, w, hgt, h.quad);
    const res = recognize(canon, IX, { among }).slice(0, 8);
    return { ...h, canon, res, top: res[0]?.s || 0 };
  };
  if (hyps.length) best = evalHyp(hyps[0]);
  if (!best || best.top < 0.95 || binder) {
    const start = hyps.length; tryMore();
    for (const h of hyps.slice(start)) { const r = evalHyp(h); if (!best || r.top > best.top + 0.01) best = r; }
  }
  const quad = best.det ? best.quad : null;
  if (quad && best.top >= 0.9) last = { quad, id };
  const canon = best.canon, res = best.res;
  const glare = glareRatio(canon);
  // cartes à la même illustration que la première (réimpressions) : ressemblance sur tous les blocs > 1
  const f0 = res.length ? refFeat(res[0].c) : null;
  const cands = res.map((x, i) => ({
    i: x.c, id: META.cards[x.c][0], name: META.cards[x.c][1], s: +x.s.toFixed(4),
    twin: i === 0 ? true : scoreOne(f0, IX, x.c, false) > 1.0,
  }));
  postMessage({ type: 'result', id, quad, used: best.quad, cover: best.det?.cover || 0, glare, cands, ms: Math.round(performance.now() - t) });
}

onmessage = async (e) => {
  const m = e.data;
  try {
    if (m.type === 'init') await init();
    else if (m.type === 'frame') { if (!IX) throw new Error('index absent'); frame(m); }
  } catch (err) { postMessage({ type: 'error', id: m.id, message: String(err?.message || err) }); }
};
export { JITTER };

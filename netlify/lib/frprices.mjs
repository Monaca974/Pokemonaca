// Prix des cartes françaises : relevés quotidiens du prix le plus bas des cartes FR sur Cardmarket
// (30 derniers jours), tels que publiés sur les fiches de pkmcards.fr.
import { store } from './common.mjs';
import { pool } from '../../src/lib/tcgdexCore.js';

const UA = 'PokeMonaca/1.0 (collection personnelle)';
let mapCache = null, mapAt = 0;

/** Correspondance carte TCGdex -> fiche pkmcards (public/data/fr-map.json). */
export async function loadFrMap() {
  if (mapCache && Date.now() - mapAt < 6 * 3600e3) return mapCache;
  const base = process.env.URL || process.env.DEPLOY_PRIME_URL || 'https://pokemonaca.netlify.app';
  const r = await fetch(`${base}/data/fr-map.json`);
  if (!r.ok) throw new Error(`fr-map ${r.status}`);
  const j = await r.json();
  mapCache = { cards: j.cards || {}, rev: j.rev || {} };
  mapAt = Date.now();
  return mapCache;
}

const nums = (a) => (a || []).map((x) => (x == null ? null : parseFloat(x))).filter((x) => x > 0);
const median = (a) => { const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
const r2 = (x) => +x.toFixed(2);

/**
 * Écarte les relevés aberrants : un creux net sous le niveau des jours voisins (souvent un exemplaire
 * abîmé, Poor / Played, ou une affaire isolée) ou un pic isolé. Le voisinage suit la tendance, donc une
 * vraie baisse durable est gardée.
 */
export function cleanSeries(v) {
  return v.filter((x, i) => {
    const around = v.slice(Math.max(0, i - 3), i + 4);
    const m = median(around);
    return x >= m * 0.7 && x <= m * 1.6;
  });
}

/** Lit la courbe de prix d'une fiche pkmcards : tendance (médiane 7 j), moyenne 30 j et dernier prix, après filtrage. */
export function parseFrPage(html) {
  const m = html.match(/data-symfony--ux-chartjs--chart-view-value="([^"]+)"/);
  if (!m) return null;
  let chart;
  try {
    chart = JSON.parse(m[1].replace(/&quot;/g, '"').replace(/&#039;/g, "'").replace(/&amp;/g, '&'));
  } catch { return null; }
  const sets = chart?.data?.datasets || [];
  const cm = sets.find((d) => /cardmarket/i.test(d.label));
  const cn = sets.find((d) => /cardnexus/i.test(d.label));
  let src = 'cm', raw = nums(cm?.data), series = cm?.data || [];
  if (!raw.length) { src = 'cn'; raw = nums(cn?.data); series = cn?.data || []; }
  if (!raw.length) return null;
  const v = cleanSeries(raw);
  const kept = v.length ? v : raw;
  const last7 = kept.slice(-7);
  return {
    t: r2(median(last7)), a7: r2(mean(last7)), a30: r2(mean(kept)), l: r2(kept[kept.length - 1]),
    n: raw.length, out: raw.length - kept.length, src, v: 3, d: Date.now(),
    // relevés quotidiens bruts (null = pas d'annonce ce jour-là) et date du dernier, pour la courbe de la fiche
    h: series.map((x) => (x == null || !(parseFloat(x) > 0) ? null : r2(parseFloat(x)))),
    hd: (chart?.data?.labels || []).slice(-1)[0] || null,
  };
}

export async function fetchFrPrice(slug) {
  const r = await fetch(`https://www.pkmcards.fr/cards/${slug}`, { headers: { 'user-agent': UA, accept: 'text/html' }, signal: AbortSignal.timeout(4500) });
  if (!r.ok) throw new Error(`pkmcards ${r.status}`);
  return parseFrPage(await r.text());
}

/** Âge maximal d'un prix FR : 20 h pour les cartes de plus de 5 €, 3 jours pour les autres. */
export const frStale = (fr) => !fr || (!fr.none && (fr.v || 1) < 3) || Date.now() - (fr.d || 0) > ((fr.t || 0) >= 5 ? 20 : 72) * 3600e3;

/**
 * Met à jour les prix FR des cartes demandées dans `prices` (modifié sur place).
 * Renvoie { done, missing, pending, fr: { id: fr } }.
 */
export async function refreshFrPrices(ids, prices, { budgetMs = 8000, concurrency = 3, force = false } = {}) {
  const { cards: map, rev } = await loadFrMap();
  const deadline = Date.now() + budgetMs;
  const todo = ids.filter((id) => map[id] && (force || frStale(prices[id]?.fr)))
    .sort((a, b) => (prices[a]?.fr?.d || 0) - (prices[b]?.fr?.d || 0));
  const out = {};
  // prix FR déjà relevés et encore frais : renvoyés tels quels (l'app qui ne les a pas encore les reçoit sans nouveau relevé)
  for (const id of ids) if (map[id] && !todo.includes(id) && prices[id]?.fr) out[id] = prices[id].fr;
  let done = 0;
  await pool(todo, concurrency, async (id) => {
    try {
      const fr = await fetchFrPrice(map[id]);
      // fiche sans relevé : on note la date pour ne pas la redemander à chaque fois
      const val = fr || { d: Date.now(), none: 1 };
      if (rev[id]) { // version reverse vendue à part : son propre prix FR
        const r = await fetchFrPrice(rev[id]).catch(() => null);
        if (r) { delete r.d; val.r = r; }
      }
      prices[id] = { ...(prices[id] || { f: 0 }), fr: val };
      out[id] = val;
      done++;
    } catch (e) { console.log('fr', id, e.message); }
  }, { deadline });
  return { done, missing: ids.filter((id) => !map[id]).length, pending: todo.length - done, fr: out };
}

/** Enregistre des prix FR dans le cache serveur des prix, sans toucher aux prix Cardmarket. */
export async function saveFr(frs) {
  const s = store();
  const cur = (await s.get('prices')) || {};
  for (const [id, fr] of Object.entries(frs)) {
    if (!cur[id] || (cur[id].fr?.d || 0) <= fr.d) cur[id] = { ...(cur[id] || { f: 0 }), fr };
  }
  await s.setJSON('prices', cur);
  return cur;
}

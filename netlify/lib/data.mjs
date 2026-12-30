import { store, today } from './common.mjs';
import { mergeState, emptyState } from '../../src/lib/merge.js';
import { summarize, compactPrice, qtyOf, unitPrice, DEFAULT_SETTINGS, PRICE_VERSION, registerBaseProducts } from '../../src/lib/value.js';
import { variantsOf } from '../../src/lib/variants.js';
import { fetchCardAny, pool } from '../../src/lib/tcgdexCore.js';

export async function loadState() {
  return (await store().get('state')) || emptyState();
}

export async function saveChanges(changes) {
  const merged = mergeState(await loadState(), changes);
  await store().setJSON('state', merged);
  return merged;
}

export async function loadPrices() {
  return (await store().get('prices')) || {};
}

export async function mergePrices(incoming) {
  const cur = await loadPrices();
  for (const [id, pe] of Object.entries(incoming || {})) {
    if (!pe) continue;
    const old = cur[id];
    const fr = (pe.fr?.d || 0) >= (old?.fr?.d || 0) ? pe.fr : old?.fr;
    const base = !old || (pe.f || 0) >= (old.f || 0) ? pe : old;
    cur[id] = fr ? { ...base, fr } : base;
  }
  await store().setJSON('prices', cur);
  return cur;
}

/** Enregistre (ou remplace) le point du jour dans l'historique de valeur. */
export async function snapshot(state, prices, sealedPrices) {
  if (!sealedPrices) sealedPrices = ((await store().get('cm-sealed')) || {}).prices || {};
  const s = summarize(state, prices, sealedPrices);
  const hist = (await store().get('history')) || [];
  const d = today();
  const point = {
    d, total: +s.total.toFixed(2), cards: +s.cardsValue.toFixed(2), sealed: +s.sealedValue.toFixed(2),
    cost: +(s.cardsCost + s.sealedCost).toFixed(2), costed: +s.costedValue.toFixed(2), n: s.cards,
  };
  const i = hist.findIndex((h) => h.d === d);
  if (i >= 0) hist[i] = point; else hist.push(point);
  hist.sort((a, b) => a.d.localeCompare(b.d));
  await store().setJSON('history', hist);
  return point;
}

/** Rafraîchit depuis TCGdex les prix des cartes possédées, les plus anciens d'abord. */
/** Cartes dont on suit le prix : possédées et en wishlist. */
export function trackedIds(state) {
  const wanted = Object.values(state.lists || {}).filter((l) => (l.kind === 'wish' || l.kind === 'cart') && !l.del).map((l) => l.id);
  return [...new Set([...Object.entries(state.cards || {}).filter(([, e]) => qtyOf(e) > 0).map(([id]) => id), ...wanted])];
}

export async function refreshOwnedPrices(state, prices, { budgetMs = 18000, maxAgeMs = 20 * 3600e3 } = {}) {
  const deadline = Date.now() + budgetMs;
  registerBaseProducts(prices);
  const wanted = Object.values(state.lists || {}).filter((l) => (l.kind === 'wish' || l.kind === 'cart') && !l.del).map((l) => l.id);
  const ids = [...new Set([...Object.entries(state.cards || {}).filter(([, e]) => qtyOf(e) > 0).map(([id]) => id), ...wanted])]
    .filter((id) => Date.now() - (prices[id]?.f || 0) > maxAgeMs || (prices[id]?.k || 1) < PRICE_VERSION)
    .sort((a, b) => (prices[a]?.f || 0) - (prices[b]?.f || 0));
  let done = 0;
  await pool(ids, 6, async (id) => {
    const d = await fetchCardAny(id, { tries: 2 });
    if (d) { const fr = prices[id]?.fr; prices[id] = compactPrice(d, variantsOf(d)); if (fr) prices[id].fr = fr; done++; }
  }, { deadline });
  return { done, pending: ids.length - done };
}

/** Cartes de la wishlist dont le prix est passé sous le prix cible (une alerte par carte et par prix). */
export async function wishAlerts(state, prices) {
  const s = store();
  const sent = (await s.get('alerts-sent')) || {};
  const settings = { ...DEFAULT_SETTINGS, ...(state.settings || {}) };
  const hits = [];
  for (const w of Object.values(state.lists || {})) {
    if (w.kind !== 'wish' || w.del || !(w.target > 0)) continue;
    const p = unitPrice(prices[w.id], w.vk, w.vt, settings.priceField);
    if (p == null || p > w.target) { delete sent[w.id]; continue; }
    if (sent[w.id] && sent[w.id] <= p + 0.005) continue; // déjà prévenu à ce prix ou moins
    sent[w.id] = p;
    hits.push({ ...w, price: p });
  }
  await s.setJSON('alerts-sent', sent);
  return hits;
}

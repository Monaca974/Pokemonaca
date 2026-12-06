import { store, today } from './common.mjs';
import { mergeState, emptyState } from '../../src/lib/merge.js';
import { summarize, compactPrice, qtyOf } from '../../src/lib/value.js';
import { variantsOf } from '../../src/lib/variants.js';
import { fetchJSON, pool } from '../../src/lib/tcgdexCore.js';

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
    if (pe && (!cur[id] || (pe.f || 0) >= (cur[id].f || 0))) cur[id] = pe;
  }
  await store().setJSON('prices', cur);
  return cur;
}

/** Enregistre (ou remplace) le point du jour dans l'historique de valeur. */
export async function snapshot(state, prices) {
  const s = summarize(state, prices);
  const hist = (await store().get('history')) || [];
  const d = today();
  const point = {
    d, total: +s.total.toFixed(2), cards: +s.cardsValue.toFixed(2), sealed: +s.sealedValue.toFixed(2),
    cost: +(s.cardsCost + s.sealedCost).toFixed(2), n: s.cards,
  };
  const i = hist.findIndex((h) => h.d === d);
  if (i >= 0) hist[i] = point; else hist.push(point);
  hist.sort((a, b) => a.d.localeCompare(b.d));
  await store().setJSON('history', hist);
  return point;
}

/** Rafraîchit depuis TCGdex les prix des cartes possédées, les plus anciens d'abord. */
export async function refreshOwnedPrices(state, prices, { budgetMs = 18000, maxAgeMs = 20 * 3600e3 } = {}) {
  const deadline = Date.now() + budgetMs;
  const ids = Object.entries(state.cards || {})
    .filter(([id, e]) => qtyOf(e) > 0 && Date.now() - (prices[id]?.f || 0) > maxAgeMs)
    .map(([id]) => id)
    .sort((a, b) => (prices[a]?.f || 0) - (prices[b]?.f || 0));
  let done = 0;
  await pool(ids, 6, async (id) => {
    const d = await fetchJSON(`/cards/${encodeURIComponent(id)}`, { tries: 2 });
    if (d) { prices[id] = compactPrice(d, variantsOf(d)); done++; }
  }, { deadline });
  return { done, pending: ids.length - done };
}

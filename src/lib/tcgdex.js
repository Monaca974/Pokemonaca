// Catalogue TCGdex côté app, avec cache IndexedDB (fonctionne hors ligne une fois chargé).
import { get, set, del, keys } from 'idb-keyval';
import { fetchJSON, pool, EXCLUDED_SERIES, setIdOf } from './tcgdexCore.js';

const H = 3600e3;
const mem = new Map();

async function cached(key, maxAge, loader, { force = false } = {}) {
  const m = mem.get(key);
  if (!force && m && Date.now() - m.at < maxAge) return m.data;
  let stored = null;
  try { stored = await get(key); } catch { /* IndexedDB indisponible */ }
  if (!force && stored && Date.now() - stored.at < maxAge) {
    mem.set(key, stored);
    return stored.data;
  }
  try {
    const data = await loader();
    const rec = { at: Date.now(), data };
    mem.set(key, rec);
    try { await set(key, rec); } catch { /* quota */ }
    return data;
  } catch (e) {
    if (stored) { mem.set(key, stored); return stored.data; } // hors ligne : on garde l'ancien
    throw e;
  }
}

/** Blocs (séries) avec leurs sets, du plus récent au plus ancien. */
export function getTree(opts) {
  return cached('tree', 24 * H, async () => {
    const list = (await fetchJSON('/series')).filter((s) => !EXCLUDED_SERIES.includes(s.id));
    const out = [];
    await pool(list, 4, async (s) => {
      const d = await fetchJSON(`/series/${s.id}`);
      if (d) out.push({ id: d.id, name: d.name, logo: d.logo || null, releaseDate: d.releaseDate || '', sets: d.sets || [] });
    });
    if (out.length < list.length) throw new Error('Catalogue incomplet, réessaie dans un instant');
    return out.sort((a, b) => b.releaseDate.localeCompare(a.releaseDate));
  }, opts);
}

let indexCache = null;
/** Index setId -> { set, serie } construit depuis l'arbre. */
export function setIndex(tree) {
  if (indexCache?.tree === tree) return indexCache.idx;
  const idx = {};
  for (const s of tree || []) {
    s.sets.forEach((st, i) => {
      idx[st.id] = { ...st, order: i, serieId: s.id, serieName: s.name, serieLogo: s.logo };
    });
  }
  indexCache = { tree, idx };
  return idx;
}

export const getSet = (id, opts) => cached(`set:${id}`, 24 * H, () => fetchJSON(`/sets/${encodeURIComponent(id)}`), opts);

/** Détail d'une carte (variantes, prix…). maxAge court pour des prix frais. */
export const getCard = (id, maxAge = 72 * H, opts) =>
  cached(`card:${id}`, maxAge, () => fetchJSON(`/cards/${encodeURIComponent(id)}`), opts);

/** Toutes les cartes FR (version courte) pour la recherche ; ~2 Mo, mis en cache 7 jours. */
export const getAllCards = (opts) => cached('allcards', 7 * 24 * H, () => fetchJSON('/cards'), opts);

export async function clearCatalogCache() {
  mem.clear();
  try { for (const k of await keys()) if (/^(tree|set:|card:|allcards)/.test(String(k))) await del(k); } catch { /* rien */ }
}

/** URL d'image (qualité low|high) avec repli sur la version anglaise si la carte FR n'a pas de scan. */
export function cardImage(card, q = 'low', idx) {
  if (card?.image) return `${card.image}/${q}.webp`;
  const sid = card?.s || (card?.id ? setIdOf(card.id) : null);
  const serie = idx?.[sid]?.serieId;
  const local = card?.l || card?.localId;
  if (serie && sid && local) return `https://assets.tcgdex.net/en/${serie}/${sid}/${local}/${q}.webp`;
  return null;
}

export const englishFallback = (url) => (url && url.includes('/fr/') ? url.replace('/fr/', '/en/') : null);

export function logoUrl(base, ext = 'webp') {
  return base ? `${base}.${ext}` : null;
}

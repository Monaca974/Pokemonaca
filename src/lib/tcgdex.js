// Catalogue TCGdex côté app, avec cache IndexedDB (fonctionne hors ligne une fois chargé),
// complété par public/data/extras.json (sous-ensembles, sets et cartes absents, images de secours).
import { get, set, del, keys } from 'idb-keyval';
import { fetchJSON, fetchCardAny, pool, EXCLUDED_SERIES, setIdOf, API_EN } from './tcgdexCore.js';
import SET_DATES from '../../public/data/set-dates.json';

const H = 3600e3;
const mem = new Map();

export async function cached(key, maxAge, loader, { force = false } = {}) {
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

// ---------- Compléments ----------
let EX = { fr: {}, parents: {}, hide: [], sets: {}, cards: {}, img: {} };
let EXB = {}; // fiches courtes des cartes complémentaires
let extrasPromise = null;
export function getExtras() {
  return (extrasPromise ||= cached('extras', 6 * H, async () => {
    const r = await fetch('/data/extras.json', { cache: 'no-cache' });
    if (!r.ok) throw new Error('extras');
    return r.json();
  }).then((x) => {
    EX = x;
    EXB = {};
    for (const s of Object.values(x.sets || {})) for (const c of s.cards) EXB[c.id] = c;
    for (const list of Object.values(x.cards || {})) for (const c of list) EXB[c.id] = c;
    return x;
  }).catch(() => EX));
}

/** Cartes ajoutées par les compléments (pour la recherche). */
export function extraCards() {
  const out = [];
  for (const s of Object.values(EX.sets || {})) out.push(...s.cards);
  for (const list of Object.values(EX.cards || {})) out.push(...list);
  return out;
}

// Blocs masqués dans l'app (cartes hors extensions classiques)
const HIDDEN_SERIES = ['misc', 'pop', 'tk'];
// Logos absents du catalogue : logos français hébergés avec l'app, sinon logo anglais
const LOGOS = {
  me06: '/logos/me06.webp',
  '30th': '/logos/30th.webp',
  '30th-c': '/logos/30th.webp',
  base1: 'https://assets.tcgdex.net/en/base/base1/logo',
};

function applyExtras(raw, ex) {
  const tree = raw.filter((s) => !HIDDEN_SERIES.includes(s.id)).map((s) => ({
    ...s,
    // le bloc « Base » prend le logo du Set de Base (TCGdex donne celui de Jungle)
    ...(s.id === 'base' ? { logo: LOGOS.base1 } : {}),
    sets: s.sets.filter((st) => !ex.hide?.includes(st.id)).map((st) => {
      const o = ex.parents?.[st.id] ? { ...st, parent: ex.parents[st.id] } : st;
      return !o.logo && LOGOS[o.id] ? { ...o, logo: LOGOS[o.id] } : o;
    }),
  }));
  for (const es of Object.values(ex.sets || {})) {
    const serie = tree.find((s) => s.id === es.serie);
    if (!serie || serie.sets.some((x) => x.id === es.id)) continue;
    const item = { id: es.id, name: es.name, logo: es.logo, symbol: es.symbol, cardCount: es.cardCount, lang: es.lang, extra: true };
    const i = es.after ? serie.sets.findIndex((x) => x.id === es.after) : -1;
    if (i >= 0) serie.sets.splice(i + 1, 0, item); else serie.sets.unshift(item);
  }
  return tree;
}

/** Blocs (séries) avec leurs sets, du plus récent au plus ancien. */
export async function getTree(opts) {
  const [raw, ex] = await Promise.all([
    cached('tree', 24 * H, async () => {
      const list = (await fetchJSON('/series')).filter((s) => !EXCLUDED_SERIES.includes(s.id));
      const out = [];
      await pool(list, 4, async (s) => {
        const d = await fetchJSON(`/series/${s.id}`);
        if (d) out.push({ id: d.id, name: d.name, logo: d.logo || null, releaseDate: d.releaseDate || '', sets: d.sets || [] });
      });
      if (out.length < list.length) throw new Error('Catalogue incomplet, réessaie dans un instant');
      return out.sort((a, b) => b.releaseDate.localeCompare(a.releaseDate));
    }, opts),
    getExtras(),
  ]);
  return applyExtras(raw, ex);
}

let indexCache = null;
/** Index setId -> { set, serie, parent, children } construit depuis l'arbre. */
export function setIndex(tree) {
  if (indexCache?.tree === tree) return indexCache.idx;
  const idx = {};
  (tree || []).forEach((s, si) => {
    s.sets.forEach((st, i) => {
      // date de sortie : celle du set si connue, sinon relevé intégré, sinon début du bloc + rang dans le bloc (ordre de sortie)
      const rel = st.releaseDate || SET_DATES[st.id] || '';
      const relT = Date.parse(rel) || ((Date.parse(s.releaseDate || '') || 0) + i * 864e5);
      idx[st.id] = { ...st, releaseDate: rel, relT, order: i, serieRank: si, serieId: s.id, serieName: s.name, serieLogo: s.logo, children: [] };
    });
  });
  for (const st of Object.values(idx)) if (st.parent && idx[st.parent]) idx[st.parent].children.push(st.id);
  indexCache = { tree, idx };
  return idx;
}

/** Set + éventuelles cartes complémentaires. */
export async function getSet(id, opts) {
  await getExtras();
  const es = EX.sets?.[id];
  if (es) return { ...es, serie: { id: es.serie }, cards: es.cards, _local: true }; // set intégré à l'app : toujours là hors ligne
  const d = await cached(`set:${id}`, 24 * H, () => fetchJSON(`/sets/${encodeURIComponent(id)}`), opts);
  const add = EX.cards?.[id];
  if (!d || !add?.length) return d;
  const have = new Set(d.cards.map((c) => c.localId));
  return { ...d, cards: [...d.cards, ...add.filter((c) => !have.has(c.localId))] };
}

/** Détail d'une carte (variantes, prix…). Repli sur la version anglaise si absente en FR. */
export async function getCard(id, maxAge = 72 * H, opts) {
  const d = await cached(`card:${id}`, maxAge, () => fetchCardAny(id), opts);
  const b = EXB[id];
  if (d && d.lang === 'en' && b) return { ...d, name: b.name, image: b.image || d.image };
  return d;
}

/** Toutes les cartes FR (version courte) pour la recherche ; ~2 Mo, mis en cache 7 jours. */
export const getAllCards = (opts) => cached('allcards', 7 * 24 * H, () => fetchJSON('/cards'), opts);

export async function clearCatalogCache() {
  mem.clear();
  extrasPromise = null;
  try { for (const k of await keys()) if (/^(tree|set:|card:|allcards|extras|searchdata)/.test(String(k))) await del(k); } catch { /* rien */ }
}

/** URL d'une image de secours (pokemontcg.io / scrydex) pour une carte sans scan TCGdex. */
function backupImage(id, q) {
  const v = EX.img?.[id];
  if (!v) return null;
  if (v.startsWith('http')) return q === 'high' ? v.replace(/\/small$/, '/large') : v;
  return `https://images.pokemontcg.io/${v}${q === 'high' ? '_hires' : ''}.png`;
}

/** Images que TCGdex annonce mais ne sert pas (404), ou n'a pas : scans servis par l'app ou image de secours. */
const IMG_FIX = {
  '30th-R': '/cards/30th-R.webp', // Mew R/RGB, scan FR
  '30th-G': '/cards/30th-G.webp', // Mew G/RGB, scan FR
  '30th-B': '/cards/30th-B.webp', // Mew B/RGB, scan FR
  '30th-c-022': 'https://images.scrydex.com/pokemon/me55c-106p/small', // Palkia NIV.X, Collection Classique
};

/** URL d'image (qualité low|high) avec replis : scan FR, scan EN, image de secours. */
export function cardImage(card, q = 'low', idx) {
  const fix = card?.id && IMG_FIX[card.id];
  if (fix) return fix.startsWith('/') ? fix : q === 'high' ? fix.replace(/\/small$/, '/large') : fix;
  if (card?.image) return `${card.image}/${q}.webp`;
  const id = card?.id;
  if (id && EX.fr?.[id]) return `https://assets.tcgdex.net/fr/${EX.fr[id]}/${q}.webp`;
  const backup = id && backupImage(id, q);
  if (backup) return backup;
  const sid = card?.s || (id ? setIdOf(id) : null);
  const serie = idx?.[sid]?.serieId;
  const local = card?.l || card?.localId;
  if (serie && sid && local) return `https://assets.tcgdex.net/en/${serie}/${sid}/${local}/${q}.webp`;
  return null;
}

export const englishFallback = (url) => (url && url.includes('assets.tcgdex.net/fr/') ? url.replace('/fr/', '/en/') : null);

export function logoUrl(base, ext = 'webp') {
  return base ? `${base}.${ext}` : null;
}

/** Nom anglais d'une carte (Cardmarket nomme les cartes Pokémon en anglais). */
export const getEnName = (id) =>
  cached(`en:${id}`, 30 * 24 * H, async () => (await fetchJSON(`${API_EN}/cards/${encodeURIComponent(id)}`, { tries: 2 }))?.name || null).catch(() => null);

/** Lien vers la carte sur Cardmarket (site en français), filtré sur les annonces FR en état Good ou mieux quand la fiche est retrouvée. */
export function cardmarketCardUrl(name, idProduct, cardId) {
  const q = new URLSearchParams();
  if (cardId) q.set('c', cardId);
  if (idProduct) q.set('p', idProduct);
  q.set('n', name || '');
  return `/api/cm-link?${q}`;
}

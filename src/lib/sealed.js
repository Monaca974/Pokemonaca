// Catalogue des produits scellés : modèles standards par set selon l'époque, + produits ajoutés à la main.

export const TYPES = {
  display: { label: 'Display 36 boosters', group: 'displays' },
  demidisplay: { label: 'Demi-display 18 boosters', group: 'displays' },
  etb: { label: "Coffret Dresseur d'Élite (ETB)", group: 'coffrets' },
  upc: { label: 'Coffret Ultra-Premium', group: 'coffrets' },
  coffret: { label: 'Coffret / Collection', group: 'coffrets' },
  tin: { label: 'Pokébox / Tin', group: 'coffrets' },
  bundle: { label: 'Bundle 6 boosters', group: 'petits' },
  tripack: { label: 'Tripack 3 boosters', group: 'petits' },
  blister: { label: 'Blister 1 booster', group: 'petits' },
  booster: { label: 'Booster', group: 'petits' },
  kitap: { label: "Kit d'Avant-Première", group: 'petits' },
  minitin: { label: 'Mini Tin', group: 'petits' },
  deck: { label: 'Deck à thème / Starter', group: 'petits' },
  kit: { label: 'Kit du dresseur', group: 'petits' },
  autre: { label: 'Carton, display ou lot de produits', group: 'displays' },
};

export const GROUPS = { displays: 'Displays et cartons', coffrets: 'ETB et coffrets', petits: 'Petits produits' };

// Extensions « spéciales » : pas de display 36, mais ETB, coffrets, tripacks…
const SPECIAL = new Set([
  'g1', 'dc1', 'sm3.5', 'sm7.5', 'sm115', 'det1', 'swsh3.5', 'swsh4.5', 'cel25', 'swsh10.5', 'swsh12.5',
  'sv03.5', 'sv04.5', 'sv06.5', 'sv08.5', 'sv10.5w', 'sv10.5b', 'me02.5', '30th', 'col1', 'dv1', 'xy0',
]);
const NO_SEALED_SERIES = new Set(['mc', 'misc']);
const NO_SEALED_SETS = new Set(['basep', 'wp', 'np', 'dpp', 'hgssp', 'bwp', 'xyp', 'smp', 'swshp', 'svp', 'mep', 'sve', 'mee', 'rc', 'jumbo', 'xya', 'fut2020', 'bog', 'ru1', 'ex5.5', 'si1', 'mfb']);
const isPromoOrEnergy = (id) => NO_SEALED_SETS.has(id);

/** Modèles de produits proposés pour un set (liste de types). */
export function lineup(set) {
  const id = set.id, serie = set.serieId;
  if (set.parent || NO_SEALED_SERIES.has(serie) || isPromoOrEnergy(id)) return [];
  if (serie === 'tk') return ['kit'];
  if (serie === 'pop') return ['booster'];
  if (['me', 'sv'].includes(serie)) {
    return SPECIAL.has(id)
      ? ['etb', 'upc', 'coffret', 'tin', 'minitin', 'bundle', 'tripack', 'blister', 'booster']
      : ['display', 'etb', 'kitap', 'coffret', 'tin', 'minitin', 'bundle', 'tripack', 'blister', 'booster'];
  }
  if (serie === 'swsh') {
    return SPECIAL.has(id)
      ? ['etb', 'upc', 'coffret', 'tin', 'tripack', 'blister', 'booster']
      : ['display', 'demidisplay', 'etb', 'kitap', 'coffret', 'tin', 'tripack', 'blister', 'booster'];
  }
  if (['sm', 'xy'].includes(serie)) {
    return SPECIAL.has(id)
      ? ['etb', 'coffret', 'tin', 'tripack', 'blister', 'booster']
      : ['display', 'etb', 'coffret', 'tin', 'tripack', 'blister', 'deck', 'booster'];
  }
  if (['bw', 'col', 'hgss', 'pl', 'dp'].includes(serie)) {
    return SPECIAL.has(id) ? ['coffret', 'tin', 'blister', 'booster'] : ['display', 'coffret', 'tin', 'tripack', 'blister', 'deck', 'booster'];
  }
  return ['display', 'deck', 'blister', 'booster']; // EX, e-Card, Neo, Wizards
}

export const productId = (setId, type) => `${setId}:${type}`;

export function productName(type, setName) {
  return `${TYPES[type]?.label || 'Produit'}${setName ? ` · ${setName}` : ''}`;
}

/** Recherche Cardmarket pour un produit scellé. */
export function cardmarketSealedUrl(name) {
  const q = name.replace(/\(ETB\)|·/g, ' ').replace(/\s+/g, ' ').trim();
  return `https://www.cardmarket.com/fr/Pokemon/Products/Search?searchString=${encodeURIComponent(q)}`;
}

// ---------- Catalogue complet (Cardmarket, noms traduits) ----------
let catalogPromise = null;
export function getSealedCatalog() {
  return (catalogPromise ||= fetch('/data/sealed-catalog.json', { cache: 'no-cache' })
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => { catalogPromise = null; return null; }));
}

export const genericSetId = (serieId) => `x-${serieId}`;

/** Produits d'un set : catalogue complet si disponible, sinon modèles standards. */
export function productsFor(st, catalog) {
  const list = st.generic ? catalog?.generic?.[st.serieId] : catalog?.sets?.[st.id];
  if (list?.length) {
    return list.map((x) => ({ id: x.id, p: x.p, s: st.generic ? null : st.id, type: x.t, short: x.n, n: st.generic ? x.n : `${x.n} · ${st.name}`, en: x.en, img: x.img || null }));
  }
  if (st.generic) return [];
  return lineup(st).map((type) => ({ id: productId(st.id, type), s: st.id, type, n: productName(type, st.name), short: TYPES[type].label }));
}

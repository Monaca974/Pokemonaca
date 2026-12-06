// Variantes d'une carte à partir des données TCGdex (variants_detailed, sinon variants).
// Module partagé entre l'app et les fonctions Netlify : pas de dépendance navigateur.

const slug = (s) =>
  String(s)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

const TYPE_LABEL = { normal: 'Normale', holo: 'Holo', reverse: 'Reverse' };
const FOIL_LABEL = { pokeball: 'Poké Ball', masterball: 'Master Ball', tinsel: 'pailletée', league: 'Ligue' };
const STAMP_LABEL = { '1re-edition': '1re Édition', '30th-pokeday': 'Pokémon Day 30 ans' };
const TYPE_ORDER = { normal: 0, holo: 1, reverse: 2 };

function niceFoil(f) {
  return FOIL_LABEL[slug(f).replace(/-/g, '')] || f;
}
function niceStamp(s) {
  return STAMP_LABEL[slug(s)] || s.replace(/-/g, ' ');
}

/** Liste des variantes { key, label, type, pid } d'un détail de carte TCGdex. */
export function variantsOf(detail) {
  if (!detail) return [];
  const out = [];
  const seen = {};
  const push = (v) => {
    let key = v.key;
    if (seen[key]) {
      seen[key] += 1;
      key = `${key}-${seen[v.key]}`;
      v = { ...v, key, label: `${v.label} (${seen[v.key]})` };
    } else seen[key] = 1;
    out.push(v);
  };
  const vd = detail.variants_detailed;
  if (Array.isArray(vd) && vd.length) {
    for (const [rawIndex, v] of vd.entries()) {
      const type = slug(v.type || 'normal');
      const parts = [type, v.subtype, v.foil, ...(v.stamp || [])].filter(Boolean);
      const key = parts.map(slug).join('-');
      let label = TYPE_LABEL[type] || v.type;
      const extra = [];
      if (v.foil) extra.push(niceFoil(v.foil));
      if (v.subtype) extra.push(v.subtype);
      for (const s of v.stamp || []) extra.push(niceStamp(s));
      if (extra.length) label += ' ' + extra.join(' · ');
      push({ key, label, type, rawIndex, pid: v.pricing?.cardmarket?.idProduct || null, special: parts.length > 1 });
    }
  } else {
    const b = detail.variants || {};
    if (b.normal) push({ key: 'normal', label: 'Normale', type: 'normal' });
    if (b.holo) push({ key: 'holo', label: 'Holo', type: 'holo' });
    if (b.reverse) push({ key: 'reverse', label: 'Reverse', type: 'reverse' });
    if (b.firstEdition) push({ key: 'holo-1re-edition', label: 'Holo 1re Édition', type: 'holo', special: true });
    if (b.wPromo) push({ key: 'normal-promo-w', label: 'Promo W', type: 'normal', special: true });
    if (!out.length) push({ key: 'normal', label: 'Normale', type: 'normal' });
  }
  return out.sort((a, b) => (a.special ? 1 : 0) - (b.special ? 1 : 0) || (TYPE_ORDER[a.type] ?? 9) - (TYPE_ORDER[b.type] ?? 9));
}

/** Type (normal/holo/reverse) déduit d'une clé de variante (utile côté serveur sans détail). */
export function typeOfKey(key) {
  const t = String(key).split('-')[0];
  return TYPE_ORDER[t] !== undefined ? t : 'normal';
}

/** Libellé court pour une variante personnalisée créée par l'utilisateur. */
export function customVariant(label) {
  const key = 'custom-' + slug(label);
  return { key, label, type: /reverse/i.test(label) ? 'reverse' : /holo/i.test(label) ? 'holo' : 'normal', custom: true };
}

export { slug };

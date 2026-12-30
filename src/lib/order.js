// Ordre « master set » des cartes d'une extension, comme sur Pokécardex :
// le set principal par numéro, puis les sous-ensembles (galeries, collection classique…) à la suite,
// puis les cartes spéciales sans numéro (ex. Mew R, G, B des 30 ans).
import { cmpLocal } from './format.js';

// Ordre propre à certains sous-ensembles (numéros TCGdex → ordre Pokécardex)
const CUSTOM = {
  '30th-c': ['014', '001', '005', '015', '007', '024', '029', '002', '006', '025', '003', '022', '010', '011', '018',
    '019', '020', '021', '016', '004', '023', '009', '017', '013', '008', '028', '012', '026', '027', '030'],
};
// Cartes spéciales sans numéro, dans l'ordre voulu
const LETTERS = { '30th': ['R', 'G', 'B'] };
// Préfixe affiché devant le numéro des cartes d'un sous-ensemble intégré au set
const PREFIX = { '30th-c': 'CC', 'cel25cc': 'CC' };

const isNum = (s) => /^\d+$/.test(String(s));

/** Clé de tri : [rang du groupe, rang dans le groupe] ; à comparer avec cmpOrder. */
export function orderKey(parentId, children, setId, localId) {
  if (setId !== parentId) {
    const g = 1 + Math.max(0, children.indexOf(setId));
    const custom = CUSTOM[setId];
    return [g, custom && custom.includes(localId) ? custom.indexOf(localId) : 1000, localId];
  }
  if (isNum(localId)) return [0, 0, localId];
  const letters = LETTERS[setId];
  return [100, letters && letters.includes(localId) ? letters.indexOf(localId) : 1000, localId];
}

export function cmpOrder(a, b) {
  return a[0] - b[0] || a[1] - b[1] || cmpLocal(a[2], b[2]);
}

/** Numéro affiché (avec préfixe pour un sous-ensemble intégré, ex. « CC 004 »). */
export const displayNum = (setId, localId) => {
  const p = PREFIX[setId];
  if (!p) return localId;
  const l = String(localId ?? '');
  // déjà préfixé par la source (« CC002 ») : on remet seulement l'espace, jamais « CC CC002 »
  const m = l.match(new RegExp(`^${p}\\s?(.*)$`, 'i'));
  return m ? `${p} ${m[1]}` : `${p} ${l}`;
};

const FIRST_ED = /(^|-)1re-edition(-|$)/;

/** Catégorie de version d'une variante, pour les filtres : Normale, Holo, Reverse, 1re édition, Sans ombre, ou variante spéciale. */
export function versionCat(v) {
  if (FIRST_ED.test(v.key)) return { id: '1ed', label: '1re édition' };
  if (/sans-ombre/.test(v.key)) return { id: 'shadowless', label: 'Sans ombre' };
  if (v.special || v.custom) return { id: `x:${v.key}`, label: v.short || v.label };
  return { id: v.type, label: { normal: 'Normale', holo: 'Holo', reverse: 'Reverse' }[v.type] || v.label };
}

// Cartes bonus : visibles dans le set mais hors pourcentage et hors total (ex. Mew R, G, B des 30 ans)
export const BONUS = { '30th': ['30th-R', '30th-G', '30th-B'] };
const BONUS_IDS = new Set(Object.values(BONUS).flat());
export const isBonus = (cardId) => BONUS_IDS.has(cardId);
export const bonusCount = (setId) => (BONUS[setId] || []).length;

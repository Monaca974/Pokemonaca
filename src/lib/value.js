import { isBonus } from './order.js';
// Prix et valeur de la collection. Module partagé app + fonctions Netlify.
import { typeOfKey } from './variants.js';
import { FIRST_ED_RATIO, FIRST_ED_DEFAULT } from './editions.js';

/** Version du format des prix : une entrée plus ancienne est recalculée. */
export const PRICE_VERSION = 2;

export const PRICE_FIELDS = {
  trend: { label: 'Prix tendance', short: 'Tendance', k: 't' },
  avg30: { label: 'Moyenne 30 jours', short: 'Moy. 30 j', k: 'a30' },
  low: { label: 'Prix le plus bas', short: 'Plus bas', k: 'l' },
};

export const CONDITIONS = [
  { k: 'M', label: 'Mint', coef: 1 },
  { k: 'NM', label: 'Near Mint', coef: 1 },
  { k: 'EX', label: 'Excellent', coef: 0.85 },
  { k: 'GD', label: 'Good', coef: 0.7 },
  { k: 'LP', label: 'Light Played', coef: 0.55 },
  { k: 'PL', label: 'Played', coef: 0.4 },
  { k: 'PO', label: 'Poor', coef: 0.25 },
];
const COEF = Object.fromEntries(CONDITIONS.map((c) => [c.k, c.coef]));

export const GRADERS = ['PSA', 'PCA', 'CGC', 'CCC', 'BGS', 'Collect Aura', 'SGC', 'CGG', 'AOG', 'Autre'];
/** Nom affiché d'une société (la clé enregistrée reste courte). */
export const GRADER_LABEL = { BGS: 'Beckett (BGS)' };

// Échelles de notation de chaque société (d'après leurs sites). k : clé enregistrée, n : valeur, w : mention,
// l : étiquette spéciale (gold, black, silver). Les mentions spéciales (Pristine, Black Label…) passent avant le 10 simple.
const o = (k, n, w, l) => ({ k, n, w, l: l || null });
const halfLadder = (names, from, to) => { // demi-points de `from` à `to` (inclus)
  const out = [];
  for (let n = to; n >= from - 1e-9; n -= 0.5) out.push(o(String(n), n, names[String(n)] || ''));
  return out;
};
const US_NAMES = { 9: 'Mint', 8.5: 'NM-MT+', 8: 'NM-MT', 7.5: 'NM+', 7: 'Near Mint', 6.5: 'EX-MT+', 6: 'EX-MT', 5.5: 'EX+', 5: 'Excellent',
  4.5: 'VG-EX+', 4: 'VG-EX', 3.5: 'VG+', 3: 'Very Good', 2.5: 'Good+', 2: 'Good', 1.5: 'Fair', 1: 'Poor' };
export const GRADE_SCALES = {
  // PSA : 10 sans demi-point au-dessus de 9 ; demi-points de 1,5 à 8,5
  PSA: [o('10', 10, 'Gem Mint'), ...halfLadder(US_NAMES, 1, 9).filter((g) => g.n !== 9.5)],
  // CGC Cards : Pristine 10 (étiquette dorée), Gem Mint 10, puis demi-points de 9,5 à 1
  CGC: [o('10P', 10, 'Pristine', 'gold'), o('10', 10, 'Gem Mint'),
    ...halfLadder({ 9.5: 'Mint+', 9: 'Mint', 8.5: 'NM/Mint+', 8: 'NM/Mint', 7.5: 'Near Mint+', 7: 'Near Mint', 6.5: 'Ex/NM+', 6: 'Ex/NM',
      5.5: 'Excellent+', 5: 'Excellent', 4.5: 'VG/Ex+', 4: 'VG/Ex', 3.5: 'Very Good+', 3: 'Very Good', 2.5: 'Good+', 2: 'Good', 1.5: 'Fair', 1: 'Poor' }, 1, 9.5)],
  // Beckett : Black Label (quatre sous-notes à 10), Pristine 10 et Gem Mint 9,5 en doré, le reste en argenté
  BGS: [o('10B', 10, 'Pristine', 'black'), o('10', 10, 'Pristine', 'gold'), o('9.5', 9.5, 'Gem Mint', 'gold'),
    ...halfLadder(US_NAMES, 1, 9).map((g) => ({ ...g, l: 'silver' }))],
  // SGC : Pristine 10 (étiquette dorée), Gem Mint 10, puis demi-points de 9,5 à 1
  SGC: [o('10P', 10, 'Pristine', 'gold'), o('10', 10, 'Gem Mint'), ...halfLadder({ ...US_NAMES, 9.5: 'Mint+' }, 1, 9.5)],
  // CCC : Black Label (tout à 10), Gold Label (trois 10 et un 9,5), Gem Mint 10 ; seuls 9,5 et 8,5 en demi-points
  CCC: [o('10B', 10, 'Pristine', 'black'), o('10G', 10, 'Pristine', 'gold'), o('10', 10, 'Gem Mint'), o('9.5', 9.5, 'Gem Mint'),
    o('9', 9, 'Mint'), o('8.5', 8.5, 'Near Mint'), o('8', 8, 'Exc.-NM'), o('7', 7, 'Excellent'), o('6', 6, 'Very Good'),
    o('5', 5, 'Good'), o('4', 4, 'Fair'), o('3', 3, 'Light Played'), o('2', 2, 'LP-PR'), o('1', 1, 'Poor')],
  // PCA : 10+ Collector au-dessus du 10, seul demi-point : 9,5
  PCA: [o('10+', 10.2, 'Collector'), o('10', 10, 'Gem Mint'), o('9.5', 9.5, 'Mint'), o('9', 9, 'Near Mint'), o('8', 8, 'Exc.-Near Mint'),
    o('7', 7, ''), o('6', 6, ''), o('5', 5, ''), o('4', 4, ''), o('3', 3, ''), o('2', 2, ''), o('1', 1, '')],
  // Collect Aura : 10 Perfect (quatre sous-notes à 10), Gem Mint 10, seul demi-point : 9,5
  'Collect Aura': [o('10P', 10, 'Perfect'), o('10', 10, 'Gem Mint'), o('9.5', 9.5, 'Mint+'), o('9', 9, 'Mint'), o('8', 8, 'Near Mint'),
    o('7', 7, 'Excellent'), o('6', 6, 'Very Good'), o('5', 5, 'Good'), o('4', 4, 'Average'), o('3', 3, 'Fair'), o('2', 2, 'Poor'), o('1', 1, 'Very Poor')],
};

/** Note d'un exemplaire gradé : { n (pour trier), shown (« 10 », « 10+ »), w (mention), l (étiquette spéciale) }. */
export function gradeInfo(c) {
  const scale = GRADE_SCALES[c?.gc];
  const raw = String(c?.gk ?? c?.gn ?? '').replace(',', '.').trim();
  if (scale) {
    const g = scale.find((x) => x.k === raw) || scale.find((x) => x.n === parseFloat(raw) && !x.l) || scale.find((x) => x.n === parseFloat(raw));
    if (g) {
      const tier = g.l === 'black' ? 0.3 : g.l === 'gold' && g.n === 10 ? 0.2 : g.k === '10P' ? 0.15 : 0;
      return { k: g.k, n: g.n + tier, shown: g.k === '10+' ? '10+' : String(g.n).replace('.', ','), w: g.w, l: g.l };
    }
  }
  const n = parseFloat(raw);
  return { k: raw, n: Number.isFinite(n) ? n : 0, shown: raw.replace('.', ',') || '–', w: '', l: null };
}

export const DEFAULT_SETTINGS = { t: 0, priceField: 'trend', condAdjust: true };

const num = (x) => (typeof x === 'number' && isFinite(x) && x > 0 ? x : null);

// Le prix tendance de Cardmarket est parfois aberrant (0,02 € pour une carte dont la moyenne est de 470 €) :
// dans ce cas on prend la moyenne 7 jours, sinon la moyenne 30 jours.
function sane(t, a7, a30) {
  const ref = a30 || a7;
  if (!t || !ref || t >= ref * 0.2) return t;
  return a7 && a7 >= ref * 0.2 ? a7 : ref;
}

function pick(cm) {
  if (!cm) return null;
  const a7 = num(cm.avg7), a30 = num(cm.avg30), a7H = num(cm['avg7-holo']), a30H = num(cm['avg30-holo']);
  return {
    p: cm.idProduct || null,
    t: sane(num(cm.trend), a7, a30), a30, a7, a1: num(cm.avg1), l: num(cm.low),
    tH: sane(num(cm['trend-holo']), a7H, a30H), a30H, a7H, a1H: num(cm['avg1-holo']), lH: num(cm['low-holo']),
  };
}

const mp = (x) => (x && typeof x === 'object' ? num(x.marketPrice) : num(x));
const isFirstEd = (vk) => /(^|-)1re-edition(-|$)/.test(vk);

/**
 * Produit Cardmarket de base de chaque carte connue. Une version dont le produit est la carte de base d'une AUTRE carte
 * est une erreur de la source (ex. Aéromite 29 1re éd. pointant vers Aéromite 13 holo) : on l'ignore et on estime.
 */
export const BASE_PRODUCTS = new Map();
export function registerBaseProducts(prices) {
  for (const [id, pe] of Object.entries(prices || {})) if (pe?.b?.p) BASE_PRODUCTS.set(pe.b.p, id);
}
const foreignProduct = (p, own) => !!p && BASE_PRODUCTS.has(p) && p !== own;

/** Prix compact d'une carte à partir de son détail TCGdex (un prix par produit Cardmarket distinct). */
export function compactPrice(detail, variants) {
  const b = pick(detail?.pricing?.cardmarket);
  const out = { u: detail?.pricing?.cardmarket?.updated || null, f: Date.now(), b };
  if (b?.p && detail?.id) BASE_PRODUCTS.set(b.p, detail.id);
  const vd = detail?.variants_detailed || [];
  if (variants && vd.length) {
    const v = {};
    vd.forEach((raw, i) => {
      const cm = raw.pricing?.cardmarket;
      const key = variants.find((x) => x.rawIndex === i)?.key;
      if (cm && key && (!b || cm.idProduct !== b.p) && !(BASE_PRODUCTS.has(cm.idProduct) && BASE_PRODUCTS.get(cm.idProduct) !== detail.id)) v[key] = pick(cm);
    });
    if (Object.keys(v).length) out.v = v;
  }
  out.k = PRICE_VERSION;
  if (detail?.id) out.s = detail.id.slice(0, detail.id.lastIndexOf('-'));
  // Écarts TCGplayer propres à la carte : 1re édition / illimitée, holo / normale
  const tp = detail?.pricing?.tcgplayer || {};
  const ratio = (a, b) => { const x = mp(tp[a]), y = mp(tp[b]); return x && y && y >= 0.5 ? +(x / y).toFixed(3) : null; };
  const r = { h1: ratio('1st-edition-holofoil', 'unlimited-holofoil'), n1: ratio('1st-edition', 'unlimited') || ratio('1st-edition-normal', 'unlimited-normal'), hn: ratio('holofoil', 'normal') };
  for (const k of Object.keys(r)) if (!r[k]) delete r[k];
  if (Object.keys(r).length) out.r = r;
  if (variants?.length) {
    const pidOf = (x) => x.pid || b?.p || null;
    // 1re édition rangée par Cardmarket sous le même produit qu'une autre édition : un seul prix pour les deux
    const e = {};
    for (const x of variants) {
      if (isFirstEd(x.key) && variants.some((y) => y !== x && !isFirstEd(y.key) && pidOf(y) === pidOf(x))) e[x.key] = 1;
    }
    if (Object.keys(e).length) out.e = e;
    // carte qui existe en normale et en holo sous le même produit : la holo prend le prix « foil »
    const base = b?.p || null;
    if (variants.some((x) => x.type === 'normal' && pidOf(x) === base) && variants.some((x) => x.type === 'holo' && pidOf(x) === base)) out.n = 1;
  }
  return out;
}

/** Prix Cardmarket (toutes langues confondues) d'une variante. */
function cmUnit(pe, vk, type, k) {
  const vp = pe.v && pe.v[vk];
  const foreign = !!vp && foreignProduct(vp.p, pe.b?.p); // prix d'une autre carte : écarté
  const p = (!foreign && vp) || pe.b;
  if (!p) return null;
  const own = !!vp && !foreign;
  const main = p[k], foil = p[k + 'H'];
  let price;
  if (type === 'reverse') price = foil || main;
  else if (type === 'holo' && pe.n && !own) price = foil || (main && pe.r?.hn ? main * pe.r.hn : main);
  else price = main || foil;
  if (price && isFirstEd(vk) && !own) { // 1re édition sans prix propre : prix illimité × écart 1re édition
    const h = type === 'holo' ? 'h' : 'n';
    price *= pe.r?.[h + '1'] || FIRST_ED_RATIO[pe.s]?.[h] || FIRST_ED_DEFAULT[h];
  }
  return price || null;
}

/** Prix français frais (moins de 45 jours) pour le champ demandé. */
const FR_MAX_AGE = 45 * 864e5;
function frBase(pe, k) {
  const fr = pe?.fr;
  if (!fr || !(Date.now() - (fr.d || 0) < FR_MAX_AGE)) return null;
  return num(fr[k]) || num(fr.t) || num(fr.l) || null;
}

/** Variante « de base » de la carte : celle que suit le prix français (même produit Cardmarket, ni reverse ni 1re édition). */
const isBase = (pe, vk, type) => type !== 'reverse' && !(pe.v && pe.v[vk]) && !isFirstEd(vk) && !(type === 'holo' && pe.n);

/**
 * Prix unitaire de marché d'une variante (null si inconnu).
 * Priorité au prix des cartes françaises ; les autres variantes (reverse, 1re édition…) gardent
 * l'écart de prix observé sur Cardmarket par rapport à la version de base.
 */
export function unitPrice(pe, vk, type, field = 'trend') {
  if (!pe) return null;
  const k = PRICE_FIELDS[field]?.k || 't';
  const cm = cmUnit(pe, vk, type, k);
  const fr = frBase(pe, k);
  let price = cm;
  const frR = type === 'reverse' && !(pe.v && pe.v[vk]) && fr ? num(pe.fr.r?.[k]) || num(pe.fr.r?.t) : null;
  if (frR) price = frR;
  else if (fr) {
    if (isBase(pe, vk, type)) price = fr;
    else {
      const ref = pe.b ? pe.b[k] || pe.b[k + 'H'] : null;
      if (cm && ref) price = fr * Math.min(50, Math.max(0.2, cm / ref));
    }
  }
  return price ? +price.toFixed(2) : null;
}

/** Vrai quand le prix d'une 1re édition est estimé (pas de produit Cardmarket propre). */
export const firstEdEstimated = (pe, vk) => !!pe && isFirstEd(vk) && !(pe.v && pe.v[vk] && !foreignProduct(pe.v[vk].p, pe.b?.p));

/** Origine du prix d'une variante : 'fr' (cartes françaises), 'fr~' (FR + écart de variante), 'cm' (toutes langues). */
export function priceSource(pe, vk, type, field = 'trend') {
  const k = PRICE_FIELDS[field]?.k || 't';
  if (!pe || !frBase(pe, k)) return pe ? 'cm' : null;
  if (isBase(pe, vk, type) || (type === 'reverse' && !(pe.v && pe.v[vk]) && pe.fr.r?.t)) return 'fr';
  const ref = pe.b ? pe.b[k] || pe.b[k + 'H'] : null;
  return cmUnit(pe, vk, type, k) && ref ? 'fr~' : 'cm';
}

/** Explication courte de l'origine du prix d'une variante. */
export function priceNote(pe, vk, type, field = 'trend') {
  if (!pe) return null;
  const src = priceSource(pe, vk, type, field);
  if (src === 'fr') return `prix des cartes françaises sur Cardmarket (${field === 'low' ? 'dernier relevé du plus bas prix' : field === 'avg30' ? 'moyenne sur 30 jours du plus bas prix' : 'médiane sur 7 jours du plus bas prix'}, annonces Mint ou Near Mint, relevés anormalement bas ou hauts écartés)`;
  const parts = [];
  if (isFirstEd(vk) && pe.e?.[vk]) {
    const h = type === 'holo' ? 'h' : 'n';
    const r = pe.r?.[h + '1'] || FIRST_ED_RATIO[pe.s]?.[h] || FIRST_ED_DEFAULT[h];
    parts.push(`écart 1re édition × ${String(+r.toFixed(2)).replace('.', ',')}${pe.r?.[h + '1'] ? ' (cette carte)' : ' (moyenne du set)'}`);
  } else if (type === 'holo' && pe.n && !(pe.v && pe.v[vk])) parts.push('écart holo / normale');
  else if (type === 'reverse') parts.push('écart reverse / normale');
  else if (pe.v && pe.v[vk]) parts.push('écart avec la version de base');
  if (src === 'fr~') return `estimé : prix FR de la version de base${parts.length ? ' × ' + parts.join(', ') : ''} (Cardmarket)`;
  return `prix Cardmarket toutes langues${parts.length ? ' · ' + parts.join(', ') : ''} (pas encore de prix FR)`;
}

/** Variation récente d'une variante : prix courant vs moyenne 30 j (en %), null si inconnu. */
export function priceChange(pe, vk, type) {
  if (!pe) return null;
  const fr = frBase(pe, 't') && pe.fr;
  if (fr && isBase(pe, vk, type) && fr.a7 && fr.a30 && fr.n >= 14) return (fr.a7 - fr.a30) / fr.a30;
  const p = (pe.v && pe.v[vk]) || pe.b;
  if (!p) return null;
  const rev = type === 'reverse';
  const now = rev ? p.a7H || p.tH : p.a7 || p.t;
  const before = rev ? p.a30H : p.a30;
  if (!now || !before) return null;
  return (now - before) / before;
}

export const qtyOf = (e) => Object.values(e?.q || {}).reduce((s, n) => s + (n > 0 ? n : 0), 0);

/** Valeur d'une entrée de carte possédée. */
/** Prix payé d'un exemplaire ou d'un lot : nombre ≥ 0, ou null si rien n'est saisi (carte de booster). */
export const paidOf = (c) => {
  const v = c?.bp;
  if (v === undefined || v === null || v === '') return null;
  const n = +v;
  return isFinite(n) && n >= 0 ? n : null;
};

/** Valeur d'un exemplaire (prix gradée, sinon prix de la variante × coefficient de l'état). */
export function copyValue(c, base, settings = DEFAULT_SETTINGS) {
  if (num(c.gp)) return c.gp;
  if (base == null) return null;
  return base * (settings.condAdjust && !c.gc ? COEF[c.cond] ?? 1 : 1);
}

/**
 * Valeur d'une carte possédée, avec le détail achats / boosters :
 * un exemplaire sans prix d'achat saisi vient d'un booster ; un prix saisi (0 € compris) est un achat.
 */
export function cardValue(entry, pe, settings = DEFAULT_SETTINGS) {
  let value = 0, unpriced = 0, cost = 0, costKnown = 0, costedValue = 0, intlValue = 0;
  let booster = 0, boosterValue = 0;
  const lines = [], bought = [];
  for (const [vk, qty] of Object.entries(entry?.q || {})) {
    if (!(qty > 0)) continue;
    // sets Wizards : la « reverse » du catalogue est en fait la version normale (voir variants.js)
    const type = vk === 'reverse' && /^(base[1-5]|gym\d|neo\d)$/.test(entry.s) ? 'normal' : entry.vt?.[vk] || typeOfKey(vk);
    const manual = num(entry.mp?.[vk]);
    const base = manual ?? unitPrice(pe, vk, type, settings.priceField);
    const copies = (entry.c || []).filter((c) => c.vk === vk).slice(0, qty);
    let v = 0;
    for (const c of copies) {
      const cv = copyValue(c, base, settings);
      if (cv == null) unpriced++;
      v += cv || 0;
      const paid = paidOf(c);
      if (paid != null) {
        cost += paid; costKnown++; costedValue += cv || 0;
        bought.push({ vk, id: c.id, paid, value: cv, bd: c.bd || null });
      } else { booster++; boosterValue += cv || 0; }
    }
    const rest = qty - copies.length;
    booster += rest;
    if (base != null) { v += base * rest; boosterValue += base * rest; } else unpriced += rest;
    value += v;
    const intl = manual == null && base != null && priceSource(pe, vk, type, settings.priceField) === 'cm';
    if (intl) intlValue += v;
    lines.push({ vk, qty, unit: base, value: v, manual: manual != null, intl });
  }
  return { value, unpriced, cost, costKnown, costedValue, booster, boosterValue, bought, lines, intlValue, intl: intlValue > 0 && intlValue >= value / 2 };
}

const FR_FRESH_MS = 30 * 864e5;

/** Valeur d'un produit scellé. Prix : manuel > prix FR relevé (< 30 j) > Cardmarket du jour > dernier prix FR connu. */
export function sealedValue(item, cm) {
  const qty = item?.qty > 0 && !item?.del ? item.qty : 0;
  const fr = num(item?.price);
  const frFresh = fr && item?.pu && Date.now() - Date.parse(item.pu) < FR_FRESH_MS;
  const cmUnit = cm ? num(cm.t) ?? num(cm.a) ?? num(cm.l) : null;
  let unit = null, src = null;
  if (num(item?.mp)) { unit = item.mp; src = 'manuel'; }
  else if (frFresh) { unit = fr; src = item.src || 'Prix FR'; }
  else if (cmUnit) { unit = cmUnit; src = 'Cardmarket'; }
  else if (fr) { unit = fr; src = item.src || 'Prix FR'; }
  const lots = (item?.lots || []).filter((l) => paidOf(l) != null);
  const cost = lots.reduce((s, l) => s + paidOf(l), 0);
  const costedQty = Math.min(qty, lots.reduce((s, l) => s + (l.qty || 1), 0));
  return { qty, unit, src, value: unit ? unit * qty : 0, cost, costedValue: unit ? unit * costedQty : 0 };
}

/** Résumé global de la collection. */
export function summarize(state, prices = {}, sealedPrices = {}) {
  registerBaseProducts(prices);
  const settings = { ...DEFAULT_SETTINGS, ...(state?.settings || {}) };
  let cards = 0, unique = 0, cardsValue = 0, unpriced = 0, cardsCost = 0, cardsCosted = 0, intlValue = 0, intlCards = 0;
  let cardsBought = 0, boosterCards = 0, boosterValue = 0;
  const bySet = {};
  for (const [id, e] of Object.entries(state?.cards || {})) {
    const q = qtyOf(e);
    if (!q) continue;
    const r = cardValue(e, prices[id], settings);
    cards += q; unique++; cardsValue += r.value; unpriced += r.unpriced; cardsCost += r.cost; cardsCosted += r.costedValue;
    if (r.intlValue) { intlValue += r.intlValue; intlCards++; }
    cardsBought += r.costKnown; boosterCards += r.booster; boosterValue += r.boosterValue;
    const s = (bySet[e.s] ||= { unique: 0, cards: 0, value: 0, cost: 0, costedValue: 0, bought: 0, booster: 0, boosterValue: 0 });
    if (!isBonus(id)) s.unique++;
    s.cards += q; s.value += r.value;
    s.cost += r.cost; s.costedValue += r.costedValue; s.bought += r.costKnown; s.booster += r.booster; s.boosterValue += r.boosterValue;
  }
  let sealedCount = 0, sealedVal = 0, sealedCost = 0, sealedCosted = 0;
  const sealedBySet = {}, sealedCostBySet = {};
  for (const it of Object.values(state?.sealed || {})) {
    const r = sealedValue(it, sealedPrices[it.p]);
    if (!r.qty) continue;
    sealedCount += r.qty; sealedVal += r.value; sealedCost += r.cost; sealedCosted += r.costedValue;
    const k = it.s || '_';
    sealedBySet[k] = (sealedBySet[k] || 0) + r.value;
    if (r.cost || r.costedValue) {
      const c = (sealedCostBySet[k] ||= { cost: 0, costedValue: 0 });
      c.cost += r.cost; c.costedValue += r.costedValue;
    }
  }
  return {
    cards, unique, cardsValue, unpriced, cardsCost, cardsCosted, cardsBought, boosterCards, boosterValue, intlValue, intlCards,
    sealedCount, sealedValue: sealedVal, sealedCost, sealedCosted, sealedBySet, sealedCostBySet,
    cost: cardsCost + sealedCost, costedValue: cardsCosted + sealedCosted,
    total: cardsValue + sealedVal, bySet,
  };
}

// Prix et valeur de la collection. Module partagé app + fonctions Netlify.
import { typeOfKey } from './variants.js';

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

export const GRADERS = ['PSA', 'PCA', 'CGC', 'BGS', 'Collect Aura', 'SGC', 'Autre'];

export const DEFAULT_SETTINGS = { t: 0, priceField: 'trend', condAdjust: true };

const num = (x) => (typeof x === 'number' && isFinite(x) && x > 0 ? x : null);

function pick(cm) {
  if (!cm) return null;
  return {
    p: cm.idProduct || null,
    t: num(cm.trend), a30: num(cm.avg30), a7: num(cm.avg7), a1: num(cm.avg1), l: num(cm.low),
    tH: num(cm['trend-holo']), a30H: num(cm['avg30-holo']), a7H: num(cm['avg7-holo']), a1H: num(cm['avg1-holo']), lH: num(cm['low-holo']),
  };
}

/** Prix compact d'une carte à partir de son détail TCGdex (un prix par produit Cardmarket distinct). */
export function compactPrice(detail, variants) {
  const b = pick(detail?.pricing?.cardmarket);
  const out = { u: detail?.pricing?.cardmarket?.updated || null, f: Date.now(), b };
  const vd = detail?.variants_detailed || [];
  if (variants && vd.length) {
    const v = {};
    vd.forEach((raw, i) => {
      const cm = raw.pricing?.cardmarket;
      const key = variants.find((x) => x.rawIndex === i)?.key;
      if (cm && key && (!b || cm.idProduct !== b.p)) v[key] = pick(cm);
    });
    if (Object.keys(v).length) out.v = v;
  }
  return out;
}

/** Prix unitaire de marché d'une variante (null si inconnu). */
export function unitPrice(pe, vk, type, field = 'trend') {
  if (!pe) return null;
  const p = (pe.v && pe.v[vk]) || pe.b;
  if (!p) return null;
  const k = PRICE_FIELDS[field]?.k || 't';
  const main = p[k], holo = p[k + 'H'];
  return type === 'reverse' ? holo || main || null : main || holo || null;
}

/** Variation récente d'une variante : prix courant vs moyenne 30 j (en %), null si inconnu. */
export function priceChange(pe, vk, type) {
  if (!pe) return null;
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
export function cardValue(entry, pe, settings = DEFAULT_SETTINGS) {
  let value = 0, unpriced = 0, cost = 0, costKnown = 0, costedValue = 0;
  const lines = [];
  for (const [vk, qty] of Object.entries(entry?.q || {})) {
    if (!(qty > 0)) continue;
    const type = entry.vt?.[vk] || typeOfKey(vk);
    const manual = num(entry.mp?.[vk]);
    const base = manual ?? unitPrice(pe, vk, type, settings.priceField);
    const copies = (entry.c || []).filter((c) => c.vk === vk).slice(0, qty);
    let v = 0;
    for (const c of copies) {
      let cv = 0;
      if (num(c.gp)) cv = c.gp;
      else if (base != null) cv = base * (settings.condAdjust && !c.gc ? COEF[c.cond] ?? 1 : 1);
      else unpriced++;
      v += cv;
      if (num(c.bp)) { cost += c.bp; costKnown++; costedValue += cv; }
    }
    const rest = qty - copies.length;
    if (base != null) v += base * rest;
    else unpriced += rest;
    value += v;
    lines.push({ vk, qty, unit: base, value: v, manual: manual != null });
  }
  return { value, unpriced, cost, costKnown, costedValue, lines };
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
  const lots = (item?.lots || []).filter((l) => num(l.bp));
  const cost = lots.reduce((s, l) => s + l.bp, 0);
  const costedQty = Math.min(qty, lots.reduce((s, l) => s + (l.qty || 1), 0));
  return { qty, unit, src, value: unit ? unit * qty : 0, cost, costedValue: unit ? unit * costedQty : 0 };
}

/** Résumé global de la collection. */
export function summarize(state, prices = {}, sealedPrices = {}) {
  const settings = { ...DEFAULT_SETTINGS, ...(state?.settings || {}) };
  let cards = 0, unique = 0, cardsValue = 0, unpriced = 0, cardsCost = 0, cardsCosted = 0;
  const bySet = {};
  for (const [id, e] of Object.entries(state?.cards || {})) {
    const q = qtyOf(e);
    if (!q) continue;
    const r = cardValue(e, prices[id], settings);
    cards += q; unique++; cardsValue += r.value; unpriced += r.unpriced; cardsCost += r.cost; cardsCosted += r.costedValue;
    const s = (bySet[e.s] ||= { unique: 0, cards: 0, value: 0 });
    s.unique++; s.cards += q; s.value += r.value;
  }
  let sealedCount = 0, sealedVal = 0, sealedCost = 0, sealedCosted = 0;
  const sealedBySet = {};
  for (const it of Object.values(state?.sealed || {})) {
    const r = sealedValue(it, sealedPrices[it.p]);
    if (!r.qty) continue;
    sealedCount += r.qty; sealedVal += r.value; sealedCost += r.cost; sealedCosted += r.costedValue;
    const k = it.s || '_';
    sealedBySet[k] = (sealedBySet[k] || 0) + r.value;
  }
  return {
    cards, unique, cardsValue, unpriced, cardsCost,
    sealedCount, sealedValue: sealedVal, sealedCost, sealedBySet,
    cost: cardsCost + sealedCost, costedValue: cardsCosted + sealedCosted,
    total: cardsValue + sealedVal, bySet,
  };
}

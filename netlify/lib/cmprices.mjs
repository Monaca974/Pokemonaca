// Prix Cardmarket des produits scellés du catalogue (guide des prix public, mis à jour chaque jour).
import { store } from './common.mjs';

const GUIDE = 'https://downloads.s3.cardmarket.com/productCatalog/priceGuide/price_guide_6.json';
const SITE = process.env.URL || 'https://pokemonaca.netlify.app';
const num = (x) => (typeof x === 'number' && x > 0 ? +x.toFixed(2) : undefined);

export async function refreshSealedPrices() {
  const catalog = await fetch(`${SITE}/data/sealed-catalog.json`).then((r) => r.json());
  const ids = new Set();
  for (const list of [...Object.values(catalog.sets || {}), ...Object.values(catalog.generic || {})]) for (const p of list) ids.add(p.p);
  const guide = await fetch(GUIDE).then((r) => r.json());
  const prices = {};
  for (const g of guide.priceGuides || []) {
    if (!ids.has(g.idProduct)) continue;
    prices[g.idProduct] = { t: num(g.trend), a: num(g.avg), l: num(g.low), a7: num(g.avg7), a30: num(g.avg30) };
  }
  const out = { at: guide.createdAt || new Date().toISOString(), fetched: Date.now(), prices };
  await store().setJSON('cm-sealed', out);
  return out;
}

export async function loadSealedPrices({ refreshIfOlderThanH = 30 } = {}) {
  let d = await store().get('cm-sealed');
  if (!d || Date.now() - (d.fetched || 0) > refreshIfOlderThanH * 3600e3) {
    try { d = await refreshSealedPrices(); } catch (e) { console.log('cm-sealed', e.message); }
  }
  return d || { at: null, prices: {} };
}

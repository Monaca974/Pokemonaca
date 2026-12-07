// Noms exacts des cartes sur Cardmarket (catalogue public), pour un lien qui tombe sur la bonne carte.
import { store } from './common.mjs';

const SINGLES = 'https://downloads.s3.cardmarket.com/productCatalog/productList/products_singles_6.json';
const B = 40; // le catalogue est rangé en 40 morceaux pour des lectures légères
const bucket = (id) => `cm-names/${id % B}`;

export async function refreshCmNames() {
  const d = await fetch(SINGLES, { signal: AbortSignal.timeout(20000) }).then((r) => r.json());
  const parts = Array.from({ length: B }, () => ({}));
  for (const p of d.products || []) parts[p.idProduct % B][p.idProduct] = [p.name, p.idExpansion];
  const s = store();
  await Promise.all(parts.map((x, i) => s.setJSON(`cm-names/${i}`, x)));
  await s.setJSON('cm-names-meta', { at: Date.now(), n: (d.products || []).length });
}

export async function cmNamesStale() {
  const m = await store().get('cm-names-meta');
  return !m || Date.now() - m.at > 7 * 864e5;
}

export async function cmName(idProduct) {
  const s = store();
  // catalogue rechargé une fois par semaine, au premier clic venu
  if (await cmNamesStale()) { try { await refreshCmNames(); } catch (e) { console.log('cm-names', e.message); } }
  const part = await s.get(bucket(idProduct));
  return part?.[idProduct]?.[0] || null;
}

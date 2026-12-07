// GET /api/cm-link?p=<idProduct Cardmarket>&n=<nom anglais> : redirige vers la carte sur Cardmarket (site en français).
// Recherche sur le nom exact du produit Cardmarket ; à défaut, sur le nom de la carte.
import { cmName } from '../lib/cmnames.mjs';

const search = (q) => `https://www.cardmarket.com/fr/Pokemon/Products/Search?category=-1&searchString=${encodeURIComponent(q)}&mode=gallery`;

export default async (req) => {
  const u = new URL(req.url);
  const p = parseInt(u.searchParams.get('p'), 10);
  const n = (u.searchParams.get('n') || '').slice(0, 120);
  let name = null;
  if (p > 0) { try { name = await cmName(p); } catch (e) { console.log('cm-link', e.message); } }
  const q = name || n;
  return new Response(null, { status: 302, headers: { location: q ? search(q) : 'https://www.cardmarket.com/fr/Pokemon', 'cache-control': 'public, max-age=86400' } });
};

export const config = { path: '/api/cm-link' };

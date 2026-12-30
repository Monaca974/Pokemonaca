// POST { ids } : relève le prix des cartes françaises (pkmcards.fr / Cardmarket) des cartes demandées
// dont le prix FR est absent ou ancien. Traite ce qui tient en quelques secondes ; l'app rappelle pour la suite.
import { checkAuth, json } from '../lib/common.mjs';
import { loadPrices } from '../lib/data.mjs';
import { refreshFrPrices, saveFr } from '../lib/frprices.mjs';

export default async (req) => {
  const denied = checkAuth(req);
  if (denied) return denied;
  if (req.method !== 'POST') return json({ error: 'Méthode non autorisée' }, 405);
  const body = await req.json().catch(() => null);
  const ids = Array.isArray(body?.ids) ? body.ids.filter((x) => typeof x === 'string').slice(0, 40) : [];
  if (!ids.length) return json({ fr: {}, pending: 0 });
  const prices = await loadPrices();
  const r = await refreshFrPrices(ids, prices, { budgetMs: 4000, force: !!body.force });
  if (r.done) await saveFr(r.fr); // seulement quand un relevé a été fait (les prix déjà en cache sont renvoyés sans réécriture)
  return json(r);
};

export const config = { path: '/api/fr-prices' };

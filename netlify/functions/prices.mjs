// GET : cache des prix des cartes possédées. POST { prices } : ajoute des prix relevés par l'app
// et met à jour le point du jour de l'historique.
import { checkAuth, json } from '../lib/common.mjs';
import { loadPrices, mergePrices, loadState, snapshot } from '../lib/data.mjs';

export default async (req) => {
  const denied = checkAuth(req);
  if (denied) return denied;
  if (req.method === 'GET') return json({ prices: await loadPrices() });
  if (req.method === 'POST') {
    const body = await req.json().catch(() => null);
    if (!body?.prices) return json({ error: 'Requête invalide' }, 400);
    const prices = await mergePrices(body.prices);
    const point = await snapshot(await loadState(), prices);
    return json({ ok: true, count: Object.keys(prices).length, point });
  }
  return json({ error: 'Méthode non autorisée' }, 405);
};

export const config = { path: '/api/prices' };

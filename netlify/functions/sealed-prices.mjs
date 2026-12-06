// GET : prix Cardmarket des produits scellés (rafraîchis chaque nuit, ou à la demande s'ils manquent).
import { checkAuth, json } from '../lib/common.mjs';
import { loadSealedPrices } from '../lib/cmprices.mjs';

export default async (req) => {
  const denied = checkAuth(req);
  if (denied) return denied;
  return json(await loadSealedPrices());
};

export const config = { path: '/api/sealed-prices' };

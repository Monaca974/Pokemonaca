// GET : produits scellés possédés (pour le relevé hebdomadaire des prix).
import { checkAuth, json } from '../lib/common.mjs';
import { loadState } from '../lib/data.mjs';

export default async (req) => {
  const denied = checkAuth(req);
  if (denied) return denied;
  const state = await loadState();
  const items = Object.values(state.sealed || {})
    .filter((e) => e.qty > 0 && !e.del)
    .map((e) => ({ id: e.id, name: e.n, set: e.s, type: e.type, qty: e.qty, price: e.price ?? null, manualPrice: e.mp ?? null, priceDate: e.pu ?? null }));
  return json({ count: items.length, items });
};

export const config = { path: '/api/sealed' };

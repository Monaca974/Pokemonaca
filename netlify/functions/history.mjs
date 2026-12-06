// GET : historique quotidien de la valeur de la collection.
import { checkAuth, json, store } from '../lib/common.mjs';

export default async (req) => {
  const denied = checkAuth(req);
  if (denied) return denied;
  return json({ history: (await store().get('history')) || [] });
};

export const config = { path: '/api/history' };

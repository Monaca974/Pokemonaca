// GET : état complet de la collection. POST { changes } : fusionne les changements et renvoie l'état.
import { checkAuth, json } from '../lib/common.mjs';
import { loadState, saveChanges } from '../lib/data.mjs';

export default async (req) => {
  const denied = checkAuth(req);
  if (denied) return denied;
  if (req.method === 'GET') return json({ state: await loadState() });
  if (req.method === 'POST') {
    const body = await req.json().catch(() => null);
    if (!body?.changes) return json({ error: 'Requête invalide' }, 400);
    return json({ state: await saveChanges(body.changes) });
  }
  return json({ error: 'Méthode non autorisée' }, 405);
};

export const config = { path: '/api/sync' };

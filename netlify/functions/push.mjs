// GET : clé publique pour s'abonner. POST { subscription } : enregistre un appareil. POST { test } : notification d'essai.
import { checkAuth, json, store } from '../lib/common.mjs';
import { vapid, sendAll } from '../lib/push.mjs';

export default async (req) => {
  const denied = checkAuth(req);
  if (denied) return denied;
  if (req.method === 'GET') return json({ publicKey: (await vapid()).publicKey });
  const body = await req.json().catch(() => ({}));
  if (body.test) {
    const sent = await sendAll({ title: 'PokeMonaca', body: 'Les alertes de prix sont actives sur cet appareil.', url: '/#/listes' });
    return json({ sent });
  }
  if (!body.subscription?.endpoint) return json({ error: 'Abonnement invalide' }, 400);
  const s = store();
  const subs = ((await s.get('push-subs')) || []).filter((x) => x.endpoint !== body.subscription.endpoint);
  subs.push(body.subscription);
  await s.setJSON('push-subs', subs);
  return json({ ok: true, devices: subs.length });
};

export const config = { path: '/api/push' };

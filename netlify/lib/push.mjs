import * as webpush from 'web-push';
import { store } from './common.mjs';

/** Clés VAPID générées une fois et gardées dans le stockage Netlify (pas besoin de variable d'environnement). */
export async function vapid() {
  const s = store();
  let k = await s.get('vapid');
  if (!k) { k = webpush.generateVAPIDKeys(); await s.setJSON('vapid', k); }
  return k;
}

export async function sendAll(payload) {
  const s = store();
  const k = await vapid();
  webpush.setVapidDetails(process.env.URL || 'https://pokemonaca.netlify.app', k.publicKey, k.privateKey);
  const subs = (await s.get('push-subs')) || [];
  const alive = [];
  let sent = 0;
  for (const sub of subs) {
    try { await webpush.sendNotification(sub, JSON.stringify(payload)); alive.push(sub); sent++; }
    catch (e) { if (![404, 410].includes(e.statusCode)) alive.push(sub); }
  }
  if (alive.length !== subs.length) await s.setJSON('push-subs', alive);
  return sent;
}

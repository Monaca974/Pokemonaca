// Tâche quotidienne : met à jour les prix des cartes possédées, enregistre la valeur du jour
// et garde une sauvegarde de la collection (30 derniers jours).
import { store, today } from '../lib/common.mjs';
import { loadState, loadPrices, refreshOwnedPrices, snapshot, wishAlerts, trackedIds } from '../lib/data.mjs';
import { refreshFrPrices } from '../lib/frprices.mjs';
import { sendAll } from '../lib/push.mjs';
import { refreshSealedPrices, loadSealedPrices } from '../lib/cmprices.mjs';

export default async () => {
  const s = store();
  const state = await loadState();
  const prices = await loadPrices();
  let sealedPrices;
  try { sealedPrices = await refreshSealedPrices(); } catch (e) { console.log('cm-sealed', e.message); sealedPrices = await loadSealedPrices({ refreshIfOlderThanH: 1e9 }); }
  const r = await refreshOwnedPrices(state, prices, { budgetMs: 11000 });
  try { r.fr = (({ done, pending, missing }) => ({ done, pending, missing }))(await refreshFrPrices(trackedIds(state), prices, { budgetMs: 7000 })); } catch (e) { console.log('fr', e.message); }
  await s.setJSON('prices', prices);
  const point = await snapshot(state, prices, sealedPrices.prices);

  const hits = await wishAlerts(state, prices);
  if (hits.length) {
    const fmt = (n) => n.toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' });
    const body = hits.length === 1
      ? `${hits[0].n} est à ${fmt(hits[0].price)} (ton prix cible : ${fmt(hits[0].target)}).`
      : `${hits.length} cartes de ta wishlist sont sous ton prix cible : ${hits.slice(0, 3).map((h) => h.n).join(', ')}${hits.length > 3 ? '…' : ''}`;
    try { await sendAll({ title: 'Alerte prix PokeMonaca', body, url: '/#/listes' }); } catch (e) { console.log('push', e.message); }
  }

  await s.setJSON(`backup/${today()}`, state);
  const { blobs } = await s.list({ prefix: 'backup/' });
  const old = blobs.map((b) => b.key).sort().slice(0, -30);
  for (const k of old) await s.delete(k);

  console.log('PokeMonaca daily', { ...r, point });
};

export const config = { schedule: '15 4 * * *' };

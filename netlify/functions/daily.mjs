// Tâche quotidienne : met à jour les prix des cartes possédées, enregistre la valeur du jour
// et garde une sauvegarde de la collection (30 derniers jours).
import { store, today } from '../lib/common.mjs';
import { loadState, loadPrices, refreshOwnedPrices, snapshot } from '../lib/data.mjs';

export default async () => {
  const s = store();
  const state = await loadState();
  const prices = await loadPrices();
  const r = await refreshOwnedPrices(state, prices, { budgetMs: 20000 });
  await s.setJSON('prices', prices);
  const point = await snapshot(state, prices);

  await s.setJSON(`backup/${today()}`, state);
  const { blobs } = await s.list({ prefix: 'backup/' });
  const old = blobs.map((b) => b.key).sort().slice(0, -30);
  for (const k of old) await s.delete(k);

  console.log('PokeMonaca daily', { ...r, point });
};

export const config = { schedule: '15 4 * * *' };

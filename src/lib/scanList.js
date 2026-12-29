// Liste des cartes scannées en attente de validation (gardée sur l'appareil jusqu'à l'ajout).
import { useSyncExternalStore } from 'react';

const KEY = 'pm.scanlist';
let items = [];
try { items = JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { items = []; }
const subs = new Set();
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(items)); } catch { /* plein */ } subs.forEach((f) => f()); };
const uid = () => Math.random().toString(36).slice(2, 10);

export function useScanList() {
  return useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => items);
}
export const scanItems = () => items;

/** Ajoute une carte reconnue. alt : autres cartes possibles (même illustration). */
export function pushScan({ id, name, alt = [], graded = null }) {
  // la même carte scannée à nouveau juste après : +1 sur la ligne existante
  const last = items[0];
  if (last && last.id === id && !graded && !last.graded && Date.now() - last.t < 4000) {
    items = [{ ...last, qty: last.qty + 1, t: Date.now() }, ...items.slice(1)];
  } else {
    items = [{ k: uid(), id, name, alt: alt.filter((a) => a.id !== id).slice(0, 4), qty: 1, vk: null, cond: null, bp: '', graded, t: Date.now() }, ...items];
  }
  save();
  return items[0];
}
export function updateScan(k, patch) { items = items.map((x) => (x.k === k ? { ...x, ...patch } : x)); save(); }
export function removeScan(k) { items = items.filter((x) => x.k !== k); save(); }
export function clearScans(keys) { items = keys ? items.filter((x) => !keys.includes(x.k)) : []; save(); }
/** Remplace la carte d'une ligne par une des autres possibilités. */
export function switchScan(k, alt) {
  items = items.map((x) => (x.k === k ? { ...x, id: alt.id, name: alt.name, vk: null, alt: [{ id: x.id, name: x.name }, ...x.alt.filter((a) => a.id !== alt.id)] } : x));
  save();
}

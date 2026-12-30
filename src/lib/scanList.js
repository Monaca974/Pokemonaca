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

/** Ajoute une carte reconnue. alt : autres cartes possibles (même illustration).
 * La même carte déjà dans la liste (non gradée, version par défaut) : +1 sur sa ligne. Renvoie { item, merged }. */
export function pushScan({ id, name, alt = [], graded = null }) {
  const same = !graded && items.find((x) => !x.unknown && x.id === id && !x.graded && !x.vk);
  if (same) {
    const up = { ...same, qty: same.qty + 1, t: Date.now() };
    items = [up, ...items.filter((x) => x.k !== same.k)];
    save();
    return { item: up, merged: true };
  }
  items = [{ k: uid(), id, name, alt: alt.filter((a) => a.id !== id).slice(0, 4), qty: 1, vk: null, cond: null, bp: '', graded, t: Date.now() }, ...items];
  save();
  return { item: items[0], merged: false };
}
export function updateScan(k, patch) { items = items.map((x) => (x.k === k ? { ...x, ...patch } : x)); save(); }
/** Retire une ligne ; renvoie de quoi l'annuler. */
export function removeScan(k) {
  const i = items.findIndex((x) => x.k === k);
  if (i < 0) return null;
  const it = items[i];
  items = items.filter((x) => x.k !== k); save();
  return { items: [it], at: i };
}
export function clearScans(keys) {
  const gone = keys ? items.filter((x) => keys.includes(x.k)) : items;
  items = keys ? items.filter((x) => !keys.includes(x.k)) : []; save();
  return { items: gone, at: 0 };
}
/** Remet des lignes telles qu'elles étaient (annulation d'une modification groupée). */
export function replaceScans(prev) { const m = new Map(prev.map((x) => [x.k, x])); items = items.map((x) => m.get(x.k) || x); save(); }
/** Remet des lignes retirées (annulation). */
export function restoreScans(r) {
  if (!r?.items?.length) return;
  const keys = new Set(items.map((x) => x.k));
  const back = r.items.filter((x) => !keys.has(x.k));
  items = [...items.slice(0, r.at), ...back, ...items.slice(r.at)]; save();
}
/** Le même boîtier (société + n° de certificat) est-il déjà dans la liste ? */
export function findSlab(gc, gcn, except) {
  if (!gcn) return null;
  return items.find((x) => x.k !== except && x.graded?.gcn === gcn && (!gc || !x.graded.gc || x.graded.gc === gc)) || null;
}
/** Carte non reconnue : une ligne avec la photo, à chercher à la main. */
/** Retire les lignes « non reconnue » des dernières secondes (la même carte, reconnue juste après). */
export function dropRecentUnknown(ms = 6000) {
  const n = items.length;
  items = items.filter((x) => !(x.unknown && Date.now() - (x.t || 0) < ms));
  if (items.length !== n) save();
}
export function pushUnknown(thumb) {
  items = [{ k: uid(), id: null, name: 'Carte non reconnue', unknown: true, thumb, alt: [], qty: 1, vk: null, cond: null, bp: '', graded: null, t: Date.now() }, ...items];
  save();
  return items[0];
}
/** Remplace une ligne (carte non reconnue ou mauvaise carte) par la carte choisie. */
export function setScanCard(k, { id, name }) {
  items = items.map((x) => (x.k === k ? { ...x, id, name, unknown: false, thumb: null, vk: null, alt: [], checked: true } : x));
  save();
}
/** Remplace la carte d'une ligne par une des autres possibilités. */
export function switchScan(k, alt) {
  items = items.map((x) => (x.k === k ? { ...x, id: alt.id, name: alt.name, vk: null, checked: true, alt: [{ id: x.id, name: x.name }, ...x.alt.filter((a) => a.id !== alt.id)] } : x));
  save();
}

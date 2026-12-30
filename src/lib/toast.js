// Bandeau d'action avec « Annuler » pour les suppressions hors cartes (scellés, lots, collections).
import { useEffect, useState } from 'react';

let cur = null;
const subs = new Set();
const emit = () => subs.forEach((f) => f(cur));

/** Affiche « text » avec un bouton Annuler qui appelle undo(). */
export function toast(text, undo) { cur = { text, undo, t: Date.now() }; emit(); }
export function dismissToast() { cur = null; emit(); }
export function useToast() {
  const [v, setV] = useState(cur);
  useEffect(() => { subs.add(setV); return () => subs.delete(setV); }, []);
  useEffect(() => { if (!v) return undefined; const t = setTimeout(dismissToast, 6000); return () => clearTimeout(t); }, [v]);
  return v;
}

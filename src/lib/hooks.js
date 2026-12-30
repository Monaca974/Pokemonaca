import { useCallback, useEffect, useRef, useState } from 'react';
import { getTree, setIndex } from './tcgdex.js';
import { fmtEur } from './format.js';

export function useAsync(fn, deps) {
  const [st, setSt] = useState({ loading: true, data: null, error: null });
  const n = useRef(0);
  const run = useCallback(() => {
    const id = ++n.current;
    setSt((s) => ({ ...s, loading: true, error: null }));
    Promise.resolve().then(fn).then(
      (data) => id === n.current && setSt({ loading: false, data, error: null }),
      (error) => id === n.current && setSt({ loading: false, data: null, error }),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => { run(); }, [run]);
  return { ...st, reload: run };
}

/** Arbre des blocs + index des sets (partagé, chargé une fois). */
let treePromise = null;
export function useTree() {
  const r = useAsync(() => (treePromise ||= getTree().catch((e) => { treePromise = null; throw e; })), []);
  return { ...r, tree: r.data, idx: r.data ? setIndex(r.data) : null };
}

/** Navigation par hash : #/set/sv01 -> ['set', 'sv01'] */
export function useRoute() {
  const parse = () => (location.hash.replace(/^#\/?/, '') || 'accueil').split('/').map(decodeURIComponent);
  const [r, setR] = useState(parse);
  useEffect(() => {
    const f = () => { setR(parse()); window.scrollTo(0, 0); };
    window.addEventListener('hashchange', f);
    return () => window.removeEventListener('hashchange', f);
  }, []);
  return r;
}

export const go = (...parts) => { location.hash = '#/' + parts.map(encodeURIComponent).join('/'); };

/** Préférence d'affichage gardée sur l'appareil (localStorage), partagée entre composants. */
const prefSubs = new Set();
export function usePref(key, def) {
  const read = () => { try { const v = localStorage.getItem(`pm.pref.${key}`); return v == null ? def : JSON.parse(v); } catch { return def; } };
  const [v, setV] = useState(read);
  useEffect(() => {
    setV(read()); // la clé a changé (ex. bulle d'aide suivante) : relire la valeur enregistrée
    const f = (k) => { if (k === key) setV(read()); };
    prefSubs.add(f);
    return () => prefSubs.delete(f);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const set = (nv) => {
    try { localStorage.setItem(`pm.pref.${key}`, JSON.stringify(nv)); } catch { /* rien */ }
    prefSubs.forEach((f) => f(key));
  };
  return [v, set];
}

// Montants de la collection (totaux, dépenses) : masqués par le bouton œil, dans toute l'app.
// Les prix carte par carte et les listes d'achat restent visibles. App se redessine au changement.
export const MASK = '•••\u00a0€'; // espace insécable : « ••• » et « € » jamais séparés
export const moneyHidden = () => { try { const v = localStorage.getItem('pm.pref.hideValue'); return v == null ? true : JSON.parse(v); } catch { return true; } };
export const money = (v, sign = false) => (moneyHidden() ? MASK : `${sign && v >= 0 ? '+' : ''}${fmtEur(v)}`);

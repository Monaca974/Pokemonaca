import { useCallback, useEffect, useRef, useState } from 'react';
import { getTree, setIndex } from './tcgdex.js';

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

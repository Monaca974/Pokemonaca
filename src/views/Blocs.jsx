import { bonusCount } from '../lib/order.js';
import { CompleteTag, isComplete } from '../ui/Complete.jsx';
import { useMemo } from 'react';
import { go } from '../lib/hooks.js';
import { useApp } from '../lib/store.js';
import { summarize } from '../lib/value.js';
import { fmtEur, fmtInt, year } from '../lib/format.js';
import { Logo, Progress, Spinner, ErrorBox } from '../ui/bits.jsx';
import Icon from '../ui/icons.jsx';

/** Résumé par set, sous-ensembles cumulés dans leur set parent. */
export function useBySet(idx) {
  const coll = useApp((s) => s.coll);
  const prices = useApp((s) => s.prices);
  return useMemo(() => {
    const raw = summarize(coll, prices).bySet;
    const out = {};
    for (const [sid, b] of Object.entries(raw)) {
      const k = idx?.[sid]?.parent || sid;
      const o = (out[k] ||= { unique: 0, cards: 0, value: 0 });
      o.unique += b.unique; o.cards += b.cards; o.value += b.value;
    }
    return out;
  }, [coll, prices, idx]);
}
export const totalOf = (st, idx) => (st.cardCount?.total || 0) - bonusCount(st.id) + (idx?.[st.id]?.children || []).reduce((n, c) => n + (idx[c]?.cardCount?.total || 0), 0);

export function Blocs({ treeState }) {
  const { tree, idx, error, loading, reload } = treeState;
  const bySet = useBySet(idx);
  return (
    <div className="page">
      <header className="page-head"><h1>Blocs</h1><p className="muted">Toutes les extensions françaises depuis 1999, promos comprises.</p></header>
      {error ? <ErrorBox error={error} onRetry={reload} /> : null}
      {loading && !tree ? <Spinner label="Chargement du catalogue" /> : null}
      <div className="blocs">
        {(tree || []).map((s) => {
          const main = s.sets.filter((st) => !st.parent);
          const total = s.sets.reduce((n, st) => n + (st.cardCount?.total || 0) - bonusCount(st.id), 0);
          const owned = main.reduce((n, st) => n + (bySet[st.id]?.unique || 0), 0);
          const value = main.reduce((n, st) => n + (bySet[st.id]?.value || 0), 0);
          return (
            <button key={s.id} className={`bloc ${owned ? 'started' : ''}`} onClick={() => go('bloc', s.id)}>
              <div className="bloc-logo"><Logo src={s.logo} alt={s.name} /></div>
              <div className="bloc-info">
                <strong>{s.name}</strong>
                <span className="muted small">{year(s.releaseDate)} · {main.length} sets</span>
                <Progress value={owned} max={total} thin />
                <span className="small">{fmtInt(owned)} / {fmtInt(total)} cartes{value ? <b className="gold"> · {fmtEur(value)}</b> : null}</span>
              </div>
              <Icon name="chevron" size={18} className="muted" />
            </button>
          );
        })}
        <button className="bloc foreign-bloc" onClick={() => go('etrangeres')}>
          <div className="bloc-logo"><span className="lang-badges"><b>EN</b><b>JP</b></span></div>
          <div className="bloc-info">
            <strong>Cartes étrangères</strong>
            <span className="muted small">Promos spéciales jamais sorties en français : Pikachu Van Gogh, Livraison spéciale, Futsal…</span>
          </div>
          <Icon name="chevron" size={18} className="muted" />
        </button>
      </div>
    </div>
  );
}

export function Serie({ id, treeState }) {
  const { tree, idx, error, loading, reload } = treeState;
  const bySet = useBySet(idx);
  const serie = tree?.find((s) => s.id === id);
  const sets = serie ? serie.sets.filter((st) => !st.parent).reverse() : [];
  return (
    <div className="page">
      <header className="set-head">
        <button className="icon-btn" onClick={() => go('blocs')} aria-label="Retour aux blocs"><Icon name="back" /></button>
        <div className="set-title"><div><h1>{serie?.name || 'Bloc'}</h1><p className="muted">{serie ? `${year(serie.releaseDate)} · ${sets.length} sets` : ''}</p></div></div>
      </header>
      {error ? <ErrorBox error={error} onRetry={reload} /> : null}
      {loading && !tree ? <Spinner label="Chargement" /> : null}
      <div className="sets">
        {sets.map((st) => {
          const b = bySet[st.id];
          const total = totalOf(st, idx);
          return (
            <button key={st.id} className={`set-card ${b ? 'started' : ''} ${isComplete(b?.unique, total) ? 'complete' : ''}`} onClick={() => go('set', st.id)}>
              <div className="set-card-logo"><Logo src={st.logo} alt={st.name} />{st.lang === 'en' ? <span className="badge abs">EN</span> : null}</div>
              <div className="set-card-info">
                <strong>{st.name}{isComplete(b?.unique, total) ? <CompleteTag small /> : null}</strong>
                <Progress value={b?.unique || 0} max={total} thin />
                <span className="small">
                  <span className={b ? '' : 'muted'}>{fmtInt(b?.unique || 0)} / {fmtInt(total)}</span>
                  {b ? <b className="gold">{fmtEur(b.value)}</b> : null}
                </span>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

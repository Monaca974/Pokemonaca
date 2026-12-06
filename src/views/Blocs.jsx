import { useMemo } from 'react';
import { go } from '../lib/hooks.js';
import { useApp } from '../lib/store.js';
import { summarize } from '../lib/value.js';
import { fmtEur, fmtInt, year } from '../lib/format.js';
import { Logo, Progress, Spinner, ErrorBox } from '../ui/bits.jsx';
import Icon from '../ui/icons.jsx';

function useBySet() {
  const coll = useApp((s) => s.coll);
  const prices = useApp((s) => s.prices);
  return useMemo(() => summarize(coll, prices).bySet, [coll, prices]);
}

export function Blocs({ treeState }) {
  const { tree, error, loading, reload } = treeState;
  const bySet = useBySet();
  return (
    <div className="page">
      <header className="page-head"><h1>Blocs</h1><p className="muted">Toutes les extensions françaises depuis 1999, promos comprises.</p></header>
      {error ? <ErrorBox error={error} onRetry={reload} /> : null}
      {loading && !tree ? <Spinner label="Chargement du catalogue" /> : null}
      <div className="blocs">
        {(tree || []).map((s) => {
          const total = s.sets.reduce((n, st) => n + (st.cardCount?.total || 0), 0);
          const owned = s.sets.reduce((n, st) => n + (bySet[st.id]?.unique || 0), 0);
          const value = s.sets.reduce((n, st) => n + (bySet[st.id]?.value || 0), 0);
          return (
            <button key={s.id} className={`bloc ${owned ? 'started' : ''}`} onClick={() => go('bloc', s.id)}>
              <div className="bloc-logo"><Logo src={s.logo} alt={s.name} /></div>
              <div className="bloc-info">
                <strong>{s.name}</strong>
                <span className="muted small">{year(s.releaseDate)} · {s.sets.length} sets</span>
                <Progress value={owned} max={total} thin />
                <span className="small">{fmtInt(owned)} / {fmtInt(total)} cartes{value ? <b className="gold"> · {fmtEur(value)}</b> : null}</span>
              </div>
              <Icon name="chevron" size={18} className="muted" />
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function Serie({ id, treeState }) {
  const { tree, error, loading, reload } = treeState;
  const bySet = useBySet();
  const serie = tree?.find((s) => s.id === id);
  const sets = serie ? [...serie.sets].reverse() : [];
  return (
    <div className="page">
      <header className="set-head">
        <button className="icon-btn" onClick={() => go('blocs')} aria-label="Retour aux blocs"><Icon name="back" /></button>
        <div className="set-title"><div><h1>{serie?.name || 'Bloc'}</h1><p className="muted">{serie ? `${year(serie.releaseDate)} · ${serie.sets.length} sets` : ''}</p></div></div>
      </header>
      {error ? <ErrorBox error={error} onRetry={reload} /> : null}
      {loading && !tree ? <Spinner label="Chargement" /> : null}
      <div className="sets">
        {sets.map((st) => {
          const b = bySet[st.id];
          const total = st.cardCount?.total || 0;
          return (
            <button key={st.id} className={`set-card ${b ? 'started' : ''}`} onClick={() => go('set', st.id)}>
              <div className="set-card-logo"><Logo src={st.logo} alt={st.name} /></div>
              <div className="set-card-info">
                <strong>{st.name}</strong>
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

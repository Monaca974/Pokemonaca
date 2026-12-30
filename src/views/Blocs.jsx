import { bonusCount } from '../lib/order.js';
import { CompleteTag, isComplete } from '../ui/Complete.jsx';
import { useMemo } from 'react';
import { go, usePref, money } from '../lib/hooks.js';
import { useApp } from '../lib/store.js';
import { summarize } from '../lib/value.js';
import { fmtEur, fmtInt, year } from '../lib/format.js';
import { Logo, Progress, Spinner, ErrorBox, Segmented, LabelSection, PageSlab } from '../ui/bits.jsx';
import Icon from '../ui/icons.jsx';
import { HomeSearch } from './Home.jsx';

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

/** En-tête commun de l'onglet Collection : sous-menus Cartes et Scellés. */
export function HubHead({ tab, meta, cell, cellSub }) {
  return (
    <>
      <header className="slab page-slab hub-slab">
        <div className="slab-main"><h1 className="slab-name">Collection</h1><p className="slab-meta">{meta || (tab === 'cartes' ? 'Cartes, par bloc et par set' : 'Produits scellés, par bloc et par set')}</p></div>
        {cell != null ? <div className="slab-grade"><strong>{cell}</strong>{cellSub ? <small>{cellSub}</small> : null}</div> : null}
      </header>
      <Segmented value={tab} onChange={(t) => go(t === 'cartes' ? 'collection' : 'scelles')} label="Cartes ou scellés"
        options={[{ value: 'cartes', label: 'Cartes', icon: 'cards' }, { value: 'scelles', label: 'Scellés', icon: 'box' }]} />
    </>
  );
}

/** Filtre « Seulement ce que j'ai », mémorisé séparément pour les cartes et les scellés. */
export function OwnedFilter({ value, onChange }) {
  return (
    <button className={`chip owned-filter ${value ? 'on' : ''}`} onClick={() => onChange(!value)} aria-pressed={value}>
      <Icon name={value ? 'check' : 'filter'} size={15} /> Seulement ce que j'ai
    </button>
  );
}

const SHORTCUTS = [
  { id: 'mescartes', label: 'Mes cartes', icon: 'cards' },
  { id: 'gradees', label: 'Gradées', icon: 'slab' },
  { id: 'etrangeres', label: 'Étrangères', icon: 'globe' },
  { id: 'doublons', label: 'Doublons', icon: 'copy2' },
];

export function Blocs({ treeState, openCard }) {
  const { tree, idx, error, loading, reload } = treeState;
  const bySet = useBySet(idx);
  const [mine, setMine] = usePref('blocsMine', false);
  const blocs = (tree || []).map((s) => {
    const main = s.sets.filter((st) => !st.parent);
    const total = s.sets.reduce((n, st) => n + (st.cardCount?.total || 0) - bonusCount(st.id), 0);
    const owned = main.reduce((n, st) => n + (bySet[st.id]?.unique || 0), 0);
    const value = main.reduce((n, st) => n + (bySet[st.id]?.value || 0), 0);
    return { s, main, total, owned, value };
  });
  const shown = mine ? blocs.filter((b) => b.owned) : blocs;
  return (
    <div className="page">
      <HubHead tab="cartes" />
      <HomeSearch idx={idx} openCard={openCard} />
      <nav className="hub-shortcuts" aria-label="Raccourcis">
        {SHORTCUTS.map((x) => (
          <button key={x.id} onClick={() => go(x.id)}><Icon name={x.icon} size={20} /><span>{x.label}</span></button>
        ))}
      </nav>
      <LabelSection title="Blocs" meta={`${fmtInt(blocs.filter((b) => b.owned).length)} entamés sur ${fmtInt(blocs.length)}`} action={<OwnedFilter value={mine} onChange={setMine} />} className="lsec-flush" />
      {error ? <ErrorBox error={error} onRetry={reload} /> : null}
      {loading && !tree ? <Spinner label="Chargement du catalogue" /> : null}
      {tree && mine && !shown.length ? <p className="empty">Aucune carte pour l'instant. Retire le filtre pour parcourir les blocs.</p> : null}
      <div className="blocs">
        {shown.map(({ s, main, total, owned, value }) => (
          <button key={s.id} className={`bloc ${owned ? 'started' : ''}`} onClick={() => go('bloc', s.id)}>
            <div className="bloc-logo"><Logo src={s.logo} alt={s.name} /></div>
            <div className="bloc-info">
              <strong>{s.name}</strong>
              <span className="muted small">{year(s.releaseDate)} · {main.length} set{main.length > 1 ? 's' : ''}</span>
              <Progress value={owned} max={total} thin />
              <span className="small">{fmtInt(owned)} / {fmtInt(total)} cartes{value ? <b className="gold"> · <span className="money">{money(value)}</span></b> : null}</span>
            </div>
            <Icon name="chevron" size={18} className="muted" />
          </button>
        ))}
      </div>
    </div>
  );
}

export function Serie({ id, treeState }) {
  const { tree, idx, error, loading, reload } = treeState;
  const bySet = useBySet(idx);
  const [mine] = usePref('blocsMine', false);
  const serie = tree?.find((s) => s.id === id);
  const sets = serie ? serie.sets.filter((st) => !st.parent && (!mine || bySet[st.id])).reverse() : [];
  return (
    <div className="page">
      <PageSlab back={{ onClick: () => go('collection'), label: 'Retour à Collection' }} title={serie?.name || 'Bloc'} meta={serie ? `${year(serie.releaseDate)} · ${sets.length} set${sets.length > 1 ? 's' : ''}` : ''} />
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
                  {b ? <b className="gold money">{money(b.value)}</b> : null}
                </span>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

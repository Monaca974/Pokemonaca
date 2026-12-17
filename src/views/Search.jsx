import { useDeferredValue, useMemo, useState } from 'react';
import { useAsync } from '../lib/hooks.js';
import { getAllCards, cardImage, extraCards } from '../lib/tcgdex.js';
import { setIdOf } from '../lib/tcgdexCore.js';
import { useApp, settingsOf } from '../lib/store.js';
import { cardValue, qtyOf } from '../lib/value.js';
import { norm, fmtInt } from '../lib/format.js';
import { Spinner, ErrorBox, Segmented } from '../ui/bits.jsx';
import CardTile from '../ui/CardTile.jsx';
import Icon from '../ui/icons.jsx';

const LIMIT = 150;

/** Index de recherche de toutes les cartes du catalogue (téléchargé une fois par semaine). */
export function useCardIndex(idx, enabled = true) {
  const all = useAsync(() => (enabled ? getAllCards() : Promise.resolve(null)), [enabled]);
  const index = useMemo(() => {
    if (!all.data || !idx) return null;
    const seen = new Set();
    return [...all.data, ...extraCards()]
      .filter((c) => idx[setIdOf(c.id)] && !seen.has(c.id) && seen.add(c.id))
      .map((c) => {
        const st = idx[setIdOf(c.id)];
        return { c, st, hay: norm(`${c.name} ${st.name}`) };
      });
  }, [all.data, idx]);
  return { ...all, index };
}

/** Cartes qui contiennent tous les mots cherchés (nom, set) ; un nombre cible le numéro de la carte. */
export function searchIndex(index, q, limit = LIMIT) {
  const toks = norm(q).split(/\s+/).filter(Boolean);
  if (!index || !toks.length) return [];
  const out = [];
  for (const r of index) {
    if (toks.every((t) => r.hay.includes(t) || (/\d/.test(t) && norm(r.c.localId).replace(/^0+/, '') === t.replace(/^0+/, '')))) {
      out.push(r);
      if (out.length >= limit) break;
    }
  }
  return out;
}

export default function Search({ idx, openCard, initial = '' }) {
  const [q, setQ] = useState(initial);
  const [scope, setScope] = useState('all');
  const dq = useDeferredValue(q);
  const all = useCardIndex(idx);
  const { index } = all;
  const cards = useApp((s) => s.coll.cards);
  const prices = useApp((s) => s.prices);
  const settings = useApp(settingsOf);

  const results = useMemo(() => {
    const toks = norm(dq).split(/\s+/).filter(Boolean);
    if (scope === 'owned') {
      const list = Object.entries(cards).filter(([, e]) => qtyOf(e) > 0).map(([id, e]) => {
        const st = idx?.[e.s];
        const c = { id, name: e.n, localId: e.l, image: e.img };
        return { c, st, e, hay: norm(`${e.n} ${st?.name || ''}`), value: cardValue(e, prices[id], settings).value };
      });
      return list
        .filter((r) => toks.every((t) => r.hay.includes(t) || norm(r.c.localId).replace(/^0+/, '') === t.replace(/^0+/, '')))
        .sort((a, b) => b.value - a.value);
    }
    return searchIndex(index, dq);
  }, [dq, scope, index, cards, prices, settings, idx]);

  return (
    <div className="page">
      <header className="page-head"><h1>Recherche</h1></header>
      <div className="searchbar">
        <Icon name="search" />
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ronflex, Dracaufeu 151, Pikachu 25…" autoFocus enterKeyHint="search" />
        {q ? <button className="icon-btn" onClick={() => setQ('')} aria-label="Effacer"><Icon name="close" size={18} /></button> : null}
      </div>
      <Segmented small value={scope} onChange={setScope} options={[{ value: 'all', label: 'Toutes les cartes' }, { value: 'owned', label: 'Ma collection' }]} />

      {scope === 'all' && all.loading && !all.data ? <Spinner label="Téléchargement du catalogue (une fois par semaine)" /> : null}
      {scope === 'all' && all.error ? <ErrorBox error={all.error} onRetry={all.reload} /> : null}

      {scope === 'all' && !dq ? <p className="empty">Cherche par nom de Pokémon, de set ou par numéro. Ajoute un numéro pour cibler une carte : « Ronflex 143 ».</p> : null}
      {dq && !results.length && (scope === 'owned' || index) ? <p className="empty">Aucune carte trouvée.</p> : null}
      {scope === 'owned' && !dq && !results.length ? <p className="empty">Ta collection est vide pour le moment.</p> : null}
      {results.length ? <p className="muted small count">{results.length >= LIMIT && scope === 'all' ? `${LIMIT}+ résultats, précise ta recherche` : `${fmtInt(results.length)} carte${results.length > 1 ? 's' : ''}`}</p> : null}

      <div className="tiles">
        {results.map((r) => (
          <CardTile key={r.c.id} card={r.c} entry={cards[r.c.id]} sub={r.st?.name || r.c.name} img={cardImage(r.c, 'low', idx)}
            price={scope === 'owned' ? r.value : null} onOpen={(c) => openCard(c, results.map((x) => x.c))} />
        ))}
      </div>
    </div>
  );
}

import { useDeferredValue, useMemo, useState } from 'react';
import { useAsync } from '../lib/hooks.js';
import { getAllCards, cardImage, extraCards } from '../lib/tcgdex.js';
import { setIdOf } from '../lib/tcgdexCore.js';
import { useApp, settingsOf } from '../lib/store.js';
import { cardValue, qtyOf } from '../lib/value.js';
import { norm, fmtInt } from '../lib/format.js';
import { getSearchData, cardHay, nicknamesOf, queryTokens, tokenMatch, rankResults } from '../lib/search.js';
import { Spinner, ErrorBox, Segmented } from '../ui/bits.jsx';
import CardTile from '../ui/CardTile.jsx';
import Icon from '../ui/icons.jsx';

const LIMIT = 150;

/** Surnoms ajoutés dans les fiches : { id de carte -> texte }. */
export function useCustomNicks() {
  const lists = useApp((s) => s.coll.lists);
  return useMemo(() => {
    const m = {};
    for (const l of Object.values(lists || {})) if (l.kind === 'nick' && !l.del && l.a) m[l.id] = l.a;
    return m;
  }, [lists]);
}

/** Index de recherche de toutes les cartes du catalogue (téléchargé une fois par semaine). */
export function useCardIndex(idx, enabled = true) {
  const all = useAsync(() => (enabled ? getAllCards() : Promise.resolve(null)), [enabled]);
  const sd = useAsync(() => (enabled ? getSearchData().catch(() => null) : Promise.resolve(null)), [enabled]);
  const custom = useCustomNicks();
  const index = useMemo(() => {
    if (!all.data || !idx) return null;
    const seen = new Set();
    const out = [...all.data, ...extraCards()]
      .filter((c) => idx[setIdOf(c.id)] && !seen.has(c.id) && seen.add(c.id))
      .map((c) => {
        const st = idx[setIdOf(c.id)];
        return { c, st, hay: cardHay(c, st, sd.data, custom[c.id]), nick: custom[c.id] || '' };
      });
    // Cartes spéciales étrangères hors du catalogue français (Skyridge, Futsal…)
    for (const f of sd.data?.foreign || []) {
      if (seen.has(f.id)) continue;
      const c = { id: f.id, name: f.name, localId: f.localId, image: f.image, s: f.sid };
      const st = idx[f.sid] || { id: f.sid, name: f.set, foreign: true };
      out.push({ c, st, hay: cardHay(c, st, sd.data, custom[c.id]), nick: custom[c.id] || '' });
    }
    return out;
  }, [all.data, idx, sd.data, custom]);
  return { ...all, index, data: sd.data };
}

/** Cartes qui contiennent tous les mots cherchés (nom, numéro, set, rareté, version, surnom), surnoms en tête. */
export function searchIndex(index, q, limit = LIMIT, data = null) {
  const toks = queryTokens(q);
  if (!index || !toks.length) return [];
  const out = [];
  for (const r of index) if (toks.every((t) => tokenMatch(t, r))) out.push(r);
  const nickOf = (r) => ` ${norm(`${(data ? nicknamesOf(r.c, r.st?.id, data) : []).join(' ')} ${r.nick || ''}`).replace(/[^a-z0-9]+/g, ' ')} `;
  return rankResults(out, toks, nickOf).slice(0, limit);
}

export default function Search({ idx, openCard, initial = '' }) {
  const [q, setQ] = useState(initial);
  const [scope, setScope] = useState('all');
  const dq = useDeferredValue(q);
  const all = useCardIndex(idx);
  const { index } = all;
  const custom = useCustomNicks();
  const cards = useApp((s) => s.coll.cards);
  const prices = useApp((s) => s.prices);
  const settings = useApp(settingsOf);

  const results = useMemo(() => {
    const toks = queryTokens(dq);
    if (scope === 'owned') {
      const list = Object.entries(cards).filter(([, e]) => qtyOf(e) > 0).map(([id, e]) => {
        const st = idx?.[e.s];
        const c = { id, name: e.n, localId: e.l, image: e.img };
        return { c, st, e, hay: cardHay(c, st, all.data, custom[id]), value: cardValue(e, prices[id], settings).value };
      });
      return list.filter((r) => toks.every((t) => tokenMatch(t, r))).sort((a, b) => b.value - a.value);
    }
    return searchIndex(index, dq, LIMIT, all.data);
  }, [dq, scope, index, cards, prices, settings, idx, all.data, custom]);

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

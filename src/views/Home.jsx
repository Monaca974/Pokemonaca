// Accueil : valeur de la collection (masquable), accès à « Ma collection », recherches de carte et d'extension, derniers ajouts.
import { useDeferredValue, useMemo, useState } from 'react';
import { go, usePref, money, MASK } from '../lib/hooks.js';
import { useApp, settingsOf } from '../lib/store.js';
import { summarize, qtyOf } from '../lib/value.js';
import { cardImage } from '../lib/tcgdex.js';
import { fmtEur, fmtInt, norm, year } from '../lib/format.js';
import { Logo, Progress, Spinner, CardImg } from '../ui/bits.jsx';
import CardTile from '../ui/CardTile.jsx';
import HScroll from '../ui/HScroll.jsx';
import Icon from '../ui/icons.jsx';
import { useCardIndex, searchIndex } from './Search.jsx';
import { queryTokens } from '../lib/search.js';
import { displayNum } from '../lib/order.js';
import { useBySet, totalOf } from './Blocs.jsx';
import { CompleteTag, isComplete } from '../ui/Complete.jsx';

const tileOf = (id, e) => ({ id, name: e.n, localId: displayNum(e.s, e.l), image: e.img, s: e.s });

export default function Home({ idx, openCard }) {
  const coll = useApp((s) => s.coll);
  const prices = useApp((s) => s.prices);
  const sp = useApp((s) => s.sealedPrices.prices);
  const settings = useApp(settingsOf);
  const [hidden, setHidden] = usePref('hideValue', true);

  const d = useMemo(() => {
    const sum = summarize(coll, prices, sp);
    const owned = Object.entries(coll.cards).filter(([, e]) => qtyOf(e) > 0);
    const recent = [...owned].sort(([, a], [, b]) => (b.a || b.t) - (a.a || a.t)).slice(0, 20);
    const sets = new Set(owned.map(([, e]) => idx?.[e.s]?.parent || e.s));
    // les 3 cartes les plus chères, pour illustrer la tuile « Ma collection »
    const top = [...owned].sort(([ia, a], [ib, b]) => (prices[ib]?.b?.t || 0) - (prices[ia]?.b?.t || 0)).slice(0, 3);
    return { sum, recent, sets: sets.size, top };
  }, [coll, prices, sp, settings, idx]);
  const { sum } = d;

  return (
    <div className="page home2">
      <section className="hero home-hero">
        <button className="icon-btn hero-gear" onClick={() => go('reglages')} aria-label="Réglages"><Icon name="gear" /></button>
        <button className="hero-main" onClick={() => go('stats')} aria-label="Voir les statistiques">
          <span className="eyebrow">Valeur estimée de la collection</span>
          <span className={`hero-value ${hidden ? 'masked' : ''}`}>{hidden ? MASK : fmtEur(sum.total)}</span>
          <span className="muted small hero-split">
            {hidden ? <>{fmtInt(sum.cards)} carte{sum.cards > 1 ? 's' : ''}{sum.sealedCount ? ` et ${fmtInt(sum.sealedCount)} scellé${sum.sealedCount > 1 ? 's' : ''}` : ''}</>
              : <>dont cartes {fmtEur(sum.cardsValue)}{sum.sealedCount ? ` · scellés ${fmtEur(sum.sealedValue)}` : ''}</>}
          </span>
          <span className="hero-link">Voir les stats <Icon name="chevron" size={13} /></span>
        </button>
        <button className="eye-btn" onClick={() => setHidden(!hidden)} aria-label={hidden ? 'Afficher la valeur' : 'Masquer la valeur'} aria-pressed={hidden}>
          <Icon name={hidden ? 'eyeoff' : 'eye'} size={20} />
        </button>
      </section>

      <button className="collection-tile" onClick={() => go('mescartes')}>
        <span className="ct-fan" aria-hidden="true">
          {d.top.map(([id, e], i) => <CardImg key={id} src={cardImage(tileOf(id, e), 'low', idx)} alt="" label={e.l} className={`fan f${i}`} />)}
        </span>
        <span className="ct-text">
          <strong>Mes cartes</strong>
          <small className="muted">{fmtInt(sum.unique)} cartes différentes dans {fmtInt(d.sets)} extension{d.sets > 1 ? 's' : ''}</small>
        </span>
        <Icon name="chevron" size={20} />
      </button>

      <HomeSearch idx={idx} openCard={openCard} />

      {d.recent.length ? (
        <section>
          <h2 className="sec">Derniers ajouts</h2>
          <HScroll>
            {d.recent.map(([id, e]) => (
              <CardTile key={id} card={tileOf(id, e)} entry={e} sub={idx?.[e.s]?.name} img={cardImage(tileOf(id, e), 'low', idx)} onOpen={(c) => openCard(c, d.recent.map(([i, x]) => tileOf(i, x)))} />
            ))}
          </HScroll>
        </section>
      ) : (
        <p className="empty">Ta collection est vide : cherche une carte ou une extension pour commencer.</p>
      )}

      <SetsInProgress idx={idx} />
    </div>
  );
}

/** Les sets touchés le plus récemment, avec leur avancement : reprendre là où on s'est arrêté. */
function SetsInProgress({ idx }) {
  const cards = useApp((s) => s.coll.cards);
  const bySet = useBySet(idx);
  const sets = useMemo(() => {
    if (!idx) return [];
    const last = {};
    for (const e of Object.values(cards)) {
      if (!qtyOf(e)) continue;
      const k = idx[e.s]?.parent || e.s;
      last[k] = Math.max(last[k] || 0, e.a || e.t || 0);
    }
    return Object.keys(last).filter((sid) => idx[sid] && bySet[sid]).sort((a, b) => last[b] - last[a]).slice(0, 4)
      .map((sid) => ({ st: idx[sid], b: bySet[sid], total: totalOf(idx[sid], idx) }));
  }, [cards, bySet, idx]);
  if (!sets.length) return null;
  return (
    <section>
      <div className="row-between"><h2 className="sec">Sets en cours</h2><button className="link" onClick={() => go('collection')}>Tous les blocs <Icon name="chevron" size={14} /></button></div>
      <div className="sets home-sets">
        {sets.map(({ st, b, total }) => {
          const done = isComplete(b.unique, total);
          return (
            <button key={st.id} className={`set-card started ${done ? 'complete' : ''}`} onClick={() => go('set', st.id)}>
              <div className="set-card-logo"><Logo src={st.logo} alt={st.name} /></div>
              <div className="set-card-info">
                <strong>{st.name}{done ? <CompleteTag small /> : null}</strong>
                <Progress value={b.unique} max={total} thin />
                <span className="small"><span>{fmtInt(b.unique)} / {fmtInt(total)}</span><b className="gold">{money(b.value)}</b></span>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}

/** Une seule recherche : extensions (par nom, sigle ou bloc) puis cartes. Touche « / » sur ordinateur. */
export function HomeSearch({ idx, openCard }) {
  const [q, setQ] = useState('');
  const dq = useDeferredValue(q);
  const [active, setActive] = useState(false);
  const all = useCardIndex(idx, active || !!q);
  const cards = useApp((s) => s.coll.cards);
  const bySet = useBySet(idx);
  const results = useMemo(() => searchIndex(all.index, dq, 60, all.data), [all.index, dq, all.data]);
  const sets = useMemo(() => {
    const toks = queryTokens(dq);
    if (!toks.length || !idx) return [];
    return Object.values(idx)
      .filter((st) => !st.parent)
      .filter((st) => {
        const hay = ` ${norm(`${st.name} ${st.serieName} ${st.id} ${all.data?.setWords[st.id] || ''}`).replace(/[^a-z0-9]+/g, ' ')} `;
        return toks.every((t) => (t.length <= 2 ? hay.includes(` ${t} `) : hay.includes(` ${t}`)));
      })
      .slice(0, 5);
  }, [dq, idx, all.data]);
  return (
    <section className="home-search">
      <label className="searchbar">
        <Icon name="search" />
        <input id="home-search" type="search" value={q} onChange={(e) => setQ(e.target.value)} onFocus={() => setActive(true)}
          placeholder="Chercher une carte ou une extension" enterKeyHint="search" aria-label="Chercher une carte ou une extension" />
        {q ? <button className="icon-btn" onClick={() => setQ('')} aria-label="Effacer"><Icon name="close" size={18} /></button> : <kbd className="kbd-hint" aria-hidden="true">/</kbd>}
      </label>
      {dq ? (
        <>
          {sets.length ? (
            <>
              <h3 className="sub">Extensions</h3>
              <ul className="set-results">
                {sets.map((st) => {
                  const total = totalOf(st, idx), owned = bySet[st.id]?.unique || 0;
                  return (
                    <li key={st.id}>
                      <button onClick={() => go('set', st.id)}>
                        <Logo src={st.logo} alt={st.name} className="sr-logo" fallback={<span className="sr-logo logo-fallback">{st.name}</span>} />
                        <span className="sr-text"><strong>{st.name}{isComplete(owned, total) ? <CompleteTag small /> : null}</strong><small className="muted">{st.serieName}{st.releaseDate ? ` · ${year(st.releaseDate)}` : ''} · {fmtInt(owned)}/{fmtInt(total)}</small>
                          <Progress value={owned} max={total} thin /></span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </>
          ) : null}
          {!all.index ? <Spinner label="Chargement du catalogue" /> : null}
          {all.index && !results.length && !sets.length ? <p className="empty">Aucune carte ni extension trouvée.</p> : null}
          {results.length ? <h3 className="sub">{results.length >= 60 ? 'Cartes : 60+, précise ta recherche' : `Cartes : ${results.length}`}</h3> : null}
          <div className="tiles">
            {results.map((r) => <CardTile key={r.c.id} card={r.c} entry={cards[r.c.id]} sub={r.st?.name} img={cardImage(r.c, 'low', idx)} onOpen={(c) => openCard(c, results.map((x) => x.c))} />)}
          </div>
        </>
      ) : null}
    </section>
  );
}

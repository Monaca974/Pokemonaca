// Accueil : valeur de la collection (masquable), accès à « Ma collection », recherches de carte et d'extension, derniers ajouts.
import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { go, usePref, money, MASK } from '../lib/hooks.js';
import { useApp, settingsOf, notePrice, bestPrice, ensureFrPrices, frChecked } from '../lib/store.js';
import { summarize, qtyOf, compactPrice, unitPrice, priceSource } from '../lib/value.js';
import { cardImage, getCard } from '../lib/tcgdex.js';
import { variantsOf } from '../lib/variants.js';
import { fmtEur, fmtInt, norm, year } from '../lib/format.js';
import { Logo, Progress, Spinner, CardImg, Segmented } from '../ui/bits.jsx';
import CardTile from '../ui/CardTile.jsx';
import HScroll from '../ui/HScroll.jsx';
import Icon from '../ui/icons.jsx';
import { useCardIndex, searchIndex, didYouMean } from './Search.jsx';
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
      <h1 className="sr-only">PokeMonaca, accueil</h1>
      <HomeSearch idx={idx} openCard={openCard} />

      <section className="slab value-line" aria-label="Valeur de la collection">
        <button className="slab-main" onClick={() => go('stats')} aria-label="Valeur de la collection, voir les statistiques">
          <span className="slab-meta"><span>Valeur de la collection</span></span>
          <span className={`vl-value ${hidden ? 'masked' : ''}`}>{hidden ? MASK : fmtEur(sum.total)}</span>
          <span className="vl-sub muted small">{fmtInt(sum.cards)} carte{sum.cards > 1 ? 's' : ''}{sum.sealedCount ? ` · ${fmtInt(sum.sealedCount)} scellé${sum.sealedCount > 1 ? 's' : ''}` : ''}</span>
        </button>
        <div className="vl-tools">
          <button className="eye-btn" onClick={() => setHidden(!hidden)} aria-label={hidden ? 'Afficher les montants' : 'Masquer les montants'} title={hidden ? 'Montants masqués : touche pour les afficher' : 'Touche pour masquer les montants'} aria-pressed={hidden}>
            <Icon name={hidden ? 'eye' : 'eyeoff'} size={20} /><small>{hidden ? 'Afficher' : 'Masquer'}</small>
          </button>
          <button className="icon-btn hero-gear" onClick={() => go('reglages')} aria-label="Réglages"><Icon name="gear" /><small>Réglages</small></button>
        </div>
      </section>

      <button className="collection-tile" onClick={() => go('mescartes')}>
        <span className="ct-fan" aria-hidden="true">
          {d.top.map(([id, e], i) => <CardImg key={id} src={cardImage(tileOf(id, e), 'low', idx)} alt="" label={e.l} className={`fan f${i}`} />)}
        </span>
        <span className="ct-text">
          <strong>Mes cartes</strong>
          <small className="muted">{fmtInt(sum.unique)} cartes différentes dans {fmtInt(d.sets)} set{d.sets > 1 ? 's' : ''}</small>
        </span>
        <Icon name="chevron" size={20} />
      </button>

      <SetsInProgress idx={idx} />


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
        <p className="empty">Ta collection est vide : cherche une carte ou un set pour commencer.</p>
      )}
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
    // sets vraiment entamés : au moins 5 cartes ou 3 % (une carte isolée ne fait pas un set « en cours »)
    const started = (sid) => { const n = bySet[sid]?.unique || 0, t = totalOf(idx[sid], idx) || 1; return n >= 5 || n / t >= 0.03; };
    return Object.keys(last).filter((sid) => idx[sid] && bySet[sid] && started(sid)).sort((a, b) => last[b] - last[a]).slice(0, 4)
      .map((sid) => ({ st: idx[sid], b: bySet[sid], total: totalOf(idx[sid], idx) }));
  }, [cards, bySet, idx]);
  // place gardée pendant le chargement de la liste des sets : « Derniers ajouts » ne saute pas
  if (!idx && Object.keys(cards).length >= 5) return (
    <section aria-busy="true">
      <div className="row-between"><h2 className="sec">Sets en cours</h2></div>
      <div className="sets home-sets sets-skel" aria-hidden="true"><i /><i /></div>
    </section>
  );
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

/** Prix FR (ou toutes langues) des premiers résultats : en boutique, la réponse à « combien ? » sans ouvrir la fiche. */
export function useResultPrices(rows) {
  const settings = useApp(settingsOf);
  const prices = useApp((s) => s.prices);
  const frJob = useApp((s) => s.frJob);
  const [dets, setDets] = useState({});
  const key = rows.map((r) => r.c.id).join(',');
  useEffect(() => {
    let stop = false;
    (async () => {
      const got = [];
      for (const r of rows) {
        if (stop) return;
        if (dets[r.c.id]) { got.push(r.c.id); continue; }
        const d = await getCard(r.c.id).catch(() => null);
        if (!d || stop) continue;
        notePrice(d);
        got.push(r.c.id);
        setDets((x) => ({ ...x, [r.c.id]: d }));
      }
      if (!stop) ensureFrPrices(got);
    })();
    return () => { stop = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  // recalculé quand un prix FR arrive : la tuile passe de « … » au prix FR (ou à « TL » s'il n'y en a pas)
  return useMemo(() => {
    const m = {};
    for (const [id, d] of Object.entries(dets)) {
      const v = variantsOf(d)[0];
      const pe = bestPrice(id, d);
      const unit = v ? unitPrice(pe, v.key, v.type, settings.priceField) : null;
      const cm = unit != null && priceSource(pe, v.key, v.type, settings.priceField) === 'cm';
      m[id] = { unit, intl: cm ? (frChecked(id) ? true : 'wait') : false };
    }
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dets, prices, frJob, settings.priceField]);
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
  const [own, setOwn] = useState('all');
  const shownRes = useMemo(() => results.filter((r) => (own === 'have' ? qtyOf(cards[r.c.id]) : own === 'miss' ? !qtyOf(cards[r.c.id]) : true)), [results, own, cards]);
  const rp = useResultPrices(shownRes.slice(0, 24));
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
          placeholder="Chercher une carte ou un set" enterKeyHint="search" aria-label="Chercher une carte ou un set" />
        {q ? <button className="icon-btn" onClick={() => setQ('')} aria-label="Effacer"><Icon name="close" size={18} /></button> : <kbd className="kbd-hint" aria-hidden="true">/</kbd>}
      </label>
      {dq ? (
        <>
          {sets.length ? (
            <>
              <h3 className="sub">Sets</h3>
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
          {all.ownedOnly ? <p className="muted small">Hors ligne : recherche limitée à tes cartes (le catalogue complet se télécharge au retour du réseau).</p> : null}
          {all.index && !results.length && !sets.length ? (() => {
            const dym = didYouMean(all.index, dq);
            return dym ? (
              <p className="empty">Aucun résultat pour « {dq} ». <button className="chip" onClick={() => setQ(dym)}>Tu voulais dire {dym} ?</button></p>
            ) : <p className="empty">Aucune carte ni set trouvé. Essaie le nom français (« Dracaufeu »), un numéro (« 158 »), ou scanne la carte en mode Vérifier.</p>;
          })() : null}
          {results.length ? (
            <div className="row-between search-head">
              <h3 className="sub">{results.length >= 60 ? 'Cartes : 60+' : `Cartes : ${results.length}`}</h3>
              <Segmented small value={own} onChange={setOwn} label="Filtrer les résultats" options={[{ value: 'all', label: 'Toutes' }, { value: 'have', label: 'Possédées' }, { value: 'miss', label: 'Manquantes' }]} />
            </div>
          ) : null}
          <div className="tiles">
            {shownRes.map((r) => <CardTile key={r.c.id} card={r.c} entry={cards[r.c.id]} sub={r.st?.name} img={cardImage(r.c, 'low', idx)} price={rp[r.c.id]?.unit} intl={rp[r.c.id]?.intl} onOpen={(c) => openCard(c, shownRes.map((x) => x.c))} />)}
          </div>
        </>
      ) : null}
    </section>
  );
}

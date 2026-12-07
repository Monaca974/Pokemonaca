import { useEffect, useMemo, useRef, useState } from 'react';
import { go } from '../lib/hooks.js';
import { useApp, settingsOf, refreshPrices } from '../lib/store.js';
import { summarize, cardValue, qtyOf, PRICE_FIELDS } from '../lib/value.js';
import { cardImage } from '../lib/tcgdex.js';
import { fmtEur, fmtInt, ago } from '../lib/format.js';
import { Progress, Logo } from '../ui/bits.jsx';
import CardTile from '../ui/CardTile.jsx';
import Icon from '../ui/icons.jsx';
import { ValueChart, Variations, Repartition } from './Stats.jsx';

export default function Home({ idx, openCard }) {
  const coll = useApp((s) => s.coll);
  const prices = useApp((s) => s.prices);
  const job = useApp((s) => s.priceJob);
  const sp = useApp((s) => s.sealedPrices.prices);
  const settings = useApp(settingsOf);

  const d = useMemo(() => {
    const sum = summarize(coll, prices, sp);
    const owned = Object.entries(coll.cards).filter(([, e]) => qtyOf(e) > 0)
      .map(([id, e]) => { const r = cardValue(e, prices[id], settings); return { id, e, value: r.value, intl: r.intl }; });
    const top = [...owned].sort((a, b) => b.value - a.value).slice(0, 20);
    const recent = [...owned].sort((a, b) => (b.e.a || b.e.t) - (a.e.a || a.e.t)).slice(0, 20);
    const boost = Object.values(coll.lists).filter((l) => l.kind === 'boost' && !l.del)
      .reduce((o, l) => ({ n: o.n + (l.n || 0), spent: o.spent + (l.p != null ? (l.n || 0) * l.p : 0) }), { n: 0, spent: 0 });
    const P = (sid) => idx?.[sid]?.parent || sid;
    const activity = {}, agg = {};
    for (const o of owned) { const k = P(o.e.s); activity[k] = Math.max(activity[k] || 0, o.e.a || o.e.t || 0); }
    for (const [sid, b] of Object.entries(sum.bySet)) {
      const a = (agg[P(sid)] ||= { unique: 0, value: 0 }); a.unique += b.unique; a.value += b.value;
    }
    const sets = Object.entries(agg).map(([sid, b]) => ({ sid, ...b, at: activity[sid] || 0 }))
      .sort((a, b) => b.at - a.at).slice(0, 8);
    let latest = null;
    for (const o of owned) { const u = prices[o.id]?.u; if (u && (!latest || u > latest)) latest = u; }
    return { sum, top, recent, sets, latest, boost };
  }, [coll, prices, settings, idx, sp]);

  const { sum } = d;
  const cardsShare = sum.total ? (sum.cardsValue / sum.total) * 100 : 100;
  const empty = !sum.unique && !sum.sealedCount;
  const tileOf = (o) => ({ id: o.id, name: o.e.n, localId: o.e.l, image: o.e.img, s: o.e.s });

  return (
    <div className="page home">
      <section className="hero">
        <button className="icon-btn hero-gear" onClick={() => go('reglages')} aria-label="Réglages"><Icon name="gear" /></button>
        <p className="eyebrow">Valeur estimée de la collection</p>
        <p className="hero-value">{fmtEur(sum.total)}</p>
        <div className="split">
          <div className="split-bar"><i style={{ width: `${cardsShare}%` }} /><b /></div>
          <div className="split-legend">
            <button onClick={() => go('blocs')}><i className="dot cards" /> Cartes <strong>{fmtEur(sum.cardsValue)}</strong></button>
            <button onClick={() => go('scelles')}><i className="dot sealed" /> Scellés <strong>{fmtEur(sum.sealedValue)}</strong></button>
          </div>
        </div>
        <p className="price-note muted small">
          {PRICE_FIELDS[settings.priceField].label} · cartes FR sur Cardmarket{d.latest ? ` · mis à jour ${ago(d.latest)}` : ''}
          {job ? <span className="job"> · actualisation {job.done}/{job.total}</span> : (
            <button className="link" onClick={() => refreshPrices({ force: true })}><Icon name="refresh" size={14} /> Actualiser</button>
          )}
        </p>
      </section>

      <section className="kpis">
        <div><strong>{fmtInt(sum.cards)}</strong><span>cartes</span></div>
        <div><strong>{fmtInt(sum.unique)}</strong><span>différentes</span></div>
        <div><strong>{fmtInt(new Set(Object.keys(sum.bySet).map((s) => idx?.[s]?.parent || s)).size)}</strong><span>sets entamés</span></div>
        <div><strong>{fmtInt(sum.sealedCount)}</strong><span>scellés</span></div>
      </section>
      <button className="gain-link" onClick={() => go('bilan')}>
        <section className="gain">
          <div><small>Dépensé (cartes + scellés)</small><strong>{fmtEur(sum.cost)}</strong></div>
          <div><small>Valeur de ces achats</small><strong>{fmtEur(sum.costedValue)}</strong></div>
          <div><small>Plus-value</small><strong className={sum.costedValue - sum.cost >= 0 ? 'up' : 'down'}>
            {sum.costedValue - sum.cost >= 0 ? '+' : ''}{fmtEur(sum.costedValue - sum.cost)}
            {sum.cost ? <em> ({Math.round(((sum.costedValue - sum.cost) / sum.cost) * 100)} %)</em> : null}</strong></div>
        </section>
        <span className="gain-foot small">
          <span><span className="origin booster">Booster</span> {fmtInt(sum.boosterCards)} carte{sum.boosterCards > 1 ? 's' : ''} · {fmtEur(sum.boosterValue)}</span>
          {d.boost.n ? <span className="muted">{fmtInt(d.boost.n)} booster{d.boost.n > 1 ? 's' : ''} ouvert{d.boost.n > 1 ? 's' : ''}{d.boost.spent ? ` · ${fmtEur(d.boost.spent)}` : ''}</span> : null}
          <span className="gold">Voir le bilan <Icon name="chevron" size={14} /></span>
        </span>
      </button>
      {sum.intlCards ? (
        <p className="intl-note muted small"><b>TL</b><span>{fmtEur(sum.intlValue)} ({fmtInt(sum.intlCards)} carte{sum.intlCards > 1 ? 's' : ''}) au prix Cardmarket toutes langues : aucun prix FR n'existe pour ces cartes (blocs Wizards, collection classique des 30 ans, promos…). Leur prix est marqué TL.</span></p>
      ) : null}
      {sum.unpriced ? <p className="muted small note">{fmtInt(sum.unpriced)} exemplaire{sum.unpriced > 1 ? 's' : ''} sans prix connu (tu peux saisir un prix manuel dans la fiche de la carte).</p> : null}

      {empty ? (
        <section className="empty-home">
          <h2>Commence ta collection</h2>
          <p className="muted">Ouvre un set et touche une carte pour l'ajouter, ou utilise la saisie rapide par numéros au retour d'un booster.</p>
          <div className="row-start">
            <button className="btn primary" onClick={() => go('blocs')}><Icon name="blocks" size={18} /> Parcourir les blocs</button>
            <button className="btn ghost" onClick={() => go('recherche')}><Icon name="search" size={18} /> Rechercher une carte</button>
          </div>
        </section>
      ) : (
        <>
          <ValueChart live={sum} />
          <section>
            <h2 className="sec">Mes cartes les plus précieuses</h2>
            <HScroll>
              {d.top.map((o) => <CardTile key={o.id} card={tileOf(o)} entry={o.e} price={o.value} intl={o.intl} sub={idx?.[o.e.s]?.name} img={cardImage(tileOf(o), 'low', idx)} onOpen={openCard} />)}
            </HScroll>
          </section>
          <section>
            <h2 className="sec">Ajoutées récemment</h2>
            <HScroll>
              {d.recent.map((o) => <CardTile key={o.id} card={tileOf(o)} entry={o.e} sub={idx?.[o.e.s]?.name} img={cardImage(tileOf(o), 'low', idx)} onOpen={openCard} />)}
            </HScroll>
          </section>
          <Variations coll={coll} prices={prices} settings={settings} idx={idx} openCard={openCard} />
          <Repartition sum={sum} idx={idx} />
          <section>
            <h2 className="sec">Sets en cours</h2>
            <div className="sets">
              {d.sets.map((s) => {
                const st = idx?.[s.sid];
                const total = (st?.cardCount?.total || 0) + (st?.children || []).reduce((n, c) => n + (idx[c]?.cardCount?.total || 0), 0);
                return (
                  <button key={s.sid} className="set-card started" onClick={() => go('set', s.sid)}>
                    <div className="set-card-logo"><Logo src={st?.logo} alt={st?.name || s.sid} /></div>
                    <div className="set-card-info">
                      <strong>{st?.name || s.sid}</strong>
                      <Progress value={s.unique} max={total} thin />
                      <span className="small"><span>{fmtInt(s.unique)} / {fmtInt(total)}</span><b className="gold">{fmtEur(s.value)}</b></span>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        </>
      )}
    </div>
  );
}

/** Rangée défilante : glisse libre au doigt, flèches à la souris. */
function HScroll({ children }) {
  const ref = useRef(null);
  const [edge, setEdge] = useState({ l: true, r: false });
  const upd = () => { const el = ref.current; if (el) setEdge({ l: el.scrollLeft < 8, r: el.scrollLeft + el.clientWidth > el.scrollWidth - 8 }); };
  useEffect(() => { upd(); }, [children]);
  const by = (dir) => ref.current?.scrollBy({ left: dir * ref.current.clientWidth * 0.8, behavior: 'smooth' });
  return (
    <div className="hs-wrap">
      <button className="hs-arrow l" disabled={edge.l} onClick={() => by(-1)} aria-label="Cartes précédentes"><Icon name="back" size={18} /></button>
      <div className="hscroll" ref={ref} onScroll={upd}>{children}</div>
      <button className="hs-arrow r" disabled={edge.r} onClick={() => by(1)} aria-label="Cartes suivantes"><Icon name="chevron" size={18} /></button>
    </div>
  );
}

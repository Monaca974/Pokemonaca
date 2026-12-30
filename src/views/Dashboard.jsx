import { bonusCount } from '../lib/order.js';
import { CompleteTag, isComplete } from '../ui/Complete.jsx';
import { useEffect, useMemo, useRef, useState } from 'react';
import { go, usePref, money } from '../lib/hooks.js';
import { useApp, settingsOf, refreshPrices } from '../lib/store.js';
import { summarize, cardValue, qtyOf, PRICE_FIELDS } from '../lib/value.js';
import { cardImage } from '../lib/tcgdex.js';
import { fmtEur, fmtInt, ago } from '../lib/format.js';
import { Progress, Logo, PageSlab } from '../ui/bits.jsx';
import HScroll from '../ui/HScroll.jsx';
import CardTile from '../ui/CardTile.jsx';
import Icon from '../ui/icons.jsx';
import { ValueChart, Variations, Repartition } from './Stats.jsx';

export default function Dashboard({ idx, openCard }) {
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
    const sets = Object.entries(agg).map(([sid, b]) => {
      const st = idx?.[sid];
      const total = (st?.cardCount?.total || 0) - bonusCount(sid) + (st?.children || []).reduce((n, c) => n + (idx[c]?.cardCount?.total || 0), 0);
      return { sid, ...b, at: activity[sid] || 0, pct: total ? b.unique / total : 0 };
    }).filter((s) => s.unique > 0).sort((a, b) => b.pct - a.pct || b.value - a.value);
    let latest = null;
    for (const o of owned) { const u = prices[o.id]?.u; if (u && (!latest || u > latest)) latest = u; }
    return { sum, top, recent, sets, latest, boost };
  }, [coll, prices, settings, idx, sp]);

  const { sum } = d;
  const cardsShare = sum.total ? (sum.cardsValue / sum.total) * 100 : 100;
  const empty = !sum.unique && !sum.sealedCount;
  const tileOf = (o) => ({ id: o.id, name: o.e.n, localId: o.e.l, image: o.e.img, s: o.e.s });

  const [hidden, setHidden] = usePref('hideValue', true);
  return (
    <div className="page home">
      <PageSlab title="Stats" meta={<><span>{fmtInt(sum.cards)} cartes</span><span>{fmtInt(sum.sealedCount || 0)} scellés</span></>} cell={fmtInt(sum.unique || 0)} cellSub="différentes" />
      <section className="hero">
        <span className="hero-tools">
          <button className="eye-btn" onClick={() => setHidden(!hidden)} aria-label={hidden ? 'Afficher les montants' : 'Masquer les montants'} title={hidden ? 'Montants masqués : touche pour les afficher' : 'Touche pour masquer les montants'} aria-pressed={hidden}><Icon name={hidden ? 'eyeoff' : 'eye'} size={20} /></button>
          <button className="icon-btn" onClick={() => go('reglages')} aria-label="Réglages"><Icon name="gear" /></button>
        </span>
        <p className="eyebrow">Valeur estimée de la collection</p>
        <p className="hero-value money">{money(sum.total)}</p>
        <div className="split">
          <div className="split-bar"><i style={{ width: `${cardsShare}%` }} /><b /></div>
          <div className="split-legend">
            <button onClick={() => go('collection')}><i className="dot cards" /> Cartes <strong className="money">{money(sum.cardsValue)}</strong></button>
            <button onClick={() => go('scelles')}><i className="dot sealed" /> Scellés <strong className="money">{money(sum.sealedValue)}</strong></button>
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
          <div><small>Dépensé</small><strong className="money">{money(sum.cost)}</strong></div>
          <div><small>Ces achats valent</small><strong className="money">{money(sum.costedValue)}</strong></div>
          <div><small>Plus-value</small><strong className={`money ${sum.costedValue - sum.cost >= 0 ? 'up' : 'down'}`}>
            {money(sum.costedValue - sum.cost, true)}
            {sum.cost ? <em> ({Math.round(((sum.costedValue - sum.cost) / sum.cost) * 100)} %)</em> : null}</strong></div>
        </section>
        <span className="gain-foot small">
          <span className="muted">{fmtInt(sum.boosterCards)} carte{sum.boosterCards > 1 ? 's' : ''} sans prix d'achat (boosters, cadeaux…) · {money(sum.boosterValue)}</span>
          {d.boost.n ? <span className="muted">{fmtInt(d.boost.n)} booster{d.boost.n > 1 ? 's' : ''} ouvert{d.boost.n > 1 ? 's' : ''}{d.boost.spent ? ` · ${money(d.boost.spent)}` : ''}</span> : null}
          <span className="gold">Voir le bilan <Icon name="chevron" size={14} /></span>
        </span>
      </button>
      {sum.intlCards ? (
        <p className="intl-note muted small"><b>TL</b><span>{fmtInt(sum.intlCards)} carte{sum.intlCards > 1 ? 's' : ''} sans prix FR ({money(sum.intlValue)}) : comptées au prix Cardmarket toutes langues.</span></p>
      ) : null}
      {sum.unpriced ? <p className="muted small note">{fmtInt(sum.unpriced)} exemplaire{sum.unpriced > 1 ? 's' : ''} sans prix connu (tu peux saisir un prix manuel dans la fiche de la carte).</p> : null}

      {empty ? (
        <section className="empty-home">
          <h2>Commence ta collection</h2>
          <p className="muted">Ouvre un set et touche une carte pour l'ajouter, ou utilise la saisie rapide par numéros au retour d'un booster.</p>
          <div className="row-start">
            <button className="btn primary" onClick={() => go('collection')}><Icon name="blocks" size={18} /> Parcourir les blocs</button>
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
            <h2 className="sec">Sets entamés <small className="muted">du plus avancé au moins avancé</small></h2>
            <div className="sets">
              {d.sets.map((s) => {
                const st = idx?.[s.sid];
                const total = (st?.cardCount?.total || 0) - bonusCount(s.sid) + (st?.children || []).reduce((n, c) => n + (idx[c]?.cardCount?.total || 0), 0);
                return (
                  <button key={s.sid} className={`set-card started ${isComplete(s.unique, total) ? 'complete' : ''}`} onClick={() => go('set', s.sid)}>
                    <div className="set-card-logo"><Logo src={st?.logo} alt={st?.name || s.sid} /></div>
                    <div className="set-card-info">
                      <strong>{st?.name || s.sid}{isComplete(s.unique, total) ? <CompleteTag small /> : null}</strong>
                      <Progress value={s.unique} max={total} thin />
                      <span className="small"><span>{fmtInt(s.unique)} / {fmtInt(total)}</span><b className="gold money">{money(s.value)}</b></span>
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


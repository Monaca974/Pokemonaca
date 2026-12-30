// Bilan des dépenses : ce que la collection a coûté, ce que valent ces achats, la part venue des boosters.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useAsync, go, money, moneyHidden } from '../lib/hooks.js';
import { useApp, settingsOf, fetchHistory } from '../lib/store.js';
import { summarize, cardValue, sealedValue, paidOf, qtyOf } from '../lib/value.js';
import { cardImage } from '../lib/tcgdex.js';
import { fmtEur, fmtInt } from '../lib/format.js';
import { Segmented, CardImg, EyeToggle, PageSlab, Spinner } from '../ui/bits.jsx';
import Icon from '../ui/icons.jsx';

// montants masqués : dans le Bilan, rien qui permette de refaire un total (prix d'un booster, payé / vaut, %)
const pct = (gain, cost) => (cost > 0 && !moneyHidden() ? `${gain >= 0 ? '+' : ''}${Math.round((gain / cost) * 100)} %` : '');
const signed = (x) => `${money(x, true)}`;
const monthOf = (d) => (d ? new Date(d).toLocaleDateString('fr-CA').slice(0, 7) : null);
const monthLabel = (m) => new Date(`${m}-01T12:00:00`).toLocaleDateString('fr-FR', { month: 'short', year: '2-digit' });

/** Toutes les données du bilan, calculées une fois. */
export function useBilan(idx) {
  const coll = useApp((s) => s.coll);
  const prices = useApp((s) => s.prices);
  const sp = useApp((s) => s.sealedPrices.prices);
  const settings = useApp(settingsOf);
  return useMemo(() => {
    const sum = summarize(coll, prices, sp);
    const P = (sid) => idx?.[sid]?.parent || sid;
    // Boosters ouverts (dépense à part)
    const boosters = Object.values(coll.lists).filter((l) => l.kind === 'boost' && !l.del && l.n > 0)
      .map((l) => ({ s: l.s, n: l.n, p: l.p ?? null, spent: l.p != null ? l.n * l.p : null, log: l.log || {} }));
    const boosterN = boosters.reduce((s, b) => s + b.n, 0);
    const boosterSpent = boosters.reduce((s, b) => s + (b.spent || 0), 0);
    const boosterNoPrice = boosters.filter((b) => b.p == null).length;
    // Achats exemplaire par exemplaire (pour les affaires et les dépenses par mois)
    const deals = [], months = {};
    const addMonth = (m, k, v) => { if (!m) return; const o = (months[m] ||= { cards: 0, sealed: 0 }); o[k] += v; };
    const byBloc = {};
    const blocOf = (sid) => {
      const top = idx?.[P(sid)];
      const key = top?.serieId || '_';
      const b = (byBloc[key] ||= { key, name: top?.serieName || 'Autres', order: top?.order ?? 9999, sets: {}, cost: 0, costedValue: 0, boosterValue: 0, boosterSpent: 0 });
      const set = (b.sets[P(sid)] ||= { id: P(sid), name: idx?.[P(sid)]?.name || sid, order: idx?.[P(sid)]?.order ?? 9999, cost: 0, costedValue: 0, boosterValue: 0, boosterCards: 0, boosterSpent: null, boosters: 0 });
      return [b, set];
    };
    for (const [id, e] of Object.entries(coll.cards)) {
      if (!qtyOf(e)) continue;
      const r = cardValue(e, prices[id], settings);
      const [b, set] = blocOf(e.s);
      b.cost += r.cost; b.costedValue += r.costedValue; b.boosterValue += r.boosterValue;
      set.cost += r.cost; set.costedValue += r.costedValue; set.boosterValue += r.boosterValue; set.boosterCards += r.booster;
      for (const x of r.bought) {
        addMonth(monthOf(x.bd || e.a || e.t), 'cards', x.paid);
        if (x.paid > 0 && x.value != null) deals.push({ id, e, vk: x.vk, paid: x.paid, value: x.value, gain: x.value - x.paid });
      }
    }
    for (const it of Object.values(coll.sealed)) {
      const r = sealedValue(it, sp?.[it.p]);
      if (!r.qty) continue;
      if (r.cost || r.costedValue) {
        const [b, set] = blocOf(it.s || '_');
        b.cost += r.cost; b.costedValue += r.costedValue; set.cost += r.cost; set.costedValue += r.costedValue;
      }
      for (const l of it.lots || []) { const p = paidOf(l); if (p != null) addMonth(monthOf(l.bd || it.t), 'sealed', p); }
    }
    for (const bo of boosters) {
      const [b, set] = blocOf(bo.s);
      set.boosters = bo.n; set.boosterSpent = bo.spent; set.boosterPrice = bo.p;
      b.boosterSpent += bo.spent || 0;
    }
    const blocs = Object.values(byBloc)
      .map((b) => ({ ...b, sets: Object.values(b.sets).filter((s) => s.cost || s.costedValue || s.boosterValue || s.boosters).sort((x, y) => x.order - y.order) }))
      .filter((b) => b.sets.length).sort((x, y) => x.order - y.order);
    deals.sort((a, b) => b.gain - a.gain);
    return {
      sum, boosters, boosterN, boosterSpent, boosterNoPrice, blocs,
      best: deals.filter((d) => d.gain > 0).slice(0, 5),
      worst: [...deals].reverse().filter((d) => d.gain < 0).slice(0, 5),
      months: Object.entries(months).sort(([a], [b]) => a.localeCompare(b)).map(([m, v]) => ({ m, ...v })),
    };
  }, [coll, prices, sp, settings, idx]);
}

export default function Bilan({ idx, openCard }) {
  const B = useBilan(idx);
  // tout premier chargement (collection pas encore arrivée) : on attend au lieu d'afficher des zéros
  const firstSync = useApp((s) => !s.sync.at && s.sync.state !== 'ok' && !Object.keys(s.coll.cards).length);
  const { sum } = B;
  const cardsGain = sum.cardsCosted - sum.cardsCost;
  const sealedGain = sum.sealedCosted - sum.sealedCost;
  const totalGain = cardsGain + sealedGain;
  const tileOf = (d) => ({ id: d.id, name: d.e.n, localId: d.e.l, image: d.e.img, s: d.e.s });
  if (firstSync) return <div className="page bilan"><PageSlab back={{ onClick: () => go('stats'), label: 'Retour aux stats' }} title="Bilan" meta="Chargement de ta collection…" /><Spinner label="Chargement" /></div>;
  return (
    <div className="page bilan">
      <PageSlab back={{ onClick: () => go('stats'), label: 'Retour aux stats' }} title="Bilan" meta="Ce que t'a coûté ta collection, ce que valent ces achats" action={<EyeToggle />} />

      <table className="bilan-table">
        <thead><tr><th scope="col"><span className="sr-only">Achats</span></th><th scope="col">Dépensé</th><th scope="col">Vaut</th><th scope="col">Plus-value</th></tr></thead>
        <tbody>
          <KpiRow title="Cartes" sub={`${fmtInt(sum.cardsBought)} exemplaire${sum.cardsBought > 1 ? 's' : ''} acheté${sum.cardsBought > 1 ? 's' : ''}`} spent={sum.cardsCost} value={sum.cardsCosted} gain={cardsGain} />
          <KpiRow title="Scellés" sub={sum.sealedCost || sum.sealedCosted ? null : 'aucun prix d\'achat saisi'} spent={sum.sealedCost} value={sum.sealedCosted} gain={sealedGain} />
        </tbody>
        <tfoot><KpiRow title="Total" spent={sum.cost} value={sum.costedValue} gain={totalGain} /></tfoot>
      </table>
      <p className="bilan-note small muted">Les {fmtInt(sum.boosterCards)} carte{sum.boosterCards > 1 ? 's' : ''} sans prix d'achat (boosters, cadeaux…) valent <strong>{money(sum.boosterValue)}</strong> : elles ne comptent pas dans la plus-value. Valeur totale de la collection : <strong>{money(sum.total)}</strong>.</p>
      <section className="panel">
        <h2 className="sec">Boosters ouverts <small className="muted">dépense à part</small></h2>
        {!B.boosters.length ? (
          <p className="muted small">Note tes boosters ouverts depuis la page de chaque set (« Boosters »), avec le prix moyen d'un booster : leur coût apparaîtra ici.</p>
        ) : (
          <>
            <div className="bilan-boost">
              <div><small>Boosters</small><strong>{fmtInt(B.boosterN)}</strong></div>
              <div><small>Dépensé</small><strong>{money(B.boosterSpent)}</strong>{B.boosterNoPrice ? <span className="muted small">{B.boosterNoPrice} set{B.boosterNoPrice > 1 ? 's' : ''} sans prix</span> : null}</div>
            </div>
            <table className="bilan-table boost-table">
              <thead><tr><th scope="col">Set</th><th scope="col">Dépensé</th><th scope="col">Cartes sans prix d'achat</th></tr></thead>
              <tbody>
                {B.blocs.flatMap((b) => b.sets).filter((s) => s.boosters).map((s) => (
                  <tr key={s.id}>
                    <th scope="row"><button className="link-btn row-link" onClick={() => go('set', s.id)}>{s.name}</button><small className="muted">{fmtInt(s.boosters)} booster{s.boosters > 1 ? 's' : ''}{s.boosterPrice != null ? ` × ${money(s.boosterPrice)}` : ' · prix à saisir'}</small></th>
                    <td>{s.boosterSpent != null ? money(s.boosterSpent) : '—'}</td>
                    <td>{money(s.boosterValue)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="muted small">L'app ne sait pas de quel booster vient chaque carte : la colonne compte toutes les cartes du set sans prix d'achat.</p>
          </>
        )}
      </section>

      <ProfitChart live={sum} />
      <MonthlySpend months={B.months} />

      <section className="panel">
        <h2 className="sec">Meilleures et pires affaires <small className="muted">cartes achetées</small></h2>
        {!B.best.length && !B.worst.length ? <p className="muted small">Saisis le prix payé de tes cartes achetées (fiche de la carte) pour voir ici les plus fortes plus-values et moins-values.</p> : (
          <div className="deals">
            {[['Plus-values', B.best], ['Moins-values', B.worst]].map(([t, list]) => (
              <div key={t}>
                <h3 className="sub">{t}</h3>
                {!list.length ? <p className="muted small">Aucune pour l'instant.</p> : (
                  <ul className="rows">
                    {list.map((d) => (
                      <li key={d.id + d.vk + d.paid}>
                        <button className="var-row" onClick={() => openCard(tileOf(d))}>
                          <CardImg src={cardImage(tileOf(d), 'low', idx)} alt="" label={d.e.l} className="thumb" />
                          <span className="row-main"><strong>{d.e.n}</strong><small className="muted">{idx?.[d.e.s]?.name || d.e.s} · payé {money(d.paid)} · vaut {money(d.value)}</small></span>
                          <span className="row-price"><strong className={moneyHidden() ? '' : d.gain >= 0 ? 'up' : 'down'}>{signed(d.gain)}</strong><small className="muted">{pct(d.gain, d.paid)}</small></span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="panel">
        <h2 className="sec">Par bloc et par set</h2>
        {!B.blocs.length ? <p className="muted small">Rien à afficher pour l'instant.</p> : (
          <>
            <div className="bl-row bl-cols" aria-hidden="true"><span className="bl-name" /><span className="bl-num">dépensé</span><span className="bl-num">plus-value</span><span className="bl-num">sans prix</span></div>
            {B.blocs.map((b) => <BlocRow key={b.key} b={b} />)}
          </>
        )}
      </section>
    </div>
  );
}

function KpiRow({ title, spent, value, gain, sub }) {
  const empty = !spent && !value;
  return (
    <tr className={empty ? 'empty-row' : ''}>
      <th scope="row">{title}{sub ? <small className="muted">{sub}</small> : null}</th>
      <td>{empty ? '—' : money(spent)}</td>
      <td>{empty ? '—' : money(value)}</td>
      <td className={empty || !gain || moneyHidden() ? '' : gain > 0 ? 'up' : 'down'}>{empty ? '—' : <>{signed(gain)}{spent ? <small>{pct(gain, spent)}</small> : null}</>}</td>
    </tr>
  );
}

function BlocRow({ b }) {
  const [open, setOpen] = useState(false);
  const gain = b.costedValue - b.cost;
  return (
    <div className="bloc-bilan">
      <button className="bl-row head" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className="bl-name"><Icon name="chevron" size={14} className={`chev ${open ? 'open' : ''}`} /> {b.name}</span>
        <span className="bl-num"><small>dépensé</small>{money(b.cost)}</span>
        <span className="bl-num"><small>plus-value</small>{b.cost || b.costedValue ? <b className={moneyHidden() ? '' : gain >= 0 ? 'up' : 'down'}>{signed(gain)}</b> : <b className="muted">—</b>}</span>
        <span className="bl-num"><small>sans prix</small><b className="gold">{money(b.boosterValue)}</b></span>
      </button>
      {open ? (
        <ul className="bilan-rows sub">
          {b.sets.map((s) => {
            const g = s.costedValue - s.cost;
            return (
              <li key={s.id}>
                <button className="bl-row" onClick={() => go('set', s.id)}>
                  <span className="bl-name">{s.name}{s.boosters ? <small className="muted">{fmtInt(s.boosters)} boosters ouverts{s.boosterSpent != null ? ` · ${money(s.boosterSpent)}` : ''}</small> : null}</span>
                  <span className="bl-num"><small>dépensé</small>{money(s.cost)}</span>
                  <span className="bl-num"><small>plus-value</small>{s.cost || s.costedValue ? <b className={moneyHidden() ? '' : g >= 0 ? 'up' : 'down'}>{signed(g)}</b> : <b className="muted">—</b>}</span>
                  <span className="bl-num"><small>sans prix</small><b className="gold">{money(s.boosterValue)}</b></span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}

function useWidth() {
  const ref = useRef(null);
  const [w, setW] = useState(600);
  useEffect(() => {
    const el = ref.current; if (!el) return undefined;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el); setW(el.clientWidth);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

/** Dépensé et valeur des achats au fil du temps (relevé chaque nuit). */
function ProfitChart({ live }) {
  const { data, loading } = useAsync(() => fetchHistory().catch(() => []), []);
  const [ref, w] = useWidth();
  const [hover, setHover] = useState(null);
  const pts = useMemo(() => {
    const today = new Date().toLocaleDateString('fr-CA');
    const h = (data || []).filter((p) => p.d !== today && p.costed != null);
    h.push({ d: today, cost: live.cost, costed: live.costedValue });
    return h;
  }, [data, live]);
  const H = 150, pl = 8, pr = 8, pt = 12, pb = 22;
  const all = pts.flatMap((p) => [p.cost, p.costed]);
  const still = (k) => { const v = pts.map((p) => p[k]); return Math.max(...v) - Math.min(...v) < Math.max(0.5, Math.max(...v) * 0.02); };
  const flat = still('cost') && still('costed');
  const lo = Math.max(0, Math.min(...all) * 0.9), hi = Math.max(...all, 1) * 1.08;
  const x = (i) => pl + (pts.length > 1 ? (i / (pts.length - 1)) * (w - pl - pr) : (w - pl - pr) / 2);
  const y = (v) => pt + (1 - (v - lo) / (hi - lo || 1)) * (H - pt - pb);
  const line = (k) => pts.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p[k]).toFixed(1)}`).join('');
  const hp = hover != null ? pts[hover] : null;
  const onMove = (e) => {
    if (pts.length < 2) return;
    const r = ref.current.getBoundingClientRect();
    setHover(Math.max(0, Math.min(pts.length - 1, Math.round(((e.clientX - r.left - pl) / (w - pl - pr)) * (pts.length - 1)))));
  };
  return (
    <section className="panel chart-panel">
      <h2 className="sec">Rentabilité dans le temps</h2>
      {pts.length >= 2 && !flat ? <div className="legend small"><span><i className="sw spent" /> Dépensé</span><span><i className="sw worth" /> Valeur de ces achats</span></div> : null}
      <div className={`chart ${!loading && (pts.length < 2 || flat) ? 'is-empty' : ''}`} ref={ref} onPointerMove={onMove} onPointerLeave={() => setHover(null)} style={loading && !data ? { minHeight: H } : undefined}>
        {loading && !data ? <span className="sr-only">Chargement de l'historique</span> : pts.length < 2 || flat ? (
          <p className="muted small chart-empty">{pts.length < 2 ? "Aujourd'hui" : `Depuis le ${new Date(pts[0].d).toLocaleDateString('fr-FR')}, rien n'a bougé`} : {money(live.cost)} dépensés pour des achats qui valent {money(live.costedValue)}. La courbe apparaîtra quand les valeurs bougeront.</p>
        ) : (
          <svg width={w} height={H} role="img" aria-label={`Dépensé ${money(live.cost)}, valeur de ces achats ${money(live.costedValue)}`}>
            <path d={line('cost')} className="ln spent" />
            <path d={line('costed')} className="ln worth" />
            {hp ? (
              <g>
                <line x1={x(hover)} x2={x(hover)} y1={pt} y2={H - pb} className="cross" />
                <circle cx={x(hover)} cy={y(hp.cost)} r="4" className="dot spent" />
                <circle cx={x(hover)} cy={y(hp.costed)} r="4" className="dot worth" />
              </g>
            ) : null}
            <text x={pl} y={H - 6} className="axis">{new Date(pts[0].d).toLocaleDateString('fr-FR')}</text>
            <text x={w - pr} y={H - 6} className="axis" textAnchor="end">{new Date(pts[pts.length - 1].d).toLocaleDateString('fr-FR')}</text>
          </svg>
        )}
        {hp ? (
          <div className="tip" style={{ left: Math.min(Math.max(x(hover), 85), w - 85) }}>
            <b>{new Date(hp.d).toLocaleDateString('fr-FR')}</b>
            <span>Dépensé {money(hp.cost)}</span><span>Valeur {money(hp.costed)}</span>
            <span className={hp.costed - hp.cost >= 0 ? 'up' : 'down'}>{signed(hp.costed - hp.cost)}</span>
          </div>
        ) : null}
      </div>
    </section>
  );
}

/** Dépenses par mois (date d'achat, sinon date d'ajout), cartes et scellés empilés. */
function MonthlySpend({ months }) {
  const [period, setPeriod] = useState(12);
  const [ref, w] = useWidth();
  const [hover, setHover] = useState(null);
  const list = useMemo(() => {
    if (!months.length) return [];
    // mois consécutifs, y compris ceux sans dépense
    const out = [];
    const end = new Date(); const start = new Date(`${months[0].m}-01T12:00:00`);
    const map = Object.fromEntries(months.map((m) => [m.m, m]));
    for (let d = new Date(start); d <= end; d.setMonth(d.getMonth() + 1)) {
      const m = d.toLocaleDateString('fr-CA').slice(0, 7);
      out.push(map[m] || { m, cards: 0, sealed: 0 });
    }
    return period ? out.slice(-period) : out;
  }, [months, period]);
  const H = 150, pb = 22, pt = 10;
  const active = months.filter((m) => m.cards + m.sealed > 0);
  if (active.length < 2) {
    const m = active[0];
    return (
      <section className="panel chart-panel">
        <h2 className="sec">Dépenses par mois</h2>
        <p className="muted small">{m ? `Un seul mois avec des achats pour l'instant : ${monthLabel(m.m)}, ${money(m.cards)} de cartes${m.sealed ? ` et ${money(m.sealed)} de scellés` : ''}. Le graphique apparaîtra à partir de deux mois.` : 'Aucun achat avec prix renseigné pour l\'instant.'}</p>
      </section>
    );
  }
  const max = Math.max(1, ...list.map((m) => m.cards + m.sealed));
  const bw = list.length ? (w / list.length) : w;
  const hm = hover != null ? list[hover] : null;
  return (
    <section className="panel chart-panel">
      <div className="chart-head">
        <h2 className="sec">Dépenses par mois</h2>
        <Segmented small value={period} onChange={setPeriod} options={[{ value: 12, label: '12 mois' }, { value: 0, label: 'Tout' }]} />
      </div>
      <div className="legend small"><span><i className="sw cards" /> Cartes</span><span><i className="sw sealed" /> Scellés</span></div>
      <div className="chart" ref={ref} onPointerLeave={() => setHover(null)}>
        {!list.length ? <p className="muted small chart-empty">Aucun achat avec prix renseigné pour l'instant.</p> : (
          <svg width={w} height={H} role="img" aria-label="Dépenses par mois, cartes et scellés">
            {list.map((m, i) => {
              const hc = (m.cards / max) * (H - pt - pb), hs = (m.sealed / max) * (H - pt - pb);
              const bwid = Math.max(2, Math.min(36, bw * 0.64)), bx = i * bw + (bw - bwid) / 2;
              return (
                <g key={m.m} onPointerEnter={() => setHover(i)}>
                  <rect x={i * bw} y={0} width={bw} height={H} fill="transparent" />
                  {m.cards ? <rect x={bx} y={H - pb - hc} width={bwid} height={hc} rx="3" className="bar cards" /> : null}
                  {m.sealed ? <rect x={bx} y={H - pb - hc - hs - (m.cards ? 2 : 0)} width={bwid} height={hs} rx="3" className="bar sealed" /> : null}
                  {(list.length <= 12 || i % Math.ceil(list.length / 8) === 0) ? <text x={i * bw + bw / 2} y={H - 6} className="axis" textAnchor="middle">{monthLabel(m.m)}</text> : null}
                </g>
              );
            })}
          </svg>
        )}
        {hm ? (
          <div className="tip" style={{ left: Math.min(Math.max(hover * bw + bw / 2, 75), w - 75) }}>
            <b>{monthLabel(hm.m)}</b><span>Cartes {money(hm.cards)}</span><span>Scellés {money(hm.sealed)}</span>
          </div>
        ) : null}
      </div>
    </section>
  );
}

import { useEffect, useMemo, useRef, useState } from 'react';
import { useAsync, go, money, moneyHidden } from '../lib/hooks.js';
import { fetchHistory } from '../lib/store.js';
import { priceChange, unitPrice, priceSource, qtyOf } from '../lib/value.js';
import { cardImage } from '../lib/tcgdex.js';
import { fmtEur, fmtEurShort, fmtPct } from '../lib/format.js';
import { Segmented, CardImg } from '../ui/bits.jsx';
import Icon from '../ui/icons.jsx';

const PERIODS = [{ value: 30, label: '1 mois' }, { value: 90, label: '3 mois' }, { value: 365, label: '1 an' }, { value: 0, label: 'Tout' }];
const dayStr = (d) => new Date(d + 'T12:00:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });

/** Courbe de la valeur totale dans le temps, avec curseur et infobulle. */
export function ValueChart({ live }) {
  const { data } = useAsync(() => fetchHistory().catch(() => []), []);
  const [period, setPeriod] = useState(90);
  const [hover, setHover] = useState(null);
  const ref = useRef(null);
  const [w, setW] = useState(600);
  useEffect(() => {
    const el = ref.current; if (!el) return undefined;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el); setW(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  const pts = useMemo(() => {
    const today = new Date().toLocaleDateString('fr-CA');
    let h = [...(data || [])].filter((p) => p.d !== today);
    if (live) h.push({ d: today, total: live.total, cards: live.cardsValue, sealed: live.sealedValue });
    if (period) { const min = new Date(Date.now() - period * 864e5).toLocaleDateString('fr-CA'); h = h.filter((p) => p.d >= min); }
    return h;
  }, [data, live, period]);

  const H = 190, padL = 8, padR = 8, padT = 22, padB = 24;
  const vals = pts.map((p) => p.total);
  const min = Math.min(...vals, Infinity), max = Math.max(...vals, -Infinity);
  // Échelle d'au moins 20 % de la valeur : une variation de 1 % reste une petite pente, pas une chute
  const span = Math.max(max - min, max * 0.2, 1);
  const mid = (max + min) / 2;
  const lo = pts.length ? Math.max(0, mid - span * 0.6) : 0, hi = pts.length ? lo + span * 1.2 : 1;
  const x = (i) => padL + (pts.length > 1 ? (i / (pts.length - 1)) * (w - padL - padR) : (w - padL - padR) / 2);
  const y = (v) => padT + (1 - (v - lo) / (hi - lo)) * (H - padT - padB);
  const path = pts.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.total).toFixed(1)}`).join('');
  const area = pts.length > 1 ? `${path}L${x(pts.length - 1)},${H - padB}L${x(0)},${H - padB}Z` : '';
  const first = pts[0], last = pts[pts.length - 1];
  const delta = first && last ? last.total - first.total : 0;
  const pct = first?.total ? delta / first.total : null;
  const hp = hover != null ? pts[hover] : null;

  const onMove = (e) => {
    if (pts.length < 2) return;
    const r = ref.current.getBoundingClientRect();
    const i = Math.round(((e.clientX - r.left - padL) / (w - padL - padR)) * (pts.length - 1));
    setHover(Math.max(0, Math.min(pts.length - 1, i)));
  };

  return (
    <section className="panel chart-panel">
      <div className="chart-head">
        <div>
          <h2 className="sec">Évolution de la valeur</h2>
          {pts.length > 1 ? (
            <p className={`delta ${delta >= 0 ? 'up' : 'down'}`}>
              <Icon name={delta >= 0 ? 'up' : 'down'} size={15} /> {money(delta, true)} {pct != null ? `(${fmtPct(pct)})` : ''} <span className="muted">sur la période</span>
            </p>
          ) : null}
        </div>
        <Segmented small value={period} onChange={setPeriod} options={PERIODS} />
      </div>
      <div className="chart" ref={ref} onPointerMove={onMove} onPointerLeave={() => setHover(null)}>
        {pts.length < 2 ? (
          <p className="muted small chart-empty">L'historique se construit jour après jour : un point est enregistré chaque nuit. La courbe apparaîtra dès demain.</p>
        ) : (
          <svg width={w} height={H} role="img" aria-label={`Valeur de la collection du ${dayStr(first.d)} au ${dayStr(last.d)} : de ${money(first.total)} à ${money(last.total)}`}>
            <defs>
              <linearGradient id="vg" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="var(--gold)" stopOpacity=".28" /><stop offset="1" stopColor="var(--gold)" stopOpacity="0" /></linearGradient>
            </defs>
            <line x1={padL} x2={w - padR} y1={H - padB} y2={H - padB} className="axis" />
            <line x1={padL} x2={w - padR} y1={padT} y2={padT} className="grid-line" />
            <text x={padL} y={padT - 6} className="tick">{moneyHidden() ? '' : fmtEurShort(hi)}</text>
            <text x={padL} y={H - padB - 6} className="tick">{moneyHidden() ? '' : fmtEurShort(lo)}</text>
            <path d={area} fill="url(#vg)" />
            <path d={path} fill="none" stroke="var(--gold)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
            <text x={padL} y={H - 6} className="tick">{dayStr(first.d)}</text>
            <text x={w - padR} y={H - 6} className="tick" textAnchor="end">{dayStr(last.d)}</text>
            {hp ? (
              <g>
                <line x1={x(hover)} x2={x(hover)} y1={padT} y2={H - padB} className="cross" />
                <circle cx={x(hover)} cy={y(hp.total)} r="5" fill="var(--gold)" stroke="var(--bg2)" strokeWidth="2" />
              </g>
            ) : <circle cx={x(pts.length - 1)} cy={y(last.total)} r="4" fill="var(--gold)" stroke="var(--bg2)" strokeWidth="2" />}
          </svg>
        )}
        {hp ? (
          <div className="tip" style={{ left: Math.min(Math.max(x(hover), 80), w - 80) }}>
            <strong>{money(hp.total)}</strong>
            <span>{new Date(hp.d + 'T12:00:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })}</span>
            <span><i className="dot cards" /> {money(hp.cards)} · <i className="dot sealed" /> {money(hp.sealed)}</span>
          </div>
        ) : null}
      </div>
    </section>
  );
}

/** Plus fortes hausses et baisses récentes (moyenne 7 j vs 30 j) parmi les cartes possédées. */
export function Variations({ coll, prices, settings, idx, openCard }) {
  const list = useMemo(() => {
    const out = [];
    for (const [id, e] of Object.entries(coll.cards)) {
      if (!qtyOf(e)) continue;
      let best = null;
      for (const [vk, n] of Object.entries(e.q || {})) {
        if (!(n > 0)) continue;
        const type = e.vt?.[vk] || 'normal';
        const unit = e.mp?.[vk] ?? unitPrice(prices[id], vk, type, settings.priceField);
        if (unit != null && (!best || unit > best.unit)) best = { vk, type, unit };
      }
      if (!best || best.unit < 1 || e.mp?.[best.vk]) continue;
      const ch = priceChange(prices[id], best.vk, best.type);
      if (ch == null || Math.abs(ch) < 0.03) continue;
      out.push({ id, e, unit: best.unit, ch, vk: best.vk, src: priceSource(prices[id], best.vk, best.type, settings.priceField) });
    }
    return out;
  }, [coll, prices, settings]);
  const ups = [...list].filter((r) => r.ch > 0).sort((a, b) => b.ch - a.ch).slice(0, 5);
  const downs = [...list].filter((r) => r.ch < 0).sort((a, b) => a.ch - b.ch).slice(0, 5);
  if (!ups.length && !downs.length) return null;
  const Row = ({ r }) => (
    <li>
      <button className="var-row" onClick={() => openCard({ id: r.id, name: r.e.n, localId: r.e.l, image: r.e.img })}>
        <CardImg src={cardImage({ id: r.id, image: r.e.img, s: r.e.s, l: r.e.l }, 'low', idx)} alt="" label={r.e.l} className="thumb" />
        <span className="row-main"><strong>{r.e.n} <span className="muted num-inline">{r.e.l}</span></strong><small className="muted">{[idx?.[r.e.s]?.name, r.e.vl?.[r.vk]].filter(Boolean).join(' · ')}</small></span>
        <span className="row-price"><strong>{fmtEur(r.unit)}{r.src === 'cm' ? <i className="intl-mark" aria-label="toutes langues">TL</i> : r.src === 'fr~' ? <i className="intl-mark">FR est.</i> : null}</strong>
          <small className={r.ch > 0 ? 'up' : 'down'}><Icon name={r.ch > 0 ? 'up' : 'down'} size={12} /> {fmtPct(r.ch)}</small></span>
      </button>
    </li>
  );
  return (
    <section className="variations">
      <h2 className="sec">Variations de prix <small className="muted">moyenne 7 j vs 30 j</small></h2>
      <div className="var-cols">
        {ups.length ? <div><h3 className="var-title up"><Icon name="up" size={16} /> En hausse</h3><ul className="rows">{ups.map((r) => <Row key={r.id} r={r} />)}</ul></div> : null}
        {downs.length ? <div><h3 className="var-title down"><Icon name="down" size={16} /> En baisse</h3><ul className="rows">{downs.map((r) => <Row key={r.id} r={r} />)}</ul></div> : null}
      </div>
    </section>
  );
}

/** Répartition de la valeur par bloc (cartes + scellés). */
export function Repartition({ sum, idx, tree }) {
  const rows = useMemo(() => {
    const by = {};
    const add = (sid, k, v) => {
      const st = idx?.[sid];
      const bid = st?.serieId || '_';
      const o = (by[bid] ||= { id: bid, name: st?.serieName || 'Sans set', cards: 0, sealed: 0 });
      o[k] += v;
    };
    for (const [sid, b] of Object.entries(sum.bySet)) add(sid, 'cards', b.value);
    for (const [sid, v] of Object.entries(sum.sealedBySet || {})) add(sid, 'sealed', v);
    return Object.values(by).map((o) => ({ ...o, total: o.cards + o.sealed })).filter((o) => o.total > 0).sort((a, b) => b.total - a.total);
  }, [sum, idx, tree]);
  if (!rows.length) return null;
  const max = rows[0].total;
  return (
    <section className="panel repart">
      <div className="chart-head">
        <h2 className="sec">Répartition par bloc</h2>
        <span className="legend"><span><i className="dot cards" /> Cartes</span><span><i className="dot sealed" /> Scellés</span></span>
      </div>
      <ul className="bars">
        {rows.map((r) => (
          <li key={r.id}>
            <button onClick={() => r.id !== '_' && go('bloc', r.id)} title={`${r.name} : cartes ${money(r.cards)}, scellés ${money(r.sealed)}`}>
              <span className="bar-label">{r.name}</span>
              <span className="bar-track">
                {r.cards > 0 ? <i className="seg-cards" style={{ width: `${(r.cards / max) * 100}%` }} /> : null}
                {r.sealed > 0 ? <i className="seg-sealed" style={{ width: `${(r.sealed / max) * 100}%` }} /> : null}
              </span>
              <span className="bar-val">{moneyHidden() ? '' : fmtEurShort(r.total)} <small className="muted">{r.total > 0 && r.total / sum.total < 0.005 ? '<1' : Math.round((r.total / sum.total) * 100)} %</small></span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

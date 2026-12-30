// Classeur des doublons : les exemplaires en trop, dans l'ordre des sorties puis des numéros, avec page et case.
import { useMemo, useRef, useState } from 'react';
import { useApp } from '../lib/store.js';
import { usePref, go } from '../lib/hooks.js';
import { cardImage } from '../lib/tcgdex.js';
import { cmpLocal, fmtInt } from '../lib/format.js';
import { displayNum } from '../lib/order.js';
import { CardImg, Segmented } from '../ui/bits.jsx';
import Icon from '../ui/icons.jsx';

const SIZES = { 4: 2, 9: 3, 12: 4 };

export default function Duplicates({ idx, openCard }) {
  const cards = useApp((s) => s.coll.cards);
  const [size, setSize] = usePref('binderSize', 9);
  const rows = useMemo(() => {
    const out = [];
    for (const [id, e] of Object.entries(cards)) {
      for (const [vk, q] of Object.entries(e.q || {})) {
        if (!(q > 1)) continue;
        out.push({ id, e, vk, extra: q - 1 });
      }
    }
    const date = (s) => idx?.[idx?.[s]?.parent || s]?.releaseDate || '9999';
    return out.sort((a, b) => date(a.e.s).localeCompare(date(b.e.s)) || String(a.e.s).localeCompare(String(b.e.s)) || cmpLocal(String(a.e.l), String(b.e.l)) || a.vk.localeCompare(b.vk));
  }, [cards, idx]);
  const pages = useMemo(() => { const p = []; for (let i = 0; i < rows.length; i += size) p.push(rows.slice(i, i + size)); return p; }, [rows, size]);
  const tile = (r) => ({ id: r.id, name: r.e.n, localId: displayNum(r.e.s, r.e.l), image: r.e.img, s: r.e.s });
  const list = pages.flatMap((pg, pi) => pg.map((r, k) => ({ ...tile(r), _where: `Doublons : page ${pi + 1}, case ${k + 1}` })));
  const [cur, setCur] = useState(0);
  const el = useRef(null);
  const step = () => (el.current?.firstChild?.getBoundingClientRect().width || el.current?.clientWidth || 1) + 16;
  const total = rows.reduce((s, r) => s + r.extra, 0);

  return (
    <div className="page dupes">
      <header className="page-head">
        <button className="link-back" onClick={() => go('collection')}><Icon name="back" size={16} /> Collection</button>
        <h1>Classeur des doublons</h1>
        <p className="muted small">{fmtInt(total)} exemplaire{total > 1 ? 's' : ''} en trop sur {fmtInt(rows.length)} case{rows.length > 1 ? 's' : ''}, du set le plus ancien au plus récent.</p>
      </header>
      {!rows.length ? <p className="empty">Aucun doublon pour l'instant.</p> : (
        <div className="binder-wrap">
          <div className="binder-opts">
            <Segmented small value={size} onChange={setSize} options={[{ value: 4, label: '4' }, { value: 9, label: '9' }, { value: 12, label: '12' }]} />
            <span className="muted small">cases par page</span>
          </div>
          <div className="binder" ref={el} onScroll={() => el.current && setCur(Math.round(el.current.scrollLeft / step()))}>
            {pages.map((pg, i) => (
              <div key={i} className={`binder-page cols-${SIZES[size]}`} aria-label={`Page ${i + 1}`}>
                {Array.from({ length: size }, (_, k) => {
                  const r = pg[k];
                  if (!r) return <span key={k} className="pocket empty-pocket" />;
                  const vl = r.e.vl?.[r.vk];
                  return (
                    <button key={`${r.id}-${r.vk}`} className="pocket filled" onClick={() => openCard({ ...tile(r), _where: `Doublons : page ${i + 1}, case ${k + 1}` }, list)}
                      aria-label={`${r.e.n}, ${r.extra} en trop, page ${i + 1}, case ${k + 1}`}>
                      <CardImg src={cardImage(tile(r), 'low', idx)} alt="" label={`${r.e.n}\n${r.e.l}`} />
                      <span className="dup-count" title="Exemplaires en trop">+{r.extra}</span>
                      {vl && !/^normale?\b/i.test(vl) ? <span className="dup-var">{vl}</span> : null}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
          <div className="binder-nav">
            <button className="icon-btn" disabled={cur <= 0} onClick={() => el.current?.scrollTo({ left: (cur - 1) * step(), behavior: 'smooth' })} aria-label="Page précédente"><Icon name="back" size={18} /></button>
            <span className="muted small">Page {Math.min(cur + 1, pages.length)} / {pages.length}</span>
            <button className="icon-btn" disabled={cur >= pages.length - 1} onClick={() => el.current?.scrollTo({ left: (cur + 1) * step(), behavior: 'smooth' })} aria-label="Page suivante"><Icon name="chevron" size={18} /></button>
          </div>
        </div>
      )}
    </div>
  );
}

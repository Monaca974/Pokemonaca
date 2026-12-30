// Vue classeur : les cartes dans l'ordre de rangement, page par page, puis les énergies de la série
// et les promos (celles de la période du set et celles ajoutées à la main), chacune sur une nouvelle page.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useAsync, usePref } from '../lib/hooks.js';
import { getSet, cardImage, cached } from '../lib/tcgdex.js';
import { useApp, setBinderPrefs } from '../lib/store.js';
import { qtyOf } from '../lib/value.js';
import { CardImg, Segmented, Sheet, FirstTip } from '../ui/bits.jsx';
import Icon from '../ui/icons.jsx';

const SIZES = { 4: 2, 9: 3, 12: 4 };

const getPromoMap = () => cached('promomap', 24 * 3600e3, async () => {
  const r = await fetch('/data/promos.json');
  return r.ok ? r.json() : {};
});

/** Sets « énergies » et « promos » de la série du set. */
function seriesExtras(setId, idx) {
  const serie = idx?.[setId]?.serieId;
  const same = Object.values(idx || {}).filter((s) => s.serieId === serie && !s.parent);
  return {
    energy: same.find((s) => /énergie/i.test(s.name || '')) || null,
    promo: same.find((s) => /promo/i.test(s.name || '') || /p$/.test(s.id)) || null,
  };
}

export default function Binder({ setId, rows, idx, onOpen, session, page = 0, setPage, onPages, onLong }) {
  const [size, setSize] = usePref('binderSize', 9);
  const pref = useApp((s) => s.coll.lists[`binder:${setId}`]);
  const prefs = { e: pref?.e ?? true, p: pref?.p ?? true, add: pref?.add || [] };
  const cards = useApp((s) => s.coll.cards);
  const { energy, promo } = seriesExtras(setId, idx);
  const [picker, setPicker] = useState(false);

  const { data: extra } = useAsync(async () => {
    const [map, eSet, pSet] = await Promise.all([
      getPromoMap().catch(() => ({})),
      energy ? getSet(energy.id).catch(() => null) : null,
      promo ? getSet(promo.id).catch(() => null) : null,
    ]);
    const tag = (st) => (st?.cards || []).map((c) => ({ ...c, g: st.id }));
    const link = map[setId];
    const pCards = tag(pSet);
    return {
      energy: tag(eSet),
      promoAll: pCards,
      linked: link && pSet && link.p === pSet.id ? pCards.filter((c) => link.n.includes(c.localId)) : [],
    };
  }, [setId, energy?.id, promo?.id]);

  const ref = (c) => ({ c, t: c, q: qtyOf(cards[c.id]) });
  const sections = useMemo(() => {
    const out = [{ k: 'set', label: null, rows }];
    if (extra?.energy?.length && prefs.e) out.push({ k: 'energy', label: 'Énergies de la série', rows: extra.energy.map(ref) });
    const promos = [];
    const seen = new Set();
    if (prefs.p) for (const c of extra?.linked || []) { seen.add(c.id); promos.push(c); }
    for (const id of prefs.add) {
      if (seen.has(id)) continue;
      const c = extra?.promoAll.find((x) => x.id === id);
      if (c) { seen.add(id); promos.push(c); }
    }
    if (promos.length) out.push({ k: 'promo', label: 'Promos', rows: promos.sort((a, b) => a.localId.localeCompare(b.localId, 'fr', { numeric: true })).map(ref) });
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, extra, prefs.e, prefs.p, prefs.add.join(','), cards]);

  // Découpe en pages ; chaque section commence sur une nouvelle page
  const pages = useMemo(() => {
    const ps = [];
    for (const s of sections) for (let i = 0; i < s.rows.length; i += size) ps.push({ label: i === 0 ? s.label : null, sec: s.k, items: s.rows.slice(i, i + size) });
    return ps;
  }, [sections, size]);
  const flat = useMemo(() => pages.flatMap((p, pi) => p.items.map((r, k) => ({ r, where: `Page ${pi + 1}, case ${k + 1}` }))), [pages]);
  const list = flat.map((x) => ({ ...x.r.c, _where: x.where }));
  useEffect(() => { onPages?.(pages.length); }, [pages.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const [cur, setCur] = useState(0);
  const el = useRef(null);
  const step = () => (el.current?.firstChild?.getBoundingClientRect().width || el.current?.clientWidth || 1) + 16;
  const onScroll = () => el.current && setCur(Math.round(el.current.scrollLeft / step()));
  const goPage = (p) => el.current?.scrollTo({ left: p * step(), behavior: 'smooth' });
  const firstOf = (k) => pages.findIndex((p) => p.sec === k);

  // Séance : une seule page physique à l'écran, on la tourne par balayage ou avec ‹ › en bas
  const press = useRef(null), long = useRef(false), sw = useRef(null);
  if (session) {
    const p = Math.min(page, Math.max(0, pages.length - 1));
    const pg = pages[p];
    const turn = (d) => setPage?.(Math.max(0, Math.min(pages.length - 1, p + d)));
    return (
      <div className="binder-session" onTouchStart={(e) => { sw.current = e.touches[0].clientX; }}
        onTouchEnd={(e) => { const dx = e.changedTouches[0].clientX - (sw.current ?? e.changedTouches[0].clientX); sw.current = null; if (Math.abs(dx) > 60) turn(dx < 0 ? 1 : -1); }}>
        {pg?.label ? <span className="binder-sec">{pg.label}</span> : null}
        <div className={`binder-page cols-${SIZES[size]} single`} aria-label={`Page ${p + 1} sur ${pages.length}`}>
          {Array.from({ length: size }, (_, k) => {
            const r = pg?.items[k];
            if (!r) return <span key={k} className="pocket empty-pocket" />;
            const num = r.t.localId;
            const where = `Page ${p + 1}, case ${k + 1}`;
            return (
              <button key={r.c.id} className={`pocket entry ${r.q ? 'filled' : ''} ${r.partial ? 'partial' : ''}`}
                onPointerDown={() => { long.current = false; press.current = setTimeout(() => { long.current = true; onLong?.({ ...r.c, _where: where }, list); }, 500); }}
                onPointerUp={() => clearTimeout(press.current)} onPointerLeave={() => clearTimeout(press.current)} onContextMenu={(e) => e.preventDefault()}
                onClick={() => { if (long.current) { long.current = false; return; } onOpen({ ...r.c, _where: where }, list); }}
                aria-label={`Ajouter 1 exemplaire : ${r.c.name} n° ${num}, ${where}${r.q ? `, ${r.q} possédée(s)` : ', manquante'}`}>
                {r.q ? <CardImg src={cardImage(r.c, 'low', idx)} alt="" label={num} />
                  : <span className="pocket-empty"><b>{num}</b><small>{r.c.name}</small></span>}
                {r.q > 1 ? <span className="own-count">×{r.q}</span> : null}
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  const linkedCount = extra?.linked?.length || 0;
  return (
    <div className="binder-wrap">
      <div className="binder" ref={el} onScroll={onScroll}>
        {pages.map((pg, i) => (
          <div key={i} className={`binder-page cols-${SIZES[size]}`} aria-label={`Page ${i + 1}`}>
            {pg.label ? <span className="binder-sec">{pg.label}</span> : null}
            {Array.from({ length: size }, (_, k) => {
              const r = pg.items[k];
              if (!r) return <span key={k} className="pocket empty-pocket" />;
              const num = r.t.localId;
              const where = `Page ${i + 1}, case ${k + 1}`;
              return (
                <button key={r.c.id} className={`pocket ${r.q ? 'filled' : ''} ${r.partial ? 'partial' : ''}`}
                  onClick={() => onOpen({ ...r.c, _where: where }, list)} aria-label={`${r.c.name} n° ${num}, ${where}${r.q ? '' : ', manquante'}`}>
                  {r.q ? <CardImg src={cardImage(r.c, 'low', idx)} alt="" label={num} />
                    : <span className="pocket-empty"><b>{num}</b><small>{r.c.name}</small></span>}
                  {r.partial ? <span className="own-count" title="Versions possédées sur le total">{r.ownedVariants}/{r.vars.length}</span> : null}
                </button>
              );
            })}
          </div>
        ))}
      </div>
      <div className="binder-nav">
        <button className="icon-btn" disabled={cur <= 0} onClick={() => goPage(cur - 1)} aria-label="Page précédente"><Icon name="back" size={18} /></button>
        <label className="page-jump">
          <span className="sr-only">Aller à la page</span>
          <select value={Math.min(cur, pages.length - 1)} onChange={(e) => goPage(+e.target.value)} aria-label="Aller à la page">
            {pages.map((pg, i) => <option key={i} value={i}>Page {i + 1} / {pages.length}{pg.items[0] ? ` · n° ${pg.items[0].t.localId}` : ''}</option>)}
          </select>
        </label>
        <button className="icon-btn" disabled={cur >= pages.length - 1} onClick={() => goPage(cur + 1)} aria-label="Page suivante"><Icon name="chevron" size={18} /></button>
      </div>
      {extra?.energy?.length || linkedCount ? <FirstTip id="binderends">Énergies et promos du set sont rangées à la fin du classeur, hors master set. Décoche-les dans les réglages du classeur.</FirstTip> : null}
      <details className="binder-settings">
        <summary className="small">Réglages du classeur · {size} cases par page</summary>
      <div className="binder-opts">
        <Segmented small value={size} onChange={setSize} options={[{ value: 4, label: '4' }, { value: 9, label: '9' }, { value: 12, label: '12' }]} />
        <span className="muted small">cases par page</span>
      </div>
      <div className="binder-ends">
        {extra?.energy?.length ? (
          <button className={`chip ${prefs.e ? 'on' : ''}`} onClick={() => setBinderPrefs(setId, { e: !prefs.e })} aria-pressed={prefs.e}>
            {prefs.e ? <Icon name="check" size={14} /> : null} Énergies ({extra.energy.length})
          </button>
        ) : null}
        {linkedCount ? (
          <button className={`chip ${prefs.p ? 'on' : ''}`} onClick={() => setBinderPrefs(setId, { p: !prefs.p })} aria-pressed={prefs.p}>
            {prefs.p ? <Icon name="check" size={14} /> : null} Promos du set ({linkedCount})
          </button>
        ) : null}
        {promo ? <button className="chip" onClick={() => setPicker(true)}><Icon name="plus" size={14} /> Choisir des promos{prefs.add.length ? ` (${prefs.add.length})` : ''}</button> : null}
      </div>

      </details>
      {sections.length > 1 ? (
        <div className="binder-jump">
          {sections.map((s) => <button key={s.k} className="link" onClick={() => goPage(firstOf(s.k))}>{s.label || 'Set'}</button>)}
        </div>
      ) : null}

      {picker ? <PromoPicker setId={setId} cards={extra?.promoAll || []} linked={extra?.linked || []} chosen={prefs.add} idx={idx} name={promo?.name}
        onClose={() => setPicker(false)} /> : null}
    </div>
  );
}

/** Choix à la main des promos rangées à la fin du classeur de ce set. */
function PromoPicker({ setId, cards, linked, chosen, idx, name, onClose }) {
  const [q, setQ] = useState('');
  const sel = new Set(chosen);
  const lk = new Set(linked.map((c) => c.id));
  const norm = (s) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
  const shown = cards.filter((c) => !q || norm(`${c.name} ${c.localId}`).includes(norm(q)));
  const toggle = (id) => setBinderPrefs(setId, { add: sel.has(id) ? chosen.filter((x) => x !== id) : [...chosen, id] });
  return (
    <Sheet onClose={onClose} title="Choisir des promos">
      <h2 className="sheet-title">Promos à ranger avec ce set</h2>
      <p className="muted small">{name}. Les promos déjà rattachées au set sont marquées « du set ».</p>
      <input className="input" type="search" placeholder="Nom ou numéro" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="promo-pick">
        {shown.map((c) => (
          <button key={c.id} className={`promo-opt ${sel.has(c.id) ? 'on' : ''}`} onClick={() => toggle(c.id)} aria-pressed={sel.has(c.id)} disabled={lk.has(c.id)}>
            <CardImg src={cardImage(c, 'low', idx)} alt="" label={c.localId} />
            <span><b>{c.localId}</b> {c.name}</span>
            {lk.has(c.id) ? <i className="promo-badge">du set</i> : sel.has(c.id) ? <i className="promo-badge on"><Icon name="check" size={12} /></i> : null}
          </button>
        ))}
      </div>
    </Sheet>
  );
}

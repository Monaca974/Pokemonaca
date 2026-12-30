// « Ma collection » : toutes les cartes possédées, par extension (la plus récente d'abord) ou en grille unique triable.
import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { go, usePref, money } from '../lib/hooks.js';
import { useApp, settingsOf } from '../lib/store.js';
import { cardValue, qtyOf } from '../lib/value.js';
import { cardImage, getCard } from '../lib/tcgdex.js';
import { pool } from '../lib/tcgdexCore.js';
import { variantsOf } from '../lib/variants.js';
import { orderKey, cmpOrder, displayNum, versionCat } from '../lib/order.js';
import { fmtEur, fmtInt, norm, year } from '../lib/format.js';
import { Logo, Segmented, CardImg } from '../ui/bits.jsx';
import CardTile from '../ui/CardTile.jsx';
import Icon from '../ui/icons.jsx';
import { totalOf } from './Blocs.jsx';

const SORTS = [
  { value: 'value', label: 'Valeur' },
  { value: 'date', label: "Date d'ajout" },
  { value: 'name', label: 'Nom' },
  { value: 'dex', label: 'N° Pokédex' },
];

export default function Collection({ idx, openCard }) {
  const cards = useApp((s) => s.coll.cards);
  const prices = useApp((s) => s.prices);
  const settings = useApp(settingsOf);
  const [mode, setMode] = usePref('collMode', 'sets');
  const [sort, setSort] = usePref('collSort', 'value');
  const [q, setQ] = useState('');
  const dq = useDeferredValue(q);
  const [filter, setFilter] = useState('all');
  const [version, setVersion] = useState('');
  const [openSets, setOpenSets] = usePref('collOpen', []);
  const [vars, setVars] = useState({}); // variantes de chaque carte (pour « versions manquantes »)

  const rows = useMemo(() => Object.entries(cards).filter(([, e]) => qtyOf(e) > 0).map(([id, e]) => {
    const parent = idx?.[e.s]?.parent || e.s;
    const children = idx?.[parent]?.children || [];
    const c = { id, name: e.n, localId: e.l, image: e.img, s: e.s };
    const dn = displayNum(e.s, e.l);
    const owned = Object.entries(e.q || {}).filter(([, n]) => n > 0)
      .map(([k]) => versionCat({ key: k, type: e.vt?.[k] || 'normal', label: e.vl?.[k] || k }).id);
    const v = vars[id];
    const partial = v ? v.some((x) => !(e.q?.[x.key] > 0)) : null;
    const versions = v ? [v.filter((x) => e.q?.[x.key] > 0).length, v.length] : null;
    return {
      id, e, c, t: dn === e.l ? c : { ...c, localId: dn }, parent, owned, partial, versions,
      key: orderKey(parent, children, e.s, e.l), value: cardValue(e, prices[id], settings).value,
      hay: norm(`${e.n} ${idx?.[e.s]?.name || ''}`),
    };
  }), [cards, prices, settings, idx, vars]);

  // Variantes chargées seulement si on filtre sur les versions manquantes (depuis le cache local)
  useEffect(() => {
    if (filter !== 'partial') return undefined;
    let stop = false;
    const todo = rows.filter((r) => !vars[r.id]).map((r) => r.id);
    let buf = {};
    const flush = () => { if (Object.keys(buf).length) { const b = buf; buf = {}; setVars((v) => ({ ...v, ...b })); } };
    const timer = setInterval(flush, 500);
    pool(todo, 4, async (id) => { if (stop) return; const d = await getCard(id).catch(() => null); if (d) buf[id] = variantsOf(d); })
      .then(() => { clearInterval(timer); if (!stop) flush(); });
    return () => { stop = true; clearInterval(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter]);

  const versions = useMemo(() => {
    const m = new Map();
    for (const r of rows) for (const [k] of Object.entries(r.e.q || {})) {
      const c = versionCat({ key: k, type: r.e.vt?.[k] || 'normal', label: r.e.vl?.[k] || k });
      if (!m.has(c.id)) m.set(c.id, c.label);
    }
    return [...m.entries()].map(([value, label]) => ({ value, label }));
  }, [rows]);

  const shown = useMemo(() => {
    const toks = norm(dq).split(/\s+/).filter(Boolean);
    let r = rows.filter((x) => toks.every((t) => x.hay.includes(t)));
    if (version) r = r.filter((x) => x.owned.includes(version));
    if (filter === 'partial') r = r.filter((x) => x.partial);
    return r;
  }, [rows, dq, version, filter]);

  const groups = useMemo(() => {
    if (mode !== 'sets') return null;
    const m = new Map();
    for (const r of shown) {
      if (!m.has(r.parent)) m.set(r.parent, { id: r.parent, st: idx?.[r.parent], rows: [], value: 0 });
      const g = m.get(r.parent); g.rows.push(r); g.value += r.value;
    }
    for (const g of m.values()) g.rows.sort((a, b) => cmpOrder(a.key, b.key));
    // extension la plus récente d'abord : blocs du plus récent au plus ancien, sets du plus récent au plus ancien
    return [...m.values()].sort((a, b) => (a.st?.serieRank ?? 99) - (b.st?.serieRank ?? 99) || (b.st?.order ?? 0) - (a.st?.order ?? 0));
  }, [shown, mode, idx]);

  const flat = useMemo(() => {
    if (mode === 'sets') return null;
    const cmp = {
      value: (a, b) => b.value - a.value,
      date: (a, b) => (b.e.a || b.e.t) - (a.e.a || a.e.t),
      name: (a, b) => a.e.n.localeCompare(b.e.n, 'fr'),
      dex: (a, b) => (a.e.dex || 9999) - (b.e.dex || 9999) || a.e.n.localeCompare(b.e.n, 'fr'),
    }[sort];
    return [...shown].sort(cmp);
  }, [shown, mode, sort]);

  const total = shown.reduce((s, r) => s + r.value, 0);
  const allRefs = useMemo(() => (groups ? groups.flatMap((g) => g.rows) : flat || []).map((r) => r.c), [groups, flat]);
  const loadingVars = filter === 'partial' && rows.some((r) => r.partial == null);

  return (
    <div className="page collection-page">
      <header className="page-head">
        <button className="link-back" onClick={() => go('collection')}><Icon name="back" size={16} /> Collection</button>
        <h1>Mes cartes</h1>
        <p className="muted small">{fmtInt(shown.length)} carte{shown.length > 1 ? 's' : ''} différente{shown.length > 1 ? 's' : ''} · valeur des cartes <span className="money">{money(total)}</span></p>
      </header>

      <label className="searchbar">
        <Icon name="search" />
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filtrer : nom ou extension" aria-label="Filtrer ma collection" />
        {q ? <button className="icon-btn" onClick={() => setQ('')} aria-label="Effacer"><Icon name="close" size={18} /></button> : null}
      </label>

      <div className="toolbar">
        <div className="filters">
          <select className="version-select" value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Cartes affichées">
            <option value="all">Toutes mes cartes</option>
            <option value="partial">Incomplètes (version manquante)</option>
          </select>
          {versions.length > 1 ? (
            <select className="version-select" value={version} onChange={(e) => setVersion(e.target.value)} aria-label="Version possédée">
              <option value="">Toutes les versions</option>
              {versions.map((v) => <option key={v.value} value={v.value}>{v.label}</option>)}
            </select>
          ) : null}
        </div>
        <div className="toolbar-right">
          <Segmented small value={mode} onChange={setMode} options={[{ value: 'sets', icon: 'list2', title: 'Par extension' }, { value: 'grid', icon: 'grid', title: 'Grille triable' }]} />
          {mode === 'grid' ? (
            <select className="version-select" value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Trier par">
              {SORTS.map((s) => <option key={s.value} value={s.value}>Tri : {s.label}</option>)}
            </select>
          ) : null}
        </div>
      </div>
      {loadingVars ? <p className="muted small">Vérification des versions de chaque carte…</p> : null}
      {!shown.length && !loadingVars ? <p className="empty">Aucune carte ne correspond.</p> : null}

      {groups ? groups.map((g) => {
        const open = !!dq || !!version || filter !== 'all' || groups.length === 1 || openSets.includes(g.id);
        const toggle = () => setOpenSets(openSets.includes(g.id) ? openSets.filter((x) => x !== g.id) : [...openSets, g.id]);
        return (
        <section key={g.id} className={`coll-group ${open ? 'open' : ''}`}>
          <div className="coll-head">
            <button className="coll-toggle" onClick={toggle} aria-expanded={open}>
              <Logo src={g.st?.logo} alt={g.st?.name || g.id} className="coll-logo" fallback={<span className="coll-logo logo-fallback">{g.st?.name || g.id}</span>} />
              <span className="coll-title"><strong>{g.st?.name || g.id}</strong>
                <small className="muted">{fmtInt(g.rows.length)}{g.st ? `/${fmtInt(totalOf(g.st, idx))}` : ''} cartes · {g.st?.serieName}</small></span>
              <span className="coll-val money">{money(g.value)}</span>
              <Icon name="chevron" size={16} className={`chev ${open ? 'open' : ''}`} />
            </button>
          </div>
          {open ? (
            <div className="tiles">
              {g.rows.map((r) => <CardTile key={r.id} card={r.t} entry={r.e} price={r.value} img={cardImage(r.c, 'low', idx)} partial={!!r.partial} versions={r.versions} onOpen={() => openCard(r.c, allRefs)} />)}
            </div>
          ) : null}
          {open && g.st ? (
            <button className="link coll-open-set" onClick={() => go('set', g.id)}>Voir tout le set {g.st.name} <Icon name="chevron" size={14} /></button>
          ) : (
            <button className="coll-peek" onClick={toggle} aria-hidden="true" tabIndex={-1}>
              {[...g.rows].sort((a, b) => b.value - a.value).slice(0, 6).map((r) => <CardImg key={r.id} src={cardImage(r.c, 'low', idx)} alt="" label={r.t.localId} />)}
            </button>
          )}
        </section>
        );
      }) : (
        <div className="tiles">
          {flat.map((r) => <CardTile key={r.id} card={r.t} entry={r.e} price={r.value} sub={idx?.[r.e.s]?.name} img={cardImage(r.c, 'low', idx)} partial={!!r.partial} versions={r.versions} onOpen={() => openCard(r.c, allRefs)} />)}
        </div>
      )}
    </div>
  );
}

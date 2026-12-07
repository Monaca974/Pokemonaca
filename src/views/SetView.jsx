import { useEffect, useMemo, useState } from 'react';
import { useAsync, go } from '../lib/hooks.js';
import { getSet, getCard, cardImage } from '../lib/tcgdex.js';
import { pool } from '../lib/tcgdexCore.js';
import { variantsOf } from '../lib/variants.js';
import { compactPrice, unitPrice, cardValue, qtyOf } from '../lib/value.js';

const withFr = (pe, fr) => (fr ? { ...pe, fr } : pe);
import { useApp, settingsOf, addQty, priceFromDetail } from '../lib/store.js';
import { fmtEur, fmtInt, cmpLocal, year } from '../lib/format.js';
import { Logo, Progress, Segmented, Spinner, ErrorBox, Sheet, CardImg } from '../ui/bits.jsx';
import CardTile from '../ui/CardTile.jsx';
import Icon from '../ui/icons.jsx';

const LSK = 'pm.view';

export default function SetView({ id, idx, openCard }) {
  const children = idx?.[id]?.children || [];
  const { data: groups, error, loading, reload } = useAsync(async () => {
    const all = await Promise.all([id, ...children].map((sid) => getSet(sid)));
    return all.filter(Boolean);
  }, [id, children.join(',')]);
  const set = groups?.[0] || null;
  const allCards = useMemo(() => (groups || []).flatMap((g) => g.cards.map((c) => ({ ...c, g: g.id }))), [groups]);
  const cards = useApp((s) => s.coll.cards);
  const prices = useApp((s) => s.prices);
  const settings = useApp(settingsOf);
  const [view, setView] = useState(() => localStorage.getItem(LSK) || 'grid');
  const [filter, setFilter] = useState('all');
  const [sort, setSort] = useState('num');
  const [details, setDetails] = useState({});
  const [quick, setQuick] = useState(false);

  useEffect(() => { try { localStorage.setItem(LSK, view); } catch { /* rien */ } }, [view]);

  // Charge en arrière-plan le détail des cartes (variantes + prix), depuis le cache si possible.
  useEffect(() => {
    if (!allCards.length) return;
    let stop = false;
    let buf = {};
    const flush = () => { if (!stop && Object.keys(buf).length) { const b = buf; buf = {}; setDetails((d) => ({ ...d, ...b })); } };
    const timer = setInterval(flush, 400);
    setDetails({});
    pool(allCards, 4, async (c) => {
      if (stop) return;
      const d = await getCard(c.id);
      if (d) { buf[c.id] = d; if (qtyOf(cards[c.id])) priceFromDetail(d); }
    }).then(() => { flush(); clearInterval(timer); });
    return () => { stop = true; clearInterval(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allCards]);

  const info = useMemo(() => {
    if (!allCards.length) return null;
    const rows = allCards.map((c) => {
      const d = details[c.id];
      const vars = d ? variantsOf(d) : null;
      const pe = d ? withFr(compactPrice(d, vars), prices[c.id]?.fr) : prices[c.id];
      const base = vars?.[0];
      const unit = base ? unitPrice(pe, base.key, base.type, settings.priceField) : null;
      const e = cards[c.id];
      const q = qtyOf(e);
      const value = q ? cardValue(e, prices[c.id] || pe, settings).value : 0;
      const ownedVariants = vars ? vars.filter((v) => e?.q?.[v.key] > 0).length : 0;
      return { c, d, vars, unit, e, q, value, ownedVariants };
    });
    const owned = rows.filter((r) => r.q > 0);
    const loaded = rows.filter((r) => r.vars);
    return {
      rows,
      owned: owned.length,
      copies: owned.reduce((s, r) => s + r.q, 0),
      value: owned.reduce((s, r) => s + r.value, 0),
      masterTotal: loaded.reduce((s, r) => s + r.vars.length, 0),
      masterOwned: loaded.reduce((s, r) => s + r.ownedVariants, 0),
      masterReady: loaded.length === rows.length,
    };
  }, [set, details, cards, prices, settings]);

  const shown = useMemo(() => {
    if (!info) return [];
    let r = info.rows;
    if (filter === 'owned') r = r.filter((x) => x.q > 0);
    if (filter === 'missing') r = r.filter((x) => !x.q);
    const out = [];
    for (const g of groups || []) {
      const rows = r.filter((x) => x.c.g === g.id)
        .sort((a, b) => (sort === 'price' ? (b.unit || 0) - (a.unit || 0) : cmpLocal(a.c.localId, b.c.localId)));
      if (rows.length) out.push({ g, rows });
    }
    return out;
  }, [info, filter, sort, groups]);

  const meta = idx?.[id];
  const total = info ? info.rows.length : 0;
  const isEn = set?.lang === 'en' || meta?.lang === 'en';

  return (
    <div className="page set-page">
      <header className="set-head">
        <button className="icon-btn" onClick={() => (meta ? go('bloc', meta.serieId) : go('blocs'))} aria-label="Retour au bloc"><Icon name="back" /></button>
        <div className="set-title">
          <Logo src={set?.logo || meta?.logo} alt={set?.name || meta?.name || id} className="set-logo" />
          <div>
            <h1>{set?.name || meta?.name || id}</h1>
            <p className="muted">{isEn ? <span className="badge">EN</span> : null}{set?.serie?.name || meta?.serieName}{set?.releaseDate ? ` · ${year(set.releaseDate)}` : ''}{set?.abbreviation?.official ? ` · ${set.abbreviation.official}` : ''}</p>
          </div>
        </div>
      </header>

      {error ? <ErrorBox error={error} onRetry={reload} /> : null}
      {loading && !set ? <Spinner label="Chargement du set" /> : null}

      {info ? (
        <>
          <section className="set-stats">
            <div className="stat-main">
              <div className="ring-wrap">
                <strong>{fmtInt(info.owned)}<small> / {fmtInt(total)}</small></strong>
                <span className="muted">cartes · {total ? Math.round((info.owned / total) * 100) : 0} %</span>
              </div>
              <Progress value={info.owned} max={total} />
              <p className="muted small master">
                Master set : {info.masterReady ? `${fmtInt(info.masterOwned)} / ${fmtInt(info.masterTotal)} variantes` : `calcul… ${Object.keys(details).length}/${info.rows.length}`}
              </p>
            </div>
            <div className="stat-side">
              <small>Valeur du set</small>
              <strong className="gold">{fmtEur(info.value)}</strong>
              <span className="muted small">{fmtInt(info.copies)} exemplaire{info.copies > 1 ? 's' : ''}</span>
            </div>
          </section>

          <div className="toolbar">
            <Segmented small value={filter} onChange={setFilter} options={[
              { value: 'all', label: 'Toutes' }, { value: 'owned', label: 'Possédées' }, { value: 'missing', label: 'Manquantes' },
            ]} />
            <div className="toolbar-right">
              <button className={`icon-btn ${sort === 'price' ? 'on' : ''}`} onClick={() => setSort(sort === 'price' ? 'num' : 'price')} aria-label={sort === 'price' ? 'Trier par numéro' : 'Trier par prix'} title="Trier par prix">€</button>
              <Segmented small value={view} onChange={setView} options={[{ value: 'grid', icon: 'grid' }, { value: 'list', icon: 'list' }]} />
              <button className="btn primary small" onClick={() => setQuick(true)}><Icon name="bolt" size={16} /> Saisie rapide</button>
            </div>
          </div>

          {isEn ? <p className="muted small note-en">Set absent du catalogue français : noms et images en anglais (cartes non sorties en France ou absentes de la base TCGdex FR).</p> : null}
          {!shown.length ? <p className="empty">{filter === 'owned' ? 'Aucune carte de ce set pour le moment.' : 'Set complet, bravo !'}</p> : null}

          {shown.map(({ g, rows }) => (
            <section key={g.id} className="group">
              {shown.length > 1 || g.id !== id ? <h2 className="group-title">{g.name}<small>{rows.length} carte{rows.length > 1 ? 's' : ''}</small></h2> : null}
              {view === 'grid' ? (
                <div className="tiles">
                  {rows.map((r) => (
                    <CardTile key={r.c.id} card={r.c} entry={r.e} price={r.unit} img={cardImage(r.c, 'low', idx)} onOpen={openCard} />
                  ))}
                </div>
              ) : (
                <ul className="rows">
                  {rows.map((r) => (
                    <li key={r.c.id} className={r.q ? 'owned' : 'missing'}>
                      <button className="row" onClick={() => openCard(r.c)}>
                        <span className="num">{r.c.localId}</span>
                        <CardImg src={cardImage(r.c, 'low', idx)} alt="" label={r.c.localId} className="thumb" />
                        <span className="row-main">
                          <strong>{r.c.name}</strong>
                          <small className="muted">{r.d?.rarity || ''}</small>
                          <span className="vchips">
                            {(r.vars || []).map((v) => (
                              <span key={v.key} title={v.label} className={`vchip ${r.e?.q?.[v.key] ? 'on' : ''}`}><i className={`pip ${v.type}`} />{r.e?.q?.[v.key] || 0}</span>
                            ))}
                          </span>
                        </span>
                        <span className="row-price">
                          <strong>{r.unit != null ? fmtEur(r.unit) : '—'}</strong>
                          {r.q ? <small className="gold">{fmtEur(r.value)}</small> : null}
                        </span>
                      </button>
                      {r.vars?.[0] ? (
                        <button className="row-plus icon-btn" onClick={() => addQty(r.d, r.vars[0], 1)} aria-label={`Ajouter ${r.c.name}`}><Icon name="plus" /></button>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ))}
        </>
      ) : null}

      {quick && set ? <QuickAdd groups={groups} details={details} idx={idx} onClose={() => setQuick(false)} /> : null}
    </div>
  );
}

function parseNumbers(text, cards) {
  const byNum = new Map();
  const key = (s) => String(s).toLowerCase().replace(/^0+(?=\d)/, '');
  for (const c of cards) byNum.set(key(c.localId), c);
  const found = [], unknown = [];
  for (const tok of text.split(/[\s,;]+/).filter(Boolean)) {
    const m = tok.match(/^(\d+)-(\d+)$/);
    if (m) {
      const a = +m[1], b = +m[2];
      if (b - a > 300 || b < a) { unknown.push(tok); continue; }
      for (let n = a; n <= b; n++) { const c = byNum.get(String(n)); if (c) found.push(c); else unknown.push(String(n)); }
    } else {
      const c = byNum.get(key(tok));
      if (c) found.push(c); else unknown.push(tok);
    }
  }
  return { found, unknown };
}

function QuickAdd({ groups, details, idx, onClose }) {
  const [gid, setGid] = useState(groups[0].id);
  const set = groups.find((g) => g.id === gid) || groups[0];
  const [text, setText] = useState('');
  const [type, setType] = useState('base');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);
  const { found, unknown } = useMemo(() => parseNumbers(text, set.cards), [text, set]);

  const apply = async () => {
    setBusy(true);
    let n = 0;
    for (const c of found) {
      const d = details[c.id] || (await getCard(c.id).catch(() => null));
      if (!d) continue;
      const vars = variantsOf(d);
      const v = (type !== 'base' && vars.find((x) => x.type === type && !x.special)) || vars.find((x) => x.type === type) || vars[0];
      if (type !== 'base' && v.type !== type) continue; // cette variante n'existe pas pour la carte
      addQty(d, v, 1); n++;
    }
    setBusy(false); setDone({ n, skipped: found.length - n }); setText('');
  };

  return (
    <Sheet onClose={onClose} title="Saisie rapide">
      <div className="quick">
        <h2>Saisie rapide</h2>
        <p className="muted">Tape les numéros des cartes de <strong>{set.name}</strong> à ajouter, séparés par des espaces ou des virgules. Les plages marchent aussi : <code>45-48</code>. Une carte tapée deux fois est ajoutée deux fois.</p>
        {groups.length > 1 ? (
          <Segmented small value={gid} onChange={(v) => { setGid(v); setDone(null); }} options={groups.map((g, i) => ({ value: g.id, label: i ? g.name.replace(groups[0].name, '').trim() || g.name : 'Set principal' }))} />
        ) : null}
        <textarea autoFocus rows={3} value={text} onChange={(e) => { setText(e.target.value); setDone(null); }}
          placeholder="1, 12, 45-48, 101" inputMode="text" />
        <Segmented small value={type} onChange={setType} options={[
          { value: 'base', label: 'Variante de base' }, { value: 'reverse', label: 'Reverse' }, { value: 'holo', label: 'Holo' },
        ]} />
        {found.length ? (
          <div className="quick-preview">
            {found.map((c, i) => (
              <span key={c.id + i} className="qp"><CardImg src={cardImage(c, 'low', idx)} alt="" label={c.localId} /><small>{c.localId}</small></span>
            ))}
          </div>
        ) : null}
        {unknown.length ? <p className="warn">Numéros introuvables dans ce set : {unknown.join(', ')}</p> : null}
        {done ? <p className="ok"><Icon name="check" size={16} /> {done.n} carte{done.n > 1 ? 's' : ''} ajoutée{done.n > 1 ? 's' : ''}{done.skipped ? ` · ${done.skipped} sans cette variante` : ''}.</p> : null}
        <div className="row-end">
          <button className="btn ghost" onClick={onClose}>Fermer</button>
          <button className="btn primary" disabled={!found.length || busy} onClick={apply}>
            {busy ? 'Ajout…' : `Ajouter ${found.length || ''} carte${found.length > 1 ? 's' : ''}`}
          </button>
        </div>
      </div>
    </Sheet>
  );
}

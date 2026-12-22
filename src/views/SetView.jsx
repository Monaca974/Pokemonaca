import { useEffect, useMemo, useRef, useState } from 'react';
import { useAsync, go } from '../lib/hooks.js';
import { getSet, getCard, cardImage } from '../lib/tcgdex.js';
import { pool } from '../lib/tcgdexCore.js';
import { variantsOf } from '../lib/variants.js';
import { orderKey, cmpOrder, displayNum, versionCat, isBonus } from '../lib/order.js';
import { compactPrice, unitPrice, priceSource, cardValue, qtyOf, PRICE_FIELDS } from '../lib/value.js';
import { useApp, settingsOf, addQty, priceFromDetail, refreshFrPrices, setCart, addManyToCart, setBoosters, setBoosterPrice } from '../lib/store.js';
import { useCostPrefs, costOf, CostControls, CostSummary } from './Cost.jsx';

const withFr = (pe, fr) => (fr ? { ...pe, fr } : pe);
import { fmtEur, fmtInt, cmpLocal, year, pctDone } from '../lib/format.js';
import { Logo, Progress, Segmented, Spinner, ErrorBox, Sheet, CardImg, Stepper } from '../ui/bits.jsx';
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
  const [version, setVersion] = useState('');
  const [sort, setSort] = useState('num');
  const [details, setDetails] = useState({});
  const [quick, setQuick] = useState(false);
  const [costOpen, setCostOpen] = useState(false);
  const [picking, setPicking] = useState(false);
  const [boostOpen, setBoostOpen] = useState(false);
  const [mini, setMini] = useState(false);
  useEffect(() => {
    const f = () => setMini(window.scrollY > 120);
    window.addEventListener('scroll', f, { passive: true }); f();
    return () => window.removeEventListener('scroll', f);
  }, []);
  const lists = useApp((s) => s.coll.lists);
  const inCart = useMemo(() => {
    const m = {};
    for (const l of Object.values(lists)) if (l.kind === 'cart' && !l.del) m[l.id] = (m[l.id] || 0) + (l.qty || 1);
    return m;
  }, [lists]);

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
      const intl = unit != null && priceSource(pe, base.key, base.type, settings.priceField) === 'cm';
      const e = cards[c.id];
      const q = qtyOf(e);
      const cv = q ? cardValue(e, prices[c.id] || pe, settings) : null;
      const value = cv ? cv.value : 0;
      const ownedVariants = vars ? vars.filter((v) => e?.q?.[v.key] > 0).length : 0;
      const partial = q > 0 && !!vars && vars.some((v) => !(e?.q?.[v.key] > 0));
      const dn = displayNum(c.g, c.localId);
      const t = dn === c.localId ? c : { ...c, localId: dn };
      return { c, t, d, vars, pe, unit, intl, e, q, value, cv, ownedVariants, partial, key: orderKey(id, children, c.g, c.localId) };
    });
    const owned = rows.filter((r) => r.q > 0);
    const core = rows.filter((r) => !isBonus(r.c.id));
    const loaded = core.filter((r) => r.vars);
    const bonus = rows.filter((r) => isBonus(r.c.id));
    return {
      rows,
      total: core.length,
      bonus: bonus.length,
      bonusOwned: bonus.filter((r) => r.q > 0).length,
      owned: owned.filter((r) => !isBonus(r.c.id)).length,
      copies: owned.reduce((s, r) => s + r.q, 0),
      value: owned.reduce((s, r) => s + r.value, 0),
      boosterValue: owned.reduce((s, r) => s + r.cv.boosterValue, 0),
      boosterCards: owned.reduce((s, r) => s + r.cv.booster, 0),
      cost: owned.reduce((s, r) => s + r.cv.cost, 0),
      costedValue: owned.reduce((s, r) => s + r.cv.costedValue, 0),
      masterTotal: loaded.reduce((s, r) => s + r.vars.length, 0),
      masterOwned: loaded.reduce((s, r) => s + r.ownedVariants, 0),
      masterReady: loaded.length === core.length,
    };
  }, [set, details, cards, prices, settings]);

  // Versions présentes dans le set (pour le filtre par version)
  const versions = useMemo(() => {
    const m = new Map();
    for (const r of info?.rows || []) for (const v of r.vars || []) { const k = versionCat(v); if (!m.has(k.id)) m.set(k.id, k.label); }
    return [...m.entries()].map(([value, label]) => ({ value, label }));
  }, [info]);

  const shown = useMemo(() => {
    if (!info) return [];
    let r = info.rows;
    const has = (x, own) => (x.vars || []).some((v) => versionCat(v).id === version && (own == null || (x.e?.q?.[v.key] > 0) === own));
    if (version) {
      r = r.filter((x) => (filter === 'owned' ? has(x, true) : filter === 'missing' ? has(x, false) : has(x)));
    } else {
      if (filter === 'owned') r = r.filter((x) => x.q > 0);
      if (filter === 'missing') r = r.filter((x) => !x.q);
    }
    if (filter === 'partial') r = r.filter((x) => x.partial);
    const rows = [...r].sort((a, b) => (sort === 'price' ? (b.unit || 0) - (a.unit || 0) : cmpOrder(a.key, b.key)));
    return rows.length ? [{ g: groups[0], rows }] : [];
  }, [info, filter, version, sort, groups]);

  const meta = idx?.[id];
  const total = info ? info.total : 0;
  const isEn = set?.lang === 'en' || meta?.lang === 'en';

  const togglePick = (r) => {
    const v = r.vars?.[0];
    if (!v) return;
    const on = lists[`cart:${r.c.id}:${v.key}`];
    setCart({ ...r.c, s: r.c.g }, v, on && !on.del ? 0 : 1, r.d);
  };

  return (
    <div className="page set-page">
      <header className="slab set-slab">
        <button className="slab-back" onClick={() => (meta ? go('bloc', meta.serieId) : go('blocs'))} aria-label="Retour au bloc"><Icon name="back" size={20} /></button>
        <div className="slab-main">
          <Logo src={set?.logo || meta?.logo} alt="" className="set-slab-logo" fallback={null} />
          <h1 className="slab-name">{set?.name || meta?.name || id}</h1>
          <p className="slab-meta">{isEn ? <span className="badge">EN</span> : null}<span>{set?.serie?.name || meta?.serieName}</span>{set?.releaseDate ? <span>{year(set.releaseDate)}</span> : null}{set?.abbreviation?.official ? <span>{set.abbreviation.official}</span> : null}</p>
        </div>
        {info ? (
          <div className="slab-grade" title="Cartes possédées"><strong>{pctDone(info.owned, info.total)} %</strong><small>{fmtInt(info.owned)}/{fmtInt(info.total)}</small></div>
        ) : null}
      </header>

      {error ? <ErrorBox error={error} onRetry={reload} /> : null}
      {loading && !set ? <Spinner label="Chargement du set" /> : null}

      {info ? (
        <>
          <section className="set-sum">
            <Progress value={info.owned} max={total} />
            <div className="set-sum-row">
              <p><small>Valeur</small><strong>{fmtEur(info.value)}</strong></p>
              <p><small>Master set</small><strong>{info.masterReady ? `${fmtInt(info.masterOwned)} / ${fmtInt(info.masterTotal)}` : '…'}</strong></p>
              <button className="btn ghost small" onClick={() => setCostOpen(true)}><Icon name="cart" size={16} /> Compléter</button>
            </div>
            {info.bonus ? <p className="bonus-line"><span className="bonus-tag">Bonus</span> Mew R, G et B : {fmtInt(info.bonusOwned)}/{fmtInt(info.bonus)}, hors pourcentage et hors master set</p> : null}
            <BoosterLine setId={set.id} info={info} onOpen={() => setBoostOpen(true)} />
          </section>

          <div className="toolbar">
            <div className="filters">
              <Segmented small value={filter} onChange={setFilter} options={[
                { value: 'all', label: 'Toutes' }, { value: 'owned', label: 'Possédées' }, { value: 'missing', label: 'Manquantes' },
                { value: 'partial', label: 'Incomplètes', title: 'Possédées, mais il manque au moins une version' },
              ]} />
            </div>
            <div className="toolbar-right">
              {versions.length > 1 ? (
                <label className="version-filter">
                  <span className="sr-only">Version</span>
                  <select value={version} onChange={(e) => setVersion(e.target.value)} aria-label="Filtrer par version">
                    <option value="">Version</option>
                    {versions.map((v) => <option key={v.value} value={v.value}>{v.label}</option>)}
                  </select>
                </label>
              ) : null}
              <button className={`btn ghost small sort-btn ${sort === 'price' ? 'on' : ''}`} onClick={() => setSort(sort === 'price' ? 'num' : 'price')} aria-label={sort === 'price' ? 'Trié par prix, toucher pour trier par numéro' : 'Trié par numéro, toucher pour trier par prix'}>Tri : {sort === 'price' ? 'prix' : 'n°'}</button>
              <Segmented small value={view} onChange={setView} options={[{ value: 'grid', icon: 'grid', title: 'Grille' }, { value: 'list', icon: 'list', title: 'Liste' }, { value: 'binder', icon: 'binder', title: 'Classeur' }]} />
              <button className="btn primary small quick-inline" onClick={() => setQuick(true)}><Icon name="bolt" size={16} /> Saisie rapide</button>
            </div>
          </div>

          {picking ? (
            <div className="pick-bar">
              <span><Icon name="cart" size={16} /> Touche les cartes à ajouter au panier (version de base). Retouche pour retirer.</span>
              <button className="btn small primary" onClick={() => setPicking(false)}>Terminé</button>
            </div>
          ) : null}
          {isEn ? <p className="muted small note-en">Set absent du catalogue français : noms et images en anglais (cartes non sorties en France ou absentes de la base TCGdex FR).</p> : null}
          {!shown.length ? <p className="empty">{filter === 'owned' ? 'Aucune carte ne correspond pour le moment.' : filter === 'partial' ? 'Aucune carte avec une version manquante.' : version ? 'Aucune carte ne correspond.' : 'Set complet, bravo !'}</p> : null}

          {shown.map(({ g, rows }) => (
            <section key={g.id} className="group">
              {view === 'binder' ? (
                <Binder rows={rows} idx={idx} onOpen={(r) => (picking ? togglePick(r) : openCard(r.c, rows.map((x) => x.c)))} />
              ) : view === 'grid' ? (
                <div className="tiles">
                  {rows.map((r) => (
                    <CardTile key={r.c.id} card={r.t} entry={r.e} price={r.unit} intl={r.intl} img={cardImage(r.c, 'low', idx)} partial={r.partial} versions={r.vars ? [r.ownedVariants, r.vars.length] : null} bonus={isBonus(r.c.id)}
                      picked={inCart[r.c.id]} onOpen={picking ? () => togglePick(r) : () => openCard(r.c, rows.map((x) => x.c))} />
                  ))}
                </div>
              ) : (
                <ul className="rows">
                  {rows.map((r) => (
                    <li key={r.c.id} className={r.q ? 'owned' : 'missing'}>
                      <button className={`row ${inCart[r.c.id] ? 'picked' : ''}`} onClick={() => (picking ? togglePick(r) : openCard(r.c, rows.map((x) => x.c)))}>
                        <span className="num">{r.t.localId}</span>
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

      {info && !quick ? <button className={`btn primary fab ${mini ? 'mini' : ''}`} onClick={() => setQuick(true)} aria-label="Saisie rapide"><Icon name="bolt" size={20} /><span>Saisie rapide</span></button> : null}
      {boostOpen && info ? <Sheet onClose={() => setBoostOpen(false)} title="Boosters ouverts"><div className="boost-sheet"><h2>Boosters ouverts</h2><BoosterPanel setId={set.id} info={info} /><p className="muted small">Les boosters sont une dépense à part : les cartes que tu en tires comptent comme obtenues en booster, sans prix d'achat.</p></div></Sheet> : null}
      {costOpen && info ? <CompleteSheet info={info} loadedCount={Object.keys(details).length} onClose={() => setCostOpen(false)} onPick={() => { setCostOpen(false); setPicking(true); }} /> : null}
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
            {busy ? 'Ajout…' : found.length ? `Ajouter ${found.length} carte${found.length > 1 ? 's' : ''}` : 'Ajouter'}
          </button>
        </div>
      </div>
    </Sheet>
  );
}

/** Combien coûterait de compléter le set (une carte par numéro) ou le master set (toutes les variantes). */
function CompleteSheet({ info, loadedCount, onClose, onPick }) {
  const [mode, setMode] = useState('set');
  const [prefs, setPrefs] = useCostPrefs();
  const prices = useApp((s) => s.prices);
  const [added, setAdded] = useState(0);
  const items = useMemo(() => {
    const out = [];
    for (const r of info.rows) {
      if (!r.vars?.length) continue;
      const card = { ...r.c, s: r.c.g };
      if (mode === 'set') {
        if (!r.q) out.push({ id: r.c.id, vk: r.vars[0].key, vt: r.vars[0].type, pe: r.pe, card, variant: r.vars[0], detail: r.d });
      } else {
        for (const v of r.vars) if (!(r.e?.q?.[v.key] > 0)) out.push({ id: r.c.id, vk: v.key, vt: v.type, pe: r.pe, card, variant: v, detail: r.d });
      }
    }
    return out;
  }, [info, mode]);
  const res = useMemo(() => costOf(items, prices, prefs), [items, prices, prefs]);
  const ids = useMemo(() => [...new Set(items.map((i) => i.id))], [items]);
  useEffect(() => {
    const stale = ids.filter((id) => { const fr = prices[id]?.fr; return !fr || Date.now() - (fr.d || 0) > 72 * 3600e3; });
    if (stale.length) refreshFrPrices(stale);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids.join(',')]);
  const top = [...res.lines].filter((l) => l.unit != null).sort((a, b) => b.unit - a.unit).slice(0, 8);

  return (
    <Sheet onClose={onClose} title="Coût pour compléter">
      <div className="cost-sheet">
        <h2 className="sheet-title">Coût pour compléter</h2>
        <Segmented value={mode} onChange={setMode} options={[{ value: 'set', label: 'Set (1 par numéro)' }, { value: 'master', label: 'Master set' }]} />
        <CostControls prefs={prefs} onChange={setPrefs} />
        {!info.masterReady ? <p className="muted small">Chargement des cartes… {loadedCount} / {info.rows.length}</p> : null}
        {!items.length && info.masterReady ? <p className="empty">Rien ne manque, bravo !</p> : (
          <>
            <CostSummary res={res} label={mode === 'set' ? `${res.n} carte${res.n > 1 ? 's' : ''} manquante${res.n > 1 ? 's' : ''}` : `${res.n} variante${res.n > 1 ? 's' : ''} manquante${res.n > 1 ? 's' : ''}`} />
            {top.length ? (
              <>
                <h3 className="sub">Les plus chères</h3>
                <ul className="cost-top">
                  {top.map((l) => (
                    <li key={l.id + l.vk}><span>{l.card.localId} · {l.card.name}{mode === 'master' ? <small className="muted"> · {l.variant.label}</small> : null}</span>
                      <strong>{fmtEur(l.unit)}{l.src === 'cm' ? <i className="intl-mark">TL</i> : null}</strong></li>
                  ))}
                </ul>
              </>
            ) : null}
            <button className="btn primary" disabled={!items.length} onClick={() => { addManyToCart(items); setAdded(items.length); }}>
              <Icon name="cart" size={18} /> Tout ajouter au panier ({fmtInt(items.length)})
            </button>
            <button className="btn ghost" onClick={onPick}><Icon name="cart" size={18} /> Choisir carte par carte</button>
            {added ? <p className="ok small"><Icon name="check" size={16} /> {fmtInt(added)} ajoutée{added > 1 ? 's' : ''} au panier (onglet Listes).</p> : null}
            <p className="muted small">Prix des cartes françaises ({PRICE_FIELDS[prefs.field].label.toLowerCase()}) ajusté selon l'état. TL : pas de prix FR, prix Cardmarket toutes langues.</p>
          </>
        )}
      </div>
    </Sheet>
  );
}

/** Résumé des boosters sur une ligne ; le détail s'ouvre dans une feuille. */
function BoosterLine({ setId, info, onOpen }) {
  const b = useApp((s) => s.coll.lists[`boost:${setId}`]);
  const n = b && !b.del ? b.n || 0 : 0;
  const p = b?.p;
  const spent = p != null ? n * p : null;
  const gain = spent ? info.boosterValue - spent : null;
  return (
    <button className="booster-line" onClick={onOpen}>
      <Icon name="box" size={18} />
      {n ? (
        <span>
          <b>{fmtInt(n)} booster{n > 1 ? 's' : ''}</b>
          {spent != null ? <> · {fmtEur(spent)} → {fmtEur(info.boosterValue)} de cartes</> : <> · prix à saisir</>}
        </span>
      ) : <span className="muted">Boosters ouverts : aucun noté</span>}
      {gain != null ? <em className={`bl-ratio ${gain >= 0 ? 'up' : 'down'}`} title="Valeur des cartes tirées divisée par la dépense">×{String(+(info.boosterValue / spent).toFixed(1)).replace('.', ',')}</em> : null}
      <Icon name="chevron" size={16} />
    </button>
  );
}

/** Boosters ouverts dans cette extension : dépense à part, comparée à la valeur des cartes obtenues en booster. */
function BoosterPanel({ setId, info }) {
  const b = useApp((s) => s.coll.lists[`boost:${setId}`]);
  const n = b && !b.del ? b.n || 0 : 0;
  const p = b?.p;
  const spent = p != null ? n * p : null;
  return (
    <section className="booster-panel">
      <div className="bp-inputs">
        <div className="bp-count">
          <small>Nombre</small>
          <Stepper value={n} onChange={(v) => setBoosters(setId, v)} label="Nombre de boosters ouverts" />
        </div>
        <label className="bp-price"><small>Prix moyen d'un booster</small>
          <span><input key={p ?? 'x'} type="text" inputMode="decimal" placeholder="0,00" defaultValue={p != null ? String(p).replace('.', ',') : ''}
            onBlur={(e) => { const v = e.target.value.replace(',', '.').trim(); if (v !== String(p ?? '')) setBoosterPrice(setId, v); }} /> €</span>
        </label>
      </div>
      <dl className="bp-sum">
        <div><dt>Dépensé en boosters</dt><dd>{spent != null ? fmtEur(spent) : n ? 'prix à saisir' : '—'}</dd></div>
        <div><dt>Cartes tirées et gardées ({fmtInt(info.boosterCards)})</dt><dd>{fmtEur(info.boosterValue)}</dd></div>
        {spent ? <div className="bp-total"><dt>Écart</dt><dd className={info.boosterValue - spent >= 0 ? 'up' : 'down'}>{info.boosterValue - spent >= 0 ? '+' : ''}{fmtEur(info.boosterValue - spent)} <small>(×{String(+(info.boosterValue / spent).toFixed(1)).replace('.', ',')})</small></dd></div> : null}
      </dl>
    </section>
  );
}

/** Vue classeur : pages de 9 cases (3 × 3) dans l'ordre du master set ; case vide pour une carte manquante. */
function Binder({ rows, idx, onOpen }) {
  const pages = [];
  for (let i = 0; i < rows.length; i += 9) pages.push(rows.slice(i, i + 9));
  const [cur, setCur] = useState(0);
  const ref = useRef(null);
  const onScroll = () => {
    const el = ref.current; if (!el) return;
    const w = el.firstChild?.getBoundingClientRect().width || el.clientWidth;
    setCur(Math.round(el.scrollLeft / (w + 16)));
  };
  const goPage = (p) => {
    const el = ref.current; if (!el) return;
    const w = el.firstChild?.getBoundingClientRect().width || el.clientWidth;
    el.scrollTo({ left: p * (w + 16), behavior: 'smooth' });
  };
  return (
    <div className="binder-wrap">
      <div className="binder" ref={ref} onScroll={onScroll}>
        {pages.map((pg, i) => (
          <div key={i} className="binder-page" aria-label={`Page ${i + 1}`}>
            {Array.from({ length: 9 }, (_, k) => {
              const r = pg[k];
              if (!r) return <span key={k} className="pocket empty-pocket" />;
              return (
                <button key={r.c.id} className={`pocket ${r.q ? 'filled' : ''} ${r.partial ? 'partial' : ''}`} onClick={() => onOpen(r)}
                  aria-label={`${r.c.name} n° ${r.t.localId}${r.q ? '' : ', manquante'}`}>
                  {r.q ? <CardImg src={cardImage(r.c, 'low', idx)} alt="" label={r.t.localId} />
                    : <span className="pocket-empty"><b>{r.t.localId}</b><small>{r.c.name}</small></span>}
                  {r.partial ? <span className="own-count" title="Versions possédées sur le total">{r.ownedVariants}/{r.vars.length}</span> : null}
                </button>
              );
            })}
          </div>
        ))}
      </div>
      <div className="binder-nav">
        <button className="icon-btn" disabled={cur <= 0} onClick={() => goPage(cur - 1)} aria-label="Page précédente"><Icon name="back" size={18} /></button>
        <span className="muted small">Page {Math.min(cur + 1, pages.length)} / {pages.length}</span>
        <button className="icon-btn" disabled={cur >= pages.length - 1} onClick={() => goPage(cur + 1)} aria-label="Page suivante"><Icon name="chevron" size={18} /></button>
      </div>
    </div>
  );
}

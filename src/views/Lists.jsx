import { useEffect, useMemo, useState } from 'react';
import { useAsync, go } from '../lib/hooks.js';
import { getAllCards, cardImage, extraCards } from '../lib/tcgdex.js';
import { setIdOf } from '../lib/tcgdexCore.js';
import {
  useApp, settingsOf, setWishTarget, setWish, createCollection, updateCollection, setForSale,
  pushStatus, enablePush, testPush, setCart, clearCart, refreshFrPrices,
} from '../lib/store.js';
import { useCostPrefs, costOf, CostControls, CostSummary } from './Cost.jsx';
import { cardValue, qtyOf, unitPrice, CONDITIONS, PRICE_FIELDS } from '../lib/value.js';

const CONDITION_LABEL = Object.fromEntries(CONDITIONS.map((c) => [c.k, c.label]));
import { fmtEur, fmtInt, norm, cmpLocal, pctDone } from '../lib/format.js';
import { Progress, Segmented, Spinner, ErrorBox, CardImg, Stepper } from '../ui/bits.jsx';
import CardTile from '../ui/CardTile.jsx';
import Icon from '../ui/icons.jsx';
import { useGraded } from './Graded.jsx';

let dexPromise = null;
export const getPokedex = () => (dexPromise ||= fetch('/data/pokedex.json').then((r) => r.json()).catch(() => { dexPromise = null; return []; }));
export function usePokedex() { return useAsync(() => getPokedex(), []).data || []; }

/** Cartes dont le nom contient l'espèce (mot entier, sans accents). */
export function matchSpecies(cards, frName) {
  const n = norm(frName).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const rx = new RegExp(`(^|[^a-z0-9])${n}([^a-z0-9]|$)`);
  return cards.filter((c) => rx.test(norm(c.name)));
}

function PokemonPicker({ onPick, placeholder = 'Chercher un Pokémon (Ronflex, Évoli…)' }) {
  const dex = usePokedex();
  const [q, setQ] = useState('');
  const res = useMemo(() => {
    const t = norm(q).trim();
    if (!t) return [];
    const starts = dex.filter((d) => norm(d[1]).startsWith(t));
    const inc = dex.filter((d) => !norm(d[1]).startsWith(t) && norm(d[1]).includes(t));
    return [...starts, ...inc].slice(0, 8);
  }, [q, dex]);
  return (
    <div className="picker">
      <div className="searchbar"><Icon name="search" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder={placeholder} /></div>
      {res.length ? (
        <ul className="picker-list">
          {res.map((d) => (
            <li key={d[0]}><button onClick={() => { onPick(d); setQ(''); }}><span className="muted">n° {d[0]}</span> <strong>{d[1]}</strong></button></li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

export function Lists({ idx, openCard }) {
  const lists = useApp((s) => s.coll.lists);
  const cards = useApp((s) => s.coll.cards);
  const prices = useApp((s) => s.prices);
  const settings = useApp(settingsOf);
  const [creating, setCreating] = useState(false);
  const cols = Object.values(lists).filter((l) => l.kind === 'col' && !l.del);
  const wishes = Object.values(lists).filter((l) => l.kind === 'wish' && !l.del);
  const cart = Object.values(lists).filter((l) => l.kind === 'cart' && !l.del);
  const [prefs, setPrefs] = useCostPrefs();

  const dupes = useMemo(() => Object.entries(cards).map(([id, e]) => {
    const extra = Object.values(e.q || {}).reduce((s, n) => s + Math.max(0, n - 1), 0);
    if (!extra) return null;
    const v = cardValue(e, prices[id], settings);
    const q = qtyOf(e);
    return { id, e, extra, value: q ? (v.value / q) * extra : 0 };
  }).filter(Boolean).sort((a, b) => b.value - a.value), [cards, prices, settings]);
  const forSale = Object.entries(cards).filter(([, e]) => e.fs && qtyOf(e)).map(([id, e]) => ({ id, e, value: cardValue(e, prices[id], settings).value }));

  const tileOf = (id, e) => ({ id, name: e.n, localId: e.l, image: e.img, s: e.s });

  return (
    <div className="page lists">
      <header className="page-head"><h1>Listes</h1></header>

      <section className="panel">
        <h2 className="sec">Vue par Pokémon</h2>
        <PokemonPicker onPick={(d) => go('pokemon', d[0])} />
      </section>

      <section>
        <div className="row-between"><h2 className="sec">Mes collections</h2>
          <button className="btn ghost small" onClick={() => setCreating(true)}><Icon name="plus" size={16} /> Nouvelle collection</button></div>
        {creating ? <NewCollection onDone={(id) => { setCreating(false); if (id) go('liste', id); }} /> : null}
        {!cols.length && !creating ? <p className="muted small empty-line">Aucune collection. Exemple : « Ronflex » suit toutes les cartes Ronflex.</p> : null}
        <div className="sets">
          {cols.map((c) => <CollectionCard key={c.id} col={c} />)}
        </div>
      </section>

      <GradedEntry />

      <Cart items={cart} prices={prices} prefs={prefs} setPrefs={setPrefs} idx={idx} openCard={openCard} />

      <Wishlist wishes={wishes} prices={prices} settings={settings} prefs={prefs} idx={idx} openCard={openCard} />

      <section>
        <h2 className="sec">Doublons <small className="muted">{fmtInt(dupes.reduce((s, d) => s + d.extra, 0))} en trop · {fmtEur(dupes.reduce((s, d) => s + d.value, 0))}</small></h2>
        {dupes.length ? (
          <div className="hscroll">{dupes.slice(0, 40).map((d) => (
            <CardTile key={d.id} card={tileOf(d.id, d.e)} entry={d.e} price={d.value} sub={`+${d.extra} en trop`} img={cardImage(tileOf(d.id, d.e), 'low', idx)} onOpen={openCard} />
          ))}</div>
        ) : <p className="muted small empty-line">Aucun doublon.</p>}
      </section>

      <section>
        <h2 className="sec">À vendre / échanger <small className="muted">{fmtEur(forSale.reduce((s, d) => s + d.value, 0))}</small></h2>
        {forSale.length ? (
          <ul className="rows">{forSale.map((d) => (
            <li key={d.id}>
              <button className="var-row" onClick={() => openCard(tileOf(d.id, d.e))}>
                <CardImg src={cardImage(tileOf(d.id, d.e), 'low', idx)} alt="" label={d.e.l} className="thumb" />
                <span className="row-main"><strong>{d.e.n}</strong><small className="muted">{idx?.[d.e.s]?.name} · ×{qtyOf(d.e)}</small></span>
                <span className="row-price"><strong className="gold">{fmtEur(d.value)}</strong></span>
              </button>
              <button className="row-plus icon-btn" onClick={() => setForSale(tileOf(d.id, d.e), false)} aria-label="Retirer de la liste à vendre"><Icon name="close" /></button>
            </li>
          ))}</ul>
        ) : <p className="muted small empty-line">Rien à vendre. Bouton « Marquer à vendre » dans la fiche d'une carte.</p>}
      </section>
    </div>
  );
}

function NewCollection({ onDone }) {
  const [type, setType] = useState('pokemon');
  const [name, setName] = useState('');
  const [mon, setMon] = useState(null);
  const create = () => {
    const nm = name.trim() || (mon ? `Collection ${mon[1]}` : '');
    if (!nm || (type === 'pokemon' && !mon)) return;
    onDone(createCollection({ name: nm, rule: type === 'pokemon' ? { type: 'pokemon', dex: mon[0], name: mon[1] } : { type: 'manual' } }));
  };
  return (
    <div className="copy-form">
      <Segmented small value={type} onChange={setType} options={[{ value: 'pokemon', label: 'Un Pokémon' }, { value: 'manual', label: 'Manuelle' }]} />
      {type === 'pokemon' ? (
        mon ? <p>Pokémon : <strong>{mon[1]}</strong> <button className="link" onClick={() => setMon(null)}>changer</button></p>
          : <PokemonPicker onPick={(d) => { setMon(d); if (!name) setName(`Collection ${d[1]}`); }} />
      ) : null}
      <label className="field"><span>Nom</span><input value={name} onChange={(e) => setName(e.target.value)} placeholder={type === 'pokemon' ? 'Collection Ronflex' : 'Mes illustrations préférées'} /></label>
      <div className="row-end">
        <button className="btn ghost" onClick={() => onDone(null)}>Annuler</button>
        <button className="btn primary" onClick={create} disabled={type === 'pokemon' ? !mon : !name.trim()}><Icon name="check" size={16} /> Créer</button>
      </div>
    </div>
  );
}

function CollectionCard({ col }) {
  const cards = useApp((s) => s.coll.cards);
  const all = useAsync(() => (col.rule?.type === 'pokemon' ? getAllCards() : null), [col.id]);
  const list = useMemo(() => {
    if (col.rule?.type === 'pokemon') return all.data ? matchSpecies([...all.data, ...extraCards()], col.rule.name) : null;
    return col.cards || [];
  }, [col, all.data]);
  const owned = list ? list.filter((c) => qtyOf(cards[c.id])).length : 0;
  return (
    <button className="set-card started" onClick={() => go('liste', col.id)}>
      <div className="col-icon"><Icon name={col.rule?.type === 'pokemon' ? 'spark' : 'list2'} size={26} /></div>
      <div className="set-card-info">
        <strong>{col.name}</strong>
        <Progress value={owned} max={list?.length || 0} thin />
        <span className="small"><span>{list ? `${fmtInt(owned)} / ${fmtInt(list.length)}` : '…'}</span></span>
      </div>
    </button>
  );
}

/** Panier : cartes à acheter, regroupées par bloc, au prix FR selon l'état choisi. */
function Cart({ items, prices, prefs, setPrefs, idx, openCard }) {
  const [confirm, setConfirm] = useState(false);
  const res = useMemo(() => costOf(items.map((l) => ({ ...l, qty: l.qty || 1 })), prices, prefs), [items, prices, prefs]);
  useEffect(() => {
    const stale = [...new Set(items.map((l) => l.id))].filter((id) => { const fr = prices[id]?.fr; return !fr || Date.now() - (fr.d || 0) > 72 * 3600e3; });
    if (stale.length) refreshFrPrices(stale);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items.length]);
  const blocs = useMemo(() => {
    const m = new Map();
    for (const l of res.lines) {
      const meta = idx?.[l.s];
      const top = meta?.parent ? idx?.[meta.parent] : meta;
      const key = top?.serieName || meta?.serieName || 'Autres';
      if (!m.has(key)) m.set(key, { name: key, rows: [], total: 0, at: top?.order ?? meta?.order ?? 9999 });
      const b = m.get(key);
      b.rows.push({ ...l, setName: meta?.name || l.s });
      b.total += (l.unit || 0) * (l.qty || 1);
    }
    for (const b of m.values()) b.rows.sort((a, c) => (a.setName || '').localeCompare(c.setName || '') || cmpLocal(a.l, c.l));
    return [...m.values()].sort((a, b) => a.at - b.at);
  }, [res, idx]);
  const tile = (l) => ({ id: l.id, name: l.n, localId: l.l, image: l.img, s: l.s });
  return (
    <section>
      <div className="row-between">
        <h2 className="sec">Panier <small className="muted">{fmtInt(res.n)} carte{res.n > 1 ? 's' : ''}</small></h2>
        {items.length ? (confirm ? (
          <span className="row-start"><button className="btn small danger" onClick={() => { clearCart(); setConfirm(false); }}>Vider</button>
            <button className="btn small ghost" onClick={() => setConfirm(false)}>Annuler</button></span>
        ) : <button className="btn ghost small" onClick={() => setConfirm(true)}><Icon name="trash" size={16} /> Vider</button>) : null}
      </div>
      {!items.length ? (
        <p className="muted small empty-line">Panier vide. Bouton « Panier » d'une fiche, ou « Compléter » sur la page d'un set.</p>
      ) : (
        <div className="panel cart">
          <CostControls prefs={prefs} onChange={setPrefs} />
          <CostSummary res={res} label="Total du panier" />
          {blocs.map((b) => (
            <div key={b.name} className="cart-bloc">
              <h3 className="sub">{b.name} <small className="gold">{fmtEur(b.total)}</small></h3>
              <ul className="rows">
                {b.rows.map((l) => (
                  <li key={l.id + l.vk}>
                    <button className="var-row" onClick={() => openCard(tile(l))}>
                      <CardImg src={cardImage(tile(l), 'low', idx)} alt="" label={l.l} className="thumb" />
                      <span className="row-main"><strong>{l.n}</strong><small className="muted">{l.setName} · n° {l.l} · {l.vl}</small></span>
                      <span className="row-price"><strong>{l.unit != null ? fmtEur(l.unit) : '—'}{l.src === 'cm' ? <i className="intl-mark">TL</i> : null}</strong>
                        {(l.qty || 1) > 1 && l.unit != null ? <small className="muted">{fmtEur(l.unit * l.qty)}</small> : null}</span>
                    </button>
                    <Stepper value={l.qty || 1} onChange={(n) => setCart(tile(l), { key: l.vk, type: l.vt, label: l.vl }, n)} label={`Quantité de ${l.n} au panier`} />
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function Wishlist({ wishes, prices, settings, prefs, idx, openCard }) {
  const [push, setPush] = useState('…');
  const [msg, setMsg] = useState(null);
  useEffect(() => { pushStatus().then(setPush).catch(() => setPush('unsupported')); }, []);
  const rows = wishes.map((w) => {
    const p = unitPrice(prices[w.id], w.vk, w.vt, settings.priceField);
    return { w, p, hit: p != null && w.target > 0 && p <= w.target };
  }).sort((a, b) => (b.hit - a.hit) || ((b.p || 0) - (a.p || 0)));
  const tile = (w) => ({ id: w.id, name: w.n, localId: w.l, image: w.img, s: w.s });
  return (
    <section>
      <h2 className="sec">Wishlist <small className="muted">{rows.length} carte{rows.length > 1 ? 's' : ''}</small></h2>
      {rows.length ? (() => {
        const all = costOf(wishes.map((w) => ({ id: w.id, vk: w.vk, vt: w.vt || 'normal' })), prices, prefs);
        return <p className="wish-total small">Tout acheter : <strong className="gold">{fmtEur(all.total)}</strong>
          <span className="muted"> · {CONDITION_LABEL[prefs.cond] || prefs.cond}, {PRICE_FIELDS[prefs.field].short}{all.intl ? ` · ${all.intl} TL` : ''}{all.none ? ` · ${all.none} sans prix` : ''} (réglages du panier)</span></p>;
      })() : null}
      {!rows.length ? <p className="muted small empty-line">Wishlist vide. Bouton « Wishlist » dans la fiche d'une carte.</p> : (
        <ul className="rows">
          {rows.map(({ w, p, hit }) => (
            <li key={w.id} className={hit ? 'hit' : ''}>
              <button className="var-row" onClick={() => openCard(tile(w))}>
                <CardImg src={cardImage(tile(w), 'low', idx)} alt="" label={w.l} className="thumb" />
                <span className="row-main"><strong>{w.n}</strong><small className="muted">{idx?.[w.s]?.name || ''}{hit ? ' · sous ta cible' : ''}</small></span>
                <span className="row-price"><strong className={hit ? 'up' : ''}>{p != null ? fmtEur(p) : '—'}</strong><small className="muted">actuel</small></span>
              </button>
              <label className="target"><span>Cible</span>
                <input type="number" inputMode="decimal" min="0" step="0.01" defaultValue={w.target ?? ''} placeholder="€" onBlur={(e) => setWishTarget(w.id, e.target.value)} aria-label={`Prix cible ${w.n}`} />
              </label>
              <button className="row-plus icon-btn" onClick={() => setWish(tile(w), null, false)} aria-label={`Retirer ${w.n} de la wishlist`}><Icon name="close" /></button>
            </li>
          ))}
        </ul>
      )}
      {rows.length ? <div className="alerts panel">
        <p className="small"><Icon name="bell" size={16} /> <strong>Alertes de prix</strong> : chaque matin, si une carte passe sous ton prix cible, tu reçois une notification.</p>
        {push === 'on' ? (
          <div className="row-start"><span className="ok"><Icon name="check" size={16} /> Activées sur cet appareil</span>
            <button className="btn ghost small" onClick={async () => { const r = await testPush().catch((e) => ({ error: e.message })); setMsg(r.error || `Notification d'essai envoyée (${r.sent} appareil${r.sent > 1 ? 's' : ''}).`); }}>Tester</button></div>
        ) : push === 'unsupported' ? (
          <p className="muted small">Sur iPhone, les notifications ne marchent que dans l'app installée sur l'écran d'accueil (Safari → Partager → Sur l'écran d'accueil), puis ouverte depuis son icône.</p>
        ) : push === 'denied' ? (
          <p className="warn">Notifications bloquées : autorise-les dans Réglages → Notifications → PokeMonaca.</p>
        ) : (
          <button className="btn primary small" onClick={async () => { try { await enablePush(); setPush('on'); setMsg(null); } catch (e) { setMsg(e.message); } }}>
            <Icon name="bell" size={16} /> Activer sur cet appareil
          </button>
        )}
        {msg ? <p className="muted small">{msg}</p> : null}
      </div> : null}
    </section>
  );
}

/** Grille de cartes d'une collection ou d'un Pokémon, du plus récent au plus ancien. */
export function CardList({ title, sub, list, idx, openCard, actions }) {
  const cards = useApp((s) => s.coll.cards);
  const prices = useApp((s) => s.prices);
  const settings = useApp(settingsOf);
  const [filter, setFilter] = useState('all');
  const rows = useMemo(() => {
    const ord = (c) => { const st = idx?.[setIdOf(c.id)]; return st ? st.order : -1; };
    const blocOrder = {};
    Object.values(idx || {}).forEach((st) => { blocOrder[st.serieId] ??= Object.keys(blocOrder).length; });
    return (list || []).map((c) => ({ c, st: idx?.[setIdOf(c.id)], e: cards[c.id] }))
      .sort((a, b) => (blocOrder[a.st?.serieId] ?? 99) - (blocOrder[b.st?.serieId] ?? 99) || ord(b.c) - ord(a.c) || cmpLocal(a.c.localId, b.c.localId));
  }, [list, idx, cards]);
  const owned = rows.filter((r) => qtyOf(r.e));
  const value = owned.reduce((s, r) => s + cardValue(r.e, prices[r.c.id], settings).value, 0);
  const shown = rows.filter((r) => (filter === 'owned' ? qtyOf(r.e) : filter === 'missing' ? !qtyOf(r.e) : true));
  return (
    <div className="page">
      <header className="set-head">
        <button className="icon-btn" onClick={() => go('listes')} aria-label="Retour aux listes"><Icon name="back" /></button>
        <div className="set-title"><div><h1>{title}</h1>{sub ? <p className="muted">{sub}</p> : null}</div></div>
      </header>
      {list ? (
        <section className="set-stats">
          <div className="stat-main">
            <div className="ring-wrap"><strong>{fmtInt(owned.length)}<small> / {fmtInt(rows.length)}</small></strong><span className="muted">cartes · {pctDone(owned.length, rows.length)} %</span></div>
            <Progress value={owned.length} max={rows.length} />
          </div>
          <div className="stat-side"><small>Valeur</small><strong className="gold">{fmtEur(value)}</strong></div>
        </section>
      ) : <Spinner label="Recherche des cartes" />}
      {actions}
      <Segmented small value={filter} onChange={setFilter} options={[{ value: 'all', label: 'Toutes' }, { value: 'owned', label: 'Possédées' }, { value: 'missing', label: 'Manquantes' }]} />
      <div className="tiles">
        {shown.map((r) => (
          <CardTile key={r.c.id} card={r.c} entry={r.e} sub={r.st?.name} img={cardImage(r.c, 'low', idx)}
            price={qtyOf(r.e) ? cardValue(r.e, prices[r.c.id], settings).value : null} onOpen={(c) => openCard(c, shown.map((x) => x.c))} />
        ))}
      </div>
      {list && !rows.length ? <p className="empty">Aucune carte pour le moment.</p> : null}
    </div>
  );
}

export function PokemonView({ dex, idx, openCard }) {
  const pokedex = usePokedex();
  const mon = pokedex.find((d) => d[0] === +dex);
  const all = useAsync(() => getAllCards(), []);
  const list = useMemo(() => (mon && all.data ? matchSpecies([...all.data, ...extraCards()], mon[1]) : null), [mon, all.data]);
  const lists = useApp((s) => s.coll.lists);
  const existing = mon && Object.values(lists).find((l) => l.kind === 'col' && !l.del && l.rule?.dex === mon[0]);
  if (all.error) return <div className="page"><ErrorBox error={all.error} onRetry={all.reload} /></div>;
  return (
    <CardList title={mon ? mon[1] : 'Pokémon'} sub={mon ? `n° ${mon[0]} · toutes les cartes françaises` : ''} list={list} idx={idx} openCard={openCard}
      actions={mon ? (existing
        ? <button className="btn ghost small" onClick={() => go('liste', existing.id)}><Icon name="heart" size={16} /> Voir ma collection {existing.name}</button>
        : <button className="btn ghost small" onClick={() => go('liste', createCollection({ name: `Collection ${mon[1]}`, rule: { type: 'pokemon', dex: mon[0], name: mon[1] } }))}><Icon name="plus" size={16} /> En faire une collection</button>) : null} />
  );
}

export function CollectionView({ id, idx, openCard }) {
  const col = useApp((s) => s.coll.lists[id]);
  const all = useAsync(() => (col?.rule?.type === 'pokemon' ? getAllCards() : null), [col?.rule?.type]);
  const list = useMemo(() => {
    if (!col) return [];
    if (col.rule?.type === 'pokemon') return all.data ? matchSpecies([...all.data, ...extraCards()], col.rule.name) : null;
    return col.cards || [];
  }, [col, all.data]);
  const [name, setName] = useState(col?.name || '');
  if (!col || col.del) return <div className="page"><p className="empty">Collection introuvable.</p></div>;
  return (
    <CardList title={col.name} sub={col.rule?.type === 'pokemon' ? `Toutes les cartes ${col.rule.name}` : 'Collection manuelle : ajoute des cartes depuis leur fiche'}
      list={list} idx={idx} openCard={openCard}
      actions={(
        <details className="col-edit">
          <summary className="muted small">Modifier la collection</summary>
          <div className="row-start">
            <input value={name} onChange={(e) => setName(e.target.value)} aria-label="Nom de la collection" />
            <button className="btn ghost small" onClick={() => name.trim() && updateCollection(id, { name: name.trim() })}>Renommer</button>
            <button className="btn danger ghost small" onClick={() => { updateCollection(id, { del: true }); go('listes'); }}><Icon name="trash" size={16} /> Supprimer</button>
          </div>
        </details>
      )} />
  );
}

/** Accès à la page des cartes gradées, avec le nombre et la valeur. */
function GradedEntry() {
  const g = useGraded();
  return (
    <section>
      <button className="graded-entry" onClick={() => go('gradees')}>
        <span className="mini-slab"><b>PSA</b><strong>10</strong></span>
        <span><strong>Cartes gradées</strong><small className="muted">{g.length ? `${fmtInt(g.length)} carte${g.length > 1 ? 's' : ''} · ${fmtEur(g.reduce((s, r) => s + r.value, 0))}` : 'Aucune pour l\'instant'}</small></span>
        <Icon name="chevron" size={18} />
      </button>
    </section>
  );
}

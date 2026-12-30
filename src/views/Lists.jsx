import { useEffect, useMemo, useState } from 'react';
import { useAsync, go, money } from '../lib/hooks.js';
import { getAllCards, cardImage, extraCards, getCard } from '../lib/tcgdex.js';
import { setIdOf } from '../lib/tcgdexCore.js';
import {
  useApp, settingsOf, setWishTarget, setWish, createCollection, updateCollection, setForSale, toggleInCollection,
  pushStatus, enablePush, testPush, setCart, clearCart, refreshFrPrices,
} from '../lib/store.js';
import { useCostPrefs, costOf, CostControls, CostSummary } from './Cost.jsx';
import { cardValue, qtyOf, unitPrice, CONDITIONS, PRICE_FIELDS } from '../lib/value.js';

const CONDITION_LABEL = Object.fromEntries(CONDITIONS.map((c) => [c.k, c.label]));
import { fmtEur, fmtInt, norm, cmpLocal, pctDone, pctLabel } from '../lib/format.js';
import { Progress, Segmented, Spinner, ErrorBox, CardImg, Stepper, LabelSection, PageSlab } from '../ui/bits.jsx';
import CardTile from '../ui/CardTile.jsx';
import { useResultPrices } from './Home.jsx';
import { variantsOf } from '../lib/variants.js';
import { displayNum } from '../lib/order.js';
import { useCardIndex, searchIndex } from './Search.jsx';
import Icon from '../ui/icons.jsx';
import { toast } from '../lib/toast.js';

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
      <PageSlab title="Listes" meta={<><span>Ce que je cherche</span><span>ce que j'ai en trop</span></>} cell={fmtInt(wishes.length)} cellSub="à trouver" />

      <LabelSection title="Mes listes" meta="À la main, ou toutes les cartes d'un Pokémon" cell={cols.length ? fmtInt(cols.length) : null}
        action={creating ? null : <button className="btn small primary" onClick={() => setCreating(true)}><Icon name="plus" size={16} /> Créer une liste</button>}>
        {creating ? <NewCollection onDone={(id) => { setCreating(false); if (id) go('liste', id); }} /> : null}
        {!cols.length && !creating ? <p className="muted small">Aucune liste. Ajoute des cartes depuis leur fiche avec « Listes », ou crée une liste « Ronflex » qui suit toutes les cartes Ronflex.</p> : null}
        {cols.length ? <div className="sets">{cols.map((c) => <CollectionCard key={c.id} col={c} />)}</div> : null}
      </LabelSection>

      <Wishlist wishes={wishes} prices={prices} settings={settings} prefs={prefs} setPrefs={setPrefs} idx={idx} openCard={openCard} />

      <LabelSection title="Doublons" meta={`valeur ${money(dupes.reduce((s, d) => s + d.value, 0))}`} cell={`+${fmtInt(dupes.reduce((s, d) => s + d.extra, 0))}`} cellSub="en trop"
        action={dupes.length ? <button className="btn ghost small" onClick={() => go('doublons')}><Icon name="binder" size={16} /> Classeur</button> : null}>
        {dupes.length ? (
          <div className="hscroll">{dupes.slice(0, 40).map((d) => (
            <CardTile key={d.id} card={tileOf(d.id, d.e)} entry={d.e} price={d.value / Math.max(1, d.extra)} sub={`+${d.extra} en trop`} img={cardImage(tileOf(d.id, d.e), 'low', idx)} onOpen={openCard} />
          ))}</div>
        ) : <p className="muted small">Aucun doublon.</p>}
      </LabelSection>

      <LabelSection title="À vendre ou échanger" meta={forSale.length ? `valeur ${money(forSale.reduce((s, d) => s + d.value, 0))}` : 'Bouton « À vendre » sur la fiche d\'une carte'} cell={forSale.length ? fmtInt(forSale.length) : null} cellSub={forSale.length > 1 ? 'cartes' : 'carte'}>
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
        ) : <p className="muted small">Rien à vendre pour l'instant.</p>}
      </LabelSection>

      <LabelSection title="Vue par Pokémon" meta="Toutes les cartes françaises d'un Pokémon">
        <PokemonPicker onPick={(d) => go('pokemon', d[0])} />
      </LabelSection>
    </div>
  );
}

function NewCollection({ onDone }) {
  const [type, setType] = useState('manual');
  const [name, setName] = useState('');
  const [mon, setMon] = useState(null);
  const create = () => {
    const nm = name.trim() || (mon ? mon[1] : '');
    if (!nm || (type === 'pokemon' && !mon)) return;
    onDone(createCollection({ name: nm, rule: type === 'pokemon' ? { type: 'pokemon', dex: mon[0], name: mon[1] } : { type: 'manual' } }));
  };
  return (
    <div className="copy-form">
      <Segmented small value={type} onChange={setType} options={[{ value: 'manual', label: 'À la main' }, { value: 'pokemon', label: 'Un Pokémon' }]} />
      {type === 'pokemon' ? (
        mon ? <p>Pokémon : <strong>{mon[1]}</strong> <button className="link" onClick={() => setMon(null)}>changer</button></p>
          : <PokemonPicker onPick={(d) => { setMon(d); if (!name) setName(d[1]); }} />
      ) : null}
      <label className="field"><span>Nom</span><input value={name} onChange={(e) => setName(e.target.value)} placeholder={type === 'pokemon' ? 'Ronflex' : 'Mes illustrations préférées'} autoFocus /></label>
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
    <LabelSection title="Panier" meta={items.length ? `total ${fmtEur(res.total)}` : 'Liste d\'achat avec total'} cell={fmtInt(res.n)} cellSub={res.n > 1 ? 'cartes' : 'carte'}
      action={items.length ? (confirm ? (
          <span className="row-start"><button className="btn small danger" onClick={() => { clearCart(); setConfirm(false); }}>Vider</button>
            <button className="btn small ghost" onClick={() => setConfirm(false)}>Garder</button></span>
        ) : <button className="btn ghost small" onClick={() => setConfirm(true)} aria-label="Vider le panier"><Icon name="trash" size={16} /></button>) : null}>
      {!items.length ? (
        <p className="muted small">Panier vide. Bouton « … » puis « Panier » sur une fiche, ou « Compléter » sur la page d'un set.</p>
      ) : (
        <div className="cart">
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
    </LabelSection>
  );
}

function Wishlist({ wishes, prices, settings, prefs, setPrefs, idx, openCard }) {
  const [push, setPush] = useState('…');
  const [msg, setMsg] = useState(null);
  useEffect(() => { pushStatus().then(setPush).catch(() => setPush('unsupported')); }, []);
  const rows = wishes.map((w) => {
    const p = unitPrice(prices[w.id], w.vk, w.vt, settings.priceField);
    return { w, p, hit: p != null && w.target > 0 && p <= w.target };
  }).sort((a, b) => (b.hit - a.hit) || ((b.p || 0) - (a.p || 0)));
  const tile = (w) => ({ id: w.id, name: w.n, localId: w.l, image: w.img, s: w.s });
  return (
    <LabelSection title="Wishlist" meta="Prix cible : la carte passe en vert quand elle descend dessous" cell={rows.length ? fmtInt(rows.length) : null} cellSub={rows.length > 1 ? 'cartes' : 'carte'}>
      {rows.length ? (() => {
        const all = costOf(wishes.map((w) => ({ id: w.id, vk: w.vk, vt: w.vt || 'normal' })), prices, prefs);
        return <p className="wish-total small">Tout acheter : <strong className="gold">{fmtEur(all.total)}</strong>
          <span className="muted"> · {CONDITION_LABEL[prefs.cond] || prefs.cond}, {PRICE_FIELDS[prefs.field].short}{all.intl ? ` · ${all.intl} TL` : ''}{all.none ? ` · ${all.none} sans prix` : ''}</span></p>;
      })() : null}
      {rows.length ? <details className="cost-prefs"><summary className="muted small">État et prix utilisés pour le total</summary><CostControls prefs={prefs} onChange={setPrefs} /></details> : null}
      <ListAdder idx={idx} ids={new Set(wishes.map((w) => w.id))} empty="Wishlist vide. Cherche une carte pour l'ajouter, ou bouton « Wishlist » sur sa fiche."
        onToggle={async (r, on) => { const d = await getCard(r.c.id).catch(() => null); if (d) setWish(d, variantsOf(d)[0], !on); }} />
      {!rows.length ? null : (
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
    </LabelSection>
  );
}

/** Grille de cartes d'une collection ou d'un Pokémon, du plus récent au plus ancien. */
export function CardList({ title, sub, list, idx, openCard, actions, adder }) {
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
  // prix des cartes manquantes aussi (comme dans un set) : c'est ce qu'il faut savoir pour compléter
  const missingRows = useMemo(() => rows.filter((r) => !qtyOf(r.e)), [rows]);
  const rp = useResultPrices(missingRows);
  return (
    <div className="page">
      <PageSlab back={{ onClick: () => go('listes'), label: 'Retour aux listes' }} title={title} meta={sub || null} />
      {adder}
      {list && !list.length && adder ? null : list ? (
        <section className="set-stats">
          <div className="stat-main">
            <div className="ring-wrap"><strong>{fmtInt(owned.length)}<small> / {fmtInt(rows.length)}</small></strong><span className="muted">cartes · {pctLabel(owned.length, rows.length)} %</span></div>
            <Progress value={owned.length} max={rows.length} />
          </div>
          <div className="stat-side"><small>Valeur</small><strong className="gold">{money(value)}</strong></div>
        </section>
      ) : <Spinner label="Recherche des cartes" />}
      {actions}
      {list && !list.length && adder ? null : <Segmented small value={filter} onChange={setFilter} options={[{ value: 'all', label: 'Toutes' }, { value: 'owned', label: 'Possédées' }, { value: 'missing', label: 'Manquantes' }]} />}
      <div className="tiles">
        {shown.map((r) => (
          <CardTile key={r.c.id} card={r.c} entry={r.e} sub={r.st?.name} img={cardImage(r.c, 'low', idx)}
            price={qtyOf(r.e) ? cardValue(r.e, prices[r.c.id], settings).value / qtyOf(r.e) : rp[r.c.id]?.unit} intl={qtyOf(r.e) ? false : rp[r.c.id]?.intl} onOpen={(c) => openCard(c, shown.map((x) => x.c))} />
        ))}
      </div>
      {list && !rows.length && !adder ? <p className="empty">Aucune carte pour le moment.</p> : null}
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
        ? <button className="btn ghost small" onClick={() => go('liste', existing.id)}><Icon name="heart" size={16} /> Voir ma liste {existing.name}</button>
        : <button className="btn ghost small" onClick={() => go('liste', createCollection({ name: mon[1], rule: { type: 'pokemon', dex: mon[0], name: mon[1] } }))}><Icon name="plus" size={16} /> En faire une liste</button>) : null} />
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
    <CardList title={col.name} sub={col.rule?.type === 'pokemon' ? `Toutes les cartes ${col.rule.name}` : 'Liste à la main'}
      list={list} idx={idx} openCard={openCard}
      adder={col.rule?.type === 'pokemon' ? null : <ListAdder col={col} idx={idx} />}
      actions={(
        <details className="col-edit">
          <summary className="muted small">Modifier la liste</summary>
          <div className="row-start">
            <input value={name} onChange={(e) => setName(e.target.value)} aria-label="Nom de la liste" />
            <button className="btn ghost small" onClick={() => name.trim() && updateCollection(id, { name: name.trim() })}>Renommer</button>
            <button className="btn danger ghost small" onClick={() => { updateCollection(id, { del: true }); go('listes'); toast(`Liste « ${col.name} » supprimée`, () => updateCollection(id, { del: false })); }}><Icon name="trash" size={16} /> Supprimer</button>
          </div>
        </details>
      )} />
  );
}

/** Ajouter des cartes à une liste sans passer par chaque fiche : chercher, toucher pour ajouter ou retirer. */
function ListAdder({ col, idx, ids, onToggle, empty }) {
  const [q, setQ] = useState('');
  const { index } = useCardIndex(idx, true);
  const res = useMemo(() => (q.trim().length >= 2 ? searchIndex(index, q, 24) : []), [index, q]);
  const inList = ids || new Set((col?.cards || []).map((c) => c.id));
  const toggle = onToggle || ((r) => toggleInCollection(col.id, { ...r.c, s: r.st?.id }));
  const owned = useApp((s) => s.coll.cards);
  return (
    <section className="list-adder">
      <label className="searchbar"><Icon name="search" size={18} />
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ajouter des cartes : nom, numéro, set" aria-label="Chercher une carte à ajouter à la liste" enterKeyHint="search" />
      </label>
      {!inList.size && !q ? <p className="muted small">{empty || 'Liste vide. Cherche une carte puis touche-la pour l\'ajouter ; retouche pour la retirer.'}</p> : null}
      {res.length ? (
        <ul className="adder-res">
          {res.map((r) => {
            const on = inList.has(r.c.id);
            return (
              <li key={r.c.id}>
                <button className={`adder-row ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => toggle(r, on)}>
                  <CardImg src={cardImage(r.c, 'low', idx)} alt="" label={r.c.localId} className="thumb" />
                  <span className="row-main"><strong>{r.c.name}</strong><small className="muted">{r.st?.name} · {displayNum(r.st?.id, r.c.localId)} · {qtyOf(owned[r.c.id]) ? `✓ ${qtyOf(owned[r.c.id])}` : 'manquante'}</small></span>
                  <span className={`adder-mark ${on ? 'on' : ''}`}>{on ? <><Icon name="check" size={16} /> Dans la liste</> : <><Icon name="plus" size={16} /> Ajouter</>}</span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : q.trim().length >= 2 && index ? <p className="muted small">Aucune carte trouvée.</p> : null}
    </section>
  );
}

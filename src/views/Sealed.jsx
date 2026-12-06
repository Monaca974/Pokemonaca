import { useMemo, useState } from 'react';
import { go } from '../lib/hooks.js';
import { Progress } from '../ui/bits.jsx';
import { useApp, setSealedQty, updateSealed, saveLot, deleteLot, addCustomSealed, removeSealed } from '../lib/store.js';
import { TYPES, GROUPS, lineup, productId, productName, cardmarketSealedUrl } from '../lib/sealed.js';
import { sealedValue } from '../lib/value.js';
import { fmtEur, fmtInt, ago, norm } from '../lib/format.js';
import { Logo, Stepper, Segmented, Sheet, Spinner, ErrorBox } from '../ui/bits.jsx';
import Icon from '../ui/icons.jsx';

const today = () => new Date().toLocaleDateString('fr-CA');

export default function Sealed({ treeState, sub = [] }) {
  const { tree, idx, loading, error, reload } = treeState;
  const sealed = useApp((s) => s.coll.sealed);
  const [level, arg] = sub;
  const tab = level ? 'catalog' : 'mine';
  const setTab = (t) => (t === 'mine' ? go('scelles') : go('scelles', 'catalogue'));
  const [open, setOpen] = useState(null); // meta d'un produit
  const [adding, setAdding] = useState(false);

  const owned = useMemo(() => Object.values(sealed).filter((e) => e.qty > 0 && !e.del), [sealed]);
  const sum = useMemo(() => owned.reduce((a, e) => {
    const r = sealedValue(e);
    a.value += r.value; a.cost += r.cost; a.costed += r.costedValue; a.n += r.qty; if (!r.unit) a.unpriced += 1;
    return a;
  }, { value: 0, cost: 0, costed: 0, n: 0, unpriced: 0 }), [owned]);
  const top = !level || level === 'catalogue';

  return (
    <div className="page sealed">
      <header className="page-head"><h1>Scellés</h1></header>
      {top ? <section className="sealed-sum">
        <div><small>Valeur des scellés</small><strong className="gold">{fmtEur(sum.value)}</strong></div>
        <div><small>Produits</small><strong>{fmtInt(sum.n)}</strong></div>
        <div><small>Payé</small><strong>{sum.cost ? fmtEur(sum.cost) : '—'}</strong></div>
        <div><small>Plus-value</small><strong className={!sum.cost ? '' : sum.costed - sum.cost >= 0 ? 'up' : 'down'}>{sum.cost ? `${sum.costed - sum.cost >= 0 ? '+' : ''}${fmtEur(sum.costed - sum.cost)}` : '—'}</strong></div>
      </section> : null}
      {top && sum.unpriced ? <p className="muted small note">{sum.unpriced} produit{sum.unpriced > 1 ? 's' : ''} sans prix : il sera relevé à la prochaine mise à jour, ou saisis-le dans la fiche.</p> : null}

      <div className="row-between">
        <Segmented value={tab} onChange={setTab} options={[{ value: 'mine', label: 'Mes scellés' }, { value: 'catalog', label: 'Catalogue' }]} />
        <button className="btn ghost small" onClick={() => setAdding(true)}><Icon name="plus" size={16} /> Autre produit</button>
      </div>

      {error ? <ErrorBox error={error} onRetry={reload} /> : null}
      {loading && !tree ? <Spinner label="Chargement du catalogue" /> : null}

      {tab === 'mine' ? <Mine owned={owned} idx={idx} onOpen={setOpen} onCatalog={() => setTab('catalog')} /> : null}
      {tab === 'catalog' && tree ? <Catalog tree={tree} idx={idx} sealed={sealed} onOpen={setOpen} level={level} arg={arg} /> : null}

      {open ? <SealedSheet meta={open} idx={idx} onClose={() => setOpen(null)} /> : null}
      {adding ? <AddProduct tree={tree} onClose={() => setAdding(false)} onAdded={(m) => { setAdding(false); setOpen(m); }} /> : null}
    </div>
  );
}

function Mine({ owned, idx, onOpen, onCatalog }) {
  if (!owned.length) {
    return (
      <section className="empty-home">
        <h2>Aucun scellé pour l'instant</h2>
        <p className="muted">Ouvre le catalogue, choisis le bloc et le set, puis indique la quantité de chaque produit que tu possèdes.</p>
        <div className="row-start"><button className="btn primary" onClick={() => go('scelles', 'catalogue')}><Icon name="box" size={18} /> Ouvrir le catalogue</button></div>
      </section>
    );
  }
  return Object.entries(GROUPS).map(([g, label]) => {
    const items = owned.filter((e) => (TYPES[e.type]?.group || 'petits') === g)
      .sort((a, b) => sealedValue(b).value - sealedValue(a).value);
    if (!items.length) return null;
    return (
      <section key={g} className="sealed-group">
        <h2 className="sec">{label}</h2>
        <ul className="srows">
          {items.map((e) => {
            const r = sealedValue(e);
            const st = idx?.[e.s];
            return (
              <li key={e.id}>
                <button className="srow" onClick={() => onOpen({ id: e.id, s: e.s, type: e.type, n: e.n })}>
                  <span className="slogo">{st ? <Logo src={st.logo} alt={st.name} fallback={<Icon name="box" size={26} />} /> : <Icon name="box" size={26} />}</span>
                  <span className="smain"><strong>{e.n}</strong><small className="muted">{TYPES[e.type]?.label || 'Produit'}{e.price && !e.mp ? ` · prix ${ago(e.pu)}` : e.mp ? ' · prix manuel' : ''}</small></span>
                  <span className="sqty">×{e.qty}</span>
                  <span className="sval"><strong className="gold">{r.unit ? fmtEur(r.value) : '—'}</strong>{r.unit && e.qty > 1 ? <small className="muted">{fmtEur(r.unit)} /u</small> : null}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </section>
    );
  });
}

/** Produits proposés pour un set (modèles standards ; remplacés par le catalogue complet quand il existe). */
function productsForSet(st) {
  return lineup(st).map((type) => ({ id: productId(st.id, type), s: st.id, type, n: productName(type, st.name), short: TYPES[type].label }));
}

function ownedIn(sealed, setIds) {
  let n = 0, v = 0;
  for (const e of Object.values(sealed)) {
    if (!(e.qty > 0) || e.del || !setIds.has(e.s)) continue;
    const r = sealedValue(e); n += r.qty; v += r.value;
  }
  return { n, v };
}

function Catalog({ tree, idx, sealed, onOpen, level, arg }) {
  const blocs = tree.map((s) => ({ ...s, sets: s.sets.filter((st) => !st.parent).map((st) => ({ ...st, serieId: s.id })).filter((st) => productsForSet(st).length) }))
    .filter((s) => s.sets.length);

  if (level === 'set') {
    const st = idx?.[arg];
    if (!st) return <p className="empty">Set introuvable.</p>;
    const products = productsForSet({ ...st });
    return (
      <>
        <header className="set-head">
          <button className="icon-btn" onClick={() => go('scelles', 'bloc', st.serieId)} aria-label="Retour au bloc"><Icon name="back" /></button>
          <div className="set-title">
            <Logo src={st.logo} alt={st.name} className="set-logo" fallback={null} />
            <div><h1>{st.name}</h1><p className="muted">{st.serieName} · produits scellés</p></div>
          </div>
        </header>
        <div className="ptiles">
          {products.map((m) => {
            const e = sealed[m.id];
            const r = e ? sealedValue(e) : null;
            return (
              <div key={m.id} className={`ptile ${e?.qty > 0 ? 'has' : ''}`}>
                <button className="ptile-art" onClick={() => onOpen(m)} aria-label={`Ouvrir ${m.n}`}>
                  {m.img ? <img src={m.img} alt="" loading="lazy" /> : <span className="ptile-ph"><Icon name="box" size={34} /><Logo src={st.logo} alt="" fallback={null} /></span>}
                  {e?.qty > 0 ? <span className="qty">×{e.qty}</span> : null}
                </button>
                <button className="ptile-name" onClick={() => onOpen(m)}>{m.short}</button>
                <div className="ptile-foot">
                  <span className="muted small">{r?.unit ? fmtEur(r.unit) : ''}</span>
                  <Stepper value={e?.qty || 0} onChange={(n) => setSealedQty(m, n)} label={`Quantité ${m.short}`} />
                </div>
              </div>
            );
          })}
        </div>
        <p className="muted small">Un produit manque ? Ajoute-le avec « Autre produit ».</p>
      </>
    );
  }

  if (level === 'bloc') {
    const b = blocs.find((x) => x.id === arg);
    if (!b) return <p className="empty">Bloc introuvable.</p>;
    return (
      <>
        <header className="set-head">
          <button className="icon-btn" onClick={() => go('scelles', 'catalogue')} aria-label="Retour aux blocs"><Icon name="back" /></button>
          <div className="set-title"><div><h1>{b.name}</h1><p className="muted">{b.sets.length} sets · produits scellés</p></div></div>
        </header>
        <div className="sets">
          {[...b.sets].reverse().map((st) => {
            const o = ownedIn(sealed, new Set([st.id]));
            return (
              <button key={st.id} className={`set-card ${o.n ? 'started' : ''}`} onClick={() => go('scelles', 'set', st.id)}>
                <div className="set-card-logo"><Logo src={st.logo} alt={st.name} /></div>
                <div className="set-card-info">
                  <strong>{st.name}</strong>
                  <span className="small"><span className={o.n ? '' : 'muted'}>{o.n ? `${o.n} produit${o.n > 1 ? 's' : ''}` : 'Aucun produit'}</span>{o.n ? <b className="gold">{fmtEur(o.v)}</b> : null}</span>
                </div>
              </button>
            );
          })}
        </div>
      </>
    );
  }

  return (
    <div className="blocs">
      {blocs.map((b) => {
        const o = ownedIn(sealed, new Set(b.sets.map((st) => st.id)));
        return (
          <button key={b.id} className={`bloc ${o.n ? 'started' : ''}`} onClick={() => go('scelles', 'bloc', b.id)}>
            <div className="bloc-logo"><Logo src={b.logo} alt={b.name} /></div>
            <div className="bloc-info">
              <strong>{b.name}</strong>
              <span className="muted small">{b.sets.length} sets</span>
              <span className="small">{o.n ? <>{o.n} produit{o.n > 1 ? 's' : ''} · <b className="gold">{fmtEur(o.v)}</b></> : <span className="muted">Aucun produit</span>}</span>
            </div>
            <Icon name="chevron" size={18} className="muted" />
          </button>
        );
      })}
    </div>
  );
}

function SealedSheet({ meta, idx, onClose }) {
  const e = useApp((s) => s.coll.sealed[meta.id]);
  const item = e || { ...meta, qty: 0, lots: [] };
  const r = sealedValue(item);
  const st = idx?.[item.s];
  const [lot, setLot] = useState(null);
  const [name, setName] = useState(item.n);
  return (
    <Sheet onClose={onClose} title={item.n}>
      <div className="sheet-body">
        <div className="sealed-head">
          <span className="slogo big">{st ? <Logo src={st.logo} alt={st.name} fallback={<Icon name="box" size={26} />} /> : <Icon name="box" size={40} />}</span>
          <div>
            <p className="eyebrow">{TYPES[item.type]?.label}{st ? ` · ${st.name}` : ''}</p>
            {item.custom || e ? (
              <input className="title-input" value={name} onChange={(x) => setName(x.target.value)} onBlur={() => name.trim() && name !== item.n && updateSealed(meta, { n: name.trim() })} aria-label="Nom du produit" />
            ) : <h2>{item.n}</h2>}
          </div>
        </div>

        <div className="vrow panel-row">
          <span><strong>Quantité possédée</strong></span>
          <Stepper value={item.qty || 0} onChange={(n) => setSealedQty(meta, n)} label="Quantité" />
        </div>

        <div className="owned-sum">
          <div><small>Prix unitaire</small><strong>{r.unit ? fmtEur(r.unit) : '—'}</strong>
            <small className="muted">{item.mp ? 'prix manuel' : item.price ? `${item.src || 'Cardmarket'} · ${ago(item.pu)}` : 'pas encore relevé'}</small></div>
          <div><small>Valeur</small><strong className="gold">{fmtEur(r.value)}</strong>
            {r.cost ? <small className={r.value - r.cost >= 0 ? 'up' : 'down'}>{r.value - r.cost >= 0 ? '+' : ''}{fmtEur(r.value - r.cost)} vs achat</small> : null}</div>
        </div>
        <label className="field inline">
          <span>Prix manuel (€ / unité)</span>
          <input type="number" inputMode="decimal" min="0" step="0.01" placeholder="Auto" defaultValue={item.mp ?? ''}
            onBlur={(x) => updateSealed(meta, { mp: +x.target.value > 0 ? +(+x.target.value).toFixed(2) : null })} />
        </label>
        <a className="link-out" href={cardmarketSealedUrl(item.n)} target="_blank" rel="noreferrer">Chercher sur Cardmarket <Icon name="external" size={15} /></a>

        <h3 className="sub">Achats</h3>
        {(item.lots || []).map((l) => (
          <button key={l.id} className="copy" onClick={() => setLot(l)}>
            <span>×{l.qty || 1}</span>
            <span className="muted">{l.bp ? `${fmtEur(l.bp)} payé` : 'prix non renseigné'}{l.bd ? ` le ${new Date(l.bd).toLocaleDateString('fr-FR')}` : ''}{l.note ? ` · ${l.note}` : ''}</span>
            <Icon name="edit" size={16} />
          </button>
        ))}
        {lot ? <LotForm meta={meta} lot={lot} onClose={() => setLot(null)} /> : (
          <button className="btn ghost small" onClick={() => setLot({ qty: 1, bd: today() })}><Icon name="plus" size={16} /> Ajouter un achat</button>
        )}

        <label className="field">
          <span>Note</span>
          <input defaultValue={item.note || ''} placeholder="Emplacement, état de l'emballage…" onBlur={(x) => updateSealed(meta, { note: x.target.value.trim() || undefined })} />
        </label>
        {e && (e.qty > 0 || e.custom) ? (
          <button className="btn danger ghost small" onClick={() => { removeSealed(meta.id); onClose(); }}><Icon name="trash" size={16} /> Retirer de ma collection</button>
        ) : null}
      </div>
    </Sheet>
  );
}

function LotForm({ meta, lot, onClose }) {
  const [l, setL] = useState(lot);
  const up = (k) => (x) => setL({ ...l, [k]: x.target.value });
  return (
    <form className="copy-form" onSubmit={(x) => {
      x.preventDefault();
      saveLot(meta, { id: l.id, qty: Math.max(1, +l.qty || 1), bp: +l.bp > 0 ? +(+l.bp).toFixed(2) : undefined, bd: l.bd || undefined, note: l.note?.trim() || undefined });
      onClose();
    }}>
      <div className="grid3">
        <label className="field"><span>Quantité</span><input type="number" inputMode="numeric" min="1" value={l.qty || 1} onChange={up('qty')} /></label>
        <label className="field"><span>Prix payé total (€)</span><input type="number" inputMode="decimal" min="0" step="0.01" value={l.bp || ''} onChange={up('bp')} /></label>
        <label className="field"><span>Date</span><input type="date" value={l.bd || ''} onChange={up('bd')} /></label>
      </div>
      <label className="field"><span>Note</span><input value={l.note || ''} onChange={up('note')} placeholder="Boutique, précommande…" /></label>
      <div className="row-end">
        {lot.id ? <button type="button" className="btn danger ghost" onClick={() => { deleteLot(meta, lot.id); onClose(); }}><Icon name="trash" size={16} /> Supprimer</button> : null}
        <button type="button" className="btn ghost" onClick={onClose}>Annuler</button>
        <button className="btn primary"><Icon name="check" size={16} /> Enregistrer</button>
      </div>
    </form>
  );
}

function AddProduct({ tree, onClose, onAdded }) {
  const [n, setN] = useState('');
  const [type, setType] = useState('coffret');
  const [s, setS] = useState('');
  const options = (tree || []).map((b) => ({ b, sets: b.sets.filter((st) => !st.parent).slice().reverse() }));
  return (
    <Sheet onClose={onClose} title="Autre produit">
      <form className="sheet-body" onSubmit={(x) => {
        x.preventDefault();
        if (!n.trim()) return;
        const id = addCustomSealed({ n: n.trim(), s: s || null, type });
        onAdded({ id, s: s || null, type, n: n.trim() });
      }}>
        <h2>Ajouter un produit</h2>
        <label className="field"><span>Nom</span><input autoFocus value={n} onChange={(x) => setN(x.target.value)} placeholder="Coffret Collection Poster Évolutions Prismatiques" /></label>
        <label className="field"><span>Type</span>
          <select value={type} onChange={(x) => setType(x.target.value)}>
            {Object.entries(TYPES).map(([k, t]) => <option key={k} value={k}>{t.label}</option>)}
          </select>
        </label>
        <label className="field"><span>Set (facultatif)</span>
          <select value={s} onChange={(x) => setS(x.target.value)}>
            <option value="">Aucun / plusieurs sets</option>
            {options.map(({ b, sets }) => (
              <optgroup key={b.id} label={b.name}>{sets.map((st) => <option key={st.id} value={st.id}>{st.name}</option>)}</optgroup>
            ))}
          </select>
        </label>
        <div className="row-end">
          <button type="button" className="btn ghost" onClick={onClose}>Annuler</button>
          <button className="btn primary" disabled={!n.trim()}><Icon name="plus" size={16} /> Ajouter</button>
        </div>
      </form>
    </Sheet>
  );
}

import { useMemo, useRef, useState } from 'react';
import { go, useAsync, usePref, money } from '../lib/hooks.js';
import { HubHead, OwnedFilter } from './Blocs.jsx';
import {
  useApp, setSealedQty, updateSealed, saveLot, deleteLot, addCustomSealed, removeSealed, snapshotEntry, restoreEntry,
  uploadSealedPhoto, removeSealedPhoto, sealedPhotoUrl,
} from '../lib/store.js';
import { TYPES, GROUPS, cardmarketSealedUrl, getSealedCatalog, productsFor, genericSetId } from '../lib/sealed.js';
import { sealedValue } from '../lib/value.js';
import { fmtEur, fmtInt, ago, norm } from '../lib/format.js';
import { Logo, Stepper, Segmented, Sheet, Spinner, ErrorBox, LabelSection } from '../ui/bits.jsx';
import Icon from '../ui/icons.jsx';
import { toast } from '../lib/toast.js';

const today = () => new Date().toLocaleDateString('fr-CA');
const SHORT = { displays: 'Displays', coffrets: 'ETB & coffrets', petits: 'Petits' };
const useSP = () => useApp((s) => s.sealedPrices);

/** Blocs et sets du catalogue des scellés (avec un set « hors extension » par bloc). */
function useCatalogTree(tree, catalog) {
  return useMemo(() => {
    if (!tree) return [];
    return tree.map((s) => {
      const sets = s.sets.filter((st) => !st.parent).map((st) => ({ ...st, serieId: s.id, serieName: s.name }))
        .filter((st) => productsFor(st, catalog).length);
      const g = catalog?.generic?.[s.id]?.length
        ? [{ id: genericSetId(s.id), name: 'Coffrets et collections hors set', serieId: s.id, serieName: s.name, generic: true, logo: null }]
        : [];
      return { ...s, csets: [...sets, ...g] };
    }).filter((s) => s.csets.length);
  }, [tree, catalog]);
}

/** Photo du produit : la tienne, sinon celle du catalogue (version française), sinon une icône. */
function ProductArt({ m, e, logo, size = 34 }) {
  const url = sealedPhotoUrl(e) || m.img || e?.img || null;
  const [bad, setBad] = useState(null);
  if (url && bad !== url) return <img src={url} alt="" loading="lazy" onError={() => setBad(url)} />;
  return (
    <span className="ptile-ph"><Icon name="box" size={size} />{logo ? <Logo src={logo} alt="" fallback={null} /> : null}<small>{TYPES[m.type]?.label}</small></span>
  );
}

export default function Sealed({ treeState, sub = [] }) {
  const { tree, idx, loading, error, reload } = treeState;
  const sealed = useApp((s) => s.coll.sealed);
  const sp = useSP();
  const cat = useAsync(() => getSealedCatalog(), []);
  const [level, arg] = sub;
  const [open, setOpen] = useState(null);
  const [adding, setAdding] = useState(false);
  const [mineOnly, setMineOnly] = usePref('sealedMine', false);

  const owned = useMemo(() => Object.values(sealed).filter((e) => e.qty > 0 && !e.del), [sealed]);
  const sum = useMemo(() => owned.reduce((a, e) => {
    const r = sealedValue(e, sp.prices[e.p]);
    a.value += r.value; a.cost += r.cost; a.costed += r.costedValue; a.n += r.qty; if (!r.unit) a.unpriced += 1;
    return a;
  }, { value: 0, cost: 0, costed: 0, n: 0, unpriced: 0 }), [owned, sp]);
  const top = !level || level === 'catalogue';

  return (
    <div className="page sealed">
      {top ? <HubHead tab="scelles" meta={<><span>{fmtInt(sum.n)} produit{sum.n > 1 ? 's' : ''}</span><span>{fmtInt(owned.length)} différent{owned.length > 1 ? 's' : ''}</span>{sum.cost ? <span>plus-value {money(sum.costed - sum.cost, true)}</span> : null}</>} cell={money(sum.value)} cellSub="valeur" /> : null}
      {top && owned.length && !sum.cost ? <p className="muted small note">Pour voir la plus-value, touche un produit puis « Ajouter un achat » avec le prix payé.</p> : null}

      {error ? <ErrorBox error={error} onRetry={reload} /> : null}
      {/* le chargement du catalogue passe sous « Mes produits » : rien ne saute quand il se termine */}
      {!(top && owned.length) && ((loading && !tree) || cat.loading) ? <Spinner label="Chargement du catalogue" /> : null}

      {top && owned.length ? (
        <section className="sealed-mine-top">
          <div className="row-between"><h2 className="sec">Mes produits</h2>
            {owned.length > 4 ? <button className="link" onClick={() => go('scelles', 'mes')}>Tout voir ({owned.length} différents) <Icon name="chevron" size={14} /></button> : null}</div>
          <Mine owned={owned} idx={idx} sp={sp} catalog={cat.data} onOpen={setOpen} limit={4} />
        </section>
      ) : null}
      {top && owned.length && ((loading && !tree) || cat.loading) ? <Spinner label="Chargement du catalogue" /> : null}
      {level === 'mes' ? (
        <>
          <header className="page-head sub-head">
            <button className="link-back" onClick={() => go('scelles')}><Icon name="back" size={16} /> Scellés</button>
            <div className="set-title"><div><h1>Mes produits</h1><p className="muted">{fmtInt(sum.n)} produits · <span className="money">{money(sum.value)}</span></p></div></div>
          </header>
          <Mine owned={owned} idx={idx} sp={sp} catalog={cat.data} onOpen={setOpen} />
        </>
      ) : null}

      {level !== 'mes' && tree && !cat.loading ? <Catalog tree={tree} catalog={cat.data} sealed={sealed} sp={sp} onOpen={setOpen} level={top ? null : level} arg={arg} mineOnly={mineOnly}
        onAddCustom={() => setAdding(true)} filterEl={<OwnedFilter value={mineOnly} onChange={setMineOnly} />} /> : null}

      {top && sp.at ? <p className="muted small note">Prix Cardmarket du {new Date(sp.at).toLocaleDateString('fr-FR')} (toutes langues), remplacés par le prix de la version française quand il a été relevé.</p> : null}

      {open ? <SealedSheet meta={open} idx={idx} sp={sp} onClose={() => setOpen(null)} /> : null}
      {adding ? <AddProduct tree={tree} onClose={() => setAdding(false)} onAdded={(m) => { setAdding(false); setOpen(m); }} /> : null}
    </div>
  );
}

/** Photo du catalogue pour chaque produit (par identifiant Cardmarket). */
function useCatalogImages(catalog) {
  return useMemo(() => {
    const m = {};
    for (const list of [...Object.values(catalog?.sets || {}), ...Object.values(catalog?.generic || {})]) for (const x of list) if (x.img && x.p != null) m[x.p] = x.img;
    return m;
  }, [catalog]);
}

function Mine({ owned, idx, sp, catalog, onOpen, limit }) {
  const catImg = useCatalogImages(catalog);
  if (!owned.length) {
    return (
      <section className="empty-home">
        <h2>Aucun scellé pour l'instant</h2>
        <p className="muted">Choisis le bloc puis le set, et indique la quantité de chaque produit que tu possèdes.</p>
        <div className="row-start"><button className="btn primary" onClick={() => go('scelles')}><Icon name="box" size={18} /> Parcourir les blocs</button></div>
      </section>
    );
  }
  const val = (e) => sealedValue(e, sp.prices[e.p]).value;
  const row = (e) => {
    const r = sealedValue(e, sp.prices[e.p]);
    const st = idx?.[e.s];
    const photo = sealedPhotoUrl(e) || e.img || catImg[e.p];
    return (
      <li key={e.id}>
        <button className="srow" onClick={() => onOpen({ id: e.id, p: e.p, s: e.s, type: e.type, n: e.n, img: catImg[e.p] || null })}>
          <span className={`slogo ${photo ? 'prod' : ''}`}>{photo ? <img className="sphoto" src={photo} alt="" loading="lazy" /> : st ? <Logo src={st.logo} alt={st.name} fallback={<Icon name="box" size={26} />} /> : <Icon name="box" size={26} />}</span>
          <span className="smain"><strong>{e.n}</strong><small className="muted">{[(() => { const t = TYPES[e.type]?.label || 'Produit'; return String(e.n || '').toLowerCase().includes(t.toLowerCase()) ? null : t; })(), st?.name && !String(e.n || '').includes(st.name) ? st.name : null, r.src && r.src !== 'Cardmarket' ? r.src : null].filter(Boolean).join(' · ') || '\u00a0'}</small></span>
          <span className="sqty">×{e.qty}</span>
          <span className="sval"><strong className="gold">{r.unit ? fmtEur(r.value) : '—'}{r.unit && r.src === 'Cardmarket' ? <i className="intl-mark" aria-label="toutes langues">TL</i> : null}</strong>{r.unit && e.qty > 1 ? <small className="muted">{fmtEur(r.unit)} /u</small> : null}</span>
        </button>
      </li>
    );
  };
  if (limit) return <ul className="srows">{[...owned].sort((a, b) => val(b) - val(a)).slice(0, limit).map(row)}</ul>;
  return Object.entries(GROUPS).map(([g, label]) => {
    const items = owned.filter((e) => (TYPES[e.type]?.group || 'petits') === g).sort((a, b) => val(b) - val(a));
    if (!items.length) return null;
    return (
      <section key={g} className="sealed-group">
        <h2 className="sec">{label}</h2>
        <ul className="srows">{items.map(row)}</ul>
      </section>
    );
  });
}

function ownedIn(sealed, setIds, sp) {
  let n = 0, v = 0;
  for (const e of Object.values(sealed)) {
    if (!(e.qty > 0) || e.del || !setIds.has(e.s)) continue;
    const r = sealedValue(e, sp.prices[e.p]); n += r.qty; v += r.value;
  }
  return { n, v };
}

function ProductGrid({ products, sealed, sp, logo, onOpen }) {
  return (
    <div className="ptiles">
      {products.map((m) => {
        const e = sealed[m.id];
        const has = e?.qty > 0 && !e.del;
        const r = sealedValue({ ...(e || {}), qty: 1, del: false }, sp.prices[m.p]);
        return (
          <div key={m.id} className={`ptile ${has ? 'has' : ''}`}>
            <button className="ptile-art" onClick={() => onOpen(m)} aria-label={`Ouvrir ${m.short}`}>
              <ProductArt m={m} e={e} logo={m.logo || logo} />
              {has ? <span className="qty">×{e.qty}</span> : null}
            </button>
            <button className="ptile-name" onClick={() => onOpen(m)}>{m.short}{m.setName ? <small className="muted"> · {m.setName}</small> : null}</button>
            <div className="ptile-foot">
              <span className="small ptile-price">{r.unit ? fmtEur(r.unit) : ''}</span>
              <Stepper value={has ? e.qty : 0} onChange={(n) => setSealedQty(m, n)} label={`Quantité ${m.short}`} />
            </div>
          </div>
        );
      })}
    </div>
  );
}

function Catalog({ tree, catalog, sealed, sp, onOpen, level, arg, mineOnly, onAddCustom, filterEl }) {
  const blocs = useCatalogTree(tree, catalog);
  const [q, setQ] = useState('');
  const [type, setType] = useState('all');

  // Recherche dans tout le catalogue
  const results = useMemo(() => {
    const t = norm(q).trim();
    if (t.length < 2) return null;
    const toks = t.split(/\s+/);
    const out = [];
    for (const b of blocs) for (const st of b.csets) {
      for (const m of productsFor(st, catalog)) {
        const hay = norm(`${m.n} ${m.en || ''} ${TYPES[m.type]?.label || ''} ${m.type} ${st.name} ${b.name}`);
        if (toks.every((x) => hay.includes(x))) out.push({ ...m, logo: st.logo, setName: st.generic ? b.name : st.name });
        if (out.length >= 120) return out;
      }
    }
    return out;
  }, [q, blocs, catalog]);

  const search = (
    <div className="searchbar small"><Icon name="search" size={18} />
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Chercher un produit (ETB Dracaufeu, Noctali…)" />
      {q ? <button className="icon-btn" onClick={() => setQ('')} aria-label="Effacer"><Icon name="close" size={18} /></button> : null}
    </div>
  );
  // en haut du catalogue : chercher d'abord, puis le produit hors catalogue
  const addBox = (
    <LabelSection title="Ajouter un produit" meta="Cherche dans le catalogue des produits FR">
      {search}
      <button className="btn ghost small" onClick={onAddCustom}><Icon name="plus" size={16} /> Produit hors catalogue</button>
    </LabelSection>
  );
  if (results) {
    return (
      <>
        {addBox}
        <p className="muted small">{results.length >= 120 ? '120+ résultats, précise ta recherche' : `${results.length} produit${results.length > 1 ? 's' : ''}`}</p>
        <ProductGrid products={results} sealed={sealed} sp={sp} onOpen={onOpen} />
      </>
    );
  }

  if (level === 'set') {
    const b = blocs.find((x) => x.csets.some((st) => st.id === arg));
    const st = b?.csets.find((x) => x.id === arg);
    if (!st) return <p className="empty">Set introuvable.</p>;
    const products = productsFor(st, catalog);
    const groups = [...new Set(products.map((m) => TYPES[m.type]?.group || 'petits'))];
    const shown = type === 'all' ? products : products.filter((m) => (TYPES[m.type]?.group || 'petits') === type);
    return (
      <>
        <header className="page-head sub-head">
          <button className="link-back" onClick={() => go('scelles', 'bloc', st.serieId)}><Icon name="back" size={16} /> {st.serieName}</button>
          <div className="set-title">
            {st.logo ? <Logo src={st.logo} alt={st.name} className="set-logo" fallback={null} /> : null}
            <div><h1>{st.name}</h1><p className="muted">{st.serieName} · {products.length} produits</p></div>
          </div>
        </header>
        {groups.length > 1 ? (
          <Segmented small value={type} onChange={setType} options={[{ value: 'all', label: 'Tous' }, ...Object.keys(GROUPS).filter((g) => groups.includes(g)).map((g) => ({ value: g, label: SHORT[g] }))]} />
        ) : null}
        <ProductGrid products={shown} sealed={sealed} sp={sp} logo={st.logo} onOpen={onOpen} />
        <p className="muted small">Liste issue du catalogue Cardmarket : certains produits n'existent qu'en anglais. Un produit manque ? Ajoute-le avec « Autre produit ».</p>
      </>
    );
  }

  if (level === 'bloc') {
    const b = blocs.find((x) => x.id === arg);
    if (!b) return <p className="empty">Bloc introuvable.</p>;
    return (
      <>
        <header className="page-head sub-head">
          <button className="link-back" onClick={() => go('scelles')}><Icon name="back" size={16} /> Scellés</button>
          <div className="set-title"><div><h1>{b.name}</h1><p className="muted">{b.csets.length} set{b.csets.length > 1 ? 's' : ''} · produits scellés</p></div></div>
        </header>
        <div className="sets">
          {[...b.csets].reverse().map((st) => {
            const o = ownedIn(sealed, new Set([st.id]), sp);
            if (mineOnly && !o.n) return null;
            const count = productsFor(st, catalog).length;
            return (
              <button key={st.id} className={`set-card ${o?.n ? 'started' : ''}`} onClick={() => go('scelles', 'set', st.id)}>
                <div className="set-card-logo">{st.generic ? <Icon name="box" size={34} /> : <Logo src={st.logo} alt={st.name} />}</div>
                <div className="set-card-info">
                  <strong>{st.name}</strong>
                  <span className="small"><span className="muted">{o?.n ? `${o.n} possédé${o.n > 1 ? 's' : ''}` : `${count} produits`}</span>{o?.n ? <b className="gold money">{money(o.v)}</b> : null}</span>
                </div>
              </button>
            );
          })}
        </div>
      </>
    );
  }

  return (
    <>
      {addBox}
      <LabelSection title="Blocs" meta="Par bloc, puis par set" action={filterEl} className="lsec-flush">
      <div className="blocs">
        {blocs.map((b) => {
          const o = ownedIn(sealed, new Set(b.csets.map((st) => st.id)), sp);
          if (mineOnly && !o.n) return null;
          return (
            <button key={b.id} className={`bloc ${o.n ? 'started' : ''}`} onClick={() => go('scelles', 'bloc', b.id)}>
              <div className="bloc-logo"><Logo src={b.logo} alt={b.name} /></div>
              <div className="bloc-info">
                <strong>{b.name}</strong>
                <span className="muted small">{b.csets.length} set{b.csets.length > 1 ? 's' : ''} au catalogue</span>
                <span className="small">{o.n ? <>{o.n} produit{o.n > 1 ? 's' : ''} · <b className="gold money">{money(o.v)}</b></> : <span className="muted">aucun possédé</span>}</span>
              </div>
              <Icon name="chevron" size={18} className="muted" />
            </button>
          );
        })}
      </div>
      </LabelSection>
    </>
  );
}

function SealedSheet({ meta, idx, sp, onClose }) {
  const e = useApp((s) => s.coll.sealed[meta.id]);
  const live = e && !e.del;
  const item = live ? e : { ...meta, qty: 0, lots: [] };
  const r = sealedValue(item, sp.prices[item.p ?? meta.p]);
  const st = idx?.[item.s];
  const [lot, setLot] = useState(null);
  const [name, setName] = useState(item.n);
  const [busy, setBusy] = useState(null);
  const fileRef = useRef(null);
  const photo = sealedPhotoUrl(e);
  const onFile = async (ev) => {
    const f = ev.target.files?.[0];
    ev.target.value = '';
    if (!f) return;
    setBusy('Envoi de la photo…');
    try { await uploadSealedPhoto(meta, f); setBusy(null); } catch (x) { setBusy(x.message); }
  };
  return (
    <Sheet onClose={onClose} title={item.n}>
      <div className="sheet-body">
        <div className="sealed-photo">
          <div className="sealed-photo-art">{photo ? <img src={photo} alt={item.n} /> : <ProductArt m={{ ...item, img: item.img || meta.img }} e={null} logo={st?.logo} size={48} />}</div>
          <div className="row-start">
            <button className="btn ghost small" onClick={() => fileRef.current?.click()}><Icon name="edit" size={16} /> {photo ? 'Changer ma photo' : 'Utiliser ma photo'}</button>
            {photo ? <button className="btn ghost small" onClick={() => removeSealedPhoto(meta)}><Icon name="trash" size={16} /> Retirer</button> : null}
            <input ref={fileRef} type="file" accept="image/*" hidden onChange={onFile} />
          </div>
          {busy ? <p className="muted small">{busy}</p> : null}
        </div>
        <div className="sealed-head">
          <div>
            <p className="eyebrow">{TYPES[item.type]?.label}{st ? ` · ${st.name}` : ''}</p>
            {item.custom || live ? (
              <input className="title-input" value={name} onChange={(x) => setName(x.target.value)} onBlur={() => name.trim() && name !== item.n && updateSealed(meta, { n: name.trim() })} aria-label="Nom du produit" />
            ) : <h2>{item.n}</h2>}
            {meta.en ? <p className="muted small">Nom Cardmarket : {meta.en}</p> : null}
          </div>
        </div>

        <div className="vrow panel-row">
          <span><strong>Quantité possédée</strong></span>
          <Stepper value={item.qty || 0} onChange={(n) => setSealedQty(meta, n)} label="Quantité" />
        </div>

        <div className="owned-sum">
          <div><small>Prix unitaire</small><strong>{r.unit ? fmtEur(r.unit) : '—'}</strong>
            <small className="muted">{r.src === 'Cardmarket' ? `Cardmarket${sp.at ? ` · ${ago(sp.at)}` : ''}` : r.src === 'manuel' ? 'prix manuel' : r.src ? `${r.src} · ${ago(item.pu)}` : 'pas de prix connu'}</small></div>
          <div><small>Valeur</small><strong className="gold">{fmtEur(r.value)}</strong>
            {r.cost ? <small className={r.costedValue - r.cost >= 0 ? 'up' : 'down'}>{r.costedValue - r.cost >= 0 ? '+' : ''}{fmtEur(r.costedValue - r.cost)} vs achat</small> : null}</div>
        </div>
        <label className="field inline">
          <span>Prix manuel (€ / unité)</span>
          <input type="number" inputMode="decimal" min="0" step="0.01" placeholder="Auto" defaultValue={item.mp ?? ''}
            onBlur={(x) => updateSealed(meta, { mp: +x.target.value > 0 ? +(+x.target.value).toFixed(2) : null })} />
        </label>
        <a className="link-out" href={cardmarketSealedUrl(meta.en || item.n)} target="_blank" rel="noreferrer">Voir sur Cardmarket <Icon name="external" size={15} /></a>

        <h3 className="sub">Achats</h3>
        {(item.lots || []).map((l) => (
          <button key={l.id} className="copy" onClick={() => setLot(l)}>
            <span>×{l.qty || 1}</span>
            <span className="muted">{l.bp != null && l.bp !== '' ? `${fmtEur(+l.bp)} payé` : 'prix non renseigné'}{l.bd ? ` le ${new Date(l.bd).toLocaleDateString('fr-FR')}` : ''}{l.note ? ` · ${l.note}` : ''}</span>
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
        {live && (e.qty > 0 || e.custom) ? (
          <button className="btn danger ghost small" onClick={() => { const prev = snapshotEntry('sealed', meta.id); removeSealed(meta.id); onClose(); toast(`${item.n || 'Produit'} retiré de ta collection`, () => restoreEntry('sealed', meta.id, prev)); }}><Icon name="trash" size={16} /> Retirer de ma collection</button>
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
      saveLot(meta, { id: l.id, qty: Math.max(1, +l.qty || 1), bp: l.bp !== '' && l.bp != null && +l.bp >= 0 ? +(+l.bp).toFixed(2) : undefined, bd: l.bd || undefined, note: l.note?.trim() || undefined });
      onClose();
    }}>
      <div className="grid3">
        <label className="field"><span>Quantité</span><input type="number" inputMode="numeric" min="1" value={l.qty || 1} onChange={up('qty')} /></label>
        <label className="field"><span>Prix payé total (€)</span><input type="number" inputMode="decimal" min="0" step="0.01" value={l.bp ?? ''} onChange={up('bp')} /></label>
        <label className="field"><span>Date</span><input type="date" value={l.bd || ''} onChange={up('bd')} /></label>
      </div>
      <label className="field"><span>Note</span><input value={l.note || ''} onChange={up('note')} placeholder="Boutique, précommande…" /></label>
      <div className="row-end">
        {lot.id ? <button type="button" className="btn danger ghost" onClick={() => { const prev = snapshotEntry('sealed', meta.id); deleteLot(meta, lot.id); onClose(); toast('Achat supprimé', () => restoreEntry('sealed', meta.id, prev)); }}><Icon name="trash" size={16} /> Supprimer</button> : null}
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

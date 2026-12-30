// Cartes gradées : chaque exemplaire dans son boîtier (dessiné par l'app, ou ta propre photo du boîtier).
import { useMemo, useRef, useState } from 'react';
import { useApp, settingsOf, uploadSlabPhoto, removeSlabPhoto, slabPhotoUrl } from '../lib/store.js';
import { copyValue, unitPrice, paidOf, gradeInfo } from '../lib/value.js';
import { typeOfKey } from '../lib/variants.js';
import { cardImage } from '../lib/tcgdex.js';
import { fmtEur, fmtInt } from '../lib/format.js';
import { CardImg, Segmented, Sheet, PageSlab } from '../ui/bits.jsx';
import Icon from '../ui/icons.jsx';
import { certUrl } from './CardSheet.jsx';
import { go, money } from '../lib/hooks.js';
import SlabScan from '../ui/SlabScan.jsx';

const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' }) : '');

/** Tous les exemplaires gradés de la collection. */
export function useGraded() {
  const cards = useApp((s) => s.coll.cards);
  const prices = useApp((s) => s.prices);
  const settings = useApp(settingsOf);
  return useMemo(() => {
    const out = [];
    for (const [id, e] of Object.entries(cards)) {
      for (const c of e.c || []) {
        if (!c.gc || !(e.q?.[c.vk] > 0)) continue;
        const type = e.vt?.[c.vk] || typeOfKey(c.vk);
        const raw = e.mp?.[c.vk] ?? unitPrice(prices[id], c.vk, type, settings.priceField);
        out.push({ id, e, c, value: copyValue(c, raw, settings) || 0, manual: !!c.gp, raw, paid: paidOf(c) });
      }
    }
    return out;
  }, [cards, prices, settings]);
}

/** Accès à la page des cartes gradées, avec le nombre et la valeur. */
export function GradedEntry() {
  const g = useGraded();
  return (
    <button className="graded-entry" onClick={() => go('gradees')}>
      <span className="entry-slab" aria-hidden="true"><i /><b>{fmtInt(g.length)}</b></span>
      <span><strong>Cartes gradées</strong><small className="muted">{g.length ? `${fmtInt(g.length)} boîtier${g.length > 1 ? 's' : ''} · ${money(g.reduce((s, r) => s + r.value, 0))}` : 'Aucune pour l\'instant'}</small></span>
      <Icon name="chevron" size={18} />
    </button>
  );
}

const tileOf = (r) => ({ id: r.id, name: r.e.n, localId: r.e.l, image: r.e.img, s: r.e.s });

/** Boîtier gradé : ta photo s'il y en a une, sinon un boîtier dessiné avec l'étiquette remplie. */
export function Slab({ r, idx, big, side = 'f' }) {
  const photo = slabPhotoUrl(r.id, r.c, side);
  if (side === 'b' && !photo) {
    return <figure className={`slab-case is-empty ${big ? 'big' : ''}`}><span>Pas encore de verso</span></figure>;
  }
  const st = idx?.[r.e.s];
  const g = gradeInfo(r.c);
  const yr = st?.releaseDate ? String(st.releaseDate).slice(0, 4) : '';
  if (photo) {
    return <figure className={`slab-case is-photo ${big ? 'big' : ''}`}><img src={photo} alt={`${r.e.n}, ${r.c.gc} ${g.shown}`} /><i className="slab-gloss" aria-hidden="true" /></figure>;
  }
  return (
    <figure className={`slab-case ${big ? 'big' : ''}`} aria-label={`${r.e.n}, ${r.c.gc} ${g.shown} ${g.w}`}>
      <div className={`slab-label ${g.l ? `lbl-${g.l}` : ''}`}>
        <div className="sl-main">
          <span className="sl-set">{[yr, st?.name || r.e.s].filter(Boolean).join(' ')}</span>
          <strong className="sl-name">{r.e.n}</strong>
          <span className="sl-var">{[r.e.vl?.[r.c.vk], `#${r.e.l}`].filter(Boolean).join(' · ')}</span>
        </div>
        <div className="sl-grade">
          <span className="sl-word">{g.w}</span>
          <strong>{g.shown}</strong>
        </div>
        <div className="sl-foot"><b>{r.c.gc}</b>{r.c.gcn ? <span>{r.c.gcn}</span> : null}</div>
      </div>
      <div className="slab-window">
        <CardImg src={cardImage(tileOf(r), big ? 'high' : 'low', idx)} alt="" label={`${r.e.n}\n${r.e.l}`} />
      </div>
      <i className="slab-gloss" aria-hidden="true" />
    </figure>
  );
}

export default function Graded({ idx, openCard }) {
  const all = useGraded();
  const [sort, setSort] = useState('value');
  const [open, setOpen] = useState(null); // exemplaire affiché en grand
  const rows = useMemo(() => [...all].sort((a, b) => (sort === 'grade'
    ? gradeInfo(b.c).n - gradeInfo(a.c).n || b.value - a.value
    : sort === 'grader' ? a.c.gc.localeCompare(b.c.gc) || b.value - a.value
      : b.value - a.value)), [all, sort]);
  const total = all.reduce((s, r) => s + r.value, 0);
  const paid = all.filter((r) => r.paid != null);
  const spent = paid.reduce((s, r) => s + r.paid, 0);
  const byGrader = Object.entries(all.reduce((m, r) => ({ ...m, [r.c.gc]: (m[r.c.gc] || 0) + 1 }), {}));
  const cur = open ? rows.find((r) => `${r.id}:${r.c.id}` === open) : null;

  return (
    <div className="page graded">
      <PageSlab back={{ onClick: () => go('collection'), label: 'Retour à Collection' }} title="Cartes gradées" meta="Boîtiers PSA, PCA, CGC, Beckett…" cell={fmtInt(all.length)} cellSub={all.length > 1 ? 'boîtiers' : 'boîtier'} />

      {!all.length ? (
        <section className="panel empty-graded">
          <p><strong>Aucune carte gradée pour l'instant.</strong></p>
          <p className="muted">Le plus simple : scanne le boîtier. Le scanner reconnaît la carte et lit l'étiquette (PSA, CGC, Beckett, PCA, CCC, Collect Aura…) : société, note et n° de certificat sont remplis pour toi.</p>
          <div className="row-start"><button className="btn primary" onClick={() => go('scanner')}><Icon name="scan" size={18} /> Scanner un boîtier</button></div>
          <p className="muted small">Tu peux aussi ouvrir la fiche d'une carte, toucher la version possédée, puis « Détailler un exemplaire » et choisir « Gradée ».</p>
        </section>
      ) : (
        <>
          <section className="set-sum graded-sum">
            <div className="set-sum-row">
              <p><small>Boîtiers</small><strong>{fmtInt(all.length)}</strong></p>
              <p><small>Valeur</small><strong>{money(total)}</strong></p>
              {paid.length ? <p><small>Payé</small><strong>{money(spent)}</strong></p> : null}
            </div>
            <p className="muted small">{byGrader.map(([g, n]) => `${g} ${n}`).join(', ')}</p>
          </section>
          <div className="toolbar">
            <Segmented small value={sort} onChange={setSort} options={[{ value: 'value', label: 'Valeur' }, { value: 'grade', label: 'Note' }, { value: 'grader', label: 'Société' }]} />
          </div>
          <ul className="slab-grid">
            {rows.map((r) => (
              <li key={`${r.id}-${r.c.id}`}>
                <button className="slab-btn" onClick={() => setOpen(`${r.id}:${r.c.id}`)} aria-label={`${r.e.n}, ${r.c.gc} ${gradeInfo(r.c).shown}, ${fmtEur(r.value)}`}>
                  <Slab r={r} idx={idx} />
                  <span className="slab-val"><strong>{r.value ? fmtEur(r.value) : '—'}</strong><small className="muted">{r.manual ? 'valeur saisie' : 'prix carte brute'}</small></span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      {cur ? <SlabViewer r={cur} idx={idx} onClose={() => setOpen(null)} onCard={() => { setOpen(null); openCard(tileOf(cur), rows.map(tileOf)); }} /> : null}
    </div>
  );
}

/** Boîtier en grand, avec ses détails, la photo à ajouter et le lien de vérification du certificat. */
function SlabViewer({ r, idx, onClose, onCard }) {
  const file = useRef(null);
  const [busy, setBusy] = useState('');
  const [scan, setScan] = useState(null); // { file, side }
  const [side, setSide] = useState('f');
  const url = certUrl(r.c.gc, r.c.gcn);
  const photo = slabPhotoUrl(r.id, r.c, side);
  const pick = (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) setScan({ file: f, side }); };
  const save = async (blob) => {
    const sd = scan.side;
    setScan(null); setBusy('Envoi du scan…');
    try { await uploadSlabPhoto(r.id, r.c.id, blob, true, sd); setBusy(''); setSide(sd); } catch (err) { setBusy(err.message || 'Envoi impossible'); }
  };
  if (scan) return <Sheet onClose={() => setScan(null)} title={scan.side === 'b' ? 'Scanner le verso' : 'Scanner le recto'}><SlabScan file={scan.file} onDone={save} onCancel={() => setScan(null)} /></Sheet>;
  const g = gradeInfo(r.c);
  return (
    <Sheet onClose={onClose} title={r.e.n}>
      <div className="slab-viewer">
        <div className="slab-sides">
          <Segmented small value={side} onChange={setSide} options={[{ value: 'f', label: 'Recto' }, { value: 'b', label: 'Verso' }]} />
        </div>
        <button className="slab-stage" onClick={() => setSide(side === 'f' ? 'b' : 'f')} aria-label={side === 'f' ? 'Retourner le boîtier : voir le verso' : 'Retourner le boîtier : voir le recto'}>
          <div className={`slab-flip ${side === 'b' ? 'is-back' : ''}`}>
            <div className="slab-face front"><Slab r={r} idx={idx} big /></div>
            <div className="slab-face back"><Slab r={r} idx={idx} big side="b" /></div>
          </div>
        </button>
        <dl className="slab-facts">
          <div><dt>Société</dt><dd>{r.c.gc}</dd></div>
          <div><dt>Note</dt><dd>{g.shown} <small className="muted">{g.w}{g.l === 'black' ? ' · Black Label' : g.l === 'gold' ? ' · Gold Label' : ''}</small></dd></div>
          <div><dt>Certificat</dt><dd>{r.c.gcn || '–'}{url ? <> · <a className="link-out" href={url} target="_blank" rel="noreferrer">vérifier <Icon name="external" size={12} /></a></> : null}</dd></div>
          <div><dt>Valeur</dt><dd>{r.value ? fmtEur(r.value) : '—'} <small className="muted">{r.manual ? `saisie${r.c.gd ? ` le ${fmtDate(r.c.gd)}` : ''}` : 'prix de la carte brute'}</small></dd></div>
          {r.paid != null ? <div><dt>Payée</dt><dd>{fmtEur(r.paid)}</dd></div> : null}
        </dl>
        <input ref={file} type="file" accept="image/*" hidden onChange={pick} />
        <div className="slab-actions">
          <button className="btn ghost" onClick={() => file.current?.click()}><Icon name="edit" size={16} /> {photo ? `Changer la photo du ${side === 'b' ? 'verso' : 'recto'}` : `Ajouter ma photo du ${side === 'b' ? 'verso' : 'recto'}`}</button>
          {photo ? <button className="btn ghost" onClick={() => removeSlabPhoto(r.id, r.c.id, side)}><Icon name="trash" size={16} /> Retirer</button> : null}
          <button className="btn primary" onClick={onCard}>Voir la fiche de la carte</button>
        </div>
        {busy ? <p className="muted small">{busy}</p> : <p className="muted small">Touche le boîtier pour le retourner. Ta photo est redressée et mise en lumière comme un scan : lumière du jour, sans flash, fond uni.</p>}
      </div>
    </Sheet>
  );
}

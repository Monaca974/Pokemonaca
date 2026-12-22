// Cartes gradées : chaque exemplaire dans son boîtier (dessiné par l'app, ou ta propre photo du boîtier).
import { useMemo, useRef, useState } from 'react';
import { useApp, settingsOf, uploadSlabPhoto, removeSlabPhoto, slabPhotoUrl } from '../lib/store.js';
import { copyValue, unitPrice, paidOf } from '../lib/value.js';
import { typeOfKey } from '../lib/variants.js';
import { cardImage } from '../lib/tcgdex.js';
import { fmtEur, fmtInt } from '../lib/format.js';
import { CardImg, Segmented, Sheet } from '../ui/bits.jsx';
import Icon from '../ui/icons.jsx';
import { certUrl } from './CardSheet.jsx';
import { go } from '../lib/hooks.js';
import SlabScan from '../ui/SlabScan.jsx';

const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' }) : '');

// Mentions usuelles des notes de gradation
export function gradeWord(n) {
  const g = parseFloat(String(n ?? '').replace(',', '.'));
  if (!(g > 0)) return '';
  if (g >= 9.5) return 'Gem Mint';
  if (g >= 9) return 'Mint';
  if (g >= 8) return 'NM-Mint';
  if (g >= 7) return 'Near Mint';
  if (g >= 6) return 'EX-MT';
  if (g >= 5) return 'Excellent';
  if (g >= 4) return 'VG-EX';
  if (g >= 3) return 'Very Good';
  if (g >= 2) return 'Good';
  return 'Poor';
}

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
      <span><strong>Cartes gradées</strong><small className="muted">{g.length ? `${fmtInt(g.length)} boîtier${g.length > 1 ? 's' : ''} · ${fmtEur(g.reduce((s, r) => s + r.value, 0))}` : 'Aucune pour l\'instant'}</small></span>
      <Icon name="chevron" size={18} />
    </button>
  );
}

const tileOf = (r) => ({ id: r.id, name: r.e.n, localId: r.e.l, image: r.e.img, s: r.e.s });

/** Boîtier gradé : ta photo s'il y en a une, sinon un boîtier dessiné avec l'étiquette remplie. */
export function Slab({ r, idx, big }) {
  const photo = slabPhotoUrl(r.id, r.c);
  const st = idx?.[r.e.s];
  const yr = st?.releaseDate ? String(st.releaseDate).slice(0, 4) : '';
  if (photo) {
    return <figure className={`slab-case is-photo ${big ? 'big' : ''}`}><img src={photo} alt={`${r.e.n}, ${r.c.gc} ${r.c.gn || ''}`} /><i className="slab-gloss" aria-hidden="true" /></figure>;
  }
  return (
    <figure className={`slab-case ${big ? 'big' : ''}`} aria-label={`${r.e.n}, ${r.c.gc} ${r.c.gn || ''}`}>
      <div className="slab-label">
        <div className="sl-main">
          <span className="sl-set">{[yr, st?.name || r.e.s].filter(Boolean).join(' ')}</span>
          <strong className="sl-name">{r.e.n}</strong>
          <span className="sl-var">{[r.e.vl?.[r.c.vk], `#${r.e.l}`].filter(Boolean).join(' · ')}</span>
        </div>
        <div className="sl-grade">
          <span className="sl-word">{gradeWord(r.c.gn)}</span>
          <strong>{r.c.gn || '–'}</strong>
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
    ? (parseFloat(b.c.gn) || 0) - (parseFloat(a.c.gn) || 0) || b.value - a.value
    : sort === 'grader' ? a.c.gc.localeCompare(b.c.gc) || b.value - a.value
      : b.value - a.value)), [all, sort]);
  const total = all.reduce((s, r) => s + r.value, 0);
  const paid = all.filter((r) => r.paid != null);
  const spent = paid.reduce((s, r) => s + r.paid, 0);
  const byGrader = Object.entries(all.reduce((m, r) => ({ ...m, [r.c.gc]: (m[r.c.gc] || 0) + 1 }), {}));
  const cur = open ? rows.find((r) => `${r.id}:${r.c.id}` === open) : null;

  return (
    <div className="page graded">
      <header className="page-head">
        <button className="link-back" onClick={() => go('collection')}><Icon name="back" size={16} /> Ma collection</button>
        <h1>Cartes gradées</h1>
      </header>

      {!all.length ? (
        <section className="panel empty-graded">
          <p><strong>Aucune carte gradée pour l'instant.</strong></p>
          <p className="muted">Ouvre la fiche d'une carte, touche la version possédée dans « Variantes », puis « Détailler un exemplaire » et choisis « Gradée » : société, note, n° de certificat et valeur.</p>
        </section>
      ) : (
        <>
          <section className="set-sum graded-sum">
            <div className="set-sum-row">
              <p><small>Boîtiers</small><strong>{fmtInt(all.length)}</strong></p>
              <p><small>Valeur</small><strong>{fmtEur(total)}</strong></p>
              {paid.length ? <p><small>Payé</small><strong>{fmtEur(spent)}</strong></p> : null}
            </div>
            <p className="muted small">{byGrader.map(([g, n]) => `${g} ${n}`).join(', ')}</p>
          </section>
          <div className="toolbar">
            <Segmented small value={sort} onChange={setSort} options={[{ value: 'value', label: 'Valeur' }, { value: 'grade', label: 'Note' }, { value: 'grader', label: 'Société' }]} />
          </div>
          <ul className="slab-grid">
            {rows.map((r) => (
              <li key={`${r.id}-${r.c.id}`}>
                <button className="slab-btn" onClick={() => setOpen(`${r.id}:${r.c.id}`)} aria-label={`${r.e.n}, ${r.c.gc} ${r.c.gn || ''}, ${fmtEur(r.value)}`}>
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
  const [scanFile, setScanFile] = useState(null);
  const url = certUrl(r.c.gc, r.c.gcn);
  const photo = slabPhotoUrl(r.id, r.c);
  const pick = (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) setScanFile(f); };
  const save = async (blob) => {
    setScanFile(null); setBusy('Envoi du scan…');
    try { await uploadSlabPhoto(r.id, r.c.id, blob, true); setBusy(''); } catch (err) { setBusy(err.message || 'Envoi impossible'); }
  };
  if (scanFile) return <Sheet onClose={() => setScanFile(null)} title="Scanner le boîtier"><SlabScan file={scanFile} onDone={save} onCancel={() => setScanFile(null)} /></Sheet>;
  return (
    <Sheet onClose={onClose} title={r.e.n}>
      <div className="slab-viewer">
        <div className="slab-stage"><Slab r={r} idx={idx} big /></div>
        <dl className="slab-facts">
          <div><dt>Société</dt><dd>{r.c.gc}</dd></div>
          <div><dt>Note</dt><dd>{r.c.gn || '–'} <small className="muted">{gradeWord(r.c.gn)}</small></dd></div>
          <div><dt>Certificat</dt><dd>{r.c.gcn || '–'}{url ? <> · <a className="link-out" href={url} target="_blank" rel="noreferrer">vérifier <Icon name="external" size={12} /></a></> : null}</dd></div>
          <div><dt>Valeur</dt><dd>{r.value ? fmtEur(r.value) : '—'} <small className="muted">{r.manual ? `saisie${r.c.gd ? ` le ${fmtDate(r.c.gd)}` : ''}` : 'prix de la carte brute'}</small></dd></div>
          {r.paid != null ? <div><dt>Payée</dt><dd>{fmtEur(r.paid)}</dd></div> : null}
        </dl>
        <input ref={file} type="file" accept="image/*" hidden onChange={pick} />
        <div className="slab-actions">
          <button className="btn ghost" onClick={() => file.current?.click()}><Icon name="edit" size={16} /> {photo ? 'Changer la photo' : 'Ajouter ma photo du boîtier'}</button>
          {photo ? <button className="btn ghost" onClick={() => removeSlabPhoto(r.id, r.c.id)}><Icon name="trash" size={16} /> Retirer la photo</button> : null}
          <button className="btn primary" onClick={onCard}>Voir la fiche de la carte</button>
        </div>
        {busy ? <p className="muted small">{busy}</p> : <p className="muted small">Ta photo est redressée et mise en lumière comme un scan. Meilleur résultat : lumière du jour, sans flash, boîtier posé sur un fond uni et sombre.</p>}
      </div>
    </Sheet>
  );
}

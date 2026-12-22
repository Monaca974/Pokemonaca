// Page « Cartes gradées » : chaque exemplaire gradé avec sa société, sa note, son certificat et sa valeur.
import { useMemo, useState } from 'react';
import { useApp, settingsOf } from '../lib/store.js';
import { copyValue, unitPrice, paidOf } from '../lib/value.js';
import { typeOfKey } from '../lib/variants.js';
import { cardImage } from '../lib/tcgdex.js';
import { fmtEur, fmtInt } from '../lib/format.js';
import { CardImg, Segmented } from '../ui/bits.jsx';
import Icon from '../ui/icons.jsx';
import { certUrl } from './CardSheet.jsx';
import { go } from '../lib/hooks.js';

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

export default function Graded({ idx, openCard }) {
  const all = useGraded();
  const [sort, setSort] = useState('value');
  const rows = useMemo(() => [...all].sort((a, b) => (sort === 'grade'
    ? (parseFloat(b.c.gn) || 0) - (parseFloat(a.c.gn) || 0) || b.value - a.value
    : sort === 'grader' ? a.c.gc.localeCompare(b.c.gc) || b.value - a.value
      : b.value - a.value)), [all, sort]);
  const total = all.reduce((s, r) => s + r.value, 0);
  const paid = all.filter((r) => r.paid != null);
  const spent = paid.reduce((s, r) => s + r.paid, 0);
  const byGrader = Object.entries(all.reduce((m, r) => ({ ...m, [r.c.gc]: (m[r.c.gc] || 0) + 1 }), {}));
  const tile = (r) => ({ id: r.id, name: r.e.n, localId: r.e.l, image: r.e.img, s: r.e.s });

  return (
    <div className="page graded">
      <header className="page-head">
        <button className="link-back" onClick={() => go('listes')}><Icon name="back" size={16} /> Listes</button>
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
              <p><small>Cartes</small><strong>{fmtInt(all.length)}</strong></p>
              <p><small>Valeur</small><strong>{fmtEur(total)}</strong></p>
              {paid.length ? <p><small>Payé</small><strong>{fmtEur(spent)}</strong></p> : null}
            </div>
            <p className="muted small">{byGrader.map(([g, n]) => `${g} ${n}`).join(', ')}</p>
          </section>
          <div className="toolbar">
            <Segmented small value={sort} onChange={setSort} options={[{ value: 'value', label: 'Valeur' }, { value: 'grade', label: 'Note' }, { value: 'grader', label: 'Société' }]} />
          </div>
          <ul className="graded-list">
            {rows.map((r) => {
              const url = certUrl(r.c.gc, r.c.gcn);
              const st = idx?.[r.e.s];
              return (
                <li key={`${r.id}-${r.c.id}`}>
                  <button className="graded-card" onClick={() => openCard(tile(r), rows.map(tile))} aria-label={`${r.e.n}, ${r.c.gc} ${r.c.gn || ''}`}>
                    <span className="mini-slab"><b>{r.c.gc}</b><strong>{r.c.gn || '–'}</strong></span>
                    <CardImg src={cardImage(tile(r), 'low', idx)} alt="" label={r.e.l} />
                  </button>
                  <div className="graded-info">
                    <strong>{r.e.n} <span className="muted">{r.e.l}</span></strong>
                    <span className="muted small">{st?.name || r.e.s}{r.e.vl?.[r.c.vk] ? `, ${r.e.vl[r.c.vk]}` : ''}</span>
                    {r.c.gcn ? <span className="small">Certificat {r.c.gcn}{url ? <> · <a className="link-out" href={url} target="_blank" rel="noreferrer">vérifier <Icon name="external" size={11} /></a></> : null}</span> : null}
                    <span className="graded-val">
                      <strong>{r.value ? fmtEur(r.value) : '—'}</strong>
                      <small className="muted">{r.manual ? `valeur saisie${r.c.gd ? ` le ${fmtDate(r.c.gd)}` : ''}` : 'prix carte brute'}</small>
                    </span>
                    {r.paid != null ? <span className="muted small">Payée {fmtEur(r.paid)}</span> : null}
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}

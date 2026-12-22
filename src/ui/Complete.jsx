// Set complété à 100 % : étiquette « Complet » sur les sets, et un moment de fête la première fois.
import { useEffect, useMemo, useState } from 'react';
import { useApp } from '../lib/store.js';
import { go } from '../lib/hooks.js';
import { useBySet, totalOf } from '../views/Blocs.jsx';
import { fmtEur, fmtInt } from '../lib/format.js';
import { Logo } from './bits.jsx';

const SEEN = 'pm-complete-seen';
const readSeen = () => { try { const v = localStorage.getItem(SEEN); return v == null ? null : new Set(JSON.parse(v)); } catch { return null; } };
const writeSeen = (s) => { try { localStorage.setItem(SEEN, JSON.stringify([...s])); } catch { /* stockage indisponible */ } };

export const isComplete = (owned, total) => total > 0 && owned >= total;

/** Petite étiquette rouge façon boîtier gradé. */
export function CompleteTag({ small }) {
  return <span className={`complete-tag ${small ? 'sm' : ''}`}>Complet</span>;
}

/** Surveille les sets : quand l'un passe à 100 %, affiche la fête une seule fois par set. */
export function CompletionWatcher({ idx }) {
  const bySet = useBySet(idx);
  const n = useApp((s) => Object.keys(s.coll.cards).length);
  const done = useMemo(() => {
    if (!idx) return [];
    return Object.entries(bySet).filter(([sid, b]) => idx[sid] && isComplete(b.unique, totalOf(idx[sid], idx))).map(([sid]) => sid);
  }, [bySet, idx]);
  const [queue, setQueue] = useState([]);
  useEffect(() => {
    if (!idx || !n) return; // collection pas encore chargée
    const seen = readSeen();
    if (!seen) { writeSeen(new Set(done)); return; } // premier passage : pas de fête rétroactive
    const fresh = done.filter((sid) => !seen.has(sid));
    if (!fresh.length) return;
    for (const sid of fresh) seen.add(sid);
    writeSeen(seen);
    setQueue((q) => [...q, ...fresh]);
  }, [done.join(','), n, idx]);
  const sid = queue[0];
  if (!sid || !idx?.[sid]) return null;
  return <Celebration st={idx[sid]} b={bySet[sid]} total={totalOf(idx[sid], idx)} onClose={() => setQueue((q) => q.slice(1))} />;
}

const BITS = Array.from({ length: 18 }, (_, i) => i);

function Celebration({ st, b, total, onClose }) {
  useEffect(() => {
    const k = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, []);
  return (
    <div className="celebrate" role="dialog" aria-modal="true" aria-label={`${st.name} complété`} onClick={onClose}>
      <div className="celebrate-burst" aria-hidden="true">{BITS.map((i) => <i key={i} style={{ '--a': `${i * 20}deg`, '--d': `${(i % 3) * 60}ms` }} />)}</div>
      <div className="celebrate-slab" onClick={(e) => e.stopPropagation()}>
        <div className="cs-label">
          <span className="cs-name"><strong>{st.name}</strong><small>{st.serieName}</small></span>
          <span className="cs-grade"><strong>100</strong><small>%</small></span>
        </div>
        <div className="cs-body">
          <Logo src={st.logo} alt={st.name} />
          <span className="cs-stamp">Complet</span>
        </div>
        <p className="cs-line">{fmtInt(total)} cartes sur {fmtInt(total)}{b?.value ? <> · <b>{fmtEur(b.value)}</b></> : null}</p>
        <div className="cs-actions">
          <button className="btn ghost" onClick={onClose}>Fermer</button>
          <button className="btn primary" onClick={() => { onClose(); go('set', st.id); }}>Voir le set</button>
        </div>
      </div>
    </div>
  );
}

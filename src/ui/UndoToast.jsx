// Bandeau « Annuler » quelques secondes après un ajout ou un retrait de carte.
import { useEffect } from 'react';
import { useApp, undoLast, clearUndo, undoDelta } from '../lib/store.js';
import Icon from './icons.jsx';
import { useToast, dismissToast } from '../lib/toast.js';

const LIFE = 5000;

export default function UndoToast() {
  const u = useApp((s) => s.undo);
  const t = useToast();
  useApp((s) => s.coll.cards); // le texte suit les quantités du geste en cours
  useEffect(() => {
    if (!u) return;
    const t = setTimeout(clearUndo, LIFE - (Date.now() - u.last));
    return () => clearTimeout(t);
  }, [u]);
  if (t && (!u || t.t > u.last)) {
    return (
      <div className="undo-toast" role="status" aria-live="polite" key={`t${t.t}`}>
        <span>{t.text}</span>
        {t.undo ? <button onClick={() => { t.undo(); dismissToast(); }}><Icon name="undo" size={16} /> Annuler</button> : null}
        <i className="undo-bar" style={{ animationDuration: '6000ms' }} />
      </div>
    );
  }
  if (!u) return null;
  const d = undoDelta(u);
  if (!d) return null;
  // même compte que la Saisie rapide : des exemplaires (et le nombre de cartes différentes s'il diffère)
  const n = Math.abs(d), ex = `${n} exemplaire${n > 1 ? 's' : ''}`;
  const what = u.ids.length === 1 ? u.names[u.ids[0]] : null;
  const text = what ? `${what} : ${d > 0 ? '+' : '−'}${n}` : `${ex} ${d > 0 ? 'ajouté' : 'retiré'}${n > 1 ? 's' : ''}${u.ids.length !== n ? ` (${u.ids.length} cartes)` : ''}`;
  return (
    <div className="undo-toast" role="status" aria-live="polite" key={u.last}>
      <span>{text}</span>
      <button onClick={undoLast}><Icon name="undo" size={16} /> Annuler</button>
      <i className="undo-bar" style={{ animationDuration: `${LIFE}ms` }} />
    </div>
  );
}

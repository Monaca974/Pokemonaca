import { usePref } from '../lib/hooks.js';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Icon from './icons.jsx';
import { englishFallback } from '../lib/tcgdex.js';

const offlineNow = () => typeof navigator !== 'undefined' && navigator.onLine === false;

/** Image de carte avec repli FR -> EN -> petite image -> carte vierge. */
export function CardImg({ src, alt, label, className = '', eager = false, fallback }) {
  const [cur, setCur] = useState(src);
  const [failed, setFailed] = useState(!src);
  const tries = useRef(0);
  useEffect(() => { setCur(src); setFailed(!src); tries.current = 0; }, [src]);
  const retry = () => { if (!src) return; tries.current += 1; setCur(`${src}${src.includes('?') ? '&' : '?'}r=${tries.current}`); setFailed(false); };
  // Échec : un nouvel essai après quelques secondes, puis dès que le réseau revient
  useEffect(() => {
    if (!failed || !src) return undefined;
    const t = tries.current < 1 ? setTimeout(retry, 4000) : null;
    window.addEventListener('online', retry);
    return () => { if (t) clearTimeout(t); window.removeEventListener('online', retry); };
  }, [failed, src]);
  if (failed) {
    return (
      <div className={`cimg blank ${className}`} role="img" aria-label={alt}>
        <span>{label || alt}</span>
        <small className="blank-note">{offlineNow() ? 'image au retour du réseau' : 'image indisponible'}</small>
        {src && !offlineNow() ? <span className="blank-retry" role="button" tabIndex={0} aria-label="Réessayer de charger l'image"
          onClick={(e) => { e.stopPropagation(); retry(); }} onKeyDown={(e) => { if (e.key === 'Enter') { e.stopPropagation(); retry(); } }}>Réessayer</span> : null}
      </div>
    );
  }
  // image de la carte anglaise (pas d'image FR) : repli après erreur, ou source anglaise d'emblée
  const en = !!cur && ((!!src && cur !== src && cur === englishFallback(src)) || /pokemontcg\.io|scrydex\.com|tcgdex\.net\/en\//.test(cur));
  const img = (
    <img className={`cimg ${className}`} src={cur} alt={alt} loading={eager ? 'eager' : 'lazy'} decoding="async"
      onError={() => {
        const en = englishFallback(cur);
        if (en && en !== cur && !/[?&]r=/.test(cur)) setCur(en);
        // image HD introuvable (souvent : hors ligne) : la petite image, déjà gardée, plutôt qu'un cadre vide
        else if (fallback && cur !== fallback) setCur(fallback);
        else setFailed(true);
      }} />
  );
  return en ? <span className="cimg-en">{img}<i className="en-tag" title="Pas d'image française : image de la carte anglaise" aria-label="image de la carte anglaise">EN</i></span> : img;
}

export function Logo({ src, alt, className = '', fallback }) {
  const [ok, setOk] = useState(true);
  const [ext, setExt] = useState('webp');
  if (!src || !ok) return fallback !== undefined ? fallback : <div className={`logo-fallback ${className}`}>{alt}</div>;
  const full = /\.(webp|png|jpe?g|svg)$/i.test(src);
  return <img className={`logo ${className}`} src={full ? src : `${src}.${ext}`} alt={alt} loading="lazy"
    onError={() => (!full && ext === 'webp' ? setExt('png') : setOk(false))} />;
}

export function Progress({ value, max, thin = false }) {
  const pct = max ? Math.min(100, (value / max) * 100) : 0;
  return (
    <div className={`progress ${thin ? 'thin' : ''}`} role="progressbar" aria-valuenow={value} aria-valuemax={max}>
      <div style={{ width: `${pct}%` }} className={pct >= 100 ? 'full' : ''} />
    </div>
  );
}

export function Stepper({ value, onChange, label }) {
  return (
    <div className="stepper" aria-label={label}>
      <button type="button" onClick={() => onChange(value - 1)} disabled={value <= 0} aria-label="Retirer un exemplaire"><Icon name="minus" /></button>
      <span className={value ? 'on' : ''}>{value}</span>
      <button type="button" onClick={() => onChange(value + 1)} aria-label="Ajouter un exemplaire"><Icon name="plus" /></button>
    </div>
  );
}

export function Segmented({ options, value, onChange, small, label }) {
  return (
    <div className={`seg ${small ? 'small' : ''}`} role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={value === o.value}
          className={value === o.value ? 'on' : ''} onClick={() => onChange(o.value)} aria-label={o.title && !o.label ? o.title : undefined} title={o.title || undefined}>
          {o.icon ? <Icon name={o.icon} size={18} /> : null}
          {o.label ? <span>{o.label}</span> : null}
        </button>
      ))}
    </div>
  );
}

/** Panneau qui monte du bas sur mobile, fenêtre centrée sur ordi. */
/**
 * Panneau (fiche). Se ferme avec Échap, en touchant le fond, avec le bouton, ou en le faisant glisser vers le bas
 * depuis le haut du contenu. `head` : en-tête qui reste visible en haut pendant le défilement.
 */
export function Sheet({ onClose, children, title, wide, head }) {
  const ref = useRef(null);
  const drag = useRef(null);
  useEffect(() => {
    const k = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    document.body.classList.add('locked');
    return () => { window.removeEventListener('keydown', k); document.body.classList.remove('locked'); };
  }, [onClose]);
  const start = (e) => {
    const el = ref.current; const t = e.touches[0];
    drag.current = el && el.scrollTop <= 0 ? { y: t.clientY, x: t.clientX, dy: 0, on: false } : null;
  };
  const move = (e) => {
    const d = drag.current; const el = ref.current; if (!d || !el) return;
    const t = e.touches[0]; const dy = t.clientY - d.y, dx = t.clientX - d.x;
    if (!d.on) { if (Math.abs(dx) > Math.abs(dy) || dy < 6) { if (dy < 0 || Math.abs(dx) > 10) drag.current = null; return; } d.on = true; }
    d.dy = Math.max(0, dy);
    el.style.transition = 'none';
    el.style.transform = `translateY(${d.dy}px)`;
  };
  const end = () => {
    const d = drag.current; const el = ref.current; drag.current = null;
    if (!d?.on || !el) return;
    el.style.transition = 'transform .22s ease-out';
    if (d.dy > 110) { el.style.transform = 'translateY(100%)'; setTimeout(onClose, 180); }
    else el.style.transform = '';
  };
  // toujours au-dessus de tout (barres collantes, barre du bas, onglets) : rendue à la racine du document
  return createPortal(
    <div className="sheet-wrap" onClick={onClose}>
      <div ref={ref} className={`sheet ${wide ? 'wide' : ''} ${head ? 'has-head' : ''}`} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label={title}
        onTouchStart={start} onTouchMove={move} onTouchEnd={end} onTouchCancel={end}>
        {head ? <div className="sheet-head">{head}</div> : (
          <>
            <div className="sheet-grip" />
            <button className="sheet-close icon-btn" onClick={onClose} aria-label="Fermer"><Icon name="close" /></button>
          </>
        )}
        {children}
      </div>
    </div>,
    document.body,
  );
}

export function Spinner({ label }) {
  return <div className="spinner"><span />{label ? <em>{label}</em> : null}</div>;
}

/** Message d'erreur lisible : ce qui s'est passé et quoi faire. */
export function errorText(error) {
  const m = String(error?.message || error || '');
  if (/failed to fetch|networkerror|load failed|network request failed/i.test(m)) return 'Pas de connexion : impossible de charger ces données. Réessaie quand le réseau revient.';
  if (/^le serveur|^requête/.test(m)) return `Chargement impossible : ${m}. Réessaie dans un instant.`;
  return m || 'Chargement impossible. Réessaie dans un instant.';
}

export function ErrorBox({ error, onRetry }) {
  return (
    <div className="errorbox" role="alert">
      <p>{errorText(error)}</p>
      {onRetry ? <button className="btn" onClick={onRetry}><Icon name="refresh" size={18} /> Réessayer</button> : null}
    </div>
  );
}

export function VariantPips({ entry }) {
  const types = Object.entries(entry?.q || {}).filter(([, n]) => n > 0).map(([k]) => entry.vt?.[k] || 'normal');
  const uniq = [...new Set(types)];
  if (uniq.length === 1 && uniq[0] === 'normal') return null; // une version normale seule : rien à signaler
  return <span className="pips">{uniq.map((t) => <i key={t} className={`pip ${t}`} />)}</span>;
}

// Bouton œil : masque ou affiche les montants de la collection dans toute l'app
export function EyeToggle({ className = '' }) {
  const [hidden, setHidden] = usePref('hideValue', true);
  return (
    <button className={`eye-btn ${className}`} onClick={() => setHidden(!hidden)} aria-label={hidden ? 'Afficher les montants' : 'Masquer les montants'} title={hidden ? 'Montants masqués : touche pour les afficher' : 'Touche pour masquer les montants'} aria-pressed={hidden}>
      <Icon name={hidden ? 'eye' : 'eyeoff'} size={20} /><small>{hidden ? 'Afficher' : 'Masquer'}</small>
    </button>
  );
}

/** Section façon étiquette de boîtier : bandeau (titre, détail, case de valeur à droite) puis contenu. */
export function LabelSection({ title, meta, cell, cellSub, action, children, className = '', id }) {
  const hid = id || `ls-${String(title).toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
  return (
    <section className={`lsec ${className}`} aria-labelledby={hid}>
      <header className="slab lsec-head">
        <div className="slab-main">
          <h2 className="slab-name" id={hid}>{title}</h2>
          {meta ? <span className="slab-meta">{meta}</span> : null}
        </div>
        {action ? <div className="lsec-act">{action}</div> : null}
        {cell != null ? <div className="slab-grade"><strong>{cell}</strong>{cellSub ? <small>{cellSub}</small> : null}</div> : null}
      </header>
      {children ? <div className="lsec-body">{children}</div> : null}
    </section>
  );
}

/** En-tête de page façon étiquette (Réglages, Listes, Scellés). */
export function PageSlab({ title, meta, cell, cellSub, back, action }) {
  return (
    <header className={`slab page-slab ${action ? 'has-act' : ''}`}>
      {back ? <button className="slab-back" onClick={back.onClick} aria-label={back.label}><Icon name="back" size={20} /></button> : null}
      <div className="slab-main"><h1 className="slab-name">{title}</h1>{meta ? <p className="slab-meta">{meta}</p> : null}</div>
      {action ? <div className="lsec-act">{action}</div> : null}
      {cell != null ? <div className="slab-grade"><strong>{cell}</strong>{cellSub ? <small>{cellSub}</small> : null}</div> : null}
    </header>
  );
}

/** Explication montrée la première fois qu'un repère apparaît (TL, FR estimé, bonus…), puis plus jamais. */
export function FirstTip({ id, after, children }) {
  const [seen, setSeen] = usePref(`tip.${id}`, false);
  const [prevSeen] = usePref(`tip.${after || '_'}`, !after);
  if (seen || !prevSeen) return null; // une seule bulle à la fois
  return (
    <aside className="first-tip" role="note">
      <span>{children}</span>
      <button className="icon-btn small" onClick={() => setSeen(true)} aria-label="J'ai compris, ne plus afficher"><Icon name="close" size={16} /></button>
    </aside>
  );
}

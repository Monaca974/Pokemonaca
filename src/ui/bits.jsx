import { useEffect, useState } from 'react';
import Icon from './icons.jsx';
import { englishFallback } from '../lib/tcgdex.js';

/** Image de carte avec repli FR -> EN -> carte vierge. */
export function CardImg({ src, alt, label, className = '', eager = false }) {
  const [cur, setCur] = useState(src);
  const [failed, setFailed] = useState(!src);
  useEffect(() => { setCur(src); setFailed(!src); }, [src]);
  if (failed) {
    return (
      <div className={`cimg blank ${className}`} role="img" aria-label={alt}>
        <span>{label || alt}</span>
      </div>
    );
  }
  return (
    <img className={`cimg ${className}`} src={cur} alt={alt} loading={eager ? 'eager' : 'lazy'} decoding="async"
      onError={() => { const en = englishFallback(cur); if (en && en !== cur) setCur(en); else setFailed(true); }} />
  );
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

export function Segmented({ options, value, onChange, small }) {
  return (
    <div className={`seg ${small ? 'small' : ''}`} role="tablist">
      {options.map((o) => (
        <button key={o.value} type="button" role="tab" aria-selected={value === o.value}
          className={value === o.value ? 'on' : ''} onClick={() => onChange(o.value)} aria-label={o.title && !o.label ? o.title : undefined} title={o.title || undefined}>
          {o.icon ? <Icon name={o.icon} size={18} /> : null}
          {o.label ? <span>{o.label}</span> : null}
        </button>
      ))}
    </div>
  );
}

/** Panneau qui monte du bas sur mobile, fenêtre centrée sur ordi. */
export function Sheet({ onClose, children, title, wide }) {
  useEffect(() => {
    const k = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    document.body.classList.add('locked');
    return () => { window.removeEventListener('keydown', k); document.body.classList.remove('locked'); };
  }, [onClose]);
  return (
    <div className="sheet-wrap" onClick={onClose}>
      <div className={`sheet ${wide ? 'wide' : ''}`} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label={title}>
        <div className="sheet-grip" />
        <button className="sheet-close icon-btn" onClick={onClose} aria-label="Fermer"><Icon name="close" /></button>
        {children}
      </div>
    </div>
  );
}

export function Spinner({ label }) {
  return <div className="spinner"><span />{label ? <em>{label}</em> : null}</div>;
}

export function ErrorBox({ error, onRetry }) {
  return (
    <div className="errorbox">
      <p>{String(error?.message || error)}</p>
      {onRetry ? <button className="btn" onClick={onRetry}><Icon name="refresh" size={18} /> Réessayer</button> : null}
    </div>
  );
}

export function VariantPips({ entry }) {
  const types = Object.entries(entry?.q || {}).filter(([, n]) => n > 0).map(([k]) => entry.vt?.[k] || 'normal');
  const uniq = [...new Set(types)];
  return <span className="pips">{uniq.map((t) => <i key={t} className={`pip ${t}`} />)}</span>;
}

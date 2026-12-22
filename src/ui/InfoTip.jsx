// Petit « i » qui explique un terme au toucher (les infobulles au survol n'existent pas sur iPhone).
import { useEffect, useRef, useState } from 'react';

export default function InfoTip({ label, children }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => { if (!ref.current?.contains(e.target)) setOpen(false); };
    const key = (e) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', key); };
  }, [open]);
  return (
    <span className="info-tip" ref={ref}>
      <button type="button" className="info-btn" aria-expanded={open} aria-label={`Qu'est-ce que ${label} ?`} onClick={(e) => { e.stopPropagation(); setOpen(!open); }}>i</button>
      {open ? <span className="info-pop" role="note">{children}</span> : null}
    </span>
  );
}

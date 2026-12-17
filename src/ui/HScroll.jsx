import { useEffect, useRef, useState } from 'react';
import Icon from './icons.jsx';

/** Rangée défilante : glisse libre au doigt, flèches à la souris. */
export default function HScroll({ children }) {
  const ref = useRef(null);
  const [edge, setEdge] = useState({ l: true, r: false });
  const upd = () => { const el = ref.current; if (el) setEdge({ l: el.scrollLeft < 8, r: el.scrollLeft + el.clientWidth > el.scrollWidth - 8 }); };
  useEffect(() => { upd(); }, [children]);
  const by = (dir) => ref.current?.scrollBy({ left: dir * ref.current.clientWidth * 0.8, behavior: 'smooth' });
  return (
    <div className="hs-wrap">
      <button className="hs-arrow l" disabled={edge.l} onClick={() => by(-1)} aria-label="Cartes précédentes"><Icon name="back" size={18} /></button>
      <div className="hscroll" ref={ref} onScroll={upd}>{children}</div>
      <button className="hs-arrow r" disabled={edge.r} onClick={() => by(1)} aria-label="Cartes suivantes"><Icon name="chevron" size={18} /></button>
    </div>
  );
}

// Transforme la photo d'un boîtier en « scan » : coins repérés (ajustables), redressement, lumière neutre.
import { useEffect, useRef, useState } from 'react';
import { loadImage, detectQuad, defaultQuad, scanToBlob } from '../lib/scan.js';
import { Spinner } from './bits.jsx';
import Icon from './icons.jsx';

const NAMES = ['haut gauche', 'haut droit', 'bas droit', 'bas gauche'];

export default function SlabScan({ file, onDone, onCancel }) {
  const [src, setSrc] = useState(null); // canvas de travail
  const [quad, setQuad] = useState(null);
  const [auto, setAuto] = useState(true);
  const [step, setStep] = useState('load'); // load | adjust | work | preview
  const [out, setOut] = useState(null); // { blob, url }
  const [err, setErr] = useState('');
  const view = useRef(null);
  const box = useRef(null);
  const drag = useRef(null);

  useEffect(() => {
    let off = false;
    loadImage(file).then((c) => {
      if (off) return;
      const q = detectQuad(c);
      setAuto(!!q); setSrc(c); setQuad(q || defaultQuad(c)); setStep('adjust');
    }).catch(() => setErr("Cette image ne peut pas être lue. Essaie une photo JPEG ou PNG."));
    return () => { off = true; };
  }, [file]);

  // Image et cadre dessinés dans le canvas visible
  useEffect(() => {
    const v = view.current; if (!v || !src) return;
    v.width = src.width; v.height = src.height;
    v.getContext('2d').drawImage(src, 0, 0);
  }, [src, step]);

  useEffect(() => () => { if (out?.url) URL.revokeObjectURL(out.url); }, [out]);

  const toImg = (e) => {
    const r = box.current.getBoundingClientRect();
    return [Math.max(0, Math.min(src.width, ((e.clientX - r.left) / r.width) * src.width)), Math.max(0, Math.min(src.height, ((e.clientY - r.top) / r.height) * src.height))];
  };
  const down = (i) => (e) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); drag.current = i; };
  const move = (e) => { if (drag.current == null) return; const p = toImg(e); setQuad((q) => q.map((pt, j) => (j === drag.current ? p : pt))); };
  const up = () => { drag.current = null; };

  const run = async () => {
    setStep('work');
    await new Promise((r) => setTimeout(r, 30)); // laisse la roue s'afficher avant le calcul
    try {
      const blob = await scanToBlob(src, quad);
      setOut({ blob, url: URL.createObjectURL(blob) }); setStep('preview');
    } catch { setErr('Le traitement a échoué. Réessaie avec une autre photo.'); setStep('adjust'); }
  };

  if (err) return <div className="scan"><p className="error">{err}</p><button className="btn ghost" onClick={onCancel}>Fermer</button></div>;
  if (step === 'load') return <div className="scan"><Spinner label="Analyse de la photo" /></div>;
  if (step === 'work') return <div className="scan"><Spinner label="Redressement et mise en lumière" /></div>;

  if (step === 'preview') {
    return (
      <div className="scan">
        <h3 className="sub">Résultat</h3>
        <div className="scan-result"><figure className="slab-case is-photo big"><img src={out.url} alt="Boîtier scanné" /><i className="slab-gloss" aria-hidden="true" /></figure></div>
        <div className="row-end">
          <button className="btn ghost" onClick={() => setStep('adjust')}><Icon name="back" size={16} /> Ajuster les coins</button>
          <button className="btn primary" onClick={() => onDone(out.blob)}><Icon name="check" size={16} /> Enregistrer</button>
        </div>
      </div>
    );
  }

  const W = src.width, H = src.height;
  const pts = quad.map(([x, y]) => `${(x / W) * 100},${(y / H) * 100}`).join(' ');
  return (
    <div className="scan">
      <h3 className="sub">Cadre le boîtier</h3>
      <p className="muted small">{auto ? 'Coins repérés automatiquement. Fais glisser une poignée si un coin est mal placé.' : 'Coins non trouvés : place les 4 poignées sur les coins du boîtier.'}</p>
      <div className="scan-box" ref={box} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
        <canvas ref={view} className="scan-img" />
        <svg className="scan-frame" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <polygon points={pts} />
        </svg>
        {quad.map(([x, y], i) => (
          <button key={i} type="button" className="scan-handle" style={{ left: `${(x / W) * 100}%`, top: `${(y / H) * 100}%` }}
            onPointerDown={down(i)} aria-label={`Coin ${NAMES[i]}`} />
        ))}
      </div>
      <div className="row-end">
        <button className="btn ghost" onClick={onCancel}>Annuler</button>
        <button className="btn ghost" onClick={() => { const q = detectQuad(src); setAuto(!!q); setQuad(q || defaultQuad(src)); }}><Icon name="refresh" size={16} /> Détecter</button>
        <button className="btn primary" onClick={run}>Scanner</button>
      </div>
    </div>
  );
}

// Scanner de cartes : caméra, reconnaissance en continu, liste à valider avant l'ajout à la collection.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useApp, settingsOf, addQty, saveCopy } from '../lib/store.js';
import { useAsync, go, usePref } from '../lib/hooks.js';
import { getCard, cardImage } from '../lib/tcgdex.js';
import { variantsOf } from '../lib/variants.js';
import { compactPrice, unitPrice, qtyOf, CONDITIONS, GRADERS, GRADE_SCALES } from '../lib/value.js';
import { displayNum } from '../lib/order.js';
import { fmtEur, fmtInt } from '../lib/format.js';
import { useScanList, pushScan, updateScan, removeScan, clearScans, switchScan } from '../lib/scanList.js';
import { createVoter } from '../lib/recog/vote.js';
import { beep, haptic, primeAudio, soundOn, setSoundOn } from '../lib/recog/feedback.js';
import { readSlabLabel } from '../lib/recog/ocr.js';
import { Logo, Segmented, Stepper, CardImg } from '../ui/bits.jsx';
import Icon from '../ui/icons.jsx';

const setOf = (id) => id.slice(0, id.lastIndexOf('-'));
const localOf = (id) => id.slice(id.lastIndexOf('-') + 1);
const CARD_RATIO = 63 / 88;

let worker = null;
function getWorker() {
  worker ||= new Worker(new URL('../lib/recog/worker.js', import.meta.url), { type: 'module' });
  return worker;
}

/** Cadre de visée dans les coordonnées de l'image vidéo (la vidéo remplit l'écran en object-fit: cover). */
function guideInVideo(video, guide) {
  const vr = video.getBoundingClientRect(), gr = guide.getBoundingClientRect();
  const vw = video.videoWidth, vh = video.videoHeight;
  const sc = Math.max(vr.width / vw, vr.height / vh);
  const ox = (vr.width - vw * sc) / 2, oy = (vr.height - vh * sc) / 2;
  return { x: (gr.left - vr.left - ox) / sc, y: (gr.top - vr.top - oy) / sc, w: gr.width / sc, h: gr.height / sc, sc, ox, oy };
}

/** Moteur : caméra → images → worker → votes. */
function useEngine({ videoRef, guideRef, mode, running, onAccept }) {
  const [st, setSt] = useState({ phase: 'loading', got: 0, total: 0, error: null });
  const [live, setLive] = useState({ quad: null, glare: 0, best: null, ms: 0, seen: 0 });
  const voter = useRef(createVoter());
  const busy = useRef(false), seq = useRef(0), stopped = useRef(false), seenSince = useRef(0);
  const canvas = useRef(null), map = useRef(null);
  const modeRef = useRef(mode); modeRef.current = mode;
  const acceptRef = useRef(onAccept); acceptRef.current = onAccept;

  const tick = useCallback(() => {
    if (stopped.current || busy.current) return;
    const v = videoRef.current, g = guideRef.current;
    if (!v || !g || !v.videoWidth || v.readyState < 2) { setTimeout(tick, 120); return; }
    const scale = Math.min(1, 960 / Math.max(v.videoWidth, v.videoHeight));
    const W = Math.round(v.videoWidth * scale), H = Math.round(v.videoHeight * scale);
    const c = (canvas.current ||= document.createElement('canvas'));
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
    const cx = c.getContext('2d', { willReadFrequently: true });
    cx.drawImage(v, 0, 0, W, H);
    const gi = guideInVideo(v, g);
    map.current = { ...gi, scale };
    const guide = { x: gi.x * scale, y: gi.y * scale, w: gi.w * scale, h: gi.h * scale };
    const img = cx.getImageData(0, 0, W, H);
    busy.current = true;
    getWorker().postMessage({ type: 'frame', id: ++seq.current, rgba: img.data.buffer, w: W, h: H, guide, mode: modeRef.current }, [img.data.buffer]);
  }, [videoRef, guideRef]);

  useEffect(() => {
    const w = getWorker();
    const onMsg = (e) => {
      const m = e.data;
      if (m.type === 'progress') setSt((s) => ({ ...s, got: m.got, total: m.total }));
      else if (m.type === 'ready') setSt({ phase: 'ready', n: m.n });
      else if (m.type === 'error') {
        busy.current = false;
        if (!m.id) setSt({ phase: 'error', error: m.message }); else setTimeout(tick, 200);
      } else if (m.type === 'result') {
        busy.current = false;
        window.__scan = { best: m.cands[0], second: m.cands.find((x) => !x.twin), quad: !!m.quad, cover: m.cover, ms: m.ms, glare: m.glare };
        const mp = map.current;
        const quad = m.quad && mp ? m.quad.map(([x, y]) => [x / mp.scale * mp.sc + mp.ox, y / mp.scale * mp.sc + mp.oy]) : null;
        if (m.quad || (m.cands[0]?.s || 0) > 0.85) seenSince.current ||= Date.now(); else seenSince.current = 0;
        setLive({ quad, glare: m.glare, best: m.cands[0] || null, ms: m.ms, seen: seenSince.current ? Date.now() - seenSince.current : 0 });
        const acc = voter.current.push(m);
        if (acc) { seenSince.current = 0; acceptRef.current(acc, m, canvas.current); }
        setTimeout(tick, 30);
      }
    };
    w.addEventListener('message', onMsg);
    w.postMessage({ type: 'init' });
    return () => w.removeEventListener('message', onMsg);
  }, [tick]);

  useEffect(() => {
    stopped.current = !running || st.phase !== 'ready';
    if (!stopped.current) { voter.current.reset(); tick(); }
  }, [running, st.phase, tick]);
  useEffect(() => () => { stopped.current = true; }, []);
  return { st, live };
}

/** Caméra arrière, coupée quand la page est quittée ou masquée. */
function useCamera(videoRef, on) {
  const [cam, setCam] = useState({ state: 'off', torch: false, hasTorch: false, error: null });
  const stream = useRef(null);
  useEffect(() => {
    if (!on) return undefined;
    let dead = false;
    const start = async () => {
      setCam((c) => ({ ...c, state: 'starting' }));
      try {
        const s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1440 } } });
        if (dead) { s.getTracks().forEach((t) => t.stop()); return; }
        stream.current = s;
        const v = videoRef.current; v.srcObject = s; await v.play().catch(() => {});
        const track = s.getVideoTracks()[0];
        const caps = track.getCapabilities?.() || {};
        try { if (caps.focusMode?.includes('continuous')) await track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }); } catch { /* rien */ }
        setCam({ state: 'on', torch: false, hasTorch: !!caps.torch, error: null });
      } catch (e) {
        setCam({ state: 'error', error: e?.name === 'NotAllowedError' ? 'denied' : 'other' });
      }
    };
    const stop = () => { stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null; };
    const vis = () => { if (document.hidden) { stop(); setCam((c) => ({ ...c, state: 'off' })); } else start(); };
    start();
    document.addEventListener('visibilitychange', vis);
    return () => { dead = true; stop(); document.removeEventListener('visibilitychange', vis); };
  }, [on, videoRef]);
  const toggleTorch = async () => {
    const t = stream.current?.getVideoTracks()[0]; if (!t) return;
    try { await t.applyConstraints({ advanced: [{ torch: !cam.torch }] }); setCam((c) => ({ ...c, torch: !c.torch })); } catch { /* non pris en charge */ }
  };
  return { cam, toggleTorch, retry: () => setCam({ state: 'off' }) };
}

export default function Scanner({ idx, openCard }) {
  const videoRef = useRef(null), guideRef = useRef(null);
  const [mode, setMode] = usePref('scanMode', 'card');
  const [sound, setSound] = useState(soundOn);
  const [flash, setFlash] = useState(null);
  const [open, setOpen] = useState(false);
  const items = useScanList();
  const { cam, toggleTorch } = useCamera(videoRef, true);

  const onAccept = useCallback((acc, m, frameCanvas) => {
    // Réimpressions : on privilégie les extensions françaises, puis la meilleure ressemblance
    const fr = acc.group.filter((g) => idx?.[setOf(g.id)]?.lang !== 'en');
    const pool = fr.length ? fr : acc.group;
    const pick = pool[0];
    const alt = pool.slice(1).filter((g) => pick.s - g.s < 0.08);
    const it = pushScan({ id: pick.id, name: pick.name, alt });
    beep(); haptic();
    setFlash({ k: it.k, id: pick.id, name: pick.name, t: Date.now(), alt: alt.length });
    // boîtier gradé : étiquette lue au-dessus de la carte
    if (m?.quad && frameCanvas) {
      readSlabLabel(frameCanvas, m.quad).then((g) => {
        if (!g || (!g.gc && !g.gcn)) return;
        updateScan(it.k, { graded: { gc: g.gc, gk: g.gk, gn: g.gn, gcn: g.gcn }, cond: null });
        setFlash((f) => (f && f.k === it.k ? { ...f, graded: g } : f));
      }).catch(() => {});
    }
  }, [idx]);

  const { st, live } = useEngine({ videoRef, guideRef, mode, running: cam.state === 'on', onAccept });
  useEffect(() => { if (!flash) return undefined; const t = setTimeout(() => setFlash(null), 2600); return () => clearTimeout(t); }, [flash]);

  let hint = 'Place la carte dans le cadre';
  if (st.phase === 'loading') hint = st.total ? `Préparation du scanner… ${Math.round(100 * st.got / st.total)} %` : 'Préparation du scanner…';
  else if (flash) hint = null;
  else if (live.glare > 0.12) hint = 'Reflet sur la carte : incline-la un peu';
  else if (live.seen > 2600) hint = 'Carte pas encore reconnue : rapproche-toi, ou change l\'angle';
  else if (live.quad) hint = 'Ne bouge plus…';

  return (
    <div className={`scanner-page ${open ? 'tray-open' : ''}`}>
      <div className={`scan-view ${flash ? 'got' : ''}`} onClick={primeAudio}>
        <video ref={videoRef} playsInline muted autoPlay />
        <div ref={guideRef} className={`scan-guide ${mode} ${live.quad ? 'seen' : ''} ${flash ? 'ok' : ''}`}>
          <i /><i /><i /><i />
        </div>
        {live.quad && !flash ? (
          <svg className="scan-quad" aria-hidden="true"><polygon points={live.quad.map((p) => p.join(',')).join(' ')} /></svg>
        ) : null}
        <header className="scan-top">
          <Segmented small value={mode} onChange={setMode} options={[{ value: 'card', label: 'Carte' }, { value: 'binder', label: 'Classeur' }]} />
          <span className="scan-tools">
            {cam.hasTorch ? <button className={`scan-btn ${cam.torch ? 'on' : ''}`} onClick={toggleTorch} aria-label="Lampe" aria-pressed={cam.torch}><Icon name="flash" size={20} /></button> : null}
            <button className={`scan-btn ${sound ? 'on' : ''}`} onClick={() => { primeAudio(); setSoundOn(!sound); setSound(!sound); }} aria-label={sound ? 'Couper le son' : 'Activer le son'} aria-pressed={sound}>
              <Icon name={sound ? 'sound' : 'mute'} size={20} />
            </button>
          </span>
        </header>
        {cam.state === 'error' ? (
          <div className="scan-msg">
            <Icon name="scan" size={34} />
            <strong>{cam.error === 'denied' ? 'Accès à la caméra refusé' : 'Caméra indisponible'}</strong>
            <p>{cam.error === 'denied' ? 'Autorise la caméra pour PokeMonaca dans les réglages de l\'iPhone (Safari › Caméra), puis réessaie.' : 'Aucune caméra n\'a pu être ouverte sur cet appareil.'}</p>
            <button className="btn primary" onClick={() => location.reload()}>Réessayer</button>
          </div>
        ) : null}
        {st.phase === 'error' ? <div className="scan-msg"><strong>Le scanner n'a pas pu se préparer</strong><p>Vérifie la connexion pour le premier lancement, puis réessaie.</p><button className="btn primary" onClick={() => location.reload()}>Réessayer</button></div> : null}
        <div className="scan-hint" aria-live="polite">
          {flash ? (
            <span className="scan-got"><Icon name="check" size={16} /> {flash.name} · {idx?.[setOf(flash.id)]?.name || ''}{flash.graded ? ` · ${flash.graded.gc || 'Gradée'} ${flash.graded.gn || ''}` : ''}{flash.alt ? ' · à vérifier' : ''}</span>
          ) : hint ? <span>{hint}</span> : null}
          {live.seen > 2600 && !flash ? <button className="link light" onClick={() => go('recherche')}>Chercher à la main</button> : null}
        </div>
        {mode === 'binder' ? <p className="scan-sub">Une poche à la fois : cadre bien la carte, sans les voisines.</p> : null}
      </div>
      <Tray items={items} idx={idx} openCard={openCard} open={open} setOpen={setOpen} flashKey={flash?.k} />
    </div>
  );
}

function useDetail(id) {
  return useAsync(() => getCard(id), [id]);
}
const defaultVariant = (vs) => vs.find((v) => v.type !== 'reverse') || vs[0];

function Tray({ items, idx, openCard, open, setOpen, flashKey }) {
  const [busy, setBusy] = useState(null);
  const [done, setDone] = useState(null);
  const [bump, setBump] = useState(false);
  useEffect(() => { if (!flashKey) return undefined; setBump(true); const t = setTimeout(() => setBump(false), 400); return () => clearTimeout(t); }, [flashKey]);
  const count = items.reduce((n, x) => n + x.qty, 0);
  const addAll = async () => {
    setBusy({ n: 0, total: items.length }); const ok = []; let cards = 0;
    for (const [i, it] of items.entries()) {
      try {
        const d = await getCard(it.id);
        if (!d) continue;
        const vs = variantsOf(d);
        const v = vs.find((x) => x.key === it.vk) || defaultVariant(vs) || { key: 'normal', label: 'Normale', type: 'normal' };
        addQty(d, v, it.qty);
        const bd = new Date().toLocaleDateString('fr-CA');
        if (it.graded) saveCopy(d, v, { cond: null, gc: it.graded.gc, gk: it.graded.gk, gn: it.graded.gn, gcn: it.graded.gcn || undefined, bp: it.bp !== '' ? +it.bp : undefined, bd });
        else if (it.cond || it.bp !== '') for (let k = 0; k < it.qty; k++) saveCopy(d, v, { cond: it.cond || 'NM', bp: it.bp !== '' ? +(+it.bp).toFixed(2) : undefined, bd: it.bp !== '' ? bd : undefined });
        ok.push(it.k); cards += it.qty;
      } catch { /* la ligne reste dans la liste */ }
      setBusy({ n: i + 1, total: items.length });
    }
    clearScans(ok); setBusy(null);
    setDone(cards ? `${fmtInt(cards)} carte${cards > 1 ? 's' : ''} ajoutée${cards > 1 ? 's' : ''} à ta collection` : 'Rien n\'a pu être ajouté : vérifie la connexion');
    setTimeout(() => setDone(null), 3500);
    if (ok.length === items.length) setOpen(false);
  };
  return (
    <section className={`scan-tray ${open ? 'open' : ''} ${bump ? 'bump' : ''}`}>
      <div className="tray-head">
        <button className="tray-toggle" onClick={() => setOpen(!open)} aria-expanded={open}>
          <span className="tray-grip" aria-hidden="true" />
          <strong>{count ? `${fmtInt(count)} carte${count > 1 ? 's' : ''} à valider` : 'Aucune carte scannée'}</strong>
          <small className="muted">{done || (count ? 'Vérifie les versions, puis ajoute' : 'Les cartes reconnues s\'ajoutent ici')}</small>
        </button>
        {count ? (
          <button className="btn primary small" onClick={addAll} disabled={!!busy}>
            {busy ? `${busy.n}/${busy.total}` : <><Icon name="plus" size={16} /> Ajouter</>}
          </button>
        ) : null}
      </div>
      {open ? (
        <div className="tray-list">
          {items.map((it) => <ScanRow key={it.k} it={it} idx={idx} openCard={openCard} fresh={it.k === flashKey} />)}
          {items.length ? <button className="btn ghost small danger tray-clear" onClick={() => { if (confirm('Vider la liste des cartes scannées ?')) clearScans(); }}><Icon name="trash" size={16} /> Vider la liste</button> : null}
        </div>
      ) : null}
    </section>
  );
}

function ScanRow({ it, idx, openCard, fresh }) {
  const { data: d } = useDetail(it.id);
  const entry = useApp((s) => s.coll.cards[it.id]);
  const pe0 = useApp((s) => s.prices[it.id]);
  const settings = useApp(settingsOf);
  const [more, setMore] = useState(false);
  const vs = useMemo(() => (d ? variantsOf(d) : []), [d]);
  const v = vs.find((x) => x.key === it.vk) || defaultVariant(vs);
  const pe = pe0 || (d ? compactPrice(d, vs) : null);
  const unit = v ? unitPrice(pe, v.key, v.type, settings.priceField) : null;
  const sid = setOf(it.id), st = idx?.[sid];
  const owned = qtyOf(entry);
  const card = d || { id: it.id, name: it.name, localId: localOf(it.id), s: sid };
  return (
    <article className={`scan-row ${fresh ? 'fresh' : ''}`}>
      <button className="scan-thumb" onClick={() => openCard(card, [card])} aria-label={`Ouvrir ${it.name}`}>
        <CardImg src={cardImage(card, 'low', idx)} alt="" label={localOf(it.id)} />
      </button>
      <div className="scan-info">
        <div className="scan-line1">
          <strong>{d?.name || it.name}</strong>
          <button className="icon-btn small" onClick={() => removeScan(it.k)} aria-label="Retirer de la liste"><Icon name="close" size={16} /></button>
        </div>
        <span className="scan-set">
          {st?.logo ? <Logo src={st.logo} alt="" className="scan-setlogo" fallback={null} /> : null}
          <span>{st?.name || sid} · {displayNum(sid, localOf(it.id))}{st?.cardCount?.official ? `/${st.cardCount.official}` : ''}</span>
        </span>
        <span className="scan-meta small">
          <b className="gold">{unit ? fmtEur(unit * it.qty) : '—'}</b>
          <span className={owned ? '' : 'muted'}>{owned ? `Tu en as ${owned}` : 'Nouvelle carte'}</span>
          {it.graded ? <span className="tag">Gradée</span> : null}
        </span>
        {it.alt?.length ? (
          <div className="scan-alt">
            <small>Même illustration, vérifie l'extension :</small>
            <div className="chips">
              {it.alt.map((a) => (
                <button key={a.id} className="chip" onClick={() => switchScan(it.k, a)}>
                  {idx?.[setOf(a.id)]?.name || setOf(a.id)} · {displayNum(setOf(a.id), localOf(a.id))}
                </button>
              ))}
            </div>
          </div>
        ) : null}
        {vs.length > 1 ? (
          <div className="chips scan-vars">
            {vs.map((x) => <button key={x.key} className={`chip ${v?.key === x.key ? 'on' : ''}`} onClick={() => updateScan(it.k, { vk: x.key })}>{x.label}</button>)}
          </div>
        ) : v ? <small className="muted">{v.label}</small> : null}
        <div className="scan-foot">
          <Stepper value={it.qty} onChange={(n) => (n <= 0 ? removeScan(it.k) : updateScan(it.k, { qty: n }))} label="Quantité" />
          <button className={`link ${more ? 'on' : ''}`} onClick={() => setMore(!more)} aria-expanded={more}>
            {it.cond || it.bp !== '' || it.graded ? 'Détails ✓' : 'Prix payé, état…'}
          </button>
        </div>
        {more ? <RowDetails it={it} /> : null}
      </div>
    </article>
  );
}

function RowDetails({ it }) {
  const g = it.graded;
  const scale = g?.gc ? GRADE_SCALES[g.gc] : null;
  return (
    <div className="scan-details">
      <div className="field-row">
        <label className="field"><span>Prix payé (€)</span>
          <input inputMode="decimal" placeholder="Booster" value={it.bp} onChange={(e) => updateScan(it.k, { bp: e.target.value.replace(',', '.').replace(/[^\d.]/g, '') })} />
        </label>
        <button className={`chip ${it.bp === '' ? 'on' : ''}`} onClick={() => updateScan(it.k, { bp: '' })}>Booster</button>
        <button className={`chip ${it.bp === '0' ? 'on' : ''}`} onClick={() => updateScan(it.k, { bp: '0' })}>Gratuite</button>
      </div>
      {!g ? (
        <div className="chips">
          {CONDITIONS.map((c) => <button key={c.k} className={`chip ${it.cond === c.k ? 'on' : ''}`} onClick={() => updateScan(it.k, { cond: it.cond === c.k ? null : c.k })}>{c.label}</button>)}
        </div>
      ) : (
        <div className="field-row">
          <label className="field"><span>Société</span>
            <select value={g.gc || ''} onChange={(e) => updateScan(it.k, { graded: { ...g, gc: e.target.value, gk: null, gn: null } })}>
              <option value="">—</option>{GRADERS.map((x) => <option key={x}>{x}</option>)}
            </select></label>
          <label className="field"><span>Note</span>
            {scale ? (
              <select value={g.gk || ''} onChange={(e) => { const x = scale.find((s) => s.k === e.target.value); updateScan(it.k, { graded: { ...g, gk: x.k, gn: x.k === '10+' ? '10+' : String(x.n) } }); }}>
                <option value="">—</option>{scale.map((x) => <option key={x.k} value={x.k}>{x.k}{x.w ? ` · ${x.w}` : ''}</option>)}
              </select>
            ) : <input value={g.gn || ''} onChange={(e) => updateScan(it.k, { graded: { ...g, gn: e.target.value } })} />}
          </label>
          <label className="field"><span>N° de certificat</span>
            <input inputMode="numeric" value={g.gcn || ''} onChange={(e) => updateScan(it.k, { graded: { ...g, gcn: e.target.value } })} /></label>
        </div>
      )}
      <button className="link" onClick={() => updateScan(it.k, { graded: g ? null : { gc: '', gk: null, gn: null, gcn: '' }, cond: null })}>
        {g ? 'Ce n\'est pas une carte gradée' : 'C\'est une carte gradée'}
      </button>
    </div>
  );
}

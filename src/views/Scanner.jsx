// Scanner de cartes : caméra, reconnaissance en continu, liste à valider avant l'ajout à la collection.
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { useApp, getApp, settingsOf, addQty, saveCopy, snapshotCards, restoreCards, clearUndo, setWish, priceFromDetail, notePrice, bestPrice, ensureFrPrices, frChecked } from '../lib/store.js';
import { useAsync, usePref, go } from '../lib/hooks.js';
import { getCard, cardImage } from '../lib/tcgdex.js';
import { variantsOf } from '../lib/variants.js';
import { compactPrice, unitPrice, priceSource, qtyOf, CONDITIONS, GRADERS, GRADER_LABEL, GRADE_SCALES, gradeInfo } from '../lib/value.js';
import { displayNum } from '../lib/order.js';
import { fmtEur, fmtInt, norm } from '../lib/format.js';
import { useScanList, pushScan, updateScan, removeScan, clearScans, switchScan, restoreScans, replaceScans, findSlab, pushUnknown, setScanCard, dropRecentUnknown } from '../lib/scanList.js';
import { createVoter } from '../lib/recog/vote.js';
import { beep, haptic, primeAudio, soundOn, setSoundOn } from '../lib/recog/feedback.js';
import { readSlabLabel } from '../lib/recog/ocr.js';
import { Logo, Segmented, Stepper, CardImg, Sheet, Spinner, FirstTip } from '../ui/bits.jsx';
import { useCardIndex, searchIndex } from './Search.jsx';
import Icon from '../ui/icons.jsx';

const setOf = (id) => id.slice(0, id.lastIndexOf('-'));
const localOf = (id) => id.slice(id.lastIndexOf('-') + 1);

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
function useEngine({ videoRef, guideRef, mode, running, onAccept, onUnknown, onFrame }) {
  const [st, setSt] = useState({ phase: 'loading', got: 0, total: 0, error: null });
  const [live, setLive] = useState({ quad: null, glare: 0, best: null, ms: 0, seen: 0 });
  const voter = useRef(createVoter());
  const busy = useRef(false), seq = useRef(0), stopped = useRef(false), seenSince = useRef(0), partSince = useRef(0);
  const canvas = useRef(null), map = useRef(null);
  const modeRef = useRef(mode); modeRef.current = mode;
  const acceptRef = useRef(onAccept); acceptRef.current = onAccept;
  const unknownRef = useRef(onUnknown); unknownRef.current = onUnknown;
  const frameRef = useRef(onFrame); frameRef.current = onFrame;
  // carte suivie sans être reconnue : à son départ, une ligne « Carte non reconnue » garde sa photo
  const track = useRef({ since: 0, miss: 0, thumb: null, thumbAt: 0, done: false });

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
    getWorker().postMessage({ type: 'frame', id: ++seq.current, rgba: img.data.buffer, w: W, h: H, guide, mode: modeRef.current === 'binder' ? 'binder' : 'card' }, [img.data.buffer]);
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
        if (!m.quad && (m.cands[0]?.s || 0) > 0.6) partSince.current ||= Date.now(); else partSince.current = 0;
        setLive({ quad, glare: m.glare, best: m.cands[0] || null, ms: m.ms, seen: seenSince.current ? Date.now() - seenSince.current : 0, part: partSince.current ? Date.now() - partSince.current : 0 });
        const acc = voter.current.push(m);
        const tr = track.current;
        if (acc) { seenSince.current = 0; tr.since = 0; tr.done = true; acceptRef.current(acc, m, canvas.current); }
        else if (m.quad || (m.cands[0]?.s || 0) > 0.6) {
          tr.miss = 0;
          if (!tr.since) { tr.since = Date.now(); tr.done = false; }
          const q = m.quad || m.used;
          if (!tr.done && q && Date.now() - tr.thumbAt > 900) { tr.thumb = thumbOf(canvas.current, q); tr.thumbAt = Date.now(); }
          // 6 s devant la caméra sans être reconnue : on le dit sans attendre qu'elle s'en aille
          if (!tr.done && Date.now() - tr.since > 6000 && tr.thumb) { tr.done = true; unknownRef.current?.(tr.thumb, true); }
        } else if (tr.since && ++tr.miss >= 6) {
          if (!tr.done && Date.now() - tr.since > 3200 && tr.thumb) unknownRef.current?.(tr.thumb, false);
          tr.since = 0; tr.done = false; tr.thumb = null;
        }
        if (!acc) frameRef.current?.(m, canvas.current); // relecture d'une étiquette de boîtier
        setTimeout(tick, 30);
      }
    };
    w.addEventListener('message', onMsg);
    w.postMessage({ type: 'init' });
    return () => w.removeEventListener('message', onMsg);
  }, [tick]);

  useEffect(() => {
    stopped.current = !running || st.phase !== 'ready';
    track.current = { since: 0, miss: 0, thumb: null, thumbAt: 0, done: false };
    if (!stopped.current) { voter.current.reset(); tick(); }
  }, [running, st.phase, tick]);
  useEffect(() => () => { stopped.current = true; }, []);
  return { st, live };
}

/** Caméra arrière, coupée quand la page est quittée ou masquée. */
function useCamera(videoRef, on) {
  const [cam, setCam] = useState({ state: 'off', torch: false, hasTorch: false, error: null });
  const [attempt, setAttempt] = useState(0);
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
  }, [on, videoRef, attempt]);
  const toggleTorch = async () => {
    const t = stream.current?.getVideoTracks()[0]; if (!t) return;
    try { await t.applyConstraints({ advanced: [{ torch: !cam.torch }] }); setCam((c) => ({ ...c, torch: !c.torch })); } catch { /* non pris en charge */ }
  };
  return { cam, toggleTorch, retry: () => setAttempt((n) => n + 1) };
}

/** Petite photo de la carte suivie (pour une carte non reconnue). */
function thumbOf(canvas, quad) {
  try {
    const xs = quad.map((p) => p[0]), ys = quad.map((p) => p[1]);
    const x0 = Math.max(0, Math.min(...xs)), y0 = Math.max(0, Math.min(...ys));
    const w = Math.min(canvas.width, Math.max(...xs)) - x0, h = Math.min(canvas.height, Math.max(...ys)) - y0;
    if (w < 20 || h < 20) return null;
    const c = document.createElement('canvas'); c.height = 168; c.width = Math.round(168 * w / h);
    c.getContext('2d').drawImage(canvas, x0, y0, w, h, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.7);
  } catch { return null; }
}

const defaultVariant = (vs) => vs.find((v) => v.type !== 'reverse') || vs[0];

/** Libellé court d'une version (le libellé complet reste en infobulle et dans la fiche). */
export function shortVariant(label) {
  let t = label
    .replace(/Symbole d['’]extension manquant/i, 'sans symbole')
    .replace(/Copyright (\d{2})(\d{2})-(\d{2})(\d{2})/i, '© $2-$4')
    .replace(/1re Édition/i, '1re éd.')
    .replace(/regional championships?/i, 'championnats rég.')
    .replace(/world championships?/i, 'championnats du monde')
    .replace(/ · /g, ' ');
  if (/^Normale (.+)/.test(t)) t = t.replace(/^Normale /, '');
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/** Possession et prix d'une carte pour une version donnée. */
function useCardFacts(id, vk) {
  const { data: d0, error: err } = useAsync(() => (id ? getCard(id) : Promise.resolve(null)), [id]);
  // jamais les infos de la carte d'avant sous le nom de la nouvelle : rien tant que le bon détail n'est pas là
  const d = d0 && d0.id === id ? d0 : null;
  useEffect(() => { if (d) notePrice(d); }, [d]);
  // en ligne : le prix FR de la carte vue est demandé tout de suite, avant le reste de la file
  useEffect(() => { if (d && navigator.onLine !== false) ensureFrPrices([d.id]); }, [d]);
  useApp((s) => s.frJob);
  const entry = useApp((s) => (id ? s.coll.cards[id] : null));
  useApp((s) => (id ? s.live?.[id] : null));
  useApp((s) => (id ? s.prices[id] : null));
  const settings = useApp(settingsOf);
  const vs = useMemo(() => (d ? variantsOf(d) : []), [d]);
  const v = vs.find((x) => x.key === vk) || defaultVariant(vs);
  const ready = useApp((s) => (id ? !!s.live?.[id] || !!s.prices[id] : false));
  const pe = d && ready ? bestPrice(id, d) : null;
  const unit = v ? unitPrice(pe, v.key, v.type, settings.priceField) : null;
  const src0 = v && unit ? priceSource(pe, v.key, v.type, settings.priceField) : null;
  // pas encore de réponse sur le prix FR : on ne présente pas le prix toutes langues comme la réponse
  const src = src0 === 'cm' && d && !frChecked(id) ? 'wait' : src0;
  const ownedV = v ? entry?.q?.[v.key] || 0 : 0;
  // hors ligne, sans le détail de la carte : la collection locale sait quand même si tu l'as
  const offline = !d && !!id && (!!err || (typeof navigator !== 'undefined' && navigator.onLine === false));
  if (offline) {
    // dernier prix vu en ligne (fiche, recherche, set) ou relevé gardé : le plus récent des deux, avec sa date
    const A = getApp(), lv = A.live?.[id], pr = A.prices[id];
    const pe1 = lv && (!pr || (lv.f || 0) > (pr.f || 0)) ? (pr?.fr ? { ...lv, fr: pr.fr } : lv) : pr;
    const k = Object.keys(entry?.q || {}).find((x) => entry.q[x] > 0);
    const u1 = pe1 && k ? unitPrice(pe1, k, entry?.vt?.[k] || 'normal', settings.priceField) : pe1?.b?.t ?? null;
    return { d: null, vs: [], v: null, unit: u1, src: u1 != null ? priceSource(pe1, k || 'normal', entry?.vt?.[k] || 'normal', settings.priceField) : null, seen: u1 != null ? pe1?.fr?.d || pe1?.f || null : null, ownedV: 0, ownedAll: qtyOf(entry), entry, offline: true };
  }
  // hors ligne avec la fiche gardée : le prix est celui de la dernière fois, on dit de quand
  const off = typeof navigator !== 'undefined' && navigator.onLine === false;
  const seen = off && unit != null ? (src === 'fr' ? pe?.fr?.d : Date.parse(d?.pricing?.cardmarket?.updated || '') || null) : null;
  return { d, vs, v, unit, src, seen, ownedV: d ? ownedV : 0, ownedAll: d ? qtyOf(entry) : 0, entry };
}
const SRC_TAG = { fr: 'FR', 'fr~': 'FR estimé', cm: 'TL', wait: '· prix FR en cours…' };
const SRC_TITLE = { fr: 'Prix des cartes françaises', 'fr~': 'Prix français ajusté pour cette version', cm: 'Prix toutes langues (Cardmarket)' };

/** Statut de possession d'une version : nouveauté mise en avant, déjà possédée en neutre. */
function statusOf(f, graded) {
  if (f.offline) return f.ownedAll ? { text: `Déjà ✓${f.ownedAll}`, fresh: false } : { text: 'Nouvelle', fresh: true };
  if (!f.d) return null;
  if (graded) return { text: 'Nouveau boîtier', fresh: true };
  if (f.ownedV) return { text: `Déjà ✓${f.ownedV}`, fresh: false };
  if (f.ownedAll) return { text: 'Nouvelle version', fresh: true };
  return { text: 'Nouvelle', fresh: true };
}

export default function Scanner({ idx, openCard }) {
  const videoRef = useRef(null), guideRef = useRef(null);
  const [mode, setMode] = usePref('scanMode', 'card');
  const modeRef = useRef(mode); modeRef.current = mode;
  useEffect(() => { document.body.classList.toggle('scan-check', mode === 'check'); return () => document.body.classList.remove('scan-check'); }, [mode]);
  const pendingUnknown = useRef(null);
  const stillUnknown = useRef(null);
  const [subOn, setSubOn] = useState(true); // rappel du mode, le temps de le lire
  useEffect(() => { setSubOn(true); const t = setTimeout(() => setSubOn(false), 3500); return () => clearTimeout(t); }, [mode]);
  const [sound, setSound] = useState(soundOn);
  const [flash, setFlash] = useState(null);
  const [last, setLast] = useState(null);     // dernier résultat, épinglé jusqu'à la carte suivante
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState(null); // null | { k?: ligne à remplacer }
  const [toast, setToast] = useState(null);   // { text, undo? }
  const items = useScanList();
  const { cam, toggleTorch, retry } = useCamera(videoRef, true);
  const labelJob = useRef(null);              // relecture de l'étiquette sur les images suivantes

  const say = useCallback((text, undo) => setToast({ text, undo, t: Date.now() }), []);
  useEffect(() => { if (!toast) return undefined; const t = setTimeout(() => setToast(null), toast.undo ? 6000 : 3500); return () => clearTimeout(t); }, [toast]);

  // Étiquette de boîtier : résultat d'une lecture (sur l'image de la reconnaissance ou une suivante)
  const onLabel = useCallback((job, g) => {
    if (!g) return false;
    if (g.maybe) { job.seen = true; return false; }
    if (!g.gc && !g.gcn) return false;
    const twin = findSlab(g.gc, g.gcn, job.k);
    if (twin) { // le même boîtier, déjà scanné
      if (job.merged) updateScan(job.k, { qty: Math.max(1, job.qty - 1) }); else removeScan(job.k);
      setFlash((f) => (f && f.id === job.id ? { ...f, dup: true } : f));
      setLast((l) => (l && l.id === job.id ? { ...l, graded: g } : l));
      return true;
    }
    const graded = { gc: g.gc, gk: g.gk, gn: g.gn, gcn: g.gcn };
    if (job.merged) { // l'exemplaire ajouté à une ligne de cartes nues est en fait un boîtier : ligne à part
      updateScan(job.k, { qty: Math.max(1, job.qty - 1) });
      pushScan({ id: job.id, name: job.name, graded });
    } else updateScan(job.k, { graded, cond: null, maybeGraded: false });
    setFlash((f) => (f && f.id === job.id ? { ...f, graded: g, maybe: false } : f));
    setLast((l) => (l && l.id === job.id ? { ...l, graded: g } : l));
    return true;
  }, []);
  const finishLabel = useCallback((job) => {
    if (job.seen) { // une étiquette est visible mais illisible
      updateScan(job.k, { maybeGraded: true });
      setFlash((f) => (f && f.id === job.id ? { ...f, maybe: true } : f));
    }
    labelJob.current = null;
  }, []);

  const onAccept = useCallback((acc, m, frameCanvas) => {
    // Réimpressions : on privilégie les extensions françaises, puis la meilleure ressemblance
    const fr = acc.group.filter((g) => idx?.[setOf(g.id)]?.lang !== 'en');
    const pool = fr.length ? fr : acc.group;
    const pick = pool[0];
    const alt = pool.slice(1).filter((g) => pick.s - g.s < 0.08);
    clearTimeout(pendingUnknown.current); pendingUnknown.current = null;
    // la carte « non reconnue » encore devant la caméra il y a un instant, c'était elle
    if (stillUnknown.current && Date.now() - stillUnknown.current.at < 12000) removeScan(stillUnknown.current.k);
    stillUnknown.current = null;
    // Vérifier : réponse à « je l'ai ? », rien n'entre dans la liste
    if (modeRef.current === 'check') {
      beep(); haptic();
      const q0 = m?.quad || m?.used;
      const info = { id: pick.id, name: pick.name, alt: alt.length, check: true, t: Date.now(), lp: !!(q0 && frameCanvas) };
      setFlash(info); setLast(info);
      if (info.lp) {
        // tant que l'étiquette n'est pas lue, pas de réponse (un boîtier n'est pas la carte brute) ; 1,5 s au plus
        const done = (patch) => { setFlash((f) => (f && f.t === info.t ? { ...f, lp: false, ...patch } : f)); setLast((l) => (l && l.t === info.t ? { ...l, lp: false, ...patch } : l)); };
        // au-delà, on répond pour la carte en le disant, et la réponse se met à jour si la note arrive ensuite
        const to = setTimeout(() => done({ late: true }), 1500);
        readSlabLabel(frameCanvas, q0).then((g) => { clearTimeout(to); done(g?.gc ? { graded: g, late: false } : g?.maybe ? { unreadable: true, late: false } : { late: false }); }).catch(() => { clearTimeout(to); done({ late: false }); });
      }
      return;
    }
    // même carte revenue tout de suite : on ne compte pas un 2e exemplaire sans le demander
    if (acc.again) {
      setFlash({ id: pick.id, name: pick.name, again: true, t: Date.now() });
      return;
    }
    const { item: it, merged } = pushScan({ id: pick.id, name: pick.name, alt });
    beep(); haptic();
    const info = { k: it.k, id: pick.id, name: pick.name, alt: alt.length, qty: it.qty, merged, t: Date.now() };
    setFlash(info); setLast(info);
    // boîtier gradé : étiquette lue au-dessus de la carte, sur cette image puis jusqu'à 2 suivantes
    // (contour détecté, ou à défaut celui qui a servi à reconnaître la carte : à travers le plastique, souvent le cadre)
    const q = m?.quad || m?.used;
    if (q && frameCanvas && modeRef.current !== 'binder') { // pas de boîtier dans une poche de classeur
      const job = { k: it.k, id: pick.id, name: pick.name, merged, qty: it.qty, tries: 1, busy: true, seen: false };
      labelJob.current = job;
      readSlabLabel(frameCanvas, q).then((g) => {
        job.busy = false;
        if (onLabel(job, g)) labelJob.current = null;
      }).catch(() => { job.busy = false; });
    }
  }, [idx, onLabel]);
  const onFrame = useCallback((m, frameCanvas) => {
    const job = labelJob.current;
    if (!job || job.busy) return;
    const q = m.quad || m.used;
    if (job.tries >= 3 || !q) { finishLabel(job); return; }
    job.tries++; job.busy = true;
    readSlabLabel(frameCanvas, q).then((g) => {
      job.busy = false;
      if (onLabel(job, g)) labelJob.current = null;
      else if (job.tries >= 3) finishLabel(job);
    }).catch(() => { job.busy = false; });
  }, [onLabel, finishLabel]);
  // carte non reconnue : dite seulement si rien n'est reconnu dans la seconde et demie qui suit
  // (en passant d'une carte à l'autre, le suivi croit parfois perdre une carte qui est en fait reconnue juste après)
  const onUnknown = useCallback((thumb, stillThere) => {
    const go = () => {
      pendingUnknown.current = null;
      if (modeRef.current === 'check') { if (stillThere) setFlash({ unknown: true, t: Date.now() }); return; }
      const u = pushUnknown(thumb);
      stillUnknown.current = stillThere ? { k: u.k, at: Date.now() } : null;
      if (stillThere) setFlash({ unknown: true, listed: true, t: Date.now() });
    };
    clearTimeout(pendingUnknown.current);
    pendingUnknown.current = setTimeout(go, stillThere ? 400 : 1500);
  }, []);
  // « +1 exemplaire » demandé sur le message, quand la même carte est revenue tout de suite
  const addAgain = useCallback((fl) => {
    const { item: it } = pushScan({ id: fl.id, name: fl.name });
    beep(); haptic();
    const info = { k: it.k, id: fl.id, name: fl.name, qty: it.qty, merged: it.qty > 1, t: Date.now() };
    setFlash(info); setLast(info);
  }, []);

  // pas de scan pendant que la liste ou la recherche est ouverte : la liste ne bouge pas sous le doigt
  const paused = open || !!search;
  const { st, live } = useEngine({ videoRef, guideRef, mode, running: cam.state === 'on' && !paused, onAccept, onUnknown, onFrame });

  // le message de reconnaissance disparaît dès que la carte quitte le cadre (le résultat reste épinglé dans la liste)
  const gone = useRef(0);
  useEffect(() => {
    if (!flash) return;
    // le message ne vaut que pour la carte qui est devant la caméra : dès qu'elle n'y est plus (ou qu'une autre arrive), il s'efface
    if (flash.again || flash.unknown) return; // message avec un bouton : il reste le temps d'y toucher
    const still = live.best && live.best.id === flash.id && live.best.s > 0.9;
    const empty = !live.quad && (live.best?.s || 0) < 0.6; // plus rien dans le cadre : on efface tout de suite
    if (empty) setFlash(null);
    else if (!still) { if (++gone.current >= 3) setFlash(null); } else gone.current = 0;
  }, [live, flash]);
  useEffect(() => { if (!flash) return undefined; gone.current = 0; const t = setTimeout(() => setFlash(null), flash.again || flash.unknown || flash.check ? 4500 : 2600); return () => clearTimeout(t); }, [flash?.t]);

  const close = () => { if (history.length > 1) history.back(); else go('accueil'); };
  // hauteur de la liste du bas : le message de reconnaissance se place toujours au-dessus
  const pageRef = useRef(null);
  useEffect(() => {
    const pg = pageRef.current; if (!pg) return undefined;
    // … et le message lui-même (plus haut quand il porte un bouton) : jamais caché derrière la liste
    const measure = () => {
      const t = pg.querySelector('.scan-tray'); if (t) pg.style.setProperty('--tray-h', `${t.offsetHeight}px`);
      const h = pg.querySelector('.scan-hint'); pg.style.setProperty('--hint-h', `${h ? h.offsetHeight : 60}px`);
    };
    const ro = new ResizeObserver(measure);
    const watch = () => { ro.disconnect(); for (const n of pg.querySelectorAll('.scan-tray, .scan-hint')) ro.observe(n); measure(); };
    watch();
    const mo = new MutationObserver(watch);
    mo.observe(pg, { childList: true, subtree: true });
    return () => { ro.disconnect(); mo.disconnect(); };
  }, []);
  // choix du mode, à portée du pouce (au-dessus de la liste)
  const modes = (
    <div className="scan-modes">
      <Segmented value={mode} onChange={(m) => { setMode(m); setFlash(null); }} label="Mode de scan" options={[
        { value: 'card', label: 'Ajouter', title: 'Les cartes reconnues vont dans la liste à valider' },
        { value: 'binder', label: 'Classeur', title: 'Une poche de classeur à la fois' },
        { value: 'check', label: 'Vérifier', title: 'Je l\'ai ? Combien ? Rien n\'est ajouté' },
      ]} />
    </div>
  );
  const camErr = cam.state === 'error' || st.phase === 'error';
  let hint = 'Place la carte dans le cadre';
  if (st.phase === 'loading') hint = st.total ? `Téléchargement des empreintes ${Math.round(100 * st.got / st.total)} %` : 'Préparation du scanner…';
  else if (flash) hint = null;
  else if (live.glare > 0.12) hint = 'Reflet sur la carte : incline-la un peu';
  else if (!live.quad && ((live.best?.s || 0) > 0.8 && live.seen > 1200 || live.part > 1500)) hint = 'Recule un peu : la carte dépasse du cadre';
  else if (live.seen > 2600) hint = 'Carte pas encore reconnue : rapproche-toi, ou change l\'angle';
  else if (live.quad) hint = 'Ne bouge plus…';
  const shownHint = useSteady(hint, 1200, 'Place la carte dans le cadre');

  return (
    <div ref={pageRef} className={`scanner-page ${open ? 'tray-open' : ''}`}>
      <div className={`scan-view ${flash ? 'got' : ''} ${paused ? 'paused' : ''}`} onClick={primeAudio}>
        <video ref={videoRef} playsInline muted autoPlay />
        {!camErr ? (
          <div ref={guideRef} className={`scan-guide ${mode} ${live.quad && !paused ? 'seen' : ''} ${flash ? 'ok' : ''}`}>
            <i /><i /><i /><i />
          </div>
        ) : null}
        {live.quad && !flash && !paused && !camErr ? (
          <svg className="scan-quad" aria-hidden="true"><polygon points={live.quad.map((p) => p.join(',')).join(' ')} /></svg>
        ) : null}
        <header className="scan-top">
          <button className="scan-btn" onClick={close} aria-label="Fermer le scanner"><Icon name="close" size={22} /></button>
          <span className="scan-tools">
            {cam.hasTorch ? <button className={`scan-btn ${cam.torch ? 'on' : ''}`} onClick={toggleTorch} aria-label="Lampe" aria-pressed={cam.torch}><Icon name="flash" size={20} /></button> : null}
            <button className={`scan-btn ${sound ? 'on' : ''}`} onClick={() => { primeAudio(); setSoundOn(!sound); setSound(!sound); }} aria-label={sound ? 'Couper le son' : 'Activer le son'} aria-pressed={sound}>
              <Icon name={sound ? 'sound' : 'mute'} size={20} />
            </button>
          </span>
        </header>
        {!camErr && subOn ? <p className="scan-sub"><span>{mode === 'binder' ? 'Classeur : une poche à la fois, sans les voisines' : mode === 'check' ? 'Vérifier : je l\'ai ? combien ? Rien n\'est ajouté' : 'Ajouter : les cartes reconnues vont dans la liste à valider'}</span></p> : null}
        {cam.state === 'error' ? (
          <div className="scan-msg">
            <Icon name="scan" size={34} />
            <strong>{cam.error === 'denied' ? 'Accès à la caméra refusé' : 'Caméra indisponible'}</strong>
            <p>{cam.error === 'denied' ? 'Autorise la caméra pour PokeMonaca dans les réglages de l\'iPhone (Safari › Caméra), puis réessaie.' : 'La caméra est peut-être utilisée par une autre app. Ferme-la, puis réessaie.'}</p>
            <div className="row-start">
              <button className="btn primary" onClick={retry}>Réessayer</button>
              <button className="btn ghost light" onClick={() => setSearch({})}><Icon name="search" size={16} /> Chercher à la main</button>
            </div>
          </div>
        ) : null}
        {st.phase === 'error' && cam.state !== 'error' ? (
          <div className="scan-msg"><strong>Le scanner n'a pas pu se préparer</strong><p>Le premier lancement télécharge les empreintes des cartes (10 Mo). Vérifie la connexion, puis réessaie.</p>
            <div className="row-start"><button className="btn primary" onClick={() => location.reload()}>Réessayer</button>
              <button className="btn ghost light" onClick={() => setSearch({})}><Icon name="search" size={16} /> Chercher à la main</button></div></div>
        ) : null}
        {!camErr ? (
          <div className="scan-hint" aria-live="polite">
            {paused && !flash ? <span>Scan en pause</span> : flash ? <FlashPill flash={flash} idx={idx} onAgain={() => addAgain(flash)} onSearch={() => setSearch({})} onOpen={openCard} /> : shownHint ? <span>{shownHint}</span> : null}
            {st.phase === 'loading' ? <small className="scan-note">Une seule fois : ensuite le scanner marche hors ligne. Wi-Fi conseillé.</small> : null}
          </div>
        ) : null}
      </div>
      {mode === 'check'
        ? <CheckPanel modes={modes} last={last?.check ? last : null} stale={!flash || flash.id !== last?.id} reading={!!live.quad && (!flash || flash.id !== last?.id)} idx={idx} openCard={openCard} onSearch={() => setSearch({ check: true })}
          onAdd={(l) => { pushScan({ id: l.id, name: l.name }); say(`${l.name} mise dans la liste à valider`); }} />
        : <Tray modes={modes} items={items} idx={idx} openCard={openCard} open={open} setOpen={setOpen} flashKey={flash?.t} say={say} last={last?.check ? null : last}
          onSearch={(k) => setSearch({ k })} />}
      {toast ? (
        <div className="scan-toast" role="status" aria-live="polite" key={toast.t}>
          <span>{toast.text}</span>
          {toast.undo ? <button onClick={() => { toast.undo(); setToast(null); }}><Icon name="back" size={16} /> Annuler</button> : null}
        </div>
      ) : null}
      {search ? (
        <SearchSheet idx={idx} replacing={search.k} onClose={() => setSearch(null)}
          check={!!search.check}
          onPick={(c) => {
            if (search.check) { setSearch(null); openCard(c, [c]); return; }
            if (search.k) setScanCard(search.k, { id: c.id, name: c.name });
            else pushScan({ id: c.id, name: c.name });
            setSearch(null); say(`${c.name} ajoutée à la liste`);
          }} />
      ) : null}
    </div>
  );
}

/** Valeur qui ne change pas plus d'une fois toutes les `ms` millisecondes (consignes lisibles). */
function useSteady(value, ms, immediate) {
  const [shown, setShown] = useState(value);
  const at = useRef(0);
  useEffect(() => {
    if (value === shown) return undefined;
    const wait = Math.max(0, ms - (Date.now() - at.current));
    const t = setTimeout(() => { setShown(value); at.current = Date.now(); }, value == null || value === immediate ? 0 : wait);
    return () => clearTimeout(t);
  }, [value, shown, ms]);
  return shown;
}

/** Possession, dite comme une réponse : « Tu l'as ✓2 », « Pas dans ta collection »… */
function ownLine(f, graded) {
  // boîtier gradé : la question est « ce boîtier-là », pas seulement la carte
  if (graded?.gc && (f.d || f.offline)) {
    const lab = `${GRADER_LABEL[graded.gc] || graded.gc} ${graded.gn || ''}`.trim();
    const same = (f.entry?.c || []).filter((c) => c.gc === graded.gc && (!graded.gn || (String(c.gn) === String(graded.gn) || String(gradeInfo(c).k) === String(graded.gk || graded.gn))));
    if (same.length) return { text: `Tu l'as en ${lab} · ${same.length} ex.`, have: true };
    if (f.ownedAll) return { text: `Tu l'as en brut · pas en ${lab}`, have: false, part: true };
    return { text: 'Pas dans ta collection', have: false };
  }
  if (f.offline) return f.ownedAll ? { text: `Tu l'as · ${f.ownedAll} ex.`, have: true } : { text: 'Pas dans ta collection', have: false };
  if (!f.d) return null;
  if (f.ownedV) return { text: `Tu l'as · ${f.ownedV} ex.${f.ownedAll > f.ownedV ? ` (+${f.ownedAll - f.ownedV} autre version)` : ''}`, have: true };
  if (f.ownedAll) return { text: `Autre version · ${f.ownedAll} ex., pas celle-ci`, have: false, part: true };
  return { text: 'Pas dans ta collection', have: false };
}

/** Message de reconnaissance : la carte, son extension, et la réponse à « je l'ai ? » avec le prix. */
function FlashPill({ flash, idx, onAgain, onSearch }) {
  const f = useCardFacts(flash.id || null, null);
  if (flash.unknown) {
    return (
      <span className="scan-got unknown">
        <span className="sg-name">Carte non reconnue</span>
        <span className="sg-set">{flash.listed ? 'Photo gardée dans la liste' : 'Incline-la pour éviter les reflets (boîtier, holo), ou cherche-la'}</span>
        <button className="sg-act" onClick={onSearch}><Icon name="search" size={15} /> Chercher à la main</button>
      </span>
    );
  }
  if (flash.dup) return <span className="scan-got owned"><Icon name="check" size={16} /> {flash.name} : ce boîtier est déjà dans la liste</span>;
  if (flash.again) {
    return (
      <span className="scan-got owned">
        <span className="sg-name">{flash.name}</span>
        <span className="sg-set">déjà dans la liste</span>
        <button className="sg-act" onClick={onAgain}><Icon name="plus" size={15} /> 1 exemplaire de plus</button>
      </span>
    );
  }
  const price = f.unit ? `${fmtEur(f.unit)} ${SRC_TAG[f.src] || ''}${f.seen ? ` · vu le ${new Date(f.seen).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })}` : ''}` : f.d ? 'sans prix' : f.offline ? 'pas de prix vu pour cette carte' : '…';
  if (flash.check) {
    const o = flash.lp ? null : ownLine(f, flash.graded);
    if (flash.lp) return <span className="scan-got check slim"><Icon name="scan" size={16} /><span className="sg-name">{flash.name}</span><span className="sg-set">lecture de l'étiquette…</span></span>;
    if (o) return <span className={`scan-got check slim ${o.have ? 'owned' : ''}`}><Icon name={o.have ? 'check' : 'scan'} size={16} /><span className="sg-name">{flash.name}</span><span className="sg-set">{idx?.[setOf(flash.id)]?.name || ''}</span></span>;
    return (
      <span className={`scan-got check ${o?.have ? 'owned' : ''}`}>
        <span className="sg-name">{flash.name}</span>
        <span className="sg-set">{idx?.[setOf(flash.id)]?.name || ''}</span>
        <b className={`sg-badge ${o ? (o.have ? 'have' : 'fresh') : 'wait'}`}>{o ? (o.have ? '✓ ' : '') + o.text : '…'}</b>
        <span className="sg-price">{price}</span>
        {flash.alt ? <span className="sg-check">même illustration ailleurs : vérifie le set</span> : null}
      </span>
    );
  }
  const st = statusOf(f, flash.graded);
  return (
    <span className={`scan-got ${st && !st.fresh ? 'owned' : ''}`}>
      <Icon name="check" size={16} />
      <span className="sg-name">{flash.name}</span>
      <span className="sg-set">{idx?.[setOf(flash.id)]?.name || ''}</span>
      {flash.graded ? <b className="sg-badge">{GRADER_LABEL[flash.graded.gc] || flash.graded.gc || 'Gradée'} {flash.graded.gn || ''}</b> : null}
      <b className={`sg-badge ${st ? (st.fresh ? 'fresh' : 'have') : 'wait'}`}>{st ? st.text : '…'}{flash.merged ? ` · ${flash.qty} dans la liste` : ''}</b>
      <span className="sg-price">{price}{flash.graded && f.unit ? ' · carte brute' : ''}</span>
      {flash.maybe ? <span className="sg-check">Boîtier détecté, étiquette illisible</span> : null}
      {flash.alt ? <span className="sg-check">à vérifier</span> : null}
    </span>
  );
}

/** Dernier résultat, épinglé en haut de la liste jusqu'à la carte suivante. */
function LastResult({ last, idx }) {
  const f = useCardFacts(last.id, null);
  const st = statusOf(f, last.graded);
  return (
    <span className="tray-last">
      <span className="muted">Dernière :</span> <b>{last.name}</b>
      <span className="muted"> · {idx?.[setOf(last.id)]?.name || ''}</span>
      {last.graded ? <span className="badge-v"> {GRADER_LABEL[last.graded.gc] || last.graded.gc} {last.graded.gn || ''}</span>
        : st ? <span className={`badge-v ${st.fresh ? 'fresh' : 'have'}`}> {st.text}</span> : null}
      {f.unit ? <span> · {fmtEur(f.unit)} {SRC_TAG[f.src] || ''}{last.graded ? ' · carte brute' : ''}</span> : null}
    </span>
  );
}

/** Mode Vérifier : la dernière carte vue, en grand, avec sa fiche à portée de pouce. Rien n'entre dans la liste. */
function CheckPanel({ modes, last, stale, reading, idx, openCard, onSearch }) {
  const [, tick] = useState(0);
  useEffect(() => { if (!stale) return undefined; const t = setInterval(() => tick((x) => x + 1), 1000); return () => clearInterval(t); }, [stale]);
  const f = useCardFacts(last?.id || null, null);
  const o = last && !last.lp ? ownLine(f, last.graded) : null;
  const sid = last ? setOf(last.id) : null;
  const card = last ? (f.d || { id: last.id, name: last.name, localId: localOf(last.id), s: sid }) : null;
  const wl = useApp((s) => (last ? s.coll.lists[`wish:${last.id}`] : null));
  const wished = wl && !wl.del;
  return (
    <section className="scan-tray check-panel" aria-label="Résultat de la vérification" aria-live="polite">
      {modes}
      <div className="cp-main">
      {last ? (<div className="cp-body">
        {reading ? (
          <div className="cp-band wait" role="status"><b>Lecture…</b><small>Précédente : {last.name}{o ? ` — ${o.have ? 'tu l\'as' : o.part ? 'en brut seulement' : 'pas à toi'}` : ''}</small></div>
        ) : stale ? (
          <div className="cp-band prev" role="status"><small>Carte précédente · il y a {Math.max(1, Math.round((Date.now() - last.t) / 1000))} s</small><b>{o ? o.text : '…'}</b></div>
        ) : (
          <div className={`cp-band ${o ? (o.have ? 'have' : o.part ? 'part' : 'miss') : 'wait'}`} role="status">
            {o?.have ? <Icon name="check" size={20} /> : null}
            <b>{o ? o.text : last.lp ? 'Lecture de l\'étiquette…' : 'Lecture…'}</b>{last.unreadable && o ? <small>étiquette illisible : réponse pour la carte brute</small> : last.late && o ? <small>boîtier ? note encore en lecture : réponse pour la carte brute</small> : f.offline ? <small>hors ligne · d'après ta collection</small> : null}
          </div>
        )}
        <div className={`cp-row ${stale ? 'stale' : ''}`}>
          <button className="scan-thumb" onClick={() => openCard(card, [card])} aria-label={`Ouvrir la fiche de ${last.name}`}>
            <CardImg src={cardImage(card, 'low', idx)} alt="" label={card.localId} />
          </button>
          <div className="cp-info">
            <strong>{last.name}</strong>
            <small className="muted">{idx?.[sid]?.name || ''} · {displayNum(sid, localOf(last.id))}</small>
            {last.graded?.gc ? <span className="cp-slab"><SlabTag g={last.graded} /><small className="muted">prix de la carte brute</small></span> : null}
            <span className="cp-price">{f.unit ? <>{fmtEur(f.unit)} <small className="muted">{SRC_TAG[f.src] || ''}{!last.graded?.gc && f.v ? ` · ${shortVariant(f.v.label)}` : ''}{f.seen ? ` · vu le ${new Date(f.seen).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })}` : ''}</small></> : f.d ? <small className="muted">Pas de prix connu</small> : f.offline ? <small className="muted">Pas de prix vu pour cette carte</small> : '…'}</span>
          </div>
          <div className="cp-acts">
            <button className="btn small" onClick={() => openCard(card, [card])}>Fiche</button>
            <button className={`btn small ${wished ? 'on-wish' : 'ghost'}`} disabled={!f.d} aria-pressed={!!wished}
              title={!f.d && f.offline ? 'Hors ligne : la fiche de cette carte n\u2019est pas sur le téléphone' : undefined}
              onClick={() => { setWish(f.d, f.vs[0], !wished); if (!wished) priceFromDetail(f.d); }}>
              <Icon name="heart" size={16} fill={!!wished} /> {wished ? 'Souhaitée' : !f.d && f.offline ? 'Wishlist · réseau' : 'Wishlist'}
            </button>
          </div>
        </div>
      </div>) : (
        <div className="cp-empty">
          <strong>Mode Vérifier</strong>
          <small className="muted">Montre une carte : tu sais tout de suite si tu l'as et son prix FR. Rien n'est ajouté.</small>
        </div>
      )}
      <button className="icon-btn tray-search" onClick={onSearch} aria-label="Chercher une carte à la main"><Icon name="search" size={20} /></button>
      </div>
    </section>
  );
}

/** Recherche à la main sans quitter le scanner : la carte choisie va dans la liste. */
function SearchSheet({ idx, replacing, check, onClose, onPick }) {
  const [q, setQ] = useState('');
  const dq = useDeferredValue(q);
  const all = useCardIndex(idx);
  const cards = useApp((s) => s.coll.cards);
  const res = useMemo(() => {
    const r = searchIndex(all.index, dq, 40, all.data);
    const nq = norm(dq).trim();
    // le nom exact d'abord (« dracaufeu » avant « Dracaufeu VMAX »)
    return nq ? [...r].sort((a, b) => (norm(b.c.name) === nq) - (norm(a.c.name) === nq)) : r;
  }, [all.index, dq, all.data]);
  return (
    <Sheet onClose={onClose} title={replacing ? 'Quelle est cette carte ?' : check ? 'Chercher une carte' : 'Ajouter une carte à la main'}>
      <h2 className="sheet-title">{replacing ? 'Quelle est cette carte ?' : check ? 'Chercher une carte' : 'Ajouter une carte à la main'}</h2>
      <div className="searchbar">
        <Icon name="search" />
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ronflex, Dracaufeu 151, Pikachu 25…" autoFocus enterKeyHint="search" />
        {q ? <button className="icon-btn" onClick={() => setQ('')} aria-label="Effacer"><Icon name="close" size={18} /></button> : null}
      </div>
      {all.loading && !all.index ? <Spinner label="Chargement du catalogue" /> : null}
      {dq && all.index && !res.length ? <p className="empty">Aucune carte trouvée.</p> : null}
      <ul className="pick-list">
        {res.map((r) => {
          const n = qtyOf(cards[r.c.id]);
          return (
            <li key={r.c.id}>
              <button onClick={() => onPick(r.c)}>
                <span className="pick-img"><CardImg src={cardImage(r.c, 'low', idx)} alt="" label={r.c.localId} /></span>
                <span><strong>{r.c.name}</strong><small className="muted">{r.st?.name || ''} · {displayNum(setOf(r.c.id), r.c.localId)}</small>
                  <small className={n ? 'have-line' : 'muted'}>{n ? `Tu en as ✓${n}` : 'Pas encore dans ta collection'}</small></span>
                <Icon name={check ? 'chevron' : 'plus'} size={18} />
              </button>
            </li>
          );
        })}
      </ul>
    </Sheet>
  );
}

function Tray({ modes, items, idx, openCard, open, setOpen, flashKey, say, onSearch, last }) {
  const [busy, setBusy] = useState(null);
  const [done, setDone] = useState(null); // { text, undo }
  const [bump, setBump] = useState(false);
  const [warn, setWarn] = useState(0);
  const listRef = useRef(null);
  useEffect(() => { if (!flashKey) return undefined; setBump(true); const t = setTimeout(() => setBump(false), 400); return () => clearTimeout(t); }, [flashKey]);
  useEffect(() => { if (!done) return undefined; const t = setTimeout(() => setDone(null), 7000); return () => clearTimeout(t); }, [done]);
  const real = items.filter((x) => !x.unknown);
  const count = real.reduce((n, x) => n + x.qty, 0);   // exemplaires
  const nCards = real.length;                           // cartes différentes (lignes)
  const multi = count > nCards;
  const what = `${fmtInt(nCards)} carte${nCards > 1 ? 's' : ''}${multi ? ` · ${fmtInt(count)} ex.` : ''}`;
  const unknown = items.length - real.length;
  const toCheck = real.filter((x) => x.alt?.length && !x.checked);

  const addAll = async () => {
    // cartes à la même illustration non vérifiées : on les montre d'abord (un second appui ajoute quand même)
    if (toCheck.length && Date.now() - warn > 6000) {
      setWarn(Date.now()); setOpen(true);
      setTimeout(() => listRef.current?.querySelector(`[data-k="${toCheck[0].k}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 60);
      return;
    }
    setWarn(0);
    const rows = real;
    const prev = snapshotCards(rows.map((x) => x.id));
    setBusy({ n: 0, total: rows.length }); const ok = []; let cards = 0, fresh = 0, skipped = 0;
    const certs = new Set(Object.values(getApp().coll.cards).flatMap((e) => (e.c || []).map((c) => c.gcn).filter(Boolean)));
    for (const [i, it] of rows.entries()) {
      try {
        if (it.graded?.gcn && certs.has(it.graded.gcn)) { skipped++; ok.push(it.k); continue; } // boîtier déjà dans la collection
        const d = await getCard(it.id);
        if (!d) continue;
        const vs = variantsOf(d);
        const v = vs.find((x) => x.key === it.vk) || defaultVariant(vs) || { key: 'normal', label: 'Normale', type: 'normal' };
        if (!(prev[it.id]?.q?.[v.key] > 0)) fresh++;
        addQty(d, v, it.qty);
        const bd = new Date().toLocaleDateString('fr-CA');
        const bpS = String(it.bp ?? '').trim(), bp = bpS !== '' && isFinite(+bpS) ? +(+bpS).toFixed(2) : undefined;
        if (it.graded) saveCopy(d, v, { cond: null, gc: it.graded.gc || 'Autre', gk: it.graded.gk || undefined, gn: it.graded.gn || undefined, gcn: it.graded.gcn || undefined, bp, bd: bp != null ? bd : undefined });
        else if (it.cond || bp != null) for (let k = 0; k < it.qty; k++) saveCopy(d, v, { cond: it.cond || 'NM', bp, bd: bp != null ? bd : undefined });
        ok.push(it.k); cards += it.qty;
      } catch { /* la ligne reste dans la liste */ }
      setBusy({ n: i + 1, total: rows.length });
    }
    clearUndo();
    const removed = clearScans(ok); setBusy(null);
    const parts = [];
    if (cards) parts.push(`${fmtInt(cards)} carte${cards > 1 ? 's' : ''} ajoutée${cards > 1 ? 's' : ''}${fresh ? ` (${fresh} nouvelle${fresh > 1 ? 's' : ''})` : ''}`);
    if (skipped) parts.push(`${skipped} boîtier${skipped > 1 ? 's' : ''} déjà dans ta collection`);
    setDone({ text: parts.join(' · ') || 'Rien n\'a pu être ajouté : vérifie la connexion', undo: cards ? () => { restoreCards(prev); restoreScans(removed); setDone(null); } : null });
    if (ok.length === rows.length && !unknown) setOpen(false);
  };

  // clavier (ordinateur) : Échap ferme la liste, Ctrl/⌘ + Entrée ajoute
  useEffect(() => {
    const k = (e) => {
      if (document.querySelector('.sheet-wrap')) return; // une fiche ou la recherche est ouverte par-dessus
      if (e.key === 'Escape' && open) setOpen(false);
      else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && count && !busy) addAll();
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  });

  const forAll = (patch, text) => {
    const before = real.filter((it) => !it.graded);
    for (const it of before) updateScan(it.k, patch);
    say(text, () => replaceScans(before));
  };
  const addLabel = busy ? `${busy.n}/${busy.total}` : toCheck.length && warn ? `Ajouter quand même (${what})` : count > 1 ? `Ajouter ${what}` : 'Ajouter la carte';
  const sub = done ? done.text : toCheck.length ? `${toCheck.length} à vérifier : touche le bon set`
    : unknown ? (count ? `+ ${unknown} non reconnue${unknown > 1 ? 's' : ''} à chercher` : 'Touche « Chercher la carte » pour la retrouver')
      : null;
  const remove = (it) => { const r = removeScan(it.k); say(`${it.name} retirée de la liste`, () => restoreScans(r)); };

  return (
    <section className={`scan-tray ${open ? 'open' : ''} ${bump ? 'bump' : ''}`} aria-label="Cartes à valider">
      {open ? null : modes}
      <div className="tray-head">
        <button className="tray-toggle" onClick={() => setOpen(!open)} aria-expanded={open}>
          <span className="tray-grip" aria-hidden="true" />
          <strong>{count ? `${what} à valider` : unknown ? `${unknown} carte${unknown > 1 ? 's' : ''} non reconnue${unknown > 1 ? 's' : ''}` : 'Aucune carte scannée'}</strong>
          {sub ? <small className={toCheck.length && !done ? 'warn' : 'muted'}>{sub}</small>
            : last ? <small><LastResult last={last} idx={idx} /></small>
              : <small className="muted">{count ? 'Vérifie les versions, puis ajoute' : 'Les cartes reconnues s\'ajoutent ici'}</small>}
        </button>
        <button className="icon-btn tray-search" onClick={() => onSearch(null)} aria-label="Chercher une carte à la main"><Icon name="search" size={20} /></button>
        {done?.undo ? <button className="btn ghost small" onClick={done.undo}><Icon name="back" size={16} /> Annuler</button> : null}
        {!open && count && !done ? <button className="btn primary small" onClick={addAll} disabled={!!busy} aria-label={`Ajouter ${what}`}>{busy ? addLabel : <><Icon name="plus" size={16} /> Ajouter {fmtInt(count)}</>}</button> : null}
      </div>
      {open ? (
        <>
          {real.length > 1 ? (
            <div className="tray-bulk" role="group" aria-label="Pour toutes les cartes de la liste">
              {(() => {
                // la puce reste allumée tant que toutes les cartes ont cette valeur
                const all = (f) => real.every(f);
                const chip = (on, label, fn) => <button className={`chip ${on ? 'on' : ''}`} aria-pressed={on} onClick={fn}>{on ? <Icon name="check" size={14} /> : null}{label}</button>;
                return (
                  <>
                    <div className="tb-group"><small className="muted">Origine</small>
                      {chip(all((it) => !it.bp), 'Booster', () => forAll({ bp: '' }, 'Toutes : booster'))}
                      {chip(all((it) => it.bp === '0'), 'Gratuite', () => forAll({ bp: '0' }, 'Toutes : gratuites'))}</div>
                    <div className="tb-group"><small className="muted">État</small>
                      {chip(all((it) => it.cond === 'NM'), 'NM', () => forAll({ cond: 'NM' }, 'Toutes : Near Mint'))}
                      {chip(all((it) => it.cond === 'GD'), 'Good', () => forAll({ cond: 'GD' }, 'Toutes : Good'))}</div>
                  </>
                );
              })()}
            </div>
          ) : null}
          <div className="tray-list" ref={listRef}>
            {items.map((it) => (it.unknown
              ? <UnknownRow key={it.k} it={it} onSearch={() => onSearch(it.k)} onRemove={() => remove(it)} />
              : <ScanRow key={it.k} it={it} idx={idx} openCard={openCard} onRemove={() => remove(it)} />))}
            {items.length ? (
              <button className="btn ghost small danger tray-clear" onClick={() => { const r = clearScans(); say('Liste vidée', () => restoreScans(r)); }}>
                <Icon name="trash" size={16} /> Vider la liste
              </button>
            ) : <p className="empty">Ferme la liste et place une carte dans le cadre.</p>}
          </div>
          {count ? (
            <div className="tray-foot">
              <button className="btn primary" onClick={addAll} disabled={!!busy}><Icon name="plus" size={18} /> {addLabel}</button>
            </div>
          ) : null}
        </>
      ) : null}
    </section>
  );
}

function UnknownRow({ it, onSearch, onRemove }) {
  return (
    <article className="scan-row unknown open" data-k={it.k}>
      <div className="scan-thumb">{it.thumb ? <img src={it.thumb} alt="Photo de la carte non reconnue" /> : <span className="scan-ph"><Icon name="scan" size={22} /></span>}</div>
      <div className="scan-info">
        <div className="scan-line1"><strong>Carte non reconnue</strong>
          <button className="icon-btn small" onClick={onRemove} aria-label="Retirer la carte non reconnue"><Icon name="close" size={16} /></button></div>
        <small className="muted">Photo floue, ou carte pas encore connue du scanner.</small>
        <div className="row-start"><button className="btn small" onClick={onSearch}><Icon name="search" size={16} /> Chercher la carte</button></div>
      </div>
    </article>
  );
}

/** Mini étiquette de boîtier : société, note, certificat. */
const SlabTag = ({ g }) => (
  <span className="slab-tag"><b>{GRADER_LABEL[g.gc] || g.gc || 'Gradée'}</b> {g.gn || '?'}{g.gcn ? <small> · n° {g.gcn}</small> : null}</span>
);

function ScanRow({ it, idx, openCard, onRemove }) {
  const f = useCardFacts(it.id, it.vk);
  const { d, vs, v } = f;
  const needCheck = it.alt?.length && !it.checked;
  const [expanded, setExpanded] = useState(!!needCheck);
  const [more, setMore] = useState(false);
  const [allVersions, setAllVersions] = useState(false);
  useEffect(() => { if (needCheck) setExpanded(true); }, [needCheck]);
  const sid = setOf(it.id), st = idx?.[sid];
  const card = d || { id: it.id, name: it.name, localId: localOf(it.id), s: sid };
  const status = statusOf(f, it.graded?.gc ? it.graded : null);
  const setGraded = (on) => { updateScan(it.k, { graded: on ? { gc: '', gk: null, gn: null, gcn: '' } : null, cond: null, maybeGraded: false }); if (on) setMore(true); };
  // versions : toutes si elles tiennent (4 au plus), sinon la choisie et « +N versions »
  const shownVs = allVersions || vs.length <= 4 ? vs : vs.filter((x) => x.key === v?.key);
  const price = f.unit ? (it.qty > 1 ? `${it.qty} × ${fmtEur(f.unit)}` : fmtEur(f.unit)) : '—';
  return (
    <article className={`scan-row ${expanded ? 'open' : ''} ${needCheck ? 'check' : ''} ${it.qty > 1 ? 'multi' : ''}`} data-k={it.k}>
      <button className="scan-thumb" onClick={() => openCard(card, [card])} aria-label={`Ouvrir la fiche de ${it.name}`}>
        <CardImg src={cardImage(card, 'low', idx)} alt="" label={localOf(it.id)} />
      </button>
      <div className="scan-info">
        <button className="scan-sum" onClick={() => setExpanded(!expanded)} aria-expanded={expanded}>
          <strong>{d?.name || it.name}</strong>
          <span className="scan-set">
            {st?.logo ? <Logo src={st.logo} alt="" className="scan-setlogo" fallback={null} /> : null}
            <span>{st?.name || sid} · {displayNum(sid, localOf(it.id))}{st?.cardCount?.official ? `/${st.cardCount.official}` : ''}</span>
          </span>
          <span className="scan-meta">
            {it.graded ? <SlabTag g={it.graded} /> : null}
            <b className="price-v">{price}</b>{f.src ? <span className="ptag" title={SRC_TITLE[f.src]}>{SRC_TAG[f.src]}</span> : null}{it.graded && f.unit ? <span className="muted v-now">carte brute</span> : null}
            {status ? <span className={`badge-v ${status.fresh ? 'fresh' : 'have'}`}>{status.text}</span> : null}
            {!expanded && v && vs.length > 1 ? <span className="muted v-now">{shortVariant(v.label)}</span> : null}
            {it.maybeGraded && !it.graded ? <span className="badge-v ask">Gradée ?</span> : null}
            {!it.graded && (it.bp !== '' && it.bp != null || it.cond) ? (
              <span className="muted v-now">{[it.bp === '0' ? 'gratuite' : it.bp !== '' && it.bp != null && it.bp !== ' ' ? `payée ${String(it.bp).replace('.', ',')} €` : it.bp === ' ' ? 'achetée' : null, it.cond ? CONDITIONS.find((c) => c.k === it.cond)?.k : null].filter(Boolean).join(' · ')}</span>
            ) : null}
          </span>
        </button>
        {!expanded ? (
          <Stepper value={it.qty} onChange={(n) => (n <= 0 ? onRemove() : updateScan(it.k, { qty: n }))} label={`Quantité de ${it.name}`} />
        ) : null}
      </div>
      {expanded ? (
        <div className="scan-more">
          {needCheck ? (
            <div className="scan-alt">
              <small>Même illustration dans d'autres sets : lequel as-tu ?</small>
              <div className="chips">
                <button className="chip on" aria-pressed="true" onClick={() => updateScan(it.k, { checked: true })}>{st?.name || sid} · {displayNum(sid, localOf(it.id))}</button>
                {it.alt.map((a) => (
                  <button key={a.id} className="chip" aria-pressed="false" onClick={() => switchScan(it.k, a)}>
                    {idx?.[setOf(a.id)]?.name || setOf(a.id)} · {displayNum(setOf(a.id), localOf(a.id))}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
          {vs.length > 1 ? (
            <div className="scan-vars" role="group" aria-label="Version">
              {shownVs.map((x) => {
                const n = f.entry?.q?.[x.key] || 0;
                return (
                  <button key={x.key} className={`chip ${v?.key === x.key ? 'on' : ''}`} aria-pressed={v?.key === x.key} title={x.label} onClick={() => updateScan(it.k, { vk: x.key })}>
                    {shortVariant(x.label)}{n ? <small className="have" title={`Tu en as ${n}`}>✓{n}</small> : null}
                  </button>
                );
              })}
              {shownVs.length < vs.length ? <button className="chip more" onClick={() => setAllVersions(true)}>+{vs.length - shownVs.length} version{vs.length - shownVs.length > 1 ? 's' : ''}</button> : null}
            </div>
          ) : v ? <small className="muted">{v.label}</small> : null}
          <div className="scan-foot">
            <Stepper value={it.qty} onChange={(n) => (n <= 0 ? onRemove() : updateScan(it.k, { qty: n }))} label={`Quantité de ${it.name}`} />
            <button className={`chip ${it.graded ? 'on' : ''} ${it.maybeGraded && !it.graded ? 'ask' : ''}`} aria-pressed={!!it.graded} onClick={() => setGraded(!it.graded)}>
              {it.maybeGraded && !it.graded ? 'Gradée ?' : 'Gradée'}
            </button>
            <button className={`link ${more ? 'on' : ''}`} onClick={() => setMore(!more)} aria-expanded={more}>
              {more ? 'Masquer' : 'Détails'}{!more && (it.cond || (it.bp ?? '') !== '' || it.graded?.gc) ? ' ✓' : ''}
            </button>
            <button className="icon-btn small" onClick={onRemove} aria-label={`Retirer ${it.name} de la liste`}><Icon name="trash" size={16} /></button>
          </div>
          {more ? <RowDetails it={it} /> : null}
        </div>
      ) : null}
    </article>
  );
}

const MAIN_CONDS = ['M', 'NM', 'EX', 'GD'];

function RowDetails({ it }) {
  const g = it.graded;
  const scale = g?.gc ? GRADE_SCALES[g.gc] : null;
  const origin = it.bp === '' || it.bp == null ? 'booster' : it.bp === '0' ? 'free' : 'paid';
  const cond = it.cond || 'NM';
  const [otherCond, setOtherCond] = useState(!MAIN_CONDS.includes(cond));
  const conds = CONDITIONS.filter((c) => otherCond || MAIN_CONDS.includes(c.k));
  return (
    <div className="scan-details">
      <div className="field-row">
        <span className="field-label">Origine</span>
        <Segmented small value={origin} label="Origine de la carte" onChange={(o) => updateScan(it.k, { bp: o === 'booster' ? '' : o === 'free' ? '0' : (origin === 'paid' ? it.bp : ' ') })}
          options={[{ value: 'booster', label: 'Booster' }, { value: 'free', label: 'Gratuite' }, { value: 'paid', label: 'Achetée' }]} />
      </div>
      {origin === 'paid' ? (
        <label className="field"><span>Prix payé (€)</span>
          <input inputMode="decimal" autoFocus value={it.bp.trim()} placeholder="0,00" onChange={(e) => updateScan(it.k, { bp: e.target.value.replace(',', '.').replace(/[^\d.]/g, '') || ' ' })} />
        </label>
      ) : null}
      {!g ? (
        <div className="field-row">
          <span className="field-label">État</span>
          <div className="chips" role="group" aria-label="État">
            {conds.map((c) => <button key={c.k} className={`chip ${cond === c.k ? 'on' : ''}`} aria-pressed={cond === c.k} onClick={() => updateScan(it.k, { cond: c.k })}>{c.label}</button>)}
            {!otherCond ? <button className="chip" onClick={() => setOtherCond(true)}>Autre…</button> : null}
          </div>
        </div>
      ) : (
        <div className="field-row">
          <label className="field"><span>Société</span>
            <select value={g.gc || ''} onChange={(e) => updateScan(it.k, { graded: { ...g, gc: e.target.value, gk: null, gn: null } })}>
              <option value="">—</option>{GRADERS.map((x) => <option key={x} value={x}>{GRADER_LABEL[x] || x}</option>)}
            </select></label>
          <label className="field"><span>Note</span>
            {scale ? (
              <select value={g.gk || ''} onChange={(e) => { const x = scale.find((s) => s.k === e.target.value); updateScan(it.k, { graded: { ...g, gk: x.k, gn: x.k === '10+' ? '10+' : String(x.n) } }); }}>
                <option value="">—</option>{scale.map((x) => <option key={x.k} value={x.k}>{x.k}{x.w ? ` · ${x.w}` : ''}</option>)}
              </select>
            ) : <input inputMode="decimal" value={g.gn || ''} onChange={(e) => updateScan(it.k, { graded: { ...g, gn: e.target.value } })} />}
          </label>
          <label className="field"><span>N° de certificat</span>
            <input inputMode="numeric" value={g.gcn || ''} onChange={(e) => updateScan(it.k, { graded: { ...g, gcn: e.target.value } })} /></label>
        </div>
      )}
    </div>
  );
}

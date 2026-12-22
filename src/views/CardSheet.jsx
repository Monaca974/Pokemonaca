import { useEffect, useMemo, useRef, useState } from 'react';
import { Sheet, CardImg, Stepper, Spinner, ErrorBox, Logo } from '../ui/bits.jsx';
import { displayNum, isBonus } from '../lib/order.js';
import Icon from '../ui/icons.jsx';
import { useAsync } from '../lib/hooks.js';
import { getCard, getSet, cardImage, getEnName, cardmarketCardUrl } from '../lib/tcgdex.js';
import { variantsOf, customVariant } from '../lib/variants.js';
import { compactPrice, unitPrice, priceNote, priceSource, cardValue, paidOf, copyValue, CONDITIONS, GRADERS, GRADE_SCALES, gradeInfo, PRICE_FIELDS } from '../lib/value.js';
import { useApp, setQty, saveCopy, deleteCopy, setManualPrice, addCustomVariant, priceFromDetail, refreshFrPrices, settingsOf, setWish, setWishTarget, toggleInCollection, setForSale, setCart, addPaidCopy, setNicknames } from '../lib/store.js';
import { fmtEur } from '../lib/format.js';
import { getSearchData, nicknamesOf } from '../lib/search.js';

export default function CardSheet({ cardRef, list, idx, onNav, onClose }) {
  const entry = useApp((s) => s.coll.cards[cardRef.id]);
  const wished = useApp((s) => !!s.coll.lists[`wish:${cardRef.id}`] && !s.coll.lists[`wish:${cardRef.id}`].del);
  const owned = Object.values(entry?.q || {}).some((n) => n > 0) || wished;
  const { data: card, error, loading, reload } = useAsync(async () => {
    const d = await getCard(cardRef.id, owned ? 20 * 3600e3 : 72 * 3600e3);
    if (owned) priceFromDetail(d);
    return d;
  }, [cardRef.id]);

  // Carte précédente / suivante dans la liste d'origine (set, collection, recherche…)
  const pos = list ? list.findIndex((c) => c.id === cardRef.id) : -1;
  const prev = pos > 0 ? list[pos - 1] : null;
  const next = pos >= 0 && pos < list.length - 1 ? list[pos + 1] : null;
  const go = (c) => { if (c) onNav(c); };
  // Précharge le détail des cartes voisines : en passant de l'une à l'autre, les données sont déjà là
  useEffect(() => { for (const c of [prev, next]) if (c) getCard(c.id).catch(() => {}); }, [prev?.id, next?.id]);
  useEffect(() => {
    const k = (e) => {
      if (e.target.closest?.('input, textarea, select')) return;
      if (e.key === 'ArrowLeft') go(prev);
      if (e.key === 'ArrowRight') go(next);
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  });
  const shown = card && card.id === cardRef.id ? card : null;
  // Pendant le chargement de la carte suivante, la fiche précédente reste affichée : pas de saut ni de roue
  const [body, setBody] = useState(null);
  useEffect(() => { if (shown) setBody(shown); }, [shown]);
  const bodyEntry = useApp((s) => (body ? s.coll.cards[body.id] : null));
  const core = list ? list.filter((c) => !isBonus(c.id)) : null;
  const cpos = core ? core.findIndex((c) => c.id === cardRef.id) : -1;
  const head = <CardHead cardRef={list && pos >= 0 ? list[pos] : cardRef} card={shown} entry={entry} idx={idx} onClose={onClose} pos={cpos} count={core?.length || 0} bonus={isBonus(cardRef.id)} />;
  const carousel = <Carousel list={list} pos={pos} cardRef={cardRef} idx={idx} onGo={go} fx={shown ? fxOf(shown, entry, idx) : null} />;

  return (
    <Sheet onClose={onClose} title={cardRef.name} wide head={head}>
      {error ? <ErrorBox error={error} onRetry={reload} /> : null}
      {body ? <CardBody card={body} entry={bodyEntry} idx={idx} carousel={carousel} stale={!shown} />
        : (
          <div className="card-body"><div className="card-hero">
            {carousel}
            {loading && !error ? <Spinner label="Chargement de la carte" /> : null}
          </div></div>
        )}
    </Sheet>
  );
}

/** En-tête fixe façon étiquette de boîtier gradé : retour, nom et numéro, nom du set, logo ou sigle du set. */
function CardHead({ cardRef, card, entry, idx, onClose, pos, count, bonus }) {
  const sid = card?.set?.id || cardRef.s || entry?.s;
  const meta = idx?.[sid];
  const { data: set } = useAsync(() => (sid ? getSet(sid).catch(() => null) : Promise.resolve(null)), [sid]);
  const official = card?.set?.cardCount?.official || set?.cardCount?.official;
  const num = displayNum(sid, card?.localId || cardRef.localId || entry?.l || '');
  const logo = card?.set?.logo || meta?.logo || (meta?.parent && idx?.[meta.parent]?.logo);
  const abbr = set?.abbreviation?.official || (meta?.parent && idx?.[meta.parent]?.abbreviation?.official);
  const setName = card?.set?.name || meta?.name || '';
  return (
    <div className="slab card-slab">
      <button className="slab-back" onClick={onClose} aria-label="Fermer la fiche"><Icon name="back" size={20} /></button>
      <div className="slab-main">
        <span className="slab-name">{card?.name || cardRef.name} <b>{num}{official && /^\d+$/.test(String(card?.localId || '')) ? `/${official}` : ''}</b></span>
        <span className="slab-meta"><span>{setName}</span>{cardRef._where ? <span className="slab-where">{cardRef._where}</span> : bonus ? <span className="slab-where">Carte bonus, hors set</span> : count > 1 && pos >= 0 ? <span>{pos + 1} sur {count}</span> : null}</span>
      </div>
      <div className="slab-grade">
        {logo ? <Logo src={logo} alt={setName} className="slab-logo" fallback={<strong>{abbr || ''}</strong>} /> : <strong>{abbr || '—'}</strong>}
        {logo && abbr ? <small>{abbr}</small> : null}
      </div>
    </div>
  );
}

// Effet holo au mouvement du téléphone : activé dans les réglages, autorisation iOS demandée au premier toucher
const MOTION_KEY = 'pm-holo-motion';
export const motionWanted = () => { try { return localStorage.getItem(MOTION_KEY) === '1'; } catch { return false; } };
export const setMotionWanted = (on) => { try { localStorage.setItem(MOTION_KEY, on ? '1' : '0'); } catch { /* stockage indisponible */ } };
let motionState = 'idle'; // idle | granted | denied
const motionSubs = new Set();
const setMotionState = (st) => { motionState = st; motionSubs.forEach((f) => f(st)); };
export async function askMotion() {
  const D = typeof window !== 'undefined' && window.DeviceOrientationEvent;
  if (!D) { setMotionState('denied'); return false; }
  if (typeof D.requestPermission !== 'function') { setMotionState('granted'); return true; }
  // Hors d'un vrai geste (clic), iOS refuse l'appel : on réessaiera au prochain toucher, sans marquer « refusé »
  try { setMotionState((await D.requestPermission()) === 'granted' ? 'granted' : 'denied'); } catch { /* pas un geste reconnu */ }
  return motionState === 'granted';
}
// iOS ne garde l'autorisation que le temps d'une session : on la redemande au premier toucher d'une carte après chaque ouverture
if (typeof document !== 'undefined') {
  document.addEventListener('click', (e) => {
    if (motionState !== 'idle' || !motionWanted() || reduced()) return;
    if (e.target.closest?.('.tile, .pocket, .cslot, .holo-stage, .card-body, .slab-btn')) askMotion();
  }, true);
}
const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const clamp = (v, a) => Math.max(-a, Math.min(a, v));

function useTilt(ref) {
  const [on, setOn] = useState(() => motionWanted() && motionState === 'granted' && !reduced());
  useEffect(() => {
    const f = (st) => setOn(st === 'granted' && motionWanted() && !reduced());
    motionSubs.add(f);
    return () => motionSubs.delete(f);
  }, []);
  useEffect(() => {
    if (!on) return;
    let b0 = null, g0 = null, raf = 0, last = null;
    const paint = () => {
      raf = 0; const el = ref.current; if (!el || !last) return;
      const { beta, gamma } = last;
      b0 += (beta - b0) * 0.015; g0 += (gamma - g0) * 0.015; // recentre doucement sur la position de la main
      const rx = clamp(-(beta - b0) * 0.6, 14), ry = clamp((gamma - g0) * 0.7, 18);
      el.style.setProperty('--rx', `${rx}deg`);
      el.style.setProperty('--ry', `${ry}deg`);
      el.style.setProperty('--mx', `${50 + ry * 2.6}%`);
      el.style.setProperty('--my', `${50 - rx * 3.2}%`);
      el.style.setProperty('--bx', `${50 + ry * 2.2}%`);
    };
    const h = (e) => {
      if (e.beta == null || e.gamma == null) return;
      if (b0 == null) { b0 = e.beta; g0 = e.gamma; }
      last = e; if (!raf) raf = requestAnimationFrame(paint);
    };
    window.addEventListener('deviceorientation', h);
    ref.current?.classList.add('tilting');
    return () => { window.removeEventListener('deviceorientation', h); if (raf) cancelAnimationFrame(raf); ref.current?.classList.remove('tilting'); };
  }, [on]);
  // Premier toucher : geste requis par iOS pour autoriser les capteurs
  const arm = () => {}; // la demande se fait au clic (voir plus haut) : iOS ne l'accepte pas sur un simple appui
  return { on, arm };
}

// Effet holo simulé selon le type de carte (les images sont des scans à plat, sans information de reflet)
const GOLD = ['Hyper rare', 'Méga Hyper Rare', 'Couronne'];
const FULL = ['Illustration rare', 'Illustration spéciale rare', 'Ultra Rare', 'Double rare', 'Dresseur Full Art', 'Holo Rare V', 'Holo Rare VMAX',
  'Holo Rare VSTAR', 'Chromatique ultra rare', 'Shiny rare V', 'Shiny rare VMAX', 'Magnifique rare', 'Rare Noir Blanc', 'Mega Attack Rare',
  'Futuristic Rare', 'HIGH-TECH rare', 'Radieux Rare', 'RGB Rare'];
const GLITTER = ['Shiny rare', 'Magnifique'];
const HOLO = ['Rare Holo', 'Holo Rare', 'Rare Holo LV.X', 'Rare Prime', 'LÉGENDE', 'Pikachu Rare', 'Collection Classique'];
const CLASSIC = ['base', 'gym', 'neo', 'lc', 'ecard', 'si', 'wizards'];
const MID = ['ex', 'dp', 'pl', 'hgss', 'col', 'bw', 'pop'];
export function fxOf(card, entry, idx) {
  if (!card) return null;
  const sid = card.set?.id;
  const serie = idx?.[sid]?.serieId || '';
  const era = CLASSIC.some((x) => serie.startsWith(x)) ? 'classic' : MID.some((x) => serie.startsWith(x)) ? 'mid' : 'modern';
  const r = card.rarity || '';
  let kind = 'lustre';
  if (sid === '30th-c') kind = 'border'; // collection classique des 30 ans : la bordure dorée brille
  else if (GOLD.includes(r)) kind = 'gold';
  else if (FULL.includes(r)) kind = 'full';
  else if (GLITTER.includes(r)) kind = 'glitter';
  else if (HOLO.includes(r) || sid === '30th' || (card.variants && card.variants.holo && !card.variants.normal)) kind = 'holo';
  // une carte possédée seulement en reverse brille hors de l'illustration
  const owned = Object.entries(entry?.q || {}).filter(([, n]) => n > 0).map(([k]) => k);
  if (kind === 'lustre' && owned.length && owned.every((k) => /reverse/i.test(k))) kind = 'reverse';
  return { kind, era };
}

/**
 * Carrousel : jusqu'à deux cartes de chaque côté, chacune gardée à l'écran d'une carte à l'autre (clé = carte).
 * Changer de carte ne fait que déplacer et agrandir les cartes déjà affichées : aucun rechargement visible.
 */
function Carousel({ list, pos, cardRef, idx, onGo, fx }) {
  const stage = useRef(null);
  const tilt = useTilt(stage);
  const base = list && pos >= 0 ? list : [cardRef];
  const p = list && pos >= 0 ? pos : 0;
  const slots = [];
  for (let o = -2; o <= 2; o++) { const c = base[p + o]; if (c) slots.push({ c, o }); }
  const prev = base[p - 1], next = base[p + 1];

  // Reflet à la souris (ordinateur) : variables posées sur la scène, lues par la carte du centre
  const move = (e) => {
    if (tilt.on || e.pointerType === 'touch') return;
    const el = stage.current?.querySelector('.cslot.center .holo-card'); if (!el) return;
    const r = el.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
    if (x < 0 || x > 1 || y < 0 || y > 1) return;
    const st = stage.current.style;
    st.setProperty('--rx', `${(0.5 - y) * 14}deg`); st.setProperty('--ry', `${(x - 0.5) * 18}deg`);
    st.setProperty('--mx', `${x * 100}%`); st.setProperty('--my', `${y * 100}%`); st.setProperty('--bx', `${x * 100}%`);
  };
  const leave = () => { if (!tilt.on && stage.current) { stage.current.style.setProperty('--rx', '0deg'); stage.current.style.setProperty('--ry', '0deg'); } };

  // Glisser : toutes les cartes suivent le doigt ; au lâcher, la voisine prend la place du centre en grandissant
  const t0 = useRef(null);
  const setDx = (dx) => {
    const st = stage.current; if (!st) return;
    st.classList.toggle('dragging', dx != null);
    st.style.setProperty('--dx', `${dx || 0}px`);
  };
  const ts = (e) => { tilt.arm(); const t = e.touches[0]; t0.current = { x: t.clientX, y: t.clientY, h: null }; };
  const tm = (e) => {
    const a = t0.current; if (!a) return;
    const t = e.touches[0]; const dx = t.clientX - a.x, dy = t.clientY - a.y;
    if (a.h == null && (Math.abs(dx) > 8 || Math.abs(dy) > 8)) a.h = Math.abs(dx) > Math.abs(dy);
    if (!a.h) return;
    const edge = (dx < 0 && !next) || (dx > 0 && !prev);
    setDx(edge ? dx * 0.25 : dx);
  };
  const te = (e) => {
    const a = t0.current; t0.current = null; if (!a || !a.h) { setDx(null); return; }
    const dx = e.changedTouches[0].clientX - a.x;
    const target = dx < 0 ? next : prev;
    // La transition part de la position glissée : on rend la main à CSS au même moment où le centre change
    setDx(null);
    if (Math.abs(dx) > 50 && target) onGo(target);
  };

  return (
    <div className="holo-nav">
      {base.length > 1 ? <button className="nav-arrow l" disabled={!prev} onClick={() => onGo(prev)} aria-label="Carte précédente"><Icon name="back" size={20} /></button> : null}
      <div className="holo-stage" ref={stage} onPointerMove={move} onPointerLeave={leave}
        onTouchStart={ts} onTouchMove={tm} onTouchEnd={te} onTouchCancel={() => { t0.current = null; setDx(null); }}>
        {slots.map(({ c, o }) => (
          <div key={c.id} className={`cslot ${o === 0 ? 'center' : ''} ${Math.abs(o) > 1 ? 'far' : ''}`} style={{ '--o': o }}
            onClick={o ? () => onGo(c) : undefined} aria-hidden={o ? 'true' : undefined}>
            <div className={`holo-card ${!o && fx ? `fx-${fx.kind} era-${fx.era}` : ''}`}>
              <CardImg src={cardImage(c, 'high', idx)} alt={o ? '' : c.name} label={`${c.name} · ${c.localId}`} eager className="big" />
              {!o && fx && fx.kind !== 'lustre' ? <div className="fx" aria-hidden="true" /> : null}
              <div className="holo-shine" />
            </div>
          </div>
        ))}
      </div>
      {base.length > 1 ? <button className="nav-arrow r" disabled={!next} onClick={() => onGo(next)} aria-label="Carte suivante"><Icon name="chevron" size={20} /></button> : null}
    </div>
  );
}

const SRC = { fr: ' · FR', 'fr~': ' · FR estimé', cm: ' · toutes langues' };

function CardBody({ card, entry, idx, carousel, stale }) {
  const settings = useApp(settingsOf);
  const [openVk, setOpenVk] = useState(null);
  const [customOpen, setCustomOpen] = useState(false);
  const [editing, setEditing] = useState(null); // { variant, copy }
  const [askPrice, setAskPrice] = useState(null); // variante pour laquelle on propose de saisir le prix payé
  const [askDrop, setAskDrop] = useState(null); // { v, n, lost } : baisse de quantité qui supprimerait un exemplaire détaillé
  const [customLabel, setCustomLabel] = useState('');
  useEffect(() => { setOpenVk(null); setCustomOpen(false); setEditing(null); setAskPrice(null); setAskDrop(null); setCustomLabel(''); }, [card.id]);
  const baseVariants = useMemo(() => variantsOf(card), [card]);
  const fr = useApp((s) => s.prices[card.id]?.fr);
  useEffect(() => { if (!fr || (!fr.none && !fr.h) || Date.now() - (fr.d || 0) > 20 * 3600e3) refreshFrPrices([card.id]); }, [card.id]);
  const pe = useMemo(() => { const p = compactPrice(card, baseVariants); if (fr) p.fr = fr; return p; }, [card, baseVariants, fr]);
  const variants = useMemo(() => {
    const list = [...baseVariants, ...(entry?.cv || [])];
    for (const k of Object.keys(entry?.q || {})) {
      if (!list.some((v) => v.key === k) && entry.q[k] > 0) list.push({ key: k, label: entry.vl?.[k] || k, type: entry.vt?.[k] || 'normal' });
    }
    return list;
  }, [baseVariants, entry]);
  const val = entry ? cardValue(entry, pe, settings) : null;
  const total = Object.values(entry?.q || {}).reduce((s, n) => s + n, 0);
  const setName = card.set?.name || idx?.[card.set?.id]?.name;
  const official = card.set?.cardCount?.official;
  const { data: enName } = useAsync(() => (card.lang === 'en' ? card.name : getEnName(card.id)), [card.id]);
  const cm = cardmarketCardUrl(enName || card.name, card.pricing?.cardmarket?.idProduct, card.lang === 'en' ? null : card.id);

  return (
    <div className={`card-body ${stale ? 'is-stale' : ''}`}>
      <div className="card-hero">
        {carousel}
        <div className="card-head">
          <p className="meta">
            {card.rarity ? <span>{card.rarity}</span> : null}
            {card.illustrator ? <span>Illus. {card.illustrator}</span> : null}
          </p>
          <div className="owned-sum">
            <div><small>Possédées</small><strong>{total}</strong></div>
            <div><small>Valeur</small><strong className="gold">{fmtEur(val?.value || 0)}</strong></div>
            {val?.costKnown ? (
              <div className="span2"><small>Payé {fmtEur(val.cost)} pour {val.costKnown} exemplaire{val.costKnown > 1 ? 's' : ''}</small>
                <strong className={val.costedValue - val.cost >= 0 ? 'up' : 'down'}>{val.costedValue - val.cost >= 0 ? '+' : ''}{fmtEur(val.costedValue - val.cost)}</strong></div>
            ) : null}
          </div>
          {baseVariants[0] && unitPrice(pe, baseVariants[0].key, baseVariants[0].type, settings.priceField) != null && priceSource(pe, baseVariants[0].key, baseVariants[0].type, settings.priceField) === 'cm' ? (
            <p className="intl-note muted small"><b>TL</b><span>Aucun prix FR pour cette carte : prix Cardmarket toutes langues.{fr && !fr.none ? '' : ' Tu peux saisir un prix manuel dans une variante si tu connais le prix FR.'}</span></p>
          ) : null}
          <h3 className="sub">Variantes <small>{PRICE_FIELDS[settings.priceField].short} Cardmarket · cartes FR</small></h3>
          <ul className="variants">
            {variants.map((v) => {
              const q = entry?.q?.[v.key] || 0;
              const manual = entry?.mp?.[v.key];
              const unit = manual ?? unitPrice(pe, v.key, v.type, settings.priceField);
              const copies = (entry?.c || []).filter((c) => c.vk === v.key);
              const open = openVk === v.key;
              return (
                <li key={v.key} className={`variant ${q ? 'has' : ''}`}>
                  <div className="vrow">
                    <button className="vname" onClick={() => setOpenVk(open ? null : v.key)} aria-expanded={open}>
                      <i className={`pip ${v.type}`} />
                      <span>{v.label}</span>
                      <em>{unit != null ? fmtEur(unit) : 'Prix inconnu'}{manual != null ? ' · manuel' : unit != null ? SRC[priceSource(pe, v.key, v.type, settings.priceField)] || '' : ''}</em>
                      <Icon name="chevron" size={16} className={`chev ${open ? 'open' : ''}`} />
                    </button>
                    <Stepper value={q} onChange={(n) => {
                      const lost = n < q ? copies.slice(n).filter((c) => c.gc || paidOf(c) != null) : [];
                      if (lost.length) { setAskDrop({ v, n, lost }); setAskPrice(null); return; }
                      setQty(card, v, n); setAskPrice(n > q ? v.key : null);
                    }} label={`Quantité ${v.label}`} />
                  </div>
                  {q ? <OriginLine copies={copies.slice(0, q)} qty={q} unit={unit} settings={settings} /> : null}
                  {askDrop?.v.key === v.key ? (
                    <div className="drop-ask" role="alertdialog" aria-label="Confirmer le retrait">
                      <p>Retirer {askDrop.lost.map((c) => (c.gc ? `l'exemplaire ${c.gc} ${gradeInfo(c).shown}`.trim() : `l'exemplaire payé ${fmtEur(paidOf(c))}`)).join(' et ')} ? Ses détails seront effacés.</p>
                      <div className="row-end">
                        <button className="btn small ghost" onClick={() => setAskDrop(null)}>Garder</button>
                        <button className="btn small danger" onClick={() => { setQty(card, askDrop.v, askDrop.n); setAskDrop(null); }}>Retirer</button>
                      </div>
                    </div>
                  ) : null}
                  {askPrice === v.key ? (
                    <form className="paid-ask" onSubmit={(e) => {
                      e.preventDefault();
                      const val = new FormData(e.currentTarget).get('bp');
                      if (val !== '' && val != null && +val >= 0) addPaidCopy(card, v, val);
                      setAskPrice(null);
                    }}>
                      <label><span>Prix payé ?</span><small>vide = booster · 0 = pas payé</small></label>
                      <input name="bp" type="number" inputMode="decimal" min="0" step="0.01" placeholder="€" autoFocus />
                      <button className="btn small primary" type="submit">OK</button>
                      <button className="btn small ghost" type="button" onClick={() => setAskPrice(null)}>Booster</button>
                    </form>
                  ) : null}
                  {open ? (
                    <div className="vmore">
                      {manual == null && unit != null ? <p className="muted small">{priceNote(pe, v.key, v.type, settings.priceField)}</p> : null}
                      {copies.map((c) => (
                        <button key={c.id} className="copy" onClick={() => setEditing({ variant: v, copy: c })}>
                          <span>{c.gc ? `${c.gc} ${gradeInfo(c).shown}${gradeInfo(c).w ? ` ${gradeInfo(c).w}` : ''}` : CONDITIONS.find((x) => x.k === c.cond)?.label || 'Exemplaire'}</span>
                          <span className="muted">
                            <CopyOrigin c={c} value={copyValue(c, unit, settings)} />{c.bd ? ` le ${new Date(c.bd).toLocaleDateString('fr-FR')}` : ''}{c.note ? ` · ${c.note}` : ''}
                          </span>
                          <Icon name="edit" size={16} />
                        </button>
                      ))}
                      <button className="btn ghost small" onClick={() => setEditing({ variant: v, copy: { cond: 'NM' } })}>
                        <Icon name="plus" size={16} /> Détailler un exemplaire
                      </button>
                      <label className="field inline">
                        <span>Prix manuel (€)</span>
                        <input type="number" inputMode="decimal" min="0" step="0.01" placeholder="Auto"
                          defaultValue={manual ?? ''} onBlur={(e) => setManualPrice(card, v, e.target.value)} />
                      </label>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
          {!customOpen ? (
            <button className="link-btn add-variant" onClick={() => setCustomOpen(true)}><Icon name="plus" size={14} /> Autre variante (tampon, erreur…)</button>
          ) : (
          <form className="custom-variant" onSubmit={(e) => {
            e.preventDefault();
            if (!customLabel.trim()) return;
            const v = customVariant(customLabel.trim());
            addCustomVariant(card, v); setOpenVk(v.key); setCustomLabel(''); setCustomOpen(false);
          }}>
            <input autoFocus value={customLabel} onChange={(e) => setCustomLabel(e.target.value)} placeholder="Nom de la variante (tampon, erreur…)" aria-label="Nom de la variante" />
            <button className="btn ghost small" type="submit" disabled={!customLabel.trim()}><Icon name="plus" size={16} /> Ajouter</button>
          </form>
          )}
          {editing ? (
            <CopyForm card={card} {...editing} onClose={() => setEditing(null)} />
          ) : null}
        </div>
      </div>
      {fr?.h?.filter((x) => x != null).length >= 2 ? <FrChart key={`f${card.id}`} fr={fr} /> : null}
      <CardActions key={`a${card.id}`} card={card} entry={entry} base={baseVariants[0]} variants={baseVariants} pe={pe} settings={settings} cm={cm} />
      <Nicknames key={`n${card.id}`} card={card} />

    </div>
  );
}

/** Lien de vérification du certificat sur le site de la société de gradation, quand il existe. */
export function certUrl(gc, n) {
  const id = String(n || '').trim();
  if (!/^[\w-]{5,}$/.test(id)) return null;
  if (gc === 'PSA') return `https://www.psacard.com/cert/${id}`;
  if (gc === 'CGC') return `https://www.cgccards.com/certlookup/${id}/`;
  return null;
}

function CopyForm({ card, variant, copy, onClose }) {
  const [c, setC] = useState({ cond: 'NM', ...copy });
  const [graded, setGraded] = useState(!!copy.gc);
  const up = (k) => (e) => setC({ ...c, [k]: e.target.value });
  const gc = c.gc || 'PSA';
  const scale = GRADE_SCALES[gc];
  const defG = (sc) => sc.find((g) => g.k === '10') || sc[0]; // par défaut : le 10 simple (Gem Mint)
  const gk = scale ? (c.gn || c.gk ? gradeInfo({ ...c, gc }).k : defG(scale).k) : '';
  // Changer de société garde la note si elle existe dans la nouvelle échelle, sinon prend la plus proche
  const setCompany = (e) => {
    const next = e.target.value, sc = GRADE_SCALES[next];
    if (!sc) { setC({ ...c, gc: next, gk: undefined }); return; }
    const cur = c.gn || c.gk ? gradeInfo({ ...c, gc }).n : 10;
    const pick = sc.find((g) => g.k === gk) || [...sc].filter((g) => !g.l || g.l === 'silver').sort((a, b) => Math.abs(a.n - cur) - Math.abs(b.n - cur))[0] || defG(sc);
    setC({ ...c, gc: next, gk: pick.k, gn: pick.k === '10+' ? '10+' : String(pick.n) });
  };
  const setGrade = (e) => { const g = scale.find((x) => x.k === e.target.value); setC({ ...c, gk: g.k, gn: g.k === '10+' ? '10+' : String(g.n) }); };
  const save = (e) => {
    e.preventDefault();
    const out = {
      id: c.id, cond: graded ? null : c.cond, note: c.note?.trim() || undefined,
      bp: c.bp !== '' && c.bp != null && +c.bp >= 0 ? +(+c.bp).toFixed(2) : undefined, bd: c.bd || undefined,
      gc: graded ? gc : undefined, gn: graded ? (scale ? (gk === '10+' ? '10+' : String(scale.find((g) => g.k === gk).n)) : c.gn || undefined) : undefined,
      gk: graded && scale ? gk : undefined,
      gp: graded && c.gp ? +(+c.gp).toFixed(2) : undefined,
      gcn: graded && c.gcn ? String(c.gcn).trim() : undefined,
      gd: graded && c.gp ? (+c.gp === +copy.gp && copy.gd ? copy.gd : new Date().toLocaleDateString('fr-CA')) : undefined,
    };
    saveCopy(card, variant, out);
    onClose();
  };
  return (
    <form className="copy-form" onSubmit={save}>
      <h3 className="sub">{copy.id ? 'Modifier' : 'Nouvel'} exemplaire · {variant.label}</h3>
      <div className="seg small wrap">
        <button type="button" className={!graded ? 'on' : ''} onClick={() => setGraded(false)}>Brute</button>
        <button type="button" className={graded ? 'on' : ''} onClick={() => setGraded(true)}>Gradée</button>
      </div>
      {!graded ? (
        <div className="chips">
          {CONDITIONS.map((x) => (
            <button type="button" key={x.k} className={`chip ${c.cond === x.k ? 'on' : ''}`} onClick={() => setC({ ...c, cond: x.k })}>
              {x.k} <small>{x.label}</small>
            </button>
          ))}
        </div>
      ) : (
        <div className="grid3">
          <label className="field"><span>Société</span>
            <select value={gc} onChange={setCompany}>{GRADERS.map((g) => <option key={g}>{g}</option>)}</select>
          </label>
          <label className="field"><span>Note</span>
            {scale ? (
              <select value={gk} onChange={setGrade}>
                {scale.map((g) => <option key={g.k} value={g.k}>{g.k === '10+' ? '10+' : String(g.n).replace('.', ',')}{g.w ? ` · ${g.w}` : ''}{g.l === 'black' ? ' (Black Label)' : g.l === 'gold' && g.n >= 10 ? ' (Gold Label)' : ''}</option>)}
              </select>
            ) : <input value={c.gn || ''} onChange={up('gn')} placeholder="10" inputMode="decimal" />}
          </label>
          <label className="field"><span>Valeur (€)</span>
            <input type="number" inputMode="decimal" min="0" step="0.01" value={c.gp || ''} onChange={up('gp')} placeholder="Prix gradée" />
          </label>
          <label className="field span3"><span>N° de certificat {certUrl(c.gc || 'PSA', c.gcn) ? <a className="link-out" href={certUrl(c.gc || 'PSA', c.gcn)} target="_blank" rel="noreferrer">Vérifier <Icon name="external" size={12} /></a> : null}</span>
            <input value={c.gcn || ''} onChange={up('gcn')} placeholder="Ex. 84512367" inputMode="numeric" autoComplete="off" />
          </label>
          <p className="muted small span3">Sans valeur saisie, la carte est comptée au prix de la carte brute.</p>
        </div>
      )}
      <div className="grid2">
        <label className="field"><span>Prix d'achat (€) <small className="muted">vide = booster · 0 = pas payé</small></span>
          <input type="number" inputMode="decimal" min="0" step="0.01" value={c.bp ?? ''} onChange={up('bp')} />
        </label>
        <label className="field"><span>Date d'achat</span>
          <input type="date" value={c.bd || ''} onChange={up('bd')} />
        </label>
      </div>
      <label className="field"><span>Note</span>
        <input value={c.note || ''} onChange={up('note')} placeholder="Classeur bleu p.4, signée…" />
      </label>
      <div className="row-end">
        {copy.id ? (
          <button type="button" className="btn danger ghost" onClick={() => { deleteCopy(card.id, copy.id, true); onClose(); }}>
            <Icon name="trash" size={16} /> Supprimer
          </button>
        ) : null}
        <button type="button" className="btn ghost" onClick={onClose}>Annuler</button>
        <button type="submit" className="btn primary"><Icon name="check" size={16} /> Enregistrer</button>
      </div>
    </form>
  );
}

function CardActions({ card, entry, base, variants, pe, settings, cm }) {
  const [showCart, setShowCart] = useState(false);
  const wish = useApp((s) => s.coll.lists[`wish:${card.id}`]);
  const lists = useApp((s) => s.coll.lists);
  const cols = Object.values(lists).filter((l) => l.kind === 'col' && !l.del && l.rule?.type === 'manual');
  const [showCols, setShowCols] = useState(false);
  const wished = wish && !wish.del;
  const owned = Object.values(entry?.q || {}).some((n) => n > 0);
  const cur = base ? unitPrice(pe, base.key, base.type, settings.priceField) : null;
  const cartQty = (v) => { const l = lists[`cart:${card.id}:${v.key}`]; return l && !l.del ? l.qty || 1 : 0; };
  const inCart = (variants || []).reduce((s, v) => s + cartQty(v), 0);
  return (
    <div className="card-actions">
      <div className="action-row">
        <button className={`btn small ${wished ? 'on-wish' : 'ghost'}`} onClick={() => { setWish(card, base, !wished); if (!wished) priceFromDetail(card); }}>
          <Icon name="heart" size={18} fill={wished} /> <span>{wished ? 'Souhaitée' : 'Wishlist'}</span>
        </button>
        <button className={`btn small ${showCols ? 'on-wish' : 'ghost'}`} onClick={() => setShowCols(!showCols)}><Icon name="list2" size={18} /> <span>Collections</span></button>
        <button className={`btn small ${inCart || showCart ? 'on-wish' : 'ghost'}`} onClick={() => setShowCart(!showCart)}><Icon name="cart" size={18} /> <span>{inCart ? `Panier (${inCart})` : 'Panier'}</span></button>
        {owned ? (
          <button className={`btn small ${entry?.fs ? 'on-wish' : 'ghost'}`} onClick={() => setForSale(card, !entry?.fs)}><Icon name="tag" size={18} /> <span>{entry?.fs ? 'En vente' : 'À vendre'}</span></button>
        ) : null}
        <a className="btn small ghost cm-btn" href={cm} target="_blank" rel="noreferrer" aria-label="Voir sur Cardmarket, annonces françaises en état Good ou mieux" title="Annonces FR, état Good ou mieux"><Icon name="external" size={18} /> <span>Cardmarket</span></a>
      </div>
      {wished ? (
        <label className="field inline">
          <span>Prix cible (actuel : {cur != null ? fmtEur(cur) : '—'})</span>
          <input type="number" inputMode="decimal" min="0" step="0.01" placeholder="€" defaultValue={wish.target ?? ''} onBlur={(e) => setWishTarget(card.id, e.target.value)} />
        </label>
      ) : null}
      {showCart ? (
        <div className="col-picker">
          <p className="muted small">Variantes à acheter :</p>
          {(variants || []).map((v) => (
            <div key={v.key} className="cart-pick">
              <span><i className={`pip ${v.type}`} /> {v.label}</span>
              <Stepper value={cartQty(v)} onChange={(n) => setCart(card, v, n, card)} label={`Quantité au panier, ${v.label}`} />
            </div>
          ))}
        </div>
      ) : null}
      {showCols ? (
        <div className="col-picker">
          {cols.length ? cols.map((c) => {
            const has = (c.cards || []).some((x) => x.id === card.id);
            return (
              <label key={c.id} className="toggle small-toggle">
                <input type="checkbox" checked={has} onChange={() => toggleInCollection(c.id, card)} />
                <span><strong>{c.name}</strong></span>
              </label>
            );
          }) : <p className="muted small">Aucune collection manuelle. Crée-en une dans l'onglet Listes (les collections « Pokémon » se remplissent toutes seules).</p>}
        </div>
      ) : null}
    </div>
  );
}

/** Origine d'un exemplaire : booster (rien saisi), acheté (prix et plus-value) ou obtenu sans payer (0 €). */
function CopyOrigin({ c, value }) {
  const paid = paidOf(c);
  if (paid == null) return <span className="origin booster">Booster</span>;
  if (paid === 0) return <span className="origin free">0 € · pas payé</span>;
  const pv = value != null ? value - paid : null;
  return (
    <span className="origin bought">Acheté {fmtEur(paid)}
      {pv != null ? <b className={pv >= 0 ? 'up' : 'down'}> {pv >= 0 ? '+' : ''}{fmtEur(pv)}</b> : null}
    </span>
  );
}

/** Résumé sous une variante : combien d'exemplaires viennent de boosters, combien ont été achetés. */
function OriginLine({ copies, qty, unit, settings }) {
  let booster = qty - copies.length, free = 0, bought = 0, paid = 0, val = 0;
  for (const c of copies) {
    const p = paidOf(c);
    if (p == null) booster++;
    else if (p === 0) free++;
    else { bought++; paid += p; val += copyValue(c, unit, settings) || 0; }
  }
  const parts = [];
  if (booster) parts.push(<span key="b" className="origin booster">{booster} booster</span>);
  if (bought) parts.push(<span key="a" className="origin bought">{bought} acheté{bought > 1 ? 's' : ''} {fmtEur(paid)} <b className={val - paid >= 0 ? 'up' : 'down'}>{val - paid >= 0 ? '+' : ''}{fmtEur(val - paid)}</b></span>);
  if (free) parts.push(<span key="f" className="origin free">{free} à 0 €</span>);
  return <p className="origin-line">{parts}</p>;
}

/** Courbe du prix FR sur 30 jours (plus bas prix des annonces françaises Mint / Near Mint, relevé chaque jour). */
function FrChart({ fr }) {
  const ref = useRef(null);
  const [w, setW] = useState(320);
  const [hover, setHover] = useState(null);
  useEffect(() => {
    const el = ref.current; if (!el) return undefined;
    const ro = new ResizeObserver(() => setW(el.clientWidth)); ro.observe(el); setW(el.clientWidth);
    return () => ro.disconnect();
  }, []);
  const pts = useMemo(() => {
    const h = fr.h;
    const [dd, mm] = (fr.hd || '').split('/').map(Number);
    const now = new Date();
    let end = dd && mm ? new Date(now.getFullYear(), mm - 1, dd) : new Date(fr.d);
    if (end > now) end = new Date(end.getFullYear() - 1, end.getMonth(), end.getDate());
    const vals = h.filter((x) => x != null);
    return h.map((v, i) => {
      const date = new Date(end); date.setDate(end.getDate() - (h.length - 1 - i));
      if (v == null) return { i, v, date };
      const around = h.slice(Math.max(0, i - 3), i + 4).filter((x) => x != null).sort((a, b) => a - b);
      const med = around[around.length >> 1] ?? v;
      return { i, v, date, out: v < med * 0.7 || v > med * 1.6 };
    }).filter((p) => p.v != null || vals.length);
  }, [fr]);
  const H = 110, pl = 6, pr = 6, pt = 10, pb = 18;
  const vals = pts.filter((p) => p.v != null).map((p) => p.v);
  const vmin = Math.min(...vals), vmax = Math.max(...vals);
  if (vmax - vmin < Math.max(0.05, vmin * 0.03)) {
    return (
      <section className="fr-chart flat">
        <h3 className="sub fr-title">Prix FR sur 30 jours</h3>
        <p className="muted small">Stable à {fmtEur(vmax)} sur {vals.length} relevé{vals.length > 1 ? 's' : ''} (plus bas prix des annonces françaises Mint / Near Mint).</p>
      </section>
    );
  }
  const lo = Math.min(...vals) * 0.92, hi = Math.max(...vals) * 1.06;
  const x = (i) => pl + (i / Math.max(1, pts.length - 1)) * (w - pl - pr);
  const y = (v) => pt + (1 - (v - lo) / (hi - lo || 1)) * (H - pt - pb);
  let d = '', pen = false;
  for (const p of pts) { if (p.v == null) { pen = false; continue; } d += `${pen ? 'L' : 'M'}${x(p.i).toFixed(1)},${y(p.v).toFixed(1)}`; pen = true; }
  const hp = hover != null ? pts[hover] : null;
  const fmtD = (dt) => dt.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
  const move = (e) => {
    const r = ref.current.getBoundingClientRect();
    const i = Math.round(((e.clientX - r.left - pl) / (w - pl - pr)) * (pts.length - 1));
    setHover(Math.max(0, Math.min(pts.length - 1, i)));
  };
  return (
    <section className="fr-chart">
      <h3 className="sub fr-title">Prix FR sur 30 jours</h3>
      <p className="muted small fr-sub">Plus bas prix des annonces françaises Mint / Near Mint, relevé chaque jour · de {fmtEur(Math.min(...vals))} à {fmtEur(Math.max(...vals))}</p>
      <div className="chart" ref={ref} onPointerMove={move} onPointerDown={move} onPointerLeave={() => setHover(null)}>
        <svg width={w} height={H} role="img" aria-label={`Prix FR : ${vals.length} relevés, de ${fmtEur(Math.min(...vals))} à ${fmtEur(Math.max(...vals))}`}>
          <path d={d} className="ln worth" />
          {pts.filter((p) => p.out).map((p) => <circle key={p.i} cx={x(p.i)} cy={y(p.v)} r="3.5" className="dot-out" />)}
          {hp && hp.v != null ? (
            <g><line x1={x(hp.i)} x2={x(hp.i)} y1={pt} y2={H - pb} className="cross" /><circle cx={x(hp.i)} cy={y(hp.v)} r="4" className="dot worth" /></g>
          ) : null}
          <text x={pl} y={H - 4} className="axis">{fmtD(pts[0].date)}</text>
          <text x={w - pr} y={H - 4} className="axis" textAnchor="end">{fmtD(pts[pts.length - 1].date)}</text>
        </svg>
        {hp ? (
          <div className="tip" style={{ left: Math.min(Math.max(x(hp.i), 70), w - 70) }}>
            <b>{fmtD(hp.date)}</b><span>{hp.v != null ? fmtEur(hp.v) : 'aucune annonce'}</span>{hp.out ? <span className="muted">écarté du calcul</span> : null}
          </div>
        ) : null}
      </div>
      {pts.some((p) => p.out) ? <p className="muted small"><i className="dot-legend" /> relevé anormal, écarté de la tendance et de la moyenne</p> : null}
    </section>
  );
}

/** Surnoms de la carte : ceux de la liste PokeMonaca et les tiens, tous trouvables dans la recherche. */
function Nicknames({ card }) {
  const sd = useAsync(() => getSearchData().catch(() => null), []);
  const mine = useApp((s) => s.coll.lists[`nick:${card.id}`]);
  const known = nicknamesOf(card, card.set?.id || card.id.slice(0, card.id.lastIndexOf('-')), sd.data);
  const own = mine && !mine.del ? mine.a : '';
  const [edit, setEdit] = useState(false);
  const [txt, setTxt] = useState(own);
  useEffect(() => setTxt(own), [own]);
  return (
    <section className="nicknames">
      <p className="nick-line">
        <small className="muted">Surnoms</small>
        {known.map((n) => <span key={n} className="nick-chip">{n}</span>)}
        {own ? own.split(', ').map((n) => <span key={`m:${n}`} className="nick-chip mine">{n}</span>) : null}
        {!known.length && !own && !edit ? <span className="muted small">aucun</span> : null}
        {!edit ? <button className="link-btn" onClick={() => setEdit(true)}><Icon name={own ? 'edit' : 'plus'} size={14} /> {own ? 'Modifier mes surnoms' : 'Ajouter un surnom'}</button> : null}
      </p>
      {edit ? (
        <form className="custom-variant" onSubmit={(e) => { e.preventDefault(); setNicknames(card, txt); setEdit(false); }}>
          <input autoFocus value={txt} onChange={(e) => setTxt(e.target.value)} placeholder="Ex. Pikachu fête, ma préférée" aria-label="Mes surnoms, séparés par des virgules" />
          <button className="btn ghost small" type="submit">Enregistrer</button>
        </form>
      ) : null}
    </section>
  );
}

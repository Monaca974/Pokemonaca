import { useEffect, useMemo, useRef, useState } from 'react';
import { Sheet, CardImg, Stepper, Spinner, ErrorBox, Logo, FirstTip } from '../ui/bits.jsx';
import { displayNum, isBonus } from '../lib/order.js';
import Icon from '../ui/icons.jsx';
import { useAsync } from '../lib/hooks.js';
import { getCard, getSet, cardImage, getEnName, cardmarketCardUrl } from '../lib/tcgdex.js';
import { variantsOf, customVariant } from '../lib/variants.js';
import { firstEdEstimated, compactPrice, unitPrice, priceNote, priceSource, cardValue, paidOf, copyValue, CONDITIONS, GRADERS, GRADER_LABEL, GRADE_SCALES, gradeInfo, PRICE_FIELDS } from '../lib/value.js';
import { useApp, setQty, saveCopy, deleteCopy, setManualPrice, addCustomVariant, priceFromDetail, refreshFrPrices, settingsOf, setWish, setWishTarget, toggleInCollection, createCollection, setForSale, addPaidCopy, setNicknames, notePrice, bestPrice, frChecked } from '../lib/store.js';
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
  const carousel = <Carousel list={list} pos={pos} cardRef={cardRef} idx={idx} onGo={go} ord={cpos >= 0 && core?.length > 1 ? `${cpos + 1} / ${core.length}` : null} />;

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
      <button className="slab-back" onClick={onClose} aria-label="Fermer la fiche"><Icon name="close" size={20} /></button>
      <div className="slab-main">
        <span className="slab-name">{card?.name || cardRef.name} <b>{num}{official && /^\d+$/.test(String(card?.localId || '')) ? `/${official}` : ''}</b></span>
        <span className="slab-meta"><span>{setName}</span>{cardRef._where ? <span className="slab-where">{cardRef._where}</span> : bonus ? <span className="slab-where">Carte bonus, hors set</span> : null}</span>
      </div>
      <div className="slab-grade">
        {logo ? <Logo src={logo} alt={setName} className="slab-logo" fallback={abbr ? null : <strong>—</strong>} /> : <strong>{abbr || '—'}</strong>}
        {logo && abbr ? <small>{abbr}</small> : null}
        {(() => { const n = Object.values(entry?.q || {}).reduce((s, x) => s + (x > 0 ? x : 0), 0); return <span className={`own-tag ${n ? 'have' : ''}`}>{n ? `✓ ${n}` : 'manquante'}</span>; })()}
      </div>
    </div>
  );
}


/**
 * Carrousel : jusqu'à deux cartes de chaque côté, chacune gardée à l'écran d'une carte à l'autre (clé = carte).
 * Changer de carte ne fait que déplacer et agrandir les cartes déjà affichées : aucun rechargement visible.
 */
function Carousel({ list, pos, cardRef, idx, onGo, ord }) {
  const stage = useRef(null);
  const base = list && pos >= 0 ? list : [cardRef];
  const p = list && pos >= 0 ? pos : 0;
  const slots = [];
  for (let o = -2; o <= 2; o++) { const c = base[p + o]; if (c) slots.push({ c, o }); }
  const prev = base[p - 1], next = base[p + 1];

  // Reflet à la souris (ordinateur) : variables posées sur la scène, lues par la carte du centre
  const move = (e) => {
    if (e.pointerType === 'touch') return;
    const el = stage.current?.querySelector('.cslot.center .holo-card'); if (!el) return;
    const r = el.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
    if (x < 0 || x > 1 || y < 0 || y > 1) return;
    const st = stage.current.style;
    st.setProperty('--rx', `${(0.5 - y) * 14}deg`); st.setProperty('--ry', `${(x - 0.5) * 18}deg`);
    st.setProperty('--mx', `${x * 100}%`); st.setProperty('--my', `${y * 100}%`); st.setProperty('--bx', `${x * 100}%`);
  };
  const leave = () => { if (stage.current) { stage.current.style.setProperty('--rx', '0deg'); stage.current.style.setProperty('--ry', '0deg'); } };

  // Glisser : toutes les cartes suivent le doigt ; au lâcher, la voisine prend la place du centre en grandissant
  const t0 = useRef(null);
  const setDx = (dx) => {
    const st = stage.current; if (!st) return;
    st.classList.toggle('dragging', dx != null);
    st.style.setProperty('--dx', `${dx || 0}px`);
  };
  const ts = (e) => { const t = e.touches[0]; t0.current = { x: t.clientX, y: t.clientY, h: null }; };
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
      <div className="holo-stage" ref={stage} onPointerMove={move} onPointerLeave={leave}
        onTouchStart={ts} onTouchMove={tm} onTouchEnd={te} onTouchCancel={() => { t0.current = null; setDx(null); }}>
        {slots.map(({ c, o }) => (
          <div key={c.id} className={`cslot ${o === 0 ? 'center' : ''} ${Math.abs(o) > 1 ? 'far' : ''}`} style={{ '--o': o }}
            onClick={o ? () => onGo(c) : undefined} aria-hidden={o ? 'true' : undefined}>
            <div className="holo-card">
              <CardImg src={cardImage(c, 'high', idx)} fallback={cardImage(c, 'low', idx)} alt={o ? '' : c.name} label={`${c.name} · ${c.localId}`} eager className="big" />
              <div className="holo-shine" />
            </div>
          </div>
        ))}
      </div>
      {base.length > 1 ? (
        <div className="holo-pager">
          <button className="icon-btn" disabled={!prev} onClick={() => onGo(prev)} aria-label="Carte précédente"><Icon name="back" size={20} /></button>
          <span>{ord || ''}</span>
          <button className="icon-btn" disabled={!next} onClick={() => onGo(next)} aria-label="Carte suivante"><Icon name="chevron" size={20} /></button>
        </div>
      ) : null}
    </div>
  );
}

/** Carte pas encore possédée : la question en boutique est « combien ? », pas « combien elle me rapporte ». */
function PriceStat({ pe, variants, settings, mine, focus, wait, seen }) {
  const ps = variants.map((v) => ({ v, u: unitPrice(pe, v.key, v.type, settings.priceField) })).filter((x) => x.u != null);
  if (!ps.length) return <div><small>Prix</small><strong className="muted">—</strong></div>;
  // la version que tu as (s'il n'y en a qu'une), sinon la version principale
  const base = (focus && ps.find((x) => x.v.key === focus)) || ps.find((x) => x.v.key === variants[0]?.key) || ps[0];
  const src = priceSource(pe, base.v.key, base.v.type, settings.priceField);
  const lo = Math.min(...ps.map((x) => x.u)), hi = Math.max(...ps.map((x) => x.u));
  return (
    <div className="span2 price-stat">
      <small>Prix {PRICE_FIELDS[settings.priceField].short.toLowerCase()} · {base.v.label.toLowerCase()}</small>
      <strong className="gold">{fmtEur(base.u)} {src === 'cm' && wait ? <i className="intl-mark wait" title="Recherche du prix FR">… prix FR en cours</i> : <i className="intl-mark">{src === 'cm' ? (firstEdEstimated(pe, base.v.key) ? 'TL estimé' : 'TL') : src === 'fr~' ? 'FR estimé' : 'FR'}</i>}</strong>
      {seen ? <small className="muted">Hors ligne : prix vu le {new Date(seen).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })}</small> : null}
      {mine ? <small className="muted">C'est la valeur de ton exemplaire</small> : null}
      {ps.length > 1 && hi > lo ? <small className="muted">{ps.length} versions, de {fmtEur(lo)} à {fmtEur(hi)}</small> : null}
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
  useEffect(() => { notePrice(card); }, [card]);
  const live = useApp((s) => s.live?.[card.id]);
  const pe = useMemo(() => bestPrice(card.id, card) || {}, [card, fr, live]);
  const variants = useMemo(() => {
    const list = [...baseVariants, ...(entry?.cv || [])];
    for (const k of Object.keys(entry?.q || {})) {
      if (!list.some((v) => v.key === k) && entry.q[k] > 0) list.push({ key: k, label: entry.vl?.[k] || k, type: entry.vt?.[k] || 'normal' });
    }
    return list;
  }, [baseVariants, entry]);
  const val = entry ? cardValue(entry, pe, settings) : null;
  const total = Object.values(entry?.q || {}).reduce((s, n) => s + n, 0);
  // prix FR pas encore vérifié (en ligne) : « … » plutôt qu'un « TL » définitif ; hors ligne : date du prix gardé
  useApp((s) => s.frJob);
  const offlineNow = typeof navigator !== 'undefined' && navigator.onLine === false;
  const frWait = !offlineNow && !frChecked(card.id);
  const offSeen = offlineNow ? (fr?.d || Date.parse(card.pricing?.cardmarket?.updated || '') || null) : null;
  // un seul exemplaire, de la version principale, sans ajustement d'état : sa valeur EST le prix affiché, pas besoin de la répéter
  const heldKeys = Object.keys(entry?.q || {}).filter((k) => entry.q[k] > 0);
  const focus = heldKeys.length === 1 ? heldKeys[0] : null;
  const fv = baseVariants.find((v) => v.key === (focus || baseVariants[0]?.key));
  const baseU = fv ? unitPrice(pe, fv.key, fv.type, settings.priceField) : null;
  const sameAsBase = total === 1 && baseU != null && val && Math.abs((val.value || 0) - baseU) < 0.005;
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
            {card.rarity && !/^sans raret/i.test(card.rarity) ? <span>{card.rarity}</span> : null}
            {card.illustrator ? <span>Illus. {card.illustrator}</span> : null}
          </p>
          <div className="owned-sum">
            <PriceStat pe={pe} variants={baseVariants} settings={settings} mine={sameAsBase} focus={focus} wait={frWait} seen={offSeen} />
            {total && !sameAsBase ? <div className="span2"><small>{total > 1 ? `Tes ${total} exemplaires valent` : 'Ton exemplaire vaut'}</small><strong className="gold">{fmtEur(val?.value || 0)}</strong></div> : null}
            {val?.costKnown ? (
              <div className="span2"><small>Payé {fmtEur(val.cost)} pour {val.costKnown} exemplaire{val.costKnown > 1 ? 's' : ''}</small>
                <strong className={val.costedValue - val.cost >= 0 ? 'up' : 'down'}>{val.costedValue - val.cost >= 0 ? '+' : ''}{fmtEur(val.costedValue - val.cost)}</strong></div>
            ) : null}
          </div>
          {!frWait && baseVariants[0] && unitPrice(pe, baseVariants[0].key, baseVariants[0].type, settings.priceField) != null && priceSource(pe, baseVariants[0].key, baseVariants[0].type, settings.priceField) === 'cm' ? (
            <p className="intl-note muted small"><b>TL</b><span>{offlineNow && !fr ? 'Prix FR jamais vu pour cette carte : prix Cardmarket toutes langues.' : 'Aucun prix FR pour cette carte : prix Cardmarket toutes langues.'}{fr && !fr.none ? '' : ' Tu peux saisir un prix manuel dans une variante si tu connais le prix FR.'}</span></p>
          ) : null}
          {baseVariants[0] && priceSource(pe, baseVariants[0].key, baseVariants[0].type, settings.priceField) === 'fr~' ? (
            <FirstTip id="frest"><b>FR estimé</b> : pas de prix FR propre à cette version, l'app part du prix FR de la carte et applique l'écart observé sur Cardmarket.</FirstTip>
          ) : null}
          <h3 className="sub">Variantes <small>prix {PRICE_FIELDS[settings.priceField].short.toLowerCase()} Cardmarket, FR quand il existe</small></h3>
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
                      <em>{unit != null ? fmtEur(unit) : 'Prix inconnu'}{manual != null ? ' · manuel' : unit != null ? `${SRC[priceSource(pe, v.key, v.type, settings.priceField)] || ''}${firstEdEstimated(pe, v.key) ? ', estimé (écart 1re édition)' : ''}` : ''}</em>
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
                      {copies.map((c) => (editing?.copy?.id === c.id ? (
                        <CopyForm key={`f${c.id}`} card={card} {...editing} onClose={() => setEditing(null)} />
                      ) : (
                        <button key={c.id} className="copy" onClick={() => setEditing({ variant: v, copy: c })}>
                          <span>{c.gc ? `${c.gc} ${gradeInfo(c).shown}${gradeInfo(c).w ? ` ${gradeInfo(c).w}` : ''}` : CONDITIONS.find((x) => x.k === c.cond)?.label || 'Exemplaire'}</span>
                          <span className="muted">
                            <CopyOrigin c={c} value={copyValue(c, unit, settings)} />{c.bd ? ` le ${new Date(c.bd).toLocaleDateString('fr-FR')}` : ''}{c.note ? ` · ${c.note}` : ''}
                          </span>
                          <Icon name="edit" size={16} />
                        </button>
                      )))}
                      {editing && !editing.copy.id && editing.variant.key === v.key ? (
                        <CopyForm key={`new${v.key}`} card={card} {...editing} onClose={() => setEditing(null)} />
                      ) : (
                        <button className="btn ghost small" onClick={() => setEditing({ variant: v, copy: { cond: 'NM' } })}>
                          <Icon name="plus" size={16} /> Détailler un exemplaire
                        </button>
                      )}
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
        </div>
      </div>
      {fr?.h?.filter((x) => x != null).length >= 2 ? <FrFold key={`f${card.id}`} fr={fr} /> : null}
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
  const formRef = useRef(null);
  useEffect(() => { formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }, []);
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
    <form className="copy-form" onSubmit={save} ref={formRef}>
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
            <select value={gc} onChange={setCompany}>{GRADERS.map((g) => <option key={g} value={g}>{GRADER_LABEL[g] || g}</option>)}</select>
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
  const wish = useApp((s) => s.coll.lists[`wish:${card.id}`]);
  const lists = useApp((s) => s.coll.lists);
  const cols = Object.values(lists).filter((l) => l.kind === 'col' && !l.del && l.rule?.type === 'manual');
  const [showCols, setShowCols] = useState(false);
  const [newName, setNewName] = useState('');
  const wished = wish && !wish.del;
  const inCol = cols.filter((c) => (c.cards || []).some((x) => x.id === card.id)).length;
  const createWith = () => { const n = newName.trim(); if (!n) return; const id = createCollection({ name: n }); toggleInCollection(id, card); setNewName(''); };
  const owned = Object.values(entry?.q || {}).some((n) => n > 0);
  const cur = base ? unitPrice(pe, base.key, base.type, settings.priceField) : null;
  return (
    <div className="card-actions">
      <div className="action-row">
        <button className={`btn small ${wished ? 'on-wish' : 'ghost'}`} onClick={() => { setWish(card, base, !wished); if (!wished) priceFromDetail(card); }}>
          <Icon name="heart" size={18} fill={wished} /> <span>{wished ? 'Souhaitée' : 'Wishlist'}</span>
        </button>
        {owned ? (
          <button className={`btn small ${entry?.fs ? 'on-wish' : 'ghost'}`} onClick={() => setForSale(card, !entry?.fs)}><Icon name="tag" size={18} /> <span>{entry?.fs ? 'En vente' : 'À vendre'}</span></button>
        ) : null}
        <a className="btn small ghost cm-btn" href={cm} target="_blank" rel="noreferrer" aria-label="Voir sur Cardmarket, annonces françaises en état Good ou mieux" title="Annonces FR, état Good ou mieux"><Icon name="external" size={18} /> <span>Cardmarket</span></a>
        <button className={`btn small ${showCols || inCol ? 'on-wish' : 'ghost'}`} onClick={() => setShowCols(!showCols)} aria-expanded={showCols}><Icon name="list2" size={18} /> <span>{inCol ? `Listes (${inCol})` : 'Listes'}</span></button>
      </div>
      {wished ? (
        <label className="field inline">
          <span>Prix cible (actuel : {cur != null ? fmtEur(cur) : '—'})</span>
          <input type="number" inputMode="decimal" min="0" step="0.01" placeholder="€" defaultValue={wish.target ?? ''} onBlur={(e) => setWishTarget(card.id, e.target.value)} />
        </label>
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
          }) : null}
          <form className="col-new" onSubmit={(e) => { e.preventDefault(); createWith(); }}>
            <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Nouvelle liste, ex. « Classeur Kanto »" aria-label="Nom de la nouvelle liste" enterKeyHint="done" />
            <button className="btn small" type="submit" disabled={!newName.trim()}><Icon name="plus" size={16} /> Créer</button>
          </form>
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
// Un seul prix en gros (celui de la version) ; l'historique FR tient en une ligne, la courbe s'ouvre au toucher.
function FrFold({ fr }) {
  const [open, setOpen] = useState(false);
  const vals = fr.h.filter((x) => x != null).sort((a, b) => a - b);
  // fourchette sans les relevés aberrants (10 % de chaque côté quand il y a assez de points)
  const cut = vals.length >= 10 ? Math.floor(vals.length * 0.1) : 0;
  const lo = vals[cut], hi = vals[vals.length - 1 - cut];
  const range = hi - lo < Math.max(0.05, lo * 0.03) ? fmtEur(hi) : `${fmtEur(lo)} – ${fmtEur(hi)}`;
  return (
    <section className={`fr-fold ${open ? 'open' : ''}`}>
      <button className="fr-fold-btn" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span>Plus bas FR sur 30 jours <strong>{range}</strong></span>
        <Icon name="chevron" size={18} />
      </button>
      {open ? <FrChart fr={fr} folded /> : null}
    </section>
  );
}

function FrChart({ fr, folded }) {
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
  const H = 120, pl = 6, pr = 6, pt = 14, pb = 18;
  const vals = pts.filter((p) => p.v != null).map((p) => p.v);
  const kept = pts.filter((p) => p.v != null && !p.out).map((p) => p.v);
  const vmin = Math.min(...vals), vmax = Math.max(...vals);
  if (vmax - vmin < Math.max(0.05, vmin * 0.03)) {
    return (
      <section className="fr-chart flat">
        {folded ? null : <h3 className="sub fr-title">Plus bas prix FR, 30 jours</h3>}
        <p className="muted small">Stable à {fmtEur(vmax)} sur {vals.length} relevé{vals.length > 1 ? 's' : ''} (plus bas prix des annonces françaises Mint / Near Mint).</p>
      </section>
    );
  }
  const lo = Math.min(...vals) * 0.92, hi = Math.max(...vals) * 1.06;
  const x = (i) => pl + (i / Math.max(1, pts.length - 1)) * (w - pl - pr);
  const y = (v) => pt + (1 - (v - lo) / (hi - lo || 1)) * (H - pt - pb);
  let d = '', pen = false;
  for (const p of pts) { if (p.v == null || p.out) continue; d += `${pen ? 'L' : 'M'}${x(p.i).toFixed(1)},${y(p.v).toFixed(1)}`; pen = true; }
  const kmin = Math.min(...(kept.length ? kept : vals)), kmax = Math.max(...(kept.length ? kept : vals));
  const hp = hover != null ? pts[hover] : null;
  const fmtD = (dt) => dt.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
  const move = (e) => {
    const r = ref.current.getBoundingClientRect();
    const i = Math.round(((e.clientX - r.left - pl) / (w - pl - pr)) * (pts.length - 1));
    setHover(Math.max(0, Math.min(pts.length - 1, i)));
  };
  return (
    <section className="fr-chart">
      {folded ? null : <h3 className="sub fr-title">Plus bas prix FR, 30 jours</h3>}
      <p className="muted small fr-sub">Annonces françaises Mint / Near Mint, un relevé par jour (différent du prix tendance de la ligne de version)</p>
      <div className="chart" ref={ref} onPointerMove={move} onPointerDown={move} onPointerLeave={() => setHover(null)}>
        <svg width={w} height={H} role="img" aria-label={`Prix FR : ${vals.length} relevés, de ${fmtEur(Math.min(...vals))} à ${fmtEur(Math.max(...vals))}`}>
          <path d={d} className="ln worth" />
          {pts.filter((p) => p.out).map((p) => <circle key={p.i} cx={x(p.i)} cy={y(p.v)} r="3.5" className="dot-out" />)}
          {hp && hp.v != null ? (
            <g><line x1={x(hp.i)} x2={x(hp.i)} y1={pt} y2={H - pb} className="cross" /><circle cx={x(hp.i)} cy={y(hp.v)} r="4" className="dot worth" /></g>
          ) : null}
          <text x={w - pr} y={y(kmax) - 4} className="axis val" textAnchor="end">{fmtEur(kmax)}</text>
          <text x={w - pr} y={y(kmin) + 12} className="axis val" textAnchor="end">{fmtEur(kmin)}</text>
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

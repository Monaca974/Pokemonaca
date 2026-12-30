import { useEffect, useMemo, useRef, useState } from 'react';
import { useAsync, go, money, MASK, usePref } from '../lib/hooks.js';
import { getSet, getCard, cardImage } from '../lib/tcgdex.js';
import { pool } from '../lib/tcgdexCore.js';
import { variantsOf } from '../lib/variants.js';
import { orderKey, cmpOrder, displayNum, versionCat, isBonus } from '../lib/order.js';
import { setIdOf } from '../lib/tcgdexCore.js';
import { compactPrice, unitPrice, priceSource, cardValue, qtyOf, PRICE_FIELDS } from '../lib/value.js';
import { useApp, settingsOf, addQty, priceFromDetail, refreshFrPrices, setCart, addManyToCart, setBoosters, setBoosterPrice, undoLast, getApp, notePrice, bestPrice, clearUndo, ensureFrPrices, frChecked, snapshotCards, restoreCards } from '../lib/store.js';
import { useCostPrefs, costOf, CostControls, CostSummary } from './Cost.jsx';

const withFr = (pe, fr) => (fr ? { ...pe, fr } : pe);
import { fmtEur, fmtInt, cmpLocal, year, pctDone, pctLabel } from '../lib/format.js';
import { Logo, Segmented, Spinner, ErrorBox, Sheet, CardImg, Stepper, FirstTip } from '../ui/bits.jsx';
import CardTile from '../ui/CardTile.jsx';
import Icon from '../ui/icons.jsx';
import { toast } from '../lib/toast.js';
import Binder from './Binder.jsx';
import InfoTip from '../ui/InfoTip.jsx';
import { CompleteTag, isComplete } from '../ui/Complete.jsx';

const LSK = 'pm.view';

/** Rond autour du pourcentage : il se ferme à 100 %. */
function ProgressRing({ value, max, children }) {
  const r = 27, c = 2 * Math.PI * r;
  const f = max ? Math.min(1, value / max) : 0;
  return (
    <span className="pring" role="img" aria-label={`${value} cartes sur ${max}`}>
      <svg viewBox="0 0 64 64" aria-hidden="true">
        <circle className="pring-track" cx="32" cy="32" r={r} />
        {f > 0 ? <circle className={`pring-fill ${f < 0.03 ? 'thin' : ''}`} cx="32" cy="32" r={r} strokeDasharray={`${Math.max(c * f, 2)} ${c}`} transform="rotate(-90 32 32)" /> : null}
      </svg>
      <span className="pring-val">{children}</span>
    </span>
  );
}

// Versions courantes d'abord ; tampons de magasins et exclusivités regroupés à part (toujours choisissables)
const COMMON_V = /^(normale?|reverse|holo|1re|sans ombre|illimit|copyright|©|édition|cosmos|poké ?ball|master ?ball|énergie)/i;
const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
/** Options d'un sélecteur de versions, groupées. */
export function VersionOptions({ list }) {
  const common = list.filter((v) => COMMON_V.test(v.label) && !/gamestop|eb games|target|walmart|staff|prerelease|stamp|tampon|snowflake|together|best buy|pokémon center/i.test(v.label));
  const special = list.filter((v) => !common.includes(v));
  return (
    <>
      {common.map((v) => <option key={v.value} value={v.value}>{cap(v.label)}</option>)}
      {special.length ? <optgroup label="Tampons et exclusivités">{special.map((v) => <option key={v.value} value={v.value}>{cap(v.label)}</option>)}</optgroup> : null}
    </>
  );
}

/** Version en deux ou trois lettres, pour les compteurs de la vue Liste. */
export function vAbbr(v) {
  const l = v.label || '';
  if (/1re|first/i.test(l)) return '1re';
  if (/sans ombre|shadowless/i.test(l)) return 'SO';
  if (/illimit|unlimited/i.test(l)) return 'Ill.';
  if (/copyright|©/i.test(l)) { const m = l.match(/(\d{2})(?!.*\d)/); return `©${m ? m[1] : ''}`; }
  if (/tampon|stamp|logo/i.test(l)) return 'Tamp.';
  if (v.type === 'reverse' || /reverse/i.test(l)) return 'Rev.';
  if (v.type === 'holo' || /holo/i.test(l)) return 'Holo';
  return 'Norm.';
}

export default function SetView({ id, idx, openCard }) {
  const children = idx?.[id]?.children || [];
  const { data: groups, error, loading, reload } = useAsync(async () => {
    // le set principal est indispensable ; un sous-set manquant (hors ligne) n'empêche pas d'afficher le reste
    const [main, ...subs] = await Promise.allSettled([id, ...children].map((sid) => getSet(sid)));
    if (main.status === 'rejected') throw main.reason;
    return [main.value, ...subs.filter((r) => r.status === 'fulfilled').map((r) => r.value)].filter(Boolean);
  }, [id, children.join(',')]);
  const set = groups?.[0] || null;
  const allCards = useMemo(() => (groups || []).flatMap((g) => g.cards.map((c) => ({ ...c, g: g.id }))), [groups]);
  const cards = useApp((s) => s.coll.cards);
  const prices = useApp((s) => s.prices);
  const frJob = useApp((s) => s.frJob);
  const live = useApp((s) => s.live);
  const settings = useApp(settingsOf);
  const [view, setView] = useState(() => localStorage.getItem(LSK) || 'grid');
  const [filter, setFilter] = useState('all');
  const [version, setVersion] = useState('');
  const [sort, setSort] = useState('num');
  const [details, setDetails] = useState({});
  const [quick, setQuick] = useState(false);
  const [entering, setEntering] = useState(false); // séance classeur : un toucher sur une carte = +1
  const [lastAdd, setLastAdd] = useState(null);   // dernier ajout de la séance (affiché dans la barre du bas)
  const stack = useRef([]);                       // ajouts de la séance, pour annuler l'un après l'autre
  const [sessN, setSessN] = useState(0);
  const [bpage, setBpage] = useState(0), [bpages, setBpages] = useState(1); // séance en vue classeur : page physique
  useEffect(() => {
    document.body.classList.toggle('entry-session', entering);
    if (!entering) { setLastAdd(null); stack.current = []; setSessN(0); }
    // Échap ferme la séance (ordinateur)
    const esc = (e) => { if (e.key === 'Escape' && entering && !document.querySelector('.sheet')) setEntering(false); };
    window.addEventListener('keydown', esc);
    return () => { document.body.classList.remove('entry-session'); window.removeEventListener('keydown', esc); };
  }, [entering]);
  // barre Mode saisie / Saisie rapide : se cache quand on descend dans la grille, revient dès qu'on remonte
  const [dockAway, setDockAway] = useState(false);
  useEffect(() => {
    if (entering) { setDockAway(false); return undefined; }
    let last = window.scrollY, acc = 0;
    const on = () => {
      const y = window.scrollY, d = y - last; last = y;
      acc = Math.sign(d) === Math.sign(acc) ? acc + d : d;
      if (y < 80) setDockAway(false);
      else if (acc > 24) setDockAway(true);
      else if (acc < -12) setDockAway(false);
    };
    window.addEventListener('scroll', on, { passive: true });
    return () => window.removeEventListener('scroll', on);
  }, [entering]);
  const [showOpts, setShowOpts] = useState(false);
  const [costOpen, setCostOpen] = useState(false);
  const [picking, setPicking] = useState(false);
  const [boostOpen, setBoostOpen] = useState(false);
  const [mini, setMini] = useState(false);
  useEffect(() => {
    const f = () => setMini(window.scrollY > 120);
    window.addEventListener('scroll', f, { passive: true }); f();
    return () => window.removeEventListener('scroll', f);
  }, []);
  const lists = useApp((s) => s.coll.lists);
  const inCart = useMemo(() => {
    const m = {};
    for (const l of Object.values(lists)) if (l.kind === 'cart' && !l.del) m[l.id] = (m[l.id] || 0) + (l.qty || 1);
    return m;
  }, [lists]);

  useEffect(() => { try { localStorage.setItem(LSK, view); } catch { /* rien */ } }, [view]);
  // sets ouverts ces 30 derniers jours : gardés hors ligne eux aussi
  useEffect(() => {
    try { const r = JSON.parse(localStorage.getItem('pm.recentSets') || '{}'); r[id] = Date.now(); localStorage.setItem('pm.recentSets', JSON.stringify(r)); } catch { /* rien */ }
  }, [id]);

  // Charge en arrière-plan le détail des cartes (variantes + prix), depuis le cache si possible.
  useEffect(() => {
    if (!allCards.length) return;
    let stop = false;
    let buf = {};
    const flush = () => { if (!stop && Object.keys(buf).length) { const b = buf; buf = {}; setDetails((d) => ({ ...d, ...b })); } };
    const timer = setInterval(flush, 400);
    setDetails({});
    pool(allCards, 4, async (c) => {
      if (stop) return;
      const d = await getCard(c.id);
      if (d) { buf[c.id] = d; notePrice(d); if (qtyOf(cards[c.id])) priceFromDetail(d); }
    }).then(() => { flush(); clearInterval(timer); });
    return () => { stop = true; clearInterval(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allCards]);

  // prix FR des cartes du set (une fois les détails chargés) : les tuiles affichent le vrai prix FR sans ouvrir chaque fiche
  const detailCount = Object.keys(details).length;
  useEffect(() => {
    if (!allCards.length || detailCount < allCards.length) return;
    ensureFrPrices(allCards.map((c) => c.id));
  }, [detailCount, allCards]);

  const info = useMemo(() => {
    if (!allCards.length) return null;
    const rows = allCards.map((c) => {
      const d = details[c.id];
      const vars = d ? variantsOf(d) : null;
      const pe = d ? bestPrice(c.id, d) : null;
      const base = vars?.[0];
      const unit = base ? unitPrice(pe, base.key, base.type, settings.priceField) : null;
      const cm = unit != null && priceSource(pe, base.key, base.type, settings.priceField) === 'cm';
      // prix toutes langues : « TL » seulement une fois sûr qu'il n'y a pas de prix FR, sinon « … » (vérification en cours)
      const intl = cm ? (frChecked(c.id) ? true : 'wait') : false;
      const e = cards[c.id];
      const q = qtyOf(e);
      const cv = q ? cardValue(e, prices[c.id] || pe || {}, settings) : null;
      const value = cv ? cv.value : 0;
      const ownedVariants = vars ? vars.filter((v) => e?.q?.[v.key] > 0).length : 0;
      const partial = q > 0 && !!vars && vars.some((v) => !(e?.q?.[v.key] > 0));
      // tuile d'une carte possédée dans une autre version que la principale : prix de la version qu'on a
      let tileUnit = unit, tileIntl = intl;
      if (q && vars && !(e?.q?.[vars[0].key] > 0)) {
        const v = vars.find((x) => e?.q?.[x.key] > 0);
        const u2 = v ? unitPrice(pe, v.key, v.type, settings.priceField) : null;
        if (u2 != null) { tileUnit = u2; tileIntl = priceSource(pe, v.key, v.type, settings.priceField) === 'cm' ? (frChecked(c.id) ? true : 'wait') : false; }
      }
      const dn = displayNum(c.g, c.localId);
      const t = dn === c.localId ? c : { ...c, localId: dn };
      return { c, t, d, vars, pe, unit, intl, tileUnit, tileIntl, e, q, value, cv, ownedVariants, partial, key: orderKey(id, children, c.g, c.localId) };
    });
    const owned = rows.filter((r) => r.q > 0);
    const core = rows.filter((r) => !isBonus(r.c.id));
    const loaded = core.filter((r) => r.vars);
    const bonus = rows.filter((r) => isBonus(r.c.id));
    return {
      rows,
      total: core.length,
      bonus: bonus.length,
      bonusOwned: bonus.filter((r) => r.q > 0).length,
      owned: owned.filter((r) => !isBonus(r.c.id)).length,
      copies: owned.reduce((s, r) => s + r.q, 0),
      value: owned.reduce((s, r) => s + r.value, 0),
      boosterValue: owned.reduce((s, r) => s + r.cv.boosterValue, 0),
      boosterCards: owned.reduce((s, r) => s + r.cv.booster, 0),
      cost: owned.reduce((s, r) => s + r.cv.cost, 0),
      costedValue: owned.reduce((s, r) => s + r.cv.costedValue, 0),
      masterTotal: loaded.reduce((s, r) => s + r.vars.length, 0),
      masterOwned: loaded.reduce((s, r) => s + r.ownedVariants, 0),
      masterReady: loaded.length === core.length,
    };
  }, [set, details, cards, prices, live, settings, frJob]);
  // astuce du set : choisie une fois pour la visite (elle ne change pas pendant qu'on la lit), une seule à la fois
  const tipRef = useRef(null);
  const tipSeen = (id) => { try { return JSON.parse(localStorage.getItem(`pm.pref.tip.${id}`) || 'false'); } catch { return false; } };
  const tipNow = (() => {
    if (tipRef.current === 'none') return null;
    if (tipRef.current && !tipSeen(tipRef.current)) return tipRef.current;
    if (tipRef.current) return null; // fermée : la suivante viendra à la prochaine visite
    if (!info) return null;
    // choisie une seule fois, à l'ouverture : une astuce qui apparaît plus tard ferait sauter la grille
    const cand = [info.rows.some((r) => r.intl === true) && 'tl', info.bonus && 'bonus', info.rows.some((r) => r.partial) && 'incompletes'].filter(Boolean).find((id) => !tipSeen(id));
    tipRef.current = cand || 'none';
    return cand || null;
  })();

  // Versions présentes dans le set (filtre, séance et saisie rapide partagent la même liste)
  const { versions, baseLabel } = useMemo(() => {
    const m = new Map();
    for (const r of info?.rows || []) for (const v of r.vars || []) { const k = versionCat(v); if (!m.has(k.id)) m.set(k.id, k.label); }
    // version de base : si c'est la même pour toutes les cartes, on la nomme (« Holo avec logo 30 ans »)
    const bases = new Set((info?.rows || []).filter((r) => r.vars?.length && !isBonus(r.c.id)).map((r) => r.vars[0].label));
    return { versions: [...m.entries()].map(([value, label]) => ({ value, label })), baseLabel: bases.size === 1 ? [...bases][0] : null };
  }, [info]);

  // séance : la liste filtrée est figée (une carte ajoutée ne disparaît pas sous le doigt)
  const frozen = useRef(null);
  useEffect(() => { if (!entering) frozen.current = null; }, [entering]);
  const shown = useMemo(() => {
    if (!info) return [];
    const sig = `${filter}|${version}|${sort}`;
    if (entering && frozen.current?.sig === sig) {
      const byId = new Map(info.rows.map((x) => [x.c.id, x]));
      const rows = frozen.current.ids.map((id) => byId.get(id)).filter(Boolean);
      return rows.length ? [{ g: groups[0], rows }] : [];
    }
    let r = info.rows;
    const has = (x, own) => (x.vars || []).some((v) => versionCat(v).id === version && (own == null || (x.e?.q?.[v.key] > 0) === own));
    if (version) {
      r = r.filter((x) => (filter === 'owned' ? has(x, true) : filter === 'missing' ? has(x, false) : has(x)));
    } else {
      if (filter === 'owned') r = r.filter((x) => x.q > 0);
      if (filter === 'missing') r = r.filter((x) => !x.q);
    }
    if (filter === 'partial') r = r.filter((x) => x.partial);
    const rows = [...r].sort((a, b) => (sort === 'price' ? (b.unit || 0) - (a.unit || 0) : cmpOrder(a.key, b.key)));
    if (entering) frozen.current = { sig, ids: rows.map((x) => x.c.id) };
    return rows.length ? [{ g: groups[0], rows }] : [];
  }, [info, filter, version, sort, groups, entering]);

  const meta = idx?.[id];
  const total = info ? info.total : 0;
  const isEn = set?.lang === 'en' || meta?.lang === 'en';

  const addOne = (r) => {
    if (!r.d || !r.vars?.length) return;
    const v = (version && r.vars.find((x) => versionCat(x).id === version)) || r.vars[0];
    clearUndo(); // la séance gère sa propre pile d'annulations
    const before = snapshotCards([r.c.id]); // état exact d'avant (date d'ajout comprise)
    addQty(r.d, v, 1);
    clearUndo();
    stack.current.push({ d: r.d, v, name: r.c.name, before });
    setSessN(stack.current.length);
    setLastAdd({ name: r.c.name, label: v.label, n: getApp().coll.cards[r.c.id]?.q?.[v.key] || 1, t: Date.now() });
  };

  const finishSession = () => {
    const n = stack.current.length;
    setEntering(false);
    if (n) toast(`Séance terminée : +${n} carte${n > 1 ? 's' : ''} · ${set?.name || 'set'} à ${pctLabel(info.owned, info.total)} %`);
  };
  const undoOne = () => {
    const x = stack.current.pop();
    if (!x) return;
    if (x.before) restoreCards(x.before); else addQty(x.d, x.v, -1);
    clearUndo();
    setSessN(stack.current.length);
    const prev = stack.current[stack.current.length - 1];
    setLastAdd({ name: x.name, label: x.v.label, undone: true, more: stack.current.length, t: Date.now(), prev: prev?.name });
  };

  const togglePick = (r) => {
    const v = r.vars?.[0];
    if (!v) return;
    const on = lists[`cart:${r.c.id}:${v.key}`];
    setCart({ ...r.c, s: r.c.g }, v, on && !on.del ? 0 : 1, r.d);
  };

  return (
    <div className={`page set-page ${entering ? 'in-session' : ''} ${entering && view === 'binder' ? 'bin-session' : ''}`}>
      <header className="slab set-slab">
        <button className="slab-back" onClick={() => (meta ? go('bloc', meta.serieId) : go('collection'))} aria-label="Retour au bloc"><Icon name="back" size={20} /></button>
        <div className="slab-main">
          <Logo src={set?.logo || meta?.logo} alt="" className="set-slab-logo" fallback={null} />
          <h1 className="slab-name">{set?.name || meta?.name || id}</h1>
          <p className="slab-meta">{isEn ? <span className="badge">EN</span> : null}<span>{set?.serie?.name || meta?.serieName}</span>{set?.releaseDate ? <span>{year(set.releaseDate)}</span> : null}{set?.abbreviation?.official ? <span>{set.abbreviation.official}</span> : null}</p>
        </div>
        {info ? (
          <div className={`slab-grade ${isComplete(info.owned, info.total) ? 'is-complete' : ''}`} title="Cartes possédées">
            <ProgressRing value={info.owned} max={info.total}><strong>{pctLabel(info.owned, info.total)} %</strong></ProgressRing>
            <small>{fmtInt(info.owned)}/{fmtInt(info.total)}</small>{isComplete(info.owned, info.total) ? <CompleteTag /> : null}</div>
        ) : null}
      </header>

      {error && (error.offline || navigator.onLine === false) ? (
        <section className="offline-set">
          {(() => {
            const mine = Object.entries(cards).filter(([, e]) => (e.s === id || children.includes(e.s)) && qtyOf(e) > 0);
            const head = mine.length
              ? <p><b>Ce set n'est pas encore gardé hors ligne.</b> Il le sera au prochain lancement avec du réseau, comme tous les sets où tu as des cartes.</p>
              : <p><b>Ce set n'est pas gardé hors ligne</b> : seuls les sets où tu as au moins une carte le sont. Il s'affichera dès que le réseau revient.</p>;
            return mine.length ? (
              <>
                {head}
                <h2 className="sec">Tes cartes de ce set ({mine.length})</h2>
                <div className="tiles">{mine.map(([cid, e]) => { const t = { id: cid, name: e.n, localId: e.l, image: e.img, s: e.s }; return <CardTile key={cid} card={t} entry={e} img={cardImage(t, 'low', idx)} onOpen={() => openCard(t)} />; })}</div>
              </>
            ) : head;
          })()}
          <button className="btn ghost small" onClick={reload}><Icon name="refresh" size={16} /> Réessayer</button>
        </section>
      ) : error ? <ErrorBox error={error} onRetry={reload} /> : null}
      {loading && !set ? <Spinner label="Chargement du set" /> : null}

      {info ? (
        <>
          <section className="set-sum">
            <div className="set-sum-row">
              <p><small>Valeur <InfoTip label="la valeur">Prix des cartes françaises sur Cardmarket. Sans prix français, l'app prend le prix toutes langues : la carte porte alors la mention <b>TL</b>.</InfoTip></small><RevealMoney v={info.value} /></p>
              <p><small>Master set <InfoTip label="le master set">Toutes les versions de chaque carte : normale, reverse, holo, tampons… Les cartes bonus n'y comptent pas.</InfoTip></small><strong>{info.masterReady ? `${fmtInt(info.masterOwned)} / ${fmtInt(info.masterTotal)}` : <span className="mini-load-wrap"><span className="muted mini-load-txt">Calcul…</span><span className="mini-load" role="progressbar" aria-label="Calcul du master set" aria-valuenow={info.rows.filter((r) => r.vars).length} aria-valuemax={info.rows.length}><i style={{ width: `${Math.round(100 * info.rows.filter((r) => r.vars).length / Math.max(1, info.rows.length))}%` }} /></span></span>}</strong>
                {info.bonus ? <em className="bonus-mini" title="Mew R, G et B : hors pourcentage et hors master set">+ bonus {fmtInt(info.bonusOwned)}/{fmtInt(info.bonus)}</em> : null}</p>
              <BoosterStat setId={set.id} info={info} onOpen={() => setBoostOpen(true)} />
              <button className="btn ghost small" onClick={() => setCostOpen(true)}><Icon name="target" size={16} /> Compléter</button>
            </div>
          </section>

          <div className={`toolbar-zone set-tools ${mini ? 'stuck' : ''}`}>
            {entering ? (
              <div className="session-bar">
                <b>{set?.abbreviation?.official || 'Séance'}</b>
                <label className="session-ver"><span className="sr-only">Version ajoutée</span>
                  <select value={version} onChange={(e) => setVersion(e.target.value)} aria-label="Version ajoutée à chaque toucher">
                    <option value="">{baseLabel || 'Version de base'}</option>
                    <VersionOptions list={versions.filter((v) => !baseLabel || v.label !== baseLabel)} />
                  </select>
                </label>
              </div>
            ) : mini ? (
              <div className="sticky-id" aria-hidden="true">
                <b>{set?.abbreviation?.official || ''}</b><span>{set?.name || meta?.name}</span>
                <span className="sticky-count">{fmtInt(info.owned)}/{fmtInt(info.total)}{frJob && info.rows.some((r) => r.intl === 'wait') ? <small className="fr-mini" title="Prix FR en cours de vérification"> · prix FR…</small> : null}</span>
              </div>
            ) : null}
            {view !== 'binder' ? (
              <Segmented small value={filter} onChange={setFilter} label="Filtrer les cartes" options={[
                { value: 'all', label: 'Toutes' }, { value: 'owned', label: 'Possédées' }, { value: 'missing', label: 'Manquantes' },
                { value: 'partial', label: 'Incomplètes', title: 'Possédées, mais il manque au moins une version' },
              ]} />
            ) : <span className="muted small set-tools-note">Vue classeur</span>}
            <button className={`icon-btn display-btn ${(sort === 'price' || version) && view !== 'binder' ? 'has-opt' : ''}`} onClick={() => setShowOpts(true)} aria-haspopup="dialog"
              aria-label={`Affichage : ${view === 'grid' ? 'grille' : view === 'list' ? 'liste' : 'classeur'}${sort === 'price' && view !== 'binder' ? ', tri par prix' : ''}${version && view !== 'binder' ? ', une version' : ''}`}>
              <Icon name="sliders" size={18} />
            </button>
            <button className={`btn small quick-inline ${entering ? 'on-entry' : 'ghost'}`} onClick={() => setEntering(!entering)} aria-pressed={entering}><Icon name="tap" size={16} /> {entering ? 'Mode saisie : actif' : 'Mode saisie'}</button>
            <button className="btn ghost small quick-inline" onClick={() => setQuick(true)}><Icon name="bolt" size={16} /> Saisie rapide</button>
            {showOpts ? (
              <Sheet onClose={() => setShowOpts(false)} title="Affichage">
                <h2 className="sheet-title">Affichage</h2>
                <div className="opt-rows">
                  <div className="opt-row"><span>Vue</span>
                    <Segmented small label="Vue" value={view} onChange={setView} options={[{ value: 'grid', icon: 'grid', label: 'Grille' }, { value: 'list', icon: 'list', label: 'Liste' }, { value: 'binder', icon: 'binder', label: 'Classeur' }]} /></div>
                  {view !== 'binder' ? (
                    <div className="opt-row"><span>Tri</span>
                      <Segmented small label="Tri" value={sort} onChange={setSort} options={[{ value: 'num', label: 'Numéro' }, { value: 'price', label: 'Prix' }]} /></div>
                  ) : null}
                  {versions.length > 1 && view !== 'binder' ? (
                    <label className="opt-row"><span>Version</span>
                      <select value={version} onChange={(e) => setVersion(e.target.value)}>
                        <option value="">Toutes les versions</option>
                        <VersionOptions list={versions} />
                      </select>
                    </label>
                  ) : null}
                </div>
                <div className="row-start"><button className="btn primary" onClick={() => setShowOpts(false)}>OK</button></div>
              </Sheet>
            ) : null}
          </div>

          {tipNow === 'tl' ? <FirstTip id="tl"><b className="intl-mark">TL</b> = pas de prix FR, prix toutes langues. Sans mention : prix FR.</FirstTip> : null}
          {tipNow === 'bonus' ? <FirstTip id="bonus">Cartes <b>Bonus</b> : hors %, hors master set et hors coût pour compléter.</FirstTip> : null}
          {tipNow === 'incompletes' ? <FirstTip id="incompletes"><b>Incomplètes</b> : cartes que tu as, mais pas dans toutes leurs versions.</FirstTip> : null}
          {picking ? (
            <div className="pick-bar">
              <span><Icon name="cart" size={16} /> Touche les cartes à ajouter au panier (version de base). Retouche pour retirer.</span>
              <button className="btn small primary" onClick={() => setPicking(false)}>Terminé</button>
            </div>
          ) : null}
          {isEn ? <p className="muted small note-en">Set absent du catalogue français : noms et images en anglais (cartes non sorties en France ou absentes de la base TCGdex FR).</p> : null}
          {view === 'binder' ? (
            <section className="group">
              <Binder setId={id} idx={idx} rows={[...info.rows].sort((a, b) => cmpOrder(a.key, b.key))}
                session={entering} page={bpage} setPage={setBpage} onPages={setBpages} onLong={(c, list) => openCard(c, list)}
                onOpen={(c, list) => (picking ? togglePick(info.rows.find((r) => r.c.id === c.id) || { c }) : entering ? addOne(info.rows.find((r) => r.c.id === c.id) || {}) : openCard(c, list))} />
            </section>
          ) : null}
          {view !== 'binder' && !shown.length ? <p className="empty">{filter === 'owned' ? 'Aucune carte ne correspond pour le moment.' : filter === 'partial' ? 'Aucune carte avec une version manquante.' : version ? 'Aucune carte ne correspond.' : 'Set complet, bravo !'}</p> : null}

          {view !== 'binder' && shown.map(({ g, rows }) => (
            <section key={g.id} className="group">
              {view === 'grid' ? (
                <div className="tiles">
                  {rows.map((r) => (
                    <CardTile key={r.c.id} card={r.t} entry={r.e} price={r.tileUnit} intl={r.tileIntl} img={cardImage(r.c, 'low', idx)} partial={r.partial} versions={r.vars ? [r.ownedVariants, r.vars.length] : null} bonus={isBonus(r.c.id)}
                      picked={inCart[r.c.id]} entryMode={entering}
                      onOpen={picking ? () => togglePick(r) : entering ? () => addOne(r) : () => openCard(r.c, rows.map((x) => x.c))}
                      onLong={() => openCard(r.c, rows.map((x) => x.c))} />
                  ))}
                </div>
              ) : (
                <ul className="rows">
                  {rows.map((r) => (
                    <li key={r.c.id} className={r.q ? 'owned' : 'missing'}>
                      <button className={`row ${inCart[r.c.id] ? 'picked' : ''}`} onClick={() => (picking ? togglePick(r) : entering ? addOne(r) : openCard(r.c, rows.map((x) => x.c)))}>
                        <span className="num">{r.t.localId}</span>
                        <CardImg src={cardImage(r.c, 'low', idx)} alt="" label={r.c.localId} className="thumb" />
                        <span className="row-main">
                          <strong>{r.c.name}</strong>
                          <small className="muted">{r.d?.rarity || ''}</small>
                          <span className="vchips">
                            {(r.vars || []).map((v) => (
                              <span key={v.key} title={v.label} className={`vchip ${r.e?.q?.[v.key] ? 'on' : ''}`}><i className={`pip ${v.type}`} />{vAbbr(v)} {r.e?.q?.[v.key] || 0}</span>
                            ))}
                          </span>
                        </span>
                        <span className="row-price">
                          <strong>{r.unit != null ? fmtEur(r.unit) : r.d ? '—' : '…'}{r.intl === 'wait' ? <i className="intl-mark wait" aria-label="prix FR en cours de vérification">…</i> : r.intl ? <i className="intl-mark" aria-label="toutes langues">TL</i> : null}</strong>
                          {r.q > 1 ? <small className="gold">×{r.q} = {fmtEur(r.value)}</small> : null}
                        </span>
                      </button>
                      {entering && r.vars?.[0] ? (
                        <button className="row-plus icon-btn" onClick={() => addOne(r)} aria-label={`Ajouter ${r.c.name}`}><Icon name="plus" /></button>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ))}
        </>
      ) : null}

      {info && !quick ? (
        <div className={`set-dock ${entering ? 'entering' : ''} ${dockAway && !entering ? 'away' : ''}`}>
          {entering && view === 'binder' ? (
            <div className="dock-bin">
              {/* ligne 1 : le dernier ajout et son Annuler (vrai bouton, jamais coupé) */}
              <div className="dock-bin-msg" role="status" aria-live="polite">
                {lastAdd ? <span key={lastAdd.t}>{lastAdd.undone ? <>{lastAdd.name} retirée</> : <><b>{lastAdd.name} +1</b> · séance +{sessN}</>}</span> : <span>Touche une poche : +1</span>}
                {stack.current.length ? <button className="btn small ghost" onClick={undoOne}><Icon name="undo" size={16} /> Annuler</button> : null}
              </div>
              {/* ligne 2 : les pages et la fin de séance */}
              <div className="dock-pager">
                <button className="icon-btn" disabled={bpage <= 0} onClick={() => setBpage(bpage - 1)} aria-label="Page précédente"><Icon name="back" size={20} /></button>
                <span><b>Page {bpage + 1} / {bpages}</b></span>
                <button className="icon-btn" disabled={bpage >= bpages - 1} onClick={() => setBpage(bpage + 1)} aria-label="Page suivante"><Icon name="chevron" size={20} /></button>
                <button className="btn small primary dock-end" onClick={finishSession}>{sessN ? 'Terminer' : 'Fermer'}</button>
              </div>
            </div>
          ) : entering ? (
            lastAdd ? (
              <>
                <span className="dock-msg" role="status" aria-live="polite" key={lastAdd.t}>{lastAdd.undone ? <><b>{lastAdd.name} retirée</b>{lastAdd.more ? `encore ${lastAdd.more} à annuler` : lastAdd.label}</> : <><b>{lastAdd.name} : +1</b>{lastAdd.label} · {lastAdd.n} au total · séance +{sessN} · {fmtInt(info?.owned || 0)}/{fmtInt(info?.total || 0)}</>}</span>
                <button className="btn small ghost" onClick={undoOne} disabled={!stack.current.length}><Icon name="undo" size={16} /> Annuler</button>
                <button className="btn small primary" onClick={finishSession}>Terminer</button>
              </>
            ) : <><span className="dock-msg"><b>Touche une carte : +1</b>appui long : sa fiche</span><button className="btn small primary" onClick={finishSession}>Fermer</button></>
          ) : (
            <>
              <button className="btn small ghost" onClick={() => setEntering(true)}><Icon name="tap" size={18} /> Mode saisie</button>
              <button className="btn small ghost" onClick={() => setQuick(true)}><Icon name="bolt" size={18} /> Saisie rapide</button>
            </>
          )}
        </div>
      ) : null}
      {boostOpen && info ? <Sheet onClose={() => setBoostOpen(false)} title="Boosters ouverts"><div className="boost-sheet"><h2>Boosters ouverts</h2><BoosterPanel setId={set.id} info={info} /><p className="muted small">Les boosters sont une dépense à part : les cartes que tu en tires n'ont pas de prix d'achat.</p></div></Sheet> : null}
      {costOpen && info ? <CompleteSheet info={info} loadedCount={Object.keys(details).length} onClose={() => setCostOpen(false)} onPick={() => { setCostOpen(false); setPicking(true); }} /> : null}
      {quick && set ? <QuickAdd groups={groups} details={details} idx={idx} versions={versions} baseLabel={baseLabel} onClose={() => setQuick(false)} /> : null}
    </div>
  );
}

function parseNumbers(text, cards, groups = []) {
  const key = (s) => String(s).toLowerCase().replace(/^0+(?=\d)/, '');
  const mapOf = (list) => { const m = new Map(); for (const c of list) m.set(key(c.localId), c); return m; };
  const main = mapOf(cards);
  // « cc3 », « CC 3-5 » : numéros d'un sous-set à préfixe, acceptés depuis n'importe quel onglet
  const pref = {};
  for (const g of groups) { const p = displayNum(g.id, '').trim().toLowerCase(); if (p) pref[p] = mapOf(g.cards); }
  const found = [], unknown = [];
  for (let tok0 of text.replace(/\b([a-z]{2})\s+(?=\d)/gi, '$1').split(/[\s,;]+/).filter(Boolean)) {
    let byNum = main, tok = tok0;
    const pm = tok0.toLowerCase().match(/^([a-z]{2})(\d.*)$/);
    if (pm && pref[pm[1]]) { byNum = pref[pm[1]]; tok = pm[2]; }
    const m = tok.match(/^(\d+)-(\d+)$/);
    if (m) {
      const a = +m[1], b = +m[2];
      if (b - a > 300 || b < a) { unknown.push(tok0); continue; }
      for (let n = a; n <= b; n++) { const c = byNum.get(String(n)); if (c) found.push(c); else unknown.push(String(n)); }
    } else {
      const c = byNum.get(key(tok));
      if (c) found.push(c); else unknown.push(tok0);
    }
  }
  return { found, unknown };
}

function QuickAdd({ groups, details, idx, versions, baseLabel, onClose }) {
  const [gid, setGid] = useState(groups[0].id);
  const set = groups.find((g) => g.id === gid) || groups[0];
  const [text, setText] = useState('');
  const [type, setType] = useState('base');
  const taRef = useRef(null);
  const kinds = versions.filter((v) => !baseLabel || v.label !== baseLabel);
  const key = (k) => {
    if (k === '⌫') setText((t) => t.slice(0, -1));
    else setText((t) => (k === ' ' && (!t || t.endsWith(' ')) ? t : t + k));
  };
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);
  const { found, unknown } = useMemo(() => parseNumbers(text, set.cards, groups), [text, set, groups]);

  const apply = async () => {
    setBusy(true);
    // 1) toutes les fiches d'abord (en parallèle), 2) puis tous les ajouts d'un coup : un seul lot, une seule annulation
    const ds = await Promise.all(found.map((c) => (details[c.id] ? details[c.id] : getCard(c.id).catch(() => null))));
    const plan = [];
    found.forEach((c, i) => {
      const d = ds[i];
      if (!d) return;
      const vars = variantsOf(d);
      const v = type === 'base' ? vars[0] : vars.find((x) => versionCat(x).id === type);
      if (v) plan.push({ d, v }); // sinon : cette version n'existe pas pour la carte
    });
    const before = snapshotCards([...new Set(plan.map((x) => x.d.id))]);
    for (const { d, v } of plan) addQty(d, v, 1);
    clearUndo(); // pas de message global par-dessus le pavé : l'annulation est dans la feuille
    setBusy(false);
    setDone({ n: plan.length, cards: new Set(plan.map((x) => x.d.id)).size, skipped: found.length - plan.length, before });
    setText('');
  };
  const undoBatch = () => { if (done?.before) restoreCards(done.before); clearUndo(); setDone({ ...done, undone: true, before: null }); };

  return (
    <Sheet onClose={onClose} title="Saisie rapide">
      <div className="quick">
        <h2>Saisie rapide</h2>
        <p className="muted small">Numéros de <strong>{set.name}</strong> séparés par des espaces · plages : <code>45-48</code> · <code>cc3</code> pour un sous-set.</p>
        {groups.length > 1 ? (
          <Segmented small value={gid} onChange={(v) => { setGid(v); setDone(null); }} options={groups.map((g, i) => ({ value: g.id, label: i ? g.name.replace(groups[0].name, '').trim() || g.name : 'Set principal' }))} />
        ) : null}
        <textarea ref={taRef} rows={2} value={text} onChange={(e) => setText(e.target.value)}
          placeholder="1 12 45-48 101" inputMode="none" aria-label="Numéros des cartes" />
        {found.length ? (
          <div className="quick-preview">
            {found.map((c, i) => (
              <span key={c.id + i} className="qp"><CardImg src={cardImage(c, 'low', idx)} alt="" label={c.localId} /><small>{displayNum(setIdOf(c.id), c.localId)} {c.name}</small><small className={qtyOf(getApp().coll.cards[c.id]) ? 'have-line' : 'muted'}>{qtyOf(getApp().coll.cards[c.id]) ? `✓ ${qtyOf(getApp().coll.cards[c.id])}` : 'manquante'}</small></span>
            ))}
          </div>
        ) : null}
        {unknown.length ? <p className="warn">Numéros introuvables dans ce set : {unknown.join(', ')}</p> : null}
        {done ? (
          <div className={`quick-done ${done.undone ? 'undone' : ''}`} role="status">
            {done.undone
              ? <span>Lot annulé : {done.n} exemplaire{done.n > 1 ? 's' : ''} retiré{done.n > 1 ? 's' : ''}.</span>
              : <span><Icon name="check" size={16} /> {done.n} exemplaire{done.n > 1 ? 's' : ''} ajouté{done.n > 1 ? 's' : ''}{done.cards !== done.n ? ` (${done.cards} cartes)` : ''}{done.skipped ? ` · ${done.skipped} sans cette version` : ''}</span>}
            {!done.undone && done.before ? <button className="btn small ghost" onClick={undoBatch}><Icon name="undo" size={16} /> Annuler</button> : null}
          </div>
        ) : null}
        <label className="field">
          <span>Version ajoutée</span>
          <select value={type} onChange={(e) => setType(e.target.value)}>
            <option value="base">{baseLabel || 'Version de base'}</option>
            <VersionOptions list={kinds} />
          </select>
        </label>
        <div className="keypad" role="group" aria-label="Pavé numérique">
          {['7', '8', '9', '4', '5', '6', '1', '2', '3', ' ', '0', '⌫', '-'].map((k) => (
            <button key={k} type="button" className={k === ' ' ? 'kp-space' : k === '⌫' ? 'kp-del' : ''} onClick={() => key(k)}
              aria-label={k === ' ' ? 'Espace, carte suivante' : k === '⌫' ? 'Effacer' : k === '-' ? 'Tiret, pour une plage' : k}>{k === ' ' ? 'espace' : k === '-' ? 'à (–)' : k}</button>
          ))}
        </div>
        <div className="row-end quick-foot">
          <button className="btn ghost" onClick={onClose}>Fermer</button>
          <button className="btn primary" disabled={!found.length || busy} onClick={apply}>
            {busy ? 'Ajout…' : found.length ? `Ajouter ${found.length} carte${found.length > 1 ? 's' : ''}` : 'Ajouter'}
          </button>
        </div>
      </div>
    </Sheet>
  );
}

/** Combien coûterait de compléter le set (une carte par numéro) ou le master set (toutes les variantes). */
function CompleteSheet({ info, loadedCount, onClose, onPick }) {
  const [mode, setMode] = useState('set');
  const [withBonus, setWithBonus] = useState(false);
  const [prefs, setPrefs] = useCostPrefs();
  const prices = useApp((s) => s.prices);
  const [added, setAdded] = useState(0);
  const items = useMemo(() => {
    const out = [];
    for (const r of info.rows) {
      if (!r.vars?.length) continue;
      if (!withBonus && isBonus(r.c.id)) continue; // cartes bonus : hors set, en option
      const card = { ...r.c, s: r.c.g, dn: r.t.localId }; // dn : numéro affiché (« CC 001 » pour les sous-sets)
      if (mode === 'set') {
        if (!r.q) out.push({ id: r.c.id, vk: r.vars[0].key, vt: r.vars[0].type, pe: r.pe, card, variant: r.vars[0], detail: r.d });
      } else {
        for (const v of r.vars) if (!(r.e?.q?.[v.key] > 0)) out.push({ id: r.c.id, vk: v.key, vt: v.type, pe: r.pe, card, variant: v, detail: r.d });
      }
    }
    return out;
  }, [info, mode, withBonus]);
  const res = useMemo(() => costOf(items, prices, prefs), [items, prices, prefs]);
  const ids = useMemo(() => [...new Set(items.map((i) => i.id))], [items]);
  useEffect(() => {
    const stale = ids.filter((id) => { const fr = prices[id]?.fr; return !fr || Date.now() - (fr.d || 0) > 72 * 3600e3; });
    if (stale.length) refreshFrPrices(stale);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids.join(',')]);
  const top = [...res.lines].filter((l) => l.unit != null).sort((a, b) => b.unit - a.unit).slice(0, 8);

  return (
    <Sheet onClose={onClose} title="Coût pour compléter">
      <div className="cost-sheet">
        <h2 className="sheet-title">Coût pour compléter</h2>
        <Segmented value={mode} onChange={setMode} options={[{ value: 'set', label: 'Set (1 par numéro)' }, { value: 'master', label: 'Master set' }]} />
        <CostControls prefs={prefs} onChange={setPrefs} />
        {info.bonus ? (
          <label className="toggle small-toggle"><input type="checkbox" checked={withBonus} onChange={(e) => setWithBonus(e.target.checked)} />
            <span>Compter les cartes bonus ({info.bonus - info.bonusOwned} manquante{info.bonus - info.bonusOwned > 1 ? 's' : ''})</span></label>
        ) : null}
        {/* tant que toutes les cartes ne sont pas lues, pas de total : un budget faux est pire qu'une attente */}
        {!info.masterReady ? (
          <div className="cost-wait" role="status">
            <p><b>{fmtInt(info.rows.filter((r) => !r.q && (withBonus || !isBonus(r.c.id))).length)} carte{info.rows.filter((r) => !r.q).length > 1 ? 's' : ''} manquante{info.rows.filter((r) => !r.q).length > 1 ? 's' : ''}</b> · total en calcul…</p>
            <span className="mini-load" role="progressbar" aria-valuenow={loadedCount} aria-valuemax={info.rows.length}><i style={{ width: `${Math.round(100 * loadedCount / Math.max(1, info.rows.length))}%` }} /></span>
            <small className="muted">{fmtInt(loadedCount)} / {fmtInt(info.rows.length)} cartes lues</small>
          </div>
        ) : !items.length ? <p className="empty">Rien ne manque, bravo !</p> : (
          <>
            <CostSummary res={res} label={mode === 'set' ? `${res.n} carte${res.n > 1 ? 's' : ''} manquante${res.n > 1 ? 's' : ''}` : `${res.n} variante${res.n > 1 ? 's' : ''} manquante${res.n > 1 ? 's' : ''}`} />
            {top.length ? (
              <>
                <h3 className="sub">Les plus chères</h3>
                <ul className="cost-top">
                  {top.map((l) => (
                    <li key={l.id + l.vk}><span>{l.card.dn || l.card.localId} · {l.card.name}{mode === 'master' ? <small className="muted"> · {l.variant.label}</small> : null}</span>
                      <strong>{fmtEur(l.unit)}{l.src === 'cm' ? <i className="intl-mark">TL</i> : null}</strong></li>
                  ))}
                </ul>
              </>
            ) : null}
            <p className="muted small">Prix des cartes françaises ({PRICE_FIELDS[prefs.field].label.toLowerCase()}) ajusté selon l'état. TL : pas de prix FR, prix Cardmarket toutes langues.</p>
          </>
        )}
      </div>
    </Sheet>
  );
}

/** Résumé des boosters sur une ligne ; le détail s'ouvre dans une feuille. */
function BoosterStat({ setId, info, onOpen }) {
  const b = useApp((s) => s.coll.lists[`boost:${setId}`]);
  const n = b && !b.del ? b.n || 0 : 0;
  return (
    <button className="set-stat" onClick={onOpen} aria-label={n ? `${n} booster${n > 1 ? 's' : ''} ouvert${n > 1 ? 's' : ''}, voir le détail` : 'Noter les boosters ouverts'}>
      <small>Boosters</small>
      <strong>{n ? <>{fmtInt(n)} <em className="muted">ouvert{n > 1 ? 's' : ''}</em></> : <em className="set-stat-cta">Noter</em>}<Icon name="chevron" size={14} /></strong>
    </button>
  );
}

/** Boosters ouverts dans cette extension : dépense à part, comparée à la valeur des cartes obtenues en booster. */
function BoosterPanel({ setId, info }) {
  const b = useApp((s) => s.coll.lists[`boost:${setId}`]);
  const n = b && !b.del ? b.n || 0 : 0;
  const p = b?.p;
  const spent = p != null ? n * p : null;
  return (
    <section className="booster-panel">
      <div className="bp-inputs">
        <div className="bp-count">
          <small>Nombre</small>
          <Stepper value={n} onChange={(v) => setBoosters(setId, v)} label="Nombre de boosters ouverts" />
        </div>
        <label className="bp-price"><small>Prix moyen d'un booster</small>
          <span><input key={p ?? 'x'} type="text" inputMode="decimal" placeholder="0,00" defaultValue={p != null ? String(p).replace('.', ',') : ''}
            onBlur={(e) => { const v = e.target.value.replace(',', '.').trim(); if (v !== String(p ?? '')) setBoosterPrice(setId, v); }} /> €</span>
        </label>
      </div>
      <dl className="bp-sum">
        <div><dt>Dépensé en boosters</dt><dd>{spent != null ? money(spent) : n ? 'prix à saisir' : '—'}</dd></div>
        <div><dt>Cartes de ce set sans prix d'achat ({fmtInt(info.boosterCards)})</dt><dd>{money(info.boosterValue)}</dd></div>
      </dl>
      <p className="muted small">L'app ne sait pas de quel booster vient chaque carte : toutes celles sans prix d'achat sont comptées ici, y compris celles d'avant tes boosters notés.</p>
    </section>
  );
}

/** Vue classeur : pages de 9 cases (3 × 3) dans l'ordre du master set ; case vide pour une carte manquante. */

// valeur du set : touche le montant masqué pour l'afficher (même réglage que l'œil de l'accueil)
function RevealMoney({ v }) {
  const [hidden, setHidden] = usePref('hideValue', true);
  return hidden
    ? <button className="money reveal-money" onClick={() => setHidden(false)} aria-label="Afficher les montants" title="Touche pour afficher les montants">{MASK}</button>
    : <strong className="money">{money(v)}</strong>;
}

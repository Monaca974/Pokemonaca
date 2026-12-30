// Coût d'achat d'un ensemble de cartes : prix FR (ou toutes langues à défaut) × coefficient de l'état choisi.
import { useState } from 'react';
import { useApp, getApp, settingsOf, frChecked } from '../lib/store.js';
import { unitPrice, priceSource, CONDITIONS, PRICE_FIELDS } from '../lib/value.js';
import { fmtEur, fmtInt } from '../lib/format.js';
import { Segmented } from '../ui/bits.jsx';

const LSK = 'pm.cost';
// tu achètes en Good minimum : les états sous Good ne sont pas proposés
const BUY_CONDS = CONDITIONS.filter((c) => ['NM', 'EX', 'GD'].includes(c.k));
const COEF = Object.fromEntries(CONDITIONS.map((c) => [c.k, c.coef]));

/** Préférences du calcul (état et champ de prix), gardées sur l'appareil. */
// Par défaut : l'état minimum de la collection (Good) et le prix choisi dans les Réglages ; puis le dernier choix.
export function useCostPrefs() {
  const [p, setP] = useState(() => {
    const def = { cond: 'GD', field: settingsOf(getApp()).priceField || 'trend' };
    try { return { ...def, ...JSON.parse(localStorage.getItem(LSK) || '{}') }; } catch { return def; }
  });
  const set = (patch) => setP((cur) => {
    const next = { ...cur, ...patch };
    try { localStorage.setItem(LSK, JSON.stringify(next)); } catch { /* rien */ }
    return next;
  });
  return [p, set];
}

/**
 * items : [{ id, vk, vt, qty?, pe? }] (pe : entrée de prix, sinon prices[id]).
 * Renvoie le total et le détail par origine du prix.
 */
export function costOf(items, prices, prefs) {
  const coef = COEF[prefs.cond] ?? 1;
  let total = 0, n = 0, fr = 0, frEst = 0, intl = 0, intlValue = 0, none = 0;
  const lines = items.map((it) => {
    const q = it.qty ?? 1;
    const pe = it.pe || prices[it.id];
    const base = unitPrice(pe, it.vk, it.vt, prefs.field);
    const src = base != null ? priceSource(pe, it.vk, it.vt, prefs.field) : null;
    const unit = base != null ? +(base * coef).toFixed(2) : null;
    n += q;
    if (unit == null) none += q;
    else {
      total += unit * q;
      if (src === 'fr') fr += q; else if (src === 'fr~') frEst += q; else { intl += q; intlValue += unit * q; }
    }
    return { ...it, unit, src };
  });
  return { total, n, fr, frEst, intl, intlValue, none, lines };
}

export function CostControls({ prefs, onChange }) {
  return (
    <div className="cost-controls">
      <label className="field small"><span>État</span>
        <select value={prefs.cond} onChange={(e) => onChange({ cond: e.target.value })}>
          {BUY_CONDS.map((c) => <option key={c.k} value={c.k}>{c.label}{c.coef < 1 ? ` (× ${String(c.coef).replace('.', ',')})` : ''}</option>)}
        </select>
      </label>
      <div className="field small"><span>Prix</span>
        <Segmented small value={prefs.field} onChange={(field) => onChange({ field })} options={
          ['avg30', 'trend', 'low'].map((k) => ({ value: k, label: PRICE_FIELDS[k].short }))} />
      </div>
    </div>
  );
}

export function CostSummary({ res, label = 'Coût estimé' }) {
  const fr = useApp((s) => s.frJob);
  return (
    <div className="cost-sum">
      <small>{label}</small>
      <strong className="gold">{fmtEur(res.total)}</strong>
      <p className="muted small">
        {fmtInt(res.n)} carte{res.n > 1 ? 's' : ''}
        {res.fr ? ` · ${fmtInt(res.fr)} au prix FR` : ''}
        {res.frEst ? ` · ${fmtInt(res.frEst)} FR estimé${res.frEst > 1 ? 's' : ''}` : ''}
        {res.intl ? ` · ${fmtInt(res.intl)} toutes langues (${fmtEur(res.intlValue)})` : ''}
        {res.none ? ` · ${fmtInt(res.none)} sans prix` : ''}
      </p>
      {(() => {
        // progression propre à ce calcul : cartes de la liste dont le prix FR a été vérifié
        const ids = [...new Set(res.lines.map((l) => l.id))];
        const left = ids.filter((id) => !frChecked(id)).length;
        if (fr && left) return <p className="muted small">Prix FR vérifiés : {fmtInt(ids.length - left)} / {fmtInt(ids.length)}</p>;
        if (!fr && res.intl) return <p className="muted small">{fmtInt(res.intl)} sans prix FR : comptée{res.intl > 1 ? 's' : ''} au prix toutes langues.</p>;
        return null;
      })()}
    </div>
  );
}

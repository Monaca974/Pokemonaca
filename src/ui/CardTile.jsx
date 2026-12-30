import { memo, useRef } from 'react';
import { CardImg } from './bits.jsx';
import { fmtEurShort } from '../lib/format.js';
import Icon from './icons.jsx';
import { paidOf } from '../lib/value.js';
import { displayNum } from '../lib/order.js';
import { setIdOf } from '../lib/tcgdexCore.js';

// numéro affiché partout pareil : « CC 029 » pour une carte de sous-set, jamais « 029 » seul
const numOf = (card) => { const l = String(card.localId ?? ''); return /^[A-Z]{2,3} /.test(l) || !card.id ? l : displayNum(setIdOf(card.id), l); };

/** Étiquette d'origine : « Booster » si aucun prix d'achat saisi, sinon le total payé. */
function originTag(entry, qty) {
  let paid = 0, bought = 0;
  for (const c of entry?.c || []) { if ((entry.q?.[c.vk] || 0) > 0) { const p = paidOf(c); if (p != null) { paid += p; bought++; } } }
  if (!bought) return { k: 'booster', t: 'Booster' };
  return { k: 'bought', t: fmtEurShort(paid), n: bought, mixed: bought < qty ? qty - bought : 0 };
}

/** Tuile de carte : coche verte (avec la quantité) si toutes les versions sont là, sinon le compteur « 1/3 ». */
function CardTile({ card, entry, price, intl, sub, onOpen, onLong, entryMode, img, picked, partial, versions, bonus }) {
  const press = useRef(null);
  const long = useRef(false);
  // appui long (mode saisie) : ouvre la fiche au lieu d'ajouter
  const down = () => { if (!onLong || !entryMode) return; long.current = false; press.current = setTimeout(() => { long.current = true; onLong(card); }, 500); };
  const up = () => clearTimeout(press.current);
  const qty = Object.values(entry?.q || {}).reduce((s, n) => s + (n > 0 ? n : 0), 0);
  const owned = qty > 0;
  const num = numOf(card);
  return (
    <button className={`tile ${owned ? 'owned' : 'missing'} ${picked ? 'picked' : ''} ${entryMode ? 'entry' : ''}`} onClick={() => { if (long.current) { long.current = false; return; } onOpen(card); }}
      onPointerDown={down} onPointerUp={up} onPointerLeave={up} onPointerCancel={up} onContextMenu={entryMode && onLong ? (e) => { e.preventDefault(); } : undefined} aria-label={`${entryMode ? 'Ajouter 1 exemplaire : ' : ''}${card.name} n° ${num}${owned ? `, ${qty} possédée(s)${partial ? (versions ? `, ${versions[0]} version(s) sur ${versions[1]}` : ', version manquante') : ''}` : ', manquante'}`}>
      <div className="tile-art">
        <CardImg src={img} alt="" label={`${card.name}\n${card.localId}`} />
        {owned ? (
          partial ? (
            <span className="own-count" title="Versions possédées sur le total, et exemplaires">{versions ? `${versions[0]}/${versions[1]}` : '…'}{qty > 1 ? ` · ×${qty}` : ''}</span>
          ) : (
            <span className="own-badge" title={qty > 1 ? `Possédée, ${qty} exemplaires` : 'Possédée'}>
              <i className="own-dot" />{qty > 1 ? <b>×{qty}</b> : null}
            </span>
          )
        ) : <span className="own-badge none" title="Manquante"><i className="own-dot" /></span>}

        {bonus ? <span className="bonus-tag on-art" title="Hors pourcentage du set">Bonus</span> : null}
        {picked ? <span className="picked-mark"><Icon name="cart" size={14} />{picked > 1 ? ` ${picked}` : ''}</span> : null}
        {price != null && price > 0 && price < 0.5 ? <span className={`price low ${intl === true ? 'intl' : ''}`}>{String(price.toFixed(2)).replace('.', ',')} €{intl === 'wait' ? <i className="intl-mark wait" aria-label="prix FR en cours de vérification">FR…</i> : intl ? <i className="intl-mark" aria-label="toutes langues">TL</i> : null}</span> : null}
        {price != null && price >= 0.5 ? (
          <span className={`price ${price >= 20 ? 'hot' : ''} ${intl === true ? 'intl' : ''}`} title={intl === 'wait' ? 'Recherche du prix FR…' : intl ? 'Pas de prix FR : prix Cardmarket toutes langues' : undefined}>
            {fmtEurShort(price)}{intl === 'wait' ? <i className="intl-mark wait" aria-label="prix FR en cours de vérification">FR…</i> : intl ? <i className="intl-mark" aria-label="toutes langues">TL</i> : null}
          </span>
        ) : null}
      </div>
      <div className="tile-cap">
        <span className="num">{num}</span>
        <span className="nm">{card.name}</span>
      </div>
      {sub ? <div className="tile-sub">{sub}</div> : null}
      {owned ? (() => {
        const o = originTag(entry, qty);
        if (o.k === 'booster') return null; // l'origine n'est rappelée que pour les cartes achetées
        return <div className={`tile-origin ${o.k}`} title={o.k === 'booster' ? 'Obtenue en booster' : `Prix payé${o.mixed ? ', d\'autres exemplaires viennent de boosters' : ''}`}>
          {o.mixed ? `${o.n}\u00a0acheté${o.n > 1 ? 's' : ''} ${o.t} · ${o.mixed}\u00a0booster` : `Payé ${o.t}`}</div>;
      })() : null}
    </button>
  );
}

export default memo(CardTile);

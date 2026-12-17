import { memo } from 'react';
import { CardImg, VariantPips } from './bits.jsx';
import { fmtEurShort } from '../lib/format.js';
import Icon from './icons.jsx';
import { paidOf } from '../lib/value.js';

/** Étiquette d'origine : « Booster » si aucun prix d'achat saisi, sinon le total payé. */
function originTag(entry, qty) {
  let paid = 0, bought = 0;
  for (const c of entry?.c || []) { if ((entry.q?.[c.vk] || 0) > 0) { const p = paidOf(c); if (p != null) { paid += p; bought++; } } }
  if (!bought) return { k: 'booster', t: 'Booster' };
  return { k: 'bought', t: fmtEurShort(paid), mixed: bought < qty };
}

/** Tuile de carte : pastille ✓ (avec la quantité) si possédée, à moitié pleine s'il manque une version. */
function CardTile({ card, entry, price, intl, sub, onOpen, img, picked, partial }) {
  const qty = Object.values(entry?.q || {}).reduce((s, n) => s + (n > 0 ? n : 0), 0);
  const owned = qty > 0;
  return (
    <button className={`tile ${owned ? 'owned' : 'missing'} ${picked ? 'picked' : ''}`} onClick={() => onOpen(card)} aria-label={`${card.name} n° ${card.localId}${owned ? `, ${qty} possédée(s)${partial ? ', version manquante' : ''}` : ', manquante'}`}>
      <div className="tile-art">
        <CardImg src={img} alt="" label={`${card.name}\n${card.localId}`} />
        {owned ? (
          <span className={`own-badge ${partial ? 'half' : ''}`} title={partial ? 'Possédée, il manque au moins une version' : 'Possédée'}>
            <i className="own-dot" />{qty > 1 ? <b>×{qty}</b> : null}
          </span>
        ) : null}

        {picked ? <span className="picked-mark"><Icon name="cart" size={14} />{picked > 1 ? ` ${picked}` : ''}</span> : null}
        {owned ? <VariantPips entry={entry} /> : null}
        {price != null && price >= 0.5 ? (
          <span className={`price ${price >= 20 ? 'hot' : ''} ${intl ? 'intl' : ''}`} title={intl ? 'Pas de prix FR : prix Cardmarket toutes langues' : undefined}>
            {fmtEurShort(price)}{intl ? <i className="intl-mark" aria-label="toutes langues">TL</i> : null}
          </span>
        ) : null}
      </div>
      <div className="tile-cap">
        <span className="num">{card.localId}</span>
        <span className="nm">{card.name}</span>
      </div>
      {sub ? <div className="tile-sub">{sub}</div> : null}
      {owned ? (() => {
        const o = originTag(entry, qty);
        return <div className={`tile-origin ${o.k}`} title={o.k === 'booster' ? 'Obtenue en booster' : `Prix payé${o.mixed ? ', d\'autres exemplaires viennent de boosters' : ''}`}>
          {o.k === 'booster' ? 'Booster' : `Payé ${o.t}${o.mixed ? ' + booster' : ''}`}</div>;
      })() : null}
    </button>
  );
}

export default memo(CardTile);

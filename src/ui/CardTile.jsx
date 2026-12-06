import { memo } from 'react';
import { CardImg, VariantPips } from './bits.jsx';
import { fmtEurShort } from '../lib/format.js';

/** Tuile de carte façon classeur : grisée si absente, badge de quantité si possédée. */
function CardTile({ card, entry, price, sub, onOpen, img }) {
  const qty = Object.values(entry?.q || {}).reduce((s, n) => s + (n > 0 ? n : 0), 0);
  const owned = qty > 0;
  return (
    <button className={`tile ${owned ? 'owned' : 'missing'}`} onClick={() => onOpen(card)} aria-label={`${card.name} n° ${card.localId}${owned ? `, ${qty} possédée(s)` : ', manquante'}`}>
      <div className="tile-art">
        <CardImg src={img} alt="" label={`${card.name}\n${card.localId}`} />
        {owned ? <span className="qty">×{qty}</span> : null}
        {owned ? <VariantPips entry={entry} /> : null}
        {price != null && price >= 0.5 ? <span className={`price ${price >= 20 ? 'hot' : ''}`}>{fmtEurShort(price)}</span> : null}
      </div>
      <div className="tile-cap">
        <span className="num">{card.localId}</span>
        <span className="nm">{card.name}</span>
      </div>
      {sub ? <div className="tile-sub">{sub}</div> : null}
    </button>
  );
}

export default memo(CardTile);

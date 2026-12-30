// Cartes spéciales sorties hors de France : une liste choisie, rangée avec ta collection comme les autres cartes.
import { useAsync, go } from '../lib/hooks.js';
import { getSearchData } from '../lib/search.js';
import { cardImage } from '../lib/tcgdex.js';
import { useApp } from '../lib/store.js';
import { Spinner, PageSlab } from '../ui/bits.jsx';
import { qtyOf } from '../lib/value.js';
import CardTile from '../ui/CardTile.jsx';
import Icon from '../ui/icons.jsx';

export default function Foreign({ idx, openCard }) {
  const { data, loading } = useAsync(() => getSearchData(), []);
  const cards = useApp((s) => s.coll.cards);
  const en = data?.foreign || [];
  const jp = data?.foreignJp || [];
  const tile = (f) => ({ id: f.id, name: f.name, localId: f.localId, image: f.image, s: f.sid });
  const list = en.map(tile);
  return (
    <div className="page foreign">
      <PageSlab back={{ onClick: () => go('collection'), label: 'Retour à Collection' }} title="Cartes étrangères" meta="Jamais sorties en français · se cochent comme les autres" cell={`${en.filter((f) => qtyOf(cards[f.id])).length}/${en.length}`} cellSub="possédées" />
      {loading && !data ? <Spinner label="Chargement" /> : null}

      <section>
        <h2 className="sec">En anglais</h2>
        <ul className="foreign-list">
          {en.map((f) => (
            <li key={f.id}>
              <CardTile card={tile(f)} entry={cards[f.id]} img={cardImage(tile(f), 'low', idx)} onOpen={() => openCard(tile(f), list)} />
              <button className="foreign-info" onClick={() => openCard(tile(f), list)}>
                <strong>{f.name}</strong>
                <span className="muted small">{f.orig} · {f.set}{String(f.set).includes(String(f.year)) ? '' : ` · ${f.year}`}</span>
                {(() => { const n = Object.values(cards[f.id]?.q || {}).reduce((s, x) => s + x, 0); return <span className={`small own-line ${n ? 'have' : ''}`}>{n ? `Possédée ✓${n}` : 'Manquante'}</span>; })()}
                <p className="small">{f.note}</p>
              </button>
            </li>
          ))}
        </ul>
      </section>

      {jp.length ? (
        <section>
          <h2 className="sec">En japonais <small className="muted">sans fiche</small></h2>
          <p className="muted small">Le catalogue utilisé par l'app n'a ni image ni prix pour ces promos japonaises : elles sont listées pour mémoire.</p>
          <ul className="foreign-jp">
            {jp.map((f) => (
              <li key={f.name}><strong>{f.name}</strong> <span className="muted small">{f.year}</span><p className="small">{f.note}</p></li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

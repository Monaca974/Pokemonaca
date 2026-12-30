import Bilan from './views/Bilan.jsx';
import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { useApp, start, keepOwnedSetsOffline } from './lib/store.js';
import { getSet as getSetX, cardImage as cardImageX, getAllCards as getAllCardsX } from './lib/tcgdex.js';
import { useRoute, useTree, go, usePref } from './lib/hooks.js';
import Home from './views/Home.jsx';
import { ThemeSync } from './views/Misc.jsx';
import Dashboard from './views/Dashboard.jsx';
import Collection from './views/Collection.jsx';
import { Blocs, Serie } from './views/Blocs.jsx';
import SetView from './views/SetView.jsx';
import Search from './views/Search.jsx';
import CardSheet from './views/CardSheet.jsx';
import Graded from './views/Graded.jsx';
import Foreign from './views/Foreign.jsx';
import Duplicates from './views/Duplicates.jsx';
import { CompletionWatcher } from './ui/Complete.jsx';
import UndoToast from './ui/UndoToast.jsx';
import { Settings, Login } from './views/Misc.jsx';
import Sealed from './views/Sealed.jsx';
import { Lists, PokemonView, CollectionView } from './views/Lists.jsx';
import Icon from './ui/icons.jsx';
import { Spinner } from './ui/bits.jsx';
import { primeAudio } from './lib/recog/feedback.js';

const Scanner = lazy(() => import('./views/Scanner.jsx'));

const TABS = [
  { id: 'accueil', label: 'Accueil', icon: 'home', match: ['accueil', 'recherche'] },
  { id: 'collection', label: 'Collection', icon: 'cards', match: ['collection', 'blocs', 'bloc', 'set', 'etrangeres', 'gradees', 'mescartes', 'doublons', 'scelles'] },
  { id: 'scanner', label: 'Scanner', icon: 'scan', center: true },
  { id: 'listes', label: 'Listes', icon: 'heart', match: ['listes', 'liste', 'pokemon'] },
  { id: 'stats', label: 'Stats', icon: 'chart', match: ['stats', 'bilan'] },
];

export default function App() {
  const key = useApp((s) => s.key);
  useEffect(() => { if (key != null) start(); }, [key]);
  // sets possédés gardés hors ligne, quand l'app est calme (une fois par jour)
  useEffect(() => {
    if (key == null) return undefined;
    const t = setTimeout(() => keepOwnedSetsOffline({ getSet: getSetX, cardImage: cardImageX, getAllCards: getAllCardsX }), 15000);
    return () => clearTimeout(t);
  }, [key]);
  if (key == null) return <Login />;
  return <Main />;
}

function SyncDot() {
  const sync = useApp((s) => s.sync);
  const label = { syncing: 'Synchronisation…', offline: 'Hors ligne', error: 'Erreur de synchro', ok: 'Synchronisé', idle: '' }[sync.state];
  return <span className={`syncdot ${sync.state}`} title={label} aria-label={label} />;
}

/** Pastille visible seulement en cas de souci : hors ligne, synchro en erreur. Touche-la pour les détails. */
function NetChip() {
  const sync = useApp((s) => s.sync);
  const [online, setOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true), off = () => setOnline(false);
    window.addEventListener('online', on); window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);
  const off = !online || sync.state === 'offline';
  if (!off && sync.state !== 'error') return null;
  return (
    <button className={`net-chip ${off ? 'off' : 'err'}`} onClick={() => go('reglages')} role="status">
      <i />{off ? (document.body.classList.contains('scan-check') ? 'Hors ligne · réponses d\'après ta collection et tes sets gardés' : 'Hors ligne · tes ajouts partiront au retour du réseau') : 'Synchro en erreur · nouvel essai en cours'}
    </button>
  );
}

function Main() {
  const route = useRoute();
  const [hideMoney] = usePref('hideValue', true);
  const treeState = useTree();
  const [card, setCard] = useState(null);
  // Carte ouverte et liste d'où elle vient (pour passer à la précédente / suivante)
  const openCard = useCallback((c, list) => setCard({ ...c, _list: Array.isArray(list) ? list : null }), []);
  const idx = treeState.idx;
  // Ordinateur : « / » ouvre la recherche de l'accueil
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      e.preventDefault();
      setCard(null);
      const focus = () => document.getElementById('home-search')?.focus();
      if (document.getElementById('home-search')) focus(); else { go('accueil'); setTimeout(focus, 120); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const [page, arg] = route;
  const active = page === 'reglages' ? 'reglages' : TABS.find((t) => t.id === page || t.match?.includes(page))?.id;

  let view;
  if (page === 'blocs' || page === 'collection') view = <Blocs treeState={treeState} openCard={openCard} />;
  else if (page === 'bloc') view = <Serie id={arg} treeState={treeState} />;
  else if (page === 'set') {
    const sid = idx?.[arg]?.parent || arg; // un sous-ensemble s'affiche dans la page de son set
    view = idx ? <SetView key={sid} id={sid} idx={idx} openCard={openCard} /> : null;
  }
  else if (page === 'recherche') view = <Search idx={idx} openCard={openCard} />;
  else if (page === 'scelles') view = <Sealed treeState={treeState} sub={route.slice(1)} />;
  else if (page === 'listes') view = <Lists idx={idx} openCard={openCard} />;
  else if (page === 'pokemon') view = <PokemonView key={arg} dex={arg} idx={idx} openCard={openCard} />;
  else if (page === 'liste') view = <CollectionView key={arg} id={arg} idx={idx} openCard={openCard} />;
  else if (page === 'doublons') view = <Duplicates idx={idx} openCard={openCard} />;
  else if (page === 'etrangeres') view = <Foreign idx={idx} openCard={openCard} />;
  else if (page === 'gradees') view = <Graded idx={idx} openCard={openCard} />;
  else if (page === 'reglages') view = <Settings />;
  else if (page === 'bilan') view = <Bilan idx={idx} openCard={openCard} />;
  else if (page === 'stats') view = <Dashboard idx={idx} openCard={openCard} />;
  else if (page === 'mescartes') view = <Collection idx={idx} openCard={openCard} />;
  else if (page === 'scanner') view = <Suspense fallback={<Spinner label="Ouverture du scanner" />}><Scanner idx={idx} openCard={openCard} /></Suspense>;
  else view = <Home idx={idx} openCard={openCard} />;

  return (
    <div className={`shell ${page === 'scanner' ? 'scan-mode' : ''} ${hideMoney ? 'hide-money' : ''}`}>
      <ThemeSync />
      <CompletionWatcher idx={idx} />
      {page !== 'scanner' ? <UndoToast /> : null}
      <NetChip />
      <nav className="tabbar" aria-label="Navigation principale">
        <div className="brand"><img src="/icon-192.png" alt="" width="34" height="34" /><span>PokeMonaca</span><SyncDot /></div>
        {[...TABS, { id: 'reglages', label: 'Réglages', icon: 'gear', desk: true }].map((t) => (
          <button key={t.id} className={`${active === t.id ? 'on' : ''} ${t.desk ? 'desk-only' : ''} ${t.center ? 'tab-scan' : ''}`} onClick={() => { if (t.center) primeAudio(); go(t.id); }} aria-current={active === t.id ? 'page' : undefined}>
            <Icon name={t.icon} size={22} />
            <span>{t.label}</span>
          </button>
        ))}
      </nav>
      <main className="main">{view}</main>
      {card ? <CardSheet cardRef={card} list={card._list} idx={idx} onNav={(c) => setCard({ ...c, _list: card._list })} onClose={() => setCard(null)} /> : null}
    </div>
  );
}

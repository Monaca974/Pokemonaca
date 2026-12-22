import { useEffect, useState } from 'react';
import { useApp, settingsOf, updateSettings, syncNow, refreshPrices, logout, login } from '../lib/store.js';
import { PRICE_FIELDS, CONDITIONS } from '../lib/value.js';
import { clearCatalogCache } from '../lib/tcgdex.js';
import { ago, fmtInt } from '../lib/format.js';
import Icon from '../ui/icons.jsx';
import { Segmented } from '../ui/bits.jsx';
import { usePref } from '../lib/hooks.js';
import { motionWanted, setMotionWanted, askMotion } from './CardSheet.jsx';

const FIELD_HELP = {
  trend: 'Médiane des 7 derniers jours. Suit le marché sans les annonces isolées.',
  avg30: 'Moyenne sur 30 jours. Plus stable, réagit plus lentement.',
  low: 'Dernier plus bas prix relevé. Estimation prudente.',
};

export function Settings() {
  const settings = useApp(settingsOf);
  const sync = useApp((s) => s.sync);
  const job = useApp((s) => s.priceJob);
  const n = useApp((s) => Object.keys(s.coll.cards).length);
  const hasPw = useApp((s) => !!s.key);
  const [cleared, setCleared] = useState(false);
  return (
    <div className="page settings">
      <header className="page-head"><h1>Réglages</h1></header>

      <section className="panel">
        <h2 className="sec">Apparence</h2>
        <ThemePicker />
        <MotionToggle />
      </section>

      <section className="panel">
        <h2 className="sec">Prix de référence</h2>
        <div className="radios">
          {Object.entries(PRICE_FIELDS).map(([k, f]) => (
            <label key={k} className={`radio ${settings.priceField === k ? 'on' : ''}`}>
              <input type="radio" name="pf" checked={settings.priceField === k} onChange={() => updateSettings({ priceField: k })} />
              <span><strong>{f.label}{k === 'trend' ? ' (par défaut)' : ''}</strong><small>{FIELD_HELP[k]}</small></span>
            </label>
          ))}
        </div>
        <details className="more-help"><summary className="muted small">D'où viennent les prix ?</summary><p className="muted small">Source : prix des cartes françaises sur Cardmarket, relevés chaque jour par pkmcards.fr (de la série EX à aujourd'hui). pkmcards retient le prix le plus bas des annonces françaises en état Mint ou Near Mint. Pour voir le premier prix FR en état Good ou mieux, utilise le bouton « Voir sur Cardmarket » de la fiche, déjà filtré. Reverses, 1res éditions et autres variantes sans prix FR propre : prix FR de la carte × l'écart de prix observé sur Cardmarket. Cartes sans prix FR (Wizards, promos) : prix Cardmarket toutes langues, signalé sur la fiche. Les jours où le prix plonge ou s'envole par rapport aux jours voisins (souvent un exemplaire abîmé ou une annonce isolée) sont écartés.</p></details>
      </section>

      <section className="panel">
        <h2 className="sec">État des cartes</h2>
        <label className="toggle">
          <input type="checkbox" checked={!!settings.condAdjust} onChange={(e) => updateSettings({ condAdjust: e.target.checked })} />
          <span><strong>Ajuster la valeur selon l'état</strong><small>S'applique aux exemplaires pour lesquels tu as renseigné un état. Sans état, la carte est comptée Near Mint.</small></span>
        </label>
        <div className="coefs">
          {CONDITIONS.map((c) => <span key={c.k}><b>{c.k}</b> {Math.round(c.coef * 100)} %</span>)}
        </div>
      </section>

      <section className="panel">
        <h2 className="sec">Synchronisation</h2>
        <p className="small">
          <Icon name="cloud" size={16} /> {sync.state === 'syncing' ? 'Synchronisation…' : sync.state === 'offline' ? 'Hors ligne : tes modifications seront envoyées au retour du réseau.' : sync.state === 'error' ? `Synchro impossible : ${sync.error}. Tes modifications restent sur cet appareil, nouvel essai dans 30 s.` : `Synchronisé ${ago(sync.at)}`}
        </p>
        <p className="muted small">{fmtInt(n)} fiches de cartes enregistrées.</p>
        <div className="row-start">
          <button className="btn ghost" onClick={() => syncNow()}><Icon name="cloud" size={18} /> Synchroniser</button>
          <button className="btn ghost" disabled={!!job} onClick={() => refreshPrices({ force: true })}>
            <Icon name="refresh" size={18} /> {job ? `Prix ${job.done}/${job.total}` : 'Actualiser tous les prix'}
          </button>
          <button className="btn ghost" onClick={async () => { await clearCatalogCache(); setCleared(true); }}>
            <Icon name="trash" size={18} /> {cleared ? 'Cache vidé' : 'Vider le cache du catalogue'}
          </button>
        </div>
      </section>

      <section className="panel">
        <h2 className="sec">Application</h2>
        {hasPw ? <button className="btn danger ghost" onClick={logout}>Se déconnecter de cet appareil</button> : null}
        <p className="muted small">PokeMonaca v0.2. Données des cartes : TCGdex. Prix : Cardmarket.</p>
      </section>
    </div>
  );
}

/** Reflet holo qui suit l'inclinaison du téléphone (réglage propre à l'appareil). */
function MotionToggle() {
  const [on, setOn] = useState(motionWanted);
  const [denied, setDenied] = useState(false);
  const has = typeof window !== 'undefined' && 'DeviceOrientationEvent' in window && matchMedia('(pointer: coarse)').matches;
  const flip = async (v) => {
    setDenied(false);
    if (v && !(await askMotion())) { setDenied(true); return; }
    setMotionWanted(v); setOn(v);
  };
  return (
    <label className="toggle">
      <input type="checkbox" checked={on} onChange={(e) => flip(e.target.checked)} />
      <span><strong>Effet holo au mouvement</strong>
        <small>{denied ? "Accès aux capteurs refusé. Autorise « Mouvement et orientation » dans les réglages Safari, puis réessaie."
          : has ? "Le reflet de la carte suit l'inclinaison du téléphone. L'iPhone demande une autorisation au premier toucher de la carte."
          : 'Disponible sur téléphone. Sur ordinateur, le reflet suit la souris.'}</small></span>
    </label>
  );
}

export function Login() {
  const [pw, setPw] = useState('');
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(true);
  // Sans mot de passe côté serveur, on entre directement.
  useEffect(() => { login('').catch(() => setChecking(false)); }, []);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setErr(null);
    try { await login(pw); } catch (x) { setErr(x.message || 'Connexion impossible'); }
    setBusy(false);
  };
  if (checking) return <div className="login"><img src="/icon-192.png" alt="" width="88" height="88" /></div>;
  return (
    <div className="login">
      <form onSubmit={submit}>
        <img src="/icon-192.png" alt="" width="88" height="88" />
        <h1>PokeMonaca</h1>
        <p className="muted">Ta collection Pokémon, sur l'iPhone comme sur l'ordi.</p>
        <label className="field">
          <span>Mot de passe</span>
          <input type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="current-password" autoFocus />
        </label>
        {err ? <p className="warn">{err}</p> : null}
        <button className="btn primary block" disabled={!pw || busy}>{busy ? 'Connexion…' : 'Entrer'}</button>
      </form>
    </div>
  );
}

const resolveTheme = (t) => (t === 'auto' ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : t);

/** Applique le thème choisi (clair, sombre ou selon l'iPhone) à toute l'app. */
export function ThemeSync() {
  const [theme] = usePref('theme', 'light');
  useEffect(() => {
    const apply = () => {
      const t = resolveTheme(theme);
      document.documentElement.dataset.theme = t;
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t === 'dark' ? '#16181c' : '#e6e8eb');
    };
    apply();
    if (theme !== 'auto') return undefined;
    const mq = matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [theme]);
  return null;
}

function ThemePicker() {
  const [theme, setTheme] = usePref('theme', 'light');
  return (
    <Segmented value={theme} onChange={setTheme} options={[
      { value: 'light', label: 'Clair' }, { value: 'dark', label: 'Sombre' }, { value: 'auto', label: 'Comme l\'iPhone' },
    ]} />
  );
}

import { useEffect, useState } from 'react';
import { useApp, settingsOf, updateSettings, syncNow, refreshPrices, logout, login, useOfflineStatus, downloadOfflineNow } from '../lib/store.js';
import { PRICE_FIELDS, CONDITIONS } from '../lib/value.js';
import { clearCatalogCache } from '../lib/tcgdex.js';
import { ago, fmtInt } from '../lib/format.js';
import { soundOn, setSoundOn } from '../lib/recog/feedback.js';
import Icon from '../ui/icons.jsx';
import { Segmented, LabelSection, PageSlab } from '../ui/bits.jsx';
import { usePref, go } from '../lib/hooks.js';

const FIELD_HELP = {
  trend: 'Médiane des 7 derniers jours. Suit le marché sans les annonces isolées.',
  avg30: 'Moyenne sur 30 jours. Plus stable, réagit plus lentement.',
  low: 'Dernier plus bas prix relevé. Estimation prudente.',
};

export function Settings({ idx } = {}) {
  const idxName = (sid) => idx?.[sid]?.name || sid;
  const settings = useApp(settingsOf);
  const sync = useApp((s) => s.sync);
  const job = useApp((s) => s.priceJob);
  const n = useApp((s) => Object.keys(s.coll.cards).length);
  const nOwned = useApp((s) => Object.values(s.coll.cards).filter((e) => Object.values(e.q || {}).some((x) => x > 0)).length);
  const hasPw = useApp((s) => !!s.key);
  const [cleared, setCleared] = useState(false);
  const [tipsReset, setTipsReset] = useState(false);
  const off = useOfflineStatus();
  const [online, setOnline] = useState(typeof navigator === 'undefined' || navigator.onLine !== false);
  useEffect(() => { const a = () => setOnline(true), b = () => setOnline(false); window.addEventListener('online', a); window.addEventListener('offline', b); return () => { window.removeEventListener('online', a); window.removeEventListener('offline', b); }; }, []);
  return (
    <div className="page settings">
      <PageSlab back={{ onClick: () => (history.length > 1 ? history.back() : go('accueil')), label: 'Retour' }} title="Réglages" meta={<><span>Enregistrés et synchronisés</span><span>{fmtInt(nOwned)} cartes différentes</span></>} cell="v0.2" cellSub="PokeMonaca" />

      <LabelSection title="Apparence" meta="Thème et son du scanner">
        <ThemePicker />
        <ScanSoundToggle />
      </LabelSection>

      <LabelSection title="Prix de référence" meta="Pour la valeur de la collection et les prix affichés" cell={PRICE_FIELDS[settings.priceField].short} cellSub="Cardmarket">
        <div className="radios">
          {Object.entries(PRICE_FIELDS).map(([k, f]) => (
            <label key={k} className={`radio ${settings.priceField === k ? 'on' : ''}`}>
              <input type="radio" name="pf" checked={settings.priceField === k} onChange={() => updateSettings({ priceField: k })} />
              <span><strong>{f.label}{k === 'trend' ? ' (par défaut)' : ''}</strong><small>{FIELD_HELP[k]}</small></span>
            </label>
          ))}
        </div>
        <details className="more-help"><summary className="small">D'où viennent les prix ?</summary><p className="muted small">Source : prix des cartes françaises sur Cardmarket, relevés chaque jour par pkmcards.fr (de la série EX à aujourd'hui). pkmcards retient le prix le plus bas des annonces françaises en état Mint ou Near Mint. Pour voir le premier prix FR en état Good ou mieux, utilise le bouton « Voir sur Cardmarket » de la fiche, déjà filtré. Reverses, 1res éditions et autres variantes sans prix FR propre : prix FR de la carte × l'écart de prix observé sur Cardmarket. Cartes sans prix FR (Wizards, promos) : prix Cardmarket toutes langues, signalé sur la fiche. Les jours où le prix plonge ou s'envole par rapport aux jours voisins (souvent un exemplaire abîmé ou une annonce isolée) sont écartés.</p></details>
      </LabelSection>

      <LabelSection title="État des cartes" meta="Coefficient appliqué à la valeur" cell={settings.condAdjust ? 'Oui' : 'Non'} cellSub="ajustée">
        <label className="toggle">
          <input type="checkbox" checked={!!settings.condAdjust} onChange={(e) => updateSettings({ condAdjust: e.target.checked })} />
          <span><strong>Ajuster la valeur selon l'état</strong><small>S'applique aux exemplaires pour lesquels tu as renseigné un état. Sans état, la carte est comptée Near Mint.</small></span>
        </label>
        <div className="coefs">
          {CONDITIONS.filter((c) => ['M', 'NM', 'EX', 'GD'].includes(c.k)).map((c) => <span key={c.k}><b>{c.k}</b> {Math.round(c.coef * 100)} %</span>)}
        </div>
        <details className="more-help"><summary className="small">Autres états (sous Good)</summary>
          <div className="coefs">{CONDITIONS.filter((c) => !['M', 'NM', 'EX', 'GD'].includes(c.k)).map((c) => <span key={c.k}><b>{c.k}</b> {Math.round(c.coef * 100)} %</span>)}</div>
        </details>
      </LabelSection>

      <LabelSection title="Synchronisation" meta="Entre l'iPhone et l'ordinateur" cell={sync.state === 'syncing' ? '…' : sync.state === 'offline' ? 'Hors ligne' : sync.state === 'error' ? 'Erreur' : 'OK'} cellSub={sync.state === 'ok' || !sync.state ? ago(sync.at) : null}>
        <p className="small">
          <Icon name="cloud" size={16} /> {sync.state === 'syncing' ? 'Synchronisation…' : sync.state === 'offline' ? 'Hors ligne : tes modifications seront envoyées au retour du réseau.' : sync.state === 'error' ? `Synchro impossible : ${sync.error}. Tes modifications restent sur cet appareil, nouvel essai dans 30 s.` : `Synchronisé ${ago(sync.at)}`}
        </p>
        <p className="muted small">{fmtInt(nOwned)} cartes différentes dans ta collection{n > nOwned ? ` (+ ${fmtInt(n - nOwned)} fiche${n - nOwned > 1 ? 's' : ''} gardée${n - nOwned > 1 ? 's' : ''} pour la wishlist ou l'historique)` : ''}.</p>
        <div className="row-start">
          <button className="btn ghost" onClick={() => syncNow()}><Icon name="cloud" size={18} /> Synchroniser</button>
          <button className="btn ghost" disabled={!!job} onClick={() => refreshPrices({ force: true })}>
            <Icon name="refresh" size={18} /> {job ? `Prix ${job.done}/${job.total}` : 'Actualiser tous les prix'}
          </button>
          {/* vider le cache efface aussi ce qui est gardé hors ligne : on prévient, puis on retélécharge tout seul */}
          {cleared === 'ask' ? (
            <div className="confirm-row" role="alert">
              <p className="small">Les sets gardés pour la boutique seront effacés puis retéléchargés (quelques minutes, avec du réseau).</p>
              <button className="btn ghost small" onClick={() => setCleared(false)}>Garder</button>
              <button className="btn danger small" onClick={async () => {
                await clearCatalogCache();
                ['pm.offline.at', 'pm.offline.part', 'pm.offline.n', 'pm.offline.miss', 'pm.offline.total'].forEach((k) => localStorage.removeItem(k));
                setCleared(true);
                if (navigator.onLine !== false) downloadOfflineNow();
              }}><Icon name="trash" size={16} /> Vider</button>
            </div>
          ) : (
            <button className="btn ghost" onClick={() => setCleared('ask')} disabled={cleared === true}>
              <Icon name="trash" size={18} /> {cleared === true ? 'Cache vidé · retéléchargement en cours' : 'Vider le cache du catalogue'}
            </button>
          )}
        </div>
      </LabelSection>

      <LabelSection title="Hors ligne" meta={`Le scanner, ${off.n ? `${off.n} sets` : 'tes sets'}, ta wishlist et les sets ouverts ce mois-ci`}
        cell={off.prog || off.running ? 'En cours' : off.at ? ago(off.at) : '—'} cellSub={off.prog ? (off.prog === 'scanner' ? 'scanner' : `set ${off.prog}`) : off.at ? 'mis à jour' : 'pas encore'}>
        {off.scan && off.full && !off.miss.length && !off.prog && !off.running
          ? <p className="ok small offline-ready"><Icon name="check" size={16} /> Prêt pour la boutique : scanner et {fmtInt(off.n)} set{off.n > 1 ? 's' : ''} gardés sur ce téléphone.</p>
          : off.at && off.miss.length && !off.prog && !off.running
          ? <p className="warn small">{fmtInt(off.n)} set{off.n > 1 ? 's' : ''} sur {fmtInt(off.total)} gardé{off.n > 1 ? 's' : ''} : {off.miss.map((sid) => idxName(sid)).join(', ')} pas encore (réseau). Touche « Réessayer ».</p>
          : <p className="muted small">{off.prog || off.running ? `Téléchargement en cours${off.prog === 'scanner' ? ' : scanner' : off.prog ? ` : set ${off.prog}` : '…'}. Tu peux continuer à utiliser l'app.` : 'Se télécharge tout seul peu après l\u2019ouverture de l\u2019app, avec du réseau.'}</p>}
        <button className="btn ghost small" disabled={off.running || !online} onClick={() => downloadOfflineNow()}>
          <Icon name="download" size={16} /> {off.running ? 'Téléchargement…' : !online ? 'Hors ligne' : off.miss.length ? 'Réessayer' : off.at ? 'Mettre à jour maintenant' : 'Télécharger maintenant'}
        </button>
      </LabelSection>

      <LabelSection title="Aide" meta="Les explications courtes montrées une seule fois">
        <p className="small"><b>TL</b> : pas de prix FR, prix Cardmarket toutes langues. Sans mention : prix FR. <b>FR estimé</b> : prix FR de la carte ajusté pour cette version. <b>Bonus</b> : cartes hors %, hors master set.</p>
        <button className="btn ghost small" onClick={() => { Object.keys(localStorage).filter((k) => k.startsWith('pm.pref.tip.')).forEach((k) => localStorage.removeItem(k)); setTipsReset(true); }}>
          <Icon name="refresh" size={16} /> {tipsReset ? 'Astuces réaffichées' : 'Revoir les astuces'}
        </button>
      </LabelSection>

      <p className="muted small settings-foot">Données des cartes : TCGdex. Prix : Cardmarket, via pkmcards.fr.</p>
      {hasPw ? <button className="btn danger ghost" onClick={logout}>Se déconnecter de cet appareil</button> : null}
    </div>
  );
}

/** Son joué quand le scanner reconnaît une carte (réglage propre à l'appareil). */
function ScanSoundToggle() {
  const [on, setOn] = useState(soundOn);
  return (
    <label className="toggle">
      <input type="checkbox" checked={on} onChange={(e) => { setSoundOn(e.target.checked); setOn(e.target.checked); }} />
      <span><strong>Son du scanner</strong><small>Petit son quand une carte est reconnue. L'écran tremble légèrement dans tous les cas.</small></span>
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

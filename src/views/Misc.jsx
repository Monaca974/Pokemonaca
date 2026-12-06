import { useEffect, useState } from 'react';
import { useApp, settingsOf, updateSettings, syncNow, refreshPrices, logout, login } from '../lib/store.js';
import { PRICE_FIELDS, CONDITIONS } from '../lib/value.js';
import { clearCatalogCache } from '../lib/tcgdex.js';
import { ago, fmtInt } from '../lib/format.js';
import Icon from '../ui/icons.jsx';

const FIELD_HELP = {
  trend: 'Moyenne pondérée des ventes récentes sur Cardmarket, lissée pour écarter les ventes aberrantes. La référence la plus utilisée.',
  avg30: 'Moyenne des ventes des 30 derniers jours. Plus stable, réagit plus lentement aux hausses et baisses.',
  low: "L'annonce la moins chère du moment. Estimation prudente, proche d'une revente rapide.",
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
        <h2 className="sec">Prix de référence</h2>
        <div className="radios">
          {Object.entries(PRICE_FIELDS).map(([k, f]) => (
            <label key={k} className={`radio ${settings.priceField === k ? 'on' : ''}`}>
              <input type="radio" name="pf" checked={settings.priceField === k} onChange={() => updateSettings({ priceField: k })} />
              <span><strong>{f.label}{k === 'trend' ? ' (par défaut)' : ''}</strong><small>{FIELD_HELP[k]}</small></span>
            </label>
          ))}
        </div>
        <p className="muted small">Source : Cardmarket via TCGdex, mis à jour une fois par jour. Le prix couvre en général toutes les langues ; pour les reverses, c'est le prix reverse de Cardmarket qui est utilisé.</p>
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
          <Icon name="cloud" size={16} /> {sync.state === 'syncing' ? 'Synchronisation…' : sync.state === 'offline' ? 'Hors ligne : tes modifications seront envoyées au retour du réseau.' : sync.state === 'error' ? `Erreur : ${sync.error}` : `Synchronisé ${ago(sync.at)}`}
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
        <p className="muted small">PokeMonaca v0.1 · étape 1 (cartes et valeur). Données des cartes : TCGdex. Prix : Cardmarket.</p>
      </section>
    </div>
  );
}

export function Sealed() {
  return (
    <div className="page">
      <header className="page-head"><h1>Scellés</h1></header>
      <section className="panel soon">
        <Icon name="box" size={36} />
        <h2>Arrive à l'étape 2</h2>
        <p className="muted">Liste des displays, ETB, coffrets et petits produits français par set, avec quantité, prix et date d'achat, et relevé hebdomadaire des prix Cardmarket. Leur valeur s'ajoutera automatiquement au total de l'accueil.</p>
      </section>
    </div>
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

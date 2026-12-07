import { getStore } from '@netlify/blobs';
import fs from 'node:fs';
import path from 'node:path';

// Stockage : Netlify Blobs en production, dossier local pour les tests (PM_LOCAL_STORE=/chemin).
function fileStore(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const f = (k) => path.join(dir, encodeURIComponent(k) + '.json');
  return {
    async get(k) {
      try { return JSON.parse(fs.readFileSync(f(k), 'utf8')); } catch { return null; }
    },
    async setJSON(k, v) { fs.writeFileSync(f(k), JSON.stringify(v)); },
    async delete(k) { try { fs.unlinkSync(f(k)); } catch { /* absent */ } },
    async list({ prefix = '' } = {}) {
      const blobs = fs.readdirSync(dir).map((n) => decodeURIComponent(n.replace(/\.json$/, ''))).filter((k) => k.startsWith(prefix)).map((key) => ({ key }));
      return { blobs };
    },
  };
}

let local;
/**
 * Accès au stockage. En production, le client Netlify Blobs est recréé à chaque appel : il porte un jeton
 * propre à la requête en cours, qui expire ; le garder d'une requête à l'autre provoquait des erreurs 502.
 */
export function store() {
  if (process.env.PM_LOCAL_STORE) return (local ||= fileStore(process.env.PM_LOCAL_STORE));
  const s = () => getStore({ name: 'pokemonaca', consistency: 'strong' });
  return {
    get: (k) => s().get(k, { type: 'json' }),
    setJSON: (k, v) => s().setJSON(k, v),
    delete: (k) => s().delete(k),
    list: (o) => s().list(o),
  };
}

export const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });

/** Mot de passe facultatif : sans variable APP_PASSWORD, l'accès est libre. Sinon il doit correspondre. */
export function checkAuth(req) {
  const pw = process.env.APP_PASSWORD;
  if (!pw) return null;
  const got = req.headers.get('x-pm-key') || '';
  let diff = got.length ^ pw.length;
  for (let i = 0; i < Math.max(got.length, pw.length); i++) diff |= (got.charCodeAt(i) || 0) ^ (pw.charCodeAt(i) || 0);
  return diff ? json({ error: 'Mot de passe incorrect' }, 401) : null;
}

export const today = () => new Date().toLocaleDateString('fr-CA', { timeZone: 'Europe/Paris' }); // AAAA-MM-JJ

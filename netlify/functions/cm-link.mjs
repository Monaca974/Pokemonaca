// GET /api/cm-link?c=<id TCGdex>&p=<idProduct Cardmarket>&n=<nom anglais>
// Redirige vers la fiche Cardmarket de la carte (site en français), filtrée sur les annonces
// en français en état Good ou mieux. À défaut, recherche sur le nom exact du produit Cardmarket.
import { store } from '../lib/common.mjs';
import { cmName } from '../lib/cmnames.mjs';

const FILTERS = { language: '2', minCondition: '4' }; // 2 = français ; 4 = Good (MT 1, NM 2, EX 3, GD 4)
const search = (q) => `https://www.cardmarket.com/fr/Pokemon/Products/Search?category=-1&searchString=${encodeURIComponent(q)}&mode=gallery`;

let setsCache = null;
async function ptcgSets() {
  if (setsCache) return setsCache;
  const base = process.env.URL || 'https://pokemonaca.netlify.app';
  setsCache = await fetch(`${base}/data/ptcg-sets.json`).then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
  return setsCache;
}

// Sets trop récents pour pokemontcg.io : adresse Cardmarket reconstruite (extension + code + numéro).
// Plusieurs cartes du même nom dans un set sont distinguées par V1, V2… dans l'ordre des numéros.
const CM_SETS = { '30th': { exp: '30th-Celebration', code: '30C' } };
const setCards = {};
const slug = (n) => n.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/['’.]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '');

async function builtPath(cardId) {
  const m = cardId.match(/^(.*)-([^-]+)$/);
  const conf = m && CM_SETS[m[1]];
  if (!conf) return null;
  if (!setCards[m[1]]) {
    const st = await fetch(`https://api.tcgdex.net/v2/en/sets/${m[1]}`, { signal: AbortSignal.timeout(4000) }).then((r) => r.json());
    setCards[m[1]] = st.cards || [];
  }
  const cards = setCards[m[1]];
  const card = cards.find((c) => c.localId === m[2]);
  if (!card) return null;
  const same = cards.filter((c) => c.name === card.name).sort((a, b) => a.localId.localeCompare(b.localId, 'en', { numeric: true }));
  const v = same.length > 1 ? `-V${same.indexOf(card) + 1}` : '';
  return `/fr/Pokemon/Products/Singles/${conf.exp}/${slug(card.name)}${v}-${conf.code}${card.localId}`;
}

/** Chemin de la fiche Cardmarket d'une carte, retrouvé via pokemontcg.io (gardé en cache). */
async function productPath(cardId, dbg) {
  const s = store();
  const cache = (await s.get('cm-paths2')) || {};
  const hit = cache[cardId];
  if (!dbg && typeof hit === 'string') return hit;
  if (!dbg && hit && Date.now() - hit.miss < 7 * 864e5) return null; // introuvable : on réessaie dans une semaine
  const m = cardId.match(/^(.*)-([^-]+)$/);
  if (!m) return null;
  const ps = (await ptcgSets())[m[1]];
  if (!ps) return null;
  const num = /^\d+$/.test(m[2]) ? String(parseInt(m[2], 10)) : m[2];
  let path = null, notFound = false;
  for (let i = 0; i < 3 && !path && !notFound; i++) {
    if (i) await new Promise((r) => setTimeout(r, 500));
    try {
      const r = await fetch(`https://prices.pokemontcg.io/cardmarket/${ps}-${num}`, { redirect: 'manual', signal: AbortSignal.timeout(3000) });
      const loc = r.headers.get('location');
      if (dbg) dbg.push({ url: `${ps}-${num}`, status: r.status, loc });
      if (loc && /cardmarket\.com\/[a-z]{2}\/Pokemon\/Products\/Singles\//.test(loc)) path = new URL(loc).pathname.replace(/^\/[a-z]{2}\//, '/fr/');
      else if (r.status === 404) notFound = true;
    } catch (e) { console.log('cm-path', cardId, e.message); }
  }
  if (!path && !notFound) return null; // service indisponible : on ne garde rien en cache
  cache[cardId] = path || { miss: Date.now() };
  await s.setJSON('cm-paths2', cache);
  return path;
}

export default async (req) => {
  const u = new URL(req.url);
  const c = (u.searchParams.get('c') || '').slice(0, 60);
  const p = parseInt(u.searchParams.get('p'), 10);
  const n = (u.searchParams.get('n') || '').slice(0, 120);
  let location = null;
  const dbg = u.searchParams.has('dbg') ? [] : null;
  if (c) {
    const path = (await builtPath(c).catch((e) => { dbg?.push(String(e)); return null; }))
      || (await productPath(c, dbg).catch((e) => { dbg?.push(String(e)); return null; }));
    if (dbg) return new Response(JSON.stringify({ path, dbg }), { headers: { 'content-type': 'application/json' } });
    if (path) location = `https://www.cardmarket.com${path}?${new URLSearchParams(FILTERS)}`;
  }
  if (!location) {
    let name = null;
    if (p > 0) { try { name = await cmName(p); } catch (e) { console.log('cm-link', e.message); } }
    const q = name || n;
    location = q ? search(q) : 'https://www.cardmarket.com/fr/Pokemon';
  }
  return new Response(null, { status: 302, headers: { location, 'cache-control': 'no-store' } });
};

export const config = { path: '/api/cm-link' };

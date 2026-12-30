/**
 * Recherche de cartes : nom (français ou anglais), numéro (25, 025/165, CC 022), set (nom, sigle, code EB07,
 * surnom « 30 ans »), rareté (SIR, alternative, gold…), version (reverse, 1re édition) et surnoms
 * (liste publique/data/nicknames.json + surnoms ajoutés dans la fiche d'une carte).
 */
import { cached } from './tcgdex.js';
import { norm } from './format.js';
import { EXTRA_30TH } from './variants.js';

const H = 3600 * 1000;
let dataPromise = null;

/** Données de recherche (search.json + nicknames.json), mises en cache une semaine. */
export function getSearchData() {
  return (dataPromise ||= cached('searchdata2', 24 * H, async () => {
    const [a, b, f] = await Promise.all(['/data/search.json', '/data/nicknames.json', '/data/foreign.json'].map((u) => fetch(u, { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : null))));
    return { s: a, n: b, f };
  }).then(prepare));
}

const words = (s) => norm(s).replace(/[^a-z0-9★☆δ]+/g, ' ').trim();

/** Prépare des tables de recherche rapides à partir des fichiers bruts. */
function prepare(raw) {
  const s = raw?.s || {}, n = raw?.n || {};
  const byId = new Map(); // id -> mots ajoutés (raretés, versions, surnoms)
  const nickById = new Map(); // id -> surnoms (pour le classement et l'affichage)
  const add = (m, id, w) => m.set(id, (m.get(id) || '') + ' ' + w);
  for (const [rar, ids] of Object.entries(s.rar || {})) {
    const w = words(`${rar} ${s.rw?.[rar] || ''}`);
    for (const id of ids.split(' ')) add(byId, id, w);
  }
  for (const id of (s.rev || '').split(' ')) if (id) add(byId, id, 'reverse');
  for (const id of (s.ed1 || '').split(' ')) if (id) add(byId, id, '1re 1ere premiere edition 1st first ed1');
  // versions ajoutées par l'app (reverse des Decks Combat 30 ans, Évoli Cosmos)
  for (const [lid, list] of Object.entries(EXTRA_30TH)) for (const [kind, from] of list) add(byId, `30th-${lid}`, words(`${kind} ${from}`));
  const byName = []; // surnoms par nom de carte (n), éventuellement limité à un set (s)
  let star = '';
  for (const e of n.cards || []) {
    const w = words(e.a.join(' '));
    if (e.c) for (const id of e.c) { add(byId, id, w); nickById.set(id, [...(nickById.get(id) || []), ...e.a]); }
    if (e.n) byName.push({ name: norm(e.n), set: e.s || null, w, a: e.a });
    if (e.star) star = w;
  }
  const setWords = {};
  for (const [id, al] of Object.entries(s.sets || {})) setWords[id] = words(al.join(' '));
  const en = {};
  for (const [fr, e] of Object.entries(s.en || {})) en[fr] = words(e);
  const names = Object.entries(n.names || {}).map(([alias, fr]) => [norm(fr), words(alias)]);
  // Cartes spéciales étrangères : mots de recherche (nom français, nom d'origine, surnom, langue)
  const foreign = raw?.f?.en || [];
  for (const c of foreign) {
    add(byId, c.id, words(`${c.name} ${c.orig} ${c.nick} etrangere anglaise ${c.year}`));
    nickById.set(c.id, [...(nickById.get(c.id) || []), c.nick]);
  }
  return { byId, nickById, byName, star, setWords, en, names, foreign, foreignJp: raw?.f?.jp || [] };
}

/** Mots de recherche d'une carte : nom, nom anglais, set, raretés, versions, surnoms. */
export function cardHay(c, st, data, custom) {
  const name = norm(c.name);
  let h = `${c.name} ${st?.name || ''} ${st?.serieName || ''}`;
  if (data) {
    h += ` ${data.en[c.name] || ''} ${data.setWords[st?.id] || ''} ${data.byId.get(c.id) || ''}`;
    for (const b of data.byName) if (name === b.name && (!b.set || b.set === st?.id)) h += ' ' + b.w;
    if (data.star && /[★☆]/.test(c.name)) h += ' ' + data.star;
    for (const [fr, w] of data.names) if (name.startsWith(fr)) h += ' ' + w;
  }
  if (custom) h += ' ' + custom;
  return ` ${words(h)} `;
}

/** Surnoms connus d'une carte (liste publique), pour la fiche. */
export function nicknamesOf(c, setId, data) {
  if (!data || !c) return [];
  const name = norm(c.name);
  const out = [...(data.nickById.get(c.id) || [])];
  for (const b of data.byName) if (name === b.name && (!b.set || b.set === setId)) out.push(...b.a);
  return [...new Set(out)];
}

/** Mots de la requête. « 025/165 » reste entier pour viser numéro + total. */
export const queryTokens = (q) => norm(q).replace(/[^a-z0-9★☆δ/]+/g, ' ').trim().split(' ').filter(Boolean);

const num = (s) => String(s || '').toLowerCase().replace(/^0+(?=.)/, '');

/** Un mot de la requête correspond-il à la carte ? Préfixe de mot (≥ 3 lettres) ou mot exact (1-2 lettres). */
export function tokenMatch(t, r) {
  if (t.includes('/')) {
    const [a, b] = t.split('/');
    return (!a || num(r.c.localId) === num(a)) && (!b || +b === +(r.st?.cardCount?.official || 0));
  }
  if (/\d/.test(t) && num(r.c.localId) === num(t)) return true;
  return t.length <= 2 ? r.hay.includes(` ${t} `) : r.hay.includes(` ${t}`);
}

/** Classement : surnom ou nom qui commence par la requête d'abord. */
export function rankResults(list, toks, nickOf) {
  const first = toks[0] || '';
  const score = (r) => {
    const nk = nickOf ? nickOf(r) : '';
    const nameW = ` ${norm(r.c.name).replace(/[^a-z0-9]+/g, ' ')} `;
    let s = 0;
    // la carte porte un surnom qui correspond à la recherche
    if (nk.trim() && toks.some((t) => nk.includes(` ${t}`)) && toks.every((t) => nk.includes(` ${t}`) || nameW.includes(` ${t}`) || tokenMatch(t, r))) s += 4;
    if (nameW.includes(` ${first} `)) s += 2; // « mew » avant « mewtwo »
    else if (nameW.startsWith(` ${first}`)) s += 1;
    if (norm(r.c.name).trim() === toks.join(' ')) s += 1.5; // nom exact
    if (r.st?.foreign || r.st?.lang === 'en' || /[a-z]/.test(r.c.name) && / (on|the|with|of|delivery)\b/i.test(r.c.name)) s -= 1.5; // cartes en anglais après
    if (/____/.test(r.c.name)) s -= 2; // « Pikachu de ____ » : carte sans vrai nom français
    return s;
  };
  // à pertinence égale : les sets les plus récents d'abord (en boutique, la carte en main est souvent récente)
  const rd = (r) => r.st?.relT || Date.parse(r.st?.releaseDate || '') || 0;
  return list.map((r, i) => [score(r), i, r]).sort((a, b) => b[0] - a[0] || rd(b[2]) - rd(a[2]) || a[1] - b[1]).map((x) => x[2]);
}

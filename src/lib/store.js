// État de l'app : collection locale (hors ligne) + synchro avec Netlify + prix.
import { useEffect, useState, useSyncExternalStore } from 'react';
import { get as idbGet, set as idbSet } from 'idb-keyval';
import { mergeState, diffState, emptyState } from './merge.js';
import { compactPrice, qtyOf, DEFAULT_SETTINGS, PRICE_VERSION, registerBaseProducts } from './value.js';
import { variantsOf } from './variants.js';
import { getCard } from './tcgdex.js';
import { pool } from './tcgdexCore.js';

const LS = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* quota */ } },
  del(k) { try { localStorage.removeItem(k); } catch { /* rien */ } },
};

let S = {
  key: LS.get('pm.key', null),
  coll: LS.get('pm.coll', emptyState()),
  base: LS.get('pm.base', emptyState()),
  prices: {},
  sync: { state: 'idle', at: LS.get('pm.syncAt', null), error: null },
  priceJob: null, // { done, total }
  frJob: null, // prix FR en cours de relevé { done, total }
  sealedPrices: LS.get('pm.sp', { at: null, prices: {} }),
};
const subs = new Set();
const emit = () => subs.forEach((f) => f());
const setS = (patch) => { S = { ...S, ...patch }; emit(); };

export function useApp(selector = (s) => s) {
  return useSyncExternalStore((f) => (subs.add(f), () => subs.delete(f)), () => selector(S));
}
export const getApp = () => S;
let settingsCache = { src: undefined, out: null };
/** Réglages fusionnés avec les valeurs par défaut (même objet tant qu'ils ne changent pas). */
export const settingsOf = (s = S) => {
  const src = s.coll.settings;
  if (settingsCache.src !== src || !settingsCache.out) settingsCache = { src, out: { ...DEFAULT_SETTINGS, ...(src || {}) } };
  return settingsCache.out;
};

// ---------- API Netlify ----------
async function api(path, body) {
  const res = await fetch(path, {
    method: body ? 'POST' : 'GET',
    headers: { 'content-type': 'application/json', 'x-pm-key': S.key || '' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) { const e = new Error(data.error || 'Mot de passe incorrect'); e.auth = true; throw e; }
  if (!res.ok) throw new Error(data.error || (res.status >= 500 ? `le serveur ne répond pas (code ${res.status})` : `requête refusée (code ${res.status})`));
  return data;
}

/** Connexion. key = '' quand le serveur n'a pas de mot de passe. */
export async function login(key) {
  const prev = S.key;
  S.key = key;
  try {
    await api('/api/sync');
    LS.set('pm.key', key);
    setS({ key });
    start();
    return true;
  } catch (e) {
    S.key = prev;
    throw e;
  }
}

export function logout() {
  LS.del('pm.key');
  setS({ key: null });
}

// ---------- Synchro ----------
let syncTimer = null, syncing = null, again = false;
function persist() { LS.set('pm.coll', S.coll); }

export function scheduleSync(ms = 1200) {
  clearTimeout(syncTimer);
  syncTimer = setTimeout(syncNow, ms);
}

export async function syncNow() {
  if (S.key == null) return;
  if (syncing) { again = true; return syncing; }
  syncing = (async () => {
    setS({ sync: { ...S.sync, state: 'syncing', error: null } });
    try {
      const changes = diffState(S.base, S.coll);
      const { state } = await api('/api/sync', { changes });
      const coll = mergeState(state, diffState(state, S.coll)); // garde les modifs faites pendant l'envoi
      const at = Date.now();
      LS.set('pm.base', state); LS.set('pm.syncAt', at);
      S = { ...S, base: state, coll };
      persist();
      setS({ sync: { state: 'ok', at, error: null } });
    } catch (e) {
      if (e.auth) { logout(); return; }
      const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
      setS({ sync: { ...S.sync, state: offline ? 'offline' : 'error', error: e.message } });
      scheduleSync(30000);
    } finally {
      syncing = null;
      if (again) { again = false; scheduleSync(200); }
    }
  })();
  return syncing;
}

// ---------- Modifications de la collection ----------
const fillEntry = (e) => (e ? Object.assign(e, { q: e.q || {}, vt: e.vt || {}, vl: e.vl || {}, c: e.c || [], mp: e.mp || {} }) : null);

/** Plusieurs modifications d'un coup, une seule sauvegarde. */
function mutateMany(map, changes) {
  if (!changes.length) return;
  const t = Date.now();
  const m = { ...S.coll[map] };
  for (const [id, fn] of changes) { const cur = m[id]; const next = fn(cur ? structuredClone(cur) : null); next.t = t; m[id] = next; }
  S = { ...S, coll: { ...S.coll, [map]: m } };
  persist(); emit(); scheduleSync();
}

function mutate(map, id, fn) {
  const cur = S.coll[map][id];
  const next = fn(cur ? (map === 'cards' ? fillEntry(structuredClone(cur)) : structuredClone(cur)) : null);
  next.t = Date.now();
  S = { ...S, coll: { ...S.coll, [map]: { ...S.coll[map], [id]: next } } };
  persist(); emit(); scheduleSync();
}

const metaOf = (card) => ({
  n: card.name, s: card.set?.id || card.s, l: card.localId ?? card.l, img: card.image || card.img || null,
  r: card.rarity || card.r || null, dex: card.dexId || card.dex || null,
});

function baseEntry(card) {
  return { ...metaOf(card), q: {}, vt: {}, vl: {}, c: [], mp: {} };
}

// ---------- Annuler ----------
// Garde l'état d'avant des cartes modifiées : les gestes rapprochés (ou sur la même carte) forment un seul « Annuler ».
const qtyTotal = (e) => Object.values(e?.q || {}).reduce((s, n) => s + (n > 0 ? n : 0), 0);
function recordUndo(id, name) {
  const prev = S.coll.cards[id] ? structuredClone(S.coll.cards[id]) : null;
  const now = Date.now(), u = S.undo;
  let rec;
  if (u && now - u.last < 5000 && (now - u.last < 1500 || (u.ids.length === 1 && u.ids[0] === id))) {
    rec = { ...u, last: now, prev: { ...u.prev }, names: { ...u.names } };
    if (!(id in rec.prev)) { rec.prev[id] = prev; rec.ids = [...u.ids, id]; rec.names[id] = name; }
  } else rec = { last: now, prev: { [id]: prev }, ids: [id], names: { [id]: name } };
  S = { ...S, undo: rec };
}
/** Écart de quantité depuis le début du geste en cours (pour le bandeau). */
export function undoDelta(u) {
  return u ? u.ids.reduce((s, id) => s + qtyTotal(S.coll.cards[id]) - qtyTotal(u.prev[id]), 0) : 0;
}
export function clearUndo() { if (S.undo) { S = { ...S, undo: null }; emit(); } }
/** Instantané des cartes avant un ajout groupé (scanner), pour pouvoir l'annuler d'un coup. */
export function snapshotCards(ids) {
  return Object.fromEntries([...new Set(ids)].map((id) => [id, S.coll.cards[id] ? structuredClone(S.coll.cards[id]) : null]));
}
export function restoreCards(prev) {
  mutateMany('cards', Object.keys(prev).map((id) => [id, (cur) => (prev[id] ? structuredClone(prev[id]) : { ...cur, q: {}, c: [], a: undefined })]));
}
export function undoLast() {
  const u = S.undo; if (!u) return;
  S = { ...S, undo: null };
  mutateMany('cards', u.ids.map((id) => [id, (cur) => (u.prev[id] ? structuredClone(u.prev[id]) : { ...cur, q: {}, c: [], a: undefined })]));
}

/** Fixe la quantité d'une variante. card = détail TCGdex ; variant = { key, label, type }. */
export function setQty(card, variant, qty) {
  qty = Math.max(0, Math.min(999, qty | 0));
  const id = card.id;
  if ((S.coll.cards[id]?.q?.[variant.key] || 0) !== qty) recordUndo(id, card.name);
  mutate('cards', id, (e) => {
    e = e || baseEntry(card);
    Object.assign(e, metaOf(card));
    const before = e.q[variant.key] || 0;
    e.q[variant.key] = qty;
    e.vt[variant.key] = variant.type;
    e.vl[variant.key] = variant.label;
    const detailed = e.c.filter((c) => c.vk === variant.key);
    if (detailed.length > qty) { // retire les exemplaires détaillés en trop (les plus récents)
      const drop = new Set(detailed.slice(qty).map((c) => c.id));
      e.c = e.c.filter((c) => !drop.has(c.id));
    }
    if (qty > before) e.a = Date.now();
    return e;
  });
  if (qty > 0 && !S.prices[id]) priceFromDetail(card);
  if (qty > 0 && !S.prices[id]?.fr) refreshFrPrices([id]);
}

export const addQty = (card, variant, delta) => setQty(card, variant, (S.coll.cards[card.id]?.q?.[variant.key] || 0) + delta);

/** Ajoute ou modifie un exemplaire détaillé (état, gradation, achat, note). */
export function saveCopy(card, variant, copy) {
  mutate('cards', card.id, (e) => {
    e = e || baseEntry(card);
    const c = { ...copy, vk: variant.key, id: copy.id || Math.random().toString(36).slice(2, 10) };
    const i = e.c.findIndex((x) => x.id === c.id);
    if (i >= 0) e.c[i] = c; else e.c.push(c);
    const n = e.c.filter((x) => x.vk === variant.key).length;
    if ((e.q[variant.key] || 0) < n) { e.q[variant.key] = n; e.a = Date.now(); }
    e.vt[variant.key] = variant.type; e.vl[variant.key] = variant.label;
    return e;
  });
}

export function deleteCopy(cardId, copyId, alsoQty) {
  if (alsoQty) recordUndo(cardId, S.coll.cards[cardId]?.n || '');
  mutate('cards', cardId, (e) => {
    const c = e.c.find((x) => x.id === copyId);
    e.c = e.c.filter((x) => x.id !== copyId);
    if (alsoQty && c && e.q[c.vk] > 0) e.q[c.vk] -= 1;
    return e;
  });
}

export function setManualPrice(card, variant, price) {
  mutate('cards', card.id, (e) => {
    e = e || baseEntry(card);
    if (price == null || price === '' || !(+price > 0)) delete e.mp[variant.key];
    else e.mp[variant.key] = +(+price).toFixed(2);
    e.vt[variant.key] = variant.type; e.vl[variant.key] = variant.label;
    return e;
  });
}

export function addCustomVariant(card, variant) {
  mutate('cards', card.id, (e) => {
    e = e || baseEntry(card);
    e.cv = [...(e.cv || []).filter((v) => v.key !== variant.key), variant];
    return e;
  });
}

// ---------- Scellés ----------
const rid = () => Math.random().toString(36).slice(2, 10);
const sealedBase = (m) => ({ id: m.id, p: m.p || null, s: m.s || null, type: m.type || 'autre', n: m.n, img: m.img || null, qty: 0, lots: [], custom: !!m.custom });

/** Fixe la quantité possédée d'un produit scellé (m = { id, s, type, n }). */
export function setSealedQty(m, qty) {
  qty = Math.max(0, Math.min(999, qty | 0));
  mutate('sealed', m.id, (e) => {
    e = e || sealedBase(m);
    if (m.img && !e.img) e.img = m.img;
    if (qty > (e.qty || 0)) e.a = Date.now();
    e.qty = qty; e.del = false;
    return e;
  });
}

export function updateSealed(m, patch) {
  mutate('sealed', m.id, (e) => ({ ...(e || sealedBase(m)), ...patch }));
}

/** Ajoute ou modifie un achat (lot) : { id?, qty, bp (prix total payé), bd, note }. */
export function saveLot(m, lot) {
  mutate('sealed', m.id, (e) => {
    e = e || sealedBase(m);
    const l = { ...lot, id: lot.id || rid() };
    const i = (e.lots || []).findIndex((x) => x.id === l.id);
    e.lots = i >= 0 ? e.lots.map((x) => (x.id === l.id ? l : x)) : [...(e.lots || []), l];
    const bought = e.lots.reduce((n, x) => n + (x.qty || 0), 0);
    if ((e.qty || 0) < bought) { e.qty = bought; e.a = Date.now(); }
    return e;
  });
}

export function deleteLot(m, lotId) {
  mutate('sealed', m.id, (e) => ({ ...e, lots: (e.lots || []).filter((x) => x.id !== lotId) }));
}

export function addCustomSealed({ n, s, type }) {
  const id = `custom:${rid()}`;
  mutate('sealed', id, () => ({ ...sealedBase({ id, s, type, n, custom: true }), qty: 1, a: Date.now() }));
  return id;
}

export function removeSealed(id) {
  mutate('sealed', id, (e) => ({ ...e, qty: 0, lots: [], del: true }));
}

/** Prix relevés chaque semaine (public/data/sealed-prices.json) recopiés dans les produits possédés. */
export async function loadSealedPrices() {
  try {
    const r = await fetch('/data/sealed-prices.json', { cache: 'no-cache' });
    if (!r.ok) return;
    const file = await r.json();
    for (const [id, p] of Object.entries(file.prices || {})) {
      const e = S.coll.sealed[id];
      if (!e || !(e.qty > 0) || !(p.price > 0)) continue;
      if (e.price === p.price && e.pu === p.date) continue;
      mutate('sealed', id, (x) => ({ ...x, price: p.price, pu: p.date, src: p.src || 'Cardmarket' }));
    }
  } catch { /* hors ligne */ }
}

export function updateSettings(patch) {
  const settings = { ...settingsOf(), ...patch, t: Date.now() };
  S = { ...S, coll: { ...S.coll, settings } };
  persist(); emit(); scheduleSync();
}

// ---------- Prix ----------
let pricesDirty = {};
let pushTimer = null;

function storePrice(id, pe) {
  const old = S.prices[id]?.fr;
  if (old && (pe.fr?.d || 0) < (old.d || 0)) pe = { ...pe, fr: old };
  S = { ...S, prices: { ...S.prices, [id]: pe } };
  pricesDirty[id] = pe;
  clearTimeout(pushTimer);
  pushTimer = setTimeout(pushPrices, 2500);
}

function savePricesLocal() { idbSet('pm.prices', S.prices).catch(() => {}); }

async function pushPrices() {
  const batch = pricesDirty; pricesDirty = {};
  savePricesLocal();
  if (S.key == null || !Object.keys(batch).length) return;
  try { await api('/api/prices', { prices: batch }); }
  catch { pricesDirty = { ...batch, ...pricesDirty }; }
}

/** Enregistre le prix d'une carte possédée à partir d'un détail déjà chargé. */
export function priceFromDetail(detail) {
  if (!detail?.id || !detail.pricing) return;
  const cur = S.prices[detail.id];
  const pe = compactPrice(detail, variantsOf(detail));
  if (cur && cur.u === pe.u && (cur.k || 1) >= PRICE_VERSION && cur.f > Date.now() - 20 * 3600e3) return;
  storePrice(detail.id, pe);
  emit();
}

/** Rafraîchit les prix des cartes possédées dont le prix a plus de 20 h. */
export async function refreshPrices({ force = false } = {}) {
  if (S.priceJob) return;
  const maxAge = force ? 0 : 20 * 3600e3;
  const wanted = Object.values(S.coll.lists || {}).filter((l) => (l.kind === 'wish' || l.kind === 'cart') && !l.del).map((l) => l.id);
  const ids = [...new Set([...Object.entries(S.coll.cards).filter(([, e]) => qtyOf(e) > 0).map(([id]) => id), ...wanted])]
    .filter((id) => Date.now() - (S.prices[id]?.f || 0) > maxAge || (S.prices[id]?.k || 1) < PRICE_VERSION);
  if (!ids.length) return;
  setS({ priceJob: { done: 0, total: ids.length } });
  let done = 0;
  await pool(ids, 4, async (id) => {
    const d = await getCard(id, force ? 0 : 20 * 3600e3);
    if (d) storePrice(id, compactPrice(d, variantsOf(d)));
    done++;
    if (done % 8 === 0 || done === ids.length) setS({ priceJob: { done, total: ids.length } });
  });
  setS({ priceJob: null });
  await pushPrices();
}

/** Prix des cartes françaises : demandés au serveur (qui les relève sur pkmcards.fr) par petits lots. */
const frStale = (fr) => !fr || (!fr.none && (fr.v || 1) < 3) || Date.now() - (fr.d || 0) > ((fr.t || 0) >= 5 ? 20 : 72) * 3600e3;
let frJob = false;
const frQueue = new Set();
// cartes dont le prix FR a été demandé au serveur pendant cette visite (avec ou sans résultat)
const frTried = new Set();
/** Demande le prix FR des cartes affichées qui n'en ont encore aucun (une seule fois par visite). */
let frPrio = new Set(); // cartes de l'écran affiché : demandées avant les autres
export function ensureFrPrices(ids) {
  frPrio = new Set(ids);
  const need = ids.filter((id) => !S.prices[id]?.fr && !frTried.has(id));
  if (need.length) refreshFrPrices(need);
}
/** Vrai quand on sait si la carte a un prix FR (relevé reçu, ou demande faite sans résultat). */
export const frChecked = (id) => !!S.prices[id]?.fr || frTried.has(id) || (typeof navigator !== 'undefined' && navigator.onLine === false);
export async function refreshFrPrices(only) {
  if (only) only.forEach((id) => frPrio.add(id)); // demandé par l'écran affiché : passe devant
  (only || trackedIds().filter((id) => frStale(S.prices[id]?.fr))).forEach((id) => frQueue.add(id));
  if (frJob || !frQueue.size) return;
  if (S.key == null || !navigator.onLine) { frQueue.forEach((id) => frTried.add(id)); return; }
  frJob = true;
  let total = frQueue.size, done = 0, stuck = 0;
  try {
    while (frQueue.size) {
      total = Math.max(total, done + frQueue.size);
      setS({ frJob: { done, total } });
      const all = [...frQueue];
      const batch = [...all.filter((id) => frPrio.has(id)), ...all.filter((id) => !frPrio.has(id))].slice(0, 12);
      const r = await api('/api/fr-prices', { ids: batch });
      const got = Object.entries(r?.fr || {});
      if (got.length) {
        const prices = { ...S.prices };
        for (const [id, fr] of got) prices[id] = { ...(prices[id] || { f: 0 }), fr };
        setS({ prices });
        savePricesLocal();
      }
      // le serveur traite ce qu'il peut en quelques secondes : on renvoie le lot tant qu'il en reste
      if (!r?.pending) { batch.forEach((id) => { frQueue.delete(id); frTried.add(id); }); done += batch.length; }
      else if (!got.length) {
        // le serveur n'arrive à rien relever (site des prix lent) : deux essais encore, puis on s'arrête et les tuiles affichent TL
        if ((stuck = (stuck || 0) + 1) <= 2) { await new Promise((ok) => setTimeout(ok, 1500)); continue; }
        frQueue.forEach((id) => frTried.add(id)); frQueue.clear(); break;
      } else { stuck = 0; done += got.length; }
    }
  } catch { /* hors ligne ou serveur indisponible : on réessaiera */ frQueue.forEach((id) => frTried.add(id)); frQueue.clear(); }
  frJob = false;
  setS({ frJob: null });
}

function trackedIds() {
  const wanted = Object.values(S.coll.lists || {}).filter((l) => (l.kind === 'wish' || l.kind === 'cart') && !l.del).map((l) => l.id);
  return [...new Set([...Object.entries(S.coll.cards).filter(([, e]) => qtyOf(e) > 0).map(([id]) => id), ...wanted])];
}

// ---------- Démarrage ----------
let started = false;
export async function start() {
  if (S.key == null) return;
  try {
    const seen = await idbGet('pm.live').catch(() => null);
    if (seen) S = { ...S, live: { ...seen, ...(S.live || {}) } };
    const local = await idbGet('pm.prices');
    if (local) { registerBaseProducts(local); setS({ prices: { ...local, ...S.prices } }); }
  } catch { /* rien */ }
  if (started) return;
  started = true;
  syncNow();
  try {
    const { prices } = await api('/api/prices');
    const merged = { ...S.prices };
    for (const [id, pe] of Object.entries(prices || {})) {
      const old = merged[id];
      const fr = (pe.fr?.d || 0) >= (old?.fr?.d || 0) ? pe.fr : old?.fr;
      const base = !old || (pe.f || 0) > (old.f || 0) ? pe : old;
      merged[id] = fr ? { ...base, fr } : base;
    }
    registerBaseProducts(merged);
    setS({ prices: merged });
    savePricesLocal();
  } catch { /* hors ligne */ }
  refreshPrices();
  refreshFrPrices();
  loadSealedPrices();
  api('/api/sealed-prices').then((sp) => { if (sp?.prices) { LS.set('pm.sp', sp); setS({ sealedPrices: sp }); } }).catch(() => {});
  window.addEventListener('online', () => { syncNow(); refreshPrices(); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { syncNow(); refreshPrices(); refreshFrPrices(); } });
}

// ---------- Historique ----------
export async function fetchHistory() {
  const { history } = await api('/api/history');
  return history || [];
}

// ---------- Listes : wishlist, collections, à vendre ----------
const briefOf = (card) => ({ n: card.name || card.n, s: card.set?.id || card.s || null, l: card.localId ?? card.l, img: card.image || card.img || null });

export function setWish(card, variant, on, target) {
  mutate('lists', `wish:${card.id}`, (e) => ({
    ...(e || {}), kind: 'wish', id: card.id, ...briefOf(card),
    vk: variant?.key || e?.vk || null, vt: variant?.type || e?.vt || 'normal',
    target: target === undefined ? e?.target ?? null : target, del: !on,
  }));
  if (on && !S.prices[card.id]?.fr) refreshFrPrices([card.id]);
}

// ---------- Boosters ouverts (dépense à part, par extension) ----------
const month = () => new Date().toLocaleDateString('fr-CA').slice(0, 7);
/** Nombre de boosters ouverts d'une extension ; l'écart est noté dans le mois en cours pour l'historique. */
export function setBoosters(setId, n) {
  n = Math.max(0, n | 0);
  mutate('lists', `boost:${setId}`, (e) => {
    e = e || { kind: 'boost', s: setId, n: 0, log: {} };
    const d = n - (e.n || 0);
    const m = month();
    e.log = { ...(e.log || {}) };
    e.log[m] = (e.log[m] || 0) + d;
    if (!e.log[m]) delete e.log[m];
    return { ...e, n, del: false };
  });
}
export function setBoosterPrice(setId, p) {
  const v = p === '' || p == null ? null : Math.max(0, +(+p).toFixed(2));
  if (Number.isNaN(v)) return;
  mutate('lists', `boost:${setId}`, (e) => ({ ...(e || { kind: 'boost', s: setId, n: 0, log: {} }), p: v, del: false }));
}

/** Surnoms personnels d'une carte (texte libre, séparés par des virgules), pris en compte par la recherche. */
/** Fin du classeur d'un set : énergies (e), promos de la période (p), promos ajoutées à la main (add). */
export function setBinderPrefs(setId, patch) {
  mutate('lists', `binder:${setId}`, (e) => ({ e: true, p: true, add: [], ...(e || {}), ...patch, kind: 'binder', id: setId, del: false }));
}

export function setNicknames(card, text) {
  const a = String(text || '').split(',').map((x) => x.trim()).filter(Boolean).join(', ');
  mutate('lists', `nick:${card.id}`, (e) => ({ ...(e || {}), kind: 'nick', id: card.id, n: card.name, a, del: !a }));
}

/** Ajoute un exemplaire acheté (prix payé, 0 € compris) à une variante déjà comptée. */
export function addPaidCopy(card, variant, bp) {
  saveCopy(card, variant, { cond: 'NM', bp: +(+bp).toFixed(2), bd: new Date().toLocaleDateString('fr-CA') });
}

// ---------- Panier (liste d'achats) ----------
/** Ajoute, change la quantité ou retire (qty 0) une variante de carte du panier. */
export function setCart(card, variant, qty, detail) {
  const key = `cart:${card.id}:${variant.key}`;
  mutate('lists', key, (e) => ({
    ...(e || {}), kind: 'cart', id: card.id, ...briefOf(card),
    vk: variant.key, vt: variant.type || 'normal', vl: variant.label || e?.vl || variant.key,
    qty: Math.max(0, qty | 0), del: !(qty > 0),
  }));
  if (qty > 0) {
    if (detail) priceFromDetail(detail);
    if (!S.prices[card.id]?.fr) refreshFrPrices([card.id]);
  }
}

/** Ajoute plusieurs cartes d'un coup ({ card, variant, detail }). */
export function addManyToCart(items) {
  const changes = [];
  for (const { card, variant, detail } of items) {
    const cur = S.coll.lists[`cart:${card.id}:${variant.key}`];
    if (cur && !cur.del) continue;
    changes.push([`cart:${card.id}:${variant.key}`, () => ({
      kind: 'cart', id: card.id, ...briefOf(card), vk: variant.key, vt: variant.type || 'normal', vl: variant.label || variant.key, qty: 1, del: false,
    })]);
    if (detail) priceFromDetail(detail);
  }
  mutateMany('lists', changes);
  refreshFrPrices(items.map((i) => i.card.id).filter((id) => !S.prices[id]?.fr));
}

export function clearCart() {
  mutateMany('lists', Object.entries(S.coll.lists).filter(([, l]) => l.kind === 'cart' && !l.del).map(([k]) => [k, (e) => ({ ...e, del: true, qty: 0 })]));
}

export function setWishTarget(cardId, target) {
  mutate('lists', `wish:${cardId}`, (e) => ({ ...e, target: +target > 0 ? +(+target).toFixed(2) : null }));
}

export function createCollection({ name, rule }) {
  const id = `col:${rid()}`;
  mutate('lists', id, () => ({ kind: 'col', id, name, rule: rule || { type: 'manual' }, cards: [], del: false }));
  return id;
}

export function updateCollection(id, patch) {
  mutate('lists', id, (e) => ({ ...e, ...patch }));
}

export function toggleInCollection(colId, card) {
  mutate('lists', colId, (e) => {
    const has = (e.cards || []).some((c) => c.id === card.id);
    return { ...e, cards: has ? e.cards.filter((c) => c.id !== card.id) : [...(e.cards || []), { id: card.id, ...briefOf(card) }] };
  });
}

export function setForSale(card, on) {
  mutate('cards', card.id, (e) => {
    e = e || baseEntry(card);
    e.fs = !!on;
    return e;
  });
}

// ---------- Notifications ----------
export async function pushStatus() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || typeof Notification === 'undefined') return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  return sub ? 'on' : 'off';
}

export async function enablePush() {
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error('Notifications refusées. Autorise-les dans les réglages de l’iPhone (Notifications > PokeMonaca).');
  const { publicKey } = await api('/api/push');
  const reg = await navigator.serviceWorker.ready;
  const key = Uint8Array.from(atob(publicKey.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (publicKey.length % 4)) % 4)), (c) => c.charCodeAt(0));
  const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  await api('/api/push', { subscription: sub.toJSON() });
}

export async function testPush() {
  return api('/api/push', { test: true });
}

// ---------- Photos des scellés ----------
/** Réduit une photo (fichier) à 900 px de large en JPEG, puis l'envoie au serveur. */
export async function uploadSealedPhoto(m, file) {
  const img = await createImageBitmap(file);
  const scale = Math.min(1, 900 / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.82));
  const res = await fetch(`/api/photo?id=${encodeURIComponent(m.id)}`, { method: 'POST', headers: { 'content-type': 'image/jpeg', 'x-pm-key': S.key || '' }, body: blob });
  if (!res.ok) throw new Error('Envoi de la photo impossible');
  mutate('sealed', m.id, (e) => ({ ...(e || sealedBase(m)), photo: Date.now() }));
}

export function removeSealedPhoto(m) {
  mutate('sealed', m.id, (e) => ({ ...e, photo: null }));
}

// ---------- Photos des boîtiers gradés ----------
const slabKey = (cardId, copyId, side) => `slab:${cardId}:${copyId}${side === 'b' ? ':b' : ''}`;
async function shrink(file, max) {
  const img = await createImageBitmap(file);
  const scale = Math.min(1, max / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return new Promise((r) => c.toBlob(r, 'image/jpeg', 0.85));
}
/** Envoie la photo (ou le scan) d'un boîtier gradé, rattachée à l'exemplaire. */
// side : 'f' (recto, champ ph) ou 'b' (verso, champ phb)
const phField = (side) => (side === 'b' ? 'phb' : 'ph');
export async function uploadSlabPhoto(cardId, copyId, file, ready = false, side = 'f') {
  const blob = ready ? file : await shrink(file, 1400);
  const res = await fetch(`/api/photo?id=${encodeURIComponent(slabKey(cardId, copyId, side))}`, { method: 'POST', headers: { 'content-type': 'image/jpeg', 'x-pm-key': S.key || '' }, body: blob });
  if (!res.ok) throw new Error('Envoi de la photo impossible');
  mutate('cards', cardId, (e) => { const c = e.c.find((x) => x.id === copyId); if (c) c[phField(side)] = Date.now(); return e; });
}
export function removeSlabPhoto(cardId, copyId, side = 'f') {
  mutate('cards', cardId, (e) => { const c = e.c.find((x) => x.id === copyId); if (c) delete c[phField(side)]; return e; });
}
export const slabPhotoUrl = (cardId, c, side = 'f') => (c?.[phField(side)] ? `/api/photo?id=${encodeURIComponent(slabKey(cardId, c.id, side))}&v=${c[phField(side)]}` : null);

export const sealedPhotoUrl = (e) => (e?.photo ? `/api/photo?id=${encodeURIComponent(e.id)}&v=${e.photo}` : null);

/** Copie d'une fiche (scellé, liste…) avant suppression, pour pouvoir l'annuler. */
export function snapshotEntry(map, id) { const e = S.coll[map]?.[id]; return e ? structuredClone(e) : null; }
export function restoreEntry(map, id, prev) { if (prev) mutate(map, id, () => structuredClone(prev)); }

// ---------- Un seul prix pour une carte, partout ----------
// Chaque écran peut avoir chargé le détail d'une carte à un moment différent (cache plus ou moins récent).
// On garde en mémoire le relevé Cardmarket le plus récent vu dans l'app, et tout le monde lit celui-là.
let liveTimer = null;
export function notePrice(d) {
  if (!d?.id || !d.pricing) return;
  const u = d.pricing?.cardmarket?.updated || '';
  const cur = S.live?.[d.id];
  if (cur && (cur.u || '') >= u) return;
  S = { ...S, live: { ...(S.live || {}), [d.id]: compactPrice(d, variantsOf(d)) } };
  clearTimeout(liveTimer); liveTimer = setTimeout(emit, 250);
  clearTimeout(liveSaveTimer); liveSaveTimer = setTimeout(saveLiveLocal, 3000);
}
// derniers prix vus en ligne, gardés sur le téléphone : hors ligne, l'app les affiche avec leur date
let liveSaveTimer = null;
function saveLiveLocal() {
  const all = Object.entries(S.live || {}).sort((a, b) => (b[1].f || 0) - (a[1].f || 0)).slice(0, 6000);
  idbSet('pm.live', Object.fromEntries(all)).catch(() => {});
}
/** Entrée de prix la plus récente pour cette carte (détail donné, relevé vu ailleurs, prix enregistré), avec le prix FR. */
export function bestPrice(id, d) {
  const cands = [S.live?.[id], S.prices[id], d ? compactPrice(d, variantsOf(d)) : null].filter(Boolean);
  if (!cands.length) return null;
  const best = cands.reduce((a, b) => ((b.u || '') > (a.u || '') ? b : a));
  const fr = S.prices[id]?.fr;
  return fr ? { ...best, fr } : best;
}

// ---------- Sets possédés gardés hors ligne ----------
// Une fois par jour, en tâche de fond : le détail de chaque carte des sets où tu as au moins une carte,
// et leurs petites images (le service worker les garde en cache). En boutique sans réseau, tout répond.
let offlineDeps = null, offlineRun = null;
/** Bouton « Télécharger maintenant » des Réglages : même téléchargement, sans attendre. */
export function downloadOfflineNow() { return offlineDeps ? keepOwnedSetsOffline({ ...offlineDeps, force: true }) : Promise.resolve(); }
export function registerOfflineDeps(deps) { offlineDeps = { ...deps }; }
export function keepOwnedSetsOffline(deps) {
  offlineDeps = { ...deps };
  if (offlineRun) return offlineRun; // déjà en cours
  offlineRun = keepOffline(deps).finally(() => { offlineRun = null; offlineSubs.forEach((f) => f()); });
  offlineSubs.forEach((f) => f());
  return offlineRun;
}
async function keepOffline({ cardImage, getSet, getAllCards, getIdx, force }) {
  try {
    if (typeof navigator !== 'undefined' && (navigator.onLine === false || (navigator.connection?.saveData && !force))) return;
    const prog = (t) => { try { localStorage.setItem('pm.offline.prog', t); } catch { /* rien */ } offlineSubs.forEach((f) => f()); };
    // le scanner d'abord : son index de reconnaissance doit être là avant d'entrer dans une boutique
    await warmScanIndex(prog);
    const k = 'pm.offline.at';
    if (!force && Date.now() - (+localStorage.getItem(k) || 0) < 20 * 3600e3) return;
    await getAllCards?.().catch(() => null); // catalogue complet : la recherche marche hors ligne
    // cartes de la wishlist et du panier
    const wanted = [...new Set(Object.values(S.coll.lists || {}).filter((l) => l.kind === 'wish' && !l.del).map((l) => l.id))];
    await pool(wanted, 3, async (id) => { await getCard(id).catch(() => null); });
    let recent = {};
    try { recent = JSON.parse(localStorage.getItem('pm.recentSets') || '{}'); } catch { /* rien */ }
    const recentIds = Object.entries(recent).filter(([, t]) => Date.now() - t < 30 * 24 * 3600e3).map(([sid]) => sid);
    // par page de set : un sous-set (ex. Galerie) s'ouvre avec son set principal, on garde donc le set entier
    const idx = (await getIdx?.()) || {};
    const pages = [...new Set([...Object.values(S.coll.cards).filter((e) => qtyOf(e) > 0).map((e) => e.s).filter(Boolean), ...recentIds].map((sid) => idx[sid]?.parent || sid))];
    const sets = pages;
    const partsOf = (sid) => [sid, ...(idx[sid]?.children || [])];
    let i = 0, kept = 0;
    const missed = [];
    for (const sid of sets) {
      prog(`${++i}/${sets.length}`);
      let ok = true;
      for (const part of partsOf(sid)) {
        // un set ne compte comme gardé que s'il est vraiment là, avec ses cartes (3 essais)
        let st = null;
        for (let t = 0; t < 3 && !st?.cards; t++) {
          st = await getSet(part, t ? { force: true } : undefined).catch(() => null);
          if (!st?.cards && t < 2) await new Promise((r) => setTimeout(r, 1500 * (t + 1)));
        }
        if (!st?.cards) { ok = false; continue; }
        await pool(st.cards, 3, async (c) => {
          if (navigator.onLine === false) return;
          await getCard(c.id).catch(() => null);
          const src = cardImage({ ...c, s: part }, 'low');
          if (src) await fetch(src, { mode: 'cors', credentials: 'omit' }).catch(() => null);
        });
        // « gardé » = chaque fiche vraiment écrite sur le téléphone (une écriture refusée, mémoire pleine, ne compte pas)
        const saved = st._local || await idbGet(`set:${part}`).catch(() => null);
        let missing = 0;
        for (const c of st.cards) if (!(await idbGet(`card:${c.id}`).catch(() => null))) missing++;
        if (!saved || missing > Math.max(1, st.cards.length * 0.02)) ok = false;
      }
      if (ok) kept++; else missed.push(sid);
    }
    localStorage.setItem('pm.offline.n', String(kept));
    localStorage.setItem('pm.offline.total', String(sets.length));
    localStorage.setItem('pm.offline.miss', JSON.stringify(missed));
    // tout n'est pas là : on réessaiera au prochain lancement (pas dans 20 h)
    if (!missed.length) localStorage.setItem(k, String(Date.now()));
    else localStorage.setItem('pm.offline.part', String(Date.now()));
    prog('');
  } catch { /* on réessaiera au prochain lancement */ try { localStorage.setItem('pm.offline.prog', ''); } catch { /* rien */ } }
}
/** Garde l'index du scanner (même cache que le scanner) pour qu'il marche hors ligne sans avoir été ouvert. */
async function warmScanIndex(prog) {
  try {
    const cache = await caches.open('pm-scan');
    const meta = await (await fetch('/scan/meta.json', { cache: 'no-cache' })).json();
    if (!meta?.file) return;
    if (!(await cache.match(`/scan/${meta.file}`))) {
      prog('scanner');
      const r = await fetch(`/scan/${meta.file}`);
      if (r.ok) await cache.put(`/scan/${meta.file}`, r);
    }
    await cache.put('/scan/meta.json', new Response(JSON.stringify(meta)));
    try { localStorage.setItem('pm.offline.scan', meta.file); } catch { /* rien */ }
  } catch { /* hors ligne ou pas de cache */ }
}
const offlineSubs = new Set();
/** Progression du téléchargement hors ligne (« 3/8 » pendant, vide après). */
export function useOfflineStatus() {
  const [, tick] = useState(0);
  useEffect(() => { const f = () => tick((x) => x + 1); offlineSubs.add(f); return () => offlineSubs.delete(f); }, []);
  let miss = [];
  try { miss = JSON.parse(localStorage.getItem('pm.offline.miss') || '[]'); } catch { /* rien */ }
  return { running: !!offlineRun, scan: !!localStorage.getItem('pm.offline.scan'), prog: localStorage.getItem('pm.offline.prog') || '',
    at: +localStorage.getItem('pm.offline.at') || +localStorage.getItem('pm.offline.part') || 0, full: !!+localStorage.getItem('pm.offline.at'),
    n: +localStorage.getItem('pm.offline.n') || 0, total: +localStorage.getItem('pm.offline.total') || 0, miss };
}

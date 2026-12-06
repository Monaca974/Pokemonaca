// État de l'app : collection locale (hors ligne) + synchro avec Netlify + prix.
import { useSyncExternalStore } from 'react';
import { get as idbGet, set as idbSet } from 'idb-keyval';
import { mergeState, diffState, emptyState } from './merge.js';
import { compactPrice, qtyOf, DEFAULT_SETTINGS } from './value.js';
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
  if (!res.ok) throw new Error(data.error || `Erreur serveur ${res.status}`);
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

/** Fixe la quantité d'une variante. card = détail TCGdex ; variant = { key, label, type }. */
export function setQty(card, variant, qty) {
  qty = Math.max(0, Math.min(999, qty | 0));
  const id = card.id;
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

export function updateSettings(patch) {
  const settings = { ...settingsOf(), ...patch, t: Date.now() };
  S = { ...S, coll: { ...S.coll, settings } };
  persist(); emit(); scheduleSync();
}

// ---------- Prix ----------
let pricesDirty = {};
let pushTimer = null;

function storePrice(id, pe) {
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
  if (cur && cur.u === pe.u && cur.f > Date.now() - 20 * 3600e3) return;
  storePrice(detail.id, pe);
  emit();
}

/** Rafraîchit les prix des cartes possédées dont le prix a plus de 20 h. */
export async function refreshPrices({ force = false } = {}) {
  if (S.priceJob) return;
  const maxAge = force ? 0 : 20 * 3600e3;
  const ids = Object.entries(S.coll.cards)
    .filter(([id, e]) => qtyOf(e) > 0 && Date.now() - (S.prices[id]?.f || 0) > maxAge)
    .map(([id]) => id);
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

// ---------- Démarrage ----------
let started = false;
export async function start() {
  if (S.key == null) return;
  try {
    const local = await idbGet('pm.prices');
    if (local) setS({ prices: { ...local, ...S.prices } });
  } catch { /* rien */ }
  if (started) return;
  started = true;
  syncNow();
  try {
    const { prices } = await api('/api/prices');
    const merged = { ...S.prices };
    for (const [id, pe] of Object.entries(prices || {})) if (!merged[id] || (pe.f || 0) > (merged[id].f || 0)) merged[id] = pe;
    setS({ prices: merged });
    savePricesLocal();
  } catch { /* hors ligne */ }
  refreshPrices();
  window.addEventListener('online', () => { syncNow(); refreshPrices(); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { syncNow(); refreshPrices(); } });
}

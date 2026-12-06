// Accès brut à l'API TCGdex (FR) avec relances. Partagé app + fonctions Netlify.
export const API = 'https://api.tcgdex.net/v2/fr';
export const EXCLUDED_SERIES = ['tcgp']; // Pokémon TCG Pocket (jeu mobile)

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function fetchJSON(path, { tries = 4, signal } = {}) {
  let last;
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(path.startsWith('http') ? path : API + path, { signal });
      if (res.status === 404) return null;
      if (res.ok) return await res.json();
      last = new Error(`TCGdex ${res.status}`);
    } catch (e) {
      if (signal?.aborted) throw e;
      last = e;
    }
    await sleep(600 * 2 ** i + Math.random() * 400);
  }
  throw last;
}

/** Exécute fn sur chaque élément avec au plus `limit` appels simultanés. */
export async function pool(items, limit, fn, { deadline } = {}) {
  let i = 0;
  const run = async () => {
    while (i < items.length) {
      if (deadline && Date.now() > deadline) return;
      const idx = i++;
      try { await fn(items[idx], idx); } catch { /* une erreur isolée ne bloque pas le lot */ }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run));
}

export const setIdOf = (cardId) => cardId.slice(0, cardId.lastIndexOf('-'));

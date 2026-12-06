// Fusion de deux états de collection : pour chaque entrée, la plus récente (champ t) l'emporte.
// Utilisé par l'app (synchro hors ligne) et par la fonction /api/sync.

export const MAPS = ['cards', 'sealed', 'lists'];

export function emptyState() {
  return { v: 1, cards: {}, sealed: {}, lists: {}, settings: { t: 0 } };
}

function mergeMap(a = {}, b = {}) {
  const out = { ...a };
  for (const [k, vb] of Object.entries(b)) {
    const va = out[k];
    if (!va || (vb?.t || 0) >= (va?.t || 0)) out[k] = vb;
  }
  return out;
}

export function mergeState(a, b) {
  const A = a || emptyState(), B = b || emptyState();
  const out = { v: 1 };
  for (const m of MAPS) out[m] = mergeMap(A[m], B[m]);
  out.settings = (B.settings?.t || 0) >= (A.settings?.t || 0) ? B.settings || { t: 0 } : A.settings;
  return out;
}

/** Entrées de b plus récentes que celles de a (pour n'envoyer que les changements). */
export function diffState(base, cur) {
  const out = { v: 1 };
  for (const m of MAPS) {
    out[m] = {};
    for (const [k, v] of Object.entries(cur?.[m] || {})) {
      if ((v?.t || 0) > (base?.[m]?.[k]?.t || 0)) out[m][k] = v;
    }
  }
  if ((cur?.settings?.t || 0) > (base?.settings?.t || 0)) out.settings = cur.settings;
  return out;
}

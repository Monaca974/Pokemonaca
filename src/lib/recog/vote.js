// Décision sur plusieurs images : une carte n'est validée que si elle ressort plusieurs fois de suite.

export const T_STRONG = 1.0, T_WEAK = 0.95, MARGIN = 0.05;
// carte abîmée, sous plastique ou très inclinée : ressemblance plus faible acceptée si elle se détache nettement
export const T_LOW = 0.8, MARGIN_LOW = 0.12;

/** Vote d'une image : la carte en tête, ses cartes jumelles (même illustration), ou null si incertain. */
export function frameVote(r) {
  const c = r?.cands || [];
  if (!c.length || c[0].s < T_LOW) return null;
  const other = c.find((x) => !x.twin);
  const margin = c[0].s - (other ? other.s : 0);
  if (!((c[0].s >= T_WEAK && margin >= MARGIN) || margin >= MARGIN_LOW)) return null;
  // score ramené à l'échelle des cartes nettes pour le seuil de décision
  return { id: c[0].id, s: c[0].s >= T_WEAK ? c[0].s : T_STRONG, group: c.filter((x) => x.twin) };
}

export function createVoter() {
  let hist = [];          // derniers votes (null compris)
  let locked = null;      // ids de la dernière carte validée, ignorés tant qu'elle reste devant la caméra
  let clear = 0;          // images consécutives sans cette carte
  let prev = null;        // dernière carte validée et dernier moment où elle était devant la caméra
  return {
    reset() { hist = []; locked = null; clear = 0; prev = null; },
    /** Ajoute le résultat d'une image ; renvoie { group, votes } quand une carte est validée. */
    push(r) {
      const v = frameVote(r);
      if (locked) {
        if (v && v.group.some((g) => locked.has(g.id))) { clear = 0; if (prev) prev.seen = Date.now(); return null; }
        if (++clear >= 5) { locked = null; hist = []; }
        return null;
      }
      hist = [...hist.slice(-4), v];
      // regroupe les votes des cartes jumelles
      const tally = new Map();
      for (const x of hist) {
        if (!x) continue;
        let key = [...tally.keys()].find((k) => tally.get(k).ids.has(x.id) || x.group.some((g) => tally.get(k).ids.has(g.id)));
        if (!key) { key = x.id; tally.set(key, { ids: new Set(), n: 0, sum: 0, scores: new Map() }); }
        const t = tally.get(key);
        t.n++; t.sum += x.s;
        for (const g of x.group) { t.ids.add(g.id); const o = t.scores.get(g.id); if (!o || g.s > o.s) t.scores.set(g.id, { id: g.id, name: g.name, s: g.s }); }
      }
      const last4 = hist.slice(-4).filter(Boolean).length;
      for (const t of tally.values()) {
        const mean = t.sum / t.n;
        if ((t.n >= 3 && last4 >= 3 && mean >= T_STRONG) || (t.n >= 4 && mean >= T_WEAK)) {
          // même carte revenue moins de 4 s après, sans autre carte entre-temps : sans doute la main qui a bougé
          const again = !!prev && [...t.ids].some((id) => prev.ids.has(id)) && Date.now() - prev.seen < 4000;
          locked = t.ids; clear = 0; hist = [];
          prev = { ids: t.ids, seen: Date.now() };
          const group = [...t.scores.values()].sort((a, b) => b.s - a.s);
          return { group, votes: t.n, mean, again };
        }
      }
      return null;
    },
  };
}

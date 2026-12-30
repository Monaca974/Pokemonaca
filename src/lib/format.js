const eur = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' });
const eur0 = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
const int = new Intl.NumberFormat('fr-FR');

const sp = (t) => t.replace(/\u202f/g, '\u00a0'); // espace fine absente de certaines polices : espace insécable
export const fmtEur = (n) => (n == null ? '—' : sp(eur.format(n)));
export const fmtEurShort = (n) => (n == null ? '—' : sp(n >= 1000 ? eur0.format(n) : eur.format(n)));
export const fmtInt = (n) => sp(int.format(n || 0));
/** Avancement en % : arrondi vers le bas, 100 % seulement quand tout est là. */
export const pctDone = (n, total) => (total ? Math.floor((n / total) * 100) : 0);
/** Pourcentage à afficher : « <1 » quand on a au moins une carte mais moins de 1 %. */
export const pctLabel = (n, total) => (n > 0 && total && pctDone(n, total) === 0 ? '<1' : String(pctDone(n, total)));
// moins de 10 % : une décimale, pour ne jamais afficher « +0 % » sur une hausse
export const fmtPct = (x) => {
  if (x == null) return '';
  const v = x * 100;
  const d = Math.abs(v) < 10 && Math.abs(v) >= 0.05 ? 1 : 0;
  return `${v > 0 ? '+' : ''}${v.toFixed(d).replace('.', ',')} %`;
};

export function ago(ts) {
  if (!ts) return 'jamais';
  const t = typeof ts === 'string' ? Date.parse(ts) : ts;
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return "à l'instant";
  if (m < 60) return `il y a ${m} min`;
  const h = Math.round(m / 60);
  if (h < 24) return `il y a ${h} h`;
  const d = Math.round(h / 24);
  return `il y a ${d} j`;
}

export const year = (d) => (d ? d.slice(0, 4) : '');

export const norm = (s) =>
  String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Comparaison de numéros de carte : 2 < 10 < TG01 */
export function cmpLocal(a, b) {
  const na = parseInt(a, 10), nb = parseInt(b, 10);
  const ia = !isNaN(na) && /^\d+$/.test(a), ib = !isNaN(nb) && /^\d+$/.test(b);
  if (ia && ib) return na - nb;
  if (ia) return -1;
  if (ib) return 1;
  return String(a).localeCompare(String(b), 'fr', { numeric: true });
}

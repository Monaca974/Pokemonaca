// Écart médian de prix « 1re édition / édition illimitée » par set Wizards (prix TCGplayer, tcgcsv.com).
// h = cartes holo, n = autres. Pour le Set de Base, l'écart est mesuré par rapport à l'édition « sans ombre »,
// parce que Cardmarket range la 1re édition sous le même produit que celle-ci.
// Sert quand Cardmarket ne donne qu'un prix pour les deux éditions et que la carte n'a pas son propre écart.
export const FIRST_ED_RATIO = {
  "base1": {
    "h": 2.08,
    "n": 6.13
  },
  "base2": {
    "h": 2.94,
    "n": 3.89
  },
  "base3": {
    "h": 3.33,
    "n": 3.42
  },
  "base5": {
    "h": 2.24,
    "n": 2.41
  },
  "gym1": {
    "h": 2.82,
    "n": 2.92
  },
  "gym2": {
    "h": 2.85,
    "n": 2.53
  },
  "neo1": {
    "h": 3.13,
    "n": 2.65
  },
  "neo2": {
    "h": 2.64,
    "n": 3.77
  },
  "neo3": {
    "h": 2.49,
    "n": 2.96
  },
  "neo4": {
    "h": 1.73,
    "n": 2.87
  }
};
export const FIRST_ED_DEFAULT = { h: 2.5, n: 3 };

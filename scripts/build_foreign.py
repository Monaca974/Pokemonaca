"""Génère public/data/foreign.json : cartes spéciales sorties hors de France (liste choisie).
Cartes anglaises : fiche TCGdex EN (image, prix Cardmarket). Cartes japonaises : sans fiche (TCGdex n'a ni image ni prix)."""
import json, urllib.request
EN = [
  ('svp-085', 'Pikachu au chapeau de feutre gris', 'Pikachu Van Gogh', 2023, 'Musée Van Gogh d\'Amsterdam, avec l\'exposition Pokémon × Van Gogh. Anglais uniquement.'),
  ('swshp-SWSH074', 'Pikachu Livraison spéciale', 'Pikachu facteur', 2020, 'Pokémon Center américain, avec une commande en ligne. Anglais uniquement.'),
  ('swshp-SWSH075', 'Dracaufeu Livraison spéciale', 'Dracaufeu facteur', 2021, 'Pokémon Center américain, avec une commande en ligne. Anglais uniquement.'),
  ('swshp-SWSH177', 'Keunotor Livraison spéciale', 'Keunotor facteur', 2022, 'Pokémon Center américain, avec une commande en ligne. Anglais uniquement.'),
  ('fut2020-1', 'Pikachu « on the Ball »', 'Pikachu futsal', 2020, 'Pokémon Futsal 2020, coffret de 5 cartes. Anglais uniquement.'),
  ('fut2020-2', 'Évoli « on the Ball »', 'Évoli futsal', 2020, 'Pokémon Futsal 2020. Anglais uniquement.'),
  ('fut2020-3', 'Ouistempo « on the Ball »', 'Ouistempo futsal', 2020, 'Pokémon Futsal 2020. Anglais uniquement.'),
  ('fut2020-4', 'Flambino « on the Ball »', 'Flambino futsal', 2020, 'Pokémon Futsal 2020. Anglais uniquement.'),
  ('fut2020-5', 'Larméléon « on the Ball »', 'Larméléon futsal', 2020, 'Pokémon Futsal 2020. Anglais uniquement.'),
  ('ecard3-146', 'Dracaufeu cristal', 'Crystal Charizard', 2003, 'Extension Skyridge, sortie en anglais, allemand et italien, jamais en français.'),
]
JP = [
  ('Pikachu Illustrator', 'Pikachu Illustrateur', 1998, 'Concours d\'illustration CoroCoro. La carte Pokémon la plus rare.'),
  ('Mario Pikachu, Luigi Pikachu', 'Pikachu Mario', 2016, 'Promos XY-P 293 et 294 du Pokémon Center Tokyo-DX.'),
  ('Munch : Le Cri', 'Pikachu Munch', 2021, 'Promos 288 à 292/S-P de l\'exposition Munch au musée de Tokyo.'),
  ('Yu Nagaba, Pikachu, Évoli et évolitions', 'Évoli Yu Nagaba', 2023, 'Promos SV-P 062 à 070, art minimaliste de Yu Nagaba. Japonais uniquement.'),
]
def get(u):
    with urllib.request.urlopen(u) as r: return json.load(r)
out = {'en': [], 'jp': []}
for cid, fr, nick, year, note in EN:
    d = get(f'https://api.tcgdex.net/v2/en/cards/{cid}')
    out['en'].append({'id': cid, 'name': fr, 'orig': d['name'], 'nick': nick, 'localId': d['localId'], 'image': d.get('image'),
                      'set': d['set']['name'], 'sid': d['set']['id'], 'year': year, 'note': note, 'lang': 'EN'})
for name, nick, year, note in JP:
    out['jp'].append({'name': name, 'nick': nick, 'year': year, 'note': note, 'lang': 'JP'})
json.dump(out, open('public/data/foreign.json', 'w'), ensure_ascii=False, indent=1)
print(len(out['en']), [c['image'] is not None for c in out['en']])

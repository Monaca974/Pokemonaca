# PokeMonaca

Application personnelle de suivi de collection Pokémon (cartes françaises + scellés), installable sur iPhone et utilisable sur ordinateur.

- Catalogue, images et prix Cardmarket : [TCGdex](https://tcgdex.dev) (gratuit, sans clé).
- Hébergement, stockage des données et tâche quotidienne : Netlify (Functions + Blobs + Scheduled Functions).

## Mise en ligne sur Netlify (une seule fois)

1. Sur Netlify : **Add new project → Import an existing project → GitHub** et choisir le dépôt `Pokemonaca`.
   Les réglages de build sont lus dans `netlify.toml` : il n'y a rien à modifier.
2. Avant ou après le premier déploiement : **Project configuration → Environment variables → Add a variable**
   - Key : `APP_PASSWORD`
   - Value : le mot de passe de ton choix (il sera demandé une fois par appareil).
   Puis **Deploys → Trigger deploy** pour que le mot de passe soit pris en compte.
3. Ouvre l'adresse `https://<ton-site>.netlify.app` et connecte-toi.

## Installer sur l'iPhone

Ouvre l'adresse du site dans **Safari** → bouton Partager → **Sur l'écran d'accueil**. L'app s'ouvre ensuite en plein écran, comme une app classique.

## Ce que fait le serveur

| Fonction | Rôle |
|---|---|
| `/api/sync` | Synchronise la collection entre tes appareils (fusion des modifications, fonctionne après une période hors ligne) |
| `/api/prices` | Garde les derniers prix connus de tes cartes et met à jour la valeur du jour |
| `/api/history` | Historique quotidien de la valeur |
| `daily` (tâche planifiée, 4 h 15 UTC) | Actualise les prix des cartes possédées, enregistre la valeur du jour et une sauvegarde (30 derniers jours) |

## Développement local

```bash
npm install
npm run build
APP_PASSWORD=test npm run local   # http://localhost:8888, données dans .local-store/
```

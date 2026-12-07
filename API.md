# API de Bobinier

Toutes les réponses sont en JSON. Les écritures exigent `Content-Type: application/json`
(ou `application/octet-stream` pour les fichiers) ; une requête venant d'un autre site est refusée (403/415).
Les erreurs renvoient `{ "erreur": "message" }` avec le code 400, 404, 413 ou 415. Poids en grammes, prix en centimes.

## Lecture

| méthode et chemin | rôle |
| --- | --- |
| `GET /api/etat` | tout l'état : `filaments`, `bobines`, `fabricants`, `slots` (A1–A4, EXT), `journal` (100 derniers), `emplacements`, `imprimante` |
| `GET /api/flux` | flux temps réel (Server-Sent Events) : un message `{ "type": … }` à chaque changement |
| `GET /api/export` | sauvegarde complète (format `bobinier`, version 1) |

Une bobine dans `/api/etat` : `id, f (filament), init, used, restant, metres, tare, tare_propre, loc, arch, lot, prix_centimes,
commentaire, cree_le, premiere_utilisation, derniere_utilisation, derniere_pesee`.

## Catalogue

| méthode et chemin | corps | réponse |
| --- | --- | --- |
| `POST /api/filaments` | `fabricant, tare_fabricant?, nom*, matiere*, couleurs ["#rrggbb", …], sens_couleurs?, diametre_mm?, densite?, poids_net_g?, tare_g?, temp_buse?, temp_plateau?, prix_centimes?, commentaire?` | `{ id }` |
| `PATCH /api/filaments/:id` | mêmes champs, tous facultatifs ; `null` ou `""` vide un champ | `{ ok }` |
| `POST /api/fabricants` | `nom*, tare_defaut_g?` | `{ id }` |
| `PATCH /api/fabricants/:id` | `nom?, tare_defaut_g?, commentaire?` | `{ ok }` |

## Bobines

| méthode et chemin | corps | réponse |
| --- | --- | --- |
| `POST /api/bobines` | `filament_id*, poids_initial_g*, nombre? (1–50), rangement?, tare_g?, lot?, prix_centimes?, commentaire?` | `{ ids }` |
| `PATCH /api/bobines/:id` | `filament_id?, poids_initial_g?, tare_g?, lot?, prix_centimes?, rangement?, commentaire?` | `{ ok }` |
| `POST /api/bobines/:id/pesee` | `poids_brut_g*, tare_g?` | `{ restant, evenement }` |
| `POST /api/bobines/:id/longueur` | `metres*` | `{ restant, evenement }` |
| `POST /api/bobines/:id/consommer` | `g*, cle?` (une même `cle` n'est décomptée qu'une fois) | `{ evenement, parts }` ou `{ doublon: true }` |
| `POST /api/bobines/:id/archiver` | `archivee? (true par défaut)` | `{ ok }` |

## AMS et impressions

| méthode et chemin | corps | réponse |
| --- | --- | --- |
| `PUT /api/ams/:slot` (A1–A4, EXT) | `bobine_id (ou null), verrouille?` | `{ ok }` |
| `POST /api/impressions` | `nom?, parSlot [{ slot, g }]` | `{ evenement, parts }` ou `{ attente: true }` |
| `POST /api/3mf` | le fichier .3mf découpé, en binaire | `{ plaques: [{ index, filaments, proposition: { parSlot, confiance, note } }] }` |
| `POST /api/evenements/:id/confirmer` | `parts [{ bobine_id, g, slot? }]` | `{ parts }` |
| `POST /api/evenements/:id/annuler` | — | `{ ok }` |
| `POST /api/import` | une sauvegarde `/api/export` (remplace tout) | `{ ok }` |

Exemple :

    curl -X POST http://localhost:7920/api/bobines/3/pesee -H 'content-type: application/json' -d '{"poids_brut_g": 612}'

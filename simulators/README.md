# Simulateur de capteurs

10 capteurs qui envoient une mesure par minute à l'API (`POST /sensors/{id}/readings`).
Données synthétiques ; capacités et consommations **supposées**, à revoir dans `sensors.ts`.

| Capteurs | Actifs |
|---|---|
| T1 à T4 (sondes) | 24 h/24 |
| B1 à B4 (balances), R1 et R2 (RFID) | 8 h à 20 h (Paris), fermé le lundi |

## Lancer en direct (émulateurs seulement)

Node 24, aucune dépendance à installer.

```sh
# terminal 1, dans functions/
npm start
# terminal 2, dans functions/ (mot de passe de votre choix, 6 caractères minimum)
SEED_PASSWORD=... npm run seed
# terminal 3, dans simulators/
SENSOR_PASSWORD=... npm start -- --speed 60 --fault mute:B2
```

| Option | Effet |
|---|---|
| `--speed 60` | 1 minute simulée par seconde, en partant d'il y a 24 h |
| `--from 2026-12-23T12:00:00+01:00` | heure simulée de départ |
| `--fault mute:B2` | panne immédiate : `missing`, `spike`, `duplicate`, `reorder`, `mute`, `drift` (sondes) |
| `--seed 2` | autre tirage |

Hors horaires, seules les sondes émettent : pour une démo le soir ou le lundi, utiliser `--from`.
L'API ignore une mesure plus ancienne que la dernière reçue. Pour rejouer une période, relancer
les émulateurs et le seed.

## Historique

```sh
npm run history    # 365 jours, environ 3,4 millions de mesures
```

Fichiers dans `out/` (ignoré par Git) : `history.ndjson.gz` (mesures) et
`history-truth.ndjson.gz` (corrigé : `fault` = panne injectée, `legit` = événement normal qui y
ressemble). En direct, le corrigé est ajouté à `out/live-truth.ndjson`. Le corrigé n'est jamais
envoyé à l'API.

## Limites

- Les mesures en direct ne sont pas archivées : l'API ne garde que le dernier état du capteur.
- Les mesures en attente sont en mémoire : arrêter le simulateur les perd.
- Des ruptures ponctuelles existent (une livraison par jour au plus, à l'ouverture).

## Tests

```sh
npm test
```

# Modèle Firestore (gestion des stocks)

Écritures métier par l'API. Les clients lisent `stock`, `lots`, `products` et `alerts`.
Rôles : claim `role` du jeton Firebase (`employee`, `manager`, `admin`).
Le lot porte la quantité. Le stock produit est une projection.

| Document | Champs |
|---|---|
| `products/{productId}` | `reference`, `name`, `barcode`, `category`, `unit`, `location`, `usage`, `season`, `active`, `createdAt`, `updatedAt` |
| `lots/{lotId}` | `siteId`, `productId`, `emplacementId`, `code`, `originId`, `parentLotId`, `supplierId`, `dlc`, `quantity`, `reserved`, `status` |
| `stock/{siteId}_{productId}` | projection : `quantity` = somme des lots actifs, `reserved`, `onOrderQty`, `available`, seuils, `updatedAt` |
| `movements/{Idempotency-Key}` | `lotId`, `siteId`, `productId`, `type`, `quantity` ou `quantityAfter`, `delta`, `before`, `after`, `actorUid`, `createdAt` |
| `pertes/{id}` | `lotId`, `quantity`, `reason`, `author` |
| `sensors/{sensorId}` | dernière mesure. Le stock ne bouge pas |
| `referentials/{kind}/items/{id}` | `label` |

## Choix

- **Deux sites** : `hangar` et `magasin`.
- **Disponible à venir** : magasin = quantité + en commande ; hangar = quantité − réservé + en commande.
- **Mouvement immuable**, écrit dans la même transaction que le lot et la projection.
- **Capteur** : dernière mesure seulement.

# Modèle Firestore (gestion des stocks)

Écritures par l'API uniquement (Admin SDK). Les clients lisent `stock`, `products` et `alerts` en direct.
Rôles : claim `role` du jeton Firebase (`employee`, `manager`, `admin`).

| Document | Champs |
|---|---|
| `products/{productId}` | `reference`, `name`, `barcode`, `category`, `unit`, `location`, `usage`, `season`, `active`, `createdAt`, `updatedAt` |
| `stock/{siteId}_{productId}` | `siteId`, `productId`, `productName`, `category`, `unit`, `location`, `active`, `quantity`, `minStock`, `reorderPoint`, `defaultOrderQuantity`, `updatedAt` |
| `movements/{Idempotency-Key}` | `siteId`, `productId`, `type`, `quantity` ou `quantityAfter`, `delta`, `before`, `after`, `reason`, `comment`, `source`, `actorUid`, `fingerprint` (interne, détecte une clé réutilisée), `createdAt` |
| `referentials/{kind}/items/{id}` | `label` ; `kind` = `categories`, `units`, `locations` |
| `alerts/low-stock_{stockId}` | écrit par `onStockWritten` (à venir) |

## Choix

- **Deux sites** : `hangar` et `magasin`. Une ligne de stock et des seuils par produit et par site.
- **`reorderPoint`** = seuil de rappel, **`minStock`** = seuil limite. `reorderPoint >= minStock`.
- **Mouvement immuable**, écrit dans la même transaction que `quantity`. Le stock est la somme des mouvements.
- **Champs du produit recopiés dans `stock`** : la liste s'affiche sans lire deux collections. L'API les met à jour ensemble.
- **Lots et DLC reportés** : la V1 gère un total par produit et par site.
- **En attente des NoCode** : fournisseur et tarif négocié du produit, valeur du stock.

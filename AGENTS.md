# Instructions agents — toasterie-backend

Lire avant toute modification métier, contrat, API, seed ou test.

## Source de vérité

La documentation à jour vit dans Notion.

1. [La Mie Locale](https://app.notion.com/p/431a3921157a8180b30bde440446746d) — arborescence commune, Notion est la source de vérité
2. [Lire cette documentation](https://app.notion.com/p/431a3921157a81f6841af049b06dcae5)
3. [Stock](https://app.notion.com/p/431a3921157a818c9caec289bff94123) — architecture, modèle de données, user stories
4. [Contrat d’interface](https://app.notion.com/p/431a3921157a81c995abf56cccf59f01)
5. [Pilotage](https://app.notion.com/p/431a3921157a814e9ba1f08001cf7fc2) — [Décisions](https://app.notion.com/p/431a3921157a81db9398d8fead8600dd), [Questions ouvertes](https://app.notion.com/p/431a3921157a81fbbdfee811eefb10e2)

Lire ces pages dans Notion avant d’écrire du code métier. La bienveillance prime. En cas d’écart avec le code, alerter d’abord le développeur.

## Commits

- Un commit par fonctionnalité.
- Messages de commit en anglais.

## Runtime actuel

- Le validateur lit `functions/openapi.stock.yaml` (`0.3.0`).
- `functions/openapi.yaml` reste le brouillon V1.
- Lots, projection de stock, mouvements et pertes sont branchés. Propositions, bons et livraisons restent à coder.
- Projets : `toasterie-dev`, `toasterie-prod`, local `demo-toasterie`.

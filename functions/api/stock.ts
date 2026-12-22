// Stock : lecture, historique et mouvements. Jeton, rôle et format sont déjà contrôlés par le contrat.
import {Router} from "express";
import {getFirestore, Timestamp, type DocumentData, type Query} from "firebase-admin/firestore";
import {ApiError} from "./errors";
import {productId} from "./products";

const PAGE_SIZE = 50;
const db = () => getFirestore();

/** Ajoute un filtre d'égalité par paramètre présent dans la requête. */
function filtered(query: Query, params: Record<string, unknown>, fields: string[]): Query {
  return fields.reduce((q, field) =>
    params[field] === undefined ? q : q.where(field, "==", params[field]), query);
}

function toStock(id: string, data: DocumentData) {
  return {id, ...data, updatedAt: data.updatedAt.toDate().toISOString()};
}

function toMovement(id: string, data: DocumentData) {
  const {fingerprint, createdAt, ...fields} = data; // fingerprint reste interne
  return {id, ...fields, createdAt: createdAt.toDate().toISOString()};
}

const round = (n: number) => Math.round(n * 1000) / 1000; // évite 99.89999 kg

interface MovementInput {
  siteId: string;
  productId: string;
  type: "entry" | "workshop_out" | "loss";
  quantity: number;
  comment?: string;
}

/**
 * Écrit le mouvement et le nouveau stock ensemble, ou rien.
 * La clé d'idempotence est l'identifiant du mouvement : un rejeu ne compte pas deux fois.
 */
async function recordMovement(key: string, actorUid: string, input: MovementInput) {
  const {siteId, type, quantity, comment} = input;
  const stockRef = db().doc(`stock/${siteId}_${productId(input.productId)}`);
  const moveRef = db().doc(`movements/${key}`);
  const fingerprint = JSON.stringify([actorUid, siteId, input.productId, type, quantity, comment ?? null]);

  return db().runTransaction(async (tx) => {
    const [stockDoc, done] = await tx.getAll(stockRef, moveRef);
    if (done.exists) { // déjà traité : même réponse, aucune écriture
      if (done.get("fingerprint") !== fingerprint) {
        throw new ApiError(409, "idempotency_key_reused", "Clé déjà utilisée pour une autre saisie");
      }
      return toMovement(key, done.data()!);
    }
    if (!stockDoc.exists) throw new ApiError(404, "not_found");

    const before: number = stockDoc.get("quantity");
    const delta = round(type === "entry" ? quantity : -quantity);
    const after = round(before + delta);
    if (after < 0) throw new ApiError(409, "insufficient_stock", "Stock insuffisant");

    const now = Timestamp.now();
    const movement = {...input, delta, before, after, actorUid, source: "user", fingerprint, createdAt: now};
    tx.create(moveRef, movement);
    tx.update(stockRef, {quantity: after, updatedAt: now});
    return toMovement(key, movement);
  });
}

export const stock = Router();

stock.get("/stock", async (req, res) => {
  // Deux lignes par produit, tout en une lecture ; à paginer avec le catalogue
  const {docs} = await filtered(db().collection("stock"), req.query, ["siteId", "productId"]).get();
  res.json({items: docs
    .sort((a, b) => a.get("productName").localeCompare(b.get("productName"), "fr"))
    .map((doc) => toStock(doc.id, doc.data()))});
});

stock.post("/stock/movements", async (req, res) => {
  const key = req.get("Idempotency-Key")!; // exigée au format UUID par le contrat
  res.status(201).json(await recordMovement(key, req.user!.uid, req.body));
});

// Avant « /stock/:id », sinon Express cherche un article nommé « movements ».
stock.get("/stock/movements", async (req, res) => {
  const movements = db().collection("movements");
  let query = filtered(movements, req.query, ["siteId", "productId", "source"])
    .orderBy("createdAt", "desc");

  // Le curseur est l'identifiant du dernier mouvement de la page précédente.
  const cursor = req.query.cursor as string | undefined;
  if (cursor !== undefined) {
    const last = /^[\w-]{1,100}$/.test(cursor) ? await movements.doc(cursor).get() : undefined;
    if (!last?.exists) throw new ApiError(422, "invalid_request", "cursor inconnu");
    query = query.startAfter(last);
  }

  // Un document de plus que la page dit s'il en reste.
  const {docs} = await query.limit(PAGE_SIZE + 1).get();
  const page = docs.slice(0, PAGE_SIZE);
  res.json({
    items: page.map((doc) => toMovement(doc.id, doc.data())),
    nextCursor: docs.length > PAGE_SIZE ? page[PAGE_SIZE - 1].id : null,
  });
});

stock.get("/stock/:id", async (req, res) => {
  // Refuse « a/b », qui changerait de chemin Firestore.
  const {id} = req.params;
  const doc = /^(hangar|magasin)_[a-z0-9-]{1,40}$/.test(id) ? await db().doc(`stock/${id}`).get() : undefined;
  if (!doc?.exists) throw new ApiError(404, "not_found");
  res.json(toStock(id, doc.data()!));
});

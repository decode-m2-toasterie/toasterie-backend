import {Router} from "express";
import {getFirestore, Timestamp, type DocumentData, type Query} from "firebase-admin/firestore";
import {ApiError} from "./errors";
import {productId} from "./products";

const PAGE_SIZE = 50;
const db = () => getFirestore();

function filtered(query: Query, params: Record<string, unknown>, fields: string[]): Query {
  return fields.reduce((q, field) =>
    params[field] === undefined ? q : q.where(field, "==", params[field]), query);
}

function toStock(id: string, data: DocumentData) {
  return {id, ...data, updatedAt: data.updatedAt.toDate().toISOString()};
}

function toMovement(id: string, data: DocumentData) {
  const {fingerprint, createdAt, ...fields} = data;
  return {id, ...fields, createdAt: createdAt.toDate().toISOString()};
}

const round = (n: number) => Math.round(n * 1000) / 1000; // arrondi flottant

type MovementInput = {siteId: string, productId: string, comment?: string} & (
  | {type: "entry" | "workshop_out" | "loss", quantity: number}
  | {type: "adjustment", quantityAfter: number, reason: string}
);

// Idempotency-Key = identifiant du mouvement.
async function recordMovement(key: string, actorUid: string, input: MovementInput) {
  const {siteId, comment} = input;
  const stockRef = db().doc(`stock/${siteId}_${productId(input.productId)}`);
  const moveRef = db().doc(`movements/${key}`);
  const fingerprint = JSON.stringify([actorUid, siteId, input.productId, input.type, comment ?? null,
    ...(input.type === "adjustment" ? [input.quantityAfter, input.reason] : [input.quantity])]);

  return db().runTransaction(async (tx) => {
    const [stockDoc, done] = await tx.getAll(stockRef, moveRef);
    if (done.exists) {
      if (done.get("fingerprint") !== fingerprint) {
        throw new ApiError(409, "idempotency_key_reused", "Clé déjà utilisée pour une autre saisie");
      }
      return toMovement(key, done.data()!);
    }
    if (!stockDoc.exists) throw new ApiError(404, "not_found");

    const before: number = stockDoc.get("quantity");
    const delta = round(input.type === "adjustment" ? input.quantityAfter - before :
      input.type === "entry" ? input.quantity : -input.quantity);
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
  // À paginer avec le catalogue.
  const {docs} = await filtered(db().collection("stock"), req.query, ["siteId", "productId"]).get();
  res.json({items: docs
    .sort((a, b) => a.get("productName").localeCompare(b.get("productName"), "fr"))
    .map((doc) => toStock(doc.id, doc.data()))});
});

stock.post("/stock/movements", async (req, res) => {
  const key = req.get("Idempotency-Key")!;
  res.status(201).json(await recordMovement(key, req.user!.uid, req.body));
});

stock.post("/stock/adjustments", async (req, res) => {
  const key = req.get("Idempotency-Key")!;
  res.status(201).json(await recordMovement(key, req.user!.uid, {...req.body, type: "adjustment"}));
});

// Doit rester avant /stock/:id.
stock.get("/stock/movements", async (req, res) => {
  const movements = db().collection("movements");
  let query = filtered(movements, req.query, ["siteId", "productId", "source"])
    .orderBy("createdAt", "desc");

  const cursor = req.query.cursor as string | undefined;
  if (cursor !== undefined) {
    const last = /^[\w-]{1,100}$/.test(cursor) ? await movements.doc(cursor).get() : undefined;
    if (!last?.exists) throw new ApiError(422, "invalid_request", "cursor inconnu");
    query = query.startAfter(last);
  }

  // Un de plus pour savoir s'il reste une page.
  const {docs} = await query.limit(PAGE_SIZE + 1).get();
  const page = docs.slice(0, PAGE_SIZE);
  res.json({
    items: page.map((doc) => toMovement(doc.id, doc.data())),
    nextCursor: docs.length > PAGE_SIZE ? page[PAGE_SIZE - 1].id : null,
  });
});

stock.get("/stock/:id", async (req, res) => {
  const {id} = req.params;
  const doc = /^(hangar|magasin)_[a-z0-9-]{1,40}$/.test(id) ? await db().doc(`stock/${id}`).get() : undefined;
  if (!doc?.exists) throw new ApiError(404, "not_found");
  res.json(toStock(id, doc.data()!));
});

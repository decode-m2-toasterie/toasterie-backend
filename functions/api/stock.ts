import {Router} from "express";
import {getFirestore, Timestamp, type DocumentData, type Query} from "firebase-admin/firestore";
import {ApiError} from "./errors";
const PAGE_SIZE = 50;
const db = () => getFirestore();

export const round = (n: number) => Math.round(n * 1000) / 1000;

export function available(siteId: string, quantity: number, reserved: number, onOrderQty: number) {
  return siteId === "magasin" ? round(quantity + onOrderQty) : round(quantity - reserved + onOrderQty);
}

function filtered(query: Query, params: Record<string, unknown>, fields: string[]): Query {
  return fields.reduce((q, field) =>
    params[field] === undefined ? q : q.where(field, "==", params[field]), query);
}

export function toStock(id: string, data: DocumentData) {
  const quantity = data.quantity ?? 0;
  const reserved = data.reserved ?? 0;
  const onOrderQty = data.onOrderQty ?? 0;
  return {
    id, ...data, quantity, reserved, onOrderQty,
    available: data.available ?? available(data.siteId, quantity, reserved, onOrderQty),
    updatedAt: data.updatedAt.toDate().toISOString(),
  };
}

export function toLot(id: string, data: DocumentData) {
  return {id, ...data};
}

function toMovement(id: string, data: DocumentData) {
  const {fingerprint, createdAt, ...fields} = data;
  return {id, ...fields, createdAt: createdAt.toDate().toISOString()};
}

type LotState = {id: string, quantity: number, reserved: number, status: string};

async function readProjectionInputs(tx: FirebaseFirestore.Transaction, siteId: string, id: string) {
  const stockRef = db().doc(`stock/${siteId}_${id}`);
  const stockDoc = await tx.get(stockRef);
  if (!stockDoc.exists) throw new ApiError(404, "not_found");
  const lots = await tx.get(db().collection("lots")
    .where("siteId", "==", siteId)
    .where("productId", "==", id));
  return {stockRef, stockDoc, lots};
}

function projectionFromLots(
  siteId: string,
  lots: FirebaseFirestore.QuerySnapshot,
  override: LotState,
  onOrderQty: number,
  now: Timestamp,
) {
  const states = lots.docs.map((doc) => doc.id === override.id ? override : {
    id: doc.id,
    quantity: doc.get("quantity") ?? 0,
    reserved: doc.get("reserved") ?? 0,
    status: doc.get("status") as string,
  });
  if (!states.some((lot) => lot.id === override.id)) states.push(override);
  const active = states.filter((lot) => lot.status === "actif");
  const quantity = round(active.reduce((sum, lot) => sum + lot.quantity, 0));
  const reserved = round(active.reduce((sum, lot) => sum + lot.reserved, 0));
  return {
    quantity, reserved, onOrderQty,
    available: available(siteId, quantity, reserved, onOrderQty),
    updatedAt: now,
  };
}

type MovementInput = {
  lotId: string;
  type: "sortie" | "ajustement";
  quantity?: number;
  quantityAfter?: number;
  comment?: string;
};

async function recordMovement(key: string, actorUid: string, input: MovementInput) {
  const lotRef = db().doc(`lots/${input.lotId}`);
  const moveRef = db().doc(`movements/${key}`);
  const fingerprint = JSON.stringify([actorUid, input.lotId, input.type, input.comment ?? null,
    input.type === "ajustement" ? input.quantityAfter : input.quantity]);

  return db().runTransaction(async (tx) => {
    const [lotDoc, done] = await tx.getAll(lotRef, moveRef);
    if (done.exists) {
      if (done.get("fingerprint") !== fingerprint) {
        throw new ApiError(409, "idempotency_key_reused", "Clé déjà utilisée pour une autre saisie");
      }
      return toMovement(key, done.data()!);
    }
    if (!lotDoc.exists) throw new ApiError(404, "not_found");
    if (lotDoc.get("status") !== "actif") throw new ApiError(409, "conflict", "Lot inactif");

    const siteId = lotDoc.get("siteId") as string;
    const product = lotDoc.get("productId") as string;
    const {stockRef, stockDoc, lots} = await readProjectionInputs(tx, siteId, product);

    const before: number = lotDoc.get("quantity");
    if (input.type === "ajustement" && (input.quantityAfter === undefined || input.quantityAfter < 0)) {
      throw new ApiError(422, "invalid_request", "quantityAfter invalide");
    }
    if (input.type === "sortie" && !(typeof input.quantity === "number" && input.quantity > 0)) {
      throw new ApiError(422, "invalid_request", "quantity invalide");
    }
    const after = round(input.type === "ajustement" ? input.quantityAfter! : before - input.quantity!);
    const delta = round(after - before);
    if (after < 0) throw new ApiError(409, "insufficient_stock", "Stock insuffisant");

    const now = Timestamp.now();
    const reserved = lotDoc.get("reserved") ?? 0;
    const status = after === 0 ? "epuise" : "actif";
    tx.update(lotRef, {quantity: after, status});
    tx.update(stockRef, projectionFromLots(siteId, lots, {
      id: input.lotId, quantity: after, reserved, status,
    }, stockDoc.get("onOrderQty") ?? 0, now));

    const movement = {
      lotId: input.lotId, siteId, productId: product, type: input.type,
      ...(input.type === "ajustement" ? {quantityAfter: after} : {quantity: input.quantity}),
      delta, before, after, comment: input.comment ?? null,
      actorUid, source: "user", fingerprint, createdAt: now,
    };
    tx.create(moveRef, movement);
    return toMovement(key, movement);
  });
}

export async function recordLoss(key: string, actorUid: string, role: string, input: {
  lotId: string, quantity: number, reason: string, comment?: string,
}) {
  const lotRef = db().doc(`lots/${input.lotId}`);
  const lossRef = db().doc(`pertes/${key}`);
  const moveRef = db().doc(`movements/${key}`);
  const fingerprint = JSON.stringify([actorUid, input.lotId, input.quantity, input.reason, input.comment ?? null]);

  return db().runTransaction(async (tx) => {
    const [lotDoc, done] = await tx.getAll(lotRef, lossRef);
    if (done.exists) {
      if (done.get("fingerprint") !== fingerprint) {
        throw new ApiError(409, "idempotency_key_reused", "Clé déjà utilisée pour une autre saisie");
      }
      const {fingerprint: _, ...fields} = done.data()!;
      return {id: key, ...fields};
    }
    if (!lotDoc.exists) throw new ApiError(404, "not_found");
    if (lotDoc.get("status") !== "actif") throw new ApiError(409, "conflict", "Lot inactif");

    const siteId = lotDoc.get("siteId") as string;
    if (role === "employee" && siteId !== "magasin") {
      throw new ApiError(403, "forbidden", "L'employé déclare une perte au magasin");
    }
    if (!(input.quantity > 0) || input.quantity > lotDoc.get("quantity")) {
      throw new ApiError(409, "insufficient_stock", "Quantité de perte invalide");
    }

    const product = lotDoc.get("productId") as string;
    const {stockRef, stockDoc, lots} = await readProjectionInputs(tx, siteId, product);
    const before: number = lotDoc.get("quantity");
    const after = round(before - input.quantity);
    const reserved = Math.max(0, round((lotDoc.get("reserved") ?? 0) - input.quantity));
    const status = after === 0 ? "perdu" : "actif";
    const now = Timestamp.now();
    tx.update(lotRef, {quantity: after, reserved, status});
    tx.update(stockRef, projectionFromLots(siteId, lots, {
      id: input.lotId, quantity: after, reserved, status,
    }, stockDoc.get("onOrderQty") ?? 0, now));

    const perte = {
      lotId: input.lotId, siteId, productId: product, quantity: input.quantity,
      reason: input.reason, comment: input.comment ?? null, actorUid,
      author: role === "manager" ? "gerant" : "employe", fingerprint, createdAt: now,
    };
    tx.create(lossRef, perte);
    tx.create(moveRef, {
      lotId: input.lotId, siteId, productId: product, type: "perte",
      quantity: input.quantity, delta: -input.quantity, before, after,
      perteId: key, actorUid, source: "user", fingerprint, createdAt: now,
    });
    const {fingerprint: _, createdAt, ...fields} = perte;
    return {id: key, ...fields, createdAt: createdAt.toDate().toISOString()};
  });
}

export const stock = Router();

stock.get("/stock", async (req, res) => {
  const {docs} = await filtered(db().collection("stock"), req.query, ["siteId", "productId"]).get();
  res.json({items: docs
    .sort((a, b) => a.get("productName").localeCompare(b.get("productName"), "fr"))
    .map((doc) => toStock(doc.id, doc.data()))});
});

stock.post("/stock/movements", async (req, res) => {
  const key = req.get("Idempotency-Key")!;
  res.status(201).json(await recordMovement(key, req.user!.uid, req.body));
});

stock.get("/stock/movements", async (req, res) => {
  const movements = db().collection("movements");
  let query = filtered(movements, req.query, ["siteId", "productId", "lotId", "source"])
    .orderBy("createdAt", "desc");

  const cursor = req.query.cursor as string | undefined;
  if (cursor !== undefined) {
    const last = /^[\w-]{1,100}$/.test(cursor) ? await movements.doc(cursor).get() : undefined;
    if (!last?.exists) throw new ApiError(422, "invalid_request", "cursor inconnu");
    query = query.startAfter(last);
  }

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

stock.get("/lots", async (req, res) => {
  const {docs} = await filtered(db().collection("lots"), req.query, ["siteId", "productId", "status"]).get();
  res.json({items: docs.map((doc) => toLot(doc.id, doc.data()))});
});

stock.get("/lots/:id", async (req, res) => {
  const doc = /^[\w-]{1,80}$/.test(req.params.id) ? await db().doc(`lots/${req.params.id}`).get() : undefined;
  if (!doc?.exists) throw new ApiError(404, "not_found");
  res.json(toLot(doc.id, doc.data()!));
});

stock.post("/pertes", async (req, res) => {
  const key = req.get("Idempotency-Key")!;
  res.status(201).json(await recordLoss(key, req.user!.uid, req.user!.role as string, req.body));
});

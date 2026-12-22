// Produits et seuils. Jeton, rôle et format sont déjà contrôlés par le contrat.
import {Router} from "express";
import {getFirestore, type DocumentData} from "firebase-admin/firestore";
import {ApiError, firestoreError} from "./errors";

const SITES = ["hangar", "magasin"];
const db = () => getFirestore();

/** Refuse tout identifiant qui ne peut pas venir d'une référence (« a/b » changerait de chemin). */
export function productId(id: unknown): string {
  if (typeof id !== "string" || !/^[a-z0-9-]{1,40}$/.test(id)) throw new ApiError(404, "not_found");
  return id;
}

function toProduct(id: string, data: DocumentData) {
  const {createdAt, updatedAt, ...fields} = data;
  return {id, ...fields};
}

async function readProduct(id: string) {
  const doc = await db().doc(`products/${id}`).get();
  if (!doc.exists) throw new ApiError(404, "not_found");
  return toProduct(id, doc.data()!);
}

export const products = Router();

products.get("/products", async (req, res) => {
  // ponytail: tout le catalogue en une lecture, à paginer au-delà de quelques centaines de produits
  const {docs} = await db().collection("products").orderBy("name").get();
  const active = req.query.active === undefined ? undefined : String(req.query.active) === "true";
  res.json({items: docs
    .filter((doc) => active === undefined || doc.get("active") === active)
    .map((doc) => toProduct(doc.id, doc.data()))});
});

products.get("/products/:id", async (req, res) => {
  res.json(await readProduct(productId(req.params.id)));
});

products.post("/products", async (req, res) => {
  const id = req.body.reference.toLowerCase();
  const now = new Date();
  const product = {barcode: null, usage: null, season: null, active: true, ...req.body};
  const {name, category, unit, location, active} = product;

  const batch = db().batch();
  batch.create(db().doc(`products/${id}`), {...product, createdAt: now, updatedAt: now});
  for (const siteId of SITES) {
    batch.create(db().doc(`stock/${siteId}_${id}`), {
      siteId, productId: id, productName: name, category, unit, location, active,
      quantity: 0, minStock: 0, reorderPoint: 0, defaultOrderQuantity: 0, updatedAt: now,
    });
  }
  await batch.commit().catch(firestoreError);
  res.status(201).json(toProduct(id, product));
});

products.patch("/products/:id", async (req, res) => {
  const id = productId(req.params.id);
  const {name, category, location, active} = req.body;
  // Champs recopiés dans le stock, limités à ceux que la requête modifie.
  const copied = Object.fromEntries(Object.entries({productName: name, category, location, active})
    .filter(([, value]) => value !== undefined));
  const updatedAt = new Date();

  const batch = db().batch();
  batch.update(db().doc(`products/${id}`), {...req.body, updatedAt});
  if (Object.keys(copied).length > 0) {
    for (const siteId of SITES) {
      batch.update(db().doc(`stock/${siteId}_${id}`), {...copied, updatedAt});
    }
  }
  await batch.commit().catch(firestoreError);
  res.json(await readProduct(id));
});

const stockRef = (siteId: unknown, id: unknown) => db().doc(`stock/${siteId}_${productId(id)}`);

products.get("/products/:id/thresholds", async (req, res) => {
  const stock = await stockRef(req.query.siteId, req.params.id).get();
  if (!stock.exists) throw new ApiError(404, "not_found");
  const {minStock, reorderPoint, defaultOrderQuantity} = stock.data()!;
  res.json({minStock, reorderPoint, defaultOrderQuantity});
});

products.put("/products/:id/thresholds", async (req, res) => {
  const {minStock, reorderPoint} = req.body;
  if (reorderPoint < minStock) {
    throw new ApiError(422, "invalid_request", "reorderPoint doit être supérieur ou égal à minStock");
  }
  await stockRef(req.query.siteId, req.params.id)
    .update({...req.body, updatedAt: new Date()})
    .catch(firestoreError);
  res.json(req.body);
});

// Catégories, unités et emplacements.
import {Router} from "express";
import {getFirestore} from "firebase-admin/firestore";
import {ApiError, firestoreError} from "./errors";

const KINDS = ["categories", "units", "locations"];
const items = (kind: string) => getFirestore().collection(`referentials/${kind}/items`);

export const referentials = Router();

referentials.get("/referentials/:kind", async (req, res, next) => {
  if (!KINDS.includes(req.params.kind)) return next();
  const {docs} = await items(req.params.kind).orderBy("label").get();
  res.json({items: docs.map((doc) => ({id: doc.id, label: doc.get("label")}))});
});

referentials.post("/referentials/:kind", async (req, res, next) => {
  // « /referentials/sync » a la même forme mais reste à coder (501).
  if (!KINDS.includes(req.params.kind)) return next();
  const {label} = req.body;
  // « Réserve sèche » donne « reserve-seche » : deux libellés proches entrent en conflit.
  const id = label.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  if (!id) throw new ApiError(422, "invalid_request", "label doit contenir une lettre ou un chiffre");
  await items(req.params.kind).doc(id).create({label}).catch(firestoreError);
  res.status(201).json({id, label});
});

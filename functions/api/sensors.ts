import {Router} from "express";
import {getFirestore, Timestamp} from "firebase-admin/firestore";
import {ApiError} from "./errors";

const MAX_CLOCK_SKEW_MS = 5 * 60_000;
const db = () => getFirestore();

export const sensors = Router();

sensors.post("/sensors/:id/readings", async (req, res) => {
  const {id} = req.params;
  if (!/^[A-Za-z0-9-]{1,20}$/.test(id)) throw new ApiError(404, "not_found");

  const {timestamp, ...reading} = req.body;
  const at = Date.parse(timestamp);
  // Une heure future bloquerait les mesures suivantes.
  if (!(at <= Date.now() + MAX_CLOCK_SKEW_MS)) {
    throw new ApiError(422, "invalid_request", "timestamp invalide ou dans le futur");
  }

  const ref = db().doc(`sensors/${id}`);
  await db().runTransaction(async (tx) => {
    const sensor = await tx.get(ref);
    if (!sensor.exists) throw new ApiError(404, "not_found");
    // Doublon ou retard : ignoré.
    const last: Timestamp | undefined = sensor.get("lastReading.at");
    if (last && last.toMillis() >= at) return;
    tx.update(ref, {lastReading: {...reading, at: Timestamp.fromMillis(at)}});
  });
  res.status(202).end();
});

import {test, before} from "node:test";
import assert from "node:assert/strict";
import {initializeApp} from "firebase-admin/app";
import {getFirestore} from "firebase-admin/firestore";
import {call, signIn} from "./helpers";

const tokens: Record<string, string> = {};

const send = async (path: string, body?: object, token = tokens.sensor) =>
  (await call(body ? "POST" : "GET", path, {token, body})).status;

const last = async () => (await getFirestore().doc("sensors/T4").get()).get("lastReading");
const at = (minutesAgo: number) => new Date(Date.now() - minutesAgo * 60_000).toISOString();

before(async () => {
  initializeApp({projectId: "demo-toasterie"});
  tokens.sensor = await signIn("capteurs@example.com");
  tokens.admin = await signIn("admin@example.com");
});

test("mesure : acceptée, puis doublon et retard sans effet", async () => {
  const reading = {value: 14.2, humidity: 61, battery: 88, timestamp: at(2)};
  assert.equal(await send("/sensors/T4/readings", reading), 202);
  assert.equal((await last()).value, 14.2);
  assert.equal((await last()).humidity, 61);

  assert.equal(await send("/sensors/T4/readings", {...reading, value: 99}), 202);
  assert.equal(await send("/sensors/T4/readings", {value: 99, timestamp: at(10)}), 202);
  assert.equal((await last()).value, 14.2);

  assert.equal(await send("/sensors/T4/readings", {value: 15, timestamp: at(1)}), 202);
  assert.equal((await last()).value, 15);
  assert.equal((await getFirestore().doc("stock/hangar_beu-001").get()).get("quantity"), 40);
});

test("mesure : capteur inconnu, futur et données invalides", async () => {
  const reading = {value: 1, timestamp: at(0)};
  assert.equal(await send("/sensors/X9/readings", reading), 404);
  assert.equal(await send("/sensors/a%2Fb/readings", reading), 404);
  assert.equal(await send("/sensors/T4/readings", {value: 1, timestamp: at(-10)}), 422);
  assert.equal(await send("/sensors/T4/readings", {value: "1", timestamp: at(0)}), 422);
  assert.equal(await send("/sensors/T4/readings", {...reading, anomaly: true}), 422);
});

test("seul le compte capteur envoie, et il ne lit rien", async () => {
  const reading = {value: 1, timestamp: at(0)};
  assert.equal(await send("/sensors/T4/readings", reading, ""), 401);
  assert.equal(await send("/sensors/T4/readings", reading, tokens.admin), 403);
  for (const path of ["/stock", "/products", "/me"]) assert.equal(await send(path), 403, path);
});

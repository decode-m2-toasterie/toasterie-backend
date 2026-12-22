// Lancé par « npm test », qui démarre les émulateurs et le seed.
import {test, before} from "node:test";
import assert from "node:assert/strict";
import {initializeApp} from "firebase-admin/app";
import {getAuth} from "firebase-admin/auth";

const API = process.env.API_URL ?? "http://127.0.0.1:5001/demo-toasterie/europe-west9/api";
const SIGN_IN = `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo`;
const password = process.env.SEED_PASSWORD;
const tokens: Record<string, string> = {};

async function signIn(email: string): Promise<string> {
  const res = await fetch(SIGN_IN, {
    method: "POST",
    headers: {"Content-Type": "application/json"},
    body: JSON.stringify({email, password, returnSecureToken: true}),
  });
  return (await res.json() as {idToken: string}).idToken;
}

interface CallOptions {
  token?: string;
  body?: object;
  headers?: Record<string, string>;
}

async function call(method: string, path: string, {token, body, headers}: CallOptions = {}) {
  const res = await fetch(API + path, {
    method,
    headers: {
      ...(token ? {Authorization: `Bearer ${token}`} : {}),
      ...(body ? {"Content-Type": "application/json"} : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  // Les tests vérifient la forme de la réponse : pas de type imposé ici.
  return {status: res.status, headers: res.headers, body: await res.json() as any}; // eslint-disable-line
}

before(async () => {
  initializeApp({projectId: "demo-toasterie"});
  await getAuth().createUser({uid: "no-role", email: "sans-role@example.com", password});
  await getAuth().setCustomUserClaims("no-role", null);
  tokens.employee = await signIn("employe@example.com");
  tokens.manager = await signIn("gerant@example.com");
  tokens.admin = await signIn("admin@example.com");
  tokens.none = await signIn("sans-role@example.com");
});

test("GET /me renvoie le bon rôle pour chaque compte", async () => {
  for (const role of ["employee", "manager", "admin"]) {
    const res = await call("GET", "/me", {token: tokens[role]});
    assert.equal(res.status, 200);
    assert.equal(res.body.role, role);
    assert.deepEqual(Object.keys(res.body).sort(), ["email", "id", "role"]);
  }
});

test("401 sans jeton ou avec un jeton invalide", async () => {
  for (const token of [undefined, "faux", `${tokens.admin.split(".")[0]}.e30.`]) {
    const res = await call("GET", "/me", {token});
    assert.equal(res.status, 401);
    assert.equal(res.body.error.code, "unauthenticated");
  }
});

test("403 pour un compte sans rôle ou un rôle insuffisant", async () => {
  assert.equal((await call("GET", "/me", {token: tokens.none})).status, 403);
  const res = await call("POST", "/referentials/units", {token: tokens.employee, body: {label: "g"}});
  assert.equal(res.status, 403);
  assert.equal(res.body.error.code, "forbidden");
});

test("le rôle est contrôlé avant les données", async () => {
  const res = await call("POST", "/products", {token: tokens.employee, body: {}});
  assert.equal(res.status, 403);
});

test("422 si les données ne respectent pas le contrat", async () => {
  const body = {siteId: "hangar", productId: "far-065", type: "loss", quantity: -1};
  const headers = {"Idempotency-Key": crypto.randomUUID()};
  const negative = await call("POST", "/stock/movements", {token: tokens.employee, body, headers});
  assert.equal(negative.status, 422);
  assert.match(negative.body.error.message, /quantity/);
  const noKey = await call("POST", "/stock/movements", {token: tokens.employee, body: {...body, quantity: 1}});
  assert.equal(noKey.status, 422);
});

test("404 hors contrat, 405 mauvaise méthode, 501 pas encore codé", async () => {
  assert.equal((await call("GET", "/inconnu", {token: tokens.admin})).status, 404);
  assert.equal((await call("DELETE", "/me", {token: tokens.admin})).status, 405);
  assert.equal((await call("GET", "/commands", {token: tokens.manager})).status, 501);
});

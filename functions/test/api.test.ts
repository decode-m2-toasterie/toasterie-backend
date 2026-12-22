// Lancé par « npm test », qui démarre les émulateurs et le seed.
import {test, before} from "node:test";
import assert from "node:assert/strict";
import {initializeApp} from "firebase-admin/app";
import {getAuth} from "firebase-admin/auth";
import {getFirestore} from "firebase-admin/firestore";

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
  // Inscription publique, comme le ferait une personne inconnue : aucun rôle ne doit suivre.
  const signUp = await fetch(SIGN_IN.replace("signInWithPassword", "signUp"), {
    method: "POST",
    headers: {"Content-Type": "application/json"},
    body: JSON.stringify({email: "sans-role@example.com", password}),
  });
  assert.equal(signUp.status, 200);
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

test("un gérant crée et modifie un produit, le stock suit", async () => {
  const token = tokens.manager;
  const input = {reference: "TST-001", name: "Sel", category: "epicerie", unit: "kg", location: "reserve-seche"};

  const created = await call("POST", "/products", {token, body: input});
  assert.equal(created.status, 201);
  assert.equal(created.body.id, "tst-001");
  assert.equal((await call("POST", "/products", {token, body: input})).status, 409);

  const stock = (site: string) => getFirestore().doc(`stock/${site}_tst-001`).get();
  for (const site of ["hangar", "magasin"]) assert.equal((await stock(site)).get("quantity"), 0);

  const patched = await call("PATCH", "/products/tst-001", {token, body: {name: "Sel fin", active: false}});
  assert.equal(patched.status, 200);
  assert.equal(patched.body.name, "Sel fin");
  assert.equal(patched.body.category, "epicerie");
  assert.equal((await stock("magasin")).get("productName"), "Sel fin");
  assert.equal((await stock("magasin")).get("active"), false);

  const list = async (query: string) => (await call("GET", `/products${query}`, {token})).body.items
    .map((p: {id: string}) => p.id);
  assert.ok((await list("")).includes("tst-001"));
  assert.ok((await list("?active=false")).includes("tst-001"));
  assert.ok(!(await list("?active=true")).includes("tst-001"));

  for (const path of ["/products/absent", "/products/a%2Fb"]) {
    assert.equal((await call("GET", path, {token})).status, 404);
  }
  assert.equal((await call("PATCH", "/products/absent", {token, body: {name: "x"}})).status, 404);
});

test("seuils par site : lecture, écriture et refus", async () => {
  const token = tokens.manager;
  const path = "/products/far-065/thresholds?siteId=magasin";
  const body = {minStock: 4, reorderPoint: 9, defaultOrderQuantity: 20};

  assert.equal((await call("PUT", path, {token, body})).status, 200);
  assert.deepEqual((await call("GET", path, {token})).body, body);
  const hangar = await call("GET", "/products/far-065/thresholds?siteId=hangar", {token});
  assert.equal(hangar.body.reorderPoint, 80);

  assert.equal((await call("PUT", path, {token, body: {...body, reorderPoint: 3}})).status, 422);
  assert.equal((await call("GET", "/products/far-065/thresholds", {token})).status, 422);
  assert.equal((await call("PUT", "/products/absent/thresholds?siteId=hangar", {token, body})).status, 404);
  assert.equal((await call("PUT", path, {token: tokens.employee, body})).status, 403);
  assert.equal((await call("PATCH", "/products/far-065", {token: tokens.employee, body: {name: "x"}})).status, 403);
  assert.equal((await call("PUT", path, {body})).status, 401);
});

test("référentiels : tous lisent, seul l'admin crée", async () => {
  const body = {label: "Surgelés"};
  assert.equal((await call("POST", "/referentials/categories", {token: tokens.manager, body})).status, 403);
  const created = await call("POST", "/referentials/categories", {token: tokens.admin, body});
  assert.deepEqual(created.body, {id: "surgeles", label: "Surgelés"});
  assert.equal((await call("POST", "/referentials/categories", {token: tokens.admin, body})).status, 409);
  assert.equal((await call("POST", "/referentials/categories", {token: tokens.admin, body: {label: "!!"}})).status, 422);
  const list = await call("GET", "/referentials/categories", {token: tokens.employee});
  assert.ok(list.body.items.some((i: {id: string}) => i.id === "surgeles"));
});

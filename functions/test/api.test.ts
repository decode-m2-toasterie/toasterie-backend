// Lancé par « npm test », qui démarre les émulateurs et le seed.
import {test, before} from "node:test";
import assert from "node:assert/strict";
import {initializeApp} from "firebase-admin/app";
import {getAuth} from "firebase-admin/auth";
import {getFirestore} from "firebase-admin/firestore";
import {call, password, signIn, SIGN_IN} from "./helpers";

const tokens: Record<string, string> = {};

before(async () => {
  initializeApp({projectId: "demo-toasterie"});
  // Inscription publique : aucun rôle attribué.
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
  const body = {lotId: "seed-hangar_far-065", type: "sortie", quantity: -1};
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
  assert.equal((await call("GET", "/deliveries", {token: tokens.manager})).status, 501);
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

test("stock : liste filtrée, détail et refus", async () => {
  const token = tokens.employee;
  const list = await call("GET", "/stock?siteId=magasin&productId=far-065", {token});
  assert.equal(list.status, 200);
  assert.deepEqual(list.body.items.map((s: {id: string}) => s.id), ["magasin_far-065"]);
  assert.ok((await call("GET", "/stock", {token})).body.items.length >= 12);

  const one = await call("GET", "/stock/hangar_far-065", {token: tokens.manager});
  assert.equal(one.status, 200);
  assert.equal(one.body.quantity, 120);
  assert.equal(one.body.available, 120);
  const lots = await call("GET", "/lots?siteId=hangar&productId=far-065", {token});
  assert.equal(lots.status, 200);
  assert.equal(lots.body.items[0].quantity, 120);
  assert.equal(lots.body.items[0].id, "seed-hangar_far-065");
  for (const path of ["/stock/hangar_absent", "/stock/a%2Fb"]) {
    assert.equal((await call("GET", path, {token})).status, 404);
  }
  assert.equal((await call("GET", "/stock", {token: tokens.admin})).status, 200);
  assert.equal((await call("GET", "/stock", {token: tokens.none})).status, 403);
  assert.equal((await call("GET", "/stock")).status, 401);
});

test("historique : du plus récent au plus ancien, 50 par page", async () => {
  const token = tokens.employee;
  const db = getFirestore();
  const batch = db.batch();
  for (let i = 0; i < 55; i++) {
    // Deux mouvements par date : la pagination ne doit ni en sauter ni en répéter.
    batch.set(db.doc(`movements/page-${i}`), {
      siteId: "hangar", productId: "page-001", type: "entry", delta: 1, before: i, after: i + 1,
      source: "sensor", fingerprint: "interne", createdAt: new Date(2026, 0, 1, 0, Math.floor(i / 2)),
    });
  }
  await batch.commit();

  const path = "/stock/movements?siteId=hangar&productId=page-001&source=sensor";
  const first = await call("GET", path, {token});
  assert.equal(first.status, 200);
  assert.equal(first.body.items.length, 50);
  assert.equal(first.body.items[0].after, 55);
  assert.equal(first.body.items[0].fingerprint, undefined);
  const second = await call("GET", `${path}&cursor=${first.body.nextCursor}`, {token});
  assert.equal(second.body.items.length, 5);
  assert.equal(second.body.nextCursor, null);
  const ids = [...first.body.items, ...second.body.items].map((m: {id: string}) => m.id);
  assert.equal(new Set(ids).size, 55);

  assert.equal((await call("GET", "/stock/movements?cursor=absent", {token})).status, 422);
  assert.equal((await call("GET", "/stock/movements", {token: tokens.none})).status, 403);
});

test("mouvement : cinq sorties simultanées, rejeu, stock insuffisant", async () => {
  const token = tokens.employee;
  const move = (body: object, key: string = crypto.randomUUID(), as = token) =>
    call("POST", "/stock/movements", {token: as, body, headers: {"Idempotency-Key": key}});
  const quantity = async () => (await call("GET", "/stock/hangar_sei-001", {token})).body.quantity;
  const out = {lotId: "seed-hangar_sei-001", type: "sortie", quantity: 0.1};

  const five = await Promise.all(Array.from({length: 5}, () => move(out)));
  assert.deepEqual(five.map((r) => r.status), [201, 201, 201, 201, 201]);
  assert.equal(await quantity(), 89.5);

  const key = crypto.randomUUID();
  const first = await move({lotId: "seed-hangar_sei-001", type: "ajustement", quantityAfter: 99.5}, key, tokens.manager);
  assert.equal(first.status, 201);
  assert.equal(first.body.id, key);
  assert.equal(first.body.after, 99.5);
  assert.equal(first.body.fingerprint, undefined);
  const replay = await move({lotId: "seed-hangar_sei-001", type: "ajustement", quantityAfter: 99.5}, key, tokens.manager);
  assert.deepEqual(replay.body, first.body);
  const reused = await move({...out, quantity: 1}, key, tokens.manager);
  assert.equal(reused.status, 409);
  assert.equal(reused.body.error.code, "idempotency_key_reused");
  assert.equal(await quantity(), 99.5);

  const tooMuch = await move({...out, quantity: 1000});
  assert.equal(tooMuch.status, 409);
  assert.equal(tooMuch.body.error.code, "insufficient_stock");
  assert.equal((await move({...out, lotId: "absent"})).status, 404);
  assert.equal((await move(out, "a/b")).status, 422);
  assert.equal((await move(out, crypto.randomUUID(), tokens.admin)).status, 403);
  assert.equal((await move(out, crypto.randomUUID(), "faux")).status, 401);
  assert.equal(await quantity(), 99.5);
});

test("ajustement et perte portent sur un lot, la projection suit", async () => {
  const token = tokens.employee;
  const move = (body: object, key: string = crypto.randomUUID(), as = token) =>
    call("POST", "/stock/movements", {token: as, body, headers: {"Idempotency-Key": key}});
  const body = {lotId: "seed-hangar_beu-001", type: "ajustement", quantityAfter: 38};

  const key = crypto.randomUUID();
  const done = await move(body, key);
  assert.equal(done.status, 201);
  const {type, before, after, delta, actorUid} = done.body;
  assert.deepEqual({type, before, after, delta, actorUid},
    {type: "ajustement", before: 40, after: 38, delta: -2, actorUid: "seed-employee"});
  assert.deepEqual((await move(body, key)).body, done.body);
  assert.equal((await move({...body, quantityAfter: 37}, key)).status, 409);
  assert.equal((await call("GET", "/stock/hangar_beu-001", {token})).body.quantity, 38);

  const loss = await call("POST", "/pertes", {
    token, headers: {"Idempotency-Key": crypto.randomUUID()},
    body: {lotId: "seed-magasin_far-065", quantity: 2, reason: "casse"},
  });
  assert.equal(loss.status, 201);
  assert.equal((await call("GET", "/stock/magasin_far-065", {token})).body.quantity, 10);
  assert.equal((await call("POST", "/pertes", {
    token: tokens.employee, headers: {"Idempotency-Key": crypto.randomUUID()},
    body: {lotId: "seed-hangar_far-065", quantity: 1, reason: "casse"},
  })).status, 403);
});

test("chaque route d'écriture refuse : sans jeton, mauvais rôle, données invalides", async () => {
  // [méthode, route, rôle refusé, rôle autorisé]
  const writes = [
    ["POST", "/products", "employee", "manager"],
    ["PATCH", "/products/far-065", "employee", "manager"],
    ["PUT", "/products/far-065/thresholds?siteId=hangar", "employee", "manager"],
    ["POST", "/referentials/units", "manager", "admin"],
    ["POST", "/stock/movements", "admin", "employee"],
    ["POST", "/pertes", "admin", "employee"],
  ];
  for (const [method, path, refused, allowed] of writes) {
    const options = {body: {inconnu: true}, headers: {"Idempotency-Key": crypto.randomUUID()}};
    const status = async (token?: string) => (await call(method, path, {...options, token})).status;
    assert.equal(await status(), 401, `${method} ${path}`);
    assert.equal(await status(tokens[refused]), 403, `${method} ${path}`);
    assert.equal(await status(tokens[allowed]), 422, `${method} ${path}`);
  }
});

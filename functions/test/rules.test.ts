import {test, before, after} from "node:test";
import {readFileSync} from "node:fs";
import path from "node:path";
import {
  initializeTestEnvironment, assertFails, assertSucceeds, type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import {collection, deleteDoc, doc, getDoc, getDocs, setDoc} from "firebase/firestore";

const ROLES = ["employee", "manager", "admin", "sensor", "sans-role", "anonyme"];
// Rôles autorisés à lire, par collection.
const READERS: Record<string, string[]> = {
  stock: ["employee", "manager", "admin"],
  alerts: ["employee", "manager", "admin"],
  products: ["employee", "manager", "admin"],
  lots: ["employee", "manager", "admin"],
  movements: [],
  referentials: [],
  sensors: [],
  inconnue: [],
};

let env: RulesTestEnvironment;

before(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-toasterie",
    // depuis lib/test
    firestore: {rules: readFileSync(path.join(__dirname, "../../../firestore.rules"), "utf8")},
  });
});

after(() => env.cleanup());

const database = (role: string) => (role === "anonyme" ? env.unauthenticatedContext() :
  env.authenticatedContext(`rules-${role}`, role === "sans-role" ? {} : {role})).firestore();

test("lecture selon le rôle, refusée sans connexion", async () => {
  for (const [name, readers] of Object.entries(READERS)) {
    for (const role of ROLES) {
      const expect = readers.includes(role) ? assertSucceeds : assertFails;
      await expect(getDoc(doc(database(role), name, "x")));
      await expect(getDocs(collection(database(role), name)));
    }
  }
});

test("aucun client n'écrit, même gérant ou admin", async () => {
  for (const name of Object.keys(READERS)) {
    for (const role of ROLES) {
      const ref = doc(database(role), name, "x");
      await assertFails(setDoc(ref, {quantity: 1}));
      await assertFails(deleteDoc(ref));
    }
  }
});

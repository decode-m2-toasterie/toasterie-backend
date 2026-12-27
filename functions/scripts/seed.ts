// Données fictives pour l'émulateur.
import {initializeApp} from "firebase-admin/app";
import {getAuth} from "firebase-admin/auth";
import {getFirestore} from "firebase-admin/firestore";
import type {Role} from "../roles";

const password = process.env.SEED_PASSWORD;
if (!process.env.FIRESTORE_EMULATOR_HOST || !process.env.FIREBASE_AUTH_EMULATOR_HOST) {
  throw new Error("Seed réservé aux émulateurs : lancer « npm run seed »");
}
if (!password || password.length < 6) {
  throw new Error("SEED_PASSWORD est requis (6 caractères minimum)");
}

// « demo- » : jamais un vrai projet. Suit le projet de l'émulateur s'il est déjà lancé.
const projectId = process.env.GCLOUD_PROJECT || process.env.FIREBASE_PROJECT || "demo-toasterie";
initializeApp({projectId});
const db = getFirestore();

const SITES = ["hangar", "magasin"];
const USERS: [uid: string, email: string, role: Role][] = [
  ["seed-employee", "employe@example.com", "employee"],
  ["seed-manager", "gerant@example.com", "manager"],
  ["seed-admin", "admin@example.com", "admin"],
  ["seed-sensor", "capteurs@example.com", "sensor"],
];
// Mêmes identifiants que simulators/sensors.ts.
const SENSORS: [id: string, type: string, label: string, siteId: string, productId: string | null][] = [
  ["T1", "temperature", "Chambre froide produits laitiers", "hangar", null],
  ["T2", "temperature", "Réfrigérateur légumes et charcuterie", "magasin", null],
  ["T3", "temperature", "Vitrine réfrigérée du comptoir", "magasin", null],
  ["T4", "temperature", "Cave (température et humidité)", "magasin", null],
  ["B1", "weight", "Balance farine", "magasin", "far-065"],
  ["B2", "weight", "Balance beurre", "hangar", "beu-001"],
  ["B3", "weight", "Balance fromages", "magasin", "tom-001"],
  ["B4", "weight", "Balance œufs", "magasin", "oeu-001"],
  ["R1", "rfid", "Bacs de garnitures", "magasin", null],
  ["R2", "rfid", "Cartons d'emballages", "hangar", "sac-002"],
];
const REFERENTIALS = {
  categories: {
    farines: "Farines", laitiers: "Laitages, fromages et œufs", charcuterie: "Charcuterie",
    "fruits-legumes": "Fruits et légumes", epicerie: "Épicerie", emballages: "Emballages et consommables",
  },
  units: {kg: "kg", l: "L", unite: "unité"},
  locations: {"reserve-seche": "Réserve sèche", "chambre-froide": "Chambre froide"},
};
// id, nom, catégorie, unité, emplacement, usage, saison,
// puis [quantité, stock minimum, point de commande, quantité par défaut] au hangar et au magasin
type Levels = [quantity: number, minStock: number, reorderPoint: number, defaultOrderQuantity: number];
type SeedProduct = [
  id: string, name: string, category: string, unit: string, location: string,
  usage: string, season: string | null, hangar: Levels, magasin: Levels,
];
const PRODUCTS: SeedProduct[] = [
  ["far-065", "Farine T65", "farines", "kg", "reserve-seche", "Pain", null, [120, 50, 80, 200], [12, 5, 10, 25]],
  ["sei-001", "Farine de seigle", "farines", "kg", "reserve-seche", "Pain", null, [90, 30, 50, 100], [8, 4, 6, 15]],
  ["beu-001", "Beurre doux", "laitiers", "kg", "chambre-froide", "Garniture", null, [40, 10, 18, 30], [6, 2, 4, 8]],
  ["cre-001", "Crème fraîche", "laitiers", "l", "chambre-froide", "Garniture", null, [20, 6, 10, 20], [5, 2, 3, 6]],
  ["lai-001", "Lait entier", "laitiers", "l", "chambre-froide", "Boisson", null, [64, 20, 30, 60], [12, 4, 8, 15]],
  ["che-001", "Chèvre frais", "laitiers", "kg", "chambre-froide", "Garniture", null, [18, 6, 10, 20], [5, 2, 3, 6]],
  ["tom-001", "Tomme fermière", "laitiers", "kg", "chambre-froide", "Garniture", null, [30, 10, 15, 30], [10, 4, 6, 15]],
  ["oeu-001", "Œufs plein air bio", "laitiers", "unite", "chambre-froide", "Garniture", null, [360, 120, 180, 360], [168, 60, 90, 180]],
  ["jam-001", "Jambon", "charcuterie", "kg", "chambre-froide", "Garniture", null, [25, 8, 12, 25], [6, 2, 4, 8]],
  ["poi-001", "Poitrine fumée", "charcuterie", "kg", "chambre-froide", "Garniture", null, [15, 5, 8, 15], [4, 1, 2, 5]],
  ["ril-001", "Rillettes", "charcuterie", "kg", "chambre-froide", "Garniture", null, [10, 3, 5, 10], [3, 1, 2, 4]],
  ["leg-001", "Légumes de saison", "fruits-legumes", "kg", "chambre-froide", "Garniture", null, [50, 15, 25, 50], [15, 5, 8, 20]],
  ["fru-001", "Fruits de saison", "fruits-legumes", "kg", "chambre-froide", "Garniture", null, [30, 10, 15, 30], [8, 3, 5, 10]],
  ["mie-001", "Miel de fleurs", "epicerie", "kg", "reserve-seche", "Garniture", "été", [24, 6, 10, 20], [3, 1, 2, 5]],
  ["con-001", "Confitures", "epicerie", "kg", "reserve-seche", "Garniture", null, [20, 6, 10, 20], [4, 1, 2, 5]],
  ["mou-001", "Moutarde", "epicerie", "kg", "reserve-seche", "Condiment", null, [12, 4, 6, 12], [3, 1, 2, 3]],
  ["hui-001", "Huile de colza", "epicerie", "l", "reserve-seche", "Condiment", null, [30, 10, 15, 30], [5, 2, 3, 6]],
  ["sac-002", "Sachets kraft compostables", "emballages", "unite", "reserve-seche", "Vente à emporter", null, [2000, 500, 800, 2000], [400, 100, 200, 500]],
  ["ent-001", "Produits d'entretien", "emballages", "unite", "reserve-seche", "Entretien", null, [40, 10, 20, 40], [8, 3, 4, 10]],
];

async function seedUsers() {
  for (const [uid, email, role] of USERS) {
    try {
      await getAuth().updateUser(uid, {email, password});
    } catch (error) {
      if ((error as {code?: string}).code !== "auth/user-not-found") throw error;
      await getAuth().createUser({uid, email, password});
    }
    await getAuth().setCustomUserClaims(uid, {role});
  }
}

async function seedFirestore() {
  const now = new Date();
  const batch = db.batch();

  for (const [kind, items] of Object.entries(REFERENTIALS)) {
    for (const [id, label] of Object.entries(items)) {
      batch.set(db.doc(`referentials/${kind}/items/${id}`), {label});
    }
  }

  for (const [id, type, label, siteId, productId] of SENSORS) {
    batch.set(db.doc(`sensors/${id}`), {type, label, siteId, productId});
  }

  for (const [id, name, category, unit, location, usage, season, ...levels] of PRODUCTS) {
    batch.set(db.doc(`products/${id}`), {
      reference: id.toUpperCase(), name, barcode: null, category, unit, location,
      usage, season, active: true, createdAt: now, updatedAt: now,
    });
    SITES.forEach((siteId, i) => {
      const [quantity, minStock, reorderPoint, defaultOrderQuantity] = levels[i];
      const stockId = `${siteId}_${id}`;
      const lotId = `seed-${stockId}`;
      batch.set(db.doc(`lots/${lotId}`), {
        siteId, productId: id, emplacementId: location, code: lotId, originId: lotId,
        parentLotId: null, supplierId: null, dlc: null, quantity, reserved: 0,
        status: quantity > 0 ? "actif" : "epuise",
      });
      batch.set(db.doc(`stock/${stockId}`), {
        siteId, productId: id, productName: name, category, unit, location, active: true,
        quantity, reserved: 0, onOrderQty: 0, available: quantity,
        minStock, reorderPoint, defaultOrderQuantity, updatedAt: now,
      });
      batch.set(db.doc(`movements/${lotId}`), {
        lotId, siteId, productId: id, type: "reception", quantity, delta: quantity, before: 0,
        after: quantity, comment: "Stock initial (données fictives)",
        source: "user", actorUid: "seed-manager", createdAt: now,
      });
    });
  }
  await batch.commit();
}

Promise.all([seedUsers(), seedFirestore()]).then(() => {
  console.log(`Seed terminé : ${PRODUCTS.length} produits, ${PRODUCTS.length * SITES.length} lots, ${PRODUCTS.length * SITES.length} stocks, ${USERS.length} comptes, ${SENSORS.length} capteurs`);
});

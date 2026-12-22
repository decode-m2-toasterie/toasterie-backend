// Nomme le premier administrateur : setUserRole en exige déjà un.
// Usage : npm run admin -- <projectId> <email>
// Sur un vrai projet, d'abord : gcloud auth application-default login
import {initializeApp} from "firebase-admin/app";
import {getAuth} from "firebase-admin/auth";

const [projectId, email] = process.argv.slice(2);
if (!projectId || !email) {
  throw new Error("Usage : npm run admin -- <projectId> <email>");
}

initializeApp({projectId});

getAuth().getUserByEmail(email).then(async (user) => {
  await getAuth().setCustomUserClaims(user.uid, {role: "admin"});
  console.log(`${email} est administrateur de ${projectId}. Se reconnecter pour l'appliquer.`);
});

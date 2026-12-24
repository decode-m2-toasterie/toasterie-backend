// Importé en premier : ne vaut que pour les fonctions définies ensuite.
import {initializeApp} from "firebase-admin/app";
import {setGlobalOptions} from "firebase-functions/v2";

setGlobalOptions({region: "europe-west9", maxInstances: 10});
initializeApp();

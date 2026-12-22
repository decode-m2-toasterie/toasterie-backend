// Chargé en premier par index.js : les options globales ne s'appliquent
// qu'aux fonctions définies après cet appel.
import {setGlobalOptions} from "firebase-functions/v2";

setGlobalOptions({region: "europe-west9", maxInstances: 10});

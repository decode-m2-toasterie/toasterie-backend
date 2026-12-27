import path from "node:path";
import express from "express";
import * as OpenApiValidator from "express-openapi-validator";
import {onRequest} from "firebase-functions/v2/https";
import {bearerAuth} from "./auth";
import {ApiError, errorHandler} from "./errors";
import {products} from "./products";
import {referentials} from "./referentials";
import {sensors} from "./sensors";
import {stock} from "./stock";

const BASE_PATH = "/api";
const ALLOWED_ORIGINS = [
  "http://localhost:3000",
  "https://ps-toasterie.web.app",
  "https://ps-toasterie.firebaseapp.com",
];

const app = express();
app.disable("x-powered-by");

app.use(OpenApiValidator.middleware({
  apiSpec: path.join(__dirname, "../../openapi.stock.yaml") /* depuis lib/api */,
  validateSecurity: {handlers: {bearerAuth}},
  validateResponses: true,
}));

const router = express.Router();
router.get("/me", (req, res) => {
  const {uid, email, role} = req.user!;
  res.json({id: uid, email, role});
});
app.use(BASE_PATH, router, products, referentials, stock, sensors);

// Dans le contrat, pas encore codé.
app.use((req, res, next) => next(new ApiError(501, "not_implemented")));
app.use(errorHandler);

export const api = onRequest({cors: ALLOWED_ORIGINS}, (req, res) => {
  // Cloud Functions retire « /api » du chemin, le contrat l'attend.
  req.url = BASE_PATH + req.url;
  req.originalUrl = req.url;
  app(req, res);
});

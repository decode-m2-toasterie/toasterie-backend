const path = require("node:path");
const express = require("express");
const OpenApiValidator = require("express-openapi-validator");
const {onRequest} = require("firebase-functions/v2/https");
const {getApps, initializeApp} = require("firebase-admin/app");
const {bearerAuth} = require("./auth");
const {ApiError, errorHandler} = require("./errors");

if (getApps().length === 0) {
  initializeApp();
}

const BASE_PATH = "/api"; // chemin du serveur déclaré dans openapi.yaml
const ALLOWED_ORIGINS = [
  "http://localhost:3000",
  "https://ps-toasterie.web.app",
  "https://ps-toasterie.firebaseapp.com",
];

const app = express();
app.disable("x-powered-by");

// Le contrat contrôle, dans cet ordre : route connue, jeton et rôle, données.
app.use(OpenApiValidator.middleware({
  apiSpec: path.join(__dirname, "../openapi.yaml"),
  validateSecurity: {handlers: {bearerAuth}},
  validateResponses: true,
}));

const router = express.Router();
router.get("/me", (req, res) => {
  const {uid, email, role} = req.user;
  res.json({id: uid, email, role});
});
app.use(BASE_PATH, router);

// Route décrite dans le contrat, mais pas encore codée.
app.use((req, res, next) => next(new ApiError(501, "not_implemented")));
app.use(errorHandler);

exports.api = onRequest({cors: ALLOWED_ORIGINS}, (req, res) => {
  // Cloud Functions retire « /api » du chemin, le contrat l'attend.
  req.url = BASE_PATH + req.url;
  req.originalUrl = req.url;
  app(req, res);
});

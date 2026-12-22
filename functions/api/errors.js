const logger = require("firebase-functions/logger");

class ApiError extends Error {
  constructor(status, code, message) {
    super(message ?? code);
    this.status = status;
    this.code = code;
    this.publicMessage = message;
  }
}

const DEFAULTS = {
  401: ["unauthenticated", "Connexion requise"],
  403: ["forbidden", "Action non autorisée pour ce rôle"],
  404: ["not_found", "Ressource introuvable"],
  405: ["method_not_allowed", "Méthode non autorisée"],
  409: ["conflict", "Conflit avec l'état actuel"],
  415: ["unsupported_media_type", "Format attendu : application/json"],
  422: ["invalid_request", "Données invalides"],
  501: ["not_implemented", "Route pas encore disponible"],
};

/** Toutes les erreurs sortent au format du contrat : {error: {code, message}}. */
function errorHandler(error, req, res, next) {
  if (res.headersSent) return next(error);

  // Le validateur renvoie 400 pour des données invalides, le contrat dit 422.
  const status = error.status === 400 ? 422 : error.status;
  if (!DEFAULTS[status]) {
    logger.error("Erreur interne", {method: req.method, path: req.path, cause: error.stack});
    return res.status(500).json({error: {code: "internal", message: "Erreur interne"}});
  }

  const [code, message] = DEFAULTS[status];
  const fields = status === 422 && Array.isArray(error.errors) ?
    ` : ${error.errors.map(({path, message}) => `${path} ${message}`).join(", ")}` : "";
  res.status(status).json({error: {
    code: error instanceof ApiError ? error.code : code,
    message: (error.publicMessage ?? message) + fields,
  }});
}

module.exports = {ApiError, errorHandler};

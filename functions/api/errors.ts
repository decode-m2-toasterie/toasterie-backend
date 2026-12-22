import * as logger from "firebase-functions/logger";
import type {ErrorRequestHandler} from "express";

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly publicMessage?: string;

  constructor(status: number, code: string, message?: string) {
    super(message ?? code);
    this.status = status;
    this.code = code;
    this.publicMessage = message;
  }
}

/** Traduit les refus de Firestore : document absent (5) ou déjà présent (6). */
export function firestoreError(error: {code?: number}): never {
  if (error.code === 5) throw new ApiError(404, "not_found");
  if (error.code === 6) throw new ApiError(409, "conflict");
  throw error;
}

const DEFAULTS: Record<number, [code: string, message: string]> = {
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
export const errorHandler: ErrorRequestHandler = (error, req, res, next) => {
  if (res.headersSent) {
    next(error);
    return;
  }

  // Le validateur renvoie 400 pour des données invalides, le contrat dit 422.
  const status = error.status === 400 ? 422 : error.status;
  if (!DEFAULTS[status]) {
    logger.error("Erreur interne", {method: req.method, path: req.path, cause: error.stack});
    res.status(500).json({error: {code: "internal", message: "Erreur interne"}});
    return;
  }

  const [code, message] = DEFAULTS[status];
  const fields = status === 422 && Array.isArray(error.errors) ?
    ` : ${error.errors.map((e: {path: string, message: string}) => `${e.path} ${e.message}`).join(", ")}` : "";
  res.status(status).json({error: {
    code: error instanceof ApiError ? error.code : code,
    message: (error.publicMessage ?? message) + fields,
  }});
};

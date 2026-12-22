const {getAuth} = require("firebase-admin/auth");
const logger = require("firebase-functions/logger");
const {ApiError} = require("./errors");

/**
 * Vérifie le jeton Firebase, puis le rôle exigé par `x-roles` dans openapi.yaml.
 * Une route sans `x-roles` est refusée à tout le monde.
 */
async function bearerAuth(req) {
  const token = req.get("Authorization")?.match(/^Bearer (\S+)$/i)?.[1];
  if (!token) throw new ApiError(401, "unauthenticated");

  let user;
  try {
    user = await getAuth().verifyIdToken(token);
  } catch (error) {
    logger.warn("Jeton refusé", {code: error.code});
    throw new ApiError(401, "unauthenticated");
  }

  const allowedRoles = req.openapi.schema["x-roles"] ?? [];
  if (!allowedRoles.includes(user.role)) throw new ApiError(403, "forbidden");

  req.user = user;
  return true;
}

module.exports = {bearerAuth};

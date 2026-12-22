import {getAuth, type DecodedIdToken} from "firebase-admin/auth";
import * as logger from "firebase-functions/logger";
import type {Request} from "express";
import type {OpenApiRequestMetadata} from "express-openapi-validator/dist/framework/types";
import {ApiError} from "./errors";

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: DecodedIdToken;
    }
  }
}

/**
 * Vérifie le jeton Firebase, puis le rôle exigé par `x-roles` dans openapi.yaml.
 * Une route sans `x-roles` est refusée à tout le monde.
 */
export async function bearerAuth(req: Request): Promise<boolean> {
  const token = req.get("Authorization")?.match(/^Bearer (\S+)$/i)?.[1];
  if (!token) throw new ApiError(401, "unauthenticated");

  let user;
  try {
    user = await getAuth().verifyIdToken(token);
  } catch (error) {
    logger.warn("Jeton refusé", {code: (error as {code?: string}).code});
    throw new ApiError(401, "unauthenticated");
  }

  const {schema} = (req as Request & {openapi: OpenApiRequestMetadata}).openapi;
  const allowedRoles: unknown[] = (schema as {"x-roles"?: string[]})["x-roles"] ?? [];
  if (!allowedRoles.includes(user.role)) throw new ApiError(403, "forbidden");

  req.user = user;
  return true;
}

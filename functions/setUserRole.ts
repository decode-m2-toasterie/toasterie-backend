import {onCall, HttpsError} from "firebase-functions/v2/https";
import {getAuth} from "firebase-admin/auth";
import {initializeApp, getApps} from "firebase-admin/app";
import * as logger from "firebase-functions/logger";
import {ROLES, isRole, assertAdmin} from "./roles";

if (getApps().length === 0) {
  initializeApp();
}

/**
 * Changes a user's role claim. Admin only.
 * New users have no role, so no access, until an admin gives them one.
 */
export const setUserRole = onCall(async (request) => {
  assertAdmin(request);

  const {uid, role} = request.data ?? {};

  if (typeof uid !== "string" || uid.length === 0) {
    throw new HttpsError("invalid-argument", "uid is required");
  }
  if (!isRole(role)) {
    throw new HttpsError(
        "invalid-argument",
        `role must be one of: ${ROLES.join(", ")}`,
    );
  }

  const claims = {role};
  await getAuth().setCustomUserClaims(uid, claims);
  logger.info("Custom claims updated", {uid, role, by: request.auth?.uid});

  return {uid, claims};
});

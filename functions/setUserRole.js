const {onCall, HttpsError} = require("firebase-functions/v2/https");
const {getAuth} = require("firebase-admin/auth");
const {initializeApp, getApps} = require("firebase-admin/app");
const logger = require("firebase-functions/logger");
const {ROLES, isRole, assertAdmin} = require("./roles");

if (getApps().length === 0) {
  initializeApp();
}

/**
 * Changes a user's role claim. Admin only.
 * New users already receive { role: "employee" } from onUserCreated.
 */
exports.setUserRole = onCall(async (request) => {
  try {
    assertAdmin(request);
  } catch (error) {
    throw new HttpsError(error.code || "permission-denied", error.message);
  }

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
  logger.info("Custom claims updated", {uid, role, by: request.auth.uid});

  return {uid, claims};
});

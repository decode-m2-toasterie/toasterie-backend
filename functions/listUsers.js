const {onCall, HttpsError} = require("firebase-functions/v2/https");
const {getAuth} = require("firebase-admin/auth");
const {initializeApp, getApps} = require("firebase-admin/app");
const {isRole, assertAdmin} = require("./roles");

if (getApps().length === 0) {
  initializeApp();
}

exports.listUsers = onCall(async (request) => {
  try {
    assertAdmin(request);
  } catch (error) {
    throw new HttpsError(error.code || "permission-denied", error.message);
  }

  const result = await getAuth().listUsers(1000);
  const users = result.users.map((user) => {
    const role = user.customClaims?.role;
    return {
      uid: user.uid,
      email: user.email ?? null,
      displayName: user.displayName ?? null,
      role: isRole(role) ? role : "employee",
      disabled: Boolean(user.disabled),
    };
  });

  users.sort((a, b) => {
    const left = (a.email || a.uid).toLowerCase();
    const right = (b.email || b.uid).toLowerCase();
    return left.localeCompare(right);
  });

  return {users};
});

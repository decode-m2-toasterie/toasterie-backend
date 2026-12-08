const ROLES = Object.freeze(["employee", "manager", "admin"]);

function isRole(value) {
  return ROLES.includes(value);
}

function getCallerRole(auth) {
  const role = auth?.token?.role;
  return isRole(role) ? role : null;
}

function assertAuthenticated(request) {
  if (!request.auth) {
    const error = new Error("Unauthenticated");
    error.code = "unauthenticated";
    throw error;
  }
}

function assertAdmin(request) {
  assertAuthenticated(request);
  if (getCallerRole(request.auth) !== "admin") {
    const error = new Error("Only admins can manage roles");
    error.code = "permission-denied";
    throw error;
  }
}

module.exports = {
  ROLES,
  isRole,
  getCallerRole,
  assertAuthenticated,
  assertAdmin,
};

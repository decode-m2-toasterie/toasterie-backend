const {beforeUserCreated} = require("firebase-functions/v2/identity");
const logger = require("firebase-functions/logger");

/**
 * Every new account starts as employee.
 * Only an admin can raise the role later via setUserRole.
 */
exports.onUserCreated = beforeUserCreated(() => {
  logger.info("Assigning default role employee to new user");
  return {
    customClaims: {role: "employee"},
  };
});

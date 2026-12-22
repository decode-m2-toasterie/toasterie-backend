import {beforeUserCreated} from "firebase-functions/v2/identity";
import * as logger from "firebase-functions/logger";

/**
 * Every new account starts as employee.
 * Only an admin can raise the role later via setUserRole.
 */
export const onUserCreated = beforeUserCreated(() => {
  logger.info("Assigning default role employee to new user");
  return {
    customClaims: {role: "employee"},
  };
});

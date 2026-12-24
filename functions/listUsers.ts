import {onCall} from "firebase-functions/v2/https";
import {getAuth} from "firebase-admin/auth";
import {isRole, assertAdmin} from "./roles";

export const listUsers = onCall(async (request) => {
  assertAdmin(request);

  const result = await getAuth().listUsers(1000);
  const users = result.users.map((user) => {
    const role = user.customClaims?.role;
    return {
      uid: user.uid,
      email: user.email ?? null,
      displayName: user.displayName ?? null,
      role: isRole(role) ? role : null,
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

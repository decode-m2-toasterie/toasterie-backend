import {onCall} from "firebase-functions/v2/https";
import {getAuth} from "firebase-admin/auth";
import {initializeApp, getApps} from "firebase-admin/app";
import {isRole, assertAdmin} from "./roles";

if (getApps().length === 0) {
  initializeApp();
}

export const listUsers = onCall(async (request) => {
  assertAdmin(request);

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

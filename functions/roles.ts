import {HttpsError, type CallableRequest} from "firebase-functions/v2/https";

export const ROLES = ["employee", "manager", "admin"] as const;
export type Role = typeof ROLES[number];

export function isRole(value: unknown): value is Role {
  return (ROLES as readonly unknown[]).includes(value);
}

type Auth = CallableRequest["auth"];

export function getCallerRole(auth: Auth): Role | null {
  const role = auth?.token?.role;
  return isRole(role) ? role : null;
}

export function assertAuthenticated(request: {auth?: Auth}) {
  if (!request.auth) {
    throw new HttpsError("unauthenticated", "Unauthenticated");
  }
}

export function assertAdmin(request: {auth?: Auth}) {
  assertAuthenticated(request);
  if (getCallerRole(request.auth) !== "admin") {
    throw new HttpsError("permission-denied", "Only admins can manage roles");
  }
}

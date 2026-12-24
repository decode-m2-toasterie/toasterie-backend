import {HttpsError, type CallableRequest} from "firebase-functions/v2/https";

export const ROLES = ["employee", "manager", "admin", "sensor"] as const;
export type Role = typeof ROLES[number];

export function isRole(value: unknown): value is Role {
  return (ROLES as readonly unknown[]).includes(value);
}

export function assertAdmin({auth}: {auth?: CallableRequest["auth"]}) {
  if (!auth) {
    throw new HttpsError("unauthenticated", "Unauthenticated");
  }
  if (auth.token.role !== "admin") {
    throw new HttpsError("permission-denied", "Only admins can manage roles");
  }
}

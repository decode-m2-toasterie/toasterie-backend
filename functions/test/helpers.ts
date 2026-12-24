const API = process.env.API_URL ?? "http://127.0.0.1:5001/demo-toasterie/europe-west9/api";
export const SIGN_IN = `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo`;
export const password = process.env.SEED_PASSWORD;

export async function signIn(email: string): Promise<string> {
  const res = await fetch(SIGN_IN, {
    method: "POST",
    headers: {"Content-Type": "application/json"},
    body: JSON.stringify({email, password, returnSecureToken: true}),
  });
  return (await res.json() as {idToken: string}).idToken;
}

interface CallOptions {
  token?: string;
  body?: object;
  headers?: Record<string, string>;
}

export async function call(method: string, path: string, {token, body, headers}: CallOptions = {}) {
  const res = await fetch(API + path, {
    method,
    headers: {
      ...(token ? {Authorization: `Bearer ${token}`} : {}),
      ...(body ? {"Content-Type": "application/json"} : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text(); // vide sur un 202
  // Les tests vérifient la forme de la réponse : pas de type imposé ici.
  return {status: res.status, headers: res.headers, body: (text ? JSON.parse(text) : undefined) as any}; // eslint-disable-line
}

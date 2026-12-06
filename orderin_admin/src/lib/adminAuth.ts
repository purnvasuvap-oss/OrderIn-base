/**
 * Admin sign-in and credential management through Firebase Auth and the
 * auth-functions callables.
 *
 * Off until the build sets VITE_ADMIN_AUTH=firebase (after auth-functions is
 * deployed and an admin user exists: scripts/migrations/set-admin-claim.js).
 * Until then the panel keeps its old passcode and plain-text credential view.
 */
import { signInWithEmailAndPassword, signOut, type Auth } from 'firebase/auth';
import { getFunctions, httpsCallable, httpsCallableFromURL } from 'firebase/functions';
import type { FirebaseApp } from 'firebase/app';
import type { AccessRole, RestaurantAccessCredential } from '../types';

const REGION = 'asia-south1';

export const adminFirebaseAuthEnabled = (): boolean =>
  String(import.meta.env.VITE_ADMIN_AUTH || '').trim().toLowerCase() === 'firebase';

async function call<T>(app: FirebaseApp, name: string, data: unknown): Promise<T> {
  const fns = getFunctions(app, REGION);
  const base = String(import.meta.env.VITE_AUTH_FUNCTIONS_BASE_URL || '').replace(/\/+$/, '');
  const fn = base ? httpsCallableFromURL(fns, `${base}/${name}`) : httpsCallable(fns, name);
  const result = await fn(data);
  return result.data as T;
}

export class NotAdminError extends Error {
  constructor() {
    super('This account is not an OrderIn admin.');
    this.name = 'NotAdminError';
  }
}

/** Signs in and checks the admin claim; signs back out if it is missing. */
export async function adminSignIn(auth: Auth, email: string, password: string): Promise<void> {
  const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
  const token = await cred.user.getIdTokenResult(true);
  if (token.claims.admin !== true) {
    await signOut(auth);
    throw new NotAdminError();
  }
}

export const adminSignOut = (auth: Auth): Promise<void> => signOut(auth);

interface ServerCredential {
  id: string;
  kind: 'login' | 'section';
  role: string;
  docId: string;
  username?: string;
  configured: boolean;
  managedElsewhere?: boolean;
}

/** The server never returns a secret; `secret` is always empty here. */
export async function listCredentials(app: FirebaseApp, restaurantId: string, roles: AccessRole[]): Promise<RestaurantAccessCredential[]> {
  const { credentials } = await call<{ credentials: ServerCredential[] }>(app, 'adminListCredentials', { rid: restaurantId });
  return credentials
    .filter((c) => !c.managedElsewhere && roles.includes(c.role as AccessRole))
    .map((c) => ({
      id: c.id,
      role: c.role as AccessRole,
      username: c.kind === 'login' ? c.username || c.docId : undefined,
      secret: '',
      configured: c.configured,
    }));
}

/** `login__mainLogin__owner` → `owner`. */
export const docIdFromCredentialId = (id?: string): string | undefined => {
  const m = id ? /^(?:login|section)__[A-Za-z0-9]+__(.+)$/.exec(id) : null;
  return m ? m[1] : undefined;
};

export async function setCredential(
  app: FirebaseApp,
  payload: { restaurantId: string; role: AccessRole; credentialId?: string; username?: string; secret: string },
): Promise<void> {
  await call(app, 'adminSetCredential', {
    rid: payload.restaurantId,
    role: payload.role,
    docId: docIdFromCredentialId(payload.credentialId),
    username: payload.username,
    secret: payload.secret,
  });
}

export async function deleteCredential(app: FirebaseApp, restaurantId: string, credentialId: string): Promise<void> {
  await call(app, 'adminDeleteCredential', { rid: restaurantId, id: credentialId });
}

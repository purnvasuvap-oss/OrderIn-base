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

/**
 * A plain username (no "@") signs in as <username>@admins.orderin.invalid,
 * a Firebase account made for that name (with the admin claim). Never emailed.
 */
export const ADMIN_USERNAME_DOMAIN = '@admins.orderin.invalid';
export const adminLoginEmail = (input: string): string => {
  const name = input.trim().toLowerCase();
  return name.includes('@') ? input.trim() : `${name}${ADMIN_USERNAME_DOMAIN}`;
};

/** Signs in and checks the admin claim; signs back out if it is missing. */
export async function adminSignIn(auth: Auth, email: string, password: string): Promise<void> {
  const cred = await signInWithEmailAndPassword(auth, adminLoginEmail(email), password);
  const token = await cred.user.getIdTokenResult(true);
  if (token.claims.admin !== true) {
    await signOut(auth);
    throw new NotAdminError();
  }
}

export const adminSignOut = (auth: Auth): Promise<void> => signOut(auth);

/**
 * Admin passcode checked by auth-functions (adminPasscodeCheck), with a
 * lockout after wrong tries (TODO C7). VITE_ADMIN_PASSCODE_CHECK=server
 * turns it on for passcode mode; the passcode then lives only in
 * auth-functions/.env (ADMIN_PASSCODE), so leave VITE_ADMIN_PASSCODE unset.
 */
export const adminPasscodeOnServer = (): boolean =>
  String(import.meta.env.VITE_ADMIN_PASSCODE_CHECK || '').trim().toLowerCase() === 'server';

/**
 * With Firebase admin sign-in, VITE_ADMIN_SCREEN_LOCK=on asks for the admin
 * passcode as well, checked on the server (TODO C7).
 */
export const adminScreenLockEnabled = (): boolean =>
  String(import.meta.env.VITE_ADMIN_SCREEN_LOCK || '').trim().toLowerCase() === 'on';

/** True when the server accepts the passcode. Throws while locked out. */
export async function checkAdminPasscode(app: FirebaseApp, input: { username?: string; passcode: string }): Promise<boolean> {
  const result = await call<{ ok?: boolean }>(app, 'adminPasscodeCheck', input);
  return result?.ok === true;
}

/** The message to show for a failed passcode check (lockout text comes from the server). */
export const passcodeErrorMessage = (err: unknown): string => {
  const e = err as { code?: string; message?: string } | null;
  if (e?.code === 'functions/resource-exhausted' && e.message) return e.message;
  return 'Could not check the passcode. Please try again.';
};

interface ServerCredential {
  id: string;
  kind: 'login' | 'section';
  role: string;
  docId: string;
  username?: string;
  configured: boolean;
  managedElsewhere?: boolean;
  /** Section passcodes saved since they are kept readable (admins only). */
  secret?: string;
  /** A section passcode stored only as a hash: it cannot be shown. */
  legacy?: boolean;
  updatedAt?: number | null;
}

/**
 * Login passwords never come back. Section passcodes come back readable for an
 * admin when they were saved since that was switched on; older ones are
 * flagged `legacy` (stored only as a hash).
 */
export async function listCredentials(app: FirebaseApp, restaurantId: string, roles: AccessRole[]): Promise<RestaurantAccessCredential[]> {
  const { credentials } = await call<{ credentials: ServerCredential[] }>(app, 'adminListCredentials', { rid: restaurantId });
  return credentials
    .filter((c) => !c.managedElsewhere && roles.includes(c.role as AccessRole))
    .map((c) => ({
      id: c.id,
      role: c.role as AccessRole,
      username: c.kind === 'login' ? c.username || c.docId : undefined,
      secret: c.kind === 'section' && typeof c.secret === 'string' ? c.secret : '',
      configured: c.configured,
      legacy: c.kind === 'section' ? Boolean(c.legacy) : undefined,
      updatedAt: c.updatedAt ?? null,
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

// ------------------------------------------- "Delete my data" (TODO F3) --
export interface DeletionRequest {
  id: string;
  phone: string;
  rid: string;
  reason: string;
  status: 'pending' | 'done';
  requestedAt: string;
  doneAt: string | null;
  result: { customerRecords: number; ordersAnonymised: number; serviceRequests: number; authAccount: boolean } | null;
}

export async function listDeletionRequests(app: FirebaseApp): Promise<DeletionRequest[]> {
  return (await call<{ requests: DeletionRequest[] }>(app, 'adminListDeletionRequests', {})).requests;
}

export async function processDeletion(app: FirebaseApp, requestId: string): Promise<DeletionRequest['result']> {
  return (await call<{ result: DeletionRequest['result'] }>(app, 'adminProcessDeletion', { requestId })).result;
}

import { describe, it, expect, vi, beforeEach } from 'vitest';

const calls: Array<{ name: string; data: unknown }> = [];
let reply: unknown = null;
vi.mock('firebase/functions', () => ({
  getFunctions: vi.fn(() => ({})),
  httpsCallable: vi.fn((_f: unknown, name: string) => async (data: unknown) => {
    calls.push({ name, data });
    return { data: reply };
  }),
  httpsCallableFromURL: vi.fn(),
}));
const signOut = vi.fn(async () => {});
let claims: Record<string, unknown> = {};
vi.mock('firebase/auth', () => ({
  signInWithEmailAndPassword: vi.fn(async () => ({ user: { getIdTokenResult: async () => ({ claims }) } })),
  signOut: (...a: unknown[]) => signOut(...(a as [])),
}));

import { signInWithEmailAndPassword } from 'firebase/auth';
import { adminSignIn, adminLoginEmail, NotAdminError, listCredentials, setCredential, docIdFromCredentialId, adminFirebaseAuthEnabled } from '../adminAuth';
import type { FirebaseApp } from 'firebase/app';
import type { Auth } from 'firebase/auth';

const app = {} as FirebaseApp;
const auth = {} as Auth;

describe('adminAuth', () => {
  beforeEach(() => {
    calls.length = 0;
    signOut.mockClear();
  });

  it('is off unless VITE_ADMIN_AUTH=firebase', () => {
    expect(adminFirebaseAuthEnabled()).toBe(false);
  });

  it('accepts an account with the admin claim', async () => {
    claims = { admin: true };
    await expect(adminSignIn(auth, ' a@b.co ', 'pw')).resolves.toBeUndefined();
    expect(signOut).not.toHaveBeenCalled();
  });

  it('signs in a plain username as its admin account; an email stays as typed', async () => {
    claims = { admin: true };
    await adminSignIn(auth, ' Admin ', 'pw');
    expect(signInWithEmailAndPassword).toHaveBeenLastCalledWith(auth, 'admin@admins.orderin.invalid', 'pw');
    expect(adminLoginEmail(' Owner@Example.com ')).toBe('Owner@Example.com');
  });

  it('signs out an account without the admin claim', async () => {
    claims = {};
    await expect(adminSignIn(auth, 'a@b.co', 'pw')).rejects.toBeInstanceOf(NotAdminError);
    expect(signOut).toHaveBeenCalled();
  });

  it('lists credentials without secrets and only for known roles', async () => {
    reply = {
      credentials: [
        { id: 'login__mainLogin__owner', kind: 'login', role: 'mainLogin', docId: 'owner', username: 'Owner', configured: true },
        { id: 'section__FinanceAccess__passcode', kind: 'section', role: 'FinanceAccess', docId: 'passcode', configured: true },
        { id: 'legacy__PayrollAccess__p', kind: 'section', role: 'PayrollAccess', docId: 'p', configured: true, managedElsewhere: true },
      ],
    };
    const list = await listCredentials(app, 'r1', ['mainLogin', 'FinanceAccess']);
    expect(calls[0]).toEqual({ name: 'adminListCredentials', data: { rid: 'r1' } });
    expect(list).toEqual([
      { id: 'login__mainLogin__owner', role: 'mainLogin', username: 'Owner', secret: '', configured: true, legacy: undefined, updatedAt: null },
      { id: 'section__FinanceAccess__passcode', role: 'FinanceAccess', username: undefined, secret: '', configured: true, legacy: false, updatedAt: null },
    ]);
  });

  it('passes readable section passcodes through, flags hash-only ones, and never a login password', async () => {
    reply = {
      credentials: [
        { id: 'login__mainLogin__owner', kind: 'login', role: 'mainLogin', docId: 'owner', username: 'Owner', configured: true, secret: 'should-not-show' },
        { id: 'section__menuAccess__passcode', kind: 'section', role: 'menuAccess', docId: 'passcode', configured: true, secret: '2468', legacy: false, updatedAt: 1765000000000 },
        { id: 'section__menuAccess__old', kind: 'section', role: 'menuAccess', docId: 'old', configured: true, legacy: true, updatedAt: null },
      ],
    };
    const list = await listCredentials(app, 'r1', ['mainLogin', 'menuAccess']);
    expect(list.map((c) => [c.id, c.secret, c.legacy, c.updatedAt])).toEqual([
      ['login__mainLogin__owner', '', undefined, null],
      ['section__menuAccess__passcode', '2468', false, 1765000000000],
      ['section__menuAccess__old', '', true, null],
    ]);
  });

  it('updates an existing credential by its doc id', async () => {
    reply = { id: 'x' };
    await setCredential(app, { restaurantId: 'r1', role: 'mainLogin', credentialId: 'login__mainLogin__owner', username: 'Owner', secret: 'new-pass' });
    expect(calls[0]).toEqual({ name: 'adminSetCredential', data: { rid: 'r1', role: 'mainLogin', docId: 'owner', username: 'Owner', secret: 'new-pass' } });
  });

  it('parses credential ids', () => {
    expect(docIdFromCredentialId('section__menuAccess__passcode')).toBe('passcode');
    expect(docIdFromCredentialId('owner')).toBeUndefined();
    expect(docIdFromCredentialId()).toBeUndefined();
  });
});

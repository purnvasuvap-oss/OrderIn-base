'use strict';

/**
 * When an account's password was last changed, in ms (TODO D1).
 *
 * dinerSetPassword stores this time in the account's claims right after it
 * sets the password. beforeSignIn compares it again at every password
 * sign-in, so a password changed any other way (for example unlinked and
 * linked again from a signed-in browser) no longer matches and is refused.
 *
 * The Admin SDK does not expose this field, so it is read from the Identity
 * Toolkit REST API (accounts:lookup) with the functions' own credentials.
 */
function createPasswordStamp({ projectId, getAccessToken, fetchFn = fetch, emulatorHost = process.env.FIREBASE_AUTH_EMULATOR_HOST }) {
  const base = emulatorHost
    ? `http://${emulatorHost}/identitytoolkit.googleapis.com/v1`
    : 'https://identitytoolkit.googleapis.com/v1';
  return async function passwordUpdatedAt(uid) {
    const token = emulatorHost ? 'owner' : await getAccessToken();
    const res = await fetchFn(`${base}/projects/${projectId}/accounts:lookup`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ localId: [uid] }),
    });
    if (!res.ok) throw new Error(`accounts:lookup failed (${res.status})`);
    const body = await res.json();
    const at = Number(body?.users?.[0]?.passwordUpdatedAt);
    return Number.isFinite(at) && at > 0 ? at : null;
  };
}

module.exports = { createPasswordStamp };

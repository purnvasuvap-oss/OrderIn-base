'use strict';

/**
 * Diner passwords are set only here (TODO D1), never from the browser.
 *
 * The caller must have signed in by phone OTP in the last 10 minutes, so
 * someone holding an old signed-in phone cannot set or change the owner's
 * password. The password is stored by Firebase Auth on the same account,
 * under the made-up email p<digits>@diners.orderin.invalid, and the account
 * gets dinerPasswordAt and dinerPasswordStamp claims (the stamp is the time
 * Firebase recorded for the password change). beforeSignIn (dinerGuard.js)
 * refuses password sign-ins without the claims, or when the password was
 * changed since, so a password set from the browser cannot be used.
 */
const { dinerEmailFor } = require('./dinerGuard');

const FRESH_OTP_SECONDS = 10 * 60;
const MIN_PASSWORD = 6;

function createDinerPasswordService({ authAdmin, AuthError, passwordUpdatedAt, now = () => Date.now(), logger = { warn() {} } }) {
  async function dinerSetPassword({ caller, password }) {
    const phone = typeof caller?.phone_number === 'string' ? caller.phone_number : '';
    if (!phone || !caller.uid) throw new AuthError('unauthenticated', 'Log in with an OTP first.');
    const nowSec = Math.floor(now() / 1000);
    const viaOtp = caller.firebase?.sign_in_provider === 'phone';
    if (!viaOtp || nowSec - Number(caller.auth_time || 0) > FRESH_OTP_SECONDS) {
      throw new AuthError('failed-precondition', 'For your safety, confirm your number with an OTP first.');
    }
    const pw = typeof password === 'string' ? password : '';
    if (pw.length < MIN_PASSWORD || pw.length > 128) {
      throw new AuthError('invalid-argument', `Use at least ${MIN_PASSWORD} characters.`);
    }

    const user = await authAdmin.getUser(caller.uid);
    if (user.phoneNumber !== phone) throw new AuthError('failed-precondition', 'Log in with an OTP first.');
    const email = dinerEmailFor(phone);

    // An account squatting on this number's password email (made before the
    // beforeCreate check existed) is not the diner's: it has no phone, or
    // another one. Remove it so the real diner can use the email.
    let other = null;
    try {
      other = await authAdmin.getUserByEmail(email);
    } catch (err) {
      if (err?.code !== 'auth/user-not-found') throw err;
    }
    if (other && other.uid !== caller.uid) {
      await authAdmin.deleteUser(other.uid);
      logger.warn('diner_email_squatter_removed', { uid: other.uid });
    }

    await authAdmin.updateUser(caller.uid, { email, password: pw });
    // The time Firebase recorded for this change. beforeSignIn requires it to
    // be unchanged, so a password replaced from the browser is refused.
    const stamp = await passwordUpdatedAt(caller.uid);
    await authAdmin.setCustomUserClaims(caller.uid, { ...(user.customClaims || {}), dinerPasswordAt: nowSec, dinerPasswordStamp: stamp });
    return { ok: true };
  }

  return { dinerSetPassword };
}

module.exports = { createDinerPasswordService, FRESH_OTP_SECONDS };

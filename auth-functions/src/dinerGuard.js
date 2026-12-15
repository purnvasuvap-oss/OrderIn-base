'use strict';

/**
 * Firebase Auth blocking checks for diners (TODO C5, C6).
 *
 * C5: caps phone (SMS) sign-ins per number and per IP. Each sign-in started
 * with a text message, so this bounds what one number or one address can
 * cost. It runs after the code is checked, so it cannot stop the text being
 * sent; the console limits in Docs/SECURITY_SETUP.md ("SMS abuse") do that.
 *
 * D1: and only if the password was set by dinerSetPassword (dinerPasswordAt
 * claim) and not changed since (dinerPasswordStamp, see passwordStamp.js).
 * C6: diners' password logins use a made-up email, p<phone digits>@diners.orderin.invalid,
 * linked to an account that signed in by phone first. Such an email is
 * refused when an account is created with it, and refused at sign-in unless
 * the account's verified phone number is the one in the email.
 *
 * Limits come from the functions' .env; 0 turns a limit off:
 *   PHONE_SIGNIN_PER_HOUR (15), PHONE_SIGNIN_PER_DAY (30),
 *   PHONE_SIGNIN_PER_IP_HOUR (200: a busy restaurant's Wi-Fi or a mobile carrier is one IP)
 * One number is shared by all seven diner apps, so 5 an hour locked people
 * (and testers) out of the sixth app they tried.
 *
 * Refusals use 'permission-denied'. A blocking function that answers 429
 * (resource-exhausted) reaches the browser as a bare 503 "Error code: 47",
 * which hid the reason; a 403 arrives as BLOCKING_FUNCTION_ERROR_RESPONSE
 * with the message, which the diner app shows.
 */
const crypto = require('crypto');
const { RateLimitError, limitFromEnv, waitText } = require('./rateLimit');

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

class BlockedError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

const phoneLimits = (env = process.env) => ({
  perHour: limitFromEnv(env, 'PHONE_SIGNIN_PER_HOUR', 15),
  perDay: limitFromEnv(env, 'PHONE_SIGNIN_PER_DAY', 30),
  perIpHour: limitFromEnv(env, 'PHONE_SIGNIN_PER_IP_HOUR', 200),
});

/** Which sign-in method this blocking event is for ('phone', 'password', ...). */
function signInMethod(context) {
  const fromType = String(context?.eventType || '').split(':').pop();
  return String(context?.credential?.signInMethod || context?.credential?.providerId
    || context?.additionalUserInfo?.providerId || fromType || '').toLowerCase();
}

/** Start of the refusal text; the diner app matches on it. */
const TOO_MANY = 'Too many sign-ins for this number.';
const logHash = (value) => crypto.createHash('sha256').update(String(value)).digest('hex').slice(0, 10);

const DINER_EMAIL_DOMAIN = '@diners.orderin.invalid';
const isDinerEmail = (email) => String(email || '').toLowerCase().endsWith(DINER_EMAIL_DOMAIN);
/** True when the made-up diner email belongs to this verified phone number. */
const dinerEmailMatchesPhone = (email, phoneNumber) => {
  const digits = String(phoneNumber || '').replace(/\D/g, '');
  return Boolean(digits) && String(email || '').toLowerCase() === `p${digits}${DINER_EMAIL_DOMAIN}`;
};
const NOT_LINKED = 'Log in with an OTP first, then set a password.';
/** The made-up email a diner's password is stored under. Never emailed. */
const dinerEmailFor = (phoneNumber) => `p${String(phoneNumber || '').replace(/\D/g, '')}${DINER_EMAIL_DOMAIN}`;

function createDinerGuard({ limiter, passwordUpdatedAt, limits = phoneLimits(), logger = { warn() {} } }) {
  /** C6: nobody creates a diner password account directly; it is only ever linked to a phone account. */
  async function beforeCreate(user) {
    if (isDinerEmail(user?.email) && !dinerEmailMatchesPhone(user.email, user.phoneNumber)) {
      logger.warn('diner_email_refused', { stage: 'create' });
      throw new BlockedError('permission-denied', NOT_LINKED);
    }
  }

  async function beforeSignIn(user, context) {
    // D1: the password must also have been set by dinerSetPassword (after a fresh OTP).
    if (isDinerEmail(user?.email) && signInMethod(context) !== 'phone'
      && (!dinerEmailMatchesPhone(user.email, user.phoneNumber) || !user.customClaims?.dinerPasswordAt)) {
      logger.warn('diner_email_refused', { stage: 'sign-in', uid: user.uid });
      throw new BlockedError('permission-denied', NOT_LINKED);
    }
    // D1: and not changed since, for example unlinked and linked again from
    // a signed-in browser.
    if (isDinerEmail(user?.email) && signInMethod(context) !== 'phone') {
      const stamp = user.customClaims?.dinerPasswordStamp;
      const current = await passwordUpdatedAt(user.uid);
      if (!stamp || current !== stamp) {
        logger.warn('diner_password_changed_outside', { uid: user.uid });
        throw new BlockedError('permission-denied', 'This password was not set here. Log in with an OTP and set it again.');
      }
    }
    if (signInMethod(context) !== 'phone') return;
    const phone = String(user?.phoneNumber || '');
    const ip = String(context?.ipAddress || 'unknown');
    try {
      await limiter.take([
        { key: `phone-signin|hour|${phone}`, limit: limits.perHour, windowMs: HOUR },
        { key: `phone-signin|day|${phone}`, limit: limits.perDay, windowMs: DAY },
        { key: `phone-signin|ip|${ip}`, limit: limits.perIpHour, windowMs: HOUR },
      ]);
    } catch (err) {
      if (!(err instanceof RateLimitError)) throw err;
      // Logs hold a short hash, never the phone number or IP.
      logger.warn('phone_signin_limited', { phone: logHash(phone), ip: logHash(ip), rule: err.key.split('|')[1] });
      throw new BlockedError('permission-denied', `${TOO_MANY} Try again in ${waitText(err.retryAfterMs)}.`);
    }
  }

  return { beforeCreate, beforeSignIn };
}

module.exports = { createDinerGuard, BlockedError, phoneLimits, logHash, TOO_MANY, signInMethod, dinerEmailMatchesPhone, dinerEmailFor };

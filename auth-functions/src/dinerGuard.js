'use strict';

/**
 * Firebase Auth blocking checks for diners (TODO C5, C6).
 *
 * C5: caps phone (SMS) sign-ins per number and per IP. Each sign-in started
 * with a text message, so this bounds what one number or one address can
 * cost. It runs after the code is checked, so it cannot stop the text being
 * sent; the console limits in Docs/SECURITY_SETUP.md ("SMS abuse") do that.
 *
 * Limits come from the functions' .env; 0 turns a limit off:
 *   PHONE_SIGNIN_PER_HOUR (5), PHONE_SIGNIN_PER_DAY (10),
 *   PHONE_SIGNIN_PER_IP_HOUR (20)
 */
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
  perHour: limitFromEnv(env, 'PHONE_SIGNIN_PER_HOUR', 5),
  perDay: limitFromEnv(env, 'PHONE_SIGNIN_PER_DAY', 10),
  perIpHour: limitFromEnv(env, 'PHONE_SIGNIN_PER_IP_HOUR', 20),
});

/** Which sign-in method this blocking event is for ('phone', 'password', ...). */
function signInMethod(context) {
  const fromType = String(context?.eventType || '').split(':').pop();
  return String(context?.credential?.signInMethod || context?.credential?.providerId
    || context?.additionalUserInfo?.providerId || fromType || '').toLowerCase();
}

function createDinerGuard({ limiter, limits = phoneLimits(), logger = { warn() {} } }) {
  async function beforeSignIn(user, context) {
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
      logger.warn('phone_signin_limited', { phone, ip, rule: err.key.split('|')[1] });
      throw new BlockedError('resource-exhausted', `Too many sign-ins for this number. Try again in ${waitText(err.retryAfterMs)}.`);
    }
  }

  return { beforeSignIn };
}

module.exports = { createDinerGuard, BlockedError, phoneLimits, signInMethod };

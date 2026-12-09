'use strict';

/**
 * The try/catch around every auth function, kept here so it can be tested
 * without deploying.
 *
 * A known refusal (AuthError / BlockedError) goes to the app as it is. Any
 * other error goes to the app as one generic "internal" message and is
 * logged with its real name, code, message and stack under keys that do
 * not clash with the log entry's own `message` (firebase-functions sets
 * `message` itself and would overwrite ours, which hid the real cause of
 * the staffSignIn 500s). The request data is never logged: it holds
 * passwords.
 */

const INTERNAL_TEXT = 'Something went wrong. Please try again.';
const BLOCKING_TEXT = 'Could not sign you in. Please try again.';

/** The parts of an error worth logging, never the request data. */
const errorFields = (name, err) => ({
  fn: name,
  errorName: err?.name,
  errorCode: err?.code ?? err?.errorInfo?.code,
  errorMessage: err?.message,
  errorStack: err?.stack,
});

/** onCall handler: (data, context) => result. */
function guardCallable(name, fn, { logger, HttpsError, AuthError, clientIp }) {
  return async (data, context) => {
    try {
      return await fn({ ...(data || {}), caller: context?.auth?.token || null, ip: clientIp(context?.rawRequest) });
    } catch (err) {
      if (err instanceof AuthError) throw new HttpsError(err.code, err.message);
      logger.error(`auth function failed: ${name}`, errorFields(name, err));
      throw new HttpsError('internal', INTERNAL_TEXT);
    }
  };
}

/** Auth blocking handler: (user, context) => result. */
function guardBlocking(name, fn, { logger, HttpsError, BlockedError }) {
  return async (user, context) => {
    try {
      return await fn(user, context);
    } catch (err) {
      if (err instanceof BlockedError) throw new HttpsError(err.code, err.message);
      logger.error(`auth blocking check failed: ${name}`, errorFields(name, err));
      throw new HttpsError('internal', BLOCKING_TEXT);
    }
  };
}

module.exports = { guardCallable, guardBlocking, errorFields, INTERNAL_TEXT, BLOCKING_TEXT };

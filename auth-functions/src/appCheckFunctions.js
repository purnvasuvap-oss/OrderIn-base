// GENERATED from shared/build/appCheckFunctions.js by scripts/sync-shared.js. Do not edit this copy.

'use strict';

/**
 * Source: shared/build/appCheckFunctions.js (synced into auth-functions/src and
 * order-functions/src). App Check on every callable (TODO C1): calls without
 * a valid App Check token from one of our apps are refused.
 *
 * On by default. Set APP_CHECK_ENFORCE=false in the functions' .env only
 * for a deploy that must go out before every app ships its App Check key
 * (VITE_APPCHECK_SITE_KEY); see Docs/SECURITY_SETUP.md for the order.
 */
const appCheckEnforced = (env = process.env) => String(env.APP_CHECK_ENFORCE ?? '').trim().toLowerCase() !== 'false';

/** runWith() options plus enforceAppCheck. */
const withAppCheck = (options, env = process.env) => ({ ...options, enforceAppCheck: appCheckEnforced(env) });

module.exports = { appCheckEnforced, withAppCheck };

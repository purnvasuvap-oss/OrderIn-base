'use strict';

/**
 * OrderIn sign-in functions: staff logins and section passcodes are checked
 * here, against hashes the browser can never read.
 *
 * ⚠️ NOT DEPLOYED. BILLING_GUARD.md only allows Razorpay functions; this
 * codebase needs the same explicit OK as aggregator-functions. It is not
 * referenced by any firebase.json, so a `firebase deploy` from an app folder
 * cannot ship it by accident. Rollout order: see README.md.
 *
 * Cost bounds: callables only (no schedules, no triggers), 10 instances max.
 */

const functions = require('firebase-functions/v1');
const admin = require('firebase-admin');
const { createAuthService, AuthError } = require('./src/service');
const { withAppCheck } = require('./src/appCheckFunctions');
const { clientIp } = require('./src/clientIp');
const { createRateLimiter } = require('./src/rateLimit');
const { createDinerGuard, BlockedError } = require('./src/dinerGuard');
const { createDinerPasswordService } = require('./src/dinerPassword');
const { createPasswordStamp } = require('./src/passwordStamp');
const { createDataDeletionService } = require('./src/dataDeletion');

if (!admin.apps.length) admin.initializeApp();

const REGION = 'asia-south1'; // same as Firestore

const service = createAuthService({
  db: admin.firestore(),
  FieldValue: admin.firestore.FieldValue,
  mintToken: (uid, claims) => admin.auth().createCustomToken(uid, claims),
  logger: functions.logger,
});

/** Wraps a service method as a callable, turning AuthError into HttpsError. */
const callable = (fn) => functions
  .region(REGION)
  .runWith(withAppCheck({ maxInstances: 10, timeoutSeconds: 30, memory: '256MB' }))
  .https.onCall(async (data, context) => {
    try {
      return await fn({ ...(data || {}), caller: context.auth?.token || null, ip: clientIp(context.rawRequest) });
    } catch (err) {
      if (err instanceof AuthError) throw new functions.https.HttpsError(err.code, err.message);
      functions.logger.error('auth function failed', { message: err?.message });
      throw new functions.https.HttpsError('internal', 'Something went wrong. Please try again.');
    }
  });

// Never let a client pass its own caller claims.
const strip = ({ caller, ip, ...rest }) => rest;

exports.staffSignIn = callable((d) => service.staffSignIn({ ...strip(d), ip: d.ip }));
exports.unlockSection = callable((d) => service.unlockSection({ ...strip(d), caller: d.caller, ip: d.ip }));
// Admin panel passcode, checked here with a lockout (TODO C7). Grants no access by itself.
exports.adminPasscodeCheck = callable((d) => service.adminPasscodeCheck({ ...strip(d), caller: d.caller, ip: d.ip }));
// Diner password, only right after a fresh OTP (TODO D1).
const passwordUpdatedAt = createPasswordStamp({
  projectId: process.env.GCLOUD_PROJECT || JSON.parse(process.env.FIREBASE_CONFIG || '{}').projectId,
  getAccessToken: async () => (await admin.app().options.credential.getAccessToken()).access_token,
});
const dinerPasswords = createDinerPasswordService({ authAdmin: admin.auth(), AuthError, passwordUpdatedAt, logger: functions.logger });
exports.dinerSetPassword = callable((d) => dinerPasswords.dinerSetPassword({ ...strip(d), caller: d.caller }));
// "Delete my data": the diner asks, an admin carries it out (TODO F3).
const dataDeletion = createDataDeletionService({ db: admin.firestore(), authAdmin: admin.auth(), AuthError, logger: functions.logger });
exports.requestDataDeletion = callable((d) => dataDeletion.requestDataDeletion({ ...strip(d), caller: d.caller }));
exports.adminListDeletionRequests = callable((d) => dataDeletion.adminListDeletionRequests({ ...strip(d), caller: d.caller }));
exports.adminProcessDeletion = callable((d) => dataDeletion.adminProcessDeletion({ ...strip(d), caller: d.caller }));
exports.staffSetLoginPassword = callable((d) => service.setLoginPassword({ ...strip(d), caller: d.caller }));
exports.staffSyncEmployeeLogin = callable((d) => service.syncEmployeeLogin({ ...strip(d), caller: d.caller }));
exports.staffRemoveEmployeeLogin = callable((d) => service.removeEmployeeLogin({ ...strip(d), caller: d.caller }));
exports.adminListCredentials = callable((d) => service.adminListCredentials({ ...strip(d), caller: d.caller }));
exports.adminSetCredential = callable((d) => service.adminSetCredential({ ...strip(d), caller: d.caller }));
exports.adminDeleteCredential = callable((d) => service.adminDeleteCredential({ ...strip(d), caller: d.caller }));

// -------------------------------------------- Auth blocking (TODO C5, C6) --
// Runs inside Firebase Auth before a sign-in completes. Needs Identity
// Platform (Docs/SECURITY_SETUP.md, "SMS abuse"). An error here refuses
// the sign-in, so keep it fast and simple.
const dinerGuard = createDinerGuard({
  limiter: createRateLimiter({ db: admin.firestore() }),
  passwordUpdatedAt,
  logger: functions.logger,
});
const blocking = (fn) => async (user, context) => {
  try {
    return await fn(user, context);
  } catch (err) {
    if (err instanceof BlockedError) throw new functions.auth.HttpsError(err.code, err.message);
    functions.logger.error('auth blocking check failed', { message: err?.message });
    throw new functions.auth.HttpsError('internal', 'Could not sign you in. Please try again.');
  }
};

exports.beforeSignIn = functions
  .region(REGION)
  .runWith({ maxInstances: 10, timeoutSeconds: 7, memory: '256MB' })
  .auth.user()
  .beforeSignIn(blocking(dinerGuard.beforeSignIn));

exports.beforeCreate = functions
  .region(REGION)
  .runWith({ maxInstances: 10, timeoutSeconds: 7, memory: '256MB' })
  .auth.user()
  .beforeCreate(blocking(dinerGuard.beforeCreate));

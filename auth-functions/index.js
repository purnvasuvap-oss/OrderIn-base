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
const { createPasscodeSeal } = require('./src/passcodeSeal');
const { withAppCheck } = require('./src/appCheckFunctions');
const { clientIp } = require('./src/clientIp');
const { createRateLimiter } = require('./src/rateLimit');
const { createDinerGuard, BlockedError } = require('./src/dinerGuard');
const { createDinerPasswordService } = require('./src/dinerPassword');
const { createPasswordStamp } = require('./src/passwordStamp');
const { createDataDeletionService } = require('./src/dataDeletion');
const { guardCallable, guardBlocking } = require('./src/callableGuard');

if (!admin.apps.length) admin.initializeApp();

const REGION = 'asia-south1'; // same as Firestore

const service = createAuthService({
  db: admin.firestore(),
  FieldValue: admin.firestore.FieldValue,
  // Section passcodes readable again in the admin panel (key only in the functions env).
  passcodeSeal: createPasscodeSeal(process.env.PASSCODE_SEAL_KEY),
  mintToken: (uid, claims) => admin.auth().createCustomToken(uid, claims),
  logger: functions.logger,
});

/**
 * Wraps a service method as a callable, turning AuthError into HttpsError.
 * Other errors are logged with their real code and message (src/callableGuard.js).
 */
const callable = (name, fn) => functions
  .region(REGION)
  .runWith(withAppCheck({ maxInstances: 10, timeoutSeconds: 30, memory: '256MB' }))
  .https.onCall(guardCallable(name, fn, { logger: functions.logger, HttpsError: functions.https.HttpsError, AuthError, clientIp }));

// Never let a client pass its own caller claims.
const strip = ({ caller, ip, ...rest }) => rest;

exports.staffSignIn = callable('staffSignIn', (d) => service.staffSignIn({ ...strip(d), ip: d.ip }));
exports.unlockSection = callable('unlockSection', (d) => service.unlockSection({ ...strip(d), caller: d.caller, ip: d.ip }));
// Admin panel passcode, checked here with a lockout (TODO C7). Grants no access by itself.
exports.adminPasscodeCheck = callable('adminPasscodeCheck', (d) => service.adminPasscodeCheck({ ...strip(d), caller: d.caller, ip: d.ip }));
// Diner password, only right after a fresh OTP (TODO D1).
const passwordUpdatedAt = createPasswordStamp({
  projectId: process.env.GCLOUD_PROJECT || JSON.parse(process.env.FIREBASE_CONFIG || '{}').projectId,
  getAccessToken: async () => (await admin.app().options.credential.getAccessToken()).access_token,
});
const dinerPasswords = createDinerPasswordService({ authAdmin: admin.auth(), AuthError, passwordUpdatedAt, logger: functions.logger });
exports.dinerSetPassword = callable('dinerSetPassword', (d) => dinerPasswords.dinerSetPassword({ ...strip(d), caller: d.caller }));
// "Delete my data": the diner asks, an admin carries it out (TODO F3).
const dataDeletion = createDataDeletionService({ db: admin.firestore(), authAdmin: admin.auth(), AuthError, logger: functions.logger });
exports.requestDataDeletion = callable('requestDataDeletion', (d) => dataDeletion.requestDataDeletion({ ...strip(d), caller: d.caller }));
exports.adminListDeletionRequests = callable('adminListDeletionRequests', (d) => dataDeletion.adminListDeletionRequests({ ...strip(d), caller: d.caller }));
exports.adminProcessDeletion = callable('adminProcessDeletion', (d) => dataDeletion.adminProcessDeletion({ ...strip(d), caller: d.caller }));
exports.staffSetLoginPassword = callable('staffSetLoginPassword', (d) => service.setLoginPassword({ ...strip(d), caller: d.caller }));
exports.staffSyncEmployeeLogin = callable('staffSyncEmployeeLogin', (d) => service.syncEmployeeLogin({ ...strip(d), caller: d.caller }));
exports.staffRemoveEmployeeLogin = callable('staffRemoveEmployeeLogin', (d) => service.removeEmployeeLogin({ ...strip(d), caller: d.caller }));
exports.adminListCredentials = callable('adminListCredentials', (d) => service.adminListCredentials({ ...strip(d), caller: d.caller }));
exports.adminSetCredential = callable('adminSetCredential', (d) => service.adminSetCredential({ ...strip(d), caller: d.caller }));
exports.adminDeleteCredential = callable('adminDeleteCredential', (d) => service.adminDeleteCredential({ ...strip(d), caller: d.caller }));

// -------------------------------------------- Auth blocking (TODO C5, C6) --
// Runs inside Firebase Auth before a sign-in completes. Needs Identity
// Platform (Docs/SECURITY_SETUP.md, "SMS abuse"). An error here refuses
// the sign-in, so keep it fast and simple.
const dinerGuard = createDinerGuard({
  limiter: createRateLimiter({ db: admin.firestore() }),
  passwordUpdatedAt,
  logger: functions.logger,
});
const blocking = (name, fn) => guardBlocking(name, fn, { logger: functions.logger, HttpsError: functions.auth.HttpsError, BlockedError });

exports.beforeSignIn = functions
  .region(REGION)
  .runWith({ maxInstances: 10, timeoutSeconds: 7, memory: '256MB' })
  .auth.user()
  .beforeSignIn(blocking('beforeSignIn', dinerGuard.beforeSignIn));

exports.beforeCreate = functions
  .region(REGION)
  .runWith({ maxInstances: 10, timeoutSeconds: 7, memory: '256MB' })
  .auth.user()
  .beforeCreate(blocking('beforeCreate', dinerGuard.beforeCreate));

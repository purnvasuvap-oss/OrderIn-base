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

const functions = require('firebase-functions');
const admin = require('firebase-admin');
const { createAuthService, AuthError } = require('./src/service');
const { withAppCheck } = require('./src/appCheckFunctions');

if (!admin.apps.length) admin.initializeApp();

const REGION = 'asia-south1'; // same as Firestore

const service = createAuthService({
  db: admin.firestore(),
  FieldValue: admin.firestore.FieldValue,
  mintToken: (uid, claims) => admin.auth().createCustomToken(uid, claims),
});

const clientIp = (context) => {
  const fwd = context.rawRequest?.headers?.['x-forwarded-for'];
  return String(fwd || context.rawRequest?.ip || 'unknown').split(',')[0].trim();
};

/** Wraps a service method as a callable, turning AuthError into HttpsError. */
const callable = (fn) => functions
  .region(REGION)
  .runWith(withAppCheck({ maxInstances: 10, timeoutSeconds: 30, memory: '256MB' }))
  .https.onCall(async (data, context) => {
    try {
      return await fn({ ...(data || {}), caller: context.auth?.token || null, ip: clientIp(context) });
    } catch (err) {
      if (err instanceof AuthError) throw new functions.https.HttpsError(err.code, err.message);
      functions.logger.error('auth function failed', { message: err?.message });
      throw new functions.https.HttpsError('internal', 'Something went wrong. Please try again.');
    }
  });

// Never let a client pass its own caller claims.
const strip = ({ caller, ip, ...rest }) => rest;

exports.staffSignIn = callable((d) => service.staffSignIn({ ...strip(d), ip: d.ip }));
exports.unlockSection = callable((d) => service.unlockSection({ ...strip(d), ip: d.ip }));
exports.staffSetLoginPassword = callable((d) => service.setLoginPassword({ ...strip(d), caller: d.caller }));
exports.staffSyncEmployeeLogin = callable((d) => service.syncEmployeeLogin({ ...strip(d), caller: d.caller }));
exports.staffRemoveEmployeeLogin = callable((d) => service.removeEmployeeLogin({ ...strip(d), caller: d.caller }));
exports.adminListCredentials = callable((d) => service.adminListCredentials({ ...strip(d), caller: d.caller }));
exports.adminSetCredential = callable((d) => service.adminSetCredential({ ...strip(d), caller: d.caller }));
exports.adminDeleteCredential = callable((d) => service.adminDeleteCredential({ ...strip(d), caller: d.caller }));

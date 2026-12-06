#!/usr/bin/env node
/**
 * Gives (or removes) OrderIn admin rights for one Firebase Auth user.
 * The admin panel signs in with email + password and only works for users
 * with the `admin` claim; the admin credential functions and Firestore rules
 * check the same claim.
 *
 * Usage (from this folder):
 *   npm install
 *   gcloud auth application-default login
 *   node set-admin-claim.js <email>            # grant
 *   node set-admin-claim.js <email> --revoke   # remove
 * Options: --project <id> (default orderin-7f8bc).
 *
 * Create the user first: Firebase console → Authentication → Users → Add user.
 * The user must sign out and in again for the change to apply.
 */
'use strict';

const admin = require('firebase-admin');

const args = process.argv.slice(2);
const email = args.find((a) => !a.startsWith('--') && args[args.indexOf(a) - 1] !== '--project');
const REVOKE = args.includes('--revoke');
const i = args.indexOf('--project');
const PROJECT = i >= 0 && args[i + 1] ? args[i + 1] : 'orderin-7f8bc';

async function main() {
  if (!email) throw new Error('Usage: node set-admin-claim.js <email> [--revoke]');
  admin.initializeApp({ projectId: PROJECT });
  const user = await admin.auth().getUserByEmail(email);
  const claims = { ...(user.customClaims || {}) };
  if (REVOKE) delete claims.admin;
  else claims.admin = true;
  await admin.auth().setCustomUserClaims(user.uid, claims);
  console.log(`${REVOKE ? 'Removed admin from' : 'Made admin:'} ${email} (uid ${user.uid})`);
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});

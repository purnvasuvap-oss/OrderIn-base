#!/usr/bin/env node
/**
 * Moves every restaurant's staff passwords and section passcodes out of
 * Restaurant/{id}/accessControl/roles/* (plain text) into
 * Restaurant/{id}/secureCredentials/* (scrypt hashes, server-only), and
 * deletes the plain-text field. Uses the same code as the staffSignIn
 * function, which also does this on first use.
 *
 * Run it AFTER auth-functions is deployed and every staff app runs with
 * VITE_STAFF_AUTH=server: apps still on the old browser check can no longer
 * log in once the plain text is gone. Green's PayrollAccess is left as is.
 *
 * Usage (from this folder):
 *   npm install
 *   gcloud auth application-default login
 *   node migrate-credentials.js            # dry run: counts only, prints no secrets
 *   node migrate-credentials.js --apply    # writes
 * Options: --project <id> (default orderin-7f8bc), --restaurant <id> (one only).
 */
'use strict';

const admin = require('firebase-admin');
const { createAuthService, LOGIN_ROLES, UNMIGRATED_SECTIONS } = require('../../auth-functions/src/service');

const args = process.argv.slice(2);
const APPLY = args.includes('--apply');
const opt = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const PROJECT = opt('--project', 'orderin-7f8bc');
const ONLY = opt('--restaurant', null);

async function main() {
  admin.initializeApp({ projectId: PROJECT });
  const db = admin.firestore();
  const service = createAuthService({
    db,
    FieldValue: admin.firestore.FieldValue,
    mintToken: async () => { throw new Error('not used'); },
  });

  const restaurants = ONLY ? [db.collection('Restaurant').doc(ONLY)] : await db.collection('Restaurant').listDocuments();
  let total = 0;
  for (const rest of restaurants) {
    const cols = await rest.collection('accessControl').doc('roles').listCollections();
    for (const col of cols) {
      const field = LOGIN_ROLES.includes(col.id) ? 'password' : 'passcodeHash';
      const snap = await col.get();
      const plain = snap.docs.filter((d) => typeof d.data()?.[field] === 'string' && d.data()[field] !== '').length;
      if (!plain) continue;
      if (UNMIGRATED_SECTIONS.includes(col.id)) {
        console.log(`${rest.id}/${col.id}: ${plain} left in place (checked by the server only)`);
        continue;
      }
      total += plain;
      if (APPLY) {
        const moved = await service.migrateCollection(rest.id, col.id);
        console.log(`${rest.id}/${col.id}: moved ${moved}`);
      } else {
        console.log(`${rest.id}/${col.id}: ${plain} to move`);
      }
    }
  }
  console.log(APPLY ? `Done: ${total} credentials hashed.` : `Dry run: ${total} credentials would be hashed. Re-run with --apply.`);
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});

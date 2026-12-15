#!/usr/bin/env node
/**
 * Copies each restaurant's Razorpay Route linked account out of the code
 * (the old ROUTE_LINKED_ACCOUNTS in the staff apps' functions, removed in
 * TODO A7) into
 * Restaurant/{id}/private/payments.routeAccountId, which only the server
 * reads (order-functions createPaymentOrder). After this, the account can be
 * changed from the admin panel (Restaurant details → Online payout account)
 * without a code change.
 *
 * Only the restaurants that have their OWN linked account today are listed.
 * orderin_restaurant_6 and orderin_restaurant_7 are left empty on purpose
 * (owner decision, TODO A4): they must not be paid into restaurant 2's
 * account. Until an admin sets theirs, online payment there is refused with
 * a clear message and diners pay at the counter.
 *
 * Never overwrites an account that is already set (use --force to replace).
 * Safe to run more than once.
 *
 * Usage (from this folder):
 *   npm install
 *   gcloud auth application-default login
 *   node set-route-accounts.js            # dry run: shows what would change
 *   node set-route-accounts.js --apply    # writes
 * Options: --project <id> (default orderin-7f8bc), --force.
 */
'use strict';

const admin = require('firebase-admin');

const args = process.argv.slice(2);
const APPLY = args.includes('--apply');
const FORCE = args.includes('--force');
const opt = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const PROJECT = opt('--project', 'orderin-7f8bc');

// From the old ROUTE_LINKED_ACCOUNTS (Orderin-Black-Theme functions, before TODO A7).
const ACCOUNTS = {
  orderin_restaurant_1: { routeAccountId: 'acc_SjLjWf24odYA9k', name: 'OrderIn-0' },
  orderin_restaurant_2: { routeAccountId: 'acc_SjLoWPi1B6Ybxr', name: 'OrderIn-1' },
};

async function main() {
  admin.initializeApp({ projectId: PROJECT });
  const db = admin.firestore();
  let written = 0;
  for (const [rid, account] of Object.entries(ACCOUNTS)) {
    const ref = db.collection('Restaurant').doc(rid).collection('private').doc('payments');
    const current = (await ref.get()).data() || {};
    if (current.routeAccountId && !FORCE) {
      const same = current.routeAccountId === account.routeAccountId;
      console.log(`${rid}: already set${same ? '' : ' to a different account'}; skipped${same ? '' : ' (use --force to replace)'}`);
      continue;
    }
    console.log(`${rid}: ${account.name} (${account.routeAccountId.slice(0, 8)}…)${APPLY ? ' -> written' : ''}`);
    if (!APPLY) continue;
    await ref.set({ ...account, updatedAt: new Date().toISOString(), updatedBy: 'set-route-accounts.js' }, { merge: true });
    written += 1;
  }
  console.log('orderin_restaurant_6, orderin_restaurant_7: left empty (set them in the admin panel when they have their own account).');
  console.log(APPLY ? `Done: ${written} restaurant(s) written.` : 'Dry run. Re-run with --apply to write.');
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});

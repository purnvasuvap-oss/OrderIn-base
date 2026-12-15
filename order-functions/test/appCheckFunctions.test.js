// GENERATED from shared/build/appCheckFunctions.test.js by scripts/sync-shared.js. Do not edit this copy.

'use strict';
// Source: shared/build/appCheckFunctions.test.js (synced next to appCheckFunctions.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const { appCheckEnforced, withAppCheck } = require('../src/appCheckFunctions');

test('App Check is enforced unless APP_CHECK_ENFORCE=false (TODO C1)', () => {
  assert.equal(appCheckEnforced({}), true);
  assert.equal(appCheckEnforced({ APP_CHECK_ENFORCE: 'true' }), true);
  assert.equal(appCheckEnforced({ APP_CHECK_ENFORCE: ' FALSE ' }), false);
  assert.deepEqual(withAppCheck({ maxInstances: 10 }, {}), { maxInstances: 10, enforceAppCheck: true });
});

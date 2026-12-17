'use strict';
/**
 * Runs against the Firestore emulator (skipped without FIRESTORE_EMULATOR_HOST):
 *   firebase emulators:exec --only firestore --project demo-orderin "npm test"
 */
const test = require('node:test');
const assert = require('node:assert/strict');

const HOST = process.env.FIRESTORE_EMULATOR_HOST;
const skip = !HOST && 'set FIRESTORE_EMULATOR_HOST to run';

let admin; let db; let service; let clock; let minted; const logged = [];
const RID = `test_rest_${process.pid}`;
const OTHER = `${RID}_other`;
const ADMIN = { admin: true };

test.before(async () => {
  if (skip) return;
  admin = require('firebase-admin');
  // Its own emulator project: node --test runs the test files at the same time, and
  // each file's after() clears the whole authAttempts collection. Sharing one
  // project let one file wipe the other's lockout counters mid-test (CI failure).
  if (!admin.apps.length) admin.initializeApp({ projectId: 'demo-orderin-auth-service' });
  db = admin.firestore();
  const { createAuthService } = require('../src/service');
  clock = Date.parse('2026-12-06T12:00:00Z');
  minted = [];
  service = createAuthService({
    db,
    FieldValue: admin.firestore.FieldValue,
    mintToken: async (uid, claims) => { minted.push({ uid, claims }); return `token:${uid}`; },
    now: () => clock,
    logger: { warn: (msg, data) => logged.push({ msg, data }) },
  });
  const roles = (rid) => db.collection('Restaurant').doc(rid).collection('accessControl').doc('roles');
  await db.collection('Restaurant').doc(RID).set({ name: 'Test', status: 'Active' });
  await db.collection('Restaurant').doc(OTHER).set({ name: 'Other', status: 'Off' });
  await roles(RID).collection('mainLogin').doc('owner').set({ password: 'secret1' });
  await roles(RID).collection('managerLogin').doc('E7').set({ username: 'Asha', password: 'E7', passwordManuallySet: false });
  await roles(RID).collection('FinanceAccess').doc('passcode').set({ passcodeHash: '4321' });
  await roles(RID).collection('PayrollAccess').doc('passcode').set({ passcodeHash: '9999' });
  await roles(OTHER).collection('mainLogin').doc('owner').set({ password: 'secret1' });
});

test.after(async () => {
  if (skip) return;
  await Promise.all([RID, OTHER].map((r) => db.recursiveDelete(db.collection('Restaurant').doc(r))));
  await db.recursiveDelete(db.collection('authAttempts'));
});

const legacy = (rid, name, id) => db.collection('Restaurant').doc(rid).collection('accessControl').doc('roles').collection(name).doc(id);
const secure = (rid, id) => db.collection('Restaurant').doc(rid).collection('secureCredentials').doc(id);
const rejects = (p, code) => assert.rejects(p, (e) => e.code === code);

test('main login: right password signs in and plaintext is gone', { skip }, async () => {
  const r = await service.staffSignIn({ rid: RID, username: 'owner', password: 'secret1', ip: 'a' });
  assert.equal(r.token, `token:staff_${RID}_mainLogin_owner`);
  assert.deepEqual(minted.at(-1).claims, { rid: RID, staff: true, role: 'mainLogin', docId: 'owner' });
  const old = (await legacy(RID, 'mainLogin', 'owner').get()).data();
  assert.equal(old.password, undefined);
  assert.equal(old.migratedToSecure, true);
  const s = (await secure(RID, 'login__mainLogin__owner').get()).data();
  assert.match(s.hash, /^scrypt\$/);
  assert.ok(!JSON.stringify(s).includes('secret1'));
});

test('main login: wrong password, wrong role, other restaurant', { skip }, async () => {
  await rejects(service.staffSignIn({ rid: RID, username: 'owner', password: 'nope', ip: 'b' }), 'unauthenticated');
  // Manager login is not accepted where only mainLogin is asked for.
  await rejects(service.staffSignIn({ rid: RID, username: 'asha', password: 'E7', ip: 'b' }), 'unauthenticated');
  await rejects(service.staffSignIn({ rid: OTHER, username: 'owner', password: 'secret1', ip: 'b' }), 'failed-precondition');
  await rejects(service.staffSignIn({ rid: 'missing_rest', username: 'owner', password: 'secret1', ip: 'b' }), 'not-found');
});

test('POS-style login by username field across roles (case-insensitive)', { skip }, async () => {
  const r = await service.staffSignIn({ rid: RID, username: ' ASHA ', password: 'E7', roles: ['mainLogin', 'managerLogin'], ip: 'c' });
  assert.equal(r.role, 'managerLogin');
  assert.equal(r.docId, 'E7');
  assert.equal(r.username, 'Asha');
});

test('lockout is per IP and username, and gets longer each time (TODO C2)', { skip }, async () => {
  clock += 16 * 60 * 1000; // start a fresh window
  const fail = () => rejects(service.staffSignIn({ rid: RID, username: 'owner', password: 'bad', ip: 'attacker' }), 'unauthenticated');
  const locked = (ip, wait) => assert.rejects(
    service.staffSignIn({ rid: RID, username: 'owner', password: 'secret1', ip }),
    (e) => e.code === 'resource-exhausted' && e.message.includes(wait),
  );
  for (let i = 0; i < 5; i += 1) await fail();
  await locked('attacker', '15 minutes');
  // The real owner, from another address, is not locked out.
  assert.equal((await service.staffSignIn({ rid: RID, username: 'owner', password: 'secret1', ip: 'office' })).role, 'mainLogin');

  clock += 16 * 60 * 1000;
  for (let i = 0; i < 5; i += 1) await fail();
  await locked('attacker', '1 hour');

  clock += 61 * 60 * 1000;
  for (let i = 0; i < 5; i += 1) await fail();
  await locked('attacker', '24 hours');
  clock += 24 * 60 * 60 * 1000 + 60 * 1000;
  // Success from that address clears its counter and level.
  assert.equal((await service.staffSignIn({ rid: RID, username: 'owner', password: 'secret1', ip: 'attacker' })).role, 'mainLogin');
  for (let i = 0; i < 5; i += 1) await fail();
  await locked('attacker', '15 minutes');
});

test('one address guessing many usernames is stopped after 30 tries', { skip }, async () => {
  clock += 2 * 24 * 60 * 60 * 1000;
  for (let i = 0; i < 30; i += 1) {
    await rejects(service.staffSignIn({ rid: RID, username: `guess${i}`, password: 'bad', ip: 'spray' }), 'unauthenticated');
  }
  await rejects(service.staffSignIn({ rid: RID, username: 'owner', password: 'secret1', ip: 'spray' }), 'resource-exhausted');
  clock += 16 * 60 * 1000;
  assert.equal((await service.staffSignIn({ rid: RID, username: 'owner', password: 'secret1', ip: 'spray' })).role, 'mainLogin');
});

test('failed logins are logged without the password (TODO C3)', { skip }, async () => {
  logged.length = 0;
  clock += 2 * 24 * 60 * 60 * 1000;
  await rejects(service.staffSignIn({ rid: RID, username: 'Owner', password: 'wrong-pw', ip: '203.0.113.9' }), 'unauthenticated');
  assert.deepEqual(logged, [{ msg: 'login_failed', data: { kind: 'staff_login', rid: RID, username: 'owner', ip: '203.0.113.9', locked: false } }]);
  assert.deepEqual(await service.unlockSection({ caller: ADMIN, rid: RID, section: 'FinanceAccess', passcode: '0000', ip: '203.0.113.9' }), { ok: false });
  assert.equal(logged[1].data.kind, 'section_passcode');
  assert.equal(logged[1].data.section, 'FinanceAccess');
  assert.ok(!JSON.stringify(logged).includes('wrong-pw') && !JSON.stringify(logged).includes('0000'));
});

test('section passcodes', { skip }, async () => {
  assert.deepEqual(await service.unlockSection({ caller: ADMIN, rid: RID, section: 'FinanceAccess', passcode: '0000', ip: 'd' }), { ok: false });
  assert.deepEqual(await service.unlockSection({ caller: ADMIN, rid: RID, section: 'FinanceAccess', passcode: '4321', ip: 'd' }), { ok: true });
  assert.equal((await legacy(RID, 'FinanceAccess', 'passcode').get()).data().passcodeHash, undefined);
  assert.deepEqual(await service.unlockSection({ caller: ADMIN, rid: RID, section: 'menuAccess', passcode: '4321', ip: 'd' }), { ok: false });
  await rejects(service.unlockSection({ rid: RID, section: 'mainLogin', passcode: 'secret1' }), 'invalid-argument');
});

test('PayrollAccess is checked in place and never moved', { skip }, async () => {
  assert.deepEqual(await service.unlockSection({ caller: ADMIN, rid: RID, section: 'PayrollAccess', passcode: '9999', ip: 'e' }), { ok: true });
  assert.equal((await legacy(RID, 'PayrollAccess', 'passcode').get()).data().passcodeHash, '9999');
  assert.equal((await secure(RID, 'section__PayrollAccess__passcode').get()).exists, false);
});

test('admin: list never returns secrets; set, use, delete', { skip }, async () => {
  await rejects(service.adminListCredentials({ caller: { staff: true, rid: RID, role: 'mainLogin' }, rid: RID }), 'permission-denied');
  const { credentials } = await service.adminListCredentials({ caller: ADMIN, rid: RID });
  const text = JSON.stringify(credentials);
  for (const s of ['secret1', '4321', '9999', 'scrypt$']) assert.ok(!text.includes(s), `list leaked ${s}`);
  assert.ok(credentials.some((c) => c.id === 'login__mainLogin__owner' && c.configured));
  assert.ok(credentials.some((c) => c.role === 'PayrollAccess' && c.managedElsewhere));

  const { id } = await service.adminSetCredential({ caller: ADMIN, rid: RID, role: 'cashierLogin', username: 'Till 1', secret: 'till-pass' });
  assert.equal(id, 'login__cashierLogin__Till 1');
  const r = await service.staffSignIn({ rid: RID, username: 'till 1', password: 'till-pass', roles: ['cashierLogin'], ip: 'f' });
  assert.equal(r.role, 'cashierLogin');

  await service.adminSetCredential({ caller: ADMIN, rid: RID, role: 'menuAccess', secret: '1111' });
  assert.deepEqual(await service.unlockSection({ caller: ADMIN, rid: RID, section: 'menuAccess', passcode: '1111', ip: 'f' }), { ok: true });

  await service.adminDeleteCredential({ caller: ADMIN, rid: RID, id });
  await rejects(service.staffSignIn({ rid: RID, username: 'till 1', password: 'till-pass', roles: ['cashierLogin'], ip: 'g' }), 'unauthenticated');
  await rejects(service.adminSetCredential({ caller: ADMIN, rid: RID, role: 'PayrollAccess', secret: '1234' }), 'invalid-argument');
  await rejects(service.adminSetCredential({ caller: ADMIN, rid: RID, role: 'mainLogin', username: 'x', secret: '12' }), 'invalid-argument');
});

test('admin: section passcodes saved with a seal key can be shown; older ones are legacy', { skip }, async () => {
  const { createAuthService } = require('../src/service');
  const { createPasscodeSeal } = require('../src/passcodeSeal');
  const sealing = createAuthService({
    db,
    FieldValue: admin.firestore.FieldValue,
    mintToken: async () => 'token',
    now: () => clock,
    passcodeSeal: createPasscodeSeal(require('crypto').randomBytes(32).toString('base64')),
  });
  // Saved before sealing existed: hash only.
  await service.adminSetCredential({ caller: ADMIN, rid: RID, role: 'StaffAccess', secret: '5151' });
  await sealing.adminSetCredential({ caller: ADMIN, rid: RID, role: 'InventoryAccess', secret: '7272' });

  await rejects(sealing.adminListCredentials({ caller: { staff: true, rid: RID, role: 'mainLogin' }, rid: RID }), 'permission-denied');
  const { credentials } = await sealing.adminListCredentials({ caller: ADMIN, rid: RID });
  const inv = credentials.find((c) => c.id === 'section__InventoryAccess__passcode');
  const staff = credentials.find((c) => c.id === 'section__StaffAccess__passcode');
  assert.equal(inv.secret, '7272');
  assert.equal(inv.legacy, false);
  assert.equal(staff.secret, undefined);
  assert.equal(staff.legacy, true);
  // Logins are never revealed, and the stored doc keeps no plain copy.
  assert.ok(credentials.filter((c) => c.kind === 'login').every((c) => c.secret === undefined && c.legacy === undefined));
  const stored = JSON.stringify((await secure(RID, 'section__InventoryAccess__passcode').get()).data());
  assert.ok(!stored.includes('7272'));
  // Sign-in still works off the hash.
  assert.deepEqual(await sealing.unlockSection({ caller: ADMIN, rid: RID, section: 'InventoryAccess', passcode: '7272', ip: 's' }), { ok: true });

  // Changing it without the key clears the old sealed copy, so it never shows a stale passcode.
  await service.adminSetCredential({ caller: ADMIN, rid: RID, role: 'InventoryAccess', secret: '8383' });
  const after = (await sealing.adminListCredentials({ caller: ADMIN, rid: RID })).credentials.find((c) => c.id === inv.id);
  assert.equal(after.secret, undefined);
  assert.equal(after.legacy, true);
});

test('POS employee login sync and password change', { skip }, async () => {
  const manager = { staff: true, rid: RID, role: 'managerLogin', docId: 'E7' };
  const cashier = { staff: true, rid: RID, role: 'cashierLogin', docId: 'E9' };
  await rejects(service.syncEmployeeLogin({ caller: cashier, rid: RID, next: { role: 'cashierLogin', docId: 'E9', username: 'Bo' } }), 'permission-denied');
  await rejects(service.syncEmployeeLogin({ caller: { ...manager, rid: OTHER }, rid: RID, next: { role: 'cashierLogin', docId: 'E9', username: 'Bo' } }), 'permission-denied');

  assert.deepEqual(await service.syncEmployeeLogin({ caller: manager, rid: RID, next: { role: 'cashierLogin', docId: 'E9', username: 'Bo' } }), { result: 'created' });
  await service.staffSignIn({ rid: RID, username: 'bo', password: 'E9', roles: ['cashierLogin'], ip: 'h' });
  assert.deepEqual(await service.syncEmployeeLogin({ caller: manager, rid: RID, next: { role: 'cashierLogin', docId: 'E9', username: 'Bob' }, before: { role: 'cashierLogin', docId: 'E9' } }), { result: 'renamed' });

  // The employee sets their own password; a later move keeps it.
  await service.setLoginPassword({ caller: cashier, rid: RID, role: 'cashierLogin', docId: 'E9', newPassword: 'bobs-own' });
  await rejects(service.setLoginPassword({ caller: cashier, rid: RID, role: 'managerLogin', docId: 'E7', newPassword: 'hijack' }), 'permission-denied');
  assert.deepEqual(await service.syncEmployeeLogin({ caller: manager, rid: RID, next: { role: 'kitchenLogin', docId: 'E9', username: 'Bob' }, before: { role: 'cashierLogin', docId: 'E9' } }), { result: 'moved' });
  const r = await service.staffSignIn({ rid: RID, username: 'bob', password: 'bobs-own', roles: ['kitchenLogin'], ip: 'i' });
  assert.equal(r.role, 'kitchenLogin');

  await service.removeEmployeeLogin({ caller: manager, rid: RID, role: 'kitchenLogin', docId: 'E9' });
  assert.equal((await secure(RID, 'login__kitchenLogin__E9').get()).exists, false);
});

test('admin passcode is checked on the server with a lockout, and grants nothing (TODO C7)', { skip }, async () => {
  clock += 3 * 24 * 60 * 60 * 1000;
  const before = minted.length;
  const check = (over) => service.adminPasscodeCheck({ username: 'admin', passcode: '123456789', ip: 'adm', ...over });
  assert.deepEqual(await check(), { ok: true });
  assert.deepEqual(await check({ username: ' ADMIN ' }), { ok: true });
  assert.deepEqual(await check({ username: 'root' }), { ok: false });
  for (let i = 0; i < 5; i += 1) assert.deepEqual(await check({ passcode: '000000000' }), { ok: false });
  await rejects(check(), 'resource-exhausted');
  assert.deepEqual(await check({ ip: 'elsewhere' }), { ok: true });
  // Signed in as admin: passcode only, counted per account.
  assert.deepEqual(await check({ caller: { admin: true, uid: 'a1' }, username: undefined }), { ok: true });
  assert.deepEqual(await check({ caller: { admin: true, uid: 'a1' }, username: undefined, passcode: 'x' }), { ok: false });
  assert.equal(minted.length, before);
  assert.ok(logged.some((l) => l.data.kind === 'admin_passcode'));
});

test('section passcodes: own staff only, lockout per IP and device, short-lived claim (TODO D4)', { skip }, async () => {
  clock += 4 * 24 * 60 * 60 * 1000;
  const staffCaller = { staff: true, rid: RID, role: 'managerLogin', docId: 'E7', sections: { menuAccess: 1 } };
  const unlock = (over) => service.unlockSection({ caller: staffCaller, rid: RID, section: 'FinanceAccess', passcode: '4321', ip: 'shop', deviceId: 'device-aaaa', ...over });
  await rejects(unlock({ caller: null }), 'unauthenticated');
  await rejects(unlock({ caller: { ...staffCaller, rid: OTHER } }), 'unauthenticated');

  const r = await unlock();
  assert.equal(r.ok, true);
  assert.equal(r.until, Math.floor(clock / 1000) + 30 * 60);
  assert.equal(r.token, `token:staff_${RID}_managerLogin_E7`);
  assert.deepEqual(minted.at(-1).claims, { rid: RID, staff: true, role: 'managerLogin', docId: 'E7', sections: { FinanceAccess: r.until } });

  for (let i = 0; i < 5; i += 1) assert.deepEqual(await unlock({ passcode: '0000' }), { ok: false });
  await rejects(unlock(), 'resource-exhausted');
  // Another device on the same network, and the same device elsewhere, still work.
  assert.equal((await unlock({ deviceId: 'device-bbbb' })).ok, true);
  assert.equal((await unlock({ ip: 'home' })).ok, true);
});

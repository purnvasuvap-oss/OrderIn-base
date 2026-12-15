'use strict';
/**
 * storage.rules: public read for menu, promotion and brand images; uploads only
 * by a platform admin or the restaurant's own owner/manager, images under 10 MB.
 * Needs the Storage emulator:
 *   firebase emulators:exec --config storage-emulator.firebase.json \
 *     --only storage --project demo-orderin "cd rules-tests && npm run test:storage"
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const RULES = fs.readFileSync(path.join(ROOT, 'storage.rules'), 'utf8');
const HOST = process.env.FIREBASE_STORAGE_EMULATOR_HOST;
const skip = !HOST && 'set FIREBASE_STORAGE_EMULATOR_HOST to run';
const R1 = 'orderin_restaurant_1';
const R2 = 'orderin_restaurant_2';
const IMG = new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4]);
let env; let rut; let st;

test('every app copy of storage.rules matches the root file', () => {
  const copies = execFileSync('git', ['ls-files', '*storage.rules'], { cwd: ROOT, encoding: 'utf8' })
    .split('\n').filter((f) => f && f !== 'storage.rules');
  assert.ok(copies.length >= 14, `expected the 14 app copies, found ${copies.length}`);
  for (const f of copies) assert.equal(fs.readFileSync(path.join(ROOT, f), 'utf8'), RULES, `${f} differs from storage.rules`);
  assert.ok(!/if\s+true\s*;/.test(RULES.replace(/allow read:[^;]*;/g, '')), 'no write is open to everyone');
});

test.before(async () => {
  if (skip) return;
  rut = require('@firebase/rules-unit-testing');
  st = require('firebase/storage');
  const [host, port] = HOST.split(':');
  env = await rut.initializeTestEnvironment({
    projectId: 'demo-orderin-storage',
    storage: { host, port: Number(port), rules: RULES },
  });
  await env.withSecurityRulesDisabled(async (ctx) => {
    const s = ctx.storage();
    for (const p of ['menu/images/old.webp', 'demo-images/dish.jpg', `restaurants/${R1}/menu/images/a.webp`, 'private/secret.txt']) {
      await st.uploadBytes(st.ref(s, p), IMG, { contentType: p.endsWith('.txt') ? 'text/plain' : 'image/webp' });
    }
  });
});
test.after(async () => { if (env) await env.cleanup(); });

const staff = (rid, role) => env.authenticatedContext(`staff_${rid}_${role}`, { staff: true, rid, role }).storage();
const admin = () => env.authenticatedContext('platform_admin', { admin: true }).storage();
const anon = () => env.authenticatedContext('anon', { firebase: { sign_in_provider: 'anonymous' } }).storage();
const diner = () => env.authenticatedContext('diner', { phone_number: '+919800000001' }).storage();
const nobody = () => env.unauthenticatedContext().storage();
const put = (s, p, data = IMG, contentType = 'image/webp') => st.uploadBytes(st.ref(s, p), data, { contentType });
const read = (s, p) => st.getMetadata(st.ref(s, p));
const del = (s, p) => st.deleteObject(st.ref(s, p));

test('anyone can read menu, promotion, brand and demo images', { skip }, async () => {
  for (const p of ['menu/images/old.webp', 'demo-images/dish.jpg', `restaurants/${R1}/menu/images/a.webp`]) {
    await rut.assertSucceeds(read(nobody(), p));
  }
  await rut.assertFails(read(nobody(), 'private/secret.txt'));
  await rut.assertFails(read(admin(), 'private/secret.txt'));
});

test('signed-out, anonymous and diner users cannot upload or delete anything', { skip }, async () => {
  for (const s of [nobody(), anon(), diner()]) {
    await rut.assertFails(put(s, `restaurants/${R1}/menu/images/x.webp`));
    await rut.assertFails(put(s, 'menu/images/x.webp'));
    await rut.assertFails(put(s, 'anything/else.webp'));
    await rut.assertFails(del(s, `restaurants/${R1}/menu/images/a.webp`));
    await rut.assertFails(del(s, 'menu/images/old.webp'));
  }
});

test('the owner or a manager uploads images for their own restaurant only', { skip }, async () => {
  for (const role of ['mainLogin', 'managerLogin']) {
    await rut.assertSucceeds(put(staff(R1, role), `restaurants/${R1}/menu/images/${role}.webp`));
    await rut.assertSucceeds(put(staff(R1, role), `restaurants/${R1}/promotions/${role}.jpg`, IMG, 'image/jpeg'));
    await rut.assertSucceeds(del(staff(R1, role), `restaurants/${R1}/promotions/${role}.jpg`));
  }
  await rut.assertFails(put(staff(R2, 'mainLogin'), `restaurants/${R1}/menu/images/other.webp`));
  await rut.assertFails(del(staff(R2, 'mainLogin'), `restaurants/${R1}/menu/images/a.webp`));
  for (const role of ['cashierLogin', 'kitchenLogin']) {
    await rut.assertFails(put(staff(R1, role), `restaurants/${R1}/menu/images/${role}.webp`));
  }
  // Staff may not change the old shared folders (they do not say whose image it is).
  await rut.assertFails(put(staff(R1, 'mainLogin'), 'menu/images/new.webp'));
  await rut.assertFails(del(staff(R1, 'mainLogin'), 'menu/images/old.webp'));
  // Nor other folders under their restaurant.
  await rut.assertFails(put(staff(R1, 'mainLogin'), `restaurants/${R1}/exports/x.webp`));
});

test('only images under 10 MB are accepted', { skip }, async () => {
  const s = staff(R1, 'mainLogin');
  await rut.assertFails(put(s, `restaurants/${R1}/menu/images/a.txt`, IMG, 'text/plain'));
  await rut.assertFails(put(s, `restaurants/${R1}/menu/images/a.html`, IMG, 'text/html'));
  await rut.assertFails(put(s, `restaurants/${R1}/menu/images/big.webp`, new Uint8Array(10 * 1024 * 1024)));
  await rut.assertSucceeds(put(s, `restaurants/${R1}/menu/images/ok.webp`, new Uint8Array(10 * 1024 * 1024 - 1)));
});

test('a platform admin can manage any restaurant and the old shared folders', { skip }, async () => {
  await rut.assertSucceeds(put(admin(), `restaurants/${R2}/brand/logo.png`, IMG, 'image/png'));
  await rut.assertSucceeds(put(admin(), 'menu/images/admin.webp'));
  await rut.assertSucceeds(del(admin(), 'menu/images/admin.webp'));
  await rut.assertFails(put(admin(), 'menu/images/a.txt', IMG, 'text/plain'));
  await rut.assertFails(put(admin(), 'anything/else.webp'));
});

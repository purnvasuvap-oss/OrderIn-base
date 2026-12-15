'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createPasswordStamp } = require('../src/passwordStamp');

test('reads passwordUpdatedAt from accounts:lookup', async () => {
  const seen = [];
  const fetchFn = async (url, init) => {
    seen.push([url, init.headers.authorization, JSON.parse(init.body)]);
    return { ok: true, json: async () => ({ users: [{ localId: 'u1', passwordUpdatedAt: 1765101600123 }] }) };
  };
  const at = createPasswordStamp({ projectId: 'p1', getAccessToken: async () => 'tok', fetchFn, emulatorHost: '' });
  assert.equal(await at('u1'), 1765101600123);
  assert.deepEqual(seen[0], ['https://identitytoolkit.googleapis.com/v1/projects/p1/accounts:lookup', 'Bearer tok', { localId: ['u1'] }]);
});

test('no password: null; API error: throws; emulator URL', async () => {
  const none = createPasswordStamp({ projectId: 'p', getAccessToken: async () => 't', emulatorHost: '', fetchFn: async () => ({ ok: true, json: async () => ({ users: [{}] }) }) });
  assert.equal(await none('u'), null);
  const bad = createPasswordStamp({ projectId: 'p', getAccessToken: async () => 't', emulatorHost: '', fetchFn: async () => ({ ok: false, status: 403 }) });
  await assert.rejects(bad('u'), /403/);
  let url = '';
  const emu = createPasswordStamp({ projectId: 'p', emulatorHost: '127.0.0.1:9099', fetchFn: async (u) => { url = u; return { ok: true, json: async () => ({}) }; } });
  await emu('u');
  assert.equal(url, 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/projects/p/accounts:lookup');
});

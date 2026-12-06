// GENERATED from shared/build/productionEnvCheck.test.mjs by scripts/sync-shared.js. Do not edit this copy.

// Source: shared/build/productionEnvCheck.test.mjs (synced next to each app's productionEnvCheck.mjs).
import { describe, it, expect } from 'vitest';
import { missingProductionEnv } from './productionEnvCheck.mjs';

const firebaseEnv = {
  VITE_FIREBASE_API_KEY: 'k', VITE_FIREBASE_AUTH_DOMAIN: 'd', VITE_FIREBASE_PROJECT_ID: 'p',
  VITE_FIREBASE_STORAGE_BUCKET: 'b', VITE_FIREBASE_MESSAGING_SENDER_ID: 's', VITE_FIREBASE_APP_ID: 'a',
};

describe('production build settings check', () => {
  it('stops a build with no Firebase project or restaurant', () => {
    const problems = missingProductionEnv({}, { firebase: true, restaurant: true });
    expect(problems).toHaveLength(7);
    expect(problems.join('\n')).toMatch(/VITE_FIREBASE_PROJECT_ID/);
    expect(problems.join('\n')).toMatch(/VITE_RESTAURANT_ID/);
  });

  it('passes when everything is set', () => {
    expect(missingProductionEnv({ ...firebaseEnv, VITE_RESTAURANT_ID: 'r', VITE_ORDER_API: 'server' }, { orderApi: true, firebase: true, restaurant: true })).toEqual([]);
  });

  it('a blank value counts as missing', () => {
    expect(missingProductionEnv({ ...firebaseEnv, VITE_FIREBASE_APP_ID: ' ' }, { firebase: true })).toEqual([
      expect.stringMatching(/^VITE_FIREBASE_APP_ID/),
    ]);
  });

  it('still requires the server order flow in customer apps', () => {
    expect(missingProductionEnv({}, { orderApi: true })[0]).toMatch(/VITE_ORDER_API=server/);
    expect(missingProductionEnv({ VITE_ALLOW_BROWSER_ORDERS: 'true' }, { orderApi: true })).toEqual([]);
  });
});

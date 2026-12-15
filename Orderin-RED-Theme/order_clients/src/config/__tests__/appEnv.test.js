// GENERATED from shared/build/appEnv.test.js by scripts/sync-shared.js. Do not edit this copy.

// Source: shared/build/appEnv.test.js (synced next to src/config/appEnv.js).
import { describe, it, expect } from 'vitest';
import { readAppEnv, REQUIRED_FIREBASE_VARS, NOT_CONFIGURED_PROJECT } from '../appEnv';

const full = {
  VITE_FIREBASE_API_KEY: 'key', VITE_FIREBASE_AUTH_DOMAIN: 'p.firebaseapp.com', VITE_FIREBASE_PROJECT_ID: 'p',
  VITE_FIREBASE_STORAGE_BUCKET: 'p.appspot.com', VITE_FIREBASE_MESSAGING_SENDER_ID: '1', VITE_FIREBASE_APP_ID: '1:1:web:1',
  VITE_RESTAURANT_ID: 'r1',
};

describe('app settings (no built-in project or restaurant)', () => {
  it('uses the values it is given', () => {
    const e = readAppEnv({ ...full, VITE_FIREBASE_MEASUREMENT_ID: 'G-1' });
    expect(e.firebaseReady).toBe(true);
    expect(e.firebaseConfig.projectId).toBe('p');
    expect(e.firebaseConfig.measurementId).toBe('G-1');
    expect(e.restaurantId).toBe('r1');
    expect(e.missingFirebase).toEqual([]);
    expect(e.missingRestaurant).toEqual([]);
  });

  it('nothing set: an inert demo- project and no restaurant, never a live one', () => {
    const e = readAppEnv({});
    expect(e.firebaseReady).toBe(false);
    expect(e.restaurantReady).toBe(false);
    expect(e.firebaseConfig.projectId).toBe(NOT_CONFIGURED_PROJECT);
    expect(e.firebaseConfig.projectId.startsWith('demo-')).toBe(true);
    expect(e.missingFirebase).toEqual(REQUIRED_FIREBASE_VARS);
    expect(e.missingRestaurant).toEqual(['VITE_RESTAURANT_ID']);
    expect(JSON.stringify(e)).not.toMatch(/orderin-7f8bc|orderin_restaurant/);
  });

  it('one value missing (or blank) is enough to block the whole project', () => {
    const e = readAppEnv({ ...full, VITE_FIREBASE_APP_ID: '  ' });
    expect(e.firebaseReady).toBe(false);
    expect(e.missingFirebase).toEqual(['VITE_FIREBASE_APP_ID']);
    expect(e.firebaseConfig.projectId).toBe(NOT_CONFIGURED_PROJECT);
  });
});

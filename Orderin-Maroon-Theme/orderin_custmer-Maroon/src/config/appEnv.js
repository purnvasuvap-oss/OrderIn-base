// GENERATED from shared/build/appEnv.js by scripts/sync-shared.js. Do not edit this copy.

/**
 * Source: shared/build/appEnv.js (synced to src/config/appEnv.js in every web
 * app). The one place a web app reads its Firebase project and restaurant.
 *
 * There are no built-in defaults (TODO B2): an app that is missing a
 * VITE_FIREBASE_* value or VITE_RESTAURANT_ID must never talk to someone
 * else's live project. When something is missing:
 *  - firebaseConfig points at "demo-not-configured". Projects whose ID starts
 *    with "demo-" cannot exist in production, so nothing can be read or
 *    written anywhere real;
 *  - the entry file shows the "not configured" screen (AppStatus
 *    ConfigGate) instead of the app;
 *  - production builds stop before this point anyway (productionEnvCheck).
 * Set the values in .env.production.local (see .env.example).
 */
const FIREBASE_VARS = [
  ['apiKey', 'VITE_FIREBASE_API_KEY'],
  ['authDomain', 'VITE_FIREBASE_AUTH_DOMAIN'],
  ['projectId', 'VITE_FIREBASE_PROJECT_ID'],
  ['storageBucket', 'VITE_FIREBASE_STORAGE_BUCKET'],
  ['messagingSenderId', 'VITE_FIREBASE_MESSAGING_SENDER_ID'],
  ['appId', 'VITE_FIREBASE_APP_ID'],
];

export const REQUIRED_FIREBASE_VARS = FIREBASE_VARS.map(([, name]) => name);
export const RESTAURANT_VAR = 'VITE_RESTAURANT_ID';

export const NOT_CONFIGURED_PROJECT = 'demo-not-configured';
export const NOT_CONFIGURED_RESTAURANT = 'not-configured';
export const INERT_FIREBASE_CONFIG = Object.freeze({
  apiKey: 'not-configured',
  authDomain: `${NOT_CONFIGURED_PROJECT}.firebaseapp.com`,
  projectId: NOT_CONFIGURED_PROJECT,
  storageBucket: `${NOT_CONFIGURED_PROJECT}.appspot.com`,
  messagingSenderId: '0',
  appId: '1:0:web:0',
});

const clean = (v) => (v == null ? '' : String(v).trim());

/** Reads the app's settings from a Vite env object (import.meta.env). */
export function readAppEnv(env = {}) {
  const config = {};
  const missingFirebase = [];
  for (const [key, name] of FIREBASE_VARS) {
    const v = clean(env[name]);
    if (v) config[key] = v;
    else missingFirebase.push(name);
  }
  const measurementId = clean(env.VITE_FIREBASE_MEASUREMENT_ID);
  if (measurementId) config.measurementId = measurementId;
  const restaurantId = clean(env[RESTAURANT_VAR]);
  const firebaseReady = missingFirebase.length === 0;
  return {
    firebaseReady,
    firebaseConfig: firebaseReady ? config : { ...INERT_FIREBASE_CONFIG },
    restaurantReady: Boolean(restaurantId),
    restaurantId: restaurantId || NOT_CONFIGURED_RESTAURANT,
    missingFirebase,
    missingRestaurant: restaurantId ? [] : [RESTAURANT_VAR],
  };
}

export const APP_ENV = readAppEnv(import.meta.env);

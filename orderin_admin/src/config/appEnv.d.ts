// GENERATED from shared/build/appEnv.d.ts by scripts/sync-shared.js. Do not edit this copy.

// Types for appEnv.js (used by the TypeScript admin app).
export interface FirebaseWebConfig {
  apiKey: string; authDomain: string; projectId: string; storageBucket: string;
  messagingSenderId: string; appId: string; measurementId?: string;
}
export interface AppEnv {
  firebaseReady: boolean;
  firebaseConfig: FirebaseWebConfig;
  restaurantReady: boolean;
  restaurantId: string;
  missingFirebase: string[];
  missingRestaurant: string[];
}
export const REQUIRED_FIREBASE_VARS: string[];
export const RESTAURANT_VAR: string;
export const NOT_CONFIGURED_PROJECT: string;
export const NOT_CONFIGURED_RESTAURANT: string;
export const INERT_FIREBASE_CONFIG: Readonly<FirebaseWebConfig>;
export function readAppEnv(env?: Record<string, unknown>): AppEnv;
export const APP_ENV: AppEnv;

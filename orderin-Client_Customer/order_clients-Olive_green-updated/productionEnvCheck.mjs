// GENERATED from shared/build/productionEnvCheck.mjs by scripts/sync-shared.js. Do not edit this copy.

/**
 * Vite plugin: a production build stops with a clear message when a setting
 * it must have is missing, instead of shipping an app that quietly does the
 * wrong thing.
 *
 *   orderApi   (customer apps, TODO A7): VITE_ORDER_API must be "server", so
 *              orders, bills and "paid" are decided by order-functions. The
 *              old in-browser order flow is for local development only.
 *              Escape hatch for an emergency rebuild of the old flow:
 *              VITE_ALLOW_BROWSER_ORDERS=true.
 *   firebase   (every web app, TODO B2): all VITE_FIREBASE_* values
 *              (src/config/appEnv.js). There is no built-in project.
 *   restaurant (customer and staff apps, TODO B2): VITE_RESTAURANT_ID.
 *              There is no built-in restaurant.
 *
 * Development (`vite`, `vite build --mode development`) and tests are not
 * affected.
 */
const FIREBASE_VARS = [
  'VITE_FIREBASE_API_KEY',
  'VITE_FIREBASE_AUTH_DOMAIN',
  'VITE_FIREBASE_PROJECT_ID',
  'VITE_FIREBASE_STORAGE_BUCKET',
  'VITE_FIREBASE_MESSAGING_SENDER_ID',
  'VITE_FIREBASE_APP_ID',
];

export function missingProductionEnv(env, { orderApi = false, firebase = false, restaurant = false } = {}) {
  const has = (name) => String(env[name] ?? '').trim() !== '';
  const problems = [];
  if (orderApi && String(env.VITE_ORDER_API || '').trim().toLowerCase() !== 'server'
    && String(env.VITE_ALLOW_BROWSER_ORDERS || '').trim().toLowerCase() !== 'true') {
    problems.push('VITE_ORDER_API=server (orders and payments must be decided by order-functions; see docs/ROLLOUT_PAYMENTS.md)');
  }
  if (firebase) {
    for (const name of FIREBASE_VARS) if (!has(name)) problems.push(`${name} (your Firebase project's web app settings; see docs/ROLLOUT_ENV.md)`);
  }
  if (restaurant && !has('VITE_RESTAURANT_ID')) {
    problems.push('VITE_RESTAURANT_ID (the restaurant this app serves; see docs/ROLLOUT_ENV.md)');
  }
  return problems;
}

export function productionEnvCheck(options = {}) {
  return {
    name: 'orderin-production-env-check',
    async config(_config, { mode }) {
      if (mode !== 'production') return;
      // Loaded here, not at the top, so the rules above can be unit-tested
      // without Vite (esbuild does not run inside the jsdom test setup).
      const { loadEnv } = await import('vite');
      const env = { ...loadEnv(mode, process.cwd(), 'VITE_'), ...pickVite(process.env) };
      const problems = missingProductionEnv(env, options);
      if (problems.length) {
        throw new Error(`Production build stopped. Set in .env.production.local (or the build environment):\n  - ${problems.join('\n  - ')}`);
      }
    },
  };
}

const pickVite = (env) => Object.fromEntries(Object.entries(env).filter(([k]) => k.startsWith('VITE_')));

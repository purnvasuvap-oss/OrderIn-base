// GENERATED from shared/build/logger.js by scripts/sync-shared.js. Do not edit this copy.

/**
 * Source: shared/build/logger.js (synced to src/config/logger.js in every web
 * app). A tiny logger for app code (TODO E2):
 * - logger.debug / logger.info print only in development (`vite` dev
 *   server, tests); in a production build they do nothing.
 * - logger.warn / logger.error always print. Pass error objects and IDs,
 *   never a user's phone number, order contents or credentials.
 *
 * Production builds also strip plain console.log / info / debug / trace
 * calls (esbuild `pure` in each vite.config), so older code stays quiet.
 */
const devMode = (() => {
  try {
    return Boolean(import.meta.env && import.meta.env.DEV);
  } catch {
    return false;
  }
})();

const quiet = () => {};

export function createLogger(dev = devMode, sink = console) {
  return {
    debug: dev ? (...args) => sink.debug(...args) : quiet,
    info: dev ? (...args) => sink.info(...args) : quiet,
    warn: (...args) => sink.warn(...args),
    error: (...args) => sink.error(...args),
  };
}

export const logger = createLogger();
export default logger;

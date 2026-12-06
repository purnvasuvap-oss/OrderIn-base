// Source: shared/build/logger.d.ts (types for src/config/logger.js in the admin panel).
export interface Logger {
  debug(...args: unknown[]): void;
  info(...args: unknown[]): void;
  warn(...args: unknown[]): void;
  error(...args: unknown[]): void;
}
export function createLogger(dev?: boolean, sink?: Pick<Console, 'debug' | 'info' | 'warn' | 'error'>): Logger;
export const logger: Logger;
export default logger;

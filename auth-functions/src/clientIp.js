'use strict';

/**
 * The caller's IP as Google's front end saw it (TODO C2).
 *
 * A browser can send its own X-Forwarded-For header, so its first entry is
 * whatever the caller chose. Google's front end appends the address it
 * actually received the request from, so only the last entry can be trusted.
 * Without the header (emulator, tests), the socket address is used.
 */
function clientIp(req) {
  const header = req?.headers?.['x-forwarded-for'];
  const hops = String(Array.isArray(header) ? header.join(',') : header || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const ip = hops.length ? hops[hops.length - 1] : req?.socket?.remoteAddress || req?.ip || '';
  return String(ip).slice(0, 64) || 'unknown';
}

module.exports = { clientIp };

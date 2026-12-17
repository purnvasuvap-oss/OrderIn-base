'use strict';

/**
 * Lets the admin panel show section passcodes (Menu, Finance, Inventory,
 * Staff) again after they are saved.
 *
 * Staff sign-in still checks the scrypt hash only. Next to it, the server
 * keeps an AES-256-GCM sealed copy that only adminListCredentials opens, and
 * only for a signed-in admin. The key is PASSCODE_SEAL_KEY (32 random bytes,
 * base64) in the functions' environment; it is never in the repo or in
 * Firestore. Without the key nothing is sealed or opened, and the admin panel
 * shows such passcodes as "saved in protected form".
 *
 * Staff login passwords are never sealed: only section passcodes.
 */

const crypto = require('crypto');

const VERSION = 'v1';

function createPasscodeSeal(keyBase64) {
  if (typeof keyBase64 !== 'string' || !keyBase64.trim()) return null;
  const key = Buffer.from(keyBase64.trim(), 'base64');
  if (key.length !== 32) throw new Error('PASSCODE_SEAL_KEY must be 32 bytes, base64.');

  function seal(text) {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const body = Buffer.concat([cipher.update(String(text), 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return [VERSION, iv.toString('base64'), tag.toString('base64'), body.toString('base64')].join(':');
  }

  /** The passcode, or null if it was sealed with another key or was changed. */
  function open(sealed) {
    if (typeof sealed !== 'string') return null;
    const parts = sealed.split(':');
    if (parts.length !== 4 || parts[0] !== VERSION) return null;
    try {
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(parts[1], 'base64'));
      decipher.setAuthTag(Buffer.from(parts[2], 'base64'));
      return Buffer.concat([decipher.update(Buffer.from(parts[3], 'base64')), decipher.final()]).toString('utf8');
    } catch {
      return null;
    }
  }

  return { seal, open };
}

module.exports = { createPasscodeSeal };

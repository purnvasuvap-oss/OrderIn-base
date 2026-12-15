'use strict';

/** An error the callables pass to the app as-is (code = an HttpsError code). */
class OrderError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

module.exports = { OrderError };

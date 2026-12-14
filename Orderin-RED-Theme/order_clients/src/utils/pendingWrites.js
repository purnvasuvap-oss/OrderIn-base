// GENERATED from shared/staff/pendingWrites.js by scripts/sync-shared.js. Do not edit this copy.

// Order writes that take a while (Accept/Reject can take 5-30 s): warn before
// the page is closed mid-write, and log how long each one took.
// Shared by every staff app (source: shared/staff/pendingWrites.js; run
// scripts/sync-shared.js).

let pending = 0;

const warnOnLeave = (event) => {
  event.preventDefault();
  // Older browsers need returnValue set to show the "Leave site?" prompt.
  event.returnValue = "";
  return "";
};

export const hasPendingWrites = () => pending > 0;

/**
 * Run `fn` (an async write). While it runs, closing or reloading the page asks
 * "Leave site?", so a reject is not lost by closing the tab after 3 s.
 */
export async function trackPendingWrite(label, fn) {
  pending += 1;
  if (pending === 1 && typeof window !== "undefined") window.addEventListener("beforeunload", warnOnLeave);
  const started = Date.now();
  try {
    return await fn();
  } finally {
    const ms = Date.now() - started;
    if (typeof console !== "undefined") console.info(`[order write] ${label} took ${ms} ms`);
    pending -= 1;
    if (pending === 0 && typeof window !== "undefined") window.removeEventListener("beforeunload", warnOnLeave);
  }
}

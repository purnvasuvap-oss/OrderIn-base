// GENERATED from shared/staff/features/utils/payrollAccess.js by scripts/sync-shared.js. Do not edit this copy.

/**
 * Does this Firebase sign-in token open Payroll for this restaurant?
 *
 * Any one of these is enough:
 * - an admin token;
 * - the payroll sign-in token { payrollAccess: true, restaurantId } (payrollSignIn);
 * - this restaurant's staff token whose `sections.PayrollAccess` unlock
 *   (from the payroll passcode, unlockSection) has not run out yet.
 */
export function payrollClaimsAllow(claims, rid, nowSec = Math.floor(Date.now() / 1000)) {
  if (!claims || !rid) return false;
  if (claims.admin === true) return true;
  if (claims.payrollAccess === true && claims.restaurantId === rid) return true;
  if (claims.staff === true && claims.rid === rid) {
    const until = Number(claims.sections?.PayrollAccess ?? 0);
    return until > nowSec;
  }
  return false;
}

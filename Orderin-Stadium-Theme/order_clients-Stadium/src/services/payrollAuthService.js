// GENERATED from shared/staff/features/services/payrollAuthService.js by scripts/sync-shared.js. Do not edit this copy.

import { signOut } from "firebase/auth";
import { auth } from "../firebase";
import { staffServerAuthEnabled } from "../utils/serverAuth";

/**
 * Ends a payroll or Staff Portal visit.
 *
 * With server staff sign-in (VITE_STAFF_AUTH=server) the Firebase user is the
 * staff member who signed in to this app, and payroll / Staff Portal access
 * is only a sessionStorage flag on top of it (the callers clear it). Signing
 * that user out would end the staff login itself: the payroll passcode check
 * then failed with "Please log in again" (HTTP 401) and showed "Wrong payroll
 * passcode." So in that mode nothing is signed out.
 *
 * Without server sign-in (the old browser-only mode) the separate session is
 * still ended as before.
 */
export const signOutPayrollUser = async () => {
  if (staffServerAuthEnabled()) return;
  await signOut(auth);
};

// GENERATED from shared/staff/features/components/PayrollProtectedRoute.jsx by scripts/sync-shared.js. Do not edit this copy.

import React, { useEffect, useState } from "react";
import { Navigate } from "react-router-dom";
import { onAuthStateChanged } from "firebase/auth";
import { auth } from "../firebase";
import { APP_RESTAURANT_ID } from "../config/appRestaurant";
import { staffServerAuthEnabled } from "../utils/serverAuth";
import { payrollClaimsAllow } from "../utils/payrollAccess";
import { clearPayrollSession } from "../pages/PayrollLogin.jsx";

/**
 * Guards the Payroll pages ("Admin only").
 *
 * The sessionStorage flag alone was the whole guard, so a flag left over from
 * an earlier visit opened Payroll with no passcode. With server staff sign-in
 * the Firebase user must also hold a current payroll unlock for this
 * restaurant (see payrollClaimsAllow). Otherwise the payroll session keys are
 * cleared and the payroll login is shown.
 *
 * Without server sign-in (old browser-only builds) there is no claim to check,
 * so only the flag is checked, as before.
 */
export default function PayrollProtectedRoute({ redirectTo, children }) {
  const hasFlag = sessionStorage.getItem("payrollAuth") === "true";
  const needsClaim = hasFlag && staffServerAuthEnabled();
  const [state, setState] = useState(needsClaim ? "checking" : hasFlag ? "allowed" : "denied");

  useEffect(() => {
    if (!needsClaim) return undefined;
    let active = true;
    const stop = onAuthStateChanged(auth, async (user) => {
      let allowed = false;
      try {
        if (user) {
          const { claims } = await user.getIdTokenResult();
          allowed = payrollClaimsAllow(claims, APP_RESTAURANT_ID);
        }
      } catch (err) {
        console.error("Could not read the payroll sign-in:", err);
      }
      if (active) setState(allowed ? "allowed" : "denied");
    });
    return () => {
      active = false;
      stop();
    };
  }, [needsClaim]);

  useEffect(() => {
    if (state === "denied") clearPayrollSession();
  }, [state]);

  if (state === "checking") {
    return <div role="status" style={{ padding: "2rem", textAlign: "center" }}>Checking payroll access…</div>;
  }
  if (state === "denied") return <Navigate to={redirectTo} replace />;
  return children;
}

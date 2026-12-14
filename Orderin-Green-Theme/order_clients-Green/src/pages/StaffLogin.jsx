// GENERATED from shared/staff/features/pages/StaffLogin.jsx by scripts/sync-shared.js. Do not edit this copy.

// src/pages/StaffLogin.jsx
import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { verifySectionPasscode } from "../firebase";
import routes from "../routes";
import { authenticateStaffPin, permissionsForRole, STAFF_PERMISSIONS } from "../services/staffService";
import useRestaurantName from "../hooks/useRestaurantName";
import "./StaffLoginExtras.css";

export default function StaffLogin() {
  const restaurantName = useRestaurantName();
  const [pin, setPin] = useState("");
  const [attempts, setAttempts] = useState(0);
  const [locked, setLocked] = useState(false);
  const [wrongPortal, setWrongPortal] = useState(false);
  // Shown in the form (a toast was easy to miss), and a spinner while the
  // server checks the PIN, so the page never looks frozen.
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();

  React.useEffect(() => {
    sessionStorage.removeItem("staffAuth");
    sessionStorage.removeItem("staffRole");
    localStorage.removeItem("staffAuth");
  }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (locked || busy) return;
    setWrongPortal(false);
    setError("");
    setBusy(true);
    try {
      const staff = await authenticateStaffPin(pin);
      if (staff && permissionsForRole(staff.role).can(STAFF_PERMISSIONS.manageStaff)) {
        sessionStorage.setItem("staffAuth", "true");
        sessionStorage.setItem("staffId", staff.id);
        sessionStorage.setItem("staffRole", staff.role);
        sessionStorage.setItem(
          "staffPermissions",
          JSON.stringify(permissionsForRole(staff.role).permissions),
        );
        navigate(routes.staffManagement, { replace: true });
        return;
      }
      // The manager passcode is checked even when the PIN also matches a
      // staff account that cannot manage staff: a staff member may happen to
      // use the same digits, and that must not lock the manager out.
      const isManagerPasscode = await verifySectionPasscode("StaffAccess", pin);
      if (isManagerPasscode) {
        sessionStorage.setItem("staffAuth", "true");
        sessionStorage.setItem("staffRole", "General Manager");
        sessionStorage.setItem("staffPermissions", JSON.stringify([
          "staff.view", "staff.manage", "roster.edit", "requests.approve",
          "attendance.correct", "payroll.view", "audit.view", "notifications.manage",
        ]));
        navigate(routes.staffManagement, { replace: true });
        return;
      }
      if (staff) {
        // Valid staff PIN, but Staff Management is manager-only.
        setWrongPortal(true);
        return;
      }
      const nextAttempts = attempts + 1;
      setAttempts(nextAttempts);
      if (nextAttempts >= 5) {
        setLocked(true);
        setError("Too many wrong PINs. Wait a few minutes, then reload this page and try again.");
      } else {
        setError(`Wrong PIN. Enter the manager PIN for this restaurant (${5 - nextAttempts} ${5 - nextAttempts === 1 ? "try" : "tries"} left).`);
      }
      setPin("");
    } catch (err) {
      console.error("Error during staff login:", err);
      setError("Could not check the PIN. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="sub-login login-redesign">
      <aside className="sub-login-left login-brand-panel" aria-hidden="false">
        <div className="sub-brand-section">
          <div className="login-logo-card">
            <img src="/images/OrderIn.png" alt="OrderIn logo" className="sub-orderin-logo" />
          </div>
          <div className="sub-by-row">
            <span className="sub-by-text">by</span>
            <p className="sub-company-name-text">PurnVasu Tech Solutions Pvt. Ltd.</p>
          </div>
        </div>

        <div className="sub-illustration login-visual">
          <div className="sub-circle-outer" aria-hidden="true">
            <div className="sub-circle-inner" aria-hidden="true"></div>
            <img
              src="/images/OFD.png"
              alt="food illustration"
              className="sub-food-img"
            />
          </div>
          <div className="login-brand-caption">
            <span>OrderIn Console</span>
            <p className="sub-tagline">Personalized Restaurant<br/>Control Unit</p>
          </div>
        </div>
      </aside>

      <main className="sub-login-right login-auth-area">
        <div className="login-auth-panel">
          <header className="sub-login-header">
            <p className="login-eyebrow">Restaurant Portal</p>
            {restaurantName && <h2 className="sub-restaurant-name">{restaurantName}</h2>}
            <p className="sub-welcome-text">Welcome back</p>
          </header>

          <section className="sub-login-card" aria-label="login form">
            <div className="login-card-heading">
              <div>
                <h3>Staff Management Login</h3>
                <p className="sub">To your account to continue</p>
              </div>
              <span className="login-status-pill is-active">Active</span>
            </div>

            <form onSubmit={handleSubmit} className="sub-login-form">
              {wrongPortal && (
                <p className="sub-field-error" role="alert">
                  That PIN belongs to a staff account, not a manager. Please use{" "}
                  <button type="button" className="sub-inline-link" onClick={() => navigate(routes.staffPortalLogin)}>
                    My Staff Portal login
                  </button>{" "}
                  instead.
                </p>
              )}
              {error && (
                <p className="sub-field-error" role="alert" id="staff-pin-error">{error}</p>
              )}
              <div className="sub-field">
                <label className="sub-field-label" htmlFor="pin">Manager PIN</label>
                <input
                  id="pin"
                  name="pin"
                  type="password"
                  placeholder="Enter PIN"
                  value={pin}
                  onChange={(e) => setPin(e.target.value)}
                  autoComplete="current-password"
                  inputMode="numeric"
                  aria-invalid={Boolean(error) || undefined}
                  aria-describedby={error ? "staff-pin-error" : undefined}
                  required
                  disabled={locked || busy}
                />
              </div>

              <button type="submit" className="sub-primary-cta" disabled={locked || busy} aria-busy={busy || undefined}>
                {busy && <span className="sub-spinner" aria-hidden="true" />}
                {locked ? "Locked — try later" : busy ? "Checking…" : "Enter"}
              </button>
              <button
                type="button"
                className="sub-dashboard-back"
                onClick={() => navigate(routes.dashboard, { replace: true })}
              >
                Back to Dashboard
              </button>
            </form>
          </section>

          <div className="sub-contact-info login-support-card">
            <span>Support</span>
            <p>
              Contact PurnVasu for queries<br/>
              <strong><a href="mailto:purnvasu.vap@gmail.com" style={{ color: "inherit" }}>purnvasu.vap@gmail.com</a></strong>
            </p>
          </div>
        </div>
      </main>

      <div className="sub-red-blob" aria-hidden="true">
        <img src="/images/Vector.png" alt="decorative vector" />
      </div>
    </div>
  );
}

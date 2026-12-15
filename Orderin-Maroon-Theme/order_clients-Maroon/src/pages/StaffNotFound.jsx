// GENERATED from shared/staff/features/pages/StaffNotFound.jsx by scripts/sync-shared.js. Do not edit this copy.

// Shown for an address the app does not have, instead of silently going
// back to the dashboard. Source: shared/staff/features/pages/StaffNotFound.jsx.
import { useLocation, useNavigate } from "react-router-dom";
import routes from "../routes";
import "./StaffFeatures.css";

export default function StaffNotFound() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const signedIn = Boolean(localStorage.getItem("auth"));
  return (
    <main className="sf-page sf-center">
      <div className="sf-card" role="alert">
        <h1 style={{ margin: 0, fontSize: 22 }}>Page not found</h1>
        <p>There is no page at <code>{pathname}</code> in this app.</p>
        <button type="button" className="sf-primary-btn" onClick={() => navigate(signedIn ? routes.dashboard : routes.login, { replace: true })}>
          {signedIn ? "Go to the dashboard" : "Go to login"}
        </button>
      </div>
    </main>
  );
}

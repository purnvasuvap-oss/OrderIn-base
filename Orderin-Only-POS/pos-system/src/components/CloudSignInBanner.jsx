import { CloudOff } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useCloudSignIn } from "../hooks/useCloudSignIn";

/**
 * Shown while the till is logged in on this device but not signed in to the
 * cloud: sales are kept here (nothing is dropped) and sent after signing in again.
 */
export default function CloudSignInBanner() {
  const { logout } = useAuth();
  const { needsSignIn } = useCloudSignIn();
  if (!needsSignIn) return null;
  return (
    <div role="alert" className="cloud-signin-banner"
      style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap", margin: "12px 16px 0", padding: "10px 14px",
        borderRadius: 10, background: "rgba(220, 38, 38, 0.1)", border: "1px solid var(--danger, #dc2626)", color: "var(--danger, #dc2626)", fontSize: 14 }}>
      <CloudOff size={18} aria-hidden="true" />
      <span style={{ flex: 1, minWidth: 220 }}>
        <strong>Sign in again to sync with the cloud.</strong> Sales are saved on this till and will be sent after you sign in.
      </span>
      <button type="button" className="btn btn-primary btn-sm" onClick={logout}>Sign in again</button>
    </div>
  );
}

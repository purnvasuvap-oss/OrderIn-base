// GENERATED from shared/customer/SignedInRedirect.jsx by scripts/sync-shared.js. Do not edit this copy.

// Shared by every diner app (source: shared/customer/SignedInRedirect.jsx; run scripts/sync-shared.js).
import { Navigate, useSearchParams } from "react-router-dom";

/** The signed-in diner saved by login (same check as ProtectedRoute), or null. */
export const signedInDiner = () => {
  try {
    const raw = localStorage.getItem("user");
    if (!raw) return null;
    const user = JSON.parse(raw);
    return user && typeof user === "object" ? user : null;
  } catch {
    return null;
  }
};

/**
 * Wraps /login: a diner who is already signed in goes back to the menu for
 * their table instead of seeing the login form again. A ?table= in the link
 * wins over the table saved on this device.
 */
export default function SignedInRedirect({ children }) {
  const [params] = useSearchParams();
  if (!signedInDiner()) return children;
  const fromLink = params.get("table");
  if (fromLink) localStorage.setItem("tableNumber", fromLink);
  const table = fromLink || localStorage.getItem("tableNumber") || "1";
  return <Navigate to={`/menu?table=${encodeURIComponent(table)}`} replace />;
}

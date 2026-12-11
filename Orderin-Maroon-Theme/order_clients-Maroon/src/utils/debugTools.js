// GENERATED from shared/staff/debugTools.js by scripts/sync-shared.js. Do not edit this copy.

// Developer-only tools (the Finance "Debug" button). Shared by every staff app
// (source: shared/staff/debugTools.js; run scripts/sync-shared.js).
// Shown in development builds, or in production only with ?debug=1 in the URL.
export function showDebugTools(
  isDev = Boolean(import.meta.env?.DEV),
  search = typeof window !== "undefined" ? window.location.search : "",
) {
  if (isDev) return true;
  try {
    return new URLSearchParams(search || "").get("debug") === "1";
  } catch {
    return false;
  }
}

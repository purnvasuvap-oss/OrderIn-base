/**
 * TypeScript copy of shared/ui/AppStatus.jsx (keep the two in step).
 *
 * App-wide states every OrderIn app shows the same way:
 *  - AppErrorBoundary: a crash shows a short message and a Reload button
 *    instead of a blank white page.
 *  - OfflineBanner: a bar at the top while the device has no internet, so
 *    people know why things are not loading or saving.
 *  - ConfigGate: if the build is missing its Firebase project
 *    (config/appEnv.js), shows "not set up" instead of the app, so it never
 *    reads or writes anywhere (TODO B2).
 * Mounted around <App /> in each app's entry file.
 */
import { Component, useEffect, useState, type CSSProperties, type ErrorInfo, type ReactNode } from "react";

const wrap: CSSProperties = {
  minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center",
  padding: 24, fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, sans-serif",
  background: "#f8fafc", color: "#0f172a", textAlign: "center",
};

export class AppErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("App crashed:", error, info?.componentStack);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div style={wrap}>
        <div role="alert" style={{ maxWidth: 360 }}>
          <h1 style={{ fontSize: 22, margin: "0 0 8px" }}>Something went wrong</h1>
          <p style={{ margin: "0 0 18px", color: "#475569" }}>
            Sorry about that. Reloading the page usually fixes it. Nothing you saved has been lost.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            style={{ padding: "10px 18px", borderRadius: 8, border: "none", background: "#0f172a", color: "#fff", fontWeight: 700, cursor: "pointer" }}
          >
            Reload
          </button>
        </div>
      </div>
    );
  }
}

const isOnline = () => (typeof navigator === "undefined" ? true : navigator.onLine !== false);

export function OfflineBanner() {
  const [online, setOnline] = useState(isOnline);
  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    return () => {
      window.removeEventListener("online", up);
      window.removeEventListener("offline", down);
    };
  }, []);
  return (
    <div role="status" aria-live="polite" style={online ? { position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)" } : {
      position: "fixed", top: 0, left: 0, right: 0, zIndex: 10001, padding: "8px 12px",
      background: "#b45309", color: "#fff", fontSize: 14, fontWeight: 600, textAlign: "center",
    }}>
      {online ? "" : "You're offline. Some things won't load or save until the internet is back."}
    </div>
  );
}

/** Shows the app only when nothing in `missing` (setting names) is missing. */
export function ConfigGate({ missing = [], children }: { missing?: string[]; children: ReactNode }) {
  if (!missing.length) return <>{children}</>;
  return (
    <div style={wrap}>
      <div role="alert" style={{ maxWidth: 420 }}>
        <h1 style={{ fontSize: 22, margin: "0 0 8px" }}>This app is not set up yet</h1>
        <p style={{ margin: "0 0 12px", color: "#475569" }}>
          It has no database or restaurant to connect to, so nothing is shown or saved.
          Whoever installs it needs to set these values (see .env.example) and build it again:
        </p>
        <ul style={{ textAlign: "left", margin: "0 auto", display: "inline-block", color: "#0f172a" }}>
          {missing.map((name) => <li key={name}><code>{name}</code></li>)}
        </ul>
      </div>
    </div>
  );
}

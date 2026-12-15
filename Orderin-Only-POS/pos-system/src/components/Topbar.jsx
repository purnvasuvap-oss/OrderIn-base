import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Menu, Wifi, WifiOff, LogOut, CloudUpload, Printer, Bell } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useOnlineStatus } from "../hooks/useOnlineStatus";
import { useCloudSignIn } from "../hooks/useCloudSignIn";
import { usePrinterStatus } from "../hooks/usePrinterStatus";
import { ROLE_LABELS } from "../lib/auth";
import { permission as notifyPermission, unreadCount } from "../lib/notifications";
import { EVENTS, on } from "../lib/bus";
import "./Topbar.css";

export default function Topbar({ onMenuClick, title }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const { online, pending, failed } = useOnlineStatus();
  const { needsSignIn } = useCloudSignIn();
  // Waiting AND failed items: failed ones are never retried on their own.
  const unsynced = pending + failed;
  const syncBad = failed > 0 || needsSignIn;
  const printerConnection = usePrinterStatus();
  const [unread, setUnread] = useState(unreadCount());

  useEffect(() => {
    const refresh = () => setUnread(unreadCount());
    refresh();
    return on(EVENTS.NOTIFICATIONS_CHANGED, refresh);
  }, []);

  const bellTitle =
    notifyPermission() === "granted" ? "Notifications"
      : notifyPermission() === "denied" ? "Notifications (browser popups blocked — see Settings)"
      : "Notifications (enable browser popups in Settings)";

  return (
    <header className="topbar">
      <div className="topbar-left">
        <button className="topbar-menu-btn" onClick={onMenuClick} aria-label="Toggle menu">
          <Menu size={20} />
        </button>
        {title && <h1 className="topbar-title">{title}</h1>}
      </div>
      <div className="topbar-right">
        <div className={`status-pill ${online ? "status-online" : "status-offline"}`}>
          {online ? <Wifi size={14} /> : <WifiOff size={14} />}
          <span>{online ? "Online" : "Offline"}</span>
        </div>
        {(unsynced > 0 || needsSignIn) && (
          <button
            type="button"
            className={`status-pill ${syncBad ? "status-sync-bad" : "status-neutral"}`}
            title={`Not yet in the cloud: ${pending} waiting, ${failed} failed${needsSignIn ? " (sign in again to sync)" : ""}`}
            aria-label={`Cloud sync: ${pending} waiting, ${failed} failed. Open the sync panel`}
            onClick={() => navigate("/settings", { state: { tab: "Sync" } })}
            style={{ border: "none", cursor: "pointer" }}
          >
            <CloudUpload size={14} />
            <span>{unsynced}</span>
          </button>
        )}
        <button
          type="button"
          className="status-pill status-neutral"
          title={bellTitle}
          onClick={() => navigate("/notifications")}
          style={{ border: "none", cursor: "pointer", position: "relative" }}
        >
          <Bell size={14} />
          <span>{unread > 0 ? unread : "Alerts"}</span>
        </button>
        <div className={`status-pill printer-pill ${printerConnection ? "status-online" : "status-neutral"}`} title={printerConnection ? `Connected: ${printerConnection.name}` : "No hardware printer connected"}>
          <Printer size={14} />
          <span>{printerConnection ? printerConnection.name : "No printer"}</span>
        </div>
        <div className="topbar-user">
          <div className="topbar-avatar">{user?.name?.[0]?.toUpperCase() || "U"}</div>
          <div className="topbar-user-meta">
            <div className="topbar-user-name">{user?.name}</div>
            <div className="topbar-user-role">{ROLE_LABELS[user?.role]}</div>
          </div>
        </div>
        <button className="btn btn-ghost btn-sm" onClick={logout} title="Log out">
          <LogOut size={16} />
        </button>
      </div>
    </header>
  );
}

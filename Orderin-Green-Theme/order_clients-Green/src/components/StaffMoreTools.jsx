// GENERATED from shared/staff/features/components/StaffMoreTools.jsx by scripts/sync-shared.js. Do not edit this copy.

// The dashboard cards for the tools every staff app has (Kitchen Display,
// Tables, Staff Management, My Staff Portal, Settings). Each app's
// dashboard passes only the ones it does not already show.
// Reports is not listed on the dashboard: Financial already opens it.
//
// variant:
//   "cards"   - the shared sf-card look (default)
//   "modules" - the app's own .modules-grid / .module-card dashboard cards
//   "action"  - the app's own .cards-grid / .action-card cards (Black)
// Source: shared/staff/features/components/StaffMoreTools.jsx.
import { useNavigate } from "react-router-dom";
import { ChefHat, LayoutGrid, Users, UserCircle, Settings, BarChart3, DoorOpen, Lock } from "lucide-react";
import routes from "../routes";
import "../pages/StaffFeatures.css";

export const STAFF_TOOLS = {
  kitchen: { to: () => routes.kitchen, icon: ChefHat, title: "Kitchen Display", text: "Full-screen order board for the kitchen line.", tag: "Open to all", tone: "orders" },
  tables: { to: () => routes.tableManagement, icon: LayoutGrid, title: "Tables", text: "Floor, seating and live table status.", tag: "Open to all", tone: "inventory" },
  staff: { to: () => routes.staffLogin, icon: Users, title: "Staff Management", text: "Staff, shifts, attendance and payroll.", tag: "Manager PIN", tone: "finance" },
  portal: { to: () => routes.staffPortalLogin, icon: UserCircle, title: "My Staff Portal", text: "Your shifts, attendance and payslips.", tag: "Staff PIN", tone: "menu" },
  settings: { to: () => routes.settings, icon: Settings, title: "Settings", text: "Online orders, billing, menu, tables and staff in one place.", tag: "Open to all", tone: "orders" },
  reports: { to: () => routes.reports, icon: BarChart3, title: "Reports", text: "Sales, top items and payments for today, 7 or 30 days.", tag: "Finance PIN", tone: "finance" },
};

/** Shown on the dashboard by default: everything except Reports (Financial opens it). */
export const DASHBOARD_TOOLS = ["kitchen", "tables", "staff", "portal", "settings"];

const activateOnKey = (go) => (e) => {
  if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); }
};

// Link colour classes the apps' own module cards use, per tone.
const MODULE_LINK = { menu: "", finance: "green-text", orders: "yellow-text", inventory: "green-text" };

// tags: false where the app's own module cards carry no access badge.
export default function StaffMoreTools({ only = DASHBOARD_TOOLS, title = "More tools", variant = "cards", tags = true }) {
  const navigate = useNavigate();
  const list = only.filter((k) => STAFF_TOOLS[k]);
  if (!list.length) return null;

  if (variant === "modules") {
    return (
      <section className="sf-more sf-more-modules" aria-label={title}>
        <h3 className="section-label sf-more-title">{title}</h3>
        <div className="modules-grid">
          {list.map((k) => {
            const t = STAFF_TOOLS[k];
            const Icon = t.icon;
            const go = () => navigate(t.to());
            const open = t.tag === "Open to all";
            return (
              <div key={k} role="button" tabIndex={0} className={`module-card ${t.tone}-module sf-tool-module sf-tone-${t.tone}`} data-tool={k} onClick={go} onKeyDown={activateOnKey(go)}>
                {tags && (
                  <div className="module-badge">
                    {open ? <DoorOpen size={12} aria-hidden="true" /> : <Lock size={12} aria-hidden="true" />}
                    <span>{t.tag}</span>
                  </div>
                )}
                <div className="module-top">
                  <div className={`module-icon-circle sf-tool-circle ${t.tone}-bg`}>
                    <Icon aria-hidden="true" />
                  </div>
                  <div>
                    <h3>{t.title}</h3>
                    <p>{t.text}</p>
                  </div>
                </div>
                <div className={`module-bottom ${MODULE_LINK[t.tone]}`.trim()}>Open {t.title} →</div>
              </div>
            );
          })}
        </div>
      </section>
    );
  }

  if (variant === "action") {
    return (
      <section className="sf-more sf-more-action" aria-label={title}>
        <h3 className="section-label sf-more-title">{title}</h3>
        <div className="cards-grid">
          {list.map((k) => {
            const t = STAFF_TOOLS[k];
            const Icon = t.icon;
            const go = () => navigate(t.to());
            return (
              <div key={k} role="button" tabIndex={0} className="action-card sf-tool-action" data-tool={k} onClick={go} onKeyDown={activateOnKey(go)}>
                <span className="sf-tag">{t.tag}</span>
                <div className={`action-icon card-${t.tone}`}>
                  <Icon size={26} aria-hidden="true" />
                </div>
                <h3>{t.title}</h3>
                <p>{t.text}</p>
                <button type="button" onClick={(e) => { e.stopPropagation(); go(); }} aria-label={`Open ${t.title}`}>Open</button>
              </div>
            );
          })}
        </div>
      </section>
    );
  }

  return (
    <section className="sf-more" aria-label={title}>
      <h3 className="section-label sf-more-title">{title}</h3>
      <div className="sf-grid">
        {list.map((k) => {
          const t = STAFF_TOOLS[k];
          const Icon = t.icon;
          return (
            <button key={k} type="button" className="sf-card" onClick={() => navigate(t.to())} data-tool={k}>
              <span className="sf-tag">{t.tag}</span>
              <h3><Icon size={18} aria-hidden="true" />{t.title}</h3>
              <p>{t.text}</p>
              <span className="sf-go" aria-hidden="true">Open {t.title} →</span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

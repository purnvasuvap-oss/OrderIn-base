// GENERATED from shared/staff/features/components/StaffMoreTools.jsx by scripts/sync-shared.js. Do not edit this copy.

// The dashboard cards for the tools every staff app has (Kitchen Display,
// Tables, Staff Management, My Staff Portal, Settings, Reports). Each app's
// dashboard passes only the ones it does not already show.
// Source: shared/staff/features/components/StaffMoreTools.jsx.
import { useNavigate } from "react-router-dom";
import { ChefHat, LayoutGrid, Users, UserCircle, Settings, BarChart3 } from "lucide-react";
import routes from "../routes";
import "../pages/StaffFeatures.css";

export const STAFF_TOOLS = {
  kitchen: { to: () => routes.kitchen, icon: ChefHat, title: "Kitchen Display", text: "Full-screen order board for the kitchen line.", tag: "Open to all" },
  tables: { to: () => routes.tableManagement, icon: LayoutGrid, title: "Tables", text: "Floor, seating and live table status.", tag: "Open to all" },
  staff: { to: () => routes.staffLogin, icon: Users, title: "Staff Management", text: "Staff, shifts, attendance and payroll.", tag: "Manager PIN" },
  portal: { to: () => routes.staffPortalLogin, icon: UserCircle, title: "My Staff Portal", text: "Your shifts, attendance and payslips.", tag: "Staff PIN" },
  settings: { to: () => routes.settings, icon: Settings, title: "Settings", text: "Online orders, billing, menu, tables and staff in one place.", tag: "Open to all" },
  reports: { to: () => routes.reports, icon: BarChart3, title: "Reports", text: "Sales, top items and payments for today, 7 or 30 days.", tag: "Finance PIN" },
};

export default function StaffMoreTools({ only = Object.keys(STAFF_TOOLS), title = "More tools" }) {
  const navigate = useNavigate();
  const list = only.filter((k) => STAFF_TOOLS[k]);
  if (!list.length) return null;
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

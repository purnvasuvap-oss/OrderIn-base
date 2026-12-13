// GENERATED from shared/staff/features/pages/StaffSettings.jsx by scripts/sync-shared.js. Do not edit this copy.

// Settings: one place for every setting a restaurant controls, each card
// opening the real screen (some behind their own PIN).
// Source: shared/staff/features/pages/StaffSettings.jsx.
import { useNavigate } from "react-router-dom";
import { ArrowLeft, Globe, Receipt, UtensilsCrossed, LayoutGrid, Users, Boxes, Store } from "lucide-react";
import routes from "../routes";
import useRestaurantName from "../hooks/useRestaurantName";
import "./StaffFeatures.css";

const CARDS = [
  { key: "online", icon: Globe, title: "Online orders", text: "Accept or pause online orders and set your timings.", to: () => routes.onlineOrdersSettings },
  { key: "billing", icon: Receipt, title: "Billing, taxes and charges", text: "GST, service and packing charges, discounts and bill details.", to: () => routes.financeLogin, tag: "Finance PIN" },
  { key: "menu", icon: UtensilsCrossed, title: "Menu and offers", text: "Dishes, categories, prices and promotions.", to: () => routes.menuLogin, tag: "Menu PIN" },
  { key: "tables", icon: LayoutGrid, title: "Tables", text: "Add, rename or remove tables and free occupied ones.", to: () => routes.tableManagement },
  { key: "staff", icon: Users, title: "Staff and PINs", text: "Staff accounts, roles, shifts and attendance rules.", to: () => routes.staffLogin, tag: "Manager PIN" },
  { key: "inventory", icon: Boxes, title: "Inventory alerts", text: "Low-stock levels and expiry tracking.", to: () => routes.inventoryLogin, tag: "Inventory PIN" },
];

export default function StaffSettings() {
  const navigate = useNavigate();
  const name = useRestaurantName();
  return (
    <main className="sf-page">
      <div className="sf-page-head">
        <button type="button" className="sf-back" onClick={() => navigate(routes.dashboard)} aria-label="Back to dashboard" title="Back to dashboard">
          <ArrowLeft size={18} aria-hidden="true" />
        </button>
        <div>
          <h1>Settings</h1>
          <p>Everything your restaurant controls, in one place.</p>
        </div>
      </div>
      <div className="sf-grid">
        <div className="sf-card">
          <h2><Store size={18} aria-hidden="true" />Restaurant</h2>
          <p><strong>{name || "Your restaurant"}</strong></p>
          <p className="sf-muted">Your name, logo and address are set up with OrderIn. To change them, contact OrderIn support.</p>
        </div>
        {CARDS.map((c) => {
          const Icon = c.icon;
          return (
            <button key={c.key} type="button" className="sf-card" onClick={() => navigate(c.to())} data-setting={c.key}>
              {c.tag && <span className="sf-tag">{c.tag}</span>}
              <h2><Icon size={18} aria-hidden="true" />{c.title}</h2>
              <p>{c.text}</p>
              <span className="sf-go" aria-hidden="true">Open →</span>
            </button>
          );
        })}
      </div>
    </main>
  );
}

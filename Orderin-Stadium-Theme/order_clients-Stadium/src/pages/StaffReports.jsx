// GENERATED from shared/staff/features/pages/StaffReports.jsx by scripts/sync-shared.js. Do not edit this copy.

// Reports: sales for today, 7 or 30 days, behind the Finance PIN.
// Source: shared/staff/features/pages/StaffReports.jsx.
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { collection, getDocs } from "firebase/firestore";
import { ArrowLeft, Lock } from "lucide-react";
import { db } from "../firebase";
import { APP_RESTAURANT_ID } from "../config/appRestaurant";
import routes from "../routes";
import { rangeStart, summarizeSales } from "../utils/salesReport";
import "./StaffFeatures.css";

const RANGES = [
  { key: "today", label: "Today" },
  { key: "7d", label: "7 days" },
  { key: "30d", label: "30 days" },
];
const rupees = (n) => `₹${Number(n || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export default function StaffReports() {
  const navigate = useNavigate();
  const unlocked = sessionStorage.getItem("financeAuth") === "true";
  const [range, setRange] = useState("today");
  const [orders, setOrders] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!unlocked) return undefined;
    let live = true;
    getDocs(collection(db, "Restaurant", APP_RESTAURANT_ID, "orders"))
      .then((snap) => { if (live) setOrders(snap.docs.map((d) => ({ id: d.id, ...d.data() }))); })
      .catch((e) => { if (live) setError(e?.message || "Could not load orders."); });
    return () => { live = false; };
  }, [unlocked]);

  const summary = useMemo(() => (orders ? summarizeSales(orders, rangeStart(range)) : null), [orders, range]);

  const head = (
    <div className="sf-page-head">
      <button type="button" className="sf-back" onClick={() => navigate(routes.dashboard)} aria-label="Back to dashboard" title="Back to dashboard">
        <ArrowLeft size={18} aria-hidden="true" />
      </button>
      <div>
        <h1>Reports</h1>
        <p>Sales, top items and payments.</p>
      </div>
    </div>
  );

  if (!unlocked) {
    return (
      <main className="sf-page">
        {head}
        <div className="sf-card" style={{ maxWidth: 460 }}>
          <h2><Lock size={18} aria-hidden="true" />Finance PIN needed</h2>
          <p>Reports show your sales, so they open with the Finance PIN. Enter it, then come back to Reports from the dashboard.</p>
          <button type="button" className="sf-primary-btn" onClick={() => navigate(routes.financeLogin)}>Enter Finance PIN</button>
        </div>
      </main>
    );
  }

  return (
    <main className="sf-page">
      {head}
      <div className="sf-tabs" role="group" aria-label="Period">
        {RANGES.map((r) => (
          <button key={r.key} type="button" aria-pressed={range === r.key} onClick={() => setRange(r.key)}>{r.label}</button>
        ))}
      </div>
      {error && <p role="alert" className="sf-muted">{error}</p>}
      {!summary && !error && <p className="sf-muted" role="status">Loading orders…</p>}
      {summary && (
        <>
          <div className="sf-stats" data-testid="report-stats">
            <div className="sf-stat"><span>Sales</span><strong>{rupees(summary.revenue)}</strong></div>
            <div className="sf-stat"><span>Orders</span><strong>{summary.count}</strong></div>
            <div className="sf-stat"><span>Average order</span><strong>{rupees(summary.average)}</strong></div>
            <div className="sf-stat"><span>Cancelled</span><strong>{summary.cancelled}</strong></div>
          </div>
          <div className="sf-grid">
            <div className="sf-card">
              <h2>Top items</h2>
              {summary.topItems.length ? (
                <ul className="sf-list">{summary.topItems.map((i) => <li key={i.name}><span>{i.name}</span><strong>{i.qty}</strong></li>)}</ul>
              ) : <p className="sf-muted">No sales in this period.</p>}
            </div>
            <div className="sf-card">
              <h2>By payment</h2>
              {summary.byPayment.length ? (
                <ul className="sf-list">{summary.byPayment.map((p) => <li key={p.method}><span>{p.method}</span><strong>{rupees(p.amount)}</strong></li>)}</ul>
              ) : <p className="sf-muted">No sales in this period.</p>}
            </div>
          </div>
          <p className="sf-muted" style={{ marginTop: 14 }}>Counts paid, counter and tab orders; cancelled and rejected orders are left out. Full transactions are in Financial.</p>
        </>
      )}
    </main>
  );
}

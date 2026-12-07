// Maroon pay-later tables: the tab's bill, made by the server (createBill):
// every round on the tab in one bill, so charges and the platform charge
// appear once. Pay online (the admin /pay page pays the bill by billId) or
// at the counter (staff settle it with markBillPaid).
import React, { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { readTab, onPostpaidTab, createBill, requestBill } from "./tabSession";
import { money } from "./tabView";
import { APP_RESTAURANT_ID } from "../config/appRestaurant";
import notify from "../utils/notify";
import "./Tab.css";

// Payment page (admin app). Override per build with VITE_ADMIN_PAY_URL.
const ADMIN_PAY_URL = import.meta.env.VITE_ADMIN_PAY_URL || "https://orderin-admin.web.app/pay";

/** The admin /pay URL for a tab bill: IDs, and the lines to show. The server sets the amount. */
export const tabPayUrl = (sessionId, bill) => {
  const params = new URLSearchParams();
  params.append("rid", APP_RESTAURANT_ID);
  params.append("sessionId", sessionId);
  params.append("billId", bill.billId);
  params.append("total", String(bill.total ?? ""));
  params.append("bill", JSON.stringify((bill.bill?.lines || []).map(({ code, label, amount }) => ({ code, label, amount }))));
  return `${ADMIN_PAY_URL}?${params.toString()}`;
};

export default function TabBill() {
  const navigate = useNavigate();
  const tab = readTab();
  const sid = onPostpaidTab(tab) ? tab.sessionId : null;
  const [bill, setBill] = useState(null);
  const [problem, setProblem] = useState("");
  const [paying, setPaying] = useState(false);
  const [atCounter, setAtCounter] = useState(false);
  const frameRef = useRef(null);

  useEffect(() => {
    if (!sid) return undefined;
    let alive = true;
    createBill(sid, "Online")
      .then((r) => { if (alive) setBill(r?.bill ? { ...r.bill, billId: r.billId } : null); })
      .catch((err) => { if (alive) setProblem(err?.message || "Couldn't make your bill. Please ask the staff."); });
    return () => { alive = false; };
  }, [sid]);

  // The pay page tells us when the server confirmed the payment.
  useEffect(() => {
    if (!paying) return undefined;
    const onMessage = (event) => {
      const frame = frameRef.current;
      if (!frame || event.source !== frame.contentWindow) return;
      let expected;
      try { expected = new URL(frame.src, window.location.href).origin; } catch { return; }
      if (event.origin !== expected) return;
      if (event.data?.type === "PAYMENT_SUCCESS" && event.data?.billId === bill?.billId) {
        notify("Paid. Thank you!", "success");
        navigate("/tab", { replace: true });
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [paying, bill, navigate]);

  if (!sid) {
    return (
      <div className="tab-page">
        <h1>Your bill</h1>
        <p>You are not on a pay-later table.</p>
        <button type="button" className="tab-btn" onClick={() => navigate("/menu")}>Back to the menu</button>
      </div>
    );
  }

  if (paying && bill) {
    return (
      <div className="tab-page">
        <h1>Pay online</h1>
        <iframe
          ref={frameRef}
          title="Payment"
          className="tab-pay-frame"
          src={tabPayUrl(sid, bill)}
          allow="payment"
          sandbox="allow-same-origin allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-top-navigation"
        />
        <button type="button" className="tab-btn is-quiet" onClick={() => setPaying(false)}>Back to the bill</button>
      </div>
    );
  }

  return (
    <div className="tab-page">
      <h1>Your bill · Table {bill?.tableNo || tab.tableNo}</h1>
      {problem && <p className="tab-note" role="alert">{problem}</p>}
      {!bill && !problem && <p role="status">Making your bill…</p>}
      {bill && (
        <>
          <ul className="tab-bill-lines" aria-label="Bill items">
            {(bill.items || []).map((it, i) => (
              <li key={i}>
                <span>{it.quantity} × {it.name}{it.orderedByName ? <small> · {it.orderedByName}</small> : null}</span>
                <span>{money((Number(it.effectivePrice ?? it.price) || 0) * (Number(it.quantity) || 0))}</span>
              </li>
            ))}
          </ul>
          <ul className="tab-bill-lines" aria-label="Bill">
            {(bill.bill?.lines || []).filter((l) => l.code !== "items").map((l) => (
              <li key={l.code} className={l.code === "total" ? "is-total" : ""}>
                <span>{l.label}</span>
                <span>{money(l.amount)}</span>
              </li>
            ))}
          </ul>
          {bill.comboSavings > 0 && <p className="combo-saving">Combo savings {money(bill.comboSavings)}</p>}
          {bill.paymentStatus === "paid" ? (
            <p className="tab-note" role="status">Paid. Thank you!</p>
          ) : atCounter ? (
            <p className="tab-note" role="status">
              A staff member will bring your bill. At the counter, say <strong>Table {bill.tableNo}</strong> and bill <strong>{bill.billId}</strong>.
            </p>
          ) : (
            <div className="tab-actions">
              <button type="button" className="tab-btn" onClick={() => setPaying(true)}>Pay online</button>
              <button
                type="button"
                className="tab-btn is-quiet"
                onClick={async () => {
                  try { await requestBill(sid); } catch { /* the bill exists; staff see the tab either way */ }
                  setAtCounter(true);
                }}
              >
                Pay at counter
              </button>
            </div>
          )}
        </>
      )}
      <button type="button" className="tab-link" onClick={() => navigate("/tab")}>Back to my tab</button>
    </div>
  );
}

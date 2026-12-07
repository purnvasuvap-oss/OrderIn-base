// Maroon pay-later tables: "My tab". The rounds everyone at the table
// ordered, who ordered each, combos with what is in them, and an estimated
// total. Add more, call the waiter, ask for the bill, or pay now.
import React, { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { doc, onSnapshot } from "firebase/firestore";
import { db } from "../firebaseConfig";
import { APP_RESTAURANT_ID } from "../config/appRestaurant";
import { readTab, onTabChange, onPostpaidTab, requestBill, answerJoin, clearTab } from "./tabSession";
import { roundsOf, estimatedTotal, roundCounts, money, holdText } from "./tabView";
import { sendServiceRequest } from "../utils/serviceRequests";
import { safeGetUser } from "../utils/userStorage";
import notify from "../utils/notify";
import "./Tab.css";
import "../components/ComboBuilder/ComboBuilder.css";

export function RoundCard({ order }) {
  const hold = holdText(order.tabHold);
  const cancelled = !roundCounts(order);
  return (
    <li className="tab-round" aria-label={`Round ${order.round}`}>
      <div className="tab-round__head">
        <span>
          Round {order.round} <span className="tab-round__who">· Ordered by {order.orderedByName || "Guest"}</span>
        </span>
        {cancelled ? <span className="tab-round__tag">Cancelled</span> : hold && <span className="tab-round__tag">{hold}</span>}
      </div>
      <ul className="tab-lines">
        {(order.items || []).map((it, i) => (
          <li key={i} className={it.voided || cancelled ? "is-void" : ""}>
            <span>
              {it.quantity} × {it.name}
              {it.kind === "combo" && (
                <ul className="combo-subitems" aria-label={`In ${it.name}`}>
                  {(it.combo?.items || []).map((sub, j) => (
                    <li key={j}>{Number(sub.quantity) > 1 ? `${sub.quantity} × ` : ""}{sub.name}</li>
                  ))}
                </ul>
              )}
            </span>
            <span>{money((Number(it.effectivePrice ?? it.price) || 0) * (Number(it.quantity) || 0))}</span>
          </li>
        ))}
      </ul>
    </li>
  );
}

export default function MyTab() {
  const navigate = useNavigate();
  const [tab, setTab] = useState(readTab);
  const [session, setSession] = useState(null);
  const [orders, setOrders] = useState({});
  const [busy, setBusy] = useState("");
  useEffect(() => onTabChange(() => setTab(readTab())), []);

  const sid = onPostpaidTab(tab) ? tab.sessionId : null;
  useEffect(() => {
    if (!sid) return undefined;
    return onSnapshot(
      doc(db, "Restaurant", APP_RESTAURANT_ID, "tableSessions", sid),
      (snap) => setSession(snap.exists() ? snap.data() : null),
      () => setSession(null),
    );
  }, [sid]);

  const orderIds = useMemo(() => (Array.isArray(session?.orderIds) ? session.orderIds : []), [session]);
  useEffect(() => {
    const stops = orderIds.map((id) => onSnapshot(
      doc(db, "Restaurant", APP_RESTAURANT_ID, "orders", id),
      (snap) => setOrders((prev) => ({ ...prev, [id]: snap.exists() ? { id, ...snap.data() } : null })),
      () => {},
    ));
    return () => stops.forEach((stop) => stop && stop());
  }, [orderIds.join("|")]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!sid) {
    return (
      <div className="tab-page">
        <h1>My tab</h1>
        <p className="tab-page__sub">You are not on a pay-later table. Scan the QR code on your table to start one.</p>
        <button type="button" className="tab-btn" onClick={() => navigate("/menu")}>Back to the menu</button>
      </div>
    );
  }

  const rounds = roundsOf(orderIds.map((id) => orders[id]));
  const estimate = estimatedTotal(rounds);
  const status = session?.status || "open";
  const user = safeGetUser();
  const joins = Object.entries(session?.pendingJoins || {});
  const closed = ["closed", "walkout", "abandoned"].includes(status);

  const act = async (name, fn) => {
    setBusy(name);
    try { await fn(); } catch (err) { notify(err?.message || "Something went wrong. Please ask the staff.", "error"); } finally { setBusy(""); }
  };

  return (
    <div className="tab-page">
      <h1>My tab · Table {session?.tableNo || tab.tableNo}</h1>
      <p className="tab-page__sub">Order as you go and pay once at the end.</p>
      {session && session.approved !== true && <p className="tab-note" role="status">The staff will open your table in a moment. Your first order goes to the kitchen once they do.</p>}
      {status === "bill_requested" && <p className="tab-note" role="status">You asked for the bill. A staff member is on the way.</p>}
      {status === "paid" && <p className="tab-note" role="status">Paid. Thank you!</p>}
      {closed && (
        <p className="tab-note" role="status">
          This table is closed.{" "}
          <button type="button" className="tab-link" onClick={() => { clearTab(); navigate("/menu"); }}>Start again</button>
        </p>
      )}

      {joins.length > 0 && session?.ownerPhone === user?.phone && (
        <div className="tab-joins" aria-label="Asking to join">
          <strong>Asking to join your table</strong>
          <ul>
            {joins.map(([phone, req]) => (
              <li key={phone}>
                <span>{req?.name || "Guest"}</span>
                <span>
                  <button type="button" className="tab-btn" disabled={!!busy} onClick={() => act("join", () => answerJoin(sid, phone, true))}>Let in</button>{" "}
                  <button type="button" className="tab-btn is-quiet" disabled={!!busy} onClick={() => act("join", () => answerJoin(sid, phone, false))}>No</button>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {rounds.length === 0 ? (
        <p>Nothing ordered yet.</p>
      ) : (
        <ol className="tab-rounds">{rounds.map((o) => <RoundCard key={o.id} order={o} />)}</ol>
      )}

      <div className="tab-total">
        <span>Estimated total</span>
        <strong data-testid="tab-estimate">{money(estimate)}</strong>
      </div>
      <p className="tab-total__hint">Charges and the platform charge are added once, on the final bill.</p>

      {!closed && status !== "paid" && (
        <div className="tab-actions">
          <button type="button" className="tab-btn is-quiet" disabled={status === "billed"} onClick={() => navigate("/menu")}>Add more</button>
          <button
            type="button"
            className="tab-btn is-quiet"
            disabled={!!busy}
            onClick={() => act("waiter", async () => {
              await sendServiceRequest(db, APP_RESTAURANT_ID, { table: session?.tableNo || tab.tableNo, type: "waiter", phone: user?.phone || null });
              notify("A waiter is on the way.", "success");
            })}
          >
            Call waiter
          </button>
          <button
            type="button"
            className="tab-btn is-quiet"
            disabled={!!busy || rounds.length === 0 || status !== "open"}
            onClick={() => act("bill", () => requestBill(sid))}
          >
            Ask for the bill
          </button>
          <button type="button" className="tab-btn" disabled={rounds.length === 0} onClick={() => navigate("/bill?tab=1")}>Pay now</button>
        </div>
      )}
    </div>
  );
}

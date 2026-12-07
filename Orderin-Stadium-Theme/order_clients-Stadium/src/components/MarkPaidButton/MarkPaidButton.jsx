// GENERATED from shared/staff/MarkPaidButton.jsx by scripts/sync-shared.js. Do not edit this copy.

// Source: shared/staff/MarkPaidButton.jsx (synced into each staff app).
// Staff mark an unpaid order paid at the counter (TODO B4). Goes through
// order-functions markOrderPaid, never a browser write: the server bills it
// for the method used (cash rounds to the rupee) and records the platform
// charge the restaurant owes. Shown only when VITE_ORDER_API=server.
import React, { useState } from "react";
import { app } from "../../firebase";
import { APP_RESTAURANT_ID } from "../../config/appRestaurant";
import { markOrderPaidOnServer, orderFunctionError, staffServerOrdersEnabled } from "../../utils/orderFunctions";

// Same checks as markOrderPaid on the server: only orders the server placed
// (older browser-placed orders are refused there), unpaid and not cancelled.
export const canMarkPaid = (order) =>
  Boolean(order?.id)
  && order.placedBy === "server"
  && String(order.paymentStatus || "").toLowerCase() === "unpaid"
  && !["cancelled", "rejected"].includes(String(order.status || "").toLowerCase());

export default function MarkPaidButton({ order, className = "items-list-btn", rid = APP_RESTAURANT_ID }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);

  if (!staffServerOrdersEnabled() || !canMarkPaid(order)) return null;
  const label = order.displayOrderId || order.id;

  const pay = async (paymentMethod) => {
    setBusy(true);
    setMessage(null);
    try {
      await markOrderPaidOnServer({ app, rid, orderId: order.id, paymentMethod });
      setMessage({ tone: "ok", text: `Marked paid (${paymentMethod}).` });
      setOpen(false);
    } catch (err) {
      setMessage({ tone: "error", text: orderFunctionError(err) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <span className="mark-paid">
      {!open ? (
        <button type="button" className={className} onClick={() => setOpen(true)} aria-label={`Mark order ${label} paid`}>
          Mark paid
        </button>
      ) : (
        <span role="group" aria-label={`How was order ${label} paid?`}>
          <button type="button" className={className} disabled={busy} onClick={() => pay("Cash")}>Cash</button>
          <button type="button" className={className} disabled={busy} onClick={() => pay("Card")}>Card</button>
          <button type="button" className={className} disabled={busy} onClick={() => setOpen(false)}>Cancel</button>
        </span>
      )}
      {message && (
        <span role={message.tone === "error" ? "alert" : "status"} style={{ display: "block", fontSize: 12, color: message.tone === "error" ? "#b91c1c" : "#15803d" }}>
          {message.text}
        </span>
      )}
    </span>
  );
}

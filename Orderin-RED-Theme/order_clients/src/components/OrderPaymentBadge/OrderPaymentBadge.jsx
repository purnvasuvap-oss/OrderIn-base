// GENERATED from shared/staff/OrderPaymentBadge.jsx by scripts/sync-shared.js. Do not edit this copy.

/**
 * Staff /orders: how an order stands for payment, on the row itself, so a
 * cashier without the Finance PIN can give the diner their counter code.
 * Source: shared/staff/OrderPaymentBadge.jsx.
 *
 *   Paid ₹85.00 · Cash
 *   Unpaid · Cash · #1234     (the code shows only while unpaid)
 *   On tab                    (a round on a pay-later table tab)
 */
import "./OrderPaymentBadge.css";

const money = (n) => `₹${(Number(n) || 0).toFixed(2)}`;

export const paymentState = (order) => {
  const s = String(order?.paymentStatus || "").toLowerCase().trim();
  if (s === "paid" || s === "manual") return "paid";
  if (s === "on_tab") return "tab";
  return "unpaid";
};

export default function OrderPaymentBadge({ order }) {
  if (!order || order.isAggregator) return null;
  const state = paymentState(order);
  const method = order.paymentType && order.paymentType !== "Unknown" ? order.paymentType : "";
  const code = String(order.verificationCode ?? "").trim();
  const showCode = state === "unpaid" && code && code !== "-";
  const label = state === "paid"
    ? `Paid ${money(order.paidAmount || order.totalCost)}`
    : state === "tab" ? "On tab" : "Unpaid";
  return (
    <div className="opay" data-state={state}>
      <span className={`opay-badge ${state}`}>{label}</span>
      {method && state !== "tab" && <span className="opay-chip">{method}</span>}
      {showCode && <span className="opay-code" title="Counter code: the diner types this to confirm payment">#{code}</span>}
    </div>
  );
}

/** Accept / Reject for an order still waiting for the restaurant. */
export function AcceptRejectButtons({ order, busy, busyAction = null, onAccept, onReject }) {
  // busyAction: "accept" | "reject" while that write runs, so the button says
  // what is happening (it can take a while); both buttons stay disabled.
  const working = busy || Boolean(busyAction);
  const spinner = <span className="ar-spinner" aria-hidden="true" />;
  return (
    <span className="ar-btns" aria-busy={working || undefined}>
      <button type="button" className="ar-btn accept" disabled={working} onClick={() => onAccept(order)}>
        {busyAction === "accept" ? <>{spinner}Accepting…</> : busy && !busyAction ? "Working…" : "Accept"}
      </button>
      <button type="button" className="ar-btn reject" disabled={working} onClick={() => onReject(order)}>
        {busyAction === "reject" ? <>{spinner}Rejecting…</> : "Reject"}
      </button>
    </span>
  );
}

// GENERATED from shared/staff/BillTaxLines.jsx by scripts/sync-shared.js. Do not edit this copy.

/**
 * Finance → order cell: what sits between Subtotal and Total. Server orders
 * carry their bill lines, so the platform charge, its GST and the cash
 * round-off show as their own lines. Older orders keep the single "Tax" line.
 * Source: shared/staff/BillTaxLines.jsx.
 */
const SKIP = new Set(["items", "total"]);

// The server saves each line as { code, label, amount } in rupees
// (shared/billing/billing.mjs). Reading only `minor` showed ₹0.00.
const lineAmount = (l) => {
  if (!l) return NaN;
  if (l.amount !== undefined && l.amount !== null && l.amount !== "") return Number(l.amount);
  if (l.minor !== undefined && l.minor !== null) return Number(l.minor) / 100;
  return NaN;
};

export const billExtraLines = (order) => {
  const lines = Array.isArray(order?.bill?.lines) ? order.bill.lines : null;
  if (!lines || !lines.length) return null;
  return lines
    .map((l) => ({ code: String(l?.code || ""), label: String(l?.label || ""), amount: lineAmount(l) }))
    .filter((l) => !SKIP.has(l.code) && Number.isFinite(l.amount) && l.amount !== 0);
};

// Colours come from the page when it sets them (dark Finance tables), else grey and black.
const rowStyle = { fontSize: "12px", color: "var(--fin-muted, #666)" };
const valueStyle = { fontWeight: "700", color: "var(--fin-strong, #000)" };

export default function BillTaxLines({ order, formatCurrency }) {
  const fmt = (n) => (formatCurrency ? formatCurrency(n) : (Number(n) || 0).toFixed(2));
  const lines = billExtraLines(order);
  if (!lines) {
    return (
      <div style={rowStyle}>
        Tax: <span style={valueStyle}>₹{fmt(order?.tax)}</span>
      </div>
    );
  }
  return lines.map((l) => (
    <div style={rowStyle} key={l.code + l.label}>
      {l.label}: <span style={valueStyle}>{l.amount < 0 ? "-" : ""}₹{fmt(Math.abs(l.amount))}</span>
    </div>
  ));
}

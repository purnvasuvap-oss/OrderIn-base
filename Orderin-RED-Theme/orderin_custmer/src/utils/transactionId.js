// GENERATED from shared/ui/transactionId.js by scripts/sync-shared.js. Do not edit this copy.

// The Transaction ID printed on a bill. Shared by the diner and staff apps
// (source: shared/ui/transactionId.js; run scripts/sync-shared.js).
//
// Worked out from data the server keeps on the order, so every device, a
// cleared browser and a reprint all show the same ID:
//   1. the Razorpay payment id (online payments);
//   2. otherwise the tax invoice number;
//   3. otherwise METHOD-<order id>, e.g. CASH-ORD-1012.
// Never the counter code, and never random.
export function transactionIdFor(order, method) {
  const payId = order?.razorpayPaymentId || order?.paymentDetails?.razorpay_payment_id;
  if (payId) return String(payId);
  const invoiceNo = order?.invoice?.no || order?.invoice?.number;
  if (invoiceNo) return String(invoiceNo);
  const prefix = String(method || order?.paymentMethod || order?.paymentType || "TX")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "") || "TX";
  return `${prefix}-${order?.id ?? "UNKNOWN"}`;
}

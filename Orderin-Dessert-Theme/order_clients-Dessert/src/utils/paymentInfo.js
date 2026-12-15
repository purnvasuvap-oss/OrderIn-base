// GENERATED from shared/staff/paymentInfo.js by scripts/sync-shared.js. Do not edit this copy.

// Payment facts for one order, as the staff apps show them (Orders, Finance,
// bills). Synced into each staff app's src/utils by scripts/sync-shared.js;
// edit it here. One copy, so the 7 apps cannot drift again (10 Dec recheck:
// Finance showed "Paid ₹0.00" on paid counter orders in 6 apps, and unpaid
// orders with no method yet were labelled "Card").
import { counterCodeFor } from "./counterCodes";

export const derivePaymentInfo = (order) => {
  const normalizedRazorpayStatus = String(order.razorpayStatus || "").toLowerCase().trim();
  const hasRazorpaySync =
    Boolean(order.razorpayPaymentId) ||
    Boolean(order.razorpayOrderId) ||
    Boolean(order.razorpayMethod) ||
    Boolean(order.razorpayAmount) ||
    Boolean(normalizedRazorpayStatus);

  // Possible fields in different writes: paymentMethod, paymentType, paymentMethodType, method, paymentMode
  // Also check nested payment objects (order.payment, order.transaction, order.card)
  const nestedPaymentMethod = (order.payment && (order.payment.method || order.payment.type || order.payment.paymentMethod)) ||
    (order.transaction && (order.transaction.method || order.transaction.type)) ||
    (order.card && (order.card.type || order.card.brand));
  const rawMethod = (
    order.paymentMethod ||
    order.PaymentMethod ||
    order.paymentType ||
    order.OnlinePayMethod ||
    order.razorpayMethod ||
    (hasRazorpaySync ? "Online" : "") ||
    order.method ||
    order.payment_mode ||
    order.paymentMode ||
    nestedPaymentMethod ||
    ""
  ).toString();
  const rawStatus = (order.paymentStatus || order.payment_status || order.razorpayStatus || "").toString();
  const rawPaidAmount = Number(
    (order.paidAmount !== undefined && order.paidAmount !== null) ? order.paidAmount :
    (order.paidAmountValue !== undefined && order.paidAmountValue !== null) ? order.paidAmountValue :
    (order.paid !== undefined && order.paid !== null) ? order.paid :
    (order.amountPaid !== undefined && order.amountPaid !== null) ? order.amountPaid :
    (order.razorpayAmount !== undefined && order.razorpayAmount !== null) ? order.razorpayAmount :
    0
  ) || 0;
  const verificationCode = order.verificationCode || counterCodeFor(order.id) || order.code || order.txnRef || order.transactionId || "";

  // Normalize payment type into a small set
  const methodLower = rawMethod.toLowerCase();
  let paymentType = "Unknown";
  
  // Check if it's a manual order first
  if (methodLower.includes("manual")) {
    paymentType = "Manual";
  } else if (!methodLower) {
    // If nothing present, try to infer from paymentStatus or flags
    if (rawStatus.toLowerCase().includes("card") || order.cardLast4 || (order.card && (order.card.last4 || order.card.brand))) paymentType = "Card";
    else if (order.payment && (order.payment.cardToken || order.payment.last4 || order.payment.cardLast4)) paymentType = "Card";
    else if (String(order.OnlinePayMethod || "").toLowerCase().includes("upi")) paymentType = "UPI";
    else if (rawStatus.toLowerCase().includes("manual")) paymentType = "Manual";
  } else if (methodLower.includes("card") || methodLower.includes("visa") || methodLower.includes("master") || methodLower.includes("rupay")) {
    paymentType = "Card";
  } else if (methodLower.includes("upi") || methodLower.includes("google") || methodLower.includes("paytm") || methodLower.includes("phonepe")) {
    paymentType = "UPI";
  } else if (methodLower.includes("cash")) {
    paymentType = "Cash";
  } else if (methodLower.includes("wallet") || methodLower.includes("online") || methodLower.includes("netbanking") || methodLower.includes("gateway")) {
    paymentType = "Online";
  } else {
    // fallback: use raw but capitalized
    paymentType = rawMethod ? rawMethod.charAt(0).toUpperCase() + rawMethod.slice(1) : "Unknown";
  }

  // Normalize status
  let paymentStatus = "unknown";
  if (rawStatus) {
    const s = rawStatus.toLowerCase().trim();
    // Check for explicit negative statuses first to avoid matching 'paid' inside 'unpaid'
    if (s.includes("manual")) {
      paymentStatus = "manual";
    } else if (s.includes("unpaid") || s.includes("pending") ) {
      paymentStatus = "unpaid";
    } else if (s.includes("failed") || s.includes("error") ) {
      paymentStatus = "failed";
    } else if (s === "paid" || /\bpaid\b/.test(s) || s === "success" || s === "completed" || s === "captured") {
      paymentStatus = "paid";
    } else {
      paymentStatus = s;
    }
  } else {
    // infer from paid amount
    if (rawPaidAmount > 0 || normalizedRazorpayStatus === "captured") paymentStatus = "paid";
    else if (verificationCode) paymentStatus = "unpaid";
    else paymentStatus = "unknown";
  }

  // Cash / Card / Manual orders are only ever recorded once payment has
  // already been collected at the counter, so their Firestore records
  // rarely carry an explicit paidAmount field. Fall back to the order's
  // own total so the "Paid" figure matches "Cost" instead of showing ₹0.
  // Server orders paid by counter code or marked paid by staff never carry
  // paidAmount either (Finance showed "Paid ₹0.00"), whatever the method.
  const isCounterCollected = paymentStatus === "paid" || paymentStatus === "manual";
  let effectivePaidAmount = rawPaidAmount;
  if (isCounterCollected && effectivePaidAmount <= 0) {
    const orderTotalFallback = Number(
      String(order.totalCost ?? order.total ?? order.amount ?? 0).replace(/[^0-9.-]+/g, "")
    );
    effectivePaidAmount = isNaN(orderTotalFallback) ? 0 : orderTotalFallback;
  }

  // Determine what to display in the 'Paid' column
  let paidDisplay = "-";
  if (paymentStatus === "manual") {
    paidDisplay = effectivePaidAmount > 0 ? `₹${effectivePaidAmount.toFixed(2)}` : "Manual Order";
  } else if (paymentStatus === "paid") {
    // show Paid or the paid amount if available
    paidDisplay = effectivePaidAmount > 0 ? `₹${effectivePaidAmount.toFixed ? effectivePaidAmount.toFixed(2) : effectivePaidAmount}` : "Paid";
  } else if (verificationCode) {
    paidDisplay = verificationCode;
  } else if (paymentStatus === "failed") {
    paidDisplay = "Failed";
  } else if (paymentType && paymentType !== "Unknown") {
    // show paymentType as fallback
    paidDisplay = paymentType;
  }

  // An unpaid confirm-first order has no method until the diner picks one:
  // say so instead of guessing a method.
  if (paymentType === "Unknown" && paymentStatus !== "paid" && paymentStatus !== "manual") {
    paymentType = "Not chosen yet";
  }

  return {
    paymentType,
    paymentStatus,
    paidDisplay,
    paidAmount: effectivePaidAmount,
    // One-time code: never shown again once the order is paid.
    verificationCode: paymentStatus === "paid" ? "" : verificationCode,
  };
};

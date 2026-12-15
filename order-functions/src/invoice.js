'use strict';

/**
 * Tax invoice numbers (TODO F1): gap-free, per restaurant, per financial year.
 *
 * The counter is Restaurant/{rid}/invoiceCounters/{FY} = { next, updatedAt }.
 * A number is taken in the SAME transaction that marks an order paid, so a
 * number is used only if the payment is saved, and two payments can never get
 * the same number. Orders that are never paid never get one, so there are no
 * gaps. The seller's details are copied onto the order with the number: an
 * invoice does not change if the settings change later.
 *
 * Firestore transactions must do all reads before any write: call
 * prepareInvoice() with the other reads, then assign() when marking paid.
 *
 * Not covered: POS bills saved offline by the POS app (they never pass through
 * these functions). See Docs/handover/02-razorpay.md.
 */

/**
 * @param tx      Firestore transaction
 * @param rest    Restaurant/{rid} document reference
 * @param config  normalized billing config (engine.normalizeBillingConfig)
 * @param engine  billing engine module
 * @param t       time of payment (ms)
 * @returns {{ assign: (order) => object }}  fields to merge into the order ({} when off)
 */
async function prepareInvoice(tx, rest, config, engine, t) {
  const inv = config?.invoice;
  if (!inv || !inv.enabled) return { assign: () => ({}) };
  const fy = engine.financialYear(t, inv);
  const ref = rest.collection('invoiceCounters').doc(fy);
  const snap = await tx.get(ref);
  let next = snap.exists ? Math.max(1, Math.floor(Number(snap.data().next) || 1)) : 1;
  return {
    assign(order) {
      if (order?.invoice?.no) return {};
      const seq = next;
      next += 1;
      tx.set(ref, { next, fy, updatedAt: new Date(t) }, { merge: true });
      return {
        invoice: {
          no: engine.formatInvoiceNo(inv.prefix, fy, seq),
          fy,
          seq,
          issuedAt: new Date(t).toISOString(),
          legalName: inv.legalName,
          address: inv.address,
          taxIdLabel: inv.taxIdLabel,
          taxId: inv.taxId,
          licenceLabel: inv.licenceLabel,
          licence: inv.licence,
          codeLabel: inv.codeLabel,
          code: inv.code,
        },
      };
    },
  };
}

/** The restaurant's billing config, normalized. */
async function readBillingConfig(rest, engine) {
  const snap = await rest.collection('settings').doc('billing').get();
  return engine.normalizeBillingConfig(snap.exists ? snap.data() : engine.DEFAULT_BILLING_CONFIG);
}

module.exports = { prepareInvoice, readBillingConfig };

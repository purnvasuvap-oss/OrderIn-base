// GENERATED from shared/payments/razorpayFunctions.js by scripts/sync-shared.js. Do not edit this copy.

/**
 * Razorpay settlement sync, one copy for every staff app's functions/
 * (TODO E1). scripts/sync-shared.js copies this file to
 * <app>/functions/razorpay.js; functions/index.js calls
 * registerRazorpayFunctions(exports).
 *
 * Checkout does not run here any more (TODO A7): the old browser-facing
 * createRazorpayOrder / verifyRazorpayPayment, which trusted amounts and the
 * Route split sent by the browser, and the hard-coded ROUTE_LINKED_ACCOUNTS
 * are gone. order-functions createPaymentOrder / confirmOnlinePayment create
 * and verify every payment from the server's own bill, with payout accounts
 * from Restaurant/{rid}/private/payments, and add each verified payment to
 * razorpaySettlementQueue, which the daily sync below works through.
 */
const functions = require('firebase-functions/v1');
const admin = require('firebase-admin');
const crypto = require('crypto');
const axios = require('axios');

// BILLING GUARD:
// Keep Cloud Functions limited to Razorpay/payment work only.
// Do not add App Engine, Cloud SQL, Data Connect, broad API wrappers, or
// non-payment background functions here without an explicit billing review.

if (!admin.apps.length) {
  admin.initializeApp();
}

const { defineSecret } = require('firebase-functions/params');

// Razorpay credentials (rotated on 19 Nov 2026 after the old key leaked; see
// to_check.md P0 #1).
// - The key SECRET lives only in Google Secret Manager. It must never be
//   written in this file or anywhere else in the repo. Set it once with:
//     firebase functions:secrets:set RAZORPAY_KEY_SECRET
//   Functions that use it declare it via runWith({ secrets: [...] }), which
//   makes it available as process.env.RAZORPAY_KEY_SECRET at runtime.
// - The key ID is public (Razorpay shows it to every payer at checkout), but
//   it is still kept out of the repo, in razorpay-config/razorpay.env.
const RAZORPAY_KEY_SECRET_PARAM = defineSecret('RAZORPAY_KEY_SECRET');
// The key ID comes from functions/.env (RAZORPAY_KEY_ID), written by
// `node razorpay-config/sync.js` from the gitignored razorpay-config/razorpay.env.
// It is never written in source. See razorpay-config/README.md.

// SHA-256 of credentials that were rotated out. They are refused even if they
// are still set in an old environment or config.
const REMOVED_RAZORPAY_VALUE_HASHES = new Set([
  '0931028ec556aa2d2e65c4c604da9200517b5718df04eedc1cb5b735422b7b44',
  '44f9000b54b1b661e4c2f7fa84aba1cd840827fe6731a99c17fb9a06ce00487b',
  '5ca78057b244c038bb49153a4de84aac79111cf0002431180550d0d1688b877d',
  'a443ef9fd2b910fe9144da97c207ace0e887f77c197899914559a721838cbe06',
]);
const isRemovedRazorpayValue = (value) =>
  REMOVED_RAZORPAY_VALUE_HASHES.has(crypto.createHash('sha256').update(String(value)).digest('hex'));
const firstUsableCredential = (...values) => values.find((value) => value && !isRemovedRazorpayValue(value)) || '';
const getRazorpayKeyId = () => firstUsableCredential(process.env.RAZORPAY_KEY_ID);
const getRazorpayKeySecret = () => firstUsableCredential(process.env.RAZORPAY_KEY_SECRET);
const RAZORPAY_SECRETS = { secrets: [RAZORPAY_KEY_SECRET_PARAM] };

const ALLOWED_ORIGINS = (
  process.env.ALLOWED_ORIGINS || 'https://orderin-olive-cstmr.web.app'
)
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

const setCorsHeaders = (req, res) => {
  const origin = req.get('Origin');
  if (origin && ALLOWED_ORIGINS.includes(origin)) {
    res.set('Access-Control-Allow-Origin', origin);
  }
  res.set('Vary', 'Origin');
  res.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.set('Access-Control-Allow-Headers', 'Content-Type, Authorization');
};

const toRupees = (value) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed / 100 : undefined;
};

const toIsoFromUnixSeconds = (value) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? new Date(parsed * 1000).toISOString() : undefined;
};

const addBusinessDays = (date, days) => {
  const result = new Date(date);
  let remaining = days;

  while (remaining > 0) {
    result.setDate(result.getDate() + 1);
    const day = result.getDay();
    if (day !== 0 && day !== 6) remaining -= 1;
  }

  return result;
};

const getEstimatedSettlementIso = (paymentData = {}) => {
  const sourceTimestamp = Number(paymentData.captured_at || paymentData.created_at);
  if (!Number.isFinite(sourceTimestamp)) return undefined;
  return addBusinessDays(new Date(sourceTimestamp * 1000), 2).toISOString();
};

const removeUndefined = (value) => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return value;
  }

  return Object.fromEntries(
    Object.entries(value).filter(([, entryValue]) => entryValue !== undefined)
  );
};

const valueOrExisting = (nextValue, existingValue) => {
  if (nextValue === undefined || nextValue === null || nextValue === '') {
    return existingValue;
  }

  return nextValue;
};

const getOrderContext = (payload = {}) => {
  const notes = payload.notes || {};

  return {
    restaurantId: payload.restaurantId || notes.restaurantId || notes.restaurant_id,
    customerPhone: payload.customerPhone || notes.customerPhone || notes.customer_phone || payload.contact || notes.contact,
    orderId: payload.orderId || notes.orderId || notes.order_id || payload.receipt || notes.receipt,
  };
};

const getCustomerPhoneCandidates = (customerPhone) => {
  const raw = String(customerPhone || '').trim();
  if (!raw) {
    return [];
  }

  const digits = raw.replace(/\D/g, '');
  const candidates = [raw];

  if (raw.startsWith('+')) {
    candidates.push(raw.slice(1));
  } else {
    candidates.push(`+${raw}`);
  }

  if (digits.length === 10) {
    candidates.push(`+91${digits}`, `91${digits}`, digits);
  } else if (digits.length === 12 && digits.startsWith('91')) {
    candidates.push(`+${digits}`, digits, digits.slice(2));
  }

  return [...new Set(candidates.filter(Boolean))];
};

const getPrimaryTransfer = (transferCollection) => {
  const items = Array.isArray(transferCollection?.items)
    ? transferCollection.items
    : Array.isArray(transferCollection)
      ? transferCollection
      : [];

  return items.find((transfer) => transfer && typeof transfer === 'object') || null;
};

const getTransferSettlementId = (transfer) =>
  transfer?.recipient_settlement_id || transfer?.recipient_settlement?.id || null;

const resolveTransferSettlement = async (transfer) => {
  if (!transfer || typeof transfer !== 'object') {
    return null;
  }

  const embeddedSettlement = transfer.recipient_settlement;
  if (embeddedSettlement && typeof embeddedSettlement === 'object') {
    return embeddedSettlement;
  }

  return fetchSettlementById(getTransferSettlementId(transfer), transfer.recipient || transfer.account);
};

const buildRazorpayReconciliation = async (paymentData, settlementData, source, transferCollection = null) => {
  const primaryTransfer = getPrimaryTransfer(transferCollection);
  const recipientSettlement = await resolveTransferSettlement(primaryTransfer);
  const transferSettlementId = getTransferSettlementId(primaryTransfer) || recipientSettlement?.id;
  const transferSettlementCreatedAt = toIsoFromUnixSeconds(recipientSettlement?.created_at);
  const razorpayAmount = toRupees(paymentData.amount);
  const routeTransferAmount = toRupees(primaryTransfer?.amount);
  const routePlatformGrossAmount =
    razorpayAmount !== undefined && routeTransferAmount !== undefined
      ? Math.max(razorpayAmount - routeTransferAmount, 0)
      : undefined;
  const razorpayFeeAmount = toRupees(paymentData.fee);
  const routePlatformNetAmount =
    routePlatformGrossAmount !== undefined && razorpayFeeAmount !== undefined
      ? Math.max(routePlatformGrossAmount - razorpayFeeAmount, 0)
      : undefined;
  const razorpaySettlementAmount = toRupees(settlementData?.amount);

  return removeUndefined({
    paymentTimestamp: new Date().toISOString(),
    razorpayOrderId: paymentData.order_id,
    razorpayPaymentId: paymentData.id,
    razorpaySignature: undefined,
    razorpayMethod: paymentData.method,
    razorpayStatus: paymentData.status,
    razorpayAmount,
    razorpayCurrency: paymentData.currency,
    razorpayCapturedAt: toIsoFromUnixSeconds(paymentData.created_at),
    razorpayFeeAmount,
    razorpayTaxAmount: toRupees(paymentData.tax),
    razorpaySettlementId: settlementData?.id || paymentData.settlement_id,
    razorpaySettlementStatus: settlementData?.status,
    razorpaySettlementAmount,
    razorpaySettlementUtr: settlementData?.utr,
    razorpaySettlementCreatedAt: toIsoFromUnixSeconds(settlementData?.created_at),
    razorpaySettlementExpectedAt: toIsoFromUnixSeconds(settlementData?.created_at) || getEstimatedSettlementIso(paymentData),
    razorpayTransferId: primaryTransfer?.id,
    razorpayTransferStatus: primaryTransfer?.status || primaryTransfer?.transfer_status,
    razorpayTransferSettlementStatus: recipientSettlement?.status || primaryTransfer?.settlement_status,
    razorpayTransferSettlementId: transferSettlementId,
    razorpayTransferSettlementCreatedAt: transferSettlementCreatedAt,
    razorpayTransferSettlementExpectedAt: transferSettlementCreatedAt || getEstimatedSettlementIso(paymentData),
    razorpayTransferSettlementUtr: recipientSettlement?.utr,
    razorpayTransferRecipient: primaryTransfer?.recipient,
    razorpayTransferAmount: routeTransferAmount,
    razorpayTransferCurrency: primaryTransfer?.currency,
    routePlatformGrossAmount,
    routePlatformNetAmount,
    razorpayAdminSettlementAmount: routePlatformNetAmount ?? razorpaySettlementAmount,
    razorpayRouteTransfers: Array.isArray(transferCollection?.items) ? transferCollection.items : undefined,
    razorpaySyncSource: source,
    razorpaySyncedAt: new Date().toISOString(),
  });
};

const getSettlementQueueRef = (paymentId) =>
  admin.firestore().collection('razorpaySettlementQueue').doc(paymentId);

const markQueueSettled = async (paymentId, reconciliation) => {
  await getSettlementQueueRef(paymentId).set(removeUndefined({
    status: 'settled',
    settledAt: reconciliation.razorpayTransferSettlementCreatedAt ||
      reconciliation.razorpaySettlementCreatedAt ||
      reconciliation.razorpaySyncedAt,
    adminReceivedAmount: reconciliation.razorpayAdminSettlementAmount,
    settlementUtr: reconciliation.razorpayTransferSettlementUtr || reconciliation.razorpaySettlementUtr,
    nextAttemptAt: admin.firestore.Timestamp.fromDate(new Date(Date.now() + 365 * 24 * 60 * 60 * 1000)),
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  }), { merge: true });
};

const markQueueForRetry = async (queueDoc, reason) => {
  const data = queueDoc.data() || {};
  const attempts = Number(data.attempts || 0) + 1;
  const paymentCreatedAt = data.paymentCreatedAt ? new Date(data.paymentCreatedAt) : new Date();
  const ageMs = Date.now() - paymentCreatedAt.getTime();
  const isTooOld = Number.isFinite(ageMs) && ageMs > 10 * 24 * 60 * 60 * 1000;

  await queueDoc.ref.set(removeUndefined({
    status: isTooOld ? 'manual_review' : 'pending',
    attempts,
    lastReason: reason,
    lastCheckedAt: admin.firestore.FieldValue.serverTimestamp(),
    nextAttemptAt: isTooOld
      ? admin.firestore.Timestamp.fromDate(new Date(Date.now() + 365 * 24 * 60 * 60 * 1000))
      : admin.firestore.Timestamp.fromDate(new Date(Date.now() + 12 * 60 * 60 * 1000)),
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  }), { merge: true });
};

const writeReconciliationToFirestore = async ({ restaurantId, customerPhone, orderId, reconciliation }) => {
  if (!restaurantId || !customerPhone || !orderId) {
    return { updated: false, reason: 'missing_order_context' };
  }

  let customerRef = null;
  let customerSnap = null;

  for (const phoneCandidate of getCustomerPhoneCandidates(customerPhone)) {
    const candidateRef = admin.firestore().doc(`Restaurant/${restaurantId}/customers/${phoneCandidate}`);
    const candidateSnap = await candidateRef.get();
    if (candidateSnap.exists) {
      customerRef = candidateRef;
      customerSnap = candidateSnap;
      break;
    }
  }

  if (!customerSnap?.exists || !customerRef) {
    return { updated: false, reason: 'customer_not_found' };
  }

  const customerData = customerSnap.data() || {};
  const pastOrders = Array.isArray(customerData.pastOrders) ? customerData.pastOrders : [];
  let didUpdate = false;

  const updatedPastOrders = pastOrders.map((order) => {
    if (!order || typeof order !== 'object') {
      return order;
    }

    const matchesOrderId = String(order.id) === String(orderId);
    const matchesRazorpayIds =
      order.razorpayPaymentId === reconciliation.razorpayPaymentId ||
      order.razorpayOrderId === reconciliation.razorpayOrderId;

    if (!matchesOrderId && !matchesRazorpayIds) {
      return order;
    }

    didUpdate = true;

    return removeUndefined({
      ...order,
      paymentStatus: reconciliation.razorpayStatus === 'captured' ? 'paid' : order.paymentStatus || 'pending',
      razorpayOrderId: valueOrExisting(reconciliation.razorpayOrderId, order.razorpayOrderId),
      razorpayPaymentId: valueOrExisting(reconciliation.razorpayPaymentId, order.razorpayPaymentId),
      razorpayMethod: valueOrExisting(reconciliation.razorpayMethod, order.razorpayMethod),
      razorpayStatus: valueOrExisting(reconciliation.razorpayStatus, order.razorpayStatus),
      razorpayAmount: valueOrExisting(reconciliation.razorpayAmount, order.razorpayAmount),
      razorpayCurrency: valueOrExisting(reconciliation.razorpayCurrency, order.razorpayCurrency),
      razorpayCapturedAt: valueOrExisting(reconciliation.razorpayCapturedAt, order.razorpayCapturedAt),
      razorpayFeeAmount: valueOrExisting(reconciliation.razorpayFeeAmount, order.razorpayFeeAmount),
      razorpayTaxAmount: valueOrExisting(reconciliation.razorpayTaxAmount, order.razorpayTaxAmount),
      razorpaySettlementId: valueOrExisting(reconciliation.razorpaySettlementId, order.razorpaySettlementId),
      razorpaySettlementStatus: valueOrExisting(reconciliation.razorpaySettlementStatus, order.razorpaySettlementStatus),
      razorpaySettlementAmount: valueOrExisting(reconciliation.razorpaySettlementAmount, order.razorpaySettlementAmount),
      razorpayAdminSettlementAmount: valueOrExisting(reconciliation.razorpayAdminSettlementAmount, order.razorpayAdminSettlementAmount),
      razorpaySettlementUtr: valueOrExisting(reconciliation.razorpaySettlementUtr, order.razorpaySettlementUtr),
      razorpaySettlementCreatedAt: valueOrExisting(reconciliation.razorpaySettlementCreatedAt, order.razorpaySettlementCreatedAt),
      razorpaySettlementExpectedAt: valueOrExisting(reconciliation.razorpaySettlementExpectedAt, order.razorpaySettlementExpectedAt),
      razorpayTransferId: valueOrExisting(reconciliation.razorpayTransferId, order.razorpayTransferId),
      razorpayTransferStatus: valueOrExisting(reconciliation.razorpayTransferStatus, order.razorpayTransferStatus),
      razorpayTransferSettlementStatus: valueOrExisting(reconciliation.razorpayTransferSettlementStatus, order.razorpayTransferSettlementStatus),
      razorpayTransferSettlementId: valueOrExisting(reconciliation.razorpayTransferSettlementId, order.razorpayTransferSettlementId),
      razorpayTransferSettlementCreatedAt: valueOrExisting(reconciliation.razorpayTransferSettlementCreatedAt, order.razorpayTransferSettlementCreatedAt),
      razorpayTransferSettlementExpectedAt: valueOrExisting(reconciliation.razorpayTransferSettlementExpectedAt, order.razorpayTransferSettlementExpectedAt),
      razorpayTransferSettlementUtr: valueOrExisting(reconciliation.razorpayTransferSettlementUtr, order.razorpayTransferSettlementUtr),
      razorpayTransferRecipient: valueOrExisting(reconciliation.razorpayTransferRecipient, order.razorpayTransferRecipient),
      razorpayTransferAmount: valueOrExisting(reconciliation.razorpayTransferAmount, order.razorpayTransferAmount),
      razorpayTransferCurrency: valueOrExisting(reconciliation.razorpayTransferCurrency, order.razorpayTransferCurrency),
      routePlatformGrossAmount: valueOrExisting(reconciliation.routePlatformGrossAmount, order.routePlatformGrossAmount),
      routePlatformNetAmount: valueOrExisting(reconciliation.routePlatformNetAmount, order.routePlatformNetAmount),
      razorpayRouteTransfers: valueOrExisting(reconciliation.razorpayRouteTransfers, order.razorpayRouteTransfers),
      razorpaySyncSource: valueOrExisting(reconciliation.razorpaySyncSource, order.razorpaySyncSource),
      razorpaySyncedAt: valueOrExisting(reconciliation.razorpaySyncedAt, order.razorpaySyncedAt),
      paymentTimestamp: order.paymentTimestamp || reconciliation.paymentTimestamp,
    });
  });

  if (!didUpdate) {
    return { updated: false, reason: 'order_not_found' };
  }

  await customerRef.update({
    pastOrders: updatedPastOrders,
  });

  return { updated: true };
};

const fetchSettlementById = async (settlementId, accountId) => {
  if (!settlementId) {
    return null;
  }

  try {
    const response = await axios.get(`https://api.razorpay.com/v1/settlements/${settlementId}`, {
      auth: {
        username: getRazorpayKeyId(),
        password: getRazorpayKeySecret(),
      },
      headers: accountId ? { 'X-Razorpay-Account': accountId } : undefined,
      timeout: 10000,
    });

    return response.data;
  } catch (error) {
    console.warn('[Razorpay] Failed to fetch settlement:', settlementId, error.message);
    return null;
  }
};

const fetchTransfersForPayment = async (paymentId) => {
  if (!paymentId) {
    return null;
  }

  try {
    const response = await axios.get(`https://api.razorpay.com/v1/payments/${paymentId}/transfers`, {
      auth: {
        username: getRazorpayKeyId(),
        password: getRazorpayKeySecret(),
      },
      params: {
        'expand[]': 'items.recipient_settlement',
      },
      timeout: 10000,
    });

    return response.data;
  } catch (error) {
    console.warn('[Razorpay] Failed to fetch payment transfers:', paymentId, error.message);
    return null;
  }
};

const handleSyncRazorpayPayment = async (req, res) => {
  try {
    const razorpayPaymentId = req.body?.razorpayPaymentId || req.body?.paymentId;

    if (!razorpayPaymentId) {
      return res.status(400).json({
        error: 'Missing razorpayPaymentId',
      });
    }

    const paymentResponse = await axios.get(`https://api.razorpay.com/v1/payments/${razorpayPaymentId}`, {
      auth: {
        username: getRazorpayKeyId(),
        password: getRazorpayKeySecret(),
      },
      timeout: 10000,
    });

    const paymentData = paymentResponse.data;
    const settlementData = await fetchSettlementById(paymentData.settlement_id);
    const transferCollection = await fetchTransfersForPayment(paymentData.id);
    const reconciliation = await buildRazorpayReconciliation(paymentData, settlementData, 'api', transferCollection);
    const context = {
      ...getOrderContext(paymentData),
      restaurantId: req.body?.restaurantId || getOrderContext(paymentData).restaurantId,
      customerPhone: req.body?.customerPhone || getOrderContext(paymentData).customerPhone,
      orderId: req.body?.orderId || getOrderContext(paymentData).orderId,
    };
    const firestoreResult = await writeReconciliationToFirestore({
      ...context,
      reconciliation,
    });

    return res.status(200).json({
      success: true,
      context,
      payment: reconciliation,
      firestore: firestoreResult,
    });
  } catch (error) {
    console.error('[syncRazorpayPayment] Error:', error.message || error);
    return res.status(500).json({
      error: 'Failed to sync Razorpay payment',
      message: error.response?.data?.description || error.message || 'Internal error',
    });
  }
};

const isReconciliationSettlementComplete = (reconciliation) => {
  const settlementStatus = String(reconciliation?.razorpaySettlementStatus || '').toLowerCase();
  const transferSettlementStatus = String(reconciliation?.razorpayTransferSettlementStatus || '').toLowerCase();
  const hasExactSettlementTime = Boolean(
    reconciliation?.razorpayTransferSettlementCreatedAt ||
      reconciliation?.razorpaySettlementCreatedAt
  );

  return hasExactSettlementTime && (
    settlementStatus.includes('processed') ||
      settlementStatus.includes('settled') ||
      transferSettlementStatus.includes('processed') ||
      transferSettlementStatus.includes('settled') ||
      Boolean(reconciliation?.razorpayTransferSettlementUtr || reconciliation?.razorpaySettlementUtr)
  );
};

const reconcileQueuedSettlement = async (queueDoc) => {
  const data = queueDoc.data() || {};
  const paymentId = data.razorpayPaymentId;

  if (!paymentId || !data.restaurantId || !data.customerPhone || !data.orderId) {
    await markQueueForRetry(queueDoc, 'missing_context');
    return { updated: false, reason: 'missing_context' };
  }

  const paymentResponse = await axios.get(`https://api.razorpay.com/v1/payments/${paymentId}`, {
    auth: {
      username: getRazorpayKeyId(),
      password: getRazorpayKeySecret(),
    },
    timeout: 10000,
  });

  const paymentData = paymentResponse.data;
  const settlementData = await fetchSettlementById(paymentData.settlement_id);
  const transferCollection = await fetchTransfersForPayment(paymentData.id);
  const reconciliation = await buildRazorpayReconciliation(paymentData, settlementData, 'scheduled', transferCollection);

  if (!isReconciliationSettlementComplete(reconciliation)) {
    await markQueueForRetry(queueDoc, 'settlement_not_ready');
    return { updated: false, reason: 'settlement_not_ready' };
  }

  const firestoreResult = await writeReconciliationToFirestore({
    restaurantId: data.restaurantId,
    customerPhone: data.customerPhone,
    orderId: data.orderId,
    reconciliation,
  });

  if (firestoreResult.updated) {
    await markQueueSettled(paymentId, reconciliation);
  } else {
    await markQueueForRetry(queueDoc, firestoreResult.reason || 'firestore_update_failed');
  }

  return firestoreResult;
};

const processDueQueueDocs = async (queueDocs, concurrency) => {
  let settled = 0;
  let pending = 0;
  let failed = 0;
  let nextIndex = 0;

  const workerCount = Math.min(Math.max(concurrency, 1), Math.max(queueDocs.length, 1));

  const runWorker = async () => {
    while (nextIndex < queueDocs.length) {
      const queueDoc = queueDocs[nextIndex];
      nextIndex += 1;

      const data = queueDoc.data() || {};
      if (data.status !== 'pending') {
        continue;
      }

      try {
        const result = await reconcileQueuedSettlement(queueDoc);
        if (result.updated) {
          settled += 1;
        } else {
          pending += 1;
        }
      } catch (error) {
        failed += 1;
        console.error('[scheduledRazorpaySettlementSync] item failed:', queueDoc.id, error.message || error);
        await markQueueForRetry(queueDoc, error.response?.data?.description || error.message || 'sync_failed');
      }
    }
  };

  await Promise.all(Array.from({ length: workerCount }, runWorker));

  return { settled, pending, failed };
};

const handleScheduledSettlementReconciliation = async () => {
  const concurrency = Number(process.env.SETTLEMENT_SYNC_CONCURRENCY || 5);
  const now = admin.firestore.Timestamp.now();
  const dueSnap = await admin.firestore()
    .collection('razorpaySettlementQueue')
    .where('nextAttemptAt', '<=', now)
    .orderBy('nextAttemptAt', 'asc')
    .get();

  const { settled, pending, failed } = await processDueQueueDocs(dueSnap.docs, concurrency);

  console.log('[scheduledRazorpaySettlementSync] complete', {
    checked: dueSnap.size,
    concurrency,
    settled,
    pending,
    failed,
  });

  return null;
};

const onRequest = (handler) => async (req, res) => {
  setCorsHeaders(req, res);

  if (req.method === 'OPTIONS') {
    res.status(204).send('');
    return;
  }

  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  if (!getRazorpayKeyId()) {
    console.error('RAZORPAY_KEY_ID is not set. Run `node razorpay-config/sync.js` before deploying functions.');
    res.status(503).json({ error: 'Online payment is not configured yet. Please pay at the counter.' });
    return;
  }

  if (!getRazorpayKeySecret()) {
    console.error('RAZORPAY_KEY_SECRET is not set in Secret Manager.');
    res.status(503).json({ error: 'Online payment is not configured yet. Please pay at the counter.' });
    return;
  }

  await handler(req, res);
};

/**
 * Adds this module's Cloud Functions to a functions/index.js exports object.
 * Checkout no longer runs here: order-functions createPaymentOrder /
 * confirmOnlinePayment create and verify every payment from the server's
 * own bill (see Docs/ROLLOUT_PAYMENTS.md).
 */
exports.registerRazorpayFunctions = (target) => {
  // Settlement sync runs once a day at 11:30 PM IST, not continuously, to keep
  // Cloud Functions costs down.
  target.scheduledRazorpaySettlementSync = functions
    .runWith({ timeoutSeconds: 540, memory: '256MB', ...RAZORPAY_SECRETS })
    .pubsub
    .schedule('30 23 * * *')
    .timeZone('Asia/Kolkata')
    .onRun(handleScheduledSettlementReconciliation);

  // The on-demand sync (nothing in the apps calls it) stays off unless
  // ENABLE_RAZORPAY_SETTLEMENT_SYNC=true is set in functions/.env.
  if (process.env.ENABLE_RAZORPAY_SETTLEMENT_SYNC === 'true') {
    target.syncRazorpayPayment = functions.runWith(RAZORPAY_SECRETS).https.onRequest(onRequest(handleSyncRazorpayPayment));
  }
};

'use strict';

/**
 * placeOrder: the customer apps send only what the diner wants (dish IDs,
 * quantities, options, payment method, table); the price, bill and order
 * number are worked out here.
 *
 * ⚠️ NOT DEPLOYED. Pending billing review (BILLING_GUARD.md). Not referenced
 * by any firebase.json. Callable only, capped at 10 instances.
 */

const functions = require('firebase-functions/v1');
const { defineSecret } = require('firebase-functions/params');
const admin = require('firebase-admin');
const { createOrderService, OrderError } = require('./src/placeOrder');
const { createPlatformDuesService } = require('./src/platformDues');
const { createTabService } = require('./src/tabs');
const { createRateLimiter } = require('./src/rateLimit');
// App Check on every callable (TODO C1); not on the webhook (Razorpay's servers) or the trigger.
const { withAppCheck } = require('./src/appCheckFunctions');
const { createOnlinePaymentService, razorpayClient } = require('./src/onlinePayment');

// Same Secret Manager secret the staff apps' Razorpay functions use.
// RAZORPAY_KEY_ID comes from order-functions/.env (node razorpay-config/sync.js).
const RAZORPAY_KEY_SECRET = defineSecret('RAZORPAY_KEY_SECRET');
const RAZORPAY_WEBHOOK_SECRET = defineSecret('RAZORPAY_WEBHOOK_SECRET');

if (!admin.apps.length) admin.initializeApp();

const REGION = 'asia-south1';
let service = null;
const getService = async () => {
  if (!service) {
    const engine = await import('./src/billingEngine.mjs');
    const combo = await import('./src/combo.mjs');
    const db = admin.firestore();
    // Diner order limits per phone and table (TODO C5).
    const limiter = createRateLimiter({ db });
    service = {
      ...createOrderService({ db, FieldValue: admin.firestore.FieldValue, engine, combo, limiter }),
      // Post-paid table tabs (tabs.js).
      ...createTabService({ db, FieldValue: admin.firestore.FieldValue, engine, limiter }),
    };
  }
  return service;
};

const callable = (method) => functions
  .region(REGION)
  .runWith(withAppCheck({ maxInstances: 10, timeoutSeconds: 30, memory: '256MB' }))
  .https.onCall(async (data, context) => {
    try {
      const { caller: _ignored, ...request } = data || {};
      return await (await getService())[method]({ ...request, caller: context.auth?.token || null });
    } catch (err) {
      if (err instanceof OrderError) throw new functions.https.HttpsError(err.code, err.message);
      functions.logger.error(`${method} failed`, { message: err?.message });
      throw new functions.https.HttpsError('internal', 'Could not save the order. Please try again.');
    }
  });

exports.placeOrder = callable('placeOrder');
// Olive: pick the payment method for an order staff have confirmed.
exports.choosePayment = callable('choosePayment');
// Cash/Card: the diner types the code the cashier read out; the server marks the order paid.
exports.confirmCounterCode = callable('confirmCounterCode');
// The diner backs out before paying: their unpaid orders are cancelled on the server.
exports.cancelUnpaidOrders = callable('cancelUnpaidOrders');
// Staff (auth-functions sign-in, claims staff + rid): a counter order priced
// on the server, and marking a Cash/Card order paid. Writes platformDues.
exports.placeStaffOrder = callable('placeStaffOrder');
exports.markOrderPaid = callable('markOrderPaid');

// Post-paid table tabs (tabs.js). Diners: open or join a table's tab with the
// key in its QR code, ask for the bill, get the bill. Staff: QR keys,
// approvals, voids, settle at the counter, close, walkout.
for (const name of [
  'getTableQrKeys', 'openOrJoinTable', 'answerJoin', 'removeMember', 'approveTab', 'approveRound',
  'cancelTabRound', 'requestBill', 'createBill', 'markBillPaid', 'closeSession', 'markWalkout',
]) exports[name] = callable(name);

// Every 2 hours (owner's decision, 2026-12-08; BILLING_GUARD.md): alerts on idle and long-open tabs, expired join requests
// and unfinished online payments, ghost tabs marked abandoned.
exports.tabWatcher = functions
  .region(REGION)
  .runWith({ maxInstances: 1, timeoutSeconds: 120, memory: '256MB' })
  .pubsub.schedule('every 2 hours')
  .timeZone('Asia/Kolkata')
  .onRun(async () => {
    const summary = await (await getService()).runTabWatcher();
    if (summary.alerts || summary.abandoned || summary.paymentsExpired) functions.logger.info('tabWatcher', summary);
    return null;
  });

// POS orders (source 'pos', synced by the POS app): when one is paid, record
// the platform charge the restaurant owes (platformDues), once per order.
exports.posOrderDues = functions
  .region(REGION)
  .runWith({ maxInstances: 10, timeoutSeconds: 30, memory: '256MB' })
  .firestore.document('Restaurant/{rid}/orders/{orderId}')
  .onWrite(async (change, context) => {
    const after = change.after.exists ? change.after.data() : null;
    if (!after) return;
    const { rid, orderId } = context.params;
    // A till order without source 'pos' (an older POS build) is never billed:
    // say so in the log, so a missing charge can be traced (full recheck, item 7).
    if (after.source !== 'pos') {
      if (after.invoiceNo && after.cashierId && !after.placedBy) functions.logger.warn('posOrderDues', { rid, orderId, reason: 'pos-order-without-source' });
      return;
    }
    if (after.sessionId) { functions.logger.info('posOrderDues', { rid, orderId, reason: 'tab' }); return; } // tab rounds: dues per bill
    try {
      const result = await (await getService()).recordPosDues({ rid, orderId, after });
      functions.logger.info('posOrderDues', { rid, orderId, paymentStatus: after.paymentStatus || null, ...result });
    } catch (err) {
      functions.logger.error('posOrderDues failed', { rid: context.params.rid, orderId: context.params.orderId, message: err?.message });
      throw err; // retried if the function is deployed with retries on
    }
  });

// Online: the /pay page sends only {rid, orderId}. The server creates the
// Razorpay order for the order's own total (Route split to the restaurant's
// linked account) and later checks the payment with Razorpay before marking
// the order paid. No sign-in needed: the server reads everything it trusts.
let payments = null;
const getPayments = async () => {
  if (!payments) {
    // The billing engine also numbers tax invoices (TODO F1).
    const engine = await import('./src/billingEngine.mjs');
    const keySecret = () => String(process.env.RAZORPAY_KEY_SECRET || '').trim();
    const keyId = () => String(process.env.RAZORPAY_KEY_ID || '').trim();
    const webhookSecret = () => String(process.env.RAZORPAY_WEBHOOK_SECRET || '').trim();
    payments = createOnlinePaymentService({
      db: admin.firestore(), keySecret, keyId, webhookSecret, razorpay: razorpayClient({ keyId, keySecret }), engine,
    });
  }
  return payments;
};
const paymentCallable = (method, failMessage) => functions
  .region(REGION)
  .runWith(withAppCheck({ maxInstances: 10, timeoutSeconds: 30, memory: '256MB', secrets: [RAZORPAY_KEY_SECRET] }))
  .https.onCall(async (data) => {
    try {
      return await (await getPayments())[method](data || {});
    } catch (err) {
      if (err instanceof OrderError) throw new functions.https.HttpsError(err.code, err.message);
      functions.logger.error(`${method} failed`, { message: err?.message });
      throw new functions.https.HttpsError('internal', failMessage);
    }
  });

exports.createPaymentOrder = paymentCallable('createPaymentOrder', 'Could not start the payment. Please try again.');
exports.confirmOnlinePayment = paymentCallable('confirmOnlinePayment', 'Could not confirm the payment. Please contact the restaurant.');

// Admins only: each restaurant's Razorpay Route linked account (server-only data).
const adminPaymentCallable = (method) => functions
  .region(REGION)
  .runWith(withAppCheck({ maxInstances: 5, timeoutSeconds: 30, memory: '256MB' }))
  .https.onCall(async (data, context) => {
    try {
      const { caller: _ignored, ...request } = data || {};
      return await (await getPayments())[method]({ ...request, caller: context.auth?.token || null });
    } catch (err) {
      if (err instanceof OrderError) throw new functions.https.HttpsError(err.code, err.message);
      functions.logger.error(`${method} failed`, { message: err?.message });
      throw new functions.https.HttpsError('internal', 'Could not save. Please try again.');
    }
  });
exports.getRouteAccount = adminPaymentCallable('getRouteAccount');
exports.setRouteAccount = adminPaymentCallable('setRouteAccount');

// Admins only: the platform charge ledger (collected online vs owed by
// restaurants), monthly statements, and "Mark settled" (TODO B4).
let platformDues = null;
const getPlatformDues = () => {
  if (!platformDues) platformDues = createPlatformDuesService({ db: admin.firestore() });
  return platformDues;
};
const adminDuesCallable = (method) => functions
  .region(REGION)
  .runWith(withAppCheck({ maxInstances: 5, timeoutSeconds: 60, memory: '256MB' }))
  .https.onCall(async (data, context) => {
    try {
      const { caller: _ignored, ...request } = data || {};
      return await getPlatformDues()[method]({ ...request, caller: context.auth?.token || null });
    } catch (err) {
      if (err instanceof OrderError) throw new functions.https.HttpsError(err.code, err.message);
      functions.logger.error(`${method} failed`, { message: err?.message });
      throw new functions.https.HttpsError('internal', 'Could not load the platform charges. Please try again.');
    }
  });
exports.platformLedger = adminDuesCallable('platformLedger');
exports.platformDuesStatement = adminDuesCallable('platformDuesStatement');
exports.settlePlatformDues = adminDuesCallable('settlePlatformDues');

// Razorpay webhook (Dashboard -> Webhooks: this function's URL, events
// payment.captured, order.paid, payment.failed and refund.processed,
// secret = RAZORPAY_WEBHOOK_SECRET). Marks orders paid with the same checks
// as confirmOnlinePayment, even when the diner closed the pay page; notes
// failed attempts; records refunds. Each event runs once (webhookEvents).
// Server to server: no CORS.
exports.razorpayWebhook = functions
  .region(REGION)
  .runWith({ maxInstances: 10, timeoutSeconds: 30, memory: '256MB', secrets: [RAZORPAY_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET] })
  .https.onRequest(async (req, res) => {
    if (req.method !== 'POST') { res.status(405).send('Method not allowed'); return; }
    try {
      const { status, result } = await (await getPayments()).handleWebhook({
        rawBody: req.rawBody ? req.rawBody.toString('utf8') : '',
        signature: req.get('X-Razorpay-Signature'),
        eventId: req.get('X-Razorpay-Event-Id'),
      });
      if (status !== 200) functions.logger.warn('razorpayWebhook refused', { status, result });
      res.status(status).json({ result });
    } catch (err) {
      functions.logger.error('razorpayWebhook failed', { message: err?.message });
      res.status(500).json({ result: 'error' }); // Razorpay retries
    }
  });

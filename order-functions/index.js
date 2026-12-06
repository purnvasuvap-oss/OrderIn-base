'use strict';

/**
 * placeOrder: the customer apps send only what the diner wants (dish IDs,
 * quantities, options, payment method, table); the price, bill and order
 * number are worked out here.
 *
 * ⚠️ NOT DEPLOYED. Pending billing review (BILLING_GUARD.md). Not referenced
 * by any firebase.json. Callable only, capped at 10 instances.
 */

const functions = require('firebase-functions');
const { defineSecret } = require('firebase-functions/params');
const admin = require('firebase-admin');
const { createOrderService, OrderError } = require('./src/placeOrder');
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
    service = createOrderService({ db: admin.firestore(), FieldValue: admin.firestore.FieldValue, engine });
  }
  return service;
};

const callable = (method) => functions
  .region(REGION)
  .runWith({ maxInstances: 10, timeoutSeconds: 30, memory: '256MB' })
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

// Online: the /pay page sends only {rid, orderId}. The server creates the
// Razorpay order for the order's own total (Route split to the restaurant's
// linked account) and later checks the payment with Razorpay before marking
// the order paid. No sign-in needed: the server reads everything it trusts.
let payments = null;
const getPayments = () => {
  if (!payments) {
    const keySecret = () => String(process.env.RAZORPAY_KEY_SECRET || '').trim();
    const keyId = () => String(process.env.RAZORPAY_KEY_ID || '').trim();
    const webhookSecret = () => String(process.env.RAZORPAY_WEBHOOK_SECRET || '').trim();
    payments = createOnlinePaymentService({
      db: admin.firestore(), keySecret, keyId, webhookSecret, razorpay: razorpayClient({ keyId, keySecret }),
    });
  }
  return payments;
};
const paymentCallable = (method, failMessage) => functions
  .region(REGION)
  .runWith({ maxInstances: 10, timeoutSeconds: 30, memory: '256MB', secrets: [RAZORPAY_KEY_SECRET] })
  .https.onCall(async (data) => {
    try {
      return await getPayments()[method](data || {});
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
  .runWith({ maxInstances: 5, timeoutSeconds: 30, memory: '256MB' })
  .https.onCall(async (data, context) => {
    try {
      const { caller: _ignored, ...request } = data || {};
      return await getPayments()[method]({ ...request, caller: context.auth?.token || null });
    } catch (err) {
      if (err instanceof OrderError) throw new functions.https.HttpsError(err.code, err.message);
      functions.logger.error(`${method} failed`, { message: err?.message });
      throw new functions.https.HttpsError('internal', 'Could not save. Please try again.');
    }
  });
exports.getRouteAccount = adminPaymentCallable('getRouteAccount');
exports.setRouteAccount = adminPaymentCallable('setRouteAccount');

// Razorpay webhook (Dashboard -> Webhooks: this function's URL, events
// payment.captured and order.paid, secret = RAZORPAY_WEBHOOK_SECRET). Marks
// orders paid with the same checks as confirmOnlinePayment, even when the
// diner closed the pay page. Server to server: no CORS.
exports.razorpayWebhook = functions
  .region(REGION)
  .runWith({ maxInstances: 10, timeoutSeconds: 30, memory: '256MB', secrets: [RAZORPAY_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET] })
  .https.onRequest(async (req, res) => {
    if (req.method !== 'POST') { res.status(405).send('Method not allowed'); return; }
    try {
      const { status, result } = await getPayments().handleWebhook({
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

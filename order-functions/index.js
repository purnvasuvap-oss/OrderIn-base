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
const { createOnlinePaymentService, razorpayFetcher } = require('./src/onlinePayment');

// Same Secret Manager secret the staff apps' Razorpay functions use.
// RAZORPAY_KEY_ID comes from order-functions/.env (node razorpay-config/sync.js).
const RAZORPAY_KEY_SECRET = defineSecret('RAZORPAY_KEY_SECRET');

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

// Online: the pay page sends what Razorpay returned; the server checks it with
// Razorpay and marks the order paid. No sign-in needed: Razorpay's signature
// and the payment itself are the proof.
let payments = null;
exports.confirmOnlinePayment = functions
  .region(REGION)
  .runWith({ maxInstances: 10, timeoutSeconds: 30, memory: '256MB', secrets: [RAZORPAY_KEY_SECRET] })
  .https.onCall(async (data) => {
    try {
      if (!payments) {
        const keySecret = () => String(process.env.RAZORPAY_KEY_SECRET || '').trim();
        const keyId = () => String(process.env.RAZORPAY_KEY_ID || '').trim();
        payments = createOnlinePaymentService({
          db: admin.firestore(), keySecret, fetchPayment: razorpayFetcher({ keyId, keySecret }),
        });
      }
      return await payments.confirmOnlinePayment(data || {});
    } catch (err) {
      if (err instanceof OrderError) throw new functions.https.HttpsError(err.code, err.message);
      functions.logger.error('confirmOnlinePayment failed', { message: err?.message });
      throw new functions.https.HttpsError('internal', 'Could not confirm the payment. Please contact the restaurant.');
    }
  });

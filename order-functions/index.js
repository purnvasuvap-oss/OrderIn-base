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
const admin = require('firebase-admin');
const { createOrderService, OrderError } = require('./src/placeOrder');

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

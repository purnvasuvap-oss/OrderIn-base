'use strict';

/**
 * "Delete my data" (TODO F3).
 *
 * A signed-in diner asks; an admin carries it out. Carrying it out:
 *  - deletes the diner's record in every restaurant
 *    (Restaurant/{rid}/customers/{phone}: profile, saved past orders copy,
 *    reviews, feedback);
 *  - deletes their open table requests (serviceRequests with their phone);
 *  - keeps the orders themselves, because tax and accounting law needs the
 *    bills, but removes who placed them (name and phone replaced);
 *  - deletes the Firebase Auth account (phone login and password).
 * The request document stays as a record that it was done, with the number
 * masked to its last 4 digits.
 *
 * Firestore: dataDeletionRequests/{phone digits}. No browser can read or
 * write it (firestore.rules); only these callables.
 */
const DELETED_NAME = 'Deleted customer';
const PHONE_RE = /^\+[1-9]\d{6,14}$/;

const maskPhone = (phone) => `••••${String(phone).slice(-4)}`;

function createDataDeletionService({ db, authAdmin, AuthError, now = () => Date.now(), logger = { info() {}, warn() {} } }) {
  const requests = () => db.collection('dataDeletionRequests');

  /** Diner: ask for deletion. Needs a phone sign-in (OTP or password). */
  async function requestDataDeletion({ caller, rid, reason }) {
    const phone = typeof caller?.phone_number === 'string' ? caller.phone_number : '';
    if (!caller?.uid || !PHONE_RE.test(phone)) throw new AuthError('unauthenticated', 'Log in with your phone number first.');
    const ref = requests().doc(phone.replace(/\D/g, ''));
    const at = new Date(now()).toISOString();
    const outcome = await db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (snap.exists && snap.data().status === 'pending') return { status: 'pending', requestedAt: snap.data().requestedAt };
      tx.set(ref, {
        phone, uid: caller.uid, rid: typeof rid === 'string' ? rid.slice(0, 64) : '',
        reason: typeof reason === 'string' ? reason.slice(0, 500) : '',
        status: 'pending', requestedAt: at,
      });
      return { status: 'pending', requestedAt: at };
    });
    logger.info('data_deletion_requested', { rid: rid || '' });
    return outcome;
  }

  function requireAdmin(caller) {
    if (caller?.admin !== true) throw new AuthError('permission-denied', 'Admin sign-in required.');
  }

  /** Admin: requests, newest first (pending and done). */
  async function adminListDeletionRequests({ caller }) {
    requireAdmin(caller);
    const snap = await requests().orderBy('requestedAt', 'desc').limit(200).get();
    return {
      requests: snap.docs.map((d) => {
        const r = d.data();
        return {
          id: d.id,
          phone: r.status === 'pending' ? r.phone : r.phoneMasked || maskPhone(r.phone || ''),
          rid: r.rid || '',
          reason: r.reason || '',
          status: r.status,
          requestedAt: r.requestedAt,
          doneAt: r.doneAt || null,
          result: r.result || null,
        };
      }),
    };
  }

  /** Admin: carry out one pending request. */
  async function adminProcessDeletion({ caller, requestId }) {
    requireAdmin(caller);
    if (typeof requestId !== 'string' || !/^\d{7,15}$/.test(requestId)) throw new AuthError('invalid-argument', 'Unknown request.');
    const ref = requests().doc(requestId);
    const snap = await ref.get();
    if (!snap.exists) throw new AuthError('not-found', 'Unknown request.');
    const req = snap.data();
    if (req.status !== 'pending') return { status: req.status, result: req.result || null };
    const phone = req.phone;

    const result = { customerRecords: 0, ordersAnonymised: 0, serviceRequests: 0, settlementRecords: 0, authAccount: false };
    const restaurants = await db.collection('Restaurant').listDocuments();
    for (const rest of restaurants) {
      const customer = rest.collection('customers').doc(phone);
      if ((await customer.get()).exists) {
        await db.recursiveDelete(customer);
        result.customerRecords += 1;
      }
      // Server orders keep the number in `phone`; orders copied by
      // copy-orders-to-documents.js keep it in `phoneNumber`.
      const [byPhone, byNumber] = await Promise.all([
        rest.collection('orders').where('phone', '==', phone).get(),
        rest.collection('orders').where('phoneNumber', '==', phone).get(),
      ]);
      const orderDocs = [...new Map([...byPhone.docs, ...byNumber.docs].map((d) => [d.ref.path, d])).values()];
      for (let i = 0; i < orderDocs.length; i += 400) {
        const batch = db.batch();
        for (const o of orderDocs.slice(i, i + 400)) {
          batch.update(o.ref, {
            phone: 'deleted',
            phoneNumber: null,
            username: DELETED_NAME,
            customerName: DELETED_NAME,
            customerNames: [],
            'migratedFrom.phone': null,
            customerDeletedAt: new Date(now()).toISOString(),
          });
        }
        await batch.commit();
      }
      result.ordersAnonymised += orderDocs.length;
      const sr = await rest.collection('serviceRequests').where('phone', '==', phone).get();
      for (const d of sr.docs) await d.ref.delete();
      result.serviceRequests += sr.size;
    }

    // Razorpay settlement records keep the diner's number: clear it.
    const queued = await db.collection('razorpaySettlementQueue').where('customerPhone', '==', phone).get();
    for (let i = 0; i < queued.docs.length; i += 400) {
      const batch = db.batch();
      for (const q of queued.docs.slice(i, i + 400)) batch.update(q.ref, { customerPhone: null });
      await batch.commit();
    }
    result.settlementRecords = queued.size;

    try {
      const user = await authAdmin.getUserByPhoneNumber(phone);
      await authAdmin.deleteUser(user.uid);
      result.authAccount = true;
    } catch (err) {
      if (err?.code !== 'auth/user-not-found') throw err;
    }

    const doneAt = new Date(now()).toISOString();
    await ref.set({
      status: 'done', doneAt, doneBy: String(caller.email || caller.uid || 'admin'), result,
      phone: null, phoneMasked: maskPhone(phone), uid: null,
    }, { merge: true });
    logger.info('data_deletion_done', { requestId: maskPhone(phone), ...result });
    return { status: 'done', result };
  }

  return { requestDataDeletion, adminListDeletionRequests, adminProcessDeletion };
}

module.exports = { createDataDeletionService, DELETED_NAME, maskPhone };

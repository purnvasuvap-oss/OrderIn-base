# Platform charge on every order (TODO B4)

Owner decision: the platform charge applies to every order and every payment
method, including orders staff and the POS place. Its tax (18% GST in India)
is added on top as its own line: ₹100 food → ₹105.90, and cash rounds to ₹106.

## Where the money is

| Paid by | Who receives the money | What OrderIn records |
| --- | --- | --- |
| Online (Razorpay) | Razorpay, which sends the restaurant its share through Route | `platformFeeCollected` and `platformFeeMonth` on the order: **collected** |
| Cash or card at the counter | The restaurant (the whole bill) | `platformDues/{rid}_{orderId}`, status `owed` |
| Staff order ("Manual order") | The restaurant | Same: owed |
| POS | The restaurant | Same: owed (written by the `posOrderDues` trigger) |

A dues line looks like
`{ rid, orderId, method, source, fee, feeTax, amount, total, currency, status: 'owed', month, createdAt }`.
`amount` is `fee + feeTax`. Its ID is fixed per order, so an order is owed at
most once, however often it is confirmed.

Only order-functions writes these lines, in three places:

- `confirmCounterCode`: the diner enters the cashier's code.
- `markOrderPaid`: staff press **Mark paid** on the Orders page and choose
  Cash or Card. If the order was billed for another method, it is billed
  again for the one used, so cash rounds to the rupee.
- `posOrderDues`: a Firestore trigger on `Restaurant/{rid}/orders/{id}` for
  POS orders (`source: 'pos'`) once they are paid. The server works out the
  charge from the restaurant's own settings, not from what the POS saved.

No browser can read or write `platformDues` or `platformSettlements`. Staff
can no longer change the payment or money fields of orders the server placed
(firestore.rules). They can still move an order along, for example its
status.

## Admin

- **Platform charges** page (`/platform-charges`). Per restaurant and month it
  shows:
  - Collected online.
  - Owed (counter).
  - Settled.
  - Still owed.

  There are two buttons on each row:
  - **Mark settled** records that the restaurant paid. It writes
    `platformSettlements/{id}` and sets the month's open lines to `settled`.
  - **Statement** downloads the month's lines as CSV for invoicing. The charge
    and its tax are separate, labelled columns; the charge is never called
    GST.
- **Platform charge** card: a new switch, **Also on staff and POS orders**
  (default on). It is stored as `platformFee.staffOrders`.
- **Online payout account** card: a new switch, **Keep back unpaid platform
  charges from online payouts** (default off). When it is on, each online
  payment's Route transfer to that restaurant is reduced by whole owed lines,
  oldest first, never below ₹1. The order records `duesDeducted` and
  `restaurantTransfer`. When the payment succeeds, those lines become
  `settled` with a `route_deduction` settlement. A reservation whose payment
  never completes is released after 48 hours.
- Restaurant details: "Platform earnings" now counts only online payments.
  Cash and card charges are shown separately as "Platform charges owed".

## Paid twice

If staff mark an order paid at the counter and the diner then also pays it
online, the online payment is recorded on the order as `duplicatePayment`,
with `needsRefund: true` (and in `paymentsUsed`). The diner is told it will be
refunded.

## Deploy (owner)

1. Deploy order-functions. New functions: `placeStaffOrder`,
   `markOrderPaid`, `posOrderDues`, `platformLedger`, `platformDuesStatement`,
   `settlePlatformDues`.
2. Deploy the Firestore rules last, together with the other rules changes
   (see AUTH_ROLLOUT.md).
3. The staff apps show **Mark paid** and price manual orders on the server
   only when built with `VITE_ORDER_API=server`. These callables need the
   staff server sign-in (`VITE_STAFF_AUTH=server`). The admin page needs the
   admin's Firebase sign-in with the `admin` claim (`set-admin-claim.js`).
4. The POS adds the charge to its bills straight away. It reads the setting
   when online and keeps the last copy for offline use.

No data migration is needed. Orders paid before this deploy have no dues
lines.

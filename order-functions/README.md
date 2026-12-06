# order-functions

`placeOrder`: server-side order placement for the customer apps. **Not deployed**: it is pending billing review (`../BILLING_GUARD.md`).

The browser sends only what the diner wants: dish IDs, quantities, chosen options, payment method and table. The function then:

- prices each dish from its menu document. A Green expiry offer counts only while it is running, and option prices come from the dish's own `customizations`.
- builds the bill with the shared billing engine (`src/billingEngine.mjs`, copied from `shared/billing/billing.mjs`).
- takes the next order number from `dailyOrderCounters` (DDMMYY in India time).
- creates the 4-digit counter code for Cash and Card orders.
- saves the order in `customers/{phone}.pastOrders`, where the apps read it today, and in `orders/{orderId}`, all in one transaction.

The diner must be signed in with their phone (`VITE_DINER_AUTH=otp`). The customer apps use this function when built with `VITE_ORDER_API=server`.

```sh
npm ci && npm test                                  # unit tests
FIRESTORE_EMULATOR_HOST=127.0.0.1:8085 npm test     # plus emulator tests
```

## Olive (staff confirm first)

Olive sends the order before the diner picks how to pay. With
`confirmFirst: true` and no payment method, `placeOrder` saves it with
`awaitingConfirmation: true` and no counter code. After staff confirm, the
diner calls `choosePayment({ rid, orderId, paymentMethod })`: the server
re-bills the saved, server-priced lines for that method, makes the counter
code for Cash/Card, and updates both copies of the order. It refuses orders
it did not price, orders already paid, and other diners' orders.

// What this app can show, sent with every order (order-functions placeOrder).
// The server refuses combo orders from apps without 'combos' (and, later,
// post-paid table orders from apps without 'tabs').
export const CLIENT_CAPS = Object.freeze(['combos']);

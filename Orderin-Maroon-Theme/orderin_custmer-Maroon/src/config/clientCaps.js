// What this app can show, sent with every server order (order-functions
// placeOrder clientCaps). The server refuses a combo order from an app that
// doesn't send 'combos', so an older app never shows a wrong combo price.
export const CLIENT_CAPS = ['combos'];
// A round on a pay-later table tab: this app also knows tabs.
export const TAB_CLIENT_CAPS = ['combos', 'tabs'];

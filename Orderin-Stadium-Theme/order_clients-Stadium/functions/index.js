// Razorpay settlement sync. The code is shared by every staff app:
// shared/payments/razorpayFunctions.js, copied here as razorpay.js by
// scripts/sync-shared.js (edit the shared file). Checkout itself runs in
// order-functions (createPaymentOrder / confirmOnlinePayment).
require('./razorpay').registerRazorpayFunctions(exports);

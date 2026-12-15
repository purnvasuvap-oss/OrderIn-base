#!/usr/bin/env node
/**
 * Copies shared code into each app, because every app is its own npm project
 * and Vite cannot import from outside it without extra config.
 *
 *   node scripts/sync-shared.js          write the copies
 *   node scripts/sync-shared.js --check  fail if any copy is out of date (CI)
 *
 * Edit the source under shared/, never the copies.
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const CHECK = process.argv.includes('--check');

const CUSTOMER_APPS = [
  'Orderin-Black-Theme/orderin_custmer_1',
  'Orderin-RED-Theme/orderin_custmer',
  'orderin-Client_Customer/orderin_custmer_1-Olive_green',
  'Orderin-Maroon-Theme/orderin_custmer-Maroon',
  'Orderin-Dessert-Theme/orderin_custmer-Dessert',
  'Orderin-Green-Theme/orderin_custmer-Green',
  'Orderin-Stadium-Theme/orderin_custmer-Stadium',
];
const STAFF_APPS = [
  'Orderin-Black-Theme/order_client_11',
  'Orderin-RED-Theme/order_clients',
  'orderin-Client_Customer/order_clients-Olive_green-updated',
  'Orderin-Maroon-Theme/order_clients-Maroon',
  'Orderin-Dessert-Theme/order_clients-Dessert',
  'Orderin-Green-Theme/order_clients-Green',
  'Orderin-Stadium-Theme/order_clients-Stadium',
];

const COPIES = [
  // Keyboard access for clickable cards, icons and tabs.
  ...['a11y.js', 'a11y.test.jsx'].map((name) => ({
    source: `shared/ui/${name}`,
    targets: [...CUSTOMER_APPS, ...STAFF_APPS, 'Orderin-Only-POS/pos-system'].map((app) => `${app}/src/utils/${name}`),
  })),
  // Crash screen and offline banner, mounted in each app's entry file.
  ...['AppStatus.jsx', 'AppStatus.test.jsx'].map((name) => ({
    source: `shared/ui/${name}`,
    targets: [...CUSTOMER_APPS, ...STAFF_APPS, 'Orderin-Only-POS/pos-system'].map((app) => `${app}/src/components/AppStatus/${name}`),
  })),
  {
    source: 'shared/billing/billing.mjs',
    targets: [...CUSTOMER_APPS, ...STAFF_APPS].map((app) => `${app}/src/utils/billingEngine.js`),
  },
  // Invoice details at the top of printed bills (TODO F1).
  ...['InvoiceHeader.jsx', 'InvoiceHeader.test.jsx'].map((name) => ({
    source: `shared/ui/${name}`,
    targets: [...CUSTOMER_APPS, ...STAFF_APPS].map((app) => `${app}/src/components/Invoice/${name}`),
  })),
  {
    // Server-side order pricing uses the very same engine.
    source: 'shared/billing/billing.mjs',
    targets: ['order-functions/src/billingEngine.mjs'],
  },
  {
    // Combo prices (Maroon first): the server prices combos with this file,
    // the Maroon apps use it for the preview.
    source: 'shared/billing/combo.mjs',
    targets: [
      'order-functions/src/combo.mjs',
      'Orderin-Maroon-Theme/orderin_custmer-Maroon/src/utils/combo.js',
      'Orderin-Maroon-Theme/order_clients-Maroon/src/utils/combo.js',
    ],
  },
  {
    source: 'shared/ui/notify.js',
    targets: [...CUSTOMER_APPS, ...STAFF_APPS].map((app) => `${app}/src/utils/notify.js`),
  },
  // Bill "Transaction ID": from server data, the same on every device (full recheck item 24).
  ...['transactionId.js', 'transactionId.test.js'].map((name) => ({
    source: `shared/ui/${name}`,
    targets: [...CUSTOMER_APPS, ...STAFF_APPS].map((app) => `${app}/src/utils/${name}`),
  })),
  ...['stockQuantity.js', 'stockQuantity.test.js', 'kot.js', 'kot.test.js', 'counterCodes.js', 'counterCodes.test.js', 'paymentInfo.js', 'paymentInfo.test.js', 'orderSource.js', 'orderSource.test.js', 'rotIndex.js', 'rotIndex.test.js', 'feedbackTime.js', 'feedbackTime.test.js', 'dashboardSales.js', 'dashboardSales.test.js', 'debugTools.js', 'debugTools.test.js', 'pendingWrites.js', 'pendingWrites.test.js', 'inventoryActivity.js', 'inventoryActivity.test.js', 'tableCount.js', 'tableCount.test.js'].map((name) => ({
    source: `shared/staff/${name}`,
    targets: STAFF_APPS.map((app) => `${app}/src/utils/${name}`),
  })),
  // Staff header and logins: the restaurant name, white-label name first (PR #10 polish).
  ...['useRestaurantName.js', 'useRestaurantName.test.js'].map((name) => ({
    source: `shared/staff/${name}`,
    targets: STAFF_APPS.map((app) => `${app}/src/hooks/${name}`),
  })),
  // Staff /orders: payment badge with the counter code, Accept/Reject (full recheck, 10 Dec).
  ...['OrderPaymentBadge.jsx', 'OrderPaymentBadge.css', 'OrderPaymentBadge.test.jsx'].map((name) => ({
    source: `shared/staff/${name}`,
    targets: STAFF_APPS.map((app) => `${app}/src/components/OrderPaymentBadge/${name}`),
  })),
  // Finance: platform charge, GST and round-off as their own lines (full recheck, item 5).
  ...['BillTaxLines.jsx', 'BillTaxLines.test.jsx'].map((name) => ({
    source: `shared/staff/${name}`,
    targets: STAFF_APPS.map((app) => `${app}/src/components/BillTaxLines/${name}`),
  })),
  // Diner features: veg/non-veg marks, table requests, split bill.
  ...[
    ['DietMark.jsx', 'components/DietMark.jsx'],
    ['SplitBill.jsx', 'components/SplitBill.jsx'],
    ['ServiceRequestButton.jsx', 'components/ServiceRequestButton.jsx'],
    ['serviceRequests.js', 'utils/serviceRequests.js'],
    // Diner login: restaurant open/closed check, with retry (recheck 9 Dec).
    ['restaurantStatus.js', 'utils/restaurantStatus.js'],
    ['restaurantStatus.test.js', 'utils/restaurantStatus.test.js'],
    // Cart refresh from the menu that keeps cart keys and options (Gayatri's test, 9 Dec).
    ['cartRefresh.js', 'utils/cartRefresh.js'],
    ['cartRefresh.test.js', 'utils/cartRefresh.test.js'],
    // Confirm-first orders: when the waiting page moves on (full recheck, 10 Dec).
    ['awaitingOrder.js', 'utils/awaitingOrder.js'],
    ['awaitingOrder.test.js', 'utils/awaitingOrder.test.js'],
    ['dinerFeatures.test.jsx', 'utils/dinerFeatures.test.jsx'],
    // Diner sign-in: OTP first, then password (VITE_DINER_AUTH=otp).
    ['dinerAuth.jsx', 'utils/dinerAuth.jsx'],
    ['dinerAuth.test.jsx', 'utils/dinerAuth.test.jsx'],
    ['DinerPasswordSection.jsx', 'components/DinerAuth/DinerPasswordSection.jsx'],
    ['DinerPasswordSection.test.jsx', 'components/DinerAuth/DinerPasswordSection.test.jsx'],
    // Profile → "Delete my data" (TODO F3).
    ['DeleteMyDataSection.jsx', 'components/DinerAuth/DeleteMyDataSection.jsx'],
    ['DeleteMyDataSection.test.jsx', 'components/DinerAuth/DeleteMyDataSection.test.jsx'],
    // Diner languages and the language picker (TODO F5).
    ...['i18n.js', 'LanguagePicker.jsx', 'i18n.test.jsx', ...['en', 'te', 'hi', 'ta', 'ml', 'de', 'ar'].map((l) => `locales/${l}.js`)]
      .map((name) => [`i18n/${name}`, `i18n/${name}`]),
    // White-label settings and theme config (TODO F9).
    ['brand/brand.js', 'brand/brand.js'],
    ['brand/brand.test.js', 'brand/brand.test.js'],
    ['brand/useAppBranding.js', 'brand/useAppBranding.js'],
    // Privacy, terms and refunds pages (TODO F7).
    ['legal/legalText.js', 'components/Legal/legalText.js'],
    ['legal/LegalPage.jsx', 'components/Legal/LegalPage.jsx'],
    ['legal/LegalPage.test.jsx', 'components/Legal/LegalPage.test.jsx'],
    // Review page with the "Share on Google?" step (TODO F6).
    ['review/ReviewPage.jsx', 'review/ReviewPage.jsx'],
    ['review/ReviewPage.test.jsx', 'review/__tests__/ReviewPage.test.jsx'],
    ['review/googleReview.js', 'review/googleReview.js'],
    ['review/googleReview.test.js', 'review/googleReview.test.js'],
    // Server-side order placement (VITE_ORDER_API=server).
    ['serverOrders.js', 'utils/serverOrders.js'],
    ['serverOrders.test.js', 'utils/serverOrders.test.js'],
    ['noBrowserOrderWrites.test.js', 'utils/noBrowserOrderWrites.test.js'],
    // Prices: real offers and the shown discount, with the restaurant's switches.
    ['offerPricing.js', 'utils/offerPricing.js'],
    ['offerPricing.test.js', 'utils/__tests__/offerPricing.test.js'],
    ['discountSettings.js', 'utils/discountSettings.js'],
    // Bill totals: "Calculating…" until the settings load, cached per restaurant,
    // and the cash round-off note (full recheck item 22).
    ['billing.js', 'utils/billing.js'],
    ['billing.test.js', 'utils/billing.test.js'],
    ['useBillingConfig.js', 'hooks/useBillingConfig.js'],
    // /bill finds the order in the cloud first (PR #9 rectification, item 2).
    ['billOrder.js', 'utils/billOrder.js'],
    ['billOrder.test.js', 'utils/billOrder.test.js'],
    ['useBillOrder.js', 'hooks/useBillOrder.js'],
    // Restaurant name: white-label name first, shown in the header (PR #10 polish).
    ['useRestaurantProfile.js', 'hooks/useRestaurantProfile.js'],
    ['useRestaurantProfile.test.js', 'hooks/useRestaurantProfile.test.js'],
    ['HeaderBrand.jsx', 'header/HeaderBrand.jsx'],
    ['HeaderBrand.test.jsx', 'header/HeaderBrand.test.jsx'],
    // Order Track: a paid order waiting for the kitchen says so (final-ready, item 4).
    ['trackStatus.js', 'utils/trackStatus.js'],
    ['trackStatus.test.js', 'utils/trackStatus.test.js'],
    // /login sends a signed-in diner back to their menu (final-ready, item 5).
    ['SignedInRedirect.jsx', 'components/SignedInRedirect.jsx'],
    ['SignedInRedirect.test.jsx', 'components/SignedInRedirect.test.jsx'],
  ].map(([name, dest]) => ({
    source: `shared/customer/${name}`,
    targets: CUSTOMER_APPS.map((app) => `${app}/src/${dest}`),
  })),
  // Production build checks (TODO A7, B2).
  ...['productionEnvCheck.mjs', 'productionEnvCheck.test.mjs'].map((name) => ({
    source: `shared/build/${name}`,
    targets: [...CUSTOMER_APPS, ...STAFF_APPS, 'orderin_admin'].map((app) => `${app}/${name}`),
  })),
  { source: 'shared/build/productionEnvCheck.d.mts', targets: ['orderin_admin/productionEnvCheck.d.mts'] },
  // App Check on every callable (TODO C1).
  ...['auth-functions', 'order-functions'].flatMap((dir) => [
    { source: 'shared/build/appCheckFunctions.js', targets: [`${dir}/src/appCheckFunctions.js`] },
    { source: 'shared/build/appCheckFunctions.test.js', targets: [`${dir}/test/appCheckFunctions.test.js`] },
    // Abuse limits: phone sign-ins, orders (TODO C5).
    { source: 'shared/build/rateLimit.js', targets: [`${dir}/src/rateLimit.js`] },
    { source: 'shared/build/rateLimit.emulator.test.js', targets: [`${dir}/test/rateLimit.emulator.test.js`] },
  ]),
  // Firebase project and restaurant from env only; no built-in defaults (TODO B2).
  {
    source: 'shared/build/appEnv.js',
    targets: [...CUSTOMER_APPS, ...STAFF_APPS, 'orderin_admin', 'Orderin-Only-POS/pos-system'].map((app) => `${app}/src/config/appEnv.js`),
  },
  {
    source: 'shared/build/appEnv.test.js',
    targets: [...CUSTOMER_APPS, ...STAFF_APPS, 'orderin_admin', 'Orderin-Only-POS/pos-system'].map((app) => `${app}/src/config/__tests__/appEnv.test.js`),
  },
  { source: 'shared/build/appEnv.d.ts', targets: ['orderin_admin/src/config/appEnv.d.ts'] },
  // Tiny logger, silent in production (TODO E2).
  {
    source: 'shared/build/logger.js',
    targets: [...CUSTOMER_APPS, ...STAFF_APPS, 'orderin_admin', 'Orderin-Only-POS/pos-system'].map((app) => `${app}/src/config/logger.js`),
  },
  {
    source: 'shared/build/logger.test.js',
    targets: [...CUSTOMER_APPS, ...STAFF_APPS, 'orderin_admin', 'Orderin-Only-POS/pos-system'].map((app) => `${app}/src/config/__tests__/logger.test.js`),
  },
  { source: 'shared/build/logger.d.ts', targets: ['orderin_admin/src/config/logger.d.ts'] },
  // Razorpay settlement sync for every staff app's functions/ (TODO E1).
  {
    source: 'shared/payments/razorpayFunctions.js',
    targets: STAFF_APPS.map((app) => `${app.replace(/\/?$/, '')}/functions/razorpay.js`),
  },
  // Server-side staff sign-in (auth-functions), behind VITE_STAFF_AUTH=server.
  ...['serverAuth.js', 'serverAuth.test.js'].map((name) => ({
    source: `shared/auth/${name}`,
    targets: [...STAFF_APPS, 'Orderin-Only-POS/pos-system'].map((app) => `${app}/src/utils/${name}`),
  })),
  // Dish editor: shown discount (promotion flag) and real offers.
  ...['DishPriceOffers.jsx', 'DishPriceOffers.test.jsx'].map((name) => ({
    source: `shared/staff/${name}`,
    targets: STAFF_APPS.map((app) => `${app}/src/components/DishPriceOffers/${name}`),
  })),
  // Phone card layout for the menu and inventory tables (labels for mobile-fixes.css).
  ...['tableLabels.js', 'tableLabels.test.js'].map((name) => ({
    source: `shared/staff/${name}`,
    targets: STAFF_APPS.map((app) => `${app}/src/utils/${name}`),
  })),
  // Readable and tappable on every screen: loaded last by every diner app.
  {
    source: 'shared/customer/responsive-floor.css',
    targets: CUSTOMER_APPS.map((app) => `${app}/src/responsive-floor.css`),
  },
  // Phone layout fixes, loaded last by every staff app (B9).
  {
    source: 'shared/staff/mobile-fixes.css',
    targets: STAFF_APPS.map((app) => `${app}/src/mobile-fixes.css`),
  },
  {
    source: 'shared/staff/ServiceRequests.jsx',
    targets: STAFF_APPS.map((app) => `${app}/src/components/ServiceRequests/ServiceRequests.jsx`),
  },
  // Staff calls to order-functions; "Mark paid" on the Orders page (TODO B4).
  {
    source: 'shared/staff/orderFunctions.js',
    targets: STAFF_APPS.map((app) => `${app}/src/utils/orderFunctions.js`),
  },
  ...['MarkPaidButton.jsx', 'MarkPaidButton.test.jsx'].map((name) => ({
    source: `shared/staff/${name}`,
    targets: STAFF_APPS.map((app) => `${app}/src/components/MarkPaidButton/${name}`),
  })),
  // Staff Finance page: per-restaurant discount switches (TODO B1).
  ...['DiscountSettings.jsx', 'DiscountSettings.test.jsx'].map((name) => ({
    source: `shared/staff/${name}`,
    targets: STAFF_APPS.map((app) => `${app}/src/components/DiscountSettings/${name}`),
  })),
  // Staff billing editors: Finance page "Extra charges & taxes", Menu per-dish extras.
  ...['BillingSettings.jsx', 'BillingSettings.css', 'ExtraChargesEditor.jsx', 'billingSettingsModel.js', 'billingSettingsModel.test.js', 'useRestaurantBilling.js'].map((name) => ({
    source: `shared/staff/${name}`,
    targets: STAFF_APPS.map((app) => `${app}/src/components/BillingSettings/${name}`),
  })),
  // One staff feature set in every app (final-ready, item 7): Kitchen Display
  // everywhere; Tables and Staff Management (with attendance and payroll) from
  // Green in every app but Maroon, which keeps its own pages (pay-later tables,
  // zones and teams); Settings, Reports and a "page not found" screen.
  // Colours: each app's src/theme/staffFeatures.css.
  ...['pages/KitchenDisplay.jsx', 'pages/KitchenDisplay.css', 'utils/printKitchenTicket.js', 'pages/StaffFeatures.css', 'pages/StaffSettings.jsx', 'pages/StaffReports.jsx', 'pages/StaffNotFound.jsx', 'pages/StaffFeatures.test.jsx', 'components/StaffMoreTools.jsx', 'utils/salesReport.js', 'utils/salesReport.test.js', 'pages/__tests__/KitchenDisplay.test.jsx'].map((rel) => ({
    source: `shared/staff/features/${rel}`,
    targets: STAFF_APPS.map((app) => `${app}/src/${rel}`),
  })),
  ...['pages/TableManagement.jsx', 'pages/TableManagement.css', 'pages/StaffManagement.jsx', 'pages/StaffManagement.css', 'pages/StaffLogin.jsx', 'pages/StaffPortalLogin.jsx', 'pages/StaffSelfService.jsx', 'pages/Payroll.jsx', 'pages/Payroll.css', 'pages/PayrollLogin.jsx', 'pages/AttendanceDisplay.jsx', 'components/Payroll/payslip.js', 'components/StaffAttendance/AttendanceAdmin.jsx', 'components/StaffAttendance/StaffAttendanceCard.jsx', 'components/StaffAttendance/shared.jsx', 'services/attendanceService.js', 'services/faceRecognition.js', 'services/inventoryRecipeService.js', 'services/payrollAuthService.js', 'services/payrollService.js', 'services/staffService.js', 'services/tableService.js', 'components/PayrollProtectedRoute.jsx', 'pages/StaffLoginExtras.css', 'utils/payrollAccess.js', 'components/StaffAttendance/__tests__/StaffAttendanceCard.test.jsx', 'components/__tests__/PayrollProtectedRoute.test.jsx', 'pages/__tests__/Payroll.test.jsx', 'pages/__tests__/PayrollLogin.test.jsx', 'pages/__tests__/StaffLogin.test.jsx', 'pages/__tests__/StaffManagement.test.jsx', 'pages/__tests__/TableManagement.test.jsx', 'services/__tests__/attendanceService.test.js', 'services/__tests__/payrollAuthService.test.js', 'services/__tests__/payrollService.test.js', 'services/__tests__/staffService.test.js', 'utils/payrollAccess.test.js'].map((rel) => ({
    source: `shared/staff/features/${rel}`,
    targets: STAFF_APPS.filter((app) => !app.includes('Maroon')).map((app) => `${app}/src/${rel}`),
  })),
];

// Firestore rules: one file for the whole Firebase project, so every app's
// copy must be identical (whichever app deploys, the same rules ship).
const RULES_APPS = [...CUSTOMER_APPS, ...STAFF_APPS, 'orderin_admin', 'Orderin-Only-POS/pos-system'];
COPIES.push({ source: 'firestore.rules', targets: RULES_APPS.map((app) => `${app}/firestore.rules`) });
// Indexes and auto-delete (TTL) rules: also one per Firebase project, so every
// app deploys the same file and no deploy removes another app's settings.
COPIES.push({ source: 'firestore.indexes.json', targets: RULES_APPS.map((app) => `${app}/firestore.indexes.json`) });

const banner = (source) => {
  const text = `GENERATED from ${source} by scripts/sync-shared.js. Do not edit this copy.`;
  return source.endsWith('.css') ? `/* ${text} */\n\n` : `// ${text}\n\n`;
};

let stale = 0;
for (const { source, targets } of COPIES) {
  const text = fs.readFileSync(path.join(ROOT, source), 'utf8');
  // rules_version must stay the first line of a rules file.
  const body = source.endsWith('.rules')
    ? text.replace(/^(rules_version[^\n]*\n)/, `$1${banner(source)}`)
    : banner(source) + text;
  for (const target of targets) {
    const file = path.join(ROOT, target);
    const current = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
    if (current === body) continue;
    if (CHECK) {
      console.error(`out of date: ${target} (run node scripts/sync-shared.js)`);
      stale += 1;
    } else {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, body);
      console.log(`wrote ${target}`);
    }
  }
}
if (CHECK && stale) process.exit(1);
if (CHECK) console.log('✔ shared copies are up to date');

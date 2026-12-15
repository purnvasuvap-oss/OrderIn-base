# Plan: switch live Firestore from the interim rules to the strict rules

Status, 15 Dec 2026:
- **Live:** `firestore.interim.rules`.
- **Waiting:** `firestore.rules` (the strict set).
- **Must happen before:** the sale.

## Why it is now possible
Every live app now signs in for real:

| App | Sign-in | Build setting |
|---|---|---|
| Staff apps (7) and POS | Server staff sign-in, giving the `staff`, `rid` and `role` claims | `VITE_STAFF_AUTH=server` |
| Diner apps (7) | Phone OTP | `VITE_DINER_AUTH=otp` |
| Admin | Firebase sign-in with the `admin` claim | `VITE_ADMIN_AUTH=firebase` |

Anonymous sign-in is left only as an unused fallback in the staff apps' `firebase.js`. The Menu page no longer calls it when server sign-in is on.

The interim rules stay open for old anonymous builds, and none of those are live any more.

## What can still break under the strict rules
These are the things that read or write Firestore before a role sign-in, or from the browser with a role the strict rules do not grant:
1. **Staff Management PIN screens.** The Maroon GM PIN check (`authenticateStaffPin`) reads staff documents, including the `pin` and `pinHash` fields, in the browser. Under the strict rules this read must be allowed for the restaurant's signed-in staff, or the check must move into auth-functions. Moving it is better, because PINs should not reach the browser.
2. **Section passcodes** (Menu, Inventory, Finance and Staff unlock). These go through `unlockSection` on the server, so they are fine. Check that every page waits for the `sections` claim.
3. **Green payroll login** (`payrollSignIn`, claim `payrollAccess`). Check the payroll collections it reads.
4. **Attendance kiosk and any other page used before login.**
5. **POS offline sync.** Queued writes replayed after the token expires need a fresh token first.
6. **Diner pages before OTP:** the public flipbook menu, restaurant profile and combos. These need public read on `menu`, the restaurant document and `combos` only.
7. **Admin pages that read across restaurants:** these need the `admin` claim on every query.

## Steps
1. **Test locally.** Run each app against the Firestore emulator with `firestore.rules` and click through every page as each role: owner, manager, cashier, kitchen, payroll, diner before and after OTP, and admin. Record every `permission-denied`. Add each case to `rules-tests/rules.test.js` so the emulator suite in CI covers it.
2. **Fix the app or the rule** for each denial:
   - Prefer moving secret checks to the server, as in point 1 above.
   - Open a rule only for the signed-in role that needs it, for its own `rid`.
3. **Check against live data without risk.** Run the rules test API (`firebaserules projects:test`) against the strict file. It reads no data and changes none. Cover the same cases as the interim check done on 15 Dec.
4. **Pick a quiet hour and deploy:**
   - Back up the live ruleset first (the interim rules are in the repo too).
   - Deploy `firestore.rules`.
   - Watch Cloud Logging and the apps' error reports for `permission-denied` for 30 minutes.
   - Check one real order end to end: diner order, kitchen accept, pay, bill.
5. **Roll back in one command if anything is blocked.** Redeploy `firestore.interim.rules`; this takes about 10 seconds. Then fix and try again.
6. **Clean up after a clean week:**
   - Delete `trySignInAnonymously` from the staff apps.
   - Turn off Anonymous sign-in in Firebase Auth.
   - Retire `firestore.interim.rules`.

## Size of the work
- **Steps 1–2:** about a day, mostly point 1 (Maroon PIN check to the server) and the payroll and kiosk checks.
- **Steps 3–5:** about an hour on the day.

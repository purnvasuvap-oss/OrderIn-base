# Post-login check (A9), 8 December 2026

What was checked: after the staff login fix went live (8 Dec, 18:36 IST), each
live staff site and the POS was opened in headless Chrome. The check signed
in with the demo logins, unlocked each passcode section, and opened every
screen at desktop width (1366 px) and phone width (390 px). On each screen it
recorded:

- console errors and warnings;
- failed requests, and every call to Cloud Functions and Firebase Auth;
- whether the page scrolls sideways;
- "Loading…" text that never goes away;
- NaN, undefined and "Invalid Date" on the page;
- tap targets smaller than 44 px.

The check only reads. It closed every confirm dialog without accepting it,
and wrote nothing to Firestore.

Sign-ins were also tested straight against the live `staffSignIn` function
for all 7 restaurants (admin), and for the POS as cashier, chef, manager and
admin. All 11 sign-ins returned a token and the right role. No warnings or
errors were logged by the auth functions after the deploy.

Severity: **high** means a staff member cannot do their job. **medium** means
it works but looks broken or confuses people. **low** means cosmetic.

| App | Role | Screen | Width | What happened | Console / network | Severity | Cause | Fix |
|---|---|---|---|---|---|---|---|---|
| All 7 staff + POS | admin / all POS roles | Login | both | Sign-in works and lands on the dashboard (POS: on the role's home screen) | `staffSignIn` 200 | — | Fixed: the runtime service account was missing Token Creator | Done (IAM grant + auth-functions deploy) |
| All 7 staff + POS | admin | Login | both | A cold first sign-in can take more than 8 s | — | low | Cloud Function cold start | Optional: keep a "Signing in…" state on the button |
| Green, Olive | admin | Every screen | both | Console warning "Counter codes unavailable: permission-denied" | Firestore listener refused | medium | The counter-codes listener started before the staff user was signed in | Code: listener now waits for sign-in (`shared/staff/counterCodes.js`) |
| Green | admin | Staff Management passcode | both | Demo passcode opens "wrong portal" | — | medium | The demo manager passcode is the same as a demo employee's PIN, so it is read as an employee PIN | Data: done 8 Dec. The owner chose a new passcode that no employee uses |
| Green | admin | Payroll passcode | both | "Wrong payroll passcode." | `unlockSection` 401 | medium | The payroll passcode is not the demo value | Data: the owner to confirm or reset the payroll passcode. Not retried, to avoid the lockout |
| Black | admin | Menu | both | One dish photo does not load | Storage `menu/images/download.jpg` blocked (ORB) | low | The stored image is not a real image file | Data: upload the photo again |
| Dessert, Green, Stadium | — | Login | both | Login page says "Welcome back" with no restaurant name | — | low | `name` is blank on restaurants 5, 6 and 7 | Data: done 8 Dec (Sugar Rush Desserts, Green Bowl, Stadium Snacks) |
| All 7 staff | admin | Menu, Inventory, Finance (Olive) | 390 | Wide tables (700–956 px) run past the screen, and the edit and delete buttons are out of view with no hint | — | medium | Desktop tables | Code: see `MOBILE_UI_CHECK.md` |
| All 7 staff + POS | admin | Most screens | 390 | Most buttons are under 44 px tall | — | medium | Desktop sizes | Code: see `MOBILE_UI_CHECK.md` |
| Black | admin | Inventory | 390 | The filter toolbar is 400 px wide on a 390 px screen | — | low | Toolbar does not wrap | Code: see `MOBILE_UI_CHECK.md` |
| POS | admin | Expenses | 390 | The chart card is 454 px wide | — | medium | Two charts side by side | Code: see `MOBILE_UI_CHECK.md` |
| POS | all | Top bar | 390 | The page title is cut to "Po…" | — | low | Status pills take the room | Code: see `MOBILE_UI_CHECK.md` |

The desktop screens (1366 px) showed no console errors, no NaN or undefined,
and no stuck loading text.

POS screens by role were as expected:

- cashier: POS, Orders, Invoices, Notifications, Settings;
- chef: Kitchen, Notifications, Settings;
- manager: everything except the Audit Log;
- admin: everything.

The screenshots are not in the repo (about 46 MB). They are named
`<screen>_<width>.png` per app and can be made again with the same check.

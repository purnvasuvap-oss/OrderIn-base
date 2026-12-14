# Sign-in and Firestore rules rollout

What this changes:

- **Staff passwords and section passcodes** (Finance, Menu, Inventory, Staff, …) are checked by a server function. They are stored as scrypt hashes in `Restaurant/{id}/secureCredentials`, and no browser can read them.
- **Admin panel** signs in with a Firebase Auth account that has the `admin` claim, instead of a passcode built into the app. Its credentials screen can set and delete logins but never shows one.
- **Diners** log in with a phone OTP the first time, then with a password. Profile has a "Password" section. "Forgot password?" falls back to OTP.
  - The password is set only by auth-functions (`dinerSetPassword`), and only within 10 minutes of an OTP sign-in on that number (TODO D1). Setting or changing it from Profile always sends an OTP first.
  - A password changed any other way (for example removed and added again from a signed-in browser) is refused at sign-in: the server stores the time Firebase recorded for its own change and compares it on every password login.
  - Diner flow: first visit is phone → OTP → create password (typed twice, required) → logged in. Revisits: the login page fills in the last name and number on that device, and the diner types only the password. "Forgot password?" asks for the number again, sends an OTP, then a new password (typed twice) replaces the old one.
  - `beforeSignIn` refuses a password sign-in unless the password was set this way. **Diners who set a password with an earlier build must set it again** (OTP, then a new password). Until they do, they log in with an OTP.
  - So `VITE_DINER_AUTH=otp` needs auth-functions deployed (step 2).
- **Firestore rules** (one file, `firestore.rules` at the repo root, copied into every app): each restaurant's data can only be reached by its own staff and by admins. Diners reach only their own record and orders. Menus, offers, charges and the restaurant profile stay public to read.

Everything is switched off by default, so deploying any app today changes nothing. Follow these steps in order. Rules go **last**: once they are live, an app that has not switched on sign-in is locked out.

## 1. Firebase console

1. Authentication → Sign-in method: enable **Phone** and **Email/Password**. Phone sign-in sends SMS, which is billed per message. Set an SMS region policy (India only) and a budget alert.
2. Authentication → Settings → Authorized domains: add every hosting domain the apps are served from.
3. Firestore → TTL policies: add a policy on collection group `authAttempts`, field `expiresAt`. This clears old failed-login counters.
4. IAM: the account the auth functions **run as** needs the **Service Account Token Creator** role on itself, so `staffSignIn` and `unlockSection` can sign sign-in tokens. Do not assume which account that is: look it up after the first deploy.

   ```sh
   gcloud functions describe staffSignIn --region asia-south1 --project orderin-7f8bc --format="value(serviceAccountEmail)"
   ```

   These are 1st-gen functions, so on orderin-7f8bc this is `orderin-7f8bc@appspot.gserviceaccount.com` (checked 2026-12-08), not the `-compute@` account and not `firebase-adminsdk-fbsvc@`. Give the role to THAT account, on itself:

   ```sh
   RUNTIME_SA=orderin-7f8bc@appspot.gserviceaccount.com   # the value printed above
   gcloud iam service-accounts add-iam-policy-binding "$RUNTIME_SA" \
     --member="serviceAccount:$RUNTIME_SA" \
     --role="roles/iam.serviceAccountTokenCreator" --project orderin-7f8bc
   ```

   The IAM Service Account Credentials API (`iamcredentials.googleapis.com`) must be on. The change can take a few minutes to apply. Without it, every correct staff and POS password gets "Something went wrong" (HTTP 500), and the log shows `errorCode: auth/insufficient-permission`, while wrong passwords still get "Wrong username or password".

## 2. Deploy auth-functions

This needs the billing OK in `BILLING_GUARD.md`. The functions are callables plus two Auth blocking functions, `beforeCreate` and `beforeSignIn`, with no schedules. The blocking functions need Identity Platform turned on first (Docs/SECURITY_SETUP.md, "Sign-in and order limits"). They:

- cap phone sign-ins (TODO C5);
- refuse any account made directly with a diner password email (`p<digits>@diners.orderin.invalid`), and refuse a password sign-in unless the account's verified phone is the one in that email (TODO C6). The diner app's normal flow (OTP first, then "set a password", which links the email to the phone account) is not affected.

```sh
cd auth-functions
npm ci
npx firebase-tools deploy --only functions --project orderin-7f8bc --config ../auth-functions.firebase.json
```

The folder is deliberately not referenced by any app's `firebase.json`. Create `auth-functions.firebase.json` at the repo root just for this deploy:

```json
{ "functions": [{ "source": "auth-functions", "codebase": "auth" }] }
```

## 3. Create the admin account

1. Authentication → Users → Add user, with an email and a strong password.
2. Give the account the admin claim:

```sh
cd scripts/migrations && npm install
gcloud auth application-default login
node set-admin-claim.js <that email>
```

## 4. Build and deploy the apps with sign-in switched on

Set these in each app's `.env.production` (see its `.env.example`), then build and deploy hosting as usual:

| App | Variable |
| --- | --- |
| 7 staff apps, POS | `VITE_STAFF_AUTH=server` |
| 7 customer apps | `VITE_DINER_AUTH=otp` |
| Admin | `VITE_ADMIN_AUTH=firebase` |
| All 7 customer apps, all 7 staff apps and the admin panel, optional (set it on all of them together) | `VITE_ORDER_API=server` (needs `order-functions` deployed the same way as step 2, after its billing OK) |

If the functions are not at `https://asia-south1-orderin-7f8bc.cloudfunctions.net`, also set `VITE_AUTH_FUNCTIONS_BASE_URL`.

**Pay-later tables (Maroon).** The Maroon staff app must be built with `VITE_STAFF_AUTH=server`, and `auth-functions` must be deployed (step 2). Staff tab actions need the sign-in claims that `staffSignIn` gives. Without them, the Tables board stays empty, and approving a round or settling a bill is refused.

Check each app: staff log in and open Finance, Menu and Inventory. Admin logs in and opens a restaurant's Passcodes tab. A diner logs in with an OTP, sets a password, logs out, and logs in with the password.

## 5. Hash every remaining plain-text credential

Logins are hashed automatically the first time each one is used. To do all the rest at once:

```sh
cd scripts/migrations
node migrate-credentials.js            # dry run: counts only
node migrate-credentials.js --apply
```

After this, older app builds (without `VITE_STAFF_AUTH=server`) can no longer log in.

Green's `PayrollAccess` passcode is left where it is, because the payroll sign-in function reads it there. The rules still hide it from browsers.

## 6. Deploy the rules (last)

The rules must be the **last** step (TODO D6). They refuse anyone without a real Firebase sign-in, so deploy them only when all of these are true:

- [ ] auth-functions is deployed, and its blocking functions are registered (step 2).
- [ ] The admin signs in with Firebase (`VITE_ADMIN_AUTH=firebase`, `admin` claim set, step 3).
- [ ] Every staff app and the POS are deployed with `VITE_STAFF_AUTH=server` (step 4).
- [ ] Every customer app is deployed with `VITE_DINER_AUTH=otp` and `VITE_ORDER_API=server` (step 4).
- [ ] Each of those was checked by hand: staff log in and open Finance, admin opens a restaurant, a diner logs in with an OTP and places an order.
- [ ] After every auth-functions deploy: log in on one staff app and on the POS, and check the logs show no new `auth function failed` entry.

If one app is not ready, wait: once the rules are live, that app's users are locked out.

Among other things, the rules make a diner's service requests (call waiter, ask for the bill) readable only by that diner and the restaurant's staff (TODO D6; tested in `rules-tests`).

Deploy from any one app, because every copy is identical:

```sh
cd orderin_admin
npx firebase-tools deploy --only firestore:rules --project orderin-7f8bc
```

To undo: redeploy the previous rules from git history (`git show <old-commit>:Orderin-Green-Theme/order_clients-Green/firestore.rules`).

## Known gaps (not covered by these rules yet)

- **POS before login (TODO D5, done in code):** the POS now writes nothing to Firestore until someone logs in on that device. Sales made before then wait in the device's local queue and are sent after login. Its own login accounts (the demo logins and cached cloud logins, with password hashes) stay on the device and are never sent or pulled. Older POS versions did send them, to `Restaurant/<POS id>/users`. Those documents are still in the live database and should be deleted by hand in the Firebase console. Nothing reads them any more. This was not done here because it is live data.

- **Green's staff portal, attendance phones and payroll** work without Firebase sign-in today, so `staff`, `staffRoster`, payroll and attendance collections for restaurant 6 stay open, exactly as before. Closing them means moving those screens to a server sign-in, and payroll changes need the owner's OK. Green's `staff` documents can still hold old plain-text PINs until each person's next payroll sign-in hashes them.
- **Bank details**: moved out of the public restaurant document into `Restaurant/{id}/private/bank`, which only admins can read. After deploying the admin panel, run `scripts/migrations/move-bank-details.js`: a dry run first, then `--apply`. The payment page now gets only a yes/no "bank details set" flag, never the numbers.
- **Cash/Card "paid"**: with `VITE_ORDER_API=server` (set it on the staff apps too), the server makes the counter code and keeps it in `counterCodes/{orderId}`, which only staff can read. The diner types the code the cashier reads out; the server (`confirmCounterCode`) checks it, allows 5 tries, and marks the order paid. The diner's phone no longer knows the code or writes "paid" for Cash/Card. Optional: a TTL policy on `counterCodes.expiresAt` clears codes for abandoned orders after a day.
- **Online "paid"**: with `VITE_ORDER_API=server` on the admin panel (the /pay page) and the customer apps, the server (`confirmOnlinePayment`) checks Razorpay's signature, fetches the payment from Razorpay, checks it is for exactly the order's total and was not used for another order, and only then marks the order paid. Neither page writes "paid" itself, and a failed check shows an error instead of "assuming success". Needs `RAZORPAY_KEY_SECRET` in Secret Manager (already used by the staff functions) and `order-functions/.env` with `RAZORPAY_KEY_ID` (`node razorpay-config/sync.js`).
- **Still open**: diners can still edit their own customer record, which is where orders live today, so the rules cannot yet stop a determined diner from editing an order there. Staff screens read that record. Closing it means the staff apps reading orders from `orders/{id}` (written only by the server and staff) — step 2 of `copy-orders-to-documents.js`. The /pay page also reads the customer record without a sign-in, which the new rules block; with the server flow it no longer needs to write it, but its customer-name lookup will come back empty.
- **The WhatsApp "change phone number" flow** writes to the new number's record, so the rules block it until it moves to a function. WhatsApp is on hold.

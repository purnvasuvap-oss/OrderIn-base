# 1. Firebase project

The buyer either takes over the existing project (add them as Owner in
Google Cloud IAM, then remove the old owner) or creates a new one. For a
new project:

1. **Create** a Firebase project on the **Blaze** plan (Cloud Functions and
   SMS need billing). Set a budget alert first (Billing → Budgets, e.g.
   at 50% / 90% / 100% of the expected monthly spend).
2. **Firestore**: create the default database in the region nearest the
   restaurants (today `asia-south1`, Mumbai). The functions use the same
   region: change `REGION` in `auth-functions/index.js` and
   `order-functions/index.js` if you pick another.
3. **Authentication** → Sign-in method: enable **Phone** and
   **Email/Password**. Then upgrade to **Identity Platform** (Authentication
   → Settings): the sign-in checks (`beforeSignIn`, `beforeCreate`) need it.
4. **Authorized domains**: add every hosting domain (`<site>.web.app` and
   any custom domain).
5. **SMS region policy**: allow only the countries you serve (Docs/SECURITY_SETUP.md, "SMS abuse").
6. **Hosting**: create one site per app (`firebase hosting:sites:create <name>`)
   and register a web app for each (Project settings → Your apps). Each
   web app gives the `VITE_FIREBASE_*` values for that app's `.env`.
7. **IAM**: the Cloud Functions runtime service account
   (`<project-id>@appspot.gserviceaccount.com`) needs
   **Service Account Token Creator** on itself, so staff logins can be issued.
8. **TTL**: deployed with the indexes (see 04-deploy.md); it deletes old
   login counters, rate-limit counters, counter codes and kiosk codes.
9. **Admin account**: Authentication → Users → Add user (the owner's
   email), then `cd scripts/migrations && node set-admin-claim.js <email>`
   (after `gcloud auth application-default login`).

If you move to a new project, also change `.firebaserc` in each app folder
(or pass `--project`).

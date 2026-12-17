# auth-functions

Server-side sign-in for the OrderIn apps. **Not deployed**: it is pending billing review (see `../BILLING_GUARD.md`), and the rollout order is in `../AUTH_ROLLOUT.md`.

| Callable | Who calls it | What it does |
| --- | --- | --- |
| `staffSignIn` | staff apps, POS | Checks a username and password, then returns a Firebase sign-in token with claims `{ staff, rid, role, docId }`. |
| `unlockSection` | staff apps | Checks a section passcode (Finance, Menu, …) and returns `{ ok }`. |
| `staffSetLoginPassword` | POS | Changes your own password; a manager can also change another staff member's. |
| `staffSyncEmployeeLogin` / `staffRemoveEmployeeLogin` | POS | Creates, moves or renames an employee's login, or removes it. |
| `adminListCredentials` / `adminSetCredential` / `adminDeleteCredential` | admin panel | Manages logins and passcodes. The list never contains a secret or a hash. |

Storage:

- Credentials live in `Restaurant/{id}/secureCredentials/{login|section}__{role}__{docId}` as scrypt hashes. Firestore rules deny all browser access.
- Old plain-text docs in `accessControl/roles/*` are hashed the first time they are used, or all at once by `scripts/migrations/migrate-credentials.js`.
- Lockout (TODO C2). Five wrong tries in 15 minutes from one IP for one
  username (or one section passcode) lock that IP and username pair. Each new
  lock within a day of the last one lasts longer: 15 minutes, then 1 hour,
  then 24 hours. A right password from that IP resets it. Staff on another
  IP are not locked out. Separately, 30 wrong tries from one IP, whatever
  the username, lock that IP using the same steps. The counters are in
  `authAttempts`.
- The IP is the one Google's front end appended to `X-Forwarded-For` (the
  last entry), not the first entry, which the caller can write
  (`src/clientIp.js`).
- Many IPs guessing one username are not locked. App Check (Docs/SECURITY_SETUP.md)
  and the slow password hash are what stop that.

Tests:

```sh
npm ci
npm test                                   # unit tests; emulator tests are skipped
FIRESTORE_EMULATOR_HOST=127.0.0.1:8085 npm test   # with a running Firestore emulator
```

## beforeSignIn (Auth blocking function)

Caps phone (SMS) sign-ins per number and per IP (TODO C5;
`src/dinerGuard.js`). It needs Identity Platform turned on first; see
Docs/SECURITY_SETUP.md, "Sign-in and order limits".

## Section passcodes (TODO D4)

`unlockSection` answers only this restaurant's signed-in staff (or an
admin). Wrong tries lock that IP and device (a random ID each browser keeps)
for that section, never the section for the whole restaurant; one IP is
also stopped after 30 wrong tries of any kind. A right passcode returns a
new sign-in token whose `sections` claim (`{ FinanceAccess: <unix time> }`)
opens the section for 30 minutes; the staff app signs in with it.

The Firestore rules read `sections` for the menu: adding or removing a dish
needs `menuAccess` unlocked. Edits stay open to staff, because orders and
offers change stock and prices from other pages. Finance has no collection of
its own (it reads orders and the menu), and inventory is also written by the
POS and by automatic stock deductions, so those passcodes still only guard
the staff app's screens.

### Showing saved passcodes to the admin

The admin panel's "View old passcodes" can show section passcodes in plain
text. `adminSetCredential` keeps, next to the hash, an AES-256-GCM sealed copy
(`src/passcodeSeal.js`), and only `adminListCredentials` opens it, only for an
admin. Sign-in still checks the hash. Staff login passwords are never sealed.

The key is `PASSCODE_SEAL_KEY` (32 random bytes, base64) in
`auth-functions/.env`, which is git-ignored. Make one with
`node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`.
Keep the same key from then on: with a different key, passcodes saved
earlier show as protected again, until they are set once more. Without a key,
nothing is sealed and every passcode shows as protected (the old behaviour).
Passcodes saved before this existed are stored only as a hash and can never
be shown: the admin panel labels them and says to set them again.

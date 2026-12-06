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
- Five wrong tries per IP or per account locks that account for 15 minutes. The counters are in `authAttempts`.

Tests:

```sh
npm ci
npm test                                   # unit tests; emulator tests are skipped
FIRESTORE_EMULATOR_HOST=127.0.0.1:8085 npm test   # with a running Firestore emulator
```

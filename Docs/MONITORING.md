# Monitoring

Alerts the owner sets up once in Google Cloud. Nothing here is deployed by
code.

## Failed logins (TODO C3)

`auth-functions` writes one warning log line for every wrong staff login or
section passcode:

```
login_failed { kind, rid, username | section, ip, locked }
```

- `kind` is `staff_login` or `section_passcode`.
- `locked` is `true` when this try started a lockout (see
  `auth-functions/README.md` for the lockout rules).
- The password or passcode that was tried is never logged.

### 1. Log-based metric

Google Cloud console → Logging → Log-based metrics → Create metric:

- Type: **Counter**
- Name: `orderin_login_failed`
- Filter:

  ```
  resource.type="cloud_function"
  resource.labels.function_name=("staffSignIn" OR "unlockSection")
  jsonPayload.message="login_failed"
  ```

- Labels (optional, for charts): `rid` from `jsonPayload.rid`, `ip` from
  `jsonPayload.ip`.

The same from a terminal:

```
gcloud logging metrics create orderin_login_failed --project <project> \
  --description="Wrong staff logins and section passcodes" \
  --log-filter='resource.type="cloud_function" resource.labels.function_name=("staffSignIn" OR "unlockSection") jsonPayload.message="login_failed"'
```

For lockouts only, create a second metric, `orderin_login_locked`, with the
same filter plus `jsonPayload.locked=true`.

### 2. Alert

Cloud console → Monitoring → Alerting → Create policy:

- Metric: `logging.googleapis.com/user/orderin_login_failed`.
- Rolling window: **5 minutes**, function **sum**.
- Condition: above **50** (a burst; normal mistyping is a handful an hour
  across all restaurants). Adjust after a week of real numbers.
- Notification channel: the owner's email (and SMS or app if wanted).
- Documentation field: "Someone is guessing staff logins. Check the `ip`
  and `rid` in the logs. Lockouts are automatic; if one IP is behind it,
  consider blocking it with Cloud Armor or turning on App Check
  enforcement if it is off (Docs/SECURITY_SETUP.md)."

Add a second policy on `orderin_login_locked` above **10 in 1 hour**.

### 3. Looking at a burst

Logging → Logs Explorer, with the filter from step 1. Add
`jsonPayload.ip="<address>"` or `jsonPayload.rid="<restaurant>"` to narrow
it down.

## Cost

Log-based metrics and alert policies are free within the Cloud Monitoring
free allowance at this volume. The log lines themselves count towards the
free 50 GiB of Cloud Logging a month.

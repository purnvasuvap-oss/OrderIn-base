# 5. Backups

## Automatic daily backups (set up once)

Firestore scheduled backups keep a copy of the whole database for a fixed
time, in the same region, without exporting to a bucket:

```sh
gcloud firestore backups schedules create \
  --project <project> --database='(default)' \
  --recurrence=daily --retention=14d
gcloud firestore backups schedules list --project <project> --database='(default)'
```

Restoring creates a **new** database from a backup; nothing is overwritten:

```sh
gcloud firestore backups list --project <project> --location asia-south1
gcloud firestore databases restore --project <project> \
  --source-backup=projects/<project>/locations/asia-south1/backups/<id> \
  --destination-database=restored-<date>
```

Then copy what you need back, or point a test build at the restored database.

## Before any data script

Every script in `scripts/migrations` is a dry run unless given `--apply`,
and the ones that change data ask for a backup path. Take an export first:

```sh
gcloud firestore export gs://<project>-backups/manual-<date> --project <project>
```

(Create the bucket once, in the same region, with a lifecycle rule that
deletes objects after 30 days.)

## Also back up

- Firebase Auth users: `firebase auth:export users.json --project <project>`
  (contains password hashes: store it encrypted).
- Secrets: keep the Razorpay keys and webhook secret in the company password
  manager, not only in Secret Manager.
- Git: the repository on GitHub, plus a second remote or periodic bundle
  (`git bundle create orderin-<date>.bundle --all`).

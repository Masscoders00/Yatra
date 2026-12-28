# YATRA runbook

## Before launch

- [ ] Terms and privacy text reviewed by a lawyer familiar with Indian data-protection, consumer and intermediary rules. When the text changes, update `POLICY_VERSION` in `backend/src/modules/privacy/policy.ts` so users are asked again.
- [ ] `VITE_SUPPORT_EMAIL` set, so the legal pages show a contact.
- [ ] Retention periods decided. Chat and audit history are kept until `RETENTION_CHAT_DAYS` and `RETENTION_AUDIT_DAYS` are set.
- [ ] Sending domain and email provider chosen. Personal Gmail is for testing only.
- [ ] Backups scheduled, with copies kept off the server, and one restore rehearsed.
- [ ] Uptime monitor on `/api/v1/health` and `/api/v1/health/worker`.
- [ ] A second administrator account exists.

## Deploy

1. CI must be green.
2. Take a backup.
3. Deploy the image. It serves the website and the API on one address and applies migrations on start. Run one instance (chat is in memory).
4. The worker runs inside it (`RUN_WORKER=true`). To run it separately, use the same image with the command `node dist/worker.js`.
5. Check both health addresses, then sign in and open System status.

`render.yaml` describes this setup for Render: New > Blueprint > choose the repository, then fill in the values it asks for. It redeploys when CI passes on `main`.

Limits of Render's free plan:

- It sleeps after 15 minutes without visitors, and the next visit takes about a minute. Emails, seat expiry and reminders wait until it wakes. Use a paid plan for real users.
- Mail ports are blocked, so `GMAIL_SEND_VIA=https` sends through the Gmail API.

**Rollback:** redeploy the previous image. Migrations only move forward, so make them additive: add first, remove in a later release.

## Backups

`BACKUP_KEY` is 64 hex characters: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`.
Keep a copy in a password manager. **Without the key a backup cannot be opened.**

- Back up: `npm run db:backup -w @yatra/backend` writes `backend/backups/yatra-<time>.bak`.
- Suggested targets until you decide otherwise: daily backups, kept 30 days (lose at most a day of data; restore within 4 hours).
- Sessions are not backed up, so everyone signs in again after a restore.

### Restore

1. Create a new, empty Supabase project. Check out the version of the code that made the backup.
2. Point `DATABASE_URL` at the new project and run `npm run db:migrate`.
3. `RESTORE_DATABASE_URL=<new project> npm run db:restore -w @yatra/backend -- backups/<file>.bak`
4. **Before opening the app to users, reapply account deletions** made after the backup. In the old database, or from your deletion log, get the user ids:
   `select user_id from deletion_requests where status = 'completed' and completed_at > '<backup time>';`
   For each id, in the new database:
   `insert into deletion_requests (user_id, scheduled_for) values ('<id>', now()) on conflict do nothing;`
   The worker removes them again within a minute.
5. Clear old queued mail so it isn't sent twice: `delete from email_outbox where status <> 'sent';`
6. Start the API and worker, then switch the app over.

`npm run test:integration` performs a full backup and restore every time it runs.

## If a secret leaks

| Secret | Action |
|---|---|
| `DATABASE_URL` | Reset the database password in Supabase, update the API and worker |
| `SESSION_SECRET` | Replace it. Everyone is signed out |
| `GMAIL_*` | Remove YATRA at myaccount.google.com/permissions, reset the client secret, run `npm run gmail:token` |
| `BACKUP_KEY` | Make a new key, take a new backup, delete old files |

## Common problems

- **Emails not arriving:** System status shows failed emails and the reason. Fix the cause, then choose Try again.
- **"Background jobs are not running":** restart the worker. Nothing is lost: due work is stored in the database.
- **Suspected account takeover:** set the user's `status` to `suspended`. They are signed out on their next request.

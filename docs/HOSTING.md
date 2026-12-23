# Private hosting

The cloud version is a single-owner workspace. Signup for other users is not implemented. All chat data and protected application routes require the owner's email/password session. Public binding fails closed unless an HTTPS origin, password hash, owner email and session secret are configured. The default development bind remains loopback only.

Prepare the existing owner's data with:

Set `GHOST_ADMIN_EMAIL` in your private environment before preparing a new owner account.

```sh
node --env-file-if-exists=.env scripts/prepare-cloud.mjs
```

This creates an owner account and a verified SQLite backup under ignored `.data/deployment/`. It preserves the original workspace, metadata, encrypted Google tokens, bot offset, delivery ledger and sender policy. Owner credentials, deployment environment and the backup are private local files; they must never enter a source repository or public archive. The original encryption key must accompany the encrypted token database.

The generated cloud environment starts with both live-sending gates off. Set `GHOST_PUBLIC_URL` to the real HTTPS origin. Set the Google OAuth callback to that origin's `/auth/google/callback` before any new authorization flow. Existing migrated refresh tokens retain their original client identity and encryption key. Local credential setup endpoints are disabled on the hosted service.

`Dockerfile` builds the web application and Node 24 backend. Mount a writable persistent volume at `/data`, restore the prepared snapshot as `/data/ghost-mode.sqlite` before starting the app, and supply the private environment through the hosting provider. The container does not bundle Ollama or a model; the current local model therefore requires a separately provisioned compatible runtime. Without a model, bounded learned replies and offline fallbacks remain available; that is not equivalent to hosting the complete local generator.

Cutover must leave only one active Telegram/Gmail polling worker. Verify the private login and stored history on the new host with sending paused. Stop the local worker, take and restore a final fresh backup, then enable the cloud gates and verify a new owner-controlled live test. Do not run two active workers against the same bot and inbox.

Render's free web service sleeps when idle and cannot mount a persistent disk. It does not meet the always-on requirement for this SQLite-based app. The user selected free-only hosting: do not provision a paid service as a fallback. Google credits and free-tier eligibility must be checked on the actual billing account; storage/AI subscription benefits alone do not prove a spendable balance or a permanent free deployment.

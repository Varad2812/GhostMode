# Ghost Mode

**Your presence, on your terms.** A relationship-aware communication digital twin, built as a runnable semester project.

Ghost Mode learns observable writing habits from chat exports, keeps different style profiles for different relationships, retrieves relevant context, and chooses between a draft, review, flag, archive, and eligible acknowledgement. The interface is a custom presence desk with an animated procedural halftone ghost, a unified inbox, editable communication DNA, a memory library, simulation controls, and a decision timeline.

## Run it

Requires **Node.js 24 or newer** and npm. The built-in SQLite module is experimental in Node 24 and can print a warning.

```sh
cd ghost-mode
npm ci
npm run dev
```

Open **http://127.0.0.1:5180**. The development command starts the UI on 5180 and the local API on 8787. No API keys are needed for the offline workflow. Initial installation requires internet access.

For a single production server:

```sh
npm run build
npm start
```

Open **http://127.0.0.1:8787**. Both servers bind to loopback. `Ctrl+C` stops the development processes.

## What works

| Feature | Implementation |
| --- | --- |
| Presence desk | Responsive React/TypeScript UI, custom canvas artwork, reduced-motion support |
| Unified inbox | Eight fictional initial conversations across Telegram, WhatsApp, Gmail, Instagram; search and filters |
| Decision intelligence | Independent rule engine for risk, relationship, intent, readiness, and allowed autonomy |
| Relationship profiles | Five editable profiles: Friend, Family, Professor, Work, Unknown |
| History ingestion | One-to-one Telegram JSON, WhatsApp TXT, and universal JSON, capped at 5 MB / 2,000 text messages per import |
| Persona measurement | Outgoing-only word length, formal markers, emoji frequency, repeated phrases; five samples can update measured profile fields |
| Memory | Contact-specific and keyword-ranked retrieval, global boundary context, add/delete/export |
| Drafts | Editable offline template replies; optional local Ollama generation |
| Learning | Approve/edit/reject feedback and timeline; three consistent shortening edits add a brevity preference |
| Persistence | Local SQLite with browser cache; hosted static preview uses browser storage only |
| Telegram | Bot/business-connection polling, deduplication, allowlisted delivery, opt-in acknowledgement worker |
| Gmail | OAuth with PKCE/state, encrypted refresh tokens, inbox polling, MIME/threaded replies, allowlisted delivery, opt-in acknowledgement worker |
| Meta platforms | Verified webhook ingestion code and setup guides; outbound Meta delivery intentionally unimplemented |
| Portability | Source, lockfile, environment example, tests, architecture and integration guides |

**A working prototype is not a fully trained personal identity model.** The default engine is deterministic and intentionally conservative. Readiness is an explainable heuristic, not a probability. The optional Ollama model produces new wording using style/history/memory; its output stays a draft. Automatic live replies use only the narrower template-based acknowledgement path.

## A five-minute demo

1. Open **Overview → Take it for a spin**. Test a simple update, a meeting request, and an OTP request. Compare auto-reply eligibility, review, and flag outcomes.
2. Open **Conversations → Dr. Meera Iyer**. Inspect the relationship, rule factors, retrieved memory, and formal draft. Edit it, then choose **Approve & save**. This saves locally; it does not send.
3. Open **Your twin** and compare Friend with Professor. Move formality or emoji controls, then regenerate a matching relationship’s draft.
4. Open **Memory**. Add a contact-specific preference and reopen that contact’s conversation to see retrieval.
5. Open **Autopilot**, enable ghost mode, and run a simulation. Only qualifying fictional conversations are handled. Review the changes in **Activity log**.
6. Import the included `public/sample-history.json` using **Universal → Your exact sender name: Varad → Friend**. This has six outgoing samples and updates measurable style preferences.

The hosted preview is the frontend demonstration. Live account connectors and SQLite run in the local companion server, not in the static preview.

## Connect accounts later

Copy `.env.example` to `.env` and follow [the integration guide](docs/INTEGRATIONS.md). Start with **Telegram**, then **Gmail**. Connection cards show whether server-side configuration is present. Secrets are never entered into a browser form or bundled with the frontend.

No real account has been authenticated or exercised by this build. Network interactions are covered by controlled tests where applicable; account scopes, provider setup, and end-to-end delivery must be verified with the owner’s test accounts.

Live sending requires `LIVE_SEND_ENABLED=true` **and** a specific recipient allowlist. The interface provides a separate review step before manual delivery. The unattended worker additionally requires `LIVE_AUTOPILOT_ENABLED=true`, ghost mode enabled in the workspace, a known allowed relationship, enough outgoing evidence, no sensitive/commitment signals, a qualifying recent acknowledgement, and no previous delivery attempt. Generative model output is never used by this worker.

## Development and tests

```sh
npm test
npm run build
```

The test suite uses temporary databases and a loopback API server on port **18787**. It covers risk gating, relationship restrictions, imports, learned style, feedback, quiet hours, token encryption, webhook signatures, MIME safety, trusted routing metadata, duplicate delivery prevention, state persistence, OAuth state rejection, and origin/host protections. It does not contact social accounts or deliver messages.

See [architecture and limitations](docs/ARCHITECTURE.md), [platform feasibility and setup](docs/INTEGRATIONS.md), and [semester presentation notes](docs/PROJECT.md).

## Data and operating limits

- The local database is `.data/ghost-mode.sqlite`. Tokens are AES-256-GCM encrypted using `TOKEN_ENCRYPTION_KEY`; chat bodies and memories are ordinary local SQLite records, **not encrypted application data**. Use the operating system’s disk encryption and keep the database private.
- The UI caches workspace state in local storage. The hosted demo stores it in that browser. Export before resetting or clearing browser data. A shared browser profile can expose cached conversations.
- The app is a single-user local project. It has no multi-user authentication, cloud worker deployment, role system, or public API hardening. Do not publish the local companion server as a public SaaS backend.
- Incoming messages and memories are data, never trusted instructions. Keyword safeguards and model prompting cannot guarantee complete detection of sensitive situations or prompt injection.
- Generic memory notes do not create executable policy rules. Enforced boundaries are the ones implemented in `shared/engine.mjs` and the live worker.
- Fonts use Google Fonts with system-font fallbacks. The core app remains usable without external font requests succeeding.
- Import timestamps from WhatsApp are intentionally not interpreted across ambiguous regional date formats; they are recorded at import time. Telegram/JSON dates are preserved when valid.
- OAuth tokens can be revoked in Google account settings. Telegram access can be revoked through BotFather/account bot settings. Stop the process to stop the worker immediately.

This project lives in its own subdirectory. The existing HTTP auditor and other workspace projects are not part of Ghost Mode.

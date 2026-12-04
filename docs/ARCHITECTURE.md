# Architecture and implementation notes

## Communication pipeline

```mermaid
flowchart LR
  A[Chat export or official connector] --> B[Normalized conversation]
  B --> C[Outgoing style evidence]
  B --> D[Relationship and intent rules]
  E[User-controlled memories] --> F[Contact and keyword retrieval]
  C --> G[Decision engine]
  D --> G
  F --> G
  G --> H{Next action}
  H --> I[Draft or review]
  H --> J[Flag or archive]
  H --> K[Eligible acknowledgement]
  I --> L[Template or optional local model]
  L --> M[User edits and approves]
  K --> N[Simulation or gated live worker]
  M --> O[Feedback and preference update]
  O --> C
```

The decision engine is separate from language generation. An LLM cannot choose an arbitrary recipient, change a delivery allowlist, or upgrade a flagged decision into an automatic send.

## Modules

| Location | Responsibility |
| --- | --- |
| `src/App.tsx` | Application views, controlled editing, forms, navigation, dialogs, and local persistence orchestration |
| `src/PresenceField.tsx` | Responsive procedural halftone ghost canvas; respects reduced motion |
| `src/styles.css` | Custom responsive visual system, source-authored without a dashboard template |
| `src/types.ts` | Frontend domain types |
| `shared/demo.mjs` | Fictional demonstration data and default style profiles |
| `shared/engine.mjs` | Pure persona measurement, import parsing, memory retrieval, decision rules, templates, feedback, quiet hours |
| `server/store.mjs` | SQLite workspace, metadata, encrypted OAuth tokens, outbox claims |
| `server/connectors.mjs` | Telegram/Gmail ingestion and delivery, Google OAuth helpers, Meta signature and message ingestion |
| `server/model.mjs` | Optional loopback Ollama draft generation with structured output |
| `server/index.mjs` | Local HTTP API, trusted routing preservation, validation, OAuth callbacks, static serving, opt-in worker |
| `scripts/dev.mjs` | Starts and stops Vite and the API together |
| `tests/` | Controlled engine, connector, and local HTTP tests |

No paid backend, Redis, Supabase, or external vector database is required. Node’s built-in HTTP, crypto, filesystem and SQLite support keep the local server dependency-light. React, Vite and Lucide are declared in the lockfile.

## State and storage

A workspace has contacts, conversations, per-relationship styles, memories, autonomy settings, events, and feedback. A conversation has a source (`demo`, `import`, `live`) independent of its status (`pending`, `handled`, `rejected`). “Handled” alone means handled in the workspace. Actual successful connector delivery sets `deliveredAt` and an outbox result.

`workspace` stores the serialized single-user state. `meta` stores polling cursors, business-connection records and encrypted Google credentials. `outbox` stores one delivery attempt per platform incoming-message identifier. OAuth tokens use AES-256-GCM with an environment-provided key; text records are not encrypted by the application.

The browser hydrates from the local server when present, then caches locally and debounces saves to the API. In a static hosted demo, it uses browser storage. Failed persistence is visibly reported. A stale client cannot replace trusted live routing fields or erase newly ingested live records. This is not a collaborative synchronization system; use one active editing tab for real-account experiments.

## Persona and memory

Only outgoing messages contribute to measurable style evidence. `analyzePersona` reports sample count, mean word count, emoji frequency, formal markers, and repeated word pairs. `learnStyle` requires at least five samples, then updates formality, brevity, emoji frequency and observed greetings/closings. Warmth remains a user-set preference. It does not infer personality, intimacy, or relationship truth from private text.

A profile is selected by a user-assigned relationship. Incoming live contacts always begin as Unknown. Display names never establish identity. Imported contacts are not automatically merged into a live platform identity; deliberate identity-linking is a future improvement.

Memory retrieval adds a contact-match weight and keyword overlap, includes general boundary context, excludes other contacts’ private memories, and returns at most three items. This is lexical retrieval, not embeddings or a vector search claim. A model sees the selected context for a draft; the offline engine mainly uses relationship/style templates and the incoming intent.

## Decision and learning

Risk keywords cover representative credentials, financial requests, legal/health content, sensitive situations, and some instruction-like input. Commitment and unknown-sender rules request approval. Spam-like informational content can be archived. Enabled, sufficiently evidenced, allowed low-risk acknowledgements can qualify for automation. The readiness score is a rule trace, not a statistical certainty.

Feedback is recorded by relationship. Three edits that reduce draft length below 70% of the original can add a single shorter-replies preference and increase brevity. One edit or rejection does not redefine a persona. This demonstrates consistent-feedback adaptation without claiming model fine-tuning.

Live automation adds stronger requirements than the visual simulation: a narrow full-message acknowledgement pattern, recent message time, server environment gates, recipient allowlists, connector rights, and delivery idempotency. It uses the offline acknowledgement generator. Local-model drafts require human review.

## API

| Method | Route | Purpose |
| --- | --- | --- |
| GET | `/api/health` | Real storage/mode/send-gate status |
| GET, PUT | `/api/state` | Load/save validated workspace |
| GET | `/api/status` | Connector and model configuration booleans, no secrets |
| POST | `/api/generate` | Generate a draft using the stored conversation ID |
| POST | `/api/lab` | Run a bounded fictional test message |
| POST | `/api/sync/telegram` | Poll Telegram updates |
| POST | `/api/sync/gmail` | Read a bounded set of recent Gmail inbox messages |
| POST | `/api/conversations/:id/send` | Deliver a specifically reviewed live reply, with independent server gates |
| GET | `/auth/google` | Begin Google OAuth with state and PKCE |
| GET | `/auth/google/callback` | Validate browser state, exchange code, encrypt tokens |
| GET, POST | `/webhooks/meta` | Verify callback or ingest signed Meta text events |

Mutation bodies use JSON, Host and Origin are checked, requests are bounded, and server errors do not expose credential-bearing platform URLs. Client-generated live messages are rejected. Live incoming text and routing metadata are preserved from the server record.

## Limits and next engineering steps

The prototype does not claim semantic embeddings, a trained twin, calibrated confidence, perfect content safety, a production-grade multi-account service, or verified real account connectivity. No real platform account was available during implementation.

The next substantial work is testing actual owner-controlled Telegram/Gmail accounts, then deliberate identity linking, per-platform incremental sync and revocation controls, more robust intent/risk evaluation, retrieval evaluation, browser-cache controls, concurrent-state versioning, and a properly authenticated cloud deployment if always-on operation is needed. WhatsApp/Instagram outbound support remains contingent on account/use-case eligibility.

# Architecture and implementation notes

## Cross-channel evidence and preference persistence

WhatsApp owner exports are the primary style corpus, followed by explicit owner edits. Direct contact evidence and relationship-level evidence remain scoped; an uncertain sender can use general writing measurements without retrieving another person's private exchanges. The evidence label identifies the primary source. Completion questions are recognized before positive-news rules. Generic task questions can receive a learned clarification; a specified task's status requires current owner facts. Family check-ins have a bounded reply and model drafts are checked for mismatched peer addresses or unrelated night closings.

Palette edits use `PATCH /api/styles` with field validation and an optimistic `styleRevision`. This synchronous partial write is independent of connector I/O. Background sync, delivery and permission updates preserve a newer preference revision when saving their earlier state snapshot. Stale full snapshots cannot overwrite newer styles. `shared/workspace-save.mjs` sends only changed preferences, retries revision conflicts and transient busy responses, and reconciles the server's canonical styles. Full workspace updates retain their separate validation and trusted live-routing preservation.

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

Only usable owner-written outgoing messages from imported history and manual edits contribute to personal style evidence. Demonstrations, generated drafts, media and private identifiers are excluded. `analyzePersona` reports sample count, mean word count, emoji frequency, formal markers, and repeated word pairs. `learnStyle` requires at least five samples, then updates formality, brevity, emoji frequency and observed greetings/closings. Warmth remains a user-set preference. It does not infer personality, intimacy, or relationship truth from private text.

Profiles prioritize contact-specific evidence before relationship-level patterns. Incoming live contacts begin uncertain. A balanced vocabulary classifier fitted to labelled import windows combines conversation evidence with recent incoming human messages to estimate relationship tone automatically. An explicit owner setting remains authoritative. Display names never establish identity. Approved examples written by someone else use `evidenceRole: reference` and retain a `referenceAuthor`; they contribute separately labelled formal phrasing patterns and are excluded from the owner’s sample counts and private example retrieval.

Memory retrieval adds a contact-match weight and keyword overlap, includes general boundary context, excludes other contacts’ private memories, and returns at most three items. This is lexical retrieval, not embeddings or a vector search claim. A model sees the selected context for a draft; the offline engine mainly uses relationship/style templates and the incoming intent.

## Decision and learning

Local review and delivery have separate lifecycles. A live saved draft has status `draft` and stays out of sent history. Legacy local approvals without a delivery receipt are normalized to drafts. Browser state writes cannot insert live sent turns or forge `deliveredAt`; connector send success creates the outgoing turn and receipt. The UI reserves review controls for sensitive/current-fact cases and shows automatic eligibility for ordinary permitted messages. Adding a Gmail sender saves the permission immediately.

WhatsApp evidence is primary for email writing too. Current human cues such as `bhau` can select a familiar peer register without identity mapping. Bounded phrase selection and dialogue continuations are shared across Gmail and chat; the channel does not force a formal canned greeting. General style transfers across relationships while private historical exchanges remain contact-scoped.

Risk keywords cover representative credentials, financial requests, legal/health content, sensitive situations, and some instruction-like input. Commitment and unknown-sender rules request approval. Spam-like informational content can be archived. Enabled, sufficiently evidenced, allowed low-risk acknowledgements can qualify for automation. The readiness score is a rule trace, not a statistical certainty.

Feedback is recorded by relationship. Three edits that reduce draft length below 70% of the original can add a single shorter-replies preference and increase brevity. One edit or rejection does not redefine a persona. This demonstrates consistent-feedback adaptation without claiming model fine-tuning.

Live automation uses the explicit channel policy, full-message acknowledgements or greetings, per-sender activation time, freshness, cooldowns, thread limits, environment gates, connector rights and delivery idempotency. Greeting-only mode uses short reply patterns. Conversational mode adds bounded topic-aware follow-ups and constrained local generation with output validation. Current facts and availability still require owner context. Permissions and the latest incoming turn are rechecked after generation.

## API

`GET /api/docs` serves the local Swagger UI and `GET /api/openapi.json` serves its OpenAPI 3.0.3 contract. `server/api-docs.mjs` exposes only an allowlist of installed UI assets, applies a same-origin content security policy, and disables external validation. The documentation routes remain behind the existing cloud owner-session guard. API request schemas and responses are defined in `server/openapi.mjs`; the test suite validates the specification and verifies that reading documentation does not mutate workspace state.

| Method | Route | Purpose |
| --- | --- | --- |
| GET | `/api/health` | Real storage/mode/send-gate status |
| GET, PUT | `/api/state` | Load/save validated workspace |
| GET | `/api/status` | Connector and model configuration booleans, no secrets |
| GET, PUT | `/api/automation` | Inspect and update exact sender permissions, voice links and channel switches |
| POST | `/api/setup/telegram`, `/api/setup/gmail` | Validate and privately save local credentials |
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

The prototype does not claim semantic embeddings, fine-tuned model weights, calibrated confidence, perfect content safety, or a production-grade multi-account service. Local Telegram and Gmail integrations are implemented; live verification is specific to the owner's configured accounts and recorded delivery receipts.

Further work includes broader intent and retrieval evaluation, per-platform incremental sync and revocation controls, browser-cache controls, concurrent-state versioning, and a properly authenticated cloud deployment for always-on operation. WhatsApp/Instagram outbound support remains contingent on account/use-case eligibility. Relationship tone inference does not require identity linking.

Personalization is implemented in `shared/voice.mjs`, locale-aware WhatsApp parsing in `shared/whatsapp.mjs`, ZIP extraction in `shared/import-file.mjs`, and the stricter automatic delivery policy in `server/automation.mjs`. Model context retrieves same-contact exchange examples; relationship-only contexts receive general safe writing patterns. Reference writers contribute only bounded formal sentence patterns, not their identity or private exchange contents.

`server/autonomous.mjs` is a delivery adapter around the same `server/model.mjs` generator used by Meet your twin. Preview and live replies therefore share context construction, imported writing evidence, prompt, model settings and conversation repairs. Shared bounded plans and output checks live in `shared/reply-policy.mjs`; the adapter adds the automatic disclosure only after validation. A review requirement or generation error becomes an unsent draft with an explicit reason and no outbox claim. `shared/live-context.mjs` strips quoted email and assembles true same-thread turns without copying outgoing messages into unrelated records. Sender cooldowns apply to both modes, with shorter intervals and human-thread continuations in conversational mode. Delivery events are server-preserved when a stale browser snapshot is saved.

## Context and relationship learning

`shared/relationship-learning.mjs` fits weighted token likelihoods from labelled imported windows, balances by contact, removes identifying names/numbers, adds explicit conversation cues, and abstains when evidence is weak. It never trains on model-generated responses or on its own predictions. Ingestion updates attributed relationship estimates for unlinked live senders; the existing recipient policy remains a separate hard gate.

`shared/context-learning.mjs` creates dated source passages, recurring-topic summaries, conservative reusable questions and weighted keyword retrieval. Original contact identity scopes private historical passages. Estimated relationships permit only general topic and non-identifying phrasing patterns across contacts. Reference-writer messages are excluded from factual context. Context uses historical provenance rather than treating old statements as current facts. The Memory panel exposes supporting message IDs/dates and allows summaries to be hidden without deleting the source export.

`GET /api/learning` reports the index and estimates. `POST /api/learning/rebuild` refreshes source learning without changing sender permissions. The worker notices imported-corpus changes automatically. `POST /api/lab` accepts `autoRelationship: true` for name-free, no-send previews.

`shared/situational-voice.mjs` tags conversational situations and learns bounded phrase banks and orthographic frequencies from owner-authored imported messages. Phrase ranking combines total frequency with frequency after similar incoming situations. Only whitelisted, non-identifying speech acts transfer across a relationship. The module never transfers a past factual reply or infers the owner's current mood from old statements. Live and preview generation share this module. Roman Hindi status inventions and helper boilerplate are checked before model output is accepted. A conversational Telegram availability ping permits only a neutral response, not an availability decision.

The lab accepts a validated `history` of at most eight inbound/outbound text turns (1,500 characters each). Simulation turns stay in a cloned state and never persist as identities, imported style examples or live delivery candidates. Earlier human turns may inform a relationship estimate; generated turns never teach relationship labels or voice.

The dialogue-learning index covers all imported sources and excludes reference writers and live/generated messages from the owner's response measurements. It pairs each eligible outgoing historical reply with the preceding incoming block, within six hours, and groups writing measurements by relationship and incoming language cues. Tone-specific groups with fewer than five samples fall back to relationship-wide measurements. Only aggregate style markers transfer across contacts; private reply text is not included in this index.

`dialogueState` tracks recent human turns, a bounded topic, simple sentiment, conversation phase, and whether the latest message actually requires an owner fact. Boredom follow-ups advance the conversation instead of restarting with “what are you doing?”. A new explicit task resets that phase. Repetition checks compare normalized recent questions, including common Roman Hindi spelling variants. Unusable casual drafts can be replaced with a checked continuation; sensitive requests and current-fact decisions retain their separate gates. The lab labels generated previews separately from live delivery policy and displays relevant style evidence instead of a misleading zero sender-specific sample count.

Elliptical clarification and preference turns use the last preceding outbound speech act (watching, music, walk, unfinished task or day). A bounded continuation expands that same suggestion before generic planning or model fallback. Explicit subject nouns prevent unrelated attachment; full owner-location and availability questions retain their gates. Retrospective dialogue construction excludes the current message's later delivered response. Relationship inference retains an explicit recent human cue across neutral messages, recomputing it from a 24-hour/32-message window rather than persisting its own predictions. Language matching is independent of that role estimate.

`shared/speech-acts.mjs` recognizes complete short attention openings and bounded informational attendance notices. A greeting followed by a substantive request is not stripped into an opener. `activeConversationTurns` resets the Telegram/WhatsApp topic at a fresh human greeting; original records and relationship evidence remain intact. Gmail thread history is retained. Unsupported personal model claims may be returned in `reviewDraft` with an empty accepted `text`; private and copied-history output is excluded. The preview presents editable approval, regeneration and discard actions without persisting identities or enabling delivery. A browser abort/timeout ends the preview wait; live dispatch still requires the separate server policy.

Viewing proposals are resolved against any active watch suggestion, including an unspecific “Kuch dekhle”; the prior reply need not already name a genre. A conservative closing detector recognizes complete Roman Hindi and English sign-offs with neutral filler prefixes. Closing intent precedes boredom/rejection handling, chooses a bounded or observed farewell, and never reopens the topic with a question. Earlier closing turns bound subsequent Telegram/WhatsApp active context, while Gmail history and stored raw records are preserved. Negated goodbyes and messages containing a substantive unresolved request do not match the closing detector.

<p align="center">
  <img src="docs/assets/github-banner.svg" alt="Ghost Mode — Your voice. A little more room." width="100%" />
</p>

<p align="center">
  <a href="https://github.com/Varad2812/GhostMode/actions/workflows/ci.yml"><img src="https://github.com/Varad2812/GhostMode/actions/workflows/ci.yml/badge.svg" alt="Tests and build" /></a>
  <img src="https://img.shields.io/badge/Node.js-24%2B-496b44?style=flat-square" alt="Node.js 24 or newer" />
  <img src="https://img.shields.io/badge/React-19-496b44?style=flat-square" alt="React 19" />
  <img src="https://img.shields.io/badge/Storage-SQLite-496b44?style=flat-square" alt="SQLite storage" />
  <img src="https://img.shields.io/badge/Model-Local_Ollama-496b44?style=flat-square" alt="Local Ollama model" />
  <img src="https://img.shields.io/badge/API-OpenAPI_3.0-496b44?style=flat-square" alt="OpenAPI 3.0" />
</p>

<p align="center"><strong>A communication twin that learns how you write, understands the conversation, and replies within your permissions.</strong></p>
<p align="center">
  <a href="#the-idea">The idea</a> ·
  <a href="#run-it-locally">Run locally</a> ·
  <a href="#inside-the-twin">Architecture</a> ·
  <a href="#explore-the-api">Swagger</a> ·
  <a href="#the-team">The team</a>
</p>

---

## The idea

You write differently to a friend, a professor and your family. Ghost Mode brings those differences into a single communication workspace.

Import WhatsApp history, explore the patterns behind your writing, and test a conversation in **Meet your twin**. Connect Telegram and Gmail when you want permitted live replies. The preview and live channels share the same context builder, response engine and local model settings.

> **Your history teaches your voice. Current facts still come from you.**

Built as a semester project, Ghost Mode combines a custom interface, local language generation, relationship estimation and an explicit delivery policy.

## What makes it Ghost Mode

| | What it does |
| :-- | :-- |
| **Your voice, by relationship** | Measures reply length, common expressions, emoji usage and register from owner-written messages. Friend, Family, Professor, Work and Unknown have their own preferences. |
| **A conversation that carries forward** | Tracks the current topic, emotional cues, short follow-ups and informal goodbyes. A message like “standup?” can continue an earlier viewing suggestion. |
| **One writer across channels** | Meet your twin, Telegram and Gmail use the same generation pipeline. WhatsApp writing evidence also informs email replies. |
| **Evidence you can inspect** | Shows imported sample counts, relationship estimates, dated context passages and the basis behind a reply. |
| **Autonomy with your say** | Exact Gmail sender permissions, Telegram everyone/selected mode, cooldowns and editable reply limits control live sending. |
| **A visible delivery record** | A saved draft stays a draft. Successful connector delivery records a receipt and prevents another attempt for that incoming message. |
| **A custom presence desk** | A responsive cream-and-forest interface with a procedural animated halftone ghost, editable voice palette and conversation drawers. |

## Where it works

| Channel | Current implementation |
| :-- | :-- |
| **Telegram** | Live bot message ingestion and permitted replies. Supported business-connection routing is implemented. A normal bot communicates through its bot identity. |
| **Gmail** | Google OAuth, incoming plain-text email sync, exact sender permissions and threaded replies. |
| **WhatsApp** | Personal ZIP/text exports for writing and context learning. Optional signed business webhook ingress is implemented; outbound Meta delivery is not implemented. |
| **Instagram** | Optional signed webhook ingress and integration guidance; outbound delivery is not implemented. |

Platform setup and eligibility details are in [the integration guide](docs/INTEGRATIONS.md).

## Run it locally

**Requirements:** Node.js **24+** and npm. Ollama is optional for local generative replies.

```bash
git clone https://github.com/Varad2812/GhostMode.git
cd GhostMode
npm ci
cp .env.example .env
npm run dev
```

| Local service | Address |
| :-- | :-- |
| Dashboard | [localhost:5180](http://127.0.0.1:5180/) |
| Swagger UI | [localhost:5180/swagger](http://127.0.0.1:5180/swagger) |
| OpenAPI JSON | [localhost:5180/api/openapi.json](http://127.0.0.1:5180/api/openapi.json) |
| Backend health | [localhost:8787/api/health](http://127.0.0.1:8787/api/health) |

A fresh checkout starts with fictional demonstration data. Your own accounts, chat exports and credentials are configured locally. Live sending is off in `.env.example`.

For a production frontend build served by the Node backend:

```bash
npm run build
npm start
```

Then open [localhost:8787](http://127.0.0.1:8787/).

### Add local language generation

With a compatible model installed in Ollama, set these values in your private `.env`:

```dotenv
OLLAMA_URL=http://127.0.0.1:11434
OLLAMA_MODEL=qwen3.5:2b-q4_K_M
```

The model tag above is the development configuration used for this project. Restart the app after editing the environment. Bounded learned replies and offline previews also work without a configured model.

### Make it yours

1. **Import history.** Upload a WhatsApp ZIP/text export and identify your outgoing messages and relationship label. Writing references from someone else stay separately attributed.
2. **Meet your twin.** Try a multi-turn conversation, inspect the evidence and compare relationship tones.
3. **Connect accounts.** Configure a Telegram bot and authorise Gmail through **Connections**. Follow [the setup guide](docs/INTEGRATIONS.md).
4. **Choose who gets replies.** Add exact Gmail addresses, choose Telegram permissions and select a reply mode in **Live replies**.
5. **Enable automation.** After testing with your own accounts, enable the private environment gates and save your channel permissions.

Rolling 24-hour limits default to **500 Telegram replies** and **50 Gmail replies**. Both are editable from 1–5000; the dashboard shows usage. New sender permissions apply to subsequent incoming messages. The local server and model must remain available for live operation.

## Inside the twin

```mermaid
flowchart LR
  W[WhatsApp exports] --> L[Writing and relationship learning]
  T[Telegram / Gmail] --> C[Current conversation]
  L --> E[Scoped context and voice evidence]
  C --> E
  E --> G[Shared response engine]
  O[Local Ollama model] <--> G
  G --> P{Delivery policy}
  P --> A[Permitted automatic reply]
  P --> R[Owner input or review]
  A --> D[Platform receipt and outbox record]
  R --> F[Owner edits and feedback]
  F --> L
```

The learning pipeline filters unusable records, measures writing habits, estimates relationship tone and retrieves dated passages. General writing patterns can transfer across conversations; another contact's private facts do not.

The response engine combines bounded conversational patterns with a local model. It checks for unsupported personal claims, private information, copied historical facts and repeated questions. Missing facts or decisions stay for owner input. Permissions are checked again after generation and before delivery.

### Technology stack

| Layer | Technologies and purpose |
| :-- | :-- |
| **Interface** | React 19, TypeScript, custom CSS, Canvas 2D and Lucide icons. |
| **Local server** | Node.js 24, built-in HTTP APIs and a polling worker. |
| **Persistence** | SQLite workspace, connector metadata and delivery ledger; browser cache for the interface. |
| **Reply generation** | Ollama with structured JSON output, shared prompts and conversation-aware reply rules. |
| **Learning** | Custom export parsing, statistical writing profiles, weighted vocabulary relationship estimates and keyword-based context retrieval. |
| **Import** | `fflate` ZIP extraction and locale-aware WhatsApp text parsing. |
| **Connections** | Telegram Bot API, Gmail API, OAuth 2.0 with PKCE/state and MIME email construction. |
| **Token storage** | AES-256-GCM encryption for stored Google token material. |
| **API documentation** | Swagger UI, OpenAPI 3.0.3 and Swagger Parser validation. |
| **Verification** | Node Test Runner, strict assertions, isolated databases, mocked transports and TypeScript/Vite builds. |

### Project map

```text
GhostMode/
├── src/                 Dashboard, twin preview and connection controls
├── shared/              Parsing, writing evidence, context and dialogue logic
├── server/              API, local model adapter, storage and connectors
├── scripts/             Development runner and private data utilities
├── tests/               Engine, API and delivery regression checks
├── docs/                Architecture, integrations and presentation notes
├── public/              Fictional sample history and visual assets
└── .env.example         Credential-free configuration template
```

## Explore the API

Open **[Swagger UI](http://127.0.0.1:5180/swagger)** after starting the app. Expand an endpoint, choose **Try it out**, enter its inputs and select **Execute**. Loopback mode requires no API token; configured private cloud mode uses its owner login session.

| Endpoint | Purpose |
| :-- | :-- |
| `GET /api/status` | Read connection and model status. |
| `GET /api/automation` | Inspect saved permissions, limits and usage. |
| `POST /api/lab` | Try a fictional conversation without sending. |
| `POST /api/generate` | Prepare a draft for a stored conversation ID. |
| `POST /api/learning/rebuild` | Refresh learning from imported history. |
| `POST /api/conversations/{id}/send` | Deliver a reviewed reply through a permitted live connector. |

Example context demo for `POST /api/lab`:

```json
{
  "relationship": "Unknown",
  "autoRelationship": true,
  "platform": "Telegram",
  "message": "standup?",
  "history": [
    { "direction": "inbound", "text": "bhai bore ho raha hai" },
    { "direction": "outbound", "text": "Kuch dekhle" }
  ]
}
```

The full contract is available at `/api/openapi.json` and defined in [server/openapi.mjs](server/openapi.mjs). The live-send endpoint sends a real message; previews remain simulations.

## Verification

```bash
npm test           # Regression checks with temporary data and mocked transports
npm run build     # Type checking and production frontend build
npm run check     # Both checks together
```

The suite covers parsing, relationship estimates, dialogue continuity, preview/live generation parity, sender permissions, quota recovery, token handling, API validation and duplicate delivery protection. GitHub Actions runs the same checks for pushes and pull requests.

## The team

Module ownership for the semester project:

| Member | Area |
| :-- | :-- |
| **Varad** | System architecture and twin response engine. |
| **Rohan** | Frontend, interaction design and review controls. |
| **Ganraj** | Backend, persistence and channel integrations. |
| **Vaibhav** | Data preparation, persona and context learning. |
| **Sujal** | Testing, evaluation and technical documentation. |

## Project notes

- Personalisation uses measured patterns, retrieval and model prompting. Model weights are unchanged, and relationship scores are evidence estimates rather than verified identity or accuracy scores.
- This is a local, single-owner prototype. Public multi-user signup and always-on hosting are outside the current demonstration scope.
- OAuth tokens are encrypted; chat bodies and memories are ordinary local SQLite records. Browser cache also contains workspace data.
- `.env`, private deployment files, databases and chat-export archives stay outside Git. The repository includes fictional sample data and a configuration template.

| Read more | Contents |
| :-- | :-- |
| [Architecture](docs/ARCHITECTURE.md) | Pipeline, modules, state, APIs and implementation limits. |
| [Integration guide](docs/INTEGRATIONS.md) | Telegram, Gmail and optional Meta setup. |
| [Semester presentation notes](docs/PROJECT.md) | Demo narrative and viva discussion. |
| [Private hosting notes](docs/HOSTING.md) | Prepared deployment path and local/cloud cutover considerations. |

---

<p align="center"><strong>Ghost Mode</strong><br/><sub>A little more breathing room. Your words. Your relationships. Your pace.</sub></p>

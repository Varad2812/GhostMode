# Platform feasibility and integration guide

Checked against official documentation on **4 December 2026**. Platform eligibility and permissions must be rechecked when connecting a real account.

## Which platforms can represent you?

| Platform | Can it automatically reply? | Important distinction | This build |
| --- | --- | --- | --- |
| Telegram | Yes, within the chosen API’s permissions | A normal bot speaks as the bot. A connected business bot can process selected account conversations and reply on the account’s behalf. Business reply rights apply to chats with an incoming message in the previous 24 hours. | Polling, business connection updates, trusted routing, allowlisted manual delivery, and a narrow unattended acknowledgement worker |
| Gmail | Yes, through authorized Gmail API access | Personal accounts can authorize read/send scopes. Broad inbox access uses restricted scopes; external distribution introduces verification requirements. | OAuth, token refresh/encryption, recent plain-text inbox sync, threaded replies, and a narrow unattended acknowledgement worker |
| WhatsApp | Conditional for an eligible business use case | Cloud API is the Business Platform, not a general API for personal WhatsApp history or personal-account cloning. The 24-hour customer service window and current AI-provider eligibility rules both matter. | Personal export import; signed business webhook ingestion; no outbound Meta delivery |
| Instagram | Conditional for professional accounts | The official messaging APIs support professional accounts and eligible user-initiated conversations. Standard personal-account DMs are not generally available for arbitrary automation. | Connector guide and signed webhook ingestion; no outbound Meta delivery |

Telegram’s current documentation says connecting a business bot does **not** require Telegram Premium. Avoid relying on old tutorials that state otherwise. Use the available account client settings and current API documentation to verify eligibility. [Connected business bots](https://core.telegram.org/api/bots/connected-business-bots), [business reply rights](https://core.telegram.org/tdlib/docs/classtd_1_1td__api_1_1business_bot_rights.html).

Gmail provides explicit message-send methods and requires MIME messages encoded as base64url. Reading history and sending replies are separate scopes. [Sending messages](https://developers.google.com/workspace/gmail/api/guides/sending), [scope classifications](https://developers.google.com/workspace/gmail/api/auth/scopes).

WhatsApp’s current documentation limits general-purpose AI providers to markets where Meta is legally required to permit them. A personal digital twin cannot be assumed eligible merely because a business account exists. The team should use exports for persona learning and treat live WhatsApp as conditional until the exact use case is accepted. Service replies still use the 24-hour window. [AI-provider policy](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing/ai-providers/), [non-template message rules](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing/non-template-messages/).

Instagram Login supports professional accounts without requiring a linked Facebook Page in that flow. Normal conversations use the standard 24-hour window; the current changelog describes some ad-originated conversations with an extended window. Do not treat human-agent exceptions as permission for unattended bot replies. [Instagram messaging](https://developers.facebook.com/documentation/business-messaging/instagram-messaging/), [current changelog](https://developers.facebook.com/documentation/business-messaging/instagram-messaging/changelog/).

## First integration: Telegram

1. In Telegram, create a bot through **@BotFather**. Keep the token in `.env` as `TELEGRAM_BOT_TOKEN`. Never paste it into chat screenshots or commit it.
2. Start by messaging that bot from an owner-controlled test account. An ordinary bot does not magically read your personal inbox or old conversations.
3. Restart `npm run dev`, open **Connections → Telegram → Sync incoming messages**. The sync uses `getUpdates`, so do not simultaneously configure a Telegram webhook or run a second polling consumer.
4. Inspect the new contact. It starts as **Unknown**, regardless of its display name. Assign a relationship only after verifying the real sender. The chat identifier is in the conversation’s trusted `external.chatId` field in a workspace export.
5. Put only test chat IDs in `TELEGRAM_ALLOWED_CHAT_IDS`, comma-separated. Set `LIVE_SEND_ENABLED=true`, restart, and review one reply using the separate **Review live delivery** action in the conversation drawer.
6. For replies on behalf of your own account, enable the bot’s business capability and connect it using the Telegram account’s supported bot settings. Restrict the conversations it can access. Ghost Mode handles `business_connection` and `business_message` updates and passes `business_connection_id` on replies.
7. Business delivery checks the saved connection’s enabled state, reply right, and 24-hour incoming-message window.

There is no MTProto personal-user session automation in this build. If explored later, treat it as a separate authenticated client integration, with its own API terms, session security, and rate limits—not as the Bot API.

Reference: [Telegram Bot API](https://core.telegram.org/bots/api).

## Second integration: Gmail

1. Create a Google Cloud project, enable **Gmail API**, and configure OAuth consent for your own test account.
2. Create an OAuth **Web application** client and set this exact authorized redirect URI:

```text
http://127.0.0.1:8787/auth/google/callback
```

3. Configure `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and a random `TOKEN_ENCRYPTION_KEY`. Generate the encryption key locally:

```sh
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

4. Restart the server. Perform Google authorization through **http://127.0.0.1:8787**, using **Connections → Gmail → Authorize Google account**. Use the same host throughout OAuth so the state cookie matches. The callback checks a 10-minute per-attempt state cookie and PKCE verifier.
5. Sync incoming messages. The current adapter fetches up to 15 inbox messages from the last seven days, skips promotions, list mail, auto-submitted mail and sent mail, and imports plain text only. It does not crawl your full account history. Gmail HTML-only messages and attachments are skipped.
6. Add a trusted test address to `GMAIL_ALLOWED_RECIPIENTS`, set `LIVE_SEND_ENABLED=true`, restart, then use **Review live delivery**. The recipient and threading fields come from server-ingested metadata, not an arbitrary address entered by a model.
7. Keep the encryption key stable. Changing or losing it makes existing stored refresh tokens unreadable; revoke the old grant and authorize again if needed.

The requested scopes are `gmail.readonly` and `gmail.send`. Test users can exercise a development app subject to Google’s current restrictions. Publishing broadly is a separate verification and policy task. OAuth testing grants may expire; reconnect when Google requires it.

References: [OAuth web-server flow](https://developers.google.com/identity/protocols/oauth2/web-server), [Gmail scopes](https://developers.google.com/workspace/gmail/api/auth/scopes), [Gmail sending](https://developers.google.com/workspace/gmail/api/guides/sending).

## Optional unattended acknowledgements

Both platforms have delivery code. Turn on unattended operation only after testing manual delivery to owner-controlled recipients:

```dotenv
LIVE_SEND_ENABLED=true
LIVE_AUTOPILOT_ENABLED=true
```

The process runs a cycle every 30 seconds. It polls configured Telegram and authorized Gmail, then considers live pending messages. It does **not** use Ollama-generated text for unattended sends.

All of these conditions must pass:

- Ghost mode is enabled in the workspace and quiet hours are inactive.
- The verified contact has an explicitly assigned relationship included in the autonomy settings.
- The readiness score meets the configured threshold, including previous outgoing evidence.
- The message is low risk and needs no commitment or availability confirmation.
- Its full text matches the narrow acknowledgement pattern accepted by the live worker.
- The incoming message is less than one hour old.
- The recipient is explicitly allowlisted in the environment.
- No earlier outbox claim exists for that incoming platform message.

Every automatic reply includes a visible Ghost Mode auto-reply notice. Per-message claims are stored before delivery. A timeout or failure leaves an **uncertain** record; the app will not retry blindly. Inspect the actual platform and the outbox before repairing a failed delivery manually. The app’s Activity log reports the need for attention.

Stopping the process stops polling. No external scheduler is installed. This is a local always-running process, not a durable cloud job system.

## Optional local model

Install Ollama from its official distribution and download a model appropriate to your computer. Set `OLLAMA_MODEL` to the exact locally installed model name. `OLLAMA_URL` defaults to `http://127.0.0.1:11434`; only loopback HTTP is accepted.

Regenerate in a conversation or run the test lab. When configured, Ghost Mode submits the relevant style, selected memories, and recent history to that local Ollama endpoint. A model failure is shown explicitly rather than silently claiming model generation succeeded. With no model configured, the offline template engine is labeled as such.

The application does not call a cloud model API. If the Ollama installation itself uses a cloud-backed model, its data behavior depends on that installation; choose a truly local model for local-only processing. [Ollama chat API](https://docs.ollama.com/api/chat).

## Conditional extensions: Meta webhooks

WhatsApp and Instagram need owner-provided Meta app credentials, eligible accounts, subscribed events and current permissions. Environment variable names are listed in `.env.example` and in the UI. No Meta account has been connected.

`GET /webhooks/meta` handles the verification challenge only with the configured verify token. `POST /webhooks/meta` checks the raw-body `X-Hub-Signature-256` HMAC and checks the destination phone/account ID before ingesting text messages. Echo messages are ignored.

The companion server binds to loopback. A future HTTPS proxy should forward **only** the webhook path with the expected local Host header; exposing the entire API would expose a single-user workspace without SaaS authentication. Production multi-user hosting requires a separate auth and deployment design.

Outbound Meta delivery deliberately returns an unimplemented/eligibility message. Do not present WhatsApp or Instagram as connected or automatic until the team completes the actual account setup and adds tested delivery adapters.

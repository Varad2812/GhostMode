import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHmac, randomBytes } from "node:crypto";
process.env.GHOST_DATA_DIR = mkdtempSync(join(tmpdir(), "ghost-connectors-"));
process.env.TOKEN_ENCRYPTION_KEY = randomBytes(32).toString("hex");
const { seal, unseal, claimDelivery, settleDelivery, db } =
  await import("../server/store.mjs");
const {
  ingestMessage,
  validateMetaSignature,
  ingestMeta,
  buildReplyMime,
  deliver,
  extractPlainText,
  oauthStart,
} = await import("../server/connectors.mjs");
const { createDemoState } = await import("../shared/demo.mjs");
after(() => {
  db.close();
  rmSync(process.env.GHOST_DATA_DIR, { recursive: true, force: true });
});
test("OAuth credentials are encrypted and authenticated at rest", () => {
  const value = { refresh_token: "test-only-token" },
    encrypted = seal(value);
  assert(!JSON.stringify(encrypted).includes(value.refresh_token));
  assert.deepEqual(unseal(encrypted), value);
  encrypted.body = Buffer.from("tampered").toString("base64");
  assert.throws(() => unseal(encrypted));
});
test("outbox claims prevent duplicate and ambiguous retries", () => {
  assert.equal(claimDelivery("test1"), true);
  assert.equal(claimDelivery("test1"), false);
  settleDelivery("test1", "uncertain");
  assert.equal(claimDelivery("test1"), false);
});
test("incoming live ingestion is idempotent and never trusts a relationship from sender", () => {
  const state = createDemoState(),
    incoming = {
      platform: "Telegram",
      senderId: "123",
      name: "Alex",
      text: "hey",
      messageId: "one",
      at: new Date().toISOString(),
      relationship: "Friend",
    };
  assert(ingestMessage(state, incoming));
  assert.equal(ingestMessage(state, incoming), false);
  const c = state.conversations[0];
  assert.equal(c.source, "live");
  assert.equal(
    state.contacts.find((x) => x.id === c.contactId).relationship,
    "Unknown",
  );
});
test("contacts are isolated by platform and external identity, not display name", () => {
  const state = createDemoState(),
    at = new Date().toISOString();
  ingestMessage(state, {
    platform: "Telegram",
    senderId: "1",
    name: "Mom",
    text: "hey",
    messageId: "one",
    at,
  });
  ingestMessage(state, {
    platform: "Telegram",
    senderId: "2",
    name: "Mom",
    text: "hey",
    messageId: "two",
    at,
  });
  assert.notEqual(
    state.conversations[0].contactId,
    state.conversations[1].contactId,
  );
  assert.equal(
    state.contacts.find((x) => x.id === state.conversations[0].contactId)
      .relationship,
    "Unknown",
  );
});
test("Meta webhook signature rejects tampered bodies and malformed signatures", () => {
  process.env.META_APP_SECRET = "test-only-secret";
  const raw = Buffer.from('{"entry":[]}'),
    sig =
      "sha256=" +
      createHmac("sha256", process.env.META_APP_SECRET)
        .update(raw)
        .digest("hex");
  assert(validateMetaSignature(raw, sig));
  assert(!validateMetaSignature(Buffer.from("bad"), sig));
  assert(!validateMetaSignature(raw, "sha256=bad"));
});
test("Meta ingress matches the configured destination account", () => {
  process.env.WHATSAPP_PHONE_NUMBER_ID = "owner";
  const state = createDemoState();
  const payload = {
    object: "whatsapp_business_account",
    entry: [
      {
        changes: [
          {
            value: {
              metadata: { phone_number_id: "other" },
              messages: [
                {
                  type: "text",
                  id: "m",
                  from: "12",
                  timestamp: "1796385600",
                  text: { body: "hey" },
                },
              ],
            },
          },
        ],
      },
    ],
  };
  assert.equal(ingestMeta(state, payload), 0);
  payload.entry[0].changes[0].value.metadata.phone_number_id = "owner";
  assert.equal(ingestMeta(state, payload), 1);
});
test("MIME encoding preserves reply threading, unicode body, and prevents header injection", () => {
  const c = {
    external: {
      email: "alex@example.com",
      subject: "Project\r\nBcc: bad@example.com",
      rfcMessageId: "<original@example.com>",
    },
  };
  const mime = buildReplyMime(c, "Hi Alex, thanks 🙌");
  assert(mime.includes("In-Reply-To: <original@example.com>"));
  assert(!mime.includes("\r\nBcc:"));
  assert.equal(
    Buffer.from(
      mime.split("\r\n\r\n")[1].replace(/\r\n/g, ""),
      "base64",
    ).toString(),
    "Hi Alex, thanks 🙌",
  );
  assert.throws(() =>
    buildReplyMime(
      { external: { email: "alex@example.com\nBcc:bad@example.com" } },
      "hello",
    ),
  );
});
test("Gmail only extracts text/plain parts, excluding hidden HTML", () => {
  assert.equal(
    extractPlainText({
      parts: [
        {
          mimeType: "text/html",
          body: {
            data: Buffer.from("<script>bad</script>").toString("base64url"),
          },
        },
        {
          mimeType: "text/plain",
          body: { data: Buffer.from("hello").toString("base64url") },
        },
      ],
    }),
    "hello",
  );
});
test("live delivery is disabled by default and rejects offline conversations", async () => {
  delete process.env.LIVE_SEND_ENABLED;
  await assert.rejects(() => deliver({ source: "demo" }, "test"), /disabled/);
  process.env.LIVE_SEND_ENABLED = "true";
  await assert.rejects(
    () => deliver({ source: "demo" }, "test"),
    /verified live/,
  );
  delete process.env.LIVE_SEND_ENABLED;
});
test("OAuth uses a PKCE challenge, offline access, and per-attempt state", () => {
  process.env.GOOGLE_CLIENT_ID = "test-id";
  process.env.GOOGLE_CLIENT_SECRET = "test-secret";
  const a = oauthStart(),
    b = oauthStart();
  const url = new URL(a.url);
  assert.equal(url.searchParams.get("code_challenge_method"), "S256");
  assert.equal(url.searchParams.get("access_type"), "offline");
  assert.notEqual(a.state, b.state);
  assert(!a.url.includes(a.verifier));
});

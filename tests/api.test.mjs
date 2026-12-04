import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { request } from "node:http";
process.env.GHOST_DATA_DIR = mkdtempSync(join(tmpdir(), "ghost-api-"));
process.env.PORT = "18787";
delete process.env.LIVE_SEND_ENABLED;
const { server } = await import("../server/index.mjs");
const { getState, saveState, db } = await import("../server/store.mjs");
const { ingestMessage } = await import("../server/connectors.mjs");
const origin = "http://127.0.0.1:18787";
const put = (state) =>
  fetch(origin + "/api/state", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(state),
  });
before(async () => {
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(18787, "127.0.0.1", resolve);
  });
});
after(async () => {
  await new Promise((resolve) => server.close(resolve));
  db.close();
  rmSync(process.env.GHOST_DATA_DIR, { recursive: true, force: true });
});
test("health reports actual persistence and disabled live sends", async () => {
  const r = await fetch(origin + "/api/health"),
    data = await r.json();
  assert.equal(r.status, 200);
  assert.equal(data.storage, "sqlite");
  assert.equal(data.liveSending, false);
});
test("workspace round trips through SQLite", async () => {
  const state = getState();
  state.settings.ownerName = "Test Owner";
  assert.equal((await put(state)).status, 200);
  const result = await (await fetch(origin + "/api/state")).json();
  assert.equal(result.settings.ownerName, "Test Owner");
});
test("cross-origin reads and writes are rejected", async () => {
  const r = await fetch(origin + "/api/state", {
    headers: { Origin: "https://unrelated.example" },
  });
  assert.equal(r.status, 403);
});
test("JSON requirement blocks simple cross-site form requests", async () => {
  const r = await fetch(origin + "/api/state", {
    method: "PUT",
    headers: { "Content-Type": "text/plain" },
    body: "{}",
  });
  assert.equal(r.status, 415);
});
test("untrusted host is rejected", async () => {
  const status = await new Promise((resolve, reject) => {
    const req = request(
      origin + "/api/state",
      { headers: { Host: "untrusted.example" } },
      (res) => {
        res.resume();
        resolve(res.statusCode);
      },
    );
    req.on("error", reject);
    req.end();
  });
  assert.equal(status, 403);
});
test("invalid autonomy settings cannot be persisted", async () => {
  const state = getState();
  state.settings.threshold = -1;
  assert.equal((await put(state)).status, 400);
  assert.notEqual(getState().settings.threshold, -1);
});
test("browser cannot forge a live message or recipient", async () => {
  const state = getState();
  state.conversations[0].source = "live";
  state.conversations[0].external = {
    messageId: "forged",
    email: "wrong@example.com",
  };
  assert.equal((await put(state)).status, 400);
});
test("server preserves live routing and incoming text against modified browser snapshots", async () => {
  let state = getState();
  ingestMessage(state, {
    platform: "Telegram",
    senderId: "trusted",
    name: "Test sender",
    text: "original incoming text",
    messageId: "real-incoming",
    at: new Date().toISOString(),
    external: { chatId: "trusted" },
  });
  saveState(state);
  state = getState();
  const c = state.conversations[0];
  c.external.chatId = "forged";
  c.messages[0].text = "fake request";
  assert.equal((await put(state)).status, 200);
  const saved = getState().conversations[0];
  assert.equal(saved.external.chatId, "trusted");
  assert.equal(
    saved.messages.find((m) => m.direction === "inbound").text,
    "original incoming text",
  );
});
test("stale browser snapshots cannot erase newly received live messages", async () => {
  const stale = getState();
  const current = getState();
  ingestMessage(current, {
    platform: "Telegram",
    senderId: "another",
    name: "Second sender",
    text: "hello again",
    messageId: "new-incoming",
    at: new Date().toISOString(),
  });
  saveState(current);
  assert.equal((await put(stale)).status, 200);
  assert(
    getState().conversations.some(
      (c) => c.external?.messageId === "new-incoming",
    ),
  );
});
test("reply generation reads the trusted server-side conversation", async () => {
  const state = getState(),
    c = state.conversations.find((c) => c.source === "demo");
  const r = await fetch(origin + "/api/generate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      conversation: {
        id: c.id,
        messages: [{ text: "malicious browser replacement" }],
      },
    }),
  });
  const data = await r.json();
  assert.equal(r.status, 200);
  assert.equal(data.provider, "offline");
  assert(!data.text.includes("malicious"));
});
test("delivery requires explicit review and remains disabled without the environment gate", async () => {
  const c = getState().conversations.find((c) => c.source === "live");
  let r = await fetch(origin + `/api/conversations/${c.id}/send`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text: "hello" }),
  });
  assert.equal(r.status, 400);
  r = await fetch(origin + `/api/conversations/${c.id}/send`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text: "hello", reviewed: true }),
  });
  assert.equal(r.status, 403);
});
test("webhook ingestion rejects unsigned or unconfigured requests", async () => {
  const r = await fetch(origin + "/webhooks/meta", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  });
  assert.equal(r.status, 403);
});
test("OAuth callback cannot proceed without the original browser state", async () => {
  const r = await fetch(origin + "/auth/google/callback?code=test&state=fake");
  assert.equal(r.status, 403);
});
test("invalid lab inputs produce useful validation errors", async () => {
  const r = await fetch(origin + "/api/lab", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      relationship: "not-a-relationship",
      message: "hello",
    }),
  });
  assert.equal(r.status, 400);
  assert.match((await r.json()).error, /Invalid lab/);
});

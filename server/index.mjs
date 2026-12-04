import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { resolve, extname } from "node:path";
import { pathToFileURL } from "node:url";
import { timingSafeEqual } from "node:crypto";
import {
  getState,
  saveState,
  claimDelivery,
  settleDelivery,
} from "./store.mjs";
import {
  connectorStatus,
  oauthStart,
  oauthComplete,
  syncTelegram,
  syncGmail,
  validateMetaSignature,
  ingestMeta,
  deliver,
  assertDeliveryAllowed,
} from "./connectors.mjs";
import { generate } from "./model.mjs";
import {
  uid,
  evaluate,
  generateReply,
  isQuietTime,
} from "../shared/engine.mjs";
import { relationships } from "../shared/demo.mjs";
const port = Number(process.env.PORT || 8787),
  host = "127.0.0.1",
  root = resolve("dist");
const allowedOrigins = new Set([
  `http://127.0.0.1:${port}`,
  `http://localhost:${port}`,
  "http://127.0.0.1:5180",
  "http://localhost:5180",
]);
const oauthSessions = new Map();
let syncBusy = false,
  mutationBusy = false;
const json = (res, status, data) => {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(JSON.stringify(data));
};
const fail = (message, status = 400) =>
  Object.assign(new Error(message), { status });
async function body(req) {
  let raw = Buffer.alloc(0);
  for await (const chunk of req) {
    raw = Buffer.concat([raw, chunk]);
    if (raw.length > 6_000_000) throw fail("Request is too large.", 413);
  }
  return raw;
}
function readJson(raw) {
  try {
    return JSON.parse(raw.toString());
  } catch {
    throw fail("Invalid JSON.");
  }
}
export function validateState(s) {
  if (
    !s ||
    s.version !== 1 ||
    !Array.isArray(s.contacts) ||
    !Array.isArray(s.conversations) ||
    !Array.isArray(s.memories) ||
    !Array.isArray(s.events) ||
    !Array.isArray(s.feedback) ||
    !s.settings ||
    !s.styles
  )
    throw fail("Invalid workspace.");
  if (
    s.contacts.length > 3000 ||
    s.conversations.length > 3000 ||
    s.memories.length > 1000 ||
    s.events.length > 5000 ||
    s.feedback.length > 5000
  )
    throw fail("Workspace limit reached. Export and start a new workspace.");
  if (
    typeof s.settings.ownerName !== "string" ||
    s.settings.ownerName.length > 100 ||
    !Number.isInteger(s.settings.threshold) ||
    s.settings.threshold < 70 ||
    s.settings.threshold > 98 ||
    typeof s.settings.enabled !== "boolean" ||
    !Array.isArray(s.settings.allowedRelationships) ||
    s.settings.allowedRelationships.some((r) => !relationships.includes(r)) ||
    ![s.settings.quietStart, s.settings.quietEnd].every(
      (t) => typeof t === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(t),
    )
  )
    throw fail("Invalid autonomy settings.");
  const contactIds = new Set(s.contacts.map((c) => c.id));
  if (
    contactIds.size !== s.contacts.length ||
    new Set(s.conversations.map((c) => c.id)).size !== s.conversations.length
  )
    throw fail("Duplicate record IDs.");
  for (const c of s.contacts)
    if (
      typeof c.id !== "string" ||
      typeof c.name !== "string" ||
      c.name.length > 200 ||
      !relationships.includes(c.relationship)
    )
      throw fail("Invalid contact.");
  for (const c of s.conversations)
    if (
      typeof c.id !== "string" ||
      !contactIds.has(c.contactId) ||
      !Array.isArray(c.messages) ||
      c.messages.length > 2100 ||
      !["demo", "import", "live"].includes(c.source) ||
      !["pending", "handled", "rejected"].includes(c.status) ||
      c.messages.some(
        (m) =>
          typeof m.text !== "string" ||
          m.text.length > 20000 ||
          !["inbound", "outbound"].includes(m.direction) ||
          isNaN(Date.parse(m.at)),
      )
    )
      throw fail("Invalid conversation.");
  for (const m of s.memories)
    if (
      typeof m.id !== "string" ||
      typeof m.text !== "string" ||
      m.text.length > 2000
    )
      throw fail("Invalid memory.");
  for (const relation of relationships) {
    const style = s.styles[relation];
    if (
      !style ||
      typeof style.greeting !== "string" ||
      style.greeting.length > 100 ||
      typeof style.closing !== "string" ||
      style.closing.length > 100 ||
      ["formality", "warmth", "brevity", "emoji"].some(
        (k) => !Number.isFinite(style[k]) || style[k] < 0 || style[k] > 100,
      )
    )
      throw fail("Invalid style profile.");
  }
  return s;
}
function logEvent(state, title, detail, type = "system") {
  state.events.unshift({
    id: uid(),
    type,
    title,
    detail,
    at: new Date().toISOString(),
  });
}
async function sync(platform) {
  if (syncBusy || mutationBusy)
    throw fail(
      "A platform operation is already running. Try again in a moment.",
      409,
    );
  syncBusy = true;
  try {
    const state = getState();
    const count =
      platform === "telegram"
        ? await syncTelegram(state)
        : await syncGmail(state);
    if (count)
      logEvent(
        state,
        "Live messages arrived",
        `${count} new ${platform} messages. Review relationships before autonomy.`,
      );
    saveState(state);
    return count;
  } finally {
    syncBusy = false;
  }
}
export async function sendReply(id, text) {
  if (mutationBusy || syncBusy)
    throw fail("Another operation is in progress. Try again.", 409);
  mutationBusy = true;
  try {
    const state = getState(),
      c = state.conversations.find((c) => c.id === id);
    if (!c || c.source !== "live")
      throw fail("Live conversation not found.", 404);
    if (process.env.LIVE_SEND_ENABLED !== "true")
      throw fail("Live sending is disabled in the server environment.", 403);
    assertDeliveryAllowed(c);
    const key = `${c.platform}:${c.external?.messageId}`;
    if (!claimDelivery(key))
      throw fail(
        "This incoming message already has a delivery attempt. Check the platform before retrying.",
        409,
      );
    try {
      const receipt = await deliver(c, text);
      settleDelivery(key, "sent");
      c.status = "handled";
      c.deliveredAt = new Date().toISOString();
      c.messages.push({
        id: uid(),
        direction: "outbound",
        text,
        at: c.deliveredAt,
      });
      logEvent(
        state,
        "Reply delivered",
        `A reply to ${state.contacts.find((x) => x.id === c.contactId)?.name} was accepted by ${c.platform}.`,
        "decision",
      );
      saveState(state);
      return { receipt };
    } catch (e) {
      settleDelivery(key, "uncertain");
      logEvent(
        state,
        "Delivery needs attention",
        "An attempted delivery could not be confirmed. Check the platform before any manual retry.",
        "decision",
      );
      saveState(state);
      throw e;
    }
  } finally {
    mutationBusy = false;
  }
}
export const server = createServer(async (req, res) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("X-Frame-Options", "DENY");
  try {
    const url = new URL(req.url, "http://127.0.0.1");
    const validHost = new Set([
      `127.0.0.1:${port}`,
      `localhost:${port}`,
      "127.0.0.1:5180",
      "localhost:5180",
    ]);
    if (!validHost.has(req.headers.host)) throw fail("Unexpected host.", 403);
    if (req.headers.origin && !allowedOrigins.has(req.headers.origin))
      throw fail("Unexpected origin.", 403);
    if (url.pathname.startsWith("/webhooks/meta")) {
      if (req.method === "GET") {
        if (
          !process.env.META_WEBHOOK_VERIFY_TOKEN ||
          url.searchParams.get("hub.mode") !== "subscribe" ||
          url.searchParams.get("hub.verify_token") !==
            process.env.META_WEBHOOK_VERIFY_TOKEN
        )
          throw fail("Webhook verification failed.", 403);
        res.writeHead(200, { "Content-Type": "text/plain" });
        res.end(url.searchParams.get("hub.challenge"));
        return;
      }
      if (req.method === "POST") {
        const raw = await body(req);
        if (!validateMetaSignature(raw, req.headers["x-hub-signature-256"]))
          throw fail("Invalid webhook signature.", 403);
        if (syncBusy || mutationBusy) throw fail("Retry webhook later.", 503);
        const state = getState(),
          count = ingestMeta(state, readJson(raw));
        if (count)
          logEvent(
            state,
            "Meta messages arrived",
            `${count} new messages were ingested.`,
          );
        saveState(state);
        json(res, 200, { received: true, count });
        return;
      }
    }
    if (
      ["POST", "PUT", "DELETE"].includes(req.method) &&
      !req.headers["content-type"]?.startsWith("application/json")
    )
      throw fail("Use application/json.", 415);
    if (req.method === "GET" && url.pathname === "/api/health") {
      json(res, 200, {
        ok: true,
        storage: "sqlite",
        mode: "local",
        liveSending: process.env.LIVE_SEND_ENABLED === "true",
      });
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/state") {
      json(res, 200, getState());
      return;
    }
    if (req.method === "PUT" && url.pathname === "/api/state") {
      if (syncBusy || mutationBusy)
        throw fail(
          "A platform operation is in progress. Reload after it finishes.",
          409,
        );
      const candidate = validateState(readJson(await body(req))),
        previous = getState();
      // External routing metadata and incoming live text are only trusted from connectors.
      for (const c of candidate.conversations) {
        const old = previous.conversations.find(
          (x) => x.id === c.id && x.source === "live",
        );
        if (c.source === "live" && !old)
          throw fail("Live messages must come from a connector.");
        if (old) {
          c.source = "live";
          c.external = old.external;
          c.contactId = old.contactId;
          c.createdAt = old.createdAt;
          c.deliveredAt = old.deliveredAt;
          c.messages = old.deliveredAt
            ? old.messages
            : [
                ...old.messages.filter((m) => m.direction === "inbound"),
                ...c.messages.filter((m) => m.direction === "outbound"),
              ];
          if (old.deliveredAt) c.status = "handled";
        }
      }
      // A stale browser snapshot must never erase newly ingested live records.
      for (const c of previous.conversations.filter((c) => c.source === "live"))
        if (!candidate.conversations.some((x) => x.id === c.id)) {
          candidate.conversations.unshift(c);
          const contact = previous.contacts.find((x) => x.id === c.contactId);
          if (contact && !candidate.contacts.some((x) => x.id === contact.id))
            candidate.contacts.push(contact);
        }
      for (const c of candidate.contacts) {
        const old = previous.contacts.find((x) => x.id === c.id);
        if (old?.externalIdentity) c.externalIdentity = old.externalIdentity;
        else delete c.externalIdentity;
      }
      saveState(candidate);
      json(res, 200, { saved: true });
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/status") {
      json(res, 200, connectorStatus());
      return;
    }
    if (
      req.method === "POST" &&
      ["/api/generate", "/api/lab"].includes(url.pathname)
    ) {
      const input = readJson(await body(req)),
        state = getState();
      let conversation;
      if (url.pathname === "/api/lab") {
        if (
          !relationships.includes(input.relationship) ||
          typeof input.message !== "string" ||
          input.message.length > 3000
        )
          throw fail("Invalid lab message.");
        state.contacts.push({
          id: "test-contact",
          name: input.relationship === "Professor" ? "Dr. Rao" : "Alex",
          relationship: input.relationship,
        });
        conversation = {
          id: "test",
          contactId: "test-contact",
          messages: [
            { direction: "outbound", text: "hey, got it! 🙌" },
            { direction: "outbound", text: "Thanks for sharing." },
            { direction: "inbound", text: input.message },
          ],
        };
      } else {
        conversation = state.conversations.find(
          (c) => c.id === input.conversation?.id,
        );
        if (!conversation) throw fail("Conversation not found.", 404);
      }
      const result = await generate(
        state,
        conversation,
        Number(input.variant) || 0,
      );
      json(res, 200, result);
      return;
    }
    if (
      req.method === "POST" &&
      /^\/api\/sync\/(telegram|gmail)$/.test(url.pathname)
    ) {
      const count = await sync(url.pathname.split("/").at(-1));
      json(res, 200, { count });
      return;
    }
    if (
      req.method === "POST" &&
      /^\/api\/conversations\/[^/]+\/send$/.test(url.pathname)
    ) {
      const input = readJson(await body(req));
      if (
        input.reviewed !== true ||
        typeof input.text !== "string" ||
        !input.text.trim() ||
        input.text.length > 4000
      )
        throw fail("A reviewed reply of 1–4000 characters is required.");
      const result = await sendReply(url.pathname.split("/")[3], input.text);
      json(res, 200, { sent: true, ...result });
      return;
    }
    if (req.method === "GET" && url.pathname === "/auth/google") {
      const login = oauthStart();
      oauthSessions.set(login.state, {
        verifier: login.verifier,
        expires: Date.now() + 600000,
      });
      for (const [key, value] of oauthSessions)
        if (value.expires < Date.now()) oauthSessions.delete(key);
      res.writeHead(302, {
        Location: login.url,
        "Set-Cookie": `ghost_oauth=${login.state}; HttpOnly; SameSite=Lax; Path=/auth; Max-Age=600`,
      });
      res.end();
      return;
    }
    if (req.method === "GET" && url.pathname === "/auth/google/callback") {
      const state = url.searchParams.get("state") || "",
        cookie =
          (req.headers.cookie || "")
            .split(";")
            .map((x) => x.trim())
            .find((x) => x.startsWith("ghost_oauth="))
            ?.slice(12) || "",
        session = oauthSessions.get(state);
      if (
        !session ||
        session.expires < Date.now() ||
        state.length !== cookie.length ||
        !timingSafeEqual(Buffer.from(state), Buffer.from(cookie))
      )
        throw fail(
          "OAuth state validation failed. Start account authorization again.",
          403,
        );
      oauthSessions.delete(state);
      const code = url.searchParams.get("code");
      if (!code) throw fail("Google authorization was not completed.");
      await oauthComplete(code, session.verifier);
      res.writeHead(302, {
        Location: "/?connected=gmail",
        "Set-Cookie":
          "ghost_oauth=; HttpOnly; SameSite=Lax; Path=/auth; Max-Age=0",
      });
      res.end();
      return;
    }
    if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/auth/"))
      throw fail("Endpoint not found.", 404);
    if (req.method !== "GET" && req.method !== "HEAD")
      throw fail("Method not allowed.", 405);
    const decoded = decodeURIComponent(url.pathname),
      candidate = resolve(root, "." + decoded);
    if (candidate !== root && !candidate.startsWith(root + "/"))
      throw fail("Invalid path.", 403);
    let file = candidate;
    try {
      if (!(await stat(file)).isFile()) file = resolve(root, "index.html");
    } catch {
      if (extname(candidate)) throw fail("Asset not found.", 404);
      file = resolve(root, "index.html");
    }
    let content;
    try {
      content = await readFile(file);
    } catch {
      throw fail(
        "Build the frontend with npm run build, or use npm run dev.",
        503,
      );
    }
    const mime = {
      ".html": "text/html",
      ".js": "text/javascript",
      ".css": "text/css",
      ".svg": "image/svg+xml",
      ".json": "application/json",
      ".woff2": "font/woff2",
    };
    res.writeHead(200, {
      "Content-Type": `${mime[extname(file)] || "application/octet-stream"}; charset=utf-8`,
      "Cache-Control":
        extname(file) === ".html" ? "no-cache" : "public,max-age=3600",
    });
    res.end(req.method === "HEAD" ? undefined : content);
  } catch (error) {
    const safe = error.status
      ? error.message
      : error.message?.startsWith("Platform request failed")
        ? error.message
        : /token|secret|https?:|ENOTFOUND|ECONNREFUSED/i.test(
              error.message || "",
            )
          ? "Connection unavailable. Check server configuration and account permissions."
          : error.message || "Request failed.";
    json(res, error.status || 400, { error: safe });
  }
});
let timer;
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  server.listen(port, host, () => {
    console.log(`Ghost Mode local workspace: http://${host}:${port}`);
    console.log(
      `Live sending ${process.env.LIVE_SEND_ENABLED === "true" ? "enabled for allowlisted recipients" : "OFF"} · model ${process.env.OLLAMA_MODEL ? "Ollama" : "offline"}`,
    );
  });
  // Explicit opt-in only. Rules are independent from language generation. Auto replies use
  // the deterministic acknowledgement engine; generative drafts always require review.
  if (process.env.LIVE_AUTOPILOT_ENABLED === "true")
    timer = setInterval(async () => {
      if (syncBusy || mutationBusy) return;
      try {
        if (process.env.TELEGRAM_BOT_TOKEN) await sync("telegram");
        if (connectorStatus().gmail.authorized) await sync("gmail");
        if (
          getState().settings.enabled &&
          process.env.LIVE_SEND_ENABLED === "true"
        ) {
          const state = getState();
          if (isQuietTime(state.settings)) return;
          for (const c of state.conversations.filter(
            (c) =>
              c.source === "live" &&
              ["Telegram", "Gmail"].includes(c.platform) &&
              c.status === "pending",
          )) {
            if (
              evaluate(state, c).action !== "auto" ||
              Date.now() - Date.parse(c.createdAt) > 3600000
            )
              continue;
            const latest =
              c.messages.filter((m) => m.direction === "inbound").at(-1)
                ?.text || "";
            if (
              !/^(?:(?:hey|hi)[,!. ]*)?(?:thanks(?: for (?:the )?update)?|thank you|got it|noted|fyi[^?]{0,120}|(?:workshop|class|meeting) moved to [^?]{1,100})[.! 🙌]*$/i.test(
                latest,
              )
            )
              continue;
            const text = `[Auto-reply from ${state.settings.ownerName}’s Ghost Mode]\n${generateReply(state, c)}`;
            await sendReply(c.id, text);
          }
        }
      } catch {
        console.error(
          "Autopilot cycle needs attention. Check connector configuration and the activity log.",
        );
      }
    }, 30000);
  const close = () => {
    clearInterval(timer);
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  };
  process.on("SIGTERM", close);
  process.on("SIGINT", close);
}

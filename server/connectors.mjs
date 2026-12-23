import {
  randomBytes,
  createHash,
  createHmac,
  timingSafeEqual,
} from "node:crypto";
import { getMeta, setMeta, seal, unseal, saveState } from "./store.mjs";
import { uid } from "../shared/engine.mjs";
import { inferRelationship } from "../shared/relationship-learning.mjs";
export const redirectUri = () =>
  process.env.GOOGLE_REDIRECT_URI ||
  "http://127.0.0.1:8787/auth/google/callback";
const clean = (s) =>
  String(s || "")
    .replace(/[\r\n]/g, " ")
    .slice(0, 300);
export async function jsonRequest(url, options = {}) {
  const res = await fetch(url, {
    ...options,
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) {
    await res.text();
    throw Error(
      `Platform request failed (HTTP ${res.status}). Check account permissions and server credentials.`,
    );
  }
  return res.json();
}
export function connectorStatus() {
  const telegramIdentity = getMeta("telegram-identity");
  const telegramVerified = !!(
    process.env.TELEGRAM_BOT_TOKEN &&
    telegramIdentity?.fingerprint ===
      createHash("sha256").update(process.env.TELEGRAM_BOT_TOKEN).digest("hex")
  );
  return {
    telegram: {
      configured: !!process.env.TELEGRAM_BOT_TOKEN,
      verified: telegramVerified,
      username: telegramVerified ? telegramIdentity.username : null,
    },
    gmail: {
      configured: !!(
        process.env.GOOGLE_CLIENT_ID &&
        process.env.GOOGLE_CLIENT_SECRET &&
        /^[a-f\d]{64}$/i.test(process.env.TOKEN_ENCRYPTION_KEY || "")
      ),
      authorized: !!getMeta("google-tokens"),
      email: getMeta("google-profile")?.emailAddress || null,
    },
    whatsapp: {
      configured: !!(
        process.env.WHATSAPP_ACCESS_TOKEN &&
        process.env.WHATSAPP_PHONE_NUMBER_ID
      ),
    },
    instagram: {
      configured: !!(
        process.env.INSTAGRAM_ACCESS_TOKEN && process.env.INSTAGRAM_ACCOUNT_ID
      ),
    },
    model: {
      configured: !!process.env.OLLAMA_MODEL,
      provider: process.env.OLLAMA_MODEL ? "ollama" : "offline",
    },
    liveSending: process.env.LIVE_SEND_ENABLED === "true",
    liveAutopilot: process.env.LIVE_AUTOPILOT_ENABLED === "true",
  };
}
export function oauthStart() {
  if (!connectorStatus().gmail.configured)
    throw Error(
      "Configure the Google OAuth environment variables and encryption key first.",
    );
  const state = randomBytes(32).toString("hex"),
    verifier = randomBytes(48).toString("base64url");
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  const params = {
    client_id: process.env.GOOGLE_CLIENT_ID,
    redirect_uri: redirectUri(),
    response_type: "code",
    scope:
      "https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/gmail.send",
    access_type: "offline",
    prompt: "consent",
    state,
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
  };
  url.search = new URLSearchParams(params).toString();
  return { state, verifier, url: url.toString() };
}
export async function oauthComplete(code, verifier) {
  const tokens = await jsonRequest("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: process.env.GOOGLE_CLIENT_ID,
      client_secret: process.env.GOOGLE_CLIENT_SECRET,
      redirect_uri: redirectUri(),
      grant_type: "authorization_code",
      code_verifier: verifier,
    }),
  });
  if (!tokens.refresh_token)
    throw Error(
      "Google did not return a refresh token. Revoke the old grant and authorize again.",
    );
  const profile = await jsonRequest(
    "https://gmail.googleapis.com/gmail/v1/users/me/profile",
    { headers: { Authorization: `Bearer ${tokens.access_token}` } },
  );
  if (typeof profile.emailAddress !== "string")
    throw Error("Gmail did not return a mailbox identity.");
  setMeta("google-profile", {
    emailAddress: profile.emailAddress,
    verifiedAt: new Date().toISOString(),
  });
  setMeta(
    "google-tokens",
    seal({ ...tokens, expires_at: Date.now() + tokens.expires_in * 1000 }),
  );
}
async function googleToken() {
  const saved = getMeta("google-tokens");
  if (!saved) throw Error("Authorize your Google account first.");
  const tokens = unseal(saved);
  if (tokens.expires_at > Date.now() + 60000) return tokens.access_token;
  const refreshed = await jsonRequest("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID,
      client_secret: process.env.GOOGLE_CLIENT_SECRET,
      refresh_token: tokens.refresh_token,
      grant_type: "refresh_token",
    }),
  });
  setMeta(
    "google-tokens",
    seal({
      ...tokens,
      ...refreshed,
      expires_at: Date.now() + refreshed.expires_in * 1000,
    }),
  );
  return refreshed.access_token;
}
export function ingestMessage(state, incoming) {
  const old = state.conversations.find(
    (c) =>
      c.source === "live" &&
      c.platform === incoming.platform &&
      c.external?.messageId === incoming.messageId,
  );
  if (old) return false;
  const identity = `${incoming.platform}:${incoming.senderId}`;
  let contact = state.contacts.find((c) => c.externalIdentity === identity);
  if (!contact) {
    contact = {
      id: uid(),
      name: incoming.name.slice(0, 100),
      initials: incoming.name
        .split(" ")
        .map((x) => x[0])
        .slice(0, 2)
        .join("")
        .toUpperCase(),
      relationship: "Unknown",
      color: "sage",
      note: "Live contact · assign a relationship before autonomy",
      externalIdentity: identity,
    };
    state.contacts.push(contact);
  }
  const policy=getMeta("automation-policy");
  const linked=incoming.platform==="Gmail"?policy?.gmail?.recipients.find(r=>r.email.toLowerCase()===incoming.senderId.toLowerCase()):incoming.platform==="Telegram"?policy?.telegram?.people.find(r=>r.chatId===String(incoming.senderId)):null;
  const voice=linked?.voiceContactId&&state.contacts.find(c=>c.id===linked.voiceContactId);
  if(voice){contact.voiceContactId=voice.id;contact.relationship=voice.relationship;contact.relationshipOrigin="linked";contact.note=`Voice linked by you to ${voice.name}`;}
  state.conversations.unshift({
    id: uid(),
    contactId: contact.id,
    platform: incoming.platform,
    subject: incoming.subject || "Live message",
    source: "live",
    status: "pending",
    createdAt: incoming.at,
    messages: [
      {
        id: uid(),
        direction: "inbound",
        text: incoming.text.slice(0, 20000),
        at: incoming.at,
      },
    ],
    external: {
      messageId: incoming.messageId,
      senderId: incoming.senderId,
      ...incoming.external,
    },
  });
  if(!contact.voiceContactId&&contact.relationshipOrigin!=="manual"){
    const estimate=inferRelationship(state,state.conversations[0]);
    contact.relationship=estimate.relationship;contact.relationshipOrigin="learned";contact.relationshipEstimate=estimate;
    contact.note=estimate.relationship==="Unknown"?"Learning the relationship from this conversation":"Relationship tone learned automatically from conversation";
  }
  return true;
}
export async function syncTelegram(state) {
  if (!process.env.TELEGRAM_BOT_TOKEN)
    throw Error("TELEGRAM_BOT_TOKEN is not configured.");
  const offset = getMeta("telegram-offset") || 0;
  const data = await jsonRequest(
    `https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/getUpdates`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        offset,
        timeout: 0,
        allowed_updates: ["message", "business_message", "business_connection"],
      }),
    },
  );
  if (!data.ok)
    throw Error(
      "Telegram rejected the update request. Disable any webhook before using polling.",
    );
  const allow = (process.env.TELEGRAM_ALLOWED_CHAT_IDS || "")
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
  let count = 0;
  for (const u of data.result) {
    if (u.business_connection)
      setMeta(`tg-business:${u.business_connection.id}`, u.business_connection);
    const m = u.business_message || u.message;
    if (
      m?.text &&
      m.chat?.type === "private" &&
      !m.from?.is_bot &&
      (process.env.TELEGRAM_ALLOW_ALL === "true" || !allow.length || allow.includes(String(m.chat.id)))
    ) {
      const business = m.business_connection_id
        ? getMeta(`tg-business:${m.business_connection_id}`)
        : null;
      if (!business || String(m.from.id) !== String(business.user?.id)) {
        if (
          ingestMessage(state, {
            platform: "Telegram",
            senderId: String(m.chat.id),
            name:
              [m.from?.first_name, m.from?.last_name]
                .filter(Boolean)
                .join(" ") ||
              m.chat.first_name ||
              "Telegram contact",
            text: m.text,
            messageId: `${m.business_connection_id || "bot"}:${m.chat.id}:${m.message_id}`,
            at: new Date(m.date * 1000).toISOString(),
            external: {
              chatId: String(m.chat.id),
              businessConnectionId: m.business_connection_id || "",
            },
          })
        )
          count++;
      }
    }
  }
  if (data.result.length) {
    saveState(state);
    setMeta("telegram-offset", data.result.at(-1).update_id + 1);
  }
  return count;
}
export function extractPlainText(payload) {
  if (payload.mimeType === "text/plain" && payload.body?.data)
    return Buffer.from(payload.body.data, "base64url").toString("utf8");
  const plain = (payload.parts || []).map(extractPlainText).filter(Boolean);
  if (plain.length) return plain.join("\n");
  return "";
}
export async function syncGmail(state) {
  const token = await googleToken();
  const headers = { Authorization: `Bearer ${token}` };
  const data = await jsonRequest(
    "https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=15&q=in%3Ainbox%20newer_than%3A7d%20-category%3Apromotions",
    { headers },
  );
  let count = 0;
  for (const item of data.messages || []) {
    if (
      state.conversations.some(
        (c) =>
          c.source === "live" &&
          c.platform === "Gmail" &&
          c.external?.messageId === item.id,
      )
    )
      continue;
    const m = await jsonRequest(
      `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(item.id)}?format=full`,
      { headers },
    );
    const h = Object.fromEntries(
      (m.payload?.headers || []).map((h) => [h.name.toLowerCase(), h.value]),
    );
    if (
      h["list-id"] ||
      (h["auto-submitted"] && h["auto-submitted"] !== "no") ||
      m.labelIds?.includes("SENT")
    )
      continue;
    const email = (h.from || "").match(
      /<?([A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9.-]+\.[A-Z]{2,})>?/i,
    )?.[1];
    if (!email) continue;
    const text = extractPlainText(m.payload);
    if (!text.trim()) continue;
    const name = clean(
      (h.from || "")
        .replace(/<[^>]*>/g, "")
        .replace(/"/g, "")
        .trim() || email,
    );
    if (
      ingestMessage(state, {
        platform: "Gmail",
        senderId: email,
        name,
        text,
        messageId: m.id,
        subject: clean(h.subject || "(No subject)"),
        at: new Date(Number(m.internalDate)).toISOString(),
        external: {
          threadId: m.threadId,
          email,
          subject: clean(h.subject || ""),
          rfcMessageId: clean(h["message-id"]),
        },
      })
    )
      count++;
  }
  return count;
}
export function validateMetaSignature(raw, signature) {
  if (
    !process.env.META_APP_SECRET ||
    !/^sha256=[a-f0-9]{64}$/.test(signature || "")
  )
    return false;
  const expected = createHmac("sha256", process.env.META_APP_SECRET)
    .update(raw)
    .digest();
  const given = Buffer.from(signature.slice(7), "hex");
  return given.length === expected.length && timingSafeEqual(expected, given);
}
export function ingestMeta(state, payload) {
  let count = 0;
  for (const entry of payload.entry || []) {
    if (payload.object === "whatsapp_business_account")
      for (const change of entry.changes || []) {
        const v = change.value;
        if (
          v?.metadata?.phone_number_id !== process.env.WHATSAPP_PHONE_NUMBER_ID
        )
          continue;
        for (const m of v.messages || []) {
          if (m.type !== "text") continue;
          const name =
            v.contacts?.find((c) => c.wa_id === m.from)?.profile?.name ||
            m.from;
          if (
            ingestMessage(state, {
              platform: "WhatsApp",
              senderId: m.from,
              name,
              text: m.text.body,
              messageId: m.id,
              at: new Date(Number(m.timestamp) * 1000).toISOString(),
              external: { phoneNumberId: v.metadata.phone_number_id },
            })
          )
            count++;
        }
      }
    if (
      payload.object === "instagram" &&
      String(entry.id) === process.env.INSTAGRAM_ACCOUNT_ID
    )
      for (const m of entry.messaging || []) {
        if (
          !m.message?.text ||
          m.message.is_echo ||
          m.sender?.id === process.env.INSTAGRAM_ACCOUNT_ID
        )
          continue;
        if (
          ingestMessage(state, {
            platform: "Instagram",
            senderId: String(m.sender.id),
            name: `Instagram ${m.sender.id}`,
            text: m.message.text,
            messageId: m.message.mid,
            at: new Date(m.timestamp).toISOString(),
            external: { accountId: String(entry.id) },
          })
        )
          count++;
      }
  }
  return count;
}
export function buildReplyMime(c, text, options = {}) {
  const to = c.external.email;
  if (!/^[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i.test(to || ""))
    throw Error("Invalid stored recipient.");
  const subject = clean(c.external.subject || "");
  const encoded = Buffer.from(
    /^re:/i.test(subject) ? subject : `Re: ${subject}`,
  ).toString("base64");
  const headers = [
    `To: ${to}`,
    `Subject: =?UTF-8?B?${encoded}?=`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
  ];
  if(options.automatic)headers.push("Auto-Submitted: auto-replied", "X-Auto-Response-Suppress: All");
  if (c.external.rfcMessageId) {
    headers.push(
      `In-Reply-To: ${clean(c.external.rfcMessageId)}`,
      `References: ${clean(c.external.rfcMessageId)}`,
    );
  }
  return [
    ...headers,
    "",
    Buffer.from(text)
      .toString("base64")
      .match(/.{1,76}/g)
      .join("\r\n"),
  ].join("\r\n");
}
export function assertDeliveryAllowed(c) {
  if (process.env.LIVE_SEND_ENABLED !== "true")
    throw Error("Live sending is disabled.");
  if (c.source !== "live" || !c.external?.messageId)
    throw Error("A verified live incoming message is required.");
  const policy = getMeta("automation-policy");
  if (c.platform === "Telegram") {
    if (!process.env.TELEGRAM_BOT_TOKEN)
      throw Error("Telegram is not configured.");
    if (policy ? !policy.telegram?.enabled || (policy.telegram.mode !== "all" &&
      !policy.telegram.people?.some(person => String(person.chatId) === String(c.external.chatId))) : (
      process.env.TELEGRAM_ALLOW_ALL !== "true" &&
      !(process.env.TELEGRAM_ALLOWED_CHAT_IDS || "")
        .split(",")
        .map((x) => x.trim())
        .includes(String(c.external.chatId))))
      throw Error(
        "Enable Telegram replies and save this person in Reply permissions before delivery.",
      );
  } else if (c.platform === "Gmail") {
    if (!getMeta("google-tokens"))
      throw Error("Authorize your Google account first.");
    const address = c.external.email?.trim().toLowerCase();
    if (policy ? !policy.gmail?.enabled || !policy.gmail.recipients?.some(
      person => person.email?.trim().toLowerCase() === address) : (
      !(process.env.GMAIL_ALLOWED_RECIPIENTS || "")
        .split(",")
        .map((x) => x.trim().toLowerCase())
        .includes(address)))
      throw Error(
        "Enable Gmail replies and save this exact sender address in Reply permissions before delivery.",
      );
  } else
    throw Error("Live delivery is implemented for Telegram and Gmail only.");
}
export async function deliver(c, text, options = {}) {
  if (process.env.LIVE_SEND_ENABLED !== "true")
    throw Error(
      "Live sending is disabled. Set LIVE_SEND_ENABLED=true only after testing with your own accounts.",
    );
  if (c.source !== "live" || !c.external?.messageId)
    throw Error("Only a verified live incoming message can be replied to.");
  assertDeliveryAllowed(c);
  if (c.platform === "Telegram") {
    if (c.external.businessConnectionId) {
      const business = getMeta(
        `tg-business:${c.external.businessConnectionId}`,
      );
      if (
        !business?.is_enabled ||
        !(business.rights?.can_reply ?? business.can_reply)
      )
        throw Error(
          "Telegram business connection is disabled or lacks reply permission.",
        );
      if (Date.now() - Date.parse(c.createdAt) > 86400000)
        throw Error("Telegram business reply window has expired.");
    }
    const body = {
      chat_id: c.external.chatId,
      text,
      ...(c.external.businessConnectionId
        ? { business_connection_id: c.external.businessConnectionId }
        : {}),
    };
    const data = await jsonRequest(
      `https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/sendMessage`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      },
    );
    if (!data.ok) throw Error("Telegram did not accept the message.");
    return data.result.message_id;
  }
  if (c.platform === "Gmail") {
    const token = await googleToken();
    assertDeliveryAllowed(c);
    const data = await jsonRequest(
      "https://gmail.googleapis.com/gmail/v1/users/me/messages/send",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          threadId: c.external.threadId,
          raw: Buffer.from(buildReplyMime(c, text, options)).toString("base64url"),
        }),
      },
    );
    return data.id;
  }
  if (["WhatsApp", "Instagram"].includes(c.platform))
    throw Error(
      "Meta delivery is intentionally unimplemented pending account eligibility, permissions, and policy review. Webhook ingestion and imports are available.",
    );
  throw Error("This platform has no live delivery adapter.");
}

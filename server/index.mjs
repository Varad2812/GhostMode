import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { resolve, extname } from "node:path";
import { pathToFileURL } from "node:url";
import { timingSafeEqual, randomBytes } from "node:crypto";
import {
  getState,
  saveState,
  saveStatePreservingStyles,
  claimDelivery,
  settleDelivery,
  getMeta,
  setMeta,
} from "./store.mjs";
import {
  checkTelegramToken,
  parseGoogleCredentials,
  savePrivateEnvironment,
} from "./setup.mjs";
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
import { labConversation,voiceProfile } from "../shared/voice.mjs";
import { defaultPolicy, normalizePolicy, automationCandidate, automaticReply, dailyReplyUsage } from "./automation.mjs";
import { prepareAutonomousReply } from "./autonomous.mjs";
import { sameLiveThread } from "../shared/live-context.mjs";
import { inferRelationship, learnLiveRelationships, trainRelationshipModel } from "../shared/relationship-learning.mjs";
import { contextIndex, learnedContextCards, historicalContext, relationshipContext } from "../shared/context-learning.mjs";
import {cloudConfiguration,accessGuard} from './cloud-access.mjs';
import {ANALYSIS_VERSION,learningAnalysis,dialogueState,emotionalResponseStyle} from '../shared/dialogue-learning.mjs';
import {serveApiDocs} from './api-docs.mjs';
const cloud=cloudConfiguration(),authorize=accessGuard(cloud);
const port = Number(process.env.PORT || 8787),
  host = cloud.host,
  root = resolve("dist"),
  envPath = process.env.GHOST_ENV_PATH || resolve(".env");
const allowedOrigins = new Set([
  ...(cloud.enabled?[cloud.origin]:[
  `http://127.0.0.1:${port}`,
  `http://localhost:${port}`,
  "http://127.0.0.1:5180",
  "http://localhost:5180",
  ]),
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
    if (raw.length > 16_000_000) throw fail("Request is too large.", 413);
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
  if(s.styleRevision!==undefined&&(!Number.isSafeInteger(s.styleRevision)||s.styleRevision<0))throw fail('Invalid preference revision.');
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
      c.messages.length > 20000 ||
      !["demo", "import", "live"].includes(c.source) ||
      !["pending", "draft", "handled", "rejected"].includes(c.status) ||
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
    saveStatePreservingStyles(state);
    return count;
  } finally {
    syncBusy = false;
  }
}
export async function sendReply(id, text, options = {}) {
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
      const receipt = await deliver(c, text, options);
      settleDelivery(key, "sent");
      c.status = "handled";
      delete c.reviewReason;
      c.deliveredAt = new Date().toISOString();
      c.messages.push({
        id: uid(),
        direction: "outbound",
        text,
        at: c.deliveredAt,
        authorship: "twin",
      });
      logEvent(
        state,
        "Reply delivered",
        `A reply to ${state.contacts.find((x) => x.id === c.contactId)?.name} was accepted by ${c.platform}.`,
        "decision",
      );
      if (options.automatic) {
        state.events.unshift({id:uid(),type:"automation",title:"Automatic reply sent",detail:`${options.provider==="ollama"?"A local-model reply":options.provider==="safe-fallback"?"A safe follow-up":"A personalized reply"} delivered through ${c.platform}.`,platform:c.platform,recipient:c.platform==="Gmail"?c.external.email:c.external.chatId,threadId:c.external.threadId || null,provider:options.provider||"personal-pattern",at:c.deliveredAt});
        for(const older of state.conversations)if(older.id!==c.id&&older.status==="pending"&&sameLiveThread(c,older)&&Date.parse(older.createdAt)<Date.parse(c.createdAt)){older.status="handled";older.supersededBy=c.id;}
      }
      saveStatePreservingStyles(state);
      return { receipt };
    } catch (e) {
      settleDelivery(key, "uncertain");
      logEvent(
        state,
        "Delivery needs attention",
        "An attempted delivery could not be confirmed. Check the platform before any manual retry.",
        "decision",
      );
      saveStatePreservingStyles(state);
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
      ...(cloud.enabled?[cloud.hostname,`127.0.0.1:${port}`,`localhost:${port}`]:[
      `127.0.0.1:${port}`,
      `localhost:${port}`,
      "127.0.0.1:5180",
      "localhost:5180",
      ]),
    ]);
    if (!validHost.has(req.headers.host)) throw fail("Unexpected host.", 403);
    if (req.headers.origin && !allowedOrigins.has(req.headers.origin))
      throw fail("Unexpected origin.", 403);
    if(cloud.enabled&&req.method==='GET'&&url.pathname==='/api/health'){
      json(res,200,{ok:true});return;
    }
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
    if(await authorize(req,res,url))return;
    if(await serveApiDocs(req,res,url))return;
    if(cloud.enabled&&url.pathname.startsWith('/api/setup/'))throw fail('Account credential setup is available only in the local workspace.',403);
    if (
      ["POST", "PUT", "PATCH", "DELETE"].includes(req.method) &&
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
    if(req.method==='PATCH'&&url.pathname==='/api/styles'){
      const input=readJson(await body(req)),changes=input?.changes;
      if(!Number.isSafeInteger(input?.baseRevision)||input.baseRevision<0||!changes||typeof changes!=='object'||Array.isArray(changes)||!Object.keys(changes).length||Object.keys(changes).some(r=>!relationships.includes(r)))throw fail('Invalid style changes.');
      const fields=['formality','warmth','brevity','emoji','greeting','closing','phrases'];
      for(const patch of Object.values(changes)){
        if(!patch||typeof patch!=='object'||Array.isArray(patch)||!Object.keys(patch).length||Object.keys(patch).some(k=>!fields.includes(k)))throw fail('Invalid style changes.');
        for(const [key,value]of Object.entries(patch)){
          if(['formality','warmth','brevity','emoji'].includes(key)?!Number.isFinite(value)||value<0||value>100:key==='phrases'?!Array.isArray(value)||value.length>50||value.some(v=>typeof v!=='string'||v.length>120):typeof value!=='string'||value.length>100)throw fail('Invalid style preference.');
        }
      }
      const state=getState(),revision=state.styleRevision||0;
      if(input.baseRevision!==revision){json(res,409,{error:'Preferences changed while saving; retry the current edit.',code:'style_conflict',styleRevision:revision});return;}
      for(const [relation,patch]of Object.entries(changes))state.styles[relation]={...state.styles[relation],...patch};
      state.styleRevision=revision+1;saveState(state);
      json(res,200,{saved:true,styles:state.styles,styleRevision:state.styleRevision});return;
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
          c.messages = old.messages;
          if(!old.deliveredAt&&!old.supersededBy&&c.status==='handled'&&c.draft)c.status='draft';
          if (old.deliveredAt) c.status = "handled";
          if(old.reviewReason&&!old.deliveredAt&&c.status!=='rejected'){c.reviewReason=old.reviewReason;c.status='draft';}
          if(old.supersededBy){c.status="handled";c.supersededBy=old.supersededBy;}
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
      for(const e of previous.events.filter(e=>e.type==="automation"||["Reply delivered","Delivery needs attention"].includes(e.title)))
        if(!candidate.events.some(x=>x.id===e.id))candidate.events.push(e);
      candidate.events.sort((a,b)=>b.at.localeCompare(a.at));
      candidate.events=candidate.events.slice(0,5000);
      for (const c of candidate.contacts) {
        const old = previous.contacts.find((x) => x.id === c.id);
        if (old?.externalIdentity) c.externalIdentity = old.externalIdentity;
        else delete c.externalIdentity;
        if(old?.relationshipOrigin==="learned"&&c.relationshipOrigin!=="manual"){
          c.relationship=old.relationship;c.relationshipOrigin=old.relationshipOrigin;c.relationshipEstimate=old.relationshipEstimate;
        }
      }
      const revision=previous.styleRevision||0;
      if((candidate.styleRevision||0)!==revision){candidate.styles=previous.styles;candidate.styleRevision=revision;}
      else candidate.styleRevision=revision+(JSON.stringify(candidate.styles)!==JSON.stringify(previous.styles)?1:0);
      saveState(candidate);
      json(res, 200, { saved: true,styles:candidate.styles,styleRevision:candidate.styleRevision });
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/status") {
      json(res, 200, {...connectorStatus(),policy:getMeta('automation-policy')||defaultPolicy()});
      return;
    }
    if(req.method==="GET"&&url.pathname==="/api/learning"){
      const state=getState(),index=contextIndex(state),model=trainRelationshipModel(state);
      json(res,200,{learning:state.learning||null,analysis:learningAnalysis(state),personalChats:state.conversations.filter(c=>c.source==="import"&&c.evidenceRole!=="reference").length,referenceChats:state.conversations.filter(c=>c.evidenceRole==="reference").length,trainingChats:model.trainingChats,trainingWindows:model.examples,passages:index.passages.length,topicCards:learnedContextCards(state).length,replyPatterns:index.patterns.filter(p=>p.uses>=2).length,relationships:state.contacts.filter(c=>c.externalIdentity&&c.relationshipEstimate).map(c=>({name:c.name,relationship:c.relationship,...c.relationshipEstimate}))});return;
    }
    if(req.method==="POST"&&url.pathname==="/api/learning/rebuild"){
      if(mutationBusy||syncBusy)throw fail("Another operation is running. Try again.",409);
      mutationBusy=true;
      try{
        const state=getState(),changed=learnLiveRelationships(state),index=contextIndex(state),model=trainRelationshipModel(state);
        const analysis=learningAnalysis(state);
        state.learning={...state.learning,enabled:true,learnedAt:new Date().toISOString(),signature:index.signature,passageCount:index.passages.length,topicCount:learnedContextCards(state).length,trainingChats:model.trainingChats,analysisVersion:ANALYSIS_VERSION,analyzedMessages:analysis.analyzedMessages,pairedReplies:analysis.pairedReplies};
        logEvent(state,"Conversation context learned",`${index.passages.length} historical passages · ${learnedContextCards(state).length} recurring topics · ${changed} relationship estimates updated. Private context stays with its original conversation.`,"learning");saveState(state);
        json(res,200,{learned:true,passages:index.passages.length,topics:learnedContextCards(state).length,relationshipsUpdated:changed,analysis:{chats:analysis.chats.length,analyzedMessages:analysis.analyzedMessages,pairedReplies:analysis.pairedReplies}});
      }finally{mutationBusy=false;}
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/automation") {
      const policy=getMeta('automation-policy')||defaultPolicy(),state=getState();
      json(res,200,{policy,usage:dailyReplyUsage(state,policy),enabled:state.settings.enabled,status:connectorStatus(),lastCycle:getMeta("automation-last-cycle")});
      return;
    }
    if (req.method === "PUT" && url.pathname === "/api/automation") {
      if(mutationBusy||syncBusy)throw fail("Another connector operation is running. Try again.",409);
      mutationBusy=true;
      try {
        const state=getState();
        const policy=normalizePolicy(readJson(await body(req)),getMeta("automation-policy")||defaultPolicy(),state);
        if(policy.gmail.enabled&&!connectorStatus().gmail.authorized)throw fail("Connect Gmail first.");
        if(policy.telegram.enabled&&!connectorStatus().telegram.verified)throw fail("Connect Telegram first.");
        const enabled=policy.gmail.enabled||policy.telegram.enabled;
        const values={LIVE_SEND_ENABLED:String(enabled),LIVE_AUTOPILOT_ENABLED:String(enabled),GMAIL_ALLOWED_RECIPIENTS:policy.gmail.recipients.map(r=>r.email).join(","),TELEGRAM_ALLOW_ALL:String(policy.telegram.mode==="all"&&policy.telegram.enabled),TELEGRAM_ALLOWED_CHAT_IDS:policy.telegram.people.map(r=>r.chatId).join(",")};
        await savePrivateEnvironment(values,envPath);Object.assign(process.env,values);
        setMeta("automation-policy",policy);state.settings.enabled=enabled;
        logEvent(state,"Reply permissions updated",`${policy.gmail.recipients.length} Gmail senders · Telegram ${policy.telegram.mode==="all"?"everyone who messages the bot":policy.telegram.people.length+" selected chats"}. New incoming messages only.`);
        saveStatePreservingStyles(state);json(res,200,{policy,usage:dailyReplyUsage(state,policy),enabled,status:connectorStatus()});
      } finally {mutationBusy=false;}
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/setup/telegram") {
      if (mutationBusy || syncBusy)
        throw fail("Another connector operation is running. Try again.", 409);
      mutationBusy = true;
      try {
        const input = readJson(await body(req));
        const identity = await checkTelegramToken(input.token);
        await savePrivateEnvironment(
          { TELEGRAM_BOT_TOKEN: input.token.trim() },
          envPath,
        );
        if (getMeta("telegram-identity")?.id !== identity.id)
          setMeta("telegram-offset", 0);
        process.env.TELEGRAM_BOT_TOKEN = input.token.trim();
        setMeta("telegram-identity", identity);
        json(res, 200, { ...connectorStatus().telegram, name: identity.name });
      } finally {
        mutationBusy = false;
      }
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/setup/gmail") {
      if (mutationBusy || syncBusy)
        throw fail("Another connector operation is running. Try again.", 409);
      mutationBusy = true;
      try {
        const input = readJson(await body(req));
        const callback =
          process.env.GOOGLE_REDIRECT_URI ||
          "http://127.0.0.1:8787/auth/google/callback";
        const client = parseGoogleCredentials(input.credentials, callback);
        const key =
          process.env.TOKEN_ENCRYPTION_KEY || randomBytes(32).toString("hex");
        if (!/^[a-f0-9]{64}$/i.test(key))
          throw fail(
            "The existing encryption key is invalid. Fix the local environment file before connecting.",
          );
        const values = {
          GOOGLE_CLIENT_ID: client.clientId,
          GOOGLE_CLIENT_SECRET: client.clientSecret,
          TOKEN_ENCRYPTION_KEY: key,
        };
        await savePrivateEnvironment(values, envPath);
        if (process.env.GOOGLE_CLIENT_ID !== client.clientId) {
          setMeta("google-tokens", null);
          setMeta("google-profile", null);
        }
        Object.assign(process.env, values);
        json(res, 200, {
          ...connectorStatus().gmail,
          projectId: client.projectId,
          authorizationUrl: "/auth/google",
        });
      } finally {
        mutationBusy = false;
      }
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
          input.message.length > 3000 ||
          (input.ownerContext !== undefined && (typeof input.ownerContext!=="string" || input.ownerContext.length>600))
          || (input.autoRelationship!==undefined&&typeof input.autoRelationship!=="boolean")
          || (input.history!==undefined&&(!Array.isArray(input.history)||input.history.length>8||input.history.some(m=>!m||!['inbound','outbound'].includes(m.direction)||typeof m.text!=='string'||m.text.length>1500)))
        )
          throw fail("Invalid lab message.");
        if (input.contactId && !state.contacts.some(c=>c.id===input.contactId)) throw fail("Choose an existing contact.");
        if (input.platform && !["WhatsApp","Telegram","Gmail"].includes(input.platform)) throw fail("Choose a supported channel.");
        conversation = labConversation(state, input);
        if(input.autoRelationship&&!input.contactId){
          const contact=state.contacts.find(c=>c.id===conversation.contactId),estimate=inferRelationship(state,conversation);
          contact.relationship=estimate.relationship;contact.relationshipOrigin="learned";contact.relationshipEstimate=estimate;
        }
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
      const decision=evaluate(state, conversation, url.pathname === "/api/lab" ? {simulate:true} : {});
      if(result.needsInput){decision.action="approval";decision.factors.push(result.needsInputKind==='current-fact'?"A current fact or decision is missing; history cannot establish it.":"The model draft was withheld; no reply was sent.");}
      json(res, 200, { ...result, decision,dialogue:dialogueState(state,conversation),responseStyle:emotionalResponseStyle(state,conversation,voiceProfile(state,conversation.contactId)),relationshipEstimate:state.contacts.find(c=>c.id===conversation.contactId)?.relationshipEstimate||null,contextLearning:{historyMatches:historicalContext(state,conversation).length,relationship:relationshipContext(state,conversation)} });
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
        "Set-Cookie": `ghost_oauth=${login.state}; HttpOnly; SameSite=Lax; Path=/auth; Max-Age=600${cloud.enabled?'; Secure':''}`,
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
          `ghost_oauth=; HttpOnly; SameSite=Lax; Path=/auth; Max-Age=0${cloud.enabled?'; Secure':''}`,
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
        extname(file) === ".html" ? "no-cache" : `${cloud.enabled?'private':'public'},max-age=3600`,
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
let automationBusy = false;
export async function runAutomationCycle() {
  if (automationBusy || syncBusy || mutationBusy || process.env.LIVE_AUTOPILOT_ENABLED !== "true" || process.env.LIVE_SEND_ENABLED !== "true") return;
  automationBusy = true;
  let delivered=0, failures=0;
  try {
    const policy=getMeta("automation-policy") || defaultPolicy();
    if (!getState().settings.enabled) return;
    for (const platform of ["telegram","gmail"]) {
      if(!policy[platform].enabled)continue;
      try { await sync(platform); } catch { failures++; }
    }
    const learningState=getState(),index=contextIndex(learningState);
    if(learningState.learning?.signature!==index.signature||learningState.learning?.analysisVersion!==ANALYSIS_VERSION){
      learnLiveRelationships(learningState);
      const analysis=learningAnalysis(learningState);
      learningState.learning={...learningState.learning,enabled:true,learnedAt:new Date().toISOString(),signature:index.signature,passageCount:index.passages.length,topicCount:learnedContextCards(learningState).length,trainingChats:trainRelationshipModel(learningState).trainingChats,analysisVersion:ANALYSIS_VERSION,analyzedMessages:analysis.analyzedMessages,pairedReplies:analysis.pairedReplies};
      saveState(learningState);
    }
    const pending=getState().conversations.filter(c=>c.source==="live"&&c.status==="pending").map(c=>c.id);
    for(const id of pending) {
      const state=getState(),c=state.conversations.find(c=>c.id===id);
      if(!c || isQuietTime(state.settings))continue;
      const candidate=automationCandidate(state,c,getMeta("automation-policy")||defaultPolicy());
      if(!candidate.eligible)continue;
      try {
        const reply=await prepareAutonomousReply(state,c,candidate);
        // Generation can take seconds. Recheck current permissions and the newest
        // message before delivery, so pausing/removing a sender takes effect.
        const current=getState(),latest=current.conversations.find(x=>x.id===id);
        const currentCandidate=latest&&automationCandidate(current,latest,getMeta("automation-policy")||defaultPolicy());
        if(!currentCandidate?.eligible||currentCandidate.voiceContactId!==candidate.voiceContactId)continue;
        if(reply.needsInput||reply.requiresReview||!reply.text?.trim()){
          latest.status='draft';latest.reviewReason=reply.needsInput||'This reply needs review before delivery.';
          latest.draft=reply.reviewDraft||'';
          logEvent(current,'Reply needs review',latest.reviewReason,'decision');
          saveStatePreservingStyles(current);continue;
        }
        await sendReply(c.id,reply.text,{automatic:true,provider:reply.provider});delivered++;
      } catch { failures++; }
    }
  } finally {
    setMeta("automation-last-cycle",{at:new Date().toISOString(),delivered,failures});
    automationBusy=false;
  }
}
let timer;
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  server.listen(port, host, () => {
    console.log(`Ghost Mode ${cloud.enabled?'private cloud':'local'} workspace: ${cloud.enabled?cloud.origin:`http://${host}:${port}`}`);
    console.log(
      `Live sending ${process.env.LIVE_SEND_ENABLED === "true" ? "enabled for allowlisted recipients" : "OFF"} · model ${process.env.OLLAMA_MODEL ? "Ollama" : "offline"}`,
    );
  });
  // Explicit opt-in per channel. Conversations use constrained plans/local drafts;
  // independent recipient, freshness, risk and output checks gate every delivery.
  timer = setInterval(() => { void runAutomationCycle(); }, 20000);
  const close = () => {
    clearInterval(timer);
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  };
  process.on("SIGTERM", close);
  process.on("SIGINT", close);
}

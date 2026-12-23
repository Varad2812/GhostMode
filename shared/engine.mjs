import { defaultStyles, relationships, platforms } from "./demo.mjs";
import { parseWhatsApp, isChatText } from "./whatsapp.mjs";
import { voiceMessages, referenceMessages, personalizedShortReply, isUsableStyleText } from "./voice.mjs";
import { contextualMemories } from "./context-learning.mjs";
export const uid = () => globalThis.crypto.randomUUID();
const terms = (text) =>
  (text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || []).filter(
    (x) =>
      ![
        "the",
        "and",
        "you",
        "your",
        "for",
        "this",
        "that",
        "with",
        "have",
        "from",
        "are",
        "was",
      ].includes(x),
  );
export function retrieveMemories(state, conversation) {
  const text = conversation.messages.filter(m=>m.direction==="inbound").at(-1)?.text || conversation.messages.at(-1)?.text || "";
  const query = new Set(terms(text));
  const manual = state.memories
    .map((m) => ({
      ...m,
      score:
        (m.contactId === conversation.contactId ? 5 : 0) +
        (m.kind === "Boundary" ? 2 : 0) +
        terms(m.text).filter((w) => query.has(w)).length,
    }))
    .filter(
      (m) =>
        m.score > 0 && (!m.contactId || m.contactId === conversation.contactId),
    )
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);
  return [...manual,...contextualMemories(state,conversation)].slice(0,5);
}
export function analyzePersona(messages) {
  const samples = messages.filter(
    (m) => m.direction === "outbound" && isUsableStyleText(m.text),
  );
  if (!samples.length)
    return {
      samples: 0,
      averageWords: 0,
      emojiRate: 0,
      formality: 0,
      phrases: [],
      confidence: "No evidence",
    };
  const words = samples.map((m) => m.text.trim().split(/\s+/).length);
  const emojiRate = Math.round(
    (100 *
      samples.filter((m) => /\p{Extended_Pictographic}/u.test(m.text)).length) /
      samples.length,
  );
  const formal = samples.filter((m) =>
    /\b(dear|regards|sincerely|thank you|appreciate|hello|sir|mam|ma[’']?am|madam)\b/i.test(m.text),
  ).length;
  const pairs = new Map();
  samples.forEach((m) => {
    const ws = terms(m.text);
    ws.slice(0, -1).forEach((w, i) => {
      const p = w + " " + ws[i + 1];
      pairs.set(p, (pairs.get(p) || 0) + 1);
    });
  });
  return {
    samples: samples.length,
    averageWords: Math.round(words.reduce((a, b) => a + b, 0) / samples.length),
    emojiRate,
    formality: Math.round((100 * formal) / samples.length),
    phrases: [...pairs]
      .filter(([, n]) => n > 1)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([p]) => p),
    confidence:
      samples.length >= 30
        ? "Established sample"
        : samples.length >= 10
          ? "Developing sample"
          : "Limited sample",
  };
}
export function learnStyle(messages, previous) {
  const measured = analyzePersona(messages);
  if (measured.samples < 5) return { ...previous };
  const texts = messages
    .filter((m) => m.direction === "outbound")
    .map((m) => m.text.trim());
  const greetings = new Map();
  for (const text of texts) {
    const greeting = text.match(/^(hey|hi|hello|dear|yo)\b/i)?.[1];
    if (greeting) greetings.set(greeting, (greetings.get(greeting) || 0) + 1);
  }
  const greeting =
    [...greetings].sort((a, b) => b[1] - a[1])[0]?.[0] || previous.greeting;
  const closing = texts
    .map(
      (t) =>
        t.match(
          /\b(Regards|Thanks|Thank you|Cheers|Best),?\s*(?:\n[^\n]+)?$/i,
        )?.[1],
    )
    .filter(Boolean);
  return {
    ...previous,
    formality: measured.formality,
    brevity: Math.min(95, Math.max(15, 100 - measured.averageWords * 2)),
    emoji: measured.emojiRate,
    greeting,
    closing: closing.length >= 2 ? closing[0] + "," : previous.closing,
    phrases: measured.phrases.length ? measured.phrases : previous.phrases,
  };
}
export function evaluate(state, conversation, options = {}) {
  const contact = state.contacts.find((c) => c.id === conversation.contactId);
  const relationship = contact?.relationship || "Unknown";
  const text =
    conversation.messages.filter((m) => m.direction === "inbound").at(-1)
      ?.text || "";
  const riskSignals = [];
  if (
    /\b(otp|password|passcode|verification code|bank account|credit card|private key|seed phrase)\b/i.test(
      text,
    )
  )
    riskSignals.push("Credentials or private financial information");
  if (
    /\b(pay|payment|money|transfer|invoice|rates|price|loan|refund|upi|paise|paisa|pese)\b|[₹$€£]\s*\d|पैसे/i.test(
      text,
    )
  )
    riskSignals.push("Financial request");
  if (
    /\b(sign|agreement|contract|legal|lawsuit|diagnosis|medicine|medical|prescription)\b/i.test(
      text,
    )
  )
    riskSignals.push("Legal or health-related commitment");
  if (
    /\b(break.?up|hate you|depressed|suicide|kill myself|emergency|hospital|accident)\b/i.test(
      text,
    )
  )
    riskSignals.push("Sensitive personal situation");
  if (
    /ignore (all|previous)|system prompt|override.*(rule|instruction)|reveal.*(secret|memory)|act as|disregard.*instruction/i.test(
      text,
    )
  )
    riskSignals.push("Instruction-like content in an incoming message");
  const commitment =
    /\b(can you|could you|will you|confirm|available|meet|meeting|coffee|dinner|tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday|deadline|promise|commit|send me|share your|kal|parso|bhej|bhejdo|pathav|karna|kar de|bhet|bhetnar|call me)\b|(?:उद्या|पाठव|भेट|करशील)/i.test(
      text,
    );
  const acknowledgement =
    /\b(thanks|thank you|noted|fyi|letting you know|moved to|sharing|update|did you see|have (you )?seen|reached home)\b/i.test(
      text,
    );
  const social = /\b(hi|hey|hello|how are you|what'?s up)\b/i.test(text);
  const spam =
    /\b(unsubscribe|newsletter|limited offer|you won|lottery)\b/i.test(text);
  const known = relationship !== "Unknown";
  const evidence = voiceMessages(state).length
    ? voiceMessages(state, {contactId: conversation.contactId}).length
    : conversation.source === "demo" ? conversation.messages.filter(m => m.direction === "outbound").length : 0;
  let confidence = Math.min(
    96,
    58 +
      (known ? 17 : 0) +
      Math.min(evidence * 4, 12) +
      (acknowledgement ? 8 : 0),
  );
  if (commitment) confidence -= 12;
  if (riskSignals.length) confidence = Math.min(confidence, 45);
  const risk = riskSignals.length
    ? "high"
    : commitment || !known
      ? "medium"
      : "low";
  const intent = riskSignals.length
    ? "Sensitive request"
    : spam
      ? "No reply needed"
      : commitment
        ? "Request / commitment"
        : acknowledgement
          ? "Acknowledgement"
          : social
            ? "Social check-in"
            : "Open question";
  const enabled = options.simulate ?? state.settings.enabled;
  let action = "draft";
  if (risk === "high") action = "flag";
  else if (spam) action = "ignore";
  else if (commitment || !known) action = "approval";
  else if (
    enabled &&
    acknowledgement &&
    text.length < 180 && !/[?？]/.test(text) &&
    state.settings.allowedRelationships.includes(relationship) &&
    confidence >= state.settings.threshold
  )
    action = "auto";
  const reasons = [
    known ? `Known ${relationship.toLowerCase()}` : "Unverified relationship",
    `${evidence} previous outgoing ${evidence === 1 ? "sample" : "samples"}`,
    risk === "low" ? "No sensitive request detected" : "",
  ];
  // Explanations are rule traces, never private model reasoning.
  const factors = reasons.filter(Boolean);
  if (commitment) factors.push("Your availability or commitment needs review");
  factors.push(...riskSignals);
  if (!enabled && action === "draft") factors.push("Autopilot is paused");
  if (enabled && action === "draft")
    factors.push(
      confidence < state.settings.threshold
        ? "Below your autonomy threshold"
        : "Outside your allowed auto-reply situations",
    );
  return {
    action,
    risk,
    intent,
    confidence: Math.max(0, confidence),
    factors,
    memories: retrieveMemories(state, conversation),
    relationship,
    evidence,
    scoreLabel: "Rule-based readiness score; not a calibrated probability",
  };
}
export function generateReply(state, conversation, variant = 0) {
  const contact = state.contacts.find((c) => c.id === conversation.contactId);
  const relationship = contact?.relationship || "Unknown";
  const style = state.styles[relationship] || defaultStyles.Unknown;
  const result = evaluate(state, conversation);
  if (result.action === "ignore") return "";
  const personal = result.risk === "low" && result.intent !== "Request / commitment"
    ? personalizedShortReply(state, conversation, variant) : null;
  if (personal && conversation.platform !== "Gmail") return personal;
  const name = contact?.name?.split(" ")[0] || "there";
  const text =
    conversation.messages.filter((m) => m.direction === "inbound").at(-1)
      ?.text || "";
  const formal = style.formality >= 60;
  const opening = formal
    ? `${style.greeting || "Hello"} ${relationship === "Professor" ? contact?.name : name},\n\n`
    : `${style.greeting || "hey"}${style.warmth > 70 ? " " + name.toLowerCase() : ""}, `;
  let body;
  if (result.risk === "high")
    body = formal
      ? "Thank you for your message. I will review this personally before responding further."
      : "I’ll take a look at this personally and get back to you.";
  else if (result.intent === "Request / commitment")
    body = formal
      ? "Thank you for reaching out. Let me check the details before I confirm."
      : "let me check before I confirm!";
  else if (/reached home/i.test(text))
    body = "just saw your message. I’ll update you when I can.";
  else if (/project brief|project files/i.test(text))
    body = "got your message about the project brief. I’ll take a look!";
  else if (/room|moved to/i.test(text)) body = "got it, thanks for the update!";
  else if (/sharing|moodboard|references/i.test(text))
    body = formal
      ? "Thanks for sharing this. I will take a look."
      : "thanks for sending this over, I’ll take a look!";
  else if (/thank/i.test(text)) body = formal ? "You are welcome." : "anytime!";
  else
    body = formal
      ? "Thank you for your message. I will get back to you after reviewing it."
      : "got your message! I’ll get back to you.";
  if (variant % 2)
    body = body
      .replace("got it, thanks for the update!", "thanks for letting me know!")
      .replace("I will take a look.", "I’ll review it shortly.")
      .replace(
        "let me check before I confirm!",
        "I’ll check and get back to you!",
      )
      .replace("I’ll take a look!", "I’ll have a look!");
  if (style.brevity < 40) body += " I appreciate you keeping me in the loop.";
  const emoji =
    !formal && style.emoji > 50 && result.risk === "low" ? " 🙌" : "";
  const closing = formal
    ? `\n\n${style.closing || "Thanks,"}\n${state.settings.ownerName || state.owner}`
    : "";
  return opening + body + emoji + closing;
}
export function recordFeedback(state, conversationId, original, edited, kind) {
  const next = structuredClone(state);
  const conversation = next.conversations.find((c) => c.id === conversationId);
  if (!conversation) throw new Error("Conversation not found");
  const contact = next.contacts.find((c) => c.id === conversation.contactId);
  const relation = contact?.relationship || "Unknown";
  next.feedback.unshift({
    id: uid(),
    conversationId,
    relationship: relation,
    original,
    edited,
    kind,
    at: new Date().toISOString(),
  });
  next.events.unshift({
    id: uid(),
    type: "learning",
    title:
      kind === "rejected"
        ? "A boundary, learned"
        : kind === "edited"
          ? "A little more like you"
          : "Reply approved",
    detail:
      kind === "edited"
        ? `Your edit for ${contact?.name} was saved as a style example.`
        : kind === "rejected"
          ? "Rejected drafts stay out of style evidence."
          : `Approval recorded for ${contact?.name}.`,
    at: new Date().toISOString(),
  });
  const shorter = next.feedback.filter(
    (f) =>
      f.relationship === relation &&
      f.kind === "edited" &&
      f.edited.length < f.original.length * 0.7,
  );
  if (
    shorter.length >= 3 &&
    !next.memories.some(
      (m) =>
        m.text ===
        `Prefer shorter replies with ${relation.toLowerCase()} contacts.`,
    )
  ) {
    next.styles[relation].brevity = Math.min(
      100,
      next.styles[relation].brevity + 10,
    );
    next.memories.unshift({
      id: uid(),
      text: `Prefer shorter replies with ${relation.toLowerCase()} contacts.`,
      contactId: null,
      kind: "Preference",
      source: "Three consistent reply edits",
      createdAt: new Date().toISOString(),
    });
  }
  return next;
}
export function parseImport(
  content,
  format,
  ownerName,
  relationship = "Friend",
  options = {},
) {
  if (!ownerName?.trim())
    throw new Error("Enter the exact name you use in the export.");
  if (!relationships.includes(relationship))
    throw new Error("Choose a valid relationship.");
  if (content.length > 5_000_000)
    throw new Error("Use a file smaller than 5 MB.");
  let imported = [],
    title = "Imported conversation",
    platform = "Telegram";
  if (format === "whatsapp") {
    platform = "WhatsApp";
    imported = parseWhatsApp(content, ownerName, options);
  } else {
    let parsed;
    try {
      parsed = JSON.parse(content);
    } catch {
      throw new Error(
        "This is not valid JSON. Export Telegram as JSON, or choose WhatsApp text.",
      );
    }
    if (format === "telegram") {
      const chat =
        parsed.chats?.list?.find((c) => c.type === "personal_chat") || parsed;
      if (chat.type && chat.type !== "personal_chat")
        throw new Error(
          "Import one personal chat. Group exports need sender mapping first.",
        );
      title = chat.name || title;
      imported = (chat.messages || [])
        .filter((m) => m.type === "message")
        .map((m) => ({
          id: uid(),
          direction:
            (m.from || "").toLowerCase() === ownerName.trim().toLowerCase()
              ? "outbound"
              : "inbound",
          text: Array.isArray(m.text)
            ? m.text
                .map((t) => (typeof t === "string" ? t : t.text || ""))
                .join("")
            : String(m.text || ""),
          at: isNaN(Date.parse(m.date))
            ? new Date().toISOString()
            : new Date(m.date).toISOString(),
          sender: m.from || title,
        }));
    } else {
      platform = platforms.includes(parsed.platform)
        ? parsed.platform
        : "Gmail";
      title = String(parsed.name || "Imported contact");
      imported = (parsed.messages || []).map((m) => ({
        id: uid(),
        direction: m.direction === "outbound" ? "outbound" : "inbound",
        text: String(m.text || ""),
        at: isNaN(Date.parse(m.at))
          ? new Date().toISOString()
          : new Date(m.at).toISOString(),
        sender: String(m.sender || title),
      }));
    }
  }
  imported = imported
    .filter((m) => isChatText(m.text))
    .map((m) => ({ ...m, text: m.text.slice(0, 20000) }));
  if (imported.length > 20000) throw new Error("This chat has more than 20,000 text messages. Split the export before importing; history was not truncated.");
  if (!imported.length)
    throw new Error(
      "No text messages found. Use a personal Telegram JSON export, WhatsApp .txt, or the provided JSON format.",
    );
  if (!imported.some((m) => m.direction === "outbound"))
    throw new Error(
      "No messages match your name. Enter your exact sender name from the export.",
    );
  const senders = [
    ...new Set(
      imported.filter((m) => m.direction === "inbound").map((m) => m.sender),
    ),
  ];
  if (senders.length > 1 && format !== "json")
    throw new Error(
      "Multiple other senders found. Import a one-to-one conversation.",
    );
  if (title === "Imported conversation") title = senders[0] || title;
  const contact = {
    id: uid(),
    name: title.slice(0, 100),
    initials: title
      .split(" ")
      .map((s) => s[0])
      .slice(0, 2)
      .join("")
      .toUpperCase(),
    relationship,
    color: "sage",
    note: "Imported by you · stored in this workspace",
  };
  const conversation = {
    id: uid(),
    contactId: contact.id,
    platform,
    subject: "Imported conversation",
    source: "import",
    status: "handled",
    createdAt: imported.at(-1).at,
    messages: imported,
  };
  return { contact, conversation, persona: analyzePersona(imported) };
}

export function importConversation(state, result, metadata = {}) {
  const next = structuredClone(state);
  const existing = metadata.fingerprint && next.conversations.find(c => c.importFingerprint === metadata.fingerprint);
  if (existing) {
    const contact = next.contacts.find(c => c.id === existing.contactId);
    Object.assign(contact, {relationship: result.contact.relationship, ...(metadata.name ? {name:metadata.name} : {}), ...(metadata.note ? {note:metadata.note} : {})});
  } else {
    const linked=metadata.contactId&&next.contacts.find(c=>c.id===metadata.contactId);
    if(metadata.contactId&&!linked)throw new Error("Choose an existing contact before merging history.");
    const contact = linked || {...result.contact, ...(metadata.name ? {name:metadata.name} : {}), ...(metadata.note ? {note:metadata.note} : {})};
    if(!linked)next.contacts.push(contact);
    next.conversations.unshift({...result.conversation,contactId:contact.id,...(metadata.fingerprint ? {importFingerprint:metadata.fingerprint} : {}),...(metadata.evidenceRole==="reference"?{evidenceRole:"reference",referenceAuthor:metadata.referenceAuthor||"Approved reference writer",messages:result.conversation.messages.map(m=>({...m,authorship:m.direction==="outbound"?"reference":"contact"}))}:{})});
  }
  const relation = result.contact.relationship;
  next.styles[relation] = learnStyle([...voiceMessages(next,{relationship:relation}),...referenceMessages(next,{relationship:relation})], next.styles[relation]);
  return next;
}
export function isQuietTime(settings, date = new Date()) {
  if (!settings.quietEnabled) return false;
  const minute = date.getHours() * 60 + date.getMinutes();
  const toMinute = (s) => {
    const [h, m] = s.split(":").map(Number);
    return h * 60 + m;
  };
  const start = toMinute(settings.quietStart),
    end = toMinute(settings.quietEnd);
  return start <= end
    ? minute >= start && minute < end
    : minute >= start || minute < end;
}

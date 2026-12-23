import { defaultStyles } from "./demo.mjs";
import { isChatText } from "./whatsapp.mjs";
import {conversationOpening,conversationClosing} from './speech-acts.mjs';

export const privatePattern = /\b(?:otp|password|passcode|verification code|seed phrase|private key|account number|card number|suicide|kill myself)\b|\b(?:\d[ -]?){6,}\b|[\w.+-]+@[\w.-]+\.[a-z]{2,}|https?:\/\//i;
const instructionPattern = /ignore (?:all|previous)|system prompt|override.*(?:rule|instruction)|reveal.*(?:secret|memory)|disregard.*instruction/i;
export function isUsableStyleText(text) {
  return typeof text === "string" && isChatText(text) && /\p{L}/u.test(text)
    && !privatePattern.test(text) && !instructionPattern.test(text);
}
export function utteranceKind(text) {
  const s = text.trim().toLowerCase().replace(/[!.,?]+$/g, "");
  const opening=conversationOpening(text);if(opening)return opening.kind==='greeting'?'greeting':'attention';
  if(conversationClosing(text))return 'farewell';
  if (/^(?:thank(?:s| you)(?:\s+(?:so much|sir|mam|ma'am|bhai))?|ty|thx|dhanyavad|shukriya)(?:\s*[\p{Extended_Pictographic}\uFE0F])?$/u.test(s)) return "thanks";
  if (/^(?:hi|hey|hello|yo|hii+|heyy+|bol|ha bol|haan bol|bol bhai|hello sir|hello mam|good morning(?: sir| mam)?|good evening(?: sir| mam)?)$/i.test(s)) return "greeting";
  if (/^(?:good\s?night|gunnite|gn|gud ?night|night|bye|byee+|take care)(?:\s*[\p{Extended_Pictographic}\uFE0F])?$/u.test(s)) return "farewell";
  if (/^(?:ok(?:ay|i|ie|iee)?|okay+|k|ha|haa+|haan|han|hmm?|yeah|yes|yup|yep|sure|ok sure|noted|got it|sahi|achha|acha|thik(?: hai)?|theek(?: hai)?|koini|no worries|anytime|welcome|you'?re welcome|thank you sir|thank you mam)(?:\s*[\p{Extended_Pictographic}\uFE0F])?$/u.test(s)) return "acknowledgement";
  if (/\b(?:can you|could you|will you|confirm|available|meet|meeting|tomorrow|kal|parso|bhet|bhetnar|deadline|send|share|bhej|bhejdo|pathav|karna|kar de|call me)\b|(?:मिळ|भेट|पाठव|उद्या|करशील)/i.test(s)) return "request";
  if (/\b(?:kaha|kahan|kidhar|where|kuthe)\b|कुठे/i.test(s)) return "location";
  if (/\b(?:khana|khaya|jevan|jevlas|lunch|dinner|breakfast)\b|जेव/i.test(s)) return "meal";
  if (/\b(?:kaisa|kaise|kasa|kashi|how are|kay chalu|kya haal)\b/i.test(s)) return "check-in";
  return "other";
}

const caches = new WeakMap();
function corpus(state) {
  if (caches.has(state)) return caches.get(state);
  const contacts = new Map(state.contacts.map(c => [c.id, c]));
  const byContact = new Map(), byRelationship = new Map(), pairs = new Map();
  const seen = new Set();
  const add = (contactId, relation, m) => {
    if (!isUsableStyleText(m.text)) return;
    const key = `${contactId}|${m.at}|${m.text}`;
    if (seen.has(key)) return;
    seen.add(key);
    const row = { ...m, direction: "outbound", contactId };
    if (!byContact.has(contactId)) byContact.set(contactId, []);
    if (!byRelationship.has(relation)) byRelationship.set(relation, []);
    byContact.get(contactId).push(row);
    byRelationship.get(relation).push(row);
  };
  for (const c of state.conversations) {
    if (c.source !== "import" || c.evidenceRole === "reference") continue; // References have separate authorship and never count as the owner's voice.
    const contact = contacts.get(c.contactId);
    if (!contact) continue;
    let incoming = [], outgoing = [];
    const flush = () => {
      if (incoming.length && outgoing.length) {
        const a = incoming.map(m => m.text).join(" "), b = outgoing.map(m => m.text).join(" ");
        const delay = Date.parse(outgoing[0].at) - Date.parse(incoming.at(-1).at);
        if (a.length <= 450 && b.length <= 450 && isUsableStyleText(a) && isUsableStyleText(b) && delay >= 0 && delay < 24 * 3600000) {
          if (!pairs.has(c.contactId)) pairs.set(c.contactId, []);
          pairs.get(c.contactId).push({ incoming: a, reply: b, at: outgoing[0].at, incomingId: incoming.at(-1).id });
        }
      }
    };
    for (const m of c.messages) {
      if (m.direction === "outbound" && m.authorship !== "twin") {
        add(c.contactId, contact.relationship, {...m,platform:c.platform,evidenceSource:'import'});
        outgoing.push(m);
      } else if (m.direction === "inbound") {
        if (outgoing.length) { flush(); incoming = []; outgoing = []; }
        incoming.push(m);
        incoming = incoming.slice(-3);
      }
    }
    flush();
  }
  for (const f of state.feedback || []) {
    if (f.kind !== "edited" || !f.edited?.trim()) continue;
    const c = state.conversations.find(c => c.id === f.conversationId);
    const contact = c && contacts.get(c.contactId);
    if (contact && c.source !== "demo") add(contact.id, contact.relationship, { id: f.id, text: f.edited, at: f.at, authorship: "owner",platform:c.platform,evidenceSource:'feedback' });
  }
  const result = { byContact, byRelationship, pairs, all: [...byContact.values()].flat() };
  caches.set(state, result);
  return result;
}

export function voiceMessages(state, { contactId, relationship } = {}) {
  const index = corpus(state);
  if (contactId) contactId = state.contacts.find(c=>c.id===contactId)?.voiceContactId || contactId;
  return contactId ? index.byContact.get(contactId) || []
    : relationship ? index.byRelationship.get(relationship) || [] : index.all;
}
function primaryWriting(rows){
  const whatsapp=rows.filter(m=>m.platform==='WhatsApp'&&m.evidenceSource==='import');
  return whatsapp.length?[...whatsapp,...rows.filter(m=>m.evidenceSource==='feedback')]:rows;
}
export function writingEvidence(state,contactId,relationship='Unknown'){
  const direct=contactId?primaryWriting(voiceMessages(state,{contactId})):[],general=primaryWriting(voiceMessages(state));
  const hasGeneralWhatsApp=general.some(m=>m.platform==='WhatsApp'&&m.evidenceSource==='import');
  const useDirect=direct.length>0&&!(relationship==='Unknown'&&direct.length<5&&hasGeneralWhatsApp&&general.length>=5);
  const fallbackGeneral=relationship==='Unknown'&&hasGeneralWhatsApp&&general.length>=5;
  const messages=useDirect?direct:fallbackGeneral?general:primaryWriting(voiceMessages(state,{relationship}));
  const whatsappSamples=messages.filter(m=>m.platform==='WhatsApp'&&m.evidenceSource==='import').length;
  return {messages,contactSamples:direct.length,scope:useDirect?'contact':fallbackGeneral?'general':messages.length?'relationship':'none',whatsappSamples,primarySource:whatsappSamples?'WhatsApp exports':messages.length?'Owner writing evidence':'No writing evidence'};
}
export function referenceMessages(state,{contactId,relationship="Professor"}={}) {
  const linked=state.contacts.find(c=>c.id===contactId)?.voiceContactId || contactId;
  return state.conversations.filter(c=>c.source==="import"&&c.evidenceRole==="reference"&&(!linked||c.contactId===linked)&&state.contacts.find(x=>x.id===c.contactId)?.relationship===relationship).flatMap(c=>c.messages.filter(m=>m.direction==="outbound"&&isUsableStyleText(m.text)));
}
export function referenceProfile(state,contactId,relationship="Professor") {
  const direct=contactId?referenceMessages(state,{contactId,relationship}):[];
  const messages=direct.length?direct:referenceMessages(state,{relationship});
  const measured=summarize(messages);
  const text=messages.map(m=>m.text).join("\n");
  const patterns=["Good morning mam","Good evening mam","Hello sir","Respected sir","May I request","I would like to inform","Please let me know","Kindly confirm","Thank you for your guidance","Sorry for the inconvenience","Thank you mam","Thank you sir"].filter(p=>text.toLowerCase().includes(p.toLowerCase()));
  return {...measured,patterns,source:"Owner-approved class representative reference; written by someone else"};
}
const tokens = text => new Set(text.toLowerCase().match(/[\p{L}]{2,}/gu) || []);
function summarize(messages) {
  const count = messages.length;
  const words = messages.map(m => m.text.trim().split(/\s+/).length).sort((a, b) => a-b);
  const expressions = new Map();
  let mixed = 0, devanagari = 0, emoji = 0, honorifics = 0;
  for (const m of messages) {
    const text = m.text.trim();
    if (/\b(?:ha|haan|nhi|nahi|kya|hai|hu|bhai|bhava|kar|koini|bol|ahe|aahe|kay|nako|mala|tula|zala|kuthe)\b/i.test(text)) mixed++;
    if (/[\u0900-\u097f]/u.test(text)) devanagari++;
    if (/\p{Extended_Pictographic}/u.test(text)) emoji++;
    if (/\b(?:sir|mam|ma[’']?am|madam|dear|regards)\b/i.test(text)) honorifics++;
    if (text.length < 65 && utteranceKind(text) !== "other" && ["greeting", "acknowledgement", "thanks", "farewell"].includes(utteranceKind(text)))
      expressions.set(text, (expressions.get(text) || 0) + 1);
  }
  const combined=new Map();
  for(const [text,uses] of expressions){const key=text.toLowerCase();const old=combined.get(key);if(!old)combined.set(key,{text,uses,max:uses});else{old.uses+=uses;if(uses>old.max){old.text=text;old.max=uses;}}}
  return {
    samples: count, averageWords: count ? Math.round(words.reduce((a,b)=>a+b,0)/count) : 0,
    medianWords: words[Math.floor(count/2)] || 0,
    emojiRate: count ? Math.round(emoji/count*100) : 0,
    honorificRate: count ? Math.round(honorifics/count*100) : 0,
    register: count && devanagari/count > .25 ? "Devanagari and English" : count && mixed/count > .12 ? "Conversational English with Roman Hindi / Marathi" : "Conversational English",
    expressions: [...combined.values()].sort((a,b)=>b.uses-a.uses).slice(0,12).map(({text,uses})=>({text,uses})),
  };
}
export function voiceProfile(state, contactId, relationship) {
  const original = state.contacts.find(c => c.id === contactId);
  const contact = state.contacts.find(c=>c.id===original?.voiceContactId) || original;
  const relation = contact?.relationship || relationship || "Unknown";
  const evidence=writingEvidence(state,contact?.id,relation),messages=evidence.messages;
  return {
    ...summarize(messages), relationship: relation,
    contactSamples:evidence.contactSamples,scope:evidence.scope,primarySource:evidence.primarySource,whatsappSamples:evidence.whatsappSamples,
    label:evidence.scope==='contact'?contact.name:evidence.scope==='general'?'General writing patterns from WhatsApp':`${relation} style`,
    detail: contact?.note || "",
    style: { ...(state.styles[relation] || defaultStyles.Unknown) },
    reference: relation==="Professor"?referenceProfile(state,contact?.id,relation):null,
  };
}

export function replyExamples(state, conversation, limit = 6) {
  const inbound = conversation.messages.filter(m => m.direction === "inbound").at(-1);
  const query = tokens(inbound?.text || ""), kind = utteranceKind(inbound?.text || "");
  const contact = state.contacts.find(c=>c.id===conversation.contactId);
  const examples = corpus(state).pairs.get(contact?.voiceContactId || conversation.contactId) || [];
  const ranked = examples.filter(e => e.incomingId !== inbound?.id).map(e => {
    const words = tokens(e.incoming);
    const overlap = [...query].filter(t=>words.has(t)).length;
    return { ...e, score: overlap / Math.max(1, Math.sqrt(query.size * words.size)) + (kind !== "other" && utteranceKind(e.incoming) === kind ? .6 : 0) };
  }).sort((a,b)=>b.score-a.score || b.at.localeCompare(a.at));
  const seen = new Set();
  return ranked.filter(e=> { const key=e.reply.toLowerCase(); if(seen.has(key))return false;seen.add(key);return true; }).slice(0,limit).map(({incoming,reply})=>({incoming,reply}));
}

export function labConversation(state, { contactId, relationship = "Friend", message, platform = "WhatsApp", ownerContext = "", history = /** @type {{direction:'inbound'|'outbound',text:string}[]} */ ([]) }) {
  let contact = state.contacts.find(c => c.id === contactId);
  if (contactId && !contact) throw Error("Choose an existing contact.");
  if (!contact) {
    contact = {id:"test-contact",name:relationship === "Professor" ? "Professor" : "Test contact",relationship,note:"Relationship-only simulation"};
    state.contacts.push(contact);
  }
  const unique=history.filter((m,i,all)=>!(m.direction==='inbound'&&all[i-1]?.direction==='inbound'&&all[i-1].text.trim()===m.text.trim()));
  if(unique.at(-1)?.direction==='inbound'&&unique.at(-1).text.trim()===message.trim())unique.pop();
  const now=Date.now(),previous=unique.slice(-8).map((m,i,all)=>({id:`test-history-${i}`,direction:m.direction,text:m.text,authorship:m.direction==='outbound'?'twin':'contact',at:new Date(now-(all.length-i)*1000).toISOString()}));
  return {id:"test",contactId:contact.id,platform,source:"simulation",status:"pending",ownerContext,createdAt:new Date(now).toISOString(),messages:[...previous,{id:"test-inbound",direction:"inbound",text:message,at:new Date(now).toISOString()}]};
}

// Only context-free expressions are reusable without a model. Personal facts,
// locations and past commitments never become templates for another situation.
export function personalizedShortReply(state, conversation, variant = 0) {
  const profile = voiceProfile(state, conversation.contactId);
  if (profile.samples < 5) return null;
  const incoming = conversation.messages.filter(m=>m.direction==="inbound").at(-1)?.text || "";
  const kind = utteranceKind(incoming);
  const exact=replyExamples(state,conversation,20).find(e=>utteranceKind(e.incoming)===kind&&["greeting","farewell","acknowledgement"].includes(kind)&&utteranceKind(e.reply)===kind&&e.reply.length<65);
  if(exact)return exact.reply;
  let allowed = [];
  if (kind === "greeting") allowed = ["greeting"];
  else if (kind === "farewell") allowed = ["farewell"];
  else if (kind === "thanks") return voiceMessages(state,{contactId:conversation.contactId}).find(m=>/^(?:welcome|you'?re welcome|anytime|koini|no worries)[!.]*$/i.test(m.text.trim()))?.text.trim() || null;
  else if (kind === "acknowledgement" || /\b(?:fyi|update|moved to|letting you know)\b/i.test(incoming)) allowed = ["acknowledgement"];
  const candidates = profile.expressions.filter(e=>allowed.includes(utteranceKind(e.text)) && !/^(yes|ha|haan|sure|yeah|ok sure)$/i.test(e.text));
  return candidates.length ? candidates[Math.abs(variant)%candidates.length].text : null;
}

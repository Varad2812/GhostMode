import { evaluate } from "../shared/engine.mjs";
import { personalizedShortReply, voiceProfile, voiceMessages, privatePattern } from "../shared/voice.mjs";
import { messageText, sameLiveThread } from "../shared/live-context.mjs";
import { softAvailabilityPing } from "../shared/situational-voice.mjs";
import {dialogueState} from '../shared/dialogue-learning.mjs';
import {conversationOpening,taskProgressQuestion} from '../shared/speech-acts.mjs';

export const dailyReplyLimit=(platform,channel={})=>channel.dailyLimit??(platform==='Telegram'?500:50);
export function dailyReplyUsage(state,policy,now=Date.now()){
  return Object.fromEntries(['Telegram','Gmail'].map(platform=>{
    const used=state.events.filter(e=>e.type==='automation'&&e.platform===platform&&Date.parse(e.at)<=now&&now-Date.parse(e.at)<86400000).length,limit=dailyReplyLimit(platform,policy[platform.toLowerCase()]);
    return [platform.toLowerCase(),{used,limit,remaining:Math.max(0,limit-used),limited:used>=limit}];
  }));
}
export const defaultPolicy = () => ({version:1,telegram:{enabled:false,mode:"selected",replyMode:"simple",dailyLimit:500,people:[],activatedAt:null},gmail:{enabled:false,replyMode:"simple",dailyLimit:50,recipients:[],activatedAt:null}});
export function normalizePolicy(input, previous = defaultPolicy(), state, now = new Date().toISOString()) {
  if (!input?.telegram || !input?.gmail || typeof input.telegram.enabled!=="boolean" || typeof input.gmail.enabled!=="boolean" || !["all","selected"].includes(input.telegram.mode) || !Array.isArray(input.telegram.people) || !Array.isArray(input.gmail.recipients)) throw Error("Invalid automation settings.");
  if(input.telegram.people.length>100 || input.gmail.recipients.length>100)throw Error("Use at most 100 people per channel.");
  const mode=channel=>{const value=input[channel].replyMode||previous[channel].replyMode||"simple";if(!["simple","conversational"].includes(value))throw Error("Choose a valid reply mode.");return value;};
  const limit=channel=>{const value=input[channel].dailyLimit??previous[channel].dailyLimit??(channel==='telegram'?500:50);if(!Number.isInteger(value)||value<1||value>5000)throw Error('Use a daily reply limit between 1 and 5000.');return value;};
  const activated=channel=>input[channel].enabled?(previous[channel].enabled&&mode(channel)===(previous[channel].replyMode||"simple")?previous[channel].activatedAt:now):null;
  const voiceId = id => {
    if(!id)return null;
    if(typeof id!=="string" || !state.contacts.some(c=>c.id===id && state.conversations.some(t=>t.contactId===id&&t.source==="import")))throw Error("Choose an imported contact for the reply voice.");
    return id;
  };
  const recipients=input.gmail.recipients.map(row=>{
    const email=String(row.email||"").trim().toLowerCase();
    if(email.length>254 || !/^[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i.test(email))throw Error("Enter a complete Gmail sender email address.");
    return {email,voiceContactId:voiceId(row.voiceContactId),addedAt:previous.gmail.recipients.find(r=>r.email===email)?.addedAt || now};
  });
  const people=input.telegram.people.map(row=>{
    const chatId=String(row.chatId||"").trim();
    if(!/^-?\d{1,20}$/.test(chatId))throw Error("Choose someone who has messaged your bot, or enter their numeric chat ID.");
    return {chatId,voiceContactId:voiceId(row.voiceContactId),addedAt:previous.telegram.people.find(r=>r.chatId===chatId)?.addedAt || now};
  });
  if(new Set(recipients.map(r=>r.email)).size!==recipients.length || new Set(people.map(r=>r.chatId)).size!==people.length)throw Error("This person is already in the list.");
  if(input.gmail.enabled&&!recipients.length)throw Error("Add at least one Gmail sender before enabling replies.");
  if(input.telegram.enabled&&input.telegram.mode==="selected"&&!people.length)throw Error("Add at least one Telegram person, or choose everyone who messages the bot.");
  return {version:1,
    telegram:{enabled:input.telegram.enabled,mode:input.telegram.mode,replyMode:mode("telegram"),dailyLimit:limit('telegram'),people,activatedAt:activated("telegram")},
    gmail:{enabled:input.gmail.enabled,replyMode:mode("gmail"),dailyLimit:limit('gmail'),recipients,activatedAt:activated("gmail")},updatedAt:now};
}

export function automaticIntent(text, platform) {
  let s=text.trim();
  if(s.length>800)return null;
  if(platform==="Gmail") s=s.replace(/^(?:hi|hello|hey|dear) [\p{L} .'-]{1,70},\s*\n+/iu,"").split(/\n\s*(?:--\s*\n|(?:regards|best regards|best|sincerely)[,\s]*\n)/i)[0].trim();
  if(/[?？]/.test(s))return null;
  if(conversationOpening(s)?.kind==='greeting')return "greeting";
  if(/^(?:thanks(?: for (?:the |your )?update)?|thank you|thx|ty)[.!\s🙌🙏]*$/iu.test(s))return "thanks";
  if(/^(?:got it|noted|ok|okay|oki|okie|ha|haan|yeah|yes|fyi[: ,]+[^?\n]{1,100}|(?:the )?(?:workshop|class|meeting) (?:has )?moved to [^?\n]{1,80}|just letting you know[^?\n]{1,100})[.!\s🙌🙏]*$/iu.test(s))return "acknowledgement";
  return null;
}
export function automationCandidate(state,c,policy,now=Date.now()) {
  const no=(reason,details={})=>({eligible:false,reason,...details});
  if(!state.settings.enabled || c.source!=="live" || c.status!=="pending" || c.deliveredAt)return no("Paused or already handled");
  const channel=c.platform==="Gmail"?policy.gmail:c.platform==="Telegram"?policy.telegram:null;
  if(!channel?.enabled)return no("Channel is paused");
  const recipient=c.platform==="Gmail"?c.external?.email?.toLowerCase():c.external?.chatId;
  const row=c.platform==="Gmail"?channel.recipients.find(r=>r.email===recipient):channel.people.find(r=>r.chatId===recipient);
  if(!row && !(c.platform==="Telegram"&&channel.mode==="all"))return no("Sender is outside your list");
  const activation=Math.max(Date.parse(channel.activatedAt),row?Date.parse(row.addedAt):0);
  const received=Date.parse(c.createdAt);
  if(!Number.isFinite(activation)||received<activation||received>now+60000||now-received>10*60000)return no("Historical or stale message");
  const text=messageText(c.messages.filter(m=>m.direction==="inbound").at(-1)?.text,c.platform);
  if(!text||text.length>3000)return no("Message needs personal review");
  const decision=evaluate(state,{...c,messages:[{direction:"inbound",text}]});
  if(decision.risk==="high"||privatePattern.test(text)||/\b(?:authentication code|auth code|security code|home address|phone number|medical advice|legal advice)\b/i.test(text))return no("Sensitive request needs review");
  if(decision.intent==="No reply needed")return no("No reply needed");
  const conversational=channel.replyMode==="conversational";
  const ownerDecision=/\b(?:confirm|available|availability|will you|promise|meet|meeting|send me|share your|send (?:the |your )?(?:assignment|files?|documents?)|call me|where are you|where r u|kaha|kahan|kidhar|kuthe|khaana|khana|khaya|eaten|had lunch|had dinner|kal mil|tomorrow at)\b|(?:उद्या|पाठव|भेट|जेव)/i.test(text);
  const neutralPing=conversational&&c.platform==='Telegram'&&softAvailabilityPing(text);
  const reference=conversational&&dialogueState(state,c).reference;
  if(taskProgressQuestion(text)?.specified||(ownerDecision&&!neutralPing&&!reference)||(!conversational&&decision.intent==="Request / commitment"))return no("A current fact or decision needs review");
  if(state.conversations.some(other=>other.id!==c.id&&sameLiveThread(c,other)&&Date.parse(other.createdAt)>received))return no("A newer message supersedes this one");
  const kind=automaticIntent(text,c.platform)||(conversational?"conversation":null);
  if(!kind)return no("Outside simple acknowledgements and greetings");
  const events=state.events.filter(e=>e.type==="automation"&&e.platform===c.platform&&Date.parse(e.at)<=now&&now-Date.parse(e.at)<24*3600000);
  const dailyLimit=dailyReplyLimit(c.platform,channel);
  if(events.length>=dailyLimit)return no("Daily reply limit reached",{used:events.length,limit:dailyLimit});
  const previous=events.filter(e=>e.recipient===recipient);
  if(previous.some(e=>now-Date.parse(e.at)<(conversational?(c.platform==="Gmail"?15000:8000):(c.platform==="Gmail"?300000:15000))))return no("Sender cooldown");
  if(!conversational&&c.platform==="Gmail"&&events.some(e=>e.threadId&&e.threadId===c.external?.threadId))return no("This email thread already received an automatic reply today");
  return {eligible:true,kind,recipient,voiceContactId:row?.voiceContactId || null,replyMode:channel.replyMode||"simple"};
}

export function automaticReply(state,c,candidate) {
  const copy=structuredClone(state),contact=copy.contacts.find(x=>x.id===c.contactId);
  if(candidate.voiceContactId&&contact)contact.voiceContactId=candidate.voiceContactId;
  const profile=voiceProfile(copy,c.contactId);
  const personal=personalizedShortReply(copy,c);
  const honorific=profile.relationship==="Professor"?voiceMessages(copy,{contactId:c.contactId}).map(m=>m.text).join(" ").match(/\b(mam|ma[’']am|sir)\b/i)?.[1]:null;
  let text;
  if(c.platform==="Gmail") {
    text=candidate.kind==="greeting"?`Hello${honorific?" "+honorific:""}.`:candidate.kind==="thanks"?"You're welcome.":"Noted, thank you.";
    if(honorific&&candidate.kind==="acknowledgement")text=`Noted, thank you ${honorific}.`;
    return `${text}\n\n—\nAutomatic reply from ${state.settings.ownerName}’s Ghost Mode`;
  }
  text=personal || (profile.relationship==="Professor"?(candidate.kind==="greeting"?`Hello${honorific?" "+honorific:""}.`:candidate.kind==="thanks"?"You're welcome.":`Noted${honorific?", "+honorific:""}.`):(candidate.kind==="greeting"?"Hi!":candidate.kind==="thanks"?"You're welcome.":"Noted."));
  return `${text}\n\n[Automatic reply · Ghost Mode]`;
}

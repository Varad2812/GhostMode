import { voiceMessages, isUsableStyleText,personalizedShortReply,writingEvidence } from './voice.mjs';
import {taskProgressQuestion,socialCheckIn,replyMatchesRegister} from './speech-acts.mjs';
import { messageText, liveHistory } from './live-context.mjs';
import {dialogueState,repeatsConversation,normalizedSpeech} from './dialogue-learning.mjs';

const clean = text => String(text || '').replace(/\s*<This message was edited>\s*/gi, '').trim();
const words = text => clean(text).toLowerCase().match(/[\p{L}’']+/gu) || [];
const task = /\b(?:assignment[s]?|project|homework|submission|report|journal|task|work|kaam)\b/i;
const unfinished = /\b(?:not|haven'?t|didn'?t|pending|incomplete|unfinished|nahi|nhi|baki|baaki|remaining)\b/i;
const recent = (text, history) => history.filter(m=>m.direction==='inbound').map(m=>m.text).slice(-4).join(' ')+' '+text;

export function softAvailabilityPing(text) {
  return /^(?:(?:hey|hi|bro|bhai|abe|arey?|tu)\s*[,!]?[\s]*)?(?:(?:abhi|abh|ab|tu)\s+)?(?:free|busy)\s*(?:hai|h|hai kya|ho|kya|he|haina)?[?!.\s]*$/i.test(clean(text))
    || /^(?:(?:hey|hi|bro|bhai)[, ]+)?(?:are you|you|u|r u)\s+(?:free|busy|available)(?:\s+(?:now|rn|right now))?[?!.\s]*$/i.test(clean(text));
}

export function friendSituation(text, history = []) {
  const s=clean(text),context=recent(s,history);
  const turns=history.at(-1)?.direction==='inbound'&&history.at(-1)?.text===text?history:[...history,{direction:'inbound',text}];
  const meaning=dialogueState({}, {source:'simulation',platform:'Telegram',messages:turns});
  if(softAvailabilityPing(s))return 'availability-ping';
  if(['social-ping','boredom','boredom-followup','closing'].includes(meaning.phase))return meaning.phase;
  if(taskProgressQuestion(s))return 'owner-progress';
  if(task.test(s)&&/\b(?:you|your|ur|tune|tu|tera|tere|teri|tum|tumne|tumhare)\b/i.test(s)&&/\b(?:done|finish(?:ed)?|complete[d]?|kar(?:diye|diya|di|liya)?|kr(?:diye|diya|di|liya)?|submitted|hogay[ae]|hua|huye|hue)\b/i.test(s))return 'owner-progress';
  if(/\b(?:kaisa|kaise|kesa|kese)\s+(?:hai|h|ho)|\bhow (?:are|r) (?:you|u)\b/i.test(s))return 'check-in';
  if(meaning.tone.signals.includes('lowMotivation')||/\b(?:nind aa|neend aa|so sleepy|too tired)\b/i.test(s))return 'procrastination';
  if(/\b(?:urgent|asap|jaldi|jldi|deadline|hurry|time nahi|time nhi|last minute)\b/i.test(s))return 'urgent';
  if(task.test(context)&&(/\b(?:bhot|bohot|bahut|too|so)\s+(?:zyada|jyada|much|many)|\b(?:total|first|1st|bas ek|sirf ek)\b/i.test(s)||/\b\d+\b.+\b\d+\b/.test(s)))return 'overwhelmed';
  if(task.test(s)&&unfinished.test(s))return 'unfinished-work';
  if(/\b(?:stuck|error|not working|doesn'?t work|samajh nahi|samaj nahi|smjh nhi)\b/i.test(s))return 'stuck';
  if(['frustration','stress','sadness','confusion'].includes(meaning.tone.primary))return meaning.tone.primary;
  return 'general';
}

// Only non-identifying speech acts may cross between chats. No free-form past
// reply, personal name, current status, insult, promise or numeric detail is used.
const acts={
  invite:/^(?:bol+(?:\s+(?:na|re|bhai|kya\s+hua))?|bata(?:\s+(?:na|re|bhai))?)[?!.\s]*$/i,
  concern:/^(?:kya\s+h[ou]a|kay\s+zala)[?!.\s]*$/i,
  which:/^(?:kaunsa|kaunsi|kaunse|konsa|konsi|konse)(?:\s+(?:assignment[s]?|project|report|wala|wali|vala))?[?!.\s]*$/i,
  progress:/^(?:kitna|kitne|kitni)\s+(?:baki|baaki|bacha|bachi|pending|remaining)(?:\s+(?:hai|h|he))?[?!.\s]*$/i,
  timing:/^kab[h]?(?:\s+(?:tak|tk|hai|h|last|deadline)){0,4}[?!.\s]*$/i,
  nudge:/^(?:krle|karle|kr le|kar le|dekhle|dekh le)(?:\s+(?:ab|abh|abhi|na|bhai|pehle|phele|ek baar|koini))?[?!.\s]*$/i,
  reciprocal:/^(?:tu|tum)\s+bata(?:\s+(?:na|re))?[?!.\s]*$/i,
  reassurance:/^(?:chal\s+)?(?:koini|koi nahi|koi nhi|no worries)[?!.\s]*$/i,
  distraction:/^(?:kuch\s+(?:toh\s+)?(?:dekhle|dekh le|krle|karle|kr|kar|sunle|sun le)|gaane?\s+(?:laga|sun)(?:\s+le)?|thoda\s+bahar\s+nikal(?:\s+le)?)[?!.\s]*$/i,
  chat:/^(?:aur\s+bata(?:\s+yaar)?|kuch\s+(?:toh\s+)?bol|aaj\s+(?:ka\s+)?din\s+kaisa\s+(?:gaya|tha|raha))[?!.\s]*$/i,
  close:/^(?:(?:chal|chalo|ok|okay|oki|ha|haan|thik|thike|theek)\s*[,!.]?\s*)?(?:bye+|byee+|see you|take care|talk later)(?:\s+(?:bhai|bro|yaar|re))?[!.\s]*$/i,
  night:/^(?:(?:ok|okay|oki|ha|haan)\s*[,!.]?\s*)?(?:gn|good\s*night|gud\s*night|gunnite)(?:\s+(?:bhai|bro|yaar))?[!.\s]*$/i,
};
const cache=new WeakMap();
function corpus(state,contactId,relationship){
  let entries=cache.get(state);if(!entries){entries=new Map();cache.set(state,entries);}
  const original=state.contacts.find(c=>c.id===contactId),id=original?.voiceContactId||contactId;
  const evidence=writingEvidence(state,id,relationship),scope=evidence.scope,key=`${scope}:${scope==='contact'?id:relationship}`;
  if(entries.has(key))return entries.get(key);
  const rows=evidence.messages;
  const counts=new Map(),expressions=Object.fromEntries(Object.keys(acts).map(a=>[a,new Map()]));
  for(const m of rows){
    const text=clean(m.text);for(const w of words(text))counts.set(w,(counts.get(w)||0)+1);
    for(const [act,re]of Object.entries(acts))if(text.length<=70&&re.test(text)){
      const normalized=text.toLowerCase().replace(/[?!.\s]+$/g,''),old=expressions[act].get(normalized)||{text,uses:0};old.uses++;expressions[act].set(normalized,old);
    }
  }
  const situations={},bySituation={};
  for(const c of state.conversations.filter(c=>c.source==='import'&&c.evidenceRole!=='reference'&&(scope==='contact'?c.contactId===id:scope==='general'||state.contacts.find(x=>x.id===c.contactId)?.relationship===relationship))){
    let incoming=[],wasOutgoing=false;
    for(const m of c.messages){
      if(m.direction==='inbound'){if(wasOutgoing)incoming=[];incoming.push(m);incoming=incoming.slice(-4);wasOutgoing=false;continue;}
      wasOutgoing=true;
      if(m.authorship==='twin'||!isUsableStyleText(m.text)||!incoming.length||Date.parse(m.at)-Date.parse(incoming.at(-1).at)>6*3600000)continue;
      const kind=friendSituation(incoming.map(m=>m.text).join(' '));
      situations[kind]=(situations[kind]||0)+1;
      const text=clean(m.text),normalized=text.toLowerCase().replace(/[?!.\s]+$/g,'');
      for(const [act,re]of Object.entries(acts))if(text.length<=70&&re.test(text)){
        bySituation[kind]??={};bySituation[kind][act]??=new Map();
        bySituation[kind][act].set(normalized,(bySituation[kind][act].get(normalized)||0)+1);
      }
    }
  }
  const pick=(choices,fallback)=>{
    const ranked=choices.map((word,index)=>({word,count:counts.get(word)||0,index})).sort((a,b)=>b.count-a.count||a.index-b.index);
    return ranked[0]?.count?ranked[0].word:fallback;
  };
  const result={scope,samples:rows.length,situations,bySituation,expressions,spelling:{do:pick(['krle','karle'],'karle'),now:pick(['abhi','abh','ab'],'abhi'),which:pick(['konsa','kaunsa','konsi','kaunsi'],'kaunsa'),until:pick(['tak','tk'],'tak'),not:pick(['nhi','nahi'],'nahi')}};
  entries.set(key,result);return result;
}

export function situationalStyle(state,conversation,profile){
  const text=messageText(conversation.messages.filter(m=>m.direction==='inbound').at(-1)?.text,conversation.platform);
  const history=conversation.source==='live'?liveHistory(state,conversation,8):conversation.messages;
  const learned=corpus(state,conversation.contactId,profile.relationship),kind=friendSituation(text,history);
  const phrases=Object.entries(learned.expressions).flatMap(([act,items])=>[...items.entries()].map(([key,p])=>({...p,act,situationUses:learned.bySituation[kind]?.[act]?.get(key)||0}))).sort((a,b)=>(b.uses+4*b.situationUses)-(a.uses+4*a.situationUses)).slice(0,12);
  return {kind,scope:learned.scope,samples:learned.samples,situationSamples:learned.situations[kind]||0,spelling:learned.spelling,phrases,note:'Observed phrasing only; past mood, availability and actions are not current owner facts'};
}

// Resolve an elliptical question against our own last speech act. This is
// conversation context, not a retrieved memory or a factual claim about Varad.
export function referenceContinuation(state,conversation,profile){
  const dialogue=dialogueState(state,conversation),reference=dialogue.reference;
  if(!reference)return null;
  const roman=conversation.platform!=='Gmail'&&(dialogue.romanSpeech||/\b(?:dekhle|dekh le|gaane|laga le|ghoom|bahar|nikal|baki|baaki|konsa|aaj)\b/.test(normalizedSpeech(reference.focus.text)));
  const {focus,word,preference}=reference,prior=normalizedSpeech(focus.text);
  let text;
  if(reference.kind==='preference'){
    const choices={standup:['Haan, stand-up ka koi short clip dekhle','Yes, try a short stand-up clip.'],comedy:['Stand-up ka koi short clip dekhle','Try a short stand-up clip.'],funny:['Koi funny short clip dekhle','Try a funny short clip.'],gaming:['Apne favourite game ka gameplay dekhle','Try a gameplay clip of a game you like.'],movie:['Comedy ya thriller, kis type ki movie?','Comedy or thriller — what kind of movie?'],series:['Comedy ya thriller, kis type ki series?','Comedy or thriller — what kind of series?'],thriller:['Movie chahiye ya series?','Would you prefer a movie or a series?'],music:['Apni favourite playlist laga le','Put on a playlist you like.'],animal:['Koi funny animal clip dekhle','Try a funny animal clip.'],animals:['Koi funny animal clip dekhle','Try a funny animal clip.']};
    const choice=choices[preference]||choices.comedy;text=choice[roman?0:1];
  }else if(/^(?:kyu|kyun|why)$/.test(word)&&['watch','music','walk'].includes(focus.kind))text=roman?'Bas timepass ke liye':'Just as something to pass the time.';
  else if(focus.kind==='watch'){
    if(/^(?:kaha|kahan|where|kaise|how)$/.test(word))text=roman?'Koi short comedy clip search kar le':'Try searching for a short comedy clip.';
    else if(/^(?:kab|when)$/.test(word))text=roman?'Jab mann ho':'Whenever you feel like it.';
    else if(/\b(?:funny|comedy|gaming|movie|series|clip|video)\b/.test(prior))text=roman?'Comedy ya gaming videos, kya pasand hai?':'Comedy or gaming videos — which do you like?';
    else text=roman?'Koi funny video ya short comedy clip dekhle':'Try a funny video or a short comedy clip.';
  }else if(focus.kind==='music')text=roman?'Apni favourite playlist laga le':'Put on a playlist you like.';
  else if(focus.kind==='walk')text=roman?'Aaspaas thoda ghoom le':'Try a short walk nearby.';
  else if(focus.kind==='task')text=roman?'Jo assignment ya kaam baki hai, uska kitna part reh gaya?':'How much of the unfinished task is left?';
  else if(focus.kind==='day')text=roman?'Aaj ka din kaisa gaya, wahi pucha':'How did your day go? That is what the question meant.';
  if(!text)return null;
  if(repeatsConversation(text,state,conversation)){
    if(focus.kind==='watch')text=roman?'Funny clips, gameplay ya movie, kis type ka video?':'Funny clips, gameplay or a movie — which kind of video?';
    else if(focus.kind==='music')text=roman?'Kis type ke gaane pasand hai?':'What kind of music do you like?';
  }
  return {text,basis:{kind:reference.kind,scope:'conversation',focus:focus.kind,topic:focus.topic,samples:0,note:'Clarifies the previous reply; no imported private facts'},dialogue};
}

export function situationalReply(state,conversation,profile,variant=0){
  const continuation=referenceContinuation(state,conversation,profile);if(continuation)return continuation;
  const dialogue=dialogueState(state,conversation);
  if(/^(?:(?:hello|hi|hey)(?:\s+[a-z][a-z'-]{0,30})?[\s,!.-]*)?long time(?:\s+no\s+see)?[!.?\s]*$/i.test(dialogue.latest.trim())){
    return {text:profile.relationship==='Professor'?'Hello! How have you been?':'Hey! How have you been?',basis:{kind:'reconnection',scope:profile.scope,samples:profile.samples,note:'Acknowledges reconnecting without inventing a personal update or promise'}};
  }
  const progress=taskProgressQuestion(dialogue.latest);
  if(progress?.specified)return null;
  if(progress&&!progress.specified){
    const basis=situationalStyle(state,conversation,profile),roman=conversation.platform!=='Gmail'&&profile.register.includes('Roman');
    return {text:roman?`${basis.spelling.which} ${progress.task}?`:profile.relationship==='Professor'?`Which ${progress.task} are you referring to?`:`Which ${progress.task}?`,basis:{...basis,kind:'owner-progress',primarySource:profile.primarySource,whatsappSamples:profile.whatsappSamples}};
  }
  const checkIn=socialCheckIn(dialogue.latest);
  if(profile.relationship==='Family'&&checkIn){
    const roman=conversation.platform!=='Gmail'&&checkIn.roman;
    return {text:roman?(checkIn.greeting?'Hi! Aap batao?':'Aap batao?'):(checkIn.greeting?'Hi! What’s new with you?':'What’s new with you?'),basis:{kind:'check-in',scope:profile.scope,samples:profile.samples,note:'A family check-in without inventing a current mood or changing the relationship'}};
  }
  if(dialogue.closing){
    const formal=conversation.platform==='Gmail'||['Professor','Work'].includes(profile.relationship);
    let text=dialogue.closing.kind==='night'?'Good night':formal?'Goodbye.':dialogue.romanSpeech?'Chal, bye':'Okay, bye';
    if(!formal&&['Friend','Family'].includes(profile.relationship)&&profile.samples>=10){
      const learned=corpus(state,conversation.contactId,profile.relationship),act=dialogue.closing.kind==='night'?'night':'close';
      text=[...learned.expressions[act].values()].filter(p=>replyMatchesRegister(p.text,dialogue.latest,profile.relationship)).sort((a,b)=>b.uses-a.uses)[0]?.text||text;
    }
    return {text,basis:{kind:'closing',scope:profile.scope,samples:profile.samples,note:'Acknowledges the sign-off without reopening the topic'}};
  }
  if(dialogue.opening){
    const formal=['Professor','Work'].includes(profile.relationship)||(conversation.platform==='Gmail'&&!dialogue.romanSpeech&&!['Friend','Family'].includes(profile.relationship));
    const roman=dialogue.romanSpeech||profile.register.includes('Roman');
    const attention=dialogue.phase==='attention-opening';
    let text=formal?(attention?'Yes, please go ahead.':'Hello.'):attention?(roman?'Bol':'Go ahead.'):personalizedShortReply(state,conversation,variant)||(roman?'Bol':'Hi!');
    if(!formal&&roman&&profile.samples>=10){
      const learned=corpus(state,conversation.contactId,profile.relationship);
      text=[...learned.expressions.invite.values()].filter(p=>replyMatchesRegister(p.text,dialogue.latest,profile.relationship)).sort((a,b)=>b.uses-a.uses)[0]?.text||text;
    }
    if(attention&&!formal&&roman&&['Friend','Family'].includes(profile.relationship)&&profile.samples>=10){
      const learned=corpus(state,conversation.contactId,profile.relationship);
      const invitations=[...learned.expressions.invite.values()].sort((a,b)=>b.uses-a.uses);
      text=invitations[0]?.text||text;
    }
    return {text,basis:{kind:dialogue.phase,scope:profile.scope,samples:profile.samples,note:'Acknowledges the opening without inventing a situation or owner status'}};
  }
  // Language is observable even when the relationship is still uncertain.
  // Neutral suggestions do not require guessing that a stranger is a friend.
  if(conversation.platform!=='Gmail'&&profile.relationship==='Unknown'&&dialogue.phase==='social-ping')return {text:dialogue.romanSpeech?'Bol, kya hua?':'Hey, what’s up?',basis:{kind:'social-ping',scope:'conversation',samples:0}};
  if(conversation.platform!=='Gmail'&&['Unknown','Family'].includes(profile.relationship)&&dialogue.phase==='boredom')return {text:dialogue.romanSpeech?'Kuch dekhle':'Try a funny video or some music.',basis:{kind:'boredom',scope:'conversation',samples:0}};
  if(profile.relationship!=='Friend'||(conversation.platform==='Gmail'&&!dialogue.romanSpeech)||!profile.register.includes('Roman')||profile.samples<10)return null;
  const basis=situationalStyle(state,conversation,profile),learned=corpus(state,conversation.contactId,profile.relationship);
  const previous=(conversation.source==='live'?liveHistory(state,conversation,8):conversation.messages).filter(m=>m.direction==='outbound').slice(-2).map(m=>messageText(m.text,conversation.platform).toLowerCase());
  const phrase=(act,fallback,filter=()=>true)=>{
    const contextual=learned.bySituation[basis.kind]?.[act];
    const score=p=>p.uses+4*(contextual?.get(p.text.toLowerCase().replace(/[?!.\s]+$/g,''))||0);
    const candidates=[...learned.expressions[act].values()].filter(filter).sort((a,b)=>score(b)-score(a));
    const varied=candidates.filter(p=>!previous.includes(p.text.toLowerCase()));
    const pick=(varied.length?varied:candidates).slice(0,3);
    return pick.length?pick[Math.abs(variant)%pick.length].text.replace(/[?!.\s]+$/g,''):fallback;
  };
  const {now,which}=basis.spelling;
  let text;
  switch(basis.kind){
    case 'availability-ping':text=phrase('invite','Bol');break;
    case 'social-ping':text=phrase('invite','Bol')+', kya hua?';break;
    case 'boredom':{
      text=phrase('distraction','Kuch dekhle');
      if(repeatsConversation(text,state,conversation))text='Koi funny video ya short comedy clip dekhle';
      break;
    }
    case 'boredom-followup':{
      const choices=[phrase('chat','Aaj ka din kaisa gaya')+'?', 'Gaane laga le', 'Thoda bahar nikal le', 'Kuch random baat kar'];
      text=choices.find(candidate=>!repeatsConversation(candidate,state,conversation))||'Kis cheez ka mann hai?';break;
    }
    case 'frustration':case 'stress':case 'sadness':{
      const incoming=conversation.messages.filter(m=>m.direction==='inbound').at(-1)?.text||'';
      text=task.test(incoming)?phrase('progress','Kitna baki hai')+'?':phrase('concern','Kya hua')+'?';break;
    }
    case 'confusion':text='Kis baat ko leke?';break;
    case 'owner-progress':text=phrase('which',which);if(!/assignment|project|report/i.test(text))text+=' assignment?';break;
    case 'check-in':text=phrase('reciprocal','Tu bata')+'?';break;
    case 'procrastination':text=phrase('nudge',basis.spelling.do,p=>/^(?:krle|karle|kr le|kar le)\b/i.test(p.text));if(!/\b(?:ab|abh|abhi)\b/i.test(text))text+=' '+now;break;
    case 'urgent':{
      const incoming=conversation.messages.filter(m=>m.direction==='inbound').at(-1)?.text||'';
      if(!task.test(incoming))text=phrase('invite','Bol');
      else if(/\b(?:aaj|today|tonight|kal|tomorrow|minutes?|mins?|hours?|hrs?)\b|\d/.test(incoming.toLowerCase()))text=phrase('progress','Kitna baki hai')+'?';
      else text=phrase('timing',`Kab ${basis.spelling.until} hai`)+'?';
      break;
    }
    case 'overwhelmed':text=`${which[0].toUpperCase()+which.slice(1)} pehle karega?`;break;
    case 'unfinished-work':text=phrase('progress','Kitna baki hai')+'?';break;
    case 'stuck':text='Kaha pe atak raha hai?';break;
    default:return null;
  }
  if(repeatsConversation(text,state,conversation))text=conversationRepair(state,conversation,profile)?.text||'Aur kya hua?';
  return {text,basis};
}

export function conversationRepair(state,conversation,profile){
  const continuation=referenceContinuation(state,conversation,profile);if(continuation)return continuation;
  if(!['Friend','Family'].includes(profile.relationship)||profile.samples<10||conversation.platform==='Gmail')return null;
  const dialogue=dialogueState(state,conversation);if(dialogue.currentFact)return null;
  const roman=profile.register.includes('Roman');
  const candidates=dialogue.phase.startsWith('boredom')?(roman?['Aaj ka din kaisa gaya?','Gaane laga le','Kuch random baat kar']:['How did your day go?','Put some music on?','What have you been into lately?']):dialogue.topic==='work or study'?(roman?['Konsa part reh gaya?','Kaha pe dikkat aa rahi hai?','Ab kya karega?']:['Which part is left?','Where are you getting stuck?','What is your next step?']):dialogue.tone.signals.some(x=>['frustration','stress','sadness'].includes(x))?(roman?['Kya hua?','Kis baat ko leke?','Kya dikkat aa rahi hai?']:['What happened?','What is bothering you?','What has been difficult?']):(roman?['Aur bata, aaj kya hua?','Kuch interesting hua aaj?','Kis baat ki?']:['How did your day go?','Anything interesting happen today?','What do you mean?']);
  return {text:candidates.find(text=>!repeatsConversation(text,state,conversation))||candidates.at(-1),basis:situationalStyle(state,conversation,profile),dialogue};
}

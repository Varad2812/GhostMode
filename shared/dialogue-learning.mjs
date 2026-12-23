import {isUsableStyleText,voiceMessages,utteranceKind} from './voice.mjs';
import {messageText,liveHistory,activeConversationTurns} from './live-context.mjs';
import {conversationOpening,conversationClosing,viewingPreference,taskProgressQuestion} from './speech-acts.mjs';
import {trainingSignature} from './relationship-learning.mjs';

export const ANALYSIS_VERSION=1;
export function normalizedSpeech(text){
  return String(text||'').toLowerCase().replace(/<this message was edited>/g,'').replace(/\b(?:nhi|nai|nahin)\b/g,'nahi').replace(/\b(?:yar|yr)\b/g,'yaar').replace(/\b(?:rha|rhaa)\b/g,'raha').replace(/\b(?:rhi)\b/g,'rahi').replace(/\b(?:prblm|prblem|problm)\b/g,'problem').replace(/\b(?:vohi|wohi|vahi)\b/g,'wahi').replace(/\s+/g,' ').trim();
}
const clues={
  boredom:/\b(?:bor(?:e|ed|ing)|nothing to do|time ?pass|pak gaya|kantala|kantal)\b|कंटाळ/i,
  lowMotivation:/\b(?:lazy|aalas|alas|aals|mann? nahi|mood nahi|procrastinat\w*)\b/i,
  frustration:/\b(?:frustrat\w*|annoy\w*|irritat\w*|pissed|gussa|chidh|pareshan|bekar|bakwas|wahi.{0,20}(?:problem|dikkat))\b/i,
  stress:/\b(?:stress\w*|tension|worried|worry|scared|anxious|ghabra|dar lag|pressure)\b/i,
  sadness:/\b(?:sad|upset|bad day|dukhi|akela|lonely|rona|ro raha)\b|😔|😞/i,
  positive:/\b(?:happy|great|nice|awesome|excited|good news|well done|congrat\w*|badhiya|mast|khush|sahi hai|badhai)\b|😀|😄|😊|🥳|🎉|🙌/i,
  gratitude:/\b(?:thanks?|thank you|thx|dhanyavad|shukriya|appreciate)\b|🙏/i,
  playful:/\b(?:lol|lmao|haha\w*|hehe\w*)\b|😂|🤣|🤡/i,
  confusion:/\b(?:confus\w*|samajh? nahi|smjh nahi|kya matlab|what do you mean|pata nahi|idk)\b/i,
  urgency:/\b(?:urgent|asap|jaldi|jldi|hurry|deadline|last minute|time nahi)\b/i,
};
const labels={boredom:'Bored',lowMotivation:'Low motivation',frustration:'Frustrated',stress:'Under pressure',sadness:'Upset',positive:'Positive',gratitude:'Appreciative',playful:'Playful',confusion:'Uncertain',urgency:'Time-sensitive',neutral:'Neutral'};
function present(pattern,text){
  const match=pattern.exec(text);if(!match)return false;
  const before=text.slice(Math.max(0,match.index-25),match.index),after=text.slice(match.index+match[0].length,match.index+match[0].length+18);
  const nothingBefore=/\bkuch nahi\s*$/.test(before);
  return (nothingBefore||!/\b(?:not|never|no|nahi)\s+(?:really\s+|bilkul\s+)?$/.test(before))&&!/^\s+(?:nahi|bilkul nahi)\b/.test(after);
}
export function textTone(text){
  const normalized=normalizedSpeech(text),signals=Object.entries(clues).filter(([,pattern])=>present(pattern,normalized)).map(([key])=>key);
  const negative=signals.some(x=>['boredom','lowMotivation','frustration','stress','sadness'].includes(x))||/\bnot (?:happy|good|great|okay)\b/.test(normalized);
  const positive=signals.some(x=>['positive','gratitude','playful'].includes(x))||/\bnot bad\b/.test(normalized);
  const primary=['frustration','sadness','stress','boredom','lowMotivation','confusion','gratitude','positive','playful','urgency'].find(x=>signals.includes(x))||'neutral';
  const letters=String(text||'').match(/[a-z]/gi)||[],capitals=String(text||'').match(/[A-Z]/g)||[];
  return {sentiment:positive&&negative?'mixed':negative?'negative':positive?'positive':'neutral',primary,label:labels[primary],signals,urgent:signals.includes('urgency'),intensity:/\b(?:very|really|extremely|bhot|bohot|bahut|bilkul|too)\b|[!?]{2,}/i.test(normalized)||(letters.length>8&&capitals.length/letters.length>.7)?'emphatic':'ordinary',method:'Observed language cues; not a diagnosis or verified emotional state'};
}
export function currentFactRequest(text){
  const s=normalizedSpeech(text),senderStatement=/\b(?:i have|i had|i ate|i am|i'm|maine|main|mera|meri|mere)\b/.test(s);
  if(taskProgressQuestion(s)?.specified)return 'progress';
  if(!senderStatement&&(/\b(?:have you eaten|did you eat|had (?:your )?(?:lunch|dinner)\??|(?:khana|khaana|jevan) khaya|jevlas)\b|^khaya[?!.\s]*$|जेवलास|जेवलीस/.test(s)))return 'meal';
  if(!/\b(?:getting stuck|error|code|problem|step)\b/.test(s)&&/\b(?:where (?:are|r) (?:you|u)|your current location)\b|^(?:(?:bhai|bro)\s+)?(?:tu\s+)?(?:kaha|kahan|kidhar|kuthe)(?:\s+(?:pe|par))?(?:\s+(?:hai|ho|h|ahes|tu|abhi|now))*[?!.\s]*$|कुठे आहेस/.test(s))return 'location';
  if(/\b(?:confirm|availability|available|can you meet|could you meet|kal mil|tomorrow at|will you attend)\b/.test(s))return 'decision';
  return null;
}
export function conversationTurns(state,c,limit=10){
  const lastIncoming=c.messages.filter(m=>m.direction==='inbound').at(-1),cutoff=Date.parse(lastIncoming?.at);
  return activeConversationTurns(c.source==='live'?liveHistory(state,c,limit):c.messages.slice(-limit),c.platform).filter(m=>m.direction==='inbound'||!Number.isFinite(cutoff)||!Number.isFinite(Date.parse(m.at))||Date.parse(m.at)<cutoff).map(m=>({...m,text:messageText(m.text,c.platform)}));
}
export function hasRomanSpeech(text){return (normalizedSpeech(text).match(/\b(?:kya|kaunsa|konsa|konsi|kaise|kyu|kyun|bhai|yaar|raha|rahi|hai|hau|ho|hu|bhot|bohot|bahut|nahi|kuch|dekhle|gaane|abhi|mujhe|tujhe|bol)\b/g)||[]).length>=2;}
export function replyFocus(reply){
  const s=normalizedSpeech(reply);
  if(/\b(?:dekhle|dekh le|watch|video|videos|movie|series|clip|clips|comedy|gaming|thriller)\b/.test(s))return {kind:'watch',topic:'watching something',text:reply};
  if(/\b(?:gaane?|music|song|songs|playlist)\b/.test(s))return {kind:'music',topic:'listening to music',text:reply};
  if(/\b(?:bahar|walk|ghoom|ghum|nikal)\b/.test(s))return {kind:'walk',topic:'going for a walk',text:reply};
  if(/\b(?:baki|baaki|pending|which part|konsa part|kitna|assignment|project)\b/.test(s))return {kind:'task',topic:'the unfinished task',text:reply};
  if(/\b(?:aaj ka din|how did your day|aaj kya hua)\b/.test(s))return {kind:'day',topic:'how the day went',text:reply};
  return null;
}
function followUp(text,focus){
  if(!focus)return null;
  const s=normalizedSpeech(text).replace(/\b(?:bhai|bro|yaar|please)\b/g,'').replace(/[?!.,]/g,'').replace(/\s+/g,' ').trim();
  // An explicit noun belongs to its own subject, not whichever suggestion
  // happened to be last. Bare "kya" is elliptical; "which assignment" is not.
  if(/\b(?:video|movie|series|clip)\b/.test(s)&&focus.kind!=='watch')return null;
  if(/\b(?:gaana|song)\b/.test(s)&&focus.kind!=='music')return null;
  if(/\b(?:part|assignment|project)\b/.test(s)&&focus.kind!=='task')return null;
  const question=s.match(/^(kya|what|which|konsa|kaunsa|konsi|kaunsi|konse|kaunse|kon sa|kyu|kyun|why|kaise|how|kaha|kahan|where|kab|when|matlab|wym)(?:\s+(?:video|movie|series|clip|gaana|song|part|assignment|project|wala|wali|exactly|dekhna|dekhu)){0,2}$/);
  if(question)return {kind:'clarification',word:question[1],focus,meaning:`Clarify the previous reply about ${focus.topic}. Do not introduce a new topic.`};
  const preference=focus.kind==='watch'&&viewingPreference(text);
  if(preference)return {kind:'preference',preference,focus,meaning:`Continue the watching suggestion using the sender's ${preference} preference.`};
  return null;
}
export function dialogueState(state,c){
  const turns=conversationTurns(state,c),incoming=turns.filter(m=>m.direction==='inbound'),latest=incoming.at(-1)?.text||'',s=normalizedSpeech(latest),tone=textTone(latest);
  const previous=incoming.slice(0,-1).slice(-3),priorBored=previous.some(m=>textTone(m.text).signals.includes('boredom'));
  const rejection=/\b(?:kuch nahi|nothing|wahi|same|problem|dikkat|no idea|nahi|nope|nahi chahiye|dont|don't)\b/i.test(s);
  const task=/\b(?:assignment[s]?|project|work|task|report|submission|kaam)\b/;
  const previousReply=turns.filter(m=>m.direction==='outbound').at(-1)?.text||'';
  const reset=/\b(?:(?:vo|woh|ye|yeh)\s+(?:chhod|chod|chord)|leave it|anyways?|new topic|forget that)\b/.test(s);
  const opening=conversationOpening(latest),closing=conversationClosing(latest),reference=reset||opening||closing?null:followUp(latest,replyFocus(previousReply));
  let phase='continuing';
  if(closing)phase='closing';
  else if(opening)phase=opening.kind;
  else if(reference)phase=reference.kind;
  else if(priorBored&&rejection&&!task.test(s)&&!reset){phase='boredom-followup';if(tone.primary==='neutral'||tone.primary==='frustration'){tone.primary='boredom';tone.label=labels.boredom;tone.sentiment='negative';if(!tone.signals.includes('boredom'))tone.signals.push('boredom');}}
  else if(tone.signals.includes('boredom'))phase='boredom';
  else if(/\b(?:what (?:are|r) (?:you|u) (?:doing|upto)|what are you up to|wyd|kya (?:kar|kr) raha|kay kartoy|kay kartos)\b/.test(s))phase='social-ping';
  const topic=reference?reference.focus.topic:task.test(s)?'work or study':phase.startsWith('boredom')||phase==='social-ping'?'casual conversation':task.test(previous.map(m=>normalizedSpeech(m.text)).join(' '))&&/\b(?:baki|baaki|pending|remaining|zyada|jyada|total|done|hua|first|1st)\b/.test(s)?'work or study':'current conversation';
  return {latest,tone,phase,topic:closing?'ending the conversation':topic,reference,opening,closing,currentFact:reference?null:currentFactRequest(latest),romanSpeech:!!opening?.roman||!!closing?.roman||hasRomanSpeech([latest,...previous.map(m=>m.text)].join(' ')),priorHumanTurns:previous.length,previousReply,instruction:closing?'The sender is ending or postponing this conversation. Acknowledge the sign-off briefly; do not ask another question or reopen the earlier topic.':opening?'This is a fresh opening. Acknowledge it or invite the sender to speak; do not invent a situation or continue an older topic.':reference?reference.meaning:phase==='boredom-followup'?'The sender has already said nothing is happening. Move the conversation forward; do not ask what they are doing again.':'Respond to the latest human turn. Earlier twin replies are context, not owner facts or voice training.'};
}
function canonicalQuestion(text){return normalizedSpeech(text).replace(/\b(?:bhai|bro|yaar|please|hey|hi|bhava)\b/g,'').replace(/[^\p{L}\p{N} ]/gu,'').replace(/\s+/g,' ').trim();}
export function repeatsConversation(reply,state,c){
  const key=canonicalQuestion(reply);
  const turns=conversationTurns(state,c),older=turns.slice(0,-1);
  const previousReplies=older.filter(m=>m.direction==='outbound').slice(-3);
  const reusableExpression=['greeting','thanks','farewell','acknowledgement'].includes(utteranceKind(reply));
  if(!reusableExpression&&previousReplies.some(m=>canonicalQuestion(m.text)===key))return true;
  if(key.split(' ').length<3)return false;
  const latest=normalizedSpeech(turns.at(-1)?.text||'');
  const answered=/\b(?:kuch nahi|nothing|wahi|same|bore|bored|already|bola|bataya)\b/.test(latest);
  if(answered&&dialogueState(state,c).phase.startsWith('boredom')&&/\b(?:what (?:are |r )?(?:you|u) (?:doing|up to)|kya (?:kar|kr) raha)\b/.test(key))return true;
  return answered&&older.filter(m=>m.direction==='inbound').some(m=>canonicalQuestion(m.text)===key);
}

const markers=['tu','tum','aap','bhai','bro','yaar','bhava','sir','mam','nhi','nahi','krle','karle','abhi','abh','konsa','kaunsa','please','thank you'];
function bucket(){return {samples:0,words:[],questions:0,emoji:0,markers:{}};}
function observe(row,text){row.samples++;row.words.push(text.trim().split(/\s+/).length);if(/[?？]/.test(text))row.questions++;if(/\p{Extended_Pictographic}/u.test(text))row.emoji++;const s=text.toLowerCase();for(const marker of markers)if(new RegExp(`\\b${marker}\\b`,'i').test(s))row.markers[marker]=(row.markers[marker]||0)+1;}
function summary(row){const sorted=[...row.words].sort((a,b)=>a-b);return {samples:row.samples,medianWords:sorted[Math.floor(sorted.length/2)]||0,questionRate:row.samples?Math.round(100*row.questions/row.samples):0,emojiRate:row.samples?Math.round(100*row.emoji/row.samples):0,markers:Object.entries(row.markers).sort((a,b)=>b[1]-a[1]).slice(0,8).map(([text,uses])=>({text,uses}))};}
let cachedKey='',cached;
export function learningAnalysis(state){
  const signature=ANALYSIS_VERSION+':'+trainingSignature(state);if(signature===cachedKey&&cached)return cached;
  const chats=[],buckets={},seen=new Set();let analyzedMessages=0,pairedReplies=0;
  for(const c of state.conversations.filter(c=>c.source==='import')){
    const contact=state.contacts.find(p=>p.id===c.contactId);if(!contact)continue;
    const reference=c.evidenceRole==='reference',sentiments={positive:0,negative:0,mixed:0,neutral:0},tones={},owner=bucket();let incoming=[],outgoing=false,usable=0;
    for(const m of c.messages){
      if(!isUsableStyleText(m.text))continue;usable++;analyzedMessages++;
      const tone=textTone(m.text);sentiments[tone.sentiment]++;for(const signal of tone.signals)tones[signal]=(tones[signal]||0)+1;
      if(m.direction==='inbound'){if(outgoing)incoming=[];incoming.push(m);incoming=incoming.slice(-3);outgoing=false;continue;}
      outgoing=true;if(m.authorship==='twin')continue;observe(owner,m.text);
      const fingerprint=`${c.contactId}|${m.at}|${m.text}`;if(reference||seen.has(fingerprint))continue;seen.add(fingerprint);
      const latest=incoming.at(-1);if(!latest||Date.parse(m.at)-Date.parse(latest.at)>6*3600000)continue;
      const inputTone=textTone(incoming.map(x=>x.text).join(' ')),role=contact.relationship;
      buckets[role]??={};buckets[role].general??=bucket();buckets[role][inputTone.primary]??=bucket();
      observe(buckets[role].general,m.text);if(inputTone.primary!=='general')observe(buckets[role][inputTone.primary],m.text);pairedReplies++;
    }
    chats.push({conversationId:c.id,contactId:contact.id,name:contact.name,relationship:contact.relationship,source:reference?'Formal reference':'Your own conversation',reference,messages:c.messages.length,analyzedMessages:usable,writing:summary(owner),sentiments,tones:Object.entries(tones).sort((a,b)=>b[1]-a[1]).map(([kind,count])=>({kind,label:labels[kind],count}))});
  }
  const roles=Object.fromEntries(Object.entries(buckets).map(([role,groups])=>[role,Object.fromEntries(Object.entries(groups).map(([kind,row])=>[kind,summary(row)]))]));
  cachedKey=signature;cached={version:ANALYSIS_VERSION,signature,personalChats:chats.filter(c=>!c.reference).length,referenceChats:chats.filter(c=>c.reference).length,analyzedMessages,ownerSamples:voiceMessages(state).length,pairedReplies,chats,roles,method:'Local language-cue sentiment analysis and measured response style. Labels describe text, not verified feelings; no model fine-tuning or measured accuracy claim.'};return cached;
}
export function emotionalResponseStyle(state,c,profile){
  const dialogue=dialogueState(state,c),analysis=learningAnalysis(state),groups=analysis.roles[profile.relationship]||{},specific=groups[dialogue.tone.primary];
  const writing=specific?.samples>=5?specific:groups.general||{samples:0,medianWords:0,questionRate:0,emojiRate:0,markers:[]};
  return {relationship:profile.relationship,observedFor:dialogue.tone.label,toneSpecific:!!specific&&specific.samples>=5,...writing,note:'Only writing measurements and non-identifying markers transfer between people'};
}

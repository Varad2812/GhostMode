// Only complete, short openings match. A greeting followed by a real request
// must still reach intent and risk handling as the complete message.
export function conversationOpening(text){
  const s=String(text||'').toLowerCase().trim().replace(/[?!.,]+/g,' ').replace(/\s+/g,' ').trim();
  if(/^(?:(?:hi+|hey+|hello|yo|bhai|bro|oye|arey?)\s+)?(?:(?:zara\s+)?(?:sun+|sunna|suno|suniye)(?:\s+na)?|ek baat(?:\s+sun+)?|listen(?:\s+up)?|are you there|you there)(?:\s+please)?$/.test(s))return {kind:'attention-opening',roman:/\b(?:sun+|sunna|suno|suniye|ek baat|bhai)\b/.test(s)};
  if(/^(?:hi+|hey+|hello|yo)(?:\s+(?:there|bro|bhai|bhau|yaar|sir|mam|ma'am)|\s+[\p{L}]{1,30}\s+(?:bro|bhai|bhau|yaar))?$/u.test(s))return {kind:'greeting',roman:/\b(?:bhai|bhau|yaar)\b/.test(s)};
  return null;
}

export function conversationClosing(text){
  const s=String(text||'').toLowerCase().replace(/[’]/g,"'").replace(/[?!.,]+/g,' ').replace(/\s+/g,' ').trim();
  const match=s.match(/(?:^|\s)((?:(?:baad\s*m(?:ein|e)|bad\s*m(?:ein|e)|phir|kal)\s+(?:baat|bat)\s+(?:karte|krte|karenge|krenge|kar lenge)(?:\s+(?:hai|hain|h|he))?|(?:let'?s\s+)?(?:talk|speak)(?:\s+to you)?\s+later|catch you later|see (?:you|ya)(?:\s+later)?|take care|bye+|byee+|good\s*night|gud\s*night|gunnite|gn|ttyl|gtg|gotta go|(?:i\s+)?(?:have|got) to go))(?:\s+(?:bhai|bro|yaar|yar|re|na|ok|okay))*$/);
  if(!match)return null;
  // Fillers before a sign-off are harmless. A real request, a negation of the
  // goodbye, or another substantive clause must not be swallowed by it.
  const prefix=s.slice(0,match.index).trim();
  if(prefix&&!/^(?:(?:kuch|nahi|nhi|nai|nothing|chal|chak|chalo|achha|accha|acha|ok|okay|oki|thik|theek|thike|hai|h|haan|ha|bhai|bro|yaar|yar|yr|toh|bas|then|well|alright|anyway)\s*)+$/.test(prefix))return null;
  return {kind:/\b(?:good\s*night|gud\s*night|gunnite|gn)\b/.test(match[1])?'night':'farewell',roman:/\b(?:baad\s*m(?:ein|e)|bad\s*m(?:ein|e)|phir|kal|bhai|yaar|yar|chal|chak|thike)\b/.test(s)};
}

export function viewingPreference(text){
  const s=String(text||'').toLowerCase().replace(/stand[-\s]+up/g,'standup').replace(/\b(?:bhai|bro|yaar|please)\b/g,' ').replace(/[?!.,]/g,'').replace(/\s+/g,' ').trim();
  const match=s.match(/^(?:(?:maybe|koi|some|a|toh)\s+)?(standup|comedy|gaming|movie|series|thriller|funny|animals?|music)(?:\s+(?:then|maybe|chalega|kaisa rahega|dekhu(?: kya)?|dekhun(?: kya)?|dekh lu(?: kya)?|dekh leta hu))?$/);
  return match?.[1]||null;
}

export function academicNotice(text){
  const s=String(text||'').toLowerCase();
  if(/[?？]/.test(s)||/\b(?:please|kindly|submit|send|share|bring|explain|confirm|why|pay|must|need to|have to|should)\b/.test(s))return null;
  const attendance=/\b(?:marked (?:you |u |your attendance )?(?:as )?(?:absent|present)|(?:you|u) (?:were|are|were marked|have been marked) absent|your attendance (?:is|was|has been) (?:marked |recorded )?(?:as )?(?:absent|present))\b/.test(s);
  if(attendance&&/\b(?:lecture|class|attendance|marked)\b/.test(s))return {kind:'attendance-notice'};
  return null;
}

export function taskProgressQuestion(text){
  const s=String(text||'').toLowerCase().replace(/[’]/g,"'");
  const task=s.match(/\b(assignments?|homework|projects?|reports?|journals?|tasks?|work)\b/);
  if(!task||!/\b(?:done|complete[d]?|finish(?:ed)?|submit(?:ted)?|kardiye|kardiya|kar liya|kar diye|krdiye|hua|hue|huye|hogaya|hogaye)\b/.test(s))return null;
  const senderStatement=/\b(?:i (?:have|had|am)|i've|i finished|i completed|i submitted|my (?:assignment|project)|we (?:have|completed|finished)|maine|mene|mera|meri)\b/.test(s);
  const asksOwner=/\b(?:have|had|did|do|are|is|were|was)\s+(?:you|u|your)\b|\b(?:tune|tumne|tu|tum|tera|tere|teri)\b/.test(s);
  if(senderStatement||!(asksOwner||/[?？]/.test(s)))return null;
  const noun=task[1].replace(/s$/,'');
  return {kind:'owner-progress',task:noun,specified:/\d|\b(?:this|that|the same|yesterday's|today's)\b/.test(s)};
}

export function socialCheckIn(text){
  let s=String(text||'').toLowerCase().replace(/[?!.,]/g,' ').replace(/\s+/g,' ').trim();
  const greeting=/^(?:hi+|hey+|hello)\b/.test(s);s=s.replace(/^(?:hi+|hey+|hello)\s*/,'');
  const address='(?:mamma|mama|mummy|mom|mother|didi|di|sister|papa|dad|aai|baba|beta|betu|bhai|bro|yaar|sir|mam)';
  s=s.replace(new RegExp(`^${address}\\s+`),'').replace(new RegExp(`\\s+${address}$`),'');
  if(/^(?:(?:kaise|kaisa|kese|kesa)\s+(?:ho|hai|h)|how (?:are|r) (?:you|u)|how have you been|kasa ahes|kashi ahes)$/.test(s))return {greeting,roman:!/^how\b/.test(s)};
  return null;
}

export function replyMatchesRegister(reply,incoming,relationship){
  if(['Family','Professor','Work'].includes(relationship)&&/\b(?:bhai|bro|dude)\b/i.test(reply)&&!/\b(?:bhai|bro|dude)\b/i.test(incoming))return false;
  if(/\b(?:good\s*night|gunnite|gn)\b/i.test(reply)&&!/\b(?:good\s*night|gunnite|gn|sleep|bed|sone|sona|so raha|so rahi)\b/i.test(incoming))return false;
  return true;
}

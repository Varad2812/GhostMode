export function messageText(text, platform) {
  if(platform!=="Gmail")return String(text||"").replace(/\n\n\[Automatic reply · Ghost Mode\]\s*$/,'').trim();
  // Human replies often contain the entire earlier thread. Quoted text is
  // context, not a fresh request and must not re-trigger a decision or a loop.
  return String(text||"").split(/\n(?:On [^\n]{3,240}wrote:|Le [^\n]{3,240}écrit\s*:|[- ]{2,}Original Message[- ]{2,})\s*\n/i)[0]
    .split(/\n\s*(?:--|—)\s*\n/)[0].split('\n').filter(line=>!/^\s*>/.test(line)).join('\n').trim();
}
export function sameLiveThread(a,b) {
  return a.source==="live"&&b.source==="live"&&a.platform===b.platform&&a.contactId===b.contactId&&(a.platform!=="Gmail"||a.external?.threadId===b.external?.threadId);
}
export function activeConversationTurns(turns,platform){
  if(platform==='Gmail')return turns;
  let start=0;
  let lastHuman=-1;for(let i=turns.length-1;i>=0;i--)if(turns[i].direction==='inbound'){lastHuman=i;break;}
  for(let i=0;i<turns.length;i++)if(turns[i].direction==='inbound'){
    const text=messageText(turns[i].text,platform);
    if(conversationOpening(text))start=i;
    else if(i<lastHuman&&conversationClosing(text))start=i+1;
  }
  return turns.slice(start);
}
export function liveHistory(state,c,limit=10) {
  const seen=new Set(),cutoff=Date.parse(c.createdAt)+1000;
  const turns=state.conversations.filter(other=>sameLiveThread(c,other)).flatMap(other=>other.messages.filter(m=>m.direction==="inbound"||Date.parse(m.at)>=Date.parse(other.createdAt)))
    .filter(m=>Number.isFinite(Date.parse(m.at))&&(c.messages.includes(m)||Date.parse(m.at)<=cutoff))
    .sort((a,b)=>a.at.localeCompare(b.at))
    .filter(m=>{const key=`${m.direction}|${m.at}|${m.text}`;if(seen.has(key))return false;seen.add(key);return true;});
  return activeConversationTurns(turns,c.platform).slice(-limit).map(m=>({...m,text:messageText(m.text,c.platform)}));
}
import {conversationOpening,conversationClosing} from './speech-acts.mjs';

import { isUsableStyleText } from "./voice.mjs";
import { messageText } from "./live-context.mjs";
import { trainingSignature, inferRelationship } from "./relationship-learning.mjs";
const topics=[
  {key:'assignments',label:'Assignments and submissions',pattern:/\b(?:assignment|homework|submission|submit|report|journal)\b/i},
  {key:'academics',label:'Classes and academic logistics',pattern:/\b(?:lecture|attendance|viva|exam|syllabus|practical|lab|classroom|timetable)\b/i},
  {key:'projects',label:'Projects and collaboration',pattern:/\b(?:project|code|design|gdg|workshop|event|build|github|meeting)\b/i},
  {key:'family',label:'Everyday check-ins',pattern:/\b(?:khana|khaya|jevan|lunch|dinner|breakfast|goodnight|gunnite|reached home|take care)\b/i},
  {key:'plans',label:'Plans and travel',pattern:/\b(?:trip|travel|train|flight|station|bus|airport|weekend)\b/i},
];
const stop=new Set('the and you your for this that with have from are was what how can will just yes okay thanks thank nahi hai tha to of in is it on a an me my we our at be as hi hey hello sir mam bhai bro kya'.split(' '));
const tokens=text=>[...new Set((text.toLowerCase().match(/[\p{L}]{3,}/gu)||[]).filter(w=>!stop.has(w)))];
const questionWords=new Set('what which how why where when is are was were do did does can could you your the a an to of for in on with still left pending remaining finish finished complete completed submit submitted assignment assignments project projects report reports work task tasks part parts problem error issue help need needs want mean much many far now done yet about it that this more tell explain share clarify then kitna kitne kitni kya kaunsa kaunse konsa konse kaha kahan kab kis kiska hua huwa hai hain tha thi baki baaki bacha bachi kar karna kiya karke konsa bata batao bol bhai bro ya yaar ka ke ki me mein mai se tak aur ab abhi toh to ho hogaya hoga nhi nahi kon konta kiti kay kuthe kasa zala ahe aahe'.split(' '));
function reusableQuestion(text){const ws=text.toLowerCase().match(/[\p{L}]+/gu)||[];return text.length<120&&/[?？]$/.test(text.trim())&&ws.length>=2&&ws.length<=16&&ws.every(w=>questionWords.has(w));}
let cachedKey='',cached;
export function contextIndex(state){
  const key=trainingSignature(state);if(key===cachedKey&&cached)return cached;
  const passages=[],cards=[],relationships={},patterns=new Map();let textMessages=0;
  for(const c of state.conversations){
    if(c.source!=="import"||c.evidenceRole==="reference")continue;
    const contact=state.contacts.find(x=>x.id===c.contactId);if(!contact)continue;
    const clean=c.messages.filter(m=>isUsableStyleText(m.text)&&m.text.trim().split(/\s+/).length>=3);
    textMessages+=clean.length;
    let previous=null;
    for(const m of c.messages){
      if(m.direction==='inbound'){previous=m;continue;}
      if(previous&&isUsableStyleText(previous.text)&&isUsableStyleText(m.text)&&reusableQuestion(m.text)&&Date.parse(m.at)-Date.parse(previous.at)<6*3600000){
        for(const topic of topics.filter(t=>t.pattern.test(previous.text))){const id=`${contact.relationship}|${topic.key}|${m.text.trim().toLowerCase()}`;const old=patterns.get(id)||{relationship:contact.relationship,topic:topic.key,text:m.text.trim(),uses:0,contacts:[]};old.uses++;if(!old.contacts.includes(contact.id))old.contacts.push(contact.id);patterns.set(id,old);}
      }
    }
    for(const topic of topics){
      const matches=clean.filter(m=>topic.pattern.test(m.text));if(matches.length<3)continue;
      if(!relationships[contact.relationship])relationships[contact.relationship]={};
      relationships[contact.relationship][topic.label]=(relationships[contact.relationship][topic.label]||0)+matches.length;
      cards.push({id:`learned:${contact.id}:${topic.key}`,contactId:contact.id,kind:'Historical context',text:`${topic.label} recur in this conversation.`,topic:topic.label,count:matches.length,firstObservedAt:matches[0].at,lastObservedAt:matches.at(-1).at,source:'Imported chat · observed history',conversationId:c.id,evidence:matches.slice(-3).map(m=>({messageId:m.id,at:m.at,speaker:m.direction==='outbound'?'owner':'contact',text:m.text.slice(0,260)}))});
    }
    for(let i=0;i<clean.length;i+=4){
      const rows=clean.slice(i,i+6);if(!rows.length)continue;
      const text=rows.map(m=>m.text.slice(0,300)).join(' '),terms=tokens(text);
      if(terms.length>=3)passages.push({contactId:contact.id,conversationId:c.id,messageIds:rows.map(m=>m.id),firstAt:rows[0].at,lastAt:rows.at(-1).at,terms,rows:rows.map(m=>({speaker:m.direction==='outbound'?'owner':'contact',text:m.text.slice(0,300),at:m.at}))});
    }
  }
  const df=new Map();for(const p of passages)for(const t of p.terms)df.set(t,(df.get(t)||0)+1);
  cachedKey=key;cached={signature:key,passages,cards,relationships,textMessages,df,patterns:[...patterns.values()]};return cached;
}
export function historicalContext(state,conversation,limit=2){
  const contact=state.contacts.find(c=>c.id===conversation.contactId);
  const id=contact?.voiceContactId||conversation.contactId;
  const inbound=conversation.messages.filter(m=>m.direction==='inbound').at(-1);
  const query=tokens(messageText(inbound?.text,conversation.platform));
  if(!query.length)return [];
  const index=contextIndex(state),n=index.passages.length;
  const ranked=index.passages.filter(p=>p.contactId===id&&!p.messageIds.includes(inbound?.id)).map(p=>{
    const overlap=query.filter(w=>p.terms.includes(w));
    const score=overlap.reduce((sum,w)=>sum+Math.log(1+(n+1)/((index.df.get(w)||0)+1)),0)/Math.sqrt(p.terms.length);
    return {...p,score,matchedTerms:overlap};
  }).filter(p=>p.matchedTerms.length>=2||p.matchedTerms.some(w=>w.length>=7)).sort((a,b)=>b.score-a.score||b.lastAt.localeCompare(a.lastAt));
  const used=new Set();return ranked.filter(p=>{if(p.messageIds.some(id=>used.has(id)))return false;p.messageIds.forEach(id=>used.add(id));return true;}).slice(0,limit).map(({terms,...p})=>({...p,rows:p.rows.filter(row=>tokens(row.text).some(t=>query.includes(t))).slice(0,3),historical:true}));
}
// A model must not turn an old exchange into the answer to an unrelated new
// message. Context-free expressions remain reusable; longer copied clauses do not.
export function copiesHistoricalClause(reply,incoming,passages){
  const words=text=>(text.toLowerCase().match(/[\p{L}]+/gu)||[]);
  const output=words(reply),known=new Set(words(incoming));
  const historical=passages.flatMap(p=>p.rows).map(row=>words(row.text).join(' '));
  for(let i=0;i<=output.length-5;i++){
    const window=output.slice(i,i+5);
    const newContent=new Set(window.filter(w=>w.length>=3&&!stop.has(w)&&!known.has(w)));
    if(newContent.size>=2&&historical.some(text=>` ${text} `.includes(` ${window.join(' ')} `)))return true;
  }
  return false;
}
export function learnedContextCards(state){
  const hidden=new Set(state.learning?.ignoredContextIds||[]);
  return contextIndex(state).cards.filter(c=>!hidden.has(c.id));
}
export function contextualMemories(state,conversation){
  const contact=state.contacts.find(c=>c.id===conversation.contactId),id=contact?.voiceContactId||conversation.contactId;
  const query=new Set(tokens(conversation.messages.filter(m=>m.direction==='inbound').at(-1)?.text||''));
  return learnedContextCards(state).filter(c=>c.contactId===id).map(c=>({...c,createdAt:c.lastObservedAt,score:tokens(c.topic).filter(t=>query.has(t)).length+1})).sort((a,b)=>b.score-a.score).slice(0,2);
}
export function relationshipContext(state,conversation){
  const contact=state.contacts.find(c=>c.id===conversation.contactId);
  const estimate=contact?.relationshipEstimate||inferRelationship(state,conversation);
  const role=contact?.voiceContactId||contact?.relationshipOrigin==='manual'?contact.relationship:estimate.relationship;
  const trends=contextIndex(state).relationships[role]||{};
  return {relationship:role,estimated:estimate.source!=='owner',evidenceScore:estimate.score,reasons:estimate.reasons,commonTopics:Object.entries(trends).sort((a,b)=>b[1]-a[1]).slice(0,3).map(([topic,count])=>({topic,count})),note:'Relationship-level conversation patterns, not another person’s private facts'};
}
export function learnedReplyPattern(state,conversation,relationship){
  const text=messageText(conversation.messages.filter(m=>m.direction==='inbound').at(-1)?.text,conversation.platform);
  const matching=topics.filter(t=>t.pattern.test(text)).map(t=>t.key);
  const contact=state.contacts.find(c=>c.id===conversation.contactId),id=contact?.voiceContactId||conversation.contactId;
  const recent=state.conversations.filter(c=>c.source==='live'&&c.contactId===conversation.contactId).flatMap(c=>c.messages.filter(m=>m.direction==='outbound')).slice(-8).map(m=>messageText(m.text,conversation.platform).toLowerCase());
  return contextIndex(state).patterns.filter(p=>p.relationship===relationship&&matching.includes(p.topic)&&(p.uses>=2||p.contacts.includes(id))&&!recent.includes(p.text.toLowerCase())).sort((a,b)=>(b.contacts.includes(id)?3:0)+b.uses-((a.contacts.includes(id)?3:0)+a.uses))[0]||null;
}

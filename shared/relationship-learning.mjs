import { isUsableStyleText } from "./voice.mjs";
import { messageText } from "./live-context.mjs";
const labels=["Friend","Family","Professor","Work"];
const strongCues=[
  {role:'Friend',pattern:/\b(?:bro|bhai|bhau|bhava|yaar|yar|dude|abe|oye)\b/i,label:'Familiar peer language'},
  {role:'Family',pattern:/\b(?:beta|betu|mummy|mamma|papa|didi|mom|dad)\b/i,label:'Family form of address'},
  {role:'Professor',pattern:/\b(?:dear students?|your submission|lab records?|practical exam|attendance shortage|submit (?:the |your )?(?:lab|report|assignment))\b/i,label:'Academic instruction pattern'},
  {role:'Work',pattern:/\b(?:client|deliverable|deployment|stakeholder|team update|project brief|design review|gdg)\b/i,label:'Collaboration or work context'},
];
const stop=new Set('the and you your for this that with have from are was what how can will just yes okay thanks thank nahi hai tha to of in is it on a an me my we our at be as i he she they them bhi toh kya ha hey hello hi sir mam'.split(' '));
let cachedKey="",cachedModel;
export function trainingSignature(state){return state.conversations.filter(c=>c.source==="import").map(c=>`${c.id}:${c.messages.length}:${state.contacts.find(x=>x.id===c.contactId)?.relationship}:${c.evidenceRole||"owner"}`).join('|');}
function words(text,hidden=new Set()){
  return (text.toLowerCase().replace(/https?:\/\/\S+|[\w.+-]+@[\w.-]+|\d+/gi,' ').match(/[\p{L}]{2,}/gu)||[]).filter(w=>!stop.has(w)&&!hidden.has(w));
}
export function trainRelationshipModel(state){
  const key=trainingSignature(state);if(key===cachedKey&&cachedModel)return cachedModel;
  const hidden=new Set([state.owner,state.settings?.ownerName,...state.contacts.map(c=>c.name)].join(' ').toLowerCase().match(/[\p{L}]{2,}/gu)||[]);
  for(const w of ['mom','mamma','didi','sir','mam','professor'])hidden.delete(w);
  const counts=Object.fromEntries(labels.map(r=>[r,new Map()])),totals=Object.fromEntries(labels.map(r=>[r,0])),examples=Object.fromEntries(labels.map(r=>[r,0])),vocabulary=new Set();
  const conversations=state.conversations.filter(c=>c.source==="import"&&labels.includes(state.contacts.find(x=>x.id===c.contactId)?.relationship));
  const perContact=new Map();for(const c of conversations)perContact.set(c.contactId,(perContact.get(c.contactId)||0)+1);
  const contactsPerRole=Object.fromEntries(labels.map(r=>[r,new Set(conversations.filter(c=>state.contacts.find(x=>x.id===c.contactId)?.relationship===r).map(c=>c.contactId)).size||1]));
  for(const c of conversations){
    const role=state.contacts.find(x=>x.id===c.contactId).relationship;
    const messages=c.messages.filter(m=>isUsableStyleText(m.text));
    const step=Math.max(3,Math.ceil(messages.length/100));
    const windows=[];for(let i=0;i<messages.length;i+=step){const ws=[...new Set(words(messages.slice(i,i+4).map(m=>m.text).join(' '),hidden))];if(ws.length>=2)windows.push(ws);}
    const weight=1/(contactsPerRole[role]*perContact.get(c.contactId)*Math.max(1,windows.length));
    for(const ws of windows){examples[role]++;for(const w of ws){counts[role].set(w,(counts[role].get(w)||0)+weight);totals[role]+=weight;vocabulary.add(w);}}
  }
  cachedKey=key;cachedModel={labels,counts,totals,examples,vocabulary,hidden,signature:key,trainingChats:conversations.length};return cachedModel;
}
export function inferRelationship(state,conversation){
  const model=trainRelationshipModel(state);
  const contact=state.contacts.find(c=>c.id===conversation.contactId);
  if(contact?.voiceContactId||contact?.relationshipOrigin==="manual"||state.conversations.some(c=>c.source==="import"&&c.contactId===contact?.id))return {relationship:contact.relationship,source:"owner",score:100,reasons:["Owner-labelled imported relationship or explicit setting"],messages:0};
  const stored=state.conversations.filter(c=>c.source==="live"&&c.contactId===conversation.contactId&&c.platform===conversation.platform).flatMap(c=>c.messages.filter(m=>m.direction==="inbound").map(m=>({...m,at:m.at||c.createdAt})));
  const simulated=conversation.source==='simulation'?conversation.messages.filter(m=>m.direction==='inbound').slice(0,-1):[];
  const rows=[...stored,...simulated].filter(m=>Date.parse(m.at)<=Date.parse(conversation.createdAt)&&Date.parse(conversation.createdAt)-Date.parse(m.at)<24*3600000).sort((a,b)=>a.at.localeCompare(b.at)).slice(-8);
  const latest=messageText(conversation.messages.filter(m=>m.direction==="inbound").at(-1)?.text,conversation.platform);
  const safeLatest=isUsableStyleText(latest)?latest:"";
  // A neutral follow-up does not erase an explicit human relationship cue.
  // Recompute this anchor from human messages, never from a predicted label or
  // the bot's own wording. A new explicit cue can still change the estimate.
  const cutoff=Date.parse(conversation.createdAt),currentRoles=strongCues.filter(c=>c.pattern.test(safeLatest));
  if(!currentRoles.length){
    const anchors=[...stored,...simulated].filter(m=>isUsableStyleText(m.text)&&Date.parse(m.at)<=cutoff&&cutoff-Date.parse(m.at)<24*3600000).sort((a,b)=>b.at.localeCompare(a.at));
    for(const row of anchors.slice(0,32)){
      const matches=strongCues.filter(c=>c.pattern.test(messageText(row.text,conversation.platform)));
      if(matches.length===1)return {relationship:matches[0].role,source:'learned',score:80,reasons:[`${matches[0].label} in recent human conversation`,'Tone retained across a neutral follow-up'],messages:rows.length||1,trainingChats:model.trainingChats,anchorMessageId:row.id,anchorAt:row.at,scoreLabel:'Evidence score, not a calibrated probability'};
      if(matches.length>1)break;
    }
  }
  const texts=[...rows.filter(m=>isUsableStyleText(m.text)).map(m=>messageText(m.text,conversation.platform)),safeLatest];
  const query=[...new Set(words(texts.join(' '),model.hidden))].filter(w=>model.vocabulary.has(w));
  const scores=Object.fromEntries(labels.map(role=>[role,0]));
  if(query.length){for(const role of labels)for(const w of query)scores[role]+=Math.log((model.counts[role].get(w)||0)+.015)-Math.log(model.totals[role]+.015*model.vocabulary.size);}
  const avg=query.length?Object.values(scores).reduce((a,b)=>a+b,0)/labels.length:0;
  for(const role of labels)scores[role]=(scores[role]-avg)/Math.sqrt(Math.max(query.length,1));
  const reasons=[];
  const historyText=rows.filter(m=>isUsableStyleText(m.text)).map(m=>m.text).join(' ');
  const cue=(role,pattern,weight,label)=>{if(pattern.test(safeLatest)){scores[role]+=weight;reasons.push({role,label});}else if(pattern.test(historyText)){scores[role]+=weight*.4;reasons.push({role,label:`Earlier ${label.toLowerCase()}`});}};
  cue('Friend',/\b(?:bro|bhai|bhau|bhava|yaar|dude|abe|oye)\b/i,5,'Familiar peer language');
  cue('Family',/\b(?:beta|betu|mummy|mamma|papa|didi|mom|dad)\b/i,5,'Family form of address');
  cue('Professor',/\b(?:dear student|dear students|your submission|lab records?|practical exam|attendance shortage|submit (?:the |your )?(?:lab|report|assignment))\b/i,5,'Academic instruction pattern');
  cue('Professor',/\b(?:viva|syllabus|attendance|lecture|department|practical|roll number)\b/i,2,'Academic context');
  cue('Work',/\b(?:client|deliverable|deployment|stakeholder|team update|project brief|design review|gdg)\b/i,4,'Collaboration or work context');
  const ranked=labels.map(role=>({relationship:role,value:scores[role]})).sort((a,b)=>b.value-a.value);
  const margin=ranked[0].value-ranked[1].value,role=ranked[0].relationship;
  const direct=reasons.some(r=>r.role===role);
  const enough=direct||query.length>=3;
  const score=Math.round(Math.min(94,45+margin*8+(direct?10:0)));
  const relationship=enough&&margin>=.9&&score>=63?role:"Unknown";
  return {relationship,source:"learned",score:relationship==="Unknown"?Math.min(score,59):score,reasons:relationship==="Unknown"?["Not enough distinguishing conversation evidence"]:[...reasons.filter(r=>r.role===role).map(r=>r.label),"Compared with your labelled imported conversations"],messages:rows.length||1,trainingChats:model.trainingChats,scoreLabel:"Evidence score, not a calibrated probability"};
}
export function learnLiveRelationships(state){
  let changed=0;
  for(const contact of state.contacts.filter(c=>c.externalIdentity&&!c.voiceContactId&&c.relationshipOrigin!=="manual")){
    const latest=state.conversations.filter(c=>c.source==="live"&&c.contactId===contact.id).sort((a,b)=>b.createdAt.localeCompare(a.createdAt))[0];
    if(!latest)continue;const estimate=inferRelationship(state,latest);
    if(contact.relationship!==estimate.relationship)changed++;
    contact.relationship=estimate.relationship;contact.relationshipOrigin="learned";contact.relationshipEstimate=estimate;
  }
  return changed;
}

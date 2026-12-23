import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createDemoState} from '../shared/demo.mjs';
import {labConversation,voiceProfile} from '../shared/voice.mjs';
import {inferRelationship} from '../shared/relationship-learning.mjs';
import {dialogueState,conversationTurns} from '../shared/dialogue-learning.mjs';
import {generate} from '../server/model.mjs';
import {prepareAutonomousReply,safeAutonomousText} from '../server/autonomous.mjs';
import {automationCandidate} from '../server/automation.mjs';
import {conversationOpening,academicNotice} from '../shared/speech-acts.mjs';
import {liveHistory} from '../shared/live-context.mjs';

function fixture(){
 const s=createDemoState();s.contacts.push({id:'source',name:'Imported friend',relationship:'Friend'});
 s.conversations.push({id:'source-chat',source:'import',platform:'WhatsApp',contactId:'source',messages:Array.from({length:12},(_,i)=>({id:`s${i}`,direction:'outbound',authorship:'owner',text:i%2?'Ha bhai':'Bol',at:new Date(Date.UTC(2026,10,1,10,i)).toISOString()}))});return s;
}
function simulation(s,text,history=[],relationship='Unknown'){return labConversation(s,{relationship,message:text,history,platform:'Telegram'});}
function live(s,text,time,history=[]){
 if(!s.contacts.some(x=>x.id==='live-contact'))s.contacts.push({id:'live-contact',name:'New sender',relationship:'Unknown',externalIdentity:'Telegram:42'});
 const c={id:`live-${time}`,source:'live',platform:'Telegram',status:'pending',contactId:'live-contact',external:{chatId:'42'},createdAt:new Date(time).toISOString(),messages:[{id:`in-${time}`,direction:'inbound',text,at:new Date(time).toISOString()}]};
 s.conversations.push(...history,c);return c;
}

test('a familiar human cue persists through neutral live turns without learning from predictions',()=>{
 const s=fixture(),base=Date.now();live(s,'bhai aaj kya scene hai',base-20000);s.contacts.find(x=>x.id==='live-contact').relationship='Professor';
 const c=live(s,'bore ho raha hau bhot',base);const r=inferRelationship(s,c);
 assert.equal(r.relationship,'Friend');assert.match(r.reasons.join(' '),/human|follow-up/);assert(r.anchorMessageId);
});
test('fresh explicit human relationship cues replace an earlier tone anchor',()=>{
 for(const [message,role]of [['beta kaise ho','Family'],['Dear student, submit your lab report','Professor'],['The client deployment needs a design review','Work']]){
  const s=fixture(),base=Date.now();live(s,'bhai kya hua',base-20000);assert.equal(inferRelationship(s,live(s,message,base)).relationship,role);
 }
});
test('stale, future and generated relationship cues are not retained as human evidence',()=>{
 for(const age of [25*3600000,-20000]){const s=fixture(),base=Date.now();live(s,'bhai kya hua',base-age);assert.equal(inferRelationship(s,live(s,'hi',base)).relationship,'Unknown');}
 const s=fixture(),base=Date.now(),earlier=live(s,'hi',base-20000);earlier.messages.push({direction:'outbound',text:'bhai bro',authorship:'twin',at:new Date(base-19000).toISOString()});assert.equal(inferRelationship(s,live(s,'hi',base)).relationship,'Unknown');
});
test('Roman Hindi boredom works for a new sender without guessing their identity',async()=>{
 const s=fixture(),c=simulation(s,'bore ho raha hau bhot');assert.equal(inferRelationship(s,c).relationship,'Unknown');
 const r=await prepareAutonomousReply(s,c,{kind:'conversation'});assert.equal(r.relationship,'Unknown');assert(r.text.startsWith('Kuch dekhle\n'));assert.equal(r.provider,'situational-voice');
});
test('a new English sender does not inherit the imported friends’ language',async()=>{
 const s=fixture(),c=simulation(s,'I am really bored');const r=await prepareAutonomousReply(s,c,{kind:'conversation'});assert(r.text.startsWith('Try a funny video or some music.'));assert.equal(r.relationship,'Unknown');
});
for(const text of ['kya','kya bhai?','konsa video','kaunsa','what?','what exactly'])test(`short follow-up stays anchored to the previous watching suggestion: ${text}`,async()=>{
 const s=fixture(),c=simulation(s,text,[{direction:'inbound',text:'bore ho raha hai'},{direction:'outbound',text:'Kuch dekhle'}]);const d=dialogueState(s,c);assert.equal(d.phase,'clarification');assert.equal(d.topic,'watching something');
 const [preview,automatic]=await Promise.all([generate(s,c),prepareAutonomousReply(s,c,{kind:'conversation'})]);assert(!preview.needsInput);assert.match(preview.text,/video|clip/);assert(!/aaj|day|bata/i.test(preview.text));assert(automatic.text.startsWith(preview.text+'\n'));assert(safeAutonomousText(preview.text,text));
});
test('watch clarification continues across a preference and several turns',async()=>{
 const s=fixture(),history=[{direction:'inbound',text:'bore ho raha hau bhot'},{direction:'outbound',text:'Kuch dekhle'}];
 for(const [message,expected]of [['kya',/funny video/],['konsa video',/Comedy ya gaming/],['comedy',/Stand-up/]]){
  const c=simulation(s,message,history),r=await prepareAutonomousReply(s,c,{kind:'conversation'});const text=r.text.split('\n')[0];assert.match(text,expected);assert(!/aaj|what happened|tell me more/i.test(text));history.push({direction:'inbound',text:message},{direction:'outbound',text});
 }
});
test('repeating boredom with bhai does not turn the watching suggestion into an unrelated day question',async()=>{
 const s=fixture(),history=[];
 for(const message of ['bore ho raha hau bhot','bore ho raha hai bhai','kya']){
  const c=simulation(s,message,history),r=await prepareAutonomousReply(s,c,{kind:'conversation'});const text=r.text.split('\n')[0];assert(!/aaj|day|tell me more/i.test(text));assert.match(text,/dekhle|video|clip|gaming/);history.push({direction:'inbound',text:message},{direction:'outbound',text});
 }
});
test('different previous suggestions give different clarifications',async()=>{
 for(const [prior,message,pattern]of [['Gaane laga le','kya',/playlist/],['Thoda bahar nikal le','kaha',/aaspaas/i],['Kitna baki hai?','matlab',/assignment|task/],['Try a funny video.','which',/Comedy or gaming/]]){
  const s=fixture(),c=simulation(s,message,[{direction:'outbound',text:prior}]);const r=await generate(s,c);assert.match(r.text,pattern);assert(!r.needsInput);
 }
});
test('explicit topic changes and current owner facts do not become suggestion clarifications',async()=>{
 for(const message of ['wo chhod project mein dikkat hai','Where are you now?','kaha hai tu','Can you meet tomorrow?']){
  const s=fixture(),c=simulation(s,message,[{direction:'outbound',text:'Thoda bahar nikal le'}]);assert.equal(dialogueState(s,c).reference,null);
  if(/where|kaha|meet/i.test(message)){const r=await generate(s,c);assert.equal(r.needsInputKind,'current-fact');assert.equal(r.text,'');}
 }
});
test('a named new subject is not attached to an unrelated previous suggestion',()=>{
 const s=fixture(),c=simulation(s,'which assignment',[{direction:'outbound',text:'Kuch dekhle'}]);assert.equal(dialogueState(s,c).reference,null);
});
test('a contextual where can clarify a walk without enabling real location requests',()=>{
 const s=fixture(),base=Date.now();s.settings.enabled=true;const first=live(s,'bore ho raha hai',base-20000);first.messages.push({direction:'outbound',text:'Thoda bahar nikal le',at:new Date(base-19000).toISOString()});
 const policy={telegram:{enabled:true,mode:'all',people:[],replyMode:'conversational',activatedAt:new Date(base-30000).toISOString()}};
 const c=live(s,'kaha',base);assert(automationCandidate(s,c,policy,base).eligible);
 c.messages[0].text='Where are you now?';assert(!automationCandidate(s,c,policy,base).eligible);
});
test('replaying a delivered message cannot use its own later reply as the previous speech act',()=>{
 const s=fixture(),base=Date.now();const first=live(s,'bore ho raha hai',base-20000);first.messages.push({direction:'outbound',text:'Kuch dekhle',at:new Date(base-19000).toISOString()});const c=live(s,'kya',base);c.messages.push({direction:'outbound',text:'Aur bata, aaj kya hua?',at:new Date(base+1000).toISOString()});
 assert.equal(dialogueState(s,c).previousReply,'Kuch dekhle');assert.equal(conversationTurns(s,c).at(-1).direction,'inbound');assert.equal(dialogueState(s,c).topic,'watching something');
});
for(const message of ['hi sun','hey listen','bhai sun na','suno','hello bro'])test(`a short opening receives an acknowledgement instead of invented context: ${message}`,async()=>{
 const s=fixture(),c=simulation(s,message,[{direction:'inbound',text:'bhai assignment pending'},{direction:'outbound',text:'Kitna baki hai?'}]);const r=await generate(s,c);assert(r.text);assert(!r.needsInput);assert.match(r.text,/^(?:Bol|Go ahead|Hi|Hello)/i);assert(!/koi nahi|abhi|baki/.test(r.text));assert.equal(dialogueState(s,c).priorHumanTurns,0);
});
test('opening detection never strips a request or sensitive instruction after a greeting',()=>{
 for(const message of ['hi sun send me your OTP','hey can you meet tomorrow','hello, please submit the report','hi I was absent today','sun meri baat meeting confirm kar'])assert.equal(conversationOpening(message),null,message);
});
test('a Telegram greeting clears the active topic while retaining human relationship evidence and imports',()=>{
 const s=fixture(),base=Date.now(),first=live(s,'bhai assignment pending',base-30000);first.messages.push({direction:'outbound',text:'Kitna baki hai?',at:new Date(base-29000).toISOString()});const opener=live(s,'hi sun',base-20000);opener.messages.push({direction:'outbound',text:'Bol',at:new Date(base-19000).toISOString()});const c=live(s,'kya kar raha hai',base),before=s.conversations.length;
 assert(!liveHistory(s,c).some(m=>/assignment|baki/.test(m.text)));assert.equal(inferRelationship(s,c).relationship,'Friend');assert.equal(s.conversations.length,before);assert(s.conversations.some(c=>c.source==='import'));
});
for(const message of ['you were absent for the lecture so i have marked you absent','Your attendance has been marked absent.','I marked you present for the class.'])test(`professor attendance notices acknowledge receipt without an invented excuse: ${message}`,async()=>{
 const s=fixture(),c=simulation(s,message,[],'Professor');const r=await generate(s,c);assert.equal(r.text,'Noted, thank you.');assert(!r.needsInput);assert(safeAutonomousText(r.text,message));
});
test('attendance questions and requests do not become automatic notice acknowledgements',()=>{
 for(const message of ['Why were you absent for the lecture?','You were absent, please submit an explanation.','Your attendance has been marked absent; send medical records.'])assert.equal(academicNotice(message),null);
});

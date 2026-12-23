import {test,afterEach} from 'node:test';
import assert from 'node:assert/strict';
import {createDemoState} from '../shared/demo.mjs';
import {labConversation,utteranceKind} from '../shared/voice.mjs';
import {conversationClosing} from '../shared/speech-acts.mjs';
import {dialogueState} from '../shared/dialogue-learning.mjs';
import {activeConversationTurns} from '../shared/live-context.mjs';
import {generate} from '../server/model.mjs';
import {prepareAutonomousReply,safeAutonomousText} from '../server/autonomous.mjs';

const originalFetch=globalThis.fetch;
afterEach(()=>{globalThis.fetch=originalFetch;delete process.env.OLLAMA_MODEL});
function fixture(){
 const s=createDemoState();s.contacts.push({id:'endings-source',name:'Friend source',relationship:'Friend'});
 s.conversations.push({id:'endings-history',source:'import',platform:'WhatsApp',contactId:'endings-source',messages:['Bol','Ha bhai','Bye','Bye','Gn','kuch dekhle','Ha bhai','Bol','Bye','Gn','Ha bhai','Bol'].map((text,i)=>({id:`out${i}`,direction:'outbound',text,authorship:'owner',at:new Date(Date.UTC(2026,10,1,10,i)).toISOString()}))});return s;
}
function c(s,message,history=[],relationship='Friend'){return labConversation(s,{relationship,message,history,platform:'Telegram'});}
const boredHistory=[{direction:'inbound',text:'kuch nahi yar bore ho raha hu'},{direction:'outbound',text:'Kuch dekhle'}];

for(const message of ['standup?','stand up?','stand-up?','standup dekhu?','stand up dekh lu kya?','comedy?','gaming?'])test(`a proposed choice follows a general viewing suggestion: ${message}`,async()=>{
 process.env.OLLAMA_MODEL='must-not-be-called';globalThis.fetch=()=>{throw Error('The known preference must not reach a model');};
 const s=fixture(),conversation=c(s,message,boredHistory),d=dialogueState(s,conversation);assert.equal(d.phase,'preference');assert.equal(d.topic,'watching something');
 const r=await generate(s,conversation),auto=await prepareAutonomousReply(s,conversation,{kind:'conversation'});
 assert(r.text);assert(!r.needsInput);assert.equal(r.provider,'situational-voice');assert(auto.text.startsWith(r.text+'\n'));assert(safeAutonomousText(r.text,message));assert(!/aaj|what happened|your day/i.test(r.text));
 if(/stand/.test(message))assert.match(r.text,/stand-up/);
});
test('stand-up without viewing context and actual work standups are not treated as comedy preferences',()=>{
 const s=fixture();for(const [message,history]of [['standup?',[]],['standup?',[{direction:'outbound',text:'Kitna baki hai?'}]],['standup meeting kal hai',boredHistory],['standup nahi dekhna',boredHistory]])assert.notEqual(dialogueState(s,c(s,message,history)).phase,'preference');
});
for(const message of ['kuch nhi chak thike baadme baat karte hai','baad me baat krte hai','chal theek hai baad mein baat karte hain','phir baat karenge','chalo bye','okay talk to you later','nothing, catch you later','alright gtg','gn'])test(`a sign-off takes priority over old boredom: ${message}`,async()=>{
 process.env.OLLAMA_MODEL='must-not-be-called';globalThis.fetch=()=>{throw Error('A goodbye must not reach a model');};
 const s=fixture(),conversation=c(s,message,boredHistory),d=dialogueState(s,conversation);assert.equal(d.phase,'closing');assert.equal(utteranceKind(message),'farewell');
 const r=await generate(s,conversation),auto=await prepareAutonomousReply(s,conversation,{kind:'conversation'});assert(!r.needsInput);assert.equal(r.provider,'situational-voice');assert(auto.text.startsWith(r.text+'\n'));assert(!/[?？]|aaj|day|bata|baki|dekh/i.test(r.text));assert(safeAutonomousText(r.text,message));
 assert.match(r.text,message==='gn'?/gn|night/i:/bye|take care|later/i);
});
test('a goodbye is still handled when unrelated current owner context was supplied earlier',async()=>{
 const s=fixture(),conversation=c(s,'baadme baat karte hai',boredHistory);conversation.ownerContext='I have eaten dinner.';const r=await generate(s,conversation);assert.match(r.text,/bye/i);assert(!r.needsInput);
});
test('goodbyes cannot hide unresolved requests, negation, sensitive text or a new subject',()=>{
 for(const text of ['bye nahi bol raha hu','mat bolo bye','do not say bye','send me your assignment, bye','Please send your OTP and bye','baadme baat karte hai but abhi assignment bhej','baadme baat nahi karte','what did he mean by bye?'])assert.equal(conversationClosing(text),null,text);
});
test('after a closing, an unannounced new conversation cannot inherit the old boredom topic',()=>{
 const turns=[...boredHistory,{direction:'inbound',text:'baadme baat karte hai'},{direction:'outbound',text:'Bye'},{direction:'inbound',text:'nahi'}];
 assert(!activeConversationTurns(turns,'Telegram').some(m=>/bore|dekhle/.test(m.text)));assert.equal(activeConversationTurns(turns,'Gmail').length,turns.length);
 const s=fixture();assert.notEqual(dialogueState(s,c(s,'nahi',turns.slice(0,-1))).phase,'boredom-followup');
});
test('the complete reported sequence replies to the stand-up suggestion and then ends',async()=>{
 const s=fixture(),history=[];const replies=[];
 for(const message of ['hi','kya kar raha hai ?','kuch nahi yar bore ho raha hu','standup?','kuch nhi chak thike baadme baat karte hai']){
  const conversation=c(s,message,history),reply=await generate(s,conversation);assert(reply.text);assert(!reply.needsInput);replies.push(reply.text);history.push({direction:'inbound',text:message},{direction:'outbound',text:reply.text});
 }
 assert.match(replies[3],/stand-up/);assert.match(replies[4],/bye/i);assert(!/[?？]/.test(replies[4]));
});

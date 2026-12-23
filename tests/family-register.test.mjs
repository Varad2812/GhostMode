import {test,afterEach} from 'node:test';
import assert from 'node:assert/strict';
import {createDemoState} from '../shared/demo.mjs';
import {labConversation} from '../shared/voice.mjs';
import {generate} from '../server/model.mjs';
import {prepareAutonomousReply} from '../server/autonomous.mjs';
import {replyMatchesRegister} from '../shared/speech-acts.mjs';
const originalFetch=globalThis.fetch;
afterEach(()=>{globalThis.fetch=originalFetch;delete process.env.OLLAMA_MODEL});
function fixture(){const s=createDemoState();s.contacts.push({id:'family-source',name:'Family writing',relationship:'Family'});s.conversations.push({id:'family-import',source:'import',platform:'WhatsApp',contactId:'family-source',messages:Array.from({length:12},(_,i)=>({id:`f${i}`,direction:'outbound',authorship:'owner',text:i%2?'Ha thik hai':'Oki',at:new Date(Date.UTC(2026,10,1,10,i)).toISOString()}))});return s;}
for(const message of ['hi mamma kaise ho','Mamma kaise ho?','hi mom how are you?','hello didi kaisi ahes','kaise ho?'])test(`family check-ins do not switch to a friend or a night closing: ${message}`,async()=>{
 const s=fixture(),c=labConversation(s,{relationship:'Family',platform:'Telegram',message});process.env.OLLAMA_MODEL='test';globalThis.fetch=async()=>new Response(JSON.stringify({message:{content:JSON.stringify({reply:'Goodnight, bhai! Kya chal raha hai?'})}}));
 const r=await generate(s,c),auto=await prepareAutonomousReply(s,c,{kind:'conversation',voiceContactId:'family-source'});assert(r.text);assert(!/bhai|bro|goodnight|good night/i.test(r.text));assert(!r.needsInput);assert(!/bhai|bro|goodnight|good night/i.test(auto.text));
});
test('register validation rejects an unrelated night closing and friend address in family or formal replies',()=>{
 assert(!replyMatchesRegister('Goodnight, bhai! Kya chal raha hai?','hi mamma kaise ho','Family'));assert(!replyMatchesRegister('Okay bro','Please submit your assignment','Professor'));assert(replyMatchesRegister('Good night','goodnight','Family'));assert(replyMatchesRegister('Bye bhai','bye bhai','Family'));
});

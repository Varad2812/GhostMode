import {test,afterEach} from 'node:test';
import assert from 'node:assert/strict';
import {createDemoState} from '../shared/demo.mjs';
import {labConversation} from '../shared/voice.mjs';
import {messageText} from '../shared/live-context.mjs';
import {generate} from '../server/model.mjs';
import {prepareAutonomousReply} from '../server/autonomous.mjs';
const originalFetch=globalThis.fetch;
afterEach(()=>{globalThis.fetch=originalFetch;delete process.env.OLLAMA_MODEL;});
function fixture(platform){
 const state=createDemoState(),now=Date.now();
 state.contacts.push({id:'writing-source',name:'Writing source',relationship:'Friend'},{id:'peer',name:'Peer',relationship:'Friend',relationshipOrigin:'manual'});
 state.conversations.push({id:'writing-chat',source:'import',platform:'WhatsApp',contactId:'writing-source',status:'handled',messages:Array.from({length:12},(_,i)=>({id:`wp-${i}`,direction:'outbound',authorship:'owner',text:i%2?'Ha bhai':'Bol',at:new Date(now-86400000+i*1000).toISOString()}))});
 const external={chatId:'42',email:'peer@example.com',threadId:'peer-thread'};
 state.conversations.push({id:'earlier',source:'live',platform,contactId:'peer',status:'handled',createdAt:new Date(now-20000).toISOString(),deliveredAt:new Date(now-19000).toISOString(),external:{...external,messageId:'older'},messages:[{id:'previous-in',direction:'inbound',text:'bhai bore ho raha hai',at:new Date(now-20000).toISOString()},{id:'previous-out',direction:'outbound',authorship:'twin',text:'Kuch game khel le'+(platform==='Gmail'?'\n\n—\nAutomatic reply from Owner’s Ghost Mode':'\n\n[Automatic reply · Ghost Mode]'),at:new Date(now-19000).toISOString()}]});
 const current={id:'current',source:'live',platform,contactId:'peer',status:'pending',createdAt:new Date(now).toISOString(),external:{...external,messageId:'current'},messages:[{id:'current-in',direction:'inbound',text:"Let's play bgmi right now",at:new Date(now).toISOString()}]};state.conversations.push(current);
 return {state,current};
}
for(const platform of ['Telegram','Gmail'])test(`${platform} uses the exact Meet your twin model prompt, settings, writing evidence and thread context`,async()=>{
 process.env.OLLAMA_MODEL='parity-model';const {state,current}=fixture(platform),requests=[];
 globalThis.fetch=async(url,options)=>{assert.equal(String(url),'http://127.0.0.1:11434/api/chat');requests.push(JSON.parse(options.body));return new Response(JSON.stringify({message:{content:JSON.stringify({reply:'BGMI mein kaunsa mode?'})}}));};
 const live=await prepareAutonomousReply(state,current,{kind:'conversation'});
 const copy=structuredClone(state),lab=labConversation(copy,{contactId:'peer',relationship:'Friend',platform,message:current.messages[0].text,history:[{direction:'inbound',text:'bhai bore ho raha hai'},{direction:'outbound',text:'Kuch game khel le'}]});
 const preview=await generate(copy,lab);
 assert.equal(messageText(live.text,platform),preview.text);assert.equal(live.provider,preview.provider);assert.equal(requests.length,2);
 assert.deepEqual(requests[0],requests[1]);
 const context=JSON.parse(requests[0].messages[1].content);assert.equal(context.observedVoice.primarySource,'WhatsApp exports');assert.equal(context.observedVoice.whatsappSamples,12);assert.equal(context.currentConversation.length,3);assert.equal(context.currentConversation[1].text,'Kuch game khel le');assert(!JSON.stringify(context.currentConversation).includes('Automatic reply'));
});
test('a preview that needs owner review is not replaced with a generic automatic reply',async()=>{
 process.env.OLLAMA_MODEL='review-model';const {state,current}=fixture('Gmail');
 globalThis.fetch=async()=>new Response(JSON.stringify({message:{content:JSON.stringify({reply:"I'll join you right now."})}}));
 const live=await prepareAutonomousReply(state,current,{kind:'conversation'}),preview=await generate(state,current);
 assert.equal(live.text,'');assert.equal(live.needsInput,preview.needsInput);assert(live.requiresReview);assert.equal(live.reviewDraft,"I'll join you right now.");
});
test('a local model error stays visible for review instead of sending an unrelated fallback',async()=>{
 process.env.OLLAMA_MODEL='unavailable-model';const {state,current}=fixture('Telegram');globalThis.fetch=async()=>{throw Error('Local model connection failed');};
 const result=await prepareAutonomousReply(state,current,{kind:'conversation'});assert.equal(result.text,'');assert(result.requiresReview);assert.equal(result.provider,'generation-error');assert.equal(result.needsInput,'Local model connection failed');
});
